import type { BuildingConfig, ScheduleSlot } from '../types/campus';

// Synthesized retro pixel sound effects (zero 404 audio dependencies)
let audioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) audioCtx = new Ctor();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function playPixelSfx(type: 'coin' | 'step' | 'alert' | 'success' | 'swish') {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;

    if (type === 'coin') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(987, now);
      osc.frequency.setValueAtTime(1318, now + 0.06);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (type === 'swish') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (type === 'alert') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(440, now + 0.12);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.36);
    } else if (type === 'success') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.07);
      osc.frequency.setValueAtTime(784, now + 0.14);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.3);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, now);
      gain.gain.setValueAtTime(0.02, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.start(now);
      osc.stop(now + 0.06);
    }
  } catch {
    // ignore audio block
  }
}

// Base64URL helpers for WebAuthn
function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isWebAuthnSupported(): boolean {
  return typeof window !== 'undefined' && Boolean(window.PublicKeyCredential && navigator.credentials);
}

export async function registerPasskeyBiometric(
  username: string,
  displayName: string,
  challengeBase64Url: string,
): Promise<string> {
  const challenge = base64UrlToUint8Array(challengeBase64Url);
  const userId = new TextEncoder().encode(username);
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: challenge.buffer as ArrayBuffer,
      rp: { name: 'HHCA Virtual Campus' },
      user: { id: userId.buffer as ArrayBuffer, name: username, displayName },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },
        { alg: -257, type: 'public-key' },
      ],
      authenticatorSelection: {
        userVerification: 'preferred',
        residentKey: 'preferred',
      },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!cred) throw new Error('Passkey registration was cancelled.');
  return cred.id;
}

export async function authenticatePasskeyBiometric(
  challengeBase64Url: string,
  allowCredId?: string | null,
): Promise<{ credentialId: string; clientDataJSON: string }> {
  const challenge = base64UrlToUint8Array(challengeBase64Url);
  const allowCredentials: PublicKeyCredentialDescriptor[] | undefined = allowCredId
    ? [{ id: base64UrlToUint8Array(allowCredId).buffer as ArrayBuffer, type: 'public-key' }]
    : undefined;

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: challenge.buffer as ArrayBuffer,
      allowCredentials,
      userVerification: 'preferred',
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) throw new Error('Biometric verification cancelled.');
  const resp = assertion.response as AuthenticatorAssertionResponse;
  return {
    credentialId: assertion.id,
    clientDataJSON: bufferToBase64Url(resp.clientDataJSON),
  };
}

// Web Push / Browser Notification Helper
export async function enableCampusNotifications(
  token: string,
  vapidPublicKey: string,
): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';

  try {
    if ('serviceWorker' in navigator && vapidPublicKey) {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(vapidPublicKey).buffer as ArrayBuffer,
        }));
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ subscription: sub }),
      });
    }
  } catch {
    // Fallback to foreground Notification API if PushManager is blocked in sandboxed iframe
  }
  return 'granted';
}

export function showLocalCampusNotification(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, { body, icon: '/icon.svg' });
    } catch {
      // ignore
    }
  }
}

// Offline Schedule & Building Cache (non-auth read-only data)
const OFFLINE_CACHE_KEY = 'hhca_offline_campus_v1';

export function saveOfflineCampusCache(payload: {
  grade: string;
  schedule: ScheduleSlot[];
  building: BuildingConfig;
}) {
  try {
    localStorage.setItem(
      OFFLINE_CACHE_KEY,
      JSON.stringify({ ...payload, savedAt: Date.now() }),
    );
  } catch {
    // ignore quota
  }
}

export function loadOfflineCampusCache(): {
  grade: string;
  schedule: ScheduleSlot[];
  building: BuildingConfig;
  savedAt: number;
} | null {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
