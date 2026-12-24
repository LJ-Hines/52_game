/**
 * Consumables — stackable, cost-scaling buyables that gate "next shuffle"
 * or "next N seconds" effects. Designed to refill the slot the Royal Flush
 * Charm previously occupied with effects that are interesting rather than
 * just "guarantee a payout".
 *
 * Three activation styles:
 *  - `queued`   → buying adds a charge; the next manual shuffle on Line 1
 *                 consumes one charge (and applies the effect).
 *  - `instant`  → buying does nothing on its own; the player clicks an
 *                 "Activate" button which consumes one charge and either
 *                 fires the effect immediately (`re_cut`) or starts a
 *                 timed buff (`speed_run_token`, `hot_streak_token`).
 *  - `timed`    → same as instant but the effect is a window of duration
 *                 `durationMs`. Mutually exclusive timers ("speedRunUntil"
 *                 + "hotStreakUntil") live on `state.consumables`.
 *
 * Costs scale per-id: each subsequent purchase of the same consumable costs
 * `baseCost * costGrowth^boughtSoFar`, identical to the old RF Charm pattern.
 */

import { FEATURES } from './features';

export type ConsumableId =
  | 'lucky_cut'
  | 're_cut'
  | 'speed_run_token'
  | 'wild_pip'
  | 'hot_streak_token';

export type ActivationKind = 'queued' | 'instant' | 'timed';

export interface ConsumableDef {
  id: ConsumableId;
  name: string;
  icon: string;
  /** Short flavor blurb shown on the shop card. */
  desc: string;
  /** How the effect is triggered after purchase. */
  activation: ActivationKind;
  /** Cost of the first purchase. */
  baseCost: number;
  /** Multiplier applied to cost per prior purchase of this id. */
  costGrowth: number;
  /** Duration in ms — only meaningful for 'timed' consumables. */
  durationMs?: number;
}

export const CONSUMABLES: Readonly<Record<ConsumableId, ConsumableDef>> = Object.freeze({
  lucky_cut: {
    id: 'lucky_cut',
    name: 'Lucky Cut',
    icon: '☘',
    desc: 'Next manual shuffle: Line 1 is biased toward straights & flushes.',
    activation: 'queued',
    baseCost: 800,
    costGrowth: 1.30,
  },
  re_cut: {
    id: 're_cut',
    name: 'Re-Cut',
    icon: '↻',
    desc: 'Reshuffle Line 1 with no payout. Stats and archive still update — perfect for unique-shuffle hunting.',
    activation: 'instant',
    baseCost: 400,
    costGrowth: 1.20,
  },
  speed_run_token: {
    id: 'speed_run_token',
    name: 'Speed Run Token',
    icon: '⏱',
    desc: '60 seconds of max-tier auto-shuffle on all lines, regardless of upgrades.',
    activation: 'timed',
    baseCost: 4000,
    costGrowth: 1.40,
    durationMs: 60_000,
  },
  wild_pip: {
    id: 'wild_pip',
    name: 'Wild Pip',
    icon: '✦',
    desc: 'Next manual shuffle: Line 1\'s best hand is bumped one tier (Pair → Two Pair, Flush → Straight Flush, …).',
    activation: 'queued',
    baseCost: 1500,
    costGrowth: 1.35,
  },
  hot_streak_token: {
    id: 'hot_streak_token',
    name: 'Hot Streak Token',
    icon: '⚡',
    desc: '30 seconds of extended combo window (6s instead of 3s) — build huge manual chains.',
    activation: 'timed',
    baseCost: 2500,
    costGrowth: 1.30,
    durationMs: 30_000,
  },
});

export const CONSUMABLE_IDS: ReadonlyArray<ConsumableId> = Object.freeze(
  Object.keys(CONSUMABLES) as ConsumableId[],
);

/** Per-id current and lifetime counters plus active-buff expirations. */
export interface ConsumablesState {
  /** Charges currently owned, by id. */
  inventory: Record<ConsumableId, number>;
  /** Lifetime purchase count per id — drives `costFor`'s growth. */
  bought: Record<ConsumableId, number>;
  /** Speed Run Token buff expiry (unix ms). 0 = inactive. */
  speedRunUntil: number;
  /** Hot Streak Token buff expiry (unix ms). 0 = inactive. */
  hotStreakUntil: number;
}

export function emptyConsumables(): ConsumablesState {
  const inventory = Object.fromEntries(
    CONSUMABLE_IDS.map((id) => [id, 0]),
  ) as Record<ConsumableId, number>;
  const bought = Object.fromEntries(
    CONSUMABLE_IDS.map((id) => [id, 0]),
  ) as Record<ConsumableId, number>;
  return {
    inventory,
    bought,
    speedRunUntil: 0,
    hotStreakUntil: 0,
  };
}

/**
 * Defensive load helper — accept any persisted shape (including from older
 * saves that lacked the field) and produce a fully-populated state. Strips
 * unknown keys, clamps negatives, leaves expired timers intact (the
 * "is-active" checks compare against Date.now()).
 */
export function loadConsumables(raw: unknown): ConsumablesState {
  const out = emptyConsumables();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as {
    inventory?: Record<string, unknown>;
    bought?: Record<string, unknown>;
    speedRunUntil?: unknown;
    hotStreakUntil?: unknown;
  };
  if (r.inventory) {
    for (const id of CONSUMABLE_IDS) {
      const v = r.inventory[id];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out.inventory[id] = Math.floor(v);
      }
    }
  }
  if (r.bought) {
    for (const id of CONSUMABLE_IDS) {
      const v = r.bought[id];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out.bought[id] = Math.floor(v);
      }
    }
  }
  // Parked: no buff may keep running from an old save.
  if (!FEATURES.consumables) return out;
  if (typeof r.speedRunUntil === 'number' && Number.isFinite(r.speedRunUntil)) {
    out.speedRunUntil = r.speedRunUntil;
  }
  if (typeof r.hotStreakUntil === 'number' && Number.isFinite(r.hotStreakUntil)) {
    out.hotStreakUntil = r.hotStreakUntil;
  }
  return out;
}

/** Cost of the next purchase given lifetime count of that id. */
export function costFor(id: ConsumableId, boughtSoFar: number): number {
  const def = CONSUMABLES[id];
  return Math.ceil(def.baseCost * Math.pow(def.costGrowth, Math.max(0, boughtSoFar)));
}

/** True if a Speed Run buff is currently active. */
export function isSpeedRunActive(c: ConsumablesState, now = Date.now()): boolean {
  return c.speedRunUntil > now;
}

/** True if a Hot Streak buff is currently active. */
export function isHotStreakActive(c: ConsumablesState, now = Date.now()): boolean {
  return c.hotStreakUntil > now;
}

/** Effective combo window in ms — bumps to 6s while Hot Streak is up. */
export const HOT_STREAK_COMBO_WINDOW_MS = 6000;
