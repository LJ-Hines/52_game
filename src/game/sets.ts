/**
 * Set bonuses — meta-goals that reward finishing a combination of things
 * the player already tracks (Flush Masters, the Royal Flush upgrade row,
 * lifetime shuffles, chips, combos). See reviews/IDEAS_BACKLOG.md §F.
 *
 * Each set is a one-tier achievement in the 'set' group (achievements.ts);
 * the achievement engine claims it like any other tier. Rewards are derived
 * from `achievementTiers` here (same idea as GameState.maxLines), so they
 * persist across angel cash-outs and survive a Row Rebirth that drops the
 * Royal Flush row back below the tier it needs.
 */
import type { HandType } from '../core/types';
import { ECONOMY } from './economy';
import { ruleBlocksMultiHand } from './houseRules';
import type { GameState } from './state';

export const SET_IDS = {
  suitMaster: 'set_suit_master',
  royalCourt: 'set_royal_court',
  statistician: 'set_statistician',
  coinCounter: 'set_coin_counter',
  comboKing: 'set_combo_king',
} as const;

export const SET_TUNING = Object.freeze({
  /** Suit Master: lifetime flushes of a suit for that suit's Flush Master. */
  suitMasterFlushes: 100,
  /** Suit Master reward: Flush hands pay this much more. */
  suitMasterFlushMult: 1.2,
  /** Royal Court: Royal Flush Hand Upgrade row tier needed. */
  royalCourtRowTier: 5,   // ~160 Royal Flushes (tier 10 before the rows shared a curve)
  /** Royal Court reward: Royal Flushes pay this much more. */
  royalCourtRoyalMult: 1.5,
  /** Statistician: unique shuffles + lifetime shuffles needed. */
  statisticianUnique: 1_000,
  statisticianShuffles: 50_000,
  /** Statistician reward: extra Multi-Hand tiers you can buy. */
  statisticianMultiHandTiers: 1,
  /** Coin Counter: lifetime chips needed. */
  coinCounterChips: 10_000,
  /** Coin Counter reward: chip drops are multiplied by this. */
  coinCounterDropMult: 1.25,
  /** Combo King: best manual combo needed. */
  comboKingChain: 250,
});

export function hasSet(state: GameState, id: string): boolean {
  return (state.achievementTiers[id] ?? 0) >= 1;
}

/** Payout multiplier from completed sets, per hand type (1 when none apply). */
export function setHandMults(state: GameState): Partial<Record<HandType, number>> {
  const out: Partial<Record<HandType, number>> = {};
  if (hasSet(state, SET_IDS.suitMaster)) out['Flush'] = SET_TUNING.suitMasterFlushMult;
  if (hasSet(state, SET_IDS.royalCourt)) out['Royal Flush'] = SET_TUNING.royalCourtRoyalMult;
  return out;
}

/** Highest Multi-Hand tier the shop sells (Statistician lifts the cap). */
export function maxMultiHandTier(state: GameState): number {
  if (ruleBlocksMultiHand(state)) return 0;
  return ECONOMY.handsPerLineUpgradeMaxTier
    + (hasSet(state, SET_IDS.statistician) ? SET_TUNING.statisticianMultiHandTiers : 0);
}

/** Chips actually paid for a drop worth `base` (Coin Counter adds 25%).
 *  Fractions round up or down at random so the bonus averages out exactly. */
export function chipDrop(state: GameState, base: number): number {
  if (base <= 0 || !hasSet(state, SET_IDS.coinCounter)) return base;
  const v = base * SET_TUNING.coinCounterDropMult;
  const n = Math.floor(v);
  return n + (Math.random() < v - n ? 1 : 0);
}

/** Royal Court reserves archive slots for Royal Flush shuffles. */
export function keepsRoyals(state: GameState): boolean {
  return hasSet(state, SET_IDS.royalCourt);
}

/** Combo King: a lapsed combo is saved (once per pause) without using a charge. */
export function permanentComboInsurance(state: GameState): boolean {
  return hasSet(state, SET_IDS.comboKing);
}
