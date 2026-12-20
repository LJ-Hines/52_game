import { Card } from './Card';
import {
  DetectedDetails,
  HandType,
  HighlightedCard,
  RANKS,
  ScoredHand,
  ShuffleOutcome,
  Suit,
} from './types';

/**
 * Baseline hand values (~20% above legacy baseline; Cookie Clicker / AdCap pacing).
 * Exposed as an immutable table so callers can read values without mutating.
 */
export const HAND_VALUES: Readonly<Record<HandType, number>> = Object.freeze({
  'Royal Flush': 960,
  'Straight Flush': 480,
  'Four of a Kind': 180,
  'Full House': 90,
  Flush: 48,
  Straight: 36,
  'Three of a Kind': 15,
  'Two Pair': 12,
  'One Pair': 6,
  'High Card': 0,
  'Invalid Hand': 0,
});

/** Score for a trailing "runs" sweep (3-of-a-kind and pairs outside the 5-card windows). */
const RUN_THREE_OF_KIND_BASE = 15;
const RUN_FOUR_OF_KIND_BASE = 150;
const RUN_PAIR_BASE = 5;

export interface DetectOptions {
  /** Pair Master tier bonus ($ per pair). */
  pairMasterBonus?: number;
  /** Per-suit flush flat bonus (from Flush Master). */
  flushBonusBySuit?: Partial<Record<Suit, number>>;
  /** Global flush multiplier (e.g., 2× flush upgrade). */
  flushMultiplier?: number;
  /** Global straight multiplier. */
  straightMultiplier?: number;
  /** Cap on number of 5-card hands scored per line (Multi-Hand upgrade). */
  handsPerLineLimit?: number;
  /**
   * Optional per-hand multiplier from "hand improvements" bars.
   * Called with (handType, handCards) → returns multiplier or 1 if none.
   */
  improvementMult?: (handType: HandType, cards: Card[]) => number;
  /**
   * Optional: return false to stop a hand from scoring at all (it pays
   * nothing and leaves its cards free for other hands). Hand counters
   * (`detected`) still see it. Used by the Challenges' handicaps.
   */
  handFilter?: (handType: HandType, cards: Card[]) => boolean;
  /** Global multiplier applied at the end (angel prestige, challenge bonuses, etc.). */
  globalMultiplier?: number;
}

const RANK_INDEX: Record<string, number> = Object.fromEntries(
  RANKS.map((r, i) => [r, i]),
);
/** Shared rank-count scratch for `classify` (always left zeroed). */
const RANK_SCRATCH = new Uint8Array(13);

/**
 * HandDetector — stateless, pure. Single scan per line:
 * identifies all 48 five-card windows, picks highest-scoring non-overlapping
 * hands, then sweeps remaining cards for 2/3/4-of-a-kind runs.
 */
export class HandDetector {
  /** Classify a 5-card hand. Returns 'Invalid Hand' for wrong length. */
  classify(cards: readonly Card[]): HandType {
    if (cards.length !== 5) return 'Invalid Hand';
    // Allocation-free: this runs 48× per deck per shuffle, so it avoids
    // the maps / sets / sorted arrays it used to build for each window.
    const c0 = cards[0]!, c1 = cards[1]!, c2 = cards[2]!, c3 = cards[3]!, c4 = cards[4]!;
    const s0 = c0.suit;
    const isFlush = c1.suit === s0 && c2.suit === s0 && c3.suit === s0 && c4.suit === s0;
    const r0 = RANK_INDEX[c0.rank]!, r1 = RANK_INDEX[c1.rank]!, r2 = RANK_INDEX[c2.rank]!,
      r3 = RANK_INDEX[c3.rank]!, r4 = RANK_INDEX[c4.rank]!;

    const cnt = RANK_SCRATCH;
    cnt[r0]++; cnt[r1]++; cnt[r2]++; cnt[r3]++; cnt[r4]++;
    // Top two rank counts; zeroing each rank as it's read resets the scratch.
    let top = 0, second = 0, distinct = 0;
    const take = (r: number): void => {
      const n = cnt[r]!;
      if (n === 0) return;
      cnt[r] = 0;
      distinct++;
      if (n > top) { second = top; top = n; } else if (n > second) second = n;
    };
    take(r0); take(r1); take(r2); take(r3); take(r4);

    let isStraight = false;
    let aceHigh = false;
    if (distinct === 5) {
      const lo = Math.min(r0, r1, r2, r3, r4);
      const hi = Math.max(r0, r1, r2, r3, r4);
      if (hi - lo === 4) isStraight = true; // includes A-2-3-4-5 (A = 0)
      else if (lo === 0 && hi === 12) {
        // 10-J-Q-K-A: the four non-aces must all be 10..K (indices 9..12).
        let n = 0;
        if (r0 >= 9) n++; if (r1 >= 9) n++; if (r2 >= 9) n++; if (r3 >= 9) n++; if (r4 >= 9) n++;
        if (n === 4) { isStraight = true; aceHigh = true; }
      }
    }

    if (isFlush && aceHigh) return 'Royal Flush';
    if (isFlush && isStraight) return 'Straight Flush';
    if (top === 4) return 'Four of a Kind';
    if (top === 3 && second === 2) return 'Full House';
    if (isFlush) return 'Flush';
    if (isStraight) return 'Straight';
    if (top === 3) return 'Three of a Kind';
    if (top === 2 && second === 2) return 'Two Pair';
    if (top === 2) return 'One Pair';
    return 'High Card';
  }

