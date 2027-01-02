/**
 * Manual-shuffle combo ("shuffle chain").
 *
 * Mechanics:
 *  - Each manual SHUFFLE within `WINDOW_MS` (3s) of the previous one
 *    adds 1 to the chain. Wait longer and the chain slides back down, SLIDE
 *    off the multiplier a second, until the next click picks it up from
 *    wherever it has got to (`slideChain`). It starts at the cap: whatever a
 *    very long chain had beyond that goes at once.
 *  - Every shuffle in a row adds +0.1% to that shuffle's payout:
 *    1 in a row = ×1, 2 = ×1.001, 3 = ×1.002 … up to the combo cap. It is
 *    slow on purpose: a long chain is worth a lot and hurts to lose.
 *  - The cap starts at ×2 (reached at 1,001 in a row). Combo Mastery /
 *    Combo Amplifier (platinum upgrades) and Combo Chainer achievement
 *    tiers raise it.
 *  - Holding the cap for 1, 2 and 5 minutes earns Chain Keeper's tiers; each
 *    doubles STEP (`chainSpeed`). The chain itself still counts presses, so
 *    best chains and the leaderboard mean the same for everyone.
 *  - Combo King and Combo Insurance make it slide slower (comboLapse.ts).
 *  - A walkthrough or party the game opens holds the chain (`holdChain`),
 *    so only the player's own pause costs anything.
 *  - Auto-shuffles never read or write the chain.
 *  - The multiplier is applied to the manual shuffle's payout on top of
 *    all other multipliers.
 */

export interface ComboState {
  /** Length of the chain. 0 means no active chain; not whole while it slides. */
  count: number;
  /** Last manual click time (unix ms). */
  lastClickAt: number;
  /** Best chain length ever recorded (lifetime stat). */
  bestChain: number;
  /** When the slide was last worked out (unix ms). 0 = not sliding. */
  slidAt: number;
  /** The multiplier's chain when this slide began, for the meter. */
  slidFrom: number;
  /** Clicks since the last pause that let the chain slide. */
  streak: number;
  /** How long the chain has been kept at its cap, up to the last click (ms). */
  held: number;
  /** Longest `held` ever (lifetime stat, saved). */
  bestHold: number;
}

export const COMBO_CONFIG: {
  readonly WINDOW_MS: number;
  readonly STEP: number;
  readonly SLIDE: number;
  readonly BASE_CAP: number;
  readonly MIN_ACTIVE: number;
} = Object.freeze({
  /** Max time between clicks to keep the chain alive. */
  WINDOW_MS: 3000,
  /** Payout bonus added per shuffle in a row. */
  STEP: 0.001,
  /** How much the multiplier loses each second once the window has run out:
   *  ×2 is back at ×1 in 20 seconds. */
  SLIDE: 0.05,
  /** Multiplier cap before any upgrades. */
  BASE_CAP: 2,
  /** The chain pays from this many in a row (the 2nd shuffle is ×1.001). */
  MIN_ACTIVE: 2,
});

/** Chain Keeper: how many times as fast the chain grows. Each tier doubles it. */
export const chainSpeed = (keeperTier: number): number => 2 ** Math.max(0, keeperTier);

/** What one shuffle in a row adds, for every text that mentions it: "0.1%". */
export const chainStepText = (speed: number): string => `${+(COMBO_CONFIG.STEP * speed * 100).toFixed(4)}%`;

/** Enough decimals for a single shuffle to show. */
const CHAIN_DECIMALS = Math.max(2, (String(COMBO_CONFIG.STEP).split('.')[1] ?? '').length);
export const chainMultText = (mult: number): string => `×${mult.toFixed(CHAIN_DECIMALS)}`;

export function emptyCombo(): ComboState {
  return { count: 0, lastClickAt: 0, bestChain: 0, slidAt: 0, slidFrom: 0, streak: 0, held: 0, bestHold: 0 };
}

/** Combo Chainer achievement: each tier earned adds +5% to the cap. */
export const CHAINER_CAP_PER_TIER = 0.05;

/** The cap in force: platinum-upgrade cap + Combo Chainer tiers. */
export function effectiveComboCap(angelCap: number, chainerTier: number): number {
  return Math.max(1, angelCap) + CHAINER_CAP_PER_TIER * Math.max(0, chainerTier);
}

