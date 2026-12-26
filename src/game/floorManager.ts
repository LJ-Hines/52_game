/**
 * Tip jars and the Floor Manager's "hot table" calls.
 *
 * The Floor Manager (hired at 2 tables) brings tip jars straight away and
 * teaches the rest as the floor grows (see LESSONS / pendingLesson):
 *   3 tables → hot tables     4 tables → popularity and Rush Hour,
 *   then random visitors once the first Rush Hour is over
 *
 * Tip jars: every table puts a share of each shuffle's value (tipRate: 50% at
 * 2 tables, down to 10% from 10) into its jar, on top of the payout. A small
 * floor has few jars and you empty them yourself, so each is a big boost; a
 * big floor has many and the Automation Desk empties them. Every jar is the
 * same size: what an AVERAGE table tips in tipFillMs. So a table that earns more than average
 * fills its jar sooner and a weaker one later, which staggers the jars
 * instead of every table filling at once.
 * Tips only reach your cash when you sit at the table and empty the jar.
 * A full jar simply stops filling — never a penalty.
 *
 * Hot tables (needs a Floor Manager): every few minutes he calls out
 * "TABLE N IS HOT!". Sit down at that table within HOT.callMs and it pays
 * ×HOT.mult for HOT.boostMs. When a jar is full he walks over to that
 * table and waves (drawn by the floor).
 *
 * DOM-free: the floor and the table header read this state.
 */
import { HOT_STREAK_PER_LEVEL } from './angelPrestige';
import { recentPay } from './offers';
import type { GameState, TableState } from './state';
import { RUSH, rushActive } from './rushHour';
import { autoIntervalMs } from './trials';

export const TIPS = {
  /** Share of each shuffle's value that goes into the jar (extra, not taken):
   *  this much split between the tables, but never below `minRate`. */
  floorShare: 1,
  minRate: 0.1,
  /** An average table fills its jar in this long, plus some per table (more
   *  jars to walk round). */
  fillMs: 10 * 60_000,
  fillMsPerTable: 60_000,
  /** Smallest cap, so a new table's jar still means something. */
  minCap: 50,
};
/** Share of each shuffle's value that drops into the table's jar. */
export function tipRate(state: GameState): number {
  return Math.max(TIPS.minRate, TIPS.floorShare / Math.max(2, state.tables.length));
}
export const tipPercent = (state: GameState): string => `${Math.round(tipRate(state) * 100)}%`;

export const HOT = {
  /** First call after the Floor Manager is on the floor / the game loads. */
  firstAfterMs: 60_000,
  minGapMs: 120_000,
  maxGapMs: 240_000,
  /** How long you have to sit down after the call. */
  callMs: 45_000,
  /** How long the bonus lasts once you sit down. */
  boostMs: 30_000,
  mult: 2,
};

/** What an average table on the floor pays per shuffle. */
function avgTablePay(state: GameState): number {
  const n = Math.max(1, state.tables.length);
  const recent = recentPay();
  // Too few shuffles since the game loaded: go by the tables' best ones.
  return recent > 0 ? recent / n : state.tables.reduce((sum, t) => sum + t.bestShuffleGain, 0) * 0.6 / n;
}
/** Tip Collector tiers: each makes every jar hold 25% more. */
export const TIP_CAP_PER_TIER = 0.25;
export function tipCapMult(state: GameState): number {
  return 1 + TIP_CAP_PER_TIER * (state.achievementTiers['tip_collector'] ?? 0);
}
/** How much a jar holds — the same for every table on the floor. */
export function tipCap(_t: TableState, state: GameState): number {
  const shuffles = (TIPS.fillMs + TIPS.fillMsPerTable * state.tables.length) / autoIntervalMs(state);
  return Math.max(TIPS.minCap, Math.round(shuffles * avgTablePay(state) * tipRate(state) * tipCapMult(state)));
}
export function tipsFull(t: TableState, state: GameState): boolean {
  return t.tips >= tipCap(t, state) - 1e-9;
}
/** Put tips in a table's jar, up to the cap. A cap that has come down never
 *  takes out what's already in there. */
export function fillJar(t: TableState, amount: number, state: GameState): void {
  if (amount > 0) t.tips = Math.max(t.tips, Math.min(tipCap(t, state), t.tips + amount));
}
/** Drop this shuffle's tips into the table's jar. */
export function addTips(t: TableState, gain: number, state: GameState): void {
  fillJar(t, gain * tipRate(state), state);
}

/** Empty a table's jar into cash. Returns the amount collected. */
export function collectTips(state: GameState, tableId: number): number {
  const t = state.tableById(tableId);
  if (!t || !(t.tips > 0)) return 0;
  const amt = Math.floor(t.tips);
  t.tips = 0;
  if (amt <= 0) return 0;
  state.tipJarsCollected += 1;
  state.cash += amt;
  state.stats.runMoney += amt;
  state.stats.lifetimeMoney += amt;
  state.events.emit('tipsCollected', { tableId, amount: amt });
  state.markChanged();
  return amt;
}

/** Hot Hands tiers: each adds this much to a hot table's ×2 time. */
export const HOT_BONUS_PER_TIER_MS = 10_000;
export function hotBoostMs(state: GameState): number {
  return HOT.boostMs + HOT_BONUS_PER_TIER_MS * (state.achievementTiers['hot_hands'] ?? 0);
}

