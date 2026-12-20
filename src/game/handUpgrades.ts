/**
 * Hand Upgrades — per-hand-type progressive multipliers.
 *
 * Carried forward from the original shuffle-game (`handImprovementByRow`):
 * every detected hand of a given category increments that row's progress;
 * when progress hits the row's target, valueMult is multiplied by the row's
 * `valueGrowth` and target is multiplied by the row's `targetGrowth` for
 * the next tier.
 *
 * Growth rates are *per row* (not global), so the relative hand-scoring
 * order (Royal Flush > … > One Pair) stays roughly stable throughout the
 * game even though common hands hit far more often than rare ones.
 *
 * Per the user spec for 52Game beta: rows = 12 (per-suit flushes + every
 * non-trivial hand category, including Pair / Two Pair / Straight).
 */
import type { HandType, Suit } from '../core/types';
import { HAND_VALUES } from '../core/HandDetector';

export interface HandUpgradeRowState {
  progress: number;
  target: number;
  valueMult: number;
  /** Lifetime tier (number of times this row has tiered up). */
  tier: number;
  /**
   * Number of times this row has been "rebirthed" via the chip shop —
   * each rebirth resets `tier`/`progress`/`valueMult` to baseline but
   * permanently multiplies the row's effective value by REBIRTH_BONUS
   * (see chipShop.ts). Optional in older saves; defaults to 0.
   */
  rebirthCount?: number;
}

/** Permanent multiplier from rebirths (kept here to avoid a circular import
 *  between handUpgrades and chipShop; chipShop also re-exports ROW_REBIRTH_BONUS
 *  for shop UI to display). Must match `ROW_REBIRTH_BONUS` in chipShop.ts. */
export const REBIRTH_BONUS_PER_LEVEL = 1.25;

/** Visual grouping for the Hand Upgrades panel. */
export type HandUpgradeGroup = 'rare' | 'flush' | 'standard';

export interface HandUpgradeRowDef {
  id: string;
  label: string;
  /** Compact 1-2 char emblem for badges & sidebar. */
  emblem: string;
  /** Initial target (lifetime hits to reach the next tier). */
  initialTarget: number;
  /**
   * Multiplier applied to the row's `target` each time it fills.
   * Common hands use steeper growth so per-tier hit cost climbs harder;
   * rare hands use gentler growth so each landed hand feels rewarding.
   */
  targetGrowth: number;
  /**
   * Multiplier applied to the row's `valueMult` each time it fills.
   * Common hands grow slowly per tier (so their per-hit value stays small
   * even with massive volume); rare hands grow strongly per tier (so landing
   * one feels like a big payout boost).
   */
  valueGrowth: number;
  /** Color hint mapped to a CSS variable for the row's bar/glow. */
  colorVar: string;
  /** Visual grouping in the panel UI. */
  group: HandUpgradeGroup;
}

/**
 * Default per-tier multipliers — used as fallbacks when a row definition
 * is missing the per-row fields (e.g. for forward/backward compat). The
 * canonical values now live on each row in HAND_UPGRADE_ROWS.
 */
export const TARGET_GROWTH = 1.5;
export const VALUE_GROWTH = 1.25;

/**
 * Per-row progression curves.
 *
 * Design philosophy: keep the hand-scoring order (Royal Flush > … > One Pair)
 * stable throughout the game by tying growth rates to hand rarity.
 *  - Rare hands  → low initial target, gentle targetGrowth, big valueGrowth
 *    (each one matters; tier-ups are chunky and exciting).
 *  - Common hands → high initial target, steep targetGrowth, tiny valueGrowth
 *    (volume drives bar progress but barely moves per-hit payout).
 *
 * After many hits a row's multiplier is about hits^(ln valueGrowth / ln
 * targetGrowth). Keep that exponent under 1 for every row: above 1, each
 * hit is worth more than the last, so income runs away as decks pile up
 * and swings hard with rare-hand luck. Dec 2026 retune (exponent before →
 * after): Royal Flush 1.21 → 0.90, Straight Flush 1.58 → 0.90, Four of a
 * Kind 1.18 → 0.85. Only targetGrowth changed, so each tier-up still pays
 * the same chunky boost; they just come less often. Full House is 0.83.
 */
