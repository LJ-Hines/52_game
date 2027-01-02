/**
 * Today's Push for 52! — the reason to open the game every day.
 *
 *   Three missions a day, all things the player does themselves (Auto-Shuffle
 *   can't clear them), about 10 minutes in all. Finishing them deals the whole
 *   casino PUSH.boost times as fast for 24 hours, also while the game is
 *   closed, and adds PUSH.forGood to its speed for good. A missed day costs
 *   nothing.
 *
 * It opens with the first 12th table and stays open through cash-outs. The
 * Daily Hands, the weekly missions and the WANTED board are separate.
 *
 * The missions are dealt at local midnight, or when the game is next opened.
 * Which ones follows the date, leaving out what this casino can't do: a run
 * that has just begun has no Rush Hour. One a cash-out puts out of reach is
 * swapped for one that isn't.
 *
 * It also keeps what the shared total was when the player was last here
 * (`base`), so it can say what everyone has added since.
 *
 * DOM-free: ui/TodaysPush.ts draws it, attachPush listens to the game.
 */
import { chainAt } from './combo';
import { chainSpeedOf } from './comboLapse';
import { dateKeyFor, seededRng } from './dailyHands';
import { LESSONS } from './floorManager';
import { autoOwned } from './prestigePerks';
import { openHouse, rushUnlocked } from './rushHour';
import type { GameState } from './state';
import { TRIAL_IDS, TRIAL_TIERS } from './trials';

export const PUSH = {
  /** Opens with this many tables, for good. */
  tables: 12,
  missions: 3,
  /** Shuffle speed after a finished push… */
  boost: 2,
  /** …for this long by the clock, playing or not. A day finished early adds on. */
  boostMs: 24 * 3_600_000,
  /** Shuffle speed each finished day adds for good. */
  forGood: 0.01,
  /** Auto-Shuffle never goes faster than this, whatever the bonuses. */
  minIntervalMs: 100,
};

export type PushId = 'chain' | 'hands' | 'streak' | 'tour' | 'hot' | 'rush' | 'pit' | 'trial';

export interface PushDef {
  icon: string;
  goal: number;
  /** The mission in a few words; it has to fit a phone. */
  label: string;
  /** Where or how. */
  how: string;
  /** Can this casino do it right now? Stays true for the rest of a run. */
  open: (s: GameState) => boolean;
}

/** Shuffles by hand that count as a visit to a table. */
const VISIT = 40;
/** The chain multiplier to reach. Every player's cap is at least this. */
const CHAIN = 2;
const TOUR_TABLES = 4;

export const PUSH_MISSIONS: Record<PushId, PushDef> = {
  chain: {
    icon: '⛓', goal: CHAIN, label: `Reach a ×${CHAIN} shuffle chain`, how: 'Press SHUFFLE, never 3 seconds apart',
    open: (s) => s.shop.comboUnlocked,
  },
  hands: {
    icon: '☝', goal: 500, label: 'Press SHUFFLE 500 times', how: 'At any table, at your own pace',
    open: () => true,
  },
  streak: {
    icon: '⚡', goal: 200, label: 'Shuffle 200 times in a row', how: 'Without a 3-second break',
    open: (s) => s.shop.comboUnlocked,
  },
  tour: {
    icon: '♠', goal: TOUR_TABLES, label: `Deal at ${TOUR_TABLES} tables`, how: `Sit down and press SHUFFLE ${VISIT} times at each`,
    open: (s) => s.tables.length >= TOUR_TABLES,
  },
  hot: {
    icon: '♨', goal: 3, label: 'Catch 3 hot tables', how: 'Sit down when one is called',
    open: (s) => s.staff.floor && s.fmLessons.hot && s.tables.length >= LESSONS.hot,
  },
  rush: {
    icon: '★', goal: 1, label: 'See a Rush Hour through', how: 'Keep shuffling to fill popularity',
    open: (s) => rushUnlocked(s) && !openHouse(s),
  },
  pit: {
    icon: '◎', goal: 1, label: 'Win a Pit Boss job', how: 'Talk to him on the floor',
    // (Pit Boss Runs plays them by itself.)
    open: (s) => s.staff.pit && !autoOwned(s, 'pit'),
  },
  trial: {
    icon: '⏱', goal: 1, label: 'Play a Challenge', how: 'To the end, win or lose',
    open: (s) => s.challengesOpen && TRIAL_IDS.some((id) => s.trials.done[id] < TRIAL_TIERS),
  },
};
const PUSH_IDS = Object.keys(PUSH_MISSIONS) as PushId[];
/** One of these a day, and the rest from what goes on around the casino. */
const PRESSING: readonly PushId[] = ['chain', 'hands', 'streak', 'tour'];
const AROUND: readonly PushId[] = ['hot', 'rush', 'pit', 'trial'];

