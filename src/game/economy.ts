/**
 * Central economy — tune only here.
 *
 * Tuned for a learning-curve pacing target (see PROGRESSION_TUNING.md):
 *   • ~2 min  → first New Deck affordable
 *   • ~10 min → 4–5 lines bought (Line Collector T1 unlocks Multi-Hand)
 *   • ~20 min → Multi-Hand 1 affordable
 *   • ~30 min → Auto-Shuffle unlocked + affordable (sim median 30 min)
 *
 * Slowing the *cash earn rate* directly would also slow Hand Upgrades and
 * the angel curve, which we want to leave alone, so we tune the **costs**
 * instead. Hand-type achievements gate the related shop items.
 */
export const ECONOMY = Object.freeze({
  /** Extra card lines
   *
   *  Target: Line 52 (the last buyable before Casino formation) lands at
   *  approximately $10B.
   *
   *  Curve hits at ~$10.4B for idx=50 (52nd line in hand):
   *      cost = 2200 × 1.255^50 × 1.5^10 ≈ $10.4B
   *
   *  Side-effect: mid-game lines (10–30) are dramatically cheaper than
   *  the pre-tuning curve. The pacing limiter shifts from "save up for
   *  line N" to the Shuffle Master achievement tiers raising the cap. */
  linePriceBase: 2_200,
  linePriceGrowth: 1.255,         // was 1.275 — lowered so line 52 ≈ $10B
  lineMilestoneInterval: 5,
  lineMilestoneMultiplier: 1.5,
  /** Starts at 1 — players can buy ONE New Deck (line 2) immediately
   *  before earning any Shuffle Master tier. Each tier then adds +5 to
   *  the cap. With 10 tiers that lands the cap at 51 max-purchases =
   *  52 total decks owned, which is exactly the Casino formation
   *  threshold. */
  initialMaxLines: 1,

  /** Multi-Hand: allow more than one scored 5-card hand per line.
   *  Gated by Line Collector T1 (5 lines) — see Purchases.canBuyMultiHand. */
  handsPerLineUpgradeBasePrice: 18_000,   // was 5_500  (Multi-Hand is a real mid-game gate now)
  handsPerLineUpgradeGrowth: 2.4,         // was 1.95: levels came seconds apart (docs v29)
  /** Max Multi-Hand tier (0..N). Each tier = +1 hand per line. */
  handsPerLineUpgradeMaxTier: 5,

  /** Auto-shuffle */
  /** Dec 2026: $120K landed at ~17 min once Hand Upgrades and the free
   *  Multi-Hand tier were simulated. $1M → median 30 min over 40 sim runs
   *  (middle half 29–31 min). A lucky first Royal Flush ($1M bounty) still
   *  buys it early — about 1 run in 10. */
  autoShuffleUnlockPrice: 1_000_000,       // was 120_000 (~17 min)
  autoShuffleBaseIntervalMs: 5_000,
  autoShuffleSpeedUpgradeBasePrice: 100_000, // was 450_000: makes up for the decks that now wait for Table 2 (docs v22)
  autoShuffleSpeedUpgradeGrowth: 2.4,      // was 1.62: one tier for every table (docs v23)
  /** Per-tier interval multiplier (interval *= this each tier). */
  autoShuffleSpeedCutPerTier: 0.72,
  /** Max speed tiers */
  autoShuffleSpeedMaxTier: 6,
  /** Hard floor on interval. */
  autoShuffleMinIntervalMs: 250,


  /** Pro Shop: unlocks the manual shuffle chain (a little more per shuffle in a row). */
  comboUnlockPrice: 50_000,
  /* Payout upgrade prices live in TABLE_TUNING.doublerBase (tables.ts). */

  /** Time away: Auto-Shuffle keeps going, but only unique shuffles, hands found and cash
   *  move (see catchUpOffline). Every shuffle counts, but the cash it brings in is capped per return.
   *  The Night Safe (shop) raises the cap ×10 a level, up to $1T. Each level
   *  costs half its new cap, so one trip away can't pay for the next level. */
  awayCashCapBase: 1_000_000,
  awayCashCapGrowth: 10,
  nightSafeMaxTier: 6,
  nightSafePriceShare: 0.2,         // was 0.5: the first level now costs $2M, between tables 2 and 3
  /** Trips shorter than this (a quick tab switch) aren't "away": no pop-up, no cap. */
  awayMinMs: 2 * 60 * 1000,

  /** Debug / dev starting cash (0 for real progression) */
  debugStartingMoney: 0,
} as const);

/**
 * Line price at index `lineIndex` (0 = first extra line bought).
 * Exponential growth with periodic milestone bumps.
 */
export function lineCost(lineIndex: number): number {
  const {
    linePriceBase, linePriceGrowth, lineMilestoneInterval, lineMilestoneMultiplier,
  } = ECONOMY;
  const milestoneBumps = Math.floor(lineIndex / lineMilestoneInterval);
  const base = linePriceBase * Math.pow(linePriceGrowth, lineIndex);
  const withMilestone = base * Math.pow(lineMilestoneMultiplier, milestoneBumps);
  return Math.ceil(withMilestone);
}

/** Multi-Hand tier cost (handsPerLine 1→2, 2→3, …). */
export function multiHandCost(currentTier: number): number {
  return Math.ceil(
    ECONOMY.handsPerLineUpgradeBasePrice *
    Math.pow(ECONOMY.handsPerLineUpgradeGrowth, currentTier),
  );
}

export function speedUpgradeCost(currentTier: number): number {
  return Math.round(
    ECONOMY.autoShuffleSpeedUpgradeBasePrice *
    Math.pow(ECONOMY.autoShuffleSpeedUpgradeGrowth, currentTier),
  );
}

/** Most cash one trip away can bring in, at this Night Safe level. */
export function awayCashCap(nightSafeTier: number): number {
  return ECONOMY.awayCashCapBase * Math.pow(ECONOMY.awayCashCapGrowth, nightSafeTier);
}

/** Price of the next Night Safe level (0 → 1, 1 → 2, …). */
export function nightSafeCost(currentTier: number): number {
  return Math.ceil(awayCashCap(currentTier + 1) * ECONOMY.nightSafePriceShare);
}

/** Faster Deals (talent): the share each level takes off the Auto-Shuffle wait.
 *  The Talent Ledger's text reads the same number. */
export const FASTER_DEALS_CUT = 0.08;

/** Compute auto-shuffle interval after N speed upgrades + angel velocity levels. */
export function computeAutoInterval(
  speedTier: number,
  angelVelocityLevels: number = 0,
  angelVelocityCut: number = FASTER_DEALS_CUT,
  /** How many times as fast the talent map's small steps make it. */
  stepSpeed = 1,
): number {
  let ms = ECONOMY.autoShuffleBaseIntervalMs;
  for (let i = 0; i < speedTier; i++) ms *= ECONOMY.autoShuffleSpeedCutPerTier;
  for (let i = 0; i < angelVelocityLevels; i++) ms *= (1 - angelVelocityCut);
  return Math.max(ECONOMY.autoShuffleMinIntervalMs, Math.round(ms / stepSpeed));
}
