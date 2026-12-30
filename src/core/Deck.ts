import { Card } from './Card';
import { RANKS, SUITS, Rank, Suit } from './types';

/**
 * Deck — 52 cards in ordered storage; supports Fisher-Yates shuffle.
 */
export class Deck {
  cards: Card[] = [];

  constructor() {
    this.rebuild();
  }

  rebuild(): void {
    this.cards = [];
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        this.cards.push(new Card(suit, rank));
      }
    }
  }

  /** Fisher-Yates shuffle, in place. */
  shuffle(): void {
    const a = this.cards;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const c = a[i]!;
      a[i] = a[j]!;
      a[j] = c;
    }
  }

  /**
   * Biased shuffle used by the "Lucky Cut" consumable.
   *
   * Starts from a Fisher-Yates baseline, then runs two probabilistic
   * "completion" passes:
   *  - With probability `flushChance`, picks a random 5-card window where
   *    4 of 5 cards share a suit and swaps the misfit with a same-suit
   *    card from elsewhere in the deck (completing the flush).
   *  - With probability `straightChance`, picks a random 5-card window
   *    where the rank-set is missing exactly one rank to complete a
   *    5-in-a-row, and swaps the misfit with a card of the missing rank.
   *
   * Each pass is independent and may no-op (no eligible window found, or
   * the random roll fails). The result is a real, hashable shuffle — it
   * just leans toward producing straights / flushes more often than chance.
   */
  shuffleBiased(opts: { flushChance?: number; straightChance?: number } = {}): void {
    const flushChance = opts.flushChance ?? 0.55;
    const straightChance = opts.straightChance ?? 0.45;
    this.shuffle();
    if (Math.random() < flushChance) this._biasOneFlush();
    if (Math.random() < straightChance) this._biasOneStraight();
  }

  /** Try to complete one 4-of-5 flush window via a single swap. */
  private _biasOneFlush(): void {
    const a = this.cards;
    // Collect 5-card windows where exactly 4 share a suit; remember the odd one.
    type Candidate = { windowStart: number; oddIdx: number; majoritySuit: Suit };
    const candidates: Candidate[] = [];
    for (let i = 0; i + 4 < a.length; i++) {
      const counts: Record<Suit, number> = { Spades: 0, Hearts: 0, Diamonds: 0, Clubs: 0 };
      for (let k = i; k < i + 5; k++) counts[a[k]!.suit]++;
      let majority: Suit | null = null;
      for (const s of Object.keys(counts) as Suit[]) {
        if (counts[s] === 4) { majority = s; break; }
      }
      if (!majority) continue;
      // Find the odd one
      let oddIdx = -1;
      for (let k = i; k < i + 5; k++) {
        if (a[k]!.suit !== majority) { oddIdx = k; break; }
      }
      if (oddIdx >= 0) candidates.push({ windowStart: i, oddIdx, majoritySuit: majority });
    }
    if (candidates.length === 0) return;
    const pick = candidates[Math.floor(Math.random() * candidates.length)]!;

    // Find a partner of the majority suit OUTSIDE the chosen window.
    const partners: number[] = [];
    for (let k = 0; k < a.length; k++) {
      if (k >= pick.windowStart && k < pick.windowStart + 5) continue;
      if (a[k]!.suit === pick.majoritySuit) partners.push(k);
    }
    if (partners.length === 0) return;
    const partnerIdx = partners[Math.floor(Math.random() * partners.length)]!;
    [a[pick.oddIdx], a[partnerIdx]] = [a[partnerIdx]!, a[pick.oddIdx]!];
  }

  /** Try to complete one near-straight window via a single swap. */
  private _biasOneStraight(): void {
    const a = this.cards;
    // RANK ordering — RANKS array is indexed; we need numeric values for
    // sequence checks. The detector treats A as both low and high; we just
    // mirror "5-consecutive ranks" here.
    const rankIndex: Record<string, number> = Object.fromEntries(
      RANKS.map((r, i) => [r, i]),
    );

    type Candidate = { windowStart: number; oddIdx: number; missingRank: Rank };
    const candidates: Candidate[] = [];
    for (let i = 0; i + 4 < a.length; i++) {
      const idxs: number[] = [];
      for (let k = i; k < i + 5; k++) idxs.push(rankIndex[a[k]!.rank]!);
      const sorted = idxs.slice().sort((x, y) => x - y);

      // Skip if any duplicates — can't complete a straight.
      let dup = false;
      for (let k = 1; k < sorted.length; k++) {
        if (sorted[k] === sorted[k - 1]) { dup = true; break; }
      }
      if (dup) continue;

      // A 5-rank straight needs (max-min) === 4 AND exactly 5 distinct
      // values. After this swap-promotion path we're looking for windows
      // where ONE card is out of place — i.e., the OTHER four cards form
      // a 4-in-a-row and the misfit can be swapped for the missing rank.
      //
      // Simplest sufficient check: there exists a 4-card subset whose
      // indices form a consecutive run of length 4 (i.e. min..min+3) and
      // the missing slot is some other rank in (min..min+4).
      for (let skip = 0; skip < 5; skip++) {
        const subset = sorted.filter((_, idx) => idx !== skip);
        const min = subset[0]!;
        const max = subset[subset.length - 1]!;
        if (max - min !== 3) continue;
        // The complete straight would span [min..min+4] OR [min-1..max].
        // We pick the variant that places the missing rank inside the deck's
        // valid 0..12 range; if both are valid, prefer extending high.
        const candidatesRange: number[] = [];
        if (max + 1 < RANKS.length) candidatesRange.push(max + 1);
        if (min - 1 >= 0) candidatesRange.push(min - 1);
        if (candidatesRange.length === 0) continue;
        const missingRankIdx = candidatesRange[0]!;
        const missingRank = RANKS[missingRankIdx]!;

        // The odd-position is the one we filtered out. Find its absolute idx.
        const oddRankAbsIdx = idxs[skip]!; void oddRankAbsIdx;
        const oddIdx = i + skip;
        candidates.push({ windowStart: i, oddIdx, missingRank });
        break;
      }
    }
    if (candidates.length === 0) return;
    const pick = candidates[Math.floor(Math.random() * candidates.length)]!;

    // Find a partner of the missing rank OUTSIDE the chosen window.
    const partners: number[] = [];
    for (let k = 0; k < a.length; k++) {
      if (k >= pick.windowStart && k < pick.windowStart + 5) continue;
      if (a[k]!.rank === pick.missingRank) partners.push(k);
    }
    if (partners.length === 0) return;
    const partnerIdx = partners[Math.floor(Math.random() * partners.length)]!;
    [a[pick.oddIdx], a[partnerIdx]] = [a[partnerIdx]!, a[pick.oddIdx]!];
  }

  /** Lead with all four cards of a specific rank (e.g. Aces) in the first four slots. */
  shuffleWithFourOfRankLead(rank: Rank): void {
    const lead = this.cards.filter((c) => c.rank === rank);
    const rest = this.cards.filter((c) => c.rank !== rank);
    if (lead.length !== 4) {
      this.shuffle();
      return;
    }
    const shuffleInPlace = (arr: Card[]) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j]!, arr[i]!];
      }
    };
    shuffleInPlace(lead);
    shuffleInPlace(rest);
    this.cards = lead.concat(rest);
  }

  /** Stable identifier for uniqueness checks (e.g., by-hash dedup). */
  toString(): string {
    return this.cards.map((c) => c.toString()).join(',');
  }

  serialize(): { suit: Suit; rank: Rank }[] {
    return this.cards.map((c) => c.toJSON());
  }

  static deserialize(data: { suit: Suit; rank: Rank }[]): Deck {
    const d = new Deck();
    d.cards = data.map(Card.fromJSON);
    return d;
  }
}
