/**
 * Checks Today's Push for 52! (game/dailyPush.ts): when it opens, which
 * missions a casino is dealt, what finishing them does to the speed, and time
 * away. Run: npx --yes tsx scripts/check-push.ts
 */
import './sim-shim';
import { PUSH, PUSH_MISSIONS, attachPush, finishPushMission, freshPush, notePool, openPush, pushMissionDone, pushPool, pushTime } from '../src/game/dailyPush';
import { Purchases } from '../src/game/purchase';
import { ShuffleEngine } from '../src/game/shuffle';
import { GameState } from '../src/game/state';
import { openBonusCasino } from '../src/game/bonusSession';
import { dealOffer, offeredBoosts, offeredGoals, offeredHandicaps, offeredRewards } from '../src/game/bonusRun';
import { autoIntervalMs, baseIntervalMs } from '../src/game/trials';

let bad = 0;
const ok = (what: string, good: boolean, got?: unknown): void => {
  if (!good) bad++;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${good ? '' : ` (${JSON.stringify(got)})`}`);
};
const HOUR = 3_600_000;
const ids = (s: GameState): string[] => s.push.missions.map((m) => m.id);

/** A casino with `n` tables and everything they bring. */
function casino(n: number): GameState {
  const s = new GameState();
  s.angel.levels.more_tables = 9;
  s.angel.cashOuts = 4;
  s.shop.autoShuffleUnlocked = s.shop.autoShuffleEnabled = s.shop.comboUnlocked = true;
  const buy = new Purchases(s);
  while (s.tables.length < n) {
    s.cash = 1e60;
    if (!buy.buyTable()) throw new Error(`table ${s.tables.length + 1} can't be bought`);
  }
  s.staff = { floor: true, pit: true, casino: true };
  s.fmLessons = { hot: true, popularity: true, visitors: true };
  return s;
}
const realNow = Date.now;
/** Move the clock on. */
let skew = 0;
Date.now = () => realNow() + skew;
const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...a: unknown[]) { super(...(a.length ? a : [RealDate.now()]) as [number]); } } as DateConstructor;

ok('Closed at 11 tables', !casino(11).push.open);
const s = casino(12);
ok('Opens with the 12th table, with 3 missions', s.push.open && s.push.missions.length === 3, s.push);

// Every day for a year: three different missions this casino can do.
const seen: Record<string, number> = {};
let fine = true;
for (let d = 0; d < 365; d++) {
  skew += 24 * HOUR;
  freshPush(s);
  const mine = ids(s);
  fine &&= new Set(mine).size === 3 && s.push.missions.every((m) => PUSH_MISSIONS[m.id].open(s) && m.have === 0);
  for (const id of mine) seen[id] = (seen[id] ?? 0) + 1;
}
ok('A year of days: 3 different missions, all of them possible', fine);
ok('Every mission comes up', Object.keys(seen).length === Object.keys(PUSH_MISSIONS).length, seen);
console.log('     days each came up:', JSON.stringify(seen));

// A cash-out swaps what a one-table run can't do, and keeps what's done.
let swaps = true;
for (let d = 0; d < 60; d++) {
  skew += 24 * HOUR;
  freshPush(s);
  const t = new GameState();
  t.loadFromJSON(JSON.parse(JSON.stringify(s.toJSON())));
  const first = t.push.missions[0]!;
  first.have = PUSH_MISSIONS[first.id].goal;
  t.resetRun();
  freshPush(t);
  swaps &&= t.push.open && t.push.missions.length === 3 && t.push.missions.some((m) => m.id === first.id && pushMissionDone(m))
    && t.push.missions.every((m) => pushMissionDone(m) || PUSH_MISSIONS[m.id].open(t));
}
ok('After a cash-out every mission left can be done on one table', swaps);

// Finishing.
const before = autoIntervalMs(s);
let done = 0;
s.events.on('push', (e) => { if (e.phase === 'done') done++; });
for (let i = 0; i < 5; i++) finishPushMission(s);
ok('Three missions finish the day, once', done === 1 && s.push.days === 1, [done, s.push.days]);
ok('Twice as fast, and 1% for good', Math.abs(autoIntervalMs(s) - before / PUSH.boost / 1.01) <= 2, [before, autoIntervalMs(s)]);
ok('The ordinary speed only has the 1%', Math.abs(baseIntervalMs(s) - before / 1.01) <= 1);
const copy = new GameState();
copy.loadFromJSON(JSON.parse(JSON.stringify(s.toJSON())));
ok('Saved and loaded', JSON.stringify(copy.push) === JSON.stringify(s.push), copy.push);
copy.resetRun();
ok('Kept through a cash-out', copy.push.days === 1 && copy.push.until === s.push.until);

