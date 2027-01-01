/**
 * Staff walkthroughs — each runs once, straight after that manager is hired.
 *
 * Same spotlight tour as the opening one (Tutorial.ts), in the manager's
 * voice, showing what the hire just unlocked:
 *   Floor Manager (2 tables): tip jars, growing every table, missions.
 *     He teaches the rest later, as more tables open (playLesson): hot tables
 *     (3), popularity (4), and visitors (4, after the first Rush Hour).
 *   Pit Boss (6 tables): Lucky Charms in the Manage tab, challenges.
 * The ? button replays them; clicking a manager on the floor
 * gives the same facts as a refresher.
 */
import { HOT, LESSONS, TIPS, type Lesson } from '../game/floorManager';
import type { GameState } from '../game/state';
import { RUSH, RUSH_UPGRADES } from '../game/rushHour';
import { LUCKY_SLOTS } from '../game/challenges';
import { STAFF_ROLES, introVisitor } from '../game/visitors';
import { Tutorial, FM_TOUR_FLAG_KEY, PB_TOUR_FLAG_KEY, TOUR_EVENT, type TourEventDetail, type TutorialStep } from './Tutorial';

/** The floor, with the popup under it. */
const FLOOR: Omit<TutorialStep, 'id' | 'title' | 'body'> = {
  target: '.fx-stage', showTop: true, placement: 'bottom', view: 'game', scene: 'floor', action: 'fit', settleMs: 900, padding: 4,
};

function floorSteps(): TutorialStep[] {
  return [
    {
      id: 'fm-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: 'Your Floor Manager',
      body: 'Thanks for the job, boss! I\'ll be in the top-left corner of the floor. Here\'s what I\'ve opened for you.',
    },
    {
      id: 'fm-tips',
      target: '.fx-tv__act--tip',
      placement: 'bottom',
      scene: 'table',
      settleMs: 900,
      padding: 6,
      title: 'New: Tip Jars',
      body: `Each table's jar fills in ${TIPS.fillMs / 60_000} minutes with a share of what the casino makes. Tap it when it glows. I'll wave!`,
    },
    {
      id: 'fm-grow',
      target: '.fx-qs',
      placement: 'right',
      scene: 'table',
      settleMs: 900,
      padding: 4,
      title: 'Grow Every Table',
      body: 'Every table buys its own decks and Multi-Hand. Pick one with ◀ TABLE ▶, then press BUY ALL.',
    },
    {
      id: 'fm-missions',
      target: '.fx-msn',
      placement: 'auto',
      view: 'daily',
      settleMs: 300,
      padding: 4,
      title: 'New: Daily Tab',
      body: 'Three missions a day, and three tougher ones a week. Finish one for a cash bonus.',
    },
    {
      id: 'fm-next',
      target: null,
      placement: 'center',
      scene: 'floor',
      title: 'More Soon',
      body: `I'll have more for you at Table ${LESSONS.hot} and Table ${LESSONS.popularity}. At ${STAFF_ROLES.pit.tablesNeeded}, a Pit Boss will come asking for a job. Click me any time!`,
    },
  ];
}

function pitSteps(): TutorialStep[] {
  return [
    {
      id: 'pb-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: 'Your Pit Boss',
      body: `${STAFF_ROLES.pit.tablesNeeded} tables, boss. Time to get serious! I'll be under the 52 FACTORIAL sign.`,
    },
    {
      id: 'pb-next',
      target: null,
      placement: 'center',
      scene: 'floor',
      title: 'New: Pit Boss Jobs',
      body: 'Click me for a job at one of your tables. Beat the clock and you win a reward box. Any box can hold the jackpot!',
    },
    {
      id: 'pb-charms',
      target: '.fx-tab[data-tab="manage"]',
      placement: 'bottom',
      scene: 'floor',
      settleMs: 700,
      padding: 4,
      title: 'New: Lucky Charms',
      body: `They come in my boxes. Each makes one hand or suit pay more at a table. Put them on in MANAGE, ${LUCKY_SLOTS} a table.`,
      phone: { target: '.fx-tabs__toggle' },
    },
  ];
}

/** What the Floor Manager teaches as more tables open. */
function lessonSteps(lesson: Lesson): TutorialStep[] {
  if (lesson === 'hot') {
    return [{
      ...FLOOR,
      id: 'hot',
      title: 'New: Hot Tables',
      body: `Some tables run hot now, and I'll shout which. Sit down there within ${HOT.callMs / 1000} seconds and it pays ×${HOT.mult} for ${HOT.boostMs / 1000} seconds.`,
    }];
  }
  if (lesson === 'visitors') {
    return [{
      ...FLOOR,
      id: 'visitors',
      title: 'New: Visitors',
      body: 'Word\'s getting around, and guests drop by now. Click one to hear their offer, but be quick. Here comes the first!',
    }];
  }
  return [
    {
      ...FLOOR,
      id: 'pop-meter',
      action: 'wall',
      title: 'New: Popularity',
      body: `People are talking about us! Shuffling fills this bar. When it's full it's RUSH HOUR: every table pays ×${1 + RUSH.bonus} for ${RUSH.durationMs / 1000} seconds.`,
    },
    {
      id: 'pop-shop',
      target: '.fx-prod[data-id="rush_boost"]',
      view: 'shop',
      settleMs: 200,
      padding: 4,
      title: 'New in the Shop',
      body: `Three upgrades for the crowd: ${RUSH_UPGRADES.boost.name}, ${RUSH_UPGRADES.length.name} and ${RUSH_UPGRADES.buzz.name}.`,
    },
  ];
}

/** The Floor Manager teaches a new duty. Hearing it switches the feature on. */
export function playLesson(state: GameState, lesson: Lesson): void {
  const learn = (): void => { state.fmLessons[lesson] = true; state.markChanged(); };
  // Open from the first step, so the bar and the Shop show it unlocked.
  if (lesson === 'popularity') learn();
  new Tutorial(lessonSteps(lesson), 'floor', { onDone: () => {
    learn();
    if (lesson === 'popularity') document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
    // The first guest walks in as he says so.
    if (lesson === 'visitors' && introVisitor(state)) {
      state.events.emit('toast', { message: '🎩 A GUEST HAS ARRIVED · click them on the floor to hear their offer', variant: 'info' });
    }
  } }).start();
}

/** Start the Floor Manager's walkthrough (no-op if this browser saw it, unless `replay`). */
export function startFloorManagerTour(replay = false): void {
  const tour = new Tutorial(floorSteps(), 'floor', { flagKey: FM_TOUR_FLAG_KEY });
  if (replay) tour.forceStart(); else tour.start();
}
/** Start the Pit Boss's walkthrough (no-op if this browser saw it, unless `replay`). */
export function startPitBossTour(replay = false): void {
  const tour = new Tutorial(pitSteps(), 'pit', { flagKey: PB_TOUR_FLAG_KEY });
  if (replay) tour.forceStart(); else tour.start();
}
