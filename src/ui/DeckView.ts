/**
 * A saved shuffle from the Archive, laid out in full (styles/deck-view.css).
 *
 *   deckLayout       the 52 cards on felt, each scoring hand on a strip of its
 *                    own colour, and a button per hand that lights it up
 *   openShuffleModal the window behind VIEW
 */
import { Card } from '../core/Card';
import { HandDetector } from '../core/HandDetector';
import { SUIT_SYMBOL } from '../core/types';
import type { HandType, ScoredHand } from '../core/types';
import { type ShuffleRecord, decodeDeck } from '../game/uniqueShuffle';
import { formatMoney } from '../utils/format';
import { h } from '../utils/dom';
import { showText } from './Ask';
import { handColor } from './handColors';
import { popWindow } from './paneKit';
import { boxTag, tagBox } from './tagBox';

/** Names short enough for three cards' width on a phone. */
const NAME: Partial<Record<HandType, string>> = {
  'Three of a Kind': '3 of a Kind',
  'Four of a Kind': '4 of a Kind',
};

/** "2 Jan 2027, 3:41 am", in the player's own format. */
export const dealtAt = (rec: ShuffleRecord): string =>
  new Date(rec.ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The card that carries a hand's name: its first. A hand that runs on to the
 *  next row (rows are `cols` wide) is named where it has the most room, and by
 *  the end of the row (`end`) when that is too short both sides. */
function nameAt(hand: ScoredHand, cols: number): { card: number; end: boolean } {
  const left = cols - (hand.start % cols);
  if (left >= Math.min(3, hand.cardCount)) return { card: hand.start, end: false };
  if (hand.cardCount - left >= 3) return { card: hand.start + left, end: false };
  return { card: hand.start + left - 1, end: true };
}

/** The hands are found again in the saved deck, without the player's upgrades:
 *  the amounts are each hand's base pay. Pressing a hand, in the list or on the
 *  felt, dims every other card; pressing it again brings them back. */
export function deckLayout(rec: ShuffleRecord, emptyText = 'No scoring hands in this deck.'): { deck: HTMLElement; hands: HTMLElement; count: number } {
  const cards = decodeDeck(rec.encoded).map((c) => new Card(c.suit, c.rank));
  const found = new HandDetector().detect(cards).hands;
  const handOf = new Map<number, ScoredHand>();
  for (const hand of found) for (let k = 0; k < hand.cardCount; k++) handOf.set(hand.start + k, hand);

  let lit: number | null = null;
  const press = (start: number): void => {
    lit = lit === start ? null : start;
    deck.classList.toggle('is-picking', lit !== null);
    for (const el of spots) el.classList.toggle('is-lit', lit !== null && el.dataset.hand === String(lit));
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.hand === String(lit)));
  };

  const spots = cards.map((c, i) => {
    const hand = handOf.get(i);
    const red = c.suit === 'Hearts' || c.suit === 'Diamonds';
    const name = (cols: number, cls: string): HTMLElement | null => {
      const at = hand && nameAt(hand, cols);
      return at?.card === i ? h('small', { class: `fx-deal__name ${cls}${at.end ? ' is-end' : ''}` }, NAME[hand!.type] ?? hand!.type) : null;
    };
    return h('span', {
      class: 'fx-deal__spot' + (hand ? ' is-hand' : '') + (hand?.start === i ? ' is-first' : ''),
      dataset: hand ? { hand: String(hand.start) } : {},
      style: hand ? { '--acc': handColor(hand.type) } : {},
      title: `${c.rank}${SUIT_SYMBOL[c.suit]}, card ${i + 1}${hand ? `, part of a ${hand.type}` : ''}`,
    },
      // Phones lay out 13 to a row, PCs 26: each needs the name in its own place.
      name(13, 'is-phone'), name(26, 'is-pc'),
      h('span', { class: `fx-deal__card${red ? ' is-red' : ''}` }, h('b', {}, c.rank), h('i', {}, SUIT_SYMBOL[c.suit])));
  });
  const deck = h('div', { class: 'fx-deal__deck' }, ...spots);
  deck.addEventListener('click', (e) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>('[data-hand]');
    if (on) press(Number(on.dataset.hand));
  });

  const buttons = [...found].sort((a, b) => b.score - a.score).map((hand) => h('button', {
    class: 'fx-deal__hand', type: 'button',
    dataset: { hand: String(hand.start) },
    style: { '--acc': handColor(hand.type) },
    aria: { pressed: 'false' },
    onClick: () => press(hand.start),
  }, h('span', {}, NAME[hand.type] ?? hand.type), h('b', {}, `+${formatMoney(hand.score)}`)));
  const hands = buttons.length
    ? h('div', { class: 'fx-deal__hands', role: 'group', aria: { label: 'Hands in this deck' } }, ...buttons)
    : h('p', { class: 'fx-deal__none' }, emptyText);

  return { deck, hands, count: buttons.length };
}

/** The window behind VIEW. `art` is the picture of its best hand, if any.
 *  ✕, CLOSE, Esc or the backdrop closes it. */
export function openShuffleModal(rec: ShuffleRecord, emblem: string, art: HTMLElement | null): void {
  const previousFocus = document.activeElement as HTMLElement | null;
  const { deck, hands, count } = deckLayout(rec);
  const moment = rec.momentId?.replace(/_/g, ' ').toUpperCase();

  const copy = h('button', {
    class: 'fx-modal__cancel fx-deal__copy', type: 'button',
    onClick: async () => {
      try {
        await navigator.clipboard.writeText(rec.encoded);
        copy.textContent = 'COPIED!';
        setTimeout(() => { copy.textContent = 'COPY CODE'; }, 1600);
      } catch {
        void showText('SHUFFLE CODE', 'Copy this code to keep or share the shuffle.', rec.encoded);
      }
    },
  }, 'COPY CODE');

  const card = h('div', { class: 'fx-modal__card', role: 'dialog', tabIndex: -1, aria: { modal: 'true', labelledby: 'fx-deal-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, emblem),
      h('h2', { id: 'fx-deal-title' }, rec.bestHand.toUpperCase()),
      h('button', { class: 'fx-browse__close', type: 'button', aria: { label: 'Close' }, onClick: () => close() }, '✕')),
    h('div', { class: 'fx-deal__top' },
      art ? popWindow(art, { kind: 'BEST HAND', ...(moment ? { note: moment } : {}) }) : null,
      tagBox('SHUFFLE PAID', 'gold', h('b', { class: 'fx-deal__paid' }, `+${formatMoney(rec.score)}`)),
      tagBox('DEALT', 'silver', h('b', {}, `Deck ${rec.lineId + 1}`), h('span', {}, dealtAt(rec)))),
    h('section', { class: 'fx-tagbox fx-tagbox--green fx-deal__felt' }, boxTag('ALL 52 CARDS', 'h3'), deck),
    tagBox(count ? `${count} HAND${count === 1 ? '' : 'S'}: PRESS ONE TO LIGHT IT UP` : 'HANDS', 'brass', hands,
      count ? h('p', { class: 'fx-deal__note' }, 'Base pay, before your upgrades.') : null),
    h('div', { class: 'fx-deal__btns' }, copy,
      h('button', { class: 'fx-modal__cancel', type: 'button', onClick: () => close() }, 'CLOSE')));
  const backdrop = h('div', { class: 'fx-modal fx-deal' }, card);

  function close(): void {
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
  // Keys stop here, so none of them change tab, shuffle or close the card behind.
  const onKey = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.body.appendChild(backdrop);
  card.focus({ preventScroll: true });
}
