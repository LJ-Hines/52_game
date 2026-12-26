/**
 * Hand Upgrades — per-hand-type progressive multipliers.
 *
 * Carried forward from the original shuffle-game (`handImprovementByRow`):
 * every detected hand of a given category increments that row's progress;
 * when progress hits the row's target, valueMult is multiplied by the row's
 * `valueGrowth` and target is multiplied by the row's `targetGrowth` for
 * the next tier.
 *
 * Every row climbs the same payout curve (see HAND_CURVE): common hands
 * tier up often in small steps, rare hands seldom in big ones, and at any
 * point in the game they have all been multiplied by about the same amount.
 * That keeps the hand-scoring order (Royal Flush > … > One Pair) in place.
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
  /** Which payout curve this row's tier and target belong to. Missing on
   *  rows saved before the shared curve; ensureRow converts those once. */
  curve?: number;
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
  /** Multiplier applied to the row's `target` each time it fills. */
  targetGrowth: number;
  /** Multiplier applied to the row's `valueMult` each time it fills. */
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
 * The payout curve every row shares. After S deck shuffles a row's
 * multiplier is about (1 + S / shuffles) ^ exponent, whichever hand it is.
 *
 * How: a hand that turns up `rate` times per shuffle, whose tiers pay
 * ×valueGrowth, gets targetGrowth = valueGrowth ^ (1 / exponent) and
 * initialTarget = rate × shuffles × (targetGrowth − 1). Adding up the
 * targets passed, the rate cancels out, so only the size of the steps
 * differs: a pair is found ~860× as often as a Spade flush, needs ~860× the
 * hits, and ends up in the same place.
 *
 * Keep the exponent under 1: above 1 each hit is worth more than the last
 * and income runs away as decks pile up. Tuned with `npm run sim`; numbers
 * in docs/PROGRESSION_TUNING.md.
 */
export const HAND_CURVE = Object.freeze({ exponent: 0.75, shuffles: 60_000 });

/** Bump when the curve changes and saved rows need converting. */
const CURVE_VERSION = 4;

/** Every distinct 5-card hand, and the 5-card windows scanned per deck. */
const ALL_HANDS = 2_598_960;
const WINDOWS_PER_DECK = 48;

/** Build a row: `combos` is how many of the 2,598,960 hands are this one,
 *  `valueGrowth` how much each tier-up multiplies its payout. */
function row(
  id: string, label: string, emblem: string, combos: number, valueGrowth: number,
  colorVar: string, group: HandUpgradeGroup,
): HandUpgradeRowDef {
  const targetGrowth = Math.pow(valueGrowth, 1 / HAND_CURVE.exponent);
  const rate = (WINDOWS_PER_DECK * combos) / ALL_HANDS;
  const initialTarget = Math.max(1, Math.round(rate * HAND_CURVE.shuffles * (targetGrowth - 1)));
  return { id, label, emblem, initialTarget, targetGrowth, valueGrowth, colorVar, group };
}

/** Step sizes: the rarer the hand, the bigger (and rarer) each tier-up. */
export const HAND_UPGRADE_ROWS: Readonly<HandUpgradeRowDef[]> = Object.freeze([
  row('royal_flush',    'Royal Flush',     '♛',  4,         2.42, '--hand-royal',          'rare'),
  row('straight_flush', 'Straight Flush',  '★',  36,        1.70, '--hand-straight-flush', 'rare'),
  row('four_kind',      'Four of a Kind',  '4',  624,       1.45, '--hand-four',           'rare'),
  row('full_house',     'Full House',      '⌂',  3_744,     1.35, '--hand-full-house',     'rare'),
  row('flush_spades',   'Flush ♠',         '♠',  1_277,     1.30, '--hand-flush',          'flush'),
  row('flush_hearts',   'Flush ♥',         '♥',  1_277,     1.30, '--hand-flush',          'flush'),
  row('flush_diamonds', 'Flush ♦',         '♦',  1_277,     1.30, '--hand-flush',          'flush'),
  row('flush_clubs',    'Flush ♣',         '♣',  1_277,     1.30, '--hand-flush',          'flush'),
  row('straight',       'Straight',        '⇒',  10_200,    1.20, '--hand-straight',       'standard'),
  row('three_kind',     'Three of a Kind', '3',  54_912,    1.10, '--hand-three',          'standard'),
  row('two_pair',       'Two Pair',        '2P', 123_552,   1.08, '--hand-two-pair',       'standard'),
  row('one_pair',       'One Pair',        'P',  1_098_240, 1.05, '--hand-one-pair',       'standard'),
]);

/** The rows' own curves before they shared one: [initialTarget,
 *  targetGrowth]. Only used to work out how many hits an old save had. */
const OLD_CURVES: Readonly<Record<string, readonly [number, number]>> = Object.freeze({
  royal_flush: [1, 1.57], straight_flush: [3, 1.80], four_kind: [10, 1.68], full_house: [25, 1.50],
  flush_spades: [50, 1.55], flush_hearts: [50, 1.55], flush_diamonds: [50, 1.55], flush_clubs: [50, 1.55],
  straight: [80, 1.60], three_kind: [150, 1.70], two_pair: [400, 1.85], one_pair: [1500, 2.00],
});

