/**
 * Angel Prestige — meta progression (house chips). Players cash out lifetime earnings
 * for angels, which grant permanent % multipliers and let you buy prestige upgrades.
 */
import { FASTER_DEALS_CUT } from './economy';
import { COMBO_CONFIG } from './combo';
import { NEXT_TO, STEP_IDS, TALENT_SPOTS, type TalentSuit } from './talentMap';
import { TABLE_SLOT_COUNT } from './tables';

export const ANGEL_CONFIG = Object.freeze({
  /** Income bonus per platinum chip ever earned (spending never lowers it). */
  BONUS_PER_CHIP: 0.05,
  /** Minimum lifetime $ earned this run before cash-out is meaningful */
  MIN_CASHOUT_LIFETIME: 10_000,
} as const);

export interface AngelUpgradeDef {
  id: string;
  name: string;
  desc: string;
  maxLevel: number;
  baseCost: number;
  costMult: number;
  /** Exact price of each level (overrides baseCost × costMult^level). */
  costs?: readonly number[];
  /** Cash-outs needed before each level can be learned. */
  cashOuts?: readonly number[];
  /** Per-level income multiplier bump (0.10 = +10%/lvl) */
  incomeMultPerLevel?: number;
  /** Per-level auto-interval cut (0.08 = -8%/lvl) */
  autoIntervalCutPerLevel?: number;
  /**
   * Per-level addition to the manual combo cap. The cap starts at 1.0
   * (combo disabled), so an upgrade with `comboCapBonusPerLevel: 2` and
   * level 1 unlocks combos at 3× cap. Sum across all upgrades.
   */
  comboCapBonusPerLevel?: number;
  /** Staff who must have been hired once, in any run, before it can be learned. */
  needsStaff?: 'floor' | 'pit' | 'casino';
  /** One of the small steps between the cards. */
  step?: boolean;
  /** A rule changer. Only one of them works at a time (talentFx.ts). */
  king?: boolean;
  /** What a king costs you. */
  catch?: string;
  /** What the upgrade does at a level (for "now → next" lines). */
  describe?: (lvl: number) => string;
  /** Glyph on its card. */
  icon?: string;
}

// ── Run head starts and casino perks (bought with platinum) ──────────────
/** Seed Money: cash each run starts with, by level. */
export const SEED_MONEY = [0, 250e3, 5e6, 100e6, 2.5e9, 50e9] as const;
/** Keep Auto-Shuffle: extra decks every new table opens with, by level (LV1 keeps Auto-Shuffle). */
export const HEAD_START_DECKS = [0, 0, 10, 25, 51] as const;
/** Jackpot Seed: share of last run's biggest jackpot the next run starts with, per level. */
export const JACKPOT_SEED_PER_LEVEL = 0.15;
/** Card Memory: share of every Hand Upgrade's tiers kept at a cash-out, by level. */
export const HAND_KEEP = [0.20, 0.50, 0.65, 0.80, 0.90] as const;
export function handKeep(levels: Record<string, number>): number {
  return HAND_KEEP[Math.min(HAND_KEEP.length - 1, perkLevel(levels, 'hand_memory'))]!;
}
/** Tables the floor holds before any More Tables, and what each level adds. */
export const TABLE_CAP_BASE = 6;
export const TABLE_CAP_STEP = 2;
export const tableCapAt = (level: number): number => Math.min(TABLE_SLOT_COUNT, TABLE_CAP_BASE + TABLE_CAP_STEP * level);
/** Hot Streak: hot-table calls come this much sooner per level. */
export const HOT_STREAK_PER_LEVEL = 0.20;

/** Automatic buying: its last level also works while the player is away. */
const awayNote = (l: number): string => l >= 2 ? ', also while away' : '';

const money = (n: number): string => n >= 1e9 ? `$${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${+(n / 1e3).toFixed(0)}K` : `$${n}`;

