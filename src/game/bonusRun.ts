/**
 * Bonus Runs: a separate casino, played under terms the player picks, while
 * the real one carries on by itself.
 *
 *   The 12th table opens them, for good (state.bonus.open). The player is
 *   offered three of each and picks one:
 *     a BOOST      something good for the run
 *     a HANDICAP   something bad for the run
 *     a GOAL       what wins it, some against a clock
 *     a REWARD     what the real casino gets for winning; bigger for bigger goals
 *   The run begins like the one after a cash-out, except that the talents
 *   which speed up a start (HEAD_STARTS) stay home: the boost does that job.
 *   Losing or giving up costs nothing.
 *
 * What's offered stays the same until a run has been played (OFFER_KEEP_MS), so
 * starting and quitting can't be used to look for better cards.
 *
 * Goals are sized to the player and the handicap (goalTarget): `power` is what
 * one plain deck pays in the fresh casino. Sizes came from scripts/sim-bonus.ts:
 * a player who taps now and then just misses them without the boost's help.
 *
 * This file has the terms and what they do. bonusSession.ts swaps the casinos.
 * DOM-free, and imports GameState as a type only: state.ts reads it.
 */
import type { Card } from '../core/Card';
import type { HandType } from '../core/types';
import type { GameState } from './state';

/** Tables open when Bonus Runs unlock, for good. */
export const BONUS_TABLES = 12;
/** Talents that give a normal run a flying start. They sit bonus runs out. */
export const HEAD_STARTS = ['seed_money', 'head_start', 'table_deeds', 'keep_table'] as const;
/** A run given up sooner than this brings back the same offer. */
export const OFFER_KEEP_MS = 5 * 60_000;

// ── Boosts ───────────────────────────────────────────────────────────────

export type BoostId = 'four_tables' | 'hot_start' | 'wound_up' | 'stacked' | 'many_hands' | 'trade_price' | 'long_suit' | 'magic_touch';
export interface TermDef { name: string; icon: string; text: string }

export const BOOST = {
  tables: 4, hotMult: 5, hotMs: 5 * 60_000, speed: 5, decks: 10, multiHand: 3, price: 0.5, handMult: 3, touchMult: 3,
} as const;
export const BOOSTS: Record<BoostId, TermDef> = {
  four_tables: { name: 'House Keys', icon: '⊞', text: `Start with ${BOOST.tables} tables open` },
  hot_start: { name: 'Hot Start', icon: '♨', text: `Every shuffle pays ×${BOOST.hotMult} for the first ${BOOST.hotMs / 60_000} minutes` },
  wound_up: { name: 'Wound Up', icon: '⚙', text: `Auto-Shuffle runs from the first deal, with ${BOOST.speed} levels of Auto Speed` },
  stacked: { name: 'Stacked', icon: '▤', text: `Every table opens with ${BOOST.decks} decks` },
  many_hands: { name: 'Many Hands', icon: '✚', text: `Every table opens with ${BOOST.multiHand} Multi-Hand levels` },
  trade_price: { name: 'Trade Price', icon: '%', text: 'Decks and tables cost half' },
  long_suit: { name: 'Long Suit', icon: '♦', text: `Straights and flushes pay ×${BOOST.handMult}` },
  magic_touch: { name: 'Magic Touch', icon: '☝', text: `Shuffles you make yourself pay ×${BOOST.touchMult}` },
};
export const BOOST_IDS = Object.keys(BOOSTS) as BoostId[];

// ── Handicaps ────────────────────────────────────────────────────────────

