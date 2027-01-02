/**
 * Challenges (internally "trials", so they aren't confused with the Pit
 * Boss's table challenges in challenges.ts).
 *
 *   Antimatter-style: the player switches one on from the Challenges tab.
 *   For TRIAL_MS (3 minutes) a handicap applies to every table, and the
 *   goal is to earn a fixed amount of cash from shuffles in that time.
 *   Beat it and the challenge's next tier is cleared for good, which gives
 *   a permanent reward that survives cash-outs. Each challenge has
 *   TRIAL_TIERS tiers with bigger goals.
 *
 *   The goals are fixed dollar amounts, not scaled to income, so a
 *   challenge is almost impossible early on and gets easier as the casino
 *   grows. Time out and nothing is lost: try again whenever you like.
 *
 *   One-table challenges (`hand` in TrialDef) count a poker hand instead of
 *   cash: only that hand pays, only at the table the player sits at, and
 *   they get HAND_TRIAL_SHUFFLES shuffles, so clicking faster can't win it.
 *   Each table type for that hand makes every one count for more
 *   (handTrialWorth), so the matching table is the way to beat them, and a
 *   bigger income isn't.
 *
 * DOM-free: the Challenges tab and the HUD read this state; shuffle.ts asks
 * for the handicaps and rewards; main.ts ticks the clock.
 */
import type { Card } from '../core/Card';
import type { HandType } from '../core/types';
import { stepSpeed } from './angelPrestige';
import { handicapOn } from './bonusRun';
import type { GameState, TableState } from './state';
import { setRushLengthBonus } from './rushHour';
import { formatMoney as fmt } from '../utils/format';
import { PUSH, pushBoosted, pushForGood } from './dailyPush';
import { computeAutoInterval } from './economy';
import { BOOST_LOOK, boostShare, type BoostHand } from './boosts';
import { CASINO_BONUSES } from './casinos';

export const TRIAL_MS = 3 * 60_000;
export const TRIAL_TIERS = 3;

/** Shuffles a one-table challenge gives: about 2 minutes of top-speed Auto-Shuffle. */
export const HAND_TRIAL_SHUFFLES = 200;
/** What each matching table type adds to how much a hand counts (1, 3, 5 …). */
export const HAND_TRIAL_PER_TYPE = 2;

export type CashTrialId = 'club_night' | 'small_ball' | 'hands_only' | 'skeleton_crew';
export type HandTrialId =
  | 'only_pairs' | 'only_two_pairs' | 'only_trips' | 'only_straights'
  | 'only_flushes' | 'only_full_houses' | 'only_quads' | 'only_straight_flushes';
export type TrialId = CashTrialId | HandTrialId;
/** The challenges that ask for cash, under a handicap on the whole casino. */
export const CASH_TRIAL_IDS: CashTrialId[] = ['club_night', 'small_ball', 'hands_only', 'skeleton_crew'];
/** The one-table challenges, one per poker hand. */
export const HAND_TRIAL_IDS: HandTrialId[] = [
  'only_pairs', 'only_two_pairs', 'only_trips', 'only_straights',
  'only_flushes', 'only_full_houses', 'only_quads', 'only_straight_flushes',
];
export const TRIAL_IDS: TrialId[] = [...CASH_TRIAL_IDS, ...HAND_TRIAL_IDS];

export interface TrialDef {
  id: TrialId;
  name: string;
  icon: string;
  /** The handicap, as the player reads it. */
  rule: string;
  /** One-table challenges: the hand to make (its boosts.ts target, so
   *  Straight Flush covers Royals too). */
  hand?: BoostHand;
  /** Goal per tier: cash earned from shuffles within TRIAL_MS, or how many of `hand`. */
  goals: number[];
  /** Permanent reward after `tiers` tiers are beaten (0 = none yet). */
  reward: (tiers: number) => string;
}

