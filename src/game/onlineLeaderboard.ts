/**
 * Online leaderboard client — talks to the Netlify Function in
 * netlify/functions/leaderboard.mts.
 *
 * - Sends this player's lifetime $, lifetime shuffles and unique shuffles
 *   every ten minutes while they change, and on leaving, cashing out or
 *   opening the board. Every post costs Netlify credits, so keep them rare.
 * - Reads the shared board for the Hall of Fame tab, and the weekly scores
 *   for the recap (ui/WeeklyRecap.ts).
 * - Every half hour, sends a sample of the six-card starts dealt here along
 *   with the numbers, and reads everyone else's (game/shuffleMatch.ts).
 *
 * Where it points:
 *   - Served from a website (Netlify, any domain): the same site's /api.
 *   - Anywhere else (the single-file playtest .html, the .exe, `npm run dev`):
 *     the live site below.
 * `VITE_LEADERBOARD_URL` overrides both.
 *
 * Dev builds only read the board; they never post, so dev cheats can't
 * land on the shared board.
 */
import { forgetStarts, setOtherStarts, unsentStarts, type PlayerStarts } from './shuffleMatch';
import type { GameState } from './state';

/** Goes with every post: the server ignores games from before the board was
 *  last cleared. Same number as SEASON in netlify/functions/leaderboard.mts. */
const SEASON = 3;

export const LIVE_SITE = 'https://52factorial.netlify.app';

/** Lifetime shuffles are still posted and stored, but have no board: they
 *  come out almost the same as unique shuffles. */
export type OnlineBoard = 'lifetime' | 'unique';

export interface OnlinePlayer {
  /** Public id (a hash of the private clientId). */
  id: string;
  name: string;
  lifetime: number;
  shuffles: number;
  unique: number;
  ts: number;
}

export interface OnlineTotals {
  players: number;
  lifetime: number;
  shuffles: number;
  unique: number;
}

export interface OnlineSnapshot {
  players: OnlinePlayer[];
  totals: OnlineTotals;
  at: number;
}

/** One player's week: uniques found, and the most one run made. */
export interface WeekPlayer {
  id: string;
  name: string;
  unique: number;
  run: number;
  ts: number;
}

export interface WeekScores {
  /** The Monday it started on, e.g. "2026-12-21". */
  key: string;
  start: number;
  end: number;
  players: WeekPlayer[];
}

export interface WeeklySnapshot {
  at: number;
  current: WeekScores;
  last: WeekScores;
}

const SUBMIT_EVERY_MS = 10 * 60_000;
/** Just under three posts, so a post a second early doesn't put it off to the fourth. */
const STARTS_EVERY_MS = 29 * 60_000;
/** Opening the Hall of Fame posts sooner, so the board has this player's latest. */
export const BOARD_GAP_MS = 60_000;
/** So does hiding the tab (phones often close a hidden game without telling it),
 *  but not each time someone flicks between apps. */
const HIDE_GAP_MS = 2 * 60_000;
/** After a post that failed. */
const RETRY_MS = 60_000;
const ME_KEY = '52game:leaderboard:online-id';

function endpoint(): string {
  const override = import.meta.env.VITE_LEADERBOARD_URL as string | undefined;
  if (override) return override;
  const { protocol, hostname } = location;
  const onWebsite = protocol === 'https:' && hostname !== 'localhost' && hostname !== '127.0.0.1';
  return onWebsite ? '/api/leaderboard' : `${LIVE_SITE}/api/leaderboard`;
}

/** Posting is on for real builds (the website, playtest .html and .exe). */
// Guarded so the node balance sims (no Vite env) can import this module.
export const canSubmit = typeof import.meta.env !== 'undefined' && import.meta.env.PROD === true;

