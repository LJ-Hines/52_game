/**
 * HandBrowser — the window behind BROWSE on the Hands tab: every hand of one
 * type, a page at a time. Hands still to find are empty slots with the cards
 * pencilled in; found ones are real cards on felt.
 * ✕, Esc or the backdrop closes it.
 */
import type { GameState } from '../game/state';
import { HAND_TOTALS, allHandSuitMasks, decodeHand, handsOfType } from '../game/handCollection';
import { RANKS, SUITS, SUIT_SYMBOL } from '../core/types';
import type { HandType, Suit } from '../core/types';
import { h, replaceChildren } from '../utils/dom';
import { handArt } from './art/cardArt';
import { handColor } from './handColors';
import { boxTag, tagBox } from './tagBox';

const PAGE_SIZE = 60;
const fmtInt = (n: number): string => n.toLocaleString('en-US');
const isRed = (s: Suit): boolean => s === 'Hearts' || s === 'Diamonds';
/** Ace high. */
const rankValue = (r: string): number => (r === 'A' ? 99 : (RANKS as readonly string[]).indexOf(r));

/** A hand's cards as you'd read them: what makes the hand comes first (the
 *  pair, the trips), then high to low. */
export function handCards(idx: number): ReturnType<typeof decodeHand> {
  const cards = decodeHand(idx);
  const count = (r: string): number => cards.filter((c) => c.rank === r).length;
  return cards.sort((a, b) => count(b.rank) - count(a.rank) || rankValue(b.rank) - rankValue(a.rank));
}
export function handEl(idx: number): HTMLElement {
  return h('div', { class: 'fx-browse__hand' }, ...handCards(idx).map((c) =>
    h('span', { class: `fx-browse__card${isRed(c.suit) ? ' is-red' : ''}` }, h('b', {}, c.rank), h('i', {}, SUIT_SYMBOL[c.suit]))));
}

