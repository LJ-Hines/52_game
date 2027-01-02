export type Suit = 'Spades' | 'Hearts' | 'Diamonds' | 'Clubs';
export type Rank =
  | 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | '10' | 'J' | 'Q' | 'K';

export type HandType =
  | 'High Card'
  | 'One Pair'
  | 'Two Pair'
  | 'Three of a Kind'
  | 'Straight'
  | 'Flush'
  | 'Full House'
  | 'Four of a Kind'
  | 'Straight Flush'
  | 'Royal Flush'
  | 'Invalid Hand';

export const SUITS: readonly Suit[] = ['Spades', 'Hearts', 'Diamonds', 'Clubs'] as const;
export const RANKS: readonly Rank[] = [
  'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K',
] as const;

export const SUIT_SYMBOL: Record<Suit, string> = {
  Spades: '♠',
  Hearts: '♥',
  Diamonds: '♦',
  Clubs: '♣',
};

export function isRedSuit(suit: Suit): boolean {
  return suit === 'Hearts' || suit === 'Diamonds';
}

export interface HighlightedCard {
  score: number;
  handType: HandType;
  /** True for the leftmost card of each hand — UI shows label over this card */
  isFirst: boolean;
  /** Number of cards in this hand (2/3/4 for sweep runs, 5 for poker windows).
   *  Used by the UI to size the hand label so it spans the full hand. */
  cardCount: number;
  /** A near miss that pays like `handType` without being one (So Close). */
  near?: boolean;
}

/** Per-hand summary record produced by the detector — useful for animations & analytics. */
export interface ScoredHand {
  /** Index of the first card in the hand. */
  start: number;
  /** Number of cards belonging to this hand (5 for poker windows; 2/3/4 for run sweeps). */
  cardCount: number;
  type: HandType;
  /** Final $ awarded for this hand (post-multipliers, pre-global). */
  score: number;
  /** Suit of the first card — useful for per-suit flush categorization. */
  leadSuit: Suit;
  /** A near miss that pays like `type` without being one (So Close). */
  near?: boolean;
}

export interface ShuffleOutcome {
  totalScore: number;
  /** Map of card index (0..51) → highlight info */
  highlighted: Record<number, HighlightedCard>;
  detected: DetectedDetails;
  /** Ordered list of every scored hand on the line (for animations). */
  hands: ScoredHand[];
}

export interface DetectedDetails {
  royalFlushes: number[];
  straightFlushes: number[];
  fourOfAKinds: number[];
  fullHouses: number[];
  straights: number[];
  flushesBySuit: Record<Suit, number[]>;
  threeOfAKinds: number[];
  /** Indices of 5-card windows classified as One Pair (any window, not just scoring). */
  onePairs: number[];
  /** Indices of 5-card windows classified as Two Pair. */
  twoPairs: number[];
}
