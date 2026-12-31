/**
 * Pay Tables — unlocked by the first Casino Manager (10 tables).
 *
 * Every table has its own pay table. Cutting a hand there pays it 10% less
 * on that table and gives one point; each point adds +10% to another hand
 * on that table (several points can stack on one hand). Cuts and points
 * multiply with everything else on the table: its charms, Lucky Charms,
 * level and hand upgrades.
 *
 * Steps per hand: -1 = cut (×0.9), 0 = normal, +n = ×(1 + 0.1n).
 * Free points = cuts + collection laps after the first − points placed.
 *
 * Both the unlock and the settings are for good: a cash-out takes the tables
 * away, but each number remembers its pay table, so a new Table 3 opens with
 * the one the last Table 3 had.
 */
import type { GameState } from './state';
import type { HandType } from '../core/types';
import { TRACKED_HANDS } from './handCollection';
import { rewardLaps } from './laps';

export const PAY_STEP = 0.10;
/** Most points one hand can hold on a table. */
export const PAY_MAX = 20;
/** The hands a pay table covers, rarest first. */
export const PAY_HANDS: readonly HandType[] = TRACKED_HANDS;

/** True from the first Casino Manager on, for good. */
export function payTablesUnlocked(s: GameState): boolean {
  return s.payTablesOpen;
}

function rowOf(s: GameState, tableId: number): Partial<Record<HandType, number>> {
  return s.payTables[String(tableId)] ?? {};
}
export function paySteps(s: GameState, tableId: number, hand: HandType): number {
  return rowOf(s, tableId)[hand] ?? 0;
}

/** Cuts made, points placed, and points still free on a table. */
export function payPoints(s: GameState, tableId: number): { cuts: number; placed: number; free: number } {
  let cuts = 0, placed = 0;
  for (const v of Object.values(rowOf(s, tableId))) {
    if (v === -1) cuts++;
    else if (v && v > 0) placed += v;
  }
  return { cuts, placed, free: cuts + rewardLaps(s) - placed };
}

/** A table's pay-table multipliers by hand, or null when it has none. */
export function payMults(s: GameState, tableId: number): Partial<Record<HandType, number>> | null {
  const row = s.payTables[String(tableId)];
  if (!row || !payTablesUnlocked(s)) return null;
  const out: Partial<Record<HandType, number>> = {};
  for (const [hand, v] of Object.entries(row)) if (v) out[hand as HandType] = 1 + PAY_STEP * v;
  return out;
}

/** True when a table's pay table changes anything. */
export function hasPayTable(s: GameState, tableId: number): boolean {
  return Object.values(rowOf(s, tableId)).some((v) => !!v);
}

function write(s: GameState, tableId: number, hand: HandType, v: number): void {
  const key = String(tableId);
  const row = { ...rowOf(s, tableId) };
  if (v) row[hand] = v; else delete row[hand];
  if (Object.keys(row).length) s.payTables[key] = row; else delete s.payTables[key];
  s.markChanged();
}

/** The highest step a hand can reach on a table with the points free there. */
export function payReach(s: GameState, tableId: number, hand: HandType): number {
  const v = paySteps(s, tableId, hand);
  return Math.max(v, Math.min(PAY_MAX, v + payPoints(s, tableId).free));
}

/** The highest step any hand could reach: every other hand cut for its point. */
export function payTop(s: GameState): number {
  return Math.min(PAY_MAX, PAY_HANDS.length - 1 + rewardLaps(s));
}

/** Set a hand's step, as far as the free points go. Returns where it landed. */
export function setPaySteps(s: GameState, tableId: number, hand: HandType, step: number): number {
  const v = paySteps(s, tableId, hand);
  if (!payTablesUnlocked(s)) return v;
  const to = Math.max(-1, Math.min(payReach(s, tableId, hand), Math.round(step)));
  if (to !== v) write(s, tableId, hand, to);
  return to;
}

/** Back to the standard pay table. */
export function resetPayTable(s: GameState, tableId: number): void {
  delete s.payTables[String(tableId)];
  s.markChanged();
}
