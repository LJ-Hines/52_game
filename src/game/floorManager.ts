/**
 * Tip jars and the Floor Manager's "hot table" calls.
 *
 * The Floor Manager (hired at 2 tables) brings tip jars straight away and
 * teaches the rest as the floor grows (see LESSONS / pendingLesson):
 *   3 tables → hot tables     4 tables → popularity and Rush Hour,
 *   then random visitors once the first Rush Hour is over
 *
 * Tip jars: every table's jar takes TIPS.fillMs of dealing to fill, however
 * fast you shuffle, so there's a jar to empty every couple of minutes rather
 * than every few shuffles. While it fills it takes a share (tipRate) of
 * what the WHOLE casino makes, on top of your pay: a full jar is worth 10%
 * of what you earned in those two minutes, so shuffling hard makes it bigger,
 * not quicker. From 5 tables on the jars split a fixed share between them.
 * Bigger Tip Jars (shop, per run) raises what every jar holds, up to ×3.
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
import { HOT_STREAK_PER_LEVEL, perkLevel, stepTips } from './angelPrestige';
import type { GameState, TableState } from './state';
import { RUSH, rushActive } from './rushHour';
import { doubleAct } from './talentFx';

export const TIPS = {
  /** Dealing time it takes to fill a jar, at any speed. */
  fillMs: 2 * 60_000,
  /** Share of the casino's pay that goes into each jar (extra, not taken)… */
  share: 0.1,
  /** …until all the jars together would take more than this. */
  floorShare: 0.4,
  /** A pause between shuffles counts as dealing for up to this long. */
  maxGapMs: 10_000,
};
/** Bigger Tip Jars (Pro Shop): each level adds this much of a plain jar to what
 *  every jar holds. Reset by cashing out, like the rest of the cash shop. Level
 *  2 is the size every jar had before January 2027; a bonus casino, whose goals
 *  were sized with those, opens with it. */
export const TIP_JAR = {
  perLevel: 0.5,
  max: 4,
  base: 250_000,
  growth: 10,
  bonusLevel: 2,
};
/** Price of the next level (0 → 1, 1 → 2, …). */
export const tipJarCost = (level: number): number => TIP_JAR.base * Math.pow(TIP_JAR.growth, level);
/** Tip Collector tiers: each makes every jar's tips 10% bigger. */
export const TIP_BONUS_PER_TIER = 0.1;
/** Share of the casino's pay that drops into each table's jar. */
export function tipRate(state: GameState): number {
  return Math.min(TIPS.share, TIPS.floorShare / Math.max(1, state.tables.length))
    * (1 + TIP_JAR.perLevel * state.shop.tipJarTier)
    * stepTips(state.angel.levels)
    * (1 + TIP_BONUS_PER_TIER * (state.achievementTiers['tip_collector'] ?? 0));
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
  /** With Double Act. */
  doubleMult: 5,
};
/** What a hot table pays for this player. */
export const hotMult = (state: GameState): number => (perkLevel(state.angel.levels, 'double_act') ? HOT.doubleMult : HOT.mult);

/** How full a jar is, 0 to 1. */
export const tipFill = (t: TableState): number => Math.min(1, t.tipMs / TIPS.fillMs);
export const tipsFull = (t: TableState): boolean => t.tipMs >= TIPS.fillMs;

let lastDealAt = 0;
/** Dealing time since the last shuffle. Call once per shuffle of the floor. */
export function tipClock(now = Date.now()): number {
  const ms = Math.min(TIPS.maxGapMs, Math.max(0, now - lastDealAt));
  lastDealAt = now;
  return ms;
}
/** Drop tips into a table's jar: its share of the `gain` the whole casino
 *  made in `ms` of dealing. Only what fits before the jar is full counts. */
export function addTips(t: TableState, gain: number, ms: number, state: GameState): void {
  const left = TIPS.fillMs - t.tipMs;
  if (left <= 0) return;
  t.tips += gain * tipRate(state) * (ms > left ? left / ms : 1);
  t.tipMs = Math.min(TIPS.fillMs, t.tipMs + ms);
}

/** Empty a table's jar into cash. Returns the amount collected. */
export function collectTips(state: GameState, tableId: number): number {
  const t = state.tableById(tableId);
  if (!t || !(t.tips > 0)) return 0;
  const amt = Math.floor(t.tips);
  t.tips = 0;
  t.tipMs = 0;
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
export function tableBoost(state: GameState, t: TableState, now = Date.now()): number {
  return t.boostUntil > now ? hotMult(state) : 1;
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
  state.events.emit('toast', { message: `🔥 FLOOR MANAGER: "TABLE ${t.id} IS HOT!" Sit down within ${HOT.callMs / 1000}s for ×${hotMult(state)}!`, variant: 'warn' });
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
  const mate = doubleAct(state, tableId, now);
  state.events.emit('toast', { message: `🔥 TABLE ${tableId} ${mate ? `AND TABLE ${mate} ARE` : 'IS'} HOT · ×${hotMult(state)} PAYOUTS FOR ${boost / 1000}s`, variant: 'success' });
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
