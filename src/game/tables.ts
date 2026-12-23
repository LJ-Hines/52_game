/**
 * Tables — the casino-floor progression layer (replaces the old
 * "collapse 52 lines into a Casino" mechanic).
 *
 *   • Every table holds its own decks (lines). The shop's New Deck buys
 *     into the currently selected table.
 *   • Once a table owns 52 decks it can be UPGRADED: the player picks a
 *     charm (Flush +50% / Straight +50% / Three of a Kind +100% — the
 *     bonus defs Casinos used), the table resets to 1 deck, and it gains a
 *     level: +×0.5 to everything that table earns. Level and charms stay
 *     for the rest of the run, and charms stack.
 *   • More tables are bought with cash and appear on the next open spot
 *     on the casino floor (buying them needs Auto-Shuffle).
 *
 * Tables and charms are run-scoped: they reset on angel prestige, just
 * like Casinos did.
 *
 * Prices live in TABLE_TUNING below and are tuned with
 * scripts/sim-economy.ts (`npm run sim`).
 */
import type { HandType } from '../core/types';
import { CASINO_BONUSES, type CasinoBonusType } from './casinos';

/** Decks a table must hold before it can be upgraded. */
export const TABLE_DECK_COUNT = 52;

/** Number of table spots on the casino floor. */
export const TABLE_SLOT_COUNT = 12;

/**
 * Table economy — the knobs `scripts/sim-economy.ts` tunes (it overrides
 * this object to try variants). See PROGRESSION_TUNING.md for the numbers.
 */
export const TABLE_TUNING = {
  /** Every table has its own deck price ladder (`lineCost` of the decks
   *  already on it), multiplied by this once per table opened before it:
   *  Table 2's decks cost ×step, Table 3's ×step², … A new table therefore
   *  brings a run of decks that are cheap compared with topping up the
   *  old ones, without handing out the very first prices again. */
  deckPriceStep: 2.5,               // was 6 (Oct 2026 retune: 12 tables ≈ 7h)
  /** Each charm a table holds multiplies its deck prices by this, so a
   *  refill after an upgrade costs more each time (spaces upgrades out to
   *  roughly one every 4–5 hours once they unlock). */
  deckPricePerCharm: 4,
  /** Table 2's price; each further table costs ×newTableGrowth. */
  newTableBase: 2_000_000,          // Dec 2026: was $250K. Table 2 now costs more than Auto-Shuffle ($1M), so it's the next big buy after it
  newTableGrowth: 3.2,              // Dec 2026: 3.95 → 3.2 with the $2M Table 2, keeps 12 tables at ≈ 43h (sim eager: T2 ~74 min, T8 ~4.6h)
  /** Every upgrade (table level) adds this to ALL income on that table:
   *  LV2 = ×1.5, LV3 = ×2, LV4 = ×2.5 … The charm picked rides on top. */
  levelBonus: 0.5,
  /** Table ×2 payouts (Flush, Straight or Full House, one per table) on
   *  Table 1; later tables ×deckPriceStep each, like their decks. Dec 2026:
   *  all three share this price and unlock when the Pit Boss is hired
   *  (6 tables). Was Flush/Straight $140K and Full House $1M. */
  doublerBase: 50_000_000,       // sim: first ×2 ~30 min after the Pit Boss, Table 6's ~11h in
  /** First upgrade of a table; each further upgrade of it ×upgradeGrowth. */
  upgradeBase: 5_000_000_000,
  upgradeGrowth: 6,
};

/** Deck price multiplier for the table at `ordinal` (0 = first table). */
export function tableDeckPriceMult(ordinal: number, charms: number): number {
  return Math.pow(TABLE_TUNING.deckPriceStep, Math.max(0, ordinal))
    * Math.pow(TABLE_TUNING.deckPricePerCharm, Math.max(0, charms));
}

/** Table-wide income multiplier from its level (one level per charm). */
export function tableLevelMult(charms: number): number {
  return 1 + TABLE_TUNING.levelBonus * Math.max(0, charms);
}

/** Cash cost of upgrading a table that already holds `charmsOnTable` charms. */
export function tableUpgradeCost(charmsOnTable: number): number {
  return Math.ceil(TABLE_TUNING.upgradeBase * Math.pow(TABLE_TUNING.upgradeGrowth, charmsOnTable));
}

/** Cost of the next table, given how many tables the player owns. */
export function newTableCost(tablesOwned: number): number {
  return Math.ceil(TABLE_TUNING.newTableBase * Math.pow(TABLE_TUNING.newTableGrowth, Math.max(0, tablesOwned - 1)));
}

/**
 * Multiplier a table's charms give a hand type. Charms stack additively;
 * the Casino Owner achievement tiers boost stacking efficiency
 * (+10/20/30%), exactly as they did for Casinos.
 */
export function charmMult(
  charms: ReadonlyArray<CasinoBonusType>,
  handType: HandType,
  casinoOwnerTier = 0,
): number {
  let raw = 0;
  for (const c of charms) {
    const def = CASINO_BONUSES[c];
    if (def && def.appliesTo === handType) raw += def.value;
  }
  if (raw === 0) return 1;
  const efficiency = casinoOwnerTier >= 4 ? 1.30
                   : casinoOwnerTier === 3 ? 1.20
                   : casinoOwnerTier === 2 ? 1.10
                   : 1.00;
  return 1 + raw * efficiency;
}

/** "Flush +100% · Straight +50%" style summary of a table's charms. */
export function charmSummary(charms: ReadonlyArray<CasinoBonusType>): string {
  const counts = new Map<CasinoBonusType, number>();
  for (const c of charms) counts.set(c, (counts.get(c) ?? 0) + 1);
  const parts: string[] = [];
  for (const [id, n] of counts) {
    const def = CASINO_BONUSES[id];
    if (!def) continue;
    parts.push(`${def.appliesTo} +${Math.round(def.value * n * 100)}%`);
  }
  return parts.join(' · ');
}
