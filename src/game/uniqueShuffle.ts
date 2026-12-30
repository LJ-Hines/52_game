/**
 * Unique-shuffle tracking — the headline pillar.
 *
 * Strategy:
 *   1. Encode each line's deck order as a compact 52-byte string.
 *   2. Compute a fast 64-bit-ish hash for in-memory dedupe.
 *   3. Track cumulative `uniqueCount` (see UNIQUE_CURVE: past a million
 *      shuffles, a growing share of new ones counts as repeats).
 *   4. Maintain a bounded session-side hash set (LRU window) to dedupe; the
 *      odds of a real-RNG collision in 52! are astronomical, so this is
 *      effectively a no-op in practice but defensive against bad RNGs and
 *      same-frame double-fires.
 *   5. Archive "interesting" shuffles (a Straight or better that scored high)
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
  return cyrbEnd(h1, h2);
}

function cyrbEnd(h1: number, h2: number): string {
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  // 53 bits packed into 14 hex chars
  const a = (h2 >>> 0).toString(16).padStart(8, '0');
  const b = ((2097151 & h1) >>> 0).toString(16).padStart(6, '0');
  return a + b;
}

/** cyrb53(encodeDeck(cards)), without building the string first. */
export function hashDeck(cards: ReadonlyArray<{ suit: Suit; rank: Rank }>): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (const card of cards) {
    const i = cardIndex(card);
    const ch = i < 26 ? 65 + i : 71 + i;
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return cyrbEnd(h1, h2);
}

/**
 * How many of a player's shuffles count as unique. In truth all of them would
 * (a deck has about 8 × 10^67 orders), and checking against everyone's isn't
 * possible, so repeats are made up: a count where some shuffles have been
 * seen before is more believable than one that never misses.
 *
 * Every shuffle counts up to `from`. After that the share that does shrinks
 * with the logarithm of the total: 82% of 10M, 67% of 100M, 57% of 1B.
 */
export const UNIQUE_CURVE = { from: 1_000_000, perTenfold: 0.25 } as const;

/** Uniques in a player's first `shuffles` shuffles. Always rises. */
export function uniquesIn(shuffles: number): number {
  const { from, perTenfold } = UNIQUE_CURVE;
  if (shuffles <= from) return shuffles;
  return Math.floor(from + (shuffles - from) / (1 + perTenfold * Math.log10(shuffles / from)));
}

/** Count `n` more shuffles; returns how many were unique. Uniques are only
 *  ever added, so a total from before the curve is kept in full. */
export function addShuffles(archive: ShuffleArchive, n: number): number {
  const before = archive.observed;
  archive.observed += n;
  const unique = uniquesIn(archive.observed) - uniquesIn(before);
  archive.uniqueCount += unique;
  return unique;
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
  /** Optional moment id ("pocket_aces", etc). Each moment has reserved
   *  slots in the archive (see trimArchive). */
  momentId?: string;
}

export interface ShuffleArchive {
  /** Unique shuffles, all time (see UNIQUE_CURVE). Never goes down. */
  uniqueCount: number;
  /** Every shuffle counted here, all time: where the player is on the curve. */
  observed: number;
  /** Bounded list of trophy shuffles. Most-recent first. */
  records: ShuffleRecord[];
  /** Highest single-line score ever recorded. Convenience surface. */
  bestScore: number;
  /** The highest-scoring single line ever, whatever hand it held. */
  bestLine?: ShuffleRecord;
  /** Hands the player has switched on in the Archive (default ARCHIVE_DEFAULT_HANDS). */
  shownHands?: HandType[];
  /** True once bookmarks are the player's own only (see repairArchive). */
  playerBookmarks?: boolean;
}

/** Hands the Archive saves, rarest first. Three of a Kind and below are
 *  never saved (only `bestLine` can hold one). */
export const ARCHIVE_HANDS = [
  'Royal Flush', 'Straight Flush', 'Four of a Kind', 'Full House', 'Flush', 'Straight',
] as const satisfies readonly HandType[];
/** Shown until the player switches others on. */
export const ARCHIVE_DEFAULT_HANDS: readonly HandType[] = ['Royal Flush', 'Straight Flush'];

const isArchiveHand = (t: HandType): boolean => (ARCHIVE_HANDS as readonly HandType[]).includes(t);
const isDefaultHand = (t: HandType): boolean => ARCHIVE_DEFAULT_HANDS.includes(t);

