/**
 * Reels — a number whose digits roll to their new value like a fruit machine.
 *
 *   cash window            digits always roll upwards, later ones settle last
 *   nearest (last shuffle, every digit takes the short way round, quickly:
 *   a table's value)       these change on every shuffle, so long spins would
 *                          never be readable.
 *
 * The number starts at the left of a slot wide enough for the longest amount
 * (width in ch, set in CSS), so nothing moves when it gets longer or shorter.
 *
 * Rolls are added on top of each other, so a new value mid-roll carries on
 * from where the digits are instead of jumping.
 */
import { h } from '../utils/dom';

const ROLL_MS = 420;
const NEAREST_MS = 260;
/** Changes closer together than this don't roll on phones. */
const QUICK_MS = 400;
const phone = window.matchMedia('(max-width: 600px)');
const EASE = 'cubic-bezier(.2, .7, .2, 1)';
/** Every digit is a strip of 0-9 four times over, so rolls that overlap (fast
 *  shuffling) still have digits to show. It rests on the last set when it only
 *  rolls upwards, and in the middle when it goes both ways. */
const STRIP = '0123456789'.repeat(4).split('').join('\n');

export const reducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const isDigit = (c: string): boolean => c >= '0' && c <= '9';

export class Reels {
  readonly el: HTMLElement;
  private text = '';
  private shownAt = -Infinity;
  private cells: { ch: string; el: HTMLElement; strip: HTMLElement | null }[] = [];
  private readonly rest: number;

  constructor(cls: string, private readonly nearest = false) {
    this.el = h('b', { class: 'fx-reels ' + cls, role: 'img' });
    this.rest = nearest ? 20 : 30;
  }

  show(text: string, roll: boolean): void {
    if (text === this.text) return;
    // Phones, SHUFFLE pressed over and over: a roll would be cut off by the
    // next one anyway, and a dozen digits rolling non-stop is what they can
    // least spare. (The CASH total still rolls.)
    const now = performance.now();
    if (this.nearest && phone.matches && now - this.shownAt < QUICK_MS) roll = false;
    this.shownAt = now;
    this.text = text;
    this.el.setAttribute('aria-label', text.includes('$') ? text : '$' + text);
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
      cell.strip.style.transform = `translateY(${-(this.rest + to)}em)`;
      if (!roll) this.stop(cell.strip);
      else if (this.nearest) this.turn(cell.strip, 0, ((to - from + 15) % 10) - 5);
      else this.turn(cell.strip, i, to > from ? to - from : to - from + 10);
    });
  }

  /** One full turn of every digit, landing back where it is. */
  spin(): void {
    this.cells.forEach((c, i) => { if (c.strip) this.turn(c.strip, i, 10); });
  }

  /** Rolls under way. (Asking the browser with getAnimations() makes it work
   *  out the page's styles on the spot, once per digit.) */
  private readonly rolls = new WeakMap<HTMLElement, Set<Animation>>();
  private stop(strip: HTMLElement): void {
    const rolls = this.rolls.get(strip);
    rolls?.forEach((a) => a.cancel());
    rolls?.clear();
  }

  /** Roll into place from `by` digits back. */
  private turn(strip: HTMLElement, i: number, by: number): void {
    if (!by) return;
    const roll = strip.animate(
      [{ transform: `translateY(${by}em)` }, { transform: 'translateY(0)' }],
      // On the cash, later digits take a little longer to settle.
      { duration: this.nearest ? NEAREST_MS : ROLL_MS + i * 60, easing: EASE, composite: 'add' },
    );
    const rolls = this.rolls.get(strip) ?? new Set();
    this.rolls.set(strip, rolls.add(roll));
    roll.onfinish = () => rolls.delete(roll);
  }
}
