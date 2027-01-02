/**
 * GameState — single source of truth for all game data.
 * UI components subscribe to `on('change', ...)`; the shuffle engine mutates
 * and calls `markChanged()` to fan out updates.
 *
 * No DOM imports here; this module is runtime-agnostic so it's easy to unit
 * test in isolation.
 */
import { Deck } from '../core/Deck';
import { HandDetector } from '../core/HandDetector';
import type { HighlightedCard, ScoredHand, Suit, HandType } from '../core/types';
import { EventBus } from '../utils/events';
import { ECONOMY } from './economy';
import { TIPS, TIP_JAR } from './floorManager';
import { loadIntrosSeen, type IntroId } from './intros';
import { ALL_HANDS, WINDOWS_PER_DECK, fadeRows, repairRows, type HandUpgradeRowState } from './handUpgrades';
import { VALET, type Visitor, type VisitorKind, type VisitorPhase } from './visitors';

/** Which managers are on the payroll. */
export interface StaffState { floor: boolean; pit: boolean; casino: boolean }
import { type MilestonesSeen, loadMilestonesSeen } from './milestones';
import { type ShuffleArchive, emptyArchive, repairArchive, HashLRU, encodeDeck, decodeDeck } from './uniqueShuffle';
import { keepsRoyals } from './sets';
import { type ChallengeId, type PitState, emptyPit, loadPit } from './challenges';
import { type OfferResult, type OffersState, emptyOffers, loadOffers } from './offers';
import { type HandMastery, loadMastery } from './laps';
import { type RushState, emptyRush, loadRush } from './rushHour';
import { type BountiesState, type BountyId, freshBounties, loadBounties } from './bounties';
import { type TrialsState, type TrialId, emptyTrials, loadTrials } from './trials';
import { type BonusRun, type BonusState, bonusStartDecks, bonusStartHands, emptyBonus, loadBonus, loadBonusRun, BONUS_TABLES } from './bonusRun';
import { type HouseState, type RuleId, emptyHouse, loadHouse, fitTable, ruleBlocksMultiHand, ruleChips, ruleDeckCap, ruleTableCap, startMultiHand, turnRules } from './houseRules';
import { type ComboState, emptyCombo } from './combo';
import { ANGEL_UPGRADES, CASH_OUT_TABLES, TABLE_CAP_BASE, TABLE_CAP_STEP, tableCapAt, oldRunTimeChips, platinumForRounds, roundChips, roundsNeeded, perkLevel, talentsWorth, SEED_MONEY, HEAD_START_DECKS, handKeep, JACKPOT_SEED_PER_LEVEL } from './angelPrestige';
import { type PushId, type PushState, emptyPush, freshPush, loadPush, openPush } from './dailyPush';
import { type WantedBoard, freshWanted, loadWanted } from './wanted';
import { type DailyProgress, emptyDaily, dailyExpired, weeklyExpired, freshMissions, guessPace } from './dailyHands';
import { type PlayerProfile, newProfile } from './profile';
import {
  type HandCollection,
  type HandCollectionSnapshot,
  emptyCollection,
  serializeCollection,
  loadCollection,
  collectionComplete,
  collectionTotals,
  HAND_TOTALS,
} from './handCollection';
import {
  type ConsumablesState,
  emptyConsumables,
  loadConsumables,
} from './consumables';
import {
  type ChipShopState,
  emptyChipShop,
  loadChipShop,
} from './chipShop';
import { CHALLENGE_TABLES, PAYOUT_LEVELS, PAYOUT_STEPS, TABLE_DECK_COUNT } from './tables';
import { emptyAway, forgetRunHolds, loadAway, type AwayHold } from './awayHold';
import { movingTable, moveTable } from './keptTable';
import { isTableType, timesText, type CasinoBonusType, type CasinoSnapshot } from './casinos';
import type { Card } from '../core/Card';
import { TALENT, emptyKings, kingNow, loadKings, noteCharms, planPayout, swapKings, type KingState } from './talentFx';

export interface LineState {
  id: number; // 0 = main line; 1..N = auto lines
  deck: Deck;
  highlighted: Record<number, HighlightedCard>;
  lastScore: number;
}

/**
 * Table — one table on the casino floor. Holds its own decks (lines);
 * the shop's New Deck buys into the selected table. At 52 decks it can be
 * upgraded with a charm (see `tables.ts`): the table resets to 1 deck and
 * the charm stays. Tables + charms reset on angel prestige.
 */
export interface TableState {
  id: number;
  /** Floor spot index (0..TABLE_SLOT_COUNT-1). */
  slot: number;
  lines: LineState[];
  /** Types picked on each upgrade (Flush Table …), oldest first. Level = charms.length + 1. */
  charms: CasinoBonusType[];
  /** Transient — $ this table produced on the last shuffle batch. */
  lastShuffleGain: number;
  /** Transient — the hand type that earned most of that gain. */
  lastTopHand: HandType | null;
  /** Best single-batch yield this run (persisted). */
  bestShuffleGain: number;
  /** Total $ this table has made this run (persisted; the floor shows it). */
  earned: number;
  /** Transient — best hand any deck on this table landed last batch. */
  lastBestHand: HandType | null;
  /** Transient — the 5 cards of that hand (drawn on the floor). */
  lastBestCards: Card[];
  /** Transient — performance.now() of the last batch (floor card-flip). */
  lastShuffleAt: number;
  /** Tip jar: extra cash waiting to be collected at the table (persisted). */
  tips: number;
  /** Dealing time the jar has been filling for (persisted). */
  tipMs: number;
  /** Date.now() until which a claimed hot-table bonus is active (transient). */
  boostUntil: number;
  /** Multi-Hand tiers bought for this table (each = +1 hand per deck). */
  multiHand: number;
  /** The hand this table's payout upgrade is for (Flush, Straight or Full House). */
  doubler: TableDoubler | null;
  /** Levels of it bought: each adds to that hand's pay, up to ×2 (payoutMult). */
  doublerLevel: number;
  /** Lucky Slots bought for this table (each holds one more Lucky Charm). */
  luckySlots: number;
  /** Came from the run before (Moving Day). */
  kept?: boolean;
  /** Automatic buying is switched off for this table. */
  autoOff?: boolean;
  /** Cash spent on the decks on it (Full House Rebate). */
  deckSpend?: number;
  /** Ribbon Cutting pays until then (Date.now()). */
  ribbonUntil?: number;
  /** Transient: when its last Rush Job began (Date.now()). */
  rushJobAt?: number;
}

/** Hands a table's payout upgrade can raise to ×2 (one per table). */
export const TABLE_DOUBLERS = ['Flush', 'Straight', 'Full House'] as const;
export type TableDoubler = typeof TABLE_DOUBLERS[number];
/** The hand the Automation Desk and the sims first raise on a table. The three are
 *  worth about the same, so tables take turns and the floor keeps a mix of hands. */
export function autoDoubler(tableId: number): TableDoubler {
  return (['Full House', 'Flush', 'Straight'] as const)[(tableId - 1) % 3]!;
}
/** What `t` pays for `hand` from its payout upgrade (1 = nothing extra). */
export function payoutMult(t: Pick<TableState, 'doubler' | 'doublerLevel'>, hand: string): number {
  return t.doubler === hand ? PAYOUT_STEPS[t.doublerLevel] ?? 1 : 1;
}
/** "Flush ×1.4", or '' for a table without a payout upgrade. */
export function payoutText(t: Pick<TableState, 'doubler' | 'doublerLevel'>): string {
  return t.doubler ? `${t.doubler} ${timesText(payoutMult(t, t.doubler))}` : '';
}
export function isTableDoubler(v: unknown): v is TableDoubler {
  return typeof v === 'string' && (TABLE_DOUBLERS as readonly string[]).includes(v);
}

/** A saved deck. `d` is the 52-character encoded order (current format);
 *  `cards` is the older, ~15× larger object array, still accepted on load. */
export interface DeckSnapshot {
  d?: string;
  cards?: { suit: Suit; rank: string }[];
  lastScore: number;
}

export interface TableSnapshot {
  id: number;
  slot: number;
  lines: DeckSnapshot[];
  charms: CasinoBonusType[];
  bestShuffleGain?: number;
  earned?: number;
  tips?: number;
  tipMs?: number;
  /** Per-table Multi-Hand tiers (Dec 2026; older saves had one global tier). */
  multiHand?: number;
  doubler?: TableDoubler | null;
  /** Missing in saves from when one purchase gave the whole ×2: those keep it. */
  doublerLevel?: number;
  luckySlots?: number;
  kept?: boolean;
  autoOff?: boolean;
  deckSpend?: number;
  ribbonUntil?: number;
}

