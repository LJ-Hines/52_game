/**
 * cardArt: the picture in the window of each shop item, trophy, challenge and
 * saved shuffle.
 *
 * One small pixel scene per id (a saved shuffle shows its own winning cards), drawn in code with pixelKit. A scene is
 * painted the first time it is needed and copied from then on, because the
 * shop and trophy cards are rebuilt often. An id with no scene keeps its
 * plain symbol.
 *
 * Keep the subject between x 50 and 150 and clear of the top corners: the pin,
 * tier badge and price tag sit there, and phones only show the middle ~150.
 * Locked secrets never reach this file (see paneKit.mysteryCard).
 */
import type { Card } from '../../core/Card';
import type { HandType, Rank, Suit } from '../../core/types';
import { CASINO_BONUSES, type CasinoBonusType } from '../../game/casinos';
import { SET_IDS } from '../../game/sets';
import { h } from '../../utils/dom';
import { ART_H, ART_W, C, Pen, type Pt } from './pixelKit';

type Scene = (p: Pen) => void;
type Hand = (readonly [Rank, Suit])[];

const S = 'Spades', H = 'Hearts', D = 'Diamonds', K = 'Clubs';
const suited = (s: Suit, ...ranks: Rank[]): Hand => ranks.map((r) => [r, s] as const);

const FLUSH: Hand = suited(H, '3', '6', '9', 'J', 'A');
const STRAIGHT: Hand = [['5', S], ['6', H], ['7', K], ['8', D], ['9', S]];
const FULL_HOUSE: Hand = [['K', S], ['K', H], ['K', K], ['Q', D], ['Q', S]];

// ---------- Shared pieces ----------

const twinkles = (p: Pen, ...at: Pt[]): void => at.forEach(([x, y], i) => p.twinkle(x, y, i % 2 ? 2 : 3, C.goldHi));

/** Circular arrows round a point: shuffle again. */
function loop(p: Pen, cx: number, cy: number, r: number, c: string): void {
  p.sprite((q) => {
    q.arc(cx, cy, r, .55, .92, c, 4);
    q.arc(cx, cy, r, .05, .42, c, 4);
    q.poly([[cx + r - 7, cy - 4], [cx + r + 8, cy - 4], [cx + r, cy + 5]], c);
    q.poly([[cx - r - 7, cy + 4], [cx - r + 8, cy + 4], [cx - r, cy - 5]], c);
  });
}

function table(p: Pen, cx: number, cy: number, rx: number, ry: number, felt: string, hi: string, rim: string = C.wood): void {
  p.sprite((q) => {
    q.rect(cx - 4, cy, 9, ry + 11, C.woodDk);
    q.disc(cx, cy + ry + 10, 11, C.woodDk, 2);
    q.disc(cx, cy + 3, rx, C.woodDk, ry);
    q.disc(cx, cy, rx, rim, ry);
    q.disc(cx, cy, rx - 3, felt, ry - 3);
    q.disc(cx, cy - 1, rx - 7, hi, ry - 5);
  });
}

/** Heads and shoulders of a crowd along the bottom. */
function crowd(p: Pen, y: number, c: string): void {
  for (let i = 0; i < 16; i++) {
    const x = i * 13 + 2, yy = y + ((i * 5) % 7);
    p.disc(x, yy, 4, c);
    p.disc(x, yy + 13, 8, c, 8);
  }
}

function clock(p: Pen, cx: number, cy: number, r: number, rim: string, h1: Pt, h2: Pt): void {
  p.sprite((q) => {
    q.disc(cx, cy, r, rim);
    q.disc(cx, cy, r - 3, C.cream);
    for (let i = 0; i < 12; i++) q.arc(cx, cy, r - 5, i / 12, i / 12, C.black, i % 3 ? 1 : 2);
    q.line(cx, cy, cx + h1[0], cy + h1[1], C.black, 2);
    q.line(cx, cy, cx + h2[0], cy + h2[1], C.red, 2);
    q.disc(cx, cy, 2, C.black);
  });
}

function bubble(p: Pen, x: number, y: number, w: number, hh: number, c: string, tail: 1 | -1): void {
  p.sprite((q) => {
    q.rect(x + 1, y, w - 2, hh, c); q.rect(x, y + 1, w, hh - 2, c);
    const tx = tail > 0 ? x + w - 12 : x + 6;
    q.poly([[tx, y + hh], [tx + 7, y + hh], [tail > 0 ? tx + 8 : tx - 1, y + hh + 7]], c);
  });
}

function slotReels(p: Pen, x: number, y: number, marks: ((q: Pen, x: number, y: number) => void)[], body: string, lit: string): void {
  const w = marks.length * 22 + 10;
  p.sprite((q) => {
    q.rect(x + 2, y, w - 4, 38, body); q.rect(x, y + 2, w, 34, body);
    q.rect(x + 2, y, w - 4, 2, lit);
    for (let i = 0; i < w - 8; i += 6) { q.rect(x + 4 + i, y + 4, 2, 2, C.goldHi); q.rect(x + 4 + i, y + 32, 2, 2, C.goldHi); }
    marks.forEach((_, i) => { q.rect(x + 6 + i * 22, y + 8, 20, 22, C.black); q.rect(x + 7 + i * 22, y + 9, 18, 20, C.cream); });
  });
  marks.forEach((m, i) => m(p, x + 7 + i * 22, y + 9));
}

const suitFlush = (s: Suit, a: string, b: string, ghost: string): Scene => (p) => {
  p.rays(a, b);
  p.suit(s, 31, 27, ghost, 2);
  p.suit(s, 148, 27, ghost, 2);
  p.rail();
  p.hand(suited(s, '4', '7', '10', 'K', 'A'), 57, 14);
};

const doubled = (cards: Hand, a: string, b: string, rise = 0): Scene => (p) => {
  p.rays(a, b);
  p.rail();
  p.hand(cards, 50, rise ? 21 : 13, { rise, bow: rise ? 0 : 1 });
  p.burst(146, 38, 19, 'UP');
};

/** One-table challenges: the hand, dealt at the only table with its lights on. */
const oneTable = (cards: Hand, type: CasinoBonusType): Scene => (p) => {
  const [hi, felt, dk] = CASINO_BONUSES[type].felt;
  p.rect(0, 0, ART_W, ART_H, '#17132b');
  p.rect(0, 42, ART_W, 22, '#241a2e');
  table(p, 22, 42, 18, 7, '#2b3a3a', '#334646', '#4a3a34'); table(p, 180, 42, 18, 7, '#2b3a3a', '#334646', '#4a3a34');
  p.poly([[88, 0], [113, 0], [164, 64], [37, 64]], '#4d4568');
  table(p, 100, 45, 62, 14, felt, hi, C.gold);
  const w = 26 + (cards.length - 1) * 15;
  p.rect(Math.round(100 - w / 2) + 2, 47, w - 4, 3, dk);
  p.hand(cards, Math.round(100 - w / 2), 11, { step: 15 });
};

// ---------- The scenes ----------