/**
 * The talents, drawn as a map in the ledger (TalentLedger.ts). talentMap.ts has
 * where each one sits and which ones it's joined to.
 *
 * More Tables is in the middle and open from the start. It paces the floor over
 * the first runs: 6 tables, then 8, then 10 (where the Casino Manager applies),
 * then all 12, one level per cash-out at the most. Its first level opens the way
 * into Hearts (Keep Auto-Shuffle, with Tip Runs right behind it), its second the other three suits. After that any talent
 * next to one the player has can be learned. Ids are what saves store, so keep them.
 *
 *   SPADES    hands, speed and the player's own shuffling
 *   HEARTS    staff, guests, tips and charms
 *   DIAMONDS  cash, jackpots and head starts
 *   CLUBS     tables and decks
 *
 * The small steps between them (STEP_IDS) add a little of what their suit is about
 * (STEP_FX). What the January 2027 talents do is in talentFx.ts.
 */
const CARDS: Record<string, AngelUpgradeDef> = {
  more_tables: {
    id: 'more_tables', name: 'More Tables', icon: '⊞',
    desc: 'Room for 2 more tables on the floor, in every run from now on. At 10 tables the Casino Manager applies for the job, and brings something new for every table.',
    maxLevel: 3, baseCost: 1, costMult: 1, costs: [1, 1, 3], cashOuts: [1, 2, 3],
    describe: (l) => `Up to ${tableCapAt(l)} tables${tableCapAt(l) === 10 ? ' · Casino Manager' : ''}`,
  },
  table_upgrades: {
    id: 'table_upgrades', name: 'Table Upgrades', icon: '★',
    desc: 'Tables with 52 decks can be upgraded. An upgraded table earns more, and you pick a poker hand or a suit that pays extra there, like a Flush Table. Decks also cost 75% less. Works in every run.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [3],
    describe: (l) => l ? 'Upgrade full tables · decks 75% off' : 'Full tables stop at 52 decks',
  },
  hand_upgrades: {
    id: 'hand_upgrades', name: 'Hand Upgrades', icon: '♠\uFE0E',
    desc: 'Your hands level up. The more you find of a hand, the more it pays, on every table. A cash-out takes most of the tiers, and the rest carry over. Works in every run.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [1],
    describe: (l) => l ? 'Every hand levels up as you find it' : 'Hands always pay the same',
  },
  house_edge: {
    id: 'house_edge', name: 'House Edge', icon: '%',
    desc: '+10% cash from every shuffle, on every table, in every run from now on.',
    maxLevel: 5, baseCost: 1, costMult: 1, costs: [3, 2, 2, 2, 2],
    incomeMultPerLevel: 0.10,
  },
  marketing: {
    id: 'marketing', icon: '♛',
    name: 'Comps & Draws',
    desc: '+25% shuffle payouts per level, on top of House Edge.',
    maxLevel: 8,
    baseCost: 1,
    costMult: 1, costs: [3, 3, 4, 7, 12, 16, 20, 25],
    incomeMultPerLevel: 0.25,
  },
  operations: {
    id: 'operations',
    icon: '⚙',
    name: 'Pit Crew',
    desc: '+25% income from every table per level. Multiplies with Comps & Draws.',
    maxLevel: 4,
    baseCost: 1,
    costMult: 1, costs: [3, 2, 3, 3],
    incomeMultPerLevel: 0.25,
  },
  velocity: {
    id: 'velocity',
    icon: '⚡\uFE0E',
    name: 'Faster Deals',
    desc: '-8% auto-shuffle wait per level',
    maxLevel: 4,
    baseCost: 1,
    costMult: 1,
    costs: [1, 1, 1, 2],
    autoIntervalCutPerLevel: FASTER_DEALS_CUT,
  },
  /**
   * Manual combo system is OFF until this upgrade is bought.
   * Buying it lifts the combo cap from 1× (no combo) to 3× and reveals
   * the Combo Amplifier upgrade below.
   */
  combo_unlock: {
    id: 'combo_unlock',
    icon: '✦',
    name: 'Combo Mastery',
    desc: 'Raises the manual shuffle-chain cap from ×2 to ×3, so longer chains keep paying more.',
    maxLevel: 1,
    baseCost: 1,
    costMult: 1, costs: [3],
    comboCapBonusPerLevel: 1,
  },
  /**
   * Per-level +1 to the combo cap. Each level shifts the asymptote up
   * by one, so a fully-maxed Amplifier turns 3× into 13×.
   */
  combo_amp: {
    id: 'combo_amp',
    icon: '✚',
    name: 'Combo Amplifier',
    desc: '+1 to manual combo cap per level. Stacks on top of Combo Mastery.',
    maxLevel: 4,
    baseCost: 1,
    costMult: 1, costs: [3, 2, 2, 3],
    comboCapBonusPerLevel: 1,
  },

  hand_memory: {
    id: 'hand_memory', name: 'Card Memory', icon: '▲',
    desc: 'Cashing out takes most of the tiers off every Hand Upgrade. Each level lets you keep more of them.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [3, 3, 4, 5],
    describe: (l) => `Keep ${Math.round(HAND_KEEP[l]! * 100)}% of Hand Upgrade tiers at a cash-out`,
  },

  // ── Run head starts and automation ───────────────────────────────────
  seed_money: {
    id: 'seed_money', name: 'Seed Money', icon: '$',
    desc: 'Every run starts with cash in the till, so the first tables come straight away.',
    // Dec 2026: was 1 chip a level. Later levels are worth far more ($50B
    // buys the first 10 tables outright), so they cost far more.
    maxLevel: 5, baseCost: 1, costMult: 1, costs: [1, 2, 4, 7, 12],
    describe: (l) => l ? `Start runs with ${money(SEED_MONEY[l]!)}` : 'Start runs with $0',
  },
  staff_contracts: {
    id: 'staff_contracts', name: 'Staff Contracts', icon: '✎',
    desc: 'Your staff turn up sooner. The Floor Manager is there from the first table of every run, and each level brings the Pit Boss in one table earlier.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [3, 2, 2, 2],
    describe: (l) => `Floor Manager at ${l ? '1 table' : '2 tables'} · Pit Boss at ${6 - l} tables`,
  },
  head_start: {
    id: 'head_start', name: 'Keep Auto-Shuffle', icon: '▶',
    // Jan 2027: was Head Start, 3 chips in Clubs. Beside More Tables now, so the
    // floor deals by itself right after a cash-out from early on.
    desc: 'Auto-Shuffle comes on for free and stays on through every cash-out. Each level after the first opens new tables with more decks on them.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [1, 2, 2, 3],
    describe: (l) => l === 0 ? 'Auto-Shuffle resets each run' : l === 1 ? 'Auto-Shuffle kept' : `Kept, and tables open with ${HEAD_START_DECKS[l]! + 1} decks`,
  },
  auto_tips: {
    id: 'auto_tips', name: 'Automation: Tip Runs', icon: '⛁',
    // Jan 2027: was 3 chips below Staff Contracts, about 17 h in.
    desc: 'The Floor Manager, once hired in a run, empties every full tip jar into your cash. Works in every run. Switch it on or off in the Control Room.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [1],
    describe: (l) => l ? 'Full tip jars empty themselves' : 'You empty tip jars by hand',
  },
  auto_decks: {
    id: 'auto_decks', name: 'Automation: Deck Buyer', icon: '▤',
    desc: 'The Floor Manager, once hired in a run, buys the cheapest deck on the floor whenever it costs a quarter of your cash or less, so there is always money left for tables and upgrades. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Floor Manager buys decks${awayNote(l)}` : 'You buy every deck',
  },
  auto_pit: {
    id: 'auto_pit', name: 'Automation: Pit Boss Runs', icon: '◎',
    desc: 'The Pit Boss starts a job as soon as his break ends, and opens your reward boxes for you.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [3],
    describe: (l) => l ? 'Pit Boss Jobs start and boxes open by themselves' : 'You pick Pit Boss Jobs and open boxes',
  },
  auto_tables: {
    id: 'auto_tables', name: 'Automation: Floor Expansion', icon: '▣',
    needsStaff: 'casino',
    desc: 'The Casino Manager buys the next table as soon as you can afford it. Once learned, he does it from the start of every run, before he is back on the floor. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Casino Manager buys new tables${awayNote(l)}` : 'You buy every table',
  },
  auto_shop: {
    id: 'auto_shop', name: 'Automation: Shop Steward', icon: '✚',
    desc: 'Buys Pro Shop upgrades (Auto-Shuffle, speed, Multi-Hand, payout upgrades, Lucky Slots) when one costs half your cash or less. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Shop upgrades buy themselves${awayNote(l)}` : 'You buy shop upgrades',
  },
  auto_upgrades: {
    id: 'auto_upgrades', name: 'Automation: Renovations', icon: '⬆',
    desc: 'Upgrades a full table (52 decks) when it costs half your cash or less, making it the same type as last time, or matching its payout upgrade the first time. The table restarts at 1 deck, plus any extra decks your tables open with. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Full tables upgrade themselves${awayNote(l)}` : 'You upgrade full tables',
  },
  table_deeds: {
    id: 'table_deeds', name: 'Table Deeds', icon: '▦',
    desc: 'Start every run with more tables already open on the floor.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [1, 1, 1, 2],
    describe: (l) => `Start runs with ${1 + l} table${l ? 's' : ''}`,
  },

  keep_table: {
    id: 'keep_table', name: 'Moving Day', icon: '⇥',
    desc: 'Bring one table with you when a cash-out pays 3 platinum or more. It keeps its decks, level, types, payout upgrade, Multi-Hand and Lucky Charms, and opens the next run as Table 1. Pick the table at the cash-out desk.',
    // Saves the most (~40 min of a run) around the 4th run, before seed money
    // fills tables by itself.
    maxLevel: 1, baseCost: 5, costMult: 1, costs: [5],
    describe: (l) => l ? 'One table moves to the next run' : 'Every table is left behind',
  },

  // ── Casino perks ──────────────────────────────────────────────────────
  charm_forge: {
    id: 'charm_forge', name: 'Charm Forge', icon: '⚒',
    desc: 'Melt three Lucky Charms of one rarity into one of the next rarity up, for the same hand or suit as one of the three. The forge sits with your charms in the Back Office.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [3, 2, 2],
    describe: (l) => l ? 'Forge open' : 'Forge locked',
  },
  jackpot_seed: {
    id: 'jackpot_seed', name: 'Jackpot Seed', icon: '♦',
    desc: "Each run's jackpot starts with a share of the biggest jackpot from the run before.",
    maxLevel: 3, baseCost: 1, costMult: 1, costs: [3, 2, 2],
    describe: (l) => `Jackpot starts at ${Math.round(l * JACKPOT_SEED_PER_LEVEL * 100)}% of last run's peak`,
  },
  hot_streak: {
    id: 'hot_streak', name: 'Hot Streak', icon: '♨',
    desc: 'The Floor Manager calls hot tables more often.',
    maxLevel: 3, baseCost: 1, costMult: 1,
    describe: (l) => l ? `Hot tables called ${Math.round(l * HOT_STREAK_PER_LEVEL * 100)}% sooner` : 'Hot tables at the usual pace',
  },

  // ── January 2027: what they do is in talentFx.ts ─────────────────────
  // Spades
  warm_hands: one('warm_hands', 'Warm Hands', 3, 'When you stop shuffling, your chain slides down to ×1.5 and waits there for you. A shorter chain stays where it is.'),
  second_helping: one('second_helping', 'Second Helping', 3, 'Every 10th shuffle in your chain is dealt twice, on every table.'),
  lucky_777: one('lucky_777', 'Lucky 777', 5, 'Every 777th deck the casino shuffles pays ×77.'),
  so_close: one('so_close', 'So Close', 4, 'Four cards of a suit with one that spoils it: a near miss for a Flush pays like Two Pair.'),
  overdue: one('overdue', 'Overdue', 4, 'Every minute a different hand is called overdue, and it pays double until the next one is called. The goal bar at the top shows which.'),
  rush_job: one('rush_job', 'Rush Job', 5, 'A Straight Flush or Royal Flush makes that table deal twice as fast for 10 seconds. Once a minute at most, on each table.'),
  star_hand: one('star_hand', 'Star Hand', 8, 'The best hand on every deck pays double, on every table, by hand or on Auto-Shuffle.'),
  conductor: king('conductor', 'The Conductor', 'Auto-Shuffle gets half of your shuffle chain\'s boost too, up to ×1.5.', 'Your chain slides twice as fast.'),
  // Hearts
  familiar_faces: one('familiar_faces', 'Familiar Faces', 4, 'A visitor you have dealt with 5 times gives you 50% more from then on: winnings, returns and bonuses.'),
  talk_of_town: one('talk_of_town', 'Talk of the Town', 3, 'The whole town is talking about you. Popularity fills 25% faster.'),
  encore: one('encore', 'Encore', 5, 'One Rush Hour in four is followed straight away by another.'),
  charm_album: one('charm_album', 'Charm Album', 6, '+1% cash for good for every 2 different Lucky Charms you have ever collected. Melting one doesn\'t take it out of the album.'),
  big_tippers: one('big_tippers', 'Big Tippers', 5, 'When Rush Hour starts, every tip jar fills to the top.'),
  double_act: one('double_act', 'Double Act', 8, 'Sit down at a hot table and your best other table gets hot with it. Hot tables pay ×5, not ×2.'),
  open_house: king('open_house', 'Open House', 'The Rush Hour crowd never goes home. Its bonus is always on, at three quarters strength.', 'There are no full Rush Hours, so Encore and Big Tippers rest.'),
  // Diamonds
  interest: one('interest', 'Interest', 3, 'Cash you are saving up grows by 1% a minute while you play, up to a fifth of what the casino makes.'),
  full_house_rebate: one('full_house_rebate', 'Full House Rebate', 4, 'Put the 52nd deck on a table and you get back a quarter of what you paid for its decks.'),
  night_shift: one('night_shift', 'Night Shift', 3, 'The Night Safe keeps its level through a cash-out.'),
  ripples: one('ripples', 'Ripples', 4, 'When the jackpot lands, every table pays double for 5 minutes.'),
  payout_plan: one('payout_plan', 'Payout Plan', 5, 'Every table opens with level 1 of its payout upgrade, free. You can still switch it to another hand, as long as it\'s at level 1, and raise it from the first table.'),
  gold_reserve: one('gold_reserve', 'Gold Reserve', 6, '+1% cash for each platinum chip you are holding, up to 25. Chips you spend stop counting.'),
  royal_treatment: one('royal_treatment', 'Royal Treatment', 8, 'A Straight Flush or Royal Flush also pays 10 seconds of the whole casino\'s income. Once a minute at most.'),
  all_or_nothing: king('all_or_nothing', 'All or Nothing', 'Every shuffle flips a coin. It pays ×3, or it pays nothing.', 'Half of your shuffles pay nothing.'),
  // Clubs
  good_neighbours: one('good_neighbours', 'Good Neighbours', 3, 'Tables stand in pairs: 1 and 2, 3 and 4, and so on. A pair with a table type in common pays 10% more.'),
  hand_me_downs: one('hand_me_downs', 'Hand-Me-Downs', 4, 'A new table opens with half the Multi-Hand levels of your newest one.'),
  old_faithful: one('old_faithful', 'Old Faithful', 4, 'Table 1 earns 5% more for every other table on the floor.'),
  ribbon_cutting: one('ribbon_cutting', 'Ribbon Cutting', 5, 'A table you buy pays ×10 for its first 2 minutes.'),
  full_floor: one('full_floor', 'Full Floor', 8, 'While every table you own holds 52 decks, the whole casino pays double. Upgrading a table starts it again, so you choose when.'),
  the_boutique: king('the_boutique', 'The Boutique', 'A small, smart casino: every table deals twice as fast, and all three managers work here.', 'The floor holds 6 tables.'),
};