/** Automation Desk switches (each only acts once its upgrade is bought). */
export interface AutoDesk { tips: boolean; decks: boolean; pit: boolean; tables: boolean; shop: boolean; upgrades: boolean }
/** Table id → hand → pay-table steps (+n = +10% each, -1 = cut by 10%). */
export type PayTables = Record<string, Partial<Record<HandType, number>>>;
export function loadPayTables(raw: unknown): PayTables {
  const out: PayTables = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, row] of Object.entries(raw as Record<string, unknown>)) {
    if (!row || typeof row !== 'object') continue;
    const clean: Partial<Record<HandType, number>> = {};
    for (const [hand, v] of Object.entries(row as Record<string, unknown>)) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n !== 0) clean[hand as HandType] = Math.max(-1, Math.min(20, n));
    }
    if (Object.keys(clean).length) out[id] = clean;
  }
  return out;
}

export function makeTable(id: number, slot: number): TableState {
  const deck = new Deck();
  deck.shuffle();
  return {
    id, slot,
    lines: [{ id: 0, deck, highlighted: {}, lastScore: 0 }],
    charms: [],
    lastShuffleGain: 0,
    lastTopHand: null,
    bestShuffleGain: 0,
    earned: 0,
    lastBestHand: null,
    lastBestCards: [],
    lastShuffleAt: 0,
    tips: 0,
    tipMs: 0,
    boostUntil: 0,
    multiHand: 0,
    doubler: null,
    doublerLevel: 0,
    luckySlots: 0,
  };
}

export interface FlushMasterState {
  Spades: { completed: boolean };
  Hearts: { completed: boolean };
  Diamonds: { completed: boolean };
  Clubs: { completed: boolean };
}

export interface ShopState {
  /** Retired Dec 2026: Multi-Hand is per table now (TableState.multiHand).
   *  Old saves' global tier is copied onto every table on load. */
  handsPerLineTier: number;
  turboTiersBought: number;          // retired (Turbo Cut removed); kept for old saves
  autoShuffleUnlocked: boolean;
  autoShuffleEnabled: boolean;
  autoShuffleSpeedTier: number;      // 0..N
  /** Night Safe level: how much cash a trip away can bring in (run-scoped). */
  nightSafeTier: number;
  /** Valet Parking levels: visitors come sooner. */
  valetTier: number;
  /** Bigger Tip Jars levels: every jar holds more (run-scoped). */
  tipJarTier: number;
  /** Retired Dec 2026: the ×2 upgrades are per table (TableState.doubler).
   *  Old saves' global ones are copied onto every table on load. */
  flushUpgradeBought: boolean;
  straightUpgradeBought: boolean;
  /** Shuffle Chain bought in the Pro Shop (the manual combo multiplier). */
  comboUnlocked: boolean;
}

export interface AngelState {
  angelsBanked: number;
  angelsLifetime: number;
  levels: Record<string, number>;
  /** Platinum paid for the talents in `levels`: what a reset gives back.
   *  Missing in saves from before resets (see loadFromJSON). */
  talentsPaid?: number;
  /** Cash-outs done, ever (shown on the cash-out desk). */
  cashOuts?: number;
  /** Biggest jackpot of the run that was last cashed out (Jackpot Seed). */
  lastJackpotPeak?: number;
  /** Lifetime $ at the moment platinum unlocked (Casino Manager hired).
   *  Platinum is earned only on money made after this. Unset = locked. */
  platinumBase?: number;
}

export interface Stats {
  totalShuffles: number;
  totalLinesBought: number;
  lifetimeMoney: number;
  runMoney: number;
  /** One Pair hands found (all of them, not only the ones that scored). */
  totalPairs: number;
  twoPairsFound: number;
  straightsFound: number;
  flushesBySuit: Record<Suit, number>;
  royalFlushesFound: number;
  straightFlushesFound: number;
  fourOfAKindsFound: number;
  fullHousesFound: number;
  threeOfAKindsFound: number;
}

export interface HistoryEntry {
  timestamp: number;
  handType: HandType;
  gain: number;
  lineId: number;
}

/** A Four of a Kind or better, for the "Recent Rare Hands" rail (saved). */
export interface RareHandEntry {
  ts: number;
  handType: HandType;
  /** That hand's own payout. */
  score: number;
  tableId: number;
  lineId: number;
  /** The hand's cards as rank + suit letter, e.g. "KS", "10H". */
  cards: string[];
}
/** Hands that count as rare, best first. */
export const RARE_HANDS: readonly HandType[] = ['Royal Flush', 'Straight Flush', 'Four of a Kind'];
/** Kept (and saved) so each table still has a few to show when filtered. */
export const RARE_HANDS_KEEP = 60;

export interface AchievementTierState {
  tier: number;
}

export type ViewId =
  | 'game'
  | 'shop'
  | 'achievements'
  | 'upgrades'
  | 'hands'
  | 'archive'
  | 'leaderboard'
  | 'stats'
  | 'manage'
  | 'challenges'
  | 'bonus'
  | 'daily'
  | 'automation';

/** Coin-flip minigame stats (persisted). */
export interface CasinoStats {
  wins: number;
  losses: number;
  wagered: number;
}

export function emptyCasinoStats(): CasinoStats {
  return { wins: 0, losses: 0, wagered: 0 };
}

/** Sub-tab inside the Game-tab right rail. */
export type RailTab = 'shop' | 'upgrades' | 'recent';

/** Sub-tab inside the Shop panel. */
export type ShopSubTab = 'cash' | 'chip';

export interface StateSnapshot {
  version: number;
  kings?: KingState;
  charmAlbum?: string[];
  visitorDeals?: Record<string, number>;
  ripplesUntil?: number;
  /** Saved since upgrading tables became a talent (see loadFromJSON). */
  tableUpgradeTalent?: boolean;
  /** Saved since Hand Upgrades became a talent (see loadFromJSON). */
  handUpgradeTalent?: boolean;
  cash: number;
  lines: { cards: { suit: Suit; rank: string }[]; lastScore: number }[];
  stats: Stats;
  shop: ShopState;
  angel: AngelState;
  achievements: Record<string, AchievementTierState>;
  flushMaster: FlushMasterState;
  /** Hand Upgrade rows. Optional in older saves; backfilled on load. */
  handUpgrades?: Record<string, HandUpgradeRowState>;
  /** Pinned achievement key (HUD card). Optional in older saves. */
  pinnedAchievementId?: string | null;
  /** Game-tab rail sub-tab persisted across sessions. Optional. */
  gameRailTab?: RailTab;
  /** Hired managers (run-scoped, like tables). */
  staff?: Partial<StaffState>;
  manageSeen?: boolean;
  tabsSeen?: unknown;
  shopSeen?: unknown;
  shopNew?: unknown;
  trophySeen?: Record<string, number> | null;
  platinumSeen?: boolean;
  /** Pit Boss challenges, reward boxes and Lucky Charms. */
  pit?: unknown;
  tipJarsCollected?: number;
  away?: unknown;
  hotSprees?: number;
  rush?: unknown;
  offers?: unknown;
  trials?: unknown;
  bounties?: unknown;
  house?: unknown;
  bonus?: unknown;
  /** Only in the bonus casino's own snapshot: its terms and progress. */
  bonusRun?: unknown;
  /** The bonus casino, saved inside the real one. */
  bonusCasino?: StateSnapshot;
  autoDesk?: Partial<AutoDesk>;
  payTables?: PayTables;
  collectionLaps?: number;
  handsBanked?: number;
  runRounds?: number;
  runBonusChips?: number;
  cashOutFloor?: number;
  payTablesOpen?: boolean;
  staffMet?: StaffState;
  handMastery?: HandMastery;
  collectionPartyDue?: boolean;
  missionsUnlocked?: boolean;
  visitorIntroDone?: boolean;
  fmLessons?: { hot?: boolean; popularity?: boolean; visitors?: boolean };
  introsSeen?: IntroId[];
  challengesOpen?: boolean;
  guideDone?: string[];
  guidePaid?: boolean;
  /** Shop-tab sub-tab (Cash shop vs Chip shop) persisted across sessions. */
  shopSubTab?: ShopSubTab;
  /** Floor tables (v3.1+). When present, `lines` is ignored. */
  tables?: TableSnapshot[];
  /** Table picked to come along at the next cash-out. */
  keepTableId?: number | null;
  /** Selected table id. */
  activeTableId?: number;
  /** LEGACY — Casinos from older saves. Migrated into charms on Table 1. */
  casinos?: CasinoSnapshot[];
  /** Monotonic counter for next Casino id. Optional — backfilled with
   *  `casinos.length + 1` on load. */
  nextCasinoId?: number;
  /** Shuffle archive — uniqueCount + bounded record list. */
  shuffleArchive?: ShuffleArchive;
  /** Unique-shuffle milestones already celebrated. */
  milestonesSeen?: MilestonesSeen;
  /** stats.totalShuffles when this run began. */
  runShufflesFrom?: number;
  /** Persistent best combo (we track lifetime best). */
  combo?: { bestChain: number; bestHold?: number };
  /** Today's daily-hands progress + the seeded objectives. */
  daily?: DailyProgress;
  /** This week's missions (same shape, keyed by week). */
  weekly?: DailyProgress;
  /** How fast this casino deals lately (sizes the missions). */
  dealPace?: number;
  /** Today's Push. Optional — opened on load for a floor that earned it. */
  push?: unknown;
  /** Today's WANTED board. (Before Dec 2026: a list of hands.) */
  wanted?: unknown;
  /** Counts of each moment ever triggered (lifetime). */
  momentCounts?: Record<string, number>;
  /** Player profile for leaderboard attribution + portability. */
  profile?: PlayerProfile;
  /** Run-start timestamp — used for speed-to-1M leaderboard. */
  runStartedAt?: number;
  /** Once true, speed-to-1M is locked in. */
  speedrunSubmitted?: boolean;
  /** Latest Four of a Kind-or-better hands (newest first). */
  rareHands?: RareHandEntry[];
  /** Coin flip tab — optional in older saves. */
  casino?: CasinoStats;
  /** Discovered poker-hand signatures (the "Hands" collection).
   *  v3 used a different shape (kept here as `unknown` so old saves don't
   *  blow up on a type mismatch). v4 uses HandCollectionSnapshot. */
  handCollection?: HandCollectionSnapshot | unknown;
  /** Consumable inventory + active buff timers. Optional — backfilled on load. */
  consumables?: ConsumablesState;
  /** Chip-shop currency + meta-purchases. Optional — backfilled on load. */
  chipShop?: ChipShopState;
  lastSaveAt: number;
}

