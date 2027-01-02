import { GameState, LineState, TableState, RARE_HANDS, RARE_HANDS_KEEP, payoutMult } from './state';
import type { DetectOptions } from '../core/HandDetector';
import { HAND_VALUES } from '../core/HandDetector';
import type { Suit, HandType, HighlightedCard, ScoredHand } from '../core/types';
import type { Card } from '../core/Card';
import { Deck } from '../core/Deck';
import { computeAngelEffects } from './angelPrestige';
import { achievementHandMults, achievementPayoutMult, flushMasterBonuses } from './achievementBonuses';
import { getMultiplier as getHandUpgradeMult, recordHits, rowIdFor, getRowDef } from './handUpgrades';
import { addShuffles, hashDeck, ingestRecord, type ShuffleRecord } from './uniqueShuffle';
import { addTips, tipClock, tableBoost, trackHotSpree } from './floorManager';
import { challengeBefore, challengeAfter, feedJackpot } from './challenges';
import { luckyMults } from './luckyCharms';
import { FEATURES } from './features';
import { chainCap, chainMult, chainSpeedOf, settleCombo } from './comboLapse';
import { formatMoney } from '../utils/format';
import { TALENT, conductorMult, has, kingNow, luckyBonus, onTableDealt, tablePace, talentTick, type TalentTick } from './talentFx';
import { tickManualClick, computeMultiplier } from './combo';
import { detectMoments, MOMENTS, type MomentId } from './moments';
import { ingestHands as ingestHandCollection, collectionComplete, decodeHand, indexToCard } from './handCollection';
import { SUIT_SYMBOL } from '../core/types';
import { CHIP_DROPS, chipBoosterMult } from './chipShop';
import { charmMult, tableLevelMult } from './tables';
import { payMults } from './payTables';
import { finishLap, masteryMult } from './laps';
import { setHandMults, chipDrop, keepsRoyals } from './sets';
import { noteRushShuffle, rushMult } from './rushHour';
import { handUpgradesOn } from './visitors';
import { WANTED, WANTED_HANDS, stampWanted, wantedIndices } from './wanted';
import { activeFortune, boostMult, noteShufflePay, payPerMinute } from './offers';
import { pushTime } from './dailyPush';
import { trialHandMods, trialTableClosed, trialBlocksAuto, addTrialScore, baseIntervalMs, trialHand, handTrialWorth } from './trials';
import { ruleHandMods, ruleTableMult } from './houseRules';
import { bonusPayMult, doubleCashOn, noteBonusRoyals, noteBonusShuffle, rollBonusRoyals, touchMult } from './bonusRun';
import { boostShare } from './boosts';
import { FLOOR_SAMPLE_DECKS, FLOOR_SAMPLE_THRESHOLD, awayRounds, bookDraws, countHands, fillBook } from './unseenHands';
import { noteAwayCash } from './bounties';
import { startTrip } from './awayHold';
import type { AwayBuyer, AwayBuys } from './prestigePerks';

const suitGlyph = (s: Suit): string => SUIT_SYMBOL[s];

export { FLOOR_SAMPLE_DECKS, FLOOR_SAMPLE_THRESHOLD };
/** Time away: deal sample decks for about this long over all tables, and at
 *  least this many a table, to see what each one pays. */
const AWAY_SAMPLE_MS = 300;
const AWAY_SAMPLE_DECKS = 60;
/** How many times automation goes shopping during one trip away. */
const AWAY_BUY_STEPS = 60;

/** For the real casino during a bonus run, which is caught up every few seconds:
 *  fewer sample decks, one round of buying, and the time left over kept. */
export interface CatchUpOptions { sampleDecks?: number; steps?: number; carry?: { ms: number }; /** The caller counts the hands itself. */ noHands?: boolean; /** The player is here (in a bonus run), so achievements count it. */ here?: boolean }

/** What a trip away brought in. */
export interface AwayResult {
  /** Decks shuffled, and how many of those were new to the player. */
  simulated: number;
  unique: number;
  /** Cash credited (after the cap), and what it would have been without it. */
  earnings: number;
  uncapped: number;
  cashCap: number;
  wallMs: number;
  /** New hands in the Hands book, and rounds of it finished. */
  hands: number;
  rounds: number;
  /** What automation bought, if any of it works while away. */
  bought: AwayBuys | null;
  /** Achievement tiers the new totals finished. */
  achievementsEarned: { id: string; fromTier: number; toTier: number }[];
}

const SUITS: Suit[] = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];
const perfNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Per-tick values that don't change between decks — computed once per
 *  shuffleAll instead of once per deck. */
interface TickContext {
  angelEff: ReturnType<typeof computeAngelEffects>;
  flushBonusBySuit: Partial<Record<Suit, number>>;
  casinoOwnerTier: number;
  /** Line Collector's bonus hands (each table adds its own Multi-Hand). */
  bonusHands: number;
  /** Per-hand payout multipliers from completed set bonuses. */
  setMults: Partial<Record<HandType, number>>;
  /** Payout bonuses from achievement tiers: per hand type, and on everything. */
  achMults: Partial<Record<HandType, number>>;
  achPayout: number;
  /** Rush Hour's multiplier for every table (1 when there's no rush). */
  rush: number;
  /** The Fortune Teller's card: one hand type pays more. */
  fortune: { hand: HandType; mult: number } | null;
  /** Challenge handicaps + permanent challenge rewards. */
  trial: ReturnType<typeof trialHandMods>;
  /** The run's House Rule + rewards of beaten ones. */
  rule: ReturnType<typeof ruleHandMods>;
  /** What the January 2027 talents add (talentFx.ts). */
  talents: TalentTick;
  /** Bonus Runs: the boost in force, and what earlier runs won. */
  bonus: number;
}

/** Counter snapshot used to scale sampled work up to the full amount. */
type CounterSnap = Record<string, number>;
import {
  currentValue, targetValue, rewardFor,
} from './dailyHands';
import { submit as submitLB, loadStore, saveStore } from './localLeaderboard';
import { submitScores } from './onlineLeaderboard';
import { noteDeal } from './shuffleMatch';

/**
 * Shuffle engine — performs a "tick" shuffle across one or all lines,
 * scoring hands, updating stats, emitting rich events for UI animation.
 */
/** What each hand type paid during one shuffle. */
type PaidBy = Partial<Record<HandType, number>>;

/** `times`: how many decks this one stands for (big floors shuffle a sample). */
export function addPaid(paid: PaidBy, hands: ScoredHand[], times = 1): PaidBy {
  for (const hd of hands) {
    if (hd.score > 0) paid[hd.type] = (paid[hd.type] ?? 0) + hd.score * times;
  }
  return paid;
}

/** The hand type that paid the most in total, or null if nothing paid. */
export function topPaid(paid: PaidBy): HandType | null {
  let top: HandType | null = null;
  for (const type of Object.keys(paid) as HandType[]) {
    if (!top || paid[type]! > paid[top]!) top = type;
  }
  return top;
}

