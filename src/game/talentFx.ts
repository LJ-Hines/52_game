/**
 * What the January 2027 talents do (angelPrestige.ts has their names, prices and
 * words, talentMap.ts their places). Talents that only change one number are read
 * where that number is; this file has the rest: what they add to every shuffle
 * (talentTick), what happens on the big moments, and the kings.
 *
 * KINGS change the rules, each with a catch, so only one of them works at a time.
 * The first one learned starts there and then. After that the player picks who
 * works the next run, and the change is made at the cash-out.
 *
 * None of these work in a bonus run (bonusSession.ts): its goals are sized without.
 *
 * DOM-free. main.ts calls tickTalents once a second.
 */
import type { HandType } from '../core/types';
import { KING_IDS, perkLevel } from './angelPrestige';
import { hotBoostMs, TIPS, tipRate } from './floorManager';
import { payPerMinute } from './offers';
import { setRushTalents } from './rushHour';
import type { GameState, TableState } from './state';
import { formatMoney } from '../utils/format';
import { PAYOUT_TABLES, TABLE_DECK_COUNT } from './tables';

export const TALENT = {
  warmMult: 1.5,
  secondEvery: 10,
  lucky: { every: 777, mult: 77 },
  overdueMs: 60_000, overdueMult: 2,
  rushJobMs: 10_000, rushJobGapMs: 60_000, rushJobPace: 2,
  starMult: 2,
  conductor: { share: 0.5, max: 1.5, slide: 2 },
  townFaster: 1.25,
  encoreChance: 0.25,
  albumPer: 2, albumBonus: 0.01,
  openShare: 0.75,
  interest: { perMinute: 0.01, maxShare: 0.2 },
  rebateShare: 0.25,
  rippleMs: 5 * 60_000, rippleMult: 2,
  gold: { perChip: 0.01, max: 25 },
  royal: { seconds: 10, gapMs: 60_000 },
  coin: 3,
  pair: 0.1,
  faithful: 0.05,
  ribbonMs: 2 * 60_000, ribbonMult: 10,
  fullFloorMult: 2,
  boutique: { pace: 2, tables: 6 },
} as const;

export type KingId = 'conductor' | 'open_house' | 'all_or_nothing' | 'the_boutique';
export const isKing = (id: string): id is KingId => KING_IDS.includes(id);
/** `now`: who works this run, learned or not (after a talent reset the seat stays
 *  theirs until the cash-out). `next`: who starts at the cash-out, if it's a change. */
export interface KingState { now: KingId | null; next: KingId | 'none' | null }
export const emptyKings = (): KingState => ({ now: null, next: null });
export function loadKings(raw: unknown): KingState {
  const r = (raw ?? {}) as Partial<KingState>;
  const id = (v: unknown): KingId | null => (typeof v === 'string' && isKing(v) ? v : null);
  return { now: id(r.now), next: r.next === 'none' ? 'none' : id(r.next) };
}

export const has = (s: GameState, id: string): boolean => perkLevel(s.angel.levels, id) > 0;
export const kingsLearned = (s: GameState): KingId[] => KING_IDS.filter((id): id is KingId => has(s, id));
/** The king at work, if any. */
export const kingNow = (s: GameState): KingId | null => (s.kings.now && has(s, s.kings.now) ? s.kings.now : null);
const reigns = (s: GameState, id: KingId): boolean => s.kings.now === id && has(s, id);

/** Who will work the run after this one. */
export function kingNext(s: GameState): KingId | null {
  const { next } = s.kings;
  if (next === 'none') return null;
  if (next && has(s, next)) return next;
  return kingNow(s);
}
/** Pick who works the next run ('none': nobody). */
export function pickKing(s: GameState, id: KingId | 'none'): void {
  if (id !== 'none' && !has(s, id)) return;
  s.kings.next = id === (kingNow(s) ?? 'none') ? null : id;
  s.markChanged();
}
/** Tables that open the payout upgrades: 7, or the whole Boutique. With Payout
 *  Plan every table has one from the start, so they're open from the start. */
export const payoutTables = (s: GameState): number =>
  has(s, 'payout_plan') ? 1 : reigns(s, 'the_boutique') ? TALENT.boutique.tables : PAYOUT_TABLES;

/** Would the Boutique close tables that are open? Then it waits for a new run. */
const tooBig = (s: GameState, id: KingId): boolean => id === 'the_boutique' && s.tables.length > TALENT.boutique.tables;

