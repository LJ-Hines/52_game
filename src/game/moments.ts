/**
 * Moments — rare, share-worthy events triggered during a shuffle.
 *
 * Each moment has a detector function that runs against a single line's
 * shuffle outcome (and optionally the batch of all lines for cross-line
 * events like Mirror Match). When triggered:
 *   - emit a toast (success variant)
 *   - save the shuffle to the archive (each moment has reserved slots)
 *   - increment a per-moment counter (for stats / future achievements)
 */
import type { Card } from '../core/Card';
import type { HandType, Suit } from '../core/types';
import type { ShuffleOutcome } from '../core/types';

export interface MomentDef {
  id: string;
  name: string;
  /** Short flavor copy for the toast. */
  flavor: string;
  /** Emblem for UI. */
  emblem: string;
  /** Inverse rarity hint (1..5) — used to colour-tag the toast. */
  rarity: 1 | 2 | 3 | 4 | 5;
}

export const MOMENTS: Readonly<Record<string, MomentDef>> = Object.freeze({
  pocket_aces: {
    id: 'pocket_aces',
    name: 'Pocket Aces',
    flavor: 'Four Aces in a single deck.',
    emblem: 'A',
    rarity: 4,
  },
  royale_with_cheese: {
    id: 'royale_with_cheese',
    name: 'Royale With Cheese',
    flavor: 'A Royal Flush within seconds of another.',
    emblem: '♛',
    rarity: 5,
  },
  all_suited: {
    id: 'all_suited',
    name: 'All Suited',
    flavor: 'Five-card window of one suit at the front.',
    emblem: '☘',
    rarity: 3,
  },
  sevens_eleven: {
    id: 'sevens_eleven',
    name: 'Sevens Eleven',
    flavor: 'Scored exactly $7,777 (or 77 / 777 / 77,777…) in one shuffle.',
    emblem: '7',
    rarity: 3,
  },
  big_payout: {
    id: 'big_payout',
    name: 'Million-dollar Hand',
    flavor: 'Single shuffle paid $1M+',
    emblem: '$',
    rarity: 4,
  },
  rainbow: {
    id: 'rainbow',
    name: 'Rainbow Sweep',
    flavor: 'Found a flush in every suit on the same shuffle.',
    emblem: '◧',
    rarity: 5,
  },
  centurion: {
    id: 'centurion',
    name: 'Century Combo',
    flavor: 'Manual chain of 100+ shuffles.',
    emblem: 'C',
    rarity: 4,
  },
});

export type MomentId = keyof typeof MOMENTS;

export interface MomentDetectionInput {
  cards: ReadonlyArray<Card>;
  outcome: ShuffleOutcome;
  /** Per-line outcome for batch detectors (mirror match, rainbow). */
  batch?: ReadonlyArray<{ score: number; bestHand: HandType; cards: ReadonlyArray<Card> }>;
  /** ms since the last Royal Flush detected (for Royale With Cheese). */
  msSinceLastRoyalFlush: number;
  /** Current manual combo length, for Centurion. */
  comboCount: number;
}

export interface MomentDetectionResult {
  ids: MomentId[];
}

/** Run all moment detectors. Returns the moment ids triggered for this line. */
export function detectMoments(input: MomentDetectionInput): MomentDetectionResult {
  const out: MomentId[] = [];
  const { cards, outcome, batch, msSinceLastRoyalFlush, comboCount } = input;

  // Pocket Aces — exactly 4 aces; not necessarily contiguous.
  let aceCount = 0;
  for (const c of cards) if (c.rank === 'A') aceCount++;
  if (aceCount === 4 && cards.filter((c) => c.rank === 'A').length === 4) {
    // The deck always has 4 aces; check if they appear before any non-ace —
    // i.e. the first 4 cards are all aces (the dramatic visual moment).
    const first4 = cards.slice(0, 4).every((c) => c.rank === 'A');
    if (first4) out.push('pocket_aces');
  }

  // All Suited — first 5 cards same suit (dramatic visual).
  if (cards.length >= 5) {
    const s = cards[0]!.suit;
    if (cards[1]!.suit === s && cards[2]!.suit === s &&
        cards[3]!.suit === s && cards[4]!.suit === s) {
      out.push('all_suited');
    }
  }

  // Royale with Cheese — Royal Flush within 8 seconds of another.
  if (outcome.detected.royalFlushes.length > 0 && msSinceLastRoyalFlush < 8000 && msSinceLastRoyalFlush > 0) {
    out.push('royale_with_cheese');
  }

  // Sevens Eleven — score is a string of all 7s.
  if (outcome.totalScore > 0 && /^7+$/.test(String(outcome.totalScore))) {
    out.push('sevens_eleven');
  }

  // Big payout — $1M+ in one line shuffle.
  if (outcome.totalScore >= 1_000_000) {
    out.push('big_payout');
  }

  // Centurion — combo length crossed 100.
  if (comboCount === 100) {
    out.push('centurion');
  }

  // ===== Cross-line (batch) moments =====
  if (batch && batch.length >= 2) {
    // Rainbow — a flush in every suit somewhere across this batch.
    const suits = new Set<Suit>();
    for (const b of batch) {
      // best-effort: detect that line has a 5-card window of single suit.
      // We approximate by inspecting the line's first 5 cards.
      if (b.cards.length >= 5) {
        const s = b.cards[0]!.suit;
        const monoFront =
          b.cards[1]!.suit === s &&
          b.cards[2]!.suit === s &&
          b.cards[3]!.suit === s &&
          b.cards[4]!.suit === s;
        if (monoFront) suits.add(s);
      }
    }
    if (suits.size === 4) out.push('rainbow');
  }

  return { ids: out };
}
