/**
 * Campaign simulator — first launch to "everything unlocked": plays run
 * after run with the real engine (eager bot from sim-economy), hires staff
 * as they become available, cashes out on a policy once every hand has been
 * found that run, and spends platinum on
 * a priority list until every platinum upgrade is maxed. Also estimates
 * when each lap of the Hands collection ends, counting only on-screen
 * play (offline time doesn't add hands).
 *
 * TABLES=n also waits for n tables (or all the floor holds) before cashing out (UNTIL_CM=1: only until
 * the first Casino Manager is hired); CM_AT=n hires him at n tables.
 * VISITORS=1 takes every deal the casino's visitors offer (VALET=n: that many Valet
 * Parking levels) and reports what each was worth, in minutes of the casino's pay.
 * RULE=id plays run RULE_RUN (default 4) under that House Rule, and stops after it.
 * TAPS=n[,m] taps SHUFFLE n times a second until Auto-Shuffle, m (default n) after it,
 * building the Shuffle Chain; without it the bot stops tapping at Auto-Shuffle.
 * CHAIN_MIN=n stops pressing for PAUSE seconds (default 15) every n minutes, so the Shuffle Chain slides (default: never dropped).
 * KEEPER=n starts with that many Chain Keeper tiers (the bot's clicks aren't timed, so it never earns them).
 * LEAD=n prints, for every n minutes of a run, how often each hand type earned the most
 * in a shuffle (the colour LAST SHUFFLE shows), and what the floor looked like.
 * ROTATE=1 plays the first run in the NEXT STEP order: the newest table's decks and Multi-Hand in turns, then Table 1's round of decks, before it saves for the next table.
 * ROUNDS=1 prints every table's decks and Multi-Hand each time the first run opens one,
 * at 300K and 600K shuffles, and at every cash-out.
 * SHOP=1 also buys the popularity upgrades, Night Safe, Bigger Tip Jars and Valet Parking, counts Rush Hour's
 * average pay (from 4 tables) and prints when each level was bought (Multi-Hand: every table's levels; payout upgrades: Table 1's levels and every table's first).
 * TIPS=fillMinutes,share,floorShare tries other tip jars.
 * SAVE12=path stops at the first 12th table and writes that save (scripts/sim-bonus.ts plays bonus runs from it).
 * LOG=1 prints what each run has done at the end of every round.
 *
 *   npx tsx scripts/sim-campaign.ts [rounds=2] [maxRuns=80] [upgradeBase=5e9 …]
 */
import './sim-shim';
import { pauseChain } from './sim-pause';
import { readFileSync, writeFileSync } from 'node:fs';
import { GameState, autoDoubler, type TableDoubler } from '../src/game/state';
import { ShuffleEngine, FLOOR_SAMPLE_THRESHOLD, FLOOR_SAMPLE_DECKS } from '../src/game/shuffle';
import { Purchases } from '../src/game/purchase';
import { ACHIEVEMENTS } from '../src/game/achievements';
import { AchievementEngine } from '../src/game/achievementEngine';
import { ECONOMY } from '../src/game/economy';
import { DECKS_PER_ROUND, ROTATION_ROUND, TABLE_DECK_COUNT, TABLE_TUNING, tableUpgradeCost } from '../src/game/tables';
import { CASINO_BONUSES, CASINO_BONUS_IDS, type CasinoBonusType } from '../src/game/casinos';
import { BOOST_HANDS, boostShare } from '../src/game/boosts';
import { MASTERY_MAX, finishLap, masterHand, masteryOf, masteryPicks } from '../src/game/laps';
import { PAY_MAX, paySteps, setPaySteps } from '../src/game/payTables';
import { ANGEL_UPGRADES, tableUpgradesOpen } from '../src/game/angelPrestige';
import {
  GAMBLE, PRIZE, STAFF_ROLES, RideTheBus, feeFor, flipCoin, hireStaff, openRole, payWager, pickRandomVisitor,
  placeStake, rankValue, spinPrizeWheel, stakeFor, visitorGapMs, type VisitorKind,
} from '../src/game/visitors';
import {
  FORTUNE, INVESTOR, SHARK, SHUFFLER, cardMult, collectInvestment, dealFortunes, investmentBack, payPerMinute,
  recentPay, spinShuffler, startFortune, startInvestment, tickOffers,
} from '../src/game/offers';
import { tickBounties } from '../src/game/bounties';
import { chainSpeedOf } from '../src/game/comboLapse';
import { TIPS, addTips, collectTips, tipsFull } from '../src/game/floorManager';
import { HAND_TOTALS, TRACKED_HANDS } from '../src/game/handCollection';
import { RULE_IDS, RULES, type RuleId } from '../src/game/houseRules';
import { RUSH_UPGRADES, RUSH_UPGRADE_IDS, openHouse, rushBonus, rushBuildMs, rushDurationMs } from '../src/game/rushHour';
import { KING_IDS, TALENTS_2027, computeAngelEffects, perkLevel } from '../src/game/angelPrestige';
import { TALENT, interestPerMinute, tablePace, kingsLearned, pickKing, type KingId } from '../src/game/talentFx';
import { autoIntervalMs } from '../src/game/trials';