const NEW_CARDS = Object.keys(CARDS).slice(Object.keys(CARDS).indexOf('warm_hands'));

/** A talent with a single level. */
function one(id: string, name: string, cost: number, desc: string): AngelUpgradeDef {
  return { id, name, desc, maxLevel: 1, baseCost: cost, costMult: 1, costs: [cost] };
}
function king(id: string, name: string, desc: string, catches: string): AngelUpgradeDef {
  return { ...one(id, name, 10, desc), king: true, catch: catches };
}

/** What one small step adds, by suit. Without a suit it's a bridge: cash, as in Diamonds. */
export const STEP_FX = { cash: 0.03, speed: 0.02, tips: 0.03, decks: 0.02 } as const;
const STEP_TEXT: Record<TalentSuit | 'bridge', string> = {
  spade: `Auto-Shuffle runs ${pct(STEP_FX.speed)} faster`,
  heart: `Tip jars hold ${pct(STEP_FX.tips)} more`,
  diamond: `+${pct(STEP_FX.cash)} cash from every shuffle`,
  club: `Decks cost ${pct(STEP_FX.decks)} less`,
  bridge: `+${pct(STEP_FX.cash)} cash, and a way across to the next suit`,
};
function pct(x: number): string { return `${Math.round(x * 100)}%`; }
const step = (id: string): AngelUpgradeDef => {
  const text = STEP_TEXT[TALENT_SPOTS[id]!.suit ?? 'bridge'];
  return { ...one(id, TALENT_SPOTS[id]!.suit ? 'Small Step' : 'Bridge', 1, `${text}.`), step: true, describe: () => text };
};

