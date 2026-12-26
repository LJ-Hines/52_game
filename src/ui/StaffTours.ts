/**
 * Staff walkthroughs — each runs once, straight after that manager is hired.
 *
 * Same spotlight tour as the opening one (Tutorial.ts), in the manager's
 * voice, showing what the hire just unlocked:
 *   Floor Manager (2 tables): tip jars, growing every table, missions.
 *     He teaches the rest later, as more tables open (see playLesson).
 *   Pit Boss (6 tables): the table ×2 payouts,
 *     Lucky Charms in the Manage tab, challenges.
 * The ? button replays them; clicking a manager on the floor
 * gives the same facts as a refresher.
 */
import { LESSONS, TIPS, type Lesson } from '../game/floorManager';
import type { GameState } from '../game/state';
import { RUSH, RUSH_UPGRADES } from '../game/rushHour';
import { LUCKY_SLOTS } from '../game/challenges';
import { TABLE_TUNING } from '../game/tables';
import { STAFF_ROLES } from '../game/visitors';
import { formatMoney } from '../utils/format';
import { FMLessonModal } from './FMLesson';
import { Tutorial, FM_TOUR_FLAG_KEY, PB_TOUR_FLAG_KEY, TOUR_EVENT, type TourEventDetail, type TutorialStep } from './Tutorial';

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
      body:
        '"Thanks for the job, boss. I\'ll be at my post in the top-left corner ' +
        'of the floor. I\'ve opened a few new things for you. Let me show you ' +
        'around."',
    },
    {
      id: 'fm-tips',
      target: '.fx-tv__act--tip',
      placement: 'bottom',
      scene: 'table',
      settleMs: 900,
      padding: 6,
      title: 'New: Tip Jars',
      body:
        `Every table has a tip jar now. It fills in ${TIPS.fillMs / 60_000} minutes of dealing with a ` +
        'share of what the casino makes, on top of your payout, so keep ' +
        'shuffling for a bigger one. Sit at a table and tap TIP JAR to empty it ' +
        'into your cash. When a jar is full it glows, and I\'ll wave at you from ' +
        'the floor.',
    },
    {
      id: 'fm-grow',
      target: '.fx-qs',
      placement: 'right',
      scene: 'table',
      settleMs: 900,
      padding: 4,
      title: 'Grow Every Table',
      body:
        'Each table earns from its decks and its Multi-Hand (hands per deck), ' +
        'and every table buys its own. Kit out each new table the same way: ' +
        'pick it with ◀ TABLE ▶ here in the Quick Shop, and with cash to ' +
        'spare BUY ALL gets its decks and Multi-Hand in one go. At ' +
        `${STAFF_ROLES.pit.tablesNeeded} tables a Pit Boss applies, and he ` +
        'knows what some of those ? upgrades in the Shop are.',
    },
    {
      id: 'fm-missions',
      target: '.fx-msn',
      placement: 'left',
      scene: 'floor',
      settleMs: 700,
      padding: 4,
      title: 'New: Missions',
      body:
        'I\'ll hand you three daily missions and three tougher weekly ones. ' +
        'They live in this window. Finish one for a cash bonus.',
    },
    {
      id: 'fm-next',
      target: null,
      placement: 'center',
      scene: 'floor',
      title: 'More Soon',
      body:
        `"I'll have something new to show you when you open Table ${LESSONS.hot}, and ` +
        `again at Table ${LESSONS.popularity}. Click me on the floor any time for a ` +
        'refresher. Now, back to work!"',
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
      body:
        `"${STAFF_ROLES.pit.tablesNeeded} tables, boss. Time to get serious. ` +
        'I\'ll be under the 52 CLUB sign. I\'ve brought a few things with me. ' +
        'Let me walk you through them."',
    },
    {
      id: 'pb-doublers',
      target: '.fx-qs',
      placement: 'right',
      scene: 'table',
      settleMs: 900,
      padding: 4,
      title: 'New: ×2 Payouts',
      body:
        'Every table can now buy one ×2 payout: Flush ×2, Straight ×2 or Full ' +
        'House ×2. They all cost the same ' +
        `(${formatMoney(TABLE_TUNING.doublerBase)} on Table 1, more on later ` +
        'tables), so pick the hand that table scores most. Full Houses ' +
        'usually pay the most. Every table buys its own.',
    },
    {
      id: 'pb-charms',
      target: '.fx-tab[data-tab="manage"]',
      placement: 'bottom',
      scene: 'floor',
      settleMs: 700,
      padding: 4,
      title: 'New: Lucky Charms',
      body:
        'Beat my challenges and you win reward boxes with Lucky Charms inside. ' +
        'Each one makes one hand or one suit pay more on the table you put it ' +
        'on, and it multiplies with that table\'s ×2. Put them on in the new ' +
        `MANAGE tab. Each table holds ${LUCKY_SLOTS}; Lucky Slots in the Shop ` +
        'add more.',
      phone: { target: '.fx-tabs__toggle' },
    },
    {
      id: 'pb-next',
      target: null,
      placement: 'center',
      scene: 'floor',
      title: 'Challenges',
      body:
        '"Click me on the floor and I\'ll offer three challenges, each on one ' +
        'of your tables. Hit the goal before the clock runs out. I also run ' +
        'the jackpot: it builds from every shuffle and can drop from any ' +
        'reward box. Good luck, boss."',
    },
  ];
}