export type GameEvents = {
  change: void;
  /** Per-line shuffle event. Carries the per-hand breakdown used by animations. */
  shuffle: {
    /** Table the line belongs to (lines are numbered per table). */
    tableId: number;
    lineId: number;
    score: number;
    highlighted: Record<number, HighlightedCard>;
    hands: ScoredHand[];
  };
  /** Emitted once after a multi-line shuffle completes. */
  shuffleBatch: {
    totalGained: number;
    lineCount: number;
    /** True when the player pressed shuffle (or otherwise used manual combo path). */
    manual: boolean;
    /** The hand type that paid the most in total, all tables together. */
    topHand: HandType | null;
  };
  /** `tableId`: the table it was bought for, if it belongs to one. */
  purchase: { kind: string; cost: number; tableId?: number };
  toast: { message: string; variant?: 'info' | 'success' | 'warn' | 'error' };
  /** A talent just did something worth telling (news.ts shows it). */
  talent: { id: string; text: string; sub: string; tableId?: number };
  achievement: { id: string; tier: number };
  cashout: { angelsGained: number };
  /** Hand-Upgrade row tier-up event. */
  handUpgradeTier: {
    rowId: string;
    newTier: number;
    newValueMult: number;
    newTarget: number;
  };
  /** Rare moment triggered. */
  moment: { id: string; lineId: number };
  /** Daily objective completed. */
  dailyComplete: { id: string; reward: number; kind?: 'daily' | 'weekly' };
  /** A hand on today's WANTED board was found; `reward` came with the last one. */
  wanted: { type: HandType; index: number; left: number; reward: number };
  /** Today's Push: one of its missions was done, or the last one, which pays. */
  push: { phase: 'mission'; id: PushId } | { phase: 'done' } | { phase: 'new' };
  tipsCollected: { tableId: number; amount: number };
  /** Rush Hour started or ended, or its popularity meter passed a warm-up mark. */
  rushHour: { phase: 'start' | 'end' | 'warm' };
  /** The Floor Manager called a hot table, or the player sat down at it. */
  hotTable: { phase: 'call' | 'claim'; tableId: number };
  /** A Challenge (trials.ts) started, was beaten, or ran out / was abandoned (`quit`). */
  trial: { phase: 'start' | 'complete' | 'fail'; id: TrialId; quit?: boolean };
  /** A run bounty's tier was reached and paid. */
  bounty: { id: BountyId; tier: number };
  /** A House Rule was picked for the next run (or un-picked), began, was dropped, or was beaten by cashing out. */
  houseRule: { phase: 'pick' | 'start' | 'drop' | 'beaten'; id: RuleId };
  /** Bonus Runs: opened, one began or was over (goal met, out of time or given
   *  up), or the player is back in the real casino. */
  bonusRun: { phase: 'open' | 'start' | 'over' | 'home' };
  /** Manual combo updated — emitted whenever count changes. */
  comboChange: { count: number; multiplier: number };
  /** A new hand variant was added to the collection. */
  handDiscovered: { type: HandType; index: number };
  /** Pit Boss challenge started / completed / failed (`quit`: the player gave up). */
  challenge: { phase: 'start' | 'complete' | 'fail'; defId: ChallengeId; tableId: number; quit?: boolean };
  /** A casino visitor arrived, changed phase, or left ('gone'). */
  visitor: { kind: VisitorKind; phase: VisitorPhase | 'gone' };
  /** A visitor's game paid out (`paid` can be less than the stake). Sent
   *  before the change event that shows the cash. */
  wagerPaid: { stake: number; paid: number };
  /** The Shuffler's bonus or the Fortune Teller's card ran out. */
  offerDone: OfferResult;
};

/** Save format version. v3 adds: shuffle archive, combo, daily, moments,
 *  profile, runStartedAt for the unique-shuffle pillar + leaderboard. */
export const SAVE_VERSION = 4;

export class GameState {
  readonly events = new EventBus<GameEvents>();
  readonly handDetector = new HandDetector();

  cash: number = ECONOMY.debugStartingMoney > 0 ? ECONOMY.debugStartingMoney : 0;