/** Four of them are House Rules too (houseRules.ts), and share their ids. */
export type HandicapId = 'no_spades' | 'no_auto' | 'no_pairs' | 'one_hand' | 'short_stack' | 'no_staff' | 'small_room' | 'dear';
export const HANDICAP = { tables: 3, price: 2 } as const;
export const HANDICAPS: Record<HandicapId, TermDef> = {
  no_spades: { name: 'No Spades', icon: '♠', text: 'A hand with a spade in it pays nothing' },
  no_auto: { name: 'By Hand', icon: '✋', text: 'No Auto-Shuffle. You do all the shuffling' },
  no_pairs: { name: 'No Pairs', icon: '≠', text: 'One Pair and Two Pair pay nothing' },
  one_hand: { name: 'One Hand Each', icon: '1', text: 'Every deck scores one hand a shuffle. No Multi-Hand' },
  short_stack: { name: 'Short Stack', icon: '▥', text: 'No table holds more than 13 decks' },
  no_staff: { name: 'Self-Service', icon: '∅', text: 'No Floor Manager, so no tips, hot tables or Rush Hour' },
  small_room: { name: 'Small Room', icon: '▣', text: `The floor holds ${HANDICAP.tables} tables` },
  dear: { name: 'Tourist Prices', icon: '$', text: 'Decks and tables cost double' },
};
export const HANDICAP_IDS = Object.keys(HANDICAPS) as HandicapId[];

/** Pairs that make no sense together. */
const CLASH: Partial<Record<BoostId, readonly HandicapId[]>> = {
  four_tables: ['small_room'],
  wound_up: ['no_auto'],
  many_hands: ['one_hand'],
  trade_price: ['dear'],
  stacked: ['short_stack'],
};

// ── Goals ────────────────────────────────────────────────────────────────

export type GoalId = 'every_hand' | 'royals' | 'cash_dash' | 'cash_haul' | 'tables' | 'quads' | 'straight_flush' | 'decks' | 'big_one';
/** What a goal is worth: it sizes the reward. */
export type Size = 1 | 2 | 3;
export const SIZE_NAME: Record<Size, string> = { 1: 'SHORT', 2: 'MEDIUM', 3: 'LONG' };

/** What a goal can ask for, against a casino paying POWER a deck with no
 *  handicap: money in the first 15 minutes and by 45, the best shuffle, and
 *  hands or decks counted. */
interface Grow { early: number; money: number; best: number; count: number }
/** What the simulated casino's first deck paid, when the sizes below were set. */
const POWER = 550;
/** How much of that each handicap leaves (scripts/sim-bonus.ts), so that every
 *  goal can be reached under every one of them. */
const LEFT: Record<HandicapId, Grow> = {
  no_spades: { early: 0.06, money: 0.035, best: 0.07, count: 0.22 },
  no_auto: { early: 0.8, money: 0.8, best: 0.8, count: 0.8 },
  no_pairs: { early: 0.1, money: 0.25, best: 0.3, count: 0.36 },
  one_hand: { early: 0.1, money: 0.29, best: 0.31, count: 0.43 },
  short_stack: { early: 0.85, money: 0.62, best: 0.55, count: 0.8 },
  no_staff: { early: 0.28, money: 0.1, best: 0.35, count: 0.48 },
  small_room: { early: 0.7, money: 0.36, best: 0.42, count: 0.68 },
  dear: { early: 0.18, money: 0.47, best: 0.5, count: 0.45 },
};
/** A casino that pays more also grows faster: what it earns goes up with the
 *  square of its pay, what it deals a good deal less. */
export function goalTarget(goal: GoalId, handicap: HandicapId, power: number): number {
  const by = Math.max(0.5, power / POWER), left = LEFT[handicap];
  return GOALS[goal].target({ early: by * by * left.early, money: by * by * left.money, best: by * by * left.best, count: Math.pow(by, 0.6) * left.count });
}

interface GoalDef {
  name: string;
  icon: string;
  size: Size;
  /** Time to do it in, or null for as long as it takes. */
  minutes: number | null;
  /** How much it asks for. */
  target: (grow: Grow) => number;
  text: (n: number) => string;
  /** "12 / 40" on the progress bar. */
  money?: boolean;
  clash?: readonly HandicapId[];
}

const tidy = (n: number): number => {
  if (n < 20) return Math.max(1, Math.round(n));
  const unit = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / unit / 5) * unit * 5 || unit;
};
const whole = (n: number): string => n.toLocaleString('en-US');
const cash = (n: number): string => {
  const [div, unit] = n >= 1e12 ? [1e12, 'T'] : n >= 1e9 ? [1e9, 'B'] : n >= 1e6 ? [1e6, 'M'] : n >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `$${+(n / (div as number)).toFixed(1)}${unit}`;
};
/** Royals have to land within this long of each other. */
export const ROYALS = { count: 3, windowMs: 10 * 60_000 } as const;

