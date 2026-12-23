/**
 * CashBox — the CASH window in the top bar, and what happens when it fills.
 *
 *   everyday   the digits roll up like a till; a small "+$X" sits beside them
 *   good       coins fly in from the table and the box hops
 *   big        a shower of coins, then the whole window turns gold and shows
 *              "+$X" full size before the total rolls up behind it
 *
 * Good and big are measured against how much payouts usually vary. With many
 * tables the ups and downs even out and nothing ever pays 3x the average, so
 * a plain "times the average" rule would never see a big win again. As tuned,
 * about 1 shuffle in 100 is big (1 in 30 with only a few decks).
 *
 * Gains that land close together are added up and shown as one, about once a
 * second, so Auto-Shuffle ticks along calmly. Spending shows at once.
 * Nothing here changes the size of the top bar, and all motion is
 * transform / opacity.
 */
import type { GameState } from '../game/state';
import { h } from '../utils/dom';
import { formatShort, formatFull } from '../utils/format';
import { replayClass } from './replayClass';
import { uiZoom } from './uiScale';

/** 1 everyday · 2 good · 3 big. */
export type WinSize = 1 | 2 | 3;

/** Back Room: pay out a win of a chosen size (detail: CashDemo). */
export const CASH_DEMO_EVENT = 'fx:cash-demo';
export interface CashDemo { amount: number; size: WinSize }

/** How many times the usual swing above average, and at least this × average. */
const GOOD = { swings: 2, times: 1.1 };
const BIG = { swings: 4, times: 1.25 };
/** This many times the average is big whatever the swing. */
const ALWAYS_BIG = 3.5;
/** Rewards that aren't shuffles, in average shuffles. */
const REWARD_GOOD = 3;
const REWARD_BIG = 25;
/** How fast the average and the swing follow new payouts. */
const LEARN = 0.05;
/** Gains closer together than this are shown as one. */
const GATHER_MS = 900;
/** Big wins are kept special: at most one gold window this often. */
const BIG_GAP_MS = 5000;
/** How long the gold window covers the total (matches fx-cash-win). */
const WIN_MS = 1500;
/** The total rolls just before the gold window lifts, so you see it land. */
const WIN_ROLL_MS = 1250;
const COIN_MS = 520;
const COIN_STAGGER_MS = 45;
/** Coins per size: by hand, and on Auto-Shuffle. */
const COINS_MANUAL = [0, 2, 6, 14] as const;
const COINS_AUTO = [0, 0, 4, 12] as const;
const MAX_COINS = 24;
/** Pop-ups and tours: no coins across them. */
const COVERED = '.fx-modal, .modal-backdrop, .tut-overlay, .rf-cel, .ms-party, .ms-pool, .fx-pop';

const ROLL_MS = 420;
/** Every digit is a strip of 0-9 three times over, so it can roll on past 9. */
const STRIP = '0123456789'.repeat(3).split('').join('\n');

const reducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const isDigit = (c: string): boolean => c >= '0' && c <= '9';

/** A number whose digits roll upwards to their new value. */
class Reels {
  readonly el = h('b', { class: 'fx-cash', role: 'img' });
  private text = '';
  private cells: { ch: string; el: HTMLElement; strip: HTMLElement | null }[] = [];

  show(text: string, roll: boolean): void {
    if (text === this.text) return;
    this.text = text;
    this.el.setAttribute('aria-label', '$' + text);
    // Lined up from the left: 99.5K → 100K keeps its reels and adds one.
    while (this.cells.length > text.length) this.cells.pop()!.el.remove();
    [...text].forEach((ch, i) => {
      let cell = this.cells[i];
      if (cell?.ch === ch) return;
      if (!cell || !cell.strip || !isDigit(ch)) {
        const strip = isDigit(ch) ? h('i', {}, STRIP) : null;
        const el = h('span', { class: strip ? 'fx-reel' : 'fx-reel fx-reel--mark' }, strip ?? ch);
        if (cell) cell.el.replaceWith(el); else this.el.appendChild(el);
        cell = this.cells[i] = { ch: strip ? '0' : ch, el, strip };
      }
      if (!cell.strip) return;
      const from = Number(cell.ch), to = Number(ch);
      cell.ch = ch;
      cell.strip.style.transform = `translateY(${-to}em)`;
      if (!roll) { cell.strip.getAnimations?.().forEach((a) => a.cancel()); return; }
      // Always upwards; later digits take a little longer to settle.
      cell.strip.animate(
        [{ transform: `translateY(${-from}em)` }, { transform: `translateY(${-(to > from ? to : to + 10)}em)` }],
        { duration: ROLL_MS + i * 60, easing: 'cubic-bezier(.2, .7, .2, 1)' },
      );
    });
  }
}

