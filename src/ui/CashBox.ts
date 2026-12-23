/**
 * CashBox — the CASH window in the top bar, and the LAST SHUFFLE box under it.
 *
 * The total always follows the real number at once: every gain rolls the
 * digits up, every purchase drops them. The extras are decoration on top and
 * never hold the number back:
 *
 *   good win   now and then, coins fly in from the table and the box hops
 *   big win    a shower of coins, and the window turns gold for a moment:
 *              BIG WIN and the amount; it lifts on the spinning total
 *
 * Good and big are measured against recent shuffles, so they grow with the
 * player, and against how much payouts usually vary. With many tables the ups
 * and downs even out and nothing ever pays 3x the average, so a plain "times
 * the average" rule would never see a big win again. As tuned, about 1
 * shuffle in 100 is big (1 in 30 with only a few decks).
 *
 * LAST SHUFFLE flashes in the colour of that shuffle's best hand, and keeps
 * the colour until the next one.
 *
 * Nothing here changes the size of the top bar, and all motion is
 * transform / opacity (plus one short text-colour blink).
 */
import type { HandType } from '../core/types';
import type { GameState } from '../game/state';
import { h } from '../utils/dom';
import { formatFull, formatMoney, formatShort } from '../utils/format';
import { handColor } from './handColors';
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
/** Kept special: at most one gold window, and one flight of coins, this often. */
const BIG_GAP_MS = 5000;
const COINS_GAP_MS = 4000;
const COIN_MS = 520;
const COIN_STAGGER_MS = 45;
const COINS = { good: 6, big: 14 };
const MAX_COINS = 24;
/** Pop-ups and tours: no coins across them. */
const COVERED = '.fx-modal, .modal-backdrop, .tut-overlay, .rf-cel, .ms-party, .ms-pool, .fx-pop';

/** Fast shuffling recolours the box every time but flashes it no quicker. */
const FLASH_GAP_MS = 400;
/** Lowest to highest. */
const HANDS: HandType[] = ['One Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush',
  'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush'];

const ROLL_MS = 420;
/** Every digit is a strip of 0-9 four times over, resting on the last set, so
 *  rolls that overlap (fast shuffling) still have digits to show. */
const STRIP = '0123456789'.repeat(4).split('').join('\n');
const REST = 30;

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
      cell.strip.style.transform = `translateY(${-(REST + to)}em)`;
      if (roll) this.turn(cell.strip, i, to > from ? to - from : to - from + 10);
      else cell.strip.getAnimations?.().forEach((a) => a.cancel());
    });
  }

  /** One full turn of every digit, landing back where it is. */
  spin(): void {
    this.cells.forEach((c, i) => { if (c.strip) this.turn(c.strip, i, 10); });
  }

  /** Roll upwards into place from `by` digits back. Added on top of any roll
   *  still going, so a new gain mid-roll carries on smoothly. */
  private turn(strip: HTMLElement, i: number, by: number): void {
    strip.animate(
      [{ transform: `translateY(${by}em)` }, { transform: 'translateY(0)' }],
      // Later digits take a little longer to settle.
      { duration: ROLL_MS + i * 60, easing: 'cubic-bezier(.2, .7, .2, 1)', composite: 'add' },
    );
  }
}

export class CashBox {
  readonly el: HTMLElement;
  private readonly reels = new Reels();
  private readonly coin = h('span', { class: 'fx-coin', aria: { hidden: 'true' } }, '$');
  private readonly winAmount = h('b', {});
  private readonly win = h('span', { class: 'fx-hud__win', aria: { hidden: 'true' } },
    this.winAmount, h('small', {}, 'BIG WIN'));
  private readonly lastEl = h('b', {}, '+$0');
  private readonly last: HTMLElement;
  private readonly cash: HTMLElement;
  private lastFlash = -Infinity;
  private readonly sky = h('div', { class: 'fx-coins', aria: { hidden: 'true' } });
  private readonly offs: (() => void)[] = [];

  /** Cash the last time we looked, to spot any gain (tips and jackpots too). */
  private seen: number;
  /** The best win since the last look. */
  private size: WinSize = 1;
  /** Running average shuffle payout, and how far payouts usually sit from it. */
  private avg = 0;
  private swing = 0;
  /** Of the gain about to be noticed, the part shuffles paid. */
  private fromShuffles = 0;

  private lastBig = -Infinity;
  private lastCoins = -Infinity;
  private flying = 0;