/** 48 hands of five in a row in a deck, 4 royals in 2,598,960 hands. */
const ROYALS_PER_MILLION_DECKS = (48 * 4 * 1e6) / 2_598_960;

export const GOALS: Record<GoalId, GoalDef> = {
  cash_dash: { name: 'Cash Dash', icon: '$', size: 1, minutes: 15, money: true, target: (g) => tidy(2.8e7 * g.early), text: (n) => `Earn ${cash(n)}` },
  tables: { name: 'Grand Opening', icon: '⊞', size: 1, minutes: 25, target: (g) => Math.min(10, Math.round(2 + 4 * g.count)), text: (n) => `Have ${n} tables open`, clash: ['small_room', 'no_spades'] },
  quads: { name: 'Four Play', icon: '4', size: 1, minutes: 20, target: (g) => tidy(310 * g.count), text: (n) => `Find ${whole(n)} four of a kinds`, clash: ['no_spades'] },
  decks: { name: 'Dealer\'s Shift', icon: '▤', size: 1, minutes: 20, target: (g) => tidy(28_000 * g.count), text: (n) => `Shuffle ${whole(n)} decks` },
  big_one: { name: 'The Big One', icon: '★', size: 2, minutes: 40, money: true, target: (g) => tidy(2.7e5 * g.best), text: (n) => `Earn ${cash(n)} in one shuffle` },
  cash_haul: { name: 'Big Haul', icon: '⛁', size: 2, minutes: 45, money: true, target: (g) => tidy(1.1e9 * g.money), text: (n) => `Earn ${cash(n)}` },
  straight_flush: { name: 'Straight and Narrow', icon: '⇒', size: 2, minutes: 40, target: (g) => tidy(120 * g.count), text: (n) => `Find ${whole(n)} straight flushes` },
  royals: { name: 'Royal Family', icon: '♛', size: 1, minutes: null, target: () => ROYALS.count, text: (n) => `Find ${n} Royal Flushes within ${ROYALS.windowMs / 60_000} minutes of each other` },
  every_hand: { name: 'By the Book', icon: '▦', size: 3, minutes: null, target: () => 1, text: () => 'Find every poker hand' },
};
export const GOAL_IDS = Object.keys(GOALS) as GoalId[];
export const goalTime = (id: GoalId): string => (GOALS[id].minutes ? `in ${GOALS[id].minutes} minutes` : 'no time limit');

// ── Rewards ──────────────────────────────────────────────────────────────

export type RewardId = 'charm' | 'double' | 'cash' | 'boxes' | 'pay' | 'rush' | 'platinum';
const CHARM = { 1: 'rare', 2: 'epic', 3: 'legendary' } as const;
export const REWARD = {
  charm: CHARM,
  doubleMin: { 1: 20, 2: 45, 3: 90 },
  cashMin: { 1: 15, 2: 35, 3: 70 },
  boxes: { 1: 2, 2: 4, 3: 8 },
  pay: { 1: 0.02, 2: 0.04, 3: 0.08 },
  /** Most that Regulars can add up to. */
  payMax: 0.5,
  rushMin: { 1: 8, 2: 18, 3: 35 },
  platinum: { 1: 0, 2: 1, 3: 2 },
} as const;
export const REWARDS: Record<RewardId, { name: string; icon: string; text: (size: Size) => string }> = {
  charm: { name: 'Lucky Charm', icon: '♣', text: (z) => `${CHARM[z] === 'epic' ? 'An' : 'A'} ${CHARM[z][0]!.toUpperCase()}${CHARM[z].slice(1)} Lucky Charm` },
  double: { name: 'Double Cash', icon: '×2', text: (z) => `Your casino pays ×2 for ${REWARD.doubleMin[z]} minutes of play` },
  cash: { name: 'Cash Drop', icon: '$', text: (z) => `${REWARD.cashMin[z]} minutes of your casino's pay, all at once` },
  boxes: { name: 'Reward Boxes', icon: '▣', text: (z) => `${REWARD.boxes[z]} of the Pit Boss's reward boxes` },
  pay: { name: 'Regulars', icon: '♥', text: (z) => `Every shuffle pays ${Math.round(REWARD.pay[z] * 100)}% more, for good` },
  rush: { name: 'Party Bus', icon: '♪', text: (z) => `${REWARD.rushMin[z]} minutes of Rush Hour, right away` },
  platinum: { name: 'Platinum', icon: '♛', text: (z) => `${REWARD.platinum[z]} platinum chip${REWARD.platinum[z] === 1 ? '' : 's'} to spend on talents` },
};
export const REWARD_IDS = Object.keys(REWARDS) as RewardId[];

