/**
 * RareHandsList — the side rail's "Recent Rare Hands": the latest Full
 * House-or-better hands from any table, with the five cards, the payout
 * and where/when it landed.
 */
import type { GameState } from '../game/state';
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';
import { handColor } from './handColors';
import { timeAgo } from './RecentHandsList';

const SUIT: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

export function RareHandsList({ state, limit = 6, tableId = null }: { state: GameState; limit?: number; tableId?: number | null }): HTMLElement {
  // At a table: only that table's hands (and no "Table N" on each line).
  const list = (tableId === null ? state.rareHands : state.rareHands.filter((e) => e.tableId === tableId)).slice(0, limit);
  if (!list.length) {
    return h('div', { class: 'fx-rare__empty' },
      h('b', {}, 'NONE YET'),
      h('span', {}, tableId === null
        ? 'Four of a Kinds, Straight Flushes and Royal Flushes show up here.'
        : `No Four of a Kind or better on Table ${tableId} lately. Keep shuffling!`));
  }
  const now = Date.now();
  return h('ul', { class: 'fx-rare' },
    ...list.map((e) => h('li', { class: 'fx-rare__item', style: { '--acc': handColor(e.handType) } },
      h('div', { class: 'fx-rare__top' },
        h('b', { class: 'fx-rare__hand' }, e.handType.toUpperCase()),
        h('span', { class: 'fx-rare__gain' }, `+${formatMoney(e.score)}`),
      ),
      h('div', { class: 'fx-rare__cards', aria: { label: e.cards.join(' ') } },
        ...e.cards.map((c) => {
          const s = c.slice(-1), r = c.slice(0, -1);
          return h('span', { class: 'fx-rare__card' + (s === 'H' || s === 'D' ? ' is-red' : ''), aria: { hidden: 'true' } }, r + (SUIT[s] ?? s));
        })),
      h('span', { class: 'fx-rare__where' }, `${tableId === null ? `Table ${e.tableId} · ` : ''}Deck ${e.lineId + 1} · ${timeAgo(now - e.ts)}`),
    )),
  );
}
