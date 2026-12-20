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
  handsPerLineUpgradeGrowth: 1.95,        // was 1.72
  /** Max Multi-Hand tier (0..N). Each tier = +1 hand per line. */
  handsPerLineUpgradeMaxTier: 5,

  /** Auto-shuffle */
  /** Dec 2026: $120K landed at ~17 min once Hand Upgrades and the free
   *  Multi-Hand tier were simulated. $1M → median 30 min over 40 sim runs
   *  (middle half 29–31 min). A lucky first Royal Flush ($1M bounty) still
   *  buys it early — about 1 run in 10. */
  autoShuffleUnlockPrice: 1_000_000,       // was 120_000 (~17 min)
  autoShuffleBaseIntervalMs: 5_000,
  autoShuffleSpeedUpgradeBasePrice: 450_000, // was 280_000
  autoShuffleSpeedUpgradeGrowth: 1.62,     // was 1.58
  /** Per-tier interval multiplier (interval *= this each tier). */
  autoShuffleSpeedCutPerTier: 0.72,
  /** Max speed tiers */
  autoShuffleSpeedMaxTier: 6,
  /** Hard floor on interval. */
  autoShuffleMinIntervalMs: 250,


  /** One-time flush & straight ×2.
   *  Achievement-gated now (Flush Master / Straight Shooter T1) so we can
   *  bring the *cash* price down — the gate provides the pacing. */
  /** Pro Shop: unlocks the manual shuffle chain (+5% per shuffle in a row). */
  comboUnlockPrice: 50_000,
  flushStraightUpgradePrice: 140_000,       // was 320_000
  /** Full House ×2 (per table, Dec 2026). Full Houses are most of a
   *  table's income mid-game, so this ×2 is worth ~4× a Flush ×2: priced
   *  at Auto-Shuffle's level so it doesn't rush the first half hour. */
  fullHouseUpgradePrice: 1_000_000,

  /** Offline auto-shuffle catch-up (beta — generous but bounded) */
  offlineMaxWallMs: 12 * 60 * 60 * 1000, // 12h
  /** High enough that 12h at top Auto Speed (~0.7s) is capped by time, not
   *  shuffles (was 20k ≈ 4h of value). Offline time is estimated from a
   *  sample, so this costs nothing to raise. */
  offlineMaxShuffles: 100_000,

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
  return Math.ceil(
    ECONOMY.autoShuffleSpeedUpgradeBasePrice *
    Math.pow(ECONOMY.autoShuffleSpeedUpgradeGrowth, currentTier),
  );
}

/** Compute auto-shuffle interval after N speed upgrades + angel velocity levels. */
export function computeAutoInterval(
  speedTier: number,
  angelVelocityLevels: number = 0,
  angelVelocityCut: number = 0.035,
): number {
  let ms = ECONOMY.autoShuffleBaseIntervalMs;
  for (let i = 0; i < speedTier; i++) ms *= ECONOMY.autoShuffleSpeedCutPerTier;
  for (let i = 0; i < angelVelocityLevels; i++) ms *= (1 - angelVelocityCut);
  return Math.max(ECONOMY.autoShuffleMinIntervalMs, Math.round(ms));
}
