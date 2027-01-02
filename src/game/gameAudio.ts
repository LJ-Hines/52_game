/**
 * Lightweight SFX via Web Audio — no asset files. Which sounds are switched
 * on, and how loud, is in sfxSettings.ts. Unlocks AudioContext on first gesture.
 *
 * Two layers:
 *   blips   shuffles, payouts and buys: tiny, frequent, never queued
 *   cues    the sounds that mark a moment (cues.ts), one at a time
 *
 * Rules for cues, so they never pile up:
 *   - moments that land together play only the highest rank
 *   - one arriving while another is still busy is dropped, unless it outranks
 *     it (the old one fades out) or is rank 3+ (it waits its turn)
 *   - nothing plays while the game is hidden, or for a moment after coming
 *     back, when everything earned while away lands at once
 */
import type { GameState } from './state';
import { CUES, Kit, type CueId } from './cues';
import { isSfxEnabled, isSfxOn, onSfxChange, sfxLevel, type BlipId, type SfxId } from './sfxSettings';

let ctx: AudioContext | null = null;
/** Everything goes through the player's volume, then one limiter, so overlaps
 *  get no louder than one. */
let bus: GainNode | null = null;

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
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -8;
    limit.ratio.value = 12;
    limit.attack.value = 0.003;
    limit.release.value = 0.15;
    limit.connect(ctx.destination);
    bus = ctx.createGain();
    bus.gain.value = sfxLevel();
    bus.connect(limit);
  }
  return ctx;
}

onSfxChange(() => {
  if (ctx && bus) bus.gain.setTargetAtTime(sfxLevel(), ctx.currentTime, 0.02);
});

async function resume(): Promise<AudioContext | null> {
  const c = ac();
  if (!c) return null;
  if (c.state !== 'running') {
    try {
      await c.resume();
    } catch { /* ignore */ }
  }
  return c;
}

function now(): number {
  return ac()?.currentTime ?? 0;
}

/** A context for a blip, or null when it should stay silent. On a paused
 *  context sounds would be held back and all go off together later. */
function live(id: BlipId): AudioContext | null {
  if (!isSfxOn(id) || hushed()) return null;
  const c = ac();
  return c?.state === 'running' ? c : null;
}

/** Small pitch changes, so sounds heard thousands of times stay easy on the ear. */
const vary = (): number => 0.95 + Math.random() * 0.1;

// ── Quiet spells ─────────────────────────────────────────────────────
let muted = false;
let quietUntil = 0;
/** How long after coming back before moments make a sound again. */
const RETURN_QUIET_MS = 1200;

/** True while hidden, catching up on time away, or only just back. */
export const hushed = (): boolean => muted || document.hidden || performance.now() < quietUntil;

/** Silence while the game catches up on time away, and just after. */
export function setCatchingUp(on: boolean): void {
  muted = on;
  if (on) waiting = null;
  else quietUntil = performance.now() + RETURN_QUIET_MS;
}

/** Buys made by the Automation Desk don't get the big sounds. */
let automating = false;
export function setAutomating(on: boolean): void { automating = on; }
export function isAutomating(): boolean { return automating; }

// ── Cues ─────────────────────────────────────────────────────────────
interface PlayingCue { rank: number; until: number; gain: GainNode }
let playing: PlayingCue | null = null;
/** Best cue asked for in this instant, played once the instant is over. */
let batch: CueId | null = null;
/** One rank 3+ cue waiting for the current one to finish. */
let waiting: { id: CueId; since: number } | null = null;
const lastPlayed = new Map<CueId, number>();
const BATCH_MS = 40;
const MAX_WAIT_MS = 3000;

/** Mark a moment. Safe to call as often as things happen. */
export function cue(id: CueId): void {
  // Checked first, so a sound that's switched off never silences another.
  if (!isSfxOn(id) || hushed()) return;
  if (batch) {
    if (CUES[id].rank > CUES[batch].rank) batch = id;
    return;
  }
  batch = id;
  window.setTimeout(() => {
    const best = batch!;
    batch = null;
    admit(best);
  }, BATCH_MS);
}

function admit(id: CueId): void {
  const t = performance.now();
  const def = CUES[id];
  if (def.gap && t - (lastPlayed.get(id) ?? -Infinity) < def.gap * 1000) return;
  if (playing && t < playing.until && def.rank <= playing.rank) {
    if (def.rank >= 3 && (!waiting || def.rank > CUES[waiting.id].rank)) {
      if (!waiting) window.setTimeout(playWaiting, playing.until - t);
      waiting = { id, since: t };
    }
    return;
  }
  void start(id);
}