export function HandBrowser({ state, type, emblem }: { state: GameState; type: HandType; emblem: string }): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const total = HAND_TOTALS[type];
  let page = 0;
  let suit: Suit | 'all' = 'all';
  /** Browse the hands still to find (default), or the ones found. */
  let mode: 'missing' | 'found' = 'missing';

  // The list only changes with the mode, the suit or a new find, not per page.
  let cacheKey = '';
  let cached: ArrayLike<number> = [];
  function entries(): ArrayLike<number> {
    const set = state.handCollection.found[type] ?? new Set<number>();
    const key = `${mode}|${suit}|${set.size}`;
    if (key === cacheKey) return cached;
    cacheKey = key;
    const masks = allHandSuitMasks();
    const bit = suit === 'all' ? 0 : 1 << SUITS.indexOf(suit);
    if (mode === 'found') {
      // Contains at least one card of the chosen suit.
      cached = bit ? [...set].filter((idx) => (masks[idx]! & bit) !== 0) : [...set];
    } else {
      const all = handsOfType(type);
      const out = new Int32Array(all.length);
      let n = 0;
      for (let i = 0; i < all.length; i++) {
        const idx = all[i]!;
        if (bit && !(masks[idx]! & bit)) continue;
        if (!set.has(idx)) out[n++] = idx;
      }
      cached = out.subarray(0, n);
    }
    return cached;
  }

  // ── The window's parts ──────────────────────────────────────────────
  const count = h('b', {});
  const left = h('span', {});
  const fill = h('span', {});
  const modes = (['missing', 'found'] as const).map((m) => h('button', {
    class: 'fx-browse__pick', type: 'button', dataset: { mode: m },
    onClick: () => { mode = m; page = 0; paint(); },
  }, m === 'missing' ? 'STILL TO FIND' : 'FOUND'));
  const suits = (['all', ...SUITS] as const).map((s) => h('button', {
    class: `fx-browse__pick fx-browse__suit${s !== 'all' && isRed(s) ? ' is-red' : ''}`, type: 'button', dataset: { suit: s },
    aria: { label: s === 'all' ? 'Any suit' : `With ${s}` },
    onClick: () => { suit = s; page = 0; paint(); },
  }, s === 'all' ? 'ALL' : SUIT_SYMBOL[s]));
  const listTag = boxTag('', 'h3');
  const list = h('div', { class: 'fx-browse__list' });
  const pageNo = h('b', {});
  const arrow = (dir: 1 | -1): HTMLButtonElement => h('button', {
    class: 'fx-browse__arrow', type: 'button', aria: { label: dir > 0 ? 'Next page' : 'Previous page' },
    onClick: () => { page += dir; paint(); },
  }, dir > 0 ? '▶' : '◀') as HTMLButtonElement;
  const prev = arrow(-1), next = arrow(1);
  const pager = h('div', { class: 'fx-browse__pager' }, prev, h('span', { aria: { live: 'polite' } }, h('small', {}, 'PAGE'), pageNo), next);

  function paint(): void {
    const all = entries();
    const found = state.handCollection.found[type]?.size ?? 0;
    const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    page = Math.max(0, Math.min(page, pages - 1));

    count.textContent = `${fmtInt(found)} / ${fmtInt(total)}`;
    left.textContent = found >= total ? 'Every one found!' : `${fmtInt(total - found)} still to find`;
    fill.style.width = `${found <= 0 ? 0 : Math.max(1, (found / total) * 100)}%`;
    for (const b of modes) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    for (const b of suits) b.setAttribute('aria-pressed', String(b.dataset.suit === suit));

    const withSuit = suit === 'all' ? '' : ` WITH ${SUIT_SYMBOL[suit]}`;
    listTag.textContent = `${fmtInt(all.length)} ${mode === 'missing' ? 'TO FIND' : 'FOUND'}${withSuit}`;
    list.classList.toggle('is-missing', mode === 'missing');
    const of = suit === 'all' ? '' : ` with ${suit}`;
    const slice = Array.prototype.slice.call(all, page * PAGE_SIZE, (page + 1) * PAGE_SIZE) as number[];
    replaceChildren(list, ...(slice.length ? slice.map(handEl) : [h('p', { class: 'fx-browse__none' },
      mode === 'missing' ? `You've found every ${type}${of}.` : `No ${type}${of} found yet. Keep shuffling!`)]));
    list.scrollTop = 0;

    pageNo.textContent = `${fmtInt(page + 1)} / ${fmtInt(pages)}`;
    pager.hidden = pages === 1;
    prev.disabled = page === 0;
    next.disabled = page >= pages - 1;
  }

  const closeBtn = h('button', { class: 'fx-browse__close', type: 'button', aria: { label: 'Close' }, onClick: () => close() }, '✕');
  const card = h('div', { class: 'fx-modal__card', role: 'dialog', tabIndex: -1, aria: { modal: 'true', labelledby: 'fx-browse-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, emblem),
      h('h2', { id: 'fx-browse-title' }, type.toUpperCase()),
      closeBtn),
    h('div', { class: 'fx-browse__top' },
      h('div', { class: 'fx-prod__window' }, handArt(type)),
      tagBox('FOUND', 'gold', h('div', { class: 'fx-browse__count' }, count, left), h('span', { class: 'fx-browse__bar' }, fill)),
      tagBox('SHOW', 'brass', h('div', { class: 'fx-browse__picks' }, ...modes), h('div', { class: 'fx-browse__picks' }, ...suits))),
    h('section', { class: 'fx-tagbox fx-browse__box' }, listTag, list),
    pager);
  const backdrop = h('div', {
    // Big sets keep one height, so the arrows stay put from page to page.
    class: `fx-modal fx-browse${total > PAGE_SIZE ? ' is-long' : ''}`,
    style: { '--acc': handColor(type) },
  }, card);

  function close(): void {
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
  // Keys stop here: Esc mustn't close the card this was opened from, arrows
  // mustn't change tab and Space mustn't shuffle. Buttons still get their press.
  const onKey = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight' && !next.disabled) { page++; paint(); }
    else if (e.key === 'ArrowLeft' && !prev.disabled) { page--; paint(); }
  };
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  paint();
  requestAnimationFrame(() => card.focus({ preventScroll: true }));
  return backdrop;
}