const CHIPS_TARGET = Number(process.argv[2] ?? 2) || 2;
const MAX_RUNS = Number(process.argv[3] ?? 80) || 80;
/** Give up waiting for the target chip if it's this far off at current income. */
const MAX_WAIT_S = 0;
const CLICKS_PER_SEC = 0.7;
const REAL_TICKS = 4;
const TAPS = process.env.TAPS?.split(',').map(Number);

// PRIORITY=a:2,b puts those talents first (`:2` = only up to level 2), with whatever
// is on the way to them. KING=id works every run from the one after it is learned.
const PRIORITY = [
  ...(process.env.PRIORITY ?? '').split(',').filter(Boolean),
  'more_tables:2', 'hand_upgrades', 'more_tables', 'table_upgrades', 'house_edge', 'seed_money', 'head_start', 'table_deeds', 'marketing', 'operations', 'velocity', 'staff_contracts',
  'auto_decks:1', 'keep_table', 'auto_tables:1', 'auto_shop:1', 'auto_upgrades:1', 'auto_tips', 'auto_pit', 'combo_unlock', 'combo_amp', 'jackpot_seed', 'hot_streak', 'charm_forge', 'hand_memory',
  'overdue', 'so_close', 'all_or_nothing', 'lucky_777', 'royal_treatment', 'star_hand', 'good_neighbours', 'big_tippers', 'double_act', 'full_floor',
  'payout_plan', 'charm_album', 'ripples', 'gold_reserve',
  // Level 2 buys while away, which this bot never is.
  'auto_decks', 'auto_tables', 'auto_shop', 'auto_upgrades',
];

const fmtT = (s: number): string => s < 5400 ? `${(s / 60).toFixed(0)}m` : `${(s / 3600).toFixed(1)}h`;
const fmt = (n: number): string => n >= 1e12 ? `$${(n / 1e12).toFixed(1)}T` : n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n)}`;

type Eng = { shuffleAll(o: object): void; _snap(): Record<string, number>; _applyScaled(a: object, b: object, h: object, x: number): void; hitTallies: object[] };

const st = new GameState();
if (process.env.KEEPER) st.achievementTiers['chain_keeper'] = Number(process.env.KEEPER);
const eng = new ShuffleEngine(st) as unknown as Eng;
const pur = new Purchases(st);
const ach = new AchievementEngine(st);
ach.silent = true;

/** Tips collected this run, and when each Tip Collector tier came. */
let tipped = 0;
const tipTiers: string[] = [];
st.events.on('achievement', (a) => { if (a.id === 'tip_collector') tipTiers.push(fmtT(t)); });
if (process.env.TIPS) {
  const [min, share, floorShare] = process.env.TIPS.split(',').map(Number) as [number, number, number];
  Object.assign(TIPS, { fillMs: min * 60_000, share, floorShare });
}

let t = 0, carry = 0, rate = 1;
let runStart = 0, royalsFrom = 0;
// Hands collection estimate: windows seen while on screen.
let windowsSeen = 0;
const N_ALL = 2_598_960;
const N_TRACKED = TRACKED_HANDS.reduce((n, h) => n + HAND_TOTALS[h], 0);
/** Sim time each collection lap ended. LAPS=n counts only the first n for
 *  rewards (1 = cashing out but nothing after). */
const lapEnds: number[] = [];
const REWARDED_LAPS = Number(process.env.LAPS ?? Infinity);
/** A lap ends: master the hands one after another, and put each table's points
 *  on one hand, with every other hand cut to pay for more. Tables differ, as a
 *  floor with one favourite hand would only ever show that one. */
function endLap(): void {
  lapEnds.push(t);
  windowsSeen = 0;
  runLog.hands ??= t;
  if (process.env.LOG) console.log(`     round at ${fmtT(t - runStart)}: ${st.stats.royalFlushesFound - royalsFrom} royals · earned ${st.stats.runMoney.toExponential(1)} · top table level ${1 + Math.max(...st.tables.map((x) => x.charms.length))}`);
  if (st.collectionLaps >= REWARDED_LAPS) { st.runRounds++; return; }
  finishLap(st);
  while (masteryPicks(st) > 0) masterHand(st, BOOST_HANDS.reduce((a, b) => masteryOf(st, b) < masteryOf(st, a) ? b : a));
  tunePayTables();
}
function tunePayTables(): void {
  if (!st.payTablesOpen) return;
  for (const tb of st.tables) {
    const pick = BOOST_HANDS[(tb.id - 1) % 6]!; // One Pair to Full House
    for (const x of BOOST_HANDS) if (x !== pick && paySteps(st, tb.id, x) === 0) setPaySteps(st, tb.id, x, -1);
    setPaySteps(st, tb.id, pick, PAY_MAX);
  }
}

const sps = (): number => st.shop.autoShuffleUnlocked && st.shop.autoShuffleEnabled
  ? 1000 / autoIntervalMs(st) : 0;
/** The player's own shuffles a second, on top of Auto-Shuffle. */
const taps = (): number => sps() ? TAPS?.[1] ?? TAPS?.[0] ?? 0 : TAPS?.[0] || CLICKS_PER_SEC;
/** Decks whose hands reach the collection each tick (rest are sampled). */
function ingestedDecks(): number {
  const total = st.totalLines();
  const pace = tablePace(st, st.tables[0]!, false);
  if (total <= FLOOR_SAMPLE_THRESHOLD) return total * pace;
  return pace * st.tables.reduce((n, tb) => n + (tb.id === st.activeTableId ? tb.lines.length : Math.min(tb.lines.length, FLOOR_SAMPLE_DECKS)), 0);
}

/** LEAD: shuffles each hand type led since the last line was printed. */
const LEAD_S = Number(process.env.LEAD ?? 0) * 60;
let led: Record<string, number> = {}, leadFrom = 0, tickWeight = 1;
if (LEAD_S) st.events.on('shuffleBatch', (b) => { if (b.topHand) led[b.topHand] = (led[b.topHand] ?? 0) + tickWeight; });
const trophies: string[] = [];
if (LEAD_S) st.events.on('achievement', (a) => {
  const g = ACHIEVEMENTS[a.id]?.group;
  if (g === 'hand' || g === 'flush') trophies.push(`${a.id} ${a.tier}: ${fmtT(t)}, ${fmt(st.stats.totalShuffles).slice(1)} dealt`);
});
function printLead(): void {
  const all = Object.values(led).reduce((a, b) => a + b, 0);
  const share = Object.entries(led).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${Math.round((n / all) * 100)}%`).slice(0, 5).join(' · ');
  if (all) console.log(`     lead ${fmtT(leadFrom - runStart).padStart(5)}: ${share}  [${st.tables.length} tables, ${st.totalLines()} decks, ${fmt(st.stats.totalShuffles).slice(1)} dealt, Multi-Hand ${st.tables[0]!.multiHand}+${st.lineCollectorBonusHands()}, earned ${fmt(st.stats.runMoney)}]`);
  led = {}; leadFrom = t;
}