  /** Casino-floor tables. Always at least one (Table 1). */
  tables: TableState[] = [makeTable(1, 0)];
  /** The selected table — New Deck / Upgrade / the card view act on it. */
  activeTableId = 1;
  /** UI only (not persisted): which table's card view is open.
   *  null = showing the casino floor. */
  floorOpenTableId: number | null = null;
  /** UI only: set while the guided tour is driving the Game tab. */
  floorTour = false;
  /** UI only (not persisted): the Casino Manager, on the floor to show a new
   *  owner round (openingTour.ts). `at` is performance.now() of the phase. */
  tourHost: { phase: 'arriving' | 'leaving'; at: number } | null = null;
  /** UI only (not persisted): the NPC currently on the floor, if any. */
  visitor: Visitor | null = null;
  /** Hired managers. Run-scoped like tables: reset on prestige. */
  staff: StaffState = { floor: false, pit: false, casino: false };
  /** Pit Boss challenges, unopened reward boxes and Lucky Charms (kept for good). */
  pit: PitState = emptyPit();
  /** The Manage tab has been opened since platinum unlocked (second NEW badge). */
  platinumSeen = false;
  /** Tip jars emptied, ever (Tip Collector). */
  tipJarsCollected = 0;
  /** Cash made while away, and what achievements don't count yet (awayHold.ts). */
  away: AwayHold = emptyAway();
  /** No achievement is claimed right now: a trip away is being worked out. Not saved. */
  achievementsWait = false;
  /** 10-second manual shuffle sprees at a hot table, ever (Hot Hands). */
  hotSprees = 0;
  /** Rush Hour: popularity meter, the current rush, shop levels. */
  rush: RushState = emptyRush();
  /** What visitors have sold the player that's still running (offers.ts). */
  offers: OffersState = emptyOffers();
  /** Challenges: the one running and the tiers beaten (permanent). */
  trials: TrialsState = emptyTrials();
  /** Run bounties: what this run has been paid for, and where it began. */
  bounties: BountiesState = freshBounties();
  /** House Rules: the one this run is under, the next one, and those beaten. */
  house: HouseState = emptyHouse();
  /** Bonus Runs: opened or not, the cards on offer, and what they have won. */
  bonus: BonusState = emptyBonus();
  /** Set while this IS the bonus casino: its terms and progress (bonusRun.ts). */
  bonusRun: BonusRun | null = null;
  /** Not saved from here: the real casino, while this is the bonus one. */
  home: GameState | null = null;
  /** A bonus casino read from the save, until bonusSession.ts opens it again. */
  parkedBonus: StateSnapshot | null = null;
  /** On/off switches for the Automation Desk upgrades the player owns. */
  autoDesk: AutoDesk = { tips: true, decks: true, pit: true, tables: true, shop: true, upgrades: true };
  /** Who sits in the king's seat (talentFx.ts). */
  kings: KingState = emptyKings();
  /** Lucky Charms ever collected, as "rarity:target" (Charm Album). */
  charmAlbum = new Set<string>();
  /** Deals made with each kind of visitor, ever (Familiar Faces). */
  visitorDeals: Record<string, number> = {};
  /** Ripples: every table pays double until then. */
  ripplesUntil = 0;
  /** Transient: when Royal Treatment last paid. */
  royalAt = 0;
  /** Times the whole Hands collection was found (laps.ts). Kept for good. */
  collectionLaps = 0;
  /** The table picked to come along at the next cash-out (Moving Day); null = the strongest. */
  keepTableId: number | null = null;
  /** Finds from unfinished books that a cash-out cleared, so counts of hands
   *  found (missions) never go backwards. */
  handsBanked = 0;
  /** Times every hand has been found this run. The first opens the cash-out. */
  runRounds = 0;
  /** Platinum this run has earned besides its rounds. */
  runBonusChips = 0;
  /** Tables this run needs before it can be cashed out. A run that could
   *  already be cashed out when this rule came in (Dec 2026) needs just 1. */
  cashOutFloor = CASH_OUT_TABLES;
  /** Pay tables, opened by the first Casino Manager. Kept for good. */
  payTablesOpen = false;
  /** Managers hired in any run: what they bring is no longer a secret, and
   *  only they can sign on again by themselves (signStaffOn). */
  staffMet: StaffState = { floor: false, pit: false, casino: false };
  /** Hands mastered with lap rewards: +10% each on every table, for good. */
  handMastery: HandMastery = {};
  /** The collection was just finished and its party hasn't been shown yet
   *  (it may have happened while the player was away). */
  collectionPartyDue = false;
  /** Per-table pay tables (hand → steps of 10%; -1 = cut). Kept through
   *  cash-outs: table ids are reused each run, so a pay table lands on the
   *  same table when it's bought again. */
  payTables: PayTables = {};
  /** The player has opened the Manage tab since it unlocked (clears its NEW badge). */
  manageSeen = false;
  /** Daily and Control Room: opened since they unlocked (clears their NEW badge). */
  tabsSeen: ViewId[] = [];
  /** Shop items ever looked at, and those opened but not looked at yet;
   *  trophy tiers when last looked at (whatsNew.ts). Null until first checked. */
  shopSeen: string[] | null = null;
  shopNew: string[] = [];
  trophySeen: Record<string, number> | null = null;
  /** The Daily tab: opens with the first thing in it, for good. */
  get dailyUnlocked(): boolean {
    return this.missionsUnlocked || this.push.open || this.wanted !== null;
  }
  /** The Control Room tab ('automation' in code and saves): opens with Auto-Shuffle, and stays open through
   *  cash-outs (nobody gets to one without it, and talents run from the start). */
  get automationUnlocked(): boolean {
    return this.shop.autoShuffleUnlocked || (this.angel.cashOuts ?? 0) > 0 || (this.introsSeen?.includes('auto_shuffle') ?? false);
  }
  /** Missions (daily + weekly) open when the first Floor Manager is hired; kept for good. */
  missionsUnlocked = false;
  /** The Floor Manager has walked in the first example visitor. */
  visitorIntroDone = false;
  /** Floor Manager lessons heard (kept for good): hot tables at 3 tables,
   *  visitors at 4. Each feature runs once its lesson is heard. */
  fmLessons = { hot: false, popularity: false, visitors: false };
  /** Introductions shown so far (intros.ts). Null: a save from before they
   *  existed, settled when the game opens. */
  introsSeen: IntroId[] | null = [];
  /** The Challenges tab: opens with the 8th table (CHALLENGE_TABLES) and stays open. */
  challengesOpen = false;
  /** NEXT STEP steps done in any run (guide.ts): kept through cash-outs. */
  guideDone = new Set<string>();
  /** The reward for doing every step has been paid (once ever). */
  guidePaid = false;
  /** Manage tab: opened by the Pit Boss (Lucky Charms) or the first full collection.
   *  Saves that already earned platinum keep access after a cash-out. */
  get manageUnlocked(): boolean {
    return this.staff.pit || this.platinumUnlocked;
  }
  /** Times this run has to find every hand before it can be cashed out. */
  get roundsNeeded(): number {
    // A run under a House Rule is slower, so one book is enough.
    return this.house.active ? 1 : roundsNeeded(this.angel.cashOuts ?? 0);
  }
  /** How much of the Hands book is filled, 0 to 1. */
  get bookShare(): number {
    if (this.runRounds > 0) return 1;
    const { discovered, total } = collectionTotals(this.handCollection);
    return discovered / total;
  }
  /** Platinum the round under way adds when it's finished. */
  get nextRoundChips(): number {
    return roundChips(this.runRounds + 1, this.angel.cashOuts ?? 0);
  }
  /** Every hand has been found often enough this run. */
  get handsComplete(): boolean {
    return this.runRounds >= this.roundsNeeded;
  }
  /** Tables this run needs open to be cashed out: 6, or all that a House Rule allows. */
  get cashOutTables(): number {
    return Math.min(this.cashOutFloor, this.tableCap);
  }
  /** How many of those are still to open. */
  get tablesShort(): number {
    return Math.max(0, this.cashOutTables - this.tables.length);
  }
  /** Every hand found and enough tables open, so the run can be cashed out. */
  get runComplete(): boolean {
    return this.handsComplete && this.tablesShort === 0;
  }
  /** Platinum a cash-out would bank now: 1 a round finished (see
   *  platinumForRounds), plus any bonus chips and a House Rule's. */
  get platinumPending(): number {
    return this.runComplete ? this.platinumEarned : 0;
  }
  /** The same, also while it still waits for more tables. */
  get platinumEarned(): number {
    return this.handsComplete ? platinumForRounds(this.runRounds, this.angel.cashOuts ?? 0) + this.runBonusChips + ruleChips(this) : 0;
  }

  /** Most tables the floor holds this run: 6, raised by the More Tables talent. */
  get tableCap(): number {
    return Math.min(ruleTableCap(this), tableCapAt(perkLevel(this.angel.levels, 'more_tables')),
      kingNow(this) === 'the_boutique' ? TALENT.boutique.tables : Infinity);
  }
  /** Platinum, cashing out and the Talent Ledger: from the first time every
   *  hand is found, for good. */
  get platinumUnlocked(): boolean {
    return this.handsComplete || (this.angel.cashOuts ?? 0) > 0 || this.angel.angelsLifetime > 0 || this.angel.angelsBanked > 0;
  }
  /** The Game tab always has the casino floor now (it used to stay locked
   *  until Auto-Shuffle). Kept as a getter so callers read one flag. */
  get floorMode(): boolean {
    return true;
  }

  get activeTable(): TableState {
    return this.tables.find((t) => t.id === this.activeTableId) ?? this.tables[0]!;
  }
  /** The selected table's decks. Kept as `lines` so the existing card
   *  view, shop and engine paths work unchanged. */
  get lines(): LineState[] {
    return this.activeTable.lines;
  }
  set lines(v: LineState[]) {
    this.activeTable.lines = v;
  }
  /** Decks across every table. */
  totalLines(): number {
    return this.tables.reduce((n, t) => n + t.lines.length, 0);
  }
  /** Charms across every table (feeds the Casino Owner achievement). */
  totalCharms(): number {
    return this.tables.reduce((n, t) => n + t.charms.length, 0);
  }
  tableById(id: number): TableState | undefined {
    return this.tables.find((t) => t.id === id);
  }

  /**
   * Derived from `achievementTiers['shuffle_master']` (each tier adds +5).
   *
   * Was previously a mutable field set both by `resetRun` and the achievement
   * engine. Making it a getter fixes two latent bugs:
   *   1) `maxLines` wasn't persisted in StateSnapshot, so reloading reset it
   *      to `initialMaxLines` regardless of saved Shuffle Master tier.
   *   2) `resetRun` zeroed it on prestige even though Shuffle Master tiers
   *      survive prestige — players briefly lost their cap until the next
   *      tier-up re-ran `_applyTier`.
   *
   * Derived = single source of truth = neither bug can recur.
   */
  get maxLines(): number {
    const tier = this.achievementTiers['shuffle_master'] ?? 0;
    return Math.min(ruleDeckCap(this) - 1, ECONOMY.initialMaxLines + tier * 5);
  }

  /** `stats.totalShuffles` (all-time) when this run began. */
  runShufflesFrom = 0;
  /** Decks shuffled since the last cash-out. */
  get runShuffles(): number {
    return Math.max(0, this.stats.totalShuffles - this.runShufflesFrom);
  }

  stats: Stats = {
    totalShuffles: 0,
    totalLinesBought: 0,
    lifetimeMoney: 0,
    runMoney: 0,
    totalPairs: 0,
    twoPairsFound: 0,
    straightsFound: 0,
    flushesBySuit: { Spades: 0, Hearts: 0, Diamonds: 0, Clubs: 0 },
    royalFlushesFound: 0,
    straightFlushesFound: 0,
    fourOfAKindsFound: 0,
    fullHousesFound: 0,
    threeOfAKindsFound: 0,
  };

  shop: ShopState = {
    handsPerLineTier: 0,
    turboTiersBought: 0,
    autoShuffleUnlocked: false,
    autoShuffleEnabled: false,
    autoShuffleSpeedTier: 0,
    nightSafeTier: 0,
    valetTier: 0,
    tipJarTier: 0,
    flushUpgradeBought: false,
    straightUpgradeBought: false,
    comboUnlocked: false,
  };

