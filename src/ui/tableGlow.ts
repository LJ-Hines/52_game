/**
 * A table glows when the player buys something for it. The glow waits here
 * until the table is next on screen, so one bought from the Shop tab still
 * plays on the way back to the floor. CasinoFloor draws it around the table;
 * GamePanel lights the table's edge while the player is sitting at it.
 */
import type { GameState } from '../game/state';
import { tableTypeColor, type CasinoBonusType } from '../game/casinos';
import { isAutomating } from '../game/gameAudio';

export const GLOW_MS = 1100;

const GOLD = '#ffd86a';
const UPGRADE = 'table_upgrade_';
/** What was bought sets the colour. Decks, Buy All and new tables are gold. */
const COLOR: Record<string, string> = {
  multi_hand: '#7fd4f5',
  flush_2x: '#f09be8', straight_2x: '#f09be8', full_house_2x: '#f09be8',
  lucky_slot: '#86ea9c',
};

/** Table id → colour of the glow it has yet to show. */
const waiting = new Map<number, string>();

export function watchTableGlow(state: GameState): void {
  state.events.on('purchase', ({ kind, tableId }) => {
    // Automation buys all the time: the floor would never stop flashing.
    if (tableId === undefined || isAutomating()) return;
    waiting.set(tableId, kind.startsWith(UPGRADE)
      ? tableTypeColor(kind.slice(UPGRADE.length) as CasinoBonusType)
      : COLOR[kind] ?? GOLD);
  });
  // A new run starts with new tables.
  state.events.on('cashout', () => waiting.clear());
}

/** The glow this table should start now, if any. It is only handed out once. */
export function takeTableGlow(tableId: number): string | null {
  const col = waiting.get(tableId) ?? null;
  waiting.delete(tableId);
  return col;
}
