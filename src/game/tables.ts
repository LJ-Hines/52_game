/**
 * Tables — the casino-floor progression layer (replaces the old
 * "collapse 52 lines into a Casino" mechanic).
 *
 *   • Every table holds its own decks (lines). The shop's New Deck buys
 *     into the currently selected table.
 *   • Once a table owns 52 decks it can be UPGRADED (after the first
 *     cash-out: it takes the Talent Ledger's first talent). The player picks
 *     its type, a poker hand or a suit that pays more there (casinos.ts),
 *     the table resets to 1 deck, and it gains a level: +×0.5 to everything
 *     that table earns. Level and types stay for the rest of the run, and
 *     types stack. In code a table's types are its `charms`.
 *   • More tables are bought with cash and appear on the next open spot
 *     on the casino floor (buying them needs Auto-Shuffle).
 *
 * Tables and their types are run-scoped: they reset on angel prestige, just
 * like Casinos did.
 *
 * Prices live in TABLE_TUNING below and are tuned with
 * scripts/sim-economy.ts (`npm run sim`).
 */
import type { HandType, Suit } from '../core/types';
import { boostShare, isSuitTarget } from './boosts';
import { TABLE_CAP_BASE } from './angelPrestige';
import { CASINO_BONUSES, timesText, type CasinoBonusType } from './casinos';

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
  /** Table 2's price; each further table up to the 6th costs ×newTableGrowth.
   *  Tuned for a first run without Hand Upgrades (docs v18, v20): it earns
   *  far less, and must still reach the Pit Boss at table 6. */
  newTableBase: 1_250_000,          // was $2M. Still more than Auto-Shuffle ($1M), so it's the next big buy after it
  newTableGrowth: 2.15,             // was 2: the hands earn more together (docs v21). Table 6 costs $27M
  /** Growth after table 6, the last one a first run can open. Steeper: Hand
   *  Upgrades have come by then. The run that has room for 10 tables still
   *  gets there while it finds every hand two or three times
   *  (scripts/sim-campaign.ts). */
  lateTableGrowth: 2.1,             // was 2. Table 10 costs $519M
  /** Every upgrade (table level) adds this to ALL income on that table:
   *  LV2 = ×1.5, LV3 = ×2, LV4 = ×2.5 … The charm picked rides on top. */
  levelBonus: 0.5,
  /** Table ×2 payouts (Flush, Straight or Full House, one per table) on
   *  Table 1; later tables ×deckPriceStep each, like their decks. Dec 2026:
   *  all three share this price and unlock when the Pit Boss is hired
   *  (6 tables). Was Flush/Straight $140K and Full House $1M. */
  doublerBase: 50_000_000,       // sim: first ×2 ~30 min after the Pit Boss, Table 6's ~11h in
  /** Deck prices are multiplied by this once the Table Upgrades talent is
   *  learned, so a second run fills its first table about two thirds of the way
   *  through (sim: 5h of 7h) instead of never. Run 1 is untouched. */
  upgradedDeckPrice: 0.25,
  /** First upgrade of a table; each further upgrade of it ×upgradeGrowth. */
  upgradeBase: 1_000_000_000,       // Dec 2026: was $5B, sits between tables 8 and 9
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
  const steps = Math.max(0, tablesOwned - 1);
  const early = Math.min(steps, TABLE_CAP_BASE - 2);
  return Math.ceil(TABLE_TUNING.newTableBase * Math.pow(TABLE_TUNING.newTableGrowth, early) * Math.pow(TABLE_TUNING.lateTableGrowth, steps - early));
}

/**
 * What a table's types multiply one hand by. Types add up; the Casino Owner
 * achievement tiers make them stronger (+10/20/30%).
 *
 * `cards` decides how much of a suit's bonus the hand gets (see boosts.ts).
 * Leave it out where there's no real hand, e.g. a price list per hand type:
 * suits then count as an average hand, a quarter in each suit.
 */
export function charmMult(
  charms: ReadonlyArray<CasinoBonusType>,
  handType: HandType,
  casinoOwnerTier = 0,
  cards?: readonly { suit: Suit }[],
): number {
  let raw = 0;
  for (const c of charms) {
    const def = CASINO_BONUSES[c];
    if (!def) continue;
    const share = !cards && isSuitTarget(def.target) ? 0.25 : boostShare(def.target, handType, cards ?? []);
    raw += def.value * share;
  }
  return raw === 0 ? 1 : 1 + raw * typeEfficiency(casinoOwnerTier);
}

/** Casino Owner's boost to every table type. */
export function typeEfficiency(casinoOwnerTier: number): number {
  return casinoOwnerTier >= 4 ? 1.30
    : casinoOwnerTier === 3 ? 1.20
    : casinoOwnerTier === 2 ? 1.10
    : 1.00;
}

/** "Flush ×3 · Spades ×2" style summary of a table's types. */
export function charmSummary(charms: ReadonlyArray<CasinoBonusType>): string {
  const counts = new Map<CasinoBonusType, number>();
  for (const c of charms) counts.set(c, (counts.get(c) ?? 0) + 1);
  const parts: string[] = [];
  for (const [id, n] of counts) {
    const def = CASINO_BONUSES[id];
    if (!def) continue;
    parts.push(`${def.target} ${timesText(1 + def.value * n)}`);
  }
  return parts.join(' · ');
}