// ── What's kept in the save ──────────────────────────────────────────────

export interface BonusPicks { boost: BoostId; handicap: HandicapId; goal: GoalId; reward: RewardId }
/** Every card in the order it was shuffled. The first three that fit are shown. */
export interface BonusOffer { boosts: BoostId[]; handicaps: HandicapId[]; goals: GoalId[]; rewards: RewardId[] }

/** How a run ended. */
export type BonusEnd = 'won' | 'lost' | 'quit';
/** The quickest win at one goal. What it asked for depends on the run, so that's kept too. */
export interface BonusBest { ms: number; target: number; boost: BoostId; handicap: HandicapId }
/** Everything known about one goal. */
export interface GoalRecord { played: number; won: number; wonMs: number; best: BonusBest | null }
/** One finished run, for the list of the latest. */
export interface BonusLog extends BonusPicks { end: BonusEnd; target: number; ms: number; at: number }
/** Kept since January 2027: runs before that are only in `played` and `won`. */
export interface BonusRecords {
  goals: Partial<Record<GoalId, GoalRecord>>;
  lost: number;
  quit: number;
  /** Time in bonus casinos, wins or not, and the longest single run. */
  playedMs: number;
  longestMs: number;
  /** Wins in a row. */
  streak: number;
  bestStreak: number;
  /** Newest first. */
  log: BonusLog[];
}
export const BONUS_LOG = 10;
export const emptyRecords = (): BonusRecords => ({ goals: {}, lost: 0, quit: 0, playedMs: 0, longestMs: 0, streak: 0, bestStreak: 0, log: [] });

/** Kept by the real casino. */
export interface BonusState {
  open: boolean;
  offer: BonusOffer | null;
  played: number;
  won: number;
  /** What Regulars add to every shuffle, for good. */
  pay: number;
  /** Double Cash left, in time played. */
  doubleMs: number;
  records: BonusRecords;
}
export const emptyBonus = (): BonusState => ({ open: false, offer: null, played: 0, won: 0, pay: 0, doubleMs: 0, records: emptyRecords() });

/** Counts that carry over to the real casino when the run ends. */
export type BonusCounts = Record<string, number>;