  angel: AngelState = {
    angelsBanked: 0,
    angelsLifetime: 0,
    levels: {},
    talentsPaid: 0,
  };

  achievementTiers: Record<string, number> = {};

  flushMaster: FlushMasterState = {
    Spades:   { completed: false },
    Hearts:   { completed: false },
    Diamonds: { completed: false },
    Clubs:    { completed: false },
  };

  /** Hand Upgrades — per-row { progress, target, valueMult, tier }. */
  handUpgrades: Record<string, HandUpgradeRowState> = {};

  /** Currently pinned achievement id (HUD card), or null. */
  pinnedAchievementId: string | null = 'shuffle_master';

  /** Currently selected sub-tab in the Game-tab rail (Shop ↔ Hand Upgrades). */
  gameRailTab: RailTab = 'shop';

  /** Active sub-tab on the Shop panel (Cash shop vs Chip shop). */
  shopSubTab: ShopSubTab = 'cash';

  /** ===== Unique-shuffle / archive pillar ===== */
  shuffleArchive: ShuffleArchive = emptyArchive();
  milestonesSeen: MilestonesSeen = { own: 0, pool: 0 };
  /** In-memory dedupe set, persisted as compact array. Not on this class
   *  directly because we want to (de)serialize separately. */
  hashLRU: HashLRU = new HashLRU();
  /** Last RF timestamp — used for the "Royale With Cheese" moment. */
  lastRoyalFlushAt = 0;

  /** ===== Manual combo state ===== */
  combo: ComboState = emptyCombo();

  /** ===== Daily Hands ===== */
  daily: DailyProgress = emptyDaily();
  /** This week's missions. */
  weekly: DailyProgress = freshMissions('weekly', null);
  /** Decks a minute this casino has been dealing over the last hours of play. */
  dealPace = 0;
  /** Today's 52 hands to find (wanted.ts). Null until it opens; lasts through cash-outs. */
  wanted: WantedBoard | null = null;
  /** Today's Push for 52! (dailyPush.ts). Lasts through cash-outs. */
  push: PushState = emptyPush();
  /** Per-moment lifetime trigger counts. */
  momentCounts: Record<string, number> = {};

  /** ===== Hands collection ===== */
  handCollection: HandCollection = emptyCollection();

  /** ===== Player profile + run timing ===== */
  profile: PlayerProfile = newProfile();
  /** Wall-clock ms when the current run began. Re-stamped on resetRun. */
  runStartedAt = Date.now();
  /** Whether the player has crossed $1M this run already (one-shot). */
  speedrunSubmitted = false;

  /** Coin flip minigame lifetime counters. */
  casino: CasinoStats = emptyCasinoStats();

  /** Consumable charms (Lucky Cut, Re-Cut, Speed Run Token, Wild Pip, Hot Streak Token). */
  consumables: ConsumablesState = emptyConsumables();

  /** Chip-shop state — chips currency, hand boosters, rebirth bonuses, etc.
   *  Survives angel prestige since chips are meta-progression. */
  chipShop: ChipShopState = emptyChipShop();

  royalFlushRewardClaimed = false;
  history: HistoryEntry[] = [];
  /** Latest Four of a Kind-or-better hands, newest first (kept across cash-outs). */
  rareHands: RareHandEntry[] = [];
  /** Floor Manager's current "TABLE N IS HOT!" call (UI-only, never saved). */
  hotCall: { tableId: number; at: number; until: number } | null = null;
  currentView: ViewId = 'game';
  /** Wall time of the last *successful* SaveSystem.save() (persisted). */
  lastSaveAt = 0;
  /** Wall time of the last save *attempt* — success or failure (not
   *  persisted; reset to 0 on reload). When `lastSaveError` is non-null
   *  and `lastSaveAttemptAt > lastSaveAt`, the most recent attempt failed
   *  and the UI surfaces that state to the player. */
  lastSaveAttemptAt = 0;
  /** Short, human-friendly reason for the last save failure (e.g.
   *  "Storage full"). Cleared on successful save. */
  lastSaveError: string | null = null;
  autoShuffleAccumulatorMs = 0;

  constructor() {
    // Table 1 is created by the field initializer.
  }

  markChanged(): void {
    this.events.emit('change', undefined);
  }

  addLine(): LineState {
    const id = this.lines.length;
    const deck = new Deck();
    deck.shuffle();
    const line: LineState = { id, deck, highlighted: {}, lastScore: 0 };
    this.lines.push(line);
    return line;
  }

  /** Put `n` freshly shuffled decks on a table. */
  addDecks(t: TableState, n: number): void {
    for (let i = 0; i < n; i++) {
      const deck = new Deck();
      deck.shuffle();
      t.lines.push({ id: t.lines.length, deck, highlighted: {}, lastScore: 0 });
    }
  }

  /** Extra decks a new table opens with (Head Start), within the deck cap. */
  startingDecks(): number {
    return Math.max(0, Math.min(Math.max(bonusStartDecks(this), HEAD_START_DECKS[perkLevel(this.angel.levels, 'head_start')] ?? 0), this.maxLines));
  }
  /** The hand Payout Plan starts a table's payout upgrade on. */
  planHand(tableId: number): TableDoubler {
    return autoDoubler(tableId);
  }
  /** Put a new table's Head Start decks on it. */
  fillStartingDecks(t: TableState): void {
    this.addDecks(t, 1 + this.startingDecks() - t.lines.length);
  }

  resetRun(): void {
    const lv = (id: string): number => perkLevel(this.angel.levels, id);
    const moving = movingTable(this);
    // The run's House Rule is beaten, and the one picked for this run begins.
    turnRules(this);
    swapKings(this);
    this.ripplesUntil = 0;
    // Tables + charms are run-bound (like Casinos were): back to one table,
    // plus any Table Deeds, each opening with its Head Start decks.
    this.tables = Array.from({ length: Math.min(this.tableCap, 1 + Math.min(4, lv('table_deeds'))) }, (_, i) => makeTable(i + 1, i));
    for (const t of this.tables) t.multiHand = Math.max(startMultiHand(this), bonusStartHands(this));
    // Moving Day: one table comes along and opens the run as Table 1.
    if (moving) this.tables[0] = moveTable(this, moving);
    this.keepTableId = null;
    for (const t of this.tables) { fitTable(this, t); this.fillStartingDecks(t); planPayout(this, t); }
    this.staff = { floor: false, pit: false, casino: false };
    // Every run fills its own book: finding them all is what ends a run.
    this.handsBanked += collectionTotals(this.handCollection).discovered;
    this.handCollection = emptyCollection();
    this.runRounds = 0;
    this.runBonusChips = 0;
    this.cashOutFloor = CASH_OUT_TABLES;
    // Lucky Charms are kept, but come off the tables that are gone.
    for (const c of this.pit.charms) c.tableId = moving && c.tableId === moving.id ? 1 : null;
    this.pit.active = null;
    this.pit.offer = null;
    // The jackpot is run money: it starts again from zero, or from a share
    // of last run's biggest jackpot with Jackpot Seed.
    this.pit.jackpot = Math.floor((this.angel.lastJackpotPeak ?? 0) * JACKPOT_SEED_PER_LEVEL * lv('jackpot_seed'));
    this.pit.runPeak = this.pit.jackpot;
    this.activeTableId = 1;
    this.floorOpenTableId = null;
    this.cash = SEED_MONEY[Math.min(SEED_MONEY.length - 1, lv('seed_money'))] ?? 0;
    this.stats.runMoney = 0;
    this.runShufflesFrom = this.stats.totalShuffles;
    this.stats.totalLinesBought = 0;
    forgetRunHolds(this);
    // Achievements + unique-shuffle archive persist.
    // maxLines is derived from achievementTiers['shuffle_master'] — survives
    // prestige automatically because the achievement does.

    this.shop = {
      // Multi-Hand tiers are bought each run; Line Collector's bonus hands
      // are separate (handsPerLineLimit) and survive cashing out.
      handsPerLineTier: 0,
      turboTiersBought: 0,
      // Head Start keeps Auto-Shuffle (and switches it straight back on).
      autoShuffleUnlocked: lv('head_start') >= 1,
      autoShuffleEnabled: lv('head_start') >= 1,
      autoShuffleSpeedTier: 0,
      nightSafeTier: lv('night_shift') ? this.shop.nightSafeTier : 0,
      valetTier: 0,
      tipJarTier: 0,
      flushUpgradeBought: false,
      straightUpgradeBought: false,
      // The Shuffle Chain is a permanent unlock: it survives cashing out.
      comboUnlocked: this.shop.comboUnlocked,
    };

    // Rush Hour's shop upgrades are cash-bought, so they reset too. The
    // popularity meter (and a rush already under way) carry on.
    this.rush.levels = { boost: 0, length: 0, buzz: 0 };
    // Challenges are permanent, but one in progress ends with the run.
    this.trials.active = null;
    this.bounties = freshBounties(this.stats.royalFlushesFound, this.pit.completed);
    this.offers = emptyOffers();

    // Consumables are cash-purchased — they reset alongside the rest of the
    // shop. Lifetime `bought` counters reset too so prices return to baseline.
    this.consumables = emptyConsumables();

    // Hand Upgrades lose most of their tiers (Card Memory keeps more).
    fadeRows(this.handUpgrades, handKeep(this.angel.levels));
    // pinnedAchievementId persists.
    // Shuffle archive persists — it's a meta record of all play.
    // Profile persists.
    // Daily Hands progress persists (rolls over at midnight).
    // Reset run-timing for the speed-to-$1M leaderboard.
    this.runStartedAt = Date.now();
    this.speedrunSubmitted = false;
  }

