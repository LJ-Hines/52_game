/**
 * The Road to 52!: the Hall of Fame's third board. Shows how little of 52!
 * all the players together have found:
 *
 *   the bar      drawn to scale, so it looks empty (that is the point)
 *   the squares  one per digit of 52!, each worth ten times the last, so
 *                there is something that does fill up
 */
import {
  DECK_ORDERS, LANDMARKS, ROAD_SQUARES,
  landmarkSquare, nextSquareAt, percentFound, roadPosition, timesThinnerThanProton,
} from '../game/factorial';
import { h } from '../utils/dom';
import { shelf } from './paneKit';

/** `total` is everyone's unique shuffles, or null while there is nothing to show. */
export function roadShelf(total: number | null, waiting: string): HTMLElement {
  return shelf({
    slug: 'fame',
    page: 'road',
    title: 'The Road to 52!',
    blurb: 'A deck can be in 52! different orders. This is how many of them all of us have found, together.',
    body: total === null
      ? h('div', { class: 'fx-board fx-pool' }, h('span', { class: 'fx-pool__label' }, waiting))
      : [barBox(total), squaresBox(total)],
    layout: 'free',
  });
}

function barBox(total: number): HTMLElement {
  const pct = percentFound(total);
  // The zeros are dimmed so the digits that count can be found at all.
  const lead = /^[0.]*/.exec(pct)![0];
  return h('div', { class: 'fx-board fx-pool fx-road' },
    h('b', { class: 'fx-pool__value' }, total.toLocaleString('en-US')),
    h('span', { class: 'fx-pool__label' }, 'deck orders found together, out of'),
    h('span', { class: 'fx-road__goal' },
      ...DECK_ORDERS.toLocaleString('en-US').split(/(?<=,)/).flatMap((part) => [part, h('wbr', {})])),
    h('div', {
      class: 'fx-road__bar', role: 'img',
      aria: { label: 'Progress bar towards 52!, drawn to scale. It looks completely empty.' },
    },
      h('i', { style: { width: `${pct}%` } }),
      h('span', {}, '0'), h('span', {}, '52!')),
    h('span', { class: 'fx-road__pct' }, h('span', {}, lead), h('b', {}, pct.slice(lead.length)), '%'),
    total > 0 ? h('span', { class: 'fx-pool__odds' },
      `If the bar spanned the visible universe, our part would be ${power(timesThinnerThanProton(total))} times thinner than a proton.`) : null,
  );
}

function squaresBox(total: number): HTMLElement {
  const at = roadPosition(total);
  const full = Math.floor(at);
  const marks = new Map(LANDMARKS.map((m) => [landmarkSquare(m.at), m]));
  return h('div', { class: 'fx-board fx-pool fx-road' },
    h('span', { class: 'fx-pool__label' },
      `${full} of ${ROAD_SQUARES} squares filled.${full < ROAD_SQUARES ? ` Next: ${bigNumber(nextSquareAt(total))}` : ''}`),
    h('div', {
      class: 'fx-road__squares', role: 'img',
      aria: { label: `${full} of ${ROAD_SQUARES} squares filled. Each takes ten times as many shuffles as the one before.` },
    }, ...Array.from({ length: ROAD_SQUARES }, (_, i) => h('i', {
      class: marks.has(i + 1) ? 'is-mark' : '',
      style: { '--fill': `${Math.max(0, Math.min(1, at - i)) * 100}%` },
    }))),
    h('span', { class: 'fx-pool__odds' }, 'Each takes 10 times as many as the last.'),
    h('ol', { class: 'fx-road__marks' }, ...LANDMARKS.map((m) => h('li', { class: total >= m.at ? 'is-done' : '' },
      h('i', { aria: { hidden: 'true' } }, total >= m.at ? '✓' : m.icon),
      h('span', {}, m.text),
      h('b', {}, `Square ${landmarkSquare(m.at)}`)))),
  );
}

/** 1.6 × 10^20, or the plain number while it is short. */
function power(n: number): string {
  if (n < 1e6) return Math.max(1, Math.round(n)).toLocaleString('en-US');
  const [mant, exp] = n.toExponential(1).split('e+');
  return `${mant} × 10^${exp}`;
}

function bigNumber(n: number): string {
  return n < 1e15 ? n.toLocaleString('en-US') : power(n);
}