/**
 * Hot Hands: manually shuffling non-stop for HOT_SPREE_MS while sitting at
 * a table whose ×2 is running counts once (at most once per hot bonus).
 * Gaps longer than HOT_SPREE_GAP_MS break the spree. Called on every
 * manual shuffle.
 */
export const HOT_SPREE_MS = 10_000;
export const HOT_SPREE_GAP_MS = 1_500;
let spree: { tableId: number; boostUntil: number; start: number; last: number; counted: boolean } | null = null;
export function trackHotSpree(state: GameState, now = Date.now()): void {
  const id = state.floorMode ? state.floorOpenTableId : state.activeTableId;
  const t = id !== null ? state.tableById(id) : undefined;
  if (!t || t.boostUntil <= now) { spree = null; return; }
  if (!spree || spree.tableId !== t.id || spree.boostUntil !== t.boostUntil || now - spree.last > HOT_SPREE_GAP_MS) {
    const counted = !!spree && spree.tableId === t.id && spree.boostUntil === t.boostUntil && spree.counted;
    spree = { tableId: t.id, boostUntil: t.boostUntil, start: now, last: now, counted };
    return;
  }
  spree.last = now;
  if (!spree.counted && now - spree.start >= HOT_SPREE_MS) {
    spree.counted = true;
    state.hotSprees += 1;
    state.events.emit('toast', { message: `🔥 HOT HANDS · 10 seconds of non-stop shuffling at a hot table (${state.hotSprees})`, variant: 'success' });
    state.markChanged();
  }
}

/** Payout multiplier from a claimed hot-table bonus. */
export function tableBoost(t: TableState, now = Date.now()): number {
  return t.boostUntil > now ? HOT.mult : 1;
}

/** Floor Manager lessons: the table count that triggers each one. */
export const LESSONS = { hot: 3, popularity: RUSH.tables, visitors: 4 } as const;
export type Lesson = keyof typeof LESSONS;
export const LESSON_IDS: Lesson[] = ['hot', 'popularity', 'visitors'];

/** The next lesson the Floor Manager should give right now, if any. */
export function pendingLesson(state: GameState): Lesson | null {
  if (!state.staff.floor) return null;
  const next = LESSON_IDS.find((l) => !state.fmLessons[l]);
  if (!next || state.tables.length < LESSONS[next]) return null;
  // One new thing at a time: guests come after the first Rush Hour, so they
  // don't land on top of the popularity lesson.
  if (next === 'visitors' && (state.rush.count === 0 || rushActive(state))) return null;
  return next;
}

/** Hot-table calls run once that lesson is heard and you have 3+ tables. */
export function hotTablesOn(state: GameState): boolean {
  return state.staff.floor && state.fmLessons.hot && state.tables.length >= LESSONS.hot;
}

let nextCallAt = 0;

/** Advance hot-table calls. Call about once a second. */
export function tickFloorManager(state: GameState, now = Date.now()): void {
  const call = state.hotCall;
  if (call && now >= call.until) { state.hotCall = null; state.markChanged(); }
  if (!hotTablesOn(state)) { nextCallAt = 0; return; }
  if (!nextCallAt) { nextCallAt = now + HOT.firstAfterMs; return; }
  if (state.hotCall || now < nextCallAt) return;
  // Any table but the one you're sitting at, and not one already boosted.
  const sitting = state.floorOpenTableId;
  const pool = state.tables.filter((t) => t.id !== sitting && t.boostUntil <= now);
  if (!pool.length) return;
  const t = pool[Math.floor(Math.random() * pool.length)]!;
  state.hotCall = { tableId: t.id, at: now, until: now + HOT.callMs };
  // Hot Streak (platinum) shortens the wait between calls.
  const streak = 1 - HOT_STREAK_PER_LEVEL * Math.max(0, Math.min(5, state.angel.levels['hot_streak'] ?? 0));
  nextCallAt = now + HOT.callMs + (HOT.minGapMs + Math.random() * (HOT.maxGapMs - HOT.minGapMs)) * streak;
  state.events.emit('toast', { message: `🔥 FLOOR MANAGER: "TABLE ${t.id} IS HOT!" Sit down within ${HOT.callMs / 1000}s for ×${HOT.mult}!`, variant: 'warn' });
  state.events.emit('hotTable', { phase: 'call', tableId: t.id });
  state.markChanged();
}

/** Sitting down at the called table claims the bonus. */
export function claimHot(state: GameState, tableId: number, now = Date.now()): boolean {
  const call = state.hotCall;
  if (!call || call.tableId !== tableId || now >= call.until) return false;
  const t = state.tableById(tableId);
  if (!t) return false;
  const boost = hotBoostMs(state);
  t.boostUntil = now + boost;
  state.hotCall = null;
  state.events.emit('toast', { message: `🔥 TABLE ${tableId} IS HOT · ×${HOT.mult} PAYOUTS FOR ${boost / 1000}s`, variant: 'success' });
  state.events.emit('hotTable', { phase: 'claim', tableId });
  state.markChanged();
  return true;
}

/** Dev helper: call a hot table right now. */
export function forceHotCall(state: GameState, now = Date.now()): boolean {
  if (state.hotCall) return false;
  nextCallAt = 1; // due
  if (!state.staff.floor) return false;
  state.fmLessons.hot = true;
  tickFloorManager(state, now);
  return !!state.hotCall;
}