export const ANGEL_UPGRADES: Readonly<Record<string, AngelUpgradeDef>> = Object.freeze({
  ...CARDS, ...Object.fromEntries(STEP_IDS.map((id) => [id, step(id)])),
});
/** Everything the map brought with it: the new talents and the small steps. */
export const TALENTS_2027: ReadonlySet<string> = new Set([...NEW_CARDS, ...STEP_IDS]);
export const KING_IDS: readonly string[] = Object.keys(CARDS).filter((id) => CARDS[id]!.king);

/** Small steps learned in a suit (null: the bridges). */
export function stepsIn(levels: Record<string, number>, suit: TalentSuit | null): number {
  let n = 0;
  for (const id in levels) if (levels[id]! > 0 && ANGEL_UPGRADES[id]?.step && TALENT_SPOTS[id]!.suit === suit) n++;
  return n;
}
/** How much faster the Spades steps make Auto-Shuffle. */
export const stepSpeed = (levels: Record<string, number>): number => 1 + STEP_FX.speed * stepsIn(levels, 'spade');
/** What a deck costs with the Clubs steps. */
export const stepDeckPrice = (levels: Record<string, number>): number => 1 - STEP_FX.decks * stepsIn(levels, 'club');
/** How much more tip jars hold with the Hearts steps. */
export const stepTips = (levels: Record<string, number>): number => 1 + STEP_FX.tips * stepsIn(levels, 'heart');

