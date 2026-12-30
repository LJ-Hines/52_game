/**
 * Hand Collection — pokédex of every distinct 5-card poker hand.
 *
 * Total hands: C(52,5) = 2,598,960. We track per-type discovery using a
 * global "colex rank" (combinatorial number system), which assigns each
 * unordered 5-card hand a unique integer in [0, 2,598,960). Decodable
 * back to the 5 cards for display.
 *
 *   Royal Flush       4
 *   Straight Flush    36
 *   Four of a Kind    624
 *   Full House        3,744
 *   Flush             5,108
 *   Straight          10,200
 *   Three of a Kind   54,912
 *   Two Pair          123,552
 *   One Pair          1,098,240
 *   High Card         1,302,540   (not tracked)
 *   ─────────────────────────────
 *   TOTAL             2,598,960
 *
 * Storage shape: Set<number> per hand type at runtime (O(1) membership
 * checks, even at 1.1M One Pairs). Persisted as sorted number[].
 */
import type { Card } from '../core/Card';
import type { HandType, Suit, Rank, DetectedDetails } from '../core/types';
import { RANKS, SUITS } from '../core/types';
import { cardCodes } from '../core/cardCodes';

const SUIT_INDEX: Record<Suit, number> = { Spades: 0, Hearts: 1, Diamonds: 2, Clubs: 3 };
const RANK_INDEX: Record<Rank, number> = Object.fromEntries(
  RANKS.map((r, i) => [r, i]),
) as Record<Rank, number>;

/** Map a card to its 0..51 deck index (suit-major). */
export function cardIndex(card: { suit: Suit; rank: Rank }): number {
  return SUIT_INDEX[card.suit] * 13 + RANK_INDEX[card.rank];
}

/** Inverse of cardIndex. */
export function indexToCard(idx: number): { suit: Suit; rank: Rank } {
  return {
    suit: SUITS[Math.floor(idx / 13)]!,
    rank: RANKS[idx % 13]!,
  };
}

// Precompute binomial coefficients C(n, k) for n=0..52, k=0..5.
const BINOM: number[][] = (() => {
  const t: number[][] = Array.from({ length: 53 }, () => Array(6).fill(0));
  for (let n = 0; n <= 52; n++) {
    t[n]![0] = 1;
    for (let k = 1; k <= 5; k++) {
      t[n]![k] = (n === 0 ? 0 : t[n - 1]![k]!) + (k === 0 || n === 0 ? 0 : t[n - 1]![k - 1]!);
    }
  }
  return t;
})();

/** The same table in one flat array: C(n, k) at n × 6 + k. */
const CHOOSE = Int32Array.from({ length: 53 * 6 }, (_, i) => BINOM[Math.floor(i / 6)]![i % 6]!);

/**
 * Colex rank — unique index in [0, 2,598,960) for any 5-card hand.
 * Implementation: sort card indices ascending, then rank = Σ C(c_k, k+1).
 */
export function handIndex(cards: ReadonlyArray<{ suit: Suit; rank: Rank }>): number {
  if (cards.length !== 5) return -1;
  const sorted = cards.map(cardIndex).sort((a, b) => a - b);
  let rank = 0;
  for (let k = 0; k < 5; k++) {
    rank += BINOM[sorted[k]!]![k + 1]!;
  }
  return rank;
}

/** Same, for the five cards from `at` in a deck of card codes. */
function handIndexAt(codes: Uint8Array, at: number): number {
  let a = codes[at]!, b = codes[at + 1]!, c = codes[at + 2]!, d = codes[at + 3]!, e = codes[at + 4]!, t: number;
  // Sorted, lowest first (nine compare-and-swaps).
  if (a > b) { t = a; a = b; b = t; }
  if (d > e) { t = d; d = e; e = t; }
  if (c > e) { t = c; c = e; e = t; }
  if (c > d) { t = c; c = d; d = t; }
  if (a > d) { t = a; a = d; d = t; }
  if (a > c) { t = a; a = c; c = t; }
  if (b > e) { t = b; b = e; e = t; }
  if (b > d) { t = b; b = d; d = t; }
  if (b > c) { t = b; b = c; c = t; }
  return CHOOSE[a * 6 + 1]! + CHOOSE[b * 6 + 2]! + CHOOSE[c * 6 + 3]! + CHOOSE[d * 6 + 4]! + CHOOSE[e * 6 + 5]!;
}