export function shownHands(archive: ShuffleArchive): readonly HandType[] {
  return archive.shownHands ?? ARCHIVE_DEFAULT_HANDS;
}

export function toggleShownHand(archive: ShuffleArchive, hand: HandType): void {
  const on = shownHands(archive);
  archive.shownHands = ARCHIVE_HANDS.filter((t) => (t === hand) !== on.includes(t));
}

export const ARCHIVE_RECORD_CAP = 250;
/** Trim only once this far over the cap: late-game tables archive hundreds
 *  of shuffles a second, and trimming on each one would be wasted work. */
const ARCHIVE_TRIM_SLACK = 50;
/** Records reserved per moment and per opt-in hand: the newest few and the
 *  best-scoring few. */
export const MOMENT_KEEP_NEWEST = 12;
export const MOMENT_KEEP_BEST = 8;
/** More starred Royal Flushes than this in an old save were starred by Royal Court. */
const AUTO_ROYAL_STARS = 50;
/** Full Houses, Flushes and Straights below this multiplier of the rolling
 *  median aren't archived unless they're a moment. Tunable. */
export const ARCHIVE_MIN_RATIO = 1.6;

export function emptyArchive(): ShuffleArchive {
  return { uniqueCount: 0, observed: 0, records: [], bestScore: 0, playerBookmarks: true };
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
  rollingMedian: () => number;
  /** Optional moment id forcing archival. */
  momentId?: string;
  /** Reserve slots for Royal Flushes (Royal Court set bonus). */
  keepRoyals?: boolean;
  /** Optional extra cap on top of ARCHIVE_RECORD_CAP from chip-shop purchases. */
  capBonus?: number;
}

/** Decide whether to archive a shuffle and, if so, prepend it. Also keeps
 *  the best line ever, whatever hand it held. */
export function ingestRecord(
  archive: ShuffleArchive,
  input: RecordIngestInput,
): { archived: boolean; record: ShuffleRecord | null } {
  if (input.firstSeen) addShuffles(archive, 1);
  else archive.observed++;
  if (input.score > archive.bestScore) archive.bestScore = input.score;

  const isBestLine = input.score > (archive.bestLine?.score ?? 0);

  // Archive policy: a Straight or better, and one of
  //  - an explicit moment
  //  - score significantly above median
  //  - top-tier hand
  const significantHand =
    input.bestHand === 'Royal Flush' ||
    input.bestHand === 'Straight Flush' ||
    input.bestHand === 'Four of a Kind';
  const interesting = isArchiveHand(input.bestHand) && (
    !!input.momentId ||
    significantHand ||
    input.score >= input.rollingMedian() * ARCHIVE_MIN_RATIO);

  if (!interesting && !isBestLine) return { archived: false, record: null };

  const encoded = encodeDeck(input.cards.map((c) => ({ suit: c.suit, rank: c.rank })));
  const hash = cyrb53(encoded);
  const rec: ShuffleRecord = {
    hash,
    encoded,
    bestHand: input.bestHand,
    score: input.score,
    lineId: input.lineId,
    ts: Date.now(),
    ...(input.momentId ? { momentId: input.momentId } : {}),
  };
  if (isBestLine) archive.bestLine = { ...rec };
  if (!interesting) return { archived: false, record: null };
  archive.records.unshift(rec);
  const capBonus = input.capBonus ?? 0;
  if (archive.records.length > ARCHIVE_RECORD_CAP + capBonus + ARCHIVE_TRIM_SLACK) {
    trimArchive(archive, capBonus, input.keepRoyals);
  }
  return { archived: true, record: rec };
}

/** Which reserved group a record belongs to, if any: its moment, Royal
 *  Flushes once Royal Court is complete (`keepRoyals`), or its hand if it is
 *  an opt-in one (Royal and Straight Flushes get all the unreserved room). */
function reservedGroup(r: ShuffleRecord, keepRoyals: boolean): string | null {
  if (r.momentId) return r.momentId;
  if (keepRoyals && r.bestHand === 'Royal Flush') return 'royal';
  return isDefaultHand(r.bestHand) ? null : r.bestHand;
}

