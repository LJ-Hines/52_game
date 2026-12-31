/**
 * Angel Prestige — meta progression (house chips). Players cash out lifetime earnings
 * for angels, which grant permanent % multipliers and let you buy prestige upgrades.
 */
import { FASTER_DEALS_CUT } from './economy';
import { CHAIN_STEP_TEXT, COMBO_CONFIG } from './combo';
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
  /** Talents above it in the tree. It opens once ANY of them reaches
   *  `level` (the top talent has none). */
  after?: readonly { id: string; level: number }[];
  /** Staff who must have been hired once, in any run, before it can be learned. */
  needsStaff?: 'floor' | 'pit' | 'casino';
  /** Where it's drawn in the ledger. */
  at: { tier: number; col: number };
  /** What the upgrade does at a level (for "now → next" lines). */
  describe?: (lvl: number) => string;
  /** Glyph on its card. */
  icon?: string;
}

// ── Run head starts and casino perks (bought with platinum) ──────────────
/** Seed Money: cash each run starts with, by level. */
export const SEED_MONEY = [0, 250e3, 5e6, 100e6, 2.5e9, 50e9] as const;
/** Head Start: extra decks every new table opens with, by level (LV1 keeps Auto-Shuffle). */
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
 * The talent tree, drawn in the ledger (TalentLedger.ts).
 *
 * More Tables is open from the start, and paces the
 * floor over the first runs: 6 tables, then 8, then 10 (where the Casino
 * Manager applies), then all 12, one level per cash-out at the most. Its second
 * level opens the row below: Table Upgrades (upgrading full tables), House Edge
 * and Hand Upgrades (hands that level up). Its first level opens Tip Runs, so
 * emptying jars by hand can end at the second cash-out. Filling House Edge opens Seed Money and
 * Faster Deals, and every other talent hangs off those. Tiers run down the
 * page, columns 0–4 across it. Ids are what saves store, so keep them.
 *
 *   tier 0                      More Tables
 *   tier 1   Tips     Table Upg.  House Edge  Hand Upgrades
 *   tier 2            Seed Money            Faster Deals
 *   tier 3   Staff    Head Start  +25% pay  Combo Mastery  Hot Streak
 *   tier 4   Pit runs Deeds       Pit Crew  Combo Amp      Jackpot Seed
 *   tier 5            Deck Buyer  Shop      Card Memory    Charm Forge
 *   tier 6   Moving   Expansion   Renovate
 */
export const TALENT_TIERS = 7;
export const TALENT_COLS = 5;

