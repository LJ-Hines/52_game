/**
 * Cards as whole numbers, for the work done on every deck of every shuffle
 * (about 90 decks a press by Table 6). Reading suits and ranks as text over
 * and over was a good part of what made SHUFFLE slow on phones.
 */
import { RANKS, SUITS, type Rank, type Suit } from './types';

const SUIT_AT = Object.fromEntries(SUITS.map((s, i) => [s, i * 13])) as Record<Suit, number>;
const RANK_AT = Object.fromEntries(RANKS.map((r, i) => [r, i])) as Record<Rank, number>;

type Face = { suit: Suit; rank: Rank };

/** 0..51: suit × 13 + rank (Spades, Hearts, Diamonds, Clubs; A = 0 … K = 12). */
export const cardCode = (card: Face): number => SUIT_AT[card.suit] + RANK_AT[card.rank];

/** Every card's code, in order. */
export function cardCodes(cards: ReadonlyArray<Face>): Uint8Array {
  const out = new Uint8Array(cards.length);
  for (let i = 0; i < out.length; i++) out[i] = cardCode(cards[i]!);
  return out;
}