  /** Roll the daily set and the WANTED board at midnight and the weekly set on Monday.
   *  Call on tick / load. Missions run from the start of the game.
   *  Returns true if any of them rolled over. */
  ensureDailyFresh(): boolean {
    let rolled = false;
    if (dailyExpired(this.daily)) { this.daily = freshMissions('daily', this); rolled = true; }
    if (weeklyExpired(this.weekly)) { this.weekly = freshMissions('weekly', this); rolled = true; }
    const pushed = freshPush(this);
    return freshWanted(this) || pushed || rolled;
  }

  /** Hands each deck on a table scores: 1 + that table's Multi-Hand tiers
   *  + Line Collector bonus hands (tiers 2–4 give +1 each; tier 1 only
   *  unlocks Multi-Hand). Defaults to the selected table. */
  handsPerLineLimit(tableId: number = this.activeTableId): number {
    const t = this.tableById(tableId) ?? this.activeTable;
    return 1 + t.multiHand + this.lineCollectorBonusHands();
  }
  lineCollectorBonusHands(): number {
    if (ruleBlocksMultiHand(this)) return 0;
    return Math.max(0, Math.min(3, (this.achievementTiers['line_collector'] ?? 0) - 1));
  }

  /** Saves from before per-table upgrades (Dec 2026) had one global
   *  Multi-Hand tier and global Flush/Straight ×2. Every table they already
   *  own gets the same tier and a ×2 (Flush if they had it, else Straight),
   *  so nobody loses income; if they owned both, the Straight ×2 is
   *  refunded. Tables bought from now on start without them. Runs once:
   *  the global fields are cleared afterwards. */
  migrateGlobalTableUpgrades(): void {
    const shop = this.shop;
    const tier = shop.handsPerLineTier > 0 ? shop.handsPerLineTier : 0;
    const dbl: TableDoubler | null = shop.flushUpgradeBought ? 'Flush' : shop.straightUpgradeBought ? 'Straight' : null;
    if (!tier && !dbl) return;
    for (const t of this.tables) {
      t.multiHand = Math.max(t.multiHand, tier);
      if (dbl && !t.doubler) { t.doubler = dbl; t.doublerLevel = PAYOUT_LEVELS; }
    }
    if (shop.flushUpgradeBought && shop.straightUpgradeBought) this.cash += 140_000 /* the old global Straight ×2 price */;
    shop.handsPerLineTier = 0;
    shop.flushUpgradeBought = false;
    shop.straightUpgradeBought = false;
  }

  /** The whole save: the real casino, with a bonus one inside it if it's open. */
  saveJSON(): StateSnapshot {
    return this.home ? { ...this.home.toJSON(), bonusCasino: this.toJSON(), lastSaveAt: Date.now() } : this.toJSON();
  }

  toJSON(): StateSnapshot {
    return {
      version: SAVE_VERSION,
      tableUpgradeTalent: true,
      handUpgradeTalent: true,
      cash: this.cash,
      // Decks live under `tables` now; `lines` stays in the shape for
      // older builds (they'll start with a fresh deck).
      lines: [],
      stats: this.stats,
      shop: this.shop,
      angel: this.angel,
      achievements: Object.fromEntries(
        Object.entries(this.achievementTiers).map(([k, v]) => [k, { tier: v }]),
      ),
      flushMaster: this.flushMaster,
      handUpgrades: this.handUpgrades,
      pinnedAchievementId: this.pinnedAchievementId,
      staff: { ...this.staff },
      manageSeen: this.manageSeen,
      tabsSeen: this.tabsSeen,
      shopSeen: this.shopSeen,
      shopNew: this.shopNew,
      trophySeen: this.trophySeen,
      platinumSeen: this.platinumSeen,
      pit: this.pit,
      tipJarsCollected: this.tipJarsCollected,
      away: { cash: this.away.cash, held: { ...this.away.held } },
      hotSprees: this.hotSprees,
      rush: this.rush,
      offers: this.offers,
      trials: this.trials,
      bounties: this.bounties,
      house: this.house,
      bonus: this.bonus,
      ...(this.bonusRun ? { bonusRun: this.bonusRun } : {}),
      ...(this.parkedBonus ? { bonusCasino: this.parkedBonus } : {}),
      autoDesk: { ...this.autoDesk },
      kings: { ...this.kings },
      charmAlbum: (noteCharms(this), [...this.charmAlbum]),
      visitorDeals: this.visitorDeals,
      ...(this.ripplesUntil > Date.now() ? { ripplesUntil: this.ripplesUntil } : {}),
      payTables: this.payTables,
      collectionLaps: this.collectionLaps,
      handsBanked: this.handsBanked,
      runRounds: this.runRounds,
      runBonusChips: this.runBonusChips,
      cashOutFloor: this.cashOutFloor,
      payTablesOpen: this.payTablesOpen,
      staffMet: { ...this.staffMet },
      handMastery: this.handMastery,
      collectionPartyDue: this.collectionPartyDue,
      missionsUnlocked: this.missionsUnlocked,
      visitorIntroDone: this.visitorIntroDone,
      fmLessons: { ...this.fmLessons },
      ...(this.introsSeen ? { introsSeen: this.introsSeen } : {}),
      gameRailTab: this.gameRailTab,
      shopSubTab: this.shopSubTab,
      shuffleArchive: this.shuffleArchive,
      milestonesSeen: { ...this.milestonesSeen },
      runShufflesFrom: this.runShufflesFrom,
      combo: { bestChain: this.combo.bestChain, bestHold: this.combo.bestHold },
      daily: this.daily,
      weekly: this.weekly,
      dealPace: this.dealPace,
      wanted: this.wanted,
      push: this.push,
      challengesOpen: this.challengesOpen,
      guideDone: [...this.guideDone],
      guidePaid: this.guidePaid,
      momentCounts: this.momentCounts,
      profile: this.profile,
      runStartedAt: this.runStartedAt,
      speedrunSubmitted: this.speedrunSubmitted,
      rareHands: this.rareHands.slice(0, RARE_HANDS_KEEP),
      handCollection: serializeCollection(this.handCollection),
      casino: { ...this.casino },
      consumables: {
        inventory: { ...this.consumables.inventory },
        bought: { ...this.consumables.bought },
        speedRunUntil: this.consumables.speedRunUntil,
        hotStreakUntil: this.consumables.hotStreakUntil,
      },
      chipShop: {
        chips: this.chipShop.chips,
        chipsLifetime: this.chipShop.chipsLifetime,
        handBoosters: { ...this.chipShop.handBoosters },
        comboInsurance: this.chipShop.comboInsurance,
        archiveCapBonus: this.chipShop.archiveCapBonus,
        premiumThemeUnlocked: this.chipShop.premiumThemeUnlocked,
      },
      tables: this.tables.map((t) => ({
        id: t.id,
        slot: t.slot,
        // 52-char encoded order — ~15× smaller than card objects, which
        // keeps a full floor (12 tables × 52 decks) well inside storage.
        lines: t.lines.map((l) => ({ d: encodeDeck(l.deck.cards), lastScore: l.lastScore })),
        charms: [...t.charms],
        bestShuffleGain: t.bestShuffleGain,
        earned: t.earned,
        tips: Math.floor(t.tips),
        tipMs: Math.floor(t.tipMs),
        multiHand: t.multiHand,
        doubler: t.doubler,
        doublerLevel: t.doublerLevel,
        luckySlots: t.luckySlots,
        ...(t.kept ? { kept: true } : {}),
        ...(t.autoOff ? { autoOff: true } : {}),
        ...(t.deckSpend ? { deckSpend: t.deckSpend } : {}),
        ...((t.ribbonUntil ?? 0) > Date.now() ? { ribbonUntil: t.ribbonUntil } : {}),
      })),
      keepTableId: this.keepTableId,
      activeTableId: this.activeTableId,
      lastSaveAt: Date.now(),
    };
  }