export const HAND_UPGRADE_ROWS: Readonly<HandUpgradeRowDef[]> = Object.freeze([
  { id: 'royal_flush',     label: 'Royal Flush',        emblem: '♛',  initialTarget: 1,    targetGrowth: 1.57, valueGrowth: 1.50, colorVar: '--hand-royal',          group: 'rare' },
  { id: 'straight_flush',  label: 'Straight Flush',     emblem: '★',  initialTarget: 3,    targetGrowth: 1.80, valueGrowth: 1.70, colorVar: '--hand-straight-flush', group: 'rare' },
  { id: 'four_kind',       label: 'Four of a Kind',     emblem: '4',  initialTarget: 10,   targetGrowth: 1.68, valueGrowth: 1.55, colorVar: '--hand-four',           group: 'rare' },
  { id: 'full_house',      label: 'Full House',         emblem: '⌂',  initialTarget: 25,   targetGrowth: 1.50, valueGrowth: 1.40, colorVar: '--hand-full-house',     group: 'rare' },
  { id: 'flush_spades',    label: 'Flush ♠',            emblem: '♠',  initialTarget: 50,   targetGrowth: 1.55, valueGrowth: 1.30, colorVar: '--hand-flush',          group: 'flush' },
  { id: 'flush_hearts',    label: 'Flush ♥',            emblem: '♥',  initialTarget: 50,   targetGrowth: 1.55, valueGrowth: 1.30, colorVar: '--hand-flush',          group: 'flush' },
  { id: 'flush_diamonds',  label: 'Flush ♦',            emblem: '♦',  initialTarget: 50,   targetGrowth: 1.55, valueGrowth: 1.30, colorVar: '--hand-flush',          group: 'flush' },
  { id: 'flush_clubs',     label: 'Flush ♣',            emblem: '♣',  initialTarget: 50,   targetGrowth: 1.55, valueGrowth: 1.30, colorVar: '--hand-flush',          group: 'flush' },
  { id: 'straight',        label: 'Straight',           emblem: '⇒',  initialTarget: 80,   targetGrowth: 1.60, valueGrowth: 1.22, colorVar: '--hand-straight',       group: 'standard' },
  { id: 'three_kind',      label: 'Three of a Kind',    emblem: '3',  initialTarget: 150,  targetGrowth: 1.70, valueGrowth: 1.16, colorVar: '--hand-three',          group: 'standard' },
  { id: 'two_pair',        label: 'Two Pair',           emblem: '2P', initialTarget: 400,  targetGrowth: 1.85, valueGrowth: 1.10, colorVar: '--hand-two-pair',       group: 'standard' },
  { id: 'one_pair',        label: 'One Pair',           emblem: 'P',  initialTarget: 1500, targetGrowth: 2.00, valueGrowth: 1.05, colorVar: '--hand-one-pair',       group: 'standard' },
]);

/** Ordered list of groups for UI rendering. */
export const HAND_UPGRADE_GROUPS: ReadonlyArray<{ id: HandUpgradeGroup; title: string; blurb: string }> = Object.freeze([
  { id: 'rare',     title: 'Rare Hands',         blurb: 'Big per-hit boosts — landing one feels great.' },
  { id: 'flush',    title: 'Flush Masters',      blurb: 'One row per suit. Volume drives the bar; per-hit grows steadily.' },
  { id: 'standard', title: 'Bread & Butter',     blurb: 'Bulk income engine — slow per-tier growth, massive lifetime payout.' },
]);

const ROW_BY_ID: Readonly<Record<string, HandUpgradeRowDef>> = Object.freeze(
  Object.fromEntries(HAND_UPGRADE_ROWS.map((r) => [r.id, r])),
);

export function getRowDef(id: string): HandUpgradeRowDef | undefined {
  return ROW_BY_ID[id];
}

/** Inverse of rowIdFor — derive the (handType, optional suit) for a row. */
export function handTypeForRow(rowId: string): { type: HandType; suit?: Suit } | null {
  switch (rowId) {
    case 'royal_flush':     return { type: 'Royal Flush' };
    case 'straight_flush':  return { type: 'Straight Flush' };
    case 'four_kind':       return { type: 'Four of a Kind' };
    case 'full_house':      return { type: 'Full House' };
    case 'three_kind':      return { type: 'Three of a Kind' };
    case 'straight':        return { type: 'Straight' };
    case 'two_pair':        return { type: 'Two Pair' };
    case 'one_pair':        return { type: 'One Pair' };
    case 'flush_spades':    return { type: 'Flush', suit: 'Spades' };
    case 'flush_hearts':    return { type: 'Flush', suit: 'Hearts' };
    case 'flush_diamonds':  return { type: 'Flush', suit: 'Diamonds' };
    case 'flush_clubs':     return { type: 'Flush', suit: 'Clubs' };
    default: return null;
  }
}

/** Map a (hand type, suit) → row id, or null if the hand type isn't tracked. */
export function rowIdFor(handType: HandType, leadSuit?: Suit): string | null {
  switch (handType) {
    case 'Royal Flush':     return 'royal_flush';
    case 'Straight Flush':  return 'straight_flush';
    case 'Four of a Kind':  return 'four_kind';
    case 'Full House':      return 'full_house';
    case 'Three of a Kind': return 'three_kind';
    case 'Straight':        return 'straight';
    case 'Two Pair':        return 'two_pair';
    case 'One Pair':        return 'one_pair';
    case 'Flush':
      if (!leadSuit) return null;
      return 'flush_' + leadSuit.toLowerCase();
    default:
      return null;
  }
}

