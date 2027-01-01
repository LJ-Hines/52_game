/**
 * Bonus Runs checks: starts a run with every pick, plays it with the real
 * engine, saves and loads half way, ends it won, lost and given up, and checks
 * that the real casino only ever gained.
 *
 *   npx tsx scripts/check-bonus.ts <save.json>   (a save with 12 tables, see sim-campaign's SAVE12)
 */
import './sim-shim';
import { readFileSync } from 'node:fs';
import { BOOST_IDS, GOAL_IDS, HANDICAP_IDS, REWARD_IDS, goalTarget, offeredGoals, offeredHandicaps, offeredRewards, dealOffer, recordTotals, type BonusPicks } from '../src/game/bonusRun';
import { bonusPower, currentOffer, goHome, quitBonusRun, resumeBonusRun, startBonusRun, tickBonusRun } from '../src/game/bonusSession';
import { TRACKED_HANDS, collectionTotals, handsOfType } from '../src/game/handCollection';
import { Purchases } from '../src/game/purchase';
import { loadChipShop } from '../src/game/chipShop';
import { computeMultiplier, holdChain, slideChain, tickManualClick } from '../src/game/combo';
import { slideRate } from '../src/game/comboLapse';
import { tickVisitors } from '../src/game/visitors';
import { ShuffleEngine } from '../src/game/shuffle';
import { GameState } from '../src/game/state';

const raw = readFileSync(process.argv[2]!, 'utf8');
let bad = 0;
const ok = (what: string, pass: boolean, more: unknown = ''): void => { if (!pass) { bad++; console.log('FAIL', what, more); } };
const fresh = (): GameState => { const s = new GameState(); s.loadFromJSON(JSON.parse(raw)); s.bonus.open = true; return s; };
const shape = (s: GameState): string => JSON.stringify([s.tables.map((t) => [t.id, t.lines.length, t.multiHand, t.charms]), s.angel, s.shop, s.pit.charms.length, s.house, s.achievementTiers['shuffle_master']]);

