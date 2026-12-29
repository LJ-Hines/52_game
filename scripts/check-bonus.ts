/**
 * Bonus Runs checks: starts a run with every pick, plays it with the real
 * engine, saves and loads half way, ends it won, lost and given up, and checks
 * that the real casino only ever gained.
 *
 *   npx tsx scripts/check-bonus.ts <save.json>   (a save with 12 tables, see sim-campaign's SAVE12)
 */
import './sim-shim';
import { readFileSync } from 'node:fs';
import { BOOST_IDS, GOAL_IDS, HANDICAP_IDS, REWARD_IDS, goalTarget, offeredGoals, offeredHandicaps, offeredRewards, dealOffer, type BonusPicks } from '../src/game/bonusRun';
import { bonusPower, currentOffer, goHome, quitBonusRun, resumeBonusRun, startBonusRun, tickBonusRun } from '../src/game/bonusSession';
import { Purchases } from '../src/game/purchase';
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
  const was = { cash: s.cash, life: s.stats.lifetimeMoney, sh: s.stats.totalShuffles, pairs: s.stats.totalPairs, uniq: s.shuffleArchive.uniqueCount, book: s.handCollection.size, shape: shape(s), chips: s.angel.angelsBanked, boxes: s.pit.boxes };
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
  ok(`${name}: book untouched`, g.handCollection.size === was.book);
  if (end === 'won') {
    const paid = { charm: !!got.charm, double: g.bonus.doubleMs > 0, cash: got.cash > 0, boxes: g.pit.boxes > was.boxes, pay: g.bonus.pay > 0, rush: g.rush.until > Date.now(), platinum: g.angel.angelsBanked > was.chips }[picks.reward];
    ok(`${name}: paid`, paid);
  } else ok(`${name}: not paid`, !got.charm && !got.cash && g.bonus.won === 0 && g.angel.angelsBanked === was.chips && g.pit.boxes === was.boxes && g.bonus.pay === 0);
}
// Offers always hold three cards a step, whatever is picked.
for (let i = 0; i < 2000; i++) {
  const o = dealOffer(), s = { pay: 0 } as GameState['bonus'];
  for (const b of o.boosts) for (const x of offeredHandicaps(o, b)) for (const g of offeredGoals(o, x, b)) if (offeredHandicaps(o, b).length !== 3 || new Set(offeredGoals(o, x, b)).size !== 3 || offeredRewards(o, g, s).length !== 3) ok('three cards', false, [b, x, g]);
}
for (const g of GOAL_IDS) console.log(g.padEnd(15), HANDICAP_IDS.map((x) => `${x} ${goalTarget(g, x, power).toExponential(1)}`).join(' · '));
console.log(bad ? `${bad} FAILED` : 'ALL OK', `· slowest tick ${slowest.toFixed(1)} ms · power ${power.toFixed(0)}`);
process.exit(bad ? 1 : 0);