export class CashBox {
  readonly el: HTMLElement;
  private readonly reels = new Reels();
  private readonly coin = h('span', { class: 'fx-coin', aria: { hidden: 'true' } }, '$');
  private readonly plus = h('span', { class: 'fx-hud__plus', aria: { hidden: 'true' } });
  private readonly win = h('span', { class: 'fx-hud__win', aria: { hidden: 'true' } });
  private readonly sky = h('div', { class: 'fx-coins', aria: { hidden: 'true' } });
  private readonly offs: (() => void)[] = [];

  /** Cash the last time we looked, to spot any gain (tips and jackpots too). */
  private seen: number;
  /** Gained but not on the display yet. */
  private held = 0;
  /** Of that, what the next showing will announce. */
  private gathered = 0;
  private size: WinSize = 1;
  private manual = false;
  /** Running average shuffle payout, and how far payouts usually sit from it. */
  private avg = 0;
  private swing = 0;
  /** Of the gain about to be noticed, the part shuffles paid. */
  private fromShuffles = 0;

  private gatherTimer: number | null = null;
  private rollTimer: number | null = null;
  private lastShown = -Infinity;
  private lastBig = -Infinity;
  private flying = 0;

  constructor(private readonly state: GameState) {
    this.seen = state.cash;
    this.el = h('div', { class: 'fx-hud__cash', title: 'Cash' },
      this.coin,
      h('small', { class: 'fx-tagbox__tag' }, 'CASH'),
      h('span', { class: 'fx-hud__led' }, this.reels.el),
      this.plus,
      this.win,
    );
    this.el.addEventListener('animationend', (e) => {
      (e.target as HTMLElement).classList.remove('is-on', 'is-hop', 'is-slam');
    });
    document.body.appendChild(this.sky);
    this.offs.push(state.events.on('shuffleBatch', (b) => {
      if (!(b.totalGained > 0)) return;
      this.measure(b.totalGained);
      this.learn(b.totalGained);
      this.fromShuffles += b.totalGained;
      if (b.manual) this.manual = true;
    }));
    const demo = (e: Event): void => {
      const d = (e as CustomEvent<CashDemo>).detail;
      this.size = d.size;
      this.manual = true;
      this.lastBig = -Infinity;
      this.fromShuffles += d.amount;
      state.cash += d.amount;
      state.markChanged();
    };
    document.addEventListener(CASH_DEMO_EVENT, demo);
    this.offs.push(() => document.removeEventListener(CASH_DEMO_EVENT, demo));
    this.paint(false);
  }

  destroy(): void {
    for (const off of this.offs) off();
    if (this.gatherTimer !== null) window.clearTimeout(this.gatherTimer);
    if (this.rollTimer !== null) window.clearTimeout(this.rollTimer);
    this.sky.remove();
  }

  /** Called on every change: look for money in or out. */
  refresh(): void {
    const cash = this.state.cash;
    const gain = cash - this.seen;
    this.seen = cash;
    this.el.title = formatFull(cash);
    if (gain > 0 && Number.isFinite(gain)) {
      // Money that isn't from a shuffle (a jackpot, a mission, a tip jar) has
      // to be worth a good few shuffles to count as more than small change.
      const other = gain - this.fromShuffles;
      if (this.avg > 0 && other > gain * 0.01) {
        this.grow(other >= this.avg * REWARD_BIG ? 3 : other >= this.avg * REWARD_GOOD ? 2 : 1);
      }
      this.fromShuffles = 0;
      if (document.hidden || !this.el.isConnected) { this.settle(); return; }
      this.held += gain;
      this.gathered += gain;
      if (this.gatherTimer === null) {
        const wait = Math.max(0, this.lastShown + GATHER_MS - performance.now());
        if (wait > 0) this.gatherTimer = window.setTimeout(() => this.showGain(), wait);
        else this.showGain();
      }
      return;
    }
    this.fromShuffles = 0;
    // Spent some: say so now, still keeping back what hasn't landed.
    if (gain !== 0) this.paint(false);
  }

  private measure(amount: number): void {
    if (!(this.avg > 0)) return;
    const times = amount / this.avg;
    const swings = (amount - this.avg) / (this.swing || this.avg);
    const over = (t: { swings: number; times: number }): boolean => swings >= t.swings && times >= t.times;
    const size: WinSize = times >= ALWAYS_BIG || over(BIG) ? 3 : over(GOOD) ? 2 : 1;
    this.grow(size);
  }

  private grow(size: WinSize): void {
    if (size > this.size) this.size = size;
  }

  private learn(amount: number): void {
    if (!(this.avg > 0)) { this.avg = amount; this.swing = amount / 2; return; }
    // One freak payout mustn't make the next hundred look small.
    const off = Math.min(Math.abs(amount - this.avg), this.avg * 3);
    this.swing += (off - this.swing) * LEARN;
    this.avg += (amount - this.avg) * LEARN;
  }

