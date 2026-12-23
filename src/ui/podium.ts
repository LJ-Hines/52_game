/** Top-three podium and ranking rows, shared by the Hall of Fame and the weekly recap. */
import { h } from '../utils/dom';

export interface Ranked {
  name: string;
  /** The score, ready to show. */
  value: string;
  me: boolean;
}

/** First place in the middle, second and third either side. */
export function podium(top: Ranked[]): HTMLElement {
  return h('div', { class: 'fx-podium' },
    ...top.slice(0, 3).map((p, i) => h('div', {
      class: `fx-podium__step fx-podium__step--${i + 1}${p.me ? ' is-me' : ''}`,
    },
      h('span', { class: 'fx-podium__medal', aria: { hidden: 'true' } }, ['♛', '★', '✦'][i]),
      h('b', { class: 'fx-podium__name', title: p.name }, p.name + (p.me ? ' (YOU)' : '')),
      h('span', { class: 'fx-podium__value' }, p.value),
      h('span', { class: 'fx-podium__block' }, `#${i + 1}`),
    )));
}

export function rankRow(p: Ranked, rank: number): HTMLElement {
  return h('li', { class: 'fx-ranks__row' + (p.me ? ' is-me' : '') },
    h('span', { class: 'fx-ranks__pos' }, `#${rank}`),
    h('span', { class: 'fx-ranks__name' }, p.name + (p.me ? ' (you)' : '')),
    h('span', { class: 'fx-ranks__val' }, p.value),
  );
}
