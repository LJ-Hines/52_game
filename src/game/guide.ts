/**
 * The guided "NEXT STEP" path — a light hand-hold through the first hours.
 *
 * One ordered list of steps that runs across cash-outs: a step done in any run
 * stays done (state.guideDone), and the goal card shows the first one that isn't.
 *
 *  - Run 1 teaches the loop: SHUFFLE, Multi-Hand, Auto-Shuffle, then table by table
 *    up to the Pit Boss (6 tables, all a first run holds). Every table goes the same
 *    way round, as the prices do (see roundMarkup in tables.ts): open it, fill its
 *    first decks and buy its Multi-Hand in turns, add a round of decks to Table 1,
 *    open the next. Cashing out for the first time finishes these lessons.
 *  - Later runs carry on from there: the talents, tables 7 to 10, the payout
 *    upgrades, the first table upgrade, the Casino Manager and the next cash-outs.
 *    A cash-out closes all tables but one, so a step that needs more of them than
 *    are open counts the tables on the way back up.
 *
 * What can be told from the save counts as done without having been noted, so older
 * saves land on the right step, and a player who skips ahead (a lucky Royal Flush
 * buys Auto-Shuffle early) never gets stuck on a step behind them.
 *
 * Steps this run can't do (no room for the table, a House Rule) are passed over until
 * one that can. With nothing left to do, the card shows the run's own goal, finding
 * every hand and cashing out, so the path never runs out.
 */
import { COMBO_CONFIG } from './combo';
import { chainStepOf } from './comboLapse';
import { ECONOMY } from './economy';
import type { Purchases } from './purchase';
import { LESSONS, LESSON_IDS } from './floorManager';
import { maxMultiHandTier } from './sets';
import type { GameState } from './state';
import { ACHIEVEMENTS, achievementInputs } from './achievements';
import { ANGEL_UPGRADES, angelUpgradeCost, perkLevel, tableUpgradesOpen } from './angelPrestige';
import { collectionTotals } from './handCollection';
import { CHALLENGE_TABLES, DECKS_PER_ROUND, PAYOUT_LEVELS, PAYOUT_STEPS, PAYOUT_TABLES, ROTATION_ROUND, TABLE_DECK_COUNT } from './tables';
import { RULES, RULE_CHIPS, ruleBlocksMultiHand, ruleOn } from './houseRules';
import { payoutTables } from './talentFx';
import { STAFF_ROLES, handUpgradesOn, staffRuledOut, staffTablesNeeded } from './visitors';
import { timesText } from './casinos';
import { MYSTERY_NAME, andTables, multiHandKnown, newTablesKnown, openMoreTables, payoutsKnown, staffKnown, tableUpgradeKnown } from './mysteries';
import { formatMoney } from '../utils/format';

/** Where clicking the goal card takes the player. */
export type GuideLink = 'shop' | 'achievements' | 'talents' | 'hands' | 'cashout' | null;

export interface GuideStep {
  id: string;
  /** Short line on the card. */
  text: string;
  /** Longer "why" for the tooltip. */
  hint: string;
  /** 0..1 */
  pct: number;
  link: GuideLink;
  /** The talent a 'talents' link opens at. */
  talent?: string;
  /** What `pct` measures, where the text doesn't say it: cash saved up, or a count. */
  cost?: number;
  count?: [have: number, goal: number];
}

export interface GuideView extends GuideStep {
  /** Steps done so far plus one. Never goes down, but for the run's own goal below. */
  n: number;
  /** What the card is headed: the step's number, or the run it's a goal for. */
  label: string;
}

interface StepDef {
  id: string;
  done: (s: GameState, p: Purchases) => boolean;
  view: (s: GameState, p: Purchases) => Omit<GuideStep, 'id'>;
  /** Open tables it takes. With fewer, the card counts the way back up to them. */
  needs?: number;
  /** Can't be done right now, so the card passes it over. */
  blocked?: (s: GameState, p: Purchases) => boolean;
  /** Platinum to spend: goes before everything else. */
  first?: boolean;
}

const runsDone = (s: GameState): number => s.angel.cashOuts ?? 0;
/** The first cash-out finishes everything run 1 teaches. */
const taught = (s: GameState): boolean => runsDone(s) > 0;
/** The most tables this player is known to have had, in any run. */
const mostTables = (s: GameState): number => Math.max(
  s.tables.length,
  s.staffMet.floor ? staffTablesNeeded(s, 'floor') : 0,
  s.staffMet.pit ? staffTablesNeeded(s, 'pit') : 0,
  s.staffMet.casino ? staffTablesNeeded(s, 'casino') : 0,
);
/** Cash-outs that are steps of the path. The floor holds the Casino Manager's 10 tables by the third run. */
const PATH_RUNS = 3;

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const cashPct = (s: GameState, cost: number): number => clamp01(cost > 0 ? s.cash / cost : 1);
const roman = (n: number): string => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n] ?? String(n);

/** Before Auto-Shuffle: done once the step's own test passes, or once the
 *  player is past this stage altogether. */