export class ShuffleEngine {
  /** Rolling per-shuffle line totals (last 20). Used to scale fly animation size. */
  readonly cashFlyHistory: number[] = [];
  readonly cashFlyHistoryMax = 20;

  constructor(private readonly state: GameState) {}

  /** Mission and WANTED cash paid so far (lets estimates leave it out). */
  private bonusPaid = 0;
  /** Open hand-upgrade hit tallies (innermost last) for scaled estimates. */
  private hitTallies: Record<string, number>[] = [];
  /** Fractional remainders of scaled integer counters. */
  private readonly carry: Record<string, number> = {};
  /** Rotating sample cursor per table id. */
  private readonly sampleCursor = new Map<number, number>();

  /** `live`: false for time away, when bonuses on a clock rest. */
  private _tickContext(live = true): TickContext {
    const { state } = this;
    return {
      angelEff: computeAngelEffects(state.angel.levels, state.angel.angelsLifetime),
      flushBonusBySuit: flushMasterBonuses(state),
      casinoOwnerTier: state.achievementTiers['casino_owner'] ?? 0,
      bonusHands: state.lineCollectorBonusHands(),
      setMults: setHandMults(state),
      achMults: achievementHandMults(state),
      achPayout: achievementPayoutMult(state),
      rush: rushMult(state),
      fortune: activeFortune(state),
      trial: trialHandMods(state),
      rule: ruleHandMods(state),
      talents: talentTick(state, live),
      bonus: bonusPayMult(state) * (doubleCashOn(state) ? 2 : 1),
    };
  }

  /** A hand's Hand Upgrade multiplier: ×1 until their talent is learned. */
  private _handUpgradeMult(type: HandType, suit?: Suit): number {
    return handUpgradesOn(this.state) ? getHandUpgradeMult(this.state.handUpgrades, type, suit) : 1;
  }

  /** Detector options for one table — built once per table per tick. */
  private _detectOptions(ctx: TickContext, table: TableState, comboMult: number): DetectOptions {
    const { state } = this;
    const charms = table.charms;
    const tier = ctx.casinoOwnerTier;
    const trialMult = ctx.trial.mult;
    const ruleMult = ctx.rule.mult;
    const { filter: trialFilter } = ctx.trial;
    const { filter: ruleFilter } = ctx.rule;
    const handFilter = trialFilter && ruleFilter
      ? (type: HandType, cards: Card[]): boolean => trialFilter(type, cards) && ruleFilter(type, cards)
      : trialFilter ?? ruleFilter;
    // This table's pay table (cuts / points per hand), if it has one.
    const pay = payMults(this.state, table.id);
    // Lucky Charms on this table, by hand and suit.
    const lucky = luckyMults(this.state, table.id);
    const mastered = Object.keys(state.handMastery).length > 0;
    const setMults = ctx.setMults;
    const achMults = ctx.achMults;
    const fortune = ctx.fortune;
    const talents = ctx.talents;
    const fullHousePay = payoutMult(table, 'Full House');
    return {
      flushBonusBySuit: ctx.flushBonusBySuit,
      // This table's payout upgrade (Flush / Straight here, Full House below).
      flushMultiplier: payoutMult(table, 'Flush'),
      straightMultiplier: payoutMult(table, 'Straight'),
      nearMiss: talents.soClose,
      bestHandMult: talents.star,
      handsPerLineLimit: 1 + table.multiHand + ctx.bonusHands,
      // Stack the manual combo multiplier on top of angel income mult.
      // …and this table's level bonus (every upgrade lifts the whole table).
      // …and Rush Hour (every table, while the crowd is in).
      // …and the all-payouts achievements (Rich Player, Unique Finder).
      globalMultiplier: ctx.angelEff.incomeMult * comboMult * tableLevelMult(charms.length) * tableBoost(state, table) * talents.pay(table)
        * ctx.rush * ctx.achPayout * ctx.bonus * ruleTableMult(state, table.id),
      // Stacks (multiplicative across these three knobs):
      //   1) Hand Upgrade tier multiplier (per row, per suit for flush)
      //   2) Chip-shop ×2 hand booster (if owned)
      //   3) This table's types (Flush Table, Spades Table …), added
      //      together. The Casino Owner achievement makes them stronger
      //      at tiers 2/3/4 (+10/20/30%).
      //   4) Completed set bonuses (Suit Master, Royal Court) and the
      //      per-hand achievements (Straight Shooter, Quad Hunter …).
      improvementMult: (handType: HandType, cards: Card[]) =>
        this._handUpgradeMult(handType, cards[0]?.suit)
          * chipBoosterMult(state.chipShop.handBoosters, handType)
          * (charms.length ? charmMult(charms, handType, tier, cards) : 1)
          * (lucky ? lucky(handType, cards) : 1)
          * (pay ? pay[handType] ?? 1 : 1)
          // …and hands mastered by finishing collection laps.
          * (mastered ? masteryMult(state, handType) : 1)
          * (setMults[handType] ?? 1)
          * (achMults[handType] ?? 1)
          * (handType === 'Full House' ? fullHousePay : 1)
          // 5) The Fortune Teller's card.
          * (fortune?.hand === handType ? fortune.mult : 1)
          // …and the hand that's overdue.
          * (talents.overdue === handType ? TALENT.overdueMult : 1)
          // 6) Challenges: the running handicap and beaten-tier rewards.
          * (trialMult ? trialMult(handType, cards) : 1)
          // 7) House Rules: the one this run is under and beaten ones' rewards.
          * (ruleMult ? ruleMult(handType, cards) : 1),
      ...(handFilter ? { handFilter } : {}),
    };
  }

  /** Read every counter an estimate scales. Money is net of daily payouts. */
  private _snap(): CounterSnap {
    const { state } = this;
    const st = state.stats;
    const out: CounterSnap = {
      '$cash': state.cash - this.bonusPaid,
      '$run': st.runMoney - this.bonusPaid,
      '$life': st.lifetimeMoney - this.bonusPaid,
      totalShuffles: st.totalShuffles,
      totalPairs: st.totalPairs,
      twoPairsFound: st.twoPairsFound,
      threeOfAKindsFound: st.threeOfAKindsFound,
      royalFlushesFound: st.royalFlushesFound,
      straightFlushesFound: st.straightFlushesFound,
      fourOfAKindsFound: st.fourOfAKindsFound,
      fullHousesFound: st.fullHousesFound,
      straightsFound: st.straightsFound,
      observed: state.shuffleArchive.observed,
      chips: state.chipShop.chips,
      chipsLifetime: state.chipShop.chipsLifetime,
    };
    for (const suit of SUITS) out['flush_' + suit] = st.flushesBySuit[suit];
    // Per-table earnings, so estimated offline time credits each table too.
    for (const t of state.tables) out['$t' + t.id] = t.earned;
    out['$jp'] = state.pit.jackpot;
    for (const [id, n] of Object.entries(state.momentCounts)) out['moment_' + id] = n ?? 0;
    return out;
  }