/** A talent was just learned. */
export function onLearned(s: GameState, id: string): void {
  // Chips come after the new run has opened, so it starts dealing straight away.
  if (id === 'head_start' && !s.shop.autoShuffleUnlocked) s.shop.autoShuffleUnlocked = s.shop.autoShuffleEnabled = true;
  if (id === 'payout_plan') for (const t of s.tables) planPayout(s, t);
  if (!isKing(id)) return;
  // The seat is free, so there's nobody to swap with.
  if (s.kings.now === null && !tooBig(s, id)) s.kings.now = id;
  else if (s.kings.now !== id && kingNext(s) === null) s.kings.next = id;
}
/** A new run begins. */
export function swapKings(s: GameState): void {
  s.kings = { now: kingNext(s), next: null };
}

// ── Every shuffle ────────────────────────────────────────────────────────

/** Hands that can be overdue. Straight Flushes and royals would do nothing. */
const OVERDUE: readonly HandType[] = ['One Pair', 'Flush', 'Two Pair', 'Full House', 'Three of a Kind', 'Straight', 'Four of a Kind'];
/** The hand that's overdue this minute, and when the next one is called. By the
 *  clock, so nothing needs saving: every hand gets its turn. */
export function overdueNow(s: GameState, now = Date.now()): { hand: HandType; until: number } | null {
  if (!has(s, 'overdue')) return null;
  const n = Math.floor(now / TALENT.overdueMs);
  return { hand: OVERDUE[n % OVERDUE.length]!, until: (n + 1) * TALENT.overdueMs };
}
export const ripplesOn = (s: GameState, now = Date.now()): boolean => has(s, 'ripples') && s.ripplesUntil > now;
export const ribbonOn = (s: GameState, t: TableState, now = Date.now()): boolean => has(s, 'ribbon_cutting') && (t.ribbonUntil ?? 0) > now;
export const rushJobOn = (s: GameState, t: TableState, now = Date.now()): boolean => has(s, 'rush_job') && (t.rushJobAt ?? 0) + TALENT.rushJobMs > now;
/** How many times a table deals each of its decks at every shuffle. Away, a Rush Job rests. */
export const tablePace = (s: GameState, t: TableState, live = true): number =>
  (reigns(s, 'the_boutique') ? TALENT.boutique.pace : 1) * (live && rushJobOn(s, t) ? TALENT.rushJobPace : 1);
export const fullFloorOn = (s: GameState): boolean => has(s, 'full_floor') && s.tables.every((t) => t.lines.length >= TABLE_DECK_COUNT);

/** Different Lucky Charms (hand or suit, and rarity) ever collected. */
export function albumCount(s: GameState): number {
  noteCharms(s);
  return s.charmAlbum.size;
}
/** Put the charms the player has in the album. Call before any of them go. */
export function noteCharms(s: GameState): void {
  for (const c of s.pit.charms) s.charmAlbum.add(`${c.rarity}:${c.target}`);
}
export const albumBonus = (s: GameState): number => Math.floor(albumCount(s) / TALENT.albumPer) * TALENT.albumBonus;
export const goldBonus = (s: GameState): number => Math.min(TALENT.gold.max, Math.max(0, Math.floor(s.angel.angelsBanked))) * TALENT.gold.perChip;

/** The table a table stands beside, if it's open. */
export function neighbour(s: GameState, t: TableState): TableState | undefined {
  const at = s.tables.findIndex((x) => x.id === t.id);
  return s.tables[at ^ 1];
}
export const goodNeighbours = (s: GameState, t: TableState): boolean =>
  has(s, 'good_neighbours') && t.charms.length > 0 && !!neighbour(s, t)?.charms.some((c) => t.charms.includes(c));

/** What the talents make one table pay. `live`: the player is here, so bonuses on a clock count. */
function tablePay(s: GameState, t: TableState, live: boolean, now: number): number {
  return (goodNeighbours(s, t) ? 1 + TALENT.pair : 1)
    * (has(s, 'old_faithful') && t.id === s.tables[0]!.id ? 1 + TALENT.faithful * (s.tables.length - 1) : 1)
    * (live && ribbonOn(s, t, now) ? TALENT.ribbonMult : 1);
}

export interface TalentTick {
  /** Times the pay of a table. */
  pay: (t: TableState) => number;
  /** The hand that's overdue. */
  overdue: HandType | null;
  soClose: boolean;
  /** The best hand of a deck pays this many times. */
  star: number;
}
/** Everything the talents add to one shuffle of the floor. Away (`live` false) the
 *  chancy ones pay their average, and the ones on a clock rest. */