// ── Who am I on the board ─────────────────────────────────────────────
// The server answers each post with our public id; remember it (tied to
// the clientId, so importing another save string doesn't mix them up).
export function myPublicId(clientId: string): string | null {
  try {
    const raw = localStorage.getItem(ME_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { clientId?: string; id?: string };
    return v.clientId === clientId && typeof v.id === 'string' ? v.id : null;
  } catch {
    return null;
  }
}

function rememberId(clientId: string, id: string): void {
  try { localStorage.setItem(ME_KEY, JSON.stringify({ clientId, id })); } catch { /* storage full */ }
}

// ── Submitting ────────────────────────────────────────────────────────
let lastSentAt = 0;
let lastSentKey = '';
let inFlight = false;
/** The first starts go two minutes in. */
let startsSentAt = Date.now() - STARTS_EVERY_MS + 2 * 60_000;

function payload(state: GameState) {
  return {
    season: SEASON,
    clientId: state.profile.clientId,
    name: state.profile.displayName,
    lifetime: Math.floor(state.stats.lifetimeMoney),
    shuffles: state.stats.totalShuffles,
    unique: state.shuffleArchive.uniqueCount,
    run: Math.max(0, Math.floor(state.stats.runMoney)),
    runStart: state.runStartedAt,
  };
}

/** The last numbers of a run that was cashed out, until they reach the board. */
let runEnd: ReturnType<typeof payload> | null = null;

/**
 * Call just before a cash-out resets the run. Its final money counts for the
 * weekly board, so if this post can't go through, the next one sends it.
 */
export function submitRunEnd(state: GameState): void {
  if (!canSubmit) return;
  const end = payload(state);
  // Several runs ended offline: the biggest is the one that can score.
  if (!runEnd || end.run >= runEnd.run) runEnd = end;
  void submitScores(state, { gapMs: 0 });
}

/**
 * Send this player's numbers if they changed and the last send was at least
 * `gapMs` ago. Never throws; the board just misses an update.
 */
export async function submitScores(played: GameState, opts: { gapMs?: number; keepalive?: boolean } = {}): Promise<void> {
  if (!canSubmit || inFlight) return;
  // During a bonus run the numbers that count are the real casino's.
  const latest = payload(played.home ?? played);
  // A finished run goes first, under the name the player has now.
  const ended = runEnd;
  const body = ended ? { ...ended, name: latest.name } : latest;
  if (body.shuffles <= 0) return; // nothing worth posting yet
  const key = JSON.stringify(body);
  const now = Date.now();
  if (key === lastSentKey) {
    if (ended) runEnd = null; // the board has it already
    return;
  }
  if (now - lastSentAt < (opts.gapMs ?? SUBMIT_EVERY_MS)) return;
  lastSentAt = now;
  let sent = false;
  inFlight = true;
  const starts = now - startsSentAt >= STARTS_EVERY_MS ? unsentStarts() : '';
  try {
    const res = await fetch(endpoint(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: starts ? JSON.stringify({ ...body, starts }) : key,
      keepalive: !!opts.keepalive,
    });
    if (res.ok) {
      sent = true;
      lastSentKey = key;
      if (runEnd === ended) runEnd = null;
      if (starts) {
        startsSentAt = now;
        forgetStarts(starts);
      }
      const data = (await res.json().catch(() => null)) as { id?: string } | null;
      if (data?.id) rememberId(body.clientId, data.id);
    }
  } catch {
    // Offline or the site is down.
  } finally {
    if (!sent) lastSentAt = now - SUBMIT_EVERY_MS + RETRY_MS;
    inFlight = false;
  }
}

/** Post once more when the player closes the game or hides its tab. */
export function installExitFlush(state: GameState): void {
  if (!canSubmit) return;
  const flush = (gapMs: number): void => { void submitScores(state, { gapMs, keepalive: true }); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(HIDE_GAP_MS); });
  window.addEventListener('pagehide', () => flush(0));
}

// ── Reading ───────────────────────────────────────────────────────────
let cache: OnlineSnapshot | null = null;

export function cachedBoard(): OnlineSnapshot | null {
  return cache;
}

/**
 * Everyone's unique shuffles added up, with this player's finds since the
 * board was last read on top, so it grows as they play. Null until it's read.
 */
export function sharedTotal(played: GameState): number | null {
  if (!cache) return null;
  const real = played.home ?? played;
  const id = myPublicId(real.profile.clientId);
  const counted = (id && cache.players.find((p) => p.id === id)?.unique) || 0;
  return cache.totals.unique + Math.max(0, real.shuffleArchive.uniqueCount - counted);
}

export async function fetchBoard(): Promise<OnlineSnapshot> {
  // A 10-second bucket keeps the CDN cache useful and steps around any
  // old service worker that still caches GETs.
  const url = `${endpoint()}?v=${Math.floor(Date.now() / 10_000)}`;
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`leaderboard ${res.status}`);
  const data = (await res.json()) as OnlineSnapshot;
  if (!data || !Array.isArray(data.players) || !data.totals) throw new Error('leaderboard: bad reply');
  cache = data;
  return data;
}

/** Read the other players' six-card starts, to match this player's deals against. */
export async function fetchStarts(state: GameState): Promise<void> {
  // The same address all hour, so a reload uses the browser's copy.
  const res = await fetch(`${endpoint()}/starts?v=${Math.floor(Date.now() / 3_600_000)}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`starts ${res.status}`);
  const data = (await res.json()) as { players?: PlayerStarts[] };
  if (!Array.isArray(data?.players)) throw new Error('starts: bad reply');
  setOtherStarts(data.players, myPublicId(state.profile.clientId));
}

let weekly: WeeklySnapshot | null = null;
/** When the week in `weekly` ends, by this device's clock. */
let weeklyEndsAt = 0;

/** The weekly scores, or null if they were never read or the week has since turned over. */
export function cachedWeekly(): WeeklySnapshot | null {
  return Date.now() < weeklyEndsAt ? weekly : null;
}

export async function fetchWeekly(): Promise<WeeklySnapshot> {
  const res = await fetch(`${endpoint()}/weekly?v=${Math.floor(Date.now() / 10_000)}`, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`weekly ${res.status}`);
  const data = (await res.json()) as WeeklySnapshot;
  if (!Array.isArray(data?.current?.players) || !Array.isArray(data.last?.players)) throw new Error('weekly: bad reply');
  weekly = data;
  weeklyEndsAt = Date.now() + (data.current.end - data.at);
  return data;
}

/** Best first; on a tie, whoever got there first. */
export function sortedFor<K extends string, P extends Record<K, number> & { ts: number }>(board: K, players: P[]): P[] {
  return [...players].sort((a, b) => b[board] - a[board] || a.ts - b.ts);
}
