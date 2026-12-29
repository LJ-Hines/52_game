/**
 * Manual-shuffle combo ("shuffle chain").
 *
 * Mechanics:
 *  - Each manual SHUFFLE within `WINDOW_MS` (3s) of the previous one
 *    adds 1 to the chain; a slower click starts a new chain at 1.
 *  - Every shuffle in a row adds +0.05% to that shuffle's payout:
 *    1 in a row = ×1, 2 = ×1.0005, 3 = ×1.001 … up to the combo cap. It is
 *    slow on purpose: a long chain is worth a lot and hurts to lose.
 *  - The cap starts at ×2 (reached at 2,001 in a row). Combo Mastery /
 *    Combo Amplifier (platinum upgrades) and Combo Chainer achievement
 *    tiers raise it.
 *  - Combo Insurance / Combo King save a lapsed chain once per pause: one
 *    more window to shuffle in, then the chain drops to 0 (`settleLapse`).
 *  - A walkthrough or party the game opens holds the chain (`holdChain`),
 *    so only the player can drop it.
 *  - Auto-shuffles never read or write the chain.
 *  - The multiplier is applied to the manual shuffle's payout on top of
 *    all other multipliers.
 */

export interface ComboState {
  /** Current consecutive manual shuffles. 0 means no active chain. */
  count: number;
  /** Last manual click time (unix ms). */
  lastClickAt: number;
  /** Best chain length ever recorded (lifetime stat). */
  bestChain: number;
  /** This pause was already saved once (Combo Insurance / Combo King).
   *  A second lapse with no shuffle in between ends the chain. */
  saved: boolean;
}

export const COMBO_CONFIG: {
  readonly WINDOW_MS: number;
  readonly STEP: number;
  readonly BASE_CAP: number;
  readonly MIN_ACTIVE: number;
} = Object.freeze({
  /** Max time between clicks to keep the chain alive. */
  WINDOW_MS: 3000,
  /** Payout bonus added per shuffle in a row. */
  STEP: 0.0005,
  /** Multiplier cap before any upgrades. */
  BASE_CAP: 2,
  /** The chain pays from this many in a row (the 2nd shuffle is ×1.0005). */
  MIN_ACTIVE: 2,
});

/** STEP in words, for every text that mentions it: "0.05%". */
export const CHAIN_STEP_TEXT = `${+(COMBO_CONFIG.STEP * 100).toFixed(4)}%`;

/** Enough decimals for a single shuffle to show. */
const CHAIN_DECIMALS = Math.max(2, (String(COMBO_CONFIG.STEP).split('.')[1] ?? '').length);
export const chainMultText = (mult: number): string => `×${mult.toFixed(CHAIN_DECIMALS)}`;

export function emptyCombo(): ComboState {
  return { count: 0, lastClickAt: 0, bestChain: 0, saved: false };
}

/** Combo Chainer achievement: each tier earned adds +5% to the cap. */
export const CHAINER_CAP_PER_TIER = 0.05;

/** The cap in force: platinum-upgrade cap + Combo Chainer tiers. */
export function effectiveComboCap(angelCap: number, chainerTier: number): number {
  return Math.max(1, angelCap) + CHAINER_CAP_PER_TIER * Math.max(0, chainerTier);
}

/**
 * Multiplier for a shuffle that is number `chainAfterClick` in a row:
 * STEP more per shuffle after the first, capped at `maxMult`.
 */
export function computeMultiplier(
  chainAfterClick: number,
  maxMult: number = COMBO_CONFIG.BASE_CAP,
): number {
  const c = COMBO_CONFIG;
  if (chainAfterClick < c.MIN_ACTIVE) return 1;
  return Math.min(Math.max(1, maxMult), 1 + c.STEP * (chainAfterClick - 1));
}

/**
 * Register a manual click. Mutates `state` and returns the multiplier that
 * should be applied to this click's payout.
 */
export function tickManualClick(
  state: ComboState,
  now = Date.now(),
  windowMs = COMBO_CONFIG.WINDOW_MS,
  maxMult: number = COMBO_CONFIG.BASE_CAP,
): number {
  const elapsed = now - state.lastClickAt;
  if (state.count === 0 || state.lastClickAt === 0 || elapsed > windowMs) {
    state.count = 1;
  } else {
    state.count += 1;
  }
  state.lastClickAt = now;
  state.saved = false;
  if (state.count > state.bestChain) state.bestChain = state.count;
  return computeMultiplier(state.count, maxMult);
}

/**
 * Settle a chain whose window has run out: save it for one more window if
 * `canSave` and this pause hasn't been saved yet, otherwise drop it to 0.
 * If the extra window has run out too (the phone was locked, say), the chain
 * just ends and no save is spent.
 */
export function settleLapse(
  state: ComboState,
  canSave: boolean,
  now = Date.now(),
  windowMs = COMBO_CONFIG.WINDOW_MS,
): 'alive' | 'saved' | 'ended' {
  const elapsed = now - state.lastClickAt;
  if (state.count === 0 || elapsed <= windowMs) return 'alive';
  if (canSave && !state.saved && elapsed <= windowMs * 2) {
    state.saved = true;
    state.lastClickAt += windowMs;
    return 'saved';
  }
  state.count = 0;
  state.saved = false;
  return 'ended';
}

/** Keep a live chain's window full while something the game opened is in the way. */
export function holdChain(state: ComboState, now = Date.now()): void {
  if (state.count > 0) state.lastClickAt = now;
}

/** 0..1 progress within the active window. 0 = expired, 1 = just clicked. */
export function windowProgress(
  state: ComboState,
  now = Date.now(),
  windowMs = COMBO_CONFIG.WINDOW_MS,
): number {
  if (state.count === 0) return 0;
  const elapsed = Math.max(0, now - state.lastClickAt);
  return Math.max(0, 1 - elapsed / windowMs);
}
