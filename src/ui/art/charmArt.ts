/**
 * charmArt: the picture on each Lucky Charm. A hand charm shows that hand in
 * tiny cards, a suit charm shows its suit, so you can tell them apart at a
 * glance on a phone. Drawn in code with pixelKit, painted once per kind.
 */
import type { Rank, Suit } from '../../core/types';
import { isSuitTarget } from '../../game/boosts';
import { charmColor, type CharmTarget } from '../../game/luckyCharms';
import { h } from '../../utils/dom';
import { C, Pen, isRed } from './pixelKit';

const W = 48, H = 28;
type Hand = (readonly [Rank, Suit])[];
const S = 'Spades', R = 'Hearts', D = 'Diamonds', K = 'Clubs';

/** A 12x18 card whose rank and suit fit in the 7px the next card leaves. */
function tiny(p: Pen, x: number, y: number, rank: Rank, suit: Suit, face: string): void {
  const ink = isRed(suit) ? C.red : C.black;
  p.sprite((q) => {
    q.rect(x, y, 12, 18, face);
    q.rect(x, y + 17, 12, 1, C.creamDk);
    q.text(rank, x + 1, y + 2, ink);
    q.pip(suit, x + 1, y + 11, ink);
  });
}

/** Cards in groups with a gap between them; `rise` steps each one up. */
function cards(p: Pen, groups: Hand[], rise = 0, face: string = C.cream): void {
  const n = groups.reduce((k, g) => k + g.length, 0);
  const width = n * 7 + 5 + (groups.length - 1) * 4;
  let x = Math.floor((W - width) / 2), y = Math.floor((H - 18 + (n - 1) * rise) / 2);
  for (const g of groups) {
    for (const [r, s] of g) { tiny(p, x, y, r, s, face); x += 7; y -= rise; }
    x += 4;
  }
}

function paint(t: CharmTarget): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = W; el.height = H;
  const p = new Pen(el.getContext('2d')!);
  if (t === 'All') p.crown(11, 6, 2);
  else if (isSuitTarget(t)) p.sprite((q) => q.suit(t, 13, 3, charmColor(t), 2));
  else {
    switch (t) {
      case 'One Pair': cards(p, [[['A', S], ['A', R]]]); break;
      case 'Two Pair': cards(p, [[['K', S], ['K', R]], [['9', K], ['9', D]]]); break;
      case 'Three of a Kind': cards(p, [[['7', S], ['7', R], ['7', K]]]); break;
      case 'Straight': cards(p, [[['5', S], ['6', R], ['7', K], ['8', D], ['9', S]]], 2); break;
      case 'Flush': cards(p, [[['3', K], ['6', K], ['9', K], ['J', K], ['A', K]]]); break;
      case 'Full House': cards(p, [[['K', S], ['K', R], ['K', K]], [['Q', D], ['Q', S]]]); break;
      case 'Four of a Kind': cards(p, [[['4', S], ['4', R], ['4', K], ['4', D]]]); break;
      default: cards(p, [[['5', R], ['6', R], ['7', R], ['8', R], ['9', R]]], 2, '#ffe9a8'); break;
    }
  }
  return el;
}

const painted = new Map<CharmTarget, HTMLCanvasElement>();
export function charmArt(t: CharmTarget): HTMLCanvasElement {
  let src = painted.get(t);
  if (!src) { src = paint(t); painted.set(t, src); }
  const el = h('canvas', { class: 'fx-charmart', aria: { hidden: 'true' } }) as HTMLCanvasElement;
  el.width = W; el.height = H;
  el.getContext('2d')!.drawImage(src, 0, 0);
  return el;
}