/** Reward sizes, per beaten tier. */
export const TRIAL_REWARD = {
  clubPerTier: 0.20,
  allPerTier: 0.10,
  autoFasterPerTier: 0.10,
  rushMsPerTier: 10_000,
  /** One-table challenges: that hand pays this much more. The two rare hands
   *  bring in so little that they need more to be worth having. */
  handPerTier: {
    only_pairs: 0.10, only_two_pairs: 0.10, only_trips: 0.10, only_straights: 0.10,
    only_flushes: 0.10, only_full_houses: 0.10, only_quads: 0.20, only_straight_flushes: 0.50,
  } satisfies Record<HandTrialId, number>,
};

const pct = (x: number): string => `+${Math.round(x * 100)}%`;

/**
 * A one-table challenge. Goals (`npm run sim:challenges`): tier I needs a
 * plain table of about 45 decks, or a matching one with 15; tier II a matching
 * table with about 37 decks, which 52 plain ones can't reach; tier III takes
 * the same type twice and about 40 decks.
 */
function handTrial(id: HandTrialId, name: string, hand: BoostHand, goals: number[]): TrialDef {
  const { plural, symbol } = BOOST_LOOK[hand];
  const what = hand === 'Straight Flush' ? 'Straight Flushes and Royals' : plural;
  return {
    id, name, icon: symbol, hand, goals,
    rule: `Only ${what} pay, and only at the table you are sitting at. You get ${HAND_TRIAL_SHUFFLES} shuffles in 3 minutes, by hand or by Auto-Shuffle.`,
    reward: (n) => `${what} pay ${pct(TRIAL_REWARD.handPerTier[id] * n)}`,
  };
}

export const TRIALS: Record<TrialId, TrialDef> = {
  club_night: {
    id: 'club_night', name: 'Club Night', icon: '♣',
    rule: 'Only clubs score. A hand pays its share for each club in it, and a hand with no clubs pays nothing.',
    goals: [5e6, 5e9, 5e12],
    reward: (n) => `Hands with a club in them pay ${pct(TRIAL_REWARD.clubPerTier * n)}`,
  },
  small_ball: {
    id: 'small_ball', name: 'Small Ball', icon: '♟',
    rule: 'Full Houses, Four of a Kinds, Straight Flushes and Royal Flushes pay nothing. Win it with the small hands.',
    goals: [5e6, 1e9, 1e11],
    reward: (n) => `Every hand pays ${pct(TRIAL_REWARD.allPerTier * n)}`,
  },
  hands_only: {
    id: 'hands_only', name: 'Hands Only', icon: '✋',
    rule: 'Auto-Shuffle is switched off. Every shuffle is your own click, so build a chain and keep it going.',
    goals: [5e7, 2e10, 5e12],
    reward: (n) => `Auto-Shuffle runs ${Math.round(TRIAL_REWARD.autoFasterPerTier * n * 100)}% faster`,
  },
  skeleton_crew: {
    id: 'skeleton_crew', name: 'Skeleton Crew', icon: '☗',
    rule: 'Only the table you are sitting at pays. Every other table is closed until the clock runs out.',
    goals: [1e8, 1e10, 1e13],
    reward: (n) => `Rush Hour lasts ${Math.round((TRIAL_REWARD.rushMsPerTier * n) / 1000)}s longer`,
  },
  only_pairs: handTrial('only_pairs', 'Pairs Night', 'One Pair', [60_000, 150_000, 280_000]),
  only_two_pairs: handTrial('only_two_pairs', 'Double Date', 'Two Pair', [13_500, 33_000, 60_000]),
  only_trips: handTrial('only_trips', "Three's Company", 'Three of a Kind', [5_400, 13_000, 24_000]),
  only_straights: handTrial('only_straights', 'Straight Laced', 'Straight', [1_500, 3_700, 6_700]),
  only_flushes: handTrial('only_flushes', 'Flushed Out', 'Flush', [720, 1_800, 3_200]),
  only_full_houses: handTrial('only_full_houses', 'Packed House', 'Full House', [570, 1_400, 2_500]),
  only_quads: handTrial('only_quads', 'Quad Squad', 'Four of a Kind', [85, 200, 360]),
  only_straight_flushes: handTrial('only_straight_flushes', 'Perfect Order', 'Straight Flush', [9, 18, 35]),
};

