/**
 * talentArt: the little picture on each talent in the Talent Ledger.
 * Drawn in code with pixelKit on a 24x24 canvas, painted once per talent.
 */
import { h } from '../../utils/dom';
import { C, Pen, type Pt } from './pixelKit';

const SIZE = 24;
const FELT = C.green, FELT_HI = '#4cc47c';

/** A card table seen from the front, `y` = top of the felt. */
function table(p: Pen, y: number): void {
  p.sprite((q) => {
    q.rect(4, y + 7, 3, 7, C.woodDk); q.rect(17, y + 7, 3, 7, C.woodDk);
    q.rect(3, y, 18, 8, C.wood); q.rect(2, y + 1, 20, 6, C.wood);
    q.rect(3, y, 18, 1, C.woodHi);
    q.rect(4, y + 2, 16, 4, FELT); q.rect(4, y + 2, 16, 1, FELT_HI);
  });
}
const plus = (p: Pen, x: number, y: number, c: string = C.gold): void =>
  p.sprite((q) => { q.rect(x + 3, y, 3, 9, c); q.rect(x, y + 3, 9, 3, c); });
const arrowUp = (p: Pen, x: number, y: number, c: string = C.mint): void =>
  p.sprite((q) => { q.poly([[x + 5, y], [x + 10, y + 5], [x, y + 5]] as Pt[], c); q.rect(x + 3, y + 5, 4, 5, c); });
const link = (p: Pen, x: number, y: number): void =>
  p.sprite((q) => {
    q.rect(x + 1, y, 10, 8, C.steel); q.rect(x, y + 1, 12, 6, C.steel);
    q.rect(x + 1, y, 10, 1, C.white); q.rect(x + 1, y + 7, 10, 1, C.steelDk);
    q.g.clearRect(x + 3, y + 3, 6, 2);
  });
function smallCard(p: Pen, x: number, y: number, face: string = C.cream): void {
  p.sprite((q) => { q.rect(x, y, 13, 17, face); q.rect(x, y + 16, 13, 1, C.creamDk); });
}
function sheet(p: Pen, x: number, y: number, w: number, ht: number): void {
  p.sprite((q) => {
    q.rect(x, y, w, ht, C.cream); q.rect(x, y + ht - 1, w, 1, C.creamDk);
    for (let i = y + 4; i < y + ht - 5; i += 3) q.rect(x + 3, i, w - 6, 1, '#a99a82');
  });
}

