/**
 * CollectionFinish — what happens once every poker hand has been found:
 * the party, then the cash-out walkthrough the first time, or a hand to
 * master after a later lap.
 *
 * They wait for a quiet moment, so they don't land on top of another pop-up,
 * and a collection finished while the player was away still gets its party.
 * Saves from before a walkthrough existed get it once too.
 */
import type { GameState } from '../game/state';
import { payTablesUnlocked } from '../game/payTables';
import { masteryPicks } from '../game/laps';
import { MasteryModal } from './MasteryModal';
import { showCollectionCelebration } from './RoyalFlushCelebration';
import { startCashOutTour } from './CashOutTour';
import { startPayTableTour } from './PayTableTour';
import { Tutorial, CASH_TOUR_FLAG_KEY, PAY_TOUR_FLAG_KEY } from './Tutorial';

const CHECK_MS = 1_000;
/** Anything that already has the player's attention. */
export const BUSY = '.fx-modal, .modal-backdrop, .rf-cel, .tut-overlay, .title-screen, .ms-party, .ms-pool, .fx-pop';

export function attachCollectionFinish(state: GameState): void {
  let offered = 0;
  const check = (): void => {
    if (document.hidden || document.querySelector(BUSY)) return;
    if (state.collectionPartyDue) {
      state.collectionPartyDue = false;
      showCollectionCelebration(state, check);
    } else if (state.platinumUnlocked && !Tutorial.hasSeenKey(CASH_TOUR_FLAG_KEY)) {
      startCashOutTour(state);
    } else if (payTablesUnlocked(state) && !Tutorial.hasSeenKey(PAY_TOUR_FLAG_KEY)) {
      startPayTableTour(state);
    } else if (masteryPicks(state) > 0 && offered !== state.collectionLaps) {
      // Once a lap (and once after loading); the Hands page has it after that.
      offered = state.collectionLaps;
      document.body.appendChild(MasteryModal({ state }));
    }
  };
  window.setInterval(check, CHECK_MS);
}

/** Let the cash-out walkthrough run again (testing button). */
export function forgetCashOutTour(): void {
  try { localStorage.removeItem(CASH_TOUR_FLAG_KEY); } catch { /* ignore */ }
}
