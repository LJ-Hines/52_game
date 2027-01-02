/**
 * pixelKit: a tiny pixel-art pen for the little pictures on cards.
 *
 * Everything is drawn in whole pixels on a small canvas (ART_W x ART_H) that
 * CSS shows at 2x with `image-rendering: pixelated`, so shapes stay crisp and
 * chunky like the casino floor. No image files are involved.
 */
import type { Rank, Suit } from '../../core/types';

export const ART_W = 200;
export const ART_H = 64;

/** Dark outline every sprite gets, so it reads on any backdrop. */
const INK = '#160c08';

export const C = {
  cream: '#fbf3e2', creamDk: '#d8c8ad', red: '#c22a40', black: '#1b1512',
  gold: '#f0c674', goldHi: '#fff1c4', goldDk: '#a8742a',
  wood: '#a0652f', woodHi: '#e2a15a', woodDk: '#5a3416',
  navy: '#2a3d52', navyHi: '#4d7196', orange: '#e57a3c', orangeDk: '#9a4318',
  mint: '#5cd39a', sky: '#6db4e8', plum: '#9b6bc4', white: '#ffffff',
  steel: '#b9c4cf', steelDk: '#6b7885', green: '#2f9e5b', greenDk: '#1c6b3c',
} as const;

const SUIT_BIG: Record<Suit, string[]> = {
  Spades: ['.....#.....', '....###....', '...#####...', '..#######..', '.#########.', '###########', '###########', '####.#.####', '.##..#..##.', '....###....', '...#####...'],
  Hearts: ['..##...##..', '.####.####.', '###########', '###########', '###########', '###########', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....'],
  Diamonds: ['.....#.....', '....###....', '...#####...', '..#######..', '.#########.', '###########', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....'],
  Clubs: ['....###....', '...#####...', '...#####...', '....###....', '.###.#.###.', '###########', '###########', '.###.#.###.', '.....#.....', '....###....', '...#####...'],
};
const SUIT_SMALL: Record<Suit, string[]> = {
  Spades: ['..#..', '.###.', '#####', '#.#.#', '.###.'],
  Hearts: ['.#.#.', '#####', '#####', '.###.', '..#..'],
  Diamonds: ['..#..', '.###.', '#####', '.###.', '..#..'],
  Clubs: ['.###.', '.###.', '#####', '#.#.#', '.###.'],
};

/** 5x7 letters: just the ones the pictures use. */
const FONT: Record<string, string[]> = {
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  N: ['#...#', '##..#', '##..#', '#.#.#', '#..##', '#..##', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  T: ['#..###.', '#.#...#', '#.#...#', '#.#...#', '#.#...#', '#.#...#', '#..###.'], // a "10" that fits a card corner
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '...#.', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  x: ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  '$': ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
  '%': ['##..#', '##..#', '...#.', '..#..', '.#...', '#..##', '#..##'],
  '!': ['.##..', '.##..', '.##..', '.##..', '.##..', '.....', '.##..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
};

export type Pt = readonly [number, number];
export const isRed = (s: Suit): boolean => s === 'Hearts' || s === 'Diamonds';

function newCanvas(): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = ART_W; c.height = ART_H;
  return c.getContext('2d')!;
}
let scratch: { shape: CanvasRenderingContext2D; mask: CanvasRenderingContext2D } | null = null;

export class Pen {
  constructor(readonly g: CanvasRenderingContext2D = newCanvas()) {}

  rect(x: number, y: number, w: number, h: number, c: string): void {
    this.g.fillStyle = c;
    this.g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  /** Filled ellipse (a circle when `ry` is left out). */
  disc(cx: number, cy: number, rx: number, c: string, ry = rx): void {
    for (let y = -Math.floor(ry); y <= ry; y++) {
      const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / ((ry + .4) * (ry + .4)))) + .2);
      this.rect(cx - half, cy + y, half * 2 + 1, 1, c);
    }
  }

  poly(pts: readonly Pt[], c: string): void {
    const ys = pts.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      const xs: number[] = [];
      pts.forEach(([x1, y1], i) => {
        const [x2, y2] = pts[(i + 1) % pts.length]!;
        const m = y + .5;
        if ((y1 <= m) !== (y2 <= m)) xs.push(x1 + ((m - y1) / (y2 - y1)) * (x2 - x1));
      });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = Math.round(xs[i]!);
        this.rect(a, y, Math.max(1, Math.round(xs[i + 1]!) - a), 1, c);
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, c: string, t = 1): void {
    const n = Math.max(1, Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) this.rect(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, t, t, c);
  }

  /** Part of a circle's edge; angles in turns, clockwise from 3 o'clock. */
  arc(cx: number, cy: number, r: number, from: number, to: number, c: string, t = 2): void {
    const n = Math.ceil(r * 7 * Math.abs(to - from)) + 1;
    for (let i = 0; i <= n; i++) {
      const a = (from + ((to - from) * i) / n) * Math.PI * 2;
      this.rect(cx + Math.cos(a) * r - t / 2, cy + Math.sin(a) * r - t / 2, t, t, c);
    }
  }

  bmp(rows: readonly string[], x: number, y: number, c: string, s = 1): void {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] === '#') this.rect(x + i * s, y + j * s, s, s, c);
    });
  }

  text(str: string, x: number, y: number, c: string, s = 1): void {
    for (const ch of str) {
      const rows = FONT[ch];
      if (rows) { this.bmp(rows, x, y, c, s); x += (rows[0]!.length + 1) * s; }
    }
  }

  /** 11x11 suit, scaled up by `s`. */
  suit(s: Suit, x: number, y: number, c: string = isRed(s) ? C.red : C.black, scale = 1): void {
    this.bmp(SUIT_BIG[s], x, y, c, scale);
  }
  pip(s: Suit, x: number, y: number, c: string = isRed(s) ? C.red : C.black): void {
    this.bmp(SUIT_SMALL[s], x, y, c);
  }

  /** Draw `fn` as one sprite: dark outline all round and a hard shadow. */
  sprite(fn: (p: Pen) => void, ink = INK): void {
    scratch ??= { shape: newCanvas(), mask: newCanvas() };
    const { shape, mask } = scratch;
    shape.clearRect(0, 0, ART_W, ART_H);
    fn(new Pen(shape));
    const tint = (c: string): void => {
      mask.globalCompositeOperation = 'copy';
      mask.drawImage(shape.canvas, 0, 0);
      mask.globalCompositeOperation = 'source-in';
      mask.fillStyle = c;
      mask.fillRect(0, 0, ART_W, ART_H);
    };
    tint('rgba(0,0,0,.4)');
    this.g.drawImage(mask.canvas, 2, 2);
    tint(ink);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) this.g.drawImage(mask.canvas, dx, dy);
    this.g.drawImage(shape.canvas, 0, 0);
  }

  // ---------- Cards ----------

  /** A 26x36 card. `tucked` = the next card covers its right side, so the
   *  suit sits under the rank where it can still be seen. */
  card(x: number, y: number, rank: Rank, suit: Suit, tucked = false, face: string = C.cream): void {
    const ink = isRed(suit) ? C.red : C.black;
    this.sprite((p) => {
      p.rect(x + 1, y, 24, 36, face);
      p.rect(x, y + 1, 26, 34, face);
      p.rect(x + 1, y + 34, 24, 2, C.creamDk);
      const wide = rank === '10';
      p.text(wide ? 'T' : rank, x + (wide ? 2 : 3), y + 3, ink);
      if (tucked) p.suit(suit, x + 2, y + 13, ink);
      else {
        p.suit(suit, x + 8, y + 14, ink);
        p.pip(suit, x + 18, y + 27, ink);
      }
    });
  }

  /** Cards in a line, each tucked behind the next, bowed like a held hand. */
  hand(cards: readonly (readonly [Rank, Suit])[], x: number, y: number, o: { step?: number; bow?: number; rise?: number; face?: string } = {}): void {
    const step = o.step ?? 15, mid = (cards.length - 1) / 2;
    cards.forEach(([r, s], i) => {
      const bow = Math.round((o.bow ?? 1) * (i - mid) * (i - mid));
      this.card(x + i * step, y + bow - i * (o.rise ?? 0), r, s, i < cards.length - 1, o.face);
    });
  }

  /** The back of the game's own deck. */
  back(x: number, y: number, a: string = C.navy, b: string = C.navyHi): void {
    this.sprite((p) => {
      p.rect(x + 1, y, 24, 36, C.cream);
      p.rect(x, y + 1, 26, 34, C.cream);
      p.rect(x + 2, y + 2, 22, 32, a);
      for (let j = 0; j < 30; j++) {
        for (let i = 0; i < 20; i++) if ((i + j) % 6 === 0 || (i - j + 60) % 6 === 0) p.rect(x + 3 + i, y + 3 + j, 1, 1, b);
      }
      p.poly([[x + 13, y + 9], [x + 21, y + 18], [x + 13, y + 27], [x + 5, y + 18]], C.gold);
      p.poly([[x + 13, y + 11], [x + 19, y + 18], [x + 13, y + 25], [x + 7, y + 18]], a);
      p.pip('Spades', x + 11, y + 16, C.gold);
    });
  }

  /** A whole deck standing up: the back, plus the edges of the cards behind. */
  deck(x: number, y: number, depth = 8, a?: string, b?: string): void {
    this.sprite((p) => {
      for (let i = depth; i > 0; i--) {
        const c = i % 2 ? C.cream : '#a99a82';
        p.rect(x + i + 1, y - Math.floor(i / 2), 24, 36, c);
        p.rect(x + i, y - Math.floor(i / 2) + 1, 26, 34, c);
      }
    });
    this.back(x, y, a, b);
  }

  /** A 13x19 card for pictures that need a lot of them. */
  mini(x: number, y: number, rank: Rank, suit: Suit): void {
    const ink = isRed(suit) ? C.red : C.black;
    this.sprite((p) => {
      p.rect(x, y, 13, 19, C.cream);
      p.rect(x, y + 18, 13, 1, C.creamDk);
      const wide = rank === '10';
      p.text(wide ? 'T' : rank, x + (wide ? 3 : 4), y + 2, ink);
      p.pip(suit, x + 4, y + 11, ink);
    });
  }

  // ---------- Props ----------

  coin(cx: number, cy: number, r: number, mark = '$'): void {
    this.sprite((p) => {
      p.disc(cx, cy, r, C.goldDk);
      p.disc(cx, cy - 1, r - 1, C.gold);
      p.arc(cx, cy - 1, r - 2, .5, .8, C.goldHi, 1);
      const s = r >= 15 ? 2 : 1;
      if (r >= 6) p.text(mark, cx - Math.floor(2.5 * s) + (s > 1 ? 1 : 0), cy - 1 - Math.floor(3.5 * s) + (s > 1 ? 1 : 0), C.goldDk, s);
    });
  }

  /** A pile of coins seen from the side, `n` high, standing on `y`. */
  pile(cx: number, y: number, n: number, face: string = C.gold, edge: string = C.goldDk, hi: string = C.goldHi): void {
    this.sprite((p) => {
      for (let i = 0; i < n; i++) {
        const w = 15, x = cx - 7 + (i % 3 === 1 ? 1 : 0), yy = y - 4 * (i + 1);
        p.rect(x, yy, w, 4, face);
        p.rect(x, yy + 3, w, 1, edge);
        p.rect(x + 2, yy + 1, 3, 1, hi);
      }
      p.rect(cx - 6, y - 4 * n - 1, 13, 1, hi);
    });
  }

  chip(cx: number, cy: number, r: number, c: string, mark?: Suit): void {
    this.sprite((p) => {
      p.disc(cx, cy, r, c);
      for (let i = 0; i < 6; i++) p.arc(cx, cy, r - 1.5, i / 6 - .035, i / 6 + .035, C.cream, 3);
      p.disc(cx, cy, r - 5, C.cream);
      p.disc(cx, cy, r - 6, c);
      if (mark) p.pip(mark, cx - 2, cy - 2, C.cream);
    });
  }

  crown(x: number, y: number, s = 1): void {
    this.sprite((p) => {
      p.bmp(['#.....#.....#', '##...###...##', '###.#####.###', '#############', '#############', '#############', '.............', '#############'], x, y, C.gold, s);
      p.rect(x, y + 6 * s, 13 * s, s, C.goldDk);
      p.rect(x + 6 * s, y + 4 * s, s, s, C.red);
      p.rect(x + 2 * s, y + 4 * s, s, s, C.sky);
      p.rect(x + 10 * s, y + 4 * s, s, s, C.sky);
    });
  }

  star(cx: number, cy: number, r: number, c: string = C.gold, hi: string = C.goldHi): void {
    const at = (k: number): Pt[] => Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, d = (i % 2 ? r * .45 : r) * k;
      return [cx + .5 + Math.cos(a) * d, cy + .5 + Math.sin(a) * d] as const;
    });
    this.sprite((p) => { p.poly(at(1), c); if (r > 6) p.poly(at(.55), hi); });
  }

  bolt(x: number, y: number, s = 1, c = '#ffd84a'): void {
    this.sprite((p) => {
      p.poly(([[10, 0], [0, 16], [7, 16], [3, 29], [17, 11], [9, 11], [15, 0]] as Pt[]).map(([a, b]) => [x + a * s, y + b * s]), c);
      p.line(x + 10 * s, y + 2, x + 4 * s, y + 13 * s, C.white);
    });
  }

  /** Flames of three heights side by side, standing on `y`. */
  fire(cx: number, y: number, w: number, h: number): void {
    const tongue = (p: Pen, x: number, ww: number, hh: number, c: string): void => p.poly([
      [x, y - hh], [x + ww * .28, y - hh * .62], [x + ww * .42, y - hh * .72], [x + ww * .5, y - hh * .3], [x + ww * .34, y], [x - ww * .34, y],
      [x - ww * .5, y - hh * .32], [x - ww * .36, y - hh * .6], [x - ww * .2, y - hh * .48],
    ], c);
    this.sprite((p) => {
      const n = Math.max(1, Math.round(w / 16));
      const each = (k: number, c: string): void => {
        for (let i = 0; i < n; i++) {
          const x = cx + (i - (n - 1) / 2) * (w / n), hh = h * (i % 2 ? 1 : .78);
          tongue(p, x, (w / n) * 1.35 * k, hh * k, c);
        }
      };
      each(1, '#d8401f'); each(.72, '#f58a2a'); each(.42, '#ffe07a');
    });
  }

  clover(cx: number, cy: number, s = 1): void {
    this.sprite((p) => {
      const leaf = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
      p.line(cx, cy, cx + 5 * s, cy + 11 * s, C.greenDk, s + 1);
      p.bmp(leaf, cx - 3 * s, cy - 7 * s, C.green, s);
      p.bmp([...leaf].reverse(), cx - 3 * s, cy + s, C.green, s);
      const side = Array.from({ length: 7 }, (_, j) => leaf.map((r) => r[j]).join(''));
      p.bmp(side, cx - 7 * s, cy - 3 * s, C.green, s);
      p.bmp(side.map((r) => [...r].reverse().join('')), cx + s, cy - 3 * s, C.green, s);
      for (const [a, b] of [[-2, -5], [1, -5], [-5, -2], [4, -2]] as const) p.rect(cx + a * s, cy + b * s, s, s, '#8fe88f');
    });
  }

  /** Chain links in a row from x, each 18 wide. */
  chain(x: number, y: number, n: number, c: string = C.gold, hi: string = C.goldHi, dk: string = C.goldDk): void {
    const flat = (i: number): void => this.sprite((p) => {
      const lx = x + i * 11;
      if (i % 2) { p.rect(lx, y + 4, 16, 5, c); p.rect(lx, y + 4, 16, 1, hi); p.rect(lx, y + 8, 16, 1, dk); return; }
      p.rect(lx + 2, y, 12, 13, c); p.rect(lx, y + 2, 16, 9, c);
      p.rect(lx + 2, y, 12, 1, hi); p.rect(lx + 2, y + 12, 12, 1, dk);
      p.g.clearRect(lx + 4, y + 4, 8, 5);
    });
    for (let i = 0; i < n; i += 2) flat(i);
    for (let i = 1; i < n; i += 2) flat(i);
  }

  /** A price-burst sticker with a number on it. */
  burst(cx: number, cy: number, r: number, label: string, c: string = C.gold, ink: string = C.black): void {
    this.sprite((p) => {
      p.poly(Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2, d = i % 2 ? r * .8 : r;
        return [cx + .5 + Math.cos(a) * d, cy + .5 + Math.sin(a) * d] as const;
      }), c);
const s = r > 11 ? 2 : 1; // big stickers get double-size letters
      p.text(label, cx + 1 - Math.floor(((label.length * 6 - 1) * s) / 2), cy + 1 - Math.floor(3.5 * s), ink, s);
    });
  }

  twinkle(x: number, y: number, r = 3, c: string = C.white): void {
    this.rect(x - r, y, r * 2 + 1, 1, c);
    this.rect(x, y - r, 1, r * 2 + 1, c);
    if (r > 2) this.rect(x - 1, y - 1, 3, 3, c);
  }

  note(x: number, y: number, c: string): void {
    this.sprite((p) => { p.disc(x + 2, y + 11, 2, c); p.rect(x + 4, y, 2, 12, c); p.rect(x + 5, y, 5, 3, c); p.rect(x + 8, y + 2, 2, 3, c); });
  }

  // ---------- Backdrops ----------

  /** Two-tone sunburst from behind the subject. */
  rays(a: string, b: string, cx = 100, cy = 38, n = 14): void {
    this.rect(0, 0, ART_W, ART_H, a);
    // Wedges are poured in runs, not pixel by pixel: this covers the whole picture.
    for (let y = 0; y < ART_H; y++) {
      let from = -1;
      for (let x = 0; x <= ART_W; x++) {
        const lit = x < ART_W && Math.floor((Math.atan2(y - cy, x - cx) / (Math.PI * 2) + 1) * n * 2) % 2 === 1;
        if (lit && from < 0) from = x;
        else if (!lit && from >= 0) { this.rect(from, y, x - from, 1, b); from = -1; }
      }
    }
  }

  /** Night sky with stars. */
  night(top = '#151a3a', low = '#2b2459'): void {
    for (let y = 0; y < ART_H; y += 8) this.rect(0, y, ART_W, 8, y < 24 ? top : y < 40 ? '#201f4a' : low);
    for (let i = 0; i < 46; i++) this.rect((i * 67 + 13) % ART_W, (i * 29 + 5) % 48, i % 7 === 0 ? 2 : 1, 1, i % 3 ? '#8e8fc4' : '#fff1c4');
  }

  skyline(c: string, lit: string, base = 56): void {
    for (let i = 0, x = 0; x < ART_W; i++) {
      const w = 11 + ((i * 7) % 9), hh = 13 + ((i * 17) % 21);
      this.rect(x, base - hh, w, hh, c);
      for (let yy = base - hh + 3; yy < base - 2; yy += 4) for (let xx = x + 2; xx < x + w - 2; xx += 3) if ((xx * 7 + yy * 3 + i) % 5 < 2) this.rect(xx, yy, 1, 2, lit);
      x += w + 1;
    }
  }

  curtain(a: string, b: string, dk: string): void {
    for (let x = 0; x < ART_W; x += 12) { this.rect(x, 0, 12, ART_H, a); this.rect(x + 3, 0, 3, ART_H, b); this.rect(x + 9, 0, 3, ART_H, dk); }
  }

  /** The padded wooden rail of a card table, along the bottom. */
  rail(y = 55): void {
    this.rect(0, y - 1, ART_W, 1, INK);
    this.rect(0, y, ART_W, ART_H - y, C.wood);
    this.rect(0, y, ART_W, 1, C.woodHi);
    this.rect(0, y + 5, ART_W, ART_H, C.woodDk);
  }
}
