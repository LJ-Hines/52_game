/**
 * Manual-shuffle combo ("shuffle chain").
 *
 * Mechanics:
 *  - Each manual SHUFFLE within `WINDOW_MS` (3s) of the previous one
 *    adds 1 to the chain; a slower click starts a new chain at 1.
 *  - Every shuffle in a row adds +5% to that shuffle's payout:
 *    1 in a row = ×1.00, 2 = ×1.05, 3 = ×1.10 … up to the combo cap.
 *  - The cap starts at ×2 (reached at 21 in a row). Combo Mastery /
 *    Combo Amplifier (platinum upgrades) and Combo Chainer achievement
 *    tiers raise it.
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
  /** Links bought from The Shuffler in the current chain. They pay out but
   *  don't count toward the best chain (achievements / leaderboard). */
  bought?: number;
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
  STEP: 0.05,
  /** Multiplier cap before any upgrades. */
  BASE_CAP: 2,
  /** The chain pays from this many in a row (the 2nd shuffle is ×1.05). */
  MIN_ACTIVE: 2,
});

export function emptyCombo(): ComboState {
  return { count: 0, lastClickAt: 0, bestChain: 0 };
}

/** Combo Chainer achievement: each tier earned adds +5% to the cap. */
export const CHAINER_CAP_PER_TIER = 0.05;

/** The cap in force: platinum-upgrade cap + Combo Chainer tiers. */
export function effectiveComboCap(angelCap: number, chainerTier: number): number {
  return Math.max(1, angelCap) + CHAINER_CAP_PER_TIER * Math.max(0, chainerTier);
}

/**
 * Multiplier for a shuffle that is number `chainAfterClick` in a row:
 * +5% per shuffle after the first, capped at `maxMult`.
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
    state.bought = 0;
  } else {
    state.count += 1;
  }
  state.lastClickAt = now;
  const earned = state.count - (state.bought ?? 0);
  if (earned > state.bestChain) state.bestChain = earned;
  return computeMultiplier(state.count, maxMult);
}

/**
 * Drop the chain to 0 if the effective combo window has lapsed. Called from
 * a UI ticker (~10Hz) to power the visual fade. Pass a longer `windowMs`
 * while Hot Streak Token is active. Returns true if state changed.
 */
export function tickIdleReset(
  state: ComboState,
  now = Date.now(),
  windowMs = COMBO_CONFIG.WINDOW_MS,
): boolean {
  if (state.count === 0) return false;
  if (now - state.lastClickAt > windowMs) {
    state.count = 0;
    return true;
  }
  return false;
}

/**
 * The Shuffler's service: jump the chain to `count` and hold it for
 * `graceMs` (on top of the normal window) so the player can start shuffling.
 */
export function setBoughtChain(state: ComboState, count: number, graceMs: number, now = Date.now()): void {
  const own = state.count > 0 ? state.count - (state.bought ?? 0) : 0;
  state.count = Math.max(count, state.count);
  state.bought = state.count - own;
  state.lastClickAt = now + graceMs;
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
