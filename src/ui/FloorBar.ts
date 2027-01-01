/**
 * FloorBar — the slim row that stays with the full-screen floor:
 *
 *   [ $13.3B   +$38.5M ]  [−] [+] [close]
 *
 * The cash and the last shuffle stand in for the top bar's. Both keep a fixed
 * spot, so nothing moves as they change.
 */
import type { GameState } from '../game/state';
import { h } from '../utils/dom';
import { formatMoney } from '../utils/format';
import { handColor } from './handColors';
import { cornersIcon, fullFloor, setFullFloor } from './fullFloor';

export interface FloorBar {
  el: HTMLElement;
  /** Show the cash as it is now. */
  refresh(): void;
  destroy(): void;
}

export function FloorBar(opts: { state: GameState; zoom: (dir: 1 | -1) => void }): FloorBar {
  const { state } = opts;
  const cash = h('b', { class: 'fx-floorbar__cash', title: 'Cash' });
  const last = h('span', { class: 'fx-floorbar__last', title: 'What the last shuffle paid, all tables together' });
  const btn = (label: string, body: string | HTMLElement, onClick: () => void, cls = ''): HTMLElement =>
    h('button', { class: `fx-floorbar__btn ${cls}`, type: 'button', title: label, aria: { label }, onClick }, body);
  const el = h('div', { class: 'fx-floorbar' },
    h('div', { class: 'fx-floorbar__money' }, cash, last),
    btn('Zoom out', '−', () => opts.zoom(-1)),
    btn('Zoom in', '+', () => opts.zoom(1)),
    btn('Close the full-screen floor', cornersIcon(false), () => setFullFloor(false), 'fx-floorbar__close'),
  );
  const off = state.events.on('shuffleBatch', (b) => {
    if (!(b.totalGained > 0)) return;
    last.textContent = '+' + formatMoney(b.totalGained);
    last.style.color = b.topHand ? handColor(b.topHand) : '';
  });
  return {
    el,
    refresh() {
      if (!fullFloor()) return;
      const txt = formatMoney(state.cash);
      if (cash.textContent !== txt) cash.textContent = txt;
    },
    destroy: off,
  };
}
