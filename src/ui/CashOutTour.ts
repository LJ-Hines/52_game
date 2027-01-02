/**
 * The cash-out walkthrough — runs once, the first time every poker hand has
 * been found (CollectionFinish.ts starts it after the party). It opens the
 * Back Office and explains cashing out, platinum chips and the Talent Ledger,
 * spotlighting each. SHOW ME HOW IT WORKS under KEEP & LOSE replays it.
 */
import type { GameState } from '../game/state';
import { ANGEL_CONFIG, TABLE_CAP_STEP, handKeep } from '../game/angelPrestige';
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
  const manage = { view: 'manage', padding: 6 } as const;
  const hands = LAP_HANDS.toLocaleString('en-US');
  const chips = `${ready} platinum chip${ready === 1 ? '' : 's'}`;
  const firstRun = (state.angel.cashOuts ?? 0) === 0;
  return [
    {
      id: 'cash-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: ready ? 'You Finished the Run' : short ? 'You Found Every Hand' : 'Finishing a Run',
      body: ready
        ? `All ${hands} poker hands found! Now you can close this casino and open a better one. Come up to the Back Office.`
        : short
        ? `All ${hands} poker hands found! ${openMoreTables(state)}, ${state.cashOutTables} in all, and you can cash out. Let me show you.`
        : `Find all ${hands} poker hands${andTables(state)}, and you can cash out. Let me show you.`,
    },
    {
      ...manage,
      id: 'cash-cash',
      target: '.fx-desk__main',
      office: 'cash',
      settleMs: 200,
      title: 'New: Cashing Out',
      body: (ready ? `You earned ${chips}. ` : 'A finished run earns platinum chips. ') +
        (firstRun
          ? 'Later runs pay 1 more each time you find every hand again.'
          : 'Stay, and you earn 1 more each time you find them all again.'),
    },
    {
      ...manage,
      id: 'cash-lose',
      target: '.fx-desk__lists > .is-lose',
      office: 'keep',
      settleMs: 200,
      title: 'What You Lose',
      body: 'Cash, tables, decks, upgrades and your Hands book. ' +
        (handTiersAtStake(state) ? `Hand tiers drop to ${Math.round(handKeep(state.angel.levels) * 100)}%. ` : '') +
        'Staff come back later.',
    },
    {
      ...manage,
      id: 'cash-keep',
      target: '.fx-desk__lists > .is-keep',
      office: 'keep',
      title: 'What You Keep',
      body: `Platinum, talents, Lucky Charms, achievements${payTablesUnlocked(state) ? ', pay tables' : ''} and mastered hands.`,
    },
    {
      ...manage,
      id: 'cash-chips',
      target: '.fx-desk__boost',
      office: 'cash',
      settleMs: 200,
      title: 'New: Platinum Chips',
      body: `Every chip you earn adds +${Math.round(ANGEL_CONFIG.BONUS_PER_CHIP * 100)}% to all your payouts for good, even once it's spent. So spend them!`,
    },
    {
      ...manage,
      id: 'cash-ledger',
      target: '.fx-tl__book',
      office: 'talents',
      settleMs: 200,
      padding: 2,
      title: 'New: The Talent Ledger',
      body: 'Spend chips here. Each card is a talent you keep for good, and it opens the way to the ones beside it.',
    },
    {
      ...manage,
      id: 'cash-first',
      target: '.fx-tl__node[data-talent="more_tables"]',
      office: 'talents',
      padding: 10,
      title: 'Start With More Tables',
      body: `It costs 1 chip and makes room for ${TABLE_CAP_STEP} more tables. Its second level opens the way to every suit.`,
    },
    {
      ...manage,
      id: 'cash-done',
      target: ready ? '.fx-desk__btn' : '.fx-desk__main',
      office: 'cash',
      settleMs: 200,
      title: 'When to Cash Out',
      body: !ready
        ? (short ? `${openMoreTables(state)} and CASH OUT lights up here.` : 'This desk shows how far along your run is.')
        : firstRun
        ? `Press CASH OUT when you're ready. You can play on, but this run won't pay more.`
        : `Press CASH OUT when you're ready, or play on: round ${state.runRounds + 1} has started.`,
    },
  ];
}

/** Start the walkthrough. Skipped if this browser has seen it, unless `replay`. */
export function startCashOutTour(state: GameState, replay = false): void {
  selectTalent('more_tables');
  const tour = new Tutorial(steps(state), 'casino', { flagKey: CASH_TOUR_FLAG_KEY });
  if (replay) tour.forceStart(); else tour.start();
}
