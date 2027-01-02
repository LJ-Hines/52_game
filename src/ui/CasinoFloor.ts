/**
 * CasinoFloor — the 3/4 top-down pixel casino floor shown in the Game tab
 * (always available; buying extra tables needs Auto-Shuffle).
 *
 *   • The whole room is drawn at 1 art-pixel = 1 world-pixel into an
 *     offscreen canvas, then blitted with nearest-neighbour scaling, so
 *     everything stays crisp at any zoom.
 *   • Each table shows its best hand from the last shuffle (5 tiny cards
 *     that flip), a 52-deck meter, its level (rim colour + a square per upgrade)
 *     the Lucky Charms on it, and cash popping up after every shuffle.
 *   • Drag / click empty floor to scroll, wheel or +/- to zoom, click a
 *     table to sit at it (opens the existing card view), click the
 *     "TABLE FOR SALE" spot to buy the next table.
 *   • Visitors (the High Roller) walk in through the entrance, up the red
 *     aisle, and wait to be clicked.
 *
 * No DOM work per frame except one drawImage; the RAF loop only runs
 * while the floor is visible.
 */
import { GLOW_MS, takeTableGlow } from './tableGlow';
import { MYSTERY_NAME, newTablesKnown, popularityLock, staffKnown } from '../game/mysteries';
import { tipFill, tipsFull, hotMult } from '../game/floorManager';
import type { GameState, TableState } from '../game/state';
import type { Purchases } from '../game/purchase';
import type { HandType, Suit } from '../core/types';
import type { Card } from '../core/Card';
import { tableUpgradesOpen } from '../game/angelPrestige';
import { TYPE_BMP } from './typeEmblem';
import { CASINO_BONUSES, tableTypeColor, type CasinoBonusType } from '../game/casinos';
import { TABLE_DECK_COUNT, TABLE_SLOT_COUNT } from '../game/tables';
import { formatShort } from '../utils/format';
import { NEWS_LINES } from '../data/news';
import { staffRuledOut,
  VISITOR_TUNING, VISITOR_NAMES, STAFF_ROLES, STAFF_ORDER, visitorAvailable, type Visitor, type StaffRole,
} from '../game/visitors';
import { pitMode, fmtGoal, luckySlots } from '../game/challenges';
import { introSeen } from '../game/intros';
import { cueNow } from '../game/gameAudio';
import { RARITIES, RARITY_ORDER, charmColor, type CharmTarget, type LuckyCharm } from '../game/luckyCharms';
import { TALENT, ribbonOn } from '../game/talentFx';
import { openHouse, openHouseMult, rushActive, rushGrowing, rushMeter, rushBonus, rushUnlocked } from '../game/rushHour';
import { ruleTableCap } from '../game/houseRules';
import { trialTableClosed } from '../game/trials';
import { WinMeter } from './winMeter';
import { h } from '../utils/dom';
import { uiZoom } from './uiScale';

// ---------- World layout ----------
// Two rooms share all the drawing code:
//   landscape (desktop/tablet): 640x416, 3 rows x 4 tables, 4 boards in a row.
//   portrait (phones): 288 wide or a little more, scoreboards 2x2 round the sign, the red
//   aisle down the middle and 6 tables down each side of it.
// The values below are swapped by applyLayout().
let TW = 88, TH = 56, FH = 8;
/** The cards on a table. Phones have bigger tables, so bigger cards too. */
let CARD_W = 9, CARD_H = 12;
/** The LED money plates above a table. */
let PLATE_H = 9;
/** Phones with room for it: the biggest table, with everything on it scaled to match. */
let LARGE = false;
let W = 640, H = 416;
/** Top of the carpet (bottom of the back wall). */
let FLOOR_Y = 52;
/** Centre of the red aisle / entrance. */
let AISLE_X = 320;
let SLOTS: { x: number; y: number }[] = [];
/** Wall sconces (x, and y of the lamp's top). */
let SCONCES: { x: number; y: number }[] = [];
let PORTRAIT = false;
/** Portrait only: table rows shown (the room grows as rows open up). */
let PORTRAIT_ROWS = Math.ceil(TABLE_SLOT_COUNT / 2);
/** Portrait only: the spot for sale would start a new row, so it's a sign on
 *  the front wall instead (the row opens once it's bought). */
let SLIM_SPOT = false;
const SLIM_H = 11;

/** Portrait only: the room's narrowest and widest. It is as wide (so as zoomed
 *  out) as it takes for two tables to fit their box without scrolling. Very
 *  short screens go wider still, but only while there are just two. */
const PORTRAIT_W = 288, PORTRAIT_W_MAX = 420, PORTRAIT_W_MAX_TWO = 560;
/** Portrait only: from one row of tables to the next, beyond the table itself. */
const ROW_GAP = 36;
/** Height of a room with one row of the biggest tables (what the zoom is set by). */
const ONE_ROW_H = 215;
/** Where the phone floor was scrolled to (kept while you switch tabs). Null:
 *  not yet, so the first row of tables is brought fully into view. */
let floorScroll: number | null = null;
/** Phones, full screen: how far in the floor is zoomed (1: as wide as the
 *  screen). 0 is all the way out, every table in view. Kept like the scroll. */
let floorZoom = 1;
const ZOOMS = [1, 1.5, 2.25];
const ZOOM_MAX = 3;

function applyLayout(portrait: boolean, rows = Math.ceil(TABLE_SLOT_COUNT / 2), width = PORTRAIT_W, slim = false, minH = 0): void {
  PORTRAIT = portrait;
  SLIM_SPOT = portrait && slim;
  if (!portrait) {
    TW = 88; TH = 56; FH = 8; CARD_W = 9; CARD_H = 12; PLATE_H = 9; LARGE = false;
    W = 640; H = 416; FLOOR_Y = 52; AISLE_X = 320;
    const COLS = [40, 160, 392, 512];
    const ROWS = [84, 182, 280];
    /** Spots fill middle row first, centre outwards. */
    const ORDER: [number, number][] = [
      [1, 1], [1, 2], [0, 1], [0, 2], [2, 1], [2, 2], [1, 0], [1, 3], [0, 0], [0, 3], [2, 0], [2, 3],
    ];
    SLOTS = ORDER.slice(0, TABLE_SLOT_COUNT).map(([r, c]) => ({ x: COLS[c]!, y: ROWS[r]! }));
    BOARD_POS = { spare: { x: 79, y: 13 }, lifetime: { x: 186, y: 13 }, unique: { x: 372, y: 13 }, best: { x: 479, y: 13 } };
    SCONCES = [64, 176, 464, 576].map((x) => ({ x, y: 13 }));
  } else {
    W = width; FLOOR_Y = 82; AISLE_X = W / 2;
    // As wide as its side of the floor allows, up to 146 (narrower on tall
    // phones, where the room is).
    TW = Math.min(146, Math.floor((AISLE_X - 21 - 12 - 6) / 2) * 2);
    LARGE = TW >= 126;
    TH = LARGE ? 69 : 60; FH = 10; PLATE_H = 11;
    CARD_W = LARGE ? 15 : 11; CARD_H = LARGE ? 22 : 16;
    // Centred between the side wall and the aisle.
    const inset = Math.round((12 + AISLE_X - 21 - TW) / 2);
    const COLS = [inset, W - inset - TW];
    // (A little more headroom than landscape: the managers stand above
    // the first row, just under the popularity meter.)
    const top = FLOOR_Y + 39, step = TH + FH + ROW_GAP;
    /** Spots fill from the back wall down, left then right of the aisle. */
    SLOTS = Array.from({ length: TABLE_SLOT_COUNT }, (_, i) => ({ x: COLS[i % 2]!, y: top + Math.floor(i / 2) * step }));
    PORTRAIT_ROWS = Math.max(1, Math.min(Math.ceil(TABLE_SLOT_COUNT / 2), rows));
    H = Math.max(minH, top + (PORTRAIT_ROWS - 1) * step + TH + FH + 3 + 12);
    // The four signs hang over the middle of each side, clear of the marquee.
    const L = Math.min(inset + (TW - BOARD_W) / 2, signBox().sx0 - 6 - BOARD_W), R = W - L - BOARD_W;
    BOARD_POS = { lifetime: { x: L, y: 13 }, unique: { x: R, y: 13 }, spare: { x: L, y: 43 }, best: { x: R, y: 43 } };
    SCONCES = [{ x: AISLE_X - 18, y: 43 }, { x: AISLE_X + 18, y: 43 }];
  }
  TICKER_X1 = W - 14;
  // Portrait: just above the first row's money plates, so they stay readable.
  const left = SLOTS[0]!.x, right = SLOTS[1]!.x;
  // The Pit Boss stands a little lower: the "!" over his head has to clear the popularity meter.
  STAFF_POST = PORTRAIT
    ? { floor: { x: left + 28, y: FLOOR_Y + 25 }, pit: { x: AISLE_X, y: FLOOR_Y + 37 }, casino: { x: right + TW - 46, y: FLOOR_Y + 25 } }
    : { floor: { x: 26, y: 78 }, pit: { x: 320, y: 90 }, casino: { x: W - 26, y: 78 } };
  VISITOR_X = AISLE_X;
  VISITOR_START_Y = H - 4;
  VISITOR_STOP_Y = H - 110;
}

export const HAND_COLOR: Partial<Record<HandType, string>> = {
  'One Pair': '#c8c2bc', 'Two Pair': '#7eb8c9', 'Three of a Kind': '#8fbc9d',
  'Straight': '#c98f6a', 'Flush': '#6fb0a6', 'Full House': '#b89ad3',
  'Four of a Kind': '#d4a5d5', 'Straight Flush': '#e85d75', 'Royal Flush': '#f0c674',
};
const BASE_FELT: readonly [string, string, string] = ['#1d5a4a', '#16463a', '#0e2a22'];
/** Rim by level: wood → bronze → silver → gold. */
const RIMS: [string, string, string][] = [
  ['#a2724f', '#7a4d33', '#4a2c1c'],
  ['#e0a86a', '#b0763c', '#5e3a18'],
  ['#e8eef2', '#a9b4bc', '#56606a'],
  ['#f0c674', '#c9a14a', '#7a5a1e'],
];

// ---------- 3x5 bitmap font (bit 4 = left column) ----------
/** Each 3-pixel font row as [start, length] strokes, so a row is one or two
 *  fills instead of up to three. */
const RUNS: [number, number][][] = [[], [[2, 1]], [[1, 1]], [[1, 2]], [[0, 1]], [[0, 1], [2, 1]], [[0, 2]], [[0, 3]]];
const FONT: Record<string, number[]> = {
  A: [2, 5, 7, 5, 5], B: [6, 5, 6, 5, 6], C: [3, 4, 4, 4, 3], D: [6, 5, 5, 5, 6], E: [7, 4, 6, 4, 7], F: [7, 4, 6, 4, 4],
  G: [3, 4, 5, 5, 3], H: [5, 5, 7, 5, 5], I: [7, 2, 2, 2, 7], J: [1, 1, 1, 5, 2], K: [5, 5, 6, 5, 5], L: [4, 4, 4, 4, 7],
  M: [5, 7, 7, 5, 5], N: [6, 5, 5, 5, 5], O: [2, 5, 5, 5, 2], P: [6, 5, 6, 4, 4], Q: [2, 5, 5, 6, 3], R: [6, 5, 6, 5, 5],
  S: [3, 4, 2, 1, 6], T: [7, 2, 2, 2, 2], U: [5, 5, 5, 5, 7], V: [5, 5, 5, 5, 2], W: [5, 5, 7, 7, 5], X: [5, 5, 2, 5, 5],
  Y: [5, 5, 2, 2, 2], Z: [7, 1, 2, 4, 7], '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [6, 1, 2, 4, 7], '3': [6, 1, 2, 1, 6],
  '4': [5, 5, 7, 1, 1], '5': [7, 4, 6, 1, 6], '6': [3, 4, 7, 5, 7], '7': [7, 1, 2, 2, 2], '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 6],
  $: [7, 4, 7, 1, 7], '.': [0, 0, 0, 0, 2], '/': [1, 1, 2, 4, 4], '+': [0, 2, 7, 2, 0], '-': [0, 0, 7, 0, 0], '#': [5, 7, 5, 7, 5],
  ':': [0, 2, 0, 2, 0], '%': [5, 1, 2, 4, 5], '!': [2, 2, 2, 0, 2], ' ': [0, 0, 0, 0, 0],
  ',': [0, 0, 0, 2, 4], "'": [2, 2, 0, 0, 0], '"': [5, 5, 0, 0, 0], '?': [6, 1, 2, 0, 2],
  '(': [1, 2, 2, 2, 1], ')': [4, 2, 2, 2, 4], '*': [0, 5, 2, 5, 0], '&': [2, 5, 2, 5, 3],
};

/** "$" needs more height than the rest to read as one: a stroke that sticks out
 *  a pixel above and below its 5 rows. */
const TICKED = '$';

/** A bigger font, 7 pixels tall: each letter's width, then its rows (the
 *  highest bit is the left column). For the tables on phones, whose floor is
 *  small enough that 3x5 is hard to read. */
const BIG_FONT: Record<string, [number, ...number[]]> = {
  A: [4, 6, 9, 9, 15, 9, 9, 9], B: [4, 14, 9, 9, 14, 9, 9, 14], C: [4, 6, 9, 8, 8, 8, 9, 6], D: [4, 14, 9, 9, 9, 9, 9, 14],
  E: [4, 15, 8, 8, 14, 8, 8, 15], F: [4, 15, 8, 8, 14, 8, 8, 8], G: [4, 6, 9, 8, 11, 9, 9, 6], H: [4, 9, 9, 9, 15, 9, 9, 9],
  I: [3, 7, 2, 2, 2, 2, 2, 7], J: [4, 1, 1, 1, 1, 9, 9, 6], K: [4, 9, 9, 10, 12, 10, 9, 9], L: [4, 8, 8, 8, 8, 8, 8, 15],
  M: [5, 17, 27, 21, 21, 17, 17, 17], N: [4, 9, 13, 13, 11, 11, 9, 9], O: [4, 6, 9, 9, 9, 9, 9, 6], P: [4, 14, 9, 9, 14, 8, 8, 8],
  Q: [4, 6, 9, 9, 9, 9, 10, 5], R: [4, 14, 9, 9, 14, 10, 9, 9], S: [4, 7, 8, 8, 6, 1, 1, 14], T: [4, 15, 6, 6, 6, 6, 6, 6],
  U: [4, 9, 9, 9, 9, 9, 9, 6], V: [4, 9, 9, 9, 9, 9, 6, 6], W: [5, 17, 17, 17, 21, 21, 27, 17], X: [4, 9, 9, 6, 6, 6, 9, 9],
  Y: [4, 9, 9, 9, 7, 1, 9, 6], Z: [4, 15, 1, 2, 4, 8, 8, 15],
  '0': [4, 6, 9, 9, 9, 9, 9, 6], '1': [4, 2, 6, 2, 2, 2, 2, 7], '2': [4, 6, 9, 1, 2, 4, 8, 15], '3': [4, 14, 1, 1, 6, 1, 1, 14],
  '4': [4, 9, 9, 9, 15, 1, 1, 1], '5': [4, 15, 8, 14, 1, 1, 9, 6], '6': [4, 6, 8, 8, 14, 9, 9, 6], '7': [4, 15, 1, 1, 2, 2, 4, 4],
  '8': [4, 6, 9, 9, 6, 9, 9, 6], '9': [4, 6, 9, 9, 7, 1, 1, 6],
  $: [5, 4, 15, 20, 14, 5, 30, 4], '+': [3, 0, 0, 2, 7, 2, 0, 0], '-': [3, 0, 0, 0, 7, 0, 0, 0], '.': [1, 0, 0, 0, 0, 0, 0, 1],
  '/': [4, 1, 1, 2, 2, 4, 4, 8], '!': [1, 1, 1, 1, 1, 1, 0, 1], '?': [4, 6, 9, 1, 2, 4, 0, 4], ' ': [3, 0, 0, 0, 0, 0, 0, 0],
};
const bigW = (s: string, sc = 1): number => {
  let w = -1;
  for (const ch of s.toUpperCase()) w += (BIG_FONT[ch]?.[0] ?? 3) + 1;
  return w * sc;
};
/** Width of text on a table: the bigger font on phones, 3x5 elsewhere. */
const tableTxtW = (s: string, sc = 1): number => (PORTRAIT ? bigW(s, sc) : txtW(s, sc));

/** Paint 3x5 text into any 2D context (used for the pre-rendered ticker). */
function paintText(g: CanvasRenderingContext2D, s: string, x: number, y: number, col: string): void {
  g.fillStyle = col;
  let cx = Math.round(x);
  for (const ch of s.toUpperCase()) {
    const gl = FONT[ch];
    if (gl) {
      for (let r = 0; r < 5; r++) {
        for (let b = 0; b < 3; b++) if ((gl[r]! >> (2 - b)) & 1) g.fillRect(cx + b, y + r, 1, 1);
      }
    }
    cx += 4;
  }
}

// ---------- News ticker on the back wall ----------
const TICKER_X0 = 14, TICKER_Y = 2, TICKER_H = 8;
let TICKER_X1 = 640 - 14;
/** World pixels per second. */
const TICKER_SPEED = 22;

/** All the news lines on one strip, pre-rendered once. */
function makeTickerStrip(): HTMLCanvasElement {
  const clean = (s: string): string => s
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"');
  const text = NEWS_LINES.map(clean).join('   *   ') + '   *   ';
  const c = document.createElement('canvas');
  c.width = text.length * 4;
  c.height = 5;
  paintText(c.getContext('2d')!, text, 0, 0, '#ffb347');
  return c;
}
const SUIT_BMP: Record<Suit, number[]> = {
  Spades:   [0b00100, 0b01110, 0b11111, 0b00100, 0b01110],
  Hearts:   [0b01010, 0b11111, 0b11111, 0b01110, 0b00100],
  Diamonds: [0b00100, 0b01110, 0b11111, 0b01110, 0b00100],
  Clubs:    [0b01110, 0b01110, 0b11111, 0b00100, 0b01110],
};
/** Each Lucky Charm wears the emblem of the table type for the same hand or
 *  suit, so a charm that suits its table is easy to spot. */
const CHARM_EMBLEM: Record<CharmTarget, CasinoBonusType> = {
  'One Pair': 'one_pair', 'Two Pair': 'two_pair', 'Three of a Kind': 'three_kind_25', Straight: 'straight_10',
  Flush: 'flush_10', 'Full House': 'full_house', 'Four of a Kind': 'four_kind', 'Straight Flush': 'straight_flush',
  'Royal Flush': 'royal_flush', All: 'royal_flush',
  Spades: 'spades', Hearts: 'hearts', Diamonds: 'diamonds', Clubs: 'clubs',
};
/** Where a text's 1 px outline is painted, round the text itself. */
const OUTLINE = [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]] as const;
const txtW = (s: string, sc = 1): number => (s.length * 4 - 1) * sc;
/** Width of a table's LED plate (see drawPlate). */
const plateW = (s: string): number => tableTxtW(s) + 6;