  /** Straight to the real number, no show. */
  private settle(): void {
    if (this.gatherTimer !== null) { window.clearTimeout(this.gatherTimer); this.gatherTimer = null; }
    if (this.rollTimer !== null) { window.clearTimeout(this.rollTimer); this.rollTimer = null; }
    this.held = this.gathered = 0;
    this.size = 1;
    this.manual = false;
    this.paint(false);
  }

  private paint(roll: boolean): void {
    this.reels.show(formatShort(Math.max(0, this.state.cash - this.held)), roll);
  }

  private showGain(): void {
    this.gatherTimer = null;
    if (document.hidden) { this.settle(); return; }
    const now = performance.now();
    const amount = this.gathered, manual = this.manual;
    let size = this.size;
    if (size === 3 && now - this.lastBig < BIG_GAP_MS) size = 2;
    this.gathered = 0;
    this.size = 1;
    this.manual = false;
    this.lastShown = now;

    const label = '+$' + formatShort(amount);
    const still = reducedMotion();
    const coins = still ? 0 : this.throwCoins((manual ? COINS_MANUAL : COINS_AUTO)[size], size === 3);
    const land = coins > 0 ? COIN_MS - 60 : 0;
    if (size === 3) {
      this.lastBig = now;
      // Nothing else is announced until the gold window has lifted.
      this.lastShown = now + land + WIN_MS - GATHER_MS;
    }
    this.later(land, () => {
      if (!still) {
        replayClass(this.coin, 'is-flip');
        if (size > 1) replayClass(this.el, size === 3 ? 'is-slam' : 'is-hop');
      }
      if (size < 3) {
        this.plus.textContent = label;
        this.plus.classList.toggle('is-good', size === 2);
        replayClass(this.plus, 'is-on');
        this.land(amount, !still);
        return;
      }
      this.plus.classList.remove('is-on');
      this.win.textContent = label;
      // Long amounts shrink to fit the window.
      this.win.style.setProperty('--len', String(label.length));
      replayClass(this.win, 'is-on');
      this.later(still ? 0 : WIN_ROLL_MS, () => this.land(amount, !still));
    });
  }

  private land(amount: number, roll: boolean): void {
    this.held = this.gathered > 0 ? Math.max(0, this.held - amount) : 0;
    this.paint(roll);
  }

  private later(ms: number, fn: () => void): void {
    if (ms <= 0) { fn(); return; }
    // Steps of one showing follow each other, and showings never overlap.
    this.rollTimer = window.setTimeout(() => { this.rollTimer = null; fn(); }, ms);
  }

  /** Coins from the table to the box. Only on the Game tab, with nothing open
   *  over it. A big win's coins land all along the box's bottom edge, clear of
   *  the amount. Returns how many went. */
  private throwCoins(want: number, big: boolean): number {
    const n = Math.min(want, MAX_COINS - this.flying);
    const stage = n > 0 ? document.querySelector('.fx-stage') : null;
    if (!stage || document.querySelector(COVERED)) return 0;
    const from = stage.getBoundingClientRect(), to = this.coin.getBoundingClientRect();
    const top = Math.max(from.top, to.bottom), bottom = Math.min(from.bottom, window.innerHeight);
    if (bottom - top < 40 || to.bottom < 0) return 0;
    const z = uiZoom();
    const box = this.el.getBoundingClientRect();
    for (let i = 0; i < n; i++) {
      const x0 = (from.left + from.width * (0.3 + Math.random() * 0.4)) / z;
      const y0 = (top + (bottom - top) * (0.35 + Math.random() * 0.35)) / z;
      const x1 = (big ? box.left + box.width * (0.1 + Math.random() * 0.8) : to.left + to.width / 2) / z;
      const y1 = (big ? box.bottom : to.top + to.height / 2) / z;
      const at = (x: number, y: number, s: number): string =>
        `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s})`;
      const el = h('i', { class: 'fx-coins__coin' });
      this.sky.appendChild(el);
      this.flying++;
      // Up off the table first, then away into the box.
      const fly = el.animate([
        { transform: at(x0, y0, 0.5), opacity: 0 },
        { transform: at(x0 + (x1 - x0) * 0.06, y0 - 34, 1.15), opacity: 1, offset: 0.28, easing: 'cubic-bezier(.5, 0, .8, .6)' },
        { transform: at(x1, y1, 0.6), opacity: 1 },
      ], { duration: COIN_MS, delay: i * COIN_STAGGER_MS, easing: 'ease-out', fill: 'both' });
      const done = (): void => { el.remove(); this.flying--; };
      fly.onfinish = done;
      fly.oncancel = done;
    }
    return n;
  }
}