/** The run under way. Only the bonus casino has one. */
export interface BonusRun extends BonusPicks {
  target: number;
  size: Size;
  limitMs: number | null;
  /** Time on screen since it began. The clock stops while the game is away. */
  playedMs: number;
  best: number;
  /** When each royal turned up, in playedMs. */
  royals: number[];
  done: 'won' | 'lost' | 'quit' | null;
  /** The bonus casino's counts when it opened. */
  from: BonusCounts;
  /** What the real casino had when the run began. */
  home: { cash: number; earned: number; shuffles: number; tiers: number; hands: number };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const oneOf = <T extends string>(ids: readonly T[], v: unknown): T | null => ids.find((id) => id === v) ?? null;

/** All of the ids, saved order first: a card added later joins the end. */
function order<T extends string>(ids: readonly T[], raw: unknown): T[] {
  const kept = Array.isArray(raw) ? raw.map((x) => oneOf(ids, x)).filter((x) => x !== null) as T[] : [];
  return [...new Set([...kept, ...ids])];
}

function loadRecords(raw: unknown): BonusRecords {
  const out = emptyRecords();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<BonusRecords>;
  for (const id of GOAL_IDS) {
    const g = r.goals?.[id];
    if (!g || !num(g.played)) continue;
    const boost = oneOf(BOOST_IDS, g.best?.boost), handicap = oneOf(HANDICAP_IDS, g.best?.handicap);
    out.goals[id] = {
      played: Math.floor(num(g.played)), won: Math.floor(num(g.won)), wonMs: num(g.wonMs),
      best: g.best && boost && handicap && num(g.best.ms) ? { ms: num(g.best.ms), target: num(g.best.target), boost, handicap } : null,
    };
  }
  for (const k of ['lost', 'quit', 'streak', 'bestStreak'] as const) out[k] = Math.floor(num(r[k]));
  out.playedMs = num(r.playedMs);
  out.longestMs = num(r.longestMs);
  for (const x of Array.isArray(r.log) ? r.log : []) {
    const boost = oneOf(BOOST_IDS, x?.boost), handicap = oneOf(HANDICAP_IDS, x?.handicap);
    const goal = oneOf(GOAL_IDS, x?.goal), reward = oneOf(REWARD_IDS, x?.reward), end = oneOf(['won', 'lost', 'quit'] as const, x?.end);
    if (boost && handicap && goal && reward && end) out.log.push({ boost, handicap, goal, reward, end, target: num(x.target), ms: num(x.ms), at: num(x.at) });
  }
  out.log.length = Math.min(out.log.length, BONUS_LOG);
  return out;
}

/** What a finished run did to the records: `beat` is the old best time it took. */
export interface NewBest { first: boolean; beat: number | null }

/** A run that counts is over: put it in the books. Says so if it's the fastest win at its goal. */
export function recordRun(b: BonusState, run: BonusRun, at = Date.now()): NewBest | null {
  const end = run.done ?? 'quit', won = end === 'won', rec = b.records, ms = run.playedMs;
  b.played += 1;
  if (won) b.won += 1;
  else rec[end] += 1;
  rec.playedMs += ms;
  rec.longestMs = Math.max(rec.longestMs, ms);
  rec.streak = won ? rec.streak + 1 : 0;
  rec.bestStreak = Math.max(rec.bestStreak, rec.streak);
  const { boost, handicap, goal, reward, target } = run;
  rec.log = [{ boost, handicap, goal, reward, end, target, ms, at }, ...rec.log].slice(0, BONUS_LOG);
  const g = (rec.goals[goal] ??= { played: 0, won: 0, wonMs: 0, best: null });
  g.played += 1;
  if (!won) return null;
  g.won += 1;
  g.wonMs += ms;
  const old = g.best;
  if (old && old.ms <= ms) return null;
  g.best = { ms, target, boost, handicap };
  return { first: !old, beat: old?.ms ?? null };
}

/** Headline numbers. Times cover the wins they were kept for. */
export function recordTotals(b: BonusState): { timed: number; averageMs: number | null; fastest: (BonusBest & { goal: GoalId }) | null; earlier: number } {
  let timed = 0, sum = 0, played = 0, fastest: (BonusBest & { goal: GoalId }) | null = null;
  for (const goal of GOAL_IDS) {
    const g = b.records.goals[goal];
    if (!g) continue;
    played += g.played; timed += g.won; sum += g.wonMs;
    if (g.best && (!fastest || g.best.ms < fastest.ms)) fastest = { ...g.best, goal };
  }
  return { timed, averageMs: timed ? sum / timed : null, fastest, earlier: Math.max(0, b.played - played) };
}

export function loadBonus(raw: unknown): BonusState {
  const out = emptyBonus();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<BonusState>;
  out.open = r.open === true;
  out.played = Math.floor(num(r.played));
  out.won = Math.floor(num(r.won));
  out.pay = Math.min(REWARD.payMax, num(r.pay));
  out.doubleMs = num(r.doubleMs);
  out.records = loadRecords(r.records);
  if (r.offer && typeof r.offer === 'object') {
    out.offer = {
      boosts: order(BOOST_IDS, r.offer.boosts), handicaps: order(HANDICAP_IDS, r.offer.handicaps),
      goals: order(GOAL_IDS, r.offer.goals), rewards: order(REWARD_IDS, r.offer.rewards),
    };
  }
  return out;
}

export function loadBonusRun(raw: unknown): BonusRun | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<BonusRun>;
  const boost = oneOf(BOOST_IDS, r.boost), handicap = oneOf(HANDICAP_IDS, r.handicap);
  const goal = oneOf(GOAL_IDS, r.goal), reward = oneOf(REWARD_IDS, r.reward);
  if (!boost || !handicap || !goal || !reward || !num(r.target)) return null;
  const from: BonusCounts = {};
  for (const [k, v] of Object.entries(r.from ?? {})) from[k] = num(v);
  return {
    boost, handicap, goal, reward, target: num(r.target), size: GOALS[goal].size,
    limitMs: r.limitMs ? num(r.limitMs) : null, playedMs: num(r.playedMs), best: num(r.best),
    royals: Array.isArray(r.royals) ? r.royals.map(num).slice(-ROYALS.count) : [],
    done: r.done === 'won' || r.done === 'lost' || r.done === 'quit' ? r.done : null, from,
    home: { cash: num(r.home?.cash), earned: num(r.home?.earned), shuffles: num(r.home?.shuffles), tiers: num(r.home?.tiers), hands: num(r.home?.hands) },
  };
}