const ROOT = 'more_tables';
/** Levels of More Tables that open the way from it into each suit. */
export const ROOT_OPENS: Readonly<Record<string, number>> = { head_start: 1, table_upgrades: 2, house_edge: 2, hand_upgrades: 2 };

/** Is a talent open to buy from (ignoring its price)? It is next to one the player
 *  has, or the player has it already: saves from before the map may hold some
 *  that nothing leads to. */
export function talentOpen(levels: Record<string, number>, def: AngelUpgradeDef): boolean {
  return perkLevel(levels, def.id) > 0 || def.id === ROOT
    || NEXT_TO[def.id]!.some((id) => perkLevel(levels, id) >= (id === ROOT ? ROOT_OPENS[def.id]! : 1));
}
/** What opens a locked talent: "More Tables 2/3", or a talent next to it. */
export function talentNeeds(def: AngelUpgradeDef): string {
  const from = ROOT_OPENS[def.id];
  if (from === undefined) return 'a talent next to it';
  const root = ANGEL_UPGRADES[ROOT]!;
  return from > 1 ? `${root.name} ${from}/${root.maxLevel}` : root.name;
}

/** The cheapest way to a talent the player doesn't have: what to learn, in order
 *  (More Tables can be in it more than once), and what it all costs. Null when
 *  there's no way yet. `can`: may this level be learned, whatever it costs? */
