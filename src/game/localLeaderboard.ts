/**
 * Local leaderboard — stores submitted scores in a separate localStorage
 * bucket so it survives save resets (the leaderboard is a community ledger,
 * not the player's run-state).
 *
 * Future-proofing: when a real backend is added we'll just push these same
 * entries to it. The shape is server-friendly already.
 */

export type LeaderboardKind =
  | 'lifetime'         // Lifetime $ earned
  | 'unique_shuffles'  // Distinct shuffles produced
  | 'best_single'      // Best single-shuffle payout
  | 'best_combo'       // Longest manual combo
  | 'speed_to_million';// First time the player crossed $1M (lower=better)

export interface LeaderboardEntry {
  clientId: string;
  displayName: string;
  /** The score / count being ranked. For speed_to_million this is ms. */
  value: number;
  /** Unix ms when this entry was last updated. */
  ts: number;
  /** Optional badge slot — best hand emblem etc. */
  badge?: string;
}

export type LeaderboardStore = Record<LeaderboardKind, LeaderboardEntry[]>;

const STORAGE_KEY = '52game:leaderboard:v1';
const MAX_PER_BOARD = 100;

const LOWER_IS_BETTER: ReadonlySet<LeaderboardKind> = new Set(['speed_to_million']);

export const BOARD_LABELS: Record<LeaderboardKind, string> = {
  lifetime: 'Lifetime Earnings',
  unique_shuffles: 'Unique Shuffles',
  best_single: 'Biggest Single Shuffle',
  best_combo: 'Longest Manual Combo',
  speed_to_million: 'Speedrun to $1M',
};

export function emptyStore(): LeaderboardStore {
  return {
    lifetime: [],
    unique_shuffles: [],
    best_single: [],
    best_combo: [],
    speed_to_million: [],
  };
}

export function loadStore(): LeaderboardStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<LeaderboardStore>;
    return { ...emptyStore(), ...parsed };
  } catch {
    return emptyStore();
  }
}

export function saveStore(store: LeaderboardStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch (err) {
    console.error('[Leaderboard] save failed:', err);
  }
}

/** Compare two values for a board — returns positive if `a` ranks higher. */
export function compareForBoard(kind: LeaderboardKind, a: number, b: number): number {
  return LOWER_IS_BETTER.has(kind) ? b - a : a - b;
}

/**
 * Submit / upsert an entry. Only updates if the new value is strictly better
 * than the existing entry for the same clientId.
 *
 * Returns true if the store changed.
 */
export function submit(
  store: LeaderboardStore,
  kind: LeaderboardKind,
  entry: LeaderboardEntry,
): boolean {
  const list = store[kind];
  const existingIdx = list.findIndex((e) => e.clientId === entry.clientId);
  if (existingIdx !== -1) {
    const current = list[existingIdx]!;
    if (compareForBoard(kind, entry.value, current.value) <= 0) {
      // Not better than current — also update display name in case it changed.
      if (current.displayName !== entry.displayName) {
        current.displayName = entry.displayName;
        return true;
      }
      return false;
    }
    list[existingIdx] = { ...current, ...entry, ts: Date.now() };
  } else {
    list.push({ ...entry, ts: Date.now() });
  }
  // Sort & cap.
  list.sort((a, b) => compareForBoard(kind, b.value, a.value));
  if (list.length > MAX_PER_BOARD) list.length = MAX_PER_BOARD;
  return true;
}

/** Returns the player's rank (1-based) on a board, or null if not on it. */
export function findRank(
  store: LeaderboardStore,
  kind: LeaderboardKind,
  clientId: string,
): number | null {
  const idx = store[kind].findIndex((e) => e.clientId === clientId);
  return idx === -1 ? null : idx + 1;
}
