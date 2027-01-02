/**
 * Marquee — a ring of theatre bulbs round the inside edge of an element
 * (the HUD). The bulbs are laid out again whenever the box changes size,
 * and the light show rotates every 10 seconds:
 *
 *   chase  the two bulb colours swap back and forth (the original look)
 *   run    four lights, evenly spaced, race round the border
 *   blink  every bulb on, every bulb off
 *
 * All the bulbs share one small canvas, redrawn only when a light changes.
 * (They used to be an animated element each: about 90 layers for the phone
 * to put together on every frame.) With reduced motion the bulbs stay lit
 * and nothing changes.
 */
import { h } from '../utils/dom';

const MODES = ['chase', 'run', 'blink'] as const;
const MODE_MS = 10_000;
/** How long one step of each show lasts. */
const STEP_MS = { chase: 350, run: 45, blink: 250 };
/** Bulb spacing and inset from the box edge (css px). */
const GAP = 12, INSET = 7;
/** Room round a bulb for its glow (css px, whole sprite). */
const SPRITE = 18;
const COLOURS = [
  { core: '#fff', edge: '#fff1c4', glow: 'rgba(255, 241, 196, .55)' },
  { core: '#ffe2a8', edge: '#ff9a3c', glow: 'rgba(255, 154, 60, .5)' },
];

/** One lit bulb with its glow, drawn once and stamped round the ring. */
function bulb(c: (typeof COLOURS)[number], dpr: number): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = el.height = Math.ceil(SPRITE * dpr);
  const g = el.getContext('2d')!;
  g.scale(dpr, dpr);
  const m = SPRITE / 2;
  const disc = (r: number, y = m): void => { g.beginPath(); g.arc(m, y, r, 0, Math.PI * 2); g.fill(); };
  const halo = g.createRadialGradient(m, m, 2, m, m, 7);
  halo.addColorStop(0, c.glow);
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = halo; disc(7);
  g.fillStyle = 'rgba(0, 0, 0, .5)'; disc(3, m + 1);
  g.fillStyle = c.edge; disc(3);
  g.fillStyle = c.core; disc(1.2);
  return el;
}

export function attachMarquee(host: HTMLElement): () => void {
  const canvas = h('canvas', { class: 'fx-marquee', aria: { hidden: 'true' } }) as HTMLCanvasElement;
  const g = canvas.getContext('2d')!;
  host.prepend(canvas);
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastKey = '';
  let pts: [number, number][] = [];
  let sprites: HTMLCanvasElement[] = [];
  let dpr = 1;
  let lastFrame = '';

  /** Off the page (another tab's page is open): nothing to draw. */
  let shown = false;

  function build(): void {
    const w = Math.round(host.clientWidth), hgt = Math.round(host.clientHeight);
    shown = w > 0 && hgt > 0;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const key = `${w}x${hgt}@${ratio}`;
    if (!w || !hgt || key === lastKey) return;
    lastKey = key;
    dpr = ratio;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hgt}px`;
    sprites = COLOURS.map((c) => bulb(c, dpr));
    // Walk the rectangle clockwise from the top-left corner.
    const x0 = INSET, y0 = INSET, x1 = w - INSET, y1 = hgt - INSET;
    let nx = Math.max(1, Math.round((x1 - x0) / GAP));
    const ny = Math.max(1, Math.round((y1 - y0) / GAP));
    // Keep the bulb count a multiple of 4 so the four runners sit exactly a quarter apart.
    if ((nx + ny) % 2) nx++;
    pts = [];
    for (let i = 0; i < nx; i++) pts.push([x0 + ((x1 - x0) * i) / nx, y0]);
    for (let i = 0; i < ny; i++) pts.push([x1, y0 + ((y1 - y0) * i) / ny]);
    for (let i = 0; i < nx; i++) pts.push([x1 - ((x1 - x0) * i) / nx, y1]);
    for (let i = 0; i < ny; i++) pts.push([x0, y1 - ((y1 - y0) * i) / ny]);
    lastFrame = '';
    draw();
  }

  /** How bright bulb `i` is at `step` of a show. */
  function light(mode: (typeof MODES)[number], step: number, i: number): number {
    if (mode === 'chase') return (step + i) % 2 ? 0.22 : 1;
    if (mode === 'blink') return step % 2 ? 0.15 : 1;
    // Four lights, a quarter of the ring apart, each with a short fading tail.
    const lap = pts.length / 4;
    const behind = (((step - i) % lap) + lap) % lap / lap;
    return behind < 0.12 ? 1 - behind * 3.75 : behind < 0.24 ? 0.55 - (behind - 0.12) * 2.75 : 0.22;
  }

  function draw(): void {
    if (!shown) return;
    const now = performance.now();
    const mode = MODES[Math.floor(now / MODE_MS) % MODES.length]!;
    const step = Math.floor(now / STEP_MS[mode]);
    const frame = reduced ? 'still' : mode + step;
    if (frame === lastFrame || !pts.length) return;
    lastFrame = frame;
    g.clearRect(0, 0, canvas.width, canvas.height);
    pts.forEach(([x, y], i) => {
      g.globalAlpha = reduced ? 1 : light(mode, step, i);
      g.drawImage(sprites[i % 2]!, Math.round((x - SPRITE / 2) * dpr), Math.round((y - SPRITE / 2) * dpr));
    });
  }

  const ro = new ResizeObserver(build);
  ro.observe(host);
  build();
  const timer = reduced ? null : window.setInterval(() => { if (!document.hidden) draw(); }, STEP_MS.run);

  return () => { ro.disconnect(); if (timer !== null) window.clearInterval(timer); canvas.remove(); };
}
