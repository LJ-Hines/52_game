/**
 * The Hall of Fame's pieces (panels/LeaderboardPanel.ts, styles/fame.css):
 *
 *   the stage   velvet, spotlights and bulbs, with a trophy for the top three
 *   YOUR box    your place, and how far it is to the next player up
 */
import { h } from '../utils/dom';
import type { Ranked } from './podium';
import { attachMarquee } from './Marquee';
import { boxTag } from './tagBox';

/** One letter = one pixel: outline, shine, metal, shade (colours in fame.css). */
const CUP = [
  '..dddddddddd..', '..dwyyyyyyod..', 'dddwyyyyyyoddd', 'd.dwyyyyyyod.d', 'd.dwyyyyyyod.d', 'd.dwyyyyyyod.d', 'ddddyyyyyodddd',
  '...dwyyyyod...', '....dyyyod....', '.....dyod.....', '......dd......', '.....dyyd.....', '...ddyyyodd...', '...dddddddd...',
];
const NS = 'http://www.w3.org/2000/svg';

function trophy(): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'fx-fame__cup');
  svg.setAttribute('viewBox', `0 0 ${CUP[0]!.length} ${CUP.length}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  CUP.forEach((row, y) => {
    // One strip per run of a colour.
    for (const run of row.matchAll(/([dwyo])\1*/g)) {
      const px = document.createElementNS(NS, 'rect');
      // (A hair over, so no gaps show between them when scaled.)
      for (const [k, v] of Object.entries({ x: run.index, y, width: run[0].length + .03, height: 1.03 })) px.setAttribute(k, String(v));
      px.style.fill = `var(--cup-${run[1]})`;
      svg.appendChild(px);
    }
  });
  return svg;
}

/** An empty stage with its ring of bulbs. Fill `act`; call `off` when done. */
export function bulbStage(cls = ''): { el: HTMLElement; act: HTMLElement; off: () => void } {
  const act = h('div', { class: 'fx-fame__act' });
  const el = h('div', { class: `fx-fame__stage ${cls}`.trim() }, act);
  return { el, act, off: attachMarquee(el) };
}

export const beams = (): HTMLElement => h('div', { class: 'fx-fame__beams', aria: { hidden: 'true' } }, h('i', {}), h('i', {}), h('i', {}));

/** What goes on the stage. A place nobody holds yet is an open seat. */
export function stageContents(top: Ranked[]): Node[] {
  return [
    beams(),
    h('h2', { class: 'fx-fame__title' }, 'HALL OF FAME'),
    winners(top),
  ];
}

/** The top three with their trophies. */
export const winners = (top: Ranked[]): HTMLElement =>
  h('div', { class: 'fx-podium fx-fame__podium' }, ...[0, 1, 2].map((i) => {
    const p = top[i];
    const name = p?.name ?? 'Open seat';
    return h('div', { class: `fx-fame__step fx-fame__step--${i + 1}${p ? '' : ' is-open'}${p?.me ? ' is-me' : ''}` },
      trophy(),
      h('b', { title: name, style: { '--chars': String(name.length) } }, name),
      h('span', {}, p?.value ?? '—'),
      h('div', { class: 'fx-fame__block' }, h('em', {}, String(i + 1))));
  }));

export function youBox(o: {
  rank: number | null;
  name: string;
  value: string;
  /** How far to the next player, or why there is no place yet. */
  note: string;
  /** 0 to 1: how much of the next player's score you have. */
  part: number;
}): HTMLElement {
  return h('div', { class: 'fx-tagbox fx-fame__you' },
    boxTag('YOU', 'small'),
    h('em', {}, o.rank ? `#${o.rank}` : '#—'),
    h('div', {},
      h('b', {}, o.name),
      h('span', {}, o.note),
      o.rank ? h('i', { class: 'fx-fame__bar', aria: { hidden: 'true' } }, h('i', { style: { width: `${Math.min(1, o.part) * 100}%` } })) : null),
    h('strong', {}, o.value));
}
