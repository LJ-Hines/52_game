/**
 * Pay Tables — unlocked by finding the whole Hands collection.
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

/** True from the first time every hand in the collection was found, for good. */
export function payTablesUnlocked(s: GameState): boolean {
  return s.collectionLaps > 0;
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

type Result = { ok: true } | { ok: false; reason: string };

/** Cut a hand by 10% (gives a point), or undo the cut (takes one back). */
export function setPayCut(s: GameState, tableId: number, hand: HandType, cut: boolean): Result {
  if (!payTablesUnlocked(s)) return { ok: false, reason: 'Find every hand in the collection to unlock pay tables' };
  const v = paySteps(s, tableId, hand);
  if (cut) {
    if (v === -1) return { ok: true };
    if (v > 0) return { ok: false, reason: 'Take the points off this hand first' };
    write(s, tableId, hand, -1);
    return { ok: true };
  }
  if (v !== -1) return { ok: true };
  if (payPoints(s, tableId).free < 1) return { ok: false, reason: 'That point is in use: take a point off another hand first' };
  write(s, tableId, hand, 0);
  return { ok: true };
}

/** Put one free point (+10%) on a hand. */
export function addPayPoint(s: GameState, tableId: number, hand: HandType): Result {
  if (!payTablesUnlocked(s)) return { ok: false, reason: 'Find every hand in the collection to unlock pay tables' };
  const v = paySteps(s, tableId, hand);
  if (v === -1) return { ok: false, reason: 'This hand is cut on this table' };
  if (v >= PAY_MAX) return { ok: false, reason: `This hand is at its most: +${Math.round(PAY_MAX * PAY_STEP * 100)}%` };
  if (payPoints(s, tableId).free < 1) return { ok: false, reason: 'No free points: cut a hand by 10% to get one' };
  write(s, tableId, hand, v + 1);
  return { ok: true };
}

/** Take one point back off a hand. */
export function removePayPoint(s: GameState, tableId: number, hand: HandType): Result {
  const v = paySteps(s, tableId, hand);
  if (v <= 0) return { ok: false, reason: 'No points on this hand' };
  write(s, tableId, hand, v - 1);
  return { ok: true };
}

/** Back to the standard pay table. */
export function resetPayTable(s: GameState, tableId: number): void {
  delete s.payTables[String(tableId)];
  s.markChanged();
}