const CHAIN_S = Number(process.env.CHAIN_MIN ?? Infinity) * 60;
let chainFrom = 0;

function step(dt: number): void {
  if (LEAD_S && t - leadFrom >= LEAD_S) printLead();
  const want = dt * (sps() + taps()) + carry;
  const ticks = Math.floor(want);
  carry = want - ticks;
  t += dt;
  windowsSeen += ticks * ingestedDecks() * 48;
  // Expected hands still missing ≈ n·e^(−W/N); done when under half a hand.
  if (N_TRACKED * Math.exp(-windowsSeen / N_ALL) < 0.5) endLap();
  if (ticks <= 0) return;
  const real = Math.min(ticks, REAL_TICKS);
  const jars = st.tables.map((tb) => [tb.tips, tb.tipMs] as const);
  const cash0 = st.cash;
  const before = eng._snap();
  const tally = {};
  eng.hitTallies.push(tally);
  const extra0 = st.offers.fortune?.extra ?? 0;
  const byHand = TAPS ? taps() / (taps() + sps()) : 0;
  // Only a few of the step's shuffles are really played: count the rest here,
  // half before and half after, so the chain is as long as the taps make it.
  const chained = st.shop.comboUnlocked && ticks > real ? byHand * (ticks - real) / 2 : 0;
  if (t - chainFrom >= CHAIN_S) { pauseChain(st.combo, chainSpeedOf(st)); chainFrom = t; }
  st.combo.count += chained;
  for (let i = 0; i < real; i++) {
    const manual = Math.random() < byHand;
    if (manual) st.combo.lastClickAt = Date.now(); // the bot never lets the chain lapse
    tickWeight = ticks / real;
    eng.shuffleAll({ silent: !LEAD_S, manual });
  }
  st.combo.count += chained;
  eng.hitTallies.pop();
  if (st.offers.fortune) st.offers.fortune.extra += (st.offers.fortune.extra - extra0) * ((ticks - real) / real);
  if (ticks > real) eng._applyScaled(before, eng._snap(), tally, (ticks - real) / real);
  if (SHOP && st.tables.length >= RUSH_TABLES) {
    const on = rushDurationMs(st);
    // (With Open House the bonus is in every shuffle already.)
    const again = perkLevel(st.angel.levels, 'encore') ? 1 / (1 - TALENT.encoreChance) : 1;
    if (!openHouse(st)) st.cash += (st.cash - cash0) * rushBonus(st) * on * again / (on * again + rushBuildMs(st));
  }
  // Jars fill by the clock, so the whole step goes in at once.
  st.tables.forEach((tb, i) => { [tb.tips, tb.tipMs] = jars[i]!; if (st.staff.floor) addTips(tb, st.cash - cash0, dt * 1000, st); });
  const interest = interestPerMinute(st) * dt / 60;
  st.cash += interest; st.stats.runMoney += interest;
  rate = Math.max(1e-9, (st.cash - cash0) / dt);
  if (VISITORS) tickVisits();
  ach.checkAll();
  tickBounties(st);
  // Staff join as soon as they can; full tip jars get emptied.
  for (let r = openRole(st); r; r = openRole(st)) { hireStaff(st, r); if (r === 'casino') tunePayTables(); }
  if (st.staff.floor) for (const tb of st.tables) if (tipsFull(tb)) tipped += collectTips(st, tb.id);
}

