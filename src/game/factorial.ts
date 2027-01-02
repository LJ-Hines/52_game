/**
 * How far everyone's unique shuffles have got towards 52!, the number of
 * orders a deck can be in. Whole-number maths, because the share found is far
 * too small to work out by rounding. Used by ui/FactorialRoad.ts.
 */

/** 52! exactly. */
export const DECK_ORDERS: bigint = (() => {
  let n = 1n;
  for (let i = 2n; i <= 52n; i++) n *= i;
  return n;
})();

/** Squares on the road: 52! has 68 digits, and each square is one more digit. */
export const ROAD_SQUARES = DECK_ORDERS.toString().length;

const whole = (n: number): bigint => BigInt(Math.max(0, Math.floor(n)) || 0);

/** The share found as a plain percentage, every zero written out: "0.000…00149". */
export function percentFound(total: number): string {
  const found = whole(total);
  if (found <= 0n) return '0';
  const PLACES = 80;
  const digits = (found * 100n * 10n ** BigInt(PLACES) / DECK_ORDERS).toString().padStart(PLACES + 1, '0');
  const part = digits.slice(-PLACES);
  const first = part.search(/[1-9]/);
  return `${digits.slice(0, -PLACES)}.${part.slice(0, first + 3)}`;
}

/**
 * Squares filled, with the part of the one being filled: square k is full at
 * 10^k shuffles (the last one at 52! itself), so each takes ten times as many
 * as the one before.
 */
export function roadPosition(total: number): number {
  const found = Math.max(1, whole(total) ? Math.floor(total) : 1);
  return Math.min(ROAD_SQUARES, Math.log10(found));
}

/** What the square being filled needs to be full. */
export function nextSquareAt(total: number): number {
  const next = 10 ** (Math.floor(roadPosition(total)) + 1);
  return Math.min(next, Number(DECK_ORDERS));
}

/** Metres. */
const UNIVERSE = 8.8e26;
const PROTON = 1.7e-15;
/** If the whole bar were as wide as the observable universe, how many times
 *  thinner than a proton the found part would be. */
export function timesThinnerThanProton(total: number): number {
  return PROTON / (UNIVERSE * (Math.max(1, total) / Number(DECK_ORDERS)));
}

/** Big things to pass on the way. Rough, widely used estimates. */
export interface Landmark { at: number; icon: string; text: string; /** Its picture (ui/FactorialClimb.ts). */ art: 'person' | 'sand' | 'star' | 'earth' | 'cards' }
export const LANDMARKS: readonly Landmark[] = [
  { at: 8.2e9, icon: '♟', art: 'person', text: 'One for every person alive' },
  { at: 7.5e18, icon: '∴', art: 'sand', text: 'Grains of sand on beaches' },
  { at: 1e24, icon: '★', art: 'star', text: 'Stars in the visible universe' },
  { at: 1.3e50, icon: '●', art: 'earth', text: 'Atoms in the whole Earth' },
  { at: Number(DECK_ORDERS), icon: '♛', art: 'cards', text: '52! Every deck order there is' },
];

/** The square a landmark stands on, counted from 1. */
export function landmarkSquare(at: number): number {
  return Math.min(ROAD_SQUARES, Math.ceil(Math.log10(at)));
}
