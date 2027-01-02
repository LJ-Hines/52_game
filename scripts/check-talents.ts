/**
 * Talent reset checks: refunds what was paid and never more, on new and older
 * saves, and leaves the run on the floor alone.
 *
 *   npx tsx scripts/check-talents.ts <save.json>   (a save with 12 tables, see sim-campaign's SAVE12)
 */
import './sim-shim';
import { readFileSync } from 'node:fs';
import { ANGEL_UPGRADES, KING_IDS, perkLevel, talentsWorth } from '../src/game/angelPrestige';
import { currentOffer, startBonusRun } from '../src/game/bonusSession';
import { offeredGoals, offeredHandicaps, offeredRewards } from '../src/game/bonusRun';
import { autoOn, tickAutomation } from '../src/game/prestigePerks';
import { albumCount, kingNow, pickKing, tablePace } from '../src/game/talentFx';
import { TIPS, tipsFull } from '../src/game/floorManager';
import { Purchases } from '../src/game/purchase';
import { ShuffleEngine } from '../src/game/shuffle';
import { ECONOMY } from '../src/game/economy';
import { autoIntervalMs } from '../src/game/trials';
import { GameState } from '../src/game/state';
import { handUpgradesOn } from '../src/game/visitors';

const raw = readFileSync(process.argv[2]!, 'utf8');
let bad = 0;
const ok = (what: string, pass: boolean, more: unknown = ''): void => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', what, pass ? '' : more); };
const load = (edit: (snap: any) => void = () => {}): { s: GameState; p: Purchases } => {
  const snap = JSON.parse(raw); edit(snap);
  const s = new GameState(); s.loadFromJSON(snap);
  return { s, p: new Purchases(s) };
};
const again = (s: GameState): { s: GameState; p: Purchases } => { const t = new GameState(); t.loadFromJSON(JSON.parse(JSON.stringify(s.toJSON()))); return { s: t, p: new Purchases(t) }; };
/** Learn whatever is affordable until nothing is. */
const learn = (p: Purchases): void => { while (Object.keys(ANGEL_UPGRADES).some((id) => p.buyAngelUpgrade(id))) { /* again */ } };
/** What the whole map costs. */
const ALL = 472;
const bank = (snap: any, n: number): void => { snap.angel = { angelsBanked: n, angelsLifetime: n, levels: {}, talentsPaid: 0, cashOuts: 9 }; };

