/**
 * Introductions — shows the player each new mechanic the first time it opens
 * up (game/intros.ts says when). Small ones are a single spotlight; bigger
 * ones walk to the right tab and point at the thing itself.
 *
 * What the player just bought or unlocked (`prompt`) is shown there and then,
 * on whatever tab they're on, and so are the Floor Manager's lessons. Only a
 * challenge against the clock or a window that's already open goes first.
 * The rest wait for a good moment: on the Game tab, with no bonus on the clock
 * and no shuffle chain running, and with a quiet spell in between, so a save
 * with a lot to hear about isn't buried. None of them wait for news bubbles and milestone parties: those step
 * aside (helpFirst.ts). Any of them can be replayed from the ? button (HelpModal).
 */
import { ACHIEVEMENTS } from '../game/achievements';
import { BONUS_TABLES } from '../game/bonusRun';
import { COMBO_CONFIG } from '../game/combo';
import { chainStepOf } from '../game/comboLapse';
import { BOUNTIES, BOUNTY_CHIPS, BOUNTY_IDS, BOUNTY_TIERS } from '../game/bounties';
import { LUCKY_SLOTS } from '../game/challenges';
import {
  INTROS, fullTable, introSeen, introsDue, markIntroSeen, settleOldSave, type IntroId,
} from '../game/intros';
import { KEEP_TABLE_CHIPS } from '../game/keptTable';
import { FORGE_COST, autoBuys, autoOn, autoOwned } from '../game/prestigePerks';
import { CASH_OUT_TABLES, TALENT_RESET_FEE, TWO_ROUND_CASH_OUTS, perkLevel, tableCapAt } from '../game/angelPrestige';
import { awayCashCap, multiHandCost } from '../game/economy';
import { payTablesUnlocked } from '../game/payTables';
import { pendingLesson, type Lesson } from '../game/floorManager';
import { RULE_CHIPS, RULE_IDS, YOUNG_RUN_MS, ruleBeaten } from '../game/houseRules';
import { hasDefaultName } from '../game/profile';
import { rushActive, rushUnlocked } from '../game/rushHour';
import { tableUpgradeKnown } from '../game/mysteries';
import { maxMultiHandTier } from '../game/sets';
import type { GameState } from '../game/state';
import { PAYOUT_LEVELS, PAYOUT_STEPS, PAYOUT_TABLES, CHALLENGE_TABLES } from '../game/tables';
import { timesText } from '../game/casinos';
import { WANTED, WANTED_HANDS } from '../game/wanted';
import { HAND_TRIAL_SHUFFLES, activeTrial } from '../game/trials';
import { formatMoney } from '../utils/format';
import { STOPPED, tourDue } from './CollectionFinish';
import { addHelpDue } from './helpFirst';
import { startCashOutTour } from './CashOutTour';
import { startPayTableTour } from './PayTableTour';
import { playLesson, startFloorManagerTour, startPitBossTour } from './StaffTours';
import { selectTalent } from './TalentLedger';
import { leaderboardSteps, startOpeningTour } from './openingTour';
import {
  TOUR_EVENT, Tutorial,
  type TourEventDetail, type TutorialStep,
} from './Tutorial';

const CHECK_MS = 1_000;
/** A purchase is looked at sooner: just long enough to see it go through. */
const BOUGHT_MS = 250;
/** Quiet spell after any walkthrough before the next one the player didn't ask for. */
const GAP_MS = 120_000;
/** A player tapping SHUFFLE is only interrupted in a pause this long… */
const PAUSE_MS = 1_500;
/** …unless it has waited this long and no paid-for chain would be lost. */
const PATIENCE_MS = 45_000;

type Step = Omit<TutorialStep, 'id'>;
interface Intro {
  steps: (s: GameState) => Step[];
  /** Get the screen ready: pick the table or talent it talks about. */
  before?: (s: GameState) => void;
  /** Go back to the Game tab afterwards. */
  back?: boolean;
}

