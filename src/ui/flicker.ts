/**
 * One slow clock for everything that flickers or blinks.
 *
 * A CSS animation that never ends makes the phone put the whole screen
 * together again on every refresh (120 times a second on many phones), even
 * when it only changes twice a second. So flames, blinking signs and shines
 * are stepped from here instead: all in the same tick, 12 times a second, and
 * nothing at all in between.
 */
const TICK_MS = 85;
const running = new Set<(now: number) => void>();
let timer = 0;

export const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function tick(): void {
  if (document.hidden) return;
  const now = performance.now();
  for (const fn of [...running]) fn(now);
}

/** Run `fn` on every tick until the returned function is called. */
export function onFlicker(fn: (now: number) => void): () => void {
  running.add(fn);
  timer ||= window.setInterval(tick, TICK_MS);
  return () => {
    running.delete(fn);
    if (!running.size) { window.clearInterval(timer); timer = 0; }
  };
}

/** A class that goes on and off, `ms` each way, while switched on. */
export function blinker(el: HTMLElement, ms: number, cls = 'is-lit'): (on: boolean) => void {
  let stop: (() => void) | null = null;
  return (on) => {
    if (reduced || on === !!stop) return;
    stop?.();
    stop = null;
    el.classList.remove(cls);
    if (!on) return;
    const from = performance.now();
    stop = onFlicker((now) => el.classList.toggle(cls, Math.floor((now - from) / ms) % 2 === 1));
  };
}

/** Play a short animation once every `every` ms: nothing runs in between. */
export function nowAndThen(el: HTMLElement, frames: Keyframe[], duration: number, every: number, pseudoElement?: string): () => void {
  if (reduced) return () => {};
  const id = window.setInterval(() => {
    if (document.hidden || !el.getClientRects().length) return;
    el.animate(frames, { duration, ...(pseudoElement ? { pseudoElement } : {}) });
  }, every);
  return () => window.clearInterval(id);
}

const BANDS = ['#fff3b0', '#ffd23a', '#ff7a1e', '#c8321e'];

/** A row of small flames that lick up and down, all on one canvas. (They used
 *  to be an element each, cut to shape: the phone drew every one of them on a
 *  sheet of its own, every frame.) CSS gives the row its size. */
export interface Flames { el: HTMLElement; set(on: boolean): void }

export function flameRow(cls: string, count: number, look: 'row' | 'tuft'): Flames {
  const el = document.createElement('canvas');
  el.className = cls;
  el.setAttribute('aria-hidden', 'true');
  const g = el.getContext('2d')!;
  let stop: (() => void) | null = null;
  let w = 0, hgt = 0, dpr = 1;

  function draw(now: number): void {
    if (!w || !hgt) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, el.width, el.height);
    for (let i = 0; i < count; i++) {
      const odd = i % 2 === 0; // (the 1st, 3rd, 5th …)
      const middle = look === 'tuft' && i === 2;
      const wide = look === 'row' ? 7 : middle ? 6 : 5;
      const tall = hgt * (middle ? 1 : odd ? (look === 'row' ? 0.64 : 0.72) : look === 'row' && i % 4 === 3 ? 0.86 : 1);
      const beat = odd ? (look === 'row' ? 340 : 360) : 420;
      // 0 → 1 → 0, easing at both ends, each flame a little behind the last.
      const p = reduced ? 1 : (1 - Math.cos((now / beat + (i * (look === 'row' ? 130 : 170)) / beat) * Math.PI)) / 2;
      const x = look === 'row' ? (i * (w - wide)) / (count - 1) : i * 6 + (i > 2 ? 1 : 0);
      g.globalAlpha = 0.85 + 0.15 * p;
      // Foot at the bottom; stretched and leaning with the beat.
      g.setTransform(dpr, 0, Math.tan(((-6 + 11 * p) * Math.PI) / 180) * dpr, dpr * (0.62 + 0.38 * p), (x + wide / 2) * dpr, hgt * dpr);
      const half = (f: number): number => (wide / 2) * (f <= 0.55 ? 1 : (1 - f) / 0.45);
      [0, 0.22, 0.45, 0.75, 1].forEach((to, b, at) => {
        if (!b) return;
        const from = at[b - 1]!;
        g.fillStyle = BANDS[b - 1]!;
        g.beginPath();
        g.moveTo(-half(from), -from * tall);
        if (from < 0.55 && to > 0.55) g.lineTo(-half(0.55), -0.55 * tall);
        g.lineTo(-half(to), -to * tall);
        g.lineTo(half(to), -to * tall);
        if (from < 0.55 && to > 0.55) g.lineTo(half(0.55), -0.55 * tall);
        g.lineTo(half(from), -from * tall);
        g.fill();
      });
    }
  }

  const size = new ResizeObserver(() => {
    w = el.clientWidth;
    hgt = el.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.round(w * dpr);
    el.height = Math.round(hgt * dpr);
    draw(performance.now());
  });

  return {
    el,
    set(on) {
      if (on === !!stop) return;
      if (!on) { stop!(); stop = null; size.disconnect(); return; }
      // (Observing also sizes the canvas and draws the first frame.)
      size.observe(el);
      stop = reduced ? () => {} : onFlicker(draw);
    },
  };
}
