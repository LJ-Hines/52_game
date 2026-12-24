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
