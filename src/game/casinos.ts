/**
 * Table types — what a full table can become when it's upgraded: a Flush
 * Table, a Spades Table, a Straight Flush Table … Each upgrade adds one,
 * and they stack (`charmMult` in tables.ts adds them up). What a hand or a
 * suit covers is the shared rule in boosts.ts.
 *
 * (The file, type names and the first three ids date from when 52 decks
 * became a "Casino". Saves store the ids, so keep them.)
 */
import type { Suit, Rank } from '../core/types';
import { BOOST_LOOK, boostSubject, isSuitTarget, type BoostTarget } from './boosts';

export type CasinoBonusType =
  | 'flush_10' | 'straight_10' | 'three_kind_25'
  | 'one_pair' | 'two_pair' | 'full_house' | 'four_kind' | 'straight_flush' | 'royal_flush'
  | 'spades' | 'hearts' | 'diamonds' | 'clubs';

export interface CasinoBonusDef {
  id: CasinoBonusType;
  /** The hand or suit that pays more. */
  target: BoostTarget;
  /** How much more (0.5 = +50%). */
  value: number;
  /** The table's cloth: highlight, main, shade. */
  felt: readonly [string, string, string];
  /** How often it comes up, for the picker. */
  often: string;
}

/**
 * In the picker's order: hands from common to rare, then suits. Pairs to Full
 * Houses earn about the same (docs v21) so they get the same bonus, and the
 * rare hands get a big, streaky one; the values are set so every type is worth a similar amount over time (scripts/sim-types.ts).
 */
export const CASINO_BONUSES: Readonly<Record<CasinoBonusType, CasinoBonusDef>> = Object.freeze({
  one_pair:       { id: 'one_pair',       target: 'One Pair',        value: 1.5, felt: ['#5a5148', '#453e37', '#302b26'],
    often: 'Several on every deck' },
  two_pair:       { id: 'two_pair',       target: 'Two Pair',        value: 1.5, felt: ['#41566b', '#324354', '#222f3c'],
    often: 'About one on every deck' },
  three_kind_25:  { id: 'three_kind_25',  target: 'Three of a Kind', value: 1.5, felt: ['#4d2e6b', '#3b2353', '#28173a'],
    often: 'Every other deck' },
  straight_10:    { id: 'straight_10',    target: 'Straight',        value: 1.5, felt: ['#6e2535', '#561c29', '#3c121c'],
    often: 'About 9 a shuffle with 52 decks' },
  flush_10:       { id: 'flush_10',       target: 'Flush',           value: 1.5, felt: ['#1f4c70', '#173a57', '#0f2a40'],
    often: 'About 4 a shuffle with 52 decks' },
  full_house:     { id: 'full_house',     target: 'Full House',      value: 1.5, felt: ['#7a2a68', '#5e2050', '#421638'],
    often: 'About 3 a shuffle with 52 decks' },
  four_kind:      { id: 'four_kind',      target: 'Four of a Kind',  value: 9, felt: ['#5f6420', '#494d18', '#333610'],
    often: 'About 1 every 2 shuffles with 52 decks' },
  straight_flush: { id: 'straight_flush', target: 'Straight Flush',  value: 49, felt: ['#3a37a0', '#2c2a7c', '#1e1c56'],
    often: 'About 1 every 30 shuffles with 52 decks' },
  royal_flush:    { id: 'royal_flush',    target: 'Royal Flush',     value: 249, felt: ['#967220', '#745818', '#503d10'],
    often: 'About 1 every 260 shuffles with 52 decks' },
  spades:         { id: 'spades',         target: 'Spades',          value: 1, felt: ['#343a48', '#262b36', '#181b23'],
    often: 'Every hand with a Spade in it' },
  hearts:         { id: 'hearts',         target: 'Hearts',          value: 1, felt: ['#a82c40', '#832132', '#5a1622'],
    often: 'Every hand with a Heart in it' },
  diamonds:       { id: 'diamonds',       target: 'Diamonds',        value: 1, felt: ['#a85a20', '#834518', '#5a3010'],
    often: 'Every hand with a Diamond in it' },
  clubs:          { id: 'clubs',          target: 'Clubs',           value: 1, felt: ['#2f8038', '#24632b', '#18451d'],
    often: 'Every hand with a Club in it' },
});

export const CASINO_BONUS_IDS: ReadonlyArray<CasinoBonusType> = Object.freeze(
  Object.keys(CASINO_BONUSES) as CasinoBonusType[],
);
export const HAND_TYPE_IDS = CASINO_BONUS_IDS.filter((id) => !isSuitTarget(CASINO_BONUSES[id].target));
export const SUIT_TYPE_IDS = CASINO_BONUS_IDS.filter((id) => isSuitTarget(CASINO_BONUSES[id].target));

export function isTableType(v: unknown): v is CasinoBonusType {
  return typeof v === 'string' && Object.hasOwn(CASINO_BONUSES, v);
}

/** "Flush Table", "Pairs Table", "Spades Table". */
export function tableTypeName(id: CasinoBonusType): string {
  const t = CASINO_BONUSES[id].target;
  return `${isSuitTarget(t) ? t : t === 'One Pair' ? 'Pair' : t} Table`;
}
/** "Flushes pay ×2", "Spade cards pay ×2" (`n` of the same type add up). */
export function tableTypeText(id: CasinoBonusType, n = 1): string {
  const d = CASINO_BONUSES[id];
  return `${boostSubject(d.target)} pay ${timesText(1 + d.value * n)}`;
}
/** "×2", "×1.5". */
export const timesText = (x: number): string => `×${+x.toFixed(2)}`;
export function tableTypeColor(id: CasinoBonusType): string {
  return BOOST_LOOK[CASINO_BONUSES[id].target].color;
}

/** A deck inside a Casino, as pre-floor saves stored it (read on load only). */
export interface CasinoDeckSnapshot {
  cards: { suit: Suit; rank: Rank }[];
  lastScore: number;
}

/** A Casino in a pre-floor save; each becomes a type on Table 1. */
export interface CasinoSnapshot {
  id: number;
  name: string;
  bonus: CasinoBonusType;
  decks: CasinoDeckSnapshot[];
  formedAt: number;
}
