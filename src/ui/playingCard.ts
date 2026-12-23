import type { Card } from '../core/Card';
import { SUIT_SYMBOL } from '../core/types';
import { h } from '../utils/dom';

/** A face-down card that flips (add .is-up) to show its face. */
export function playingCard(c: Card): HTMLElement {
  const sym = SUIT_SYMBOL[c.suit];
  return h('div', { class: `fx-pcard ${c.isRed ? 'is-red' : 'is-black'}`, aria: { label: 'Face-down card' } },
    h('div', { class: 'fx-pcard__inner' },
      h('div', { class: 'fx-pcard__back' }),
      h('div', { class: 'fx-pcard__face' },
        h('span', { class: 'fx-pcard__corner' }, c.rank, h('br'), sym),
        h('span', { class: 'fx-pcard__suit' }, sym),
        h('span', { class: 'fx-pcard__corner fx-pcard__corner--br' }, c.rank, h('br'), sym),
      ),
    ),
  );
}