const pastEarly = (s: GameState): boolean => taught(s) || s.shop.autoShuffleUnlocked || s.tables.length > 1;
const t1 = (s: GameState) => s.tables[0]!;
const maxMH = (s: GameState): number => Math.max(0, ...s.tables.map((t) => t.multiHand));

/** Decks a new table gets straight away, before the price jumps to go with a newer table. */
const FIRST_DECKS = 1 + DECKS_PER_ROUND * ROTATION_ROUND;
/** Decks a new table gets before its first Multi-Hand. */
const HALF_DECKS = 1 + DECKS_PER_ROUND;
/** Decks Table 1 gets between its second and third Multi-Hand (it takes 6 to unlock Multi-Hand). */
const EARLY_DECKS = 8;
/** Multi-Hand levels a new table gets before the next one, never two in a row. */
const FIRST_MULTI_HAND = 3;

/** What a step that fills a table shows: the next deck, or the shuffles that
 *  raise the deck cap when the table is at it. */
function deckView(s: GameState, p: Purchases, index: number, goal: number, hint: string): Omit<GuideStep, 'id'> {
  const t = s.tables[index]!;
  const have = t.lines.length;
  if (have > s.maxLines) {
    const tier = s.achievementTiers['shuffle_master'] ?? 0;
    const need = ACHIEVEMENTS.shuffle_master!.tiers[tier] ?? 0;
    return {
      text: `Shuffle ${need.toLocaleString('en-US')} times to raise the deck cap`,
      hint: `Table ${t.id} is at its deck cap (${have} decks). Shuffle Master ${roman(tier + 1)} lets it hold 5 more.`,
      pct: need ? achievementInputs(s).totalShuffles / need : 1, link: 'achievements', count: [achievementInputs(s).totalShuffles, need],
    };
  }
  return {
    text: `Grow Table ${t.id} to ${goal} decks (${have}/${goal})`,
    hint: `${hint}Next deck: ${formatMoney(p.deckCost(t.id))}.`,
    pct: have / goal, link: 'shop',
  };
}

/** The first table upgrade joins the path just before this table. */
const FIRST_UPGRADE_BEFORE = 9;
/** Once the talent is learned: fill a table and upgrade it. */
function firstUpgrade(s: GameState): StepDef[] {
  const done = (st: GameState): boolean => (st.achievementTiers['casino_owner'] ?? 0) >= 1 || st.totalCharms() > 0;
  const blocked = (st: GameState): boolean => !tableUpgradesOpen(st.angel.levels);
  // Tables first: filling one costs more than opening the next few.
  const needs = Math.min(FIRST_UPGRADE_BEFORE - 1, s.tableCap);
  const fullest = (st: GameState) => st.tables.reduce((a, b) => b.lines.length > a.lines.length ? b : a);
  return [
    { id: 'fill_52', needs, blocked, done: (st) => done(st) || fullest(st).lines.length >= TABLE_DECK_COUNT, view: (st, p) => {
      const t = fullest(st);
      return {
        text: `Fill Table ${t.id} to ${TABLE_DECK_COUNT} decks (${t.lines.length}/${TABLE_DECK_COUNT})`,
        hint: `Then you can upgrade it. Next deck: ${formatMoney(p.deckCost(t.id))}.`,
        pct: t.lines.length / TABLE_DECK_COUNT, link: 'shop',
      };
    } },
    { id: 'upgrade_1', needs, blocked, done, view: (st, p) => {
      const t = fullest(st);
      const cost = p.tableUpgradeCostFor(t.id);
      return {
        text: `Upgrade Table ${t.id} (${formatMoney(cost)}) and pick its type`,
        hint: 'It earns more, and one poker hand or suit pays extra there: a Flush Table, a Spades Table and so on.',
        pct: cashPct(st, cost), link: 'shop',
      };
    } },
  ];
}

/** What to buy on the way to more tables. */
const nextTable = (s: GameState, p: Purchases): string => s.shop.autoShuffleUnlocked
  ? `Next: Table ${s.tables.length + 1} (${formatMoney(p.canBuyTable().cost)}).`
  : `Next: Auto-Shuffle (${formatMoney(ECONOMY.autoShuffleUnlockPrice)}). New tables need it.`;

/** On the way back up to `goal` tables after a cash-out. */
function rebuildView(s: GameState, p: Purchases, goal: number, text: string): Omit<GuideStep, 'id'> {
  const have = s.tables.length;
  return {
    text: `${text} (${have} of ${goal} tables open)`,
    hint: `Your steps carry on from your last run. ${nextTable(s, p)}`,
    pct: have / goal, link: 'shop',
  };
}

