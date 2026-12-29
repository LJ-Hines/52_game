/**
 * TablePicker — "◀ TABLE 2 · LV1 ▶": picks which table the shop's table
 * upgrades (New Deck, Multi-Hand, payouts…) are bought for. Used by the Quick
 * Shop and the Shop tab.
 *
 * The box is a fixed width set by its container, never by its text, so the
 * arrows stay put as you flick between tables.
 *
 * It moves the selected table (state.activeTableId), the same one New Deck
 * has always bought for. While you're sitting at a table it switches the
 * table you're sitting at, like the table header's own arrows.
 */
import { payoutText, type GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import { h } from '../utils/dom';

export function TablePicker(state: GameState, purchases: Purchases): { el: HTMLElement; sync(): void } {
  const step = (dir: -1 | 1): void => {
    const n = state.tables.length;
    if (n < 2) return;
    const i = Math.max(0, state.tables.findIndex((t) => t.id === state.activeTableId));
    const next = state.tables[(i + dir + n) % n]!;
    if (state.floorOpenTableId !== null) purchases.openTable(next.id);
    else purchases.selectTable(next.id);
  };
  const prev = h('button', { class: 'fx-tpick__nav', type: 'button', title: 'Previous table', aria: { label: 'Previous table' }, onClick: () => step(-1) }, '◀') as HTMLButtonElement;
  const next = h('button', { class: 'fx-tpick__nav', type: 'button', title: 'Next table', aria: { label: 'Next table' }, onClick: () => step(1) }, '▶') as HTMLButtonElement;
  const name = h('b', { class: 'fx-tpick__name' }, '');
  const lv = h('span', { class: 'fx-tpick__lv' }, '');
  const sub = h('span', { class: 'fx-tpick__sub' }, '');
  const el = h('div', { class: 'fx-tpick', role: 'group', aria: { label: 'Table to buy for' } },
    prev, h('div', { class: 'fx-tpick__label' }, h('div', { class: 'fx-tpick__top' }, name, lv), sub), next);

  function sync(): void {
    const t = state.activeTable;
    const solo = state.tables.length < 2;
    prev.hidden = next.hidden = solo;
    el.classList.toggle('is-solo', solo);
    const nm = `TABLE ${t.id}`;
    if (name.textContent !== nm) name.textContent = nm;
    const lvl = `LV${t.charms.length + 1}`;
    if (lv.textContent !== lvl) lv.textContent = lvl;
    const bits = [`${t.lines.length}/52`];
    if (t.doubler) bits.push(payoutText(t));
    const sb = bits.join(' · ');
    if (sub.textContent !== sb) sub.textContent = sb;
    const pos = state.tables.findIndex((x) => x.id === t.id) + 1;
    el.title = solo ? '' : `Table ${pos} of ${state.tables.length}`;
  }
  sync();
  return { el, sync };
}