export interface TalentRoute { path: string[]; cost: number; from: string | null }
export function talentRoute(levels: Record<string, number>, goal: string, can: (id: string, level: number) => boolean): TalentRoute | null {
  const has = (id: string): boolean => perkLevel(levels, id) > 0;
  const price = (id: string): number => angelUpgradeCost(ANGEL_UPGRADES[id]!, 0);
  const rootAt = perkLevel(levels, ROOT);
  /** The levels of More Tables still missing for a way out of it. */
  const rootSteps = (to: string): number[] => {
    const out: number[] = [];
    for (let l = Math.max(1, rootAt); l < ROOT_OPENS[to]!; l++) out.push(l);
    return out;
  };
  const best = new Map<string, number>(), prev = new Map<string, string>(), done = new Set<string>();
  for (const id of Object.keys(ANGEL_UPGRADES)) if (has(id)) best.set(id, 0);
  if (!has(ROOT) && can(ROOT, 0)) best.set(ROOT, price(ROOT));
  for (;;) {
    let at: string | null = null;
    for (const [id, c] of best) if (!done.has(id) && (at === null || c < best.get(at)!)) at = id;
    if (at === null) return null;
    if (at === goal) break;
    done.add(at);
    for (const to of NEXT_TO[at]!) {
      if (!has(to) && !can(to, 0)) continue;
      const more = at === ROOT && !has(to) ? rootSteps(to) : [];
      if (more.some((l) => !can(ROOT, l))) continue;
      const cost = best.get(at)! + (has(to) ? 0 : price(to)) + more.reduce((n, l) => n + angelUpgradeCost(ANGEL_UPGRADES[ROOT]!, l), 0);
      if (cost < (best.get(to) ?? Infinity)) { best.set(to, cost); prev.set(to, at); }
    }
  }
  const path: string[] = [];
  let id: string | undefined = goal;
  while (id !== undefined && !has(id)) {
    path.unshift(id);
    const before: string | undefined = prev.get(id);
    if (before === ROOT) path.unshift(...rootSteps(id).map(() => ROOT));
    id = before;
  }
  return { path, cost: best.get(goal)!, from: id ?? null };
}