/** `table_7` takes 6 tables, but it's the 7th the player is after. */
const rebuildGoal = (d: StepDef): number => /^table_\d+$/.test(d.id) ? Number(d.id.slice('table_'.length)) : d.needs ?? 0;
const REBUILD_TEXT: Record<string, string> = {
  pit_boss: 'Hire the Pit Boss',
  pit_win: 'Finish a job for the Pit Boss',
  doubler: 'Buy a payout upgrade',
  fill_52: `Fill a table to ${TABLE_DECK_COUNT} decks`,
  upgrade_1: 'Upgrade a table',
  casino_mgr: 'Hire the Casino Manager',
};
const rebuildText = (id: string): string => REBUILD_TEXT[id] ?? `Open Table ${id.slice('table_'.length)}`;

/** Steps this run's House Rule leaves no way to finish. */
function ruledOut(s: GameState, id: string): boolean {
  if (!s.house.active) return false;
  if (id === 'floor_mgr') return staffRuledOut(s, 'floor');
  if (['pit_boss', 'pit_win'].includes(id)) return staffRuledOut(s, 'pit');
  if (id === 'casino_mgr') return staffRuledOut(s, 'casino');
  if (id.startsWith('mh_')) return ruleBlocksMultiHand(s);
  if (id.startsWith('decks_') || id.startsWith('round_')) return ruleOn(s, 'short_stack');
  return ruleOn(s, 'short_stack') && ['fill_52', 'upgrade_1'].includes(id);
}

