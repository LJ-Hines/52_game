/**
 * Collection laps — what finishing the Hands collection again is worth.
 *
 * Finding every hand ends a lap: the book starts again from empty and
 * `state.collectionLaps` goes up by one. The lifetime record needs no list of
 * its own, since one finished lap means every hand has been found.
 *
 * It also completes the run: from then on it can be cashed out (state.runRounds).
 * A cash-out clears the book, so every run has to find them all itself.
 * Staying in a finished run starts another round, worth 1 more platinum
 * (platinumForRounds in angelPrestige.ts). Players only see the word "round";
 * laps are the same thing counted over a lifetime.
 *
 *   Lap 1          opens cashing out and the Talent Ledger for good
 *   Lap 2 onwards  one free point on every table's pay table, and one hand to
 *                  master: it pays 10% more on every table, for good
 *
 * A hand can be mastered MASTERY_MAX times, and a pay table holds at most
 * PAY_MAX points a hand, so a very long game can't run away.
 */
import type { GameState } from './state';
import type { HandType } from '../core/types';
import { TRACKED_HANDS, HAND_TOTALS, emptyCollection } from './handCollection';

export const MASTERY_STEP = 0.10;
export const MASTERY_MAX = 5;
/** Hands in one lap. */
export const LAP_HANDS = TRACKED_HANDS.reduce((n, t) => n + HAND_TOTALS[t], 0);

/** Hand → times mastered. */
export type HandMastery = Partial<Record<HandType, number>>;
export function loadMastery(raw: unknown): HandMastery {
  const out: HandMastery = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const hand of TRACKED_HANDS) {
    const n = Math.floor(Number((raw as Record<string, unknown>)[hand]));
    if (n > 0) out[hand] = Math.min(MASTERY_MAX, n);
  }
  return out;
}

/** The lap being played. */
export const currentLap = (s: GameState): number => s.collectionLaps + 1;
/** Laps finished after the first, each worth a point and a mastered hand. */
export const rewardLaps = (s: GameState): number => Math.max(0, s.collectionLaps - 1);

/** Every hand found: bank the lap, open the cash-out and start a fresh book. */
export function finishLap(s: GameState): void {
  s.collectionLaps += 1;
  s.runRounds += 1;
  s.handCollection = emptyCollection();
  s.wanted = null;
  s.collectionPartyDue = true;
}

export const masteryOf = (s: GameState, hand: HandType): number => s.handMastery[hand] ?? 0;
/** Hands the player can still choose to master. */
export function masteryPicks(s: GameState): number {
  let used = 0;
  for (const n of Object.values(s.handMastery)) used += n ?? 0;
  return Math.min(rewardLaps(s), TRACKED_HANDS.length * MASTERY_MAX) - used;
}
export function masterHand(s: GameState, hand: HandType): boolean {
  const n = masteryOf(s, hand);
  if (masteryPicks(s) < 1 || n >= MASTERY_MAX || !TRACKED_HANDS.includes(hand)) return false;
  s.handMastery = { ...s.handMastery, [hand]: n + 1 };
  s.markChanged();
  return true;
}
/** What a hand pays extra on every table (1 = nothing extra). */
export const masteryMult = (s: GameState, hand: HandType): number => 1 + MASTERY_STEP * masteryOf(s, hand);