export interface ActiveTrial {
  id: TrialId;
  /** Tier being attempted (0-based: 0 = first tier). */
  tier: number;
  startedAt: number;
  endsAt: number;
  /** Cash earned from shuffles so far, or hands counted (one-table challenges). */
  score: number;
  /** Shuffles used (only one-table challenges run out of them). */
  shuffles: number;
}

export interface TrialsState {
  active: ActiveTrial | null;
  /** Tiers beaten per challenge (permanent). */
  done: Record<TrialId, number>;
  /** Best score per challenge at its current tier (for the "best" line). */
  best: Record<TrialId, number>;
  /** Attempts started, lifetime. */
  attempts: number;
}

const zeroes = (): Record<TrialId, number> => Object.fromEntries(TRIAL_IDS.map((id) => [id, 0])) as Record<TrialId, number>;
export function emptyTrials(): TrialsState {
  return { active: null, done: zeroes(), best: zeroes(), attempts: 0 };
}

export function loadTrials(raw: unknown): TrialsState {
  const out = emptyTrials();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<TrialsState>;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  for (const id of TRIAL_IDS) {
    out.done[id] = Math.min(TRIAL_TIERS, Math.floor(num(r.done?.[id])));
    out.best[id] = num(r.best?.[id]);
  }
  out.attempts = Math.floor(num(r.attempts));
  const a = r.active;
  // A challenge that ran out while the game was closed simply ends.
  if (a && TRIAL_IDS.includes(a.id) && num(a.endsAt) > Date.now()) {
    out.active = { id: a.id, tier: Math.min(TRIAL_TIERS - 1, Math.floor(num(a.tier))), startedAt: num(a.startedAt), endsAt: num(a.endsAt), score: num(a.score), shuffles: Math.floor(num(a.shuffles)) };
  }
  return out;
}

/** The challenge running right now, if any (and if its clock hasn't run out). */
export function activeTrial(s: GameState, now = Date.now()): ActiveTrial | null {
  const a = s.trials.active;
  return a && now < a.endsAt ? a : null;
}
function isOn(s: GameState, id: TrialId, now = Date.now()): boolean {
  return activeTrial(s, now)?.id === id;
}

export function trialGoal(id: TrialId, tier: number): number {
  const g = TRIALS[id].goals;
  return g[Math.min(g.length - 1, Math.max(0, tier))]!;
}

export function canStartTrial(s: GameState, id: TrialId): { ok: boolean; reason?: string } {
  if (s.bonusRun) return { ok: false, reason: 'Not in a bonus run' };
  if (!s.challengesOpen) return { ok: false, reason: 'Locked' };
  if (s.trials.done[id] >= TRIAL_TIERS) return { ok: false, reason: 'All tiers beaten' };
  if (activeTrial(s)) return { ok: false, reason: 'Another challenge is running' };
  return { ok: true };
}

export function startTrial(s: GameState, id: TrialId, now = Date.now()): boolean {
  if (!canStartTrial(s, id).ok) return false;
  const tier = s.trials.done[id];
  s.trials.active = { id, tier, startedAt: now, endsAt: now + TRIAL_MS, score: 0, shuffles: 0 };
  s.trials.attempts += 1;
  s.events.emit('toast', {
    message: `${TRIALS[id].icon} CHALLENGE · ${TRIALS[id].name.toUpperCase()} ${roman(tier + 1)} · ${trialGoalText(id, tier)}`,
    variant: 'warn',
  });
  s.events.emit('trial', { phase: 'start', id });
  s.markChanged();
  return true;
}

export function abandonTrial(s: GameState): void {
  const a = s.trials.active;
  if (!a) return;
  s.trials.active = null;
  s.events.emit('toast', { message: `${TRIALS[a.id].name} abandoned. Try it again any time.`, variant: 'info' });
  s.events.emit('trial', { phase: 'fail', id: a.id, quit: true });
  s.markChanged();
}