// Time away.
const now = Date.now();
ok('10 h away inside the 24: all double', pushTime(s, now + 10 * HOUR, 10 * HOUR) === 20 * HOUR);
ok('30 h away: 24 of them double', Math.abs(pushTime(s, now + 30 * HOUR, 30 * HOUR) / HOUR - 54) < 0.01, pushTime(s, now + 30 * HOUR, 30 * HOUR) / HOUR);
ok('Long after: nothing double', pushTime(s, now + 90 * HOUR, 10 * HOUR) === 10 * HOUR);
const away = (c: GameState, hours: number): number => {
  const from = new GameState();
  from.loadFromJSON(JSON.parse(JSON.stringify(c.toJSON())));
  skew += hours * HOUR;
  const n = new ShuffleEngine(from).catchUpOffline(hours * HOUR, Infinity).simulated;
  skew -= hours * HOUR;
  return n;
};
const plain = new GameState();
plain.loadFromJSON(JSON.parse(JSON.stringify(s.toJSON())));
plain.push.until = 0;
ok('Time away deals that many decks', Math.abs(away(s, 30) / away(plain, 30) - 54 / 30) < 0.01, away(s, 30) / away(plain, 30));

// Done again tomorrow, an hour earlier: the hour isn't lost.
const until = s.push.until;
skew += 23 * HOUR;
if (!freshPush(s)) { skew += 2 * HOUR; freshPush(s); }
for (let i = 0; i < 3; i++) finishPushMission(s);
ok('A day finished early adds its 24 hours on', s.push.days === 2 && s.push.until - Math.max(until, Date.now()) >= 24 * HOUR - 1000, (s.push.until - until) / HOUR);

// What was dealt by hand.
const hand = casino(12);
attachPush(hand);
hand.push.missions = [{ id: 'hands', have: 0 }, { id: 'tour', have: 0 }, { id: 'chain', have: 0 }];
const engine = new ShuffleEngine(hand);
for (let i = 0; i < 100; i++) engine.shuffleAll({ manual: false });
ok('Auto-Shuffle counts for nothing', hand.push.missions.every((m) => m.have === 0), hand.push.missions);
hand.achievementTiers.chain_keeper = 3;
for (let t = 1; t <= 4; t++) { hand.floorOpenTableId = t; for (let i = 0; i < 40; i++) engine.shuffleAll(); }
ok('160 presses at 4 tables', JSON.stringify(hand.push.missions.map((m) => m.have)) === '[160,4,2]', hand.push.missions);

// Everyone's total.
hand.shuffleArchive.uniqueCount = 1_000;
notePool(hand, 50_000);
hand.shuffleArchive.uniqueCount = 1_500;
notePool(hand, 52_000);
ok('What was added since', pushPool(hand)?.ours === 2_000 && pushPool(hand)?.mine === 500, pushPool(hand));
skew += 24 * HOUR;
freshPush(hand);
hand.shuffleArchive.uniqueCount = 1_700;
notePool(hand, 53_000);
ok('A new day starts from the last time here', pushPool(hand)?.ours === 1_000 && pushPool(hand)?.mine === 200, pushPool(hand));

// A bonus run is a casino of its own.
const offer = dealOffer();
const boost = offeredBoosts(offer)[0]!, handicap = offeredHandicaps(offer, boost)[0]!, goal = offeredGoals(offer, handicap, boost)[0]!;
openBonusCasino(s, { boost, handicap, goal, reward: offeredRewards(offer, goal, s.bonus)[0]! }, 1e9);
ok('No push in a bonus run', !s.push.open && autoIntervalMs(s) === baseIntervalMs(s) && !freshPush(s));
openPush(s);
ok('…and it can\'t open there', !s.push.open);

// An older save.
const old = JSON.parse(JSON.stringify(casino(12).toJSON()));
delete old.push;
const loaded = new GameState();
loaded.loadFromJSON(old);
ok('A save from before it with 12 tables gets it', loaded.push.open && loaded.push.missions.length === 3);

console.log(bad ? `${bad} FAILED` : 'All good');
process.exit(bad ? 1 : 0);
