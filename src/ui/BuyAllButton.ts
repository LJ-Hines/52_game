/**
 * BuyAllButton — buys the decks and Multi-Hand the selected table can afford,
 * cheap decks first (game/buyAll.ts). Used by the Quick Shop and the Shop tab,
 * right by the table picker.
 *
 *   [cards] BUY ALL   $4.2M      [cards] BUY ALL
 *   12 decks · 2 Multi-Hand      Next: deck at $179M  (greyed, savings bar)
 *
 * It never hides, so nothing under it moves.
 */
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import { buyAllText, nextBuyAll, planBuyAll, type BuyAllPlan } from '../game/buyAll';
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';

/** The button's tooltip, shared with the one on the table itself. */
export function buyAllTitle(p: BuyAllPlan, tableId: number): string {
  return p.count
    ? `Buy for Table ${tableId}: ${buyAllText(p)}. Cheap decks first, then Multi-Hand.`
    : `No decks or Multi-Hand to buy for Table ${tableId} right now`;
}

export function BuyAllButton(state: GameState, purchases: Purchases): { el: HTMLButtonElement; sync(): void } {
  const label = h('b', {}, 'BUY ALL');
  const price = h('span', { class: 'fx-buyall__price' }, '');
  const what = h('span', { class: 'fx-buyall__what' }, '');
  const fill = h('span', {});
  const el = h('button', {
    class: 'fx-buyall', type: 'button',
    onClick: () => { purchases.buyAllForTable(); },
  }, h('span', { class: 'fx-buyall__cards', aria: { hidden: 'true' } }, h('i', {}), h('i', {}), h('i', {})),
    label, price, what, h('span', { class: 'fx-buyall__bar', aria: { hidden: 'true' } }, fill)) as HTMLButtonElement;

  const put = (n: HTMLElement, text: string): void => { if (n.textContent !== text) n.textContent = text; };
  function sync(): void {
    const p = planBuyAll(state, purchases);
    put(price, p.count ? formatMoney(p.cost) : '');
    const next = p.count ? null : nextBuyAll(state, purchases);
    put(what, p.count ? buyAllText(p) : next ? `Next: ${next.what} at ${formatMoney(next.cost)}` : 'Nothing left to buy here');
    const width = next ? `${Math.floor(Math.max(0, Math.min(1, state.cash / Math.max(1, next.cost))) * 100)}%` : '0%';
    if (fill.style.width !== width) fill.style.width = width;
    el.disabled = !p.count;
    const title = buyAllTitle(p, state.activeTableId);
    if (el.title !== title) {
      el.title = title;
      el.setAttribute('aria-label', p.count ? `Buy all, ${formatMoney(p.cost)}. ${title}` : `Buy all. ${title}`);
    }
  }
  sync();
  return { el, sync };
}
