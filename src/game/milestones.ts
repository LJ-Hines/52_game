/**
 * Unique-shuffle milestones: the player's own all-time tally, and the pool
 * every player adds to (the online board's total).
 *
 * Both ladders go 1, 5, 10, 50, 100, 500… and never run out:
 *   own    10K · 50K · 100K · 500K · 1M · 5M …
 *   pool   1M · 5M · 10M · 50M …
 * The parties themselves are in ui/MilestoneParty.ts.
 */
import { formatShort } from '../utils/format';

export const OWN_FIRST = 10_000;
export const POOL_FIRST = 1_000_000;
/** Players hear about the pool once they've put this many in themselves. */
export const POOL_MIN_OWN = 1_000;

export interface Milestones {
  /** Highest milestone passed (0 before the first). */
  last: number;
  next: number;
  /** 0..1 of the way from `last` to `next`. */
  pct: number;
}

export function milestones(count: number, first: number): Milestones {
  let last = 0;
  let next = first;
  // `first` is a power of ten, so steps alternate ×5, ×2.
  for (let i = 0; next <= count && next < Number.MAX_SAFE_INTEGER; i++) {
    last = next;
    next *= i % 2 === 0 ? 5 : 2;
  }
  return { last, next, pct: Math.max(0, Math.min(1, (count - last) / (next - last))) };
}

/** Milestones the player has already been shown (saved; never goes down). */
export interface MilestonesSeen {
  own: number;
  pool: number;
}

/** A save from before milestones existed counts its past ones as seen. */
export function loadMilestonesSeen(raw: Partial<MilestonesSeen> | undefined, unique: number): MilestonesSeen {
  const n = (v: unknown): number => Math.max(0, Number(v) || 0);
  return raw ? { own: n(raw.own), pool: n(raw.pool) } : { own: milestones(unique, OWN_FIRST).last, pool: 0 };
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
