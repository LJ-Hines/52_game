import { Rank, Suit, SUIT_SYMBOL, isRedSuit } from './types';

export class Card {
  readonly suit: Suit;
  readonly rank: Rank;

  constructor(suit: Suit, rank: Rank) {
    this.suit = suit;
    this.rank = rank;
  }

  get symbol(): string {
    return SUIT_SYMBOL[this.suit];
  }

  get isRed(): boolean {
    return isRedSuit(this.suit);
  }

  toString(): string {
    return `${this.rank}${this.symbol}`;
  }

  toJSON(): { suit: Suit; rank: Rank } {
    return { suit: this.suit, rank: this.rank };
  }

  static fromJSON(data: { suit: Suit; rank: Rank }): Card {
    return new Card(data.suit, data.rank);
  }
}
