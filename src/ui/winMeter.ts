/**
 * WinMeter: how big is this payout, next to the ones before it?
 *
 * Good and big are measured against recent payouts, so they grow with the
 * player, and against how much payouts usually vary. With many decks the ups
 * and downs even out and nothing ever pays 3x the average, so a plain "times
 * the average" rule would never see a big win again.
 *
 * Every win nudges the average up, so the same payout again could just miss.
 * To keep it fair, a payout that matches a big win from the last MATCH_MS is
 * big too, as long as it still beats the average.
 *
 * The CASH box keeps one for the whole casino, the floor one for each table.
 */

/** 1 everyday · 2 good · 3 big. */
export type WinSize = 1 | 2 | 3;

/** How many times the usual swing above average, and at least this × average. */
const GOOD = { swings: 2, times: 1.1 };
const BIG = { swings: 3.3, times: 1.2 };
/** This many times the average is big whatever the swing. */
const ALWAYS_BIG = 3.5;
/** For this long, a payout matching a big win counts as one as well... */
const MATCH_MS = 20_000;
/** ...give or take rounding ($1.23M is $1.23M), and while it still pays at
 *  least this many times the average (income may have jumped since). */
const MATCH_SHARE = 0.99;
const MATCH_TIMES = GOOD.times;
/** How fast the average and the swing follow new payouts. */
const LEARN = 0.05;

export class WinMeter {
  /** Running average payout, and how far payouts usually sit from it. */
  avg = 0;
  private swing = 0;
  /** Payouts that beat the bar themselves, and until when they set a match.
   *  Matches aren't added, so a run of them can't hold the bar down for good. */
  private recentBig: { amount: number; until: number }[] = [];

  /** Size up a payout against the ones before it, then count it in. */
  add(amount: number, now = performance.now()): WinSize {
    const size = this.sizeOf(amount, now);
    this.learn(amount);
    return size;
  }

  private sizeOf(amount: number, now: number): WinSize {
    if (!(this.avg > 0)) return 1;
    const times = amount / this.avg;
    const swings = (amount - this.avg) / (this.swing || this.avg);
    const over = (t: { swings: number; times: number }): boolean => swings >= t.swings && times >= t.times;
    this.recentBig = this.recentBig.filter((w) => w.until > now);
    if (times >= ALWAYS_BIG || over(BIG)) {
      this.recentBig.push({ amount, until: now + MATCH_MS });
      return 3;
    }
    if (times >= MATCH_TIMES && this.recentBig.some((w) => amount >= w.amount * MATCH_SHARE)) return 3;
    return over(GOOD) ? 2 : 1;
  }

  private learn(amount: number): void {
    if (!(this.avg > 0)) { this.avg = amount; this.swing = amount / 2; return; }
    // One freak payout mustn't make the next hundred look small.
    const off = Math.min(Math.abs(amount - this.avg), this.avg * 3);
    this.swing += (off - this.swing) * LEARN;
    this.avg += (amount - this.avg) * LEARN;
  }
}
