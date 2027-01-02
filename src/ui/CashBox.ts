/**
 * CashBox — the CASH window in the top bar, and LAST SHUFFLE beside it, in one frame.
 *
 * The total always follows the real number at once: every gain rolls the
 * digits up, every purchase drops them. The extras are decoration on top and
 * never hold the number back:
 *
 *   good win   now and then, the box hops and its coin flips
 *   big win    the window turns gold for a moment: BIG WIN and the amount;
 *              it lifts on the spinning total
 *
 * (Coins used to fly in from the table. They were taken out because they made
 * phones stutter.)
 *
 * What counts as good or big is worked out in winMeter.ts. About 1 shuffle in
 * 100 is big (1 in 30 with only a few decks).
 *
 * LAST SHUFFLE flashes in the colour of the hand type that earned the most
 * in that shuffle, and keeps the colour until the next one. Its digits turn
 * the short way round to the new amount (Reels.ts), in a fixed spot on the right.
 *
 * Nothing here changes the size of the top bar, and all motion is
 * transform / opacity.
 */
import type { HandType } from '../core/types';
import type { GameState } from '../game/state';
import { h } from '../utils/dom';
import { formatFull, formatMoney, formatShort } from '../utils/format';
import { fullFloor } from './fullFloor';
import { handColor } from './handColors';
import { Reels, reducedMotion } from './Reels';
import { replayClass } from './replayClass';
import { hudIcon } from './art/hudArt';
import { boxTag } from './tagBox';
import { WinMeter, type WinSize } from './winMeter';

/** Back Room: pay out a win of a chosen size (detail: CashDemo). */
export const CASH_DEMO_EVENT = 'fx:cash-demo';
export interface CashDemo { amount: number; size: WinSize }

/** Rewards that aren't shuffles, in average shuffles. */
const REWARD_GOOD = 3;
const REWARD_BIG = 25;
/** At most one gold window, and one hop, this often. The gold one lasts 1.8 s
 *  (cash-box.css), so the next can follow as soon as it has closed. */
const BIG_GAP_MS = 2000;
const HOP_GAP_MS = 4000;

/** Fast shuffling recolours the box every time but flashes it no quicker. */
const FLASH_GAP_MS = 600;

export class CashBox {
  readonly el: HTMLElement;
  private readonly reels = new Reels('fx-cash');
  private readonly coin = h('span', { class: 'fx-coin', aria: { hidden: 'true' } }, hudIcon('coin'));
  private readonly winAmount = h('b', {});
  private readonly win = h('span', { class: 'fx-hud__win', aria: { hidden: 'true' } },
    this.winAmount, h('small', {}, 'BIG WIN'));
  private readonly lastReels = new Reels('fx-last', true);
  private readonly last: HTMLElement;
  private readonly cash: HTMLElement;
  private lastFlash = -Infinity;
  private readonly offs: (() => void)[] = [];

  /** Cash the last time we looked, to spot any gain (tips and jackpots too). */
  private seen: number;
  /** The best win since the last look. */
  private size: WinSize = 1;
  /** What shuffles usually pay. */
  private readonly meter = new WinMeter();
  /** Of the gain about to be noticed, the part shuffles paid. */
  private fromShuffles = 0;
  /** ... and the part that's a bet paying back less than it cost: no party. */
  private fromLosses = 0;

  private lastBig = -Infinity;
  private lastHop = -Infinity;

  constructor(private readonly state: GameState) {
    this.seen = state.cash;
    this.cash = h('div', { class: 'fx-hud__cash', title: 'Cash' },
      this.coin,
      boxTag('CASH'),
      h('span', { class: 'fx-hud__led' }, h('i', { aria: { hidden: 'true' } }, '$'), this.reels.el),
      this.win,
    );
    this.el = h('div', { class: 'fx-hud__money' },
      this.cash,
      (this.last = h('div', { class: 'fx-hud__last', title: 'What the last shuffle paid, all tables together' },
        boxTag('LAST SHUFFLE'), this.lastReels.el)),
    );
    // Classes come off as each animation ends, so the next one always plays
    // (replayClass can't restart one that is still on the element).
    this.el.addEventListener('animationend', (e) => {
      (e.target as HTMLElement).classList.remove('is-hop', 'is-slam', 'is-flip', 'is-flash');
      if (e.target !== this.win) return;
      this.win.classList.remove('is-on');
      if (!reducedMotion()) this.reels.spin();
    });
    this.offs.push(state.events.on('shuffleBatch', (b) => {
      if (b.totalGained > 0 || b.lineCount > 0) this.showLast(b.totalGained, b.topHand);
      if (!(b.totalGained > 0)) return;
      this.grow(this.meter.add(b.totalGained));
      this.fromShuffles += b.totalGained;
    }));
    this.offs.push(state.events.on('wagerPaid', (w) => {
      if (w.paid < w.stake) this.fromLosses += w.paid;
    }));
    const demo = (e: Event): void => {
      const d = (e as CustomEvent<CashDemo>).detail;
      this.size = d.size;
      this.lastBig = this.lastHop = -Infinity;
      this.fromShuffles += d.amount;
      this.showLast(d.amount, 'Full House');
      state.cash += d.amount;
      state.markChanged();
    };
    document.addEventListener(CASH_DEMO_EVENT, demo);
    this.offs.push(() => document.removeEventListener(CASH_DEMO_EVENT, demo));
    this.reels.show(formatShort(state.cash), false);
    this.lastReels.show('+$0', false);
  }

  destroy(): void {
    for (const off of this.offs) off();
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
    const other = gain - this.fromShuffles - this.fromLosses;
    const avg = this.meter.avg;
    if (up && avg > 0 && other > gain * 0.01) {
      this.grow(other >= avg * REWARD_BIG ? 3 : other >= avg * REWARD_GOOD ? 2 : 1);
    }
    const size = this.size;
    this.size = 1;
    this.fromShuffles = 0;
    this.fromLosses = 0;
    const show = up && !document.hidden && !fullFloor() && this.el.isConnected;
    this.reels.show(formatShort(cash), show && !reducedMotion());
    if (show && size > 1) this.celebrate(gain, size);
  }

  private grow(size: WinSize): void {
    if (size > this.size) this.size = size;
  }

  private showLast(amount: number, topHand: HandType | null): void {
    this.lastReels.show('+' + formatMoney(amount), !document.hidden && !reducedMotion());
    this.last.style.setProperty('--hand', topHand ? handColor(topHand) : '');
    if (!(amount > 0) || document.hidden) return;
    const now = performance.now();
    if (now - this.lastFlash < FLASH_GAP_MS) return;
    this.lastFlash = now;
    replayClass(this.last, 'is-flash');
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
    if (reducedMotion() || (!big && now - this.lastHop < HOP_GAP_MS)) return;
    this.lastHop = now;
    replayClass(this.cash, big ? 'is-slam' : 'is-hop');
    if (!big) replayClass(this.coin, 'is-flip');
  }
}
