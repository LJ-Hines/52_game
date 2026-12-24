/**
 * Ends or saves the shuffle chain when its window runs out. Called by the UI
 * ticker and by each manual shuffle, so whichever comes first settles it the
 * same way.
 */
import { COMBO_CONFIG, settleLapse } from './combo';
import { HOT_STREAK_COMBO_WINDOW_MS, isHotStreakActive } from './consumables';
import { permanentComboInsurance } from './sets';
import type { GameState } from './state';

export function settleCombo(state: GameState): void {
  const windowMs = isHotStreakActive(state.consumables) ? HOT_STREAK_COMBO_WINDOW_MS : COMBO_CONFIG.WINDOW_MS;
  // Combo King (set bonus) saves without using a Combo Insurance charge.
  const free = permanentComboInsurance(state);
  const result = settleLapse(state.combo, free || state.chipShop.comboInsurance > 0, Date.now(), windowMs);
  if (result === 'alive') return;
  if (result === 'saved') {
    if (!free) state.chipShop.comboInsurance -= 1;
    state.markChanged();
  }
  state.events.emit('comboChange', { count: state.combo.count, multiplier: 1 });
}