/** Can full tables be upgraded? The first talent opens it, for every run. */
export function tableUpgradesOpen(levels: Record<string, number>): boolean {
  return perkLevel(levels, 'table_upgrades') > 0;
}

/** Do hands level up? A talent opens it, for every run. */
export function handUpgradesOpen(levels: Record<string, number>): boolean {
  return perkLevel(levels, 'hand_upgrades') > 0;
}

/** Level of a platinum upgrade. */
export function perkLevel(levels: Record<string, number>, id: string): number {
  return Math.max(0, levels[id] ?? 0);
}

/**
 * Platinum comes from finding every hand: each full book (a round) pays 1, as
 * many times as a run can fill it. Two exceptions, both by cash-outs made:
 *   - the first run ever pays 1 at the most;
 *   - after TWO_ROUND_CASH_OUTS cash-outs a run needs two rounds before it can
 *     be cashed out, so one-round runs can't be repeated for platinum.
 */
export const TWO_ROUND_CASH_OUTS = 3;
/** Tables a run needs open as well, so that hands found while the player is away
 *  can't finish it on a floor nobody built. */
export const CASH_OUT_TABLES = 6;
/** Rounds a run needs before it can be cashed out. */
export const roundsNeeded = (cashOuts: number): number => cashOuts >= TWO_ROUND_CASH_OUTS ? 2 : 1;
/** What finishing round `n` (1 = first) of a run adds. */
export const roundChips = (n: number, cashOuts: number): number => cashOuts === 0 && n > 1 ? 0 : 1;
/** What `rounds` finished rounds are worth. */
export const platinumForRounds = (rounds: number, cashOuts: number): number => cashOuts === 0 ? Math.min(1, rounds) : rounds;
/** Before Dec 2026 a run was paid by how long it lasted. Only used to carry
 *  over a run that was already under way. */
