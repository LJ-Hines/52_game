/**
 * AutoBuySwitch — the on/off switches for automatic buying, where you play:
 * one for the selected table and one for every table at once, so cash can be
 * saved up for the next table. In the Quick Shop, and (table switch only) in
 * the table's own header. Hidden until an automation talent that spends on
 * tables is learned and switched on. All the
 * tables' switches are on the Automation tab as well (AutomationPanel.ts).
 */
import type { GameState } from '../game/state';
import { autoBuyText, autoBuys, setAutoBuy } from '../game/prestigePerks';
import { h } from '../utils/dom';

const put = (n: HTMLElement, text: string): void => { if (n.textContent !== text) n.textContent = text; };

/** The selected table's switch. */
export function TableAutoSwitch(state: GameState, cls: string): { el: HTMLButtonElement; sync(): void } {
  const name = h('span', {}, '');
  const val = h('em', {}, '');
  const el = h('button', {
    class: `fx-autobuy__btn ${cls}`, type: 'button', hidden: true,
    onClick: () => { const t = state.activeTable; setAutoBuy(state, [t], !!t.autoOff); },
  }, h('i', { aria: { hidden: 'true' } }), name, val) as HTMLButtonElement;
  function sync(): void {
    const show = autoBuys(state);
    el.hidden = !show;
    if (!show) return;
    const t = state.activeTable;
    const on = !t.autoOff;
    put(name, cls ? 'AUTO-BUY' : `TABLE ${t.id}`);
    put(val, on ? 'ON' : 'OFF');
    el.classList.toggle('is-on', on);
    el.setAttribute('aria-pressed', String(on));
    const title = `Auto-buy for Table ${t.id}: ${on ? 'on' : 'off'}. Buys ${autoBuyText(state)} by itself.`;
    if (el.title !== title) { el.title = title; el.setAttribute('aria-label', title); }
  }
  sync();
  return { el, sync };
}

/** The Quick Shop's row: this table, and every table. */
export function AutoBuyRow(state: GameState): { el: HTMLElement; sync(): void } {
  const one = TableAutoSwitch(state, '');
  const val = h('em', {}, '');
  const all = h('button', {
    class: 'fx-autobuy__btn', type: 'button',
    // Any table on: all off. All off: all on.
    onClick: () => { setAutoBuy(state, state.tables, state.tables.every((t) => t.autoOff)); },
  }, h('i', { aria: { hidden: 'true' } }), h('span', {}, 'ALL TABLES'), val) as HTMLButtonElement;
  const what = h('small', {}, '');
  const el = h('div', { class: 'fx-autobuy', role: 'group', aria: { label: 'Auto-buy' }, hidden: true },
    h('b', {}, 'AUTO-BUY'), what, one.el, all);
  function sync(): void {
    const show = autoBuys(state);
    el.hidden = !show;
    if (!show) return;
    one.sync();
    const n = state.tables.filter((t) => !t.autoOff).length;
    const size = state.tables.length;
    all.hidden = size < 2;
    put(val, n === size ? 'ON' : n === 0 ? 'OFF' : `${n}/${size}`);
    put(what, n === 0 ? 'Saving your cash' : autoBuyText(state));
    all.classList.toggle('is-on', n === size);
    all.classList.toggle('is-some', n > 0 && n < size);
    all.setAttribute('aria-pressed', n === size ? 'true' : n === 0 ? 'false' : 'mixed');
    const title = n > 0 ? 'Turn auto-buy off for every table, to save up' : 'Turn auto-buy on for every table';
    if (all.title !== title) { all.title = title; all.setAttribute('aria-label', title); }
  }
  sync();
  return { el, sync };
}
