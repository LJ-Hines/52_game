/**
 * Missions — Daily Hands (three one-day objectives, reset at local
 * midnight) and Weekly Missions (three harder objectives, reset Monday
 * 00:00 local). Both are on from the very start of the game.
 *
 * Which missions come up follows the date / week key, so everyone gets the same
 * ones. How much they ask for follows how fast the player's casino has been
 * dealing (MISSION_SIZES), and is fixed when the set begins. A week's progress uses the same shape as a
 * day's (`DailyProgress`, keyed by week), so the same counting code runs both.
 *
 * Reward: a few minutes of the casino's pay, worked out on completion.
 */

import type { GameState } from './state';
import { SUITS, type HandType, type Suit } from '../core/types';
import { autoIntervalMs } from './trials';
import { LAP_HANDS } from './laps';

export type DailyMetric =
  | { kind: 'shuffles'; count: number }
  | { kind: 'pairs'; count: number }
  | { kind: 'flush_any_suit'; count: number }
  /** `count` of each suit (sets from before Dec 2026: 1). */
  | { kind: 'flush_all_suits'; count?: number }
  | { kind: 'specific_hand'; hand: HandType; count: number }
  /** New hands added to the Hands collection. */
  | { kind: 'collection_new'; count: number };

export interface DailyObjective {
  id: string;
  metric: DailyMetric;
  /** Reward: this many minutes of the casino's pay, `flatBonus` at the least.
   *  Worked out on completion. */
  rewardMult: number;
  flatBonus: number;
  /** Free-text label for UI. */
  label: string;
}

export interface DailyProgress {
  /** Local-date key, e.g. "2025-12-01". Used to detect day rollover. */
  dateKey: string;
  objectives: DailyObjective[];
  /** Per-objective progress counters. */
  progress: Record<string, number>;
  /** Per-objective completion flags. */
  completed: Record<string, boolean>;
  /** Per-objective awarded $ (so we don't double-pay on save reload). */
  awarded: Record<string, number>;
  /** Stats snapshot taken at day start so counts are "today only". */
  baseline: {
    totalShuffles: number;
    totalPairs: number;
    flushesBySuit: Record<Suit, number>;
    threeOfAKindsFound: number;
    fullHousesFound: number;
    fourOfAKindsFound: number;
    straightFlushesFound: number;
    royalFlushesFound: number;
    straightsFound: number;
    /** Hands in the collection at the start (weekly "discover" missions). */
    handsFound?: number;
  };
  /** Set on sets created with a real stats baseline (saves from before
   *  missions were always-on may hold a zero baseline). */
  live?: boolean;
}

/** Local YYYY-MM-DD. */
export function dateKeyFor(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Cyrb53-derived seeded RNG. Deterministic per date string. */
function seededRng(seed: string): () => number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  let s = (h1 ^ h2) >>> 0;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) >>> 0;
    s = Math.imul(s ^ (s >>> 12), 0x297a2d39) >>> 0;
    s ^= s >>> 13;
    return (s >>> 0) / 0xffffffff;
  };
}

/**
 * How big a mission is, in minutes of dealing at the casino's own recent pace
 * (`state.dealPace`), so it takes about as long in the first hour as in the
 * fiftieth. All three count at once, so a set takes as long as its longest.
 * `pay` is the reward, in minutes of the casino's pay when it's finished.
 */
export const MISSION_SIZES = {
  daily: [{ minutes: 10, pay: 3 }, { minutes: 20, pay: 5 }, { minutes: 30, pay: 8 }],
  weekly: [{ minutes: 90, pay: 12 }, { minutes: 150, pay: 20 }, { minutes: 240, pay: 35 }],
} as const;
/** Decks a minute a set is sized for at the least: a young casino grows a lot
 *  while its first missions run. */
const MIN_PACE = { daily: 3_000, weekly: 10_000 } as const;

/** Goals are whole, easy numbers: 1,234 → 1,200. */
function tidy(n: number): number {
  const step = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1));
  return Math.max(1, Math.round(n / step) * step);
}

interface ObjectiveTemplate {
  id: string;
  /** How many turn up per deck dealt (measured with the engine). */
  perDeck: number;
  label: (n: string) => string;
  metric: (n: number) => DailyMetric;
}
const DECKS = (n: string): string => `Shuffle ${n} decks`;
const hand = (id: string, type: HandType, perDeck: number, plural: string): ObjectiveTemplate =>
  ({ id, perDeck, label: (n) => `Find ${n} ${plural}`, metric: (count) => ({ kind: 'specific_hand', hand: type, count }) });

/** Only hands that count wherever they turn up in a deck. Pairs, two pairs and
 *  threes count when they score, which a cut pay table or a House Rule can stop. */
