/**
 * Chip Shop — a parallel meta-progression economy on top of cash.
 *
 * Chips are a *rare-hand* currency: they drop only from Four-of-a-Kind,
 * Straight Flush, Royal Flush, and Moments. Unlike cash, they SURVIVE
 * angel prestige, so they reward sustained play across resets. They buy:
 *
 *  1. **Hand Boosters** — one-time ×2 payout multipliers for the eight
 *     "real" hand types (excluding Royal Flush, which is its own thing).
 *     Boosters STACK with the existing cash-priced Flush ×2 / Straight ×2
 *     and with hand-upgrade multipliers.
 *
 *  2. **Row Rebirth** — reset one Hand Upgrade row's tier to 0 in exchange
 *     for a permanent +25% multiplier on that row (stacks per rebirth).
 *
 *  3. **Combo Insurance** — levels that make a dropped shuffle chain slide
 *     back slower. (It used to be charges that saved a chain once each.)
 *
 *  4. **Archive Capacity** — raises the per-player archive record cap by
 *     +250 per purchase, for unique-shuffle collectors.
 *
 *  5. **Premium Theme** — one-time cosmetic unlock; flips a body class
 *     that swaps the card-back style.
 */

import type { HandType } from '../core/types';

export type HandBoosterId =
  | 'booster_one_pair'
  | 'booster_two_pair'
  | 'booster_three_kind'
  | 'booster_straight'
  | 'booster_flush'
  | 'booster_full_house'
  | 'booster_four_kind'
  | 'booster_straight_flush';

export interface HandBoosterDef {
  id: HandBoosterId;
  /** The hand type whose payout is doubled. */
  handType: HandType;
  /** Display name + icon for the shop. */
  name: string;
  icon: string;
  desc: string;
  /** Cost in chips. */
  cost: number;
}

/**
 * Booster prices climb with hand rarity — landing many Pairs is trivial,
 * so One Pair ×2 is cheap; Straight Flushes are scarce so SF ×2 is rich.
 * These costs feel reachable on the first run but expensive on the first
 * cash-out — the curve overlaps with rare-hand drop rates intentionally.
 */
export const HAND_BOOSTERS: Readonly<Record<HandBoosterId, HandBoosterDef>> = Object.freeze({
  booster_one_pair: {
    id: 'booster_one_pair', handType: 'One Pair',
    name: 'Pair ×2', icon: 'P',
    desc: 'Permanently doubles all One Pair payouts. Stacks with all other multipliers.',
    cost: 8,
  },
  booster_two_pair: {
    id: 'booster_two_pair', handType: 'Two Pair',
    name: 'Two Pair ×2', icon: '2P',
    desc: 'Permanently doubles all Two Pair payouts.',
    cost: 14,
  },
  booster_three_kind: {
    id: 'booster_three_kind', handType: 'Three of a Kind',
    name: 'Three of a Kind ×2', icon: '3',
    desc: 'Permanently doubles all Three of a Kind payouts.',
    cost: 22,
  },
  booster_straight: {
    id: 'booster_straight', handType: 'Straight',
    name: 'Straight ×2 (Chip)', icon: '⇒',
    desc: 'Doubles Straight payouts ON TOP of the cash Straight ×2 — total ×4 if you own both.',
    cost: 32,
  },
  booster_flush: {
    id: 'booster_flush', handType: 'Flush',
    name: 'Flush ×2 (Chip)', icon: '♣',
    desc: 'Doubles Flush payouts ON TOP of the cash Flush ×2 — total ×4 if you own both.',
    cost: 44,
  },
  booster_full_house: {
    id: 'booster_full_house', handType: 'Full House',
    name: 'Full House ×2', icon: '⌂',
    desc: 'Permanently doubles all Full House payouts.',
    cost: 60,
  },
  booster_four_kind: {
    id: 'booster_four_kind', handType: 'Four of a Kind',
    name: 'Four of a Kind ×2', icon: '4',
    desc: 'Permanently doubles all Four of a Kind payouts. Also drops more chips per kill.',
    cost: 90,
  },
  booster_straight_flush: {
    id: 'booster_straight_flush', handType: 'Straight Flush',
    name: 'Straight Flush ×2', icon: '★',
    desc: 'Permanently doubles all Straight Flush payouts.',
    cost: 140,
  },
});

export const HAND_BOOSTER_IDS: ReadonlyArray<HandBoosterId> = Object.freeze(
  Object.keys(HAND_BOOSTERS) as HandBoosterId[],
);

/** ===== Chip earning rates ===== */

/**
 * Map of "every detected X bumps chip balance by Y". Detector counts
 * the number of each type in a shuffle; we just sum × the rate.
 */
export const CHIP_DROPS = Object.freeze({
  fourOfAKind: 1,
  straightFlush: 3,
  royalFlush: 10,
  moment: 25,
});

