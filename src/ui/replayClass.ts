/**
 * Restart a one-shot CSS animation class without forcing a style/layout
 * flush (no `void el.offsetWidth`, no `getAnimations()` — both made the
 * browser recalculate the whole page mid-shuffle). The class is dropped
 * now and added back on the next frame; calls in between are merged.
 */
const queued = new WeakSet<Element>();

export function replayClass(el: Element, cls: string): void {
  if (queued.has(el)) return;
  if (!el.classList.contains(cls)) { el.classList.add(cls); return; }
  el.classList.remove(cls);
  queued.add(el);
  requestAnimationFrame(() => { queued.delete(el); el.classList.add(cls); });
}