const WORDS: Record<IntroId, Intro> = {
  shared_goal: {
    back: true,
    steps: (s) => [{
      target: '.fx-hud__turns', placement: 'bottom', view: 'game', goal: true, settleMs: 400, padding: 6,
      title: 'Our Goal: 52!',
      body: `Every player is working on one goal together: finding all 52! orders a deck can be in. You've added ${s.shuffleArchive.uniqueCount.toLocaleString('en-US')} so far. This is everyone's total. Press it any time to see how far we've come.`,
    }, ...(hasDefaultName(s.profile) ? leaderboardSteps(s) : [])],
  },
  hand_upgrades: {
    back: true,
    steps: () => [{
      target: '.fx-tab[data-tab="upgrades"]', placement: 'bottom', view: 'game', padding: 4,
      phone: { target: '.fx-tabs__toggle' },
      title: 'New: Hand Upgrades',
      body: 'From now on your hands level up. The more you find of a hand, the more it pays, on every table. Let\'s look at the UPGRADES tab.',
    }, {
      target: '.fx-urow[data-row-id="one_pair"]', view: 'upgrades', settleMs: 200, padding: 4,
      title: 'Every Hand Levels Up',
      body: 'Every hand found in a shuffle fills its own bar, whether or not it scored. A full bar is a new tier and a bigger payout. There is nothing to buy: just keep shuffling. A cash-out takes most of the tiers, and the rest carry over.',
    }],
  },
  multi_hand: {
    steps: (s) => {
      // (It opens Table 1, so that's the table it talks about.)
      const t = s.tables[0]!;
      const hands = s.handsPerLineLimit(t.id);
      const decks = t.lines.length;
      const best = hands === 1 ? 'only the best one pays' : `only the best ${hands} pay`;
      const price = t.multiHand < maxMultiHandTier(s)
        ? ` The next level costs ${formatMoney(multiHandCost(t.multiHand)).replace(/\.0+(?=\D|$)/, '')}.` : '';
      return [{
        target: null, placement: 'center', view: 'game',
        title: 'New: Multi-Hand',
        body: `You've bought ${ACHIEVEMENTS.line_collector!.tiers[0]} decks, which completes Line Collector tier 1. Your reward is a new upgrade called Multi-Hand. Here's what it does.`,
      }, {
        target: '.fx-ln', placement: 'bottom', view: 'game', scene: 'table', settleMs: 900, padding: 6,
        title: hands === 1 ? 'One Deck, One Hand' : `One Deck, ${hands} Hands`,
        body: `This is one deck. There are lots of poker hands in its 52 cards, but ${best} when you shuffle: the outlined cards. The rest earn you nothing.`,
        phone: { body: `This is one deck. There are lots of poker hands in its 52 cards, but ${best} when you shuffle. The cards you see here are its best hand.` },
      }, {
        target: '.fx-qs__item[data-buy="multi"]', placement: 'right', view: 'game', padding: 4,
        title: 'Multi-Hand Adds One',
        body: `Each level lets every deck on the table score 1 more hand. You have ${decks} decks here, so that's ${decks} more hands paid on every shuffle.${price} Each table buys its own.`,
      }, {
        target: '.fx-buyall', placement: 'right', view: 'game', padding: 4,
        title: 'Buy in One Press',
        body: 'BUY ALL spends your cash on this table: as many decks as you can afford, then Multi-Hand. Leave it alone when you\'re saving up for something.',
      }];
    },
  },
  chain: {
    steps: (s) => [{
      target: '.fx-combo', placement: 'top', view: 'game', padding: 6,
      title: 'New: Shuffle Chain',
      body: `Press SHUFFLE again within ${COMBO_CONFIG.WINDOW_MS / 1000} seconds and you start a chain. Each shuffle in a row pays ${chainStepOf(s)} more, up to ×${COMBO_CONFIG.BASE_CAP}. It builds slowly. Stop for longer and it slides back down fast, until you press SHUFFLE and catch it. This meter shows the bonus and how long you have left.`,
    }],
  },
  auto_shuffle: {
    back: true,
    steps: () => [{
      target: '.fx-auto', placement: 'top', view: 'game', padding: 6,
      title: 'New: Auto-Shuffle',
      body: 'Every table now shuffles by itself. This button turns it off and on. You can still press SHUFFLE as well: your own shuffles are extra.',
    }, {
      target: '.fx-prod[data-id="speed"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'New in the Shop: Auto Speed',
      body: 'Each level makes every table shuffle faster.',
    }, {
      target: '.fx-prod[data-id="night_safe"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'It Works While You\'re Away',
      body: `Close the game and it keeps shuffling, finding hands and earning cash. The Night Safe holds the cash, ${formatMoney(awayCashCap(0)).replace(/\.0+(?=\D|$)/, '')} a trip to begin with. Upgrade it here to hold more.`,
    }, {
      target: '.fx-prod[data-id="table"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'New: More Tables',
      body: 'You can open a second table now, with its own decks and upgrades. Once it\'s open, someone will come and ask you for a job.',
    }],
  },
  first_charm: {
    steps: (s) => [{
      target: '.fx-lucky__auto', view: 'manage', office: 'charms', settleMs: 200, padding: 6,
      tryIt: () => s.pit.charms.some((c) => c.tableId !== null),
      title: 'Your First Lucky Charm',
      body: 'A charm does nothing until it\'s on a table. Press AUTO-PLACE BEST and it goes where it earns the most. Later you can pick the table yourself from the list beside each charm.',
      phone: { body: 'A charm does nothing until it\'s on a table. Press AUTO-PLACE BEST and it goes where it earns the most. Later you can pick the table yourself: tap a charm under SPARE CHARMS.' },
    }, {
      target: '.fx-ltable.is-on', view: 'manage', office: 'charms', settleMs: 200, padding: 4,
      title: 'Working for You',
      body: `Its hand or suit now pays more at this table. Every table has ${LUCKY_SLOTS} slots, and ✕ takes a charm off again, free of charge. Charms are yours for good.`,
      phone: { body: `Its hand or suit now pays more at this table. Every table has ${LUCKY_SLOTS} slots. Tap a table to add a charm or take one off, free of charge. Charms are yours for good.` },
    }],
  },
  table_types: {
    before: (s) => { s.activeTableId = fullTable(s) ?? s.activeTableId; s.markChanged(); },
    steps: (s) => [{
      target: null, placement: 'center', view: 'game',
      title: 'New: Upgrade a Table',
      body: `Table ${fullTable(s) ?? s.activeTableId} has all 52 decks, so you can turn it into something special. Let's go and look.`,
    }, {
      target: '.fx-prod[data-id="table_upgrade"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'Pick What It\'s Good At',
      body: 'You choose one poker hand or one suit that pays extra there: a Flush Table, a Spades Table and so on. It multiplies with the table\'s other bonuses, like Lucky Charms.',
    }, {
      target: '.fx-prod[data-id="table_upgrade"]', view: 'shop', padding: 4,
      title: 'What It Costs You',
      body: 'The table goes back to 1 deck, but keeps its new level, its type and its other upgrades for this run. Fill it again and you can upgrade it again.',
    }],
  },
  first_chip: {
    before: () => { selectTalent('more_tables'); },
    back: true,
    steps: (s) => [{
      target: '.fx-tl__node[data-talent="more_tables"]', view: 'manage', office: 'talents', settleMs: 200, padding: 10,
      title: 'Spend Your First Chip',
      body: 'A new run has begun, and you have platinum to spend. Each circle is a talent: click one to read about it. This is the one to start with.',
    }, {
      target: '.fx-tl__learn[data-learn="more_tables"]', view: 'manage', office: 'talents', padding: 6,
      tryIt: () => perkLevel(s.angel.levels, 'more_tables') > 0,
      title: 'Press LEARN',
      body: `It costs 1 chip and makes room for ${tableCapAt(1)} tables instead of ${tableCapAt(0)}, in this run and every run after it.`,
    }, {
      target: null, placement: 'center', view: 'manage', office: 'talents',
      title: 'Talents Are for Good',
      body: 'A cash-out never takes a talent away, and the chip keeps its bonus to your payouts too. Come back here with every chip you earn. Now, back to the floor.',
    }],
  },
  bounties: {
    steps: () => [{
      target: null, placement: 'center', view: 'game',
      title: 'New: Run Bounties',
      body: 'There\'s more than one way to earn platinum. Bounties are big goals that pay extra chips. You don\'t start them: they count by themselves in every run.',
    }, {
      target: `.fx-prod[data-id="bounty_${BOUNTY_IDS[0]}"]`, view: 'challenges', settleMs: 200, padding: 4,
      title: 'Find Them Under Challenges',
      body: `This is ${BOUNTIES[BOUNTY_IDS[0]!].name}. Each has ${BOUNTIES[BOUNTY_IDS[0]!].targets.length} tiers, and every tier pays ${BOUNTY_CHIPS} platinum chip, up to ${BOUNTY_TIERS * BOUNTY_CHIPS} a run.`,
    }, {
      target: '.fx-desk__main', view: 'manage', office: 'cash', settleMs: 200, padding: 6,
      title: 'Paid When You Cash Out',
      body: 'Chips from bounties wait here with the rest of your platinum, and you get them when you cash out. The goals then start again with your next run.',
    }],
  },
  stay_or_go: {
    steps: (s) => [{
      target: null, placement: 'center', view: 'game',
      title: 'You Can Cash Out',
      body: 'You\'ve found every poker hand in this run. This time you have a choice, so let\'s look at the desk.',
    }, {
      target: '.fx-desk__main', view: 'manage', office: 'cash', settleMs: 200, padding: 6,
      title: 'New: Cash Out or Stay',
      body: `Cash out now for ${s.platinumPending} chip${s.platinumPending === 1 ? '' : 's'}, or stay: each time you find every hand again in this run adds 1 more. The bar shows how far along you are.`,
    }],
  },
  daily_wanted: {
    back: true,
    steps: () => [{
      target: null, placement: 'center', view: 'game',
      title: 'New: The WANTED Board',
      body: `Every day ${WANTED_HANDS} poker hands go up on a board in the Back Room. Find them all before midnight for ${formatMoney(WANTED.reward)}.`,
    }, {
      target: '.fx-wanted__top', view: 'challenges', settleMs: 200, padding: 4,
      title: 'Hands on the Run',
      body: 'There\'s nothing to start: just keep shuffling. A hand is stamped when it turns up on any table, scored or not. At midnight a new board goes up, finished or not.',
    }],
  },
  two_books: {
    steps: () => [{
      target: '.fx-goal', placement: 'top', view: 'game', padding: 4,
      title: 'New: Two Books a Run',
      body: `You've cashed out ${TWO_ROUND_CASH_OUTS} times, so the bar goes up. A run now needs every poker hand found twice, and ${CASH_OUT_TABLES} tables open, before you can cash out. Each time still pays 1 platinum chip, and NEXT STEP keeps count.`,
    }],
  },
  house_rules: {
    steps: (s) => [{
      target: null, placement: 'center', view: 'game',
      title: 'New: House Rules',
      body: 'You know how a run goes by now. So here is a way to make the next one different: play all of it under one rule, from the first deal to the cash-out.',
    }, {
      target: `.fx-prod[data-id="rule_${RULE_IDS.find((id) => !ruleBeaten(s, id)) ?? RULE_IDS[0]}"]`, view: 'challenges', settleMs: 200, padding: 4,
      title: 'Pick a Rule',
      body: `Pick one and your next run starts under it. In the first ${YOUNG_RUN_MS / 60_000} minutes of a run you can start right away. You can't lose, and you can drop the rule whenever you like.`,
    }, {
      target: `.fx-prod[data-id="rule_${RULE_IDS.find((id) => !ruleBeaten(s, id)) ?? RULE_IDS[0]}"]`, view: 'challenges', padding: 4,
      title: 'Cash Out to Beat It',
      body: `A run under a rule needs every poker hand found only once. Then cash out, and you get ${RULE_CHIPS} extra platinum and the reward on the card, for good.`,
    }],
  },
  challenges: {
    steps: (s) => [{
      target: null, placement: 'center', view: 'game',
      title: 'New: Challenges',
      body: `${CHALLENGE_TABLES} tables open the CHALLENGES tab, in this run and every run after it. Challenges are hard, but what you win there lasts. Have a look.`,
    }, {
      target: '.fx-shelf--trials .fx-prod', view: 'challenges', settleMs: 200, padding: 4,
      title: 'Three Minutes, One Rule',
      body: 'Press START and play under its rule for 3 minutes. Reach the goal and the reward is yours for good. Run out of time and you lose nothing: come back with a bigger casino.'
        + (s.staffMet.pit ? ' These are separate from Pit Boss Jobs.' : ''),
    }],
  },
  bonus_runs: {
    steps: () => [{
      target: null, placement: 'center', view: 'game',
      title: 'New: Bonus Runs',
      body: `${BONUS_TABLES} tables! You've earned a night off. From now on you can visit a second casino and play a short run there with rules you pick yourself.`,
    }, {
      target: '.fx-bonus__shelf', view: 'challenges', settleMs: 200, padding: 4,
      title: 'Four Picks',
      body: 'Before each run you pick a boost, a handicap, a goal and a reward, from three cards each. Reach the goal and the reward goes to your own casino. Lose and it costs you nothing.',
    }, {
      target: '.fx-bonus__go', view: 'challenges', padding: 4,
      title: 'Your Casino Keeps Dealing',
      body: 'Nothing here is cashed out or reset. While you play a bonus run, your own casino keeps shuffling, earning, finding hands and finishing achievements. Press PLAY whenever you like to see the cards.',
    }],
  },
  one_table: {
    steps: (s) => [{
      target: null, placement: 'center', view: 'game',
      title: 'New: One-Table Challenges',
      body: 'You have a table good enough for a new kind of challenge. There\'s one for each poker hand.',
    }, {
      target: '.fx-shelf--onetable .fx-prod', view: 'challenges', settleMs: 200, padding: 4,
      title: 'One Hand, One Table',
      body: `Only that hand counts, and only at the table you sit at. You get ${HAND_TRIAL_SHUFFLES} shuffles. Sit at your best table before you press START`
        + (tableUpgradeKnown(s) ? ': one upgraded for that hand makes each count for more.' : '.')
        + ' Win, and that hand pays more for good.',
    }],
  },
  payouts: {
    back: true,
    // (Table 1 has the lowest prices.)
    before: (s) => { s.activeTableId = s.tables[0]!.id; s.markChanged(); },
    steps: (s) => {
      const top = timesText(PAYOUT_STEPS[PAYOUT_LEVELS]!);
      return [{
        target: null, placement: 'center', view: 'game',
        title: 'New: Payout Upgrades',
        body: `${PAYOUT_TABLES} tables open! That unlocks a new upgrade in the Shop, and every table can have one. Let's take a look.`,
      }, {
        target: '.fx-prod[data-id="full_house"]', view: 'shop', settleMs: 200, padding: 4,
        title: 'Pick One Hand per Table',
        body: `Choose Flush, Straight or Full House for a table, and that hand pays more there. The first level you buy settles which one for this run. They cost the same and earn about the same.`,
      }, {
        target: '.fx-prod[data-id="full_house"]', view: 'shop', padding: 4,
        title: `Build It Up to ${top}`,
        body: `The first level pays ${timesText(PAYOUT_STEPS[1]!)}, and ${PAYOUT_LEVELS} levels take it all the way to ${top}. Each level costs more than the last. Table ${s.tables[0]!.id} is the cheapest place to start.`,
      }];
    },
  },
  automation: {
    steps: (s) => [{
      target: '.fx-auto-desk', view: 'manage', office: 'talents', settleMs: 200, padding: 6,
      title: 'New: Automation',
      // Tip Runs usually comes first, long before anything that buys.
      body: (autoOwned(s, 'tips') ? 'The Floor Manager empties every full tip jar for you now. ' : 'Your staff do this job for you now. ') +
        'Each job your staff take over gets a switch here, so you can stop it whenever you like.' +
        (autoBuys(s) ? ' The talents that buy things have a second level, which keeps them going while you\'re away.' : ''),
    }],
  },
  auto_buy: {
    steps: () => [{
      target: '.fx-autobuy', placement: 'right', view: 'game', padding: 4,
      title: 'New: Auto-Buy Switches',
      body: 'Your staff now spend cash on your tables. Saving up for something? Switch that off here, for the table you\'ve picked or for all of them.',
    }],
  },
  talent_reset: {
    steps: () => [{
      target: '.fx-tl__reset', view: 'manage', office: 'talents', settleMs: 200, padding: 6,
      title: 'New: Reset Your Talents',
      body: `From here the page branches, so you choose what to learn first. Changed your mind? This unlearns every talent and gives back all the platinum you paid for them, for ${TALENT_RESET_FEE} platinum.`,
    }],
  },
  moving_day: {
    steps: () => [{
      target: '.fx-desk__move', view: 'manage', office: 'cash', settleMs: 200, padding: 6,
      title: 'New: Bring a Table',
      body: `Pick one table here and it moves to your next run just as it stands, with its decks, level and upgrades. It comes along whenever a cash-out pays ${KEEP_TABLE_CHIPS} platinum or more.`,
    }],
  },
  charm_forge: {
    steps: () => [{
      target: '.fx-forge', view: 'manage', office: 'charms', settleMs: 200, padding: 6,
      title: 'New: The Charm Forge',
      body: `Melt ${FORGE_COST} spare charms of one rarity into 1 of the next rarity up. It keeps the hand or suit of one of the three. Charms on a table are safe.`,
    }],
  },
};