const SCENES: Record<string, Scene> = {
  // Shop: table upgrades
  line: (p) => {
    p.rays('#1d6446', '#24774f');
    p.rail();
    p.card(92, 10, 'K', H); p.card(105, 13, 'A', S);
    p.sprite((q) => { // the box it came in
      q.rect(52, 14, 27, 40, C.orange); q.rect(52, 14, 27, 7, C.orangeDk); q.rect(52, 14, 3, 40, '#f5a06a');
      q.disc(65, 14, 4, C.cream); q.rect(57, 27, 18, 13, C.goldHi); q.text('52', 60, 30, C.orangeDk);
      q.pip(S, 63, 44, C.goldHi);
    });
    p.deck(78, 18, 8);
    twinkles(p, [140, 26], [46, 32], [136, 47]);
  },
  table_upgrade: (p) => {
    p.rays('#4a2a6b', '#5b3582', 100, 34);
    p.rect(0, 54, ART_W, 10, '#33194d');
    table(p, 100, 38, 42, 13, '#8a2440', '#a83250', C.gold);
    p.mini(82, 29, 'A', S); p.mini(96, 27, 'A', H); p.mini(110, 29, 'A', K);
    p.star(80, 14, 7); p.star(100, 11, 9); p.star(120, 14, 7);
    twinkles(p, [48, 34], [150, 32]);
  },
  multi: (p) => {
    p.rays('#1c5a62', '#236c74');
    p.rail();
    const row: Hand = [['8', S], ['8', H], ['3', D], ['4', K], ['5', S], ['6', H], ['Q', K], ['Q', D]];
    row.forEach(([r, s], i) => p.mini(47 + i * 13 + (i > 1 ? 3 : 0) + (i > 5 ? 3 : 0), 23, r, s));
    const mark = (x: number, w: number, c: string, n: string): void => p.sprite((q) => {
      q.rect(x, 45, w, 3, c); q.rect(x, 43, 2, 3, c); q.rect(x + w - 2, 43, 2, 3, c);
      q.rect(x + w / 2 - 5, 11, 11, 10, c); q.text(n, x + w / 2 - 2, 13, C.black);
    });
    mark(47, 26, C.mint, '1'); mark(76, 52, C.gold, '2'); mark(131, 26, '#f08aa0', '3');
  },
  flush: doubled(FLUSH, '#7a1f33', '#8e2840'),
  straight: doubled(STRAIGHT, '#8a4a1e', '#a05a26', 3),
  full_house: doubled(FULL_HOUSE, '#4f2f72', '#5f3b88'),
  lucky_slot: (p) => {
    p.rays('#1d5a34', '#246b3e');
    p.rail();
    p.sprite((q) => { q.rect(45, 14, 110, 38, C.wood); q.rect(45, 14, 110, 2, C.woodHi); q.rect(45, 49, 110, 3, C.woodDk); });
    for (const x of [50, 85, 120]) { p.rect(x, 19, 30, 28, C.black); p.rect(x + 1, 20, 28, 26, x === 120 ? '#3a2a1c' : '#123322'); }
    p.clover(64, 31, 1.5);
    p.sprite((q) => { // horseshoe
      q.arc(100, 31, 8, .4, 1.1, C.steel, 5); q.rect(90, 34, 5, 8, C.steel); q.rect(105, 34, 5, 8, C.steel);
      q.rect(91, 28, 1, 1, C.black); q.rect(108, 28, 1, 1, C.black); q.rect(99, 22, 1, 1, C.black);
    });
    p.text('+', 130, 26, C.gold, 2);
    twinkles(p, [76, 24], [111, 22]);
  },

  // Shop: speed and automation
  auto: (p) => {
    p.rays('#274b73', '#305a88');
    p.rail();
    p.back(52, 24); p.card(122, 24, 'A', H);
    p.sprite((q) => { // the robot dealer
      q.rect(99, 5, 2, 6, C.steelDk); q.disc(100, 5, 2, C.red);
      q.rect(83, 10, 35, 22, C.steel); q.rect(83, 10, 35, 2, C.white); q.rect(83, 29, 35, 3, C.steelDk);
      q.rect(87, 15, 27, 10, C.black); q.rect(91, 17, 6, 6, C.mint); q.rect(104, 17, 6, 6, C.mint);
      q.rect(94, 27, 13, 2, C.black);
      q.rect(88, 34, 25, 20, C.steel); q.rect(88, 51, 25, 3, C.steelDk);
      q.poly([[101, 38], [92, 34], [92, 42]], C.red); q.poly([[100, 38], [109, 34], [109, 42]], C.red);
      q.rect(76, 37, 12, 5, C.steelDk); q.rect(113, 37, 12, 5, C.steelDk); q.disc(76, 39, 4, C.gold); q.disc(125, 39, 4, C.gold);
    });
  },
  speed: (p) => {
    p.rect(0, 0, ART_W, ART_H, '#3b2a6e');
    for (let i = 0; i < 15; i++) p.rect((i * 53) % 170 - 10, i * 4 + 1, 26 + (i * 11) % 34, 2, i % 2 ? '#514090' : '#6a55b0');
    p.sprite((q) => {
      q.disc(100, 46, 38, C.steel); q.disc(100, 46, 35, C.black);
      q.arc(100, 46, 30, .5, .66, C.mint, 5); q.arc(100, 46, 30, .67, .82, C.gold, 5); q.arc(100, 46, 30, .83, 1, '#f0484f', 5);
      for (let i = 0; i <= 8; i++) q.arc(100, 46, 23, .5 + i / 16, .5 + i / 16, C.cream, 2);
    });
    p.sprite((q) => { q.poly([[97, 43], [102, 49], [124, 29]], C.orange); q.disc(100, 46, 5, C.gold); });
    p.rail();
  },
  night_safe: (p) => {
    p.night();
    p.sprite((q) => { q.disc(55, 26, 10, C.goldHi); }, '#3a3570');
    p.disc(59, 23, 9, '#201f4a');
    p.skyline('#12122e', '#f0c674');
    p.rail();
    p.sprite((q) => {
      q.rect(80, 10, 48, 43, C.steelDk); q.rect(80, 10, 48, 2, C.steel); q.rect(84, 14, 40, 35, C.steel); q.rect(86, 16, 36, 31, '#8d9aa8');
      q.rect(82, 53, 6, 2, C.black); q.rect(120, 53, 6, 2, C.black);
      q.rect(81, 18, 3, 7, C.gold); q.rect(81, 38, 3, 7, C.gold);
    });
    p.sprite((q) => { q.disc(101, 31, 9, C.black); q.disc(101, 31, 7, C.cream); for (let i = 0; i < 8; i++) q.arc(101, 31, 6, i / 8, i / 8, C.black, 1); q.disc(101, 31, 3, C.red); });
    p.sprite((q) => { q.rect(115, 25, 3, 12, C.gold); q.rect(112, 30, 9, 3, C.gold); });
    p.pile(136, 55, 5); p.pile(150, 55, 3);
  },
  combo: (p) => {
    p.rays('#7a2424', '#8f2e2a', 100, 32);
    p.rail();
    p.back(66, 13); p.back(87, 13); p.back(108, 13);
    p.chain(48, 25, 9);
    p.twinkle(58, 25); p.twinkle(124, 25);
  },
  table: (p) => {
    p.rect(0, 0, ART_W, 18, '#5a2f1a');
    for (let x = 4; x < ART_W; x += 20) { p.rect(x, 3, 14, 11, '#6d3b21'); }
    p.rect(0, 18, ART_W, 2, C.gold);
    for (let y = 20; y < ART_H; y += 8) for (let x = 0; x < ART_W; x += 16) { p.rect(x, y, 16, 8, '#7a2036'); p.rect(x + ((y / 8) % 2 >= 1 ? 3 : 11), y + 3, 2, 2, C.goldDk); }
    p.poly([[86, 0], [114, 0], [146, 64], [54, 64]], '#a8574a');
    table(p, 38, 28, 19, 8, '#1f6b45', '#2a8055'); table(p, 162, 28, 19, 8, '#1f6b45', '#2a8055');
    table(p, 100, 32, 33, 13, '#1f7a4c', '#2f9a62', C.gold);
    p.mini(80, 23, '10', S); p.mini(94, 23, 'J', H); p.mini(108, 23, 'Q', K);
    p.burst(136, 48, 11, '+');
  },
  tip_jar: (p) => {
    p.rays('#1f5a3f', '#26694a', 100, 36);
    p.rail();
    const jar = (x: number, w: number, top: number, fill: number): void => p.sprite((q) => {
      q.rect(x + 3, top, w - 6, 5, C.woodHi); q.rect(x + 3, top + 3, w - 6, 2, C.woodDk);
      q.rect(x + 2, top + 5, w - 4, 2, '#bfe3ee'); q.rect(x, top + 7, w, 47 - top, '#bfe3ee'); q.rect(x + 2, top + 9, w - 4, 43 - top, '#7fb4c4');
      for (let y = 52; y > fill; y -= 4) { q.rect(x + 2, y - 4, w - 4, 4, C.gold); q.rect(x + 2, y - 1, w - 4, 1, C.goldDk); for (let c = x + 5 + (y % 8 ? 3 : 0); c < x + w - 3; c += 7) q.rect(c, y - 4, 1, 3, C.goldDk); }
      q.rect(x + 2, fill, w - 4, 1, C.goldHi);
      q.rect(x + 4, top + 10, 2, 14, C.white);
    });
    jar(54, 18, 30, 41); // the plain one…
    jar(84, 34, 10, 24); // …and what you get (a shop row shows only this part)
    p.pile(134, 55, 4);
    p.twinkle(124, 14); p.twinkle(79, 22, 3, C.goldHi);
  },
  valet: (p) => {
    p.night();
    p.skyline('#12122e', '#f0c674', 44);
    p.rect(0, 46, ART_W, 18, '#3a3a48'); p.rect(0, 46, ART_W, 2, C.steelDk);
    for (let x = 6; x < ART_W; x += 24) p.rect(x, 58, 12, 2, C.goldHi);
    p.sprite((q) => { // the sign
      q.rect(60, 24, 3, 26, C.steel); q.rect(51, 8, 21, 20, C.navyHi); q.rect(53, 10, 17, 16, C.navy);
      q.text('P', 57, 11, C.cream, 2);
    });
    p.sprite((q) => { // a long red car, lights on
      q.poly([[96, 34], [103, 23], [127, 23], [136, 34]], C.red); q.poly([[100, 34], [105, 26], [114, 26], [114, 34]], C.sky); q.poly([[117, 34], [117, 26], [125, 26], [131, 34]], C.sky);
      q.rect(82, 34, 68, 13, C.red); q.rect(82, 34, 68, 2, '#e85d75'); q.rect(82, 44, 68, 2, C.creamDk);
      q.rect(82, 37, 4, 4, C.goldHi); q.rect(147, 37, 3, 4, C.orange); q.rect(120, 38, 5, 1, C.goldHi);
      for (const x of [96, 136]) { q.disc(x, 48, 6, C.black); q.disc(x, 48, 3, C.steel); }
    });
    p.twinkle(79, 38, 3, C.goldHi);
  },

  // Shop: Rush Hour
  rush_boost: (p) => {
    p.rays('#7a2a6e', '#8f3681', 100, 60, 10);
    crowd(p, 44, '#3a1238');
    const glass = (x: number, y: number, c: string, hi: string): void => p.sprite((q) => {
      q.poly([[x, y], [x + 28, y], [x + 14, y + 17]], '#d8ecf4'); q.poly([[x + 4, y + 3], [x + 24, y + 3], [x + 14, y + 15]], c);
      q.rect(x + 6, y + 3, 16, 1, hi); q.rect(x + 13, y + 15, 2, 15, '#d8ecf4'); q.rect(x + 7, y + 30, 14, 2, '#d8ecf4');
      q.line(x + 16, y + 8, x + 25, y - 6, C.gold); q.disc(x + 18, y + 5, 2, C.green);
    });
    glass(68, 17, '#f2617e', '#ffb0c0'); glass(104, 17, '#4fc8d8', '#b8f4fa');
    p.star(100, 13, 6);
    p.note(54, 22, C.gold); p.note(137, 24, C.mint);
  },
  rush_length: (p) => {
    p.night();
    p.skyline('#1a1238', '#f0c674');
    p.rail();
    p.sprite((q) => { q.rect(92, 20, 62, 23, C.black); q.rect(94, 22, 58, 19, '#3a0f2a'); });
    p.text('OPEN', 100, 25, '#ff6f9c', 2);
    clock(p, 72, 31, 20, C.gold, [0, -12], [-7, -6]);
  },
  rush_buzz: (p) => {
    p.rays('#1f5c78', '#266c8c', 100, 60);
    crowd(p, 47, '#0e2f40');
    bubble(p, 52, 14, 40, 22, C.cream, 1);
    p.text('52', 60, 18, C.red, 2);
    bubble(p, 98, 24, 34, 18, C.gold, -1);
    p.suit(H, 102, 28); p.suit(H, 116, 28);
    bubble(p, 136, 27, 18, 14, C.mint, -1); p.text('$', 143, 31, C.black);
  },

  // Shop: consumables
  c_lucky_cut: (p) => {
    p.rays('#1d5a34', '#246b3e');
    p.rail();
    p.deck(62, 17, 8); p.deck(105, 11, 8);
    p.clover(100, 29, 2);
    twinkles(p, [54, 28], [146, 30]);
  },
  c_re_cut: (p) => {
    p.rays('#2a4a78', '#33588c');
    p.rail();
    p.deck(86, 14, 6);
    loop(p, 101, 31, 30, C.orange);
  },
  c_speed_run_token: (p) => {
    p.rays('#7a4a14', '#8f591c');
    p.rail();
    for (const y of [16, 26, 36, 46]) p.rect(44 + (y % 4) * 3, y, 26, 2, C.gold);
    p.back(66, 17);
    p.sprite((q) => { q.rect(107, 4, 8, 5, C.gold); q.line(127, 12, 131, 8, C.gold, 3); });
    clock(p, 111, 31, 22, C.steel, [0, -14], [9, 5]);
  },
  c_wild_pip: (p) => {
    p.rays('#5b2f86', '#6b3b9b');
    p.rail();
    p.card(66, 15, '9', S); p.card(108, 15, '9', D);
    p.sprite((q) => {
      q.rect(86, 6, 28, 46, C.goldHi); q.rect(88, 8, 24, 42, '#33205a');
      [C.red, C.orange, C.gold, C.mint, C.sky].forEach((c, i) => { q.rect(89, 41 + i, 22, 1, c); q.rect(89, 10 + i, 22, 1, c); });
    });
    p.star(100, 28, 12);
    twinkles(p, [58, 26], [142, 28]);
  },
  c_hot_streak_token: (p) => {
    p.rays('#6b1f1a', '#7e2920');
    p.fire(100, 54, 90, 42);
    p.rail();
    p.sprite((q) => { q.disc(100, 34, 18, C.goldDk); q.disc(100, 33, 17, C.gold); q.disc(100, 33, 13, '#8f2a1e'); });
    p.bolt(92, 19, 1);
  },

  // Trophies: general
  shuffle_master: (p) => {
    p.rays('#23507a', '#2b5f90', 100, 56);
    p.rail();
    const spray: Hand = [['2', H], ['9', S], ['K', D], ['6', K], ['A', H], ['J', S], ['4', D], ['Q', K], ['7', H]];
    spray.forEach(([r, s], i) => { // the riffle, sprung from pack to pack
      const t = (i - 4) / 4, x = 87 + t * 44, y = 6 + Math.round(t * t * 14);
      if (i % 2) p.back(x, y); else p.card(x, y, r, s, i < 8);
    });
    p.deck(42, 26, 5); p.deck(130, 26, 5);
  },
  line_collector: (p) => {
    p.rays('#7e3f22', '#93502b');
    p.rail();
    p.deck(50, 20, 6, '#1f6b45', '#4fb07c'); p.deck(116, 20, 6, '#5b2f86', '#9b6bc4');
    p.deck(72, 15, 7, '#a02436', '#e06070'); p.deck(95, 15, 7);
    twinkles(p, [46, 30], [154, 34]);
  },
  rich_player: (p) => {
    p.rays('#7a5514', '#92681b');
    p.rail();
    p.pile(52, 55, 4); p.pile(68, 55, 7); p.pile(132, 55, 7); p.pile(148, 55, 5);
    p.coin(100, 32, 22);
    twinkles(p, [80, 15], [122, 44], [60, 22]);
  },
  money_bags: (p) => {
    p.rays('#1f5f3a', '#277247');
    p.rail();
    const bag = (cx: number, y: number, r: number): void => p.sprite((q) => {
      q.poly([[cx - 9, y - r - 9], [cx + 10, y - r - 9], [cx + 5, y - r], [cx - 5, y - r]], '#d9a860');
      q.disc(cx, y, r + 3, '#c08a45', r); q.disc(cx - 2, y - 2, r - 1, '#d9a860', r - 3);
      q.rect(cx - 6, y - r - 1, 13, 3, C.red);
      q.text('$', cx - 5, y - 8, C.greenDk, 2);
    });
    p.sprite((q) => { q.rect(82, 36, 36, 18, C.mint); q.rect(84, 38, 32, 14, C.green); q.disc(100, 45, 5, C.mint); });
    bag(70, 40, 15); bag(130, 40, 15); bag(100, 35, 19);
    p.coin(86, 53, 5, ''); p.coin(116, 54, 4, ''); p.coin(50, 53, 5, '');
  },
  cashed_out: (p) => {
    p.rays('#5a2a6e', '#6b3682');
    p.rail();
    p.sprite((q) => { // the open safe, chips spilling out
      q.rect(70, 8, 52, 46, C.steelDk); q.rect(74, 12, 44, 38, '#20242e');
      q.rect(52, 8, 16, 46, C.steel); q.rect(55, 12, 10, 38, C.steelDk); q.disc(60, 31, 4, C.goldHi);
    });
    p.pile(88, 50, 4); p.pile(104, 50, 6);
    p.pile(136, 55, 3); p.coin(150, 53, 5, ''); p.coin(126, 54, 4, '');
    twinkles(p, [42, 16], [134, 18], [158, 32]);
  },
  be_back_soon: (p) => {
    p.night();
    p.sprite((q) => { q.disc(54, 20, 12, C.goldHi); q.disc(60, 16, 10, '#201f4a'); });
    p.skyline('#0e1026', '#ffd84a');
    p.rail();
    p.sprite((q) => { // the sign on the door, and its string
      q.line(84, 22, 100, 8, C.woodDk, 2); q.line(116, 22, 100, 8, C.woodDk, 2);
      q.rect(66, 20, 68, 24, C.red); q.rect(69, 23, 62, 18, C.cream);
      q.text('BACK', 74, 29, C.red); q.text('SOON', 103, 29, C.red);
    });
    p.pile(146, 54, 5); p.coin(58, 51, 5, '');
  },
  unique_finder: (p) => {
    p.rays('#1c5d5d', '#236e6c');
    p.rail();
    for (const x of [48, 66, 120, 134]) p.back(x, 18);
    p.card(86, 13, 'A', S, false, C.goldHi);
    p.sprite((q) => { q.line(114, 42, 128, 55, C.woodDk, 6); q.arc(101, 30, 20, 0, 1, C.gold, 4); });
    p.arc(101, 30, 16, .55, .7, C.white, 2);
    twinkles(p, [82, 16], [122, 18]);
  },
  combo_chainer: (p) => {
    p.rays('#7a2430', '#8f2e3b', 100, 32);
    p.rail();
    p.chain(42, 26, 10, C.steel, C.white, C.steelDk);
    p.bolt(86, 4, 1.65);
    twinkles(p, [72, 20], [132, 44]);
  },
  chain_keeper: (p) => {
    p.rays('#7a2430', '#8f2e3b', 100, 32);
    p.rail();
    p.chain(42, 26, 10);
    p.sprite((q) => { // the stopwatch
      q.rect(97, 4, 7, 6, C.goldDk); q.disc(100, 32, 22, C.gold); q.disc(100, 32, 18, C.cream);
      for (let i = 0; i < 12; i++) q.arc(100, 32, 15, i / 12, i / 12, C.black, 2);
      q.line(100, 32, 100, 20, C.black, 2); q.line(100, 32, 109, 37, C.red, 2); q.disc(100, 32, 2, C.black);
    });
    twinkles(p, [66, 16], [134, 44]);
  },
  daily_grind: (p) => {
    p.rays('#e8823a', '#f29a4a', 100, 33, 12);
    p.sprite((q) => { q.disc(100, 33, 29, '#ffd84a'); q.disc(100, 33, 24, C.goldHi); }, '#c25a1c');
    p.disc(40, 70, 60, '#4c7a4a', 30); p.disc(160, 72, 64, '#3c6840', 30);
    p.rail();
    p.sprite((q) => { // morning coffee
      q.rect(86, 30, 26, 24, C.red); q.rect(86, 30, 26, 3, '#4a2412'); q.rect(86, 33, 3, 21, '#e8606c');
      q.arc(114, 41, 6, -.25, .25, C.red, 3); q.suit(S, 93, 38, C.cream);
    });
    for (const x of [92, 99, 106]) { p.rect(x, 21, 2, 3, C.orange); p.rect(x + 1, 18, 2, 3, C.orange); p.rect(x, 24, 2, 3, C.orange); }
    p.back(54, 19);
    p.card(124, 19, '7', D);
  },

  // Trophies: hands
  pair_master: (p) => {
    p.rays('#245f74', '#2c7088');
    p.rail();
    p.card(70, 14, '8', S); p.card(104, 14, '8', H);
    p.sprite((q) => { q.suit(H, 89, 22, '#f2617e', 2); q.rect(93, 26, 4, 2, C.white); });
    twinkles(p, [60, 28], [140, 30]);
  },
  two_pair_hunter: (p) => {
    p.rays('#2b4f7a', '#345f90');
    p.rail();
    p.card(42, 16, 'K', S); p.card(62, 13, 'K', H);
    p.card(112, 13, '4', K); p.card(132, 16, '4', D);
    p.sprite((q) => { q.rect(97, 24, 6, 18, C.goldHi); q.rect(91, 30, 18, 6, C.goldHi); });
    twinkles(p, [34, 12], [166, 12]);
  },
  three_kind_hunter: (p) => {
    p.rays('#245c3c', '#2d6f49');
    p.rail();
    p.card(48, 17, '3', S); p.card(87, 12, '3', H); p.card(126, 17, '3', K);
    p.sprite((q) => { q.star(61, 10, 5); q.star(100, 6, 6); q.star(139, 10, 5); });
  },
  straight_shooter: (p) => {
    p.rays('#7e4a22', '#93592b');
    p.rail();
    p.sprite((q) => { q.disc(140, 32, 19, C.red); q.disc(140, 32, 14, C.cream); q.disc(140, 32, 9, C.red); q.disc(140, 32, 4, C.gold); });
    p.hand(STRAIGHT, 42, 20, { bow: 0, step: 14, rise: 1 });
    p.sprite((q) => { q.rect(48, 46, 88, 3, C.goldHi); q.poly([[134, 41], [146, 47], [134, 54]], C.steel); q.poly([[44, 42], [54, 46], [54, 49], [44, 53]], C.red); });
  },
  full_house_hunter: (p) => {
    p.rays('#4f2f72', '#5f3b88');
    p.rail();
    p.sprite((q) => {
      q.rect(118, 6, 9, 14, '#a8503a'); q.rect(116, 5, 13, 3, C.cream);
      q.poly([[100, 2], [154, 25], [46, 25]], C.red); q.poly([[100, 7], [140, 24], [60, 24]], '#dd4a5c');
      q.rect(54, 25, 92, 29, '#e8c890');
    });
    p.hand(FULL_HOUSE, 57, 17, { bow: 0 });
  },
  four_kind_hunter: (p) => {
    p.rays('#7a3a72', '#8d4784');
    p.rail();
    p.hand([['7', S], ['7', H], ['7', K], ['7', D]], 58, 13, { step: 19 });
    p.sprite((q) => {
      q.arc(100, 33, 17, 0, 1, C.goldHi, 2);
      q.rect(99, 9, 3, 13, C.goldHi); q.rect(99, 44, 3, 10, C.goldHi); q.rect(74, 32, 13, 3, C.goldHi); q.rect(114, 32, 13, 3, C.goldHi);
    });
  },
  straight_flush_hunter: (p) => {
    p.rays('#7a2145', '#922a54');
    p.rail();
    p.hand(suited(S, '5', '6', '7', '8', '9'), 57, 21, { bow: 0, rise: 3 });
    p.sprite((q) => { // the razor
      q.poly([[48, 53], [142, 21], [150, 24], [54, 57]], C.steel); q.line(50, 54, 146, 22, C.white);
      q.poly([[48, 53], [54, 57], [40, 62], [34, 58]], C.gold);
    });
    twinkles(p, [140, 14], [72, 18]);
  },
  royal_flush: (p) => {
    p.rays('#8a5c12', '#a8741c', 100, 30);
    p.rail();
    p.hand(suited(H, '10', 'J', 'Q', 'K', 'A'), 57, 18, { face: '#fff3cf' });
    p.crown(87, 1, 2);
    twinkles(p, [52, 24], [148, 28], [72, 14]);
  },

  // Trophies: one per suit
  flush_master_spades: suitFlush(S, '#23446b', '#2b527f', '#3a6799'),
  flush_master_hearts: suitFlush(H, '#7e1f30', '#93293b', '#b83a4e'),
  flush_master_diamonds: suitFlush(D, '#94421c', '#a95024', '#d06a34'),
  flush_master_clubs: suitFlush(K, '#1f5b38', '#286b44', '#3a8a5a'),

  // Trophies: sets
  [SET_IDS.suitMaster]: (p) => {
    ([[S, '#23446b', '#335f90'], [H, '#7e1f30', '#a53446'], [K, '#1f5b38', '#327a4e'], [D, '#94421c', '#bd5f2e']] as const).forEach(([s, a, b], i) => {
      p.rect(i * 25 + 50, 0, 25, ART_H, a);
      if (!i) p.rect(0, 0, 50, ART_H, a);
      if (i === 3) p.rect(150, 0, 50, ART_H, a);
      p.suit(s, i === 0 ? 20 : i === 3 ? 160 : i * 25 + 57, i === 0 || i === 3 ? 18 : 2, b, i === 0 || i === 3 ? 2 : 1);
    });
    p.rail();
    ([S, H, K, D] as const).forEach((s, i) => p.card(50 + i * 25, i % 3 ? 14 : 18, 'A', s));
  },
  [SET_IDS.royalCourt]: (p) => {
    p.curtain('#5a2352', '#733168', '#43183d');
    p.rect(0, 0, ART_W, 4, C.gold);
    p.rail();
    p.card(58, 20, 'Q', D, false, '#fff3cf'); p.card(116, 20, 'J', S, false, '#fff3cf'); p.card(87, 18, 'K', H, false, '#fff3cf');
    p.crown(64, 11); p.crown(87, 3, 2); p.crown(122, 11);
  },
  [SET_IDS.statistician]: (p) => {
    p.rect(0, 0, ART_W, ART_H, '#123c44');
    for (let x = 0; x < ART_W; x += 10) p.rect(x, 0, 1, ART_H, '#1c535c');
    for (let y = 4; y < ART_H; y += 10) p.rect(0, y, ART_W, 1, '#1c535c');
    p.rail();
    ([[S, 12, C.sky], [H, 19, '#f2617e'], [K, 16, C.mint], [D, 27, C.orange], [S, 35, C.gold]] as const).forEach(([s, hh, c], i) => {
      const x = 52 + i * 17;
      p.sprite((q) => { q.rect(x, 54 - hh, 13, hh, c); q.rect(x, 54 - hh, 2, hh, C.white); });
      p.pip(s, x + 5, 47, C.black);
    });
    const line: Pt[] = [[56, 34], [73, 26], [90, 30], [107, 18], [122, 11]];
    p.sprite((q) => line.forEach(([x, y], i) => { const n = line[i + 1]; if (n) q.line(x, y, n[0], n[1], C.cream, 2); q.disc(x, y, 2, C.cream); }));
    p.burst(146, 39, 13, '%');
  },
  [SET_IDS.coinCounter]: (p) => {
    p.rays('#7a5514', '#92681b');
    p.rail();
    p.chip(74, 34, 18, C.red, H); p.chip(126, 34, 18, '#2b5f90', S); p.chip(100, 32, 21, C.black, D);
  },
  [SET_IDS.comboKing]: (p) => {
    p.rays('#6e1f33', '#842a40', 100, 30);
    p.rail();
    p.back(66, 18); p.back(108, 18);
    p.card(87, 17, 'K', S, false, '#fff3cf');
    p.chain(48, 38, 9);
    p.crown(87, 2, 2);
  },

  // Trophies: casino floor and staff
  casino_owner: (p) => {
    p.night();
    p.skyline('#151334', '#8e6fc4', 58);
    p.rect(0, 56, ART_W, 8, '#4a2038');
    p.sprite((q) => {
      q.poly([[100, 7], [148, 24], [52, 24]], C.gold); q.poly([[100, 11], [138, 23], [62, 23]], '#8a2440');
      q.rect(54, 24, 93, 5, C.cream); q.rect(56, 29, 89, 25, '#c89a5a'); q.rect(52, 54, 97, 4, C.cream);
      for (const x of [59, 75, 119, 135]) { q.rect(x, 29, 8, 25, C.cream); q.rect(x + 6, 29, 2, 25, C.creamDk); }
      q.rect(90, 33, 21, 21, C.woodDk); q.rect(92, 35, 8, 19, '#ffe07a'); q.rect(101, 35, 8, 19, '#ffe07a');
    });
    p.suit(S, 95, 12, C.gold);
    for (let x = 57; x < 146; x += 5) p.rect(x, 26, 2, 2, x % 2 ? C.red : C.orange);
  },
  challenge_champion: (p) => {
    p.rays('#1f6043', '#277450', 100, 30);
    p.rail();
    p.sprite((q) => {
      q.arc(82, 22, 8, .25, .8, C.goldDk, 3); q.arc(118, 22, 8, -.3, .25, C.goldDk, 3);
      q.poly([[82, 9], [119, 9], [116, 27], [106, 37], [95, 37], [85, 27]], C.gold); q.rect(86, 11, 3, 15, C.goldHi); q.rect(82, 8, 37, 3, C.goldHi);
      q.rect(97, 37, 7, 8, C.goldDk); q.rect(87, 45, 27, 9, C.woodDk); q.rect(92, 47, 17, 4, C.gold);
    });
    p.star(102, 21, 8, C.cream, C.red);
    p.chip(64, 42, 12, C.red, H); p.chip(138, 42, 12, '#2b5f90', S);
    twinkles(p, [68, 20], [134, 22]);
  },
  jackpot_baron: (p) => {
    p.rays('#8a1f3a', '#a82a48', 100, 32);
    p.rail();
    const seven = (q: Pen, x: number, y: number): void => q.text('7', x + 4, y + 3, C.red, 2);
    slotReels(p, 62, 14, [seven, seven, seven], '#c9922e', C.goldHi);
    p.sprite((q) => { q.rect(138, 30, 5, 5, C.steelDk); q.rect(142, 14, 3, 21, C.steel); q.disc(143, 13, 4, C.red); });
    p.coin(54, 24, 7); p.coin(50, 44, 6); p.coin(152, 48, 7); p.coin(76, 54, 5, ''); p.coin(118, 55, 6, '');
  },
  tip_collector: (p) => {
    p.rays('#6b4a1c', '#7e5a26');
    p.rail();
    p.sprite((q) => { q.poly([[86, 4], [104, 1], [107, 20], [89, 22]], C.green); q.poly([[106, 3], [120, 9], [112, 24], [99, 19]], C.mint); });
    p.sprite((q) => { q.rect(80, 14, 41, 4, '#cfe8f0'); q.rect(83, 18, 35, 4, '#a8ccd8'); q.rect(78, 22, 45, 32, '#cfe8f0'); q.rect(80, 24, 41, 28, '#7fb0c0'); });
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { const x = 82 + i * 6 + (j % 2) * 2, y = 48 - j * 5; p.rect(x, y, 6, 4, C.goldDk); p.rect(x, y, 6, 3, C.gold); p.rect(x + 1, y, 2, 1, C.goldHi); }
    p.rect(81, 25, 2, 24, C.white);
    p.sprite((q) => { q.rect(88, 32, 25, 12, C.cream); q.suit(H, 95, 33, C.red); });
    p.coin(62, 48, 7); p.coin(138, 46, 8); p.coin(66, 28, 5, ''); p.coin(136, 27, 5, '');
  },
  hot_hands: (p) => {
    p.rays('#6b1f1a', '#7e2920');
    p.fire(100, 56, 100, 50);
    p.hand([['10', H], ['J', D], ['Q', H], ['K', D], ['A', H]], 64, 21, { step: 12 });
    p.fire(100, 64, 110, 17);
  },

  // Trophies: rare moments
  moment_pocket_aces: (p) => {
    p.rays('#8a5c12', '#a06c18', 100, 20);
    ([S, H, K, D] as const).forEach((s, i) => p.card(57 + i * 20, i % 3 ? 5 : 9, 'A', s, i < 3));
    p.sprite((q) => { // a jeans pocket
      q.poly([[46, 31], [154, 31], [154, 64], [46, 64]], '#35598c'); q.rect(46, 31, 109, 5, '#4a74ae');
    });
    for (let x = 49; x < 153; x += 4) p.rect(x, 38, 2, 1, C.gold);
    for (let y = 40; y < 64; y += 4) { p.rect(49, y, 1, 2, C.gold); p.rect(151, y, 1, 2, C.gold); }
    p.suit(S, 95, 44, C.gold);
    p.disc(50, 33, 1, C.gold); p.disc(150, 33, 1, C.gold);
  },
  moment_royale: (p) => {
    p.rays('#a8481c', '#bd5824');
    p.rail();
    p.hand(suited(S, '10', 'J', 'Q', 'K', 'A'), 44, 8, { step: 9, bow: 0 });
    p.hand(suited(H, '10', 'J', 'Q', 'K', 'A'), 92, 8, { step: 9, bow: 0 });
    p.sprite((q) => { // with cheese
      q.disc(100, 37, 20, '#d98f3e', 10); q.rect(80, 38, 41, 20, '#d98f3e');
      q.rect(79, 38, 43, 4, '#6dbb4a'); q.rect(80, 42, 41, 5, '#5c2c16');
      q.rect(79, 45, 43, 3, '#ffd23a'); q.poly([[84, 48], [96, 48], [90, 53]], '#ffd23a'); q.poly([[104, 48], [118, 48], [111, 54]], '#ffd23a');
      q.rect(80, 58, 41, 1, '#a8642a');
      for (const [x, y] of [[92, 31], [100, 29], [108, 32], [97, 34]] as const) q.rect(x, y, 2, 1, C.goldHi);
    });
    p.crown(94, 18);
  },
  moment_rainbow: (p) => {
    for (let y = 0; y < ART_H; y += 8) p.rect(0, y, ART_W, 8, y < 24 ? '#3f86c4' : '#5a9fd6');
    ['#e8455a', '#f08a3a', '#ffd84a', '#4fc07a', '#4a7fe0', '#9b5bd0'].forEach((c, i) => p.arc(100, 62, 58 - i * 4, .5, 1, c, 5));
    for (const x of [44, 156]) { p.disc(x, 52, 13, C.white, 7); p.disc(x - 9, 55, 8, C.white, 5); p.disc(x + 9, 55, 8, C.white, 5); }
    p.rail();
    ([S, H, K, D] as const).forEach((s, i) => p.mini(71 + i * 15, i % 3 ? 31 : 34, 'A', s));
  },

  // Challenges (ids from game/trials.ts)
  club_night: (p) => {
    p.rect(0, 0, ART_W, ART_H, '#1b1233');
    for (const [x, c] of [[-20, '#2f2160'], [44, '#4a2368'], [108, '#1f4a5c'], [172, '#2f2160']] as const) p.poly([[97, 10], [104, 10], [x + 48, 64], [x, 64]], c);
    p.rail();
    p.hand(suited(K, '10', 'Q', 'A'), 72, 18);
    p.suit(K, 47, 28, C.mint, 2); p.suit(K, 134, 28, C.mint, 2);
    p.sprite((q) => { // mirror ball
      q.rect(100, 0, 1, 4, C.steel); q.disc(100, 12, 9, C.steel);
      for (let y = 4; y < 21; y += 3) for (let x = 92; x < 109; x += 3) {
        if (Math.hypot(x + 1 - 100, y + 1 - 12) < 9) q.rect(x, y, 2, 2, ['#f2a0d0', C.white, C.sky, C.steelDk][(x * 5 + y) % 4]!);
      }
    });
    twinkles(p, [70, 12], [126, 14], [92, 8]);
  },
  small_ball: (p) => {
    p.rays('#23507a', '#2b5f90', 100, 26);
    p.rail();
    const barred = (x: number, r: Rank, s: Suit): void => {
      p.card(x, 16, r, s, false, '#a9a296');
      p.sprite((q) => { q.line(x + 3, 23, x + 20, 42, '#f0484f', 4); q.line(x + 20, 23, x + 3, 42, '#f0484f', 4); });
    };
    barred(48, 'A', S); barred(126, 'K', D);
    p.sprite((q) => { q.rect(80, 41, 41, 14, C.gold); q.rect(80, 41, 41, 2, C.goldHi); q.rect(80, 53, 41, 2, C.goldDk); });
    p.text('1', 98, 45, C.goldDk);
    p.mini(86, 21, '2', S); p.mini(102, 21, '2', H);
    p.crown(94, 9);
    twinkles(p, [80, 20], [121, 22]);
  },
  hands_only: (p) => {
    p.rays('#8a4a1e', '#a05a26');
    p.rail();
    p.deck(85, 9, 6);
    const hand = (dir: 1 | -1): void => p.sprite((q) => {
      // Reaching in from one side; `dir` mirrors it about the middle.
      const r = (x: number, y: number, w: number, hh: number, c: string): void => q.rect(dir > 0 ? x : 201 - x - w, y, w, hh, c);
      const skin = '#f0b98a', dk = '#c98a5c';
      r(28, 30, 22, 20, C.red); r(48, 28, 6, 24, C.cream); r(54, 30, 18, 20, skin);
      for (let i = 0; i < 4; i++) { r(70, 27 + i * 6, 19 - Math.abs(i - 1) * 2, 5, skin); r(70, 31 + i * 6, 16, 1, dk); }
      r(60, 22, 7, 10, skin); r(63, 18, 6, 8, skin); r(54, 48, 18, 2, dk);
    });
    hand(1); hand(-1);
  },
  only_pairs: oneTable([['8', S], ['8', H]], 'one_pair'),
  only_two_pairs: oneTable([['J', S], ['J', D], ['4', K], ['4', H]], 'two_pair'),
  only_trips: oneTable([['7', S], ['7', H], ['7', K]], 'three_kind_25'),
  only_straights: oneTable(STRAIGHT, 'straight_10'),
  only_flushes: oneTable(FLUSH, 'flush_10'),
  only_full_houses: oneTable(FULL_HOUSE, 'full_house'),
  only_quads: oneTable([['Q', S], ['Q', H], ['Q', K], ['Q', D]], 'four_kind'),
  only_straight_flushes: oneTable(suited(S, '6', '7', '8', '9', '10'), 'straight_flush'),
  // House Rules (ids from game/houseRules.ts, with rule_ in front)
  rule_spades_only: (p) => {
    p.rays('#2b3a52', '#34465f');
    p.suit(S, 26, 14, '#0f1622', 3); p.suit(S, 143, 14, '#0f1622', 3);
    p.rail();
    p.hand(suited(S, '3', '7', 'J', 'A'), 72, 14, { step: 10 });
    twinkles(p, [66, 12], [136, 10]);
  },
  rule_no_pairs: (p) => {
    p.rays('#6a2338', '#7d2c44');
    p.rail();
    p.card(77, 13, '8', S); p.card(98, 13, '8', H);
    p.sprite((q) => { // NO sign over the pair
      q.arc(100, 31, 25, 0, 1, '#f0484f', 5);
      q.line(82, 14, 116, 47, '#f0484f', 5);
    });
  },
  rule_one_hand: (p) => {
    p.rays('#1f5b38', '#286b44');
    p.rail();
    for (const x of [30, 52, 122, 144]) p.back(x, 20);
    p.sprite((q) => { q.disc(100, 34, 30, '#3f8f5c', 22); });
    p.card(76, 14, 'K', S); p.card(98, 14, 'K', D);
    p.burst(133, 14, 12, '1');
  },
  rule_short_stack: (p) => {
    p.rays('#5a3a1c', '#6b4724');
    p.rail();
    p.deck(38, 12, 10); p.deck(136, 26, 2);
    p.sprite((q) => { // snipped down to size
      q.line(84, 14, 116, 42, C.steel, 3); q.line(116, 14, 84, 42, C.steel, 3);
      q.arc(81, 47, 5, 0, 1, C.red, 3); q.arc(120, 47, 5, 0, 1, C.red, 3);
    });
    p.text('13', 143, 13, C.goldHi);
  },
  rule_no_staff: (p) => {
    p.rect(0, 0, ART_W, ART_H, '#17132b');
    p.rect(0, 42, ART_W, 22, '#2a1730');
    table(p, 100, 46, 56, 12, '#1f7a4c', '#2f9a62', C.gold);
    p.sprite((q) => { // the manager's hat, left on its stand
      q.rect(38, 22, 3, 34, C.woodDk); q.rect(30, 55, 19, 3, C.woodDk);
      q.rect(29, 10, 21, 10, C.black); q.rect(29, 17, 21, 3, C.red); q.rect(24, 20, 31, 3, C.black);
    });
    p.sprite((q) => { // the bell nobody answers
      q.disc(100, 36, 15, C.gold, 11); q.rect(80, 36, 41, 12, '#2f9a62'); q.rect(83, 36, 35, 4, C.goldDk); q.rect(98, 21, 5, 4, C.goldHi);
    });
    p.text('?', 160, 22, C.steelDk, 2);
  },
  rule_one_table: (p) => {
    p.rect(0, 0, ART_W, ART_H, '#17132b');
    p.rect(0, 38, ART_W, 26, '#2a1730');
    p.poly([[86, 0], [115, 0], [160, 64], [41, 64]], '#5a4f7a');
    table(p, 100, 42, 52, 14, '#8a2c40', '#a83a50', C.gold);
    p.card(76, 12, 'A', S); p.card(98, 12, 'A', H);
    twinkles(p, [66, 16], [134, 18]);
  },
  skeleton_crew: (p) => {
    p.rect(0, 0, ART_W, ART_H, '#17132b');
    p.rect(0, 40, ART_W, 24, '#2a1730');
    table(p, 42, 40, 20, 8, '#2b3a3a', '#334646', '#4a3a34'); table(p, 160, 40, 20, 8, '#2b3a3a', '#334646', '#4a3a34');
    p.poly([[92, 0], [109, 0], [148, 64], [53, 64]], '#4d4568');
    p.sprite((q) => { // the only dealer on shift
      q.disc(100, 14, 11, C.cream, 10); q.rect(94, 21, 13, 7, C.cream);
      q.disc(96, 14, 3, C.black); q.disc(105, 14, 3, C.black); q.rect(100, 18, 1, 3, C.black);
      for (const x of [96, 99, 102, 105]) q.rect(x, 24, 1, 4, C.black);
      q.rect(89, 4, 23, 4, C.greenDk); q.rect(86, 7, 29, 2, C.green);
      q.rect(98, 29, 5, 12, C.cream);
      for (const y of [31, 34, 37]) q.rect(88, y, 25, 2, C.cream);
      q.line(87, 31, 74, 40, C.cream, 2); q.line(113, 31, 126, 40, C.cream, 2);
      q.poly([[100, 30], [94, 27], [94, 33]], C.red); q.poly([[101, 30], [107, 27], [107, 33]], C.red);
    });
    table(p, 100, 48, 40, 11, '#1f7a4c', '#2f9a62', C.gold);
    p.mini(72, 38, 'A', S); p.mini(94, 40, '8', K); p.mini(116, 38, '8', S);
  },
};

