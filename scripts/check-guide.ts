/**
 * NEXT STEP checks: steps done in one run stay done in the next, on new and
 * older saves, and the card always has something this run can do.
 *
 *   npx tsx scripts/check-guide.ts
 */
import './sim-shim';
import { GUIDE_REWARD, currentGuideStep, guideOverview, payGuideReward } from '../src/game/guide';
import { Purchases } from '../src/game/purchase';
import { GameState } from '../src/game/state';
import { hireStaff, openRole } from '../src/game/visitors';

let bad = 0;
const ok = (what: string, pass: boolean, more: unknown = ''): void => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', what, pass ? '' : more); };
const LOG = process.env.LOG === '1';

let s = new GameState();
let p = new Purchases(s);
let last = 0;
const card = () => { const g = currentGuideStep(s, p); if (LOG) console.log(`      ${g.label} | ${g.text} | ${g.hint}`); return g; };
const reload = (edit: (snap: any) => void = () => {}): void => { const snap = JSON.parse(JSON.stringify(s.toJSON())); edit(snap); s = new GameState(); s.loadFromJSON(snap); p = new Purchases(s); };
const rich = (): void => { s.cash = 1e18; };
/** Open tables up to `n`, hiring whoever applies. */
const tablesTo = (n: number): void => {
  rich(); p.buyAutoShuffle();
  while (s.tables.length < n) { rich(); if (!p.buyTable()) throw new Error(`table ${s.tables.length + 1}`); for (let r = openRole(s); r; r = openRole(s)) hireStaff(s, r); }
};
const finishRun = (): void => { s.runRounds = s.roundsNeeded; };
const cashOut = (): void => { tablesTo(Math.max(6, s.tables.length)); finishRun(); if (!p.cashOut()) throw new Error('cash-out'); };
const forward = (what: string): void => { const g = card(); if (g.label.startsWith('STEP')) { ok(`${what}: number goes up`, g.n >= last, [last, g]); last = g.n; } };