/** Inverse of handIndex. Returns the 5 card indices (sorted ascending). */
export function decodeHandIndex(idx: number): number[] {
  const cards: number[] = [];
  let remaining = idx;
  for (let k = 5; k >= 1; k--) {
    let n = k - 1;
    while (n + 1 <= 52 && BINOM[n + 1]![k]! <= remaining) n++;
    cards.unshift(n);
    remaining -= BINOM[n]![k]!;
  }
  return cards;
}

/** Decode an index back to suit/rank cards (helper for UI). */
export function decodeHand(idx: number): { suit: Suit; rank: Rank }[] {
  return decodeHandIndex(idx).map(indexToCard);
}

/** Per-type hand counts (standard poker math, exact). */
export const HAND_TOTALS: Readonly<Record<HandType, number>> = Object.freeze({
  'Royal Flush':     4,
  'Straight Flush':  36,
  'Four of a Kind':  624,
  'Full House':      3744,
  'Flush':           5108,
  'Straight':        10200,
  'Three of a Kind': 54912,
  'Two Pair':        123552,
  'One Pair':        1098240,
  'High Card':       1302540,
  'Invalid Hand':    0,
});

/** Hand types we track in the collection (everything except High Card / Invalid). */
export const TRACKED_HANDS: readonly HandType[] = [
  'Royal Flush',
  'Straight Flush',
  'Four of a Kind',
  'Full House',
  'Flush',
  'Straight',
  'Three of a Kind',
  'Two Pair',
  'One Pair',
] as const;

/** The collection lives on GameState. Sets are runtime, arrays are persisted. */
export interface HandCollection {
  /** type → set of discovered hand indices (colex ranks). */
  found: Record<HandType, Set<number>>;
}

export function emptyCollection(): HandCollection {
  const found = {} as Record<HandType, Set<number>>;
  for (const t of TRACKED_HANDS) found[t] = new Set<number>();
  return { found };
}

/**
 * Persisted shape — each hand type stores its discovered indices as a
 * base64-encoded bitmap. This is dramatically smaller than the old
 * `number[]` shape: a fully discovered One Pair set is 137 KB compressed
 * vs ~7 MB as JSON numbers, which is the difference between fitting in
 * localStorage and silently quota-erroring on every save.
 *
 * The old shape (`number[]`) is still accepted on load for back-compat
 * with saves written before v4. New saves always write the bitmap form.
 */
export type HandCollectionSnapshotEntry = string | number[];
export type HandCollectionSnapshot = Partial<Record<HandType, HandCollectionSnapshotEntry>>;

/** Domain sizes by hand type (number of distinct hands possible). */
const HAND_DOMAIN: Readonly<Record<HandType, number>> = HAND_TOTALS;

function bitsToBase64(bits: Uint8Array): string {
  // btoa accepts a binary-safe string; chunk to avoid call-stack overflows
  // on very large arrays (apply has a per-call argument cap around 64K).
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bits.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, bits.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return btoa(s);
}

function base64ToBits(b64: string, expectedBytes: number): Uint8Array {
  const out = new Uint8Array(expectedBytes);
  try {
    const bin = atob(b64);
    const n = Math.min(bin.length, expectedBytes);
    for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
  } catch { /* corrupt entry — return zeros (no discoveries) */ }
  return out;
}

const encoded = new WeakMap<Set<number>, { size: number; str: string }>();
/** Every 5-card hand's colex rank is in [0, ALL_HANDS). */
const ALL_HANDS = 2_598_960;