function steps(s: GameState): StepDef[] {
  const out: StepDef[] = [];
  const more = ANGEL_UPGRADES.more_tables!;
  const moreTables = (st: GameState): Omit<GuideStep, 'id'> => {
    const cost = angelUpgradeCost(more, perkLevel(st.angel.levels, more.id));
    return {
      text: `Learn ${more.name} in the Talent Ledger (${cost} platinum chip${cost === 1 ? '' : 's'})`,
      hint: `Your floor holds ${st.tableCap} tables. This makes room for 2 more, in every run.`,
      pct: 1, link: 'talents', talent: more.id,
    };
  };
  const talent = (id: string, def: { id: string }, done: StepDef['done'], view: StepDef['view']): void => {
    out.push({ id, first: true, done, blocked: (st, p) => !taught(st) || !p.canBuyAngelUpgrade(def.id).ok, view });
  };
  /** Room for 2 more tables. After the 10 the Casino Manager needs, it's the player's call. */
  const learnMoreTables = (level: number): void => talent(`more_tables_${level}`, more,
    (st) => perkLevel(st.angel.levels, more.id) >= level, moreTables);
  const early = (id: string, done: (s: GameState) => boolean, view: StepDef['view']): void => {
    out.push({ id, done: (st) => pastEarly(st) || done(st), view });
  };

  // ── First half hour: learn the loop, grow Table 1, save for Auto ──
  early('shuffle_25', (st) => st.stats.totalShuffles >= 25, (st) => ({
    text: `Press SHUFFLE 25 times (${Math.min(25, st.stats.totalShuffles)}/25)`,
    hint: 'Every deck deals itself into poker hands. Pairs and better pay cash. SPACE shuffles too.',
    pct: st.stats.totalShuffles / 25, link: null,
  }));
  early('deck_2', (st) => st.stats.totalLinesBought >= 1 || t1(st).lines.length >= 2, (st, p) => {
    const cost = p.deckCost(t1(st).id);
    return {
      text: `Buy a second deck for Table 1 (${formatMoney(cost)})`,
      hint: 'More decks = more hands every shuffle. BUY DECK is at the table and in the Quick Shop.',
      pct: cashPct(st, cost), link: 'shop',
    };
  });
  early('sm_1', (st) => (st.achievementTiers['shuffle_master'] ?? 0) >= 1, (st) => {
    const need = ACHIEVEMENTS.shuffle_master!.tiers[0]!;
    const have = achievementInputs(st).totalShuffles;
    return {
      text: `Shuffle ${need} times to raise the deck cap (${Math.min(need, have)}/${need})`,
      hint: 'Shuffle Master achievements let each table hold more decks.',
      pct: have / need, link: 'achievements',
    };
  });
  early('lc_1', (st) => (st.achievementTiers['line_collector'] ?? 0) >= 1, (st, p) => {
    const need = ACHIEVEMENTS.line_collector!.tiers[0]!;
    const have = Math.min(need, st.stats.totalLinesBought);
    return {
      text: `Buy ${need} decks to unlock a mystery upgrade (${have}/${need})`,
      hint: `Something new opens in the Shop, and it earns a lot. Next deck: ${formatMoney(p.deckCost(t1(st).id))}.`,
      pct: have / need, link: 'shop',
    };
  });
  early('mh_1', (st) => maxMH(st) >= 1, (st, p) => {
    const cost = p.multiHandCostFor(t1(st).id);
    return {
      text: `Buy Multi-Hand for Table 1 (${formatMoney(cost)})`,
      hint: 'Each deck scores 2 hands every shuffle instead of 1. Roughly doubles your income.',
      pct: cashPct(st, cost), link: 'shop',
    };
  });
  early('chain', (st) => st.shop.comboUnlocked, (st) => {
    const cost = ECONOMY.comboUnlockPrice;
    return {
      text: `Unlock the Shuffle Chain (${formatMoney(cost)})`,
      hint: `Shuffle again within 3 seconds and each shuffle in a row pays ${chainStepOf(st)} more, up to ×${COMBO_CONFIG.BASE_CAP}. Stop and it slides back down.`,
      pct: cashPct(st, cost), link: 'shop',
    };
  });
  /** Table 1's Multi-Hand up to `goal`. */
  const earlyMultiHand = (goal: number): void => early(`mh_${goal}`, (st) => maxMH(st) >= goal, (st, p) => {
    const cost = p.multiHandCostFor(t1(st).id);
    return {
      text: `Multi-Hand ${roman(t1(st).multiHand + 1)} for Table 1 (${formatMoney(cost)})`,
      hint: 'Each level scores one more hand per deck, every shuffle.',
      pct: cashPct(st, cost), link: 'shop',
    };
  });
  earlyMultiHand(2);
  early(`decks_${EARLY_DECKS}`, (st) => st.tables.some((t) => t.lines.length >= EARLY_DECKS),
    (st, p) => deckView(st, p, 0, EARLY_DECKS, ''));
  earlyMultiHand(3);
  early('decks_11', (st) => st.tables.some((t) => t.lines.length >= FIRST_DECKS),
    (st, p) => deckView(st, p, 0, FIRST_DECKS, ''));
  early('mh_5', (st) => maxMH(st) >= Math.min(5, maxMultiHandTier(st)), (st, p) => {
    const cost = p.multiHandCostFor(t1(st).id);
    return {
      text: `Max out Multi-Hand on Table 1 (${t1(st).multiHand}/5)`,
      hint: `Six hands per deck before you go idle. Next tier: ${formatMoney(cost)}.`,
      pct: cashPct(st, cost), link: 'shop', cost,
    };
  });
  out.push({ id: 'auto', done: (st) => taught(st) || st.shop.autoShuffleUnlocked, view: (st) => {
    const cost = ECONOMY.autoShuffleUnlockPrice;
    return {
      text: `Unlock Auto-Shuffle (${formatMoney(cost)})`,
      hint: 'Every table shuffles itself, even while you are away. It also opens something new on the casino floor.',
      pct: cashPct(st, cost), link: 'shop',
    };
  } });

  // ── Building the casino floor, up to the Pit Boss ──
  const openTable = (n: number, hint: string): void => {
    // The talent that made room for it may have been taken back since.
    const relearn = (st: GameState, p: Purchases): boolean => n > st.tableCap && !st.house.active && p.canBuyAngelUpgrade(more.id).ok;
    out.push({ id: `table_${n}`, needs: Math.min(n - 1, s.tableCap), done: (st) => mostTables(st) >= n, blocked: (st, p) => n > st.tableCap && !relearn(st, p), view: (st, p) => {
      if (relearn(st, p)) return moreTables(st);
      const cost = p.canBuyTable().cost;
      return { text: `Open Table ${n} (${formatMoney(cost)})`, hint, pct: cashPct(st, cost), link: 'shop' };
    } });
  };
  // The path is the same length for everyone: Staff Contracts only brings them sooner.
  const pitAt = STAFF_ROLES.pit.tablesNeeded;
  const floorAt = Math.max(2, staffTablesNeeded(s, 'floor'));
  /** The Floor Manager opens something at table `n`. */
  const news = (n: number): string => s.staff.floor && LESSON_IDS.some((l) => LESSONS[l] === n && !s.fmLessons[l])
    ? ' The Floor Manager has something new to show you there.' : '';

  out.push({ id: 'speed_1', done: (st) => taught(st) || st.shop.autoShuffleSpeedTier >= 1, view: (st, p) => {
    const cost = p.canBuySpeed().cost;
    return { text: `Buy Auto Speed I (${formatMoney(cost)})`, hint: 'Auto-Shuffle runs 28% faster on every table.', pct: cashPct(st, cost), link: 'shop' };
  } });
  openTable(2, 'A second table with its own decks and upgrades. Buy it in the Shop or click the empty spot on the floor.');
  out.push({ id: 'floor_mgr', done: (st) => st.staffMet.floor || st.staff.floor, view: (st) => ({
    text: st.tables.length >= floorAt ? 'Hire the Floor Manager: click the job applicant' : `Open Table ${floorAt} to hire a Floor Manager`,
    hint: 'A job applicant walks onto the floor once you have 2 tables. Hire them to see what they bring.',
    pct: st.visitor?.kind === 'applicant_floor' ? 1 : 0.5, link: null,
  }) });
  /** Between table `n` and the next one. Each step is over once the next table
   *  is open, so a player who goes their own way is never sent back. */
  const deckStep = (n: number, goal: number): void => {
    out.push({ id: `decks_t${n}_${goal}`, done: (st) => taught(st) || st.tables.length > n || (st.tables[n - 1]?.lines.length ?? 0) >= goal,
      view: (st, p) => deckView(st, p, n - 1, goal, 'A new table starts with cheap decks. Pick the table with ◀ TABLE ▶ in the Quick Shop. ') });
  };
  const multiHandStep = (n: number, level: number): void => {
    out.push({ id: `mh_t${n}_${level}`, done: (st) => taught(st) || st.tables.length > n || (st.tables[n - 1]?.multiHand ?? 0) >= level, view: (st, p) => {
      const t = st.tables[n - 1]!;
      const cost = p.multiHandCostFor(t.id);
      return {
        text: `Multi-Hand ${roman(t.multiHand + 1)} for Table ${t.id} (${formatMoney(cost)})`,
        hint: `Every table buys its own Multi-Hand. Table ${t.id} has ${t.multiHand} of the ${FIRST_MULTI_HAND} levels it needs before the next table.`,
        pct: cashPct(st, cost), link: 'shop',
      };
    } });
  };
  /** Table 1's round of decks that comes with table `n`: first run only. Later
   *  runs know the way round, and get to their tables faster without it. */
  const growOldTable = (n: number): void => {
    const goal = 1 + DECKS_PER_ROUND * (n + 1);
    out.push({ id: `round_${n}`, done: (st) => taught(st) || st.tables.length > n || (st.tables.length === n && t1(st).lines.length >= goal),
      view: (st, p) => deckView(st, p, 0, goal, n === 2
        ? 'Decks come in rounds of 5. The price jumps with each new round, so one round goes with each new table. '
        : `Back to your first table for a round of 5. Its decks cost a little less than the same ones on Table 2. `) });
  };
  /** One more tier with every table, as their prices climb together. */
  const autoSpeed = (tier: number): void => {
    out.push({ id: `speed_${tier}`, done: (st) => taught(st) || st.shop.autoShuffleSpeedTier >= tier, view: (st, p) => {
      const cost = p.canBuySpeed().cost;
      return { text: `Auto Speed ${roman(st.shop.autoShuffleSpeedTier + 1)} (${st.shop.autoShuffleSpeedTier}/${tier})`, hint: `Faster shuffles on every table. Next tier: ${formatMoney(cost)}.`, pct: cashPct(st, cost), link: 'shop', cost };
    } });
  };
  /** Everything that comes with table `n`, before the next one: its Multi-Hand
   *  levels take turns with the decks and Auto Speed. */
  const growTable = (n: number): void => {
    deckStep(n, HALF_DECKS);
    multiHandStep(n, 1);
    deckStep(n, FIRST_DECKS);
    autoSpeed(n + 1);
    multiHandStep(n, 2);
    growOldTable(n);
    multiHandStep(n, FIRST_MULTI_HAND);
  };
  growTable(2);
  openTable(3, `Each new table costs more, but its decks start cheap again.${news(3)}`);
  for (let n = 4; n <= pitAt; n++) {
    growTable(n - 1);
    openTable(n, n === pitAt && !staffRuledOut(s, 'pit')
      ? s.staffMet.pit ? `At ${pitAt} tables your Pit Boss comes back, with new jobs for you.`
        : `At ${pitAt} tables a Pit Boss applies for the job. Hire them to unlock some of the mystery upgrades in the Shop.`
      : `Then the same again: its first decks, its Multi-Hand, and more decks for Table 1.${news(n)}`);
  }
  const pitTables = Math.min(s.tableCap, staffTablesNeeded(s, 'pit'));
  out.push({ id: 'pit_boss', needs: pitTables, done: (st) => st.staffMet.pit || st.staff.pit, view: (st) => ({
    text: 'Hire the Pit Boss: click the job applicant',
    hint: 'A job applicant walks onto the floor and waits there until you hire them.',
    pct: st.visitor?.kind === 'applicant_pit' ? 1 : 0.5, link: null,
  }) });
  out.push({ id: 'pit_win', needs: pitTables, done: (st) => st.pit.completed >= 1, view: () => ({
    text: 'Click the Pit Boss and finish one of his jobs',
    hint: 'Pit Boss Jobs win you reward boxes with Lucky Charms. Lucky Slots in the Shop hold more charms per table.',
    pct: 0, link: null,
  }) });
  /** The first payout upgrade, on Table 1 where it's cheapest. */
  const firstPayout = (): void => {
    out.push({ id: 'doubler', needs: payoutTables(s), blocked: (st) => payoutTables(st) > st.tableCap, done: (st) => st.tables.some((t) => t.doubler), view: (st, p) => {
      const cost = p.doublerCostFor('Full House', t1(st).id);
      return {
        text: `Buy a payout upgrade for Table 1 (${formatMoney(cost)})`,
        hint: `Pick a hand: Flush, Straight or Full House. Each level makes it pay more at that table, from ${timesText(PAYOUT_STEPS[1]!)} up to ${timesText(PAYOUT_STEPS[PAYOUT_LEVELS]!)}.`,
        pct: cashPct(st, cost), link: 'shop',
      };
    } });
  };
  // ── Later runs: tables 7 to 10 and the Casino Manager ──
  const casinoAt = staffTablesNeeded(s, 'casino');
  const laterTable = (n: number): void => {
    openTable(n, n === casinoAt && !staffRuledOut(s, 'casino')
      ? `At ${casinoAt} tables the Casino Manager applies for a job. Hire them to find out what they do.`
      : n === PAYOUT_TABLES && !payoutsKnown(s) ? 'Something new opens in the Shop with this one.'
      : n === CHALLENGE_TABLES && !s.challengesOpen ? 'It unlocks the Challenges tab, for good.'
        : 'Every table you add earns on every shuffle. Give it decks and Multi-Hand.');
  };
  /** Finishing run `n`: steps of the path while it lasts, and the goal of every run after. */
  const finish = (n: number): void => {
    out.push({ id: `find_hands_${n}`, done: (st) => runsDone(st) >= n || (runsDone(st) === n - 1 && st.handsComplete), view: findHands, blocked: (st) => runsDone(st) !== n - 1 });
    out.push({ id: `cash_out_${n}`, done: (st) => runsDone(st) >= n, view: cashOut, blocked: (st) => runsDone(st) !== n - 1 });
  };

  finish(1);
  learnMoreTables(1);
  const keepAuto = ANGEL_UPGRADES.head_start!;
  talent('auto_talent', keepAuto, (st) => perkLevel(st.angel.levels, keepAuto.id) > 0, () => ({
    text: `Learn ${keepAuto.name} in the Talent Ledger (${angelUpgradeCost(keepAuto, 0)} platinum chip)`,
    hint: 'Auto-Shuffle comes on now, and every new run starts with it on. No need to buy it again.',
    pct: 1, link: 'talents', talent: keepAuto.id,
  }));
  const hands = ANGEL_UPGRADES.hand_upgrades!;
  talent('hand_talent', hands, (st) => handUpgradesOn(st), () => {
    const cost = angelUpgradeCost(hands, 0);
    return {
      text: `Learn ${hands.name} in the Talent Ledger (${cost} platinum chip${cost === 1 ? '' : 's'})`,
      hint: 'The more you find of a hand, the more it pays, in every run.',
      pct: 1, link: 'talents', talent: hands.id,
    };
  });
  laterTable(PAYOUT_TABLES);
  firstPayout();
  laterTable(8);
  finish(2);
  learnMoreTables(2);
  const upgrades = ANGEL_UPGRADES.table_upgrades!;
  talent('table_talent', upgrades, (st) => tableUpgradesOpen(st.angel.levels), () => ({
    text: `Learn ${upgrades.name} in the Talent Ledger (${angelUpgradeCost(upgrades, 0)} platinum chips)`,
    hint: 'It opens something new for every table that reaches 52 decks.',
    pct: 1, link: 'talents', talent: upgrades.id,
  }));
  out.push(...firstUpgrade(s));
  laterTable(FIRST_UPGRADE_BEFORE);
  laterTable(casinoAt);
  out.push({ id: 'casino_mgr', needs: casinoAt, blocked: (st) => casinoAt > st.tableCap, done: (st) => st.staffMet.casino || st.staff.casino, view: (st) => ({
    text: 'Hire the Casino Manager: click the job applicant',
    hint: 'A job applicant walks onto the floor and waits there until you hire them.',
    pct: st.visitor?.kind === 'applicant_casino' ? 1 : 0.5, link: null,
  }) });
  finish(PATH_RUNS);
  return out;
}

