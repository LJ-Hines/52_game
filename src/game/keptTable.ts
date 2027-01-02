/**
 * Moving Day: a late talent that brings one table into the next run.
 *
 * The table comes as it stands: decks, level and types, payout upgrade, Multi-Hand, Lucky
 * Slots and the Lucky Charms on it, plus its pay table. It opens the new run
 * as Table 1. The cash-out has to be worth KEEP_TABLE_CHIPS, so quick
 * cash-outs don't move anything.
 *
 * The player picks the table at the cash-out desk; until they do it's the
 * strongest one.
 */
import { perkLevel } from './angelPrestige';
import type { GameState, TableState } from './state';
import { charmMult, tableLevelMult } from './tables';

/** Platinum a cash-out must be worth for a table to come along. */
export const KEEP_TABLE_CHIPS = 3;

export function keepTableOwned(s: GameState): boolean {
  return perkLevel(s.angel.levels, 'keep_table') > 0;
}

/** Rough worth of a table: its decks, times what its level and types pay. */
function strength(t: TableState): number {
  return t.lines.length * tableLevelMult(t.charms.length) * charmMult(t.charms, 'One Pair') * (1 + t.multiHand);
}

/** The table that would come along: the player's pick, or the strongest. */
export function chosenTable(s: GameState): TableState {
  return s.tables.find((t) => t.id === s.keepTableId)
    ?? s.tables.reduce((best, t) => strength(t) > strength(best) ? t : best);
}

/** The table a cash-out right now would bring along, if any. */
export function movingTable(s: GameState): TableState | null {
  return keepTableOwned(s) && s.platinumPending >= KEEP_TABLE_CHIPS ? chosenTable(s) : null;
}

/** Ready a table for its new run as Table 1. */
export function moveTable(s: GameState, t: TableState): TableState {
  // Pay tables are saved by table number: the two tables trade theirs.
  if (t.id !== 1) {
    const mine = s.payTables[t.id], first = s.payTables[1];
    delete s.payTables[t.id]; delete s.payTables[1];
    if (mine) s.payTables[1] = mine;
    if (first) s.payTables[t.id] = first;
  }
  return {
    ...t, id: 1, slot: 0, kept: true, autoOff: false, tips: 0, tipMs: 0, earned: 0, boostUntil: 0,
    lastShuffleGain: 0, bestShuffleGain: 0, lastTopHand: null, lastBestHand: null, lastBestCards: [], lastShuffleAt: 0, ribbonUntil: 0, rushJobAt: 0,
  };
}
