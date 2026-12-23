/**
 * Weekly scores for the online leaderboard: unique shuffles found this week,
 * and the most money one run made this week.
 *
 * Weeks turn over on Monday at 10:00 in Sydney (daylight saving included).
 * Each player has one small blob per week, so once a week ends its blobs stop
 * changing and the recap can be read back at any time.
 *
 * Everything is measured from what the server had already seen, so totals
 * from before the week never count:
 *   unique   all-time uniques now, minus the count at the start of the week
 *   run      money the run has made since the start of the week (a run that
 *            began earlier starts from what it had already made)
 */
const TZ = 'Australia/Sydney';
const TURNOVER_HOUR = 10;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

const wallFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** The Sydney wall clock at `ms`, written as if it were UTC. */
function sydneyWall(ms: number): number {
  const p: Record<string, number> = {};
  for (const { type, value } of wallFormat.formatToParts(ms)) p[type] = Number(value);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

/** Unix ms of a Sydney wall-clock time. Only used for Monday mornings, when the clocks never change. */
function fromSydneyWall(wall: number): number {
  const guess = wall - 10 * HOUR;
  return guess - (sydneyWall(guess) - wall);
}

export interface Week {
  /** The Monday it starts on, e.g. "2026-12-21". */
  key: string;
  start: number;
  end: number;
}

export function weekAt(ms: number): Week {
  const day = Math.floor((sydneyWall(ms) - TURNOVER_HOUR * HOUR) / DAY);
  const monday = day - ((day + 3) % 7); // day 0 (1 Jan 1970) was a Thursday
  const at = (d: number): number => fromSydneyWall(d * DAY + TURNOVER_HOUR * HOUR);
  return { key: new Date(monday * DAY).toISOString().slice(0, 10), start: at(monday), end: at(monday + 7) };
}

export interface WeekRow {
  id: string;
  /** All-time uniques when the week began for this player. */
  base: number;
  /** Uniques found this week. */
  unique: number;
  /** The run being measured, and what it had made before this week. */
  runStart: number;
  runBase: number;
  /** Most money any one run made this week. */
  run: number;
  ts: number;
}

/** What the player's row held before a post, and what it holds after. */
export interface Seen { unique: number; run?: number; runStart?: number }

export function scoreWeek(id: string, week: Week, row: WeekRow | null, before: Seen | null, now: Seen, ts: number): WeekRow {
  const out: WeekRow = row
    ? { ...row }
    // A player the board has never seen starts counting from their first post.
    : { id, base: before?.unique ?? now.unique, unique: 0, runStart: 0, runBase: 0, run: 0, ts };
  out.unique = Math.max(0, now.unique - out.base);
  if (now.run !== undefined && now.runStart !== undefined) {
    if (out.runStart !== now.runStart) {
      out.runStart = now.runStart;
      out.runBase = now.runStart >= week.start ? 0
        : before?.runStart === now.runStart ? before.run ?? now.run
        : now.run;
    }
    out.run = Math.max(out.run, now.run - out.runBase);
  }
  out.ts = ts;
  return out;
}
