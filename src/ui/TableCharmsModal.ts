/**
 * TableCharmsModal — the Lucky Charms on one table, opened from the table's
 * CHARMS button. Just a look: CHANGE CHARMS goes to the Manage tab, which is
 * where they're put on and taken off.
 */
import type { GameState } from '../game/state';
import { luckySlots } from '../game/challenges';
import { charmsOn } from '../game/luckyCharms';
import { h } from '../utils/dom';
import { charmChip, sortCharms } from './charmChip';

interface Deps { state: GameState; tableId: number; onChange: () => void }

export function TableCharmsModal({ state, tableId, onChange }: Deps): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const on = charmsOn(state, tableId).sort(sortCharms);
  const empty = Math.max(0, luckySlots(state, tableId) - on.length);
  const spare = state.pit.charms.filter((c) => c.tableId === null).length;
  const note = empty && spare ? `You have ${spare} spare ${spare === 1 ? 'charm' : 'charms'} to put on.`
    : empty ? 'Win more charms from Pit Boss Jobs.'
      : 'Every slot is full.';

  const backdrop = h('div', { class: 'fx-modal fx-hire fx-tcharms' },
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-tcharms-title' } },
      h('div', { class: 'fx-modal__bar' }, h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '♣'), h('h2', { id: 'fx-tcharms-title' }, `TABLE ${tableId} · LUCKY CHARMS`)),
      h('div', { class: 'fx-tcharms__slots' },
        ...on.map((c) => charmChip(c, false)),
        ...Array.from({ length: empty }, () => h('div', { class: 'fx-ltable__empty' }, 'EMPTY SLOT'))),
      h('p', {}, note),
      h('div', { class: 'fx-hire__foot' },
        h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => { close(); onChange(); } }, 'CHANGE CHARMS'),
        h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'DONE'),
      ),
    ),
  );

  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
  }
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.code === 'Space') e.stopPropagation();
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => backdrop.querySelector<HTMLElement>('.fx-hire__yes')?.focus({ preventScroll: true }));
  return backdrop;
}
