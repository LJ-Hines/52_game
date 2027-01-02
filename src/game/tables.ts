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
import { ECONOMY, lineCost } from './economy';
import { CASINO_BONUSES, timesText, type CasinoBonusType } from './casinos';

/** Decks a table must hold before it can be upgraded. */
export const TABLE_DECK_COUNT = 52;

/** What a table's payout upgrade pays for its hand, level by level (0 = none). */
export const PAYOUT_STEPS = [1, 1.2, 1.4, 1.6, 1.8, 2] as const;
export const PAYOUT_LEVELS = PAYOUT_STEPS.length - 1;
/** Tables it takes for payout upgrades to go on sale, each run. */
export const PAYOUT_TABLES = 7;
/** Tables open when the Challenges tab unlocks, for good. The first run
 *  can't get there (its floor holds 6), so it's the second at the earliest. */
export const CHALLENGE_TABLES = 8;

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
  /** Decks are sold in rounds of five. The first two rounds (decks 2 to 11) are
   *  cheap, so a new table fills up straight away. From the third round on,
   *  a round belongs to a newer table: Table 1's third round (decks 12 to 16)
   *  to Table 2, its fourth to Table 3, Table 2's third to Table 3 and so on.
   *  It starts at about half that table's price (`roundDiscount`), so the buying
   *  goes table, its decks, its Multi-Hand, then more decks for the older
   *  tables. `roundMarkup` is the round's first deck in prices of that table,
   *  `roundStep` the rise from one deck to the next. */
  roundMarkup: 1.05,
  roundStep: 1.05,
  /** Every deck from the third round on (deck 12 and up) costs this share of
   *  that, on every table: the jump at 11 decks was too steep (docs v32). */
  roundDiscount: 0.5,
  /** Table 1's third round (decks 12 to 16) starts at this many Auto-Shuffles
   *  instead, so Auto-Shuffle is the cheaper buy, and rises by the step a deck.
   *  Only until Auto-Shuffle is bought, and in bonus casinos: after that it's
   *  `firstTableShare`.
   *  That keeps it under deck 17, which is half price again. */
  firstTableMarkup: 1.05,
  firstTableStep: 1.03,
  /** Every table after the first pays this share for its decks and Multi-Hand,
   *  so the whole floor can be close to the 27-deck cap by about 300K shuffles
   *  in the first run (docs v38). Bonus casinos don't get this or the next two:
   *  their goals are sized without. */
  newerTableShare: 0.3,
  /** Their decks 12 to 27 drop further: this share of that on Table 2, and times
   *  the step for each table after it, up to the 6th. From deck 27 it wears off
   *  bit by bit, and is gone at deck 52. */
  newerRoundShare: 0.5,
  newerRoundStep: 0.6,
  /** From deck 12 on, Table 1 pays this share of what Table 2 pays for the same
   *  deck, so the first table never falls behind the second (docs v40). Starts once
   *  Auto-Shuffle is bought, which should come before deck 12. */
  firstTableShare: 0.875,
  /** Each charm a table holds multiplies its deck prices by this, so a
   *  refill after an upgrade costs more each time (spaces upgrades out to
   *  roughly one every 4–5 hours once they unlock). */
  deckPricePerCharm: 4,
  /** Table 2's price; each further table up to the 6th costs ×newTableGrowth.
   *  Tuned for a first run without Hand Upgrades (docs v18, v20, v22): it earns
   *  far less, and must still reach the Pit Boss at table 6. */
  newTableBase: 1_250_000,          // was $2M. Still more than Auto-Shuffle ($1M), so it's the next big buy after it
  newTableGrowth: 1.9,              // was 2.15: the older tables' rounds of decks now fill the gaps (docs v22). Table 6 costs $16M
  /** Growth after table 6, the last one a first run can open. Steeper: Hand
   *  Upgrades have come by then. The run that has room for 10 tables still
   *  gets there while it finds every hand two or three times
   *  (scripts/sim-campaign.ts). */
  lateTableGrowth: 2.4,             // was 2.1, to keep table 10 near its old price ($540M)
  /** Every upgrade (table level) adds this to ALL income on that table:
   *  LV2 = ×1.5, LV3 = ×2, LV4 = ×2.5 … The charm picked rides on top. */
  levelBonus: 0.5,
  /** Payout upgrades (Flush, Straight or Full House, one hand per table): the
   *  first level's price on Table 1, and what each further level multiplies it
   *  by. Later tables ×deckPriceStep each, like their decks. */
  doublerBase: 10_000_000,
  doublerStep: 2,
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

