import { onStepAside } from './helpFirst';

/** Fade an overlay out after `ms`, or sooner through the returned function. */
export function autoClose(root: HTMLElement, ms: number, onGone?: () => void): () => void {
  let done = false;
  const close = (): void => {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    root.classList.add('is-leaving');
    window.setTimeout(() => { root.remove(); onGone?.(); }, 400);
  };
  const timer = window.setTimeout(close, ms);
  return close;
}

/** Overlays that made way for help before they'd had their time. */
const putBack: (() => void)[] = [];
/** Show the next of those again. False if there are none. */
export function showPutBack(): boolean {
  const again = putBack.shift();
  again?.();
  return again !== undefined;
}

/** `autoClose`, but help clears the overlay away at once. If it was up for
 *  less than half its time, `again` shows it once more later. */
export function autoCloseOrWait(root: HTMLElement, ms: number, again: () => void, onGone?: () => void): () => void {
  const openedAt = performance.now();
  const close = autoClose(root, ms, () => { off(); onGone?.(); });
  const off = onStepAside(() => {
    off();
    if (root.classList.contains('is-leaving')) return;
    if (performance.now() - openedAt < ms / 2) putBack.push(again);
    close();
    root.remove();
  });
  return close;
}