export function oldRunTimeChips(runMs: number): number {
  return [30, 60, 180, 360, 720].filter((min) => runMs >= min * 60_000).length;
}

export function angelUpgradeCost(def: AngelUpgradeDef, currentLevel: number): number {
  const fixed = def.costs?.[currentLevel];
  if (fixed !== undefined) return fixed;
  return Math.ceil(def.baseCost * Math.pow(def.costMult, currentLevel));
}

/** What a full reset of the talents costs, in platinum. */
export const TALENT_RESET_FEE = 1;
/** Platinum every learned level costs at today's prices. */
export function talentsWorth(levels: Record<string, number>): number {
  let sum = 0;
  for (const def of Object.values(ANGEL_UPGRADES)) {
    for (let l = 0; l < Math.min(def.maxLevel, perkLevel(levels, def.id)); l++) sum += angelUpgradeCost(def, l);
  }
  return sum;
}

export interface AngelEffects {
  /** All-line income multiplier */
  incomeMult: number;
  /** Per-auto-shuffle-interval multiplier (<=1) */
  autoIntervalMult: number;
  /** Bonus from platinum ever earned (+5% per chip; in incomeMult) */
  bankedBonus: number;
  /**
   * Effective manual combo cap. 1.0 = combo locked (no bonus, ever).
   * 3.0 = default unlocked. Each Combo Amplifier level adds +1.
   */
  comboCap: number;
  /** True iff the player has unlocked the manual combo system. */
  comboUnlocked: boolean;
}

export function computeAngelEffects(
  levels: Record<string, number>,
  platinumEarned: number,
): AngelEffects {
  let incomeMult = 1;
  let autoIntervalMult = 1;
  let comboBonus = 0;
  for (const id in levels) {
    const def = ANGEL_UPGRADES[id];
    const lvl = Math.max(0, levels[id] ?? 0);
    if (!def || !lvl) continue;
    if (def.incomeMultPerLevel) {
      incomeMult *= 1 + def.incomeMultPerLevel * lvl;
    }
    if (def.autoIntervalCutPerLevel) {
      autoIntervalMult *= Math.pow(1 - def.autoIntervalCutPerLevel, lvl);
    }
    if (def.comboCapBonusPerLevel) {
      comboBonus += def.comboCapBonusPerLevel * lvl;
    }
  }
  incomeMult *= 1 + STEP_FX.cash * (stepsIn(levels, 'diamond') + stepsIn(levels, null));
  autoIntervalMult /= stepSpeed(levels);
  const bankedBonus = Math.max(0, platinumEarned) * ANGEL_CONFIG.BONUS_PER_CHIP;
  const comboCap = COMBO_CONFIG.BASE_CAP + comboBonus;
  return {
    incomeMult: incomeMult * (1 + bankedBonus),
    autoIntervalMult,
    bankedBonus,
    comboCap,
    comboUnlocked: true,
  };
}