/** Backdrop for a saved shuffle, by its best hand. */
const VAULT_RAYS: Partial<Record<HandType, readonly [string, string]>> = {
  'High Card': ['#3f3a38', '#4b4543'],
  'One Pair': ['#4a4f5c', '#565c6b'],
  'Two Pair': ['#245f74', '#2c7088'],
  'Three of a Kind': ['#1f5b38', '#286b44'],
  'Straight': ['#7e4a22', '#93592b'],
  'Flush': ['#1c5a62', '#236c74'],
  'Full House': ['#4f2f72', '#5f3b88'],
  'Four of a Kind': ['#7a3a72', '#8d4784'],
  'Straight Flush': ['#7a2145', '#922a54'],
  'Royal Flush': ['#8a5c12', '#a8741c'],
};

function vaultScene(type: HandType, cards: readonly Card[]): Scene {
  return (p) => {
    const royal = type === 'Royal Flush';
    p.rays(...(VAULT_RAYS[type] ?? VAULT_RAYS['High Card']!));
    p.rail();
    const step = cards.length > 3 ? 15 : 21;
    p.hand(cards.map((c) => [c.rank, c.suit] as const), Math.round(100 - (26 + (cards.length - 1) * step) / 2), royal ? 18 : 14,
      { step, ...(royal ? { face: '#fff3cf' } : {}) });
    if (royal) p.crown(87, 1, 2);
  };
}