/**
 * Score one shuffle of the floor: `gained` is what it paid, `hands` how many of
 * the challenge's hand it made (already worth more on a matching table).
 * Clears the tier the moment the goal is hit; a one-table challenge ends when
 * its shuffles run out.
 */
export function addTrialScore(s: GameState, gained: number, hands = 0, now = Date.now()): void {
  const a = activeTrial(s, now);
  if (!a) return;
  const byHand = !!TRIALS[a.id].hand;
  a.shuffles += 1;
  a.score += Math.max(0, byHand ? hands : gained);
  if (a.score > s.trials.best[a.id]) s.trials.best[a.id] = a.score;
  if (a.score < trialGoal(a.id, a.tier)) {
    if (byHand && a.shuffles >= HAND_TRIAL_SHUFFLES) failTrial(s, a, 'OUT OF SHUFFLES!');
    return;
  }
  s.trials.done[a.id] = Math.max(s.trials.done[a.id], a.tier + 1);
  s.trials.best[a.id] = 0;
  s.trials.active = null;
  const def = TRIALS[a.id];
  s.events.emit('toast', {
    message: `🏆 ${def.name.toUpperCase()} ${roman(a.tier + 1)} BEATEN · ${def.reward(s.trials.done[a.id])} for good`,
    variant: 'success',
  });
  s.events.emit('trial', { phase: 'complete', id: a.id });
  s.markChanged();
}

/** End a challenge whose clock ran out. Call about once a second. */
export function tickTrials(s: GameState, now = Date.now()): void {
  const a = s.trials.active;
  if (!a) return;
  if (now < a.endsAt) { s.markChanged(); return; }
  failTrial(s, a, 'TIME!');
}

function failTrial(s: GameState, a: ActiveTrial, why: string): void {
  s.trials.active = null;
  s.events.emit('toast', {
    message: `⏱ ${why} ${TRIALS[a.id].name} ${roman(a.tier + 1)}: ${trialAmount(a.id, a.score)} of ${trialAmount(a.id, trialGoal(a.id, a.tier))}. `
      + (TRIALS[a.id].hand ? 'Build up your table and try again.' : 'Grow the casino and try again.'),
    variant: 'info',
  });
  s.events.emit('trial', { phase: 'fail', id: a.id });
  s.markChanged();
}

// ── Handicaps (while a challenge runs) ───────────────────────────────────

const BIG_HANDS: HandType[] = ['Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush'];
const clubs = (cards: Card[]): number => cards.reduce((n, c) => n + (c.suit === 'Clubs' ? 1 : 0), 0);

/**
 * The per-hand handicaps and permanent rewards, worked out once per table
 * per shuffle (the detector calls these for every hand, so they must be
 * cheap). Either field is left out when it has nothing to do.
 */
export function trialHandMods(s: GameState, now = Date.now()): {
  filter?: (type: HandType, cards: Card[]) => boolean;
  mult?: (type: HandType, cards: Card[]) => number;
} {
  const on = activeTrial(s, now)?.id ?? null;
  const clubBonus = TRIAL_REWARD.clubPerTier * s.trials.done.club_night;
  const allBonus = TRIAL_REWARD.allPerTier * s.trials.done.small_ball;
  const clubShare = on === 'club_night';
  const handBonus = HAND_TRIAL_IDS
    .filter((id) => s.trials.done[id] > 0)
    .map((id) => ({ hand: TRIALS[id].hand!, bonus: TRIAL_REWARD.handPerTier[id] * s.trials.done[id] }));
  const only = on ? TRIALS[on].hand : undefined;
  const out: ReturnType<typeof trialHandMods> = {};
  if (on === 'club_night') out.filter = (_t, cards) => clubs(cards) > 0;
  else if (on === 'small_ball') out.filter = (t) => !BIG_HANDS.includes(t);
  else if (only) out.filter = (t) => boostShare(only, t, []) > 0;
  if (clubBonus || allBonus || clubShare || handBonus.length) {
    out.mult = (type, cards) => {
      let m = 1;
      for (const x of handBonus) if (boostShare(x.hand, type, []) > 0) m *= 1 + x.bonus;
      if (clubBonus || clubShare) {
        const n = clubs(cards);
        if (clubBonus && n > 0) m *= 1 + clubBonus;
        if (clubShare && cards.length) m *= n / cards.length;
      }
      if (allBonus) m *= 1 + allBonus;
      return m;
    };
  }
  return out;
}