/** Popularity, taught as Table 4 opens. */
function popularitySteps(): TutorialStep[] {
  return [
    {
      id: 'pop-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: 'New: Popularity',
      body:
        `"${LESSONS.popularity} tables, boss! People are starting to talk about this place. ` +
        'Let me show you what that\'s worth."',
    },
    {
      id: 'pop-meter',
      target: '.fx-stage',
      showTop: true,
      placement: 'bottom',
      scene: 'floor',
      action: 'wall',
      settleMs: 900,
      padding: 4,
      title: 'Fill It for a Rush Hour',
      body:
        'The bar on the back wall fills while you keep shuffling. When it\'s ' +
        `full it's RUSH HOUR: a crowd pours in and every table pays ×${1 + RUSH.bonus} ` +
        `for ${RUSH.durationMs / 1000} seconds.`,
    },
    {
      id: 'pop-shop',
      target: '.fx-prod[data-id="rush_boost"]',
      view: 'shop',
      settleMs: 200,
      padding: 4,
      title: 'New in the Shop',
      body:
        `Three upgrades for the crowd are on sale now. ${RUSH_UPGRADES.boost.name} makes Rush ` +
        `Hour pay more, ${RUSH_UPGRADES.length.name} makes it last longer, and ${RUSH_UPGRADES.buzz.name} ` +
        'fills the popularity bar faster.',
    },
  ];
}

/** The Floor Manager teaches a new duty: a window, or a walkthrough when
 *  there's something to point at. */
export function playLesson(state: GameState, lesson: Lesson): void {
  if (lesson !== 'popularity') { document.body.appendChild(FMLessonModal({ state, lesson })); return; }
  // Open from the first step, so the bar and the Shop show it unlocked.
  state.fmLessons.popularity = true;
  state.markChanged();
  new Tutorial(popularitySteps(), null, () => {
    document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
  }).start();
}

/** Start the Floor Manager's walkthrough (no-op if this browser saw it, unless `replay`). */
export function startFloorManagerTour(replay = false): void {
  const tour = new Tutorial(floorSteps(), FM_TOUR_FLAG_KEY);
  if (replay) tour.forceStart(); else tour.start();
}
/** Start the Pit Boss's walkthrough (no-op if this browser saw it, unless `replay`). */
export function startPitBossTour(replay = false): void {
  const tour = new Tutorial(pitSteps(), PB_TOUR_FLAG_KEY);
  if (replay) tour.forceStart(); else tour.start();
}
