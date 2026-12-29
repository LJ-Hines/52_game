/**
 * Payout bonuses from achievement tiers. The Achievements panel builds its
 * reward text from this table and the shuffle engine pays from it, so what a
 * card promises is what the player gets. Everything is derived from
 * `achievementTiers`, so it survives cash-outs and applies to old saves.
 */
import type { HandType, Suit } from '../core/types';
import type { GameState } from './state';

/** On every payout, per tier held: 0.05 = +5% at tier 1, +10% at tier 2 … */
const PAYOUT_BONUS = Object.freeze({ rich_player: 0.05, unique_finder: 0.02 });

/**
 * On one hand type: the whole bonus at each tier (0.2 = +20%).
 *
 * With Multi-Hand bought, a deck pays for about five pairs but only one
 * straight in six shuffles, so without these pairs out-earn everything else
 * put together. The tiers bring the hands level with each other one at a
 * time, which is why they take turns as the top earner. Two rules to keep:
 * a better hand never pays less than a worse one, and no hand's income per
 * deck runs far ahead of the rest. `npm run sim:hands` checks both.
 */
export const HAND_BONUS = Object.freeze({
  pair_master: [0.10, 0.20, 0.30, 0.40, 0.45],
  two_pair_hunter: [0.20, 1.00, 1.10, 1.20],
  three_kind_hunter: [0.70, 2.00, 3.00, 3.20],
  straight_shooter: [0.30, 3.90, 4.50],
  full_house_hunter: [1.00, 2.90, 4.30, 5.00],
  four_kind_hunter: [1.00, 1.70, 3.00, 4.00],
  straight_flush_hunter: [0.10, 0.60, 0.95],
} as const satisfies Record<string, readonly number[]>);
type PayoutId = keyof typeof PAYOUT_BONUS;
type HandBonusId = keyof typeof HAND_BONUS;

const HAND_OF: Readonly<Record<HandBonusId, HandType>> = {
  pair_master: 'One Pair',
  two_pair_hunter: 'Two Pair',
  three_kind_hunter: 'Three of a Kind',
  straight_shooter: 'Straight',
  full_house_hunter: 'Full House',
  four_kind_hunter: 'Four of a Kind',
  straight_flush_hunter: 'Straight Flush',
};

/** Flush Masters: extra dollars on a flush of that suit (index = tier held). */
const FLUSH_MASTER_DOLLARS = [0, 100, 240, 300];
export function flushMasterDollars(tier: number): number {
  return FLUSH_MASTER_DOLLARS[Math.max(0, Math.min(tier, FLUSH_MASTER_DOLLARS.length - 1))]!;
}
/** What each suit's Flush Master adds right now. */
export function flushMasterBonuses(state: GameState): Record<Suit, number> {
  const of = (suit: Suit): number => flushMasterDollars(state.achievementTiers['flush_master_' + suit.toLowerCase()] ?? 0);
  return { Spades: of('Spades'), Hearts: of('Hearts'), Diamonds: of('Diamonds'), Clubs: of('Clubs') };
}

/** The bonus from holding `tier` (0.1 = +10%). */
function bonusAt(id: PayoutId | HandBonusId, tier: number): number {
  if (id in PAYOUT_BONUS) return PAYOUT_BONUS[id as PayoutId] * tier;
  const steps: readonly number[] = HAND_BONUS[id as HandBonusId];
  return tier > 0 ? steps[Math.min(tier, steps.length) - 1]! : 0;
}

/** "+10%" for the reward text of a tier. */
export function bonusText(id: PayoutId | HandBonusId, tier: number): string {
  return `+${Math.round(bonusAt(id, tier) * 100)}%`;
}

const mult = (state: GameState, id: PayoutId | HandBonusId): number =>
  1 + bonusAt(id, state.achievementTiers[id] ?? 0);

/** Multiplier on every payout (Rich Player × Unique Finder). */
export function achievementPayoutMult(state: GameState): number {
  return mult(state, 'rich_player') * mult(state, 'unique_finder');
}

/** Multipliers on single hand types (hands with no bonus are left out). */
export function achievementHandMults(state: GameState): Partial<Record<HandType, number>> {
  const out: Partial<Record<HandType, number>> = {};
  for (const [id, hand] of Object.entries(HAND_OF) as [HandBonusId, HandType][]) {
    const m = mult(state, id);
    if (m > 1) out[hand] = m;
  }
  return out;
}
