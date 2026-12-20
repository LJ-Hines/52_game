/**
 * Unique-shuffle tracking — the headline pillar.
 *
 * Strategy:
 *   1. Encode each line's deck order as a compact 52-byte string.
 *   2. Compute a fast 64-bit-ish hash for in-memory dedupe.
 *   3. Track cumulative `uniqueCount` (incremented when we see a new hash).
 *   4. Maintain a bounded session-side hash set (LRU window) to dedupe; the
 *      odds of a real-RNG collision in 52! are astronomical, so this is
 *      effectively a no-op in practice but defensive against bad RNGs and
 *      same-frame double-fires.
 *   5. Archive "interesting" shuffles (high score / big hand / first-seen)
 *      with a bounded cap so save sizes stay sane.
 */
import type { Card } from '../core/Card';
import type { Suit, Rank, HandType } from '../core/types';
import { RANKS, SUITS } from '../core/types';

/** Compact identifier for a single card 0..51. */
const SUIT_INDEX: Record<Suit, number> = { Spades: 0, Hearts: 1, Diamonds: 2, Clubs: 3 };
const RANK_INDEX: Record<string, number> = Object.fromEntries(RANKS.map((r, i) => [r, i]));

export function cardIndex(card: { suit: Suit; rank: Rank }): number {
  return SUIT_INDEX[card.suit] * 13 + (RANK_INDEX[card.rank] ?? 0);
}

/** 52-char base-52 encoding. Round-trips perfectly. */
export function encodeDeck(cards: ReadonlyArray<{ suit: Suit; rank: Rank }>): string {
  let out = '';
  for (const c of cards) {
    const i = cardIndex(c);
    // 0..51 → ascii char in two ranges: A-Z (0-25), a-z (26-51)
    out += i < 26
      ? String.fromCharCode(65 + i)
      : String.fromCharCode(97 + (i - 26));
  }
  return out;
}

/** Inverse of encodeDeck. Returns plain card descriptors. */
export function decodeDeck(encoded: string): { suit: Suit; rank: Rank }[] {
  const out: { suit: Suit; rank: Rank }[] = [];
  for (let i = 0; i < encoded.length; i++) {
    const ch = encoded.charCodeAt(i);
    let idx: number;
    if (ch >= 65 && ch <= 90) idx = ch - 65;
    else if (ch >= 97 && ch <= 122) idx = ch - 97 + 26;
    else continue;
    const suit = SUITS[Math.floor(idx / 13)]!;
    const rank = RANKS[idx % 13]!;
    out.push({ suit, rank });
  }
  return out;
}

/**
 * cyrb53 — fast non-cryptographic 53-bit string hash.
 * Returns 14 hex chars. Plenty for billions of shuffles before a collision.
 */
export function cyrb53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  // 53 bits packed into 14 hex chars
  const a = (h2 >>> 0).toString(16).padStart(8, '0');
  const b = ((2097151 & h1) >>> 0).toString(16).padStart(6, '0');
  return a + b;
}

export function hashDeck(cards: ReadonlyArray<{ suit: Suit; rank: Rank }>): string {
  return cyrb53(encodeDeck(cards));
}

/** What we keep in the archive — only the "trophy" details. */
export interface ShuffleRecord {
  /** Hash of the deck order — also the dedupe key. */
  hash: string;
  /** Encoded 52-char deck order; round-trippable to display the fan later. */
  encoded: string;
  /** Best hand in this shuffle. */
  bestHand: HandType;
  /** Total $ scored on the line for this shuffle. */
  score: number;
  /** Which line produced it (so the player can recognize Line 1 vs Line 4). */
  lineId: number;
  /** Unix ms when first seen. */
  ts: number;
  /** True if the player explicitly bookmarked it. Bookmarked records are
   *  pinned at the top and never auto-evicted. */
  bookmarked?: boolean;
  /** Optional moment id ("pocket_aces", etc) — auto-bookmarks. */
  momentId?: string;
}

export interface ShuffleArchive {
  /** Cumulative count of distinct hashes ever observed. */
  uniqueCount: number;
  /** Total shuffles attempted (== state.stats.totalShuffles + something
   *  similar; tracked here in case we want per-line stats later). */
  observed: number;
  /** Bounded list of trophy shuffles. Most-recent first. */
  records: ShuffleRecord[];
  /** Highest single-line score ever recorded. Convenience surface. */
  bestScore: number;
}

export const ARCHIVE_RECORD_CAP = 250;
/** Anything below this multiplier of the rolling median isn't archived
 *  unless it's a moment / first-seen. Tunable. */
