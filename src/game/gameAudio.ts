/**
 * Lightweight SFX via Web Audio — no asset files. Respects localStorage
 * `52game:sfx` (1 = on, 0 = off). Unlocks AudioContext on first gesture.
 */
import type { GameState } from './state';

const STORAGE_KEY = '52game:sfx';

export function isSfxEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setSfxEnabled(on: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
  } catch { /* ignore */ }
}

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      ctx = new Ctx();
    } catch {
      return null;
    }
  }
  return ctx;
}

async function resume(): Promise<AudioContext | null> {
  const c = ac();
  if (!c) return null;
  if (c.state === 'suspended') {
    try {
      await c.resume();
    } catch { /* ignore */ }
  }
  return c;
}

function now(): number {
  return ac()?.currentTime ?? 0;
}

function noiseBurst(
  c: AudioContext,
  duration: number,
  gain: number,
  filterFreq: number,
  when: number,
): void {
  const bufferSize = Math.max(2, Math.floor(c.sampleRate * duration));
  const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
  }
  const src = c.createBufferSource();
  src.buffer = buffer;
  const filt = c.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.value = filterFreq;
  filt.Q.value = 0.7;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(gain, when + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  src.connect(filt);
  filt.connect(g);
  g.connect(c.destination);
  src.start(when);
  src.stop(when + duration + 0.05);
}

function tone(
  c: AudioContext,
  freq: number,
  duration: number,
  gain: number,
  when: number,
  type: OscillatorType = 'sine',
): void {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, when);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(gain, when + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  o.connect(g);
  g.connect(c.destination);
  o.start(when);
  o.stop(when + duration + 0.02);
}

export const gameAudio = {
  async ensureUnlocked(): Promise<void> {
    await resume();
  },

  shuffle(manual: boolean): void {
    if (!isSfxEnabled()) return;
    const c = ac();
    if (!c) return;
    const t = now();
    const g = manual ? 0.09 : 0.035;
    noiseBurst(c, manual ? 0.09 : 0.055, g, manual ? 1400 : 900, t);
    if (manual) {
      tone(c, 180, 0.06, 0.04, t + 0.02, 'triangle');
    }
  },

  cashGain(amount: number, manual: boolean): void {
    if (!isSfxEnabled() || amount <= 0) return;
    const c = ac();
    if (!c) return;
    const t = now();
    const loud = Math.min(0.12, 0.035 + Math.log10(1 + amount / 500) * 0.028);
    const g = manual ? loud : loud * 0.55;
    tone(c, 660, 0.07, g * 0.9, t, 'sine');
    tone(c, 880, 0.09, g * 0.5, t + 0.04, 'sine');
  },

  purchase(): void {
    if (!isSfxEnabled()) return;
    const c = ac();
    if (!c) return;
    const t = now();
    tone(c, 520, 0.05, 0.055, t, 'square');
    tone(c, 390, 0.06, 0.03, t + 0.03, 'square');
  },

  coinSpin(): void {
    if (!isSfxEnabled()) return;
    const c = ac();
    if (!c) return;
    const t = now();
    noiseBurst(c, 0.14, 0.06, 2000, t);
    for (let i = 0; i < 6; i++) {
      tone(c, 300 + i * 80, 0.04, 0.025, t + i * 0.028, 'triangle');
    }
  },

  coinWin(): void {
    if (!isSfxEnabled()) return;
    const c = ac();
    if (!c) return;
    const t = now();
    tone(c, 523, 0.1, 0.08, t, 'sine');
    tone(c, 659, 0.1, 0.06, t + 0.08, 'sine');
    tone(c, 784, 0.14, 0.055, t + 0.16, 'sine');
  },

  coinLose(): void {
    if (!isSfxEnabled()) return;
    const c = ac();
    if (!c) return;
    const t = now();
    tone(c, 220, 0.12, 0.07, t, 'sawtooth');
    tone(c, 165, 0.15, 0.045, t + 0.07, 'sawtooth');
  },
};

/** Wire bus listeners + one-shot AudioContext unlock. */
export function attachGameAudio(state: GameState): void {
  const unlock = () => {
    void gameAudio.ensureUnlocked();
    document.removeEventListener('pointerdown', unlock);
  };
  document.addEventListener('pointerdown', unlock, { passive: true });

  state.events.on('shuffleBatch', (p) => {
    gameAudio.shuffle(p.manual);
    if (p.totalGained > 0) gameAudio.cashGain(p.totalGained, p.manual);
  });
  state.events.on('purchase', () => gameAudio.purchase());
}