  /** Add (after − before) × extra to every counter. Integer counters keep
   *  a fractional carry so small rates still add up over many ticks. */
  private _applyScaled(before: CounterSnap, after: CounterSnap, hits: Record<string, number>, extra: number): void {
    if (!(extra > 0)) return;
    const { state } = this;
    const st = state.stats;
    const whole = (key: string, delta: number): number => {
      if (delta <= 0) return 0;
      const v = delta * extra + (this.carry[key] ?? 0);
      const n = Math.floor(v);
      this.carry[key] = v - n;
      return n;
    };
    const money = (key: string): number => Math.max(0, ((after[key] ?? 0) - (before[key] ?? 0)) * extra);
    state.cash += money('$cash');
    st.runMoney += money('$run');
    st.lifetimeMoney += money('$life');
    state.pit.jackpot += money('$jp');
    for (const t of state.tables) t.earned += money('$t' + t.id);
    for (const [key, a] of Object.entries(after)) {
      if (key.startsWith('$')) continue;
      const n = whole(key, a - (before[key] ?? 0));
      if (!n) continue;
      if (key === 'observed') addShuffles(state.shuffleArchive, n);
      else if (key === 'chips') state.chipShop.chips += n;
      else if (key === 'chipsLifetime') state.chipShop.chipsLifetime += n;
      else if (key.startsWith('flush_')) st.flushesBySuit[key.slice(6) as Suit] += n;
      else if (key.startsWith('moment_')) {
        const id = key.slice(7) as MomentId;
        state.momentCounts[id] = (state.momentCounts[id] ?? 0) + n;
      } else (st as unknown as Record<string, number>)[key] = ((st as unknown as Record<string, number>)[key] ?? 0) + n;
    }
    for (const [rowId, n] of Object.entries(hits)) {
      const k = whole('hit_' + rowId, n);
      if (k) this._applyHits(rowId, k);
    }
  }

  /** Median of the rolling history; 1 if empty. */
  recentMedianLineScore(): number {
    if (this.cashFlyHistory.length === 0) return 1;
    const sorted = this.cashFlyHistory.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
      ? (sorted[mid - 1]! + sorted[mid]!) / 2
      : sorted[mid]!;
  }

  /**
   * Perform a manual shuffle (all lines at once). The combo multiplier is
   * applied **only** to manual shuffles; auto-shuffles bypass it.
   */
  shuffleAll(opts: { silent?: boolean; manual?: boolean; second?: number } = {}): { gained: number; decks: number } {
    const { state } = this;
    // Roll the daily over now so per-line increments and the post-batch
    // _tickDaily reset both reference the same set of objectives.
    state.ensureDailyFresh();
    const manual = opts.manual !== false; // default true
    noteRushShuffle();
    // Second Helping deals a shuffle again, at the same pay.
    const second = opts.second !== undefined;
    if (manual && !second) trackHotSpree(state);
    let comboMult = opts.second ?? 1;
    let again = false;
    // The chain only runs once the Shuffle Chain is bought in the Pro Shop.
    if (!manual) {
      // The Conductor lets Auto-Shuffle in on the player's chain.
      if (state.shop.comboUnlocked && kingNow(state) === 'conductor') {
        settleCombo(state);
        comboMult = conductorMult(state, chainMult(state));
      }
    } else if (!second && state.shop.comboUnlocked) {
      // Slides first, if the player stopped for too long.
      settleCombo(state);
      const bestBefore = state.combo.bestChain;
      comboMult = tickManualClick(state.combo, Date.now(), chainCap(state), chainSpeedOf(state));
      again = has(state, 'second_helping') && state.combo.count % TALENT.secondEvery === 0;
      // A new best chain goes straight onto the leaderboard.
      if (state.combo.bestChain > bestBefore) this.lbForce = true;
      state.events.emit('comboChange', {
        count: state.combo.count,
        multiplier: comboMult,
      });
    }
    // The Shuffler's bonus: shuffles by hand only, on top of the chain.
    if (manual && !second) comboMult *= boostMult(state) * touchMult(state);

    let totalGained = 0;
    const paidBy: PaidBy = {};
    const batchOutcomes: { score: number; bestHand: HandType; cards: ReadonlyArray<Card>; lineId: number; archived: ShuffleRecord | null }[] = [];

    // Every table on the floor shuffles. Queued consumables (Lucky Cut,
    // Wild Pip) only touch Line 1 of the *selected* table, and only on a
    // manual click. Each table remembers its best hand + cards for the
    // casino-floor view.
    const HAND_RANK: Partial<Record<HandType, number>> = {
      'One Pair': 2, 'Two Pair': 3, 'Three of a Kind': 4,
      'Straight': 5, 'Flush': 6, 'Full House': 7, 'Four of a Kind': 8,
      'Straight Flush': 9, 'Royal Flush': 10,
    };
    const now = perfNow();
    const ctx = this._tickContext();
    // Big floors: only the table on screen shuffles every deck; the others
    // shuffle a rotating sample and scale it up (see FLOOR_SAMPLE_*).
    const sampling = state.totalLines() > FLOOR_SAMPLE_THRESHOLD;
    const focusId = state.floorOpenTableId ?? state.activeTableId;
    let shuffledCount = 0;
    const fortune = ctx.fortune;
    let fortuneExtra = 0;
    // One-table challenges count one kind of hand, at the open table.
    const countHand = trialHand(state);
    let trialHands = 0;
    /** What Royal Treatment pays for this shuffle. */
    let treat = 0;
    for (const table of state.tables) {
      // Skeleton Crew and one-table challenges: only the table you sit at plays.
      if (trialTableClosed(state, table.id)) { table.lastShuffleGain = 0; table.lastTopHand = null; continue; }
      let tableGain = 0;
      const tablePaid: PaidBy = {};
      let bestRank = 0;
      let bestScore = -1;
      let bestHand: HandType | null = null;
      let bestCards: Card[] = [];
      const N = table.lines.length;
      // A Rush Job deals its table twice each time, and so does the Boutique.
      const pace = tablePace(state, table);
      const deals = N * pace;
      let big = 0;
      const sampled = sampling && table.id !== focusId && table.id !== state.activeTableId && N > FLOOR_SAMPLE_DECKS;
      const k = sampled ? FLOOR_SAMPLE_DECKS * pace : deals;
      const start = sampled ? (this.sampleCursor.get(table.id) ?? 0) % N : 0;
      if (sampled) this.sampleCursor.set(table.id, (start + k) % N);
      const detectOpts = this._detectOptions(ctx, table, comboMult);
      const snapBefore = sampled ? this._snap() : null;
      const chBefore = challengeBefore(state, table.id);
      const tally: Record<string, number> = {};
      if (sampled) this.hitTallies.push(tally);
      let sampleGain = 0;
      for (let j = 0; j < k; j++) {
        const i = (start + j) % N;
        const line = table.lines[i]!;
        const applyConsumables = manual && i === 0 && table.id === state.activeTableId;
        const out = this._shuffleLine(line, comboMult, { applyConsumables, table, ctx, detectOpts });
        sampleGain += line.lastScore;
        big += out.big;
        addPaid(paidBy, out.hands, deals / k);
        addPaid(tablePaid, out.hands);
        if (countHand) {
          trialHands += out.hands.filter((sh) => !sh.near && boostShare(countHand, sh.type, []) > 0).length * handTrialWorth(countHand, table);
        }
        for (const sh of out.hands) {
          if (fortune?.hand === sh.type) fortuneExtra += sh.score * (1 - 1 / fortune.mult) * (deals / k);
          if (sh.cardCount !== 5 || sh.near) continue;
          const r = HAND_RANK[sh.type] ?? 0;
          if (r > bestRank || (r === bestRank && sh.score > bestScore)) {
            bestRank = r;
            bestScore = sh.score;
            bestHand = sh.type;
            bestCards = line.deck.cards.slice(sh.start, sh.start + 5);
          }
        }
        batchOutcomes.push({
          score: line.lastScore,
          bestHand: out.bestHand,
          cards: line.deck.cards,
          lineId: line.id,
          archived: out.archived,
        });
      }
      if (sampled) {
        this.hitTallies.pop();
        // Scale the sampled decks' counters up to the whole table.
        this._applyScaled(snapBefore!, this._snap(), tally, deals / k - 1);
        rollBonusRoyals(state, deals - k);
        tableGain = sampleGain * (deals / k);
      } else {
        tableGain = sampleGain;
      }
      treat = Math.max(treat, onTableDealt(state, table, big, deals - k));
      totalGained += tableGain;
      shuffledCount += deals;
      table.lastShuffleGain = tableGain;
      table.lastTopHand = topPaid(tablePaid);
      table.earned += tableGain;
      if (tableGain > table.bestShuffleGain) table.bestShuffleGain = tableGain;
      feedJackpot(state, tableGain);
      challengeAfter(state, table.id, chBefore, tableGain, manual);
      table.lastBestHand = bestHand;
      table.lastBestCards = bestCards.length === 5 ? bestCards : table.lines[0]!.deck.cards.slice(0, 5);
      table.lastShuffleAt = now;
    }

    const lucky = luckyBonus(state, shuffledCount, totalGained);
    if (lucky > 0) state.events.emit('talent', { id: 'lucky_777', text: 'A lucky shuffle', sub: `+${formatMoney(lucky)}` });
    totalGained += lucky;
    if (treat > 0) {
      this._payBonus(treat);
      state.events.emit('talent', { id: 'royal_treatment', text: 'The house celebrates a big hand', sub: `+${formatMoney(treat)}` });
    }

    // Every table that played puts its share of the whole casino's pay in its jar.
    const dealMs = tipClock();
    if (state.staff.floor) {
      for (const t of state.tables) if (!trialTableClosed(state, t.id)) addTips(t, totalGained, dealMs, state);
    }

    state.cash += totalGained;
    state.stats.runMoney += totalGained;
    state.stats.lifetimeMoney += totalGained;
    state.stats.totalShuffles += shuffledCount;
    addTrialScore(state, totalGained, trialHands);
    noteBonusShuffle(state, totalGained);
    noteShufflePay(state, totalGained, manual, comboMult, fortuneExtra, paidBy, !opts.silent || second);

    // Cross-line moment detection (mirror match, rainbow). Re-detect with
    // the full batch so we can spot cross-line patterns.
    this._detectBatchMoments(batchOutcomes);

    // Daily Hands progress + completion — does payouts.
    this._tickDaily();

    // Update local leaderboards.
    this._updateLeaderboards();

    // (Before the news goes out, so it's one number for both.)
    const more = again ? this.shuffleAll({ silent: true, manual: true, second: comboMult }) : null;
    if (!opts.silent) {
      state.events.emit('shuffleBatch', {
        totalGained: totalGained + (more?.gained ?? 0),
        lineCount: shuffledCount + (more?.decks ?? 0),
        manual,
        topHand: topPaid(paidBy),
      });
      state.markChanged();
    }
    return { gained: totalGained, decks: shuffledCount };
  }