function playWaiting(): void {
  const w = waiting;
  if (!w) return;
  const t = performance.now();
  // Something bigger took over in the meantime: wait for that instead.
  if (playing && t < playing.until && t - w.since < MAX_WAIT_MS) {
    window.setTimeout(playWaiting, playing.until - t);
    return;
  }
  waiting = null;
  if (t - w.since < MAX_WAIT_MS && !hushed() && isSfxOn(w.id)) void start(w.id);
}

/** Play a cue now, over whatever else is going on. */
function start(id: CueId): void {
  const c = ac();
  if (c?.state === 'running') { begin(id, c); return; }
  // Still waking up (the tap on PLAY): give it a moment, then let it go.
  const asked = performance.now();
  void resume().then((r) => {
    if (r?.state === 'running' && performance.now() - asked < 500) begin(id, r);
  });
}

function begin(id: CueId, c: AudioContext): void {
  if (!bus) return;
  const def = CUES[id];
  const t = performance.now();
  // Cut short: fade the old one out. Finished: let its tail ring on.
  if (playing && t < playing.until) playing.gain.gain.setTargetAtTime(0, c.currentTime, 0.05);
  const gain = c.createGain();
  gain.connect(bus);
  playing = { rank: def.rank, until: t + def.busy * 1000, gain };
  lastPlayed.set(id, t);
  def.play(new Kit(c, gain, c.currentTime + 0.01));
  window.setTimeout(() => gain.disconnect(), (def.length + 1) * 1000);
}

/** For pop-ups and parties: plays at once, even just after coming back,
 *  unless something bigger is sounding. */
export function cueNow(id: CueId): void {
  if (!isSfxOn(id) || document.hidden) return;
  if (playing && performance.now() < playing.until && playing.rank > CUES[id].rank) return;
  start(id);
}

/** For the test buttons: always plays, cutting off the last one. */
export function previewCue(id: CueId): void {
  waiting = null;
  if (playing) playing.until = Infinity;
  start(id);
}

/** For the switches in Stats: what this sound is like, if sound is on. */
export async function sampleSfx(id: SfxId): Promise<void> {
  if (!isSfxOn(id)) return;
  if (id in CUES) { previewCue(id as CueId); return; }
  await resume();
  BLIP_SAMPLES[id as BlipId]();
}
const BLIP_SAMPLES: Record<BlipId, () => void> = {
  shuffle: () => gameAudio.shuffle(true),
  autoShuffle: () => gameAudio.shuffle(false),
  cash: () => gameAudio.cashGain(500, true),
  buy: () => gameAudio.purchase(),
  betSpin: () => gameAudio.coinSpin(),
  betWin: () => gameAudio.coinWin(),
  betLose: () => gameAudio.coinLose(),
  boxSpin: () => { spinTicks([0, 0.06, 0.13, 0.22, 0.34, 0.5, 0.72]); },
};

/** Ticks of a prize strip rolling past, at these times (seconds from now).
 *  Returns a stop function for when the player skips the spin. */
export function spinTicks(times: number[]): () => void {
  const c = live('boxSpin');
  if (!c || !bus) return () => {};
  const gain = c.createGain();
  gain.connect(bus);
  const kit = new Kit(c, gain, c.currentTime);
  for (const t of times) {
    kit.noise(t, 0.018, 0.14, { freq: 2600, q: 2.5 });
    kit.tone(1250, t, 0.022, 0.02, 'square');
  }
  return () => {
    gain.gain.setValueAtTime(0, c.currentTime);
    window.setTimeout(() => gain.disconnect(), 6000);
  };
}

/** Auto-Shuffle can deal many times at once; one sound covers them. */
const BLIP_GAP_MS = 45;
const lastBlip: Record<string, number> = {};
function tooSoon(kind: string): boolean {
  const t = performance.now();
  if (t - (lastBlip[kind] ?? -Infinity) < BLIP_GAP_MS) return true;
  lastBlip[kind] = t;
  return false;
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
  g.connect(bus ?? c.destination);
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
  g.connect(bus ?? c.destination);
  o.start(when);
  o.stop(when + duration + 0.02);
}