export const ANGEL_UPGRADES: Readonly<Record<string, AngelUpgradeDef>> = Object.freeze({
  more_tables: {
    id: 'more_tables', name: 'More Tables', icon: '⊞', at: { tier: 0, col: 2 },
    desc: 'Room for 2 more tables on the floor, in every run from now on. At 10 tables a Casino Manager applies for the job, and brings something new for every table.',
    maxLevel: 3, baseCost: 1, costMult: 1, costs: [1, 1, 3], cashOuts: [1, 2, 3],
    describe: (l) => `Up to ${tableCapAt(l)} tables${tableCapAt(l) === 10 ? ' · Casino Manager' : ''}`,
  },
  table_upgrades: {
    id: 'table_upgrades', name: 'Table Upgrades', icon: '★', at: { tier: 1, col: 1 }, after: [{ id: 'more_tables', level: 2 }],
    desc: 'Tables with 52 decks can be upgraded. An upgraded table earns more, and you pick a poker hand or a suit that pays extra there, like a Flush Table. Decks also cost 75% less. Works in every run.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [3],
    describe: (l) => l ? 'Upgrade full tables · decks 75% off' : 'Full tables stop at 52 decks',
  },
  hand_upgrades: {
    id: 'hand_upgrades', name: 'Hand Upgrades', icon: '♠\uFE0E', at: { tier: 1, col: 3 }, after: [{ id: 'more_tables', level: 2 }],
    desc: 'Your hands level up. The more you find of a hand, the more it pays, on every table. A cash-out takes most of the tiers, and the rest carry over. Works in every run.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [1],
    describe: (l) => l ? 'Every hand levels up as you find it' : 'Hands always pay the same',
  },
  house_edge: {
    id: 'house_edge', name: 'House Edge', icon: '%', at: { tier: 1, col: 2 }, after: [{ id: 'more_tables', level: 2 }],
    desc: '+10% cash from every shuffle, on every table, in every run from now on. Fill all 5 levels to open the rest of the tree.',
    maxLevel: 5, baseCost: 1, costMult: 1, costs: [3, 2, 2, 2, 2],
    incomeMultPerLevel: 0.10,
  },
  marketing: {
    id: 'marketing', icon: '♛',
    at: { tier: 3, col: 2 }, after: [{ id: 'seed_money', level: 1 }, { id: 'velocity', level: 1 }],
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
    at: { tier: 4, col: 2 }, after: [{ id: 'marketing', level: 2 }],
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
    at: { tier: 2, col: 3 }, after: [{ id: 'house_edge', level: 5 }],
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
    at: { tier: 3, col: 3 }, after: [{ id: 'velocity', level: 1 }],
    name: 'Combo Mastery',
    desc: `Raises the manual shuffle-chain cap from ×2 to ×3, so longer chains keep paying +${CHAIN_STEP_TEXT} per shuffle.`,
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
    at: { tier: 4, col: 3 }, after: [{ id: 'combo_unlock', level: 1 }],
    name: 'Combo Amplifier',
    desc: '+1 to manual combo cap per level. Stacks on top of Combo Mastery.',
    maxLevel: 4,
    baseCost: 1,
    costMult: 1, costs: [3, 2, 2, 3],
    comboCapBonusPerLevel: 1,
  },

  hand_memory: {
    id: 'hand_memory', name: 'Card Memory', icon: '▲',
    at: { tier: 5, col: 3 }, after: [{ id: 'combo_amp', level: 1 }, { id: 'operations', level: 1 }],
    desc: 'Cashing out takes most of the tiers off every Hand Upgrade. Each level lets you keep more of them.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [3, 3, 4, 5],
    describe: (l) => `Keep ${Math.round(HAND_KEEP[l]! * 100)}% of Hand Upgrade tiers at a cash-out`,
  },

  // ── Run head starts and automation ───────────────────────────────────
  seed_money: {
    id: 'seed_money', name: 'Seed Money', icon: '$',
    at: { tier: 2, col: 1 }, after: [{ id: 'house_edge', level: 5 }],
    desc: 'Every run starts with cash in the till, so the first tables come straight away.',
    // Dec 2026: was 1 chip a level. Later levels are worth far more ($50B
    // buys the first 10 tables outright), so they cost far more.
    maxLevel: 5, baseCost: 1, costMult: 1, costs: [1, 2, 4, 7, 12],
    describe: (l) => l ? `Start runs with ${money(SEED_MONEY[l]!)}` : 'Start runs with $0',
  },
  staff_contracts: {
    id: 'staff_contracts', name: 'Staff Contracts', icon: '✎',
    at: { tier: 3, col: 0 }, after: [{ id: 'seed_money', level: 1 }],
    desc: 'Your staff turn up sooner. The Floor Manager is there from the first table of every run, and each level brings the Pit Boss in one table earlier.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [3, 2, 2, 2],
    describe: (l) => `Floor Manager at ${l ? '1 table' : '2 tables'} · Pit Boss at ${6 - l} tables`,
  },
  head_start: {
    id: 'head_start', name: 'Head Start', icon: '▶',
    at: { tier: 3, col: 1 }, after: [{ id: 'seed_money', level: 1 }],
    desc: 'LV1 keeps Auto-Shuffle through cash-outs. Each level after that opens every new table with more decks already on it.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [3, 2, 2, 3],
    describe: (l) => l === 0 ? 'Auto-Shuffle resets each run' : l === 1 ? 'Auto-Shuffle kept' : `Auto-Shuffle kept · tables open with ${HEAD_START_DECKS[l]! + 1} decks`,
  },
  auto_tips: {
    id: 'auto_tips', name: 'Automation: Tip Runs', icon: '⛁',
    // Jan 2027: was 3 chips below Staff Contracts, about 17 h in.
    at: { tier: 1, col: 0 }, after: [{ id: 'more_tables', level: 1 }],
    desc: 'The Floor Manager, once hired in a run, empties every full tip jar into your cash. Works in every run. Switch it on or off under Automation.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [1],
    describe: (l) => l ? 'Full tip jars empty themselves' : 'You empty tip jars by hand',
  },
  auto_decks: {
    id: 'auto_decks', name: 'Automation: Deck Buyer', icon: '▤',
    at: { tier: 5, col: 1 }, after: [{ id: 'table_deeds', level: 1 }],
    desc: 'The Floor Manager, once hired in a run, buys the cheapest deck on the floor whenever it costs a quarter of your cash or less, so there is always money left for tables and upgrades. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Floor Manager buys decks${awayNote(l)}` : 'You buy every deck',
  },
  auto_pit: {
    id: 'auto_pit', name: 'Automation: Pit Boss Runs', icon: '◎',
    at: { tier: 4, col: 0 }, after: [{ id: 'staff_contracts', level: 1 }],
    desc: 'The Pit Boss starts a job as soon as his break ends, and opens your reward boxes for you.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [3],
    describe: (l) => l ? 'Pit Boss Jobs start and boxes open by themselves' : 'You pick Pit Boss Jobs and open boxes',
  },
  auto_tables: {
    id: 'auto_tables', name: 'Automation: Floor Expansion', icon: '▣',
    at: { tier: 6, col: 1 }, after: [{ id: 'auto_decks', level: 1 }], needsStaff: 'casino',
    desc: 'The Casino Manager buys the next table as soon as you can afford it. Once learned, he does it from the start of every run, before he is back on the floor. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Casino Manager buys new tables${awayNote(l)}` : 'You buy every table',
  },
  auto_shop: {
    id: 'auto_shop', name: 'Automation: Shop Steward', icon: '✚',
    at: { tier: 5, col: 2 }, after: [{ id: 'operations', level: 1 }],
    desc: 'Buys Pro Shop upgrades (Auto-Shuffle, speed, Multi-Hand, payout upgrades, Lucky Slots) when one costs half your cash or less. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Shop upgrades buy themselves${awayNote(l)}` : 'You buy shop upgrades',
  },
  auto_upgrades: {
    id: 'auto_upgrades', name: 'Automation: Renovations', icon: '⬆',
    at: { tier: 6, col: 2 }, after: [{ id: 'auto_shop', level: 1 }],
    desc: 'Upgrades a full table (52 decks) when it costs half your cash or less, making it the same type as last time, or matching its payout upgrade the first time. The table restarts at 1 deck, plus any extra decks from Head Start. LV2 keeps it going while you are away.',
    maxLevel: 2, baseCost: 1, costMult: 1, costs: [3, 3],
    describe: (l) => l ? `Full tables upgrade themselves${awayNote(l)}` : 'You upgrade full tables',
  },
  table_deeds: {
    id: 'table_deeds', name: 'Table Deeds', icon: '▦',
    at: { tier: 4, col: 1 }, after: [{ id: 'head_start', level: 1 }],
    desc: 'Start every run with more tables already open on the floor.',
    maxLevel: 4, baseCost: 1, costMult: 1, costs: [1, 1, 1, 2],
    describe: (l) => `Start runs with ${1 + l} table${l ? 's' : ''}`,
  },

  keep_table: {
    id: 'keep_table', name: 'Moving Day', icon: '⇥',
    at: { tier: 6, col: 0 }, after: [{ id: 'table_deeds', level: 1 }],
    desc: 'Bring one table with you when a cash-out pays 3 platinum or more. It keeps its decks, level, types, payout upgrade, Multi-Hand and Lucky Charms, and opens the next run as Table 1. Pick the table at the cash-out desk.',
    // Saves the most (~40 min of a run) around the 4th run, before seed money
    // fills tables by itself.
    maxLevel: 1, baseCost: 5, costMult: 1, costs: [5],
    describe: (l) => l ? 'One table moves to the next run' : 'Every table is left behind',
  },

  // ── Casino perks ──────────────────────────────────────────────────────
  charm_forge: {
    id: 'charm_forge', name: 'Charm Forge', icon: '⚒',
    at: { tier: 5, col: 4 }, after: [{ id: 'jackpot_seed', level: 1 }],
    desc: 'Melt three Lucky Charms of one rarity into one of the next rarity up, for the same hand or suit as one of the three. The forge sits with your charms in the Back Office.',
    maxLevel: 1, baseCost: 1, costMult: 1, costs: [3, 2, 2],
    describe: (l) => l ? 'Forge open' : 'Forge locked',
  },
  jackpot_seed: {
    id: 'jackpot_seed', name: 'Jackpot Seed', icon: '♦',
    at: { tier: 4, col: 4 }, after: [{ id: 'hot_streak', level: 1 }],
    desc: "Each run's jackpot starts with a share of the biggest jackpot from the run before.",
    maxLevel: 3, baseCost: 1, costMult: 1, costs: [3, 2, 2],
    describe: (l) => `Jackpot starts at ${Math.round(l * JACKPOT_SEED_PER_LEVEL * 100)}% of last run's peak`,
  },
  hot_streak: {
    id: 'hot_streak', name: 'Hot Streak', icon: '♨',
    at: { tier: 3, col: 4 }, after: [{ id: 'velocity', level: 1 }],
    desc: 'The Floor Manager calls hot tables more often.',
    maxLevel: 3, baseCost: 1, costMult: 1,
    describe: (l) => l ? `Hot tables called ${Math.round(l * HOT_STREAK_PER_LEVEL * 100)}% sooner` : 'Hot tables at the usual pace',
  },
});

/** Is a talent open to buy from (ignoring its price)? Talents a save already
 *  has levels in stay open even if the ones above them were never bought. */
export function talentOpen(levels: Record<string, number>, def: AngelUpgradeDef): boolean {
  return perkLevel(levels, def.id) > 0 || !def.after || def.after.some((a) => perkLevel(levels, a.id) >= a.level);
}
/** What opens a locked talent, e.g. "House Edge 5/5" or "Seed Money or Faster Deals". */
export function talentNeeds(def: AngelUpgradeDef): string {
  return (def.after ?? []).map((a) => {
    const d = ANGEL_UPGRADES[a.id]!;
    return a.level > 1 ? `${d.name} ${a.level}/${d.maxLevel}` : d.name;
  }).join(' or ');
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
  for (const def of Object.values(ANGEL_UPGRADES)) {
    const lvl = Math.max(0, levels[def.id] ?? 0);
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
