/** The top bar's little 8x8 pictures (Hud.ts, CashBox.ts). One letter = one pixel. */
const ART = {
  coin: ['..yyyy..', '.yYYYYy.', 'yYYddYYo', 'yYdYYYYo', 'yYYddYYo', 'yYYYYdYo', '.yYddYo.', '..oooo..'],
  heart: ['........', '.cc.cc..', 'ccccccc.', 'ccccccc.', '.ccccc..', '..ccc...', '...c....', '........'],
  crown: ['........', 's..s..s.', 's.sSs.s.', 'sSSSSSs.', 'sSSSSSs.', '.sssss..', '.SSSSS..', '........'],
  bolt: ['....gg..', '...gg...', '..gg....', '.gggggg.', '...gg...', '..gg....', '.gg.....', '........'],
  fire: ['...r....', '..rr.r..', '.rrorr..', '.roorrr.', 'rrooyor.', 'royyyor.', '.ryyyr..', '..rrr...'],
  star: ['...mm...', '...mm...', 'mmmmmmmm', '.mmmmmm.', '..mmmm..', '.mmmmmm.', '.mm..mm.', 'mm....mm'],
  table: ['........', '........', '.ffffff.', 'fFFFFFFf', 'fFFFFFFf', '.ffffff.', '.w....w.', '.w....w.'],
} as const;
export type HudIcon = keyof typeof ART;

const INK: Record<string, string> = {
  y: '#ffe9a8', Y: '#f0c674', d: '#8a5a14', o: '#c98a35', c: '#5fb7c9', s: '#8f9aa6', S: '#e3e9ee',
  g: 'var(--lit, #5dff9a)', r: '#e8552a', m: '#8fe0b0', f: '#a9742a', F: '#2f8a5f', w: '#8a5a2c',
};

const NS = 'http://www.w3.org/2000/svg';
/** Sized by CSS (.fx-ic). */
export function hudIcon(name: HudIcon): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', `fx-ic fx-ic--${name}`);
  svg.setAttribute('viewBox', '0 0 8 8');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  ART[name].forEach((row, y) => [...row].forEach((c, x) => {
    if (c === '.') return;
    const px = document.createElementNS(NS, 'rect');
    // (A hair over one pixel, so no gaps show between them when scaled.)
    for (const [k, v] of Object.entries({ x, y, width: 1.03, height: 1.03 })) px.setAttribute(k, String(v));
    px.style.fill = INK[c]!;
    svg.appendChild(px);
  }));
  return svg;
}
