import type { BuildingConfig, ScheduleSlot } from '../types/campus';
import { playCampusSfx } from './soundEngine';

export function playPixelSfx(type: 'coin' | 'step' | 'alert' | 'success' | 'swish') {
  if (type === 'step') playCampusSfx('step_tile');
  else if (type === 'swish') playCampusSfx('hoop_swish');
  else playCampusSfx(type);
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