const SHOP = !!process.env.SHOP;
/** Tables it takes for popularity to start. */
const RUSH_TABLES = 4;
/** SHOP: when each level was bought, this run. */
let shopLog: Record<string, string[]> = {};
/** Visitors: what each deal was worth in minutes of pay, after its price. */
const VISITORS = !!process.env.VISITORS;
const VISITOR_GAP_S = visitorGapMs(Number(process.env.VALET ?? 0)) / 1000;
/** How often the bot finds the queen, round by round. It stops after two. */
const SHARK_SKILL = [0.9, 0.7];
/** Taps a second while the Shuffler's bonus runs, with a full ×2 chain. The
 *  bot doesn't really tap, so his deals are counted but not paid. */
const SHUFFLER_TAPS = 2;
let nextVisit = 0;
let fortuneMinute = 1, investMinute = 1;
const visits: Record<string, number[]> = {};
const logVisit = (what: string, minutes: number): void => { (visits[what] ??= []).push(minutes); };

/** Ride the Bus with the best guess each time; returns how many were right. */
function rideBus(): number {
  const bus = new RideTheBus();
  const second = rankValue(bus.cards[1]!);
  const seen = bus.cards.slice(0, 3).map((c) => c.suit);
  const suit = (['Spades', 'Hearts', 'Diamonds', 'Clubs'] as const).reduce((a, b) =>
    (seen.filter((x) => x === b).length < seen.filter((x) => x === a).length ? b : a));
  bus.guess({ step: 0, pick: 'red' });
  if (!bus.over) bus.guess({ step: 1, pick: 'odd' });
  if (!bus.over) bus.guess({ step: 2, pick: second <= 7 ? 'higher' : 'lower' });
  if (!bus.over) bus.guess({ step: 3, pick: suit });
  return bus.step;
}
function visit(kind: VisitorKind): void {
  const minute = payPerMinute(st);
  if (!(minute > 0)) return;
  /** Stake a share of cash, and get `payout` times what's riding on it. */
  const wager = (what: string, share: number, payout: number): void => {
    const stake = stakeFor(st, share, kind);
    if (placeStake(st, stake.paid, kind)) logVisit(what, (payWager(st, stake, payout) - stake.paid) / minute);
  };
  if (kind === 'gambler') {
    if (Math.random() < 0.5) wager('High Roller, coin at 50%', 0.5, flipCoin() === 'heads' ? GAMBLE.coinPayout : 0);
    else wager('High Roller, bus at 50%', 0.5, GAMBLE.busPayouts[rideBus()]!);
  } else if (kind === 'prize') wager('Cash Prize', PRIZE.feeFraction, PRIZE.wheel[spinPrizeWheel()]!);
  else if (kind === 'shark') wager('Card Shark, two rounds', SHARK.feeFraction, SHARK_SKILL.every((p) => Math.random() < p) ? SHARK.rounds[1].payout : 0);
  else if (kind === 'shuffler') {
    const fee = feeFor(st, SHUFFLER.feeFraction);
    const w = spinShuffler();
    const taps = (SHUFFLER.lengthsMs[w.length]! / 1000) * SHUFFLER_TAPS * 2;
    logVisit(`Shuffler, ${SHUFFLER_TAPS} taps a second`, (SHUFFLER.bonuses[w.bonus]! * taps * recentPay() - fee) / minute);
  } else if (kind === 'fortune') {
    const fee = feeFor(st, FORTUNE.feeFraction);
    const card = dealFortunes()[0]!;
    fortuneMinute = minute;
    if (placeStake(st, fee, kind)) startFortune(st, card, cardMult(card), fee);
  } else if (kind === 'investor') {
    const stake = stakeFor(st, INVESTOR.stakeFractions[2], kind);
    investMinute = minute;
    if (placeStake(st, stake.paid, kind)) startInvestment(st, stake);
  }
}
st.events.on('offerDone', (o) => { if (o.kind === 'fortune') logVisit('Fortune Teller, Auto only', (o.extra - o.fee) / fortuneMinute); });
function tickVisits(): void {
  tickOffers(st);
  if (investmentBack(st)) { const r = collectInvestment(st)!; logVisit('Investor at 50%', (r.back - r.put) / investMinute); }
  if (st.tables.length < 4 || !st.staff.floor) { nextVisit = 0; return; }
  if (!nextVisit) nextVisit = t + VISITOR_GAP_S;
  if (t >= nextVisit) { visit(pickRandomVisitor(st)); nextVisit += VISITOR_GAP_S; }
}