function decodeGaps(bytes: Uint8Array, into: Set<number>): void {
  let prev = 0, cur = 0, mul = 1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    cur += (b & 0x7f) * mul;
    if (b & 0x80) { mul *= 128; continue; }
    prev += cur;
    if (prev < ALL_HANDS) into.add(prev);
    cur = 0; mul = 1;
  }
}

/**
 * Saved form per hand type. Indices are colex ranks over ALL 2,598,960
 * hands (not 0…count-of-that-type), so each set is written as whichever is
 * smaller:
 *   "g:<base64>"  varint gaps between sorted indices (sparse sets)
 *   "t:<base64>"  a bitmap over just this type's hands, in index order
 *                 (dense sets: One Pair ~137 KB, everything else far less)
 *   "b:<base64>"  a bitmap over all 2,598,960 hands (older saves, ~325 KB
 *                 per type; still loads)
 * (Old saves used an unprefixed bitmap sized to the type's hand count,
 * which silently dropped every index past that count — most of them.
 * Those still load; whatever survived is kept.)
 */
export function serializeCollection(c: HandCollection): HandCollectionSnapshot {
  const out: HandCollectionSnapshot = {};
  for (const t of TRACKED_HANDS) {
    const set = c.found[t];
    if (!set || set.size === 0) continue;
    // Sets only ever grow, so an unchanged size means an unchanged set:
    // reuse the last encoding (saves run every few seconds).
    const hit = encoded.get(set);
    if (hit && hit.size === set.size) { out[t] = hit.str; continue; }
    // Read from the running bitmap (kept in step by ingestHands), so a save
    // never sorts the set — that sort took 100-400 ms once the common
    // hands reached hundreds of thousands at 10+ tables.
    const bits = bitmapOf(set);
    const typeBytes = Math.ceil(HAND_TOTALS[t] / 8);
    // Each gap takes at least a byte, so gaps only win on sparse sets.
    const gaps = set.size < typeBytes ? gapsFromBits(bits, set.size) : null;
    if (gaps && gaps.length <= typeBytes) out[t] = 'g:' + bitsToBase64(gaps);
    else {
      const list = handsOfType(t);
      const tb = new Uint8Array(typeBytes);
      for (let i = 0; i < list.length; i++) {
        const idx = list[i]!;
        if (bits[idx >>> 3]! & (1 << (idx & 7))) tb[i >>> 3]! |= 1 << (i & 7);
      }
      out[t] = 't:' + bitsToBase64(tb);
    }
    encoded.set(set, { size: set.size, str: out[t] as string });
  }
  return out;
}

const BIT_BYTES = Math.ceil(ALL_HANDS / 8);
/** A bitmap mirror of each set (built on first save, then updated as hands are found). */
const bitmaps = new WeakMap<Set<number>, Uint8Array>();
function bitmapOf(set: Set<number>): Uint8Array {
  let b = bitmaps.get(set);
  if (!b) {
    b = new Uint8Array(BIT_BYTES);
    for (const i of set) if (i >= 0 && i < ALL_HANDS) b[i >>> 3]! |= 1 << (i & 7);
    bitmaps.set(set, b);
  }
  return b;
}
/** Varint gaps between set bits, in order — decoded by decodeGaps. */
function gapsFromBits(bits: Uint8Array, count: number): Uint8Array {
  const out = new Uint8Array(count * 4 + 8);
  let n = 0, prev = 0;
  for (let byte = 0; byte < bits.length; byte++) {
    const v = bits[byte]!;
    if (!v) continue;
    for (let k = 0; k < 8; k++) {
      if (!(v & (1 << k))) continue;
      const idx = byte * 8 + k;
      let d = idx - prev;
      prev = idx;
      while (d >= 0x80) { out[n++] = (d & 0x7f) | 0x80; d = Math.floor(d / 128); }
      out[n++] = d;
    }
  }
  return out.subarray(0, n);
}

function base64ToBytes(b64: string): Uint8Array {
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return new Uint8Array(0); }
}