  /**
   * Single-pass scan of all 48 five-card windows. Picks highest-scoring
   * non-overlapping hands, then sweeps unused cards for small runs (pairs / 3K / 4K).
   */
  detect(cards: readonly Card[], opts: DetectOptions = {}): ShuffleOutcome {
    const {
      pairMasterBonus = 0,
      flushBonusBySuit = {},
      flushMultiplier = 1,
      straightMultiplier = 1,
      handsPerLineLimit,
      improvementMult,
      handFilter,
      globalMultiplier = 1,
    } = opts;

    const detected: DetectedDetails = {
      royalFlushes: [],
      straightFlushes: [],
      fourOfAKinds: [],
      fullHouses: [],
      straights: [],
      flushesBySuit: { Spades: [], Hearts: [], Diamonds: [], Clubs: [] },
      threeOfAKinds: [],
      onePairs: [],
      twoPairs: [],
    };

    const allHands: Array<{
      start: number;
      end: number;
      type: HandType;
      score: number;
      cards: Card[];
    }> = [];

    for (let i = 0; i <= cards.length - 5; i++) {
      const slice = cards.slice(i, i + 5);
      const type = this.classify(slice);

      switch (type) {
        case 'Royal Flush': detected.royalFlushes.push(i); break;
        case 'Straight Flush': detected.straightFlushes.push(i); break;
        case 'Four of a Kind': detected.fourOfAKinds.push(i); break;
        case 'Full House': detected.fullHouses.push(i); break;
        case 'Straight': detected.straights.push(i); break;
        case 'Flush': detected.flushesBySuit[slice[0]!.suit].push(i); break;
        case 'Three of a Kind': detected.threeOfAKinds.push(i); break;
        case 'Two Pair': detected.twoPairs.push(i); break;
        case 'One Pair': detected.onePairs.push(i); break;
        default: break;
      }

      if (type === 'Invalid Hand' || type === 'High Card') continue;
      if (handFilter && !handFilter(type, slice)) continue;

      let score = HAND_VALUES[type];

      if (type === 'One Pair' && pairMasterBonus > 0) {
        score += pairMasterBonus;
      } else if (type === 'Flush') {
        const suit = slice[0]!.suit;
        const bonus = flushBonusBySuit[suit] ?? 0;
        score = (score + bonus) * flushMultiplier;
      } else if (type === 'Straight') {
        score *= straightMultiplier;
      }

      if (improvementMult) {
        const m = improvementMult(type, slice);
        if (Number.isFinite(m) && m > 0) score *= m;
      }

      allHands.push({ start: i, end: i + 4, type, score, cards: slice });
    }

    // Highest score first; ties broken by leftmost.
    allHands.sort((a, b) => (b.score - a.score) || (a.start - b.start));

    const used = new Set<number>();
    const highlighted: Record<number, HighlightedCard> = {};
    const hands: ScoredHand[] = [];
    let totalScore = 0;
    let pairsFound = 0;
    let threeOfAKindsFound = 0;
    let handsScored = 0;

    for (const hand of allHands) {
      let overlap = false;
      for (let k = hand.start; k <= hand.end; k++) {
        if (used.has(k)) { overlap = true; break; }
      }
      if (overlap) continue;

      if (handsPerLineLimit !== undefined && handsScored >= handsPerLineLimit) {
        continue;
      }

      for (let k = hand.start; k <= hand.end; k++) used.add(k);
      totalScore += hand.score;

      const per = hand.score / 5;
      for (let k = hand.start; k <= hand.end; k++) {
        highlighted[k] = {
          score: per,
          handType: hand.type,
          isFirst: k === hand.start,
          cardCount: 5,
        };
      }

      hands.push({
        start: hand.start,
        cardCount: 5,
        type: hand.type,
        score: hand.score,
        leadSuit: hand.cards[0]!.suit,
      });

      handsScored++;
      if (hand.type === 'Three of a Kind') threeOfAKindsFound++;

      // Count pairs in any hand containing pairs
      if (
        hand.type === 'One Pair' || hand.type === 'Two Pair' ||
        hand.type === 'Three of a Kind' || hand.type === 'Four of a Kind' ||
        hand.type === 'Full House'
      ) {
        const rc: Record<string, number> = {};
        for (const c of hand.cards) rc[c.rank] = (rc[c.rank] ?? 0) + 1;
        for (const v of Object.values(rc)) {
          if (v >= 2) pairsFound += Math.floor(v / 2);
        }
      }
    }

    // Sweep for small runs in unused cards (consecutive matching ranks).
    if (
      handsPerLineLimit === undefined || handsScored < handsPerLineLimit
    ) {
      // 4-of-a-kind run
      for (let i = 0; i < cards.length - 3; i++) {
        if (used.has(i) || used.has(i + 1) || used.has(i + 2) || used.has(i + 3)) continue;
        const c0 = cards[i]!; const c1 = cards[i + 1]!;
        const c2 = cards[i + 2]!; const c3 = cards[i + 3]!;
        if (c0.rank === c1.rank && c1.rank === c2.rank && c2.rank === c3.rank
          && (!handFilter || handFilter('Four of a Kind', [c0, c1, c2, c3]))) {
          let v = RUN_FOUR_OF_KIND_BASE;
          if (improvementMult) {
            const m = improvementMult('Four of a Kind', [c0, c1, c2, c3]);
            if (Number.isFinite(m) && m > 0) v *= m;
          }
          totalScore += v;
          used.add(i); used.add(i + 1); used.add(i + 2); used.add(i + 3);
          const per = v / 4;
          highlighted[i]     = { score: per, handType: 'Four of a Kind', isFirst: true,  cardCount: 4 };
          highlighted[i + 1] = { score: per, handType: 'Four of a Kind', isFirst: false, cardCount: 4 };
          highlighted[i + 2] = { score: per, handType: 'Four of a Kind', isFirst: false, cardCount: 4 };
          highlighted[i + 3] = { score: per, handType: 'Four of a Kind', isFirst: false, cardCount: 4 };
          hands.push({ start: i, cardCount: 4, type: 'Four of a Kind', score: v, leadSuit: c0.suit });
          pairsFound += 2;
        }
      }

      // 3-of-a-kind run
      for (let i = 0; i < cards.length - 2; i++) {
        if (used.has(i) || used.has(i + 1) || used.has(i + 2)) continue;
        const c0 = cards[i]!; const c1 = cards[i + 1]!; const c2 = cards[i + 2]!;
        if (c0.rank === c1.rank && c1.rank === c2.rank
          && (!handFilter || handFilter('Three of a Kind', [c0, c1, c2]))) {
          let v = RUN_THREE_OF_KIND_BASE;
          if (improvementMult) {
            const m = improvementMult('Three of a Kind', [c0, c1, c2]);
            if (Number.isFinite(m) && m > 0) v *= m;
          }
          totalScore += v;
          used.add(i); used.add(i + 1); used.add(i + 2);
          const per = v / 3;
          highlighted[i]     = { score: per, handType: 'Three of a Kind', isFirst: true,  cardCount: 3 };
          highlighted[i + 1] = { score: per, handType: 'Three of a Kind', isFirst: false, cardCount: 3 };
          highlighted[i + 2] = { score: per, handType: 'Three of a Kind', isFirst: false, cardCount: 3 };
          hands.push({ start: i, cardCount: 3, type: 'Three of a Kind', score: v, leadSuit: c0.suit });
          pairsFound += 1;
          threeOfAKindsFound += 1;
        }
      }

      // Pair run
      for (let i = 0; i < cards.length - 1; i++) {
        if (used.has(i) || used.has(i + 1)) continue;
        const c0 = cards[i]!; const c1 = cards[i + 1]!;
        if (c0.rank === c1.rank && (!handFilter || handFilter('One Pair', [c0, c1]))) {
          let v = RUN_PAIR_BASE + (pairMasterBonus > 0 ? pairMasterBonus : 0);
          if (improvementMult) {
            const m = improvementMult('One Pair', [c0, c1]);
            if (Number.isFinite(m) && m > 0) v *= m;
          }
          totalScore += v;
          used.add(i); used.add(i + 1);
          const per = v / 2;
          highlighted[i]     = { score: per, handType: 'One Pair', isFirst: true,  cardCount: 2 };
          highlighted[i + 1] = { score: per, handType: 'One Pair', isFirst: false, cardCount: 2 };
          hands.push({ start: i, cardCount: 2, type: 'One Pair', score: v, leadSuit: c0.suit });
          pairsFound++;
        }
      }
    }

    totalScore *= globalMultiplier;
    if (globalMultiplier !== 1) {
      // Scale per-hand scores too so animation $ adds up to displayed line $.
      for (const h of hands) h.score *= globalMultiplier;
    }

    return { totalScore, highlighted, pairsFound, threeOfAKindsFound, detected, hands };
  }
}
