/** officeArt: pictures for the Back Office's own signs (ManagePanel.ts). */
import { h } from '../../utils/dom';
import { C, Pen } from './pixelKit';

const SIZE = 24;
type Picture = 'chips' | 'book' | 'keep';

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
};

export function officeArt(id: Picture): HTMLCanvasElement {
  const el = h('canvas', { aria: { hidden: 'true' } }) as HTMLCanvasElement;
  el.width = el.height = SIZE;
  DRAW[id](new Pen(el.getContext('2d')!));
  return el;
}