/** The payout upgrade the bot buys for a table, once it's unlocked. */
function pickDoubler(tableId: number): TableDoubler | null {
  const d = st.tableById(tableId)?.doubler ?? autoDoubler(tableId);
  return pur.canBuyDoubler(d, tableId).locked ? null : d;
}
function chooseDeckTable(): void {
  const open = st.tables.filter((x) => x.lines.length < Math.min(st.maxLines + 1, TABLE_DECK_COUNT));
  if (!open.length) return;
  open.sort((a, b) => pur.deckCost(a.id) - pur.deckCost(b.id) || a.id - b.id);
  if (st.activeTableId !== open[0]!.id) pur.selectTable(open[0]!.id);
}
/** NOUP=1 plays without upgrading tables, to compare. */
const canUpgrade = (): boolean => tableUpgradesOpen(st.angel.levels) && !process.env.NOUP;
/** When this run found every hand and how many tables it had then, its first full table, first upgrade (sim time) and upgrade count. */
let runLog: { auto?: number; hands?: number; tables?: number; opened: Record<number, number>; full?: number; up?: number; upgrades: number } = { opened: {}, upgrades: 0 };

/** The table type worth the most on a table, from what its hands pay now. */
function bestType(idx: number): CasinoBonusType {
  const tb = st.tables[idx]!;
  const e = eng as unknown as { _detectOptions(c: unknown, t: unknown, combo: number): object; _tickContext(): unknown };
  const opts = e._detectOptions(e._tickContext(), tb, 1);
  const gain: Partial<Record<CasinoBonusType, number>> = {};
  const deck = tb.lines[0]!.deck;
  for (let i = 0; i < 1500; i++) {
    deck.shuffle();
    for (const hd of st.handDetector.detect(deck.cards, opts).hands) {
      const cards = deck.cards.slice(hd.start, hd.start + hd.cardCount);
      for (const id of CASINO_BONUS_IDS) gain[id] = (gain[id] ?? 0) + hd.score * CASINO_BONUSES[id].value * boostShare(CASINO_BONUSES[id].target, hd.type, cards);
    }
  }
  return CASINO_BONUS_IDS.reduce((a, b) => (gain[b] ?? 0) > (gain[a] ?? 0) ? b : a);
}
/** Buys a Multi-Hand level and, with SHOP=1, notes when, table by table. */
function buyMultiHand(id: number): boolean {
  const cost = pur.multiHandCostFor(id);
  const ok = pur.buyMultiHand(id);
  if (ok) (shopLog[`Multi-Hand, Table ${id}`] ??= []).push(`${fmt(cost)} at ${((t - runStart) / 60).toFixed(1)}m/T${st.tables.length}`);
  return ok;
}
function wanted(): { cost: number; what: string; buy: () => boolean }[] {
  const out: { cost: number; what: string; buy: () => boolean }[] = [];
  const add = (c: { ok: boolean; cost: number }, what: string, buy: () => boolean) => { if (c.ok) out.push({ cost: c.cost, what, buy }); };
  chooseDeckTable();
  add(pur.canBuyLine(), 'deck', () => pur.buyLine());
  for (const tb of st.tables) add(pur.canBuyMultiHand(tb.id), 'mh', () => buyMultiHand(tb.id));
  add(pur.canBuyAutoShuffle(), 'auto', () => pur.buyAutoShuffle());
  if (TAPS) add(pur.canBuyCombo(), 'chain', () => pur.buyCombo());
  { const c = pur.canBuySpeed(); add(c, 'speed', () => { const ok = pur.buySpeed(); if (ok) (shopLog['Auto Speed'] ??= []).push(`${fmt(c.cost)} at ${fmtT(t - runStart)}/T${st.tables.length}`); return ok; }); }
  for (const tb of st.tables) { const d = pickDoubler(tb.id); if (d) { const c = pur.canBuyDoubler(d, tb.id); add(c, 'payout', () => {
    const ok = pur.buyDoubler(d, tb.id);
    if (ok && SHOP && (tb.id === st.tables[0]!.id || tb.doublerLevel === 1)) (shopLog['Payout upgrades'] ??= []).push(`Table ${tb.id} level ${tb.doublerLevel} ${fmt(c.cost)} at ${fmtT(t - runStart)}/T${st.tables.length}`);
    return ok;
  }); } }
  if (SHOP) {
    if (st.staff.floor && st.tables.length >= 4) st.fmLessons.visitors = true;
    const extra = (what: string, c: { ok: boolean; cost: number }, buy: () => boolean): void =>
      add(c, what, () => { const ok = buy(); if (ok) (shopLog[what] ??= []).push(`${fmt(c.cost)} at ${fmtT(t - runStart)}/T${st.tables.length}`); return ok; });
    extra('Night Safe', pur.canBuyNightSafe(), () => pur.buyNightSafe());
    extra('Bigger Tip Jars', pur.canBuyTipJar(), () => pur.buyTipJar());
    extra('Valet Parking', pur.canBuyValet(), () => pur.buyValet());
    if (st.tables.length >= RUSH_TABLES) for (const id of RUSH_UPGRADE_IDS) extra(RUSH_UPGRADES[id].name, pur.canBuyRush(id), () => pur.buyRush(id));
  }
  add(pur.canBuyTable(), 'NEW TABLE', () => { const ok = pur.buyTable(); tunePayTables(); return ok; });
  if (canUpgrade()) for (const tb of st.tables) {
    if (tb.lines.length < TABLE_DECK_COUNT) continue;
    const cost = tableUpgradeCost(tb.charms.length);
    if (st.cash >= cost) out.push({ cost, what: 'upgrade', buy: () => { pur.selectTable(tb.id); const ok = pur.upgradeTable(process.env.TYPE as CasinoBonusType | undefined ?? bestType(st.tables.indexOf(tb))); if (ok) { runLog.upgrades++; runLog.up ??= t; } return ok; } });
  }
  return out;
}
/** What the bot saves up for: the next table, or with ROTATE=1 the newest
 *  table's own decks and Multi-Hand and some Auto Speed, then the round of Table 1's decks. */