/**
 * Cap the archive size. Kept, in order of priority:
 *   1. everything the player bookmarked (never dropped);
 *   2. per moment and opt-in hand (and Royal Flushes with Royal Court): the
 *      newest MOMENT_KEEP_NEWEST plus the MOMENT_KEEP_BEST highest scores;
 *   3. the newest Royal and Straight Flushes, up to the cap;
 *   4. the newest of everything else, up to the cap.
 * Records stay newest first. `capBonus` (chip shop) raises the cap.
 */
export function trimArchive(archive: ShuffleArchive, capBonus = 0, keepRoyals = false): void {
  const cap = ARCHIVE_RECORD_CAP + Math.max(0, capBonus);
  if (archive.records.length <= cap) return;
  const keep = new Set<ShuffleRecord>();
  const groups = new Map<string, ShuffleRecord[]>();
  for (const r of archive.records) {
    if (r.bookmarked) { keep.add(r); continue; }
    const g = reservedGroup(r, keepRoyals);
    if (!g) continue;
    const list = groups.get(g);
    if (list) list.push(r); else groups.set(g, [r]);
  }
  for (const list of groups.values()) {
    for (const r of list.slice(0, MOMENT_KEEP_NEWEST)) keep.add(r);
    const older = list.slice(MOMENT_KEEP_NEWEST).sort((a, b) => b.score - a.score);
    for (const r of older.slice(0, MOMENT_KEEP_BEST)) keep.add(r);
  }
  for (const rare of [true, false]) {
    for (const r of archive.records) {
      if (keep.size >= cap) break;
      if (isDefaultHand(r.bestHand) === rare) keep.add(r);
    }
  }
  archive.records = archive.records.filter((r) => keep.has(r));
}

/**
 * Tidy an archive read from a save. Before Dec 2026 every moment was
 * bookmarked automatically and bookmarks are never dropped, so late-game
 * saves grew without limit until the browser refused to store them. Once
 * per save: take the automatic stars off, then apply the cap. Moments were
 * never starred by hand. Royal Flushes might have been, so their stars only
 * go when there are more than a player would plausibly have set.
 *
 * Every load: hands the Archive no longer shows (Three of a Kind and below)
 * are dropped unless starred, after picking the best line out of them.
 */
export function repairArchive(archive: ShuffleArchive, capBonus = 0, keepRoyals = false): void {
  if (!Array.isArray(archive.records)) archive.records = [];
  // Every unique shuffle was also a shuffle.
  archive.observed = Math.max(Number(archive.observed) || 0, archive.uniqueCount);
  if (!archive.playerBookmarks) {
    const starredRoyals = archive.records.filter((r) => r.bookmarked && !r.momentId && r.bestHand === 'Royal Flush').length;
    const dropRoyals = keepRoyals && starredRoyals > AUTO_ROYAL_STARS;
    for (const r of archive.records) {
      if (r.bookmarked && (r.momentId || (dropRoyals && r.bestHand === 'Royal Flush'))) delete r.bookmarked;
    }
    // Older trims moved bookmarks to the front; the cap needs newest first.
    archive.records.sort((a, b) => b.ts - a.ts);
    archive.playerBookmarks = true;
  }
  if (!archive.bestLine) {
    const best = archive.records.reduce<ShuffleRecord | null>((a, r) => (r.score > (a?.score ?? 0) ? r : a), null);
    if (best) archive.bestLine = { ...best };
  }
  if (archive.shownHands !== undefined) {
    const on = archive.shownHands;
    if (Array.isArray(on)) archive.shownHands = ARCHIVE_HANDS.filter((t) => on.includes(t));
    else delete archive.shownHands;
  }
  archive.records = archive.records.filter((r) => r.bookmarked || isArchiveHand(r.bestHand));
  trimArchive(archive, capBonus, keepRoyals);
}

/** A smaller copy for when the browser's storage is full: bookmarks plus the
 *  newest few records. Counts and best score are untouched. */
export function slimArchive(archive: ShuffleArchive, newest: number): ShuffleArchive {
  return { ...archive, records: archive.records.filter((r, i) => r.bookmarked || i < newest) };
}

export function toggleBookmark(archive: ShuffleArchive, hash: string): boolean {
  const rec = archive.records.find((r) => r.hash === hash);
  if (!rec) return false;
  rec.bookmarked = !rec.bookmarked;
  return rec.bookmarked === true;
}
