/** A ranked player and their row, shared by the Hall of Fame, the weekly recap
 *  and the milestone pop-up. The top three stand on ui/WinnersStage.ts. */
import { h } from '../utils/dom';

export interface Ranked {
  name: string;
  /** The score, ready to show. */
  value: string;
  me: boolean;
}

export function rankRow(p: Ranked, rank: number): HTMLElement {
  return h('li', { class: 'fx-ranks__row' + (p.me ? ' is-me' : '') },
    h('span', { class: 'fx-ranks__pos' }, `#${rank}`),
    h('span', { class: 'fx-ranks__name' }, p.name + (p.me ? ' (you)' : '')),
    h('span', { class: 'fx-ranks__val' }, p.value),
  );
}
