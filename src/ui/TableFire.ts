/**
 * TableFire: phones only. A ring of pixel flames round the table you're at
 * while its hot-table bonus runs, so the bonus shows without a box of its own
 * pushing the decks down (phone-game.css has the small timer that goes on it).
 *
 * All of it is one small canvas, a quarter of the pixels it covers, redrawn
 * about 12 times a second and only while the table is hot and on screen. With
 * reduced motion the flames stand still.
 */
import { h } from '../utils/dom';

/** Css px to one fire pixel. */
const PX = 2;
/** How far the canvas reaches past the stage's inside edge (css px): over its
 *  wooden frame, and into the gap above it, where the top flames stand. */
const OUT = { top: 14, side: 7, bottom: 3 };
const STEP_MS = 85;
const COLOURS: [number, string][] = [[0.14, '#fff3b0'], [0.42, '#ffd23a'], [0.76, '#ff7a1e'], [2, '#d8361e']];

export interface TableFire {
  /** 0 = out, 1 = full blaze. */
  set(heat: number): void;
  destroy(): void;
}

export function attachTableFire(stage: HTMLElement): TableFire {
  const canvas = h('canvas', { class: 'fx-tvfire', aria: { hidden: 'true' } }) as HTMLCanvasElement;
  canvas.hidden = true;
  canvas.style.inset = `${-OUT.top}px auto auto ${-OUT.side}px`;
  // Over the felt, under the decks and buttons.
  stage.querySelector('.fx-tableview')!.before(canvas);
  const g = canvas.getContext('2d')!;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let heat = 0;
  let timer = 0;

  /** One tongue, `tall` px high and `wide` at the foot. `k` sets its rhythm. */
  function tongue(cx: number, base: number, tall: number, wide: number, k: number, now: number): void {
    const flick = reduced ? 0.85 : 0.6 + 0.4 * Math.abs(Math.sin(now / (120 + (k % 5) * 19) + k * 1.7));
    const rows = Math.max(2, Math.round(tall * heat * flick));
    for (let r = 0; r < rows; r++) {
      const f = r / rows;
      const w = Math.max(1, Math.round(wide * (1 - f)));
      const sway = reduced ? 0 : Math.round(Math.sin(now / 150 + k + r * 0.5) * f * 1.3);
      g.fillStyle = COLOURS.find(([to]) => f < to)![1];
      g.fillRect(Math.round(cx - w / 2) + sway, base - r, w, 1);
    }
  }

  function draw(): void {
    const w = canvas.width, hgt = canvas.height;
    if (!w || !hgt || document.hidden) return;
    const now = performance.now();
    g.clearRect(0, 0, w, hgt);
    const top = Math.round(OUT.top / PX), left = 3, right = w - 4, bottom = hgt - 1;
    // Embers along the frame, so the ring never has gaps.
    g.fillStyle = '#d8361e';
    g.fillRect(left - 1, top - 1, right - left + 3, 2);
    g.fillRect(left - 1, bottom - 1, right - left + 3, 2);
    g.fillRect(left - 1, top, 2, bottom - top);
    g.fillRect(right, top, 2, bottom - top);
    let k = 0;
    // (Drawn from the top down, so each tip licks over the foot above it
    // and they read as separate licks.)
    for (let y = top + 8; y <= bottom; y += 9, k++) {
      tongue(left, y, 11 + ((k * 5) % 4), 6, k, now);
      tongue(right, y + 4, 11 + ((k * 7) % 4), 6, k + 3, now);
    }
    for (let x = left; x <= right; x += 6, k++) {
      tongue(x, top, 6 + ((k * 13) % 3), 5, k, now);
      tongue(x, bottom, 8 + ((k * 7) % 4), 5, k + 2, now);
    }
  }

  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, hgt = stage.clientHeight;
    canvas.width = w ? Math.round((w + OUT.side * 2) / PX) : 0;
    canvas.height = hgt ? Math.round((hgt + OUT.top + OUT.bottom) / PX) : 0;
    canvas.style.width = `${canvas.width * PX}px`;
    canvas.style.height = `${canvas.height * PX}px`;
    if (heat) draw();
  });
  const stop = (): void => { ro.disconnect(); window.clearInterval(timer); timer = 0; };

  return {
    set(to) {
      if (to === heat) return;
      const was = heat;
      heat = to;
      canvas.hidden = !heat;
      if (!heat) { stop(); return; }
      if (!was) {
        // (Observing also sizes the canvas and draws the first frame.)
        ro.observe(stage);
        if (!reduced) timer = window.setInterval(draw, STEP_MS);
      } else if (reduced) draw();
    },
    destroy() { stop(); canvas.remove(); },
  };
}