export function talentTick(s: GameState, live = true, rnd = Math.random): TalentTick {
  const now = Date.now();
  const { every, mult } = TALENT.lucky;
  const all = (has(s, 'gold_reserve') ? 1 + goldBonus(s) : 1)
    * (has(s, 'charm_album') ? 1 + albumBonus(s) : 1)
    * (fullFloorOn(s) ? TALENT.fullFloorMult : 1)
    * (live && ripplesOn(s, now) ? TALENT.rippleMult : 1)
    * (!reigns(s, 'all_or_nothing') ? 1 : live ? (rnd() < 0.5 ? TALENT.coin : 0) : TALENT.coin / 2)
    * (!live && has(s, 'lucky_777') ? 1 + (mult - 1) / every : 1);
  return {
    pay: (t) => all * tablePay(s, t, live, now),
    overdue: live ? overdueNow(s, now)?.hand ?? null : null,
    soClose: has(s, 'so_close'),
    star: has(s, 'star_hand') ? TALENT.starMult : 1,
  };
}

/** Lucky 777: what the 777th decks among the next `decks` add, when they pay `gain` in all. */
export function luckyBonus(s: GameState, decks: number, gain: number): number {
  if (!has(s, 'lucky_777') || decks <= 0) return 0;
  const { every, mult } = TALENT.lucky;
  const from = s.stats.totalShuffles;
  const hits = Math.floor((from + decks) / every) - Math.floor(from / every);
  return hits * (mult - 1) * (gain / decks);
}

/** The Conductor: what the player's chain makes Auto-Shuffle pay. */
export const conductorMult = (s: GameState, chain: number): number =>
  reigns(s, 'conductor') ? Math.min(TALENT.conductor.max, 1 + (Math.max(1, chain) - 1) * TALENT.conductor.share) : 1;
export const kingSlide = (s: GameState): number => (reigns(s, 'conductor') ? TALENT.conductor.slide : 1);

/** Odds of a Straight Flush or better somewhere in a deck (48 runs of five cards). */
const BIG_HAND = 48 * (40 / 2_598_960);
/** A table was dealt: `found` Straight Flushes and royals, and `unseen` more decks
 *  that were only worked out. Returns what Royal Treatment pays for it. */
export function onTableDealt(s: GameState, t: TableState, found: number, unseen: number, rnd = Math.random): number {
  const job = has(s, 'rush_job'), royal = has(s, 'royal_treatment');
  if (!job && !royal) return 0;
  if (found === 0 && !(unseen > 0 && rnd() < 1 - Math.exp(-unseen * BIG_HAND))) return 0;
  const now = Date.now();
  if (job && now - (t.rushJobAt ?? 0) >= TALENT.rushJobGapMs) {
    t.rushJobAt = now;
    // (The table's own sign says so, with the seconds left.)
  }
  if (!royal || now - s.royalAt < TALENT.royal.gapMs) return 0;
  const pays = Math.floor((payPerMinute(s) * TALENT.royal.seconds) / 60);
  if (pays <= 0) return 0;
  s.royalAt = now;
  return pays;
}

// ── The floor's moments ──────────────────────────────────────────────────

/** Visitors who can become familiar. */
export const FACE_DEALS = 5;
export const FACE_BONUS = 1.5;
export const isFamiliar = (s: GameState, kind: string): boolean => has(s, 'familiar_faces') && (s.visitorDeals[kind] ?? 0) >= FACE_DEALS;
/** What this visitor's winnings, returns and bonuses are times. */
export const faceMult = (s: GameState, kind: string): number => (isFamiliar(s, kind) ? FACE_BONUS : 1);
export function noteDealt(s: GameState, kind: string): void {
  s.visitorDeals[kind] = (s.visitorDeals[kind] ?? 0) + 1;
  if (s.visitorDeals[kind] === FACE_DEALS && has(s, 'familiar_faces')) {
    s.events.emit('talent', { id: 'familiar_faces', text: 'A new familiar face', sub: 'This visitor gives you 50% more from now on' });
  }
}

/** The jackpot was paid out. */
export function onJackpot(s: GameState): void {
  if (!has(s, 'ripples')) return;
  s.ripplesUntil = Date.now() + TALENT.rippleMs;
  s.events.emit('talent', { id: 'ripples', text: 'The jackpot ripples out', sub: `Every table pays ×${TALENT.rippleMult} for ${TALENT.rippleMs / 60_000} minutes` });
}