/** Ordered list of groups for UI rendering. */
export const HAND_UPGRADE_GROUPS: ReadonlyArray<{ id: HandUpgradeGroup; title: string; blurb: string }> = Object.freeze([
  { id: 'rare',     title: 'Rare Hands',         blurb: 'Few tier-ups, but each one is a big boost.' },
  { id: 'flush',    title: 'Flush Masters',      blurb: 'One row per suit, a solid boost every tier.' },
  { id: 'standard', title: 'Bread & Butter',     blurb: 'Lots of tier-ups in small steps that keep pace with the rare hands.' },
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
    state = { progress: 0, target: def.initialTarget, valueMult: 1, tier: 0, rebirthCount: 0, curve: CURVE_VERSION };
    bag[rowId] = state;
  } else {
    if (!Number.isFinite(state.target) || state.target < 1) state.target = def.initialTarget;
    if (!Number.isFinite(state.progress) || state.progress < 0) state.progress = 0;
    if (!Number.isFinite(state.valueMult) || state.valueMult < 1) state.valueMult = 1;
    if (!Number.isFinite(state.tier) || state.tier < 0) state.tier = 0;
    if (!Number.isFinite(state.rebirthCount as number) || (state.rebirthCount ?? 0) < 0) {
      state.rebirthCount = 0;
    }
    if (state.curve === 2 || state.curve === 3) {
      // Same curve, but more hits a tier (Dec 2026, docs v19 and v20): tiers stay, and the
      // bar in progress is measured against its new length.
      state.target = def.initialTarget;
      for (let i = 0; i < state.tier; i++) state.target = nextTarget(state.target, def.targetGrowth);
      state.progress = Math.min(state.progress, state.target - 1);
      state.curve = CURVE_VERSION;
    } else if (state.curve !== CURVE_VERSION) toSharedCurve(state, def);
  }
  return state;
}

/**
 * Move a row saved under its own old curve onto the shared one: work out how
 * many hits it had, replay them, and keep whichever multiplier is higher so
 * no hand ever pays less than it did. (A row that kept its old multiplier
 * carries on growing from there.)
 */
function toSharedCurve(st: HandUpgradeRowState, def: HandUpgradeRowDef): void {
  const [first, growth] = OLD_CURVES[def.id] ?? [def.initialTarget, def.targetGrowth];
  // A Royal Flush target stuck at 1 is an even older bug: every hit was a
  // tier and grew the payout, so that multiplier isn't kept.
  const stuck = st.tier >= 2 && st.target <= 1;
  const passed = stuck ? st.tier : st.tier > 0 ? Math.max(st.tier, Math.round((st.target - first) / (growth - 1))) : 0;
  const hits = passed + st.progress;
  const kept = stuck ? 1 : st.valueMult;
  st.progress = 0;
  st.target = def.initialTarget;
  st.valueMult = 1;
  st.tier = 0;
  st.curve = CURVE_VERSION;
  addHits(st, def, hits);
  st.valueMult = Math.max(st.valueMult, kept);
}

/** Normalise every saved row (and move old ones onto the shared curve).
 *  Call once after loading a save. */
export function repairRows(bag: Record<string, HandUpgradeRowState>): void {
  for (const id of Object.keys(bag)) if (ROW_BY_ID[id]) ensureRow(bag, id);
}

/** The target after `target`. Always grows by at least 1, or a small one
 *  could round back to itself and tier up on every single hit. */
function nextTarget(target: number, growth: number): number {
  return Math.max(target + 1, Math.round(target * growth));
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
    st.target = nextTarget(st.target, tg);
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

/**
 * A cash-out takes most of every row's tiers: each keeps `keep` of them
 * (0.2 = a fifth), and any part tier left over becomes progress toward the
 * next. Rows share one curve, so they stay level with each other. A row
 * ahead of its tier (from an old save) loses its lead in proportion.
 */
export function fadeRows(bag: Record<string, HandUpgradeRowState>, keep: number): void {
  for (const id of Object.keys(bag)) {
    const def = ROW_BY_ID[id];
    if (!def) continue;
    const st = ensureRow(bag, id);
    if (st.tier <= 0) continue;    // still on its first bar: nothing to take
    const kept = Math.min(st.tier, st.tier * Math.max(0, keep));
    const tier = Math.floor(kept + 1e-9);
    st.valueMult = Math.pow(st.valueMult, tier / st.tier);
    st.tier = tier;
    st.target = def.initialTarget;
    for (let i = 0; i < tier; i++) st.target = nextTarget(st.target, def.targetGrowth);
    st.progress = Math.min(st.target - 1, Math.floor(Math.max(0, kept - tier) * st.target));
  }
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
  /** Achievement and set bonuses on this row's hand type, times the
   *  achievements' all-payouts bonus (1 = none). */
  achievementMult: number;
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
    // Flat dollars: the row's multiplier below doesn't scale them.
    v += ctx.pairMasterBonus / effectiveRowMult(st);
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
  v *= ctx.achievementMult;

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
