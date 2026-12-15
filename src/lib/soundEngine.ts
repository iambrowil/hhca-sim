// Zero-bandwidth Web Audio procedural interaction sound engine
// Synthesizes crisp, tactile SFX natively in the browser (zero .mp3/.wav downloads)

export type CampusSfxType =
  | 'step_tile'
  | 'step_wood'
  | 'step_grass'
  | 'step_court'
  | 'door_open'
  | 'door_exit'
  | 'teleport'
  | 'sit'
  | 'stand'
  | 'hoop_shoot'
  | 'hoop_swish'
  | 'locker'
  | 'fountain'
  | 'board_peek'
  | 'canteen_snack'
  | 'piano'
  | 'chat_pop'
  | 'wall_pin'
  | 'ui_click'
  | 'ui_open'
  | 'ui_close'
  | 'coin'
  | 'alert'
  | 'success';

const MUTE_KEY = 'hhca_sfx_muted_v1';
let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let pianoStep = 0;

const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

export function isSfxMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSfxMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage limits
  }
}

export function unlockCampusAudio(): void {
  getCtx();
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) audioCtx = new Ctor();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  endFreq: number,
  duration: number,
  type: OscillatorType,
  volume: number,
  delay = 0,
) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playFilteredNoise(
  ctx: AudioContext,
  filterFreq: number,
  q: number,
  duration: number,
  volume: number,
  filterType: BiquadFilterType = 'bandpass',
  delay = 0,
) {
  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.Q.setValueAtTime(q, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration + 0.02);
}

export function playCampusSfx(type: CampusSfxType): void {
  if (isSfxMuted()) return;
  try {
    const ctx = getCtx();
    if (!ctx) return;

    switch (type) {
      case 'step_tile':
        playTone(ctx, 195 + Math.random() * 25, 110, 0.045, 'triangle', 0.032);
        playFilteredNoise(ctx, 1400, 1.5, 0.035, 0.02);
        break;
      case 'step_wood':
        playTone(ctx, 145 + Math.random() * 20, 82, 0.055, 'sine', 0.045);
        playFilteredNoise(ctx, 750, 1.2, 0.04, 0.022);
        break;
      case 'step_grass':
        playFilteredNoise(ctx, 2100 + Math.random() * 400, 1.8, 0.06, 0.038);
        break;
      case 'step_court':
        playTone(ctx, 260 + Math.random() * 35, 180, 0.042, 'sine', 0.035);
        playFilteredNoise(ctx, 2800, 2.5, 0.03, 0.018);
        break;
      case 'door_open':
        playTone(ctx, 320, 480, 0.11, 'triangle', 0.06);
        playTone(ctx, 523.25, 659.25, 0.16, 'sine', 0.05, 0.06);
        break;
      case 'door_exit':
        playTone(ctx, 520, 340, 0.12, 'triangle', 0.055);
        playTone(ctx, 392, 293.66, 0.14, 'sine', 0.045, 0.05);
        break;
      case 'teleport':
        playTone(ctx, 523.25, 523.25, 0.09, 'sine', 0.05, 0);
        playTone(ctx, 659.25, 659.25, 0.09, 'sine', 0.05, 0.05);
        playTone(ctx, 783.99, 1046.5, 0.22, 'triangle', 0.055, 0.1);
        break;
      case 'sit':
        playTone(ctx, 165, 78, 0.11, 'sine', 0.075);
        playFilteredNoise(ctx, 520, 0.9, 0.08, 0.03, 'lowpass');
        break;
      case 'stand':
        playTone(ctx, 130, 210, 0.09, 'sine', 0.05);
        break;
      case 'hoop_shoot':
        playTone(ctx, 180, 95, 0.12, 'sine', 0.09);
        playTone(ctx, 360, 560, 0.14, 'triangle', 0.04, 0.03);
        break;
      case 'hoop_swish':
        playFilteredNoise(ctx, 3600, 1.4, 0.18, 0.065, 'highpass');
        playTone(ctx, 784, 1046.5, 0.18, 'triangle', 0.06, 0.07);
        break;
      case 'locker':
        playTone(ctx, 420, 220, 0.06, 'square', 0.035);
        playTone(ctx, 680, 620, 0.08, 'triangle', 0.045, 0.045);
        break;
      case 'fountain':
        playTone(ctx, 620, 880, 0.11, 'sine', 0.045, 0);
        playTone(ctx, 880, 1180, 0.12, 'sine', 0.04, 0.06);
        playFilteredNoise(ctx, 2600, 1.2, 0.16, 0.025, 'bandpass', 0.02);
        break;
      case 'board_peek':
        playTone(ctx, 440, 660, 0.09, 'triangle', 0.05);
        playTone(ctx, 660, 880, 0.1, 'sine', 0.04, 0.04);
        break;
      case 'canteen_snack':
        playTone(ctx, 659.25, 659.25, 0.09, 'triangle', 0.05, 0);
        playTone(ctx, 880, 880, 0.15, 'sine', 0.055, 0.07);
        break;
      case 'piano': {
        const note = PENTATONIC[pianoStep % PENTATONIC.length];
        pianoStep += 1;
        playTone(ctx, note, note, 0.42, 'triangle', 0.075);
        playTone(ctx, note * 2, note * 2, 0.25, 'sine', 0.025);
        break;
      }
      case 'chat_pop':
        playTone(ctx, 480, 760, 0.075, 'sine', 0.045);
        break;
      case 'wall_pin':
        playTone(ctx, 290, 180, 0.05, 'triangle', 0.055);
        playTone(ctx, 740, 987, 0.14, 'sine', 0.045, 0.04);
        break;
      case 'ui_click':
        playTone(ctx, 640, 520, 0.045, 'sine', 0.032);
        break;
      case 'ui_open':
        playTone(ctx, 420, 620, 0.08, 'sine', 0.04);
        break;
      case 'ui_close':
        playTone(ctx, 560, 360, 0.08, 'sine', 0.035);
        break;
      case 'coin':
        playTone(ctx, 987.77, 987.77, 0.07, 'square', 0.045, 0);
        playTone(ctx, 1318.51, 1318.51, 0.16, 'triangle', 0.055, 0.06);
        break;
      case 'alert':
        playTone(ctx, 660, 440, 0.18, 'sawtooth', 0.05);
        break;
      case 'success':
        playTone(ctx, 523.25, 523.25, 0.08, 'triangle', 0.05, 0);
        playTone(ctx, 659.25, 659.25, 0.08, 'triangle', 0.05, 0.06);
        playTone(ctx, 783.99, 783.99, 0.16, 'triangle', 0.055, 0.12);
        break;
    }
  } catch {
    // ignore browser audio lock until user gesture
  }
}
