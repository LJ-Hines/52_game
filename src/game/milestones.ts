/**
 * Unique-shuffle milestones: the player's own all-time tally, and the pool
 * every player adds to (the online board's total).
 *
 * Neither ladder runs out:
 *   own    10K · 50K · 100K · 500K · 1M · 5M …
 *   pool   1M · 10M · 100M · 500M · 1B, then every billion
 * The parties themselves are in ui/MilestoneParty.ts.
 */
import { formatShort } from '../utils/format';

const OWN_FIRST = 10_000;
const BILLION = 1e9;
const POOL_STEPS = [1e6, 1e7, 1e8, 5e8, BILLION];
/** Players hear about the pool once they've put this many in themselves. */
export const POOL_MIN_OWN = 1_000;

export interface Milestones {
  /** Highest milestone passed (0 before the first). */
  last: number;
  next: number;
  /** 0..1 of the way from `last` to `next`. */
  pct: number;
}

function between(count: number, last: number, next: number): Milestones {
  return { last, next, pct: Math.max(0, Math.min(1, (count - last) / (next - last))) };
}

export function ownMilestones(count: number): Milestones {
  let last = 0;
  let next = OWN_FIRST;
  // The first is a power of ten, so steps alternate ×5, ×2.
  for (let i = 0; next <= count && next < Number.MAX_SAFE_INTEGER; i++) {
    last = next;
    next *= i % 2 === 0 ? 5 : 2;
  }
  return between(count, last, next);
}

export function poolMilestones(count: number): Milestones {
  if (count >= BILLION) {
    const last = Math.floor(count / BILLION) * BILLION;
    return between(count, last, last + BILLION);
  }
  const i = POOL_STEPS.findIndex((step) => count < step);
  return between(count, POOL_STEPS[i - 1] ?? 0, POOL_STEPS[i]!);
}

/** The stops along the pool's ladder: the whole first stretch, then the last two and the next. */
export function poolStops(count: number): number[] {
  if (count < BILLION) return [...POOL_STEPS];
  const { last, next } = poolMilestones(count);
  return [last - 2 * BILLION, last - BILLION, last, next].filter((n) => n > 0);
}

/** Milestones the player has already been shown (saved; never goes down). */
export interface MilestonesSeen {
  own: number;
  pool: number;
}

/** A save from before milestones existed counts its past ones as seen. */
export function loadMilestonesSeen(raw: Partial<MilestonesSeen> | undefined, unique: number): MilestonesSeen {
  const n = (v: unknown): number => Math.max(0, Number(v) || 0);
  return raw ? { own: n(raw.own), pool: n(raw.pool) } : { own: ownMilestones(unique).last, pool: 0 };
}

/** 50000 → "50K", 1000000 → "1M". */
export const milestoneShort = (n: number): string => formatShort(n).replace(/\.0+(?=\D|$)/, '');

/** 50000 → "50,000", 5000000 → "5 million". */
export function milestoneName(n: number): string {
  for (const [unit, name] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']] as const) {
    if (n >= unit) return `${(n / unit).toLocaleString('en-US')} ${name}`;
  }
  return n.toLocaleString('en-US');
}