/** Ensure a row state exists in the bag, normalizing legacy/missing fields. */
export function ensureRow(
  bag: Record<string, HandUpgradeRowState>,
  rowId: string,
): HandUpgradeRowState {
  const def = ROW_BY_ID[rowId];
  if (!def) {
    // Defensive — return a throwaway so callers don't crash.
    return { progress: 0, target: 1, valueMult: 1, tier: 0, rebirthCount: 0 };
  }
  let state = bag[rowId];
  if (!state) {
    state = { progress: 0, target: def.initialTarget, valueMult: 1, tier: 0, rebirthCount: 0 };
    bag[rowId] = state;
  } else {
    if (!Number.isFinite(state.target) || state.target < 1) state.target = def.initialTarget;
    if (!Number.isFinite(state.progress) || state.progress < 0) state.progress = 0;
    if (!Number.isFinite(state.valueMult) || state.valueMult < 1) state.valueMult = 1;
    if (!Number.isFinite(state.tier) || state.tier < 0) state.tier = 0;
    if (!Number.isFinite(state.rebirthCount as number) || (state.rebirthCount ?? 0) < 0) {
      state.rebirthCount = 0;
    }
    // Saves from before the target fix: the Royal Flush row's target stayed
    // at 1 forever, so every hit was a tier and doubled the payout. Rebuild
    // the row from its hit count under the fixed rule.
    if (state.tier >= 2 && state.target <= 1) {
      const hits = state.tier + state.progress;
      state.progress = 0;
      state.target = def.initialTarget;
      state.valueMult = 1;
      state.tier = 0;
      addHits(state, def, hits);
    }
  }
  return state;
}

/** Normalise every saved row (also rebuilds rows hit by the old stuck-
 *  target bug). Call once after loading a save. */
export function repairRows(bag: Record<string, HandUpgradeRowState>): void {
  for (const id of Object.keys(bag)) if (ROW_BY_ID[id]) ensureRow(bag, id);
}

/** Add hits to a row and tier it up as many times as they pay for. */
function addHits(st: HandUpgradeRowState, def: HandUpgradeRowDef | undefined, delta: number): TierUpEvent[] {
  const tg = def && Number.isFinite(def.targetGrowth) && def.targetGrowth > 1
    ? def.targetGrowth
    : TARGET_GROWTH;
  const vg = def && Number.isFinite(def.valueGrowth) && def.valueGrowth > 1
    ? def.valueGrowth
    : VALUE_GROWTH;
  st.progress += delta;
  const events: TierUpEvent[] = [];
  while (st.progress >= st.target) {
    st.progress -= st.target;
    // Always grow by at least 1: round(1 × 1.4) is 1, which used to leave
    // the Royal Flush row tiering up (×2) on every single hit.
    st.target = Math.max(st.target + 1, Math.round(st.target * tg));
    st.valueMult *= vg;
    st.tier += 1;
    events.push({
      rowId: def?.id ?? '',
      newTier: st.tier,
      newValueMult: st.valueMult,
      newTarget: st.target,
    });
  }
  return events;
}

/** Effective per-hit multiplier including the rebirth bonus. */
export function effectiveRowMult(st: HandUpgradeRowState): number {
  const r = st.rebirthCount ?? 0;
  const base = st.valueMult > 0 ? st.valueMult : 1;
  if (r <= 0) return base;
  return base * Math.pow(REBIRTH_BONUS_PER_LEVEL, r);
}

/**
 * Reset a row's tier/progress to baseline and increment its rebirth count.
 * Used by the chip-shop "Row Rebirth" purchase. Returns the new rebirth
 * count for caller UI feedback.
 */
export function rebirthRow(
  bag: Record<string, HandUpgradeRowState>,
  rowId: string,
): number {
  const def = ROW_BY_ID[rowId];
  if (!def) return 0;
  const st = ensureRow(bag, rowId);
  st.progress = 0;
  st.target = def.initialTarget;
  st.valueMult = 1;
  st.tier = 0;
  st.rebirthCount = (st.rebirthCount ?? 0) + 1;
  return st.rebirthCount;
}

/** Return the value multiplier for a (handType, suit) lookup, or 1 if untracked.
 *  Includes the row's rebirth bonus on top of the tier-based `valueMult`. */
export function getMultiplier(
  bag: Record<string, HandUpgradeRowState>,
  handType: HandType,
  leadSuit?: Suit,
): number {
  const id = rowIdFor(handType, leadSuit);
  if (!id) return 1;
  const st = bag[id];
  if (!st) return 1;
  return effectiveRowMult(st);
}

