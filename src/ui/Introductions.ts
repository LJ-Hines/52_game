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
import { PUSH } from '../game/dailyPush';
import { COMBO_CONFIG } from '../game/combo';
import { chainStepOf } from '../game/comboLapse';
import { BOUNTY_CHIPS, BOUNTY_IDS, BOUNTY_TIERS } from '../game/bounties';
import { LUCKY_SLOTS } from '../game/challenges';
import {
  INTROS, fullTable, introSeen, introsDue, markIntroSeen, settleOldSave, type IntroId,
} from '../game/intros';
import { KEEP_TABLE_CHIPS } from '../game/keptTable';
import { FORGE_COST, autoBuys, autoOn, autoOwned } from '../game/prestigePerks';
import { CASH_OUT_TABLES, TALENT_RESET_FEE, perkLevel, tableCapAt } from '../game/angelPrestige';
import { awayCashCap, multiHandCost } from '../game/economy';
import { payTablesUnlocked } from '../game/payTables';
import { pendingLesson, type Lesson } from '../game/floorManager';
import { RULE_CHIPS, RULE_IDS, ruleBeaten } from '../game/houseRules';
import { hasDefaultName } from '../game/profile';
import { rushActive, rushUnlocked } from '../game/rushHour';
import { tableUpgradeKnown } from '../game/mysteries';
import { maxMultiHandTier } from '../game/sets';
import type { GameState } from '../game/state';
import type { StaffRole } from '../game/visitors';
import { PAYOUT_LEVELS, PAYOUT_STEPS, PAYOUT_TABLES } from '../game/tables';
import { timesText } from '../game/casinos';
import { WANTED, WANTED_HANDS } from '../game/wanted';
import { HAND_TRIAL_SHUFFLES, activeTrial } from '../game/trials';
import { formatMoney } from '../utils/format';
import { STOPPED, tourDue } from './CollectionFinish';
import { addHelpDue } from './helpFirst';
import { startCashOutTour } from './CashOutTour';
import { startPayTableTour } from './PayTableTour';
import { jackpotSteps, missionSteps, playLesson, startFloorManagerTour, startPitBossTour } from './StaffTours';
import { kingsLearned } from '../game/talentFx';
import { selectTalent } from './TalentLedger';
import { leaderboardSteps, startOpeningTour } from './openingTour';
import {
  TOUR_EVENT, Tutorial, teacher,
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

/** Who explains what (Tutorial.ts puts their face on it). The Floor Manager has
 *  the tables, the Pit Boss anything you win, the Casino Manager the rest. */
const TEACHER: Record<IntroId, StaffRole> = {
  missions: 'floor', multi_hand: 'floor', tip_jar: 'floor', full_floor: 'floor', chain: 'floor', auto_buy: 'floor', payouts: 'floor', table_types: 'floor',
  jackpot: 'pit', first_charm: 'pit', charm_forge: 'pit', challenges: 'pit', one_table: 'pit', daily_wanted: 'pit',
  bounties: 'pit', house_rules: 'pit', bonus_runs: 'pit',
  shared_goal: 'casino', daily_push: 'casino', auto_shuffle: 'casino', hand_upgrades: 'casino', first_chip: 'casino',
  stay_or_go: 'casino', two_books: 'casino', talent_reset: 'casino', talent_map: 'casino', kings: 'casino', automation: 'casino', moving_day: 'casino',
};

const price = (n: number): string => formatMoney(n).replace(/\.0+(?=\D|$)/, '');

// The manager is talking: a sentence or two a step, about 20 words, one idea.
const WORDS: Record<IntroId, Intro> = {
  jackpot: { steps: jackpotSteps },
  missions: { steps: missionSteps, back: true },
  shared_goal: {
    back: true,
    steps: (s) => [{
      target: '.fx-hud__strip', placement: 'bottom', view: 'game', goal: true, settleMs: 400, padding: 6,
      title: 'Our Goal: 52!',
      body: `Every player is hunting for all 52! orders of a deck. You've found ${s.shuffleArchive.uniqueCount.toLocaleString('en-US')}! This is everyone's total: press it any time.`,
    }, ...(hasDefaultName(s.profile) ? leaderboardSteps(s) : [])],
  },
  tip_jar: {
    back: true,
    steps: () => [{
      target: '.fx-prod[data-id="tip_jar"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'New: Bigger Tip Jars',
      body: 'My jars are on the small side, boss. Each level here makes every table\'s jar hold more when it\'s full.',
    }],
  },
  full_floor: {
    steps: () => [{
      target: '.fx-hud__full', placement: 'top', view: 'game', padding: 4,
      title: 'New: Full-Screen Floor',
      body: 'Want to watch every table at once? This gives the floor the whole screen. SHUFFLE stays right where it is.',
    }],
  },
  hand_upgrades: {
    back: true,
    steps: () => [{
      target: '.fx-urow[data-row-id="one_pair"]', view: 'upgrades', settleMs: 200, padding: 4,
      title: 'New: Hand Upgrades',
      body: 'Hands level up by themselves now. Each one you find fills its bar, and a full bar means a bigger payout.',
    }, {
      target: '.fx-urow[data-row-id="one_pair"]', view: 'upgrades', padding: 4,
      title: 'Nothing to Buy',
      body: 'Just keep shuffling. A cash-out takes most of the tiers, and the rest stay with you.',
    }],
  },
  multi_hand: {
    steps: (s) => {
      // (It opens Table 1, so that's the table it talks about.)
      const t = s.tables[0]!;
      const hands = s.handsPerLineLimit(t.id);
      const decks = t.lines.length;
      const best = hands === 1 ? 'only the best one pays' : `only the best ${hands} pay`;
      return [{
        target: '.fx-ln', placement: 'bottom', view: 'game', scene: 'table', settleMs: 900, padding: 6,
        title: hands === 1 ? 'One Deck, One Hand' : `One Deck, ${hands} Hands`,
        body: `${ACHIEVEMENTS.line_collector!.tiers[0]} decks bought, nice! Every deck is full of poker hands, but ${best}. Let's fix that.`,
      }, {
        target: '.fx-qs__item[data-buy="multi"]', placement: 'right', view: 'game', padding: 4,
        title: 'New: Multi-Hand',
        body: `Each level pays 1 more hand on every deck at this table. You have ${decks} decks, so that's ${decks} more hands a shuffle.`
          + (t.multiHand < maxMultiHandTier(s) ? ` Next level: ${price(multiHandCost(t.multiHand))}.` : ''),
      }, {
        target: '.fx-buyall', placement: 'right', view: 'game', padding: 4,
        title: 'Buy in One Press',
        body: 'BUY ALL spends your cash on decks for this table, then Multi-Hand. Leave it alone when you\'re saving up.',
      }];
    },
  },
  chain: {
    steps: (s) => [{
      target: '.fx-combo', placement: 'top', view: 'game', padding: 6,
      title: 'New: Shuffle Chain',
      body: `Keep pressing SHUFFLE, no more than ${COMBO_CONFIG.WINDOW_MS / 1000} seconds apart. Each one in a row pays ${chainStepOf(s)} more, up to ×${COMBO_CONFIG.BASE_CAP}. Stop and it slides back down.`,
    }],
  },
  auto_shuffle: {
    back: true,
    steps: () => [{
      target: '.fx-auto', placement: 'top', view: 'game', padding: 6,
      title: 'New: Auto-Shuffle',
      body: 'Your tables shuffle by themselves now. This turns it off and on. Pressing SHUFFLE still adds extra.',
    }, {
      target: '.fx-prod[data-id="speed"]', view: 'automation', settleMs: 200, padding: 4,
      title: 'New: Control Room',
      body: 'All that runs by itself is in here. Start with Auto Speed: each level makes every table shuffle faster.',
    }, {
      target: '.fx-prod[data-id="night_safe"]', view: 'automation', padding: 4,
      title: 'While You\'re Away',
      body: `Close the game and the tables keep going. The Night Safe holds up to ${price(awayCashCap(0))} for you. Upgrade it to hold more.`,
    }, {
      target: '.fx-prod[data-id="table"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'New: More Tables',
      body: 'Time for a second table, with decks of its own. Open it, and someone will come asking for a job.',
    }],
  },
  first_charm: {
    steps: (s) => [{
      target: '.fx-lucky__auto', view: 'manage', office: 'tables', settleMs: 200, padding: 6,
      tryIt: () => s.pit.charms.some((c) => c.tableId !== null),
      title: 'Your First Lucky Charm',
      body: 'A charm only works on a table. Press AUTO-PLACE BEST and it goes where it earns the most.',
    }, {
      target: '.fx-ltable.is-on', view: 'manage', office: 'tables', settleMs: 200, padding: 4,
      title: 'Working for You',
      body: `Its hand or suit pays more here now. A table has ${LUCKY_SLOTS} slots. Moving charms is free, and you keep them for good.`,
    }],
  },
  table_types: {
    before: (s) => { s.activeTableId = fullTable(s) ?? s.activeTableId; s.markChanged(); },
    steps: (s) => [{
      target: '.fx-prod[data-id="table_upgrade"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'New: Upgrade a Table',
      body: `Table ${fullTable(s) ?? s.activeTableId} is full! Now pick one hand or suit to pay extra there, like a Flush Table.`,
    }, {
      target: '.fx-prod[data-id="table_upgrade"]', view: 'shop', padding: 4,
      title: 'What It Costs You',
      body: 'The table goes back to 1 deck but keeps its other upgrades. Fill it again to upgrade it again.',
    }],
  },
  talent_map: {
    before: () => { selectTalent('more_tables'); },
    back: true,
    steps: () => [{
      target: '.fx-tl__view', view: 'manage', office: 'talents', settleMs: 200, padding: 4,
      title: 'New: The Talent Map',
      body: '52 talents, one for every card in the deck. Drag to look around, and pinch or scroll to zoom. The suits up top jump to each corner.',
    }, {
      target: '.fx-tl__entry', view: 'manage', office: 'talents', padding: 4,
      title: 'Pick Anything',
      body: 'Tap a card, even a far one. This shows the cheapest way to it, and LEARN takes you all the way there.',
    }],
  },
  kings: {
    before: (s) => { selectTalent(kingsLearned(s)[0] ?? 'conductor'); },
    back: true,
    steps: () => [{
      target: '.fx-tl__entry', view: 'manage', office: 'talents', settleMs: 200, padding: 4,
      title: 'Your First King',
      body: 'Kings change the rules, and each has a catch. Only one works at a time. Pick who works next, here or on the Cash Out page, and they swap when you cash out.',
    }],
  },
  first_chip: {
    before: () => { selectTalent('more_tables'); },
    back: true,
    steps: (s) => [{
      target: '.fx-tl__node[data-talent="more_tables"]', view: 'manage', office: 'talents', settleMs: 200, padding: 10,
      title: 'Spend Your First Chip',
      body: 'New run, and you have platinum to spend! Each card is a talent. Start with this one.',
    }, {
      target: '.fx-tl__learn[data-learn="more_tables"]', view: 'manage', office: 'talents', padding: 6,
      tryIt: () => perkLevel(s.angel.levels, 'more_tables') > 0,
      title: 'Press LEARN',
      body: `It costs 1 chip and makes room for ${tableCapAt(1)} tables, not ${tableCapAt(0)}, in every run.`,
    }, {
      target: '.fx-tl__book', view: 'manage', office: 'talents', padding: 2,
      title: 'Talents Are for Good',
      body: 'No cash-out takes them away. Drag the map to look ahead, and tap any card to see the way to it.',
    }],
  },
  bounties: {
    steps: () => [{
      target: `.fx-prod[data-id="bounty_${BOUNTY_IDS[0]}"]`, view: 'challenges', settleMs: 200, padding: 4,
      title: 'New: Run Bounties',
      body: `Big goals that pay extra platinum: ${BOUNTY_CHIPS} chip a tier, up to ${BOUNTY_TIERS * BOUNTY_CHIPS} a run. They count by themselves.`,
    }, {
      target: '.fx-desk__main', view: 'manage', office: 'cash', settleMs: 200, padding: 6,
      title: 'Paid When You Cash Out',
      body: 'Those chips wait here until you cash out. Then the goals start again.',
    }],
  },
  stay_or_go: {
    steps: (s) => [{
      target: '.fx-desk__main', view: 'manage', office: 'cash', settleMs: 200, padding: 6,
      title: 'New: Cash Out or Stay',
      body: `Every hand found! Cash out now for ${s.platinumPending} chip${s.platinumPending === 1 ? '' : 's'}, or stay and earn 1 more each time you find them all again.`,
    }],
  },
  daily_wanted: {
    back: true,
    steps: () => [{
      target: '.fx-wanted__top', view: 'daily', settleMs: 200, padding: 4,
      title: 'New: The WANTED Board',
      body: `${WANTED_HANDS} poker hands go up here every day. Find them all before midnight for ${price(WANTED.reward)}. Just keep shuffling!`,
    }],
  },
  two_books: {
    steps: () => [{
      target: '.fx-goal', placement: 'top', view: 'game', padding: 4,
      title: 'New: Two Books a Run',
      body: `You're good at this, so the bar goes up. To cash out you now need every hand found twice, and ${CASH_OUT_TABLES} tables.`,
    }],
  },
  house_rules: {
    steps: (s) => {
      const target = `.fx-prod[data-id="rule_${RULE_IDS.find((id) => !ruleBeaten(s, id)) ?? RULE_IDS[0]}"]`;
      return [{
        target, view: 'challenges', settleMs: 200, padding: 4,
        title: 'New: House Rules',
        body: 'Want a harder run? Play all of it under one rule. You can\'t lose, and you can drop the rule any time.',
      }, {
        target, view: 'challenges', padding: 4,
        title: 'Cash Out to Beat It',
        body: `Find every hand once and cash out. That pays ${RULE_CHIPS} extra platinum, plus the reward on the card for good.`,
      }];
    },
  },
  challenges: {
    steps: (s) => [{
      target: '.fx-shelf--trials .fx-prod', view: 'challenges', settleMs: 200, padding: 4,
      title: 'New: Challenges',
      body: 'Press START and play 3 minutes under its rule. Reach the goal and the reward is yours for good. Losing is free.',
    }, ...(s.staffMet.pit ? [{
      target: '.fx-shelf--trials', view: 'challenges', padding: 4,
      title: 'Open for Good',
      body: 'This tab stays open in every run from now on. My jobs on the floor are separate.',
    } satisfies Step] : [])],
  },
  daily_push: {
    back: true,
    steps: () => [{
      target: '.fx-push__missions', view: 'daily', settleMs: 200, padding: 4,
      title: 'New: Today\'s Push',
      body: `${PUSH.tables} tables! Let's chase 52! together, every day. These three missions take about 10 minutes.`,
    }, {
      target: '.fx-push__shelf > .fx-tagbox--green', view: 'daily', padding: 4,
      title: 'The Whole Casino Races',
      body: `Finish all three and your tables shuffle ${PUSH.boost}× as fast for 24 hours, even while you're away.`,
    }, {
      target: '.fx-push__shelf > .fx-tagbox--mint', view: 'daily', padding: 4,
      title: 'Come Back Tomorrow',
      body: 'Every day you finish makes you 1% faster for good. New missions come at midnight, and a missed day costs nothing.',
    }],
  },
  bonus_runs: {
    steps: () => [{
      target: '.fx-bonus__shelf', view: 'bonus', settleMs: 200, padding: 4,
      title: 'New: Bonus Runs',
      body: `${BONUS_TABLES} tables! Take a night off at a second casino. Pick a boost, a handicap, a goal and a reward.`,
    }, {
      target: '.fx-bonus__go', view: 'bonus', padding: 4,
      title: 'Nothing to Lose',
      body: 'Your own casino keeps dealing while you\'re out. Win, and the reward comes home with you.',
    }],
  },
  one_table: {
    steps: (s) => [{
      target: '.fx-shelf--onetable .fx-prod', view: 'challenges', settleMs: 200, padding: 4,
      title: 'One-Table Challenges',
      body: `One hand, one table, ${HAND_TRIAL_SHUFFLES} shuffles. Win, and that hand pays more for good. `
        + (tableUpgradeKnown(s) ? 'Sit at a table made for it first.' : 'Sit at your best table first.'),
    }],
  },
  payouts: {
    back: true,
    // (Table 1 has the lowest prices.)
    before: (s) => { s.activeTableId = s.tables[0]!.id; s.markChanged(); },
    steps: (s) => [{
      target: '.fx-prod[data-id="full_house"]', view: 'shop', settleMs: 200, padding: 4,
      title: 'New: Payout Upgrades',
      body: `${PAYOUT_TABLES} tables open! Pick Flush, Straight or Full House to pay more at a table. One hand per table, for the whole run.`,
    }, {
      target: '.fx-prod[data-id="full_house"]', view: 'shop', padding: 4,
      title: `Build It Up to ${timesText(PAYOUT_STEPS[PAYOUT_LEVELS]!)}`,
      body: `Each of the ${PAYOUT_LEVELS} levels pays more and costs more. Table ${s.tables[0]!.id} is the cheapest place to start.`,
    }],
  },
  automation: {
    steps: (s) => [{
      target: '.fx-auto-desk--staff', view: 'automation', settleMs: 200, padding: 6,
      title: 'New: Automation',
      // Tip Runs usually comes first, long before anything that buys.
      body: (autoOwned(s, 'tips') ? 'Full tip jars empty themselves now. ' : 'Your staff do this job for you now. ') +
        'Switch it off here any time.' +
        (autoBuys(s) ? ' Level 2 works while you\'re away.' : ''),
    }],
  },
  auto_buy: {
    steps: () => [{
      target: '.fx-autobuy', placement: 'right', view: 'game', padding: 4,
      title: 'New: Auto-Buy Switches',
      body: 'We spend your cash on the tables now. Saving up? Switch that off here, for one table or all of them.',
    }],
  },
  talent_reset: {
    steps: () => [{
      target: '.fx-tl__reset', view: 'manage', office: 'talents', settleMs: 200, padding: 6,
      title: 'New: Reset Your Talents',
      body: `Changed your mind? For ${TALENT_RESET_FEE} platinum, this unlearns every talent and gives back what you paid.`,
    }],
  },
  moving_day: {
    steps: () => [{
      target: '.fx-desk__move', view: 'manage', office: 'cash', settleMs: 200, padding: 6,
      title: 'New: Bring a Table',
      body: `Pick a table to take to your next run, decks and all. It comes along if the cash-out pays ${KEEP_TABLE_CHIPS} platinum or more.`,
    }],
  },
  charm_forge: {
    steps: () => [{
      target: '.fx-forge', view: 'manage', office: 'charms', settleMs: 200, padding: 6,
      title: 'New: The Charm Forge',
      body: `Melt ${FORGE_COST} spare charms of one rarity into 1 better one. Charms on a table are safe.`,
    }],
  },
};

function play(state: GameState, id: IntroId): void {
  const intro = WORDS[id];
  intro.before?.(state);
  const steps = intro.steps(state).map((s, i): TutorialStep => ({ ...s, id: `${id}-${i + 1}` }));
  new Tutorial(steps, teacher(state, TEACHER[id]), { onDone: () => {
    markIntroSeen(state, id);
    if (intro.back) document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
  } }).start();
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
    body: 'The outlined cards scored. Only the best hands in each deck pay: one to start with, more as you upgrade.',
  }, {
    id: 'count-found', target: '.fx-cprog__count', view: 'hands', settleMs: 200, padding: 6,
    phone: { target: '.view--hands .fx-shelf' },
    title: 'Found Hands',
    body: 'Any five cards in a row that make a hand are found, paid or not. This book adds each different one once.',
  }], 'casino', { onDone: () => {
    document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: { view: 'game' } }));
  } }).start();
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
    [state.staff.floor, 'Floor Manager', () => startFloorManagerTour(state, true)],
    intro('missions'),
    [state.staff.floor && state.fmLessons.hot, 'Hot tables', lesson('hot')],
    [rushUnlocked(state) && state.fmLessons.popularity, 'Popularity and Rush Hour', lesson('popularity')],
    [state.staff.floor && state.fmLessons.visitors, 'Visitors', lesson('visitors')],
    intro('full_floor'), intro('tip_jar'),
    intro('challenges'), intro('daily_wanted'), intro('one_table'), intro('daily_push'), intro('bonus_runs'),
    [state.staff.pit, 'Pit Boss', () => startPitBossTour(state, true)],
    [state.staff.pit, INTROS.jackpot.name, () => play(state, 'jackpot')],
    intro('hand_upgrades'),
    intro('first_charm'),
    intro('payouts'),
    [state.platinumUnlocked, 'Cashing out and the talent tree', () => startCashOutTour(state, true)],
    intro('talent_map'), intro('kings'), intro('talent_reset'),
    intro('bounties'), intro('stay_or_go'), intro('two_books'), intro('house_rules'), intro('table_types'),
    [payTablesUnlocked(state), 'Pay tables', () => startPayTableTour(state, true)],
    intro('automation'), intro('auto_buy'), intro('moving_day'), intro('charm_forge'),
  ];
  // In a bonus run, only what's on that floor: the rest is back home.
  if (state.bonusRun) {
    const here = ['The basics', 'Scored and found hands', 'Floor Manager', 'Hot tables', 'Popularity and Rush Hour', 'Visitors',
      ...(['multi_hand', 'chain', 'auto_shuffle', 'full_floor'] as const).map((id) => INTROS[id].name)];
    return { helps: all.filter(([open, name]) => open && here.includes(name)).map(([, name, replay]) => ({ name, replay })), more: false };
  }
  const helps = all.filter(([open]) => open).map(([, name, replay]) => ({ name, replay }));
  return { helps, more: helps.length < all.length };
}
