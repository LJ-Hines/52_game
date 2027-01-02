/**
 * Shop unlock gates — central table mapping shop items to the achievement (or
 * other state) prerequisite that must be met before the item is buyable.
 *
 * Why a separate module:
 *  • `Purchases` reads these to decide whether a buy is legal.
 *  • `ShopPanel` reads the SAME table to render a "LOCKED" badge with the
 *    correct reason, instead of just dimming the button.
 *  • Keeping the rules in one place means we never get a mismatch between
 *    "the button looks unlocked" and "the engine rejects the purchase".
 *
 * Each unlock is described as `{ ok, reason }` against the current GameState.
 * We avoid importing the achievement *engine* (it's responsible for awarding
 * tiers, not for reading them) — we just look at `state.achievementTiers`.
 */

import { ACHIEVEMENTS } from './achievements';
import { ruleReason, ruleTableCap } from './houseRules';
import { SET_TUNING } from './sets';
import type { GameState } from './state';
import { payoutTables } from './talentFx';

export type ShopUnlockId =
  | 'multi_hand'
  | 'flush_2x'
  | 'straight_2x'
  | 'full_house_2x'
  | 'booster_one_pair'
  | 'booster_two_pair'
  | 'booster_three_kind'
  | 'booster_straight'
  | 'booster_flush'
  | 'booster_full_house'
  | 'booster_four_kind'
  | 'booster_straight_flush';

export interface UnlockState {
  /** True when the gate is satisfied. */
  ok: boolean;
  /** Compact label for the lock badge, e.g. "PAIR MASTER T2". */
  badge: string;
  /** Long-form reason for tooltips / error toasts. */
  reason: string;
}

/** "PAIR MASTER T1 (75 PAIRS)", read from the achievement itself. */
function gateLabel(ach: string, tier: number, unit: string): string {
  const def = ACHIEVEMENTS[ach]!;
  return `${def.name.toUpperCase()} T${tier} (${def.tiers[tier - 1]!.toLocaleString('en-US')} ${unit})`;
}

/**
 * Achievement tier required for each unlock id. The gate is satisfied when
 * `state.achievementTiers[ach] >= tier`. For unlocks gated by multiple
 * achievements (e.g. Flush ×2 needs *any* Flush Master), see the custom
 * check in `shopUnlockState`.
 */
const ACHIEVEMENT_GATE: Partial<Record<ShopUnlockId, { ach: string; tier: number; label: string }>> = {
  multi_hand:            { ach: 'line_collector',         tier: 1, label: gateLabel('line_collector', 1, 'LINES') },
  booster_one_pair:      { ach: 'pair_master',            tier: 1, label: gateLabel('pair_master', 1, 'PAIRS') },
  booster_two_pair:      { ach: 'two_pair_hunter',        tier: 1, label: gateLabel('two_pair_hunter', 1, 'TWO PAIRS') },
  booster_three_kind:    { ach: 'three_kind_hunter',      tier: 1, label: gateLabel('three_kind_hunter', 1, '3-OF-KIND') },
  booster_straight:      { ach: 'straight_shooter',       tier: 1, label: gateLabel('straight_shooter', 1, 'STRAIGHTS') },
  booster_full_house:    { ach: 'full_house_hunter',      tier: 1, label: gateLabel('full_house_hunter', 1, 'FH') },
  booster_four_kind:     { ach: 'four_kind_hunter',       tier: 1, label: gateLabel('four_kind_hunter', 1, '4-OF-KIND') },
  booster_straight_flush:{ ach: 'straight_flush_hunter',  tier: 1, label: gateLabel('straight_flush_hunter', 1, 'STRAIGHT FLUSH') },
};

/** Compute the unlock state for a given shop item against the current save. */
export function shopUnlockState(state: GameState, id: ShopUnlockId): UnlockState {
  // ---- The table payout upgrades open with the 7th table (Dec 2026) ----
  if (id === 'flush_2x' || id === 'straight_2x' || id === 'full_house_2x') {
    const need = payoutTables(state);
    if (ruleTableCap(state) < need) return { ok: false, badge: ruleReason(state), reason: ruleReason(state) };
    return state.tables.length >= need
      ? { ok: true, badge: '', reason: '' }
      : {
          ok: false,
          badge: `OPEN ${need} TABLES`,
          reason: `Open ${need} tables to unlock payout upgrades.`,
        };
  }

  // ---- Two unlocks need custom multi-source checks ----

  // Flush ×2 chip booster: unlocks once ANY one Flush Master achievement
  // (per-suit) is complete.
  if (id === 'booster_flush') {
    const anyFlushMaster =
      state.flushMaster.Spades.completed ||
      state.flushMaster.Hearts.completed ||
      state.flushMaster.Diamonds.completed ||
      state.flushMaster.Clubs.completed;
    return anyFlushMaster
      ? { ok: true, badge: '', reason: '' }
      : {
          ok: false,
          badge: 'FLUSH MASTER (ANY SUIT)',
          reason: `Complete any one Flush Master (${SET_TUNING.suitMasterFlushes} flushes of one suit) to unlock this.`,
        };
  }

  // ---- Default: simple "achievement tier ≥ N" gate ----
  const gate = ACHIEVEMENT_GATE[id];
  if (!gate) return { ok: true, badge: '', reason: '' };

  const have = state.achievementTiers[gate.ach] ?? 0;
  if (have >= gate.tier) return { ok: true, badge: '', reason: '' };

  return {
    ok: false,
    badge: gate.label,
    reason: `Reach ${gate.label} first to unlock.`,
  };
}
