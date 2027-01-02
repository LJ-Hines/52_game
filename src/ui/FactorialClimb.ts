/**
 * The Road to 52! on phones, as one page of stops (PC: FactorialRoad.ts).
 *
 * 52! has 68 digits, so there are 68 squares and each takes ten times as many
 * decks as the last. They are dealt out between the landmarks: the stop we are
 * on our way to gets a big box, the others a row each, down to 52! itself.
 */
import { LANDMARKS, ROAD_SQUARES, landmarkSquare, nextSquareAt, roadPosition, type Landmark } from '../game/factorial';
import { milestoneName } from '../game/milestones';
import { h } from '../utils/dom';
import { power } from './FactorialRoad';
import { boxTag } from './tagBox';

/** 12 x 12. One letter = one pixel. */
const ART: Record<Landmark['art'], readonly string[]> = {
  person: ['....ssss....', '....ssss....', '....ssss....', '.....ss.....', '..gggggggg..', '.gggggggggg.', '.gg.gggg.gg.', '.gg.gggg.gg.', '.ss.bbbb.ss.', '....b..b....', '....b..b....', '...kk..kk...'],
  sand: ['............', '........yy..', '.......yyyy.', '........yy..', '............', '...Y........', '..YYY....Y..', '.YYoYY..YYY.', 'YYYYYYYYYoYY', 'YoYYYoYYYYYY', 'ccccccYYoYYY', 'ccccccccccYY'],
  star: ['.....yy.....', '.....yy.....', '....yyyy....', '....yyyy....', 'yyyyywwyyyyy', '.yyywwwwyyy.', '..yyywwyyy..', '...yyyyyy...', '...yyyyyy...', '..yyy..yyy..', '..yy....yy..', '.y........y.'],
  earth: ['....cccc....', '..ccggcccc..', '.cggggggccc.', '.cgggggcccc.', 'ccgggggccggc', 'cccgggcccggc', 'ccccggccgggc', 'cccccgccgggc', '.ccccccccgc.', '.cccggcccc..', '..ccgggccc..', '....cccc....'],
  cards: ['.wwwwww.....', '.wrwrww.....', '.wrrrwwwwww.', '.wwrwwwwwww.', '.wwwwwwwkww.', '.wwwwwwkkkw.', '.wwwwwkkkkkw', '.wwwwwkkkkkw', '.....wwwkww.', '.....wwkkkw.', '.....wwwwww.', '............'],
};
const INK: Record<string, string> = { s: '#f2c79a', g: '#3fae6a', b: '#4d7196', k: '#2b2733', y: '#ffd23a', Y: '#f0c674', o: '#c98a35', w: '#fff6d8', c: '#4aa3d8', r: '#d8304a' };

function art(name: Landmark['art']): HTMLElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('shape-rendering', 'crispEdges');
  ART[name].forEach((row, y) => {
    for (const run of row.matchAll(/([^.])\1*/g)) {
      const px = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      for (const [k, v] of Object.entries({ x: run.index, y, width: run[0].length + .03, height: 1.03, fill: INK[run[1]!]! })) px.setAttribute(k, String(v));
      svg.appendChild(px);
    }
  });
  return h('span', { class: 'fx-climb__art', aria: { hidden: 'true' } }, svg);
}

/** "8.2 billion", or 7.5 × 10¹⁸ once the names run out. */
function amount(n: number): (string | HTMLElement)[] {
  if (n < 1e15) return [milestoneName(n)];
  const [base, exp] = power(n).split('^');
  return [base!, h('sup', {}, exp!)];
}

/** Squares `from + 1` to `to`. */
function squares(from: number, to: number, at: number): HTMLElement {
  return h('div', { class: 'fx-sq', aria: { hidden: 'true' } }, ...Array.from({ length: to - from }, (_, i) => h('i', {
    class: Math.floor(at) === from + i ? 'is-now' : '',
    style: { '--fill': `${Math.max(0, Math.min(1, at - from - i)) * 100}%` },
  })));
}

/** `total` is everyone's unique shuffles. */
export function climbParts(total: number): (HTMLElement | null)[] {
  const at = roadPosition(total);
  const full = Math.floor(at);
  const stops = LANDMARKS.map((m, i) => ({ m, from: i ? landmarkSquare(LANDMARKS[i - 1]!.at) : 0, to: landmarkSquare(m.at) }));
  const next = stops.find((s) => total < s.m.at);
  const count = total.toLocaleString('en-US');
  return [
    h('div', { class: 'fx-shared__count' },
      h('b', { class: 'fx-pool__value', style: { '--chars': String(count.length) } }, count),
      h('span', {}, `decks found. ${full} of ${ROAD_SQUARES} squares filled.`)),
    next ? h('div', { class: 'fx-tagbox fx-climb__next' },
      boxTag('NEXT STOP', 'small'),
      art(next.m.art),
      h('div', {}, h('b', {}, next.m.text), h('span', {}, h('em', {}, ...amount(next.m.at)), ' decks')),
      squares(next.from, next.to, at),
      h('p', {}, h('span', {}, `Square ${full + 1} fills at`), h('em', {}, ...amount(nextSquareAt(total))))) : null,
    h('div', { class: 'fx-tagbox fx-climb__rest' },
      boxTag('EACH SQUARE IS ×10 THE LAST', 'small'),
      h('ol', {}, ...stops.filter((s) => s !== next).map(({ m, from, to }) => {
        const done = total >= m.at;
        return h('li', { class: done ? 'is-done' : m === LANDMARKS[LANDMARKS.length - 1] ? 'is-end' : '' },
          art(m.art),
          h('b', {}, m.text),
          squares(from, to, at),
          h('span', {}, ...(done ? ['✓'] : amount(m.at))));
      }))),
  ];
}
