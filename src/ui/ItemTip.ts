/**
 * ItemTip — what a Quick Shop item does: its card from the Shop tab, floating
 * next to the row.
 *   Mouse     point at a row; it goes when the mouse leaves.
 *   Touch     hold a row; it goes when the finger lifts, and that press
 *             doesn't buy (wasHeld).
 *   Keyboard  focus a row.
 * The rows are rebuilt as the game runs, so the tip remembers the item, not
 * the element, and looks again at what's under the mouse after a rebuild.
 */
import { h } from '../utils/dom';
import { productCard, syncSaving } from './productCard';
import type { Item } from './shopItems';
import { uiZoom } from './uiScale';

/** A mouse just passing over the panel shows nothing. */
const HOVER_MS = 220;
const HOLD_MS = 380;
/** A finger that moves further than this is scrolling, not holding. */
const SLOP_PX = 12;
const GAP = 10;
const EDGE = 6;

export function ItemTip(o: {
  /** Holds the rows ([data-buy="id"]). */
  list: HTMLElement;
  /** The card goes beside this on wide screens. */
  panel: HTMLElement;
  item: (id: string) => Item | undefined;
  shelf: (id: string) => string;
  cash: () => number;
}): { sync(): void; wasHeld(): boolean; off(): void } {
  const { list } = o;
  const el = h('div', { class: 'fx-qtip', aria: { hidden: 'true' } });
  let shown: { id: string; by: 'mouse' | 'touch' | 'focus' } | null = null;
  let key = '';
  let timer = 0;
  let mouse: { x: number; y: number } | null = null;
  let press: { id: number; x: number; y: number } | null = null;
  let held = false;

  const rowAt = (t: EventTarget | null): HTMLElement | null =>
    t instanceof Element ? t.closest<HTMLElement>('[data-buy]') : null;
  const rowOf = (id: string): HTMLElement | null => list.querySelector<HTMLElement>(`[data-buy="${id}"]`);

  function hide(): void {
    window.clearTimeout(timer);
    shown = null;
    key = '';
    el.remove();
  }

  function show(id: string, by: 'mouse' | 'touch' | 'focus'): void {
    window.clearTimeout(timer);
    shown = { id, by };
    draw();
  }

  function draw(): void {
    if (!shown) return;
    const it = o.item(shown.id);
    const row = rowOf(shown.id);
    if (!it || !row || !row.getClientRects().length) { hide(); return; }
    const k = JSON.stringify(it);
    const fresh = k !== key || !el.isConnected;
    if (fresh) {
      key = k;
      el.className = `fx-qtip fx-pane fx-shelf--${o.shelf(it.id)}`;
      el.replaceChildren(productCard(it, { preview: true }));
      if (!el.isConnected) document.body.appendChild(el);
    }
    const save = el.querySelector<HTMLElement>('[data-save]');
    if (save) syncSaving(save, it, o.cash());
    if (fresh) place(row);
  }

  /** Beside the panel if there's room, else above the row (clear of the
   *  finger). Rects are viewport px; style px are divided by the UI zoom. */
  function place(row: HTMLElement): void {
    const r = row.getBoundingClientRect();
    const p = o.panel.getBoundingClientRect();
    const t = el.getBoundingClientRect();
    const beside = p.right + GAP + t.width + EDGE <= window.innerWidth;
    const x = beside ? p.right + GAP : r.left + r.width / 2 - t.width / 2;
    const y = beside ? r.top : r.top - GAP - t.height;
    const within = (v: number, max: number): number => Math.max(EDGE, Math.min(v, max - EDGE));
    const z = uiZoom();
    el.style.left = `${within(x, window.innerWidth - t.width) / z}px`;
    el.style.top = `${within(y, window.innerHeight - t.height) / z}px`;
  }

  /** Follow the mouse: the row under it, or nothing. */
  function point(row: HTMLElement | null): void {
    const id = row?.dataset.buy;
    if (!id) { if (shown?.by !== 'touch') hide(); return; }
    if (shown?.id === id) { shown.by = 'mouse'; return; }
    window.clearTimeout(timer);
    // Already reading one: the next comes up at once.
    if (shown) show(id, 'mouse');
    else timer = window.setTimeout(() => show(id, 'mouse'), HOVER_MS);
  }

  const onOver = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    mouse = { x: e.clientX, y: e.clientY };
    point(rowAt(e.target));
  };
  const onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') { mouse = { x: e.clientX, y: e.clientY }; return; }
    if (press?.id === e.pointerId && !shown && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP_PX) letGo();
  };
  const onLeave = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    mouse = null;
    point(null);
  };

  const onDown = (e: PointerEvent): void => {
    held = false;
    if (e.pointerType === 'mouse') return;
    const id = rowAt(e.target)?.dataset.buy;
    if (!id || !e.isPrimary) { letGo(); return; }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { held = true; show(id, 'touch'); }, HOLD_MS);
  };
  function letGo(): void {
    press = null;
    window.clearTimeout(timer);
    if (shown?.by === 'touch') hide();
    // The click, if the browser sends one, comes right after this.
    if (held) window.setTimeout(() => { if (!press) held = false; }, 400);
  }
  const onUp = (e: PointerEvent): void => { if (press?.id === e.pointerId) letGo(); };

  // A greyed row takes no focus from a click, so SPACE still shuffles.
  const onMouseDown = (e: MouseEvent): void => {
    if (rowAt(e.target)?.getAttribute('aria-disabled') === 'true') e.preventDefault();
  };
  const onFocus = (e: FocusEvent): void => {
    const row = rowAt(e.target);
    if (row?.matches(':focus-visible')) show(row.dataset.buy!, 'focus');
  };
  const onBlur = (): void => { if (shown?.by === 'focus') hide(); };
  // Holding must not open the phone's own menu over the card.
  const onMenu = (e: MouseEvent): void => { if (press || held) e.preventDefault(); };

  list.addEventListener('pointerover', onOver);
  list.addEventListener('pointermove', onMove);
  list.addEventListener('pointerleave', onLeave);
  list.addEventListener('pointerdown', onDown);
  list.addEventListener('mousedown', onMouseDown);
  list.addEventListener('focusin', onFocus);
  list.addEventListener('focusout', onBlur);
  list.addEventListener('contextmenu', onMenu);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  // Rows swap places as prices change: read what is under the mouse now.
  const mo = new MutationObserver(() => {
    if (shown?.by === 'mouse' && mouse) {
      const under = document.elementFromPoint(mouse.x, mouse.y);
      point(under && list.contains(under) ? rowAt(under) : null);
    }
    key = '';
    draw();
  });
  mo.observe(list, { childList: true });

  return {
    sync: draw,
    wasHeld: () => held,
    off() {
      hide();
      mo.disconnect();
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    },
  };
}