const TEMPLATES: ObjectiveTemplate[] = [
  { id: 'shuffles', perDeck: 1, label: DECKS, metric: (count) => ({ kind: 'shuffles', count }) },
  hand('straights', 'Straight', 0.188, 'straights'),
  { id: 'flush_any', perDeck: 0.094, label: (n) => `Find ${n} flushes (any suit)`, metric: (count) => ({ kind: 'flush_any_suit', count }) },
  { id: 'flush_rainbow', perDeck: 0.023, label: (n) => `Find ${n} flushes in every suit`, metric: (count) => ({ kind: 'flush_all_suits', count }) },
  hand('full_house', 'Full House', 0.07, 'full houses'),
  hand('quads', 'Four of a Kind', 0.0117, 'four-of-a-kinds'),
  hand('straight_flush', 'Straight Flush', 0.00071, 'straight flushes'),
];

/** Weekly missions: rarer hands, and hours of dealing. */
const WEEKLY_TEMPLATES: ObjectiveTemplate[] = [
  hand('w_royal', 'Royal Flush', 0.000074, 'Royal Flushes'),
  hand('w_straight_flush', 'Straight Flush', 0.00071, 'straight flushes'),
  hand('w_quads', 'Four of a Kind', 0.0117, 'four-of-a-kinds'),
  hand('w_full_house', 'Full House', 0.07, 'full houses'),
  { id: 'w_flushes', perDeck: 0.094, label: (n) => `Find ${n} flushes`, metric: (count) => ({ kind: 'flush_any_suit', count }) },
  { id: 'w_shuffles', perDeck: 1, label: DECKS, metric: (count) => ({ kind: 'shuffles', count }) },
  { id: 'w_collection', perDeck: 0, label: (n) => `Discover ${n} new hands for the collection`, metric: (count) => ({ kind: 'collection_new', count }) },
];

/** New hands in `minutes`. A full book takes about 800,000 decks looked
 *  through, and a big floor only looks through some of what it deals. */
const newHands = (pace: number, minutes: number): number =>
  (Math.min(pace, 4_000 + pace * 0.27) * minutes * LAP_HANDS) / 800_000;

/** Today's 3 objectives. Which ones come up follows the date, the same for
 *  everyone; how much each asks for follows `pace`. */
export function generateObjectives(dateKey: string, pace = 0): DailyObjective[] {
  return pickObjectives(dateKey, TEMPLATES, 'daily', pace);
}

/** This week's 3 missions, from the week key. */
export function generateWeekly(weekKey: string, pace = 0): DailyObjective[] {
  return pickObjectives(weekKey, WEEKLY_TEMPLATES, 'weekly', pace);
}

function pickObjectives(seed: string, templates: ObjectiveTemplate[], kind: 'daily' | 'weekly', pace: number): DailyObjective[] {
  const rng = seededRng(seed);
  const pool = [...templates];
  const decks = Math.max(MIN_PACE[kind], pace);
  return MISSION_SIZES[kind].map((size) => {
    const t = pool.splice(Math.floor(rng() * pool.length), 1)[0]!;
    const minutes = size.minutes * (0.85 + rng() * 0.3);
    const n = tidy(t.perDeck ? t.perDeck * decks * minutes : newHands(decks, minutes));
    return { id: t.id, metric: t.metric(n), label: t.label(n.toLocaleString('en-US')), rewardMult: size.pay, flatBonus: kind === 'daily' ? 1_000 : 25_000 };
  });
}

// ── The casino's pace ────────────────────────────────────────────────────
/** How long the pace looks back, in time spent dealing. */
const PACE_MS = 90 * 60_000;
/** Decks a minute the floor deals right now on Auto-Shuffle. */
const autoPace = (s: GameState): number => (s.shop.autoShuffleUnlocked ? (s.totalLines() * 60_000) / autoIntervalMs(s) : 0);

/** Auto-Shuffle has been dealing for `ms` more. Averaging over the last hours
 *  of play means a cash-out or a one-table run doesn't leave missions sized
 *  for a floor the player hasn't got. */
export function notePace(s: GameState, ms: number): void {
  if (!s.shop.autoShuffleUnlocked || !s.shop.autoShuffleEnabled) return;
  s.dealPace += (autoPace(s) - s.dealPace) * (1 - Math.exp(-ms / PACE_MS));
}
/** For a save from before the pace was kept: a typical one for its stage. */
export function guessPace(s: GameState): number {
  const runs = s.angel.cashOuts ?? 0;
  return Math.max(autoPace(s) * 0.7, runs ? Math.min(28_000, 8_000 + 4_000 * runs) : 0);
}

/** Local Monday of this week, as "W-YYYY-MM-DD". */
export function weekKeyFor(d: Date = new Date()): string {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return 'W-' + dateKeyFor(m);
}

/** When the current set ends (local midnight / next Monday 00:00). */
export function missionEndsAt(kind: 'daily' | 'weekly', now: Date = new Date()): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (kind === 'weekly') d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
  return d.getTime();
}