const painted = new Map<string, HTMLCanvasElement>();
/** Saved shuffles come and go; past this many, start the cache again. */
const MAX_PAINTED = 200;

/** A copy of the picture `key`, painting it first if it isn't there yet. */
function picture(key: string, scene: Scene): HTMLElement {
  let src = painted.get(key);
  if (!src) {
    if (painted.size >= MAX_PAINTED) painted.clear();
    const pen = new Pen();
    scene(pen);
    painted.set(key, (src = pen.g.canvas));
  }
  const el = h('canvas', { class: 'fx-prod__art', width: ART_W, height: ART_H, aria: { hidden: 'true' } });
  el.getContext('2d')!.drawImage(src, 0, 0);
  return el;
}

const symbol = (icon: string): HTMLElement => h('span', { class: 'fx-prod__icon', aria: { hidden: 'true' } }, icon);

/** What goes in a card's window: its picture (if it has one), and the plain
 *  symbol for the small phone tiles. CSS shows one or the other. */
export function windowArt(id: string, icon: string): (HTMLElement | null)[] {
  const scene = SCENES[id];
  return [scene ? picture(id, scene) : null, symbol(icon)];
}

/** The same for a saved shuffle: the cards that made its best hand. */
export function vaultArt(hash: string, type: HandType, cards: readonly Card[], icon: string): (HTMLElement | null)[] {
  return [cards.length ? picture(`vault:${hash}`, vaultScene(type, cards)) : null, symbol(icon)];
}

