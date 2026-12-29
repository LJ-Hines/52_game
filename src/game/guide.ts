/**
 * The guided "NEXT STEP" path — a light hand-hold through the first hours.
 *
 * One ordered list of steps, from the first SHUFFLE presses through Multi-Hand
 * and Auto-Shuffle, then table by table up to the Pit Boss (6 tables, all a
 * first run holds), finding every hand and cashing out. In the first run every
 * table goes the same way round, as the prices do (see roundMarkup in tables.ts):
 * open it, fill its first decks and buy its Multi-Hand in turns, add a round of
 * decks to Table 1, open the next. Later runs have room for more tables, up to the
 * Casino Manager (10 tables). The goal card shows the first step that isn't
 * done yet, with a progress bar.
 *
 * Every step is read straight from the save (nothing extra is stored), so
 * old saves land on the right step and a player who skips ahead (a lucky
 * Royal Flush buys Auto-Shuffle early) never gets stuck on a step behind
 * them: everything before Auto-Shuffle counts as done once it's bought.
 * After a cash-out the run-scoped steps (tables, staff) simply come back,
 * led by the first talents and joined by the first table upgrade.
 *
 * Cashing out is the last step and ends the run, so the path never runs out.
 */
import { CHAIN_STEP_TEXT, COMBO_CONFIG } from './combo';
import { ECONOMY } from './economy';
import type { Purchases } from './purchase';
import { LESSONS, LESSON_IDS } from './floorManager';
import { maxMultiHandTier } from './sets';
import type { GameState } from './state';
import { ACHIEVEMENTS } from './achievements';
import { ANGEL_UPGRADES, angelUpgradeCost, perkLevel, tableUpgradesOpen } from './angelPrestige';
import { collectionTotals } from './handCollection';
import { CHALLENGE_TABLES, DECKS_PER_ROUND, PAYOUT_LEVELS, PAYOUT_STEPS, PAYOUT_TABLES, ROTATION_ROUND, TABLE_DECK_COUNT, TABLE_SLOT_COUNT } from './tables';
import { RULES, RULE_CHIPS, ruleBlocksMultiHand, ruleOn } from './houseRules';
import { STAFF_ROLES, handUpgradesOn, staffRuledOut, staffTablesNeeded } from './visitors';
import { timesText } from './casinos';
import { payoutsKnown } from './mysteries';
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
}

export interface GuideView extends GuideStep {
  /** 1-based position in the path, and the path's length. */
  n: number;
  total: number;
}

interface StepDef {
  id: string;
  done: (s: GameState, p: Purchases) => boolean;
  view: (s: GameState, p: Purchases) => Omit<GuideStep, 'id'>;
}

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const cashPct = (s: GameState, cost: number): number => clamp01(cost > 0 ? s.cash / cost : 1);
const roman = (n: number): string => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n] ?? String(n);

/** Before Auto-Shuffle: done once the step's own test passes, or once the
 *  player is past this stage altogether. */
const pastEarly = (s: GameState): boolean => s.shop.autoShuffleUnlocked || s.tables.length > 1;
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
      pct: need ? s.stats.totalShuffles / need : 1, link: 'achievements',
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
/** Once the talent is learned: fill a table and upgrade it. Shown until the
 *  player has done it once. */
