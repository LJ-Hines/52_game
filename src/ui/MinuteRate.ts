/**
 * MinuteRate — how much of something really comes in a minute, for the top
 * bar's SHUFFLES/MIN and CASH/MIN.
 *
 * A fading sum over about the last minute, so buying something better, a chain
 * or Rush Hour shows within seconds and one lucky hand soon wears off.
 */
const FADE_MS = 60_000;
/** Too early to tell before this much play. */
const WARM_MS = 5_000;
/** Nothing heard for this long: the game was asleep, and that isn't held against it. */
const ASLEEP_MS = 5_000;

export class MinuteRate {
  private sum = 0;
  private start = 0;
  private at = 0;

  add(amount: number, now = performance.now()): void {
    this.move(now);
    if (!this.start) this.start = now;
    this.sum += amount;
  }

  /** Call at least every few seconds. Null until there's enough to go by. */
  perMinute(now = performance.now()): number | null {
    this.move(now);
    const ms = now - this.start;
    if (!this.start || ms < WARM_MS) return null;
    return (this.sum * 60_000) / (FADE_MS * (1 - Math.exp(-ms / FADE_MS)));
  }

  reset(): void {
    this.sum = this.start = 0;
  }

  private move(now: number): void {
    const gone = now - this.at;
    this.at = now;
    if (gone > ASLEEP_MS) { if (this.start) this.start += gone; } else this.sum *= Math.exp(-gone / FADE_MS);
  }
}