export const gameAudio = {
  async ensureUnlocked(): Promise<void> {
    await resume();
  },

  shuffle(manual: boolean): void {
    if (!manual && tooSoon('shuffle')) return;
    const c = live(manual ? 'shuffle' : 'autoShuffle');
    if (!c) return;
    const t = now();
    const g = manual ? 0.09 : 0.035;
    noiseBurst(c, manual ? 0.09 : 0.055, g, (manual ? 1400 : 900) * vary(), t);
    if (manual) {
      tone(c, 180, 0.06, 0.04, t + 0.02, 'triangle');
    }
  },

  cashGain(amount: number, manual: boolean): void {
    if (amount <= 0 || (!manual && tooSoon('cash'))) return;
    const c = live('cash');
    if (!c) return;
    const v = vary();
    const t = now();
    const loud = Math.min(0.12, 0.035 + Math.log10(1 + amount / 500) * 0.028);
    const g = manual ? loud : loud * 0.55;
    tone(c, 660 * v, 0.07, g * 0.9, t, 'sine');
    tone(c, 880 * v, 0.09, g * 0.5, t + 0.04, 'sine');
  },

  purchase(): void {
    if (tooSoon('purchase')) return;
    const c = live('buy');
    if (!c) return;
    const t = now();
    tone(c, 520, 0.05, 0.055, t, 'square');
    tone(c, 390, 0.06, 0.03, t + 0.03, 'square');
  },

  coinSpin(): void {
    const c = live('betSpin');
    if (!c) return;
    const t = now();
    noiseBurst(c, 0.14, 0.06, 2000, t);
    for (let i = 0; i < 6; i++) {
      tone(c, 300 + i * 80, 0.04, 0.025, t + i * 0.028, 'triangle');
    }
  },

  /** One small tick: a card sliding past, a light moving on. */
  coinTick(): void {
    const c = live('betSpin');
    if (!c) return;
    noiseBurst(c, 0.03, 0.05, 2600, now());
  },

  coinWin(): void {
    const c = live('betWin');
    if (!c) return;
    const t = now();
    tone(c, 523, 0.1, 0.08, t, 'sine');
    tone(c, 659, 0.1, 0.06, t + 0.08, 'sine');
    tone(c, 784, 0.14, 0.055, t + 0.16, 'sine');
  },

  coinLose(): void {
    const c = live('betLose');
    if (!c) return;
    const t = now();
    tone(c, 220, 0.12, 0.07, t, 'sawtooth');
    tone(c, 165, 0.15, 0.045, t + 0.07, 'sawtooth');
  },
};

/** The sound for something bought: most get the small blip. */
function purchaseCue(kind: string): CueId | 'blip' | null {
  if (kind.startsWith('staff_')) return 'hired';
  if (kind.startsWith('table_upgrade_')) return 'tableUp';
  if (kind.startsWith('angel_') || kind === 'talent_reset') return 'unlock';
  switch (kind) {
    case 'table': return 'table';
    case 'auto_shuffle': case 'combo_unlock': case 'night_safe': case 'valet': case 'tip_jar': case 'lucky_slot':
    case 'premium_theme': case 'forge':
      return 'unlock';
    case 'challenge': return null; // the challenge event has its own
    default: return 'blip';
  }
}

/** Wire bus listeners + the AudioContext unlock. Call from a tap or click. */
export function attachGameAudio(state: GameState): void {
  // Browsers keep sound off until a tap or key, and phones can take it away
  // again (a call, the lock screen), so this stays on for good.
  const unlock = (): void => { if (isSfxEnabled() && ctx?.state !== 'running') void resume(); };
  document.addEventListener('pointerdown', unlock, { passive: true });
  document.addEventListener('pointerup', unlock, { passive: true });
  document.addEventListener('keydown', unlock);
  unlock();

  const { events } = state;
  events.on('shuffleBatch', (p) => {
    gameAudio.shuffle(p.manual);
    if (p.totalGained > 0) gameAudio.cashGain(p.totalGained, p.manual);
  });
  events.on('purchase', ({ kind }) => {
    const c = purchaseCue(kind);
    if (c === 'blip' || (c && automating)) gameAudio.purchase();
    else if (c) cue(c);
  });
  events.on('achievement', () => cue('achievement'));
  events.on('dailyComplete', ({ kind }) => cue(kind === 'weekly' ? 'weekly' : 'mission'));
  events.on('handUpgradeTier', () => cue('handUp'));
  events.on('handDiscovered', ({ type }) => { if (type === 'Straight Flush' || type === 'Royal Flush') cue('rareHand'); });
  events.on('tipsCollected', () => cue('tips'));
  events.on('rushHour', ({ phase }) => cue(phase === 'start' ? 'rushStart' : phase === 'end' ? 'rushEnd' : 'warm'));
  events.on('hotTable', ({ phase }) => cue(phase === 'call' ? 'hotCall' : 'hotClaim'));
  events.on('visitor', ({ phase }) => { if (phase === 'arriving') cue('visitor'); });
  const contest = ({ phase }: { phase: 'start' | 'complete' | 'fail' }): void => {
    if (phase === 'start' && automating) return;
    cue(phase === 'start' ? 'challengeStart' : phase === 'complete' ? 'challengeWin' : 'challengeFail');
  };
  events.on('challenge', contest);
  events.on('trial', contest);
  events.on('bounty', () => cue('challengeWin'));
  events.on('push', ({ phase }) => { if (phase === 'mission') cue('mission'); });
  events.on('wanted', ({ left }) => { if (left === 0) cue('challengeWin'); });
  events.on('houseRule', ({ phase }) => { if (phase === 'start') cue('challengeStart'); });
  events.on('cashout', () => cue('cashout'));
}
