/**
 * Background music: three loops the player can tick on and off (Stats > Music).
 *
 *   one track ticked     it loops, with no gap
 *   several ticked       they take turns, each playing once through and then
 *                        crossfading into the next
 *   none ticked          music switches itself off
 *
 * A track is only downloaded when it is about to play (about 1 MB each).
 * Music pauses while the game is hidden (another tab, locked phone) and picks
 * up where it was. It has its own AudioContext so that pausing it never
 * touches the sound effects. Settings are per device, like the sound switch.
 *
 * The files are made by scripts/make-music.py. Each has half a second of
 * overlap at both ends, so looping from LOOP_START for exactly `seconds` is
 * seamless even though MP3 decoders pad or trim the ends differently.
 */
import lofiUrl from '../assets/music/lofi-52.mp3';
import jazzUrl from '../assets/music/jazzy-casino.mp3';
import chipUrl from '../assets/music/chiptown.mp3';

export interface Track { id: string; name: string; url: string; seconds: number }

export const TRACKS: readonly Track[] = [
  { id: 'lofi-52', name: 'Lo-fi 52', url: lofiUrl, seconds: 126.315782 },
  { id: 'jazzy-casino', name: 'Jazzy Casino', url: jazzUrl, seconds: 111.304354 },
  { id: 'chiptown', name: 'Chiptown', url: chipUrl, seconds: 120 },
];

const ON_KEY = '52game:music';
/** Ids of the tracks switched OFF, so a track added later starts ticked. */
const SKIP_KEY = '52game:music-skip';
const VOLUME_KEY = '52game:music-volume';

const LOOP_START = 0.5;
/** Crossfade between two tracks taking turns. */
const FADE_S = 2.5;
/** Fade when the player switches something. */
const QUICK_FADE_S = 0.4;
/** Fetch the next track this long before it is needed. */
const PRELOAD_S = 25;
const RETRY_MS = 20_000;

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
}

let on = read(ON_KEY) !== '0';
const skipped = new Set((read(SKIP_KEY) ?? '').split(',').filter((id) => TRACKS.some((t) => t.id === id)));
let volume = clampVolume(Number(read(VOLUME_KEY) ?? 50));

function clampVolume(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 50;
}

interface Playing { track: Track; src: AudioBufferSourceNode; gain: GainNode; startedAt: number }

let started = false;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let now: Playing | null = null;
/** Decoded tracks. Big in memory, so only the current and next are kept. */
const buffers = new Map<string, AudioBuffer>();
const loading = new Set<string>();
const retryAt = new Map<string, number>();
const listeners = new Set<() => void>();

const picked = (): Track[] => TRACKS.filter((t) => !skipped.has(t.id));
const changed = (): void => { for (const fn of listeners) fn(); };

// ── Settings ─────────────────────────────────────────────────────────
export const isMusicOn = (): boolean => on;
export const isTrackOn = (id: string): boolean => !skipped.has(id);
export const getMusicVolume = (): number => volume;
/** The track being heard now, if any. */
export const playingTrack = (): string | null => now?.track.id ?? null;

export function onMusicChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function setMusicOn(next: boolean): void {
  on = next;
  // Switching on with nothing ticked would be silence: tick everything.
  if (on && !picked().length) { skipped.clear(); write(SKIP_KEY, ''); }
  write(ON_KEY, on ? '1' : '0');
  sync();
  changed();
}

export function setTrackOn(id: string, next: boolean): void {
  const wasEmpty = !picked().length;
  if (next) skipped.delete(id); else skipped.add(id);
  write(SKIP_KEY, [...skipped].join(','));
  if (!picked().length) on = false;
  else if (wasEmpty) on = true;
  write(ON_KEY, on ? '1' : '0');
  sync();
  changed();
}

export function setMusicVolume(next: number): void {
  volume = clampVolume(next);
  write(VOLUME_KEY, String(volume));
  if (ctx && master) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.03);
  changed();
}

/** Squared, so the slider feels even to the ear. */
const level = (): number => (volume / 100) ** 2;