function savingFor(): { cost: number; buy?: () => boolean } | null {
  const tb = pur.canBuyTable();
  if (process.env.ROTATE && !(st.angel.cashOuts ?? 0) && st.shop.autoShuffleUnlocked) {
    const speed = st.tables.length === 1 ? 1 : Math.min(st.tables.length + 1, ECONOMY.autoShuffleSpeedMaxTier);
    const buySpeed = { cost: pur.canBuySpeed().cost, buy: () => wanted().find((x) => x.what === 'speed')!.buy() };
    if (st.tables.length === 1) return st.shop.autoShuffleSpeedTier < speed ? buySpeed : { cost: tb.cost };
    const newest = st.tables[st.tables.length - 1]!;
    const deckGoal = (tb2: typeof newest, goal: number) => tb2.lines.length < Math.min(st.maxLines + 1, TABLE_DECK_COUNT, goal)
      ? { cost: pur.deckCost(tb2.id), buy: () => { pur.selectTable(tb2.id); return pur.buyLine(); } } : null;
    const handGoal = (level: number) => newest.multiHand < level
      ? { cost: pur.multiHandCostFor(newest.id), buy: () => buyMultiHand(newest.id) } : null;
    const goal = deckGoal(newest, 1 + DECKS_PER_ROUND) ?? handGoal(1)
      ?? deckGoal(newest, 1 + DECKS_PER_ROUND * ROTATION_ROUND) 
      ?? (st.shop.autoShuffleSpeedTier < speed ? buySpeed : null) ?? handGoal(2)
      ?? deckGoal(st.tables[0]!, 1 + DECKS_PER_ROUND * (st.tables.length + 1)) ?? handGoal(3);
    if (goal) return goal;
  }
  return tb.ok || tb.reason === 'Not enough cash' ? { cost: tb.cost } : null;
}
function nextGoal(): number {
  const costs: number[] = [];
  const push = (c: { cost: number; ok: boolean; reason?: string }) => { if (c.ok || c.reason === 'Not enough cash') costs.push(c.cost); };
  chooseDeckTable();
  push(pur.canBuyLine()); push(pur.canBuyAutoShuffle()); push(pur.canBuySpeed()); push(pur.canBuyTable());
  for (const tb of st.tables) { push(pur.canBuyMultiHand(tb.id)); const d = pickDoubler(tb.id); if (d) push(pur.canBuyDoubler(d, tb.id)); }
  const goal = savingFor();
  if (goal && goal.cost > st.cash && goal.cost / rate < 900) return goal.cost;
  if (canUpgrade()) for (const x of st.tables) if (x.lines.length >= TABLE_DECK_COUNT) costs.push(tableUpgradeCost(x.charms.length));
  return costs.length ? Math.min(...costs) : Infinity;
}
function buyAll(): void {
  for (let g = 0; g < 600; g++) {
    const w = wanted();
    if (!w.length) break;
    w.sort((a, b) => a.cost - b.cost);
    const goal = savingFor();
    if (goal?.buy && goal.cost <= st.cash) w.unshift({ cost: goal.cost, what: 'deck', buy: goal.buy });
    const ti = goal?.buy ? -1 : w.findIndex((x) => x.what === 'NEW TABLE');
    if (goal?.buy) w.splice(0, w.length, ...w.filter((x) => x.what !== 'NEW TABLE'));
    if (ti > 0) w.unshift(...w.splice(ti, 1));
    if (ti < 0 && goal && goal.cost > st.cash && goal.cost / rate < 900) {
      const small = w.filter((x) => x.cost <= goal.cost * 0.02);
      if (!small.length) break;
      w.splice(0, w.length, ...small);
    }
    if (!w[0]!.buy()) break;
    ach.checkAll();
  }
}
const allMaxed = (): boolean => Object.values(ANGEL_UPGRADES).every((d) => (st.angel.levels[d.id] ?? 0) >= d.maxLevel);
/** What's left once the list is done: everything else, cheapest first. */
const REST = Object.values(ANGEL_UPGRADES).filter((d) => !PRIORITY.some((p) => p.split(':')[0] === d.id)).sort((a, b) => (a.costs?.[0] ?? a.baseCost) - (b.costs?.[0] ?? b.baseCost)).map((d) => d.id);
function spendPlatinum(): string[] {
  const got: string[] = [];
  for (let again = true; again;) {
    again = false;
    for (const p of [...PRIORITY, ...REST]) {
      const [id, upTo] = p.split(':') as [string, string?];
      if (upTo && (st.angel.levels[id] ?? 0) >= Number(upTo)) continue;
      if ((st.angel.levels[id] ?? 0) >= ANGEL_UPGRADES[id]!.maxLevel) continue;
      // Far away: one step closer.
      const next = [id, pur.talentWay(id)?.path[0]].find((x) => x && pur.buyAngelUpgrade(x));
      if (next) { got.push(next); again = true; break; }
    }
  }
  const king = (process.env.KING ?? KING_IDS.find((k) => k === 'all_or_nothing')) as KingId;
  if (kingsLearned(st).includes(king)) pickKing(st, king);
  return got;
}

