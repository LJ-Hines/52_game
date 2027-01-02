/**
 * productCard — one item of the shop as a card: picture, price tag, name,
 * "now → next", description, and a BUY button, savings bar or lock. Used by
 * the Shop tab, and by the Quick Shop to say what an item does (ItemTip.ts).
 */
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';
import { windowArt } from './art/cardArt';
import { cardInfo, mysteryCard } from './paneKit';
import type { Item } from './shopItems';

const priceText = (n: number, cur: 'cash' | 'chips'): string =>
  cur === 'chips' ? `♟ ${n.toLocaleString()}` : formatMoney(n);

/** `preview`: only to read, so no BUY button. `fresh`: just opened, so it says NEW. */
export function productCard(it: Item, o: { flash?: boolean; preview?: boolean; fresh?: boolean } = {}): HTMLElement {
  if (it.mystery) return mysteryCard(it.id, it.lockReason ?? '');
  const sold = it.state === 'owned' || it.state === 'maxed';
  const price = priceText(it.price, it.currency);
  const pips = it.pips
    ? h('div', { class: 'fx-prod__pips', aria: { label: `Tier ${it.pips.current} of ${it.pips.max}` } },
        ...Array.from({ length: it.pips.max }, (_, i) => h('span', { class: i < it.pips!.current ? 'on' : '' })))
    : null;

  let foot: HTMLElement | null;
  if (it.state === 'locked') {
    foot = h('div', { class: 'fx-prod__lock' }, h('span', { aria: { hidden: 'true' } }, '🔒'), h('span', {}, it.lockReason ?? 'Locked'));
  } else if (sold) {
    foot = h('div', { class: 'fx-prod__sold' }, it.state === 'owned' ? '✓ IN YOUR COLLECTION' : '★ FULLY UPGRADED');
  } else if (it.state === 'buy' && o.preview) {
    foot = null;
  } else if (it.state === 'buy') {
    foot = h('button', { class: 'fx-prod__buy', type: 'button', dataset: { buy: it.id } },
      h('b', {}, it.buyLabel ?? 'BUY'), h('span', {}, price));
  } else {
    foot = h('div', { class: 'fx-prod__save', dataset: { save: it.id } },
      h('span', { class: 'fx-prod__save-bar' }, h('span', { class: 'fx-prod__save-fill' }), h('b', { class: 'fx-prod__save-price' }, price)),
      h('span', { class: 'fx-prod__save-text' }, ''));
  }

  return h('article', {
    class: `fx-prod is-${it.state}${o.flash ? ' is-bought' : ''}`,
    dataset: { id: it.id },
    aria: { label: `${it.title}, ${sold ? (it.state === 'owned' ? 'owned' : 'maxed') : price}` },
  },
    h('div', { class: 'fx-prod__window' },
      ...windowArt(it.id, it.icon),
      pips,
      o.fresh ? h('span', { class: 'fx-prod__new' }, 'NEW') : null,
      !sold ? h('span', { class: 'fx-prod__tag' }, price) : null,
      it.state === 'buy' ? h('span', { class: 'fx-prod__ribbon' }, 'READY') : null,
      sold ? h('span', { class: 'fx-prod__stamp' }, it.state === 'owned' ? 'SOLD' : 'MAXED') : null,
      it.stack ? h('span', { class: 'fx-prod__stack' }, `×${it.stack}`) : null,
    ),
    cardInfo(it.title,
      it.effect ? h('p', { class: 'fx-prod__effect' }, it.effect) : null,
      h('p', { class: 'fx-prod__desc', title: it.desc }, it.desc),
      it.note ? h('p', { class: 'fx-prod__note' }, it.note) : null),
    foot,
  );
}

/** Fill a card's savings bar (its `[data-save]` box) for the money in hand. */
export function syncSaving(el: HTMLElement, it: Item, have: number): void {
  const pct = Math.floor(Math.max(0, Math.min(1, have / Math.max(1, it.price))) * 100);
  (el.firstElementChild!.firstElementChild as HTMLElement).style.width = `${pct}%`;
  const text = `${pct}% · ${priceText(Math.max(0, it.price - have), it.currency)} more`;
  const t = el.lastElementChild as HTMLElement;
  if (t.textContent !== text) t.textContent = text;
}
