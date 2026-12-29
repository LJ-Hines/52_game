/**
 * What each hand type earns per deck as the hand trophies come in, and which
 * one leads. Deals real decks through the real detector and trophy bonuses,
 * without Hand Upgrades (those lift every hand along one curve) or table buys.
 *
 *   npm run sim:hands
 *
 * Exits with an error if a better hand would ever pay less than a worse one.
 */
import './sim-shim';
import { Deck } from '../src/core/Deck';
import { HAND_VALUES } from '../src/core/HandDetector';
import type { HandType } from '../src/core/types';
import { achievementHandMults, flushMasterBonuses } from '../src/game/achievementBonuses';
import { ACHIEVEMENTS, handInputs, progressFor, setInputs, staffInputs } from '../src/game/achievements';
import { HAND_TOTALS } from '../src/game/handCollection';
import { ALL_HANDS, WINDOWS_PER_DECK } from '../src/game/handUpgrades';
import { SET_IDS, setHandMults } from '../src/game/sets';
import { GameState } from '../src/game/state';

/** Worst to best. */
const HANDS: HandType[] = ['One Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush', 'Royal Flush'];
const DECKS = 4000;
/** Decks dealt so far, and hands a deck scores by then in a usual first game. */
const STAGES: [dealt: number, hands: number][] = [
  [200, 1], [1_000, 2], [3_000, 4], [7_000, 8], [15_000, 8], [25_000, 8], [45_000, 9], [60_000, 10], [100_000, 10],
  [160_000, 10], [250_000, 10], [400_000, 10], [600_000, 10], [1_200_000, 10], [2_500_000, 10], [4_000_000, 10], [6_000_000, 10],
];

const st = new GameState();
const decks = Array.from({ length: DECKS }, () => { const d = new Deck(); d.shuffle(); return d.cards.slice(); });
let bad = 0;
console.log('   dealt  hands  $/deck   ' + HANDS.map((t) => t.replace(' of a ', '').padStart(11)).join(''));
for (const [dealt, hands] of STAGES) {
  // The stats that many decks bring on average, and the trophies they earn.
  const found = (t: HandType): number => (dealt * WINDOWS_PER_DECK * HAND_TOTALS[t]) / ALL_HANDS;
  const s = st.stats;
  s.totalPairs = found('One Pair'); s.twoPairsFound = found('Two Pair'); s.threeOfAKindsFound = found('Three of a Kind');
  s.straightsFound = found('Straight'); s.fullHousesFound = found('Full House'); s.fourOfAKindsFound = found('Four of a Kind');
  s.straightFlushesFound = found('Straight Flush'); s.royalFlushesFound = found('Royal Flush');
  for (const suit of ['Spades', 'Hearts', 'Diamonds', 'Clubs'] as const) s.flushesBySuit[suit] = found('Flush') / 4;
  const inputs = { ...handInputs(st), ...staffInputs(st), ...setInputs(st), totalShuffles: dealt, totalLinesBought: 0, lifetimeMoney: 0 };
  for (const def of Object.values(ACHIEVEMENTS)) {
    if (def.group === 'hand' || def.group === 'flush' || def.id === SET_IDS.suitMaster) st.achievementTiers[def.id] = progressFor(def, inputs).tier;
  }
  const ach = achievementHandMults(st), set = setHandMults(st), flush = flushMasterBonuses(st);
  const mult = (t: HandType): number => (ach[t] ?? 1) * (set[t] ?? 1);

  const by: Partial<Record<HandType, number>> = {};
  let total = 0;
  for (const cards of decks) {
    for (const hd of st.handDetector.detect(cards, { handsPerLineLimit: hands, flushBonusBySuit: flush, improvementMult: mult }).hands) {
      by[hd.type] = (by[hd.type] ?? 0) + hd.score / DECKS;
      total += hd.score / DECKS;
    }
  }
  const pays = HANDS.map((t) => (HAND_VALUES[t] + (t === 'Flush' ? flush.Spades : 0)) * mult(t));
  const top = Math.max(...HANDS.map((t) => by[t] ?? 0));
  console.log(`${dealt.toLocaleString('en-US').padStart(9)}  ${String(hands).padStart(4)}  ${total.toFixed(0).padStart(6)}   `
    + HANDS.map((t) => `${by[t] === top ? '>' : ''}${(by[t] ?? 0).toFixed(1)}`.padStart(11)).join(''));
  HANDS.forEach((t, i) => {
    if (i && pays[i]! < pays[i - 1]!) { bad++; console.log(`           ! ${t} pays $${pays[i]!.toFixed(0)}, less than ${HANDS[i - 1]} at $${pays[i - 1]!.toFixed(0)}`); }
  });
}
if (bad) process.exit(1);