// The game clock follows simulated time.
const T0 = Date.now();
Date.now = () => T0 + t * 1000;
// Rounds to finish before cashing out, run by run (the last one repeats).
// A run that needs more rounds than that to cash out plays them.
const PATTERN = (process.env.PATTERN ?? String(CHIPS_TARGET)).split(',').map(Number);
// KEY=value arguments override TABLE_TUNING. LOAD / SAVE carry a finished first
// run between calls (as JSON), so later runs can be compared without replaying it.
for (const kv of process.argv.slice(2).filter((a) => a.includes('='))) {
  const [k, v] = kv.split('=') as [string, string];
  if (k in TABLE_TUNING) (TABLE_TUNING as Record<string, number>)[k] = Number(v);
}
if (process.env.CM_AT) STAFF_ROLES.casino.tablesNeeded = Number(process.env.CM_AT);
let firstRun = 1;
const RULE_RUN = Number(process.env.RULE_RUN ?? 4);
// ALL: start with the whole map learned (ALL=old: only the talents from before the map), to see late runs.
if (process.env.ALL) {
  for (const d of Object.values(ANGEL_UPGRADES)) if (process.env.ALL !== 'old' || !TALENTS_2027.has(d.id)) st.angel.levels[d.id] = d.maxLevel;
  st.angel.cashOuts = 9;
  st.kings.next = process.env.ALL === 'old' ? null : ((process.env.KING ?? 'all_or_nothing') as KingId);
  st.staffMet.floor = st.staffMet.pit = st.staffMet.casino = true;
  st.resetRun();
}
if (process.env.LOAD) {
  const { snap, at, bank } = JSON.parse(readFileSync(process.env.LOAD, 'utf8'));
  t = at; firstRun = 2;
  st.loadFromJSON(snap);
  st.angel.levels = {};
  st.angel.angelsBanked = bank;
  spendPlatinum();
}
/** ROUNDS: every table's decks and Multi-Hand, and shuffle counts already printed. */
const floorLine = (): string => `decks ${st.tables.map((x) => x.lines.length).join('/')} (cap ${st.maxLines + 1}), Multi-Hand ${st.tables.map((x) => x.multiHand).join('/')}, earned ${fmt(st.stats.runMoney)}`;
const floorAt = new Set<number>();
eng.shuffleAll({ silent: true, manual: false });
console.log(`Cash-out pattern: ${PATTERN.join(', ')} rounds a run · priority: ${PRIORITY.join(' > ')}`);
console.log('run  length  all hands (tables)  casino mgr  plat  total  1st full  1st upgrade  upgrades  bought');
runStart = t;
for (let run = firstRun; run <= MAX_RUNS; run++) {
  let hiredAt: number | null = null;
  const minTables = process.env.UNTIL_CM && st.staffMet.casino ? 0 : Number(process.env.TABLES ?? 0);
  for (;;) {
    buyAll();
    if (st.shop.autoShuffleUnlocked) runLog.auto ??= t;
    for (let n = 2; n <= st.tables.length; n++) if (!runLog.opened[n]) {
      runLog.opened[n] = t;
      if (process.env.ROUNDS && run === firstRun) console.log(`     table ${n} at ${fmtT(t - runStart)}: decks ${st.tables.map((x) => x.lines.length).join('/')} (cap ${st.maxLines + 1}), Multi-Hand ${st.tables.map((x) => x.multiHand).join('/')}, ${fmt(rate)}/s, ${fmt(st.stats.totalShuffles)} shuffles`);
    }
    if (process.env.ROUNDS && run === firstRun) for (const n of [300_000, 600_000]) if (st.stats.totalShuffles >= n && !floorAt.has(n)) {
      floorAt.add(n);
      console.log(`     ${fmt(n).slice(1)} shuffles at ${fmtT(t - runStart)}: ${floorLine()}`);
    }
    if (st.tables.some((x) => x.lines.length >= TABLE_DECK_COUNT)) runLog.full ??= t;
    if (st.staff.casino && hiredAt === null) { hiredAt = t; }
    if (process.env.SAVE12 && st.tables.length >= 12) {
      writeFileSync(process.env.SAVE12, JSON.stringify(st.toJSON()));
      console.log(`Table 12 in run ${run}, ${fmtT(t)} of play`);
      process.exit(0);
    }
    if (runLog.hands !== undefined) runLog.tables ??= st.tables.length;
    if (st.runComplete && st.tables.length >= Math.min(st.tableCap, minTables) && (Math.min(st.tableCap, minTables) < STAFF_ROLES.casino.tablesNeeded || st.staff.casino)) {
      if (st.runRounds >= PATTERN[Math.min(run, PATTERN.length) - 1]!) break;
    }
    const need = nextGoal() - st.cash;
    const maxStep = st.offers.fortune ? 15 : t - runStart < 3600 ? 20 : VISITORS ? 60 : 120;
    step(Math.min(maxStep, Math.max(1, Number.isFinite(need) ? need / rate : maxStep)));
    if (t - runStart > 72 * 3600) { console.log('run stalled'); process.exit(1); }
  }
  if (process.env.RULE && run === RULE_RUN) console.log(`under ${RULES[st.house.active!].name}: ${fmtT(t - runStart)}, ${st.tables.length} tables, ${st.totalLines()} decks, earned ${fmt(st.stats.runMoney)}, pays ${st.platinumPending}`);
  if (process.env.RULE && run === RULE_RUN - 1) st.house.next = RULE_IDS.find((id) => id === process.env.RULE) as RuleId;
  if (process.env.ROUNDS) console.log(`     cash-out ${run} at ${fmtT(t - runStart)}: ${floorLine()}, ${fmt(st.stats.totalShuffles).slice(1)} shuffles, cash ${fmt(st.cash)}`);
  const plat = st.platinumPending;
  const tipLine = `tips ${Math.round((tipped / st.stats.runMoney) * 100)}% of the run's money, ${st.tipJarsCollected} jars emptied so far`;
  tipped = 0;
  const len = t - runStart;
  pur.cashOut();
  windowsSeen = 0;
  if (run === 1 && process.env.SAVE) writeFileSync(process.env.SAVE, JSON.stringify({ snap: st.toJSON(), at: t, bank: st.angel.angelsBanked }));
  const bought = spendPlatinum();
  const since = (x?: number): string => x === undefined ? '-' : fmtT(x - runStart);
  console.log(`${String(run).padStart(3)}  ${fmtT(len).padStart(6)}  ${`${since(runLog.hands)} (${runLog.tables})`.padStart(18)}  ${since(hiredAt ?? undefined).padStart(10)}  ${String(plat).padStart(4)}  ${fmtT(t).padStart(6)}  ${since(runLog.full).padStart(8)}  ${since(runLog.up).padStart(11)}  ${String(runLog.upgrades).padStart(8)}  ${bought.join(', ')}`);
  console.log(`     Auto-Shuffle at ${since(runLog.auto)} · tables opened: ${Object.entries(runLog.opened).map(([n, at]) => `${n} at ${fmtT(at - runStart)}`).join(' · ')} · ${tipLine}`);
  if (SHOP) for (const [what, at] of Object.entries(shopLog)) console.log(`     ${what}: ${at.join(' · ')}`);
  shopLog = {};
  runStart = t;
  led = {}; leadFrom = t;
  royalsFrom = st.stats.royalFlushesFound;
  runLog = { opened: {}, upgrades: 0 };
  eng.shuffleAll({ silent: true, manual: false });
  if (allMaxed()) { console.log(`\nEVERYTHING BOUGHT after ${run} runs · ${fmtT(t)} of play · income mult ×${computeAngelEffects(st.angel.levels, st.angel.angelsLifetime).incomeMult.toFixed(2)}`); break; }
}
console.log(`Collection laps (on-screen play) ended at: ${lapEnds.map(fmtT).join(', ') || 'none yet'}`);
console.log(`Tip Collector tiers at: ${tipTiers.join(', ') || 'none yet'}`);
console.log(`Each took: ${lapEnds.map((x, i) => fmtT(x - (lapEnds[i - 1] ?? 0))).join(', ')}`);
for (const [what, v] of Object.entries(visits).sort()) {
  const sorted = v.slice().sort((a, b) => a - b);
  const at = (p: number): string => sorted[Math.floor(p * (sorted.length - 1))]!.toFixed(1);
  console.log(`${what.padEnd(28)} ${String(v.length).padStart(4)} visits · worth ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)} min of pay on average (worst tenth ${at(0.1)}, middle ${at(0.5)}, best tenth ${at(0.9)})`);
}
if (trophies.length) console.log(`Hand trophies:\n  ${trophies.join('\n  ')}`);
