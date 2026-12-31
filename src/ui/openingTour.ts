/**
 * The opening tour: the Casino Manager walks in, says hello and shows the new
 * owner round, opening each tab as they get to it.
 *
 * Everyone's goal first, then one shuffle, then every tab that's open from the
 * start, ending on the leaderboard (pick a name, see the Road to 52!). Keep it
 * short: a sentence or two a step, and nothing named that is still locked.
 * They come back to apply for the job at 10 tables (HireModal.ts).
 *
 * The leaderboard steps also end the "Everyone's goal" introduction, for
 * players from before the tour had them.
 */
import { hasDefaultName, sanitizeName } from '../game/profile';
import type { GameState } from '../game/state';
import { TOUR_EVENT, Tutorial, type TourEventDetail, type TutorialStep } from './Tutorial';

/** The player has met the Casino Manager in this browser (HireModal.ts greets them by it). */
const HOST_MET_KEY = '52game:met-casino-manager';
export function metCasinoManager(): boolean {
  try { return localStorage.getItem(HOST_MET_KEY) === '1'; } catch { return false; }
}

const WELCOME: TutorialStep[] = [
  {
    id: 'hello',
    target: '.casino-floor__host',
    placement: 'top',
    scene: 'floor',
    action: 'host',
    settleMs: 600,
    padding: 4,
    title: 'Welcome, Boss!',
    body: 'So you\'re the new owner! I\'m the Casino Manager. Let me show you around before I go.',
  },
  {
    id: 'together',
    target: '.fx-hud__turns',
    placement: 'bottom',
    scene: 'floor',
    action: 'fit',
    goal: true,
    settleMs: 400,
    padding: 6,
    title: 'One Goal, Every Player',
    body: 'A deck has 52! possible orders: an 8 with 67 digits after it. All players are finding them together, and this is how far we are.',
  },
  {
    id: 'shuffle',
    target: '.fx-shuffle',
    placement: 'top',
    scene: 'table',
    action: 'shuffle',
    settleMs: 900,
    padding: 8,
    title: 'Shuffle!',
    body: 'This is your first table. I pressed SHUFFLE for you: every deck you own is dealt and pays out. SPACE works too.',
    phone: { body: 'This is your first table. I pressed SHUFFLE for you: every deck you own is dealt and pays out.' },
  },
  {
    id: 'scoring',
    target: '.fx-ln',
    placement: 'bottom',
    scene: 'table',
    padding: 6,
    title: 'Hands Pay Cash',
    body: 'The outlined cards are this deck\'s best poker hand. The rarer the hand, the more it pays.',
    phone: { body: 'These cards are this deck\'s best poker hand. The rarer the hand, the more it pays.' },
  },
  {
    id: 'quick-shop',
    target: '.fx-qs',
    placement: 'right',
    scene: 'floor',
    action: 'fit',
    settleMs: 900,
    padding: 4,
    title: 'Quick Shop',
    body: 'Spend your cash here. More decks mean more hands. Point at an item to read what it does.',
    phone: { body: 'Spend your cash here. More decks mean more hands. Hold a finger on an item to read what it does.' },
  },
  {
    id: 'goal',
    target: '.fx-goal',
    placement: 'top',
    scene: 'floor',
    settleMs: 900,
    padding: 9,
    title: 'Your Next Step',
    body: 'Not sure what to do? This always tells you. Press it to see every step.',
  },
];

/** One step a tab, each opened as it's talked about. */
const TABS_ROUND: TutorialStep[] = [
  {
    id: 'tab-shop',
    view: 'shop',
    target: '.fx-shop .fx-shelf',
    title: 'The Shop',
    body: 'Everything for sale is in here. A ? is something still locked, and it says how to open it.',
  },
  {
    id: 'tab-achievements',
    view: 'achievements',
    target: '.view--achievements .fx-shelf',
    title: 'Achievements',
    body: 'Goals with rewards for good. Pick one to follow and it stays on your Game tab.',
  },
  {
    id: 'tab-hands',
    view: 'hands',
    target: '.view--hands .fx-shelf',
    title: 'Hands',
    body: 'Your collection of poker hands. Each one lights up the first time you find it.',
  },
  {
    id: 'tab-archive',
    view: 'archive',
    target: '.archive-view :is(.fx-shelf, .fx-shop__empty)',
    title: 'The Archive',
    body: 'Your best shuffles are kept here, so you can show them off.',
  },
  {
    id: 'tab-stats',
    view: 'stats',
    target: '.view--stats .fx-shelf',
    title: 'Stats',
    body: 'All your numbers, plus the settings for sound and music. The tabs we skipped open up later.',
  },
].map((s) => ({ ...s, placement: 'auto', low: true, lightTab: true, settleMs: 300, padding: 6 }) as TutorialStep);

const GOODBYE: TutorialStep = {
  id: 'done',
  target: '.casino-floor__host',
  placement: 'top',
  scene: 'floor',
  action: 'host',
  settleMs: 900,
  padding: 4,
  title: 'Over to You',
  body: 'Shuffle, earn, buy more decks. Make this place big and I\'ll be back for a job! The ? button plays this again.',
};

export function leaderboardSteps(state: GameState): TutorialStep[] {
  const { profile } = state;
  return [{
    id: 'board',
    target: '.leaderboard-view :is(.fx-podium, .fx-shelf[data-shelf="board"] .fx-shop__empty)',
    placement: 'top',
    view: 'leaderboard',
    lightTab: true,
    // (The popup covers the menu button there.)
    phone: { lightTab: false },
    board: 'ranks',
    settleMs: 500,
    padding: 8,
    title: 'The Leaderboard',
    body: 'Every player is on here. What name should they see? Press Next to keep the one you have.',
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
    lightTab: true,
    phone: { lightTab: false },
    board: 'road',
    settleMs: 300,
    padding: 6,
    title: 'Our Road to 52!',
    body: 'And this is all of us as one team. The bar is to scale: that\'s how big 52! is. Every shuffle helps.',
  }];
}

/** `again`: replayed from the ? button. */
export function startOpeningTour(state: GameState, again = false): void {
  // (Some tabs are shut during a bonus run, where only a replay can start.)
  const open = (s: TutorialStep): boolean => !s.view || document.querySelector<HTMLElement>(`.fx-tab[data-tab="${s.view}"]`)?.hidden === false;
  const steps = [...WELCOME, ...TABS_ROUND, ...leaderboardSteps(state)].filter(open);
  const all = [...steps, GOODBYE].map((s) => {
    // Replayed by someone who has already hired them.
    if (state.staffMet.casino && s.id === 'hello') return { ...s, title: 'Once More, Boss?', body: 'Happy to. Let me show you around the place again.' };
    if (state.staffMet.casino && s.id === 'done') return { ...s, body: 'That\'s the lot, boss. The ? button plays this again.' };
    return s;
  });
  const tour = new Tutorial(all, undefined, () => {
    // Skipped on another tab: back to the casino.
    if (state.currentView !== 'game') document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
  }, true);
  try { localStorage.setItem(HOST_MET_KEY, '1'); } catch { /* ignore */ }
  if (again) tour.forceStart(); else tour.start();
}