function play(state: GameState, id: IntroId): void {
  const intro = WORDS[id];
  intro.before?.(state);
  const steps = intro.steps(state).map((s, i): TutorialStep => ({ ...s, id: `${id}-${i + 1}` }));
  new Tutorial(steps, null, () => {
    markIntroSeen(state, id);
    if (intro.back) document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
  }).start();
}

/** Is something else open, or the player typing? */
const covered = (): boolean => document.hidden || document.querySelector(STOPPED) !== null
  || document.activeElement?.matches('input, select, textarea') === true;

/** Would stopping for help now cost the player a challenge? Or is the
 *  end-of-run party or its walkthrough about to start? */
const held = (state: GameState): boolean => activeTrial(state) !== null
  // (Pit Boss Runs keeps one going all the time.)
  || (!!state.pit.active && !autoOn(state, 'pit'))
  || state.collectionPartyDue || tourDue(state) !== null;

/** Is the player in the middle of something? `waited`: how long it has been due. */
function busy(state: GameState, waited: number): boolean {
  // Reading a card or picking a tab.
  if (document.querySelector('.fx-pop, .fx-tabs.is-open')) return true;
  const now = Date.now();
  // Anything on a clock.
  if (state.visitor?.phase === 'busy' || state.offers.boost || state.offers.fortune) return true;
  if (state.hotCall || rushActive(state) || state.tables.some((t) => t.boostUntil > now)) return true;
  // (Once it slides the player has stopped, and help holds it where it is.)
  if (state.combo.count > 0 && !state.combo.slidAt) {
    const mayBreak = !state.shop.comboUnlocked && waited > PATIENCE_MS;
    if (!mayBreak && (state.shop.comboUnlocked || now - state.combo.lastClickAt < PAUSE_MS)) return true;
  }
  return false;
}

