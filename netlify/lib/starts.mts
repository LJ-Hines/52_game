/**
 * Six-card starts: how a sample of each player's shuffles began, so the game
 * can tell a player when someone else dealt the same first six cards
 * (src/game/shuffleMatch.ts).
 *
 * A start is six letters, one per card (A-Z then a-z). A player's are kept
 * newest first in one string.
 */
const LETTERS = 6;
const MAX_POSTED = 1_000;
/** Kept per player. */
const KEEP = 5_000;
/** Handed out in one reply, about 120 KB. */
const SHARE = 20_000;
/** Only the players seen most recently, so everyone's part stays worth having. */
const SHARE_PLAYERS = 40;

export interface StartsRow {
  id: string;
  starts: string;
  ts: number;
}

/** Six different cards each, or null for junk. */
function clean(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_POSTED * LETTERS) return null;
  if (raw.length % LETTERS !== 0 || !/^[A-Za-z]+$/.test(raw)) return null;
  for (let i = 0; i < raw.length; i += LETTERS) {
    if (new Set(raw.slice(i, i + LETTERS)).size !== LETTERS) return null;
  }
  return raw;
}

export function addStarts(id: string, prev: StartsRow | null, raw: unknown, now: number): StartsRow | null {
  const fresh = clean(raw);
  return fresh ? { id, starts: (fresh + (prev?.starts ?? '')).slice(0, KEEP * LETTERS), ts: now } : null;
}

/** `shown` maps the ids of players who aren't hidden to their names. */
export function shareStarts(rows: StartsRow[], shown: Map<string, string>): { id: string; name: string; starts: string }[] {
  const recent = rows.filter((r) => shown.has(r.id)).sort((a, b) => b.ts - a.ts).slice(0, SHARE_PLAYERS);
  const each = Math.floor(SHARE / Math.max(1, recent.length)) * LETTERS;
  return recent.map((r) => ({ id: r.id, name: shown.get(r.id)!, starts: r.starts.slice(0, each) }));
}