// ── Finishing the run ──
const findHands: StepDef['view'] = (st) => {
  const { discovered, total } = collectionTotals(st.handCollection);
  const pct = discovered / total;
  // The last 1% is most of the work, so count the hands from there.
  const left = total - discovered;
  const progress = pct < 0.99 ? `${(Math.floor(pct * 1000) / 10).toFixed(1)}%` : `${left.toLocaleString('en-US')} left`;
  return {
    text: `Find every poker hand${st.roundsNeeded > 1 ? `, time ${st.runRounds + 1} of ${st.roundsNeeded}` : ''} (${progress})`,
    hint: st.house.active
      ? `House Rule: ${RULES[st.house.active].name}. Find them all once${andTables(st)}, and you can cash out.`
      : st.platinumUnlocked
      ? st.roundsNeeded > 1
        ? `Find them all ${st.roundsNeeded} times${andTables(st)}, and you can cash out. Each time pays 1 platinum.`
        : `Every shuffle finds new ones. Find them all${andTables(st)}, and you can cash out this run.`
      : 'Every shuffle finds new ones. Find them all to unlock something big.',
    pct, link: 'hands',
  };
};
const cashOut: StepDef['view'] = (st, p) => {
  if (st.tablesShort) {
    const v = rebuildView(st, p, st.cashOutTables, `${openMoreTables(st)} to cash out`);
    return { ...v, hint: `You found every hand. A cash-out takes ${st.cashOutTables} tables too. ${nextTable(st, p)}` };
  }
  const chips = st.platinumPending;
  const more = st.nextRoundChips;
  return {
    text: `Cash out for ${chips} platinum chip${chips === 1 ? '' : 's'} when you're ready`,
    hint: st.house.active
      ? `That beats ${RULES[st.house.active].name}: ${RULE_CHIPS} extra platinum and its reward for good.`
      : more
      ? `Or find every hand again in this run for ${more} more.`
      : 'Your first run pays 1 chip. Every run after it pays 1 each time you find them all.',
    pct: 1, link: 'cashout',
  };
};

