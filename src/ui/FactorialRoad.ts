/**
 * The Road to 52! on PC (phones: FactorialClimb.ts): the Hall of Fame's third board. Shows how little of 52!
 * all the players together have found:
 *
 *   the scene    a road at night: us at this end, 52! on the horizon
 *   the bar      drawn to scale, so it looks empty (that is the point)
 *   the squares  one per digit of 52!, each worth ten times the last, so
 *                there is something that does fill up
 */
import {
  DECK_ORDERS, LANDMARKS, ROAD_SQUARES,
  landmarkSquare, nextSquareAt, percentFound, roadPosition, timesThinnerThanProton,
} from '../game/factorial';
import { h } from '../utils/dom';
import { boxTag } from './tagBox';

/** `total` is everyone's unique shuffles; `stage` is where the scene goes. */
export function roadParts(total: number, stage: { el: HTMLElement; act: HTMLElement }): HTMLElement[] {
  if (!stage.act.firstChild) stage.act.append(scene(), h('h2', { class: 'fx-fame__title' }, 'THE ROAD TO 52!'));
  return [stage.el, barBox(total), squaresBox(total)];
}

const NS = 'http://www.w3.org/2000/svg';
function draw(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Drawn 360 x 160; the middle 175 x 115 is always in view. */
function scene(): SVGElement {
  const svg = draw('svg', { class: 'fx-trip__view', viewBox: '0 0 360 160', preserveAspectRatio: 'xMidYMid slice', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' });
  const rect = (x: number, y: number, width: number, height: number, fill: string, cls = ''): SVGElement => draw('rect', { x, y, width, height, fill, class: cls });
  const HORIZON = 84;
  svg.append(rect(0, 0, 360, 160, '#0d1230'), rect(0, 40, 360, 50, '#1a1a44'), rect(0, 62, 360, 30, '#33205a'), rect(0, 75, 360, 20, '#5a2a5e'));
  // Stars, scattered the same way every time.
  for (let i = 0; i < 46; i++) svg.append(rect((i * 73 + 17) % 360, (i * 29 + i * i) % 66, i % 7 ? 1 : 2, i % 7 ? 1 : 2, i % 3 ? '#8f8fc4' : '#fff1c4'));
  // Hills, then the ground in bands that get wider as they get nearer.
  for (let x = 0; x < 360; x += 6) {
    const up = Math.round(5 + 4 * Math.sin(x / 19) + 3 * Math.sin(x / 7));
    svg.append(rect(x, HORIZON - up, 6, up, '#1a1230'));
  }
  const half = (y: number): number => 2 + (y - HORIZON) * .95;
  svg.append(rect(0, HORIZON, 360, 76, '#1d3a2c'));
  for (let y = HORIZON, band = 0; y < 160; band++) {
    const tall = 2 + Math.floor(band * 1.3);
    if (band % 2) svg.append(rect(0, y, 360, tall, '#234734'));
    for (let row = y; row < Math.min(160, y + tall); row += 2) {
      const w = half(row), edge = Math.max(1, w * .07);
      svg.append(rect(180 - w, row, w * 2, 2, '#2b2733'), rect(180 - w, row, edge, 2, '#c98a35'), rect(180 + w - edge, row, edge, 2, '#c98a35'));
      if (band % 2) svg.append(rect(180 - w * .035, row, Math.max(1, w * .07), 2, '#fff1c4'));
    }
    y += tall;
  }
  // The landmarks, as signs along the road: the nearest is the biggest.
  LANDMARKS.slice(0, 4).forEach((m, i) => {
    const y = [131, 112, 99, 91][i]!, size = [20, 13, 8, 5][i]!, x = 180 + (i % 2 ? -1 : 1) * (half(y) + size * (i ? 1.4 : .9));
    svg.append(rect(x - size * .07, y - size * .7, Math.max(1, size * .14), size * .7, '#8a5a2c'),
      rect(x - size / 2, y - size * 1.5, size, size * .9, '#f0c674'), rect(x - size / 2 + 1, y - size * 1.5 + 1, size - 2, size * .9 - 2, '#14100d'));
    if (size > 8) svg.append(draw('text', { x, y: y - size * .82, 'text-anchor': 'middle', 'font-size': size * .72, fill: '#dfe9cf' }, m.icon));
  });
  // Where we're going.
  svg.append(rect(165, 76, 2, 9, '#8a5a2c'), rect(193, 76, 2, 9, '#8a5a2c'), rect(155, 57, 50, 20, '#f0c674'), rect(157, 59, 46, 16, '#3a0c16'),
    draw('text', { x: 181, y: 72, 'text-anchor': 'middle', 'font-size': 12, class: 'fx-trip__sign' }, '52!'));
  // Us: a card on two legs.
  svg.append(rect(173, 131, 3, 5, '#160c08'), rect(184, 131, 3, 5, '#160c08'), rect(169, 110, 22, 22, '#160c08'), rect(171, 112, 18, 18, '#fbf3e2'),
    draw('text', { x: 180, y: 126, 'text-anchor': 'middle', 'font-size': 14, fill: '#c22a40' }, '♥'));
  svg.append(rect(144, 95, 72, 12, '#160c08'), rect(145, 96, 70, 10, '#8fe0b0'), draw('text', { x: 180.5, y: 103.5, 'text-anchor': 'middle', 'font-size': 5.5, class: 'fx-trip__here' }, 'WE ARE HERE'));
  return svg;
}

function barBox(total: number): HTMLElement {
  const pct = percentFound(total);
  // The zeros are dimmed so the digits that count can be found at all.
  const lead = /^[0.]*/.exec(pct)![0];
  return h('div', { class: 'fx-tagbox fx-road fx-trip__far fx-part' },
    boxTag('HOW FAR WE\'VE GOT', 'small'),
    h('b', { class: 'fx-pool__value' }, total.toLocaleString('en-US')),
    h('span', { class: 'fx-trip__label' }, 'different decks found, out of'),
    h('span', { class: 'fx-road__goal' },
      ...DECK_ORDERS.toLocaleString('en-US').split(/(?<=,)/).flatMap((part) => [part, h('wbr', {})])),
    h('div', {
      class: 'fx-road__bar', role: 'img',
      aria: { label: 'Progress bar towards 52!, drawn to scale. It looks completely empty.' },
    },
      h('i', { style: { width: `${pct}%` } }),
      h('span', {}, '0'), h('span', {}, '52!')),
    h('span', { class: 'fx-trip__pct' }, h('span', { style: { '--n': String(pct.length + 1) } }, lead, h('b', {}, `${pct.slice(lead.length)}%`))),
    total > 0 ? h('span', { class: 'fx-trip__odds' },
      `If the bar spanned the visible universe, our part would be ${power(timesThinnerThanProton(total))} times thinner than a proton.`) : null,
  );
}

function squaresBox(total: number): HTMLElement {
  const at = roadPosition(total);
  const full = Math.floor(at);
  const marks = new Map(LANDMARKS.map((m) => [landmarkSquare(m.at), m]));
  return h('div', { class: 'fx-tagbox fx-trip__digits fx-part' },
    boxTag(`${full} OF ${ROAD_SQUARES} SQUARES`, 'small'),
    h('span', { class: 'fx-trip__label' }, full < ROAD_SQUARES ? `Each is ×10 the last. Next: ${bigNumber(nextSquareAt(total))}` : 'Every square is full.'),
    h('div', {
      class: 'fx-road__squares', role: 'img',
      aria: { label: `${full} of ${ROAD_SQUARES} squares filled. Each takes ten times as many shuffles as the one before.` },
    }, ...Array.from({ length: ROAD_SQUARES }, (_, i) => h('i', {
      class: marks.has(i + 1) ? 'is-mark' : '',
      style: { '--fill': `${Math.max(0, Math.min(1, at - i)) * 100}%` },
    }))),
    h('ol', { class: 'fx-road__marks' }, ...LANDMARKS.map((m) => h('li', { class: total >= m.at ? 'is-done' : '' },
      h('i', { aria: { hidden: 'true' } }, total >= m.at ? '✓' : m.icon),
      h('span', {}, m.text),
      h('b', {}, `Square ${landmarkSquare(m.at)}`)))),
  );
}

/** 1.6 × 10^20, or the plain number while it is short. */
export function power(n: number): string {
  if (n < 1e6) return Math.max(1, Math.round(n)).toLocaleString('en-US');
  const [mant, exp] = n.toExponential(1).split('e+');
  return `${mant} × 10^${exp}`;
}

export function bigNumber(n: number): string {
  return n < 1e15 ? n.toLocaleString('en-US') : power(n);
}
