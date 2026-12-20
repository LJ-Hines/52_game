/**
 * Casinos — the meta-layer that lets players extend the "buy a New Deck"
 * loop indefinitely.
 *
 * When the player owns 52 in-progress lines they can spend $10M to
 * "Open a Casino", which collapses those 52 lines into a permanent (for
 * this run) Casino card and resets the in-progress line count back to 1.
 * The Casino keeps shuffling all 52 of its decks on every SHUFFLE click,
 * so the income carries over — the player just gets the satisfying ramp
 * from 1 → 52 again.
 *
 * Each Casino picks one of three bonus tracks when opened:
 *   - Flush +50%
 *   - Straight +50%
 *   - Three of a Kind +100%
 *
 * The bonuses are GLOBAL — they apply to every hand of that type scored
 * by ANY deck (in-progress lines or any Casino), and they STACK
 * additively across all Casinos that picked the same bonus. So three
 * Flush-bonus Casinos = +30% to all Flush payouts in the run.
 *
 * Casinos reset on angel prestige (along with cash and in-progress
 * lines). See `resetRun` in `state.ts`.
 */

import type { HandType } from '../core/types';

/** All three bonus options the player can pick on Casino formation. */
export type CasinoBonusType = 'flush_10' | 'straight_10' | 'three_kind_25';

export interface CasinoBonusDef {
  id: CasinoBonusType;
  /** Short label for cards and the picker modal. */
  label: string;
  /** Long-form description for the picker modal. */
  desc: string;
  /** Hand type this bonus boosts. */
  appliesTo: HandType;
  /** Multiplier delta (0.10 = +10%). */
  value: number;
  /** Compact emblem rendered on the Casino card. */
  emblem: string;
  /** CSS color expression used to tint the Casino card. */
  accent: string;
}

export const CASINO_BONUSES: Readonly<Record<CasinoBonusType, CasinoBonusDef>> = Object.freeze({
  flush_10: {
    id: 'flush_10',
    label: 'Flush +50%',
    desc: 'Flushes (any suit) on this table pay +50%. Stacks with every Flush charm on the table.',
    appliesTo: 'Flush',
    value: 0.50,
    emblem: '♠',
    accent: 'var(--hand-flush)',
  },
  straight_10: {
    id: 'straight_10',
    label: 'Straight +50%',
    desc: 'Straights on this table pay +50%. Stacks with every Straight charm on the table.',
    appliesTo: 'Straight',
    value: 0.50,
    emblem: '⇒',
    accent: 'var(--hand-straight)',
  },
  three_kind_25: {
    id: 'three_kind_25',
    label: 'Three of a Kind +100%',
    desc: 'Three of a Kinds on this table pay double. Stacks with every 3K charm on the table.',
    appliesTo: 'Three of a Kind',
    value: 1.00,
    emblem: '3',
    accent: 'var(--hand-three)',
  },
});

export const CASINO_BONUS_IDS: ReadonlyArray<CasinoBonusType> = Object.freeze(
  Object.keys(CASINO_BONUSES) as CasinoBonusType[],
);

/** Number of decks per Casino. Matches the line-cap target so a full
 *  in-progress batch (1 starting deck + 51 buyable) graduates cleanly
 *  into a Casino with no leftover decks. */
export const CASINO_DECK_COUNT = 52;

/** Cash cost to open a Casino. Flat, by design — Casinos reset on prestige
 *  so the per-Casino price doesn't need to scale. */
export const CASINO_COST_CASH = 10_000_000;

/**
 * Per-deck snapshot inside a Casino — the same shape as a `LineState`
 * but serializable. We hold these in memory as proper `LineState`s
 * during a session (so shuffle/scoring code can hit them via the
 * existing helpers) and convert on save/load.
 */
export interface CasinoDeckSnapshot {
  cards: { suit: import('../core/types').Suit; rank: import('../core/types').Rank }[];
  lastScore: number;
}

/** Persisted shape for a single Casino. */
export interface CasinoSnapshot {
  id: number;
  name: string;
  bonus: CasinoBonusType;
  decks: CasinoDeckSnapshot[];
  formedAt: number;
  diary?: { timestamp: number; handType: HandType; score: number; deckIdx: number }[];
  /** "Personal best" yield for this Casino on a single shuffle batch.
   *  Optional — old saves get 0 and rebuild as they play. */
  bestShuffleGain?: number;
}

/**
 * Compute the additive bonus a hand type receives from all currently-owned
 * Casinos. Returns `1` (neutral) when no Casino's bonus matches the type.
 *
 * Example: 3 Flush Casinos + 1 Straight Casino, called with handType='Flush'
 * returns 1.30 (1.00 base + 0.10 × 3).
 *
 * The optional `casinoOwnerTier` parameter is the player's current
 * `achievementTiers['casino_owner']`. Higher tiers act as a "stacking
 * efficiency" multiplier on the per-Casino bonus, rewarding players who
 * open more Casinos in a single run:
 *   tier 0–1 → ×1.00 (baseline)
 *   tier 2   → ×1.10
 *   tier 3   → ×1.20
 *   tier 4+  → ×1.30
 */
export function casinoBonusMult(
  casinos: ReadonlyArray<{ bonus: CasinoBonusType }>,
  handType: HandType,
  casinoOwnerTier: number = 0,
): number {
  let raw = 0;
  for (const c of casinos) {
    const def = CASINO_BONUSES[c.bonus];
    if (def && def.appliesTo === handType) raw += def.value;
  }
  if (raw === 0) return 1;
  const efficiency = casinoOwnerTier >= 4 ? 1.30
                   : casinoOwnerTier === 3 ? 1.20
                   : casinoOwnerTier === 2 ? 1.10
                   : 1.00;
  return 1 + raw * efficiency;
}

/** Per-type counts (used for the picker + set-bonus math in Phase B). */
export function casinoBonusCounts(
  casinos: ReadonlyArray<{ bonus: CasinoBonusType }>,
): Record<CasinoBonusType, number> {
  const out: Record<CasinoBonusType, number> = {
    flush_10: 0, straight_10: 0, three_kind_25: 0,
  };
  for (const c of casinos) {
    if (CASINO_BONUSES[c.bonus]) out[c.bonus] += 1;
  }
  return out;
}

/** Human-friendly name for the Nth Casino. Players can't rename them yet —
 *  Phase C may add cosmetic naming. */
export function defaultCasinoName(id: number): string {
  return `Casino #${id}`;
}