export const ARCHIVE_MIN_RATIO = 1.6;
/** First N shuffles are always archived for new-player smile factor. */
export const ARCHIVE_FREEBIE_COUNT = 12;

export function emptyArchive(): ShuffleArchive {
  return { uniqueCount: 0, observed: 0, records: [], bestScore: 0 };
}

/**
 * In-memory dedupe set, bounded by an LRU policy. Persisted as a list of the
 * most recent N hashes only; collisions outside that window are statistically
 * impossible with 52! permutation space, so this is purely a defensive cap.
 */
export class HashLRU {
  private map = new Map<string, number>();
  constructor(private readonly cap = 5000) {}

  /** Returns true if hash is brand-new in the window. */
  add(hash: string): boolean {
    const had = this.map.has(hash);
    if (had) {
      // refresh recency
      this.map.delete(hash);
      this.map.set(hash, Date.now());
      return false;
    }
    this.map.set(hash, Date.now());
    if (this.map.size > this.cap) {
      const firstKey = this.map.keys().next().value;
      if (firstKey !== undefined) this.map.delete(firstKey);
    }
    return true;
  }

  has(hash: string): boolean {
    return this.map.has(hash);
  }

  size(): number {
    return this.map.size;
  }

  serialize(): string[] {
    return [...this.map.keys()];
  }

  static fromSerialized(arr: ReadonlyArray<string> | undefined, cap = 5000): HashLRU {
    const lru = new HashLRU(cap);
    if (!arr) return lru;
    for (const h of arr) lru.map.set(h, 0);
    return lru;
  }
}

export interface RecordIngestInput {
  cards: ReadonlyArray<Card>;
  lineId: number;
  score: number;
  bestHand: HandType;
  /** True if this hash is the player's first time seeing it. */
  firstSeen: boolean;
  /** Median of recent line scores — used to filter "uninteresting" entries. */
  rollingMedian: number;
  /** Optional moment id forcing archival + bookmark. */
  momentId?: string;
  /** Bookmark the record if it gets archived (Royal Court set bonus). */
  bookmark?: boolean;
  /** Optional extra cap on top of ARCHIVE_RECORD_CAP from chip-shop purchases. */
  capBonus?: number;
}

/** Decide whether to archive a shuffle and, if so, prepend it. */
export function ingestRecord(
  archive: ShuffleArchive,
  input: RecordIngestInput,
): { archived: boolean; record: ShuffleRecord | null } {
  archive.observed++;
  if (input.firstSeen) archive.uniqueCount++;
  if (input.score > archive.bestScore) archive.bestScore = input.score;

  // Archive policy:
  //  - first ~12 shuffles always
  //  - explicit moments always
  //  - score significantly above median
  //  - top-tier hand
  const significantHand =
    input.bestHand === 'Royal Flush' ||
    input.bestHand === 'Straight Flush' ||
    input.bestHand === 'Four of a Kind';
  const interesting =
    !!input.momentId ||
    significantHand ||
    archive.observed <= ARCHIVE_FREEBIE_COUNT ||
    input.score >= input.rollingMedian * ARCHIVE_MIN_RATIO;

  if (!interesting) return { archived: false, record: null };

  const encoded = encodeDeck(input.cards.map((c) => ({ suit: c.suit, rank: c.rank })));
  const hash = cyrb53(encoded);
  const rec: ShuffleRecord = {
    hash,
    encoded,
    bestHand: input.bestHand,
    score: input.score,
    lineId: input.lineId,
    ts: Date.now(),
    ...(input.momentId ? { momentId: input.momentId, bookmarked: true } : {}),
    ...(input.bookmark ? { bookmarked: true } : {}),
  };
  archive.records.unshift(rec);
  trimArchive(archive, input.capBonus ?? 0);
  return { archived: true, record: rec };
}

/** Cap the archive size, preserving bookmarked entries.
 *  `capBonus` lets chip-shop purchases raise the cap above the baseline. */
export function trimArchive(archive: ShuffleArchive, capBonus = 0): void {
  const cap = ARCHIVE_RECORD_CAP + Math.max(0, capBonus);
  if (archive.records.length <= cap) return;
  const bookmarked = archive.records.filter((r) => r.bookmarked);
  const rest = archive.records.filter((r) => !r.bookmarked);
  while (bookmarked.length + rest.length > cap && rest.length > 0) {
    rest.pop();
  }
  archive.records = [...bookmarked, ...rest];
}

export function toggleBookmark(archive: ShuffleArchive, hash: string): boolean {
  const rec = archive.records.find((r) => r.hash === hash);
  if (!rec) return false;
  rec.bookmarked = !rec.bookmarked;
  return rec.bookmarked === true;
}
