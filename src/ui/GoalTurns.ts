/**
 * GoalTurns: the top bar's lamps (auto, saved, popularity…) and everyone's
 * goal, 52!, take turns in one place. The goal lies over the lamps' box and
 * takes its size from it, so a change of turn moves nothing else.
 *
 * It stays on the lamps while one of them is urgent (`busy`) and during a
 * tour, unless the tour is talking about the goal. Pressing the goal opens the
 * Road to 52! (FactorialRoad.ts).
 */
import type { GameState } from '../game/state';
import { ROAD_SQUARES, roadPosition } from '../game/factorial';
import { sharedTotal } from '../game/onlineLeaderboard';
import { h } from '../utils/dom';
import { TOUR_EVENT, type TourEventDetail } from './Tutorial';

const LAMPS_MS = 9_000;
const GOAL_MS = 7_000;

export class GoalTurns {
  readonly el: HTMLElement;
  private readonly goal: HTMLElement;
  private readonly count: HTMLElement;
  private readonly fill: HTMLElement;
  private onGoal = false;
  private since = Date.now();
  /** What a running tour wants up; null when there's no tour. */
  private tour: 'goal' | 'lamps' | null = null;

  constructor(private readonly o: { state: GameState; lamps: HTMLElement; busy: () => boolean; onOpen: () => void }) {
    this.count = h('span', { class: 'fx-ours__count' }, 'FIND EVERY DECK');
    this.fill = h('i', {});
    this.goal = h('button', { class: 'fx-ours', type: 'button', onClick: o.onOpen },
      h('b', { class: 'fx-ours__name' }, 'OUR GOAL: 52!'),
      this.count,
      h('span', { class: 'fx-ours__bar', aria: { hidden: 'true' } }, this.fill));
    this.el = h('div', { class: 'fx-hud__turns' }, o.lamps, this.goal);
    document.addEventListener(TOUR_EVENT, this.onTour);
    this.paint();
    this.show(false);
  }

  /** Once a second. */
  tick(): void {
    if (document.hidden) return;
    this.paint();
    if (this.tour) { this.show(this.tour === 'goal'); return; }
    if (this.o.busy()) { this.show(false); return; }
    // Not from under a pointer or the keyboard.
    if (this.onGoal && this.goal.matches(':hover, :focus-visible')) return;
    if (Date.now() - this.since >= (this.onGoal ? GOAL_MS : LAMPS_MS)) this.show(!this.onGoal);
  }

  destroy(): void { document.removeEventListener(TOUR_EVENT, this.onTour); }

  private readonly onTour = (e: Event): void => {
    const d = (e as CustomEvent<TourEventDetail>).detail ?? {};
    if (d.end) { this.tour = null; this.since = Date.now(); return; }
    // (Only while a tour runs: some send the player to a tab after they end.)
    if (!d.start && !this.tour) return;
    this.tour = d.goal ? 'goal' : 'lamps';
    this.show(this.tour === 'goal');
  };

  private show(goal: boolean): void {
    if (goal !== this.onGoal) this.since = Date.now();
    this.onGoal = goal;
    this.el.classList.toggle('is-goal', goal);
  }

  private paint(): void {
    const total = sharedTotal(this.o.state);
    const text = total === null ? 'FIND EVERY DECK' : `${total.toLocaleString('en-US')} FOUND`;
    if (this.count.textContent === text) return;
    this.count.textContent = text;
    const width = `${(total === null ? 0 : roadPosition(total) / ROAD_SQUARES * 100).toFixed(2)}%`;
    if (this.fill.style.width !== width) this.fill.style.width = width;
    this.goal.title = 'Everyone\'s goal: find all 52! deck orders, together. Click to see how far we are.';
    this.goal.setAttribute('aria-label', `Our goal: 52!. ${total === null ? '' : `${total.toLocaleString('en-US')} decks found together. `}See the Road to 52!`);
  }
}