/** Decks sold per round, and the first round that belongs to a newer table. */
export const DECKS_PER_ROUND = ECONOMY.lineMilestoneInterval;
export const ROTATION_ROUND = 2;

/** Price of the next deck on a table that holds `decks` decks, before charms and
 *  discounts. Tables 5 and up all start their third round at table 6's price, the
 *  last one a first run can open; further on the plain ladder catches up. */
export function tableDeckPrice(ordinal: number, decks: number, discount = true, beforeAuto = false): number {
  const full = fullDeckPrice(ordinal, decks);
  if (!discount) return full;
  const { newerTableShare, newerRoundShare, newerRoundStep, roundStep } = TABLE_TUNING;
  const cheap = DECKS_PER_ROUND * ROTATION_ROUND; // decks held after which the dear rounds start
  if (ordinal <= 0) return decks <= cheap || beforeAuto ? full : tableDeckPrice(1, decks) * TABLE_TUNING.firstTableShare;
  if (decks <= cheap) return full * newerTableShare;
  const extra = newerRoundShare * Math.pow(newerRoundStep, Math.min(ordinal, TABLE_CAP_BASE - 1) - 1);
  const wornOff = Math.min(1, Math.max(0, (decks + 1 - NEWER_ROUNDS_END) / (TABLE_DECK_COUNT - NEWER_ROUNDS_END)));
  const price = full * newerTableShare * Math.pow(extra, 1 - wornOff);
  // Always a little more than the deck before, also where the cheap rounds end.
  return Math.max(price, fullDeckPrice(ordinal, cheap) * newerTableShare * Math.pow(roundStep, decks - cheap));
}

/** The deck a first run's tables can reach: the newer tables' extra discount is whole up to here. */
const NEWER_ROUNDS_END = 27;

/** The price before the newer tables' discounts. */
function fullDeckPrice(ordinal: number, decks: number): number {
  const index = Math.max(0, decks - 1);
  const ladder = lineCost(index) * tableDeckPriceMult(ordinal, 0);
  const round = Math.floor(index / DECKS_PER_ROUND);
  if (round < ROTATION_ROUND) return ladder;
  const table = Math.min(TABLE_CAP_BASE, Math.max(0, ordinal) + ROTATION_ROUND);
  const first = newTableCost(table - 1) * Math.pow(TABLE_TUNING.newTableGrowth, round - ROTATION_ROUND) * TABLE_TUNING.roundMarkup;
  if (ordinal <= 0 && round === ROTATION_ROUND) {
    return ECONOMY.autoShuffleUnlockPrice * TABLE_TUNING.firstTableMarkup * Math.pow(TABLE_TUNING.firstTableStep, index % DECKS_PER_ROUND);
  }
  const price = Math.max(ladder, first * Math.pow(TABLE_TUNING.roundStep, index % DECKS_PER_ROUND)) * TABLE_TUNING.roundDiscount;
  // Never less than the last deck of the cheap rounds (it would be on late tables).
  return Math.max(price, lineCost(DECKS_PER_ROUND * ROTATION_ROUND - 1) * tableDeckPriceMult(ordinal, 0));
}

/** What a table's Multi-Hand levels cost, in prices of the first table's. */
export function tableHandPriceMult(ordinal: number, discount = true): number {
  return tableDeckPriceMult(ordinal, 0) * (ordinal > 0 && discount ? TABLE_TUNING.newerTableShare : 1);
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
