/**
 * handBreakdown — splits each hand type's collection into "sets" the
 * Hands tab can show as lit-up slots:
 *
 *   Royal Flush      one slot per suit (4)
 *   Straight Flush   suit × top card, 5 to K (4 × 9 = 36)
 *   Flush            by suit (4)
 *   Straight         by top card, 5 to A (10)
 *   Quads / Full House / Trips / One Pair   by the rank that makes it (13)
 *   Two Pair         by the higher pair, 3 to A (12)
 *
 * Counting decodes every found hand once, so big collections are counted
 * a slice per frame (`countSome`) and cached per Set. Sets only grow, and
 * a Set iterator that hasn't run off the end also yields entries added
 * later, so each cache keeps one iterator and never calls next() past the
 * hands it knows are there: new finds cost one decode each, not a rescan.
 */
import type { HandType } from '../core/types';
import { decodeHandIndex, HAND_TOTALS } from '../game/handCollection';

export interface SetSpec {
  /** 'grid' = rows × cols of single hands (Straight Flush). */
  layout: 'strip' | 'grid';
  labels: string[];
  totals: number[];
  /** Grid only: row labels (suits). */
  rows?: string[];
  key: (cards: number[]) => number;
}

const SUIT_SYM = ['♠', '♥', '♦', '♣'];
/** Rank labels by value 2..14. */
const RANK_LABEL = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

/** Card index → rank value 2..14 (ace high). Deck order is A,2..K per suit. */
const val = (c: number): number => { const r = c % 13; return r === 0 ? 14 : r + 1; };
const suit = (c: number): number => Math.floor(c / 13);

function rankCounts(cards: number[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const c of cards) m.set(val(c), (m.get(val(c)) ?? 0) + 1);
  return m;
}
function rankWithCount(cards: number[], n: number, pick: 'max' | 'any' = 'any'): number {
  let best = -1;
  for (const [v, k] of rankCounts(cards)) if (k === n && (pick === 'any' ? best < 0 : v > best)) best = v;
  return best;
}
/** Top card of a straight (the wheel A-2-3-4-5 counts as 5-high). */
function straightHigh(cards: number[]): number {
  const vs = cards.map(val).sort((a, b) => a - b);
  if (vs[4] === 14 && vs[0] === 2 && vs[3] === 5) return 5;
  return vs[4]!;
}

const byRank13 = (each: number, n: number): SetSpec => ({
  layout: 'strip', labels: RANK_LABEL, totals: RANK_LABEL.map(() => each),
  key: (c) => rankWithCount(c, n) - 2,
});

export const SET_SPECS: Partial<Record<HandType, SetSpec>> = {
  'Royal Flush': { layout: 'strip', labels: SUIT_SYM, totals: [1, 1, 1, 1], key: (c) => suit(c[0]!) },
  'Straight Flush': {
    layout: 'grid', rows: SUIT_SYM, labels: ['5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'],
    totals: Array(36).fill(1),
    key: (c) => suit(c[0]!) * 9 + (straightHigh(c) - 5),
  },
  'Four of a Kind': byRank13(48, 4),
  'Full House': byRank13(288, 3),
  'Flush': { layout: 'strip', labels: SUIT_SYM, totals: [1277, 1277, 1277, 1277], key: (c) => suit(c[0]!) },
  'Straight': {
    layout: 'strip', labels: ['5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'],
    totals: Array(10).fill(1020), key: (c) => straightHigh(c) - 5,
  },
  'Three of a Kind': byRank13(4224, 3),
  'Two Pair': {
    layout: 'strip', labels: RANK_LABEL.slice(1),
    // Higher pair v pairs with any of the (v - 2) lower ranks: 36 suit combos × 44 kickers.
    totals: RANK_LABEL.slice(1).map((_, i) => (i + 1) * 1584),
    key: (c) => rankWithCount(c, 2, 'max') - 3,
  },
  'One Pair': byRank13(84480, 2),
};

// Sanity: slot totals add up to the hand type's total.
for (const [t, s] of Object.entries(SET_SPECS)) {
  const sum = s!.totals.reduce((a, b) => a + b, 0);
  if (sum !== HAND_TOTALS[t as HandType]) console.warn(`handBreakdown: ${t} slots sum ${sum}`);
}

interface Cache { counts: number[]; done: number; it: Iterator<number> | null }
const caches = new WeakMap<Set<number>, Cache>();

/** Counts per slot for this set; `ready` is false while still counting. */
export function breakdown(type: HandType, set: Set<number>): { counts: number[]; ready: boolean } {
  const spec = SET_SPECS[type];
  if (!spec) return { counts: [], ready: true };
  let c = caches.get(set);
  if (!c) { c = { counts: spec.totals.map(() => 0), done: 0, it: null }; caches.set(set, c); }
  return { counts: c.counts, ready: c.done >= set.size };
}

/** Count up to `budget` more hands across the given sets. Returns hands left to count. */
export function countSome(sets: [HandType, Set<number>][], budget: number): number {
  let left = 0;
  for (const [type, set] of sets) {
    const spec = SET_SPECS[type];
    if (!spec) continue;
    breakdown(type, set);
    const c = caches.get(set)!;
    if (c.done >= set.size) continue;
    if (!c.it) {
      // Only on first use (or if an iterator ever ran dry): skip what's counted.
      c.it = set.values();
      for (let i = 0; i < c.done; i++) c.it.next();
    }
    while (budget > 0 && c.done < set.size) {
      const r = c.it.next();
      if (r.done) { c.it = null; break; }
      const k = spec.key(decodeHandIndex(r.value));
      if (k >= 0 && k < c.counts.length) c.counts[k]!++;
      c.done++;
      budget--;
    }
    left += set.size - c.done;
  }
  return left;
}

/** Which slot a hand index falls in (for flashing a newly found slot). */
export function slotOf(type: HandType, index: number): number {
  const spec = SET_SPECS[type];
  return spec ? spec.key(decodeHandIndex(index)) : -1;
}
