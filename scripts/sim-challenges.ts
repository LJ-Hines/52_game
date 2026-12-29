/**
 * Challenge goal check — how much each Challenge would earn in its
 * 3 minutes at different points of a first run (eager bot from
 * sim-economy), next to each tier's goal.
 *
 *   npm run sim:challenges            # checkpoints up to 72h
 *   npm run sim:challenges -- 24      # up to 24h
 *   npm run sim:challenges -- hands   # only the one-table challenges
 *
 * For each checkpoint the bot's state is copied (save → load) and each
 * challenge is switched on in the copy. Auto-Shuffle runs at its real
 * speed; Hands Only assumes MANUAL_CPS clicks a second instead.
 * A sample of real shuffles is run and scaled up to 3 minutes. Rush Hour
 * isn't counted (the bot never keeps the game open).
 *
 * The one-table challenges don't depend on income, so they get a table of
 * their own: the chance of beating each tier with a plain table, one upgraded
 * to that hand's type, and one upgraded to it twice, at several deck counts.
 */
import './sim-shim';
import { GameState } from '../src/game/state';
import { ShuffleEngine } from '../src/game/shuffle';
import { simulate } from './sim-economy';
import { Deck } from '../src/core/Deck';
import { CASINO_BONUSES, CASINO_BONUS_IDS } from '../src/game/casinos';
import { boostShare } from '../src/game/boosts';
import {
  TRIALS, CASH_TRIAL_IDS as TRIAL_IDS, HAND_TRIAL_IDS, HAND_TRIAL_SHUFFLES, TRIAL_MS, startTrial, handTrialWorth, type TrialId,
} from '../src/game/trials';
import { autoIntervalMs } from '../src/game/trials';

const MANUAL_CPS = 5;
const SAMPLE_TICKS = 40;

const fmt = (n: number): string => {
  const a = Math.abs(n);
  for (const [v, s] of [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as [number, string][]) {
    if (a >= v) return `$${(n / v).toFixed(1)}${s}`;
  }
  return `$${Math.round(n)}`;
};

function clone(st: GameState): GameState {
  const c = new GameState();
  c.loadFromJSON(JSON.parse(JSON.stringify(st.toJSON())));
  return c;
}

/** Cash a 3-minute window earns (no challenge when id is null). */
function threeMinutes(st: GameState, id: TrialId | null): number {
  const c = clone(st);
  c.cash = 0;
  const eng = new ShuffleEngine(c);
  // Goals out of reach in the copy, so the challenge keeps running for the
  // whole sample (hitting the goal would end it).
  const goals = id ? TRIALS[id].goals : [];
  c.challengesOpen = true; // (the goals are worth knowing before the 9th table too)
  if (id) { c.trials.active = null; c.trials.done[id] = 0; TRIALS[id].goals = [Infinity]; startTrial(c, id); }
  // Skeleton Crew: the player sits at their best table.
  if (id === 'skeleton_crew') {
    const best = c.tables.slice().sort((a, b) => b.bestShuffleGain - a.bestShuffleGain)[0];
    if (best) { c.activeTableId = best.id; c.floorOpenTableId = null; }
  }
  const manual = id === 'hands_only' || !c.shop.autoShuffleUnlocked;
  const perSec = manual ? MANUAL_CPS : 1000 / autoIntervalMs(c);
  // Shuffle payouts only (mission rewards and bounties left out).
  let won = 0;
  for (let i = 0; i < SAMPLE_TICKS; i++) {
    eng.shuffleAll({ silent: true, manual });
    for (const t of c.tables) won += t.lastShuffleGain;
  }
  if (id) TRIALS[id].goals = goals;
  const per = won / SAMPLE_TICKS;
  return per * perSec * (TRIAL_MS / 1000);
}

const maxH = process.argv[2] === 'hands' ? 0 : Number(process.argv[2] ?? 72) || 72;
const hours = [0.25, 0.5, 1, 2, 4, 8, 16, 24, 48, 72].filter((h) => h <= maxH);
const eager = { name: 'eager', upgradeTables: true, buyTables: true, tablesFirst: true };

// ── One-table challenges ──
{
  const det = new GameState().handDetector;
  const deck = new Deck();
  /** Normal tail: P(count of mean m, variance v ≥ need). */
  const atLeast = (need: number, m: number, v: number): number => {
    const z = (need - 0.5 - m) / Math.sqrt(Math.max(1e-9, v));
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const q = 0.3989423 * Math.exp(-z * z / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z > 0 ? q : 1 - q;
  };
  const BUILDS: [string, number, number][] = [
    ['30 plain', 30, 0], ['45 plain', 45, 0], ['52 plain', 52, 0],
    ['15 typed', 15, 1], ['20 typed', 20, 1], ['40 typed', 40, 1], ['52 typed', 52, 1],
    ['35 twice', 35, 2], ['45 twice', 45, 2], ['52 twice', 52, 2],
  ];
  console.log(`One-table challenges: chance of beating tier I / II / III in ${HAND_TRIAL_SHUFFLES} shuffles, by decks and matching upgrades`);
  console.log(''.padEnd(17) + BUILDS.map(([n]) => n.padStart(13)).join(''));
  for (const id of HAND_TRIAL_IDS) {
    const { hand, goals } = TRIALS[id];
    const type = CASINO_BONUS_IDS.find((c) => CASINO_BONUSES[c].target === hand)!;
    // Multi-Hand and Line Collector at their most: 10 hands a deck.
    const opts = { handsPerLineLimit: 10, handFilter: (t: Parameters<typeof boostShare>[1]) => boostShare(hand!, t, []) > 0 };
    const n = hand === 'Straight Flush' ? 150_000 : hand === 'Four of a Kind' ? 60_000 : 10_000;
    let sum = 0, sq = 0;
    for (let i = 0; i < n; i++) { deck.shuffle(); const x = det.detect(deck.cards, opts).hands.length; sum += x; sq += x * x; }
    const mean = sum / n, varr = sq / n - mean * mean;
    console.log(id.replace('only_', '').padEnd(17) + BUILDS.map(([, decks, ups]) => {
      const worth = handTrialWorth(hand!, { charms: Array(ups).fill(type) });
      const k = decks * HAND_TRIAL_SHUFFLES;
      return goals.map((g) => Math.round(atLeast(Math.ceil(g / worth), mean * k, varr * k) * 100)).join('/').padStart(13);
    }).join(''));
  }
}

if (maxH) console.log('Goals: ' + TRIAL_IDS.map((id) => `${TRIALS[id].name} ${TRIALS[id].goals.map(fmt).join('/')}`).join(' · '));
if (maxH) console.log('hours   normal     ' + TRIAL_IDS.map((id) => TRIALS[id].name.padEnd(20)).join(''));
for (const h of hours) {
  const st = simulate(eager, h, true).state as GameState;
  const base = threeMinutes(st, null);
  const cells = TRIAL_IDS.map((id) => {
    const v = threeMinutes(st, id);
    const tiers = TRIALS[id].goals.filter((g) => v >= g).length;
    return `${fmt(v).padStart(8)} ${'*'.repeat(tiers).padEnd(3)} ${(v / Math.max(1, base) * 100).toFixed(0).padStart(4)}%  `;
  });
  console.log(`${String(h).padStart(5)}h  ${fmt(base).padStart(8)}   ${cells.join('')}`);
}
if (maxH) console.log('(* = tiers that score beats; % = share of a normal 3 minutes)');