const DRAW: Record<string, (p: Pen) => void> = {
  more_tables: (p) => { table(p, 8); plus(p, 13, 2); },
  table_upgrades: (p) => { table(p, 9); p.star(12, 7, 6); },
  hand_upgrades: (p) => { smallCard(p, 3, 4); p.suit('Spades', 4, 7); arrowUp(p, 12, 11); },
  house_edge: (p) => p.sprite((q) => {
    q.rect(4, 4, 6, 6, C.gold); q.rect(6, 6, 2, 2, C.goldDk);
    q.rect(14, 14, 6, 6, C.gold); q.rect(16, 16, 2, 2, C.goldDk);
    q.line(17, 4, 5, 18, C.goldHi, 3);
  }),
  seed_money: (p) => p.sprite((q) => {
    q.disc(12, 15, 8, C.green, 6); q.rect(8, 3, 9, 3, C.mint); q.rect(9, 7, 7, 3, C.green); q.rect(8, 6, 9, 2, C.gold);
    q.text('$', 10, 11, C.goldHi);
  }),
  velocity: (p) => p.bolt(5, 2, .7),
  staff_contracts: (p) => {
    sheet(p, 4, 3, 13, 18);
    p.sprite((q) => { q.line(19, 6, 12, 15, C.red, 3); q.rect(11, 17, 2, 2, C.goldHi); q.rect(19, 5, 3, 3, C.gold); });
  },
  head_start: (p) => p.sprite((q) => {
    q.rect(5, 2, 2, 20, C.woodHi);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) q.rect(7 + x * 3, 3 + y * 3, 3, 3, (x + y) % 2 ? C.cream : C.steelDk);
  }),
  marketing: (p) => p.sprite((q) => {
    q.poly([[2, 5], [7, 11], [12, 3], [13, 3], [18, 11], [23, 5], [21, 17], [4, 17]], C.gold);
    q.rect(4, 18, 17, 3, C.goldDk); q.rect(4, 17, 17, 1, C.goldHi);
    q.rect(11, 12, 3, 3, C.red); q.rect(6, 13, 2, 2, C.sky); q.rect(17, 13, 2, 2, C.sky);
  }),
  combo_unlock: (p) => { link(p, 2, 4); link(p, 10, 12); link(p, 6, 8); },
  combo_amp: (p) => { link(p, 2, 13); link(p, 10, 13); arrowUp(p, 7, 2, C.gold); },
  hot_streak: (p) => p.fire(12, 21, 15, 19),
  auto_pit: (p) => {
    sheet(p, 5, 4, 14, 17);
    p.sprite((q) => q.rect(9, 2, 6, 4, C.gold));
    p.line(8, 13, 10, 16, C.green, 2); p.line(10, 16, 15, 10, C.green, 2);
  },
  table_deeds: (p) => p.sprite((q) => {
    q.disc(8, 8, 5, C.gold); q.g.clearRect(7, 7, 3, 3);
    q.line(11, 11, 19, 19, C.gold, 3); q.line(19, 14, 17, 16, C.gold, 2); q.line(21, 17, 20, 18, C.goldDk, 2);
    q.arc(8, 8, 4, .5, .75, C.goldHi, 1);
  }),
  operations: (p) => p.sprite((q) => {
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; q.rect(12 + Math.cos(a) * 8 - 2, 12 + Math.sin(a) * 8 - 2, 4, 4, C.steelDk); }
    q.disc(12, 12, 7, C.steel); q.arc(12, 12, 5.5, .5, .8, C.white, 1);
    q.g.clearRect(10, 10, 5, 5);
  }),
  jackpot_seed: (p) => p.sprite((q) => {
    q.poly([[7, 4], [18, 4], [23, 10], [12.5, 21], [2, 10]], C.sky);
    q.poly([[7, 4], [18, 4], [23, 10], [2, 10]], '#a8dcff');
    q.poly([[9, 10], [16, 10], [12.5, 21]], '#d6f0ff');
  }),
  auto_decks: (p) => {
    p.sprite((q) => { q.rect(8, 2, 13, 17, '#a99a82'); q.rect(6, 3, 13, 17, C.cream); });
    smallCard(p, 3, 5); p.rect(5, 7, 9, 12, C.red);
    for (let y = 0; y < 12; y++) for (let x = 0; x < 9; x++) if ((x + y) % 4 === 0) p.rect(5 + x, 7 + y, 1, 1, C.gold);
  },
  auto_shop: (p) => p.sprite((q) => {
    q.rect(4, 11, 16, 10, C.wood); q.rect(6, 13, 5, 8, C.woodDk); q.rect(13, 13, 5, 4, C.sky);
    for (let i = 0; i < 5; i++) q.rect(2 + i * 4, 4, 4, i % 2 ? 7 : 8, i % 2 ? C.cream : C.red);
  }),
  hand_memory: (p) => {
    smallCard(p, 3, 3, '#cfc2e6'); smallCard(p, 8, 4); p.suit('Hearts', 9, 6);
    p.sprite((q) => { q.line(13, 18, 16, 21, C.mint, 2); q.line(16, 21, 21, 15, C.mint, 2); });
  },
  charm_forge: (p) => p.sprite((q) => {
    q.rect(5, 11, 16, 4, C.steel); q.rect(5, 11, 16, 1, C.white); q.poly([[1, 11], [6, 11], [6, 15]], C.steel);
    q.rect(10, 15, 6, 3, C.steelDk); q.rect(7, 18, 12, 3, C.steelDk);
    q.rect(12, 6, 2, 3, '#ffe07a'); q.rect(8, 4, 2, 2, C.orange); q.rect(17, 3, 2, 3, C.orange);
  }),
  keep_table: (p) => p.sprite((q) => {
    q.rect(1, 6, 13, 11, C.orange); q.rect(1, 6, 13, 1, '#ffb27a'); q.rect(15, 9, 7, 8, C.gold); q.rect(17, 11, 4, 3, C.sky);
    q.disc(6, 18, 2, C.steelDk); q.disc(18, 18, 2, C.steelDk);
    q.pip('Spades', 5, 9, C.cream);
  }),
  auto_tables: (p) => {
    table(p, 11);
    p.sprite((q) => { q.rect(5, 6, 15, 2, C.sky); q.poly([[6, 2], [6, 12], [1, 7]], C.sky); q.poly([[18, 2], [18, 12], [23, 7]], C.sky); });
  },
  auto_upgrades: (p) => p.sprite((q) => {
    q.line(5, 19, 14, 9, C.woodHi, 3);
    q.poly([[9, 4], [14, 2], [22, 10], [19, 14]], C.steel); q.line(13, 3, 20, 10, C.white);
  }),
  auto_tips: (p) => p.sprite((q) => {
    q.rect(6, 3, 12, 3, C.woodHi); q.rect(5, 7, 14, 14, '#bfe3ee'); q.rect(6, 6, 12, 1, '#bfe3ee');
    q.rect(6, 12, 12, 8, C.gold); q.rect(6, 14, 12, 1, C.goldDk); q.rect(6, 17, 12, 1, C.goldDk); q.rect(11, 12, 1, 8, C.goldDk);
    q.rect(7, 8, 2, 4, C.white);
  }),
};

const painted = new Map<string, HTMLCanvasElement>();
/** The talent's picture, or null if it has none (its plain symbol shows). */
export function talentArt(id: string): HTMLCanvasElement | null {
  const draw = DRAW[id];
  if (!draw) return null;
  let src = painted.get(id);
  if (!src) {
    src = document.createElement('canvas');
    src.width = src.height = SIZE;
    draw(new Pen(src.getContext('2d')!));
    painted.set(id, src);
  }
  const el = h('canvas', { class: 'fx-tl__art', aria: { hidden: 'true' } }) as HTMLCanvasElement;
  el.width = el.height = SIZE;
  el.getContext('2d')!.drawImage(src, 0, 0);
  return el;
}