  /** Shuffle one specific line (used for auto-shuffle staggering if desired). */
  shuffleLine(lineId: number): void {
    const line = this.state.lines.find((l) => l.id === lineId);
    if (!line) return;
    this.state.ensureDailyFresh();
    const { hands } = this._shuffleLine(line, 1, { table: this.state.activeTable });
    this.state.cash += line.lastScore;
    this.state.activeTable.earned += line.lastScore;
    this.state.stats.runMoney += line.lastScore;
    this.state.stats.lifetimeMoney += line.lastScore;
    this.state.stats.totalShuffles += 1;
    this._tickDaily();
    this._updateLeaderboards();
    this.state.events.emit('shuffleBatch', {
      totalGained: line.lastScore,
      lineCount: 1,
      manual: false,
      topHand: topPaid(addPaid({}, hands)),
    });
    this.state.markChanged();
  }

  /**
   * Re-Cut consumable — reshuffle Line 1 for free. Stats / archive / hand
   * upgrades / hand collection / moments all still update (the point is to
   * help unique-shuffle hunters), but the score is *not* credited to cash
   * and the line shows $0 to make it visually clear no payout happened.
   *
   * Queued consumables (Lucky Cut, Wild Pip) are NOT applied to a Re-Cut —
   * it should be a clean, fast tool.
   */
  reCutLine1(): void {
    const line = this.state.lines[0];
    if (!line) return;
    this.state.ensureDailyFresh();
    this._shuffleLine(line, 1, { applyConsumables: false, table: this.state.activeTable });
    line.lastScore = 0;
    this.state.stats.totalShuffles += 1;
    this.state.events.emit('shuffleBatch', {
      totalGained: 0,
      lineCount: 1,
      manual: false,
      topHand: null,
    });
    this.state.events.emit('toast', {
      message: '↻  RE-CUT — Line 1 reshuffled (no payout)',
      variant: 'info',
    });
    this.state.markChanged();
  }

