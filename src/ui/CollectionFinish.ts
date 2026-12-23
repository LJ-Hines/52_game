/**
 * CollectionFinish — what happens once every poker hand has been found:
 * the party, then the pay table walkthrough the first time, or a hand to
 * master after a later lap.
 *
 * Both wait for a quiet moment, so they don't land on top of another pop-up,
 * and a collection finished while the player was away still gets its party.
 * Saves that were finished before the walkthrough existed get it once too.
 */
import type { GameState } from '../game/state';
import { hasPayTable, paySteps, payTablesUnlocked } from '../game/payTables';
import { TRACKED_HANDS, HAND_TOTALS } from '../game/handCollection';
import { masteryPicks } from '../game/laps';
import { MasteryModal } from './MasteryModal';
import { showCollectionCelebration } from './RoyalFlushCelebration';
import { Tutorial, PAY_TOUR_FLAG_KEY, type TutorialStep } from './Tutorial';

const CHECK_MS = 1_000;
/** Anything that already has the player's attention. */
const BUSY = '.fx-modal, .modal-backdrop, .rf-cel, .tut-overlay, .title-screen, .ms-party, .ms-pool, .fx-pop';

export function attachCollectionFinish(state: GameState): void {
  let offered = 0;
  const check = (): void => {
    if (document.hidden || document.querySelector(BUSY)) return;
    if (state.collectionPartyDue) {
      state.collectionPartyDue = false;
      showCollectionCelebration(state.collectionLaps, check);
    } else if (payTablesUnlocked(state) && !Tutorial.hasSeenKey(PAY_TOUR_FLAG_KEY)) {
      new Tutorial(steps(state), PAY_TOUR_FLAG_KEY).start();
    } else if (masteryPicks(state) > 0 && offered !== state.collectionLaps) {
      // Once a lap (and once after loading); the Hands page has it after that.
      offered = state.collectionLaps;
      document.body.appendChild(MasteryModal({ state }));
    }
  };
  window.setInterval(check, CHECK_MS);
}

/** Let the walkthrough run again (testing button). */
export function forgetPayTableTour(): void {
  try { localStorage.removeItem(PAY_TOUR_FLAG_KEY); } catch { /* ignore */ }
}

function steps(state: GameState): TutorialStep[] {
  const all = TRACKED_HANDS.reduce((n, t) => n + HAND_TOTALS[t], 0).toLocaleString('en-US');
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
        `You've found all ${all} poker hands, so now you set the prices. ` +
        'Every table has its own pay table, and you decide which hands pay ' +
        'more there. Let\'s go and set one up.',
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
      tryIt: () => paySteps(state, table, 'Straight Flush') === -1,
      title: 'First, Cut a Hand',
      body:
        'Upgrades here are paid for with cuts. A cut hand pays 10% less at ' +
        'this table and gives you 1 point. Straight Flushes hardly ever turn ' +
        'up, so you won\'t miss much. Press CUT.',
    },
    {
      id: 'pay-add',
      target: '.fx-pay__row[data-hand="One Pair"]',
      placement: 'auto',
      payTable: true,
      settleMs: 200,
      padding: 4,
      tryIt: () => paySteps(state, table, 'One Pair') > 0,
      title: 'Then Upgrade Another',
      body:
        'Each point adds 10% to a hand, and points stack up on the same one. ' +
        'Pairs land all the time, so a little more on each adds up. Press + to ' +
        'spend your point.',
    },
    {
      id: 'pay-lap',
      target: null,
      placement: 'center',
      payTable: true,
      title: 'New: Lap 2',
      body:
        'Your record of every hand found is safe, and the Hands page has ' +
        'started a fresh lap. Finish it and every table gets a free point, no ' +
        'cut needed. You also master a hand: it pays 10% more on every table, ' +
        'for good.',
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
        'opens with the same prices. We\'ll leave this one open for you.',
    },
  ];
  // Someone who set this table up before the walkthrough existed knows how, and
  // may have no point free (or Pairs cut), so the + to press could be greyed out.
  return hasPayTable(state, table) ? list.filter((x) => !x.tryIt) : list;
}