const power = bonusPower(fresh());
let slowest = 0;
const n = Math.max(BOOST_IDS.length, HANDICAP_IDS.length, GOAL_IDS.length, REWARD_IDS.length);
for (let i = 0; i < n; i++) for (const end of ['won', 'lost', 'quit'] as const) {
  const s = fresh();
  // Rotate every list, so each card comes up.
  const turn = <T>(l: readonly T[], by: number): T[] => l.map((_, j) => l[(j + by) % l.length]!);
  s.bonus.offer = { boosts: turn(BOOST_IDS, i), handicaps: turn(HANDICAP_IDS, i * 3), goals: turn(GOAL_IDS, i), rewards: turn(REWARD_IDS, i) };
  const o = currentOffer(s);
  const boost = o.boosts[0]!, handicap = offeredHandicaps(o, boost)[0]!, goal = offeredGoals(o, handicap, boost)[0]!;
  const picks: BonusPicks = { boost, handicap, goal, reward: offeredRewards(o, goal, s.bonus)[0]! };
  const name = `${Object.values(picks).join('/')} ${end}`;
  const was = { cash: s.cash, life: s.stats.lifetimeMoney, sh: s.stats.totalShuffles, pairs: s.stats.totalPairs, uniq: s.shuffleArchive.uniqueCount, book: collectionTotals(s.handCollection).discovered, shape: shape(s), chips: s.angel.angelsBanked, boxes: s.pit.boxes };
  ok(`${name}: starts`, startBonusRun(s, picks, goalTarget(goal, handicap, power)));
  ok(`${name}: fresh`, s.cash === 0 && s.stats.runMoney === 0 && s.tables.length === (boost === 'four_tables' ? 4 : 1), [s.cash, s.tables.length]);
  let engine = new ShuffleEngine(s), pur = new Purchases(s);
  let g = s;
  for (let k = 0; k < 40; k++) {
    engine.shuffleAll({ silent: true, manual: true });
    pur.buyLine(); pur.buyMultiHand(g.activeTableId);
    const t0 = performance.now(); tickBonusRun(g, 1000); slowest = Math.max(slowest, performance.now() - t0);
    if (k === 20 && !g.bonusRun!.done) {
      const saved = JSON.parse(JSON.stringify(g.saveJSON()));
      const run = JSON.stringify(g.bonusRun), cash = g.cash, home = g.home!.cash;
      g = new GameState(); g.loadFromJSON(saved);
      ok(`${name}: the save is the real casino`, g.cash === home && !g.bonusRun && shape(g) === was.shape);
      ok(`${name}: resumes`, resumeBonusRun(g) && g.cash === cash && JSON.stringify(g.bonusRun) === run && g.home?.cash === home);
      engine = new ShuffleEngine(g); pur = new Purchases(g);
    }
  }
  const dealt = g.stats.totalShuffles - g.bonusRun!.from['totalShuffles']!, homeSh = g.home!.stats.totalShuffles;
  if (end === 'quit') quitBonusRun(g); else if (!g.bonusRun!.done) g.bonusRun!.done = end; else if (end === 'lost') g.bonusRun!.done = 'lost';
  const got = goHome(g)!;
  ok(`${name}: home`, !g.bonusRun && !g.home && !g.saveJSON().bonusCasino);
  if (picks.reward !== 'charm' || end !== 'won') ok(`${name}: same casino`, shape(g).replace(/"angelsBanked":\d+,"angelsLifetime":\d+/, '') === was.shape.replace(/"angelsBanked":\d+,"angelsLifetime":\d+/, ''));
  ok(`${name}: earned`, g.cash > was.cash && g.stats.lifetimeMoney > was.life && g.stats.totalPairs > was.pairs && g.shuffleArchive.uniqueCount > was.uniq && got.earned > 0);
  ok(`${name}: shuffles join`, g.stats.totalShuffles >= homeSh + dealt, [g.stats.totalShuffles, homeSh, dealt]);
  ok(`${name}: the book fills`, collectionTotals(g.handCollection).discovered > was.book && got.hands > 0);
  if (end === 'won') {
    const paid = { charm: !!got.charm, double: g.bonus.doubleMs > 0, cash: got.cash > 0, boxes: g.pit.boxes > was.boxes, pay: g.bonus.pay > 0, rush: g.rush.until > Date.now(), platinum: g.angel.angelsBanked > was.chips }[picks.reward];
    ok(`${name}: paid`, paid);
  } else ok(`${name}: not paid`, !got.charm && !got.cash && g.bonus.won === 0 && g.angel.angelsBanked === was.chips && g.pit.boxes === was.boxes && g.bonus.pay === 0);
}
// Records: what counts, the fastest time, streaks, and the save.
{
  const s = fresh();
  Object.assign(s.bonus, { played: 2, won: 1 }); // from before records were kept
  const play = (end: 'won' | 'lost' | 'quit', min: number): ReturnType<typeof goHome> => {
    s.bonus.offer = { boosts: [...BOOST_IDS], handicaps: [...HANDICAP_IDS], goals: [...GOAL_IDS], rewards: [...REWARD_IDS] };
    const o = currentOffer(s), boost = o.boosts[0]!, handicap = offeredHandicaps(o, boost)[0]!, goal = offeredGoals(o, handicap, boost)[0]!;
    startBonusRun(s, { boost, handicap, goal, reward: offeredRewards(o, goal, s.bonus)[0]! }, 1e30);
    s.bonusRun!.playedMs = min * 60_000; s.bonusRun!.done = end;
    return goHome(s);
  };
  const a = play('won', 12), b = play('won', 14), c = play('won', 9);
  ok('records: first, slower, faster', a!.best?.first === true && b!.best === null && c!.best?.beat === 12 * 60_000, [a!.best, b!.best, c!.best]);
  play('quit', 2);
  ok('records: a quick quit leaves no mark', s.bonus.played === 5 && s.bonus.records.streak === 3);
  play('lost', 15); play('quit', 6);
  const r = s.bonus.records, t = recordTotals(s.bonus);
  ok('records: totals', s.bonus.played === 7 && s.bonus.won === 4 && r.lost === 1 && r.quit === 1 && r.streak === 0 && r.bestStreak === 3 && r.playedMs === 56 * 60_000 && r.longestMs === 15 * 60_000, r);
  ok('records: times', t.fastest?.ms === 9 * 60_000 && Math.round(t.averageMs! / 1000) === 700 && t.earlier === 2, t);
  for (let i = 0; i < 8; i++) play('won', 10);
  ok('records: the list stops at ten', s.bonus.records.log.length === 10);
  const g = new GameState(); g.loadFromJSON(JSON.parse(JSON.stringify(s.saveJSON())));
  ok('records: save and load', JSON.stringify(g.bonus) === JSON.stringify(s.bonus));
  s.resetRun();
  ok('records: kept through a cash-out', s.bonus.records.log.length === 10);
}
// A book that fills up during a run: the round counts, and its party waits at home.
{
  const s = fresh();
  for (const t of TRACKED_HANDS) for (const i of handsOfType(t)) s.handCollection.found[t].add(i);
  const pairs = s.handCollection.found['One Pair'];
  for (const i of [...pairs].slice(0, 3)) pairs.delete(i);
  const rounds = s.runRounds, laps = s.collectionLaps;
  const o = currentOffer(s), boost = o.boosts[0]!, handicap = offeredHandicaps(o, boost)[0]!, goal = offeredGoals(o, handicap, boost)[0]!;
  startBonusRun(s, { boost, handicap, goal, reward: offeredRewards(o, goal, s.bonus)[0]! }, 1e30);
  let t = 0;
  for (; t < 7200 && s.home!.runRounds === rounds; t++) tickBonusRun(s, 1000);
  ok('book ends: the round counts', s.home!.runRounds === rounds + 1 && s.home!.collectionLaps === laps + 1);
  ok('book ends: nothing shows in the bonus casino', !s.collectionPartyDue && !!s.bonusRun);
  if (!s.bonusRun!.done) quitBonusRun(s);
  goHome(s);
  ok('book ends: party at home', s.collectionPartyDue && s.runRounds === rounds + 1);
}
// Time away: hands count, a run can finish, and no extra rounds are paid.
{
  const HOUR = 3_600_000;
  const away = (ms: number, prep?: (s: GameState) => void) => {
    const s = fresh(); prep?.(s);
    const was = { pairs: s.stats.totalPairs, rounds: s.runRounds, book: collectionTotals(s.handCollection).discovered, need: s.roundsNeeded, mission: s.weekly.baseline.handsFound };
    const t0 = performance.now();
    const r = new ShuffleEngine(s).catchUpOffline(ms, Infinity);
    return { s, r, was, took: performance.now() - t0, book: collectionTotals(s.handCollection) };
  };
  const empty = (s: GameState): void => { for (const t of TRACKED_HANDS) s.handCollection.found[t].clear(); };
  const short = away(HOUR / 60), hour = away(HOUR / 3, empty), long = away(48 * HOUR), full = away(48 * HOUR, (s) => { s.runRounds = s.roundsNeeded; });
  ok('away a minute: hands found', short.r.hands > 0 && short.r.rounds === 0 && short.s.stats.totalPairs > short.was.pairs, short.r.hands);
  ok('away: the run finishes, no extra rounds', long.s.runRounds === long.was.need && long.s.runComplete && long.s.collectionPartyDue, [long.s.runRounds, long.was.need]);
  ok('away: the next book keeps its last hand', long.book.total - long.book.discovered === 1, long.book);
  ok('away with the run done: no more rounds', full.r.rounds === 0 && full.book.total - full.book.discovered === 1);
  ok('away: saves and loads', (() => { const g = new GameState(); g.loadFromJSON(JSON.parse(JSON.stringify(long.s.saveJSON()))); return g.runRounds === long.s.runRounds && collectionTotals(g.handCollection).discovered === long.book.discovered; })());
  console.log(`away 20 min from an empty book: ${(100 * hour.book.discovered / hour.book.total).toFixed(1)}% · 48 h took ${long.took.toFixed(0)} ms`);
}
// Staff: whoever you've hired before joins by themselves; newcomers apply. In a bonus run nobody applies.
{
  const at = (tables: number, prep: (s: GameState) => void) => {
    const s = fresh(); s.visitor = null; s.angel.levels['staff_contracts'] = 0;
    s.staff = { floor: false, pit: false, casino: false }; s.staffMet = { floor: false, pit: false, casino: false };
    s.tables = s.tables.slice(0, tables); prep(s); tickVisitors(s, Date.now() + 1e9);
    return `${s.staff.floor ? 'F' : ''}${s.staff.pit ? 'P' : ''}${s.staff.casino ? 'C' : ''}|${s.visitor?.kind ?? ''}`;
  };
  const met = (s: GameState): void => { s.staffMet = { floor: true, pit: true, casino: false }; };
  const cases: [string, string, string][] = [
    ['first run, 2 tables', at(2, () => {}), '|applicant_floor'],
    ['later run, 1 table', at(1, (s) => { met(s); s.offers.invest = null; }), '|'],
    ['later run, 2 tables', at(2, met), 'F|'],
    ['later run, 6 tables', at(6, met), 'FP|'],
    ['later run, 10 tables, new Casino Manager', at(10, met), 'FP|applicant_casino'],
    ['all met', at(10, (s) => { s.staffMet = { floor: true, pit: true, casino: true }; }), 'FPC|'],
    ['Self-Service rule', at(10, (s) => { met(s); s.house.active = 'no_staff'; }), '|'],
    ['Staff Contracts 1', at(5, (s) => { met(s); s.angel.levels['staff_contracts'] = 1; }), 'FP|'],
  ];
  for (const [name, got, want] of cases) ok(`staff: ${name}`, got.replace(/\|(?!applicant).*/, '|') === want, got);
}
// The Shuffle Chain slides once its window has run out, and a click catches it.
{
  const s = fresh(); const c = s.combo; const T = 1e9;
  s.achievementTiers['set_combo_king'] = 0; s.chipShop.comboInsurance = 0;
  const after = (sec: number, prep = (): void => {}, steps = 1): number => {
    Object.assign(c, { count: 1001, lastClickAt: T, slidAt: 0, streak: 50 }); prep();
    for (let i = 1; i <= steps; i++) slideChain(c, slideRate(s), 2, T + (sec * 1000 * i) / steps);
    return computeMultiplier(c.count, 2);
  };
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.002;
  ok('chain: safe for 3 s', after(3) === 2);
  ok('chain: 13 s leaves x1.5', near(after(13), 1.5) && near(after(13, undefined, 104), 1.5), after(13));
  ok('chain: gone at 23 s', after(23.1) === 1 && c.count === 0);
  ok('chain: overlong one slides from the cap', near(after(13, () => { c.count = 5000; }), 1.5));
  after(13); tickManualClick(c, T + 13_000, 2);
  ok('chain: a click catches it', c.count === 502 && c.streak === 1 && !c.slidAt, c);
  after(13); holdChain(c, T + 60_000); slideChain(c, 1, 2, T + 60_000);
  ok('chain: held while a window is open', near(computeMultiplier(c.count, 2), 1.5), c.count);
  s.achievementTiers['set_combo_king'] = 1;
  ok('chain: Combo King halves it', near(after(23), 1.5));
  s.chipShop.comboInsurance = 5;
  ok('chain: with Insurance too', near(after(23), 1.75));
  s.chipShop = loadChipShop({ chips: 1, comboInsurance: 8 });
  ok('chain: spare charges paid back', s.chipShop.comboInsurance === 5 && s.chipShop.chips === 37, s.chipShop);
}
// Offers always hold three cards a step, whatever is picked.
for (let i = 0; i < 2000; i++) {
  const o = dealOffer(), s = { pay: 0 } as GameState['bonus'];
  for (const b of o.boosts) for (const x of offeredHandicaps(o, b)) for (const g of offeredGoals(o, x, b)) if (offeredHandicaps(o, b).length !== 3 || new Set(offeredGoals(o, x, b)).size !== 3 || offeredRewards(o, g, s).length !== 3) ok('three cards', false, [b, x, g]);
}
for (const g of GOAL_IDS) console.log(g.padEnd(15), HANDICAP_IDS.map((x) => `${x} ${goalTarget(g, x, power).toExponential(1)}`).join(' · '));
console.log(bad ? `${bad} FAILED` : 'ALL OK', `· slowest tick ${slowest.toFixed(1)} ms · power ${power.toFixed(0)}`);
process.exit(bad ? 1 : 0);
