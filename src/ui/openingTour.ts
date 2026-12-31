/**
 * The opening tour, put together: the steps in Tutorial.ts, then the
 * leaderboard (pick a name, see the Road to 52!), then the send-off.
 * The leaderboard steps also end the "Everyone's goal" introduction, for
 * players from before the tour had them.
 */
import { hasDefaultName, sanitizeName } from '../game/profile';
import type { GameState } from '../game/state';
import { TOUR_EVENT, TUTORIAL_END, TUTORIAL_STEPS, Tutorial, type TourEventDetail, type TutorialStep } from './Tutorial';

export function leaderboardSteps(state: GameState): TutorialStep[] {
  const { profile } = state;
  return [{
    id: 'board',
    target: '.leaderboard-view :is(.fx-podium, .fx-shelf[data-shelf="board"] .fx-shop__empty)',
    placement: 'top',
    view: 'leaderboard',
    board: 'ranks',
    settleMs: 500,
    padding: 8,
    title: 'What\'s Your Name?',
    body: 'Every player is on this leaderboard. Pick the name they\'ll see, or press Next to keep the one you have.',
    field: {
      label: 'Your name',
      maxLength: 20,
      value: () => (hasDefaultName(profile) ? '' : profile.displayName),
      placeholder: profile.displayName,
      save: (text) => {
        const name = text.trim() && sanitizeName(text).trim();
        if (!name || name === profile.displayName) return;
        profile.displayName = name;
        state.markChanged();
      },
    },
  }, {
    id: 'road',
    target: '.fx-road',
    placement: 'top',
    view: 'leaderboard',
    board: 'road',
    settleMs: 300,
    padding: 6,
    title: 'Our Leaderboard',
    body: 'And this is all of us as one team. The bar is to scale: that\'s how big 52! is. Every shuffle helps.',
  }];
}

/** `again`: replayed from the ? button. */
export function startOpeningTour(state: GameState, again = false): void {
  // (The leaderboard is shut during a bonus run, where only a replay can start.)
  const steps = [...TUTORIAL_STEPS, ...(state.bonusRun ? [] : leaderboardSteps(state)), TUTORIAL_END];
  const tour = new Tutorial(steps, undefined, () => {
    // Skipped on the leaderboard: back to the casino.
    if (state.currentView !== 'game') document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
  });
  if (again) tour.forceStart(); else tour.start();
}