/** A fresh mission set with progress counted from the current stats. */
export function freshMissions(kind: 'daily' | 'weekly', state: GameState | null): DailyProgress {
  const dateKey = kind === 'daily' ? dateKeyFor() : weekKeyFor();
  // A floor that's growing fast is already well ahead of its average.
  const pace = state ? Math.max(state.dealPace, autoPace(state) * 0.7) : 0;
  const objectives = kind === 'daily' ? generateObjectives(dateKey, pace) : generateWeekly(dateKey, pace);
  return {
    dateKey,
    objectives,
    live: true,
    progress: Object.fromEntries(objectives.map((o) => [o.id, 0])),
    completed: Object.fromEntries(objectives.map((o) => [o.id, false])),
    awarded: Object.fromEntries(objectives.map((o) => [o.id, 0])),
    baseline: snapshotBaseline(state),
  };
}

export function emptyDaily(state: GameState | null = null): DailyProgress {
  return freshMissions('daily', state);
}

export function snapshotBaseline(state: GameState | null): DailyProgress['baseline'] {
  if (!state) {
    return {
      totalShuffles: 0, totalPairs: 0,
      flushesBySuit: { Spades: 0, Hearts: 0, Diamonds: 0, Clubs: 0 },
      threeOfAKindsFound: 0, fullHousesFound: 0, fourOfAKindsFound: 0,
      straightFlushesFound: 0, royalFlushesFound: 0, straightsFound: 0, handsFound: 0,
    };
  }
  return {
    totalShuffles: state.stats.totalShuffles,
    totalPairs: state.stats.totalPairs,
    flushesBySuit: {
      Spades: state.stats.flushesBySuit.Spades,
      Hearts: state.stats.flushesBySuit.Hearts,
      Diamonds: state.stats.flushesBySuit.Diamonds,
      Clubs: state.stats.flushesBySuit.Clubs,
    },
    threeOfAKindsFound: state.stats.threeOfAKindsFound,
    fullHousesFound: state.stats.fullHousesFound,
    fourOfAKindsFound: state.stats.fourOfAKindsFound,
    straightFlushesFound: state.stats.straightFlushesFound,
    royalFlushesFound: state.stats.royalFlushesFound,
    straightsFound: state.stats.straightsFound,
    handsFound: collectionSize(state),
  };
}

function collectionSize(state: GameState): number {
  // Finished laps and books cleared by a cash-out count too, so a mission
  // keeps its progress when one ends.
  let n = state.collectionLaps * LAP_HANDS + state.handsBanked;
  for (const s of Object.values(state.handCollection.found)) n += s?.size ?? 0;
  return n;
}

/** Compute the current "today" value for a metric using state - baseline. */
export function currentValue(metric: DailyMetric, state: GameState, daily: DailyProgress): number {
  const b = daily.baseline;
  switch (metric.kind) {
    case 'shuffles':
      return state.stats.totalShuffles - b.totalShuffles;
    case 'pairs':
      return state.stats.totalPairs - b.totalPairs;
    case 'specific_hand':
      switch (metric.hand) {
        case 'Three of a Kind':  return state.stats.threeOfAKindsFound - b.threeOfAKindsFound;
        case 'Full House':       return state.stats.fullHousesFound - b.fullHousesFound;
        case 'Four of a Kind':   return state.stats.fourOfAKindsFound - b.fourOfAKindsFound;
        case 'Straight Flush':   return state.stats.straightFlushesFound - b.straightFlushesFound;
        case 'Royal Flush':      return state.stats.royalFlushesFound - b.royalFlushesFound;
        case 'Straight':         return state.stats.straightsFound - b.straightsFound;
        default: return 0;
      }
    case 'flush_any_suit': {
      const f = state.stats.flushesBySuit;
      return (f.Spades - b.flushesBySuit.Spades) +
             (f.Hearts - b.flushesBySuit.Hearts) +
             (f.Diamonds - b.flushesBySuit.Diamonds) +
             (f.Clubs - b.flushesBySuit.Clubs);
    }
    case 'flush_all_suits':
      return SUITS.reduce((n, x) =>
        n + Math.min(metric.count ?? 1, state.stats.flushesBySuit[x] - b.flushesBySuit[x]), 0);
    case 'collection_new':
      return collectionSize(state) - (b.handsFound ?? collectionSize(state));
  }
}

export function targetValue(metric: DailyMetric): number {
  switch (metric.kind) {
    case 'shuffles': return metric.count;
    case 'pairs': return metric.count;
    case 'specific_hand': return metric.count;
    case 'flush_any_suit': return metric.count;
    case 'flush_all_suits': return 4 * (metric.count ?? 1);
    case 'collection_new': return metric.count;
  }
}

/** What a finished mission pays: `rewardMult` minutes of the casino's pay. */
export function rewardFor(obj: DailyObjective, payPerMinute: number): number {
  return Math.round(Math.max(obj.flatBonus, obj.rewardMult * payPerMinute));
}

/** True if the dateKey rolled over; caller should reset progress. */
export function dailyExpired(daily: DailyProgress): boolean {
  return daily.dateKey !== dateKeyFor();
}

export function weeklyExpired(weekly: DailyProgress): boolean {
  return weekly.dateKey !== weekKeyFor();
}
