/**
 * HudStrip: the strip along the foot of the top bar.
 *
 * It rests on everyone's goal, 52!. That box is itself the progress bar, drawn
 * to scale: 52! is so big that it is empty, but for the hairline where we are.
 * The share found is written across it with every zero, which is what shows how
 * far there is to go. Pressing it opens the Road to 52! (FactorialRoad.ts).
 * Phones have no room for the count and the share together: they take turns.
 *
 * What's going on comes over it, in the same box, so nothing else ever moves:
 *   stays up     a failed save, else a running challenge, else Rush Hour
 *   takes turns  a House Rule, double cash and timed boosts, with the goal
 * A tour holds the goal still, and nothing covers it while the tour is on it.
 */
import type { GameState } from '../game/state';
import { percentFound } from '../game/factorial';
import { sharedTotal } from '../game/onlineLeaderboard';
import { h, setText } from '../utils/dom';
import { blinker } from './flicker';
import { TOUR_EVENT, type TourEventDetail } from './Tutorial';

const GOAL_MS = 10_000;
const TURN_MS = 6_000;

export interface StripNote {
  tone: 'error' | 'trial' | 'rush' | 'gold' | 'rule';
  name: string;
  text: string;
  /** Right-hand tag: the time left. */
  end?: string;
  /** How full the bar is, 0-1. */
  pct?: number;
  tip?: string;
}
export interface StripNotes { stay: StripNote | null; turns: StripNote[] }

export class HudStrip {
  readonly el: HTMLElement;
  private readonly goal: HTMLElement;
  private readonly count: HTMLElement;
  private readonly share: HTMLElement;
  private readonly note: HTMLElement;
  private readonly noteName = h('b', { class: 'fx-note__name' }, '');
  private readonly noteText = h('span', { class: 'fx-note__text' }, '');
  private readonly noteEnd = h('em', { class: 'fx-note__end' }, '');
  private readonly blink: (on: boolean) => void;
  /** 0 = the goal, n = the nth of the notes taking turns. */
  private turn = 0;
  private since = Date.now();
  /** A running tour holds the goal still; 'goal' = and it's talking about it. */
  private tour: 'goal' | 'other' | null = null;

  constructor(private readonly o: { state: GameState; notes: () => StripNotes; onOpen: () => void }) {
    this.count = h('span', { class: 'fx-ours__count' }, 'FIND EVERY DECK');
    this.share = h('span', { class: 'fx-ours__share', aria: { hidden: 'true' } });
    this.goal = h('button', { class: 'fx-ours', type: 'button', onClick: o.onOpen },
      h('b', { class: 'fx-ours__name' }, 'OUR GOAL: 52!'),
      this.share,
      this.count);
    this.note = h('div', { class: 'fx-note' }, this.noteName, this.noteText, this.noteEnd);
    this.el = h('div', { class: 'fx-hud__strip' }, this.goal, this.note);
    this.blink = blinker(this.note, 400);
    document.addEventListener(TOUR_EVENT, this.onTour);
    this.tick();
  }

  /** Once a second. */
  tick(): void {
    if (document.hidden) return;
    this.paintGoal();
    const age = Date.now() - this.since;
    // Not from under a pointer or the keyboard.
    if (!this.tour && age >= (this.turn ? TURN_MS : GOAL_MS) && (this.turn || !this.goal.matches(':hover, :focus-visible'))) {
      this.turn = (this.turn + 1) % (this.o.notes().turns.length + 1);
      this.since = Date.now();
    }
    this.el.classList.toggle('is-share', !this.tour && !this.turn && Date.now() - this.since >= GOAL_MS / 2);
    this.refresh();
  }

  /** The numbers of what's showing may have changed. */
  refresh(): void {
    const { stay, turns } = this.o.notes();
    if (this.turn > turns.length) { this.turn = 0; this.since = Date.now(); }
    const n = this.tour === 'goal' ? null : stay ?? (this.turn ? turns[this.turn - 1]! : null);
    this.el.classList.toggle('is-note', !!n);
    this.goal.tabIndex = n ? -1 : 0;
    this.blink(!!n && n === stay);
    if (!n) return;
    if (this.note.dataset.tone !== n.tone) this.note.dataset.tone = n.tone;
    setText(this.noteName, n.name);
    setText(this.noteText, n.text);
    setText(this.noteEnd, n.end ?? '');
    const p = `${Math.round(Math.max(0, Math.min(1, n.pct ?? 0)) * 200) / 2}%`;
    if (this.note.style.getPropertyValue('--p') !== p) this.note.style.setProperty('--p', p);
    const tip = n.tip ?? '';
    if (this.note.title !== tip) this.note.title = tip;
  }

  destroy(): void {
    this.blink(false);
    document.removeEventListener(TOUR_EVENT, this.onTour);
  }

  private readonly onTour = (e: Event): void => {
    const d = (e as CustomEvent<TourEventDetail>).detail ?? {};
    // (Only while a tour runs: some send the player to a tab after they end.)
    if (!d.end && !d.start && !this.tour) return;
    this.tour = d.end ? null : d.goal ? 'goal' : 'other';
    this.turn = 0;
    this.since = Date.now();
    this.el.classList.remove('is-share');
    this.refresh();
  };

  /** Rarely changes: three figures of a number that big hardly move. */
  private paintShare(pct: string): void {
    if (this.share.dataset.pct === pct) return;
    this.share.dataset.pct = pct;
    const zeros = /^[0.]*/.exec(pct)![0];
    // As big as fits on one line (top-box.css).
    this.share.style.setProperty('--n', String(pct.length + 1));
    this.share.replaceChildren(h('span', {}, zeros, h('b', {}, pct && `${pct.slice(zeros.length)}%`)));
  }

  private paintGoal(): void {
    const total = sharedTotal(this.o.state);
    const text = total === null ? 'FIND EVERY DECK' : `${total.toLocaleString('en-US')} FOUND`;
    if (this.count.textContent === text && this.goal.title) return;
    setText(this.count, text);
    this.paintShare(total === null ? '' : percentFound(total));
    this.el.classList.toggle('has-share', total !== null);
    this.goal.title = 'Everyone\'s goal: find all 52! deck orders, together. This bar is to scale. Click to see more.';
    this.goal.setAttribute('aria-label', `Our goal: 52!. ${total === null ? '' : `${total.toLocaleString('en-US')} decks found together. `}See the Road to 52!`);
  }
}
