/**
 * Marquee — a ring of theatre bulbs round the inside edge of an element
 * (the HUD). The bulbs are rebuilt whenever the box changes size, and the
 * light show rotates every 10 seconds:
 *
 *   chase  the two bulb colours swap back and forth (the original look)
 *   run    four lights, evenly spaced, race round the border
 *   blink  every bulb on, every bulb off
 *
 * All motion is CSS (opacity only, on the compositor); JS just picks the
 * mode. With reduced motion the bulbs stay lit and nothing changes.
 */
import { h } from '../utils/dom';

const MODES = ['chase', 'run', 'blink'] as const;
const MODE_MS = 10_000;
/** Bulb spacing and inset from the box edge (css px). */
const GAP = 12, INSET = 7;

export function attachMarquee(host: HTMLElement): () => void {
  const ring = h('div', { class: 'fx-marquee is-chase', aria: { hidden: 'true' } });
  host.prepend(ring);
  let lastKey = '';

  function build(): void {
    const w = Math.round(host.clientWidth), hgt = Math.round(host.clientHeight);
    const key = `${w}x${hgt}`;
    if (!w || !hgt || key === lastKey) return;
    lastKey = key;
    // Walk the rectangle clockwise from the top-left corner.
    const x0 = INSET, y0 = INSET, x1 = w - INSET, y1 = hgt - INSET;
    let nx = Math.max(1, Math.round((x1 - x0) / GAP));
    const ny = Math.max(1, Math.round((y1 - y0) / GAP));
    // Keep the bulb count a multiple of 4 so the four runners sit exactly a quarter apart.
    if ((nx + ny) % 2) nx++;
    const pts: [number, number][] = [];
    for (let i = 0; i < nx; i++) pts.push([x0 + ((x1 - x0) * i) / nx, y0]);
    for (let i = 0; i < ny; i++) pts.push([x1, y0 + ((y1 - y0) * i) / ny]);
    for (let i = 0; i < nx; i++) pts.push([x1 - ((x1 - x0) * i) / nx, y1]);
    for (let i = 0; i < ny; i++) pts.push([x0, y1 - ((y1 - y0) * i) / ny]);
    ring.style.setProperty('--n', String(pts.length));
    ring.replaceChildren(...pts.map(([x, y], i) => h('i', {
      class: i % 2 ? 'b' : 'a',
      style: { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, '--i': i },
    })));
  }

  const ro = new ResizeObserver(build);
  ro.observe(host);
  build();

  let m = 0;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timer = reduced ? null : window.setInterval(() => {
    m = (m + 1) % MODES.length;
    for (const mode of MODES) ring.classList.toggle(`is-${mode}`, mode === MODES[m]);
  }, MODE_MS);

  return () => { ro.disconnect(); if (timer !== null) window.clearInterval(timer); ring.remove(); };
}
