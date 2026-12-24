/**
 * The cash-out walkthrough — runs once, the first time every poker hand has
 * been found (CollectionFinish.ts starts it after the party). It opens the
 * Back Office and explains cashing out, platinum chips and the Talent Ledger,
 * spotlighting each. SHOW ME AGAIN on the cash-out desk replays it.
 */
import type { GameState } from '../game/state';
import { ANGEL_CONFIG, ROUND_CHIPS, roundChips, TABLE_CAP_STEP, handKeep } from '../game/angelPrestige';
import { LAP_HANDS } from '../game/laps';
import { payTablesUnlocked } from '../game/payTables';
import { Tutorial, CASH_TOUR_FLAG_KEY, type TutorialStep } from './Tutorial';
import { selectTalent } from './TalentLedger';

function steps(state: GameState): TutorialStep[] {
  const ready = state.platinumPending;
  return [
    {
      id: 'cash-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: 'You Finished the Run',
      body:
        `You've found all ${LAP_HANDS.toLocaleString('en-US')} poker hands. That finishes the run, ` +
        'so from today you can cash out: close this casino, open a better one, ' +
        'and take platinum chips with you. Come up to the Back Office.',
    },
    {
      id: 'cash-cash',
      target: '.fx-desk__main',
      placement: 'bottom',
      view: 'manage',
      office: 'cash',
      settleMs: 200,
      padding: 6,
      title: 'New: Cashing Out',
      body:
        `Finding every hand earned you ${ready} platinum chip${ready === 1 ? '' : 's'}. ` +
        `Now you choose: cash out, or stay and find them all again for ${roundChips(state.runRounds + 1)} more. ` +
        `Each round adds more than the last, for ${ROUND_CHIPS.length} rounds. ` +
        'The bar shows how far along this one is.',
    },
    {
      id: 'cash-keep',
      target: '.fx-desk__lists',
      placement: 'top',
      view: 'manage',
      office: 'cash',
      padding: 6,
      title: 'What You Lose, What You Keep',
      body:
        'Cashing out starts the casino again: cash, tables, decks and shop ' +
        'upgrades all go, and so do your staff, until you hire them back. Hand Upgrades ' +
        `drop to ${Math.round(handKeep(state.angel.levels) * 100)}% of their tiers. Platinum, talents, Lucky Charms, ` +
        `achievements${payTablesUnlocked(state) ? ', pay tables' : ''} and mastered hands stay with you. ` +
        'The Hands book starts again from empty: fill it and you can cash out again.',
    },
    {
      id: 'cash-chips',
      target: '.fx-front__purses',
      placement: 'bottom',
      view: 'manage',
      office: 'cash',
      padding: 6,
      title: 'New: Platinum Chips',
      body:
        `Every chip you earn adds +${Math.round(ANGEL_CONFIG.BONUS_PER_CHIP * 100)}% to all your payouts, ` +
        'for good, even after you spend it. So spend them: that\'s what the ' +
        'Talent Ledger is for.',
    },
    {
      id: 'cash-ledger',
      target: '.fx-tl__book',
      placement: 'bottom',
      view: 'manage',
      office: 'talents',
      settleMs: 200,
      padding: 2,
      title: 'New: The Talent Ledger',
      body:
        'Every circle is a talent you learn with platinum ' +
        'chips. You keep talents through every cash-out, so each new run starts ' +
        'stronger and goes faster than the last.',
    },
    {
      id: 'cash-first',
      target: '.fx-tl__node[data-talent="more_tables"]',
      placement: 'auto',
      view: 'manage',
      office: 'talents',
      padding: 10,
      title: 'Start With More Tables',
      body:
        `Your floor holds ${state.tableCap} tables for now. This costs 1 chip and makes room for ${TABLE_CAP_STEP} more, ` +
        'in every run after it. You can learn its next level after your next cash-out.',
    },
    {
      id: 'cash-tables',
      target: '.fx-tl__node[data-talent="table_upgrades"]',
      placement: 'auto',
      view: 'manage',
      office: 'talents',
      padding: 10,
      title: 'Or Table Upgrades',
      body:
        'Also 1 chip. A table with 52 decks can be upgraded: it earns more, and ' +
        'you pick what it becomes, like a Flush Table or a Spades Table. Decks ' +
        'get 75% cheaper too. Click a circle to read its entry, then press LEARN.',
    },
    {
      id: 'cash-done',
      target: null,
      placement: 'center',
      view: 'manage',
      office: 'cash',
      title: 'When to Cash Out',
      body:
        `Cash out now for ${ready} chip${ready === 1 ? '' : 's'}, or keep this run going for more: ` +
        `round ${state.runRounds + 1} has already started. Press CASH OUT when you're ready.`,
    },
  ];
}

/** Start the walkthrough. Skipped if this browser has seen it, unless `replay`. */
export function startCashOutTour(state: GameState, replay = false): void {
  selectTalent('more_tables');
  const tour = new Tutorial(steps(state), CASH_TOUR_FLAG_KEY);
  if (replay) tour.forceStart(); else tour.start();
}