// ── The offer ────────────────────────────────────────────────────────────

function shuffled<T>(list: readonly T[], rnd: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
export const dealOffer = (rnd: () => number = Math.random): BonusOffer => ({
  boosts: shuffled(BOOST_IDS, rnd), handicaps: shuffled(HANDICAP_IDS, rnd),
  goals: shuffled(GOAL_IDS, rnd), rewards: shuffled(REWARD_IDS, rnd),
});

/** Cards shown at each step. */
export const CARDS = 3;
export const offeredBoosts = (o: BonusOffer): BoostId[] => o.boosts.slice(0, CARDS);
export const offeredHandicaps = (o: BonusOffer, boost: BoostId): HandicapId[] =>
  o.handicaps.filter((x) => !CLASH[boost]?.includes(x)).slice(0, CARDS);
/** Always at least two lengths of goal, so there's a real choice. */
export function offeredGoals(o: BonusOffer, handicap: HandicapId, boost: BoostId): GoalId[] {
  // (House Keys would have the tables open already.)
  const fit = o.goals.filter((g) => !GOALS[g].clash?.includes(handicap) && !(g === 'tables' && boost === 'four_tables'));
  const out = fit.slice(0, CARDS);
  if (out.every((g) => GOALS[g].size === GOALS[out[0]!].size)) {
    const other = fit.find((g) => GOALS[g].size !== GOALS[out[0]!].size);
    if (other) out[CARDS - 1] = other;
  }
  return out;
}
export const offeredRewards = (o: BonusOffer, goal: GoalId, bonus: BonusState): RewardId[] =>
  o.rewards.filter((r) => (r !== 'platinum' || REWARD.platinum[GOALS[goal].size] > 0)
    && (r !== 'pay' || bonus.pay < REWARD.payMax)).slice(0, CARDS);

/** Are these four something the offer really has on the table? */
export function validPicks(o: BonusOffer, p: BonusPicks, bonus: BonusState): boolean {
  return offeredBoosts(o).includes(p.boost) && offeredHandicaps(o, p.boost).includes(p.handicap)
    && offeredGoals(o, p.handicap, p.boost).includes(p.goal) && offeredRewards(o, p.goal, bonus).includes(p.reward);
}

// ── What the terms do ────────────────────────────────────────────────────

export const boostOn = (s: GameState, id: BoostId): boolean => s.bonusRun?.boost === id;
export const handicapOn = (s: GameState, id: string): boolean => s.bonusRun?.handicap === id;

/** What decks and tables cost under the run's terms. */
export const bonusPrice = (s: GameState): number =>
  (boostOn(s, 'trade_price') ? BOOST.price : 1) * (handicapOn(s, 'dear') ? HANDICAP.price : 1);
export const bonusTableCap = (s: GameState): number => (handicapOn(s, 'small_room') ? HANDICAP.tables : Infinity);
export const bonusStartDecks = (s: GameState): number => (boostOn(s, 'stacked') ? BOOST.decks - 1 : 0);
export const bonusStartHands = (s: GameState): number => (boostOn(s, 'many_hands') ? BOOST.multiHand : 0);
export const hotStartLeft = (s: GameState): number =>
  (boostOn(s, 'hot_start') ? Math.max(0, BOOST.hotMs - s.bonusRun!.playedMs) : 0);
/** On every shuffle: the run's boost, and what earlier runs won. Double Cash is
 *  for time played, so trips away go without it. */
export const bonusPayMult = (s: GameState): number =>
  (1 + s.bonus.pay) * (hotStartLeft(s) > 0 ? BOOST.hotMult : 1);
export const doubleCashOn = (s: GameState): boolean => !s.bonusRun && s.bonus.doubleMs > 0;
export const touchMult = (s: GameState): number => (boostOn(s, 'magic_touch') ? BOOST.touchMult : 1);

/** Per-hand terms. Fields are left out when they have nothing to do. */
export function bonusHandMods(s: GameState): {
  filter?: (type: HandType, cards: Card[]) => boolean;
  mult?: (type: HandType) => number;
} {
  const out: ReturnType<typeof bonusHandMods> = {};
  if (handicapOn(s, 'no_spades')) out.filter = (_t, cards) => cards.every((c) => c.suit !== 'Spades');
  if (boostOn(s, 'long_suit')) out.mult = (t) => (t === 'Straight' || t === 'Flush' || t === 'Straight Flush' || t === 'Royal Flush' ? BOOST.handMult : 1);
  return out;
}

// ── Progress ─────────────────────────────────────────────────────────────

/** How far along the goal is, in its own units. */
export function goalProgress(s: GameState): number {
  const r = s.bonusRun;
  if (!r) return 0;
  const since = (key: string, now: number): number => now - (r.from[key] ?? 0);
  switch (r.goal) {
    case 'cash_dash':
    case 'cash_haul': return s.stats.runMoney;
    case 'big_one': return r.best;
    case 'tables': return s.tables.length;
    case 'quads': return since('fourOfAKindsFound', s.stats.fourOfAKindsFound);
    case 'straight_flush': return since('straightFlushesFound', s.stats.straightFlushesFound);
    case 'decks': return since('totalShuffles', s.stats.totalShuffles);
    case 'royals': return r.royals.filter((at) => r.playedMs - at < ROYALS.windowMs).length;
    case 'every_hand': return s.bookShare;
  }
}
/** "1,240 / 3,000", "$2.1M / $8M" or "64.2%". */
export function progressText(s: GameState): string {
  const r = s.bonusRun;
  if (!r) return '';
  const have = Math.min(r.target, goalProgress(s));
  if (r.goal === 'every_hand') return `${(Math.floor(have * 1000) / 10).toFixed(1)}%`;
  const show = GOALS[r.goal].money ? cash : (n: number) => whole(Math.floor(n));
  return `${show(have)} / ${show(r.target)}`;
}
export const goalText = (r: Pick<BonusRun, 'goal' | 'target'>): string => GOALS[r.goal].text(r.target);

/** The engine calls this after each shuffle of the floor. */
export function noteBonusShuffle(s: GameState, gained: number): void {
  const r = s.bonusRun;
  if (r && !r.done && gained > r.best) r.best = gained;
}
/** A Royal Flush turned up (`n` of them). */
export function noteBonusRoyals(s: GameState, n: number): void {
  const r = s.bonusRun;
  if (r && !r.done) r.royals = [...r.royals, ...Array<number>(n).fill(r.playedMs)].slice(-ROYALS.count);
}
/** A big floor deals only some of its decks for real (shuffle.ts). The rest get
 *  their fair chance of a Royal Flush here, one at a time, so a single royal
 *  that was seen never counts for several. */
export function rollBonusRoyals(s: GameState, decks: number): void {
  if (s.bonusRun?.goal !== 'royals') return;
  if (Math.random() < (decks * ROYALS_PER_MILLION_DECKS) / 1e6) noteBonusRoyals(s, 1);
}
