/**
 * Cues: the longer sounds that mark a moment (a mission done, the Rush Hour
 * crowd running in). Everything is made from oscillators and noise as it
 * plays, so there are no audio files and nothing to license.
 *
 * This file only knows how each one sounds. When they play, and what happens
 * when several land together, is in gameAudio.ts.
 */

export type CueId =
  | 'step' | 'mission' | 'weekly' | 'achievement'
  | 'rushStart' | 'rushEnd' | 'warm' | 'hotCall' | 'hotClaim'
  | 'visitor' | 'hired' | 'unlock' | 'table' | 'tableUp'
  | 'handUp' | 'rareHand' | 'tips'
  | 'challengeStart' | 'challengeWin' | 'challengeFail'
  | 'charm' | 'charmBig' | 'party' | 'jackpot' | 'royal'
  | 'welcome' | 'cashout';

export interface Cue {
  /** Shown on the test buttons. */
  name: string;
  /** Higher ranks win when moments land together. 3 and up wait their turn
   *  rather than being dropped. */
  rank: 1 | 2 | 3 | 4 | 5;
  /** Seconds before another cue of the same or a lower rank may start.
   *  A long tail (footsteps) can carry on under the next one. */
  busy: number;
  /** Seconds before this same cue may play again. */
  gap?: number;
  /** How long it sounds for. */
  length: number;
  play: (k: Kit) => void;
}

/** Sits the cues a few dB over the background music at its default volume. */
const LEVEL = 1.7;

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
/** Two seconds of white noise, made once per context. */
export function noiseBuffer(c: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(c);
  if (!b) {
    b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBuffers.set(c, b);
  }
  return b;
}

/** The instruments. Times are seconds from the start of the cue. */
export class Kit {
  /** Nudges the pitch of the whole cue, so repeats aren't identical. */
  private readonly bend = rnd(0.985, 1.015);

  constructor(
    private readonly c: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly t0: number,
  ) {}