ok('starts at step 1', card().n === 1 && card().id === 'shuffle_25', card());
s.stats.totalShuffles = 30; forward('25 shuffles');
tablesTo(3); s.shop.autoShuffleSpeedTier = 3; forward('three tables');
ok('run 1 teaches the third table', /^(decks|mh)_t3/.test(card().id), card());
tablesTo(6); forward('six tables');
s.pit.completed = 1;
cashOut(); forward('first cash-out');
ok('only run 1 is ticked off', s.guideDone.has('cash_out_1') && !s.guideDone.has('find_hands_2') && !s.guideDone.has('table_7'), [...s.guideDone]);
ok('run 2 opens with the talent', card().id === 'more_tables_1', card());
p.buyAngelUpgrade('more_tables'); forward('talent learned');
ok('then table 7, not table 1 again', card().id === 'table_7' && card().text === 'Open Table 7 (1 of 7 tables open)', card());
ok('the hint says what to buy next', card().hint.includes('Next: Auto-Shuffle'), card());
reload(); ok('same after a reload', card().id === 'table_7', card());
tablesTo(6); ok('its price once it is the next one', /^Open Table 7 \(\$/.test(card().text), card());
tablesTo(7); forward('table 7'); ok('payout upgrade next', card().id === 'doubler', card());
cashOut(); forward('left run 2 early');
ok('Keep Auto-Shuffle first', card().id === 'auto_talent', card());
s.shop.autoShuffleUnlocked = s.shop.autoShuffleEnabled = false;
p.buyAngelUpgrade('head_start'); ok('it starts dealing in the same run', s.shop.autoShuffleUnlocked && s.shop.autoShuffleEnabled);
s.angel.angelsBanked = 1; ok('then the second level of More Tables', card().id === 'more_tables_2' || card().id === 'hand_talent', card());
p.buyAngelUpgrade('more_tables'); p.buyAngelUpgrade('hand_upgrades');
ok('the payout upgrade missed last run is next', card().id === 'doubler' && card().text.includes('1 of 7'), card());
tablesTo(7); rich(); p.buyDoubler('Flush', 1); forward('payout upgrade'); ok('then table 8', card().id === 'table_8', card());
cashOut(); forward('third cash-out'); s.angel.angelsBanked = 0;
ok('table 8 is still the step in run 4', card().id === 'table_8', card());
{ // Early runs left with less room: table 9 can't be opened, so the run's own goal shows.
  const keep = JSON.stringify(s.toJSON());
  s.angel.levels.more_tables = 1; tablesTo(8);
  const g = card();
  ok('no room for table 9: the goal of the run', g.id === 'find_hands' && g.label === 'RUN 4', g);
  s.angel.angelsBanked = 9; ok('a chip to spend goes first', card().link === 'talents', card());
  s = new GameState(); s.loadFromJSON(JSON.parse(keep)); p = new Purchases(s);
}
{ // House Rules
  const keep = JSON.stringify(s.toJSON());
  s.house.active = 'one_table'; ok('One Table: the goal of the run', card().id === 'find_hands', card());
  s.house.active = null;
  s = new GameState(); s.loadFromJSON(JSON.parse(keep)); p = new Purchases(s);
}
tablesTo(10); forward('table 10'); ok('all done: the goal of the run', card().label === 'RUN 4' && card().id === 'find_hands', card());
finishRun(); ok('then cashing out', card().id === 'cash_out', card());
cashOut(); ok('nothing comes back in run 5', card().label.startsWith('RUN') || card().link === 'talents', card());
reload((x) => { delete x.guideDone; });
ok('an older save with a Casino Manager is as far', !['table_7', 'table_10', 'pit_boss'].includes(card().id) && !card().id.startsWith('decks'), card());
{ // An older save, cashed out once from 6 tables.
  s = new GameState(); p = new Purchases(s); tablesTo(6); s.pit.completed = 1; cashOut(); p.buyAngelUpgrade('more_tables');
  reload((x) => { delete x.guideDone; });
  ok('an older save after one cash-out goes to table 7', card().id === 'table_7', card());
}
{ // Talents taken back: the way to table 9 is to learn More Tables again.
  s = new GameState(); p = new Purchases(s); tablesTo(6); s.pit.completed = 1; cashOut(); p.buyAngelUpgrade('more_tables');
  card(); s.angel.levels = {}; s.angel.angelsBanked = 1;
  ok('after a talent reset it asks for More Tables again', card().talent === 'more_tables', card());
}
{ // Every hand found (perhaps while away) with too few tables: the run waits for them.
  s = new GameState(); p = new Purchases(s); tablesTo(4); finishRun();
  ok('4 tables: no cash-out yet', !p.cashOut() && !s.runComplete && s.platinumPending === 0 && s.platinumEarned === 1 && s.platinumUnlocked);
  tablesTo(6); ok('6 tables: cash-out', s.platinumPending === 1 && p.cashOut());
  s.angel.levels.more_tables = 1; tablesTo(8); cashOut(); 
  s.angel.angelsBanked = 0; s.angel.cashOuts = 5; s.pit.completed = 1; for (const x of guideOverview(s, p).chapters.flatMap((c) => c.rows)) if (!/find_hands|cash_out/.test(x.id)) s.guideDone.add(x.id); finishRun();
  ok('the card asks for the tables', card().text.startsWith('Open 5 more tables to cash out (1 of 6'), card());
  reload(); ok('still waiting after a reload', !s.runComplete && s.tablesShort === 5);
  reload((x) => { delete x.cashOutFloor; }); ok('a save that could cash out before the rule still can', s.runComplete);
  reload(); ok('and after another reload', s.runComplete);
  p.cashOut(); finishRun(); ok('its next run needs 6 tables', s.tablesShort === 5 && !p.cashOut());
  s.house.active = 'one_table'; ok('Table for One can still be beaten', s.runComplete && p.cashOut());
}
{ // The pane: no secrets on a new save, every step named by the end, and one reward ever.
  s = new GameState(); p = new Purchases(s);
  const rows = () => guideOverview(s, p).chapters.flatMap((c) => c.rows);
  const text = JSON.stringify(guideOverview(s, p).chapters);
  ok('nothing given away at the start', !/Manager|Pit Boss|Talent:|Multi-Hand|payout|cash out|Chain|Auto Speed/.test(text), text);
  ok('one step is marked as now', rows().filter((r) => r.state === 'now').length === 1);
  tablesTo(6); s.pit.completed = 1; for (let i = 0; i < 3; i++) cashOut();
  s.angel.angelsBanked = 50; for (let i = 0; i < 3; i++) p.buyAngelUpgrade('more_tables');
  p.buyAngelUpgrade('hand_upgrades'); p.buyAngelUpgrade('head_start');
  ok('not paid early', !payGuideReward(s, p));
  tablesTo(10); rich(); p.buyDoubler('Flush', 1); p.buyAngelUpgrade('table_upgrades');
  s.achievementTiers.casino_owner = 1;
  const v = guideOverview(s, p);
  ok('all done', v.done === v.total && v.now.label === 'ALL STEPS DONE', rows().filter((r) => r.state !== 'done'));
  ok('no ??? left and every step has a name', rows().every((r) => r.name !== '???' && r.name !== r.id));
  const { angelsBanked: had, angelsLifetime: ever } = s.angel;
  ok('pays 10', payGuideReward(s, p) && s.angel.angelsBanked === had + GUIDE_REWARD && s.angel.angelsLifetime === ever + GUIDE_REWARD);
  reload(); ok('once, also after a reload', !payGuideReward(s, p));
  cashOut(); p.resetTalents(); ok('nor after a cash-out and a talent reset', !payGuideReward(s, p));
}
console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