export function attachIntroductions(state: GameState): void {
  settleOldSave(state);
  const dueAt = new Map<IntroId, number>();
  let lastTour = -Infinity;
  document.addEventListener(TOUR_EVENT, (e) => {
    if ((e as CustomEvent<TourEventDetail>).detail?.end) lastTour = performance.now();
  });
  /** The one to show now, if nothing else is open. */
  const nextUp = (): (() => void) | null => {
    if (state.bonusRun) return null; // No help pops up there.
    const now = performance.now();
    const due = introsDue(state);
    for (const id of dueAt.keys()) if (!due.includes(id)) dueAt.delete(id);
    for (const id of due) if (!dueAt.has(id)) dueAt.set(id, now);
    if (held(state)) return null;
    const justNow = due.find((id) => INTROS[id].prompt);
    if (justNow) return () => play(state, justNow);
    const lesson = pendingLesson(state);
    if (lesson) return () => playLesson(state, lesson);
    const next = due[0];
    if (!next || state.currentView !== 'game' || now - lastTour < GAP_MS || busy(state, now - dueAt.get(next)!)) return null;
    return () => play(state, next);
  };
  addHelpDue(() => nextUp() !== null);
  const check = (): void => { if (!covered()) nextUp()?.(); };
  window.setInterval(check, CHECK_MS);
  let bought = 0;
  state.events.on('purchase', () => {
    window.clearTimeout(bought);
    bought = window.setTimeout(check, BOUGHT_MS);
  });
}