  private env(at: number, attack: number, dur: number, gain: number, pan = 0): GainNode {
    const g = this.c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain * LEVEL, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(dur, attack + 0.01));
    if (pan && this.c.createStereoPanner) {
      const p = this.c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(this.out);
    } else g.connect(this.out);
    return g;
  }

  tone(freq: number, at: number, dur: number, gain: number, type: OscillatorType = 'sine', to = freq): void {
    const t = this.t0 + at;
    const o = this.c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq * this.bend, t);
    if (to !== freq) o.frequency.exponentialRampToValueAtTime(to * this.bend, t + dur);
    o.connect(this.env(t, 0.008, dur, gain));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** A struck bell: the note plus the slightly sour overtones real bells have. */
  bell(freq: number, at: number, dur: number, gain: number): void {
    this.tone(freq, at, dur * 1.6, gain);
    this.tone(freq * 2.01, at, dur, gain * 0.4);
    this.tone(freq * 2.76, at, dur * 0.55, gain * 0.25);
    this.tone(freq * 5.4, at, dur * 0.2, gain * 0.16);
  }

  noise(at: number, dur: number, gain: number, o: {
    type?: BiquadFilterType; freq: number; to?: number; q?: number; attack?: number; pan?: number;
  }): void {
    const t = this.t0 + at;
    const src = this.c.createBufferSource();
    src.buffer = noiseBuffer(this.c);
    src.loop = true;
    const f = this.c.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.freq, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    f.Q.value = o.q ?? 0.8;
    src.connect(f).connect(this.env(t, o.attack ?? 0.003, dur, gain, o.pan));
    src.start(t, rnd(0, 1.5));
    src.stop(t + dur + 0.02);
  }

  /** Cards sprung off a thumb: a run of tiny flicks that speeds up, then the
   *  two halves falling together. */
  riffle(at: number, cards: number, dur: number, gain: number): void {
    for (let i = 0; i < cards; i++) {
      const f = i / cards;
      const when = at + dur * (1 - (1 - f) ** 1.5) + rnd(0, 0.004);
      this.noise(when, 0.022, gain * rnd(0.6, 1), { freq: rnd(2200, 3000) + f * 1400, q: 1.4, pan: i % 2 ? 0.25 : -0.25 });
    }
    this.noise(at + dur, 0.09, gain * 0.8, { freq: 1500, to: 700, q: 0.7 });
  }

  /** Feet on a casino floor. `from`/`to` set how loud the crowd starts and ends. */
  footsteps(at: number, dur: number, perSec: number, from: number, to: number): void {
    const n = Math.round(dur * perSec);
    for (let i = 0; i < n; i++) {
      const f = i / n;
      const when = at + f * dur + rnd(0, 0.7 / perSec);
      const g = (from + (to - from) * f) * rnd(0.55, 1);
      const pan = rnd(-0.7, 0.7);
      // Heel, then a lighter toe (high enough for phone speakers).
      this.noise(when, 0.07, g, { type: 'lowpass', freq: rnd(380, 700), q: 1.2, pan });
      this.noise(when + 0.035, 0.03, g * 0.5, { freq: rnd(1000, 1900), q: 1, pan });
    }
  }

  /** A flame catching: a rush of warm air, then a few crackles. */
  flame(at: number, dur: number, gain: number, crackles = 6): void {
    this.noise(at, dur, gain, { freq: 180, to: 900, q: 0.6, attack: dur * 0.35 });
    this.noise(at, dur * 1.2, gain * 0.7, { type: 'lowpass', freq: 220, q: 0.7, attack: dur * 0.3 });
    for (let i = 0; i < crackles; i++) {
      this.noise(at + dur * rnd(0.3, 1.2), 0.012, gain * rnd(0.15, 0.45), { type: 'highpass', freq: rnd(1800, 4200), pan: rnd(-0.4, 0.4) });
    }
  }

  coins(at: number, n: number, spread: number, gain: number): void {
    for (let i = 0; i < n; i++) {
      const when = at + (i / n) * spread + rnd(0, 0.02);
      const f = rnd(2300, 3900);
      this.tone(f, when, 0.09, gain * rnd(0.5, 1));
      this.tone(f * 1.51, when, 0.05, gain * 0.4);
    }
  }

  /** Notes one after another. */
  run(notes: number[], at: number, step: number, dur: number, gain: number, type: OscillatorType = 'triangle'): void {
    notes.forEach((f, i) => this.tone(f, at + i * step, dur, gain, type));
  }

  chord(notes: number[], at: number, dur: number, gain: number, type: OscillatorType = 'triangle'): void {
    for (const f of notes) this.tone(f, at, dur, gain, type);
  }
}

const C5 = 523, D5 = 587, E5 = 659, G5 = 784, A5 = 880, C6 = 1047, D6 = 1175, E6 = 1319, G6 = 1568, C7 = 2093;