export function loadCollection(snap: HandCollectionSnapshot | undefined): HandCollection {
  const c = emptyCollection();
  if (!snap) return c;
  for (const t of TRACKED_HANDS) {
    const entry = snap[t];
    if (!entry) continue;
    const target = c.found[t];

    if (Array.isArray(entry)) {
      // Legacy number[] format — accept as-is.
      for (const n of entry) {
        if (typeof n === 'number' && Number.isFinite(n)) target.add(n);
      }
    } else if (typeof entry === 'string') {
      if (entry.startsWith('g:')) {
        decodeGaps(base64ToBytes(entry.slice(2)), target);
      } else if (entry.startsWith('t:')) {
        const list = handsOfType(t);
        const bits = base64ToBits(entry.slice(2), Math.ceil(list.length / 8));
        for (let byte = 0; byte < bits.length; byte++) {
          const v = bits[byte]!;
          if (!v) continue;
          for (let k = 0; k < 8; k++) {
            const i = byte * 8 + k;
            if (v & (1 << k) && i < list.length) target.add(list[i]!);
          }
        }
      } else if (entry.startsWith('b:')) {
        const bits = base64ToBits(entry.slice(2), Math.ceil(ALL_HANDS / 8));
        for (let byte = 0; byte < bits.length; byte++) {
          const v = bits[byte]!;
          if (!v) continue;
          for (let k = 0; k < 8; k++) if (v & (1 << k)) target.add(byte * 8 + k);
        }
      } else {
        // Old (lossy) bitmap sized to the type's hand count.
        const domain = HAND_DOMAIN[t];
        const byteLen = Math.ceil(domain / 8);
        const bits = base64ToBits(entry, byteLen);
        for (let i = 0; i < domain; i++) {
          if ((bits[i >>> 3]! & (1 << (i & 7))) !== 0) target.add(i);
        }
      }
    }
  }
  return c;
}

/**
 * Ingest **every** 5-card poker hand found across the entire shuffle —
 * not just the ones that scored cash.
 *
 * The detector tracks all 48 possible 5-card windows in `DetectedDetails`,
 * regardless of overlap or the `handsPerLineLimit` cap. The Hands Collection
 * is a discovery pokédex, so it should count every poker hand that *exists*
 * in the dealt order, not only the one(s) the engine chose to pay out.
 *
 * Example: a 52-card shuffle that contains 5 overlapping One-Pair windows
 * will only score *one* (highest non-overlapping), but all 5 should be
 * registered as discoveries here.
 */
export function ingestHands(
  collection: HandCollection,
  detected: DetectedDetails,
  cards: ReadonlyArray<Card>,
  /** Hands to report even if they're in the book already (the WANTED board). */
  watch: ReadonlySet<number> | null = null,
): { newKeys: { type: HandType; index: number }[]; watched: { type: HandType; index: number }[] } {
  const out: { type: HandType; index: number }[] = [];
  const watched: { type: HandType; index: number }[] = [];

  const codes = cardCodes(cards);
  const addAt = (type: HandType, start: number): void => {
    if (start < 0 || start + 5 > cards.length) return;
    const set = collection.found[type];
    if (!set) return;
    const idx = handIndexAt(codes, start);
    if (watch?.has(idx)) watched.push({ type, index: idx });
    // Ask the bitmap, not the set: looking things up in a set of hundreds of
    // thousands of hands is slow, and nearly every hand is already in it.
    const b = bitmapOf(set);
    const bit = 1 << (idx & 7);
    if (b[idx >>> 3]! & bit) return;
    b[idx >>> 3]! |= bit;
    set.add(idx);
    out.push({ type, index: idx });
  };

  for (const i of detected.royalFlushes)    addAt('Royal Flush',     i);
  for (const i of detected.straightFlushes) addAt('Straight Flush',  i);
  for (const i of detected.fourOfAKinds)    addAt('Four of a Kind',  i);
  for (const i of detected.fullHouses)      addAt('Full House',      i);
  for (const i of detected.straights)       addAt('Straight',        i);
  for (const i of detected.threeOfAKinds)   addAt('Three of a Kind', i);
  for (const i of detected.twoPairs)        addAt('Two Pair',        i);
  for (const i of detected.onePairs)        addAt('One Pair',        i);
  // Flushes are tracked per-suit in `detected`, but as a single 'Flush' here.
  for (const suit of (['Spades', 'Hearts', 'Diamonds', 'Clubs'] as Suit[])) {
    for (const i of detected.flushesBySuit[suit]) addAt('Flush', i);
  }

  return { newKeys: out, watched };
}

