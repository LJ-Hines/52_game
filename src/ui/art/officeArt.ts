/** officeArt: pictures for the signs of the Back Office, the Leaderboard and Stats. */
import { h } from '../../utils/dom';
import { C, Pen } from './pixelKit';

const SIZE = 24;
type Picture = 'chips' | 'book' | 'keep' | 'team' | 'road' | 'recap' | 'card' | 'speaker' | 'list' | 'sliders' | 'disk' | 'wrench';

const DRAW: Record<Picture, (p: Pen) => void> = {
  // Three stacks of platinum chips
  chips: (p) => {
    for (const [x, n] of [[1, 3], [9, 5], [17, 2]] as const) for (let i = 0; i < n; i++) {
      p.sprite((q) => { const y = 19 - i * 4; q.rect(x, y, 6, 3, C.steel); q.rect(x, y, 6, 1, C.white); q.rect(x + 2, y + 1, 2, 2, C.steelDk); });
    }
  },
  // The Talent Ledger, open
  book: (p) => p.sprite((q) => {
    q.rect(1, 5, 22, 15, '#7d3a26');
    q.rect(3, 4, 9, 14, C.cream); q.rect(12, 4, 9, 14, C.cream); q.rect(11, 4, 2, 14, C.creamDk);
    for (const y of [7, 10, 13]) { q.rect(5, y, 5, 1, '#a99a82'); q.rect(14, y, 5, 1, '#a99a82'); }
    q.rect(15, 15, 4, 2, C.green);
  }),
  // A tick over a cross
  keep: (p) => {
    p.sprite((q) => { for (let i = 0; i < 3; i++) q.rect(4 + i * 2, 5 + i * 2, 3, 3, C.mint); for (let i = 0; i < 4; i++) q.rect(10 + i * 2, 7 - i * 2, 3, 3, C.mint); });
    p.sprite((q) => { for (let i = 0; i < 5; i++) { q.rect(8 + i * 2, 13 + i * 2, 2, 2, '#e0525c'); q.rect(16 - i * 2, 13 + i * 2, 2, 2, '#e0525c'); } });
  },
  // Three players, shoulder to shoulder
  team: (p) => {
    for (const [x, y, c] of [[2, 7, C.sky], [16, 7, C.orange], [9, 4, C.mint]] as const) {
      p.sprite((q) => { q.rect(x + 1, y, 4, 4, C.cream); q.rect(x - 1, y + 5, 8, 9, c); });
    }
  },
  // A road to a sign
  road: (p) => {
    p.sprite((q) => { for (let i = 0; i < 12; i++) q.rect(11 - Math.floor(i * .8), 10 + i, 2 + Math.floor(i * .8) * 2, 1, C.steelDk); });
    for (const y of [12, 15, 19]) p.rect(11, y, 2, 2, C.cream);
    p.sprite((q) => { q.rect(6, 2, 12, 6, C.gold); q.rect(8, 4, 8, 2, C.goldDk); });
  },
  // A page of the calendar, with a crown on it
  recap: (p) => p.sprite((q) => {
    q.rect(3, 4, 18, 17, C.cream); q.rect(3, 4, 18, 4, C.red); q.rect(7, 2, 2, 4, C.steel); q.rect(15, 2, 2, 4, C.steel);
    q.rect(7, 15, 10, 3, C.goldDk); q.rect(7, 11, 2, 4, C.goldDk); q.rect(11, 10, 2, 5, C.goldDk); q.rect(15, 11, 2, 4, C.goldDk);
  }),
  // Your name card
  card: (p) => p.sprite((q) => {
    q.rect(1, 5, 22, 15, C.cream); q.rect(1, 5, 22, 3, C.green);
    q.rect(5, 10, 4, 4, C.orange); q.rect(4, 15, 6, 3, C.navyHi);
    for (const y of [11, 14, 17]) q.rect(13, y, 7, 1, C.steelDk);
  }),
  speaker: (p) => {
    p.sprite((q) => { q.rect(2, 9, 5, 6, C.gold); for (let i = 0; i < 5; i++) q.rect(7 + i, 8 - i, 1, 8 + i * 2, C.goldHi); });
    p.sprite((q) => { q.rect(15, 9, 2, 6, C.mint); q.rect(19, 6, 2, 12, C.mint); });
  },
  // Ticks down a list
  list: (p) => p.sprite((q) => {
    q.rect(3, 2, 18, 20, C.cream);
    for (const y of [5, 10, 15]) { q.rect(6, y, 3, 3, C.green); q.rect(11, y + 1, 7, 1, C.steelDk); }
  }),
  sliders: (p) => {
    for (const [y, x] of [[5, 13], [12, 5], [19, 15]] as const) {
      p.sprite((q) => { q.rect(2, y, 20, 2, C.steel); q.rect(x, y - 2, 4, 6, C.orange); });
    }
  },
  disk: (p) => p.sprite((q) => {
    q.rect(3, 3, 18, 18, C.navyHi); q.rect(7, 3, 9, 6, C.steel); q.rect(12, 4, 2, 4, C.navy); q.rect(6, 12, 12, 9, C.cream);
    q.rect(8, 14, 8, 1, C.steelDk); q.rect(8, 17, 8, 1, C.steelDk);
  }),
  wrench: (p) => p.sprite((q) => {
    for (let i = 0; i < 11; i++) q.rect(4 + i, 17 - i, 4, 4, C.steel);
    q.rect(14, 2, 3, 7, C.steel); q.rect(14, 7, 8, 3, C.steel);
  }),
};

export function officeArt(id: Picture): HTMLCanvasElement {
  const el = h('canvas', { aria: { hidden: 'true' } }) as HTMLCanvasElement;
  el.width = el.height = SIZE;
  DRAW[id](new Pen(el.getContext('2d')!));
  return el;
}