interface Deps {
  state: GameState;
  purchases: Purchases;
  /** The player clicked the visitor standing on the floor. */
  onVisitor?: () => void;
  /** The player clicked a hired manager (they go over their duties again). */
  onStaff?: (role: StaffRole) => void;
  /** The player clicked a full table's UPGRADE tag. */
  onUpgradeTable?: (tableId: number) => void;
  /** The player clicked a back-wall scoreboard. */
  onOpenView?: (view: 'archive' | 'leaderboard' | 'hands') => void;
}

type BoardKey = 'lifetime' | 'unique' | 'best' | 'spare';

/** The jackpot's unveiling, in ms from when the camera sets off: the cloth
 *  drops, the digits spin, and they stop on the jackpot one by one. */
const UNVEIL = { drop: 900, spin: 1_250, stop: 1_900, digit: 90, end: 4_200 };
/** How long a tour lets it play before talking about it. */
export const UNVEIL_MS = 3_200;
/** Coins thrown out of the board as the digits stop: sideways and up, px/s. */
const COINS = Array.from({ length: 16 }, (_, i) => ({
  vx: (i - 7.5) * 9 + ((i * 7) % 5) * 3, vy: -46 - ((i * 13) % 34), at: (i * 37) % 260,
}));
const COIN_MS = 1_500, COIN_FALL = 130;

/** UPGRADE tag on a full table: top-right corner, above the last-shuffle plate. */
const TAG_TEXT = 'UPGRADE';
const TAG_W = 7 * 4 - 1 + 6, TAG_H = 9;
const tagRect = (x: number, y: number): { x: number; y: number } => ({ x: x + TW - TAG_W, y: y - (PLATE_H + 2) - (TAG_H + 2) });

/** Back-wall scoreboards, left to right: x of each board and the tab a
 *  click opens. The far-left and far-right boards sit between the lamps. */
const BOARD_W = 9 * 8 + 10, BOARD_H = 26;
let BOARD_POS: Record<BoardKey, { x: number; y: number }> = {
  spare: { x: 79, y: 13 }, lifetime: { x: 186, y: 13 }, unique: { x: 372, y: 13 }, best: { x: 479, y: 13 },
};
const BOARDS: { key: BoardKey; view: 'archive' | 'leaderboard' | 'hands' | 'pit'; tip: string }[] = [
  { key: 'lifetime', view: 'leaderboard', tip: 'LEADERBOARD' },
  { key: 'unique', view: 'hands', tip: 'HANDS' },
  { key: 'best', view: 'archive', tip: 'ARCHIVE' },
  // The jackpot is won through the Pit Boss, so it opens him (once he's hired).
  { key: 'spare', view: 'pit', tip: 'PIT BOSS' },
];

/** Pixel-person outfits (gambler, job applicant, the two managers). */
interface Outfit {
  suit: string; suitDk: string; arm: string; hand?: string;
  shirt: string; tie: string; tieStyle: 'bow' | 'long';
  hair?: string; hat?: 'visor' | 'fedora' | 'scarf' | 'tophat'; long?: boolean; tash?: boolean;
  prop?: 'briefcase' | 'clipboard' | 'cards' | 'orb' | 'case'; pin?: string; headset?: boolean;
}
const OUTFITS: Record<'gambler' | 'shuffler' | 'prize' | 'shark' | 'fortune' | 'investor' | 'applicant' | 'floor' | 'pit' | 'casino', Outfit> = {
  gambler:   { suit: '#5b2a6e', suitDk: '#3d1b4b', arm: '#4a2259', shirt: '#f4ead8', tie: '#e85d75', tieStyle: 'bow', hat: 'visor', tash: true, pin: '#f0c674' },
  // The Shuffler: dealer's green visor, black waistcoat, white sleeves.
  shuffler:  { suit: '#141218', suitDk: '#000000', arm: '#f4ead8', shirt: '#f4ead8', tie: '#c0392b', tieStyle: 'bow', hat: 'visor', hair: '#2a1a10' },
  // Cash Prize: gold sequin game-show jacket.
  prize:     { suit: '#d4a83a', suitDk: '#8a6a2a', arm: '#c9a14a', shirt: '#ffffff', tie: '#e85d75', tieStyle: 'bow', hair: '#1c1410', pin: '#ffffff' },
  // The Card Shark: black fedora, red velvet jacket, three cards in hand.
  shark:     { suit: '#a3243b', suitDk: '#6b1526', arm: '#8a1c31', shirt: '#1c1a24', tie: '#f0c674', tieStyle: 'long', hair: '#1c1410', long: true, hat: 'fedora', prop: 'cards' },
  // Fortune Teller: purple robes, gold-trimmed headscarf, crystal ball.
  fortune:   { suit: '#4a3a8c', suitDk: '#2f2460', arm: '#5a48a6', shirt: '#2fa39a', tie: '#f0c674', tieStyle: 'bow', hair: '#2a1a10', long: true, hat: 'scarf', prop: 'orb' },
  // The Investor: navy pinstripes, silk top hat, a gold-clasped case.
  investor:  { suit: '#22335a', suitDk: '#14203c', arm: '#1c2b4d', shirt: '#ffffff', tie: '#2fa36b', tieStyle: 'long', hair: '#c8d0d8', hat: 'tophat', tash: true, prop: 'case' },
  applicant: { suit: '#6d7884', suitDk: '#4a525c', arm: '#5a636d', shirt: '#f4ead8', tie: '#243a5e', tieStyle: 'long', hair: '#5a3416', prop: 'briefcase' },
  floor:     { suit: '#8a1c2c', suitDk: '#5a1019', arm: '#f4ead8', shirt: '#f4ead8', tie: '#1c1a24', tieStyle: 'long', hair: '#1c1410', prop: 'clipboard', headset: true },
  // Pit Boss: racing-green suit, gold tie, a moustache and a red lapel pin.
  pit:       { suit: '#1f4a33', suitDk: '#12301f', arm: '#1a3d2a', shirt: '#f4ead8', tie: '#f0c674', tieStyle: 'long', hair: '#2a1a10', tash: true, pin: '#e85d75' },
  casino:    { suit: '#1c1a24', suitDk: '#000000', arm: '#141218', shirt: '#ffffff', tie: '#f0c674', tieStyle: 'bow', hair: '#c8d0d8', pin: '#f0c674' },
};

/** Where hired managers stand (feet), either side of the top row of tables. */
// (Pit Boss: top middle, under the 52 FACTORIAL sign at the head of the aisle.)
let STAFF_POST: Record<StaffRole, { x: number; y: number }> = {
  floor: { x: 26, y: 78 }, pit: { x: 320, y: 90 }, casino: { x: 640 - 26, y: 78 },
};
/** Rush Hour crowd: outfits, how many, where they stand round a table. */
const CROWD_OUTFITS: Outfit[] = [
  { suit: '#2f5d8a', suitDk: '#1f3f5e', arm: '#284f75', shirt: '#f4ead8', tie: '#f0c674', tieStyle: 'long', hair: '#3a2416' },
  { suit: '#8a3a5c', suitDk: '#5e263e', arm: '#76304e', shirt: '#ffffff', tie: '#1c1a24', tieStyle: 'bow', hair: '#e0c080' },
  { suit: '#3f6e3a', suitDk: '#2a4a26', arm: '#365e32', shirt: '#f4ead8', tie: '#c0392b', tieStyle: 'long', hair: '#1c1410', hat: 'visor' },
  { suit: '#c9a14a', suitDk: '#8a6a2a', arm: '#b08a3c', shirt: '#ffffff', tie: '#5b2a6e', tieStyle: 'bow', hair: '#6a3a1a', pin: '#e85d75' },
  { suit: '#5a5a66', suitDk: '#3c3c46', arm: '#4c4c56', shirt: '#f4ead8', tie: '#2f8a6a', tieStyle: 'long', hair: '#c8d0d8', tash: true },
  { suit: '#a8452a', suitDk: '#72301c', arm: '#923c24', shirt: '#f4ead8', tie: '#f4ead8', tieStyle: 'bow', hair: '#2a1a10' },
];
/** Feet positions round a table (relative to its top-left corner). */
const crowdSeats = (front: number): { dx: number; dy: number }[] => {
  return [
    { dx: 14, dy: front }, { dx: TW - 14, dy: front }, { dx: -9, dy: 40 }, { dx: TW + 9, dy: 40 },
    { dx: 34, dy: front }, { dx: TW - 34, dy: front }, { dx: -9, dy: 22 }, { dx: TW + 9, dy: 22 },
  ];
};
const CROWD_MAX = 24;
const CROWD_WALK = 150;
const CROWD_STAGGER_MS = 140;
/** Time after a rush for the crowd to walk back out. */
const CROWD_LEAVE_MS = 6_000;

/** Popularity (0..1) where the meter catches fire. */
const FLAMES_FROM = 0.3;
/** The wave of heat when a rush starts. */
const HEAT_WAVE_MS = 1_800;
const HEAT_BANDS = 9;

/** Walk speed for a new hire heading to their post (world px / s). */
const STAFF_WALK = 110;
/** Longest the Pit Boss takes to lead the player to a job, in seconds. */
const FOLLOW_S = 2.2;

/** How long the Casino Manager takes to walk in for the opening tour. */
export const HOST_WALK_MS = 2_600;

/** Visitor path: in through the entrance, up the aisle to his spot. */
let VISITOR_X = 320;
let VISITOR_START_Y = 416 - 4;
let VISITOR_STOP_Y = 306;
applyLayout(false);

/** Head and shoulders of a manager, for windows they talk in (scale it up with CSS). */
export function staffPortrait(role: StaffRole): HTMLCanvasElement {
  const el = h('canvas', { class: 'fx-portrait', width: 15, height: 17, aria: { hidden: 'true' } }) as HTMLCanvasElement;
  const g = el.getContext('2d');
  if (g) CasinoFloor.paintPerson(g, 7, 24, OUTFITS[role], 0);
  return el;
}

interface Pop {
  tableId: number;
  text: string;
  t0: number;
  /** Text colour: the table's best hand that shuffle (gold otherwise). */
  col: string;
  /** Pixel scale 1–3: how big this payout is next to recent ones. */
  sc: number;
  /** The outlined text, drawn once and then copied every frame. */
  img?: HTMLCanvasElement;
}


/** How far apart two fingers are. */
const spread = (t: TouchList): number => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);

export class CasinoFloor {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private readonly carpet: CanvasPattern | null;
  private readonly ro: ResizeObserver;
  private readonly offs: (() => void)[] = [];
  private readonly reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  private cam = { x: W / 2, y: H / 2 + 20, z: 2, tx: W / 2, ty: H / 2 + 20, tz: 2, rate: 9 };
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;
  private savedZoom = 0;
  /** Phones: the camera is locked to the whole room (no pan or zoom). The
   *  floor's box scrolls instead, and is the only thing on the tab that does. */
  private readonly lockMq = typeof matchMedia === 'function' ? matchMedia('(max-width: 600px)') : null;
  private readonly onLockChange = (): void => { this.useLayout(); this.resize(); this.fit(); };
  /** Phones get the tall portrait room; everything else the wide one. */
  /** Portrait rows with a table in them. */
  private rowsInUse(): number {
    return Math.floor(this.deps.state.tables.reduce((m, t) => Math.max(m, t.slot), 0) / 2) + 1;
  }
  /** Portrait: is the next spot for sale below the last row in use? */
  private slimSpot(): boolean {
    return (this.nextSpot() ?? 0) >= this.rowsInUse() * 2;
  }
  /** Phones: wide enough that two tables and the next spot's sign all fit. The
   *  same at any number of tables, so buying one doesn't change the zoom
   *  (except on very short screens). */
  private roomWidth(): number {
    const { clientWidth: w, clientHeight: hh } = this.el ?? { clientWidth: 0, clientHeight: 0 };
    if (!w || !hh) return PORTRAIT ? W : PORTRAIT_W;
    const need = Math.ceil((w * ONE_ROW_H) / hh / 2) * 2;
    return Math.max(PORTRAIT_W, Math.min(this.rowsInUse() > 1 ? PORTRAIT_W_MAX : PORTRAIT_W_MAX_TWO, need));
  }
  private useLayout(): void {
    const width = this.roomWidth();
    const { clientWidth: w, clientHeight: hh } = this.el ?? { clientWidth: 0, clientHeight: 0 };
    const oldW = W;
    // (At least as tall as its box, so there's never a gap under the room.)
    applyLayout(this.locked(), this.rowsInUse(), width, this.slimSpot(), w ? Math.floor((width * hh) / w) : 0);
    if (this.world) { this.world.width = W; this.world.height = H; }
    this.el?.style.setProperty('--floor-ar', `${W} / ${H}`);
    this.el?.classList.toggle('is-portrait', PORTRAIT);
    // The Pit Boss stands at the same spot in the new room, not at the old x.
    if (this.pit && W !== oldW) {
      const a = this.deps.state.pit.active, t = a ? this.deps.state.tableById(a.tableId) : undefined;
      const { x, y } = t ? this.pitSpot(t) : STAFF_POST.pit;
      Object.assign(this.pit, { x, y, route: [], key: t ? `t${t.id}` : 'post' });
    }
    this.cam.tx = this.cam.x = W / 2; this.cam.ty = this.cam.y = H / 2;
  }
  private raf: number | null = null;
  private last = 0;
  private pops: Pop[] = [];
  /** Running average of per-table payouts, for sizing the cash pops. */
  /** What each table usually pays, to size its pops. */
  private readonly popMeters = new Map<number, WinMeter>();
  /** Tables glowing because something was just bought for them. */
  private readonly glows = new Map<number, { col: string; t0: number }>();
  private hover: number | null = null;
  private hoverSpot = false;
  private hoverVisitor = false;
  private hoverBoard: BoardKey | null = null;
  private hoverTag: number | null = null;
  private hoverStaff: StaffRole | null = null;
  /** performance.now() when each manager was hired (walk-to-post animation). */
  private readonly staffArrive: Partial<Record<StaffRole, number>> = {};
  private readonly ticker = makeTickerStrip();
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private entering = false;
  /** Set by reveal() when the floor isn't laid out yet; run on show(). */
  private pendingReveal = false;
  /** Back-wall scoreboards: last value shown + when to stop flashing. */
  private boards: Record<BoardKey, { value: number; flashUntil: number }> = {
    unique: { value: -1, flashUntil: 0 },
    lifetime: { value: -1, flashUntil: 0 },
    best: { value: -1, flashUntil: 0 },
    spare: { value: -1, flashUntil: 0 },
  };

  constructor(private readonly deps: Deps) {
    const { state } = deps;
    this.canvas = h('canvas', {
      class: 'casino-floor__canvas',
      aria: { label: 'Casino floor. Drag to scroll, click a table to sit down.' },
    }) as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    applyLayout(!!this.lockMq?.matches);
    this.world = document.createElement('canvas');
    this.world.width = W;
    this.world.height = H;
    this.g = this.world.getContext('2d')!;
    this.carpet = this.g.createPattern(makeCarpetTile(), 'repeat');

    const zoomBtn = (label: string, aria: string, fn: () => void): HTMLElement =>
      h('button', { class: 'casino-floor__btn', onClick: fn, aria: { label: aria } }, label);

    this.el = h('div', { class: 'casino-floor' },
      this.canvas,
      this.hostSpot, this.jackpotSpot, this.bossSpot,
      h('div', { class: 'casino-floor__hint' }, 'DRAG OR CLICK THE FLOOR TO SCROLL · CLICK A TABLE TO SIT'),
      h('div', { class: 'casino-floor__zoom' },
        zoomBtn('−', 'Zoom out', () => this.zoomStep(-1)),
        zoomBtn('FIT', 'Fit the floor', () => this.fit()),
        zoomBtn('+', 'Zoom in', () => this.zoomStep(1)),
      ),
    );

    this.useLayout();
    // Not while a table is open: on phones the hidden floor is stretched to the
    // table's full height (a canvas thousands of pixels tall). show() resizes.
    this.ro = new ResizeObserver(() => { if (this.raf !== null) this.resize(); });
    this.ro.observe(this.el);
    this.ro.observe(this.canvas);
    this.el.addEventListener('scroll', () => { if (this.raf !== null) { floorScroll = this.el.scrollTop; this.syncMore(); } }, { passive: true });
    this.lockMq?.addEventListener('change', this.onLockChange);
    this.bindPointer();

    // Cash pops after every shuffle batch.
    this.offs.push(state.events.on('shuffleBatch', () => {
      if (this.raf === null) return;
      const now = performance.now();
      state.tables.forEach((t, i) => {
        const gain = t.lastShuffleGain;
        if (gain <= 0) return;
        // Sized against what this table usually pays, so a big hit stands out
        // on a small table too, and a big table's everyday pay doesn't.
        let meter = this.popMeters.get(t.id);
        if (!meter) this.popMeters.set(t.id, meter = new WinMeter());
        this.pops.push({
          tableId: t.id,
          text: '+$' + formatShort(gain),
          t0: now + i * 45 + 220,
          col: (t.lastTopHand && HAND_COLOR[t.lastTopHand]) || '#f0c674',
          sc: meter.add(gain, now),
        });
      });
      if (this.pops.length > 120) this.pops.splice(0, this.pops.length - 120);
    }));
    this.offs.push(state.events.on('purchase', (p) => {
      const now = performance.now();
      if (p.kind === 'table') {
        const t = state.activeTable;
        this.pops.push({ tableId: t.id, text: 'NEW TABLE!', t0: now, col: '#f0c674', sc: 2 });
        if (!this.locked()) { this.focus(t, 4); this.clamp(); }
        // (Two frames: the room may be about to grow a row.)
        else requestAnimationFrame(() => requestAnimationFrame(() => this.scrollToTable(t, true)));
      } else if (p.kind.startsWith('staff_')) {
        this.staffArrive[p.kind.slice(6) as StaffRole] = now;
      } else if (p.kind.startsWith('table_upgrade_')) {
        const t = state.activeTable;
        this.pops.push({ tableId: t.id, text: `LEVEL ${t.charms.length + 1}!`, t0: now, col: '#f0c674', sc: 2 });
      }
    }));
  }

  // ---------- Public API ----------

  show(): void {
    if (this.raf !== null) return;
    this.resize();
    this.initHome();
    this.entering = false;
    if (this.pendingReveal) this.startReveal();
    this.last = performance.now();
    this.raf = requestAnimationFrame((n) => this.frame(n));
  }

  hide(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.following = null;
    this.hover = null;
    this.hoverSpot = false;
    this.drag = null;
  }

  /** First unlock: start zoomed in on Table 1, pull back to the whole floor. */
  reveal(): void {
    this.resize();
    // Called from the purchase event, usually before the floor is shown
    // and has a size — defer until show() so the fit zoom is right.
    if (!this.cssW || this.raf === null) { this.pendingReveal = true; return; }
    this.startReveal();
  }
  private startReveal(): void {
    this.pendingReveal = false;
    const t = this.deps.state.tables[0];
    const c = t ? center(t) : { x: W / 2, y: H / 2 };
    const fit = this.fitZoom();
    this.savedZoom = fit;
    this.cam.x = c.x; this.cam.y = c.y; this.cam.z = 10;
    const home = this.homeCentre(fit);
    this.cam.tx = home.x; this.cam.ty = home.y; this.cam.tz = fit;
    this.cam.rate = this.reduced ? 40 : 1.6;
  }