  /** Internal: shuffle a single line in place, score it, update detected stats. */
  private _shuffleLine(
    line: LineState,
    comboMult: number,
    shuffleOpts: { applyConsumables?: boolean; table?: TableState; ctx?: TickContext; detectOpts?: DetectOptions } = {},
  ): { bestHand: HandType; archived: ShuffleRecord | null; hands: ScoredHand[]; big: number } {
    const { state } = this;
    const applyConsumables = FEATURES.consumables && (shuffleOpts.applyConsumables ?? false);
    const table = shuffleOpts.table ?? state.activeTable;

    // Lucky Cut — queued, eligible only on a real manual Line 1 shuffle.
    // Consume one charge before the shuffle so that the *biased* shuffle
    // is what gets archived & hashed (i.e. the player's bonus actually
    // mints a recorded board state, not a wasted Fisher-Yates).
    let luckyCutFired = false;
    if (applyConsumables && (state.consumables.inventory.lucky_cut ?? 0) > 0) {
      line.deck.shuffleBiased();
      state.consumables.inventory.lucky_cut -= 1;
      luckyCutFired = true;
    } else {
      line.deck.shuffle();
    }

    const ctx = shuffleOpts.ctx ?? this._tickContext();
    const angelEff = ctx.angelEff;
    const opts = shuffleOpts.detectOpts ?? this._detectOptions(ctx, table, comboMult);

    const outcome = state.handDetector.detect(line.deck.cards, opts);

    // Wild Pip — queued, manual Line 1 only. Promotes the line's best
    // detected hand by one tier and pays the delta as a bonus. Folds in the
    // same multipliers (hand upgrade × angel × combo) the detector applies
    // so the bonus feels consistent with the rest of the line's payout.
    let wildPipFired = false;
    let wildPipBumpType: HandType | null = null;
    if (applyConsumables && (state.consumables.inventory.wild_pip ?? 0) > 0) {
      const sortedHands = outcome.hands.slice().sort((a, b) => b.score - a.score);
      const best = sortedHands[0];
      const baseType: HandType = best ? best.type : 'One Pair';
      const bumpedType = nextHandTier(baseType);
      const baseValue = best
        ? (HAND_VALUES[baseType] ?? 0)
        : 0;
      const bumpedValue = HAND_VALUES[bumpedType] ?? baseValue;
      // For Royal Flush (no upgrade), pay an extra Royal Flush as the
      // "bonus" so the consumable still feels strong at the top end.
      const delta = baseType === 'Royal Flush'
        ? (HAND_VALUES['Royal Flush'] ?? 0)
        : Math.max(0, bumpedValue - baseValue);
      const suit = best?.leadSuit;
      const handUpgradeMult = this._handUpgradeMult(bumpedType, suit);
      const bonus = delta * handUpgradeMult * angelEff.incomeMult * comboMult;
      outcome.totalScore += bonus;
      state.consumables.inventory.wild_pip -= 1;
      wildPipFired = true;
      wildPipBumpType = bumpedType;
    }

    line.highlighted = outcome.highlighted;
    line.lastScore = outcome.totalScore;

    // Surface consumable activations with toasts. Done here (instead of in
    // the buy handler) so the activation message is tied to the actual
    // shuffle that consumed the charge — gives the player a clean signal.
    if (luckyCutFired) {
      state.events.emit('toast', {
        message: '☘  LUCKY CUT — Line 1 nudged toward straights & flushes',
        variant: 'success',
      });
    }
    if (wildPipFired && wildPipBumpType) {
      state.events.emit('toast', {
        message: `✦  WILD PIP — Bonus paid as ${wildPipBumpType}`,
        variant: 'success',
      });
    }

    // Update detected stats
    // (every hand found in the deck, whether or not it scored)
    state.stats.totalPairs += outcome.detected.onePairs.length;
    state.stats.twoPairsFound += outcome.detected.twoPairs.length;
    state.stats.threeOfAKindsFound += outcome.detected.threeOfAKinds.length;
    state.stats.royalFlushesFound += outcome.detected.royalFlushes.length;
    state.stats.straightFlushesFound += outcome.detected.straightFlushes.length;
    state.stats.fourOfAKindsFound += outcome.detected.fourOfAKinds.length;
    state.stats.fullHousesFound += outcome.detected.fullHouses.length;
    state.stats.straightsFound += outcome.detected.straights.length;
    for (const suit of SUITS) {
      state.stats.flushesBySuit[suit] += outcome.detected.flushesBySuit[suit].length;
    }

    // Hand Upgrades: count every detected hand of each tracked type
    this._recordHandUpgradeHits(outcome.detected);

    // ===== Chip drops from rare hands =====
    // Chips are the chip-shop currency. Only Four-of-a-Kind, Straight
    // Flush, Royal Flush and Moments (handled elsewhere) award chips.
    // Counted per *detected* (not per *scored*) so multi-hand caps don't
    // gate the reward — every 4K in the deck counts.
    let chipsEarned = 0;
    chipsEarned += outcome.detected.fourOfAKinds.length * CHIP_DROPS.fourOfAKind;
    chipsEarned += outcome.detected.straightFlushes.length * CHIP_DROPS.straightFlush;
    chipsEarned += outcome.detected.royalFlushes.length * CHIP_DROPS.royalFlush;
    chipsEarned = chipDrop(state, chipsEarned);
    if (chipsEarned > 0) {
      state.chipShop.chips += chipsEarned;
      state.chipShop.chipsLifetime += chipsEarned;
    }

    // Rolling history for animation scaling
    // (All or Nothing's empty shuffles would drag the usual pay down to zero.)
    if (line.lastScore > 0) this.cashFlyHistory.push(line.lastScore);
    if (this.cashFlyHistory.length > this.cashFlyHistoryMax) {
      this.cashFlyHistory.shift();
    }

    // ===== Unique-shuffle tracking =====
    const hash = hashDeck(line.deck.cards);
    const firstSeen = state.hashLRU.add(hash);
    noteDeal(line.deck.cards);
    const bestHand = pickBestHandType(outcome.highlighted);

    // Per-line moment detection (single-line moments only — batch ones run later)
    const msSinceLastRF = state.lastRoyalFlushAt > 0
      ? Date.now() - state.lastRoyalFlushAt
      : 99_999_999;
    if (outcome.detected.royalFlushes.length > 0) {
      state.lastRoyalFlushAt = Date.now();
      noteBonusRoyals(state, outcome.detected.royalFlushes.length);
    }
    const moments = detectMoments({
      cards: line.deck.cards,
      outcome,
      msSinceLastRoyalFlush: msSinceLastRF,
      comboCount: state.combo.count,
    });

    // The first moment id (if any) gets the shuffle into the archive
    const momentId = moments.ids[0];
    const archived = ingestRecord(state.shuffleArchive, {
      cards: line.deck.cards,
      lineId: line.id,
      score: line.lastScore,
      bestHand,
      firstSeen,
      // (Worked out only for the few hands worth keeping.)
      rollingMedian: () => this.recentMedianLineScore(),
      capBonus: state.chipShop.archiveCapBonus,
      ...(momentId ? { momentId } : {}),
      keepRoyals: keepsRoyals(state),
    });

    // Emit moment events + toasts (+ chip rewards)
    for (const id of moments.ids) {
      state.momentCounts[id] = (state.momentCounts[id] ?? 0) + 1;
      state.events.emit('moment', { id, lineId: line.id });
      // Moments drop the largest chip reward — they're rare AND share-worthy.
      const momentChips = chipDrop(state, CHIP_DROPS.moment);
      state.chipShop.chips += momentChips;
      state.chipShop.chipsLifetime += momentChips;
      const def = MOMENTS[id];
      if (def) {
        state.events.emit('toast', {
          message: `${def.emblem}  ${def.name.toUpperCase()} — ${def.flavor}` + (FEATURES.chips ? `  ·  +${momentChips}♟` : ''),
          variant: 'success',
        });
      }
    }

    // History record — pick the highest hand found for this line
    const best = pickBestHighlight(outcome.highlighted);
    if (best) {
      state.history.unshift({
        timestamp: Date.now(),
        handType: best.handType,
        gain: outcome.totalScore,
        lineId: line.id,
      });
      if (state.history.length > 60) state.history.length = 60;
    }

    // Rare-hand log (Four of a Kind and up) for the side rail.
    let rare: ScoredHand | null = null;
    for (const sh of outcome.hands) {
      const r = RARE_HANDS.indexOf(sh.type);
      if (r < 0) continue;
      const cur = rare ? RARE_HANDS.indexOf(rare.type) : 99;
      if (r < cur || (r === cur && sh.score > rare!.score)) rare = sh;
    }
    if (rare) {
      state.rareHands.unshift({
        ts: Date.now(),
        handType: rare.type,
        score: rare.score,
        tableId: table.id,
        lineId: line.id,
        cards: line.deck.cards.slice(rare.start, rare.start + rare.cardCount)
          .map((c) => c.rank + c.suit[0]),
      });
      if (state.rareHands.length > RARE_HANDS_KEEP) state.rareHands.length = RARE_HANDS_KEEP;
    }

    // Track new hand-collection signatures (the "Hands" pokédex).
    // Feed the full `detected` set, not `outcome.hands` — the collection
    // tracks every 5-card poker hand present in the deal, including ones
    // that didn't score (overlap with a higher hand or were past the
    // handsPerLineLimit cap).
    const ingest = ingestHandCollection(state.handCollection, outcome.detected, line.deck.cards, wantedIndices(state));
    if (ingest.watched.length > 0) this._foundWanted(ingest.watched);
    if (ingest.newKeys.length > 0) {
      for (const nk of ingest.newKeys) {
        state.events.emit('handDiscovered', nk);
      }
      // That was the last one: on to the next lap. The party and the rewards
      // follow (ui/CollectionFinish.ts).
      // (In a bonus run it's the goal that counts, not a round.)
      if (!state.bonusRun && collectionComplete(state.handCollection)) {
        finishLap(state);
      }
      // One concise toast for the highest-tier discovery in this shuffle —
      // surface only rare-tier finds so 1P/2P don't spam the player.
      const HAND_RANK_FOR_TOAST: Partial<Record<HandType, number>> = {
        'Royal Flush': 10, 'Straight Flush': 9, 'Four of a Kind': 8,
        'Full House': 7, 'Flush': 6, 'Straight': 5,
      };
      const eligible = ingest.newKeys.filter((nk) => HAND_RANK_FOR_TOAST[nk.type]);
      if (eligible.length > 0) {
        const headline = eligible.reduce((a, b) =>
          (HAND_RANK_FOR_TOAST[b.type] ?? 0) >= (HAND_RANK_FOR_TOAST[a.type] ?? 0) ? b : a,
        );
        const cards = decodeHand(headline.index);
        const cardLabel = cards
          .map((c) => `${c.rank}${suitGlyph(c.suit)}`)
          .join(' ');
        state.events.emit('toast', {
          message: `NEW HAND  ·  ${headline.type}  ·  ${cardLabel}`,
          variant: 'success',
        });
      }
      void indexToCard;
    }

    state.events.emit('shuffle', {
      tableId: table.id,
      lineId: line.id,
      score: outcome.totalScore,
      highlighted: outcome.highlighted,
      hands: outcome.hands,
    });

    return { bestHand, archived: archived.record, hands: outcome.hands, big: outcome.detected.straightFlushes.length + outcome.detected.royalFlushes.length };
  }