// ── Player ───────────────────────────────────────────────────────────
/** Call from a tap or click (PLAY): browsers keep sound off until then. */
export function startMusic(): void {
  if (started) return;
  started = true;
  document.addEventListener('visibilitychange', sync);
  // If the browser held or interrupted the sound, the next tap or key frees it.
  const nudge = (): void => { if (ctx && ctx.state !== 'running') sync(); };
  document.addEventListener('pointerup', nudge, { passive: true });
  document.addEventListener('keydown', nudge);
  setInterval(tick, 500);
  sync();
}

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try { ctx = new Ctx(); } catch { return null; }
  master = ctx.createGain();
  master.gain.value = level();
  master.connect(ctx.destination);
  return ctx;
}

/** Match what is playing to the settings and to whether the game is on screen. */
function sync(): void {
  if (!started) return;
  if (!on) {
    stop(QUICK_FADE_S);
    buffers.clear();
    // Let the fade finish, then rest the audio hardware.
    setTimeout(() => { if (!on) void ctx?.suspend().catch(() => {}); }, QUICK_FADE_S * 1000 + 200);
    return;
  }
  const c = context();
  if (!c) return;
  if (document.hidden) { void c.suspend().catch(() => {}); return; }
  if (c.state !== 'running') void c.resume().catch(() => {});
  if (now && skipped.has(now.track.id)) {
    // Its box was unticked: move on to the next one that is ticked.
    const next = after(now.track);
    stop(QUICK_FADE_S);
    want(next);
  }
  tick();
}

/** The next ticked track in list order, wrapping round. */
function after(t: Track): Track {
  const i = TRACKS.indexOf(t);
  for (let k = 1; k <= TRACKS.length; k++) {
    const next = TRACKS[(i + k) % TRACKS.length]!;
    if (!skipped.has(next.id)) return next;
  }
  return t;
}

/** The track to start as soon as it has loaded, while nothing is playing. */
let wanted: Track | null = null;
function want(t: Track): void { wanted = t; }

function tick(): void {
  if (!on || !ctx || document.hidden) return;
  if (!now) {
    if (!wanted || skipped.has(wanted.id)) wanted = picked()[0] ?? null;
    if (!wanted) return;
    if (buffers.has(wanted.id)) { play(wanted, QUICK_FADE_S); return; }
    // Couldn't be fetched: try the next ticked one, and this one again later.
    if ((retryAt.get(wanted.id) ?? 0) > Date.now()) wanted = after(wanted);
    void load(wanted);
    return;
  }
  const next = after(now.track);
  if (next === now.track) return; // the only one ticked: it loops
  const left = now.track.seconds - ((ctx.currentTime - now.startedAt) % now.track.seconds);
  if (left > PRELOAD_S) return;
  // Not here in time (slow or no connection): this one simply goes round again.
  if (!buffers.has(next.id)) void load(next);
  else if (left <= FADE_S) play(next, FADE_S);
}

async function load(t: Track): Promise<void> {
  if (!ctx || loading.has(t.id) || buffers.has(t.id) || (retryAt.get(t.id) ?? 0) > Date.now()) return;
  loading.add(t.id);
  try {
    const res = await fetch(t.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    if (on && !skipped.has(t.id)) buffers.set(t.id, buf);
  } catch {
    retryAt.set(t.id, Date.now() + RETRY_MS);
  } finally {
    loading.delete(t.id);
  }
  tick();
}

function play(t: Track, fade: number): void {
  const buf = buffers.get(t.id);
  if (!ctx || !master || !buf) return;
  stop(fade);
  const gain = ctx.createGain();
  const at = ctx.currentTime;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(1, at + fade);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.loopStart = LOOP_START;
  src.loopEnd = LOOP_START + t.seconds;
  src.connect(gain).connect(master);
  src.start(at, LOOP_START);
  now = { track: t, src, gain, startedAt: at };
  wanted = null;
  for (const id of buffers.keys()) if (id !== t.id) buffers.delete(id);
  changed();
}

function stop(fade: number): void {
  if (!now || !ctx) return;
  const { src, gain } = now;
  const at = ctx.currentTime;
  const from = gain.gain.value;
  gain.gain.cancelScheduledValues(at);
  gain.gain.setValueAtTime(from, at);
  gain.gain.linearRampToValueAtTime(0, at + fade);
  src.stop(at + fade + 0.05);
  now = null;
  changed();
}
