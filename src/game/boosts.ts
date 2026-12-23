/**
 * Boost targets — the one rule for "this pays more" bonuses that are tied to
 * a poker hand or a suit. Lucky Charms and table types both read it, so
 * "Spades" or "Straights" means the same thing everywhere.
 *
 *   • A hand target covers that hand only. The one exception is Straight
 *     Flush, which also covers the Royal Flush (the highest straight flush):
 *     a Royal on its own is too rare to feel.
 *   • A suit target covers the hand's cards of that suit: a spade flush gets
 *     all of a Spades bonus, a hand with 2 spades out of 5 gets 2/5 of it.
 *     "Spade cards in winning hands pay +X%". Over many shuffles that is
 *     worth a quarter of the same bonus on every hand, whatever the player's
 *     hand upgrades are.
 */
import { SUITS, SUIT_SYMBOL, type HandType, type Suit } from '../core/types';

export type BoostHand = Exclude<HandType, 'High Card' | 'Invalid Hand'>;
export type BoostTarget = BoostHand | Suit;

/** Every hand a bonus can be tied to, most common first. */
export const BOOST_HANDS: readonly BoostHand[] = [
  'One Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush',
  'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush',
];

export function isSuitTarget(t: BoostTarget): t is Suit {
  return (SUITS as readonly string[]).includes(t);
}
export function isBoostTarget(t: unknown): t is BoostTarget {
  return typeof t === 'string' && t in BOOST_LOOK;
}

/** How much of a bonus on `target` this hand gets, from 0 (none) to 1 (all). */
export function boostShare(target: BoostTarget, hand: HandType, cards: readonly { suit: Suit }[]): number {
  if (isSuitTarget(target)) {
    if (!cards.length) return 0;
    let n = 0;
    for (const c of cards) if (c.suit === target) n++;
    return n / cards.length;
  }
  if (hand === target) return 1;
  return target === 'Straight Flush' && hand === 'Royal Flush' ? 1 : 0;
}

export interface BoostLook {
  /** What gets the bonus, as the player reads it: "Straights", "Spades". */
  plural: string;
  /** Up to three characters for tiny places. */
  symbol: string;
  /** Hand colours match the casino floor; suits use a four-colour deck. */
  color: string;
}
export const BOOST_LOOK: Readonly<Record<BoostTarget, BoostLook>> = Object.freeze({
  'One Pair':        { plural: 'Pairs',            symbol: '2',  color: '#c8c2bc' },
  'Two Pair':        { plural: 'Two Pairs',        symbol: '2+2', color: '#7eb8c9' },
  'Three of a Kind': { plural: 'Three of a Kinds', symbol: '3',  color: '#8fbc9d' },
  'Straight':        { plural: 'Straights',        symbol: '⇒',  color: '#c98f6a' },
  'Flush':           { plural: 'Flushes',          symbol: '◆',  color: '#6fb0a6' },
  'Full House':      { plural: 'Full Houses',      symbol: '⌂',  color: '#b89ad3' },
  'Four of a Kind':  { plural: 'Four of a Kinds',  symbol: '4',  color: '#d4a5d5' },
  'Straight Flush':  { plural: 'Straight Flushes', symbol: '★',  color: '#e85d75' },
  'Royal Flush':     { plural: 'Royal Flushes',    symbol: '♛',  color: '#f0c674' },
  Spades:   { plural: 'Spades',   symbol: SUIT_SYMBOL.Spades,   color: '#7fb2e6' },
  Hearts:   { plural: 'Hearts',   symbol: SUIT_SYMBOL.Hearts,   color: '#f2617e' },
  Diamonds: { plural: 'Diamonds', symbol: SUIT_SYMBOL.Diamonds, color: '#f0935a' },
  Clubs:    { plural: 'Clubs',    symbol: SUIT_SYMBOL.Clubs,    color: '#7fcf8f' },
});