  /** Fire batch (cross-line) moment detection after all lines have shuffled. */
  private _detectBatchMoments(batch: { score: number; bestHand: HandType; cards: ReadonlyArray<Card>; lineId: number }[]): void {
    if (batch.length < 2) return;
    // Use the first line as the "primary" line for the moment record; we only
    // care about cross-line patterns (mirror, rainbow).
    const primary = batch[0]!;
    const fakeOutcome = { totalScore: primary.score, highlighted: {},
      detected: { royalFlushes: [], straightFlushes: [], fourOfAKinds: [], fullHouses: [],
                  straights: [], flushesBySuit: { Spades: [], Hearts: [], Diamonds: [], Clubs: [] },
                  threeOfAKinds: [], onePairs: [], twoPairs: [] },
      hands: [] as ScoredHand[] };
    const moments = detectMoments({
      cards: primary.cards,
      outcome: fakeOutcome,
      batch,
      msSinceLastRoyalFlush: 99_999_999,
      comboCount: this.state.combo.count,
    });
    for (const id of moments.ids) {
      // Only batch-only moments (per-line ones already fired earlier).
      if (id !== 'rainbow') continue;
      this.state.momentCounts[id] = (this.state.momentCounts[id] ?? 0) + 1;
      this.state.events.emit('moment', { id, lineId: primary.lineId });
      const momentChips = chipDrop(this.state, CHIP_DROPS.moment);
      this.state.chipShop.chips += momentChips;
      this.state.chipShop.chipsLifetime += momentChips;
      const def = MOMENTS[id];
      if (def) {
        this.state.events.emit('toast', {
          message: `${def.emblem}  ${def.name.toUpperCase()} — ${def.flavor}` + (FEATURES.chips ? `  ·  +${momentChips}♟` : ''),
          variant: 'success',
        });
      }
    }
  }

  /**
   * For each detected hand category we track, increment the row's progress.
   * Mirrors the original `handImprovementByRow` system — lifetime hits, not
   * scored-hits.
   */
  private _recordHandUpgradeHits(d: import('../core/types').DetectedDetails): void {
    const inc = (rowId: string | null, n: number) => {
      if (rowId && n > 0) this._applyHits(rowId, n);
    };

    inc(rowIdFor('Royal Flush'),     d.royalFlushes.length);
    inc(rowIdFor('Straight Flush'),  d.straightFlushes.length);
    inc(rowIdFor('Four of a Kind'),  d.fourOfAKinds.length);
    inc(rowIdFor('Full House'),      d.fullHouses.length);
    inc(rowIdFor('Straight'),        d.straights.length);
    inc(rowIdFor('Three of a Kind'), d.threeOfAKinds.length);
    inc(rowIdFor('Two Pair'),        d.twoPairs.length);
    inc(rowIdFor('One Pair'),        d.onePairs.length);
    inc(rowIdFor('Flush', 'Spades'),   d.flushesBySuit.Spades.length);
    inc(rowIdFor('Flush', 'Hearts'),   d.flushesBySuit.Hearts.length);
    inc(rowIdFor('Flush', 'Diamonds'), d.flushesBySuit.Diamonds.length);
    inc(rowIdFor('Flush', 'Clubs'),    d.flushesBySuit.Clubs.length);
  }

