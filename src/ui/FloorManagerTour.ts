/**
 * The Floor Manager's walkthrough — runs once, straight after he's hired.
 *
 * Same spotlight tour as the opening one (Tutorial.ts): he sits you at
 * Table 1, points at the new TIP JAR, then the table ×2 payouts he's just
 * unlocked in the Quick Shop, then the missions window, and says what he'll
 * teach next. The ? in the top bar doesn't replay it; clicking him on the
 * floor gives the same facts as a refresher (StaffBriefModal).
 */
import { TIPS, LESSONS } from '../game/floorManager';
import { ECONOMY } from '../game/economy';
import { formatMoney } from '../utils/format';
import { Tutorial, FM_TOUR_FLAG_KEY, type TutorialStep } from './Tutorial';

function steps(): TutorialStep[] {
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
        `Every table has a tip jar now. ${Math.round(TIPS.rate * 100)}% of each ` +
        'shuffle\'s value drops into it, on top of your payout, and busier ' +
        'tables fill theirs faster. Sit at a table and tap TIP JAR to empty it ' +
        'into your cash. When a jar is full it glows, and I\'ll wave at you from ' +
        'the floor.',
    },
    {
      id: 'fm-doublers',
      target: '.fx-qs',
      placement: 'right',
      scene: 'table',
      padding: 4,
      title: 'New: ×2 Payouts',
      body:
        'I\'ve unlocked the ×2 payouts for your tables. Each table takes one: ' +
        'Flush ×2, Straight ×2 or Full House ×2. They all cost the same ' +
        `(${formatMoney(ECONOMY.tableDoublerPrice)} on Table 1, more on later ` +
        'tables), so pick the hand that table scores most. Full Houses ' +
        'usually pay the most. Every table buys its own, just like Multi-Hand.',
    },
    {
      id: 'fm-upgrade',
      target: '.fx-tv__head',
      placement: 'bottom',
      scene: 'table',
      padding: 6,
      title: 'Grow Every Table',
      body:
        'A table earns from three things: its decks, Multi-Hand (hands per ' +
        'deck) and its ×2. Kit out each new table the same way. Fill one to 52 ' +
        'decks and BUY DECK turns into UPGRADE: the table levels up, earns more ' +
        'for good and picks a charm.',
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
        `"At ${LESSONS.hot} tables I'll start calling hot tables, and at ` +
        `${LESSONS.visitors} the guests start coming. Click me on the floor any ` +
        'time for a refresher. Now, back to work!"',
    },
  ];
}

/** Start the walkthrough (does nothing if this browser has seen it). */
export function startFloorManagerTour(): void {
  new Tutorial(steps(), FM_TOUR_FLAG_KEY).start();
}