  /** Coming back from a table's card view: start on that table, ease out. */
  returnFrom(tableId: number): void {
    const t = this.deps.state.tableById(tableId);
    if (!t) return;
    this.scrollToTable(t, false);
    const c = this.aim(t, 8);
    this.cam.x = this.cam.tx = c.x;
    this.cam.y = this.cam.ty = c.y;
    this.cam.z = 8;
    this.cam.tz = this.savedZoom || this.fitZoom();
    this.cam.rate = this.reduced ? 40 : 5;
    this.clamp();
  }

  /** Zoom into a table and open its card view (tour + clicks). */
  enterTable(id: number): void {
    const t = this.deps.state.tableById(id);
    if (t) this.enter(t);
  }

  /** Point the camera at the back-wall scoreboards (tour). */
  focusWall(): void {
    if (this.locked()) { this.el.scrollTo({ top: 0, behavior: this.reduced ? 'auto' : 'smooth' }); return; }
    this.cam.tx = W / 2; this.cam.ty = 40; this.cam.tz = Math.max(3, this.fitZoom() + 1);
    this.cam.rate = this.reduced ? 40 : 4;
    this.clamp();
  }

  /** Bring the spot where the tour's Casino Manager stands into view. */
  focusHost(): void {
    if (this.locked()) { this.el.scrollTo({ top: this.cssH, behavior: this.reduced ? 'auto' : 'smooth' }); return; }
    this.cam.tx = VISITOR_X; this.cam.ty = VISITOR_STOP_Y; this.cam.tz = this.fitZoom();
    this.cam.rate = this.reduced ? 40 : 3;
    this.clamp();
  }

  /** Tours: fly to the jackpot board and unveil it, show where the Pit Boss
   *  stands, or go back to the whole floor (null). */
  lookAt(what: 'jackpot' | 'pit' | null): void {
    if (this.looking === what) return;
    this.looking = what;
    this.jackpotSpot.hidden = what !== 'jackpot';
    this.bossSpot.hidden = what !== 'pit';
    if (what === 'jackpot') this.unveilAt = -1;
    if (what !== 'jackpot') this.fitView();
  }
  private looking: 'jackpot' | 'pit' | null = null;
  /** A job was just picked: keep the Pit Boss in view as he walks to its
   *  table, then go in. Leaving the floor calls it off. */
  followBoss(onArrive: () => void): void {
    const id = this.deps.state.pit.active?.tableId;
    if (id !== undefined && this.raf !== null) this.following = { id, pace: 0, onArrive };
  }
  private following: { id: number; pace: number; onArrive: () => void } | null = null;
  private stepFollow(now: number): void {
    const f = this.following;
    if (!f || this.entering) return;
    if (this.deps.state.pit.active?.tableId !== f.id) { this.following = null; this.fit(); return; }
    if (this.staffPos('pit', now).walking || document.querySelector('.fx-modal, .modal-backdrop, .tut-overlay')) return;
    this.following = null;
    f.onArrive();
    this.enterTable(f.id);
  }
  /** When the jackpot's unveiling began. -1: as soon as the floor is drawn. */
  private unveilAt: number | null = null;
  private unveilRang = false;
  /** Every frame while a tour looks at something: the floor may only just have
   *  come back from a table, or changed size, and both move the camera. */
  private holdLook(now: number): void {
    if (!this.looking && !(this.following && !this.entering)) return;
    const phone = this.locked();
    const boss = this.looking === 'pit' || this.following ? this.staffPos('pit', now) : null;
    if (phone) {
      // The floor's box can be very short: bring him to the middle of it.
      const box = this.el.clientHeight;
      const top = boss ? Math.max(0, Math.min(this.cssH - box, Math.round((boss.y - 16) * (this.cssW / W) - box / 2))) : 0;
      if (Math.abs(this.el.scrollTop - top) > 1) this.el.scrollTop = top;
    }
    if (boss) {
      // Computers: the floor's box may be too short to show the wall from home.
      if (phone) return;
      this.cam.tx = W / 2; this.cam.ty = boss.y; this.cam.tz = this.fitZoom();
      this.cam.rate = this.reduced ? 40 : 5;
      this.clamp();
      return;
    }
    if (this.unveilAt === -1) { this.unveilAt = now; this.unveilRang = false; }
    const p = BOARD_POS.spare;
    this.cam.tx = p.x + BOARD_W / 2;
    this.cam.tz = phone ? this.fitZoom() * 1.9 : Math.max(4, this.fitZoom() + 1);
    // (Phones: mid-box, which is only the top part of the canvas.)
    this.cam.ty = p.y + BOARD_H / 2 + (phone ? (this.cssH - this.el.clientHeight) / 2 / this.cam.tz : 0);
    this.cam.rate = this.reduced ? 40 : 4;
    this.clamp();
  }

  /** The floor has the whole screen, or gives it back (fullFloor.ts). Call it
   *  once the page has made the room. */
  setFull(on: boolean): void {
    if (this.full === on) return;
    this.full = on;
    this.listenPinch(on);
    // The same part of the floor stays at the top.
    const top = this.cssW ? this.el.scrollTop / (this.cssW / W) : null;
    this.resize();
    if (!this.cssW) return;
    if (!this.locked()) { this.fit(); return; }
    if (top !== null) this.el.scrollTop = top * (this.cssW / W);
    this.el.scrollLeft = (this.el.scrollWidth - this.el.clientWidth) / 2;
  }

  /** A press of the full-screen floor's − or +. */
  zoomBy(dir: 1 | -1): void {
    if (!this.locked()) { this.zoomStep(dir); return; }
    const now = this.zoomNow(), out = this.zoomOut();
    const steps = [...new Set([out, ...ZOOMS])];
    const to = dir > 0 ? steps.find((z) => z > now + 0.01) : steps.reverse().find((z) => z < now - 0.01);
    if (to === undefined) return;
    const r = this.el.getBoundingClientRect();
    this.zoomTo(to, r.left + r.width / 2, r.top + r.height / 2);
  }

  /** Back to the whole-floor view (tour). */
  fitView(): void {
    if (this.locked()) this.el.scrollTo({ top: this.homeScroll(), behavior: this.reduced ? 'auto' : 'smooth' });
    this.fit();
  }

  destroy(): void {
    this.hide();
    this.ro.disconnect();
    this.lockMq?.removeEventListener('change', this.onLockChange);
    for (const off of this.offs) off();
  }

  // ---------- Camera ----------

  private locked(): boolean { return !!this.lockMq?.matches; }

  private full = false;
  /** Phones, full screen: the zoom that shows the whole room. */
  private zoomOut(): number {
    const { clientWidth: w, clientHeight: hh } = this.el;
    return w && hh ? Math.min(1, (hh * W) / (H * w)) : 1;
  }
  private zoomNow(): number { return Math.max(this.zoomOut(), floorZoom); }
  /** Phones: zoom the full-screen floor, keeping what's at this spot on the
   *  screen where it is. */
  private zoomTo(z: number, x: number, y: number): void {
    const out = this.zoomOut();
    const a = this.canvas.getBoundingClientRect();
    const fx = (x - a.left) / a.width, fy = (y - a.top) / a.height;
    floorZoom = z <= out + 0.01 ? 0 : Math.min(ZOOM_MAX, z);
    this.resize();
    const b = this.canvas.getBoundingClientRect();
    this.el.scrollLeft += b.left + fx * b.width - x;
    this.el.scrollTop += b.top + fy * b.height - y;
  }

  private fitZoom(): number {
    if (!this.cssW || !this.cssH) return 2;
    // Phones: exactly the whole room, even if that's under 1 css px per art px.
    if (this.locked()) return Math.min(this.cssW / W, this.cssH / H);
    const z = Math.round(Math.min(this.cssW / W, this.cssH / H) * 1.15);
    // Keep the pixel text readable on desktop even when the floor box is
    // short; the player scrolls to see the rest of the room.
    // (The Quick Shop column narrows the stage on laptops; the middle two
    // tables of a row need 640.)
    const min = this.cssW >= 645 ? 2 : 1;
    return Math.max(min, Math.min(5, z));
  }
  /** First time the floor has a size: fit zoom + home view (top of the
   *  room, i.e. the ticker, at the top). Waits until it's laid out. */
  private initHome(): void {
    if (this.savedZoom || !this.cssW || !this.cssH) return;
    if (this.locked()) {
      this.el.scrollTop = floorScroll ?? this.homeScroll();
    }
    this.savedZoom = this.fitZoom();
    this.cam.z = this.cam.tz = this.savedZoom;
    const home = this.homeCentre(this.savedZoom);
    this.cam.x = this.cam.tx = home.x;
    this.cam.y = this.cam.ty = home.y;
  }