  loadFromJSON(snap: StateSnapshot): void {
    if (snap.version !== SAVE_VERSION) {
      // Future migration hook — for beta we just discard mismatched saves.
      return;
    }
    this.cash = snap.cash;
    this.stats = snap.stats;
    if (typeof this.stats.twoPairsFound !== 'number') {
      // Pairs and threes used to count only when they scored, and two pairs
      // not at all. Work out what that many decks hold on average.
      const found = (type: HandType): number =>
        Math.round((this.stats.totalShuffles * WINDOWS_PER_DECK * HAND_TOTALS[type]) / ALL_HANDS);
      this.stats.totalPairs = found('One Pair');
      this.stats.twoPairsFound = found('Two Pair');
      this.stats.threeOfAKindsFound = found('Three of a Kind');
    }
    this.shop = {
      ...snap.shop,
      comboUnlocked: snap.shop.comboUnlocked === true,
      nightSafeTier: Math.max(0, Math.min(ECONOMY.nightSafeMaxTier, Math.floor(Number(snap.shop.nightSafeTier) || 0))),
      valetTier: Math.max(0, Math.min(VALET.max, Math.floor(Number(snap.shop.valetTier) || 0))),
      tipJarTier: Math.max(0, Math.min(TIP_JAR.max, Math.floor(Number(snap.shop.tipJarTier) || 0))),
    };
    this.angel = snap.angel;
    // Cash-outs weren't counted before the head-start upgrades: anyone who
    // already banked platinum has done at least one.
    if (typeof this.angel.cashOuts !== 'number') this.angel.cashOuts = this.angel.angelsLifetime > 0 ? 1 : 0;
    this.flushMaster = snap.flushMaster;
    this.achievementTiers = Object.fromEntries(
      Object.entries(snap.achievements).map(([k, v]) => [k, v.tier]),
    );
    this.handUpgrades = snap.handUpgrades ?? {};
    repairRows(this.handUpgrades);
    this.pinnedAchievementId = snap.pinnedAchievementId ?? null;
    this.gameRailTab = snap.gameRailTab ?? 'shop';
    this.staff = { floor: snap.staff?.floor === true, pit: snap.staff?.pit === true, casino: snap.staff?.casino === true };
    this.manageSeen = snap.manageSeen === true;
    this.tabsSeen = (['daily', 'automation', 'bonus'] as const).filter((id) => Array.isArray(snap.tabsSeen) && snap.tabsSeen.includes(id));
    const ids = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null);
    this.shopSeen = ids(snap.shopSeen);
    this.shopNew = ids(snap.shopNew) ?? [];
    this.trophySeen = snap.trophySeen && typeof snap.trophySeen === 'object' ? { ...snap.trophySeen } : null;
    // Old saves: Manage was the Casino Manager's tab, so "seen" covered platinum.
    this.platinumSeen = snap.platinumSeen === true || (snap.platinumSeen === undefined && this.manageSeen);
    this.pit = loadPit(snap.pit);
    this.tipJarsCollected = Math.max(0, Math.floor(Number(snap.tipJarsCollected) || 0));
    this.away = loadAway(snap.away);
    this.hotSprees = Math.max(0, Math.floor(Number(snap.hotSprees) || 0));
    this.rush = loadRush(snap.rush);
    this.offers = loadOffers(snap.offers);
    this.trials = loadTrials(snap.trials);
    this.house = loadHouse(snap.house);
    this.bonus = loadBonus(snap.bonus);
    this.bonusRun = loadBonusRun(snap.bonusRun);
    this.parkedBonus = snap.bonusCasino ?? null;
    this.bounties = loadBounties(snap.bounties, this.stats.royalFlushesFound, this.pit.completed);
    const ad = snap.autoDesk ?? {};
    this.autoDesk = { tips: ad.tips !== false, decks: ad.decks !== false, pit: ad.pit !== false, tables: ad.tables !== false, shop: ad.shop !== false, upgrades: ad.upgrades !== false };
    this.kings = loadKings(snap.kings);
    this.charmAlbum = new Set(ids(snap.charmAlbum) ?? []);
    this.visitorDeals = Object.fromEntries(Object.entries(snap.visitorDeals ?? {}).map(([k, n]) => [k, Math.max(0, Math.floor(Number(n) || 0))]));
    this.ripplesUntil = Math.max(0, Number(snap.ripplesUntil) || 0);
    this.payTables = loadPayTables(snap.payTables);
    this.missionsUnlocked = snap.missionsUnlocked === true || snap.staff?.floor === true;
    this.visitorIntroDone = snap.visitorIntroDone === true;
    this.fmLessons = {
      hot: snap.fmLessons?.hot === true,
      // Until Dec 2026 popularity came with the Floor Manager, before the visitors.
      popularity: snap.fmLessons?.popularity ?? snap.fmLessons?.visitors === true,
      visitors: snap.fmLessons?.visitors === true,
    };
    this.introsSeen = loadIntrosSeen(snap.introsSeen);
    this.shopSubTab = snap.shopSubTab ?? 'cash';

    if (snap.shuffleArchive) {
      this.shuffleArchive = snap.shuffleArchive;
    }
    this.milestonesSeen = loadMilestonesSeen(snap.milestonesSeen, this.shuffleArchive.uniqueCount);
    // Shuffles weren't counted per run before: a save that has cashed out
    // starts its count now; one that hasn't is still on its first run.
    this.runShufflesFrom = typeof snap.runShufflesFrom === 'number'
      ? snap.runShufflesFrom
      : this.angel.cashOuts > 0 ? this.stats.totalShuffles : 0;
    if (snap.combo) {
      this.combo = { ...emptyCombo(), bestChain: snap.combo.bestChain ?? 0, bestHold: snap.combo.bestHold ?? 0 };
    }
    if (snap.daily) this.daily = snap.daily;
    if (snap.weekly && typeof snap.weekly.dateKey === 'string' && Array.isArray(snap.weekly.objectives)) this.weekly = snap.weekly;
    if (snap.momentCounts) this.momentCounts = snap.momentCounts;
    if (snap.profile) this.profile = snap.profile;
    if (typeof snap.runStartedAt === 'number') this.runStartedAt = snap.runStartedAt;
    if (typeof snap.speedrunSubmitted === 'boolean') this.speedrunSubmitted = snap.speedrunSubmitted;
    if (Array.isArray(snap.rareHands)) {
      this.rareHands = snap.rareHands.filter((r): r is RareHandEntry =>
        !!r && typeof r.ts === 'number' && RARE_HANDS.includes(r.handType)
        && typeof r.score === 'number' && Number.isFinite(r.score)
        && typeof r.tableId === 'number' && typeof r.lineId === 'number'
        && Array.isArray(r.cards) && r.cards.every((c) => typeof c === 'string'),
      ).slice(0, RARE_HANDS_KEEP);
    }
    this.casino = snap.casino
      ? {
          wins: snap.casino.wins ?? 0,
          losses: snap.casino.losses ?? 0,
          wagered: snap.casino.wagered ?? 0,
        }
      : emptyCasinoStats();
    this.consumables = loadConsumables(snap.consumables);
    this.chipShop = loadChipShop(snap.chipShop);
    // Shrinks saves that filled up before the archive had a hard cap.
    repairArchive(this.shuffleArchive, this.chipShop.archiveCapBonus, keepsRoyals(this));
    // Migration: an old save with the cash Flush ×2 / Straight ×2 owned
    // should NOT auto-grant the chip booster — those are intentionally
    // separate, stackable upgrades.
    // Hand collection — accept the new array-keyed shape; ignore the
    // legacy {discovered, firstSeen} v3 shape (silent reset, beta-only).
    if (snap.handCollection && typeof snap.handCollection === 'object') {
      const candidate = snap.handCollection as Record<string, unknown>;
      // Current shape: per-type strings (encoded sets) or number[] (older).
      // This used to accept arrays only, so every save written in the string
      // form loaded as an empty collection: the Hands tab reset on reload.
      const isNewShape = Object.values(candidate).some((v) => Array.isArray(v) || typeof v === 'string');
      if (isNewShape) {
        this.handCollection = loadCollection(candidate as HandCollectionSnapshot);
      } else {
        this.handCollection = emptyCollection();
      }
    }
    this.collectionLaps = Math.max(0, Math.floor(Number(snap.collectionLaps) || 0));
    this.handMastery = loadMastery(snap.handMastery);
    this.collectionPartyDue = snap.collectionPartyDue === true;
    // Finished before laps existed (Dec 2026): that was the first one, and
    // its party has been. The book starts again for Lap 2.
    if (collectionComplete(this.handCollection)) {
      this.collectionLaps += 1;
      this.handCollection = emptyCollection();
    }
    this.handsBanked = Math.max(0, Math.floor(Number(snap.handsBanked) || 0));
    // Until Dec 2026 the Casino Manager opened cashing out and the first full
    // collection opened pay tables. Older saves keep whatever they had.
    const cashedOut = (this.angel.cashOuts ?? 0) > 0;
    const couldCashOut = snap.runRounds === undefined && this.staff.casino;
    this.runRounds = Math.max(0, Math.floor(Number(snap.runRounds ?? (cashedOut ? 0 : this.collectionLaps)) || 0));
    if (couldCashOut) this.runRounds = Math.max(this.roundsNeeded, this.runRounds);
    this.runBonusChips = Math.max(0, Math.floor(Number(snap.runBonusChips) || 0));
    // Chips that run had already earned by the clock aren't lost.
    if (couldCashOut) this.runBonusChips = Math.max(0, oldRunTimeChips(Date.now() - this.runStartedAt) - platinumForRounds(this.runRounds, this.angel.cashOuts ?? 0));
    this.cashOutFloor = snap.cashOutFloor === 1 || (snap.cashOutFloor === undefined && this.handsComplete) ? 1 : CASH_OUT_TABLES;
    this.payTablesOpen = snap.payTablesOpen ?? (this.staff.casino || cashedOut || this.collectionLaps > 0);
    const met = (role: keyof StaffState, before: boolean): boolean => snap.staffMet ? snap.staffMet[role] === true : before || this.staff[role] || cashedOut;
    this.staffMet = {
      floor: met('floor', this.missionsUnlocked),
      pit: met('pit', this.pit.completed > 0 || this.pit.charms.length > 0 || this.pit.boxes > 0),
      casino: met('casino', false),
    };