/** Note every step done by now, so it stays done through a cash-out. Called with
 *  each look at the path, and by the cash-out itself. */
export function noteGuideSteps(s: GameState, p: Purchases): StepDef[] {
  const list = steps(s);
  // A bonus run's casino isn't the player's own.
  if (!s.bonusRun) for (const d of list) if (!s.guideDone.has(d.id) && d.done(s, p)) s.guideDone.add(d.id);
  return list;
}

/** The step to show now. */
export function currentGuideStep(s: GameState, p: Purchases): GuideView {
  const list = noteGuideSteps(s, p);
  const left = list.filter((d) => !s.guideDone.has(d.id));
  const n = list.length - left.length + 1;
  const open = left.filter((d) => !ruledOut(s, d.id) && !d.blocked?.(s, p));
  const d = open.find((x) => x.first) ?? open[0];
  if (!d) {
    // Nothing on the path to do in this run: its own goal.
    const id = s.handsComplete ? 'cash_out' : 'find_hands';
    const v = (s.handsComplete ? cashOut : findHands)(s, p);
    return { id, ...v, pct: clamp01(v.pct), n: n + (s.handsComplete ? 1 : 0), label: left.length ? `RUN ${runsDone(s) + 1}` : 'ALL STEPS DONE' };
  }
  const v = s.tables.length < (d.needs ?? 0) ? rebuildView(s, p, rebuildGoal(d), rebuildText(d.id)) : d.view(s, p);
  return { id: d.id, ...v, pct: clamp01(v.pct), n, label: `STEP ${n} OF ${list.length}` };
}