  /** Camera centre for the home view at zoom `z`: centred left-right,
   *  with the top of the room (the news ticker) at the top of the view.
   *  On a short screen it sits just low enough to show all of the first
   *  row of tables. If the whole room fits, it's simply centred. */
  private homeCentre(z: number): { x: number; y: number } {
    const hh = this.cssH ? this.cssH / (2 * z) : H / 2;
    const row = SLOTS[0]!.y + TH + FH + PLATE_H + 8;
    return { x: W / 2, y: hh * 2 >= H ? H / 2 : Math.max(hh, row - hh) };
  }
  private fit(): void {
    this.cam.tz = this.fitZoom();
    const home = this.homeCentre(this.cam.tz);
    this.cam.tx = home.x; this.cam.ty = home.y; this.cam.rate = 6;
    this.savedZoom = this.cam.tz;
  }
  private zoomStep(dir: number): void {
    this.cam.tz = Math.max(1, Math.min(6, Math.round(this.cam.tz) + dir));
    this.cam.rate = 9;
    this.savedZoom = this.cam.tz;
    this.clamp();
  }
  /** Phones: as near the top as still shows all of the first row of tables. */
  private homeScroll(): number {
    const p = SLOTS[0]!;
    return Math.max(0, (p.y + TH + FH + 8) * (this.cssW / W) - this.el.clientHeight);
  }
  /** Phones: bring a table into the floor's box. */
  private scrollToTable(t: TableState, smooth: boolean): void {
    if (!this.locked() || !this.cssW) return;
    const z = this.cssW / W;
    const top = (center(t).y - 44) * z, bottom = (center(t).y + 40) * z;
    const { scrollTop, clientHeight } = this.el;
    if (top >= scrollTop && bottom <= scrollTop + clientHeight) return;
    // Just far enough, so the wall stays in view if it can.
    const to = Math.max(0, top < scrollTop || bottom - top > clientHeight ? top : bottom - clientHeight);
    this.el.scrollTo({ top: to, behavior: smooth && !this.reduced ? 'smooth' : 'auto' });
  }
  /** Phones: is there more floor below the box? (CSS shades its bottom edge.) */
  private syncMore(): void {
    this.el.parentElement?.classList.toggle('has-more-floor', this.locked() && this.el.scrollTop + this.el.clientHeight < this.cssH - 8);
  }
  /** Camera centre that puts a table mid-view at zoom `z`. On phones the view
   *  is the part of the canvas that's scrolled into the box. */
  private aim(t: TableState, z: number): { x: number; y: number } {
    const c = center(t);
    if (!this.locked()) return c;
    return {
      x: c.x + (this.cssW / 2 + this.canvas.offsetLeft - this.el.scrollLeft - this.el.clientWidth / 2) / z,
      y: c.y + (this.cssH / 2 - this.el.scrollTop - this.el.clientHeight / 2) / z,
    };
  }
  private focus(t: TableState, rate: number, z = 1): void {
    const c = this.aim(t, z);
    this.cam.tx = c.x; this.cam.ty = c.y; this.cam.rate = rate;
  }
  /** Keep the camera over the room: no scrolling off into the void past
   *  the walls (the room is centred when it's smaller than the view). */
  private clamp(): void {
    const z = this.cam.tz || 1;
    if (this.locked() && z <= this.fitZoom() + 1e-6) { this.cam.tx = W / 2; this.cam.ty = H / 2; return; }
    const hw = this.cssW ? this.cssW / (2 * z) : 0;
    const hh = this.cssH ? this.cssH / (2 * z) : 0;
    const pad = 4;
    const fitAxis = (v: number, half: number, size: number): number =>
      half * 2 >= size + pad * 2 ? size / 2 : Math.max(half - pad, Math.min(size - half + pad, v));
    this.cam.tx = fitAxis(this.cam.tx, hw, W);
    this.cam.ty = fitAxis(this.cam.ty, hh, H);
  }
  /** Phones: the box height the room was last laid out for. */
  private boxH = 0;
  private resize(): void {
    if (this.locked() && (this.roomWidth() !== W || this.boxH !== this.el.clientHeight)) { this.boxH = this.el.clientHeight; this.useLayout(); }
    const z = this.full && this.locked() ? this.zoomNow() : 1;
    const width = z === 1 ? '' : `${z * 100}%`;
    if (this.canvas.style.width !== width) this.canvas.style.width = width;
    // Phones: the canvas is the whole room, taller than the box it scrolls in.
    const r = (this.locked() ? this.canvas : this.el).getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const old = this.homeCentre(this.savedZoom || 1);
    const atHome = !this.locked() && !!this.savedZoom && !this.entering && this.cam.tz === this.savedZoom
      && Math.abs(this.cam.tx - old.x) < 1 && Math.abs(this.cam.ty - old.y) < 1;
    const resized = this.cssW !== r.width || this.cssH !== r.height;
    this.cssW = r.width; this.cssH = r.height;
    // (Zoomed in, the canvas is bigger already: no need for more pixels as well.)
    this.dpr = Math.min(window.devicePixelRatio || 1, 3) / Math.max(1, z);
    // Computers: a home view stays one.
    if (atHome && resized) {
      this.fit();
      this.cam.x = this.cam.tx; this.cam.y = this.cam.ty; this.cam.z = this.cam.tz;
    }
    // Phones: keep the whole room in view as the box resizes.
    if (this.locked() && this.savedZoom && !this.entering && this.cam.tz < 7) {
      const still = this.cam.z === this.cam.tz;
      this.savedZoom = this.cam.tz = this.fitZoom();
      this.clamp();
      if (still) { this.cam.z = this.cam.tz; this.cam.x = this.cam.tx; this.cam.y = this.cam.ty; }
    }
    this.syncMore();
    // Drawn here, not a frame later: a new size leaves the canvas blank.
    if (this.raf !== null) { this.drawWorld(performance.now()); this.blit(); }
  }
  /** Phones, whole room in view: the canvas is one pixel per art pixel and
   *  the browser scales it up (image-rendering: pixelated), which is about a
   *  tenth of the pixels to draw and send to the screen every frame. */
  private small = false;
  private sizeCanvas(small: boolean): void {
    this.small = small;
    const w = small ? W : Math.max(1, Math.round(this.cssW * this.dpr));
    const hgt = small ? H : Math.max(1, Math.round(this.cssH * this.dpr));
    // (Setting a size clears the canvas, so only when it changes.)
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== hgt) this.canvas.height = hgt;
  }
  /** Is the camera resting on the whole room of a phone? */
  private wholeRoom(): boolean {
    return this.locked() && this.cam.z === this.cam.tz && this.cam.z <= this.fitZoom() + 1e-6
      && Math.abs(this.cam.x - W / 2) < 0.1 && Math.abs(this.cam.y - H / 2) < 0.1;
  }
  /** Device pixels per world pixel. Once the camera settles, snap it to a
   *  whole number so every art pixel is the same size (Windows display
   *  scaling at 125%/150% otherwise gives uneven, blurry-looking pixels). */
  private pxScale(): number {
    const s = this.cam.z * this.dpr;
    // Locked phone view: rounding would push the room past the edges.
    if (this.locked() && this.cam.z <= this.fitZoom() + 1e-6) return s;
    return this.cam.z === this.cam.tz ? Math.max(1, Math.round(s)) : s;
  }
  private toWorld(sx: number, sy: number): { x: number; y: number } {
    if (this.small) return { x: (sx / this.cssW) * W, y: (sy / this.cssH) * H };
    const s = this.pxScale();
    const ox = Math.round(this.canvas.width / 2 - this.cam.x * s);
    const oy = Math.round(this.canvas.height / 2 - this.cam.y * s);
    return { x: (sx * this.dpr - ox) / s, y: (sy * this.dpr - oy) / s };
  }
  private tableAt(wx: number, wy: number): TableState | null {
    for (const t of this.deps.state.tables) {
      const p = SLOTS[t.slot];
      if (!p) continue;
      if (wx >= p.x - 2 && wx <= p.x + TW + 2 && wy >= p.y - 12 && wy <= p.y + TH + FH + 2) return t;
    }
    return null;
  }
  private nextSpot(): number | null {
    const st = this.deps.state;
    if (st.tables.length >= SLOTS.length) return null;
    const used = new Set(st.tables.map((t) => t.slot));
    for (let i = 0; i < SLOTS.length; i++) if (!used.has(i)) return i;
    return null;
  }
  /** Where the visitor's feet are right now (and whether he's walking). */
  private visitorPos(v: Visitor, now = Date.now()): { x: number; y: number; walking: boolean } {
    const p = Math.min(1, Math.max(0, (now - v.phaseAt) / VISITOR_TUNING.walkMs));
    const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    if (v.phase === 'arriving') {
      return { x: VISITOR_X, y: VISITOR_START_Y + (VISITOR_STOP_Y - VISITOR_START_Y) * ease, walking: p < 1 };
    }
    if (v.phase === 'leaving') {
      return { x: VISITOR_X, y: VISITOR_STOP_Y + (VISITOR_START_Y - VISITOR_STOP_Y) * ease, walking: p < 1 };
    }
    return { x: VISITOR_X, y: VISITOR_STOP_Y, walking: false };
  }
  private visitorAt(wx: number, wy: number): boolean {
    const st = this.deps.state;
    const v = st.visitor;
    if (!v || !visitorAvailable(st)) return false;
    const p = this.visitorPos(v);
    return Math.abs(wx - p.x) <= 8 && wy >= p.y - 34 && wy <= p.y + 3;
  }

  private canTag(): boolean {
    return tableUpgradesOpen(this.deps.state.angel.levels);
  }

  /** The table whose UPGRADE tag is under the pointer, if any. */
  private tagAt(wx: number, wy: number): number | null {
    if (!this.deps.onUpgradeTable || !this.canTag()) return null;
    for (const t of this.deps.state.tables) {
      const p = SLOTS[t.slot];
      if (!p || t.lines.length < TABLE_DECK_COUNT) continue;
      const r = tagRect(p.x, p.y);
      if (wx >= r.x - 2 && wx <= r.x + TAG_W + 2 && wy >= r.y - 2 && wy <= r.y + TAG_H + 2) return t.id;
    }
    return null;
  }

  private boardAt(wx: number, wy: number): (typeof BOARDS)[number] | null {
    if (!this.deps.onOpenView) return null;
    for (const b of BOARDS) {
      if (b.view === 'pit' && (!this.deps.state.staff.pit || !this.deps.onStaff)) continue;
      const p = BOARD_POS[b.key];
      if (wx >= p.x - 2 && wx <= p.x + BOARD_W + 2 && wy >= p.y - 2 && wy <= p.y + BOARD_H + 2) return b;
    }
    return null;
  }

  private spotAt(wx: number, wy: number): boolean {
    const slot = this.nextSpot();
    if (slot === null) return false;
    const p = SLOTS[slot]!;
    // (The sign on the wall gets a little extra round it, for fingers.)
    if (SLIM_SPOT) return wx >= p.x - 6 && wx <= p.x + TW + 6 && wy >= this.slimY() - 8;
    return wx >= p.x && wx <= p.x + TW && wy >= p.y && wy <= p.y + TH + FH;
  }
  /** Top of the slim FOR SALE sign: on the front wall, beside the entrance. */
  private slimY(): number {
    return H - 12;
  }

  // ---------- Input ----------

  /** Phones, full screen: two fingers zoom. Listening only while it can, as a
   *  listener that may stop a swipe makes the browser check before it scrolls. */
  private pinch: { gap: number; z: number } | null = null;
  private readonly onPinchStart = (e: TouchEvent): void => {
    this.onPinchEnd();
    if (!this.locked() || this.entering || e.touches.length !== 2) return;
    e.preventDefault();
    this.drag = null;
    this.pinch = { gap: Math.max(20, spread(e.touches)), z: this.zoomNow() };
    this.el.addEventListener('touchmove', this.onPinchMove, { passive: false });
  };
  private readonly onPinchMove = (e: TouchEvent): void => {
    if (!this.pinch || e.touches.length !== 2) return;
    e.preventDefault();
    this.drag = null;
    const a = e.touches[0]!, b = e.touches[1]!;
    this.zoomTo(this.pinch.z * (spread(e.touches) / this.pinch.gap), (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
  };
  private readonly onPinchEnd = (): void => {
    this.pinch = null;
    this.el.removeEventListener('touchmove', this.onPinchMove);
  };
  private listenPinch(on: boolean): void {
    const set = on ? 'addEventListener' : 'removeEventListener';
    this.el[set]('touchstart', this.onPinchStart as EventListener, { passive: false } as AddEventListenerOptions);
    this.el[set]('touchend', this.onPinchEnd);
    this.el[set]('touchcancel', this.onPinchEnd);
    if (!on) this.onPinchEnd();
  }

  private bindPointer(): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (this.entering) return;
      c.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
    });
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect();
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (!this.drag.moved && Math.hypot(dx, dy) > 4) { this.drag.moved = true; c.classList.add('is-dragging'); }
        if (this.drag.moved && !this.locked()) {
          this.cam.tx -= dx / this.cam.z; this.cam.ty -= dy / this.cam.z; this.clamp();
          this.cam.x = this.cam.tx; this.cam.y = this.cam.ty;
          this.drag.x = e.clientX; this.drag.y = e.clientY;
        }
        return;
      }
      const w = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      this.hoverStaff = this.staffAt(w.x, w.y);
      this.hoverVisitor = this.visitorAt(w.x, w.y);
      this.hoverTag = this.hoverVisitor ? null : this.tagAt(w.x, w.y);
      this.hoverBoard = this.hoverVisitor || this.hoverTag !== null ? null : (this.boardAt(w.x, w.y)?.key ?? null);
      const t = this.hoverVisitor || this.hoverBoard || this.hoverTag !== null ? null : this.tableAt(w.x, w.y);
      this.hover = t ? t.id : null;
      this.hoverSpot = !t && !this.hoverVisitor && !this.hoverBoard && this.hoverTag === null && this.spotAt(w.x, w.y);
      c.classList.toggle('is-hover', !!t || this.hoverSpot || this.hoverVisitor || !!this.hoverBoard || this.hoverTag !== null || this.hoverStaff !== null);
    });
    c.addEventListener('pointerup', (e) => {
      if (!this.drag) return;
      const wasDrag = this.drag.moved;
      this.drag = null;
      c.classList.remove('is-dragging');
      if (wasDrag) return;
      this.eatClick();
      const r = c.getBoundingClientRect();
      const w = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      if (this.visitorAt(w.x, w.y)) { this.deps.onVisitor?.(); return; }
      const staff = this.staffAt(w.x, w.y);
      if (staff) {
        if (this.deps.onStaff) { this.deps.onStaff(staff); return; }
        if (staff === 'floor' && this.fm?.at != null) {
          const ft = this.deps.state.tableById(this.fm.at);
          if (ft) { this.enter(ft); return; }
        }
      }
      const tag = this.tagAt(w.x, w.y);
      if (tag !== null) { this.deps.onUpgradeTable?.(tag); return; }
      const board = this.boardAt(w.x, w.y);
      if (board) {
        if (board.view === 'pit') this.deps.onStaff?.('pit'); else this.deps.onOpenView?.(board.view);
        return;
      }
      const t = this.tableAt(w.x, w.y);
      if (t) this.enter(t);
      else if (this.spotAt(w.x, w.y)) {
        if (!this.deps.purchases.buyTable()) {
          const check = this.deps.purchases.canBuyTable();
          this.deps.state.events.emit('toast', {
            message: `${check.reason ?? 'Cannot buy a table'} — next table costs $${formatShort(check.cost)}`,
            variant: 'warn',
          });
        }
      } else if (!this.locked()) {
        this.cam.tx = w.x; this.cam.ty = w.y; this.cam.rate = 5; this.clamp();
      }
    });
    // Phones: the browser takes over a swipe to scroll the floor.
    c.addEventListener('pointercancel', () => { this.drag = null; c.classList.remove('is-dragging'); });
    c.addEventListener('pointerleave', () => {
      if (!this.drag) { this.hover = null; this.hoverSpot = false; this.hoverVisitor = false; this.hoverBoard = null; this.hoverTag = null; this.hoverStaff = null; c.classList.remove('is-hover'); }
    });
    c.addEventListener('wheel', (e) => {
      if (this.locked()) return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const sx = e.clientX - r.left, sy = e.clientY - r.top;
      const w = this.toWorld(sx, sy);
      const nz = Math.max(1, Math.min(6, Math.round(this.cam.tz) + (e.deltaY < 0 ? 1 : -1)));
      this.cam.tz = nz;
      this.cam.tx = w.x - (sx - this.cssW / 2) / nz;
      this.cam.ty = w.y - (sy - this.cssH / 2) / nz;
      this.cam.rate = 10; this.clamp();
      this.savedZoom = nz;
    }, { passive: false });
  }

  /** Touch: the browser sends this press's click after pointerup, to whatever
   *  is there by then. Don't let it press a button (or the backdrop) of the
   *  window this press just opened: it used to pick a Pit Boss job by itself. */
  private eatClick(): void {
    const done = (): void => {
      document.removeEventListener('click', eat, true);
      document.removeEventListener('pointerdown', done, true);
    };
    const eat = (e: MouseEvent): void => {
      done();
      if (e.target !== this.canvas) { e.stopImmediatePropagation(); e.preventDefault(); }
    };
    document.addEventListener('click', eat, true);
    document.addEventListener('pointerdown', done, true);
    window.setTimeout(done, 400);
  }
  /** Zoom into a table, then open its card view. */
  private enter(t: TableState): void {
    this.entering = true;
    this.hover = null;
    this.savedZoom = this.cam.tz;
    this.focus(t, this.reduced ? 40 : 7, 8);
    this.cam.tz = 8;
    window.setTimeout(() => {
      this.entering = false;
      this.deps.purchases.openTable(t.id);
    }, this.reduced ? 0 : 360);
  }

  // ---------- Loop ----------

  private frame(now: number): void {
    this.raf = requestAnimationFrame((n) => this.frame(n));
    const dt = Math.min(100, now - this.last);
    this.last = now;
    this.holdLook(now);
    this.stepFollow(now);
    const k = 1 - Math.exp((-dt / 1000) * this.cam.rate);
    this.cam.x += (this.cam.tx - this.cam.x) * k;
    this.cam.y += (this.cam.ty - this.cam.y) * k;
    const lz = Math.log(this.cam.z);
    this.cam.z = Math.exp(lz + (Math.log(this.cam.tz) - lz) * k);
    if (Math.abs(this.cam.z - this.cam.tz) < 0.003) this.cam.z = this.cam.tz;
    if (!this.cssW) this.resize();
    if (!this.savedZoom) this.initHome();
    // While the camera is still, the floor's pixel-art motion (ticker,
    // walkers, pops, bulbs) looks the same at 30 fps, so draw every other
    // frame: halves the floor's CPU cost. Camera moves stay at full rate.
    const moving = !!this.drag || this.entering
      || Math.abs(this.cam.tx - this.cam.x) > 0.05 || Math.abs(this.cam.ty - this.cam.y) > 0.05 || this.cam.z !== this.cam.tz;
    if (!moving && now - this.lastDraw < 30) return;
    this.lastDraw = now;
    this.drawWorld(now);
    this.blit();
    if (this.looking === 'jackpot') this.layOver(this.jackpotSpot, BOARD_POS.spare.x - 4, BOARD_POS.spare.y - 4, BOARD_W + 8, BOARD_H + 8);
    else if (this.looking === 'pit' && this.deps.state.staff.pit) {
      const p = this.staffPos('pit', now);
      this.layOver(this.bossSpot, Math.round(p.x) - 20, Math.round(p.y) - 34, 41, 38);
    }
  }
  private lastDraw = 0;

  private blit(): void {
    const { ctx, canvas } = this;
    this.sizeCanvas(this.wholeRoom());
    if (this.small) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.world, 0, 0);
      return;
    }
    const s = this.pxScale();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#07060a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    const ox = Math.round(canvas.width / 2 - this.cam.x * s);
    const oy = Math.round(canvas.height / 2 - this.cam.y * s);
    ctx.setTransform(s, 0, 0, s, ox, oy);
    ctx.drawImage(this.world, 0, 0);
  }

  // ---------- Drawing ----------

  private txt(s: string, x: number, y: number, col: string, sc = 1): void {
    const g = this.g;
    g.fillStyle = col;
    let cx = Math.round(x);
    const yy = Math.round(y);
    for (const ch of s.toUpperCase()) {
      const gl = FONT[ch];
      if (gl) {
        for (let r = 0; r < 5; r++) {
          for (const [b, w] of RUNS[gl[r]!]!) g.fillRect(cx + b * sc, yy + r * sc, w * sc, sc);
        }
        if (ch === TICKED) { g.fillRect(cx + sc, yy - sc, sc, sc); g.fillRect(cx + sc, yy + 5 * sc, sc, sc); }
      }
      cx += 4 * sc;
    }
  }
  private bigTxt(s: string, x: number, y: number, col: string, sc = 1): void {
    const g = this.g;
    g.fillStyle = col;
    let cx = Math.round(x);
    const yy = Math.round(y);
    for (const ch of s.toUpperCase()) {
      const gl = BIG_FONT[ch];
      const w = gl?.[0] ?? 3;
      if (gl) {
        for (let r = 0; r < 7; r++) {
          for (let b = 0; b < w; b++) if ((gl[r + 1]! >> (w - 1 - b)) & 1) g.fillRect(cx + b * sc, yy + r * sc, sc, sc);
        }
      }
      cx += (w + 1) * sc;
    }
  }
  /** Text on a table: the bigger font on phones, 3x5 elsewhere. */
  private tableTxt(s: string, x: number, y: number, col: string, sc = 1): void {
    if (PORTRAIT) this.bigTxt(s, x, y, col, sc);
    else this.txt(s, x, y, col, sc);
  }
  private txtOut(s: string, x: number, y: number, col: string, out: string, sc = 1): void {
    for (const [dx, dy] of OUTLINE) this.txt(s, x + dx, y + dy, out, sc);
    this.txt(s, x, y, col, sc);
  }
  private cut(x: number, y: number, w: number, hh: number, col: string): void {
    const g = this.g;
    g.fillStyle = col;
    g.fillRect(x + 2, y, w - 4, hh);
    g.fillRect(x + 1, y + 1, w - 2, hh - 2);
    g.fillRect(x, y + 2, w, hh - 4);
  }

  private drawWorld(now: number): void {
    // Phones: the room grows a row once a table opens the next one up.
    if (PORTRAIT && (this.rowsInUse() !== PORTRAIT_ROWS || this.slimSpot() !== SLIM_SPOT)) this.useLayout();
    const g = this.g;
    const st = this.deps.state;
    g.clearRect(0, 0, W, H);
    this.drawRoom(now);
    const used = new Set(st.tables.map((t) => t.slot));
    const next = this.nextSpot();
    for (let s = 0; s < SLOTS.length; s++) if (!used.has(s) && !(SLIM_SPOT && s === next)) this.drawSpot(s, s === next);
    this.sortCharms();
    const order = st.tables.slice().sort((a, b) => (SLOTS[a.slot]?.y ?? 0) - (SLOTS[b.slot]?.y ?? 0));
    for (const t of order) this.drawTable(t, now);
    // (The sign on the front wall goes over a hot table's flames.)
    if (SLIM_SPOT && next !== null) this.drawSpot(next, true);
    for (const role of STAFF_ORDER) if (st.staff[role] && !(role === 'casino' && st.tourHost)) this.drawStaff(role, now);
    this.drawHeatWave();
    this.drawCrowd(now);
    if (st.visitor) this.drawVisitor(st.visitor, now);
    this.drawHost(now);
    this.drawUnveiling(now);
    this.drawPops(now);
  }

  /** The parts of the room that never change (carpet, walls, sign), drawn once
   *  per room shape and copied in every frame. */
  private room: HTMLCanvasElement | null = null;
  private staticRoom(): HTMLCanvasElement {
    if (this.room && this.room.width === W && this.room.height === H) return this.room;
    const room = document.createElement('canvas');
    room.width = W; room.height = H;
    const floor = this.g;
    const g = this.g = room.getContext('2d')!;
    if (this.carpet) { g.fillStyle = this.carpet; g.fillRect(12, FLOOR_Y, W - 24, H - FLOOR_Y - 12); }
    // Red runner from the entrance up the centre aisle
    g.fillStyle = '#6e1b26'; g.fillRect(AISLE_X - 20, FLOOR_Y, 40, H - FLOOR_Y);
    g.fillStyle = '#8a2533';
    for (let y = FLOOR_Y + 6; y < H; y += 8) { g.fillRect(AISLE_X - 4, y, 8, 2); g.fillRect(AISLE_X - 2, y + 2, 4, 2); }
    g.fillStyle = '#c9a14a'; g.fillRect(AISLE_X - 20, FLOOR_Y, 2, H - FLOOR_Y); g.fillRect(AISLE_X + 18, FLOOR_Y, 2, H - FLOOR_Y);

    // Back wall: cap + visible face
    g.fillStyle = '#120d0b'; g.fillRect(0, 0, W, 11);
    g.fillStyle = '#3a2a22'; g.fillRect(0, 10, W, 1);
    const faceH = FLOOR_Y - 22;
    g.fillStyle = '#3a1d2b'; g.fillRect(12, 11, W - 24, faceH);
    g.fillStyle = '#4a2638';
    for (let x = 14; x < W - 12; x += 8) g.fillRect(x, 11, 2, faceH);
    g.fillStyle = '#2c1810'; g.fillRect(12, FLOOR_Y - 12, W - 24, 11);
    g.fillStyle = '#7a4d33'; g.fillRect(12, FLOOR_Y - 12, W - 24, 1);
    g.fillStyle = '#4a2c1c'; for (let x = 20; x < W - 12; x += 24) g.fillRect(x, FLOOR_Y - 9, 16, 6);
    g.fillStyle = '#0c0806'; g.fillRect(12, FLOOR_Y - 1, W - 24, 1);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(12, FLOOR_Y, W - 24, 4);

    // Marquee sign
    const { sw, sx0 } = signBox();
    g.fillStyle = '#000'; g.fillRect(sx0 - 2, 13, sw + 4, 24);
    g.fillStyle = '#140d0a'; g.fillRect(sx0, 15, sw, 20);
    this.txt(SIGN[0], Math.round(sx0 + sw / 2 - txtW(SIGN[0], 2) / 2), 16, '#f0c674', 2);
    this.bigTxt(SIGN[1], Math.round(sx0 + sw / 2 - bigW(SIGN[1]) / 2), 27, '#ff8a9c');

    // Side walls (caps only)
    g.fillStyle = '#120d0b'; g.fillRect(0, 0, 12, H); g.fillRect(W - 12, 0, 12, H);
    g.fillStyle = '#3a2a22'; g.fillRect(11, 11, 1, H - 11); g.fillRect(W - 12, 11, 1, H - 11);
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(12, FLOOR_Y, 3, H - FLOOR_Y - 12); g.fillRect(W - 15, FLOOR_Y, 3, H - FLOOR_Y - 12);

    // Front wall cap with entrance
    const e0 = AISLE_X - 24, e1 = AISLE_X + 24;
    g.fillStyle = '#120d0b'; g.fillRect(0, H - 12, e0, 12); g.fillRect(e1, H - 12, W - e1, 12);
    g.fillStyle = '#3a2a22'; g.fillRect(12, H - 12, e0 - 12, 1); g.fillRect(e1, H - 12, W - e1 - 12, 1);
    g.fillStyle = '#c9a14a'; g.fillRect(e0, H - 12, 48, 1);
    this.txt('ENTRANCE', AISLE_X - txtW('ENTRANCE') / 2, H - 9, '#e8c4a0');
    this.g = floor;
    return (this.room = room);
  }

  private drawRoom(now: number): void {
    const g = this.g;
    g.drawImage(this.staticRoom(), 0, 0);
    this.drawTicker(now);

    // Sconces
    for (const { x: sx, y: sy } of SCONCES) {
      const o = sy - 13;
      const f = this.reduced ? 0.16 : 0.16 + 0.05 * Math.sin(now / 300 + sx);
      g.fillStyle = `rgba(240,198,116,${f})`;
      g.fillRect(sx - 8, 16 + o, 16, 16); g.fillRect(sx - 5, 13 + o, 10, 22);
      g.fillStyle = '#7a5a1e'; g.fillRect(sx - 2, 26 + o, 4, 6);
      g.fillStyle = '#f0c674'; g.fillRect(sx - 1, 21 + o, 2, 5);
    }

    // Marquee sign's bulbs
    const { sw, sx0 } = signBox();
    const phase = this.reduced ? 0 : Math.floor(now / 260) % 2;
    for (let i = 0; i <= sw; i += 6) {
      g.fillStyle = (i / 6) % 2 === phase ? '#fff1c4' : '#7a5a1e';
      g.fillRect(sx0 + i - 1, 13, 2, 2); g.fillRect(sx0 + i - 1, 35, 2, 2);
    }

    // Scoreboards either side of the sign: lifetime $ left, unique shuffles right.
    const st = this.deps.state;
    const money = Math.floor((st.home ?? st).stats.lifetimeMoney);
    this.drawScoreboard(now, 'lifetime', 'LIFETIME EARNINGS',
      money, money < 100_000_000 ? '$' + money : '$' + formatShort(money));
    const uniq = (st.home ?? st).shuffleArchive.uniqueCount;
    this.drawScoreboard(now, 'unique', 'UNIQUE SHUFFLES',
      uniq, uniq < 1_000_000_000 ? String(uniq) : formatShort(uniq));
    // Best line ever: one deck's whole score from one shuffle, the same record
    // as the Archive's Best Line. (Labels fit up to 20 letters on a board.)
    const best = Math.floor(st.shuffleArchive.bestScore || 0);
    this.drawScoreboard(now, 'best', 'BEST SCORING SHUFFLE',
      best, best < 100_000_000 ? '$' + best : '$' + formatShort(best));
    // Top-left: the Pit Boss's jackpot (builds once he's hired).
    if (st.staff.pit) {
      const jp = Math.floor(st.pit.jackpot);
      this.drawScoreboard(now, 'spare', 'JACKPOT', jp, this.spinning(now, jp < 100_000_000 ? '$' + jp : '$' + formatShort(jp)), true);
    } else {
      this.drawScoreboard(now, 'spare', `${staffKnown(st, 'pit') ? 'JACKPOT' : MYSTERY_NAME} ${staffRuledOut(st, 'pit') ? 'OFF THIS RUN' : `AT ${STAFF_ROLES.pit.tablesNeeded} TABLES`}`, 0, '');
    }

    this.drawPopularity(now);
  }

  /**
   * LED scoreboard on the back wall: amber digits over dim "8" ghost
   * segments, right-aligned in 9 slots, with a short flash whenever the
   * number goes up. Plain digits like a real board; callers switch to
   * the short form once a value outgrows the slots.
   */
  private drawScoreboard(
    now: number,
    key: BoardKey,
    label: string,
    value: number,
    text: string,
    /** Jackpot board: gold digits that glow, flashing on a big jump only. */
    jackpot = false,
  ): void {
    const g = this.g;
    const b = this.boards[key];
    // (The jackpot rises every shuffle; only flash when it jumps by 2%+.)
    if (b.value >= 0 && value > b.value && !this.reduced && (!jackpot || value > b.value * 1.02 + 1)) b.flashUntil = now + 220;
    b.value = value;

    const DIGITS = 9;
    const bw = DIGITS * 8 + 10;             // 82px board
    const bx = BOARD_POS[key].x, by = BOARD_POS[key].y, bh = BOARD_H;
    // Frame: dark outline, brass rim, black glass
    g.fillStyle = '#000'; g.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    const hot = this.hoverBoard === key;
    g.fillStyle = hot ? '#fff1c4' : '#c9a14a'; g.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    g.fillStyle = '#7a5a1e'; g.fillRect(bx - 1, by + bh, bw + 2, 1);
    g.fillStyle = '#0a0806'; g.fillRect(bx, by, bw, bh);
    // Mounting bolts
    g.fillStyle = '#fff1c4';
    g.fillRect(bx + 1, by + 1, 1, 1); g.fillRect(bx + bw - 2, by + 1, 1, 1);
    g.fillRect(bx + 1, by + bh - 2, 1, 1); g.fillRect(bx + bw - 2, by + bh - 2, 1, 1);

    this.txt(label, bx + bw / 2 - txtW(label) / 2, by + 3, jackpot ? '#ffd23a' : '#a8742a');

    const dy = by + 11;
    const right = bx + bw - 5;
    for (let i = 0; i < DIGITS; i++) this.txt('8', right - (i + 1) * 8 + 1, dy, '#2a1a08', 2);
    const shown = text.slice(-DIGITS);
    const flash = now < b.flashUntil;
    g.fillStyle = flash ? 'rgba(255, 241, 196, 0.16)' : 'rgba(255, 179, 71, 0.08)';
    if (shown.length) g.fillRect(right - shown.length * 8 - 1, dy - 1, shown.length * 8 + 2, 12);
    const glow = jackpot && !this.reduced ? 0.5 + 0.5 * Math.sin(now / 400) : 0;
    if (jackpot) {
      // Pulsing gold rim + a little "$" lamp each side.
      g.fillStyle = `rgba(255, 210, 90, ${0.25 + glow * 0.35})`;
      g.fillRect(bx - 2, by - 2, bw + 4, 1); g.fillRect(bx - 2, by + bh + 1, bw + 4, 1);
    }
    if (jackpot) this.drawJackpotLamps(now, bx, by, bw, bh);
    const lit = flash ? '#fff1c4' : jackpot ? (glow > 0.6 ? '#fff1a0' : '#ffd23a') : '#ffb347';
    for (let i = 0; i < shown.length; i++) {
      this.txt(shown[shown.length - 1 - i]!, right - (i + 1) * 8 + 1, dy, lit, 2);
    }
    if (hot) {
      const tip = 'OPEN ' + (BOARDS.find((x) => x.key === key)?.tip ?? '');
      const tw = txtW(tip) + 6;
      const tx = Math.round(bx + bw / 2 - tw / 2), ty = by + bh + 4;
      g.fillStyle = '#000'; g.fillRect(tx - 1, ty - 1, tw + 2, 11);
      g.fillStyle = '#c95a26'; g.fillRect(tx, ty, tw, 9);
      this.txt(tip, tx + 3, ty + 2, '#fff3e0');
    }
  }

  /** Lamps chasing round the jackpot board, like the big sign's, and a NEW tag
   *  on it until the first job is done (that's how it's won). */
  private drawJackpotLamps(now: number, bx: number, by: number, bw: number, bh: number): void {
    const g = this.g;
    const fast = this.unveilAt !== null && this.unveilAt >= 0 && now - this.unveilAt < UNVEIL.end;
    const phase = this.reduced ? 0 : Math.floor(now / (fast ? 90 : 300)) % 3;
    let i = 0;
    const lamp = (x: number, y: number): void => {
      g.fillStyle = i++ % 3 === phase ? '#fff1c4' : '#b0761c';
      g.fillRect(Math.round(x), Math.round(y), 2, 2);
    };
    // Clockwise from the top-left corner, evenly spaced.
    const w = bw + 2, hh = bh + 2, x0 = bx - 2, y0 = by - 2, across = 14, down = 5;
    for (let n = 0; n < across; n++) lamp(x0 + (w * n) / across, y0);
    for (let n = 0; n < down; n++) lamp(x0 + w, y0 + (hh * n) / down);
    for (let n = 0; n < across; n++) lamp(x0 + w - (w * n) / across, y0 + hh);
    for (let n = 0; n < down; n++) lamp(x0, y0 + hh - (hh * n) / down);
    const st = this.deps.state;
    if (st.pit.completed > 0 || st.pit.jackpotWins > 0 || st.bonusRun) return;
    const hi = this.reduced || Math.floor(now / 500) % 2 === 0;
    g.fillStyle = hi ? '#c0392b' : '#8a2533'; g.fillRect(bx + 4, by + 2, 15, 7);
    this.txt('NEW', bx + 6, by + 3, '#fff3e0');
  }

  /** The unveiling: digits spin like a slot machine, then stop left to right. */
  private spinning(now: number, text: string): string {
    const t = this.unveilAt === null || this.unveilAt < 0 || this.reduced ? Infinity : now - this.unveilAt;
    if (t >= UNVEIL.stop + 9 * UNVEIL.digit) return text;
    const full = text.padStart(9, ' ');
    return [...full].map((ch, i) => (t >= UNVEIL.stop + i * UNVEIL.digit ? ch
      : String((Math.floor(now / 45) * 7 + i * 3) % 10))).join('');
  }

  /** A red cloth hides the jackpot board from when the Pit Boss is hired until
   *  he shows it off. Then it drops, and the board throws out some coins. */
  private drawUnveiling(now: number): void {
    const st = this.deps.state;
    if (!st.staff.pit || st.bonusRun) return;
    const g = this.g;
    const { x, y } = BOARD_POS.spare;
    const at = this.unveilAt;
    const t = at === null ? (introSeen(st, 'jackpot') ? Infinity : 0) : at < 0 ? 0 : now - at;
    if (t > UNVEIL.end) return;
    const fall = Math.max(0, t - UNVEIL.drop) / 1000;
    const alpha = this.reduced ? (fall > 0 ? 0 : 1) : 1 - Math.min(1, fall / 0.45);
    if (alpha > 0) {
      const cx = x - 4, cw = BOARD_W + 8, ch = BOARD_H + 7;
      const cy = Math.round(y - 4 + fall * fall * 260);
      g.globalAlpha = alpha;
      for (let i = 0; i < cw; i += 3) {
        // Folds, and a hem that hangs in scallops.
        const fold = (i / 3) % 4;
        g.fillStyle = ['#8a2533', '#a8303f', '#8a2533', '#6e1b26'][fold]!;
        const len = ch - (fold === 3 ? 2 : fold === 1 ? 0 : 1);
        g.fillRect(cx + i, cy, Math.min(3, cw - i), len);
        g.fillStyle = '#f0c674'; g.fillRect(cx + i, cy + len, Math.min(3, cw - i), 1);
      }
      g.fillStyle = '#c9a14a'; g.fillRect(cx - 1, cy - 1, cw + 2, 2);
      this.bigTxt('?', cx + cw / 2 - bigW('?', 2) / 2, cy + 9, '#f0c674', 2);
      g.globalAlpha = 1;
    }
    if (t < UNVEIL.stop) return;
    if (at !== null && !this.unveilRang) { this.unveilRang = true; cueNow('charmBig'); }
    if (this.reduced) return;
    for (let i = 0; i < COINS.length; i++) {
      const c = COINS[i]!;
      const s = (t - UNVEIL.stop - c.at) / 1000;
      if (s < 0 || s * 1000 > COIN_MS) continue;
      const px = Math.round(x + BOARD_W / 2 + c.vx * s * 1.4), py = Math.round(y + 8 + c.vy * s + COIN_FALL * s * s);
      // Edge-on every other turn.
      const wide = Math.floor(s * 12 + i) % 3 ? 3 : 1;
      g.fillStyle = '#7a5a1e'; g.fillRect(px - (wide >> 1), py + 1, wide, 3);
      g.fillStyle = wide === 3 ? '#ffd23a' : '#fff1a0'; g.fillRect(px - (wide >> 1), py, wide, 3);
    }
  }

  /** LED news ticker across the top of the back wall. */
  private drawTicker(now: number): void {
    const g = this.g;
    const x0 = TICKER_X0, x1 = TICKER_X1, y = TICKER_Y;
    g.fillStyle = '#000'; g.fillRect(x0 - 1, y - 1, x1 - x0 + 2, TICKER_H + 2);
    g.fillStyle = '#0a0806'; g.fillRect(x0, y, x1 - x0, TICKER_H);
    const strip = this.ticker;
    const len = strip.width;
    const span = x1 - x0 - 4;
    // Reduced motion: hold still on the first headline.
    const off = this.reduced ? 0 : Math.floor((now / 1000) * TICKER_SPEED) % len;
    const ty = y + Math.floor((TICKER_H - 5) / 2);
    // Copy the visible slice (wrapping around the end of the strip).
    let drawn = 0;
    let src = off;
    while (drawn < span) {
      const w = Math.min(span - drawn, len - src);
      g.drawImage(strip, src, 0, w, 5, x0 + 2 + drawn, ty, w, 5);
      drawn += w;
      src = 0;
    }
    // Brass end caps
    g.fillStyle = '#c9a14a'; g.fillRect(x0 - 1, y - 1, 2, TICKER_H + 2); g.fillRect(x1 - 1, y - 1, 2, TICKER_H + 2);
  }

  private drawCard(x: number, y: number, card: Card | undefined, p: number): void {
    const g = this.g;
    const wf = Math.abs(Math.cos(p * Math.PI));
    const w = Math.max(1, Math.round(CARD_W * wf));
    const dx = x + ((CARD_W - w) >> 1);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(dx + 1, y + 1, w, CARD_H);
    g.fillStyle = '#0c0a09'; g.fillRect(dx, y, w, CARD_H);
    if (w <= 2) return;
    if (p < 0.5 || !card) {
      g.fillStyle = '#2a3d52'; g.fillRect(dx + 1, y + 1, w - 2, CARD_H - 2);
      g.fillStyle = '#3b5673';
      for (let yy = 2; yy < CARD_H - 1; yy += 2) {
        for (let xx = 1 + (yy % 4 ? 1 : 0); xx < w - 1; xx += 2) g.fillRect(dx + xx, y + yy, 1, 1);
      }
      return;
    }
    g.fillStyle = '#fbf7ef'; g.fillRect(dx + 1, y + 1, w - 2, CARD_H - 2);
    if (w < CARD_W - 2) return;
    // (Bigger cards: the same art, with a little more room round it.)
    const pad = (CARD_W - 9) >> 1;
    const red = card.suit === 'Hearts' || card.suit === 'Diamonds';
    const col = red ? '#b8243a' : '#161210';
    const rank = card.rank === '10' ? 'T' : card.rank;
    const bmp = SUIT_BMP[card.suit];
    if (LARGE) {
      this.bigTxt(rank, dx + Math.floor((CARD_W - bigW(rank)) / 2), y + 2, col);
      for (let yy = 0; yy < 5; yy++) {
        for (let xx = 0; xx < 5; xx++) if ((bmp[yy]! >> (4 - xx)) & 1) g.fillRect(dx + 2 + xx * 2, y + 10 + yy * 2, 2, 2);
      }
      return;
    }
    this.txt(rank, dx + 3 + pad, y + 1 + pad, col);
    g.fillStyle = col;
    for (let yy = 0; yy < 5; yy++) {
      for (let xx = 0; xx < 5; xx++) if ((bmp[yy]! >> (4 - xx)) & 1) g.fillRect(dx + 2 + pad + xx, y + CARD_H - 6 - pad + yy, 1, 1);
    }
  }

  /** A small LED plate sitting just above a table's top edge (`y`). */
  private drawPlate(text: string, x: number, y: number, col: string): void {
    const g = this.g;
    const w = plateW(text), py = y - PLATE_H - 2;
    g.fillStyle = '#000'; g.fillRect(x - 1, py - 1, w + 2, PLATE_H + 2);
    g.fillStyle = '#1a0f08'; g.fillRect(x, py, w, PLATE_H);
    g.fillStyle = '#3a2412'; g.fillRect(x, py + PLATE_H - 1, w, 1);
    this.tableTxt(text, x + 3, py + 2, col);
  }

  private drawTable(t: TableState, now: number): void {
    const g = this.g;
    const st = this.deps.state;
    const pos = SLOTS[t.slot];
    if (!pos) return;
    const { x, y } = pos;
    const lv = t.charms.length;
    // Hot table: flames first, so the table, its plate and labels sit on top.
    {
      const wall = Date.now();
      const called = !!st.hotCall && st.hotCall.tableId === t.id && wall < st.hotCall.until;
      if (called || t.boostUntil > wall) this.drawTableFire(x, y, now, called ? 1 : 0.7, t.id);
      else if (rushActive(st, wall)) this.drawTableFire(x, y, now, 0.55, t.id);
    }
    const lastType = t.charms[lv - 1];
    const felt = lastType ? CASINO_BONUSES[lastType].felt : BASE_FELT;
    const rim = RIMS[Math.min(lv, RIMS.length - 1)]!;

    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(x + 4, y + 6, TW, TH + FH - 2);
    this.drawGlow(t.id, x, y, now);
    this.cut(x, y + TH - 4, TW, FH + 4, '#2c1810');
    g.fillStyle = '#140b07'; g.fillRect(x + 2, y + TH + FH - 1, TW - 4, 1);
    this.cut(x, y, TW, TH, rim[1]);
    g.fillStyle = rim[0]; g.fillRect(x + 2, y, TW - 4, 1);
    g.fillStyle = rim[2]; g.fillRect(x + 2, y + TH - 1, TW - 4, 1);
    this.cut(x + 4, y + 4, TW - 8, TH - 8, felt[1]);
    g.fillStyle = felt[2]; g.fillRect(x + 6, y + 4, TW - 12, 2);
    g.fillStyle = felt[0]; g.fillRect(x + 7, y + 7, TW - 14, 1); g.fillRect(x + 7, y + TH - 7, TW - 14, 1);

    // Best hand from the last shuffle
    const dealt = t.lastBestCards.length === 5;
    const p = dealt && t.lastShuffleAt && !this.reduced
      ? Math.max(0, Math.min(1, (now - t.lastShuffleAt) / 280))
      : (dealt ? 1 : 0);
    for (let i = 0; i < 5; i++) this.drawCard(x + TW / 2 - Math.floor((CARD_W * 5 + 8) / 2) + i * (CARD_W + 2), y + (PORTRAIT ? 8 : 9), t.lastBestCards[i], p);
    const hand = t.lastBestHand;
    const label = hand ? hand.toUpperCase() : 'SHUFFLE TO DEAL';
    this.tableTxt(label, x + TW / 2 - tableTxtW(label) / 2, y + (PORTRAIT ? CARD_H + 10 : 24), (hand && HAND_COLOR[hand]) || '#8fbc9d');

    // Its type's emblem, printed in both bottom corners of the felt
    if (lastType) {
      const bmp = TYPE_BMP[lastType];
      g.fillStyle = tableTypeColor(lastType);
      for (const ex of [x + 7, x + TW - 12]) {
        for (let yy = 0; yy < 5; yy++) {
          for (let xx = 0; xx < 5; xx++) if ((bmp[yy]! >> (4 - xx)) & 1) g.fillRect(ex + xx, y + TH - 14 + yy, 1, 1);
        }
      }
    }

    // 52-deck meter
    const mz = LARGE ? 2 : 1, my = y + TH - (LARGE ? 13 : 11);
    g.fillStyle = '#081812'; g.fillRect(x + TW / 2 - 26 * mz - 1, my, 52 * mz + 2, LARGE ? 6 : 4);
    g.fillStyle = t.lines.length >= TABLE_DECK_COUNT ? '#f0c674' : '#c9a14a';
    g.fillRect(x + TW / 2 - 26 * mz, my + 1, Math.min(52, t.lines.length) * mz, LARGE ? 4 : 2);

    this.drawCharms(t, x, y);

    // One square per upgrade, in its type's colour
    for (let i = 0; i < Math.min(lv, 8); i++) {
      const q = LARGE ? 4 : 3, gap = LARGE ? 6 : 4;
      const px = x + TW - (LARGE ? 18 : 13) + (i % 2) * gap, py = y + (PORTRAIT ? 10 : 9) + Math.floor(i / 2) * gap;
      g.fillStyle = '#000'; g.fillRect(px - 1, py - 1, q + 2, q + 2);
      g.fillStyle = tableTypeColor(t.charms[i]!); g.fillRect(px, py, q, q);
    }

    // Tip jar on the felt, left of the cards: fills with gold, sparkles when full.
    // Jars come with the Floor Manager.
    if (st.staff.floor) {
      const frac = tipFill(t);
      const full = tipsFull(t);
      // (The jar's glass: wider and taller on the biggest tables.)
      const jw = LARGE ? 13 : 9, jh = LARGE ? 18 : 10;
      const jx = x + (LARGE ? 9 : 5), jy = y + (PORTRAIT ? 10 : 9);
      g.fillStyle = '#000'; g.fillRect(jx - 1, jy - 1, jw + 2, jh + 4);
      g.fillStyle = '#29424a'; g.fillRect(jx, jy + 2, jw, jh);
      g.fillStyle = '#7fa8b0'; g.fillRect(jx, jy + 2, 1, jh); g.fillRect(jx + jw - 1, jy + 2, 1, jh);
      const fh = Math.round(frac * (jh - 1)), foot = jy + jh + 1;
      if (fh > 0) {
        g.fillStyle = full ? '#ffd86a' : '#c9a14a'; g.fillRect(jx + 1, foot - fh, jw - 2, fh);
        g.fillStyle = full ? '#fff1c4' : '#f0c674';
        for (let k = foot - fh; k < foot; k += 3) g.fillRect(jx + 2 + ((k >> 1) % (LARGE ? 7 : 3)), k, 2, 1);
      }
      g.fillStyle = '#c9a14a'; g.fillRect(jx - 1, jy, jw + 2, 2);
      g.fillStyle = '#7a5a1e'; g.fillRect(jx - 1, jy + 1, jw + 2, 1);
      if (full && !this.reduced) {
        const on = Math.floor(now / 300) % 2 === 0;
        g.fillStyle = '#fff'; g.fillRect(on ? jx + 1 : jx + jw - 2, jy - 3, 1, 1); g.fillRect(on ? jx + jw - 2 : jx + 2, jy - 5, 1, 1);
      }
    }

    // Brass plate
    const left = 'TABLE ' + t.id + (lv ? ' LV' + (lv + 1) : '');
    const right = t.lines.length + '/52';
    const leftCol = lv ? rim[0] : '#e8c4a0';
    if (PORTRAIT) {
      this.bigTxt(left, x + 4, y + TH + 1, leftCol);
      // (A long name, like TABLE 12 LV10, leaves room for the small count only.)
      if (bigW(left) + bigW(right) + 12 <= TW) this.bigTxt(right, x + TW - 4 - bigW(right), y + TH + 1, '#e8c4a0');
      else this.txt(right, x + TW - 4 - txtW(right), y + TH + 2, '#e8c4a0');
    } else {
      this.txt(left, x + 5, y + TH + 1, leftCol);
      this.txt(right, x + TW - 5 - txtW(right), y + TH + 1, '#e8c4a0');
    }

    // Two small LED plates above the table: all it has earned on the left,
    // its last shuffle on the right in the colour of the hand type that
    // earned the most (same rule as LAST SHUFFLE in the top bar).
    {
      const lit = t.lastShuffleAt > 0 && !this.reduced && now - t.lastShuffleAt < 260;
      const total = '$' + formatShort(t.earned);
      this.drawPlate(total, x, y, lit ? '#fff1c4' : '#f0c674');
      if (t.lastShuffleAt > 0) {
        const last = '+$' + formatShort(Math.max(0, t.lastShuffleGain));
        const col = (t.lastTopHand && HAND_COLOR[t.lastTopHand]) || '#a89a8c';
        this.drawPlate(last, x + TW - plateW(last), y, lit ? '#fff1c4' : col);
      }
    }

    // Selected-table marker
    if (t.id === st.activeTableId && st.tables.length > 1) {
      const bob = this.reduced ? 0 : Math.round(Math.sin(now / 220) * 1.5);
      const mx = x + TW / 2;
      g.fillStyle = '#000'; g.fillRect(mx - 4, y - 8 + bob, 9, 4); g.fillRect(mx - 2, y - 4 + bob, 5, 2);
      g.fillStyle = '#f0c674'; g.fillRect(mx - 3, y - 8 + bob, 7, 2); g.fillRect(mx - 2, y - 6 + bob, 5, 1); g.fillRect(mx - 1, y - 5 + bob, 3, 1);
    }

    // Hot table: the Floor Manager's call (blinking), or a claimed ×2 bonus.
    // A full table's UPGRADE tag takes the right of this row, so the label
    // moves to the left edge there.
    const isFull = t.lines.length >= TABLE_DECK_COUNT;
    const labelX = (s: string): number => (isFull ? x : Math.round(x + TW / 2 - txtW(s) / 2));
    let labelled = false;
    {
      const wall = Date.now();
      const called = st.hotCall && st.hotCall.tableId === t.id && wall < st.hotCall.until;
      const boosted = t.boostUntil > wall;
      if (called || boosted) {
        const blink = !this.reduced && Math.floor(now / 220) % 2 === 0;
        // A ring of pixel flames licks around the table (bigger while it's
        // being called out, smaller once the ×2 is running), with embers.
        const label = called ? 'HOT TABLE!' : `HOT X${hotMult(st)} ${Math.ceil((t.boostUntil - wall) / 1000)}S`;
        labelled = true;
        this.txtOut(label, labelX(label), y - 22, called ? (blink ? '#ffd23a' : '#ff8a3c') : '#ffb347', '#000');
      } else if (ribbonOn(st, t, wall)) {
        const label = `NEW X${TALENT.ribbonMult} ${Math.ceil((t.ribbonUntil! - wall) / 1000)}S`;
        labelled = true;
        this.txtOut(label, labelX(label), y - 22, '#ffd23a', '#000');
      } else if (rushActive(st, wall)) {
        const label = `RUSH X${(1 + rushBonus(st)).toFixed(2).replace(/\.?0+$/, '')}`;
        labelled = true;
        this.txtOut(label, labelX(label), y - 22, '#ffd23a', '#000');
      }
    }

    // Pit Boss challenge on this table: a target + bar + count above it.
    {
      const a = st.pit.active;
      if (a && a.tableId === t.id) {
        // Clear of the last-shuffle plate, and of the row above it if used.
        const bw = 58, bx = x + TW - bw, by = y - (isFull || labelled ? 24 : 13) - PLATE_H;
        const frac = Math.max(0, Math.min(1, a.progress / a.target));
        g.fillStyle = '#000'; g.fillRect(bx - 1, by - 1, bw + 2, 10);
        g.fillStyle = '#12301f'; g.fillRect(bx, by, bw, 8);
        g.fillStyle = '#3fae73'; g.fillRect(bx + 9, by + 2, Math.round((bw - 11) * frac), 4);
        g.fillStyle = '#c0392b'; g.fillRect(bx + 1, by + 1, 6, 6);
        g.fillStyle = '#fff6e0'; g.fillRect(bx + 2, by + 2, 4, 4);
        g.fillStyle = '#c0392b'; g.fillRect(bx + 3, by + 3, 2, 2);
      }
    }

    // UPGRADE tag once the table holds 52 decks (and upgrading is unlocked).
    if (isFull && this.canTag()) {
      const r = tagRect(x, y);
      const cost = this.deps.purchases.tableUpgradeCostFor(t.id);
      const can = st.cash >= cost;
      const hot = this.hoverTag === t.id;
      const bob = can && !this.reduced && !hot ? Math.round(Math.sin(now / 260 + t.id) * 1) : 0;
      const ty = r.y + bob;
      g.fillStyle = '#000'; g.fillRect(r.x - 1, ty - 1, TAG_W + 2, TAG_H + 2);
      g.fillStyle = hot ? '#fff1c4' : can ? '#f0c674' : '#5a4a3a';
      g.fillRect(r.x, ty, TAG_W, TAG_H);
      g.fillStyle = can ? '#a8742a' : '#3d3530'; g.fillRect(r.x, ty + TAG_H - 1, TAG_W, 1);
      this.txt(TAG_TEXT, r.x + 3, ty + 2, can ? '#4a2a06' : '#c9b8a0');
      if (hot) {
        const tip = can ? 'PICK A TYPE' : 'NEED $' + formatShort(cost);
        const tw = txtW(tip) + 6;
        const tx = Math.round(r.x + TAG_W - tw), tyy = ty - TAG_H - 3;
        g.fillStyle = '#000'; g.fillRect(tx - 1, tyy - 1, tw + 2, TAG_H + 2);
        g.fillStyle = can ? '#1f7a4f' : '#7e3212'; g.fillRect(tx, tyy, tw, TAG_H);
        this.txt(tip, tx + 3, tyy + 2, '#fff3e0');
      }
    }

    // Skeleton Crew and one-table challenges: every table but yours is closed.
    if (trialTableClosed(st, t.id)) {
      g.fillStyle = 'rgba(8, 6, 10, 0.62)';
      g.fillRect(x - 2, y - 2, TW + 4, TH + FH + 4);
      const lab = 'CLOSED';
      this.txtOut(lab, Math.round(x + TW / 2 - txtW(lab) / 2), y + TH / 2 - 2, '#ff8a6a', '#000');
    }

    if (this.hover === t.id) {
      const on = Math.floor(now / 200) % 2 === 0;
      g.fillStyle = on ? '#f0c674' : '#fff1c4';
      g.fillRect(x - 2, y - 2, TW + 4, 1); g.fillRect(x - 2, y + TH + FH + 1, TW + 4, 1);
      g.fillRect(x - 2, y - 2, 1, TH + FH + 4); g.fillRect(x + TW + 1, y - 2, 1, TH + FH + 4);
      const tip = 'CLICK TO SIT';
      const tw = txtW(tip) + 6;
      const ty = y + TH + FH + 4;
      g.fillStyle = '#000'; g.fillRect(x + TW / 2 - tw / 2 - 1, ty, tw + 2, 11);
      g.fillStyle = '#1c1917'; g.fillRect(x + TW / 2 - tw / 2, ty + 1, tw, 9);
      this.txt(tip, x + TW / 2 - txtW(tip) / 2, ty + 3, '#f0c674');
    }
  }

  /** The Lucky Charms on each table this frame, best first. */
  private readonly charmsBy = new Map<number, LuckyCharm[]>();
  private readonly charmPics = new Map<string, HTMLCanvasElement>();
  private sortCharms(): void {
    this.charmsBy.clear();
    for (const c of this.deps.state.pit.charms) {
      if (c.tableId === null) continue;
      const on = this.charmsBy.get(c.tableId);
      if (on) on.push(c); else this.charmsBy.set(c.tableId, [c]);
    }
    for (const on of this.charmsBy.values()) on.sort((a, b) => RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity) || a.id - b.id);
  }
  /** One charm as a badge: its hand or suit's emblem, framed in its rarity's
   *  colour. Drawn once per kind and size, then copied. */
  private charmPic(c: LuckyCharm, k: number): HTMLCanvasElement {
    const key = `${c.target}|${c.rarity}|${k}`;
    let pic = this.charmPics.get(key);
    if (pic) return pic;
    pic = document.createElement('canvas');
    pic.width = pic.height = k === 2 ? 14 : 11;
    const g = pic.getContext('2d')!, n = pic.width;
    // (The big badge has no black edge, so its emblem keeps clear of the frame.)
    const e = k === 2 ? 0 : 1;
    if (e) { g.fillStyle = '#000'; g.fillRect(1, 0, n - 2, n); g.fillRect(0, 1, n, n - 2); }
    g.fillStyle = RARITIES[c.rarity].color; g.fillRect(e, e, n - 2 * e, n - 2 * e);
    g.fillStyle = '#17121c'; g.fillRect(e + 1, e + 1, n - 2 * e - 2, n - 2 * e - 2);
    g.fillStyle = charmColor(c.target);
    const bmp = TYPE_BMP[CHARM_EMBLEM[c.target]], o = (n - 5 * k) / 2;
    for (let yy = 0; yy < 5; yy++) {
      for (let xx = 0; xx < 5; xx++) if ((bmp[yy]! >> (4 - xx)) & 1) g.fillRect(o + xx * k, o + yy * k, k, k);
    }
    this.charmPics.set(key, pic);
    return pic;
  }
  /** Lucky Charms on the felt, under the hand's name, with a dim socket for
   *  each empty slot. Nothing shows until you own a charm. */
  private drawCharms(t: TableState, x: number, y: number): void {
    const st = this.deps.state;
    if (!st.pit.charms.length) return;
    const g = this.g;
    const on = this.charmsBy.get(t.id) ?? [];
    const slots = Math.max(on.length, luckySlots(st, t.id));
    // Twice the pixels on phones, unless a table with many slots runs out of
    // room (narrow tables: beside the emblems in the corners).
    const k = PORTRAIT && slots * 15 - 1 <= TW - (LARGE ? 12 : 28) ? 2 : 1;
    const n = k === 2 ? 14 : 11;
    const step = Math.min(n + 1, Math.floor((TW - 10 - n) / Math.max(1, slots - 1)));
    const cx = Math.round(x + TW / 2 - ((slots - 1) * step + n) / 2);
    const cy = y + (PORTRAIT ? CARD_H + 18 + (k === 2 ? 0 : 1) : 30);
    for (let i = 0; i < slots; i++) {
      const c = on[i], px = cx + i * step;
      if (c) { g.drawImage(this.charmPic(c, k), px, cy); continue; }
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(px + 2, cy + 2, n - 4, n - 4);
      g.fillStyle = 'rgba(255,255,255,0.13)';
      g.fillRect(px + 2, cy + 1, n - 4, 1); g.fillRect(px + 2, cy + n - 2, n - 4, 1);
      g.fillRect(px + 1, cy + 2, 1, n - 4); g.fillRect(px + n - 2, cy + 2, 1, n - 4);
    }
  }

  private drawSpot(slot: number, next: boolean): void {
    const g = this.g;
    const slim = SLIM_SPOT && next;
    // Rows not open yet are below the room.
    if (PORTRAIT && !slim && slot >= PORTRAIT_ROWS * 2) return;
    const { x } = SLOTS[slot]!;
    const y = slim ? this.slimY() : SLOTS[slot]!.y;
    const hgt = slim ? SLIM_H : TH + FH;
    if (slim) { g.fillStyle = '#120d0b'; g.fillRect(x, y + 1, TW, hgt - 1); }
    g.fillStyle = next ? 'rgba(240,198,116,0.55)' : 'rgba(255,255,255,0.10)';
    for (let i = 0; i < TW; i += 4) { g.fillRect(x + i, y, 2, 1); g.fillRect(x + i, y + hgt - 1, 2, 1); }
    for (let i = 0; i < hgt; i += 4) { g.fillRect(x, y + i, 1, 2); g.fillRect(x + TW - 1, y + i, 1, 2); }
    if (!next) return;
    const check = this.deps.purchases.canBuyTable();
    const can = check.ok;
    // Before Auto-Shuffle the spot is a mystery: only how to unlock it shows.
    const secret = !newTablesKnown(this.deps.state);
    // Same once every table the floor holds for now is open, until the
    // Talent Ledger can be named.
    const capped = !secret && !!check.locked;
    const named = this.deps.state.platinumUnlocked;
    const ruled = capped && this.deps.state.house.active !== null && this.deps.state.tables.length >= ruleTableCap(this.deps.state);
    const price = secret ? 'NEEDS AUTO-SHUFFLE' : ruled ? 'HOUSE RULE' : capped ? (named ? 'NEEDS A TALENT' : 'FIND EVERY HAND') : '$' + formatShort(check.cost);
    const label = secret || (capped && !named) ? MYSTERY_NAME : capped ? 'MORE TABLES' : 'TABLE FOR SALE';
    const labelCol = can ? '#f0c674' : 'rgba(240,198,116,0.7)', priceCol = can ? '#fff1c4' : 'rgba(232,196,160,0.6)';
    if (slim) {
      // One line: the big font if it fits, else the small one.
      const big = bigW(label) + bigW(price) + 6 <= TW - 4;
      const lw = big ? bigW(label) : txtW(label), pw = big ? bigW(price) : txtW(price);
      const lx = Math.round(x + (TW - lw - pw - 6) / 2), ty = y + (big ? 2 : 3);
      if (big) { this.bigTxt(label, lx, ty, labelCol); this.bigTxt(price, lx + lw + 6, ty, priceCol); }
      else { this.txt(label, lx, ty, labelCol); this.txt(price, lx + lw + 6, ty, priceCol); }
      return;
    }
    const mid = Math.round((TH + FH) / 2) - (PORTRAIT ? 0 : 3);
    this.tableTxt(label, x + TW / 2 - tableTxtW(label) / 2, y + mid - (PORTRAIT ? 9 : 7), labelCol);
    this.tableTxt(price, x + TW / 2 - tableTxtW(price) / 2, y + mid + 2, priceCol);
    if (this.hoverSpot && !secret && !capped) {
      g.fillStyle = '#f0c674';
      g.fillRect(x - 2, y - 2, TW + 4, 1); g.fillRect(x - 2, y + TH + FH + 1, TW + 4, 1);
      g.fillRect(x - 2, y - 2, 1, TH + FH + 4); g.fillRect(x + TW + 1, y - 2, 1, TH + FH + 4);
      const tip = can ? 'CLICK TO BUY'
        : !this.deps.state.shop.autoShuffleUnlocked ? 'NEEDS AUTO-SHUFFLE' : 'NOT ENOUGH CASH';
      this.txt(tip, x + TW / 2 - txtW(tip) / 2, y + mid + 13, can ? '#8fbc9d' : '#e85d75');
    }
  }

  /** A visitor: one of the guests, or a job applicant. */
  private drawVisitor(v: Visitor, now: number): void {
    const g = this.g;
    const { x: fx, y: fy, walking } = this.visitorPos(v);
    const x = Math.round(fx), y = Math.round(fy);
    // Fade in/out through the entrance gap.
    const edge = Math.min(1, Math.max(0, (VISITOR_START_Y - y) / 10));
    g.globalAlpha = edge;
    const step = walking && !this.reduced ? Math.floor(now / 140) % 2 : 0;
    const bob = walking && !this.reduced ? step : 0;

    this.drawPerson(x, y, OUTFITS[v.kind === 'applicant_casino' ? 'casino' : v.kind === 'applicant_floor' || v.kind === 'applicant_pit' ? 'applicant' : v.kind], step);
    const by = y - bob;
    g.globalAlpha = 1;

    // Speech bubble while he's waiting for you ("!") or playing ("$").
    if (v.phase === 'waiting' || v.phase === 'busy') {
      const bb = this.reduced ? 0 : Math.round(Math.sin(now / 260));
      const top = by - 36 + bb;
      g.fillStyle = '#000'; g.fillRect(x - 5, top - 1, 11, 10);
      g.fillStyle = '#fff3e0'; g.fillRect(x - 4, top, 9, 8);
      g.fillRect(x - 1, top + 8, 2, 2); g.fillStyle = '#000'; g.fillRect(x - 2, top + 9, 1, 1); g.fillRect(x + 1, top + 9, 1, 1);
      this.txt(v.phase === 'busy' ? '$' : '!', x - 1, top + 2, v.phase === 'busy' ? '#1f7a4f' : '#c95a26');
    }
    if (this.hoverVisitor || v.phase === 'arriving') {
      const label = VISITOR_NAMES[v.kind].toUpperCase();
      this.txtOut(label, x - Math.floor(txtW(label) / 2), by - 46, '#f0c674', '#000');
    }
  }

  /** The Casino Manager showing a new owner round: in through the entrance (or
   *  down from their post, once they work here) and out again when it's over. */
  private drawHost(now: number): void {
    const st = this.deps.state;
    const host = st.tourHost;
    this.hostSpot.hidden = !host;
    if (!host) return;
    // (Beside a visitor, if one is waiting in the aisle.)
    const spot = { x: VISITOR_X - (st.visitor ? 16 : 0), y: VISITOR_STOP_Y };
    const post = STAFF_POST.casino;
    const path = st.staff.casino ? [post, { x: spot.x, y: post.y }, spot] : [{ x: spot.x, y: VISITOR_START_Y }, spot];
    if (host.phase === 'leaving') path.reverse();
    const legs = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
    const total = legs.reduce((a, b) => a + b, 0);
    let left = this.reduced ? total : Math.min(1, (now - host.at) / HOST_WALK_MS) * total;
    const walking = left < total;
    if (!walking && host.phase === 'leaving') { st.tourHost = null; this.hostSpot.hidden = true; if (!this.locked()) this.fit(); return; }
    let at = path[path.length - 1]!;
    for (let i = 0; i < legs.length; i++) {
      if (left <= legs[i]!) {
        const a = path[i]!, b = path[i + 1]!, f = legs[i] ? left / legs[i]! : 1;
        at = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        break;
      }
      left -= legs[i]!;
    }
    const x = Math.round(at.x), y = Math.round(at.y);
    this.g.globalAlpha = Math.min(1, Math.max(0, (VISITOR_START_Y - y) / 10));
    this.drawPerson(x, y, OUTFITS.casino, walking ? Math.floor(now / 140) % 2 : 0);
    this.g.globalAlpha = 1;
    const label = STAFF_ROLES.casino.title.toUpperCase();
    this.txtOut(label, x - Math.floor(txtW(label) / 2), y - 32, '#f0c674', '#000');
    this.layOver(this.hostSpot, x - 32, y - 34, 65, 38);
  }
  /** Lay an element over part of the room, for a tour's spotlight (CSS px,
   *  inside the floor box). */
  private layOver(spot: HTMLElement, x: number, y: number, w: number, hh: number): void {
    const s = this.small ? this.cssW / W : this.pxScale() / this.dpr;
    const z0 = uiZoom();
    const ox = this.small ? 0 : this.cssW / 2 - this.cam.x * s, oy = this.small ? 0 : this.cssH / 2 - this.cam.y * s;
    const box = [ox + x * s, oy + y * s, w * s, hh * s].map((n) => `${Math.round(n / z0)}px`);
    const css = `left:${box[0]};top:${box[1]};width:${box[2]};height:${box[3]}`;
    if (css !== this.spotCss.get(spot)) { this.spotCss.set(spot, css); spot.style.cssText = css; }
  }
  /** Laid over the Casino Manager during the opening tour, for its spotlight. */
  private readonly hostSpot = h('div', { class: 'casino-floor__host', hidden: true });
  /** The same for the jackpot board and the Pit Boss, when a tour looks at them. */
  private readonly jackpotSpot = h('div', { class: 'casino-floor__host is-jackpot', hidden: true });
  private readonly bossSpot = h('div', { class: 'casino-floor__host is-pit', hidden: true });
  private readonly spotCss = new Map<HTMLElement, string>();

  /** One pixel person, feet at (x, y). `step` alternates legs/arms when walking. */
  private drawPerson(x: number, y: number, o: Outfit, step: number): void { CasinoFloor.paintPerson(this.g, x, y, o, step); }
  static paintPerson(g: CanvasRenderingContext2D, x: number, y: number, o: Outfit, step: number): void {
    const skin = '#e8b48a';
    const by = y - (step ? 1 : 0) * (step % 2);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x - 5, y - 1, 11, 2); g.fillRect(x - 4, y, 9, 1);
    // Legs + shoes
    g.fillStyle = '#1c1a24';
    g.fillRect(x - 3, y - 7 - (step ? 1 : 0), 2, 6); g.fillRect(x + 1, y - 7 - (step ? 0 : 1), 2, 6);
    g.fillStyle = '#0c0a0a';
    g.fillRect(x - 3, y - 1 - (step ? 1 : 0), 3, 1); g.fillRect(x + 1, y - 1 - (step ? 0 : 1), 3, 1);
    // Jacket / vest, shirt, tie
    g.fillStyle = o.suit; g.fillRect(x - 4, by - 14, 9, 8);
    g.fillStyle = o.suitDk; g.fillRect(x - 4, by - 7, 9, 1);
    g.fillStyle = o.shirt; g.fillRect(x - 1, by - 14, 3, 6);
    g.fillStyle = o.tie;
    if (o.tieStyle === 'bow') { g.fillRect(x - 1, by - 14, 3, 1); g.fillRect(x, by - 13, 1, 1); }
    else { g.fillRect(x, by - 14, 1, 5); }
    if (o.pin) { g.fillStyle = o.pin; g.fillRect(x + 3, by - 12, 1, 1); }
    // Arms + hands
    g.fillStyle = o.arm;
    g.fillRect(x - 5, by - 13 + (step ? 1 : 0), 1, 5); g.fillRect(x + 5, by - 13 + (step ? 0 : 1), 1, 5);
    g.fillStyle = skin;
    g.fillRect(x - 5, by - 8 + (step ? 1 : 0), 1, 1); g.fillRect(x + 5, by - 8 + (step ? 0 : 1), 1, 1);
    // Props
    if (o.prop === 'briefcase') {
      g.fillStyle = '#000'; g.fillRect(x + 4, by - 8, 5, 5);
      g.fillStyle = '#7a4d33'; g.fillRect(x + 5, by - 7, 3, 3);
      g.fillStyle = '#c9a14a'; g.fillRect(x + 6, by - 9, 1, 1);
    } else if (o.prop === 'clipboard') {
      g.fillStyle = '#000'; g.fillRect(x - 9, by - 13, 5, 7);
      g.fillStyle = '#a2724f'; g.fillRect(x - 8, by - 12, 3, 5);
      g.fillStyle = '#fff3e0'; g.fillRect(x - 8, by - 11, 3, 3);
    } else if (o.prop === 'case') {
      g.fillStyle = '#000'; g.fillRect(x + 4, by - 9, 7, 6);
      g.fillStyle = '#8a1c2c'; g.fillRect(x + 5, by - 8, 5, 4);
      g.fillStyle = '#f0c674'; g.fillRect(x + 7, by - 7, 1, 2);
    } else if (o.prop === 'orb') {
      g.fillStyle = '#000'; g.fillRect(x + 4, by - 13, 6, 6);
      g.fillStyle = '#8fd8ff'; g.fillRect(x + 5, by - 12, 4, 4);
      g.fillStyle = '#ffffff'; g.fillRect(x + 5, by - 12, 1, 1);
      g.fillStyle = '#c9a14a'; g.fillRect(x + 5, by - 7, 4, 1);
    } else if (o.prop === 'cards') {
      g.fillStyle = '#000'; g.fillRect(x + 4, by - 13, 9, 6);
      g.fillStyle = '#fff3e0'; g.fillRect(x + 5, by - 12, 2, 4); g.fillRect(x + 8, by - 12, 1, 4); g.fillRect(x + 10, by - 12, 2, 4);
      g.fillStyle = '#c0392b'; g.fillRect(x + 8, by - 11, 1, 2);
    }
    // Head
    g.fillStyle = skin; g.fillRect(x - 3, by - 20, 7, 6);
    g.fillStyle = '#1c1410'; g.fillRect(x - 2, by - 18, 1, 1); g.fillRect(x + 2, by - 18, 1, 1);
    if (o.tash) { g.fillStyle = '#5a3416'; g.fillRect(x - 1, by - 16, 3, 1); }
    if (o.hair) { g.fillStyle = o.hair; g.fillRect(x - 3, by - 21, 7, 2); g.fillRect(x - 4, by - 20, 1, 3); g.fillRect(x + 4, by - 20, 1, 2); }
    if (o.long && o.hair) { g.fillStyle = o.hair; g.fillRect(x - 4, by - 18, 1, 5); g.fillRect(x + 4, by - 18, 1, 5); }
    if (o.hat === 'fedora') {
      g.fillStyle = '#141218'; g.fillRect(x - 2, by - 24, 5, 3); g.fillRect(x - 5, by - 20, 11, 1);
      g.fillStyle = '#c0392b'; g.fillRect(x - 3, by - 21, 7, 1);
    } else if (o.hat === 'scarf') {
      g.fillStyle = '#c0392b'; g.fillRect(x - 3, by - 22, 7, 3); g.fillRect(x - 5, by - 20, 2, 4);
      g.fillStyle = '#f0c674'; g.fillRect(x - 3, by - 19, 7, 1);
    } else if (o.hat === 'tophat') {
      g.fillStyle = '#141218'; g.fillRect(x - 2, by - 27, 5, 6); g.fillRect(x - 4, by - 21, 9, 1);
      g.fillStyle = '#2fa36b'; g.fillRect(x - 2, by - 22, 5, 1);
    }
    if (o.hat === 'visor') {
      g.fillStyle = '#1f7a4f'; g.fillRect(x - 3, by - 22, 7, 2);
      g.fillStyle = '#2fa36b'; g.fillRect(x - 5, by - 20, 11, 1);
    }
    if (o.headset) {
      g.fillStyle = '#000'; g.fillRect(x - 4, by - 19, 1, 3); g.fillRect(x - 3, by - 16, 2, 1);
    }
  }

  /** Floor Manager's spot: his post, or beside the first table with a full tip jar. */
  private fm: { x: number; y: number; t: number; at: number | null } | null = null;
  private fmTarget(): { x: number; y: number; tableId: number | null } {
    const st = this.deps.state;
    const post = STAFF_POST.floor;
    const full = st.tables.filter((t) => SLOTS[t.slot] && tipsFull(t)).sort((a, b) => a.slot - b.slot)[0];
    if (!full) return { ...post, tableId: null };
    const p = SLOTS[full.slot]!;
    return { x: Math.max(PORTRAIT ? 20 : 0, p.x - 10), y: p.y + TH + FH - 2, tableId: full.id };
  }
  /** Walk the Floor Manager toward his target: along the top corridor, then down the gap beside the table. */
  private stepFloorManager(now: number): { x: number; y: number; walking: boolean } {
    const post = STAFF_POST.floor;
    if (!this.fm) this.fm = { x: post.x, y: post.y, t: now, at: null };
    const f = this.fm;
    const dt = Math.min(0.1, Math.max(0, (now - f.t) / 1000));
    f.t = now;
    const tgt = this.fmTarget();
    if (this.reduced) { f.x = tgt.x; f.y = tgt.y; }
    let budget = STAFF_WALK * dt;
    for (let i = 0; i < 4 && budget > 0; i++) {
      let wx: number, wy: number;
      if (Math.abs(f.x - tgt.x) > 0.01) { wx = Math.abs(f.y - post.y) > 0.01 ? f.x : tgt.x; wy = post.y; }
      else { wx = tgt.x; wy = tgt.y; }
      const d = Math.hypot(wx - f.x, wy - f.y);
      if (d < 0.01) { f.x = wx; f.y = wy; if (wx === tgt.x && wy === tgt.y) break; continue; }
      const m = Math.min(d, budget);
      f.x += ((wx - f.x) / d) * m; f.y += ((wy - f.y) / d) * m;
      budget -= m;
    }
    const arrived = Math.abs(f.x - tgt.x) < 0.05 && Math.abs(f.y - tgt.y) < 0.05;
    f.at = arrived ? tgt.tableId : null;
    return { x: f.x, y: f.y, walking: !arrived };
  }

  /** Where a manager is right now: walking to their post after being hired, or at it. */
  private staffPos(role: StaffRole, now: number): { x: number; y: number; walking: boolean } {
    const post = STAFF_POST[role];
    const t0 = this.staffArrive[role];
    if (role === 'pit') return this.stepPitBoss(now);
    if (t0 === undefined || this.reduced) return role === 'floor' ? this.stepFloorManager(now) : { ...post, walking: false };
    // Up the aisle from the applicant's spot, then along the top of the room.
    const legA = VISITOR_STOP_Y - post.y;
    const legB = Math.abs(VISITOR_X - post.x);
    const d = ((now - t0) / 1000) * STAFF_WALK;
    if (d >= legA + legB) { delete this.staffArrive[role]; this.fm = null; return { ...post, walking: false }; }
    if (d < legA) return { x: VISITOR_X, y: VISITOR_STOP_Y - d, walking: true };
    const dir = Math.sign(post.x - VISITOR_X);
    return { x: VISITOR_X + dir * (d - legA), y: post.y, walking: true };
  }

  private staffAt(wx: number, wy: number): StaffRole | null {
    const st = this.deps.state;
    for (const role of STAFF_ORDER) {
      if (!st.staff[role]) continue;
      const p = this.staffPos(role, performance.now());
      if (Math.abs(wx - p.x) <= 9 && wy >= p.y - 24 && wy <= p.y + 4) return role;
    }
    return null;
  }

  /** Pit Boss: at his post under the 52 FACTORIAL sign, or beside the challenge table. */
  private pit: { x: number; y: number; t: number; route: { x: number; y: number }[]; key: string } | null = null;
  /** Where he stands for a table: in the gap on the aisle side of it. */
  private pitSpot(t: TableState): { x: number; y: number; lane: number } {
    const p = SLOTS[t.slot]!;
    const aisleRight = p.x + TW / 2 < VISITOR_X;
    return { x: aisleRight ? p.x + TW + 12 : p.x - 12, y: p.y + 40, lane: p.y + TH + FH + 14 };
  }
  private stepPitBoss(now: number): { x: number; y: number; walking: boolean } {
    const st = this.deps.state;
    const post = STAFF_POST.pit;
    if (!this.pit) {
      // Just hired: he walks over from where the applicant stood.
      const fresh = this.staffArrive.pit !== undefined;
      delete this.staffArrive.pit;
      this.pit = fresh
        ? { x: VISITOR_X, y: VISITOR_STOP_Y, t: now, route: [], key: '' }
        : { x: post.x, y: post.y, t: now, route: [], key: '' };
    }
    const f = this.pit;
    const a = st.pit.active;
    const t = a ? st.tableById(a.tableId) : undefined;
    const key = t ? `t${t.id}` : 'post';
    if (key !== f.key) {
      // Route: to his walking lane, across to the aisle, along it, across, in.
      f.key = key;
      const tgt = t ? this.pitSpot(t) : { x: post.x, y: post.y, lane: post.y };
      const curLane = Math.abs(f.x - post.x) < 1 && Math.abs(f.y - post.y) < 1 ? post.y
        : (() => { const tt = st.tables.find((x) => SLOTS[x.slot] && Math.abs(this.pitSpot(x).x - f.x) < 1 && Math.abs(this.pitSpot(x).y - f.y) < 1); return tt ? this.pitSpot(tt).lane : f.y; })();
      f.route = [
        { x: f.x, y: curLane }, { x: VISITOR_X, y: curLane },
        { x: VISITOR_X, y: tgt.lane }, { x: tgt.x, y: tgt.lane }, { x: tgt.x, y: tgt.y },
      ];
    }
    const dt = Math.min(0.1, Math.max(0, (now - f.t) / 1000));
    f.t = now;
    if (this.reduced && f.route.length) { const last = f.route[f.route.length - 1]!; f.x = last.x; f.y = last.y; f.route = []; }
    // With the player waiting on him he hurries: FOLLOW_S at the most.
    const fo = this.following;
    if (fo && !fo.pace && f.route.length) {
      let far = 0, px = f.x, py = f.y;
      for (const w of f.route) { far += Math.hypot(w.x - px, w.y - py); px = w.x; py = w.y; }
      fo.pace = far / FOLLOW_S;
    }
    let budget = Math.max(STAFF_WALK * 1.15, fo?.pace ?? 0) * dt;
    while (budget > 0 && f.route.length) {
      const w = f.route[0]!;
      const d = Math.hypot(w.x - f.x, w.y - f.y);
      if (d <= budget) { f.x = w.x; f.y = w.y; budget -= d; f.route.shift(); continue; }
      f.x += ((w.x - f.x) / d) * budget; f.y += ((w.y - f.y) / d) * budget;
      budget = 0;
    }
    return { x: f.x, y: f.y, walking: f.route.length > 0 };
  }
  /** Pit Boss extras: a "!" when a job is on offer, the time to the next one
   *  while he's on a break, and the live goal in a speech bubble while one runs. */
  private drawPitExtras(x: number, y: number, now: number, walking: boolean): void {
    const st = this.deps.state;
    const a = st.pit.active;
    if (a && !walking) {
      const left = Math.max(0, Math.ceil((a.endsAt - Date.now()) / 1000));
      const msg = `${fmtGoal(a, a.progress)}/${fmtGoal(a)} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      this.drawBubble(msg, x, y - 26, now, left <= 15 && Math.floor(now / 250) % 2 ? '#ffd23a' : '#3fae73');
      return;
    }
    if (!a && pitMode(st) === 'offer' && !walking) {
      this.drawCall(x, y, now);
    } else if (!a && !walking && this.hoverStaff !== 'pit') {
      // On a break: the clock to his next job, under his feet.
      const t = this.jobClock();
      this.txtOut(t, x - Math.floor(txtW(t) / 2), y + 6, '#8fe0b0', '#000');
    }
  }
  /** Time to the Pit Boss's next job: "9:42". */
  private jobClock(): string {
    const s = Math.max(0, Math.ceil((this.deps.state.pit.cooldownUntil - Date.now()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** Rush Hour's popularity meter, on the wood panelling under the sign. */
  private drawPopularity(now: number): void {
    const g = this.g;
    const st = this.deps.state;
    const wall = Date.now();
    const on = rushActive(st, wall);
    // Locked until the Floor Manager opens it: an empty bar that says how.
    const locked = !on && !rushUnlocked(st);
    const open = !on && openHouse(st);
    const frac = locked ? 0 : open ? 1 : rushMeter(st, wall);
    // No shuffle for a while: the bar goes grey and asks for one.
    const paused = !on && !open && !rushGrowing(wall);
    const w = 176, hgt = 9, x0 = Math.round(W / 2 - w / 2), y = FLOOR_Y - 11;
    g.fillStyle = '#000'; g.fillRect(x0 - 2, y - 1, w + 4, hgt + 2);
    g.fillStyle = on ? '#fff1c4' : locked ? '#6e6058' : '#c9a14a'; g.fillRect(x0 - 1, y, w + 2, hgt);
    g.fillStyle = '#140b07'; g.fillRect(x0, y + 1, w, hgt - 2);
    const fw = Math.round((w - 2) * frac);
    // The bar catches fire from FLAMES_FROM: taller the fuller it gets, full
    // blast in a rush. While paused the flames die down to nothing.
    const heat = on ? 1 : paused ? 0 : Math.max(0, (frac - FLAMES_FROM) / (1 - FLAMES_FROM));
    if (heat > 0) {
      const tall = 3 + heat * 6;
      for (let fx = 4, k = 0; fx < fw; fx += 5, k++) this.drawFlame(x0 + fx, y - 1, tall * (0.7 + ((k * 7) % 4) / 10), k * 3 + 1, now);
      if (!this.reduced && heat > 0.5) {
        for (let i = 0; i < 8; i++) {
          const ph = ((now + i * 331) % (1300 + i * 90)) / (1300 + i * 90);
          g.fillStyle = ph < 0.5 ? '#ffd23a' : '#ff7a1e';
          g.fillRect(Math.round(x0 + ((i * 47) % Math.max(1, fw)) + Math.sin(now / 280 + i) * 2), Math.round(y - 6 - ph * 16), 1, 1);
        }
      }
    }
    if (fw > 0) {
      const blink = on && !this.reduced && Math.floor(now / 250) % 2 === 0;
      const hi = on ? (blink ? '#fff1a0' : '#ffd23a') : paused ? '#6e6058' : frac > 0.9 ? '#ffb347' : '#c95a26';
      const lo = on ? '#f0a020' : paused ? '#544841' : frac > 0.9 ? '#e07a2a' : '#8a3a1a';
      for (let i = 0; i < fw; i += 4) {
        g.fillStyle = (i / 4) % 2 ? lo : hi;
        g.fillRect(x0 + 1 + i, y + 2, Math.min(4, fw - i), hgt - 4);
      }
    }
    const label = on
      ? `RUSH HOUR!  ${Math.max(0, Math.ceil((st.rush.until - wall) / 1000))}S`
      : locked ? popularityLock(st)
      : open ? `OPEN HOUSE  X${openHouseMult(st).toFixed(2).replace(/\.?0+$/, '')}`
      : `POPULARITY ${Math.floor(frac * 100)}%${paused ? '  SHUFFLE TO GROW' : ''}`;
    this.txtOut(label, Math.round(W / 2 - txtW(label) / 2), y + 2, on ? '#fff' : locked ? '#b5a596' : '#fff3e0', '#000');
  }

  /** The moment a rush starts: a wave of heat rolls up the floor from the door. */
  private drawHeatWave(): void {
    const since = Date.now() - this.deps.state.rush.startedAt;
    if (this.reduced || since < 0 || since > HEAT_WAVE_MS || !rushActive(this.deps.state)) return;
    const f = since / HEAT_WAVE_MS;
    const g = this.g;
    const front = H - (H + HEAT_BANDS * 14) * f;
    for (let i = 0; i < HEAT_BANDS; i++) {
      g.globalAlpha = 0.2 * (1 - i / HEAT_BANDS) * (1 - f * 0.6);
      g.fillStyle = i < 2 ? '#ffa03c' : i < 5 ? '#ff7a1e' : '#ff4a1e';
      // Each band wobbles sideways in steps, like air over a hot road.
      for (let x = 12; x < W - 12; x += 16) {
        const top = Math.round(front + i * 14 + Math.sin(x / 40 + since / 120 + i) * 4);
        // Floor only: it stops at the back wall.
        const y = Math.max(FLOOR_Y, top);
        if (top + 14 > y) g.fillRect(x, y, Math.min(16, W - 12 - x), top + 14 - y);
      }
    }
    g.globalAlpha = 1;
  }

  /** Rush Hour crowd: walks in up the aisle, stands round the tables, walks out. */
  private drawCrowd(now: number): void {
    const st = this.deps.state;
    const r = st.rush;
    if (!r.startedAt || !r.until || !st.tables.length) return;
    const wall = Date.now();
    const leaving = wall - r.until;
    if (leaving > CROWD_LEAVE_MS || wall < r.startedAt) return;
    const tables = st.tables.slice().sort((a, b) => a.id - b.id);
    const n = Math.min(CROWD_MAX, Math.max(8, tables.length * 3));
    const people: { x: number; y: number; walking: boolean; o: Outfit; i: number }[] = [];
    for (let i = 0; i < n; i++) {
      const t = tables[i % tables.length]!;
      const pos = SLOTS[t.slot];
      if (!pos) continue;
      // In front of the table, or as near as the front wall allows.
      const front = Math.min(TH + FH + 22, H - 5 - pos.y);
      const seats = crowdSeats(front);
      const seat = seats[Math.floor(i / tables.length) % seats.length]!;
      const tx = pos.x + seat.dx, ty = pos.y + seat.dy;
      // Path: up the aisle to the lane under the table's row, across, then up to the seat.
      const lane = pos.y + front;
      const ax = VISITOR_X - 6 + (i % 4) * 4;
      const legs: [number, number][] = [[ax, VISITOR_START_Y], [ax, lane], [tx, lane], [tx, ty]];
      let total = 0;
      for (let k = 1; k < legs.length; k++) total += Math.abs(legs[k]![0] - legs[k - 1]![0]) + Math.abs(legs[k]![1] - legs[k - 1]![1]);
      const delay = i * CROWD_STAGGER_MS;
      const d = leaving > 0
        ? Math.max(0, total - Math.max(0, leaving - delay * 0.5) * (CROWD_WALK / 1000))
        : Math.min(total, Math.max(0, wall - r.startedAt - delay) * (CROWD_WALK / 1000));
      if (leaving <= 0 && wall - r.startedAt < delay) continue;
      if (leaving > 0 && d <= 0) continue;
      let rem = d, px = legs[0]![0], py = legs[0]![1];
      for (let k = 1; k < legs.length && rem > 0; k++) {
        const [x1, y1] = legs[k]!;
        const len = Math.abs(x1 - px) + Math.abs(y1 - py);
        const f = len ? Math.min(1, rem / len) : 1;
        px += (x1 - px) * f; py += (y1 - py) * f;
        rem -= len;
      }
      people.push({ x: Math.round(px), y: Math.round(py), walking: d < total, o: CROWD_OUTFITS[i % CROWD_OUTFITS.length]!, i });
    }
    const g = this.g;
    people.sort((a, b) => a.y - b.y);
    for (const p of people) {
      g.globalAlpha = Math.min(1, Math.max(0, (VISITOR_START_Y - p.y) / 10));
      const step = p.walking && !this.reduced ? Math.floor(now / 140 + p.i) % 2 : 0;
      // Standing at a table: the odd cheer (a little hop).
      const hop = !p.walking && !this.reduced && leaving <= 0 && Math.floor(now / 400 + p.i * 3) % 7 === 0 ? 1 : 0;
      this.drawPerson(p.x, p.y - hop, p.o, step);
    }
    g.globalAlpha = 1;
  }

  /** One tongue of pixel fire, about `h` tall. `k` sets its own rhythm. */
  private drawFlame(cx: number, base: number, h: number, k: number, now: number): void {
    const g = this.g;
    const still = this.reduced;
    const flick = still ? 0.8 : 0.65 + 0.35 * Math.abs(Math.sin(now / (110 + (k % 5) * 17) + k * 1.7));
    const fh = Math.max(2, Math.round(h * flick));
    for (let r = 0; r < fh; r++) {
      const f = r / fh;
      const w = f < 0.35 ? 3 : f < 0.7 ? 2 : 1;
      const sway = still ? 0 : Math.round(Math.sin(now / 140 + k + r * 0.5) * f * 1.2);
      g.fillStyle = f < 0.18 ? '#fff3b0' : f < 0.45 ? '#ffd23a' : f < 0.75 ? '#ff7a1e' : '#d8361e';
      g.fillRect(Math.round(cx - w / 2) + sway, base - r, w, 1);
    }
  }

  /** Pixel flames all round a table (hot-table call / ×2 bonus). */
  private drawTableFire(x: number, y: number, now: number, size: number, seed: number): void {
    const g = this.g;
    const still = this.reduced;
    const bottom = y + TH + FH;
    const flame = (cx: number, base: number, h: number, k: number): void => this.drawFlame(cx, base, h * size, k, now);
    let k = seed * 7;
    // Along the top edge and under the front rim.
    for (let fx = x + 2; fx <= x + TW - 2; fx += 6) { flame(fx, y - 2, 9 + ((k * 13) % 4), k); k++; }
    for (let fx = x + 5; fx <= x + TW - 5; fx += 7) { flame(fx, bottom + 6, 5 + ((k * 7) % 3), k); k++; }
    // Up both sides.
    for (let fy = y + 6; fy <= bottom + 4; fy += 6) {
      flame(x - 4, fy, 6 + ((k * 5) % 3), k); k++;
      flame(x + TW + 3, fy, 6 + ((k * 5) % 3), k); k++;
    }
    if (still) return;
    // Embers drifting up off the flames.
    for (let i = 0; i < 10; i++) {
      const life = 1400 + (i % 4) * 260;
      const ph = ((now + i * 377 + seed * 911) % life) / life;
      const ex = Math.round(x - 4 + ((i * 53 + seed * 31) % (TW + 8)) + Math.sin(now / 300 + i) * 2);
      const ey = Math.round(y - 4 - ph * 26);
      g.fillStyle = ph < 0.5 ? '#ffd23a' : ph < 0.8 ? '#ff7a1e' : '#8a2a10';
      g.fillRect(ex, ey, 1, 1);
    }
  }

  /** Bought something for this table: rings of light around it that fade out,
   *  with a few sparks. Buying again keeps it bright instead of flickering. */
  private drawGlow(id: number, x: number, y: number, now: number): void {
    const RISE = 90, HOLD = 380;
    const fresh = takeTableGlow(id);
    if (fresh) this.glows.set(id, { col: fresh, t0: this.glows.has(id) ? now - RISE : now });
    const glow = this.glows.get(id);
    if (!glow) return;
    const age = now - glow.t0;
    if (age >= GLOW_MS) { this.glows.delete(id); return; }
    const k = age < RISE ? age / RISE : age < HOLD ? 1 : 1 - (age - HOLD) / (GLOW_MS - HOLD);
    const g = this.g;
    const h = TH + FH;
    g.fillStyle = glow.col;
    const RINGS = 8;
    for (let r = 1; r <= RINGS; r++) {
      g.globalAlpha = k * (r <= 2 ? 1 : 0.7 * (1 - (r - 2) / (RINGS - 1)));
      const cut = r > RINGS - 2 ? 2 : 0; // round off the outer corners
      g.fillRect(x - r + cut, y - r, TW + (r - cut) * 2, 1);
      g.fillRect(x - r + cut, y + h + r - 1, TW + (r - cut) * 2, 1);
      g.fillRect(x - r, y - r + 1 + cut, 1, h + (r - 1 - cut) * 2);
      g.fillRect(x + TW + r - 1, y - r + 1 + cut, 1, h + (r - 1 - cut) * 2);
    }
    if (!this.reduced) {
      const p = age / GLOW_MS;
      g.globalAlpha = 1 - p;
      g.fillStyle = '#fff6d8';
      for (let i = 0; i < 12; i++) {
        const left = i % 2 === 0;
        const out = 4 + ((i * 5) % 7) + Math.round(p * 5);
        const sy = y + h - ((i * 37) % h) - Math.round(p * (14 + (i % 4) * 5));
        const s = i % 3 === 0 ? 2 : 1;
        g.fillRect(left ? x - out : x + TW + out - 1, sy, s, s);
      }
    }
    g.globalAlpha = 1;
  }

  /** Speech bubble over a person: pixel text, a tail pointing down at (x, y). */
  private drawBubble(text: string, x: number, y: number, now: number, accent: string): void {
    const g = this.g;
    const bob = this.reduced ? 0 : Math.round(Math.sin(now / 300));
    const w = txtW(text) + 8, hgt = 11;
    const bx = Math.max(4, Math.min(W - 4 - w, Math.round(x - w / 2))), by = y - hgt - 4 + bob;
    g.fillStyle = '#000'; g.fillRect(bx - 1, by - 1, w + 2, hgt + 2);
    g.fillStyle = '#fff6e0'; g.fillRect(bx, by, w, hgt);
    g.fillStyle = accent; g.fillRect(bx, by + hgt - 2, w, 2);
    // tail
    const tx = Math.max(bx + 2, Math.min(bx + w - 5, x - 2));
    g.fillStyle = '#000'; g.fillRect(tx - 1, by + hgt, 5, 2); g.fillRect(tx, by + hgt + 2, 3, 1); g.fillRect(tx + 1, by + hgt + 3, 1, 1);
    g.fillStyle = '#fff6e0'; g.fillRect(tx, by + hgt, 3, 1); g.fillRect(tx + 1, by + hgt + 1, 1, 1);
    this.txt(text, bx + 4, by + 2, '#2a1006');
  }

  /** A floating "!" over a manager's head: they have something for you. */
  private drawCall(x: number, y: number, now: number): void {
    const g = this.g;
    const bb = this.reduced ? 0 : Math.round(Math.sin(now / 260));
    const top = y - 33 + bb;
    g.fillStyle = '#000'; g.fillRect(x - 5, top - 1, 11, 10);
    g.fillStyle = '#ffd86a'; g.fillRect(x - 4, top, 9, 8);
    g.fillRect(x - 1, top + 8, 2, 2); g.fillStyle = '#000'; g.fillRect(x - 2, top + 9, 1, 1); g.fillRect(x + 1, top + 9, 1, 1);
    this.txt('!', x - 1, top + 2, '#7e3212');
  }

  /** A hired manager at their lectern (or on the way to it). */
  private drawStaff(role: StaffRole, now: number): void {
    const g = this.g;
    const { x: fx, y: fy, walking } = this.staffPos(role, now);
    const x = Math.round(fx), y = Math.round(fy);
    const step = walking && !this.reduced ? Math.floor(now / 140) % 2 : 0;
    this.drawPerson(x, y, OUTFITS[role], step);
    const post = STAFF_POST[role];
    const atPost = !walking && Math.abs(fx - post.x) < 0.5 && Math.abs(fy - post.y) < 0.5;
    if (atPost) {
      // Lectern in front of them, with a brass nameplate.
      g.fillStyle = '#000'; g.fillRect(x - 7, y - 9, 15, 11);
      g.fillStyle = '#4a2c1c'; g.fillRect(x - 6, y - 8, 13, 9);
      g.fillStyle = '#7a4d33'; g.fillRect(x - 6, y - 8, 13, 2);
      g.fillStyle = '#c9a14a'; g.fillRect(x - 4, y - 5, 9, 5);
      this.txt(role === 'floor' ? 'FM' : role === 'pit' ? 'PB' : 'CM', x - 3, y - 5, '#2c1810');
    }
    if (this.hoverStaff === role || walking) {
      const title = STAFF_ROLES[role].title.toUpperCase();
      const lx = Math.max(14, Math.min(W - 14 - txtW(title), x - Math.floor(txtW(title) / 2)));
      this.txtOut(title, lx, y - 32, '#f0c674', '#000');
      if (this.hoverStaff === role && !walking) {
        const sub = this.fm?.at != null && role === 'floor' ? 'TIP JAR FULL! CLICK'
          : role === 'pit' ? (this.deps.state.pit.active ? 'JOB ON' : pitMode(this.deps.state) === 'offer' ? 'CLICK FOR A JOB' : `NEXT JOB IN ${this.jobClock()}`)
          : 'CLICK TO TALK';
        const sx = Math.max(14, Math.min(W - 14 - txtW(sub), x - Math.floor(txtW(sub) / 2)));
        this.txtOut(sub, sx, y + 6, '#c8c2bc', '#000');
      }
    }
    if (role === 'pit') { this.drawPitExtras(x, y, now, walking); return; }
    if (role !== 'floor') return;
    const st = this.deps.state;
    // "!" while he's standing at a table with a full tip jar.
    if (this.fm?.at != null) {
      this.drawCall(x, y, now);
    }
    // While a table is hot he keeps calling it out in a speech bubble, with
    // the seconds left (it shakes for the first couple of seconds).
    const call = st.hotCall;
    const wall = Date.now();
    if (call && wall < call.until) {
      const secs = Math.ceil((call.until - wall) / 1000);
      const msg = `TABLE ${call.tableId} IS HOT! ${secs}S`;
      const shake = !this.reduced && wall - call.at < 2000 ? (Math.floor(now / 70) % 2 ? 1 : -1) : 0;
      const top = y - (this.fm?.at != null ? 36 : 26);
      this.drawBubble(msg, x + shake, top, now, secs <= 10 && Math.floor(now / 250) % 2 ? '#ffd23a' : '#ff6a2a');
    }
  }

  private drawPops(now: number): void {
    const st = this.deps.state;
    // Bigger pops paint last so they sit on top of small ones.
    if (this.pops.some((pp, i) => i > 0 && pp.sc < this.pops[i - 1]!.sc)) this.pops.sort((a, b) => a.sc - b.sc);
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const pp = this.pops[i]!;
      const age = now - pp.t0;
      if (age < 0) continue;
      const p = age / 1100;
      const t = st.tableById(pp.tableId);
      if (p >= 1 || !t || !SLOTS[t.slot]) { this.pops.splice(i, 1); continue; }
      const { x, y } = SLOTS[t.slot]!;
      const rise = Math.round((12 + 4 * pp.sc) * (1 - Math.pow(1 - p, 3)));
      this.g.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
      const tx = Math.round(x + TW / 2 - tableTxtW(pp.text, pp.sc) / 2);
      const ty = y - (PORTRAIT ? 20 : 16) - rise - (pp.sc - 1) * (PORTRAIT ? 7 : 5);
      if (!pp.img) {
        // 1 px of outline all round.
        pp.img = document.createElement('canvas');
        pp.img.width = tableTxtW(pp.text, pp.sc) + 2;
        pp.img.height = (PORTRAIT ? 7 : 5) * pp.sc + 2;
        const floor = this.g;
        this.g = pp.img.getContext('2d')!;
        for (const [dx, dy] of OUTLINE) this.tableTxt(pp.text, 1 + dx, 1 + dy, '#000', pp.sc);
        this.tableTxt(pp.text, 1, 1, pp.col, pp.sc);
        this.g = floor;
      }
      this.g.drawImage(pp.img, tx - 1, ty - 1);
      this.g.globalAlpha = 1;
    }
  }
}

const SIGN = ['52', 'FACTORIAL'] as const;
/** The sign on the back wall: width and left edge. */
function signBox(): { sw: number; sx0: number } {
  const sw = 74;
  return { sw, sx0: Math.round(W / 2 - sw / 2) };
}

function center(t: TableState): { x: number; y: number } {
  const p = SLOTS[t.slot] ?? SLOTS[0]!;
  return { x: p.x + TW / 2, y: p.y + (TH + FH) / 2 };
}

/** 16×16 casino carpet tile — navy with gold diamonds. */
function makeCarpetTile(): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = 16; tile.height = 16;
  const t = tile.getContext('2d')!;
  t.fillStyle = '#1b2540'; t.fillRect(0, 0, 16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const d = Math.abs(x - 7.5) + Math.abs(y - 7.5);
      if (d >= 6 && d < 7) { t.fillStyle = '#2b3c66'; t.fillRect(x, y, 1, 1); }
      else if (d < 2) { t.fillStyle = '#b48a3c'; t.fillRect(x, y, 1, 1); }
      else if (d >= 3 && d < 3.6) { t.fillStyle = '#243358'; t.fillRect(x, y, 1, 1); }
    }
  }
  t.fillStyle = '#3a4f82';
  t.fillRect(0, 0, 1, 1); t.fillRect(15, 15, 1, 1); t.fillRect(15, 0, 1, 1); t.fillRect(0, 15, 1, 1);
  return tile;
}
