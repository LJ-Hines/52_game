/**
 * The cash-out walkthrough — runs once, the first time every poker hand has
 * been found (CollectionFinish.ts starts it after the party). It opens the
 * Back Office and explains cashing out, platinum chips and the Talent Ledger,
 * spotlighting each. SHOW ME AGAIN on the cash-out desk replays it.
 */
import type { GameState } from '../game/state';
import { ANGEL_CONFIG, ANGEL_UPGRADES, CASH_OUT_TABLES, TABLE_CAP_STEP, angelUpgradeCost, handKeep } from '../game/angelPrestige';
import { andTables, openMoreTables } from '../game/mysteries';
import { LAP_HANDS } from '../game/laps';
import { payTablesUnlocked } from '../game/payTables';
import { handTiersAtStake } from '../game/visitors';
import { Tutorial, CASH_TOUR_FLAG_KEY, type TutorialStep } from './Tutorial';
import { selectTalent } from './TalentLedger';

function steps(state: GameState): TutorialStep[] {
  const ready = state.platinumPending;
  /** Every hand found, but too few tables open. */
  const short = state.handsComplete && state.tablesShort > 0;
  return [
    {
      id: 'cash-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: ready ? 'You Finished the Run' : short ? 'You Found Every Hand' : 'Finishing a Run',
      body:
        (ready
          ? `You've found all ${LAP_HANDS.toLocaleString('en-US')} poker hands. That finishes the run, so now you can cash out: `
          : short
          ? `You've found all ${LAP_HANDS.toLocaleString('en-US')} poker hands. ${openMoreTables(state)}, ${state.cashOutTables} in all, and that finishes the run. Then you can cash out: `
          : `Find all ${LAP_HANDS.toLocaleString('en-US')} poker hands${andTables(state)} to finish a run. Then you can cash out: `) +
        'close this casino, open a better one, ' +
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
        (ready ? `Finding every hand earned you ${ready} platinum chip${ready === 1 ? '' : 's'}. ` : 'Finding every hand earns platinum chips. ') +
        ((state.angel.cashOuts ?? 0) === 0
          ? 'Your first run stops at 1. Every run after it pays 1 each time you find them all, as many times as you like before you cash out.'
          : 'Now you choose: cash out, or stay and earn 1 more each time you find them all again. The bar shows how far along this round is.'),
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
        'upgrades all go, and so do your staff. They come back by themselves once you have the tables. ' +
        (handTiersAtStake(state) ? `Hand Upgrades drop to ${Math.round(handKeep(state.angel.levels) * 100)}% of their tiers. ` : '') +
        `Platinum, talents, Lucky Charms, ` +
        `achievements${payTablesUnlocked(state) ? ', pay tables' : ''} and mastered hands stay with you. ` +
        `The Hands book starts again from empty: fill it, open ${CASH_OUT_TABLES} tables, and you can cash out again.`,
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
      title: 'Then Stay for More',
      body:
        `${ANGEL_UPGRADES.more_tables!.name} opens ${ANGEL_UPGRADES.auto_tips!.name.replace(/^Automation: /, '')} for ${angelUpgradeCost(ANGEL_UPGRADES.auto_tips!, 0)} chip. Its second level opens the rest of the page: ${ANGEL_UPGRADES.hand_upgrades!.name} for ${angelUpgradeCost(ANGEL_UPGRADES.hand_upgrades!, 0)}, ${ANGEL_UPGRADES.table_upgrades!.name} and ${ANGEL_UPGRADES.house_edge!.name} for ${angelUpgradeCost(ANGEL_UPGRADES.table_upgrades!, 0)} each. ` +
        'So it pays to find every hand a few times before you cash out. Click a circle to read its entry.',
    },
    {
      id: 'cash-done',
      target: null,
      placement: 'center',
      view: 'manage',
      office: 'cash',
      title: 'When to Cash Out',
      body:
        (ready ? `Press CASH OUT whenever you're ready, for ${ready} chip${ready === 1 ? '' : 's'}. ` : short ? `${openMoreTables(state)} and CASH OUT lights up here.` : 'The desk shows how far along this run is. ') +
        (!ready ? '' : (state.angel.cashOuts ?? 0) === 0
          ? 'You can play on first, but this run won\'t pay more.'
          : `Or keep this run going: round ${state.runRounds + 1} has already started.`),
    },
  ];
}

/** Start the walkthrough. Skipped if this browser has seen it, unless `replay`. */
export function startCashOutTour(state: GameState, replay = false): void {
  selectTalent('more_tables');
  const tour = new Tutorial(steps(state), CASH_TOUR_FLAG_KEY);
  if (replay) tour.forceStart(); else tour.start();
}
