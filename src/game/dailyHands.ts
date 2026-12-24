/**
 * Missions — Daily Hands (three one-day objectives, reset at local
 * midnight) and Weekly Missions (three harder objectives, reset Monday
 * 00:00 local). Both are on from the very start of the game.
 *
 * Goals are deterministically generated from the date / week key so every
 * device shows the same set. A week's progress uses the same shape as a
 * day's (`DailyProgress`, keyed by week), so the same counting code runs both.
 *
 * Reward: cash bonus on completion (proportional to current rolling income).
 */

import type { GameState } from './state';
import type { HandType, Suit } from '../core/types';
import { LAP_HANDS } from './laps';

export type DailyMetric =
  | { kind: 'shuffles'; count: number }
  | { kind: 'pairs'; count: number }
  | { kind: 'two_pairs'; count: number }
  | { kind: 'flush_any_suit'; count: number }
  | { kind: 'flush_all_suits' } // 1 of each suit
  | { kind: 'specific_hand'; hand: HandType; count: number }
  | { kind: 'single_shuffle_payout'; min: number }
  /** New hands added to the Hands collection. */
  | { kind: 'collection_new'; count: number };

export interface DailyObjective {
  id: string;
  metric: DailyMetric;
  /** Reward = round(rewardMult * rollingHourly + flatBonus). Calculated on
   *  completion so it scales with the player's progression. */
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
    twoPairsFound: number;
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
  /** Snapshot of best single-shuffle payout today. */
  bestPayoutToday: number;
  /** Snapshot of suits that contributed at least one flush today. */
  suitsFlushedToday: Suit[];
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

interface ObjectiveTemplate {
  id: string;
  label: (n: number) => string;
  metric: (n: number) => DailyMetric;
  pickN: (rng: () => number) => number;
  rewardMult: number;
  flatBonus: number;
}

const TEMPLATES: ObjectiveTemplate[] = [
  {
    id: 'shuffles',
    label: (n) => `Manual or auto shuffles: ${n}`,
    metric: (n) => ({ kind: 'shuffles', count: n }),
    pickN: (r) => 50 + Math.floor(r() * 200),
    rewardMult: 0.6,
    flatBonus: 1000,
  },
  {
    id: 'pairs',
    label: (n) => `Find ${n} pairs`,
    metric: (n) => ({ kind: 'pairs', count: n }),
    pickN: (r) => 50 + Math.floor(r() * 150),
    rewardMult: 0.4,
    flatBonus: 1500,
  },
  {
    id: 'two_pairs',
    label: (n) => `Find ${n} two-pair hands`,
    metric: (n) => ({ kind: 'two_pairs', count: n }),
    pickN: (r) => 20 + Math.floor(r() * 60),
    rewardMult: 0.7,
    flatBonus: 3000,
  },
  {
    id: 'three_kind',
    label: (n) => `Find ${n} three-of-a-kinds`,
    metric: (n) => ({ kind: 'specific_hand', hand: 'Three of a Kind', count: n }),
    pickN: (r) => 5 + Math.floor(r() * 25),
    rewardMult: 1.2,
    flatBonus: 4000,
  },
  {
    id: 'flush_any',
    label: (n) => `Find ${n} flushes (any suit)`,
    metric: (n) => ({ kind: 'flush_any_suit', count: n }),
    pickN: (r) => 5 + Math.floor(r() * 25),
    rewardMult: 1.4,
    flatBonus: 5000,
  },
  {
    id: 'flush_rainbow',
    label: () => `Find a flush of every suit today`,
    metric: () => ({ kind: 'flush_all_suits' }),
    pickN: () => 1,
    rewardMult: 2.5,
    flatBonus: 15000,
  },
  {
    id: 'big_payout',
    label: (n) => `Score $${n.toLocaleString()} on a single shuffle`,
    metric: (n) => ({ kind: 'single_shuffle_payout', min: n }),
    pickN: (r) => 1000 * Math.pow(2, Math.floor(r() * 6)),
    rewardMult: 1.6,
    flatBonus: 6000,
  },
  {
    id: 'full_house',
    label: (n) => `Land ${n} full houses`,
    metric: (n) => ({ kind: 'specific_hand', hand: 'Full House', count: n }),
    pickN: (r) => 3 + Math.floor(r() * 10),
    rewardMult: 2,
    flatBonus: 8000,
  },
];

/** Weekly missions: rarer hands and bigger counts, bigger rewards. */
const WEEKLY_TEMPLATES: ObjectiveTemplate[] = [
  {
    id: 'w_royal',
    label: () => 'Find a Royal Flush',
    metric: () => ({ kind: 'specific_hand', hand: 'Royal Flush', count: 1 }),
    pickN: () => 1,
    rewardMult: 40,
    flatBonus: 250_000,
  },
  {
    id: 'w_straight_flush',
    label: (n) => `Land ${n} straight flushes`,
    metric: (n) => ({ kind: 'specific_hand', hand: 'Straight Flush', count: n }),
    pickN: (r) => 3 + Math.floor(r() * 4),
    rewardMult: 25,
    flatBonus: 120_000,
  },
  {
    id: 'w_quads',
    label: (n) => `Land ${n} four-of-a-kinds`,
    metric: (n) => ({ kind: 'specific_hand', hand: 'Four of a Kind', count: n }),
    pickN: (r) => 40 + 10 * Math.floor(r() * 7),
    rewardMult: 15,
    flatBonus: 60_000,
  },
  {
    id: 'w_full_house',
    label: (n) => `Land ${n} full houses`,
    metric: (n) => ({ kind: 'specific_hand', hand: 'Full House', count: n }),
    pickN: (r) => 300 + 50 * Math.floor(r() * 11),
    rewardMult: 10,
    flatBonus: 40_000,
  },
  {
    id: 'w_flushes',
    label: (n) => `Find ${n.toLocaleString()} flushes`,
    metric: (n) => ({ kind: 'flush_any_suit', count: n }),
    pickN: (r) => 800 + 100 * Math.floor(r() * 13),
    rewardMult: 8,
    flatBonus: 30_000,
  },
  {
    id: 'w_shuffles',
    label: (n) => `Shuffle ${n.toLocaleString()} decks`,
    metric: (n) => ({ kind: 'shuffles', count: n }),
    pickN: (r) => 25_000 + 5_000 * Math.floor(r() * 11),
    rewardMult: 6,
    flatBonus: 25_000,
  },
  {
    id: 'w_collection',
    label: (n) => `Discover ${n.toLocaleString()} new hands for the collection`,
    metric: (n) => ({ kind: 'collection_new', count: n }),
    pickN: (r) => 3_000 + 1_000 * Math.floor(r() * 8),
    rewardMult: 12,
    flatBonus: 50_000,
  },
];

/** Build today's 3 objectives deterministically from the date key. */
export function generateObjectives(dateKey: string): DailyObjective[] {
  return pickObjectives(dateKey, TEMPLATES);
}

/** This week's 3 missions, from the week key. */
export function generateWeekly(weekKey: string): DailyObjective[] {
  return pickObjectives(weekKey, WEEKLY_TEMPLATES);
}

function pickObjectives(seed: string, templates: ObjectiveTemplate[]): DailyObjective[] {
  const rng = seededRng(seed);
  const pool = [...templates];
  const out: DailyObjective[] = [];
  for (let i = 0; i < 3; i++) {
    if (pool.length === 0) break;
    const idx = Math.floor(rng() * pool.length);
    const t = pool.splice(idx, 1)[0]!;
    const n = t.pickN(rng);
    out.push({
      id: t.id,
      metric: t.metric(n),
      label: t.label(n),
      rewardMult: t.rewardMult,
      flatBonus: t.flatBonus,
    });
  }
  return out;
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
  const objectives = kind === 'daily' ? generateObjectives(dateKey) : generateWeekly(dateKey);
  return {
    dateKey,
    objectives,
    live: true,
    progress: Object.fromEntries(objectives.map((o) => [o.id, 0])),
    completed: Object.fromEntries(objectives.map((o) => [o.id, false])),
    awarded: Object.fromEntries(objectives.map((o) => [o.id, 0])),
    baseline: snapshotBaseline(state),
    bestPayoutToday: 0,
    suitsFlushedToday: [],
  };
}

export function emptyDaily(state: GameState | null = null): DailyProgress {
  const dateKey = dateKeyFor();
  const objectives = generateObjectives(dateKey);
  return {
    dateKey,
    objectives,
    live: true,
    progress: Object.fromEntries(objectives.map((o) => [o.id, 0])),
    completed: Object.fromEntries(objectives.map((o) => [o.id, false])),
    awarded: Object.fromEntries(objectives.map((o) => [o.id, 0])),
    baseline: snapshotBaseline(state),
    bestPayoutToday: 0,
    suitsFlushedToday: [],
  };
}

export function snapshotBaseline(state: GameState | null): DailyProgress['baseline'] {
  if (!state) {
    return {
      totalShuffles: 0, totalPairs: 0, twoPairsFound: 0,
      flushesBySuit: { Spades: 0, Hearts: 0, Diamonds: 0, Clubs: 0 },
      threeOfAKindsFound: 0, fullHousesFound: 0, fourOfAKindsFound: 0,
      straightFlushesFound: 0, royalFlushesFound: 0, straightsFound: 0, handsFound: 0,
    };
  }
  return {
    totalShuffles: state.stats.totalShuffles,
    totalPairs: state.stats.totalPairs,
    twoPairsFound: 0,                     // not tracked persistently — best-effort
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
    case 'two_pairs':
      // Two-pair count not in persistent stats; we track increments directly
      // in `daily.progress`. This branch is unused for state→value reads.
      return daily.progress['two_pairs'] ?? 0;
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
      return daily.suitsFlushedToday.length;
    case 'single_shuffle_payout':
      return daily.bestPayoutToday >= metric.min ? 1 : 0;
    case 'collection_new':
      return collectionSize(state) - (b.handsFound ?? collectionSize(state));
  }
}

export function targetValue(metric: DailyMetric): number {
  switch (metric.kind) {
    case 'shuffles': return metric.count;
    case 'pairs': return metric.count;
    case 'two_pairs': return metric.count;
    case 'specific_hand': return metric.count;
    case 'flush_any_suit': return metric.count;
    case 'flush_all_suits': return 4;
    case 'single_shuffle_payout': return 1;
    case 'collection_new': return metric.count;
  }
}

/** Compute reward for a completed objective using the player's recent income. */
export function rewardFor(obj: DailyObjective, recentMedianLineScore: number): number {
  // recentMedianLineScore is "$/line/shuffle" — a rough hourly proxy.
  // Reward ≈ rewardMult × 600× medianLineScore + flatBonus, floored.
  const scaled = obj.rewardMult * 600 * Math.max(1, recentMedianLineScore);
  return Math.max(obj.flatBonus, Math.round(scaled + obj.flatBonus));
}

/** True if the dateKey rolled over; caller should reset progress. */
export function dailyExpired(daily: DailyProgress): boolean {
  return daily.dateKey !== dateKeyFor();
}

export function weeklyExpired(weekly: DailyProgress): boolean {
  return weekly.dateKey !== weekKeyFor();
}