/**
 * Every hand of one type, as colex indices in ascending order. Built on
 * first use by classifying all 2,598,960 hands once (~100 ms), then cached.
 * The classifier below is an integer version of HandDetector.classify
 * (same rules, checked against it over every hand).
 */
const TYPE_CODES: readonly HandType[] = [
  'High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight',
  'Flush', 'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush',
];
let typeCodes: Uint8Array | null = null;
let suitMasks: Uint8Array | null = null;
const typeLists = new Map<HandType, Int32Array>();

/** Type code (index into TYPE_CODES) of every hand, by colex index. */
export function allHandTypeCodes(): Uint8Array {
  if (typeCodes) return typeCodes;
  const out = new Uint8Array(ALL_HANDS);
  const masks = new Uint8Array(ALL_HANDS);
  // Card i: suit = floor(i / 13), rank = i % 13 (RANKS order, A = 0).
  const cnt = new Uint8Array(13);
  let idx = 0;
  for (let e = 4; e < 52; e++) {
    const re = e % 13, se = (e / 13) | 0;
    for (let d = 3; d < e; d++) {
      const rd = d % 13, sd = (d / 13) | 0;
      for (let c = 2; c < d; c++) {
        const rc = c % 13, sc = (c / 13) | 0;
        for (let b = 1; b < c; b++) {
          const rb = b % 13, sb = (b / 13) | 0;
          for (let a = 0; a < b; a++, idx++) {
            const ra = a % 13;
            masks[idx] = (1 << se) | (1 << sd) | (1 << sc) | (1 << sb) | (1 << ((a / 13) | 0));
            const flush = se === sd && sd === sc && sc === sb && sb === ((a / 13) | 0);
            cnt[ra]++; cnt[rb]++; cnt[rc]++; cnt[rd]++; cnt[re]++;
            let top = 0, second = 0, distinct = 0;
            for (const r of [ra, rb, rc, rd, re]) {
              const n = cnt[r]!;
              if (!n) continue;
              cnt[r] = 0; distinct++;
              if (n > top) { second = top; top = n; } else if (n > second) second = n;
            }
            let straight = false, aceHigh = false;
            if (distinct === 5) {
              const lo = Math.min(ra, rb, rc, rd, re), hi = Math.max(ra, rb, rc, rd, re);
              if (hi - lo === 4) straight = true;
              else if (lo === 0 && hi === 12
                && (ra >= 9 ? 1 : 0) + (rb >= 9 ? 1 : 0) + (rc >= 9 ? 1 : 0) + (rd >= 9 ? 1 : 0) + (re >= 9 ? 1 : 0) === 4) {
                straight = true; aceHigh = true;
              }
            }
            out[idx] = flush && aceHigh ? 9
              : flush && straight ? 8
              : top === 4 ? 7
              : top === 3 && second === 2 ? 6
              : flush ? 5
              : straight ? 4
              : top === 3 ? 3
              : top === 2 && second === 2 ? 2
              : top === 2 ? 1 : 0;
          }
        }
      }
    }
  }
  typeCodes = out;
  suitMasks = masks;
  return out;
}

/** Bit s set when the hand holds a card of suit s (SUITS order), by colex index. */
export function allHandSuitMasks(): Uint8Array {
  if (!suitMasks) allHandTypeCodes();
  return suitMasks!;
}