function firstUpgrade(s: GameState): StepDef[] {
  if (!tableUpgradesOpen(s.angel.levels)) return [];
  const done = (st: GameState): boolean => (st.achievementTiers['casino_owner'] ?? 0) >= 1 || st.totalCharms() > 0;
  const fullest = (st: GameState) => st.tables.reduce((a, b) => b.lines.length > a.lines.length ? b : a);
  return [
    { id: 'fill_52', done: (st) => done(st) || fullest(st).lines.length >= TABLE_DECK_COUNT, view: (st, p) => {
      const t = fullest(st);
      return {
        text: `Fill Table ${t.id} to ${TABLE_DECK_COUNT} decks (${t.lines.length}/${TABLE_DECK_COUNT})`,
        hint: `Then you can upgrade it. Next deck: ${formatMoney(p.deckCost(t.id))}.`,
        pct: t.lines.length / TABLE_DECK_COUNT, link: 'shop',
      };
    } },
    { id: 'upgrade_1', done, view: (st, p) => {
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

/** Steps this run's House Rule leaves no way to finish. */
function ruledOut(s: GameState, id: string): boolean {
  if (!s.house.active) return false;
  if (id === 'floor_mgr') return staffRuledOut(s, 'floor');
  if (['pit_boss', 'pit_win'].includes(id)) return staffRuledOut(s, 'pit');
  if (id === 'casino_mgr') return staffRuledOut(s, 'casino');
  if (id.startsWith('mh_')) return ruleBlocksMultiHand(s);
  if (id.startsWith('decks_') || id.startsWith('round_')) return ruleOn(s, 'short_stack');
  if (id.startsWith('table_') && id !== 'table_talent') return Number(id.slice('table_'.length)) > s.tableCap;
  return ruleOn(s, 'short_stack') && ['fill_52', 'upgrade_1'].includes(id);
}

function steps(s: GameState): StepDef[] {
  const out: StepDef[] = [];
  const early = (id: string, done: (s: GameState) => boolean, view: StepDef['view']): void => {
    out.push({ id, done: (st) => pastEarly(st) || done(st), view });
  };

  // ── After a cash-out: spend the first chip ──
  if ((s.angel.cashOuts ?? 0) > 0) {
    // Up to 10 tables, where the Casino Manager is. After that it's their call.
    const more = ANGEL_UPGRADES.more_tables!;
    out.push({
      id: 'more_tables',
      done: (st, p) => st.tableCap >= STAFF_ROLES.casino.tablesNeeded || !p.canBuyAngelUpgrade(more.id).ok,
      view: (st) => {
        const cost = angelUpgradeCost(more, perkLevel(st.angel.levels, more.id));
        return {
          text: `Learn ${more.name} in the Talent Ledger (${cost} platinum chip${cost === 1 ? '' : 's'})`,
          hint: `Your floor holds ${st.tableCap} tables. This makes room for 2 more, in every run.`,
          pct: 1, link: 'talents', talent: more.id,
        };
      },
    });
    const hands = ANGEL_UPGRADES.hand_upgrades!;
    out.push({ id: 'hand_talent', done: (st, p) => handUpgradesOn(st) || !p.canBuyAngelUpgrade(hands.id).ok, view: () => {
      const cost = angelUpgradeCost(hands, 0);
      return {
        text: `Learn ${hands.name} in the Talent Ledger (${cost} platinum chip${cost === 1 ? '' : 's'})`,
        hint: 'The more you find of a hand, the more it pays, in every run.',
        pct: 1, link: 'talents', talent: hands.id,
      };
    } });
    const def = ANGEL_UPGRADES.table_upgrades!;
    out.push({ id: 'table_talent', done: (st, p) => tableUpgradesOpen(st.angel.levels) || !p.canBuyAngelUpgrade(def.id).ok, view: () => ({
      text: `Learn ${def.name} in the Talent Ledger (${angelUpgradeCost(def, 0)} platinum chips)`,
      hint: 'It opens something new for every table that reaches 52 decks.',
      pct: 1, link: 'talents', talent: 'table_upgrades',
    }) });
  }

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
    return {
      text: `Shuffle ${need} times to raise the deck cap (${Math.min(need, st.stats.totalShuffles)}/${need})`,
      hint: 'Shuffle Master achievements let each table hold more decks.',
      pct: st.stats.totalShuffles / need, link: 'achievements',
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
      hint: `Shuffle again within 3 seconds and each shuffle in a row pays ${CHAIN_STEP_TEXT} more, up to ×${COMBO_CONFIG.BASE_CAP}. Stop and it slides back down.`,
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
      pct: cashPct(st, cost), link: 'shop',
    };
  });
  out.push({ id: 'auto', done: (st) => st.shop.autoShuffleUnlocked, view: (st) => {
    const cost = ECONOMY.autoShuffleUnlockPrice;
    return {
      text: `Unlock Auto-Shuffle (${formatMoney(cost)})`,
      hint: 'Every table shuffles itself, even while you are away. It also opens something new on the casino floor.',
      pct: cashPct(st, cost), link: 'shop',
    };
  } });

  // ── Building the casino floor, up to the Pit Boss ──
  const openTable = (n: number, hint: string): void => {
    out.push({ id: `table_${n}`, done: (st) => st.tables.length >= n, view: (st, p) => {
      const cost = p.canBuyTable().cost;
      return { text: `Open Table ${n} (${formatMoney(cost)})`, hint, pct: cashPct(st, cost), link: 'shop' };
    } });
  };
  const pitAt = Math.min(TABLE_SLOT_COUNT, staffTablesNeeded(s, 'pit'));
  const floorAt = Math.max(2, staffTablesNeeded(s, 'floor'));
  /** The Floor Manager opens something at table `n`. */
  const news = (n: number): string => s.staff.floor && LESSON_IDS.some((l) => LESSONS[l] === n && !s.fmLessons[l])
    ? ' The Floor Manager has something new to show you there.' : '';

  out.push({ id: 'speed_1', done: (st) => st.shop.autoShuffleSpeedTier >= 1, view: (st, p) => {
    const cost = p.canBuySpeed().cost;
    return { text: `Buy Auto Speed I (${formatMoney(cost)})`, hint: 'Auto-Shuffle runs 28% faster on every table.', pct: cashPct(st, cost), link: 'shop' };
  } });
  openTable(2, 'A second table with its own decks and upgrades. Buy it in the Shop or click the empty spot on the floor.');
  out.push({ id: 'floor_mgr', done: (st) => st.staff.floor, view: (st) => ({
    text: st.tables.length >= floorAt ? 'Hire the Floor Manager: click the job applicant' : `Open Table ${floorAt} to hire a Floor Manager`,
    hint: 'A job applicant walks onto the floor once you have 2 tables. Hire them to see what they bring.',
    pct: st.visitor?.kind === 'applicant_floor' ? 1 : 0.5, link: null,
  }) });
  /** Between table `n` and the next one. Each step is over once the next table
   *  is open, so a player who goes their own way is never sent back. */
  const deckStep = (n: number, goal: number): void => {
    out.push({ id: `decks_t${n}_${goal}`, done: (st) => st.tables.length !== n || (st.tables[n - 1]?.lines.length ?? 0) >= goal,
      view: (st, p) => deckView(st, p, n - 1, goal, 'A new table starts with cheap decks. Pick the table with ◀ TABLE ▶ in the Quick Shop. ') });
  };
  const multiHandStep = (n: number, level: number): void => {
    out.push({ id: `mh_t${n}_${level}`, done: (st) => st.tables.length !== n || (st.tables[n - 1]?.multiHand ?? 0) >= level, view: (st, p) => {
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
    if ((s.angel.cashOuts ?? 0) > 0) return;
    const goal = 1 + DECKS_PER_ROUND * (n + 1);
    out.push({ id: `round_${n}`, done: (st) => st.tables.length !== n || t1(st).lines.length >= goal,
      view: (st, p) => deckView(st, p, 0, goal, n === 2
        ? 'Decks come in rounds of 5. The price jumps with each new round, so one round goes with each new table. '
        : `Back to your first table: this round of 5 goes with Table ${n}. `) });
  };
  /** One more tier with every table, as their prices climb together. */
  const autoSpeed = (tier: number): void => {
    out.push({ id: `speed_${tier}`, done: (st) => st.shop.autoShuffleSpeedTier >= tier, view: (st, p) => {
      const cost = p.canBuySpeed().cost;
      return { text: `Auto Speed ${roman(st.shop.autoShuffleSpeedTier + 1)} (${st.shop.autoShuffleSpeedTier}/${tier})`, hint: `Faster shuffles on every table. Next tier: ${formatMoney(cost)}.`, pct: cashPct(st, cost), link: 'shop' };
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
  out.push({ id: 'pit_boss', done: (st) => st.staff.pit, view: (st) => ({
    text: 'Hire the Pit Boss: click the job applicant',
    hint: 'A job applicant walks onto the floor and waits there until you hire them.',
    pct: st.visitor?.kind === 'applicant_pit' ? 1 : 0.5, link: null,
  }) });
  out.push({ id: 'pit_win', done: (st) => st.pit.completed >= 1, view: () => ({
    text: 'Click the Pit Boss and finish one of his jobs',
    hint: 'Pit Boss Jobs win you reward boxes with Lucky Charms. Lucky Slots in the Shop hold more charms per table.',
    pct: 0, link: null,
  }) });
  /** The first payout upgrade, on Table 1 where it's cheapest. */
  const firstPayout = (): void => {
    out.push({ id: 'doubler', done: (st) => st.tables.some((t) => t.doubler), view: (st, p) => {
      const cost = p.doublerCostFor('Full House', t1(st).id);
      return {
        text: `Buy a payout upgrade for Table 1 (${formatMoney(cost)})`,
        hint: `Pick a hand: Flush, Straight or Full House. Each level makes it pay more at that table, from ${timesText(PAYOUT_STEPS[1]!)} up to ${timesText(PAYOUT_STEPS[PAYOUT_LEVELS]!)}.`,
        pct: cashPct(st, cost), link: 'shop',
      };
    } });
  };
  // ── Later runs: as far as the floor goes, or to the Casino Manager ──
  const casinoAt = Math.min(TABLE_SLOT_COUNT, staffTablesNeeded(s, 'casino'));
  for (let n = Math.max(pitAt + 1, 4); n <= Math.min(casinoAt, s.tableCap); n++) {
    if (n === FIRST_UPGRADE_BEFORE) out.push(...firstUpgrade(s));
    openTable(n, n === casinoAt && !staffRuledOut(s, 'casino')
      ? s.staffMet.casino ? `At ${casinoAt} tables your Casino Manager comes back.`
        : `At ${casinoAt} tables a Casino Manager applies. Hire them to find out what they do.`
      : n === PAYOUT_TABLES && !payoutsKnown(s) ? 'Something new opens in the Shop with this one.'
      : n === CHALLENGE_TABLES && !s.challengesOpen ? 'It unlocks the Challenges tab, for good.'
        : 'Every table you add earns on every shuffle. Give it decks and Multi-Hand.');
    if (n === PAYOUT_TABLES) firstPayout();
  }
  if (s.tableCap >= casinoAt) out.push({ id: 'casino_mgr', done: (st) => st.staff.casino, view: (st) => ({
    text: 'Hire the Casino Manager: click the job applicant',
    hint: 'A job applicant walks onto the floor and waits there until you hire them.',
    pct: st.visitor?.kind === 'applicant_casino' ? 1 : 0.5, link: null,
  }) });

  // ── Finishing the run ──
  out.push({ id: 'find_hands', done: (st) => st.runComplete, view: (st) => {
    const { discovered, total } = collectionTotals(st.handCollection);
    const pct = discovered / total;
    // The last 1% is most of the work, so count the hands from there.
    const left = total - discovered;
    const progress = pct < 0.99 ? `${(Math.floor(pct * 1000) / 10).toFixed(1)}%` : `${left.toLocaleString('en-US')} left`;
    return {
      text: `Find every poker hand${st.roundsNeeded > 1 ? `, time ${st.runRounds + 1} of ${st.roundsNeeded}` : ''} (${progress})`,
      hint: st.house.active
        ? `House Rule: ${RULES[st.house.active].name}. Find them all once and you can cash out.`
        : st.platinumUnlocked
        ? st.roundsNeeded > 1
          ? `Find them all ${st.roundsNeeded} times and you can cash out. Each time pays 1 platinum.`
          : 'Every shuffle finds new ones. Find them all and you can cash out this run.'
        : 'Every shuffle finds new ones. Find them all to unlock something big.',
      pct, link: 'hands',
    };
  } });
  out.push({ id: 'cash_out', done: () => false, view: (st) => {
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
  } });
  return out;
}

/** The step to show now, or null when the guided path is finished. */
export function currentGuideStep(s: GameState, p: Purchases): GuideView | null {
  const list = steps(s).filter((d) => !ruledOut(s, d.id));
  const i = list.findIndex((d) => !d.done(s, p));
  if (i < 0) return null;
  const d = list[i]!;
  const v = d.view(s, p);
  return { id: d.id, ...v, pct: clamp01(v.pct), n: i + 1, total: list.length };
}