/** A step for the card: its text without the numbers, which go on the bar. */
export interface StepOnCard {
  text: string;
  /** null: there's nothing to measure. */
  meter: { have: string; goal: string } | null;
  /** The bar measures cash, so a full one means it can be bought. */
  buy: boolean;
}
export function stepOnCard(v: Pick<GuideStep, 'text' | 'cost' | 'count'>, cash: number): StepOnCard {
  const cut = (re: RegExp): [string, RegExpExecArray | null] => [v.text.replace(re, ''), re.exec(v.text)];
  const [noPrice, price] = cut(/\s*\((\$[^)]+)\)/);
  if (price || v.cost !== undefined) {
    return { text: noPrice, meter: { have: formatMoney(cash), goal: price?.[1] ?? formatMoney(v.cost!) }, buy: true };
  }
  if (v.count) return { text: v.text, meter: { have: v.count[0].toLocaleString('en-US'), goal: v.count[1].toLocaleString('en-US') }, buy: false };
  const [noTables, tables] = cut(/\s*\((\d+) of (\d+) tables open\)/);
  if (tables) return { text: noTables, meter: { have: tables[1]!, goal: `${tables[2]} tables` }, buy: false };
  const [noCount, count] = cut(/\s*\(([\d,]+)\/([\d,]+)\)/);
  if (count) return { text: noCount, meter: { have: count[1]!, goal: count[2]! }, buy: false };
  const [noShare, share] = cut(/\s*\(([\d.]+%|[\d,]+ left)\)/);
  if (share) return { text: noShare, meter: { have: share[1]!, goal: '100%' }, buy: false };
  return { text: v.text, meter: null, buy: false };
}

// ── The whole path, for the pane behind the card (ui/StepsModal.ts) ──────

/** Platinum for doing every step, paid once ever. */
export const GUIDE_REWARD = 10;

/** Each chapter's first step, and its name. */
const CHAPTERS: readonly [string, string][] = [
  ['shuffle_25', 'TABLE 1'], ['speed_1', 'TABLE 2'], ['table_3', 'TABLES 3 AND 4'],
  ['table_5', 'TABLES 5 AND 6'], ['more_tables_1', 'TABLES 7 AND 8'], ['more_tables_2', 'TABLES 9 AND 10'],
];

export interface GuideRow {
  id: string;
  /** What the step is, or `???` while it would give away something locked. */
  name: string;
  /** For a `???`: how to find out. */
  hint: string;
  state: 'done' | 'now' | 'todo';
}
export interface GuideChapter { name: string; rows: GuideRow[]; done: number }
export interface GuideOverview {
  now: GuideView;
  chapters: GuideChapter[];
  done: number;
  total: number;
}