  /** Credit hand-upgrade hits to a row (and to any open estimate tally). */
  private _applyHits(rowId: string, n: number): void {
    for (const t of this.hitTallies) t[rowId] = (t[rowId] ?? 0) + n;
    if (!handUpgradesOn(this.state)) return;
    const events = recordHits(this.state.handUpgrades, rowId, n);
    for (const ev of events) {
      this.state.events.emit('handUpgradeTier', ev);
      const def = getRowDef(ev.rowId);
      const label = def?.label ?? ev.rowId;
      this.state.events.emit('toast', {
        message: `${label.toUpperCase()} ×${ev.newValueMult.toFixed(2)} — TIER ${ev.newTier}`,
        variant: 'success',
      });
    }
  }

  /** Pay cash that isn't part of a shuffle, so estimates don't scale it up. */
  private _payBonus(amount: number): void {
    const { state } = this;
    state.cash += amount;
    this.bonusPaid += amount;
    state.stats.runMoney += amount;
    state.stats.lifetimeMoney += amount;
  }

  /** Hands on today's WANTED board turned up. The last one pays for them all. */
  private _foundWanted(hands: readonly { type: HandType; index: number }[]): void {
    const { state } = this;
    for (const hand of hands) {
      if (!stampWanted(state, hand.index)) continue;
      const board = state.wanted!;
      const left = WANTED_HANDS - board.found.length;
      let reward = 0;
      if (left === 0) {
        board.paid = true;
        reward = WANTED.reward;
        this._payBonus(reward);
      }
      state.events.emit('wanted', { ...hand, left, reward });
    }
  }

  /** Update Daily Hands and Weekly Missions progress and pay out
   *  completions. Runs from the start of the game. */
  private _tickDaily(): void {
    const { state } = this;
    state.ensureDailyFresh();
    // Missions open with the first Floor Manager. (A bonus run has its own goal.)
    if (!state.missionsUnlocked || state.bonusRun) return;
    for (const [kind, set] of [['daily', state.daily], ['weekly', state.weekly]] as const) {
      for (const obj of set.objectives) {
        if (set.completed[obj.id]) continue;
        // The stats' change since the set began.
        const cur = currentValue(obj.metric, state, set);
        set.progress[obj.id] = cur;
        if (cur < targetValue(obj.metric)) continue;
        set.completed[obj.id] = true;
        const reward = rewardFor(obj, payPerMinute(state));
        set.awarded[obj.id] = reward;
        this._payBonus(reward);
        state.events.emit('toast', {
          message: `${kind === 'daily' ? 'DAILY' : 'WEEKLY'} ✓  ${obj.label}  +$${reward.toLocaleString()}`,
          variant: 'success',
        });
        state.events.emit('dailyComplete', { id: obj.id, reward, kind });
      }
    }
  }

  private lbAt = 0;
  /** Set when a manual chain beats the best, so the board updates at once. */
  private lbForce = false;

  /** Push relevant scores to the local leaderboard store. Reads and
   *  rewrites localStorage, so it runs at most once a second unless forced. */
  private _updateLeaderboards(force = false): void {
    const { state } = this;
    // A bonus casino isn't on the boards. The real one still posts.
    if (state.bonusRun) return;
    const nowMs = Date.now();
    if (!force && !this.lbForce && nowMs - this.lbAt < 1000) return;
    this.lbAt = nowMs;
    this.lbForce = false;
    const store = loadStore();
    let changed = false;
    const baseEntry = {
      clientId: state.profile.clientId,
      displayName: state.profile.displayName,
      ts: Date.now(),
    };

    if (submitLB(store, 'lifetime', { ...baseEntry, value: state.stats.lifetimeMoney })) changed = true;
    if (submitLB(store, 'unique_shuffles', { ...baseEntry, value: state.shuffleArchive.uniqueCount })) changed = true;
    if (submitLB(store, 'best_single', { ...baseEntry, value: state.shuffleArchive.bestScore })) changed = true;
    if (submitLB(store, 'best_combo', { ...baseEntry, value: state.combo.bestChain })) changed = true;

    // Speedrun: first time crossing $1M lifetime in a run.
    if (!state.speedrunSubmitted && state.stats.lifetimeMoney >= 1_000_000) {
      const elapsedMs = Date.now() - state.runStartedAt;
      if (submitLB(store, 'speed_to_million', { ...baseEntry, value: elapsedMs })) changed = true;
      state.speedrunSubmitted = true;
    }
    if (changed) saveStore(store);
    // Online board: throttles itself to one post every ten minutes.
    void submitScores(state);
  }

  tickAutoShuffle(deltaMs: number, intervalMs: number, opts: { force?: boolean } = {}): number {
    const { state } = this;
    const force = opts.force ?? false;
    // The Hands Only challenge switches every kind of auto-shuffle off.
    if (trialBlocksAuto(state) || (!force && (!state.shop.autoShuffleUnlocked || !state.shop.autoShuffleEnabled))) {
      state.autoShuffleAccumulatorMs = 0;
      return 0;
    }
    state.autoShuffleAccumulatorMs += deltaMs;
    let ticks = 0;
    while (state.autoShuffleAccumulatorMs >= intervalMs) {
      state.autoShuffleAccumulatorMs -= intervalMs;
      ticks++;
      if (ticks > 50) {
        state.autoShuffleAccumulatorMs = 0;
        break;
      }
    }
    if (ticks > 0) {
      // Auto-shuffles do NOT count toward the manual combo.
      for (let i = 0; i < ticks; i++) this.shuffleAll({ silent: i < ticks - 1, manual: false });
    }
    return ticks;
  }

