/**
 * Checks that achievements wait while the player is away until Be Back Soon is
 * earned (game/awayHold.ts). Run: npx --yes tsx scripts/check-away.ts
 */
import './sim-shim';
import { ACHIEVEMENTS, achievementInputs } from '../src/game/achievements';
import { AchievementEngine } from '../src/game/achievementEngine';
import { ShuffleEngine } from '../src/game/shuffle';
import { GameState } from '../src/game/state';

let bad = 0;
const ok = (what: string, good: boolean, got?: unknown): void => {
  if (!good) bad++;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${good ? '' : ` (${JSON.stringify(got)})`}`);
};
const HOUR = 3_600_000;
const GOAL = ACHIEVEMENTS.be_back_soon!.tiers[0]!;
const open = (from?: GameState): { s: GameState; engine: ShuffleEngine } => {
  const s = new GameState();
  if (from) s.loadFromJSON(JSON.parse(JSON.stringify(from.toJSON())));
  const ach = new AchievementEngine(s);
  s.events.on('change', () => ach.checkAll());
  return { s, engine: new ShuffleEngine(s) };
};

const { s, engine } = open();
s.shop.autoShuffleUnlocked = s.shop.autoShuffleEnabled = true;
s.markChanged(); // (Daily Grind, for having Auto-Shuffle.)
let tiers = JSON.stringify(s.achievementTiers);
const first = engine.catchUpOffline(20 * HOUR, 1e6);
ok('Away: the totals move', s.stats.totalShuffles === first.simulated && first.simulated > 3_000 && s.stats.totalPairs > 0, first.simulated);
ok('Away: no achievement finishes', first.achievementsEarned.length === 0 && JSON.stringify(s.achievementTiers) === tiers, s.achievementTiers);
ok('All of it is held', s.stats.flushesBySuit.Spades > 0 && Object.values(achievementInputs(s).flushesBySuit).every((n) => n === 0) && achievementInputs(s).totalPairs === 0 && achievementInputs(s).lifetimeMoney === 0 && achievementInputs(s).uniqueShuffles === 0, achievementInputs(s));
s.markChanged();
ok('Nor as soon as the player is back', JSON.stringify(s.achievementTiers) === tiers, s.achievementTiers);
ok('Its cash goes towards Be Back Soon', s.away.cash === first.earnings && first.earnings > 0, s.away);

for (let i = 0; i < 99; i++) engine.shuffleAll();
ok('99 shuffles in play: still no Shuffle Master', !s.achievementTiers.shuffle_master && achievementInputs(s).totalShuffles === 99, achievementInputs(s).totalShuffles);
engine.shuffleAll();
ok('The 100th earns it, tier 1 only', s.achievementTiers.shuffle_master === 1, s.achievementTiers);

const { s: back } = open(s);
ok('Saved and loaded', JSON.stringify(back.away) === JSON.stringify(s.away), back.away);
back.away.held.totalLinesBought = 5;
const cash = back.away.cash;
back.resetRun();
ok('A cash-out keeps it, but not the decks of the last run', back.away.cash === cash && back.away.held.totalShuffles === first.simulated && !back.away.held.totalLinesBought, back.away);

const { s: play, engine: pe } = open(s);
pe.catchUpOffline(20 * HOUR, 1e6, null, { here: true });
ok('Behind a bonus run the player is here: it counts', play.achievementTiers.shuffle_master! > 1 && play.away.cash === s.away.cash, play.achievementTiers);

s.away.cash = GOAL - 1_000;
const last = engine.catchUpOffline(20 * HOUR, 1e6);
const ids = last.achievementsEarned.map((e) => e.id);
ok('$100M away earns Be Back Soon', ids.includes('be_back_soon'), ids);
ok('and what was held counts at once', s.achievementTiers.shuffle_master! > 1 && ids.includes('shuffle_master') && achievementInputs(s).totalShuffles === s.stats.totalShuffles, s.achievementTiers);
tiers = JSON.stringify(s.achievementTiers);
const more = engine.catchUpOffline(400 * HOUR, 1e6);
ok('From then on they finish while away', more.achievementsEarned.length > 0 && JSON.stringify(s.achievementTiers) !== tiers, more.achievementsEarned);

const old = s.toJSON() as unknown as Record<string, unknown>;
delete old.away;
const older = new GameState();
older.loadFromJSON(JSON.parse(JSON.stringify(old)));
ok('An older save starts from nothing held', older.away.cash === 0 && Object.keys(older.away.held).length === 0, older.away);

console.log(bad ? `\n${bad} FAILED` : '\nAll good.');
process.exit(bad ? 1 : 0);
