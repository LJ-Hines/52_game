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
 * DOM-free: the Challenges tab and the HUD read this state; shuffle.ts asks
 * for the handicaps and rewards; main.ts ticks the clock.
 */
import type { Card } from '../core/Card';
import type { HandType } from '../core/types';
import type { GameState } from './state';
import { setRushLengthBonus } from './rushHour';
import { formatMoney as fmt } from '../utils/format';
import { computeAutoInterval } from './economy';

export const TRIAL_MS = 3 * 60_000;
export const TRIAL_TIERS = 3;

export type TrialId = 'club_night' | 'small_ball' | 'hands_only' | 'skeleton_crew';
export const TRIAL_IDS: TrialId[] = ['club_night', 'small_ball', 'hands_only', 'skeleton_crew'];

export interface TrialDef {
  id: TrialId;
  name: string;
  icon: string;
  /** The handicap, as the player reads it. */
  rule: string;
  /** Goal per tier: cash earned from shuffles within TRIAL_MS. */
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
};

const pct = (x: number): string => `+${Math.round(x * 100)}%`;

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
};

export interface ActiveTrial {
  id: TrialId;
  /** Tier being attempted (0-based: 0 = first tier). */
  tier: number;
  startedAt: number;
  endsAt: number;
  /** Cash earned from shuffles so far. */
  score: number;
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

const zeroes = (): Record<TrialId, number> => ({ club_night: 0, small_ball: 0, hands_only: 0, skeleton_crew: 0 });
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
    out.active = { id: a.id, tier: Math.min(TRIAL_TIERS - 1, Math.floor(num(a.tier))), startedAt: num(a.startedAt), endsAt: num(a.endsAt), score: num(a.score) };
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
  if (s.trials.done[id] >= TRIAL_TIERS) return { ok: false, reason: 'All tiers beaten' };
  if (activeTrial(s)) return { ok: false, reason: 'Another challenge is running' };
  return { ok: true };
}

export function startTrial(s: GameState, id: TrialId, now = Date.now()): boolean {
  if (!canStartTrial(s, id).ok) return false;
  const tier = s.trials.done[id];
  s.trials.active = { id, tier, startedAt: now, endsAt: now + TRIAL_MS, score: 0 };
  s.trials.attempts += 1;
  s.events.emit('toast', {
    message: `${TRIALS[id].icon} CHALLENGE · ${TRIALS[id].name.toUpperCase()} ${roman(tier + 1)} · earn ${fmt(trialGoal(id, tier))} in 3:00`,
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

/** Add one shuffle batch's earnings. Clears the tier the moment the goal is hit. */
export function addTrialScore(s: GameState, gained: number, now = Date.now()): void {
  const a = activeTrial(s, now);
  if (!a || !(gained > 0)) return;
  a.score += gained;
  if (a.score > s.trials.best[a.id]) s.trials.best[a.id] = a.score;
  if (a.score < trialGoal(a.id, a.tier)) return;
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
  s.trials.active = null;
  s.events.emit('toast', {
    message: `⏱ TIME! ${TRIALS[a.id].name} ${roman(a.tier + 1)}: ${fmt(a.score)} of ${fmt(trialGoal(a.id, a.tier))}. Grow the casino and try again.`,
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
  const out: ReturnType<typeof trialHandMods> = {};
  if (on === 'club_night') out.filter = (_t, cards) => clubs(cards) > 0;
  else if (on === 'small_ball') out.filter = (t) => !BIG_HANDS.includes(t);
  if (clubBonus || allBonus || clubShare) {
    out.mult = (_t, cards) => {
      let m = 1;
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
  return isOn(s, 'hands_only');
}
/** Skeleton Crew: true for every table but the one the player sits at. */
export function trialTableClosed(s: GameState, tableId: number, now = Date.now()): boolean {
  if (!isOn(s, 'skeleton_crew', now)) return false;
  return tableId !== (s.floorOpenTableId ?? s.activeTableId);
}
/** Hands Only reward: multiply the Auto-Shuffle interval by this. */
export function trialAutoIntervalMult(s: GameState): number {
  return 1 / (1 + TRIAL_REWARD.autoFasterPerTier * s.trials.done.hands_only);
}

/** The Auto-Shuffle interval with the Hands Only reward applied. */
export function autoIntervalMs(s: GameState): number {
  return Math.round(computeAutoInterval(s.shop.autoShuffleSpeedTier, s.angel.levels['velocity'] ?? 0) * trialAutoIntervalMult(s));
}

setRushLengthBonus((s) => TRIAL_REWARD.rushMsPerTier * s.trials.done.skeleton_crew);

// ── Formatting helpers (shared with the UI) ──────────────────────────────

export function roman(n: number): string {
  return ['I', 'II', 'III', 'IV', 'V'][n - 1] ?? String(n);
}