  /**
   * Credit the time Auto-Shuffle ran without the player (game closed, or its
   * tab in the background). Three things move: unique shuffles and hands found,
   * without limit, and cash, up to `cashCap`. Hands found can finish the run
   * (awayRounds); its party waits for the player. So do missions, Hand
   * Upgrades, the WANTED board, challenges, tips and the jackpot, so
   * nothing here goes through `shuffleAll`: decks are dealt on the side to see
   * what each table pays on average, and that is multiplied up.
   *
   * `buyer` is the automation that works while away (prestigePerks.ts). It
   * shops at intervals through the trip, and what it buys earns from then on.
   */
  catchUpOffline(wallMs: number, cashCap: number, buyer: AwayBuyer | null = null, opts: CatchUpOptions = {}): AwayResult {
    const { state } = this;
    const out: AwayResult = {
      simulated: 0, unique: 0, earnings: 0, uncapped: 0, cashCap, wallMs, hands: 0, rounds: 0, bought: null, achievementsEarned: [],
    };
    if (!state.shop.autoShuffleUnlocked || !state.shop.autoShuffleEnabled || trialBlocksAuto(state)) return out;
    // A day that ended while away starts its new missions first.
    state.ensureDailyFresh();
    // Whatever was finished before the trip is claimed first.
    if (!opts.here) state.markChanged();
    const endTrip = opts.here ? null : startTrip(state);
    const tiersBefore = { ...state.achievementTiers };

    // (Double Cash is for time played.)
    const ctx: TickContext = { ...this._tickContext(false), bonus: bonusPayMult(state) };
    /** Average pay per deck by table, dealt again only once an upgrade changes it. */
    const pays = new Map<number, { key: string; pay: number }>();
    const payPerDeck = (t: TableState): number => {
      const key = [t.charms.join(), t.multiHand, t.doubler, t.doublerLevel].join('|');
      let known = pays.get(t.id);
      if (known?.key !== key) {
        known = { key, pay: this._samplePay(t, ctx, known || opts.sampleDecks ? 0 : AWAY_SAMPLE_MS / state.tables.length, opts.sampleDecks) };
        pays.set(t.id, known);
      }
      return known.pay;
    };

    const steps = opts.steps ?? (buyer ? AWAY_BUY_STEPS : 1);
    let time = opts.carry?.ms ?? 0;
    let draws = 0;
    const cameBack = Date.now();
    for (let i = 0; i < steps; i++) {
      // (Double speed from Today's Push may run out part of the way through.)
      time += pushTime(state, cameBack - (wallMs * (steps - 1 - i)) / steps, wallMs / steps);
      const interval = baseIntervalMs(state);
      const ticks = Math.floor(time / interval);
      if (ticks > 0) {
        time -= ticks * interval;
        // Skeleton Crew (challenge) keeps the other tables closed.
        const open = state.tables.filter((t) => !trialTableClosed(state, t.id));
        const made = open.map((t) => payPerDeck(t) * t.lines.length * tablePace(state, t, false) * ticks);
        const total = made.reduce((a, b) => a + b, 0);
        const paid = Math.min(total, cashCap - out.earnings);
        out.uncapped += total;
        out.earnings += paid;
        const dealt = ticks * open.reduce((n, t) => n + t.lines.length * tablePace(state, t, false), 0);
        out.simulated += dealt;
        draws += bookDraws(state, dealt);
        state.cash += paid;
        if (total > 0) open.forEach((t, j) => { t.earned += made[j]! * (paid / total); });
      }
      buyer?.shop();
    }
    if (opts.carry) opts.carry.ms = time;
    if (!opts.noHands) {
      countHands(state, out.simulated);
      ({ hands: out.hands, rounds: out.rounds } = fillBook(state, draws, awayRounds(state)));
    }
    out.unique = addShuffles(state.shuffleArchive, out.simulated);
    out.bought = buyer?.bought() ?? null;

    state.stats.runMoney += out.earnings;
    state.stats.lifetimeMoney += out.earnings;
    noteAwayCash(state, out.earnings);
    state.stats.totalShuffles += out.simulated;
    for (const set of [state.daily, state.weekly]) set.baseline.totalShuffles += out.simulated;
    this._updateLeaderboards(true);

    // The totals above can finish an achievement, once Be Back Soon is earned
    // (awayHold.ts). The engine is muted meanwhile (main.ts): the tiers are listed in the Welcome Back window.
    endTrip?.(out.earnings);
    state.markChanged();
    for (const [id, toTier] of Object.entries(state.achievementTiers)) {
      const fromTier = tiersBefore[id] ?? 0;
      if (toTier > fromTier) out.achievementsEarned.push({ id, fromTier, toTier });
    }
    return out;
  }

  /** What one deck on a table pays on average, from decks dealt on the side
   *  for about `ms` (and at least AWAY_SAMPLE_DECKS). Changes nothing. */
  private _samplePay(table: TableState, ctx: TickContext, ms: number, least = AWAY_SAMPLE_DECKS): number {
    const opts = this._detectOptions(ctx, table, 1);
    const deck = new Deck();
    const t0 = perfNow();
    let total = 0;
    let n = 0;
    while (n < least || perfNow() - t0 < ms) {
      deck.shuffle();
      total += this.state.handDetector.detect(deck.cards, opts).totalScore;
      n++;
    }
    return total / n;
  }

  /** What Auto-Shuffle makes in a minute, with every table as it is now. */
  autoPayPerMinute(): number {
    const { state } = this;
    const ctx: TickContext = { ...this._tickContext(false), bonus: bonusPayMult(state), rush: 1 };
    const each = state.tables.reduce((sum, t) => sum + this._samplePay(t, ctx, 0, 250) * t.lines.length, 0);
    return (each * 60_000) / baseIntervalMs(state);
  }

  /** What one deck on the first table pays, leaving out the luckiest few. */
  plainDeckPay(decks = 2_000): number {
    const opts = this._detectOptions(this._tickContext(false), this.state.tables[0]!, 1);
    const deck = new Deck();
    const pays: number[] = [];
    for (let i = 0; i < decks; i++) {
      deck.shuffle();
      pays.push(this.state.handDetector.detect(deck.cards, opts).totalScore);
    }
    const kept = pays.sort((a, b) => a - b).slice(0, Math.ceil(decks * 0.98));
    return kept.reduce((a, b) => a + b, 0) / kept.length;
  }

}

function pickBestHighlight(
  highlighted: Record<number, HighlightedCard>,
): HighlightedCard | null {
  const HAND_RANK: Record<string, number> = {
    'Royal Flush': 10,
    'Straight Flush': 9,
    'Four of a Kind': 8,
    'Full House': 7,
    'Flush': 6,
    'Straight': 5,
    'Three of a Kind': 4,
    'Two Pair': 3,
    'One Pair': 2,
    'High Card': 1,
  };
  let best: HighlightedCard | null = null;
  for (const h of Object.values(highlighted)) {
    if (!best || (HAND_RANK[h.handType] ?? 0) > (HAND_RANK[best.handType] ?? 0)) {
      best = h;
    }
  }
  return best;
}

function pickBestHandType(highlighted: Record<number, HighlightedCard>): HandType {
  const best = pickBestHighlight(highlighted);
  return best?.handType ?? 'High Card';
}

/**
 * Next-tier mapping used by the Wild Pip consumable. Mostly mirrors the
 * standard hand hierarchy but jumps Flush → Straight Flush (skipping Full
 * House) since Flushes are sticky to suit and a Full House would require
 * unrelated card swaps. Royal Flush is its own ceiling — callers handle
 * the "RF in, RF out" bonus separately.
 */
function nextHandTier(t: HandType): HandType {
  switch (t) {
    case 'High Card':       return 'One Pair';
    case 'One Pair':        return 'Two Pair';
    case 'Two Pair':        return 'Three of a Kind';
    case 'Three of a Kind': return 'Full House';
    case 'Straight':        return 'Flush';
    case 'Flush':           return 'Straight Flush';
    case 'Full House':      return 'Four of a Kind';
    case 'Four of a Kind':  return 'Straight Flush';
    case 'Straight Flush':  return 'Royal Flush';
    case 'Royal Flush':     return 'Royal Flush';
    default:                return 'One Pair';
  }
}

// Keep ScoredHand exported via re-import path for downstream consumers.
export type { ScoredHand };
// Re-export the combo multiplier function for UI use.
export { computeMultiplier as comboMultiplier };
// Suppress unused — these are exported for downstream UI panels
void MOMENTS as unknown as MomentId;