export const CUES: Record<CueId, Cue> = {
  step: { name: 'Next step done', rank: 2, busy: 0.6, length: 1.6, play: (k) => {
    k.riffle(0, 9, 0.16, 0.16);
    k.bell(G6, 0.2, 0.8, 0.08);
  } },
  mission: { name: 'Daily mission done', rank: 2, busy: 0.8, length: 1.8, play: (k) => {
    k.riffle(0, 12, 0.22, 0.17);
    k.bell(E6, 0.26, 0.5, 0.075);
    k.bell(A5 * 2, 0.38, 0.85, 0.075);
  } },
  weekly: { name: 'Weekly mission done', rank: 3, busy: 1.1, length: 2.2, play: (k) => {
    k.riffle(0, 14, 0.26, 0.18);
    k.bell(C6, 0.3, 0.5, 0.075);
    k.bell(E6, 0.42, 0.5, 0.075);
    k.bell(G6, 0.54, 1.1, 0.085);
  } },
  achievement: { name: 'Achievement won', rank: 3, busy: 1.3, length: 2.6, play: (k) => {
    // A full riffle and bridge, then a bright chord.
    k.riffle(0, 20, 0.36, 0.2);
    k.bell(G5, 0.42, 0.7, 0.06);
    k.bell(C6, 0.52, 0.8, 0.07);
    k.bell(E6, 0.62, 1.4, 0.08);
    k.chord([C5, E5, G5], 0.62, 1, 0.028);
  } },

  rushStart: { name: 'Rush Hour starts', rank: 4, busy: 1.5, length: 4.9, play: (k) => {
    // Three rings of the bell, the heat rolling over, and the crowd running in.
    for (let i = 0; i < 3; i++) k.bell(D6, i * 0.2, i === 2 ? 1.2 : 0.4, 0.085);
    k.flame(0.45, 1.3, 0.2, 10);
    k.footsteps(0.4, 1.6, 15, 0.08, 0.42);
    k.footsteps(2, 2.1, 15, 0.42, 0.07);
  } },
  rushEnd: { name: 'Rush Hour ends', rank: 1, busy: 0.5, length: 3.1, play: (k) => {
    k.bell(A5, 0, 0.7, 0.045);
    k.bell(D5, 0.22, 1, 0.045);
    k.footsteps(0.3, 2.2, 6, 0.2, 0.04);
  } },
  warm: { name: 'Popularity heating up', rank: 1, busy: 0.4, length: 1.5, play: (k) => k.flame(0, 0.7, 0.2, 5) },
  hotCall: { name: 'Hot table called', rank: 2, busy: 0.6, length: 1.8, play: (k) => {
    k.flame(0, 0.6, 0.16, 6);
    k.bell(E6, 0.12, 0.25, 0.065);
    k.bell(E6, 0.27, 0.8, 0.065);
  } },
  hotClaim: { name: 'Hot table claimed', rank: 2, busy: 0.6, length: 1.9, play: (k) => {
    k.flame(0, 0.9, 0.24, 12);
    k.run([C5, G5, C6], 0.12, 0.07, 0.3, 0.05);
  } },

  visitor: { name: 'Someone walks in', rank: 1, busy: 0.6, length: 2.1, play: (k) => {
    // The bell over the door, and one pair of shoes.
    k.bell(E6, 0, 0.6, 0.05);
    k.bell(C6, 0.16, 0.8, 0.05);
    k.footsteps(0.4, 1.1, 3.6, 0.2, 0.12);
  } },
  hired: { name: 'Manager hired', rank: 3, busy: 1, length: 2.1, play: (k) => {
    k.noise(0, 0.1, 0.35, { type: 'lowpass', freq: 500, q: 1 }); // the stamp
    k.tone(110, 0, 0.14, 0.14, 'sine', 60);
    k.run([G5, C6, E6], 0.18, 0.1, 0.35, 0.05);
    k.bell(G6, 0.48, 1, 0.065);
  } },
  unlock: { name: 'Something unlocked', rank: 2, busy: 0.6, length: 1.6, play: (k) => {
    // Key turns, then a sparkle.
    k.noise(0, 0.02, 0.24, { freq: 2600, q: 2 });
    k.noise(0.07, 0.03, 0.3, { freq: 1500, q: 2 });
    k.run([C6, E6, G6, C7], 0.14, 0.055, 0.4, 0.06);
  } },
  table: { name: 'New table opens', rank: 2, busy: 0.7, length: 1.8, play: (k) => {
    k.tone(120, 0, 0.18, 0.16, 'sine', 55); // set down on the carpet
    k.noise(0, 0.08, 0.22, { type: 'lowpass', freq: 420 });
    k.riffle(0.14, 14, 0.26, 0.18);
    k.bell(C6, 0.46, 0.7, 0.06);
  } },
  tableUp: { name: 'Table upgraded', rank: 3, busy: 0.9, length: 2.1, play: (k) => {
    k.riffle(0, 16, 0.28, 0.18);
    k.run([C5, E5, G5, C6], 0.26, 0.07, 0.3, 0.05);
    k.bell(E6, 0.56, 0.9, 0.065);
  } },

  handUp: { name: 'Hand Upgrade level', rank: 1, busy: 0.25, gap: 5, length: 0.9, play: (k) => {
    k.run([G5, D6], 0, 0.07, 0.3, 0.05);
  } },
  rareHand: { name: 'New straight flush found', rank: 1, busy: 0.4, gap: 5, length: 1.4, play: (k) => {
    k.run([E6, G6, C7], 0, 0.06, 0.3, 0.032, 'sine');
    k.noise(0.05, 0.5, 0.03, { type: 'highpass', freq: 6000, attack: 0.1 });
  } },
  tips: { name: 'Tip jar emptied', rank: 1, busy: 0.15, gap: 0.1, length: 1.1, play: (k) => k.coins(0, 8, 0.34, 0.055) },

  challengeStart: { name: 'Challenge or job starts', rank: 2, busy: 0.5, length: 1.6, play: (k) => {
    k.bell(A5, 0, 0.3, 0.08);
    k.bell(A5, 0.16, 0.9, 0.08);
  } },
  challengeWin: { name: 'Challenge or job done', rank: 3, busy: 1.2, length: 2.4, play: (k) => {
    k.run([G5, G5, G5, C6], 0, 0.11, 0.16, 0.06, 'square');
    k.chord([C6, E6, G6], 0.44, 0.9, 0.04);
    k.bell(C7, 0.44, 1.2, 0.04);
  } },
  challengeFail: { name: 'Challenge or job lost', rank: 2, busy: 0.6, length: 1.3, play: (k) => {
    k.tone(392, 0, 0.22, 0.075, 'triangle');
    k.tone(330, 0.18, 0.22, 0.075, 'triangle');
    k.tone(262, 0.36, 0.4, 0.075, 'triangle', 247);
  } },

  charm: { name: 'Reward box: charm', rank: 3, busy: 0.7, length: 1.6, play: (k) => {
    k.run([E5, A5, C6], 0, 0.07, 0.25, 0.05);
    k.bell(E6, 0.2, 0.8, 0.06);
  } },
  charmBig: { name: 'Reward box: rare charm', rank: 3, busy: 1.2, length: 2.5, play: (k) => {
    k.noise(0, 0.5, 0.08, { freq: 800, to: 5000, q: 0.8, attack: 0.35 });
    k.run([C5, E5, G5, C6, E6], 0.05, 0.07, 0.3, 0.05);
    k.chord([C6, E6, G6], 0.42, 1, 0.035);
    k.bell(C7, 0.42, 1.4, 0.05);
  } },
  party: { name: 'Milestone party', rank: 5, busy: 1.8, length: 3.1, play: (k) => {
    k.riffle(0, 24, 0.45, 0.2);
    k.run([G5, C6, E6], 0.45, 0.12, 0.2, 0.06, 'square');
    k.chord([C5, G5, C6, E6, G6], 0.83, 1.4, 0.034);
    k.bell(C7, 0.83, 1.6, 0.045);
    k.noise(0.83, 0.3, 0.1, { type: 'highpass', freq: 3000 });
  } },
  jackpot: { name: 'Jackpot', rank: 5, busy: 2.4, length: 3.7, play: (k) => {
    // The machine's bell rattles while the coins pour out.
    for (let i = 0; i < 12; i++) k.bell(i % 2 ? D6 : A5 * 1.5, i * 0.09, 0.22, 0.05);
    k.coins(0.5, 34, 2.2, 0.045);
    k.chord([C5, E5, G5, C6], 1.1, 1.6, 0.036);
  } },
  royal: { name: 'Royal Flush party', rank: 5, busy: 3.2, length: 4.7, play: (k) => {
    // Five cards land one by one, then the fanfare.
    [C5, D5, E5, G5, C6].forEach((f, i) => {
      k.noise(i * 0.17, 0.06, 0.24, { freq: 1800, q: 1 });
      k.tone(f, i * 0.17, 0.2, 0.06, 'triangle');
    });
    k.riffle(0.9, 22, 0.4, 0.2);
    k.run([G5, G5, C6], 1.35, 0.13, 0.14, 0.06, 'square');
    k.chord([C5, G5, C6, E6, G6], 1.75, 1.9, 0.038);
    k.bell(C7, 1.75, 2.2, 0.05);
    k.coins(1.9, 18, 1.4, 0.028);
  } },

  welcome: { name: 'Welcome back', rank: 3, busy: 1, length: 1.9, play: (k) => {
    k.run([G5, C6, E6], 0, 0.1, 0.6, 0.06);
    k.coins(0.3, 12, 0.7, 0.045);
  } },
  cashout: { name: 'Cash out', rank: 5, busy: 1.6, length: 2.9, play: (k) => {
    k.coins(0, 22, 0.9, 0.04);
    k.riffle(0.7, 24, 0.45, 0.2);
    k.bell(C6, 1.2, 1, 0.065);
    k.bell(G6, 1.32, 1.1, 0.065);
  } },
};

export const CUE_IDS = Object.keys(CUES) as CueId[];