/**
 * Multiplier for a shuffle that is number `chainAfterClick` in a row:
 * STEP × `speed` more per shuffle after the first, capped at `maxMult`.
 */
export function computeMultiplier(
  chainAfterClick: number,
  maxMult: number = COMBO_CONFIG.BASE_CAP,
  speed = 1,
): number {
  const c = COMBO_CONFIG;
  if (chainAfterClick < c.MIN_ACTIVE) return 1;
  return Math.min(Math.max(1, maxMult), 1 + c.STEP * speed * (chainAfterClick - 1));
}

/** The shortest chain that pays `maxMult`. */
export const chainAt = (maxMult: number, speed = 1): number => Math.ceil((maxMult - 1) / (COMBO_CONFIG.STEP * speed) - 1e-6) + 1;

/** Is the chain at its cap, and not sliding? */
export const atCap = (state: ComboState, maxMult: number, speed = 1): boolean =>
  !state.slidAt && state.count >= Math.max(COMBO_CONFIG.MIN_ACTIVE, chainAt(maxMult, speed));

/**
 * Register a manual click (after `slideChain` has brought the chain up to
 * date). Mutates `state` and returns the multiplier for this click's payout.
 */
export function tickManualClick(
  state: ComboState,
  now = Date.now(),
  maxMult: number = COMBO_CONFIG.BASE_CAP,
  speed = 1,
): number {
  // Time at the cap runs from click to click; a slide or a higher cap restarts it.
  state.held = atCap(state, maxMult, speed) ? state.held + Math.max(0, now - state.lastClickAt) : 0;
  if (state.held > state.bestHold) state.bestHold = state.held;
  state.streak = state.count === 0 || state.slidAt ? 1 : state.streak + 1;
  state.count = (state.slidAt ? Math.floor(state.count) : state.count) + 1;
  state.lastClickAt = now;
  state.slidAt = 0;
  if (state.count > state.bestChain) state.bestChain = state.count;
  return computeMultiplier(state.count, maxMult, speed);
}

/**
 * Bring a chain up to date: once its window has run out it slides down by
 * SLIDE × `rate` a second. Says when a slide starts and when it reaches the end.
 */
export function slideChain(
  state: ComboState,
  rate: number,
  maxMult: number = COMBO_CONFIG.BASE_CAP,
  now = Date.now(),
  windowMs = COMBO_CONFIG.WINDOW_MS,
  speed = 1,
  /** Warm Hands: the slide stops at the chain that pays this. */
  floorMult = 1,
): 'alive' | 'started' | 'sliding' | 'ended' {
  const out = state.lastClickAt + windowMs;
  if (state.count === 0 || (!state.slidAt && now <= out)) return 'alive';
  const started = !state.slidAt;
  if (started) {
    state.count = state.slidFrom = Math.min(state.count, chainAt(maxMult, speed));
    state.slidAt = out;
    state.held = 0;
  }
  const floor = floorMult > 1 ? Math.min(state.count, chainAt(floorMult, speed)) : 0;
  state.count -= (Math.max(0, now - state.slidAt) / 1000) * rate * (COMBO_CONFIG.SLIDE / (COMBO_CONFIG.STEP * speed));
  state.count = Math.max(floor, state.count);
  state.slidAt = now;
  if (state.count >= 1) return started ? 'started' : 'sliding';
  state.count = state.slidAt = state.streak = 0;
  return 'ended';
}

/** Keep a chain just as it is while something the game opened is in the way. */
export function holdChain(state: ComboState, now = Date.now()): void {
  if (state.count === 0) return;
  if (state.slidAt) state.slidAt = now;
  else state.lastClickAt = now;
}

/** How much of the slide is left, 1 to 0. */
export const slideLeft = (state: ComboState): number => Math.max(0, Math.min(1, state.count / Math.max(1, state.slidFrom)));

/** 0..1 progress within the active window. 0 = expired, 1 = just clicked. */
export function windowProgress(
  state: ComboState,
  now = Date.now(),
  windowMs = COMBO_CONFIG.WINDOW_MS,
): number {
  if (state.count === 0 || state.slidAt) return 0;
  const elapsed = Math.max(0, now - state.lastClickAt);
  return Math.max(0, 1 - elapsed / windowMs);
}
