/**
 * The Casino Manager's walkthrough — runs once, straight after he's hired.
 * He opens the Back Office and explains cashing out, platinum chips and the
 * Talent Ledger, spotlighting each. "SHOW ME AGAIN" in his briefing (click him
 * on the floor) replays it.
 */
import type { GameState } from '../game/state';
import { ANGEL_CONFIG, ANGEL_UPGRADES, PLATINUM_LADDER_MIN, PLATINUM_MAX, handKeep } from '../game/angelPrestige';
import { payTablesUnlocked } from '../game/payTables';
import { Tutorial, CM_TOUR_FLAG_KEY, type TutorialStep } from './Tutorial';
import { selectTalent } from './TalentLedger';

const runTime = (min: number): string => min < 60 ? `${min} minutes` : `${min / 60} hour${min === 60 ? '' : 's'}`;

function steps(state: GameState): TutorialStep[] {
  const ready = state.platinumPending;
  const edge = ANGEL_UPGRADES['house_edge']!;
  const edgePct = Math.round(edge.incomeMultPerLevel! * 100);
  const times = PLATINUM_LADDER_MIN.map(runTime);
  return [
    {
      id: 'cm-hello',
      target: null,
      placement: 'center',
      scene: 'floor',
      action: 'fit',
      settleMs: 600,
      title: 'Your Casino Manager',
      body:
        '"Pleasure, boss. I run the books. From today you can cash out: close ' +
        'this casino, open a better one, and take platinum chips with you. ' +
        'Come up to the Back Office and I\'ll show you."',
    },
    {
      id: 'cm-cash',
      target: '.fx-desk__main',
      placement: 'bottom',
      view: 'manage',
      office: 'cash',
      settleMs: 200,
      padding: 6,
      title: 'New: Cashing Out',
      body:
        `Platinum depends on how long a run has lasted: 1 chip after ${times[0]}, ` +
        `then more at ${times.slice(1, -1).join(', ')} and ${times[times.length - 1]}, up to ${PLATINUM_MAX}. ` +
        'Time away counts too. ' +
        (ready > 0
          ? `This run has already earned you ${ready} chip${ready === 1 ? '' : 's'}.`
          : 'The bar shows how long until the next one.'),
    },
    {
      id: 'cm-keep',
      target: '.fx-desk__lists',
      placement: 'top',
      view: 'manage',
      office: 'cash',
      padding: 6,
      title: 'What You Lose, What You Keep',
      body:
        'Cashing out starts the casino again: cash, tables, decks and shop ' +
        'upgrades all go, and so do we, until you hire us back. Hand Upgrades ' +
        `drop to ${Math.round(handKeep(state.angel.levels) * 100)}% of their tiers. Platinum, talents, Lucky Charms, ` +
        `achievements${payTablesUnlocked(state) ? ', pay tables' : ''} and your collection stay with you.`,
    },
    {
      id: 'cm-chips',
      target: '.fx-front__purses',
      placement: 'bottom',
      view: 'manage',
      office: 'cash',
      padding: 6,
      title: 'New: Platinum Chips',
      body:
        `Every chip you earn adds +${Math.round(ANGEL_CONFIG.BONUS_PER_CHIP * 100)}% to all your payouts, ` +
        'for good, even after you spend it. And you should spend it. That\'s ' +
        'what my ledger is for.',
    },
    {
      id: 'cm-ledger',
      target: '.fx-tl__book',
      placement: 'bottom',
      view: 'manage',
      office: 'talents',
      settleMs: 200,
      padding: 2,
      title: 'New: The Talent Ledger',
      body:
        'I\'ve written up a plan. Every circle is a talent you learn with platinum ' +
        'chips. You keep talents through every cash-out, so each new run starts ' +
        'stronger and goes faster than the last.',
    },
    {
      id: 'cm-first',
      target: '.fx-tl__node.is-root',
      placement: 'auto',
      view: 'manage',
      office: 'talents',
      padding: 10,
      title: 'Start With Table Upgrades',
      body:
        'The first talent costs 1 chip and changes every run after it. A table ' +
        'with 52 decks can be upgraded: it earns more, and you pick what it ' +
        'becomes, like a Flush Table, a Pair Table or a Spades Table. Decks ' +
        'get 75% cheaper too, so tables fill sooner.',
    },
    {
      id: 'cm-edge',
      target: '.fx-tl__node[data-talent="house_edge"]',
      placement: 'auto',
      view: 'manage',
      office: 'talents',
      padding: 10,
      title: 'Then House Edge',
      body:
        `+${edgePct}% cash per level, ${edge.maxLevel} levels, 1 chip each: +${edgePct * edge.maxLevel}% in all. ` +
        'Fill it and the page branches: Seed Money to start runs with cash, or ' +
        'Faster Deals to speed up Auto-Shuffle. Click a circle to read its ' +
        'entry, then press LEARN.',
    },
    {
      id: 'cm-done',
      target: null,
      placement: 'center',
      view: 'manage',
      office: 'cash',
      title: 'When to Cash Out',
      body:
        (ready > 1
          ? `"You have ${ready} chips waiting: Table Upgrades, and ${ready - 1} level${ready === 2 ? '' : 's'} of House Edge. `
          : '"One chip is enough for Table Upgrades. ') +
        'There\'s no rush: open more tables first if you like, and press CASH OUT ' +
        'when you\'re ready. Click me on the floor if you want this again."',
    },
  ];
}

/** Start the walkthrough. Skipped if this browser has seen it, unless `replay`. */
export function startCasinoManagerTour(state: GameState, replay = false): void {
  selectTalent('table_upgrades');
  const tour = new Tutorial(steps(state), CM_TOUR_FLAG_KEY);
  if (replay) tour.forceStart(); else tour.start();
}
