/**
 * The pixel emblem of each table type: printed on the felt on the casino
 * floor (CasinoFloor) and shown in the upgrade picker.
 */
import { tableTypeColor, type CasinoBonusType } from '../game/casinos';
import { h } from '../utils/dom';

/** 5x5 emblems for table types: cards for sets, stairs for a straight … */
export const TYPE_BMP: Record<CasinoBonusType, number[]> = {
  one_pair:       [0b11011, 0b11011, 0b11011, 0b11011, 0b11011],
  two_pair:       [0b11011, 0b11011, 0b00000, 0b11011, 0b11011],
  three_kind_25:  [0b10101, 0b10101, 0b10101, 0b10101, 0b10101],
  straight_10:    [0b00001, 0b00011, 0b00111, 0b01111, 0b11111],
  flush_10:       [0b10101, 0b01010, 0b10101, 0b01010, 0b10101],
  full_house:     [0b00100, 0b01110, 0b11111, 0b11011, 0b11011],
  four_kind:      [0b10010, 0b10010, 0b11111, 0b00010, 0b00010],
  straight_flush: [0b00100, 0b11111, 0b01110, 0b01010, 0b10001],
  royal_flush:    [0b10101, 0b10101, 0b11111, 0b11111, 0b11111],
  spades:         [0b00100, 0b01110, 0b11111, 0b00100, 0b01110],
  hearts:         [0b01010, 0b11111, 0b11111, 0b01110, 0b00100],
  diamonds:       [0b00100, 0b01110, 0b11111, 0b01110, 0b00100],
  clubs:          [0b01110, 0b01110, 0b11111, 0b00100, 0b01110],
};

/** The emblem as an element, in its type's colour. */
export function typeEmblem(id: CasinoBonusType): HTMLElement {
  const el = h('i', { class: 'fx-type__emblem', aria: { hidden: 'true' } });
  const px = TYPE_BMP[id].flatMap((row, y) => [4, 3, 2, 1, 0].flatMap((bit, x) => (row >> bit) & 1 ? [`M${x} ${y}h1v1h-1z`] : []));
  el.innerHTML = `<svg viewBox="0 0 5 5" shape-rendering="crispEdges"><path fill="${tableTypeColor(id)}" d="${px.join('')}"/></svg>`;
  return el;
}