{ // Everything learned, reset with an empty bank, learned again.
  const { s, p } = load((x) => bank(x, ALL)); learn(p);
  ok(`the whole map costs ${ALL} and empties the bank`, s.angel.angelsBanked === 0 && s.angel.talentsPaid === ALL && talentsWorth(s.angel.levels) === ALL, s.angel);
  const floor = JSON.stringify(s.tables.map((t) => [t.id, t.lines.length, t.charms]));
  const saved = again(s);
  ok('reset works with 0 in the bank, after a save and load', saved.p.resetTalents() && saved.s.angel.angelsBanked === ALL - 1 && Object.keys(saved.s.angel.levels).length === 0, saved.s.angel);
  ok('platinum ever earned is untouched', saved.s.angel.angelsLifetime === ALL);
  ok('all 12 tables stay as they are', JSON.stringify(saved.s.tables.map((t) => [t.id, t.lines.length, t.charms])) === floor && saved.s.tables.length === 12);
  ok('and after another load', again(saved.s).s.tables.length === 12);
  ok('no more tables can be bought meanwhile', !saved.p.canBuyTable().ok);
  new ShuffleEngine(saved.s).shuffleAll();
  ok('no second reset for nothing', !saved.p.resetTalents());
  for (let i = 0; i < 3; i++) saved.p.buyAngelUpgrade('more_tables');
  ok('all of More Tables can be bought back at once', saved.s.tableCap === 12, saved.s.angel);
}
{ // Many resets only ever lose the fee.
  const { s, p } = load((x) => bank(x, 60));
  for (let i = 0; i < 10; i++) { learn(p); p.resetTalents(); }
  ok('ten resets cost ten', s.angel.angelsBanked === 50, s.angel);
}
for (const [what, angel, refund] of [
  ['older save, all paid', { angelsBanked: 2, angelsLifetime: 7, levels: { more_tables: 3 } }, 5],
  ['older save, talents given free', { angelsBanked: 5, angelsLifetime: 5, levels: { more_tables: 3, table_upgrades: 1 } }, 0],
  ['older save, Comps & Draws 6 to 8 at 1 each', { angelsBanked: 0, angelsLifetime: 5 + 11 + 1 + 29 + 3, levels: { more_tables: 3, house_edge: 5, velocity: 1, marketing: 8 } }, 49],
  ['older save, 3 chips spent doubling time away', { angelsBanked: 1, angelsLifetime: 9, levels: { more_tables: 3 } }, 5],
] as const) {
  const { s, p } = load((x) => { x.angel = { ...angel, levels: { ...angel.levels }, cashOuts: 5 }; });
  ok(`${what}: refund ${refund}`, p.canResetTalents().refund === refund, p.canResetTalents());
  const had = s.angel.angelsBanked;
  ok('  …and the bank adds up', p.resetTalents() ? s.angel.angelsBanked === had + refund - 1 && s.angel.angelsBanked < s.angel.angelsLifetime : refund <= 1, s.angel);
}
{ // One chip spent: the fee would eat it.
  const { s, p } = load((x) => bank(x, 1)); learn(p);
  ok('not offered for a single chip', !p.canResetTalents().ok && !p.resetTalents() && s.angel.levels.more_tables === 1);
}
{ // Hand Upgrades: a talent. Without it the tiers rest; learned again, they carry on.
  const { s, p } = load((x) => bank(x, 60));
  const row = (g: GameState): string => JSON.stringify(g.handUpgrades['one_pair']);
  const shuffles = (g: GameState): void => { const e = new ShuffleEngine(g); for (let i = 0; i < 20; i++) e.shuffleAll(); };
  s.handUpgrades['one_pair']!.tier = 3;
  let was = row(s); shuffles(s);
  ok('hands do not level up without the talent', !handUpgradesOn(s) && row(s) === was);
  ok('nor after a load, even with tiers', !handUpgradesOn(again(s).s));
  ok('not open before More Tables 2', !p.canBuyAngelUpgrade('hand_upgrades').ok && p.buyAngelUpgrade('more_tables') && !p.canBuyAngelUpgrade('hand_upgrades').ok);
  p.buyAngelUpgrade('more_tables');
  ok('then 1 chip', p.canBuyAngelUpgrade('hand_upgrades').cost === 1 && p.buyAngelUpgrade('hand_upgrades') && handUpgradesOn(s) && s.angel.talentsPaid === 3, s.angel);
  shuffles(s);
  ok('and hands level up', row(s) !== was);
  was = row(s); p.resetTalents(); shuffles(s);
  ok('a reset rests them and keeps the tiers', !handUpgradesOn(s) && row(s) === was);
}
{ // Keep Auto-Shuffle: 1 chip from More Tables 1, so the second cash-out buys it. Tip Runs is right behind it.
  const { s, p } = load((x) => { bank(x, 1); x.angel.cashOuts = 1; });
  ok('Keep Auto-Shuffle waits for More Tables', !p.canBuyAngelUpgrade('head_start').ok && !!p.canBuyAngelUpgrade('head_start').locked);
  p.buyAngelUpgrade('more_tables');
  ok('the first chip is gone on More Tables', !p.canBuyAngelUpgrade('head_start').locked && !p.canBuyAngelUpgrade('head_start').ok && !!p.canBuyAngelUpgrade('auto_tips').locked);
  s.angel.cashOuts = 2; s.angel.angelsBanked = 1;
  ok('the second cash-out buys Keep Auto-Shuffle', p.buyAngelUpgrade('head_start') && s.angel.angelsBanked === 0);
  s.angel.angelsBanked = 1;
  ok('and one more chip Tip Runs', p.buyAngelUpgrade('auto_tips') && autoOn(s, 'tips') && s.angel.angelsBanked === 0);
  s.staff.floor = true;
  for (const t of s.tables) { t.tips = 1000; t.tipMs = TIPS.fillMs; }
  const full = s.tables.filter(tipsFull).length;
  const cash = s.cash; tickAutomation(s, p);
  ok('and every full jar is emptied', full === 12 && s.cash > cash && !s.tables.some(tipsFull), [full, s.cash - cash]);
}
{ // Bought at the old price and place, with Pit Boss Runs under it: both kept, all of it refunded.
  const { s, p } = load((x) => { bank(x, 0); x.angel.angelsLifetime = 30; x.angel.talentsPaid = 26; x.angel.levels = { more_tables: 3, house_edge: 5, seed_money: 1, staff_contracts: 1, auto_tips: 1, auto_pit: 1 }; });
  ok('owned Tip Runs and Pit Boss Runs stay', autoOn(s, 'tips') && autoOn(s, 'pit') && p.canResetTalents().refund === 26, s.angel);
}
for (const [what, cashOuts, tier, on] of [['cashed out before', 2, 0, true], ['first run with tiers', 0, 2, true], ['first run without', 0, 0, false]] as const) {
  const { s, p } = load((x) => {
    x.angel = { angelsBanked: 1, angelsLifetime: 3, levels: { more_tables: 2 }, cashOuts };
    delete x.handUpgradeTalent;
    for (const r of Object.values(x.handUpgrades) as any[]) r.tier = tier;
  });
  ok(`older save, ${what}: Hand Upgrades ${on ? 'free' : 'off'}, refund 2`, handUpgradesOn(s) === on && p.canResetTalents().refund === 2, s.angel);
}
{ // Bonus run.
  const { s, p } = load((x) => bank(x, 60)); learn(p); s.bonus.open = true; s.trials.active = null;
  const o = currentOffer(s); const boost = o.boosts[0]!; const handicap = offeredHandicaps(o, boost)[0]!; const goal = offeredGoals(o, handicap, boost)[0]!;
  startBonusRun(s, { boost, handicap, goal, reward: offeredRewards(o, goal, s.bonus)[0]! }, 1e12);
  ok('blocked in a bonus run', !!s.bonusRun && !p.resetTalents());
}
{ // Faster Deals takes off what the ledger says.
  const { s } = load(); s.trials.done.hands_only = 0; s.trials.active = null; s.shop.autoShuffleSpeedTier = 0;
  const cut = ANGEL_UPGRADES.velocity!.autoIntervalCutPerLevel!;
  const right = [0, 1, 2, 3, 4].every((l) => { s.angel.levels.velocity = l; return Math.abs(autoIntervalMs(s) - ECONOMY.autoShuffleBaseIntervalMs * (1 - cut) ** l) <= 1; });
  ok(`Faster Deals cuts the Auto-Shuffle wait by ${cut * 100}% a level`, right && ANGEL_UPGRADES.velocity!.desc.includes(`${cut * 100}%`), autoIntervalMs(s));
}
{ // The map: far talents by their route, kings one at a time, charms and the rest through a cash-out.
  const { s, p } = load((x) => bank(x, 60));
  const way = p.talentWay('conductor')!;
  ok('a far talent is learned with everything on the way', way.path.length > 1 && p.learnWay('conductor') && way.path.every((id) => perkLevel(s.angel.levels, id) > 0) && s.angel.talentsPaid === way.cost && s.angel.angelsBanked === 60 - way.cost, [way, s.angel]);
  ok('the first king starts at once', kingNow(s) === 'conductor');
  ok('and a route that costs too much is refused', (() => { s.angel.angelsBanked = 1; return !p.learnWay('the_boutique') && s.angel.angelsBanked === 1; })());
}
{
  const { s, p } = load((x) => { bank(x, ALL); x.kings = undefined; }); learn(p);
  const first = kingNow(s);
  ok('one king works at a time', KING_IDS.filter((id) => kingNow(s) === id).length === 1);
  const next = first === 'the_boutique' ? 'conductor' : 'the_boutique';
  pickKing(s, next); ok('a pick waits for the cash-out', kingNow(s) === first);
  const g = again(s); g.s.pit.charms.push({ ...(g.s.pit.charms[0] ?? { id: 900, rarity: 'rare', target: 'Flush', at: 1 }), id: 901 } as any);
  const charms = g.s.pit.charms.length, album = albumCount(g.s);
  g.s.resetRun();
  ok('and starts there, after a save and load', kingNow(g.s) === next, g.s.kings);
  ok('a cash-out keeps every Lucky Charm and the album', g.s.pit.charms.length === charms && albumCount(g.s) === album && album > 0, [charms, album]);
  ok('The Boutique holds 6 tables and deals them twice as fast', next !== 'the_boutique' || (g.s.tableCap === 6 && tablePace(g.s, g.s.tables[0]!, false) === 2));
  ok('Payout Plan starts every table at level 1', g.s.tables.every((t) => t.doublerLevel === 1));
  const count = g.s.tables[0]!.lines.length, before = g.s.stats.totalShuffles;
  new ShuffleEngine(g.s).shuffleAll();
  ok('  …and the count of shuffles says so', g.s.stats.totalShuffles - before >= 2 * count, [count, g.s.stats.totalShuffles - before]);
  ok('a reset rests the kings', g.p.resetTalents() && kingNow(g.s) === null && g.s.tableCap > 0);
}
{ // Second Helping, Good Neighbours, the rebate and Interest.
  const { s } = load((x) => { x.angel.levels = { second_helping: 1 }; }); const e = new ShuffleEngine(s);
  const per = s.tables.reduce((n, t) => n + t.lines.length, 0), from = s.stats.totalShuffles;
  for (let i = 0; i < 10; i++) e.shuffleAll({ manual: true });
  ok('every tenth press shuffles twice', s.stats.totalShuffles - from === per * 11, [per, s.stats.totalShuffles - from]);
  const fill = (levels: object): [number, number] => {
    const r = load((x) => { x.angel.levels = levels; x.cash = 1e15; for (const t of x.tables) t.lines = t.lines.slice(0, 40); });
    const t = r.s.tables[0]!; r.p.buyAllForTable(t.id);
    return [1e15 - r.s.cash, t.lines.length];
  };
  const [plain, n] = fill({}), [less, m] = fill({ full_house_rebate: 1 });
  ok('Full House Rebate gives back a quarter at 52 decks', n === 52 && m === 52 && less < plain && less >= plain * 0.75 - 1, [plain, less, n, m]);
}
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