/**
 * Compute the current per-hit $ value of a hand-upgrade row.
 *
 * Mirrors the formula used by ShuffleEngine + HandDetector so the number
 * shown in the UI matches what the player actually receives when this
 * type lands.
 *
 * Two variants:
 *   • `rowBaseValue`  — value WITHOUT any run-bound transient boosters
 *      (no Flush/Straight ×2, no chip booster, no casino bonus). This
 *      is the "permanent" earnings line: HAND_VALUES × row tier mult ×
 *      angel income.
 *   • `rowCurrentValue` (a.k.a. boosted) — full payout including every
 *      multiplier that's actually applied in the engine.
 *
 * Note: the per-hand "improvement multiplier" (this row's `valueMult`)
 * is *also* applied to the run-sweep bonus side (3K=$100 base, 4K=$150
 * base, pair=$5 base). For display we choose the dominant 5-card-window
 * value (HAND_VALUES) since that's the typical experience.
 */
export interface RowValueContext {
  /** Per-row state bag (state.handUpgrades). */
  bag: Record<string, HandUpgradeRowState>;
  /** Per-suit completed Flush Master flat bonus, e.g. 100 per suit. */
  flushBonusBySuit: Partial<Record<Suit, number>>;
  /** True if "Flush Doubler" upgrade is owned. */
  flushDoubler: boolean;
  /** True if "Straight Doubler" upgrade is owned. */
  straightDoubler: boolean;
  /** Pair Master tier flat $ bonus per pair (state-derived). */
  pairMasterBonus: number;
  /** Angel income multiplier (Phoenix etc). */
  angelIncomeMult: number;
  /** Multiplier from owned chip-shop hand boosters for this row's
   *  hand type (1 = none owned, 2 = ×2 booster owned). */
  chipBoosterMult: number;
  /** Multiplier from the stack of owned Casinos whose bonus matches
   *  this row's hand type (1 = none, 1.X = N matching casinos with
   *  efficiency bumps from the Casino Owner achievement). */
  casinoBonusMult: number;
}

/** Permanent per-hit value — HAND_VALUES × row tier mult × angel only.
 *  Excludes Flush/Straight ×2 cash, Pair/Flush Master flat bonuses,
 *  chip boosters, and casino bonuses. Used as the "BASE" display. */
export function rowBaseValue(rowId: string, ctx: RowValueContext): number {
  const def = ROW_BY_ID[rowId];
  const meta = handTypeForRow(rowId);
  if (!def || !meta) return 0;
  const st = ensureRow(ctx.bag, rowId);
  let v = HAND_VALUES[meta.type] ?? 0;
  v *= effectiveRowMult(st);
  v *= ctx.angelIncomeMult;
  return v;
}

/** Full boosted per-hit value — what the player actually receives in
 *  the engine. Used as the headline display. */
export function rowCurrentValue(rowId: string, ctx: RowValueContext): number {
  const def = ROW_BY_ID[rowId];
  const meta = handTypeForRow(rowId);
  if (!def || !meta) return 0;
  const st = ensureRow(ctx.bag, rowId);

  let v = HAND_VALUES[meta.type] ?? 0;

  if (meta.type === 'One Pair' && ctx.pairMasterBonus > 0) {
    v += ctx.pairMasterBonus;
  } else if (meta.type === 'Flush') {
    const suitBonus = (meta.suit && ctx.flushBonusBySuit[meta.suit]) || 0;
    v = (v + suitBonus) * (ctx.flushDoubler ? 2 : 1);
  } else if (meta.type === 'Straight') {
    v *= ctx.straightDoubler ? 2 : 1;
  }

  // Run-bound multipliers — match the engine's `improvementMult` chain
  // in `_shuffleLine` so the displayed number is what actually lands.
  v *= ctx.chipBoosterMult;
  v *= ctx.casinoBonusMult;

  v *= effectiveRowMult(st);
  v *= ctx.angelIncomeMult;
  return v;
}

/** Tier-up event payload emitted when a row crosses its target. */
export interface TierUpEvent {
  rowId: string;
  newTier: number;
  newValueMult: number;
  newTarget: number;
}

/**
 * Record `delta` detections for a row. Tier-ups happen when progress fills.
 * Returns an array of tier-up events (typically empty or length 1; long bursts
 * could produce more than one).
 */
export function recordHits(
  bag: Record<string, HandUpgradeRowState>,
  rowId: string,
  delta: number,
): TierUpEvent[] {
  if (delta <= 0) return [];
  const st = ensureRow(bag, rowId);
  const events = addHits(st, ROW_BY_ID[rowId], delta);
  for (const ev of events) ev.rowId = rowId;
  return events;
}