/** Payout Plan: a table's payout upgrade starts at level 1. */
export function planPayout(s: GameState, t: TableState): void {
  if (!has(s, 'payout_plan') || t.doublerLevel > 0) return;
  t.doubler = s.planHand(t.id);
  t.doublerLevel = 1;
}

/** Decks were bought for a table. Full House Rebate pays at the 52nd. */
export function onDecksBought(s: GameState, t: TableState, cost: number): void {
  t.deckSpend = (t.deckSpend ?? 0) + cost;
  if (t.lines.length < TABLE_DECK_COUNT || !has(s, 'full_house_rebate') || t.deckSpend <= 0) return;
  const back = Math.floor(t.deckSpend * TALENT.rebateShare);
  t.deckSpend = 0;
  if (back <= 0) return;
  // Your own money back, so it doesn't count as earned.
  s.cash += back;
  s.events.emit('talent', { id: 'full_house_rebate', text: `Table ${t.id} is full`, sub: `+${formatMoney(back)} back`, tableId: t.id });
}

/** Big Tippers: fill every jar with what the rest of its time would have brought. */
function fillJars(s: GameState): void {
  if (!has(s, 'big_tippers') || !s.staff.floor) return;
  const perMs = (payPerMinute(s) * tipRate(s)) / 60_000;
  for (const t of s.tables) {
    const left = TIPS.fillMs - t.tipMs;
    if (left <= 0) continue;
    t.tips += perMs * left;
    t.tipMs = TIPS.fillMs;
  }
}
/** Double Act: the best other table gets hot along with this one. */
export function doubleAct(s: GameState, tableId: number, now: number): number | null {
  if (!has(s, 'double_act')) return null;
  const mate = s.tables.filter((t) => t.id !== tableId).sort((a, b) => b.bestShuffleGain - a.bestShuffleGain)[0];
  if (!mate) return null;
  mate.boostUntil = now + hotBoostMs(s);
  return mate.id;
}

/** What Interest pays a minute on the cash in the till now. */
export const interestPerMinute = (s: GameState): number => has(s, 'interest')
  ? Math.min(s.cash * TALENT.interest.perMinute, payPerMinute(s) * TALENT.interest.maxShare) : 0;
let lastTick = 0;
/** Once a second while the game is on screen. */
export function tickTalents(s: GameState, now = Date.now()): void {
  const dt = lastTick ? Math.max(0, Math.min(2_000, now - lastTick)) : 0;
  lastTick = now;
  const paid = (interestPerMinute(s) * dt) / 60_000;
  if (paid > 0) {
    s.cash += paid;
    s.stats.runMoney += paid;
    s.stats.lifetimeMoney += paid;
  }
}

setRushTalents({
  faster: (s) => (has(s, 'talk_of_town') ? TALENT.townFaster : 1),
  openShare: (s) => (reigns(s, 'open_house') ? TALENT.openShare : 0),
  encore: (s) => has(s, 'encore') && Math.random() < TALENT.encoreChance,
  started: fillJars,
});

/** A line on what a talent is doing for the player right now, or null. */
export function talentStatus(s: GameState, id: string): string | null {
  if (!has(s, id)) return null;
  const pct = (x: number): string => `+${Math.round(x * 100)}%`;
  switch (id) {
    case 'gold_reserve': return `${pct(goldBonus(s))} cash now`;
    case 'charm_album': return `${albumCount(s)} collected, ${pct(albumBonus(s))} cash`;
    case 'full_floor': return fullFloorOn(s) ? 'Every table is full: the casino pays ×2' : `${s.tables.filter((t) => t.lines.length >= TABLE_DECK_COUNT).length} of ${s.tables.length} tables are full`;
    case 'good_neighbours': { const n = s.tables.filter((t) => goodNeighbours(s, t)).length / 2; return n ? `${n} pair${n === 1 ? '' : 's'} on the floor` : 'No pair has a type in common yet'; }
    case 'old_faithful': return `Table 1 earns ${pct(TALENT.faithful * (s.tables.length - 1))}`;
    case 'overdue': return `Overdue now: ${overdueNow(s)!.hand}`;
    case 'familiar_faces': { const n = Object.values(s.visitorDeals).filter((x) => x >= FACE_DEALS).length; return `${n} familiar face${n === 1 ? '' : 's'} so far`; }
    default: return null;
  }
}