/** Why "scored" and "found" are different numbers (only from the ? button). */
function startCountingHelp(): void {
  new Tutorial([{
    id: 'count-scored', target: '.fx-ln', placement: 'bottom', scene: 'table', view: 'game', padding: 6,
    title: 'Scored Hands',
    body: 'The outlined cards scored. Only the best hands in each deck score and pay: one a deck to start with, more as you upgrade.',
  }, {
    id: 'count-found', target: '.fx-cprog__count', view: 'hands', settleMs: 200, padding: 6,
    title: 'Found Hands',
    body: 'Any five cards in a row that make a hand are found, whether or not they scored. One shuffle of a deck holds around 20 pair hands. Achievements, Hand Upgrades and your Stats count every hand found. This book adds each different hand once.',
  }], null, () => {
    document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
  }).start();
}

interface Help { name: string; replay: () => void }

/** Every walkthrough for what the player has unlocked, roughly in the order it
 *  opens up. `more`: there are others they haven't got to yet. */
export function unlockedHelps(state: GameState): { helps: Help[]; more: boolean } {
  const lesson = (which: Lesson) => (): void => playLesson(state, which);
  const intro = (id: IntroId): [boolean, string, () => void] =>
    [introSeen(state, id) || INTROS[id].due(state), INTROS[id].name, () => play(state, id)];
  const all: [open: boolean, name: string, replay: () => void][] = [
    [true, 'The basics', () => startOpeningTour(state, true)],
    [true, 'Scored and found hands', startCountingHelp],
    intro('shared_goal'),
    intro('multi_hand'), intro('chain'), intro('auto_shuffle'),
    // Managers leave at a cash-out; their tours point at what they run.
    [state.staff.floor, 'Floor Manager', () => startFloorManagerTour(true)],
    [state.staff.floor && state.fmLessons.hot, 'Hot tables', lesson('hot')],
    [rushUnlocked(state) && state.fmLessons.popularity, 'Popularity and Rush Hour', lesson('popularity')],
    [state.staff.floor && state.fmLessons.visitors, 'Visitors', lesson('visitors')],
    intro('challenges'), intro('daily_wanted'), intro('one_table'), intro('bonus_runs'),
    [state.staff.pit, 'Pit Boss', () => startPitBossTour(true)],
    intro('hand_upgrades'),
    intro('first_charm'),
    intro('payouts'),
    [state.platinumUnlocked, 'Cashing out and the talent tree', () => startCashOutTour(state, true)],
    intro('talent_reset'),
    intro('bounties'), intro('stay_or_go'), intro('two_books'), intro('house_rules'), intro('table_types'),
    [payTablesUnlocked(state), 'Pay tables', () => startPayTableTour(state, true)],
    intro('automation'), intro('auto_buy'), intro('moving_day'), intro('charm_forge'),
  ];
  // In a bonus run, only what's on that floor: the rest is back home.
  if (state.bonusRun) {
    const here = ['The basics', 'Scored and found hands', 'Floor Manager', 'Hot tables', 'Popularity and Rush Hour', 'Visitors',
      ...(['multi_hand', 'chain', 'auto_shuffle'] as const).map((id) => INTROS[id].name)];
    return { helps: all.filter(([open, name]) => open && here.includes(name)).map(([, name, replay]) => ({ name, replay })), more: false };
  }
  const helps = all.filter(([open]) => open).map(([, name, replay]) => ({ name, replay }));
  return { helps, more: helps.length < all.length };
}
