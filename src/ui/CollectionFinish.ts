/**
 * CollectionFinish — what happens once every poker hand has been found:
 * the party, then the cash-out walkthrough the first time, or a hand to
 * master after a later lap.
 *
 * They wait for a quiet moment, so they don't land on top of another pop-up,
 * and a collection finished while the player was away still gets its party.
 * Saves from before a walkthrough existed get it once too, and a manager's
 * walkthrough cut short by closing the game starts over.
 */
import type { GameState } from '../game/state';
import { payTablesUnlocked } from '../game/payTables';
import { masteryPicks } from '../game/laps';
import { MasteryModal } from './MasteryModal';
import { showCollectionCelebration } from './RoyalFlushCelebration';
import { startCashOutTour } from './CashOutTour';
import { startPayTableTour } from './PayTableTour';
import { startFloorManagerTour, startPitBossTour } from './StaffTours';
import { Tutorial, CASH_TOUR_FLAG_KEY, FM_TOUR_FLAG_KEY, PAY_TOUR_FLAG_KEY, PB_TOUR_FLAG_KEY } from './Tutorial';
import { addHelpDue, helpFirst } from './helpFirst';

const CHECK_MS = 1_000;
/** Windows and parties that stop play. */
export const STOPPED = '.fx-modal, .modal-backdrop, .rf-cel, .tut-overlay, .title-screen';
/** Anything that already has the player's attention: those, or a card opened on a phone. */
const BUSY = `${STOPPED}, .fx-pop`;
/** Milestones don't stop play, so they step aside for a walkthrough. */
const PARTY = '.ms-party, .ms-pool';

/** The big walkthrough that's due, if any. */
export function tourDue(state: GameState): (() => void) | null {
  if (state.bonusRun) return null; // No help pops up there.
  if (state.platinumUnlocked && !Tutorial.hasSeenKey(CASH_TOUR_FLAG_KEY)) return () => startCashOutTour(state);
  if (payTablesUnlocked(state) && !Tutorial.hasSeenKey(PAY_TOUR_FLAG_KEY)) return () => startPayTableTour(state);
  if (state.currentView !== 'game') return null;
  if (state.staff.floor && Tutorial.cutShort(FM_TOUR_FLAG_KEY)) return () => startFloorManagerTour(state);
  if (state.staff.pit && Tutorial.cutShort(PB_TOUR_FLAG_KEY)) return () => startPitBossTour(state);
  return null;
}

export function attachCollectionFinish(state: GameState): void {
  let offered = 0;
  addHelpDue(() => tourDue(state) !== null);
  const check = (): void => {
    if (document.hidden || document.querySelector(BUSY)) return;
    const party = document.querySelector(PARTY) !== null;
    const tour = tourDue(state);
    if (state.collectionPartyDue) {
      if (party) return;
      state.collectionPartyDue = false;
      showCollectionCelebration(state, check);
    } else if (tour) {
      tour();
    } else if (!party && !helpFirst() && masteryPicks(state) > 0 && offered !== state.collectionLaps) {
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