    // Missions used to start only with Auto-Shuffle, and a locked save could
    // hold a placeholder set counted from zero (which would complete at
    // once). Start those from today's stats instead; sets that were already
    // running keep their progress.
    if (!this.daily.live) {
      if (!this.shop.autoShuffleUnlocked) this.daily = freshMissions('daily', this);
      else this.daily.live = true;
    }
    if (!this.weekly.live) this.weekly = freshMissions('weekly', this);
    // Roll over to today's / this week's set if needed.
    this.dealPace = Math.max(0, Number(snap.dealPace) || 0);
    this.ensureDailyFresh();

    const toLines = (arr: DeckSnapshot[]): LineState[] => {
      const lines: LineState[] = [];
      for (const l of arr) {
        const cards = typeof l.d === 'string' ? decodeDeck(l.d) : (l.cards as { suit: Suit; rank: any }[] | undefined);
        let deck: Deck;
        if (cards && cards.length === 52) {
          deck = Deck.deserialize(cards);
        } else {
          deck = new Deck();         // damaged entry: replace with a fresh deck
          deck.shuffle();
        }
        lines.push({ id: lines.length, deck, highlighted: {}, lastScore: typeof l.lastScore === 'number' ? l.lastScore : 0 });
      }
      if (lines.length === 0) {
        const d = new Deck();
        d.shuffle();
        lines.push({ id: 0, deck: d, highlighted: {}, lastScore: 0 });
      }
      return lines;
    };

    if (Array.isArray(snap.tables) && snap.tables.length > 0) {
      this.tables = snap.tables.map((t, i) => ({
        ...makeTable(typeof t.id === 'number' ? t.id : i + 1, typeof t.slot === 'number' ? t.slot : i),
        lines: toLines(t.lines ?? []),
        charms: Array.isArray(t.charms) ? t.charms.filter(isTableType) : [],
        bestShuffleGain: typeof t.bestShuffleGain === 'number' ? t.bestShuffleGain : 0,
        earned: typeof t.earned === 'number' && Number.isFinite(t.earned) ? t.earned : 0,
        tips: typeof t.tips === 'number' && Number.isFinite(t.tips) && t.tips > 0 ? t.tips : 0,
        // Saves from before jars filled by time: what's in one is ready to collect.
        tipMs: typeof t.tipMs === 'number' && t.tipMs >= 0 ? t.tipMs : (t.tips ?? 0) > 0 ? TIPS.fillMs : 0,
        multiHand: typeof t.multiHand === 'number' && t.multiHand > 0 ? Math.floor(t.multiHand) : 0,
        doubler: isTableDoubler(t.doubler) ? t.doubler : null,
        doublerLevel: !isTableDoubler(t.doubler) ? 0
          : typeof t.doublerLevel === 'number' ? Math.max(1, Math.min(PAYOUT_LEVELS, Math.floor(t.doublerLevel) || 1)) : PAYOUT_LEVELS,
        luckySlots: typeof t.luckySlots === 'number' && t.luckySlots > 0 ? Math.floor(t.luckySlots) : 0,
        kept: t.kept === true,
        autoOff: t.autoOff === true,
        deckSpend: Math.max(0, Number(t.deckSpend) || 0),
        ribbonUntil: Math.max(0, Number(t.ribbonUntil) || 0),
      }));
    } else {
      // Migration from pre-floor saves: in-progress lines become Table 1,
      // and every Casino becomes a charm on Table 1 (a Casino was "52 decks
      // + a bonus", which is exactly a table upgrade). Casino decks are
      // dropped — the charm carries the bonus forward.
      const t1 = makeTable(1, 0);
      t1.lines = toLines(snap.lines ?? []);
      if (Array.isArray(snap.casinos)) {
        for (const c of snap.casinos) if (c && isTableType(c.bonus)) t1.charms.push(c.bonus);
      }
      this.tables = [t1];
    }
    if (this.tables.length >= BONUS_TABLES && !this.bonusRun) this.bonus.open = true;
    this.activeTableId = typeof snap.activeTableId === 'number' && this.tables.some((t) => t.id === snap.activeTableId)
      ? snap.activeTableId
      : this.tables[0]!.id;
    this.keepTableId = typeof snap.keepTableId === 'number' ? snap.keepTableId : null;
    this.floorOpenTableId = null;
    this.migrateGlobalTableUpgrades();
    // Upgrading tables became a talent in Dec 2026. Anyone who could already
    // do it (or was about to) keeps it, free.
    if (snap.tableUpgradeTalent !== true && (this.angel.cashOuts > 0 || (this.achievementTiers['casino_owner'] ?? 0) > 0
      || this.tables.some((t) => t.charms.length > 0 || t.lines.length >= TABLE_DECK_COUNT))) {
      this.angel.levels['table_upgrades'] = 1;
    }

    // The floor held all 12 tables before More Tables (Dec 2026). Anyone who had
    // cashed out keeps that; a first run keeps the tables it has open.
    if (!snap.staffMet) {
      const level = cashedOut ? ANGEL_UPGRADES.more_tables!.maxLevel : Math.ceil((this.tables.length - TABLE_CAP_BASE) / TABLE_CAP_STEP);
      if (level > perkLevel(this.angel.levels, 'more_tables')) this.angel.levels['more_tables'] = level;
    }

    // Pay Table Contracts kept pay tables through a cash-out. Everyone's are
    // kept now (Dec 2026), so the talent is gone and its 2 chips come back.
    if ((this.angel.levels['pay_keep'] ?? 0) > 0) this.angel.angelsBanked += PAY_KEEP_REFUND;
    delete this.angel.levels['pay_keep'];

    // What the talents really cost wasn't noted before they could be reset.
    // Some were cheaper once, or free, so it's never more than the platinum
    // that has gone out of the bank.
    if (typeof this.angel.talentsPaid !== 'number') {
      this.angel.talentsPaid = Math.max(0, Math.min(talentsWorth(this.angel.levels), this.angel.angelsLifetime - this.angel.angelsBanked));
    }

    // Hand Upgrades became a talent in Dec 2026. Anyone who had them keeps
    // them, free: after the sum above, so a reset can't pay it out.
    if (snap.handUpgradeTalent !== true && (this.angel.cashOuts > 0 || Object.values(this.handUpgrades).some((r) => r.tier > 0))) {
      this.angel.levels['hand_upgrades'] = 1;
    }

    // Missions grew with the casino from Dec 2026: deal an older save new ones.
    if (typeof snap.dealPace !== 'number') {
      this.dealPace = guessPace(this);
      this.daily = freshMissions('daily', this);
      this.weekly = freshMissions('weekly', this);
    }
    this.wanted = loadWanted(snap.wanted);
    // Challenges were open from the start before CHALLENGE_TABLES (Dec 2026).
    // Anyone who had been shown them, or used them, keeps them.
    this.challengesOpen = (this.tables.length >= CHALLENGE_TABLES && !this.bonusRun) || (snap.challengesOpen
      ?? (this.introsSeen?.some((id) => id === 'challenges' || id === 'bounties') === true || this.trials.attempts > 0 || this.wanted !== null
        || !!this.house.active || !!this.house.next || this.house.done.length > 0));

    // Last: its missions depend on the floor. Saves from before it (Jan 2027)
    // that have opened 12 tables get it now.
    this.push = loadPush(snap.push);
    if (this.bonus.open) openPush(this);
    freshPush(this);

    this.guidePaid = snap.guidePaid === true;
    this.guideDone = new Set(Array.isArray(snap.guideDone) ? snap.guideDone.filter((id) => typeof id === 'string') : []);

    this.lastSaveAt = snap.lastSaveAt;
  }
}
/** What the old Pay Table Contracts talent cost. */
const PAY_KEEP_REFUND = 2;