  constructor(private readonly state: GameState) {
    this.seen = state.cash;
    this.cash = h('div', { class: 'fx-hud__cash', title: 'Cash' },
      this.coin,
      h('small', { class: 'fx-tagbox__tag' }, 'CASH'),
      h('span', { class: 'fx-hud__led' }, this.reels.el),
      this.win,
    );
    this.el = h('div', { class: 'fx-hud__money' },
      this.cash,
      (this.last = h('div', { class: 'fx-hud__last', title: 'What the last shuffle paid, all tables together' },
        h('small', { class: 'fx-tagbox__tag' }, 'LAST SHUFFLE'), this.lastEl)),
    );
    // Classes come off as each animation ends, so the next one always plays
    // (replayClass can't restart one that is still on the element).
    this.el.addEventListener('animationend', (e) => {
      (e.target as HTMLElement).classList.remove('is-hop', 'is-slam', 'is-flip', 'is-tick', 'is-flash');
      if (e.target !== this.win) return;
      this.win.classList.remove('is-on');
      if (!reducedMotion()) this.reels.spin();
    });
    document.body.appendChild(this.sky);
    this.offs.push(state.events.on('shuffleBatch', (b) => {
      if (b.totalGained > 0 || b.lineCount > 0) this.showLast(b.totalGained);
      if (!(b.totalGained > 0)) return;
      this.measure(b.totalGained);
      this.learn(b.totalGained);
      this.fromShuffles += b.totalGained;
    }));
    const demo = (e: Event): void => {
      const d = (e as CustomEvent<CashDemo>).detail;
      this.size = d.size;
      this.lastBig = this.lastCoins = -Infinity;
      this.fromShuffles += d.amount;
      this.showLast(d.amount);
      state.cash += d.amount;
      state.markChanged();
    };
    document.addEventListener(CASH_DEMO_EVENT, demo);
    this.offs.push(() => document.removeEventListener(CASH_DEMO_EVENT, demo));
    this.reels.show(formatShort(state.cash), false);
  }

  destroy(): void {
    for (const off of this.offs) off();
    this.sky.remove();
  }

  /** Called on every change: look for money in or out. */
  refresh(): void {
    const cash = this.state.cash;
    const gain = cash - this.seen;
    this.seen = cash;
    this.cash.title = formatFull(cash);
    const up = gain > 0 && Number.isFinite(gain);
    // Money that isn't from a shuffle (a jackpot, a mission, a tip jar) has
    // to be worth a good few shuffles to count as more than small change.
    const other = gain - this.fromShuffles;
    if (up && this.avg > 0 && other > gain * 0.01) {
      this.grow(other >= this.avg * REWARD_BIG ? 3 : other >= this.avg * REWARD_GOOD ? 2 : 1);
    }
    const size = this.size;
    this.size = 1;
    this.fromShuffles = 0;
    const show = up && !document.hidden && this.el.isConnected;
    this.reels.show(formatShort(cash), show && !reducedMotion());
    if (show && size > 1) this.celebrate(gain, size);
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

  private showLast(amount: number): void {
    const text = '+' + formatMoney(amount);
    if (this.lastEl.textContent !== text) {
      this.lastEl.textContent = text;
      this.last.style.setProperty('--len', String(text.length));
    }
    const best = this.bestHand();
    this.last.style.setProperty('--hand', best ? handColor(best) : '');
    if (!(amount > 0) || document.hidden) return;
    replayClass(this.lastEl, 'is-tick');
    const now = performance.now();
    if (now - this.lastFlash < FLASH_GAP_MS) return;
    this.lastFlash = now;
    replayClass(this.last, 'is-flash');
  }

  /** The highest hand on any table that took part in the last shuffle. */
  private bestHand(): HandType | null {
    const { tables } = this.state;
    const at = Math.max(...tables.map((t) => t.lastShuffleAt));
    let best = -1;
    if (at > 0) for (const t of tables) {
      if (t.lastShuffleAt === at && t.lastBestHand) best = Math.max(best, HANDS.indexOf(t.lastBestHand));
    }
    return HANDS[best] ?? null;
  }

  private celebrate(amount: number, size: WinSize): void {
    const now = performance.now();
    const big = size === 3 && now - this.lastBig >= BIG_GAP_MS;
    if (big) {
      this.lastBig = now;
      const text = '+' + formatMoney(amount);
      this.winAmount.textContent = text;
      // Long amounts shrink to fit the window.
      this.win.style.setProperty('--len', String(text.length));
      replayClass(this.win, 'is-on');
    }
    if (reducedMotion() || (!big && now - this.lastCoins < COINS_GAP_MS)) return;
    this.lastCoins = now;
    replayClass(this.cash, big ? 'is-slam' : 'is-hop');
    if (!big) replayClass(this.coin, 'is-flip');
    this.throwCoins(big);
  }

  /** Coins from the table to the box. Only on the Game tab, with nothing open
   *  over it. A big win's coins land all along the box's bottom edge, clear of
   *  the amount. */
  private throwCoins(big: boolean): void {
    const n = Math.min(big ? COINS.big : COINS.good, MAX_COINS - this.flying);
    const stage = n > 0 ? document.querySelector('.fx-stage') : null;
    if (!stage || document.querySelector(COVERED)) return;
    const from = stage.getBoundingClientRect(), to = this.coin.getBoundingClientRect();
    const top = Math.max(from.top, to.bottom), bottom = Math.min(from.bottom, window.innerHeight);
    if (bottom - top < 40 || to.bottom < 0) return;
    const z = uiZoom();
    const box = this.cash.getBoundingClientRect();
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
  }
}