/** A step's name on the list, and what to do first if it's still a secret. */
function rowName(s: GameState, id: string): [name: string, secretUntil: string | false] {
  const n = Number(/_(\d+)$/.exec(id)?.[1] ?? 0);
  const t = Number(/_t(\d+)_/.exec(id)?.[1] ?? 1);
  const multiHand = !multiHandKnown(s) && 'Buy more decks to find out';
  const tables = !newTablesKnown(s) && 'Unlock Auto-Shuffle to find out';
  const cash = !taught(s) && 'Finish your first run to find out';
  if (/^mh_/.test(id)) return [`Table ${t}: Multi-Hand ${roman(n)}`, multiHand || (t > 1 && tables)];
  if (/^decks_/.test(id)) return [`Table ${t}: ${n} decks`, t > 1 && tables];
  if (/^round_/.test(id)) return [`Table 1: ${1 + DECKS_PER_ROUND * (n + 1)} decks`, tables];
  if (/^speed_/.test(id)) return [`Auto Speed ${roman(n)}`, tables];
  if (/^table_\d/.test(id)) return [`Open Table ${n}`, tables];
  if (/^find_hands_/.test(id)) return [`Run ${n}: find every poker hand`, false];
  if (/^cash_out_/.test(id)) return [`Run ${n}: cash out`, !s.platinumUnlocked && 'Find every poker hand to find out'];
  if (/^more_tables_/.test(id)) return [`Talent: ${ANGEL_UPGRADES.more_tables!.name} ${roman(n)}`, cash];
  switch (id) {
    case 'shuffle_25': return ['Press SHUFFLE 25 times', false];
    case 'deck_2': return ['Table 1: 2 decks', false];
    case 'sm_1': return [`Shuffle ${ACHIEVEMENTS.shuffle_master!.tiers[0]} times`, false];
    case 'lc_1': return [`Buy ${ACHIEVEMENTS.line_collector!.tiers[0]} decks`, false];
    case 'chain': return ['Unlock the Shuffle Chain', !s.shop.comboUnlocked && multiHand];
    case 'auto': return ['Unlock Auto-Shuffle', false];
    case 'floor_mgr': return ['Hire the Floor Manager', !staffKnown(s, 'floor') && 'Open Table 2 to find out'];
    case 'pit_boss': return ['Hire the Pit Boss', !staffKnown(s, 'pit') && 'Open Table 6 to find out'];
    case 'pit_win': return ['Finish a job for the Pit Boss', !staffKnown(s, 'pit') && 'Open Table 6 to find out'];
    case 'auto_talent': return [`Talent: ${ANGEL_UPGRADES.head_start!.name}`, cash];
    case 'hand_talent': return [`Talent: ${ANGEL_UPGRADES.hand_upgrades!.name}`, cash];
    case 'table_talent': return [`Talent: ${ANGEL_UPGRADES.table_upgrades!.name}`, cash];
    case 'doubler': return ['Buy a payout upgrade', !payoutsKnown(s) && `Open Table ${payoutTables(s)} to find out`];
    case 'fill_52': return [`Fill a table to ${TABLE_DECK_COUNT} decks`, tables];
    case 'upgrade_1': return ['Upgrade a table', !tableUpgradeKnown(s) && 'Finish your first run to find out'];
    case 'casino_mgr': return ['Hire the Casino Manager', !staffKnown(s, 'casino') && 'Open Table 10 to find out'];
    default: return [id, false];
  }
}

export function guideOverview(s: GameState, p: Purchases): GuideOverview {
  const now = currentGuideStep(s, p);
  const list = steps(s);
  const chapters: GuideChapter[] = [];
  let done = 0;
  for (const { id } of list) {
    const start = CHAPTERS.find(([first]) => first === id);
    if (start) chapters.push({ name: start[1], rows: [], done: 0 });
    const c = chapters[chapters.length - 1]!;
    const isDone = s.guideDone.has(id);
    const [name, until] = rowName(s, id);
    const secret = !isDone && id !== now.id && until;
    c.rows.push({ id, name: secret ? MYSTERY_NAME : name, hint: secret || '', state: isDone ? 'done' : id === now.id ? 'now' : 'todo' });
    if (isDone) { c.done++; done++; }
  }
  for (const c of chapters) if (c.rows.every((r) => r.name === MYSTERY_NAME)) c.name = MYSTERY_NAME;
  return { now, chapters, done, total: list.length };
}

export const guideFinished = (s: GameState, p: Purchases): boolean => noteGuideSteps(s, p).every((d) => s.guideDone.has(d.id));

/** Pay for the finished path. True the one time it does. */
export function payGuideReward(s: GameState, p: Purchases): boolean {
  if (s.guidePaid || s.bonusRun || !guideFinished(s, p)) return false;
  s.guidePaid = true;
  s.angel.angelsBanked += GUIDE_REWARD;
  s.angel.angelsLifetime += GUIDE_REWARD;
  s.markChanged();
  return true;
}

/** Back Room: tick everything off, and let the reward be paid again. */
export function finishGuideForTest(s: GameState, p: Purchases): void {
  for (const d of steps(s)) s.guideDone.add(d.id);
  s.guidePaid = false;
  noteGuideSteps(s, p);
  s.markChanged();
}