export function handsOfType(type: HandType): Int32Array {
  const hit = typeLists.get(type);
  if (hit) return hit;
  const code = TYPE_CODES.indexOf(type);
  const codes = allHandTypeCodes();
  const list = new Int32Array(HAND_TOTALS[type]);
  let n = 0;
  if (code >= 0) for (let i = 0; i < codes.length; i++) if (codes[i] === code) list[n++] = i;
  const res = n === list.length ? list : list.slice(0, n);
  typeLists.set(type, res);
  return res;
}

function addIndex(set: Set<number>, idx: number): void {
  set.add(idx);
  const b = bitmaps.get(set);
  if (b) b[idx >>> 3]! |= 1 << (idx & 7);
}
/**
 * Put `draws` random fives in the book (unseenHands.ts). Stops when the book is
 * full and returns the draws left; `last` false leaves the last hand out.
 */
export function findAtRandom(c: HandCollection, draws: number, last: boolean): number {
  const codes = allHandTypeCodes();
  const { discovered, total } = collectionTotals(c);
  let missing = total - discovered;
  for (let i = 0; i < draws; i++) {
    if (missing <= (last ? 0 : 1)) return last ? draws - i : 0;
    const idx = Math.floor(Math.random() * ALL_HANDS);
    const code = codes[idx]!;
    if (!code) continue; // High Card isn't in the book
    const set = c.found[TYPE_CODES[code]!];
    if (set.has(idx)) continue;
    addIndex(set, idx);
    missing--;
  }
  return 0;
}
/** The same for any number of draws, in one pass over the hands still missing:
 *  each turns up with the chance that many draws give it. */
export function skimHands(c: HandCollection, draws: number, last: boolean): number {
  const { discovered, total } = collectionTotals(c);
  const missing = total - discovered;
  if (missing <= 0) return draws;
  // When the last of them turns up: the slowest of `missing` equal waits.
  const full = -ALL_HANDS * Math.log(-Math.expm1(Math.log(Math.random()) / missing));
  const done = last && full <= draws;
  const chance = done ? 1 : -Math.expm1(-draws / ALL_HANDS);
  let left = missing;
  for (const t of TRACKED_HANDS) {
    const set = c.found[t];
    if (set.size >= HAND_TOTALS[t]) continue;
    const list = handsOfType(t);
    for (let i = 0; i < list.length; i++) {
      const idx = list[i]!;
      if (set.has(idx) || Math.random() >= chance) continue;
      if (!done && left === 1) return 0;
      addIndex(set, idx);
      left--;
    }
  }
  return done ? Math.floor(draws - full) : 0;
}

/** Aggregate counts across all tracked types. */
export function collectionTotals(c: HandCollection): { discovered: number; total: number } {
  let discovered = 0;
  let total = 0;
  for (const t of TRACKED_HANDS) {
    discovered += c.found[t]?.size ?? 0;
    total += HAND_TOTALS[t];
  }
  return { discovered, total };
}

/** Every hand in the collection has been found. */
export function collectionComplete(c: HandCollection): boolean {
  const { discovered, total } = collectionTotals(c);
  return discovered >= total;
}

/** Test helper — verify a known hand's index round-trips. */
export function _smokeTest(): boolean {
  // Spades A-K-Q-J-10 should be the highest 5 indices: 12, 11, 10, 9, 0
  const royal = [
    { suit: 'Spades' as Suit, rank: 'A' as Rank },
    { suit: 'Spades' as Suit, rank: 'K' as Rank },
    { suit: 'Spades' as Suit, rank: 'Q' as Rank },
    { suit: 'Spades' as Suit, rank: 'J' as Rank },
    { suit: 'Spades' as Suit, rank: '10' as Rank },
  ];
  const idx = handIndex(royal);
  const decoded = decodeHand(idx).sort((a, b) => cardIndex(a) - cardIndex(b));
  const original = royal.slice().sort((a, b) => cardIndex(a) - cardIndex(b));
  return decoded.every((c, i) => c.suit === original[i]!.suit && c.rank === original[i]!.rank);
}
