/**
 * CashFly — in-table cash pops.
 *
 * Same idea as the pops on the casino floor: after each shuffle, a
 * "+$X" pops up just above that deck's row, rises a little and fades.
 *   • colour = the hand type that earned that row the most this shuffle,
 *              the same rule as LAST SHUFFLE and the floor
 *   • size   = ×1 / ×2 / ×3 against a running average of row payouts
 *              (×2 at 1.6× average, ×3 at 3.5×), so a big hit stands out
 *              at any stage of the game.
 *
 * Only rows on screen in the open table on the Game tab get a pop. Pops
 * are capped so a 52-deck table on auto-shuffle stays cheap; CSS
 * keyframes do the animation.
 */
import { GameState, type ViewId } from '../game/state';
import { ShuffleEngine, addPaid, topPaid } from '../game/shuffle';
import type { ScoredHand, HandType } from '../core/types';
import { h } from '../utils/dom';
import { formatShort } from '../utils/format';
import { isLineVisible } from './lineVisibility';
import { HAND_COLOR } from './CasinoFloor';
import { uiZoom } from './uiScale';

/** Times the average payout. One deck's pay swings a lot, so these stay simple
 *  (the floor and the CASH box use winMeter.ts). */
const POP_BIG = 1.6;
const POP_HUGE = 3.5;
const MAX_ACTIVE = 60;
const POP_MS = 1100;

export class CashFlyManager {
  private readonly phone = window.matchMedia('(max-width: 600px)');
  private active = 0;
  private avg = 0;
  private offShuffle: (() => void) | null = null;

  constructor(
    state: GameState,
    _engine: ShuffleEngine,
    private readonly getCurrentView: () => ViewId,
    _container: HTMLElement,
  ) {
    // Only the open table's rows are on screen; other tables shuffle too,
    // and their line ids overlap.
    this.offShuffle = state.events.on('shuffle', (ev) => {
      const floorShowing = state.floorMode && state.floorOpenTableId === null;
      if (ev.tableId !== state.activeTableId || floorShowing) return;
      this.onShuffle(ev);
    });
  }

  detach(): void {
    this.offShuffle?.();
    this.offShuffle = null;
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.pending.clear();
  }

  /** Pops waiting for the next frame (latest per row). */
  private pending = new Map<number, { score: number; best: HandType | null; sc: number }>();
  private raf: number | null = null;

  private onShuffle(ev: { lineId: number; score: number; hands: ScoredHand[] }): void {
    if (this.getCurrentView() !== 'game' || ev.score <= 0) return;
    // Size against the average *before* this payout joins it.
    const ratio = this.avg > 0 ? ev.score / this.avg : 1;
    this.avg = this.avg > 0 ? this.avg * 0.95 + ev.score * 0.05 : ev.score;
    // O(1) gate before anything else.
    if (!isLineVisible(ev.lineId)) return;
    const best = topPaid(addPaid({}, ev.hands));
    const sc = ratio >= POP_HUGE ? 3 : ratio >= POP_BIG ? 2 : 1;
    // Phones: the cards fill the row, and its pay is written on it, so
    // nothing flies over them.
    if (this.phone.matches) return;
    // Several shuffles before the next frame (spam / auto): keep the latest.
    this.pending.set(ev.lineId, { score: ev.score, best, sc });
    if (this.raf === null) this.raf = requestAnimationFrame(() => this.flush());
  }

  /** One frame's pops: measure every row first, then add every pop (one
   *  layout instead of one per row — each read used to follow a write). */
  private flush(): void {
    this.raf = null;
    const items = [...this.pending.entries()];
    this.pending.clear();
    if (!items.length || this.active >= MAX_ACTIVE) return;
    const first = document.querySelector<HTMLElement>(`[data-line-id="${items[0]![0]}"]`);
    const box = first?.closest<HTMLElement>('.fx-tableview');
    if (!box) return;
    const b = box.getBoundingClientRect();
    const sx = box.scrollLeft, sy = box.scrollTop;
    // Rects are viewport px; positions inside the box are CSS px (÷ UI zoom).
    const z = uiZoom();
    const plan: { x: number; y: number; it: { score: number; best: HandType | null; sc: number } }[] = [];
    for (const [lineId, it] of items) {
      if (this.active + plan.length >= MAX_ACTIVE) break;
      const row = box.querySelector<HTMLElement>(`[data-line-id="${lineId}"]`);
      if (!row) continue;
      const r = row.getBoundingClientRect();
      if (r.bottom < b.top || r.top > b.bottom || r.width === 0) continue;
      // A little sideways spread so neighbouring rows' pops don't stack in a column.
      plan.push({ x: (r.left + r.width * (0.5 + (Math.random() - 0.5) * 0.3) - b.left) / z + sx, y: (r.top - b.top) / z + sy + 14, it });
    }
    for (const { x, y, it } of plan) {
      const pop = h('div', {
        class: `cash-pop cash-pop--x${it.sc}`,
        aria: { hidden: 'true' },
        style: { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, '--color': (it.best && HAND_COLOR[it.best]) || '#f0c674' },
      }, '+$' + formatShort(it.score));
      box.appendChild(pop);
      this.active++;
      let done = false;
      const cleanup = (): void => {
        if (done) return;
        done = true;
        pop.remove();
        this.active--;
      };
      pop.addEventListener('animationend', cleanup, { once: true });
      window.setTimeout(cleanup, POP_MS + 300);
    }
  }
}
