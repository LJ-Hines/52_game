/**
 * UI scale — makes the whole interface bigger on large screens.
 *
 * The layout is designed around a ~1500x845 CSS-pixel window (a 1366/1440
 * laptop, or a 1080p screen at 125% Windows scaling). On anything bigger we
 * zoom the whole page (CSS `zoom` on <html>) so text, buttons, cards and the
 * casino floor grow together instead of leaving tiny text in a sea of space.
 *
 * - Auto picks the largest step that still leaves at least the design size
 *   of room, in 1/8 steps (1.25, 1.5, 1.625 …), capped at 2.5.
 * - The player can pick a fixed size in STATS → DISPLAY (capped to what
 *   the window can fit). The choice is per device
 *   (localStorage), not part of the save, so a phone and a 4K monitor can
 *   each keep their own size.
 *
 * Anything that converts between viewport pixels (getBoundingClientRect,
 * clientX, innerWidth) and CSS pixels inside the page must divide by
 * `uiZoom()`. CSS viewport units are divided by `--ui-zoom` in the
 * stylesheets for the same reason.
 */

const KEY = '52game:ui-scale';
const DESIGN_W = 1500;
const DESIGN_H = 845;
const MAX_ZOOM = 2.5;
const STEP = 0.125;
/** A fixed size may not shrink the layout below this (the CSS breakpoints
 *  read the real window size, so a smaller layout would misfit). */
const MIN_LAYOUT_W = 1280;
const MIN_LAYOUT_H = 720;

/** 'auto' or a fixed zoom factor. */
export type UiScalePref = 'auto' | number;

export const UI_SCALE_OPTIONS: { value: UiScalePref; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 1, label: '100%' },
  { value: 1.25, label: '125%' },
  { value: 1.5, label: '150%' },
  { value: 1.75, label: '175%' },
  { value: 2, label: '200%' },
];

let current = 1;
const listeners = new Set<(z: number) => void>();

export function getUiScalePref(): UiScalePref {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw || raw === 'auto') return 'auto';
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0.75 && n <= 3 ? n : 'auto';
  } catch {
    return 'auto';
  }
}

export function setUiScalePref(pref: UiScalePref): void {
  try { localStorage.setItem(KEY, String(pref)); } catch { /* private mode */ }
  apply();
}

/** The auto zoom for a viewport of w x h CSS pixels. */
export function autoZoom(w: number, h: number): number {
  const fit = Math.min(w / DESIGN_W, h / DESIGN_H);
  return Math.max(1, Math.min(MAX_ZOOM, Math.floor(fit / STEP) * STEP));
}

/** The biggest fixed size that still fits this window. */
export function maxZoom(w = window.innerWidth, h = window.innerHeight): number {
  const fit = Math.min(w / MIN_LAYOUT_W, h / MIN_LAYOUT_H);
  return Math.max(1, Math.min(MAX_ZOOM, Math.floor(fit / STEP) * STEP));
}

/** Current page zoom (1 = no scaling). */
export function uiZoom(): number {
  return current;
}

/** Run `fn` whenever the zoom changes. Returns an unsubscribe function. */
export function onUiZoomChange(fn: (z: number) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function apply(): void {
  const pref = getUiScalePref();
  const z = pref === 'auto' ? autoZoom(window.innerWidth, window.innerHeight) : Math.min(pref, maxZoom());
  const root = document.documentElement;
  root.style.setProperty('--ui-zoom', String(z));
  root.style.zoom = z === 1 ? '' : String(z);
  root.dataset.uiZoom = String(z);
  if (z !== current) {
    current = z;
    listeners.forEach((fn) => fn(z));
    // Canvas views (casino floor, celebrations) listen for resize to re-measure.
    window.dispatchEvent(new Event('resize'));
  }
}

/** Call once at startup, before the UI mounts. */
export function initUiScale(): void {
  apply();
  let raf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(apply);
  });
}
