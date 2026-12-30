/**
 * Slides the shuffle chain down once its window runs out. Called by the UI
 * ticker and by each manual shuffle, so whichever comes first settles it the
 * same way.
 */
import { computeAngelEffects } from './angelPrestige';
import { INSURANCE_SLOWS } from './chipShop';
import { COMBO_CONFIG, chainSpeed, chainStepText, effectiveComboCap, slideChain } from './combo';
import { HOT_STREAK_COMBO_WINDOW_MS, isHotStreakActive } from './consumables';
import { SET_IDS, SET_TUNING, hasSet } from './sets';
import type { GameState } from './state';

/** The chain's cap: ×2, raised by platinum talents and Combo Chainer tiers. */
export const chainCap = (state: GameState): number => effectiveComboCap(
  computeAngelEffects(state.angel.levels, state.angel.angelsLifetime).comboCap,
  state.achievementTiers['combo_chainer'] ?? 0,
);

/** How many times as fast this player's chain grows: 1, doubled by each Chain Keeper tier. */
export const chainSpeedOf = (state: GameState): number => chainSpeed(state.achievementTiers['chain_keeper'] ?? 0);

/** What one shuffle in a row adds for this player: "0.1%". */
export const chainStepOf = (state: GameState): string => chainStepText(chainSpeedOf(state));

/** How fast this player's chain slides: 1, or less with Combo King and Combo Insurance. */
export const slideRate = (state: GameState): number =>
  (hasSet(state, SET_IDS.comboKing) ? SET_TUNING.comboKingSlide : 1) * (1 - INSURANCE_SLOWS * state.chipShop.comboInsurance);

export function settleCombo(state: GameState): void {
  if (state.combo.count === 0) return;
  const windowMs = isHotStreakActive(state.consumables) ? HOT_STREAK_COMBO_WINDOW_MS : COMBO_CONFIG.WINDOW_MS;
  const result = slideChain(state.combo, slideRate(state), chainCap(state), Date.now(), windowMs, chainSpeedOf(state));
  if (result === 'started' || result === 'ended') state.events.emit('comboChange', { count: state.combo.count, multiplier: 1 });
}