export interface PushMission { id: PushId; have: number; /** Tables visited so far, with shuffles at each (`tour`). */ at?: Record<string, number> }
/** The shared total at some moment, and this player's part of it. */
export interface PoolNote { total: number; own: number; at: number }

export interface PushState {
  open: boolean;
  /** The local date the missions are for, "2027-01-01". */
  day: string;
  missions: PushMission[];
  /** Today's reward has been given. */
  done: boolean;
  /** Days finished, ever. Each makes the casino faster for good. */
  days: number;
  /** The double speed runs until then (unix ms). */
  until: number;
  /** The player has been told about today's missions. */
  seen: boolean;
  /** The shared total when the player was last here before today, and the latest one. */
  base: PoolNote | null;
  last: PoolNote | null;
}

export const emptyPush = (): PushState =>
  ({ open: false, day: '', missions: [], done: false, days: 0, until: 0, seen: false, base: null, last: null });

export const pushGoal = (m: PushMission): number => PUSH_MISSIONS[m.id].goal;
export const pushMissionDone = (m: PushMission): boolean => m.have >= pushGoal(m);
export const pushCount = (s: GameState): number => s.push.missions.filter(pushMissionDone).length;

// ── Dealing the missions ─────────────────────────────────────────────────

function shuffled(ids: readonly PushId[], rng: () => number): PushId[] {
  const out = [...ids];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Every mission in the order this day would hand them out. */
function dealOrder(day: string): PushId[] {
  const rng = seededRng(`push-${day}`);
  const pressing = shuffled(PRESSING, rng);
  return [pressing[0]!, ...shuffled(AROUND, rng), ...pressing.slice(1)];
}

/** What's on today: new missions on a new day, and a swap for any this casino
 *  can't do. True if something changed. */
export function freshPush(s: GameState): boolean {
  const p = s.push;
  if (!p.open || s.bonusRun) return false;
  const day = dateKeyFor();
  let changed = false;
  if (p.day !== day) {
    Object.assign(p, { day, missions: [], done: false, seen: false, base: p.last });
    changed = true;
  }
  if (p.done) return changed;
  // (Asked on every shuffle.)
  if (p.missions.length >= PUSH.missions && p.missions.every((m) => pushMissionDone(m) || PUSH_MISSIONS[m.id].open(s))) return changed;
  const kept = p.missions.filter((m) => pushMissionDone(m) || PUSH_MISSIONS[m.id].open(s));
  if (kept.length !== p.missions.length) changed = true;
  const mine = PRESSING.some((id) => kept.some((m) => m.id === id));
  for (const id of dealOrder(day)) {
    if (kept.length >= PUSH.missions) break;
    if (kept.some((m) => m.id === id) || !PUSH_MISSIONS[id].open(s)) continue;
    // One pressing mission is enough while there's anything else to do.
    if (mine && PRESSING.includes(id) && AROUND.some((x) => PUSH_MISSIONS[x].open(s) && !kept.some((m) => m.id === x))) continue;
    kept.push({ id, have: 0 });
    changed = true;
  }
  p.missions = kept;
  return changed;
}

/** The 12th table: for good. */
export function openPush(s: GameState): void {
  if (s.push.open || s.bonusRun) return;
  s.push.open = true;
  freshPush(s);
  // The walkthrough tells them about this one.
  s.push.seen = true;
}

// ── Speed ────────────────────────────────────────────────────────────────

export const pushBoosted = (s: GameState, now = Date.now()): boolean => !s.bonusRun && s.push.until > now;
/** How many times as fast the finished days make Auto-Shuffle, for good. */
export const pushForGood = (s: GameState): number => (s.bonusRun ? 1 : 1 + PUSH.forGood * s.push.days);

/** Time dealt at double speed is worth double: what the `ms` up to `end` come
 *  to at the casino's ordinary speed. For time away. */
export function pushTime(s: GameState, end: number, ms: number): number {
  const fast = s.bonusRun ? 0 : Math.max(0, Math.min(ms, s.push.until - (end - ms)));
  return ms + fast * (PUSH.boost - 1);
}

// ── Doing the missions ───────────────────────────────────────────────────

function finishDay(s: GameState): void {
  const p = s.push;
  p.done = true;
  p.days += 1;
  p.until = Math.max(p.until, Date.now()) + PUSH.boostMs;
  s.events.emit('push', { phase: 'done' });
}

/** Bring a mission to `have`, if it's on today. */
function reach(s: GameState, id: PushId, have: (m: PushMission) => number): void {
  const p = s.push;
  if (!p.open || p.done || s.bonusRun) return;
  const m = p.missions.find((x) => x.id === id);
  if (!m || pushMissionDone(m)) return;
  m.have = Math.min(pushGoal(m), Math.max(m.have, have(m)));
  if (!pushMissionDone(m)) return;
  if (pushCount(s) >= p.missions.length) finishDay(s);
  else s.events.emit('push', { phase: 'mission', id });
  s.markChanged();
}
const add = (s: GameState, id: PushId): void => reach(s, id, (m) => m.have + 1);

/** Finish the next mission, for the test buttons. */
export function finishPushMission(s: GameState): void {
  const next = s.push.missions.find((m) => !pushMissionDone(m));
  if (next) reach(s, next.id, pushGoal);
}

/** Everything that counts is something the game already announces. */
export function attachPush(s: GameState): void {
  const { events } = s;
  events.on('shuffleBatch', ({ manual }) => {
    if (!manual) return;
    add(s, 'hands');
    reach(s, 'streak', () => s.combo.streak);
    reach(s, 'tour', (m) => {
      const t = s.floorOpenTableId;
      if (t === null) return m.have;
      m.at ??= {};
      m.at[t] = (m.at[t] ?? 0) + 1;
      return Object.values(m.at).filter((n) => n >= VISIT).length;
    });
  });
  events.on('comboChange', ({ count, multiplier }) => {
    // (Rounded: the step adds up to a hair under the goal.)
    reach(s, 'chain', () => (count >= chainAt(CHAIN, chainSpeedOf(s)) ? CHAIN : Math.min(CHAIN - 0.001, multiplier)));
  });
  events.on('hotTable', ({ phase }) => { if (phase === 'claim') add(s, 'hot'); });
  events.on('rushHour', ({ phase }) => { if (phase === 'end') add(s, 'rush'); });
  events.on('challenge', ({ phase }) => { if (phase === 'complete') add(s, 'pit'); });
  events.on('trial', ({ phase, quit }) => { if (phase !== 'start' && !quit) add(s, 'trial'); });
}

// ── Everyone's total ─────────────────────────────────────────────────────

/** The shared total is `total` right now. */
export function notePool(s: GameState, total: number): void {
  const p = s.push;
  if (!p.open || !(total > 0)) return;
  const now: PoolNote = { total, own: s.shuffleArchive.uniqueCount, at: Date.now() };
  // Nothing to compare with yet, or the board was cleared.
  if (!p.base || total < p.base.total || now.own < p.base.own) p.base = now;
  p.last = now;
}

/** What everyone has added since the player was last here, and their part. */
export function pushPool(s: GameState): { since: number; ours: number; mine: number } | null {
  const { base, last } = s.push;
  if (!base || !last) return null;
  const mine = Math.max(0, s.shuffleArchive.uniqueCount - base.own);
  return { since: base.at, ours: Math.max(mine, last.total - base.total), mine };
}

// ── Loading ──────────────────────────────────────────────────────────────

export function loadPush(raw: unknown): PushState {
  const out = emptyPush();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<PushState>;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const note = (v: unknown): PoolNote | null => {
    const n = v as Partial<PoolNote> | null;
    return n && num(n.total) ? { total: num(n.total), own: num(n.own), at: num(n.at) } : null;
  };
  out.open = r.open === true;
  out.day = typeof r.day === 'string' ? r.day : '';
  out.missions = (Array.isArray(r.missions) ? r.missions : [])
    .filter((m) => PUSH_IDS.includes(m?.id))
    .map((m) => ({ id: m.id, have: num(m.have), ...(m.at && typeof m.at === 'object' ? { at: m.at } : {}) }));
  out.done = r.done === true;
  out.days = Math.floor(num(r.days));
  out.until = num(r.until);
  out.seen = r.seen === true;
  out.base = note(r.base);
  out.last = note(r.last);
  return out;
}