// ---------- One per hand type, for the Hands and Upgrades pop-ups ----------

const SUIT_SCENE: Record<Suit, string> = {
  Spades: 'flush_master_spades', Hearts: 'flush_master_hearts', Diamonds: 'flush_master_diamonds', Clubs: 'flush_master_clubs',
};

/** The hand laid on the rail, in its own colours, with something behind it. */
const laid = (type: HandType, behind: (p: Pen) => void, ...groups: Hand[]): Scene => (p) => {
  p.rays(...VAULT_RAYS[type]!);
  behind(p);
  p.rail();
  const step = 17, gap = 9;
  const widths = groups.map((g) => 26 + (g.length - 1) * step);
  let x = Math.round(100 - (widths.reduce((a, b) => a + b, 0) + gap * (groups.length - 1)) / 2);
  groups.forEach((g, i) => { p.hand(g, x, 15, { step, bow: 0 }); x += widths[i]! + gap; });
};

const HAND_SCENES: Partial<Record<HandType, Scene>> = {
  'One Pair': laid('One Pair', (p) => { p.back(47, 19); p.back(127, 19); twinkles(p, [84, 9], [116, 8]); }, [['A', S], ['A', H]]),
  'Two Pair': laid('Two Pair', (p) => twinkles(p, [44, 24], [156, 20], [100, 8]), [['J', S], ['J', H]], [['8', K], ['8', D]]),
  'Three of a Kind': laid('Three of a Kind', (p) => {
    p.suit(S, 38, 20, '#35805a', 2); p.suit(K, 141, 20, '#35805a', 2);
    p.star(80, 9, 5); p.star(100, 7, 6); p.star(120, 9, 5);
  }, [['9', S], ['9', H], ['9', K]]),
  'Straight': (p) => { // climbing the stairs
    p.rays(...VAULT_RAYS['Straight']!);
    p.rail();
    p.sprite((q) => STRAIGHT.forEach((_, i) => { q.rect(38 + i * 19, 55 - i * 3, 21, 2 + i * 3, C.woodDk); q.rect(38 + i * 19, 55 - i * 3, 21, 2, C.woodHi); }));
    STRAIGHT.forEach(([r, s], i) => p.card(36 + i * 19, 20 - i * 3, r, s));
  },
  'Flush': (p) => {
    p.rays(...VAULT_RAYS['Flush']!);
    p.suit(H, 26, 6, '#33808a', 2); p.suit(D, 152, 6, '#33808a', 2);
    p.suit(K, 34, 33, '#33808a'); p.suit(H, 157, 33, '#33808a');
    p.rail();
    p.hand(suited(S, '2', '6', '9', 'J', 'K'), 57, 14);
  },
  'Full House': SCENES.full_house_hunter,
  'Four of a Kind': laid('Four of a Kind', (p) => twinkles(p, [48, 22], [153, 30], [146, 11]), [['Q', S], ['Q', H], ['Q', K], ['Q', D]]),
  'Straight Flush': (p) => {
    p.rays(...VAULT_RAYS['Straight Flush']!);
    p.fire(100, 55, 112, 48);
    p.rail();
    p.hand(suited(S, '5', '6', '7', '8', '9'), 57, 16, { bow: 0 });
  },
  'Royal Flush': SCENES.royal_flush,
};

/** The picture for a hand type; a flush of one suit has its own. */
export function handArt(type: HandType, suit?: Suit): HTMLElement {
  if (suit) return picture(SUIT_SCENE[suit], SCENES[SUIT_SCENE[suit]]!);
  return picture(`hand:${type}`, HAND_SCENES[type] ?? ((p) => p.rays(...VAULT_RAYS['High Card']!)));
}