/** ===== Row Rebirth ===== */

export const ROW_REBIRTH_COST = 18;
/** Each rebirth multiplies the row's value mult by this on top of tier-based mult. */
export const ROW_REBIRTH_BONUS = 1.25;

/** ===== Other chip-shop items ===== */

export const COMBO_INSURANCE_COST = 12;
export const COMBO_INSURANCE_MAX = 5;
/** Each level takes this much off the speed of the slide. */
export const INSURANCE_SLOWS = 0.1;
export const ARCHIVE_CAP_BONUS_COST = 30;
export const ARCHIVE_CAP_BONUS_PER_PURCHASE = 250;
export const PREMIUM_THEME_COST = 75;

/**
 * Map an arbitrary hand type to the booster id that doubles it (if any).
 * Returns null for hand types without an associated booster (Royal Flush,
 * High Card, Invalid Hand).
 */
export function boosterIdFor(handType: HandType): HandBoosterId | null {
  switch (handType) {
    case 'One Pair':        return 'booster_one_pair';
    case 'Two Pair':        return 'booster_two_pair';
    case 'Three of a Kind': return 'booster_three_kind';
    case 'Straight':        return 'booster_straight';
    case 'Flush':           return 'booster_flush';
    case 'Full House':      return 'booster_full_house';
    case 'Four of a Kind':  return 'booster_four_kind';
    case 'Straight Flush':  return 'booster_straight_flush';
    default:                return null;
  }
}

/**
 * Multiplier the chip-shop boosters contribute to a given hand type.
 * Composes multiplicatively with cash Flush ×2 / Straight ×2 — both are
 * applied along the same scoring chain (cash one in the detector base,
 * chip one through the `improvementMult` callback in shuffle.ts).
 */
export function chipBoosterMult(
  owned: Readonly<Record<HandBoosterId, boolean>>,
  handType: HandType,
): number {
  const id = boosterIdFor(handType);
  if (!id) return 1;
  return owned[id] ? 2 : 1;
}

/** ===== State ===== */

export interface ChipShopState {
  /** Current chip balance. Survives angel prestige. */
  chips: number;
  /** Lifetime chips ever earned — for stats / future achievement hooks. */
  chipsLifetime: number;
  /** Per-booster ownership flags. */
  handBoosters: Record<HandBoosterId, boolean>;
  /** Combo Insurance levels, for good. */
  comboInsurance: number;
  /** Extra archive-record slots purchased on top of ARCHIVE_RECORD_CAP. */
  archiveCapBonus: number;
  /** Premium-theme cosmetic unlock flag. */
  premiumThemeUnlocked: boolean;
}

export function emptyChipShop(): ChipShopState {
  const handBoosters = Object.fromEntries(
    HAND_BOOSTER_IDS.map((id) => [id, false]),
  ) as Record<HandBoosterId, boolean>;
  return {
    chips: 0,
    chipsLifetime: 0,
    handBoosters,
    comboInsurance: 0,
    archiveCapBonus: 0,
    premiumThemeUnlocked: false,
  };
}

/** Defensive loader for older / partial saves. */
export function loadChipShop(raw: unknown): ChipShopState {
  const out = emptyChipShop();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as {
    chips?: unknown;
    chipsLifetime?: unknown;
    handBoosters?: Record<string, unknown>;
    comboInsurance?: unknown;
    archiveCapBonus?: unknown;
    premiumThemeUnlocked?: unknown;
  };
  if (typeof r.chips === 'number' && Number.isFinite(r.chips) && r.chips >= 0) {
    out.chips = Math.floor(r.chips);
  }
  if (typeof r.chipsLifetime === 'number' && Number.isFinite(r.chipsLifetime) && r.chipsLifetime >= 0) {
    out.chipsLifetime = Math.floor(r.chipsLifetime);
  }
  if (r.handBoosters) {
    for (const id of HAND_BOOSTER_IDS) {
      if (r.handBoosters[id] === true) out.handBoosters[id] = true;
    }
  }
  if (typeof r.comboInsurance === 'number' && Number.isFinite(r.comboInsurance) && r.comboInsurance >= 0) {
    // Old charges became levels; any past the last one are paid back.
    const had = Math.floor(r.comboInsurance);
    out.comboInsurance = Math.min(COMBO_INSURANCE_MAX, had);
    out.chips += (had - out.comboInsurance) * COMBO_INSURANCE_COST;
  }
  if (typeof r.archiveCapBonus === 'number' && Number.isFinite(r.archiveCapBonus) && r.archiveCapBonus >= 0) {
    out.archiveCapBonus = Math.floor(r.archiveCapBonus);
  }
  if (r.premiumThemeUnlocked === true) out.premiumThemeUnlocked = true;
  return out;
}
