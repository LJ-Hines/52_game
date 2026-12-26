/**
 * BuyAllButton — "BUY ALL · 14 / $4.2M": buys the decks and Multi-Hand the
 * selected table can afford, cheap decks first (game/buyAll.ts). Used by the Quick Shop and the
 * Shop tab, right by the table picker. It never hides, so nothing under it
 * moves; with nothing affordable it's greyed out.
 */
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import { buyAllText, planBuyAll, type BuyAllPlan } from '../game/buyAll';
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
  const el = h('button', {
    class: 'fx-buyall', type: 'button',
    onClick: () => { purchases.buyAllForTable(); },
  }, label, price, what) as HTMLButtonElement;

  const put = (n: HTMLElement, text: string): void => { if (n.textContent !== text) n.textContent = text; };
  function sync(): void {
    const p = planBuyAll(state, purchases);
    put(price, p.count ? formatMoney(p.cost) : '');
    put(what, p.count ? buyAllText(p) : 'No decks or Multi-Hand to buy yet');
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