/** Hands Only: Auto-Shuffle (and Speed Run's forced shuffles) stop. */
export function trialBlocksAuto(s: GameState): boolean {
  return isOn(s, 'hands_only') || handicapOn(s, 'no_auto');
}
/** Skeleton Crew and the one-table challenges: true for every table but the
 *  one the player sits at. */
export function trialTableClosed(s: GameState, tableId: number, now = Date.now()): boolean {
  const a = activeTrial(s, now);
  if (!a || !(a.id === 'skeleton_crew' || TRIALS[a.id].hand)) return false;
  return tableId !== seatedTableId(s);
}
/** The table the player sits at (from the floor view, the selected one). */
export function seatedTableId(s: GameState): number {
  return s.floorOpenTableId ?? s.activeTableId;
}

/** The hand a running one-table challenge counts, if one is on. */
export function trialHand(s: GameState, now = Date.now()): BoostHand | null {
  const a = activeTrial(s, now);
  return a ? TRIALS[a.id].hand ?? null : null;
}
/** How much each `hand` counts for in a one-table challenge at this table:
 *  1, plus 2 for every upgrade that made it that hand's type. */
export function handTrialWorth(hand: BoostHand, table: Pick<TableState, 'charms'>): number {
  return 1 + HAND_TRIAL_PER_TYPE * table.charms.filter((c) => CASINO_BONUSES[c].target === hand).length;
}
/** Hands Only reward: multiply the Auto-Shuffle interval by this. */
export function trialAutoIntervalMult(s: GameState): number {
  return 1 / (1 + TRIAL_REWARD.autoFasterPerTier * s.trials.done.hands_only);
}

/** The Auto-Shuffle interval at the casino's ordinary speed: with the Hands Only
 *  reward and the finished days of Today's Push, without its 24 hours. Goals and
 *  time away are worked out from this one. */
export function baseIntervalMs(s: GameState): number {
  return Math.max(PUSH.minIntervalMs, Math.round(
    computeAutoInterval(s.shop.autoShuffleSpeedTier, s.angel.levels['velocity'] ?? 0, undefined, stepSpeed(s.angel.levels)) * trialAutoIntervalMult(s) / pushForGood(s)));
}
/** The Auto-Shuffle interval right now. */
export function autoIntervalMs(s: GameState): number {
  const ms = baseIntervalMs(s);
  return pushBoosted(s) ? Math.max(PUSH.minIntervalMs, Math.round(ms / PUSH.boost)) : ms;
}

setRushLengthBonus((s) => TRIAL_REWARD.rushMsPerTier * s.trials.done.skeleton_crew);

// ── Formatting helpers (shared with the UI) ──────────────────────────────

/** A challenge's score or goal: "$5M", or "1,800" for one-table challenges. */
export function trialAmount(id: TrialId, n: number): string {
  return TRIALS[id].hand ? Math.floor(n).toLocaleString('en-US') : fmt(n);
}
/** "Earn $5M in 3:00", "Make 1,800 Flushes in 200 shuffles". */
export function trialGoalText(id: TrialId, tier: number): string {
  const { hand } = TRIALS[id];
  const goal = trialAmount(id, trialGoal(id, tier));
  return hand ? `Make ${goal} ${BOOST_LOOK[hand].plural} in ${HAND_TRIAL_SHUFFLES} shuffles` : `Earn ${goal} in 3:00`;
}

export function roman(n: number): string {
  return ['I', 'II', 'III', 'IV', 'V'][n - 1] ?? String(n);
}
