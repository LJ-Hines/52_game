/**
 * The Casino Manager's walkthrough — runs once, straight after they're first
 * hired, and shows how to change a table's pay table: the player presses the
 * real sliders on Table 1. SHOW ME AGAIN in the Casino Manager's briefing
 * (click them on the floor) replays it.
 */
import type { GameState } from '../game/state';
import { hasPayTable, paySteps } from '../game/payTables';
import { rewardLaps } from '../game/laps';
import { Tutorial, PAY_TOUR_FLAG_KEY, type TutorialStep } from './Tutorial';

/** A finger is still on a slider: wait for it to let go before moving on. */
const sliding = (): boolean => document.querySelector('.fx-pay__range:active') !== null;

function steps(state: GameState): TutorialStep[] {
  const table = state.tables[0]?.id ?? 1;
  const list: TutorialStep[] = [
    {
      id: 'pay-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: 'New: Pay Tables',
      body:
        '"Pleasure, boss. I run the books, and from now on you set the prices. ' +
        'Every table has its own pay table, and you decide which hands pay ' +
        'more there. Let\'s go and set one up."',
    },
    {
      id: 'pay-button',
      target: '.fx-tv__pay',
      placement: 'bottom',
      scene: 'table',
      settleMs: 900,
      padding: 6,
      title: 'Find It at Any Table',
      body:
        'Sit down at a table and this button is under its name. ' +
        'Press Next and we\'ll open it.',
    },
    {
      id: 'pay-cut',
      target: '.fx-pay__row[data-hand="Straight Flush"]',
      placement: 'auto',
      payTable: true,
      settleMs: 200,
      padding: 4,
      tryIt: () => !sliding() && paySteps(state, table, 'Straight Flush') === -1,
      title: 'Slide One Left',
      body:
        'Straight Flushes hardly ever turn up, so let\'s pay them less. ' +
        'Slide this one left to -10% and you get a point.',
    },
    {
      id: 'pay-add',
      target: '.fx-pay__row[data-hand="One Pair"]',
      placement: 'auto',
      payTable: true,
      settleMs: 200,
      padding: 4,
      tryIt: () => !sliding() && paySteps(state, table, 'One Pair') > 0,
      title: 'Slide One Right',
      body:
        'Pairs land all the time, so spend your point here. ' +
        'Slide this one right to +10%.',
    },
    {
      id: 'pay-done',
      target: null,
      placement: 'center',
      payTable: true,
      title: 'Yours for Good',
      body:
        'Cut and upgrade as many hands as you like, and change your mind any ' +
        'time. Pay tables stay when you cash out: buy a table again and it ' +
        'opens with the same prices. ' +
        (rewardLaps(state) > 0 ? 'The rounds you finished have earned free points for every table too. ' : '') +
        'We\'ll leave this one open for you.',
    },
  ];
  // Someone who set this table up before the walkthrough existed knows how, and
  // may have no point free, so the slider to push up could be stuck.
  return hasPayTable(state, table) ? list.filter((x) => !x.tryIt) : list;
}


/** Start the walkthrough. Skipped if this browser has seen it, unless `replay`. */
export function startPayTableTour(state: GameState, replay = false): void {
  const tour = new Tutorial(steps(state), PAY_TOUR_FLAG_KEY);
  if (replay) tour.forceStart(); else tour.start();
}
