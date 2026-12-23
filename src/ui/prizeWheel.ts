/**
 * A prize wheel: coloured slices with a label each, spun to land on one.
 * Used by Cash Prize (one big wheel) and the Shuffler (two small ones).
 */
import { h } from '../utils/dom';

/** The best slice is gold; the rest take turns. */
const SLICE_COLORS = ['#7e2a32', '#1d5a4a', '#2c2430', '#1f4c70'];
const TOP_COLOR = '#c9a14a';

export interface PrizeWheel {
  el: HTMLElement;
  /** Spin so slice `idx` ends under the pointer; resolves when it stops. */
  spinTo(idx: number, ms: number): Promise<void>;
}

export function prizeWheel(labels: string[], o: { top: string; small?: boolean; hub: string }): PrizeWheel {
  const n = labels.length;
  const slice = 360 / n;
  const colour = (i: number): string => (labels[i] === o.top ? TOP_COLOR : SLICE_COLORS[i % SLICE_COLORS.length]!);
  const texts = labels.map((label, i) => h('span', {
    class: 'fx-wheel__label' + (label === o.top ? ' is-top' : ''),
    style: { transform: `rotate(${(i + 0.5) * slice}deg) translateY(var(--label-r)) rotate(90deg)` },
  }, label));
  const disc = h('div', {
    class: 'fx-wheel__disc',
    style: { background: `conic-gradient(${labels.map((_, i) => `${colour(i)} ${i * slice}deg ${(i + 1) * slice}deg`).join(', ')})` },
  }, ...texts, h('span', { class: 'fx-wheel__hub' }, o.hub));
  return {
    el: h('div', { class: `fx-wheel${o.small ? ' fx-wheel--small' : ''}`, aria: { hidden: 'true' } },
      h('span', { class: 'fx-wheel__pointer' }), disc),
    async spinTo(idx, ms) {
      const jitter = (Math.random() - 0.5) * slice * 0.6;
      const turn = 360 * 6 - (idx + 0.5) * slice + jitter;
      disc.style.transition = `transform ${ms}ms cubic-bezier(.12, .7, .16, 1)`;
      requestAnimationFrame(() => { disc.style.transform = `rotate(${turn}deg)`; });
      await new Promise<void>((r) => window.setTimeout(r, ms + 150));
      texts[idx]?.classList.add('is-hit');
    },
  };
}
