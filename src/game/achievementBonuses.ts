/**
 * Payout bonuses from achievement tiers. The Achievements panel builds its
 * reward text from this table and the shuffle engine pays from it, so what a
 * card promises is what the player gets. Everything is derived from
 * `achievementTiers`, so it survives cash-outs and applies to old saves.
 */
import type { HandType } from '../core/types';
import type { GameState } from './state';

/** Extra payout per tier held: 0.05 = +5% at tier 1, +10% at tier 2 … */
export const ACHIEVEMENT_BONUS = Object.freeze({
  /** On every payout. */
  rich_player: 0.05,
  unique_finder: 0.02,
  /** On one hand type (see HAND_OF). */
  straight_shooter: 0.05,
  full_house_hunter: 0.05,
  four_kind_hunter: 0.10,
  straight_flush_hunter: 0.05,
});
type BonusId = keyof typeof ACHIEVEMENT_BONUS;

const HAND_OF: ReadonlyArray<[BonusId, HandType]> = [
  ['straight_shooter', 'Straight'],
  ['full_house_hunter', 'Full House'],
  ['four_kind_hunter', 'Four of a Kind'],
  ['straight_flush_hunter', 'Straight Flush'],
];

/** Pair Master: flat dollars per pair at each tier (index = tier held). */
const PAIR_MASTER_DOLLARS = [0, 4, 8, 10, 12, 15];
export function pairMasterDollars(tier: number): number {
  return PAIR_MASTER_DOLLARS[Math.max(0, Math.min(tier, PAIR_MASTER_DOLLARS.length - 1))]!;
}

/** "+10%" for the reward text of a tier. */
export function bonusText(id: BonusId, tier: number): string {
  return `+${Math.round(ACHIEVEMENT_BONUS[id] * tier * 100)}%`;
}

const mult = (state: GameState, id: BonusId): number =>
  1 + ACHIEVEMENT_BONUS[id] * (state.achievementTiers[id] ?? 0);

/** Multiplier on every payout (Rich Player × Unique Finder). */
export function achievementPayoutMult(state: GameState): number {
  return mult(state, 'rich_player') * mult(state, 'unique_finder');
}

/** Multipliers on single hand types (hands with no bonus are left out). */
export function achievementHandMults(state: GameState): Partial<Record<HandType, number>> {
  const out: Partial<Record<HandType, number>> = {};
  for (const [id, hand] of HAND_OF) {
    const m = mult(state, id);
    if (m > 1) out[hand] = m;
  }
  return out;
}
