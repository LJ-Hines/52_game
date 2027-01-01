/**
 * fullFloor — the full-screen casino floor: the top bar, the tabs, the goals
 * and the shops step aside, and the floor gets their room. What's left is the
 * floor, a slim row with the cash, the zoom and the way back (FloorBar.ts),
 * and SHUFFLE where it always is.
 *
 * It only covers the floor: sitting at a table looks as it always does, and
 * leaving it comes back here. Walkthroughs point at things this hides, so it
 * steps aside while one plays. GamePanel puts the classes on (full-floor.css).
 */
import { h } from '../utils/dom';
import { TOUR_EVENT, type TourEventDetail } from './Tutorial';

let on = false;
let touring = false;
const CHANGED = 'fx:full-floor';

/** Should the floor fill the screen right now? */
export const fullFloor = (): boolean => on && !touring;

const change = (fn: () => void): void => {
  const was = fullFloor();
  fn();
  if (fullFloor() !== was) document.dispatchEvent(new Event(CHANGED));
};
export const setFullFloor = (v: boolean): void => change(() => { on = v; });

/** Run `fn` when it opens or closes. Returns an unsubscribe function. */
export function onFullFloor(fn: () => void): () => void {
  document.addEventListener(CHANGED, fn);
  return () => document.removeEventListener(CHANGED, fn);
}

document.addEventListener(TOUR_EVENT, (e) => {
  const d = (e as CustomEvent<TourEventDetail>).detail ?? {};
  if (d.start) change(() => { touring = true; });
  else if (d.end) change(() => { touring = false; });
});

/** Four corners, pointing out (open) or in (close). */
export function cornersIcon(out: boolean): HTMLElement {
  const el = h('span', { class: 'fx-corners', aria: { hidden: 'true' } });
  const d = out
    ? 'M0 0h5v2H2v3H0zM7 0h5v5h-2V2H7zM0 7h2v3h3v2H0zM10 7h2v5H7v-2h3z'
    : 'M3 0h2v5H0V3h3zM7 0h2v3h3v2H7zM0 7h5v5H3V9H0zM7 7h5v2H9v3H7z';
  el.innerHTML = `<svg viewBox="0 0 12 12" shape-rendering="crispEdges"><path fill="currentColor" d="${d}"/></svg>`;
  return el;
}
