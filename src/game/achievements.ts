/** Achievement engine — all progress comes from the GameState. */
import { FEATURES } from './features';
import type { Suit } from '../core/types';
import type { GameState } from './state';
import { SET_IDS, SET_TUNING } from './sets';
import { chainSpeed, chainStepText } from './combo';
import { bonusText, flushMasterDollars } from './achievementBonuses';

export interface AchievementProgress {
  current: number;
  target: number;
  /** Current tier (1-indexed); 0 if not yet tier 1. */
  tier: number;
  /** Total number of tiers. */
  totalTiers: number;
  complete: boolean;
}

export type AchievementCategory = 'progress' | 'moment';
/** Visual grouping shown in the Achievements panel. */
export type AchievementGroup = 'general' | 'hand' | 'flush' | 'set' | 'moment' | 'casino' | 'staff';

export interface AchievementDef {
  id: string;
  name: string;
  /**
   * Goal text shown when the player is *working toward* tier `tier+1`.
   * Always forward-looking — when invoked with the achieved tier it
   * returns the next objective, e.g. `describe(1)` for Shuffle Master
   * returns "Shuffle 8,500 times". When `tier >= totalTiers` the panel
   * uses the "complete" badge instead and skips this.
   */
  describe: (tier: number) => string;
  tiers: number[];
  /** Reward unlocked at the given tier (1-indexed). */
  rewardHint: (tier: number) => string;
  /** Optional category — defaults to 'progress'. */
  category?: AchievementCategory;
  /** Visual grouping for the Achievements panel. Default 'general'. */
  group?: AchievementGroup;
  /** Optional emblem rendered in the card header. */
  emblem?: string;
  /** Short noun describing the metric (used in tooltips / a11y). */
  metric?: string;
  /**
   * CSS color expression used as the card's accent tint — drives the
   * emblem color, radial wash, pip color, and "NEXT" chip label.
   * Defaults to the group-level tint in CSS. Use a CSS variable for
   * theme support, e.g. `'var(--accent-sky)'`.
   */
  accent?: string;
}

/** Small helper: format the target as a goal string per def. */
function fmtGoal(n: number): string {
  return n.toLocaleString('en-US');
}
function fmtMoneyGoal(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000)     return `$${(n / 1_000_000).toFixed(0)}M`;
  if (n >= 1_000)         return `$${(n / 1_000).toFixed(0)}K`;
  return `$${n}`;
}

/** ================= Tier-based achievement definitions ================= */

/** Flushes of one suit. Suit Master needs tier 1 of all four. */
const FLUSH_MASTER_TIERS = [SET_TUNING.suitMasterFlushes, 5_000, 25_000];

export const ACHIEVEMENTS: Readonly<Record<string, AchievementDef>> = Object.freeze({
  shuffle_master: {
    id: 'shuffle_master',
    name: 'Shuffle Master',
    emblem: '♻',
    group: 'general',
    accent: 'var(--accent-sky)',
    metric: 'shuffles',
    // 10 tiers, each adds +5 to maxLines. With initialMaxLines = 1
    // (the player can buy ONE deck before any tier), reaching T10 caps
    // the cap at 1 + 50 = 51 buyable extras → 52 total decks owned,
    // which is exactly the Casino formation threshold.
    // Earlier tiers stay paced for the first 30 minutes of play; later
    // tiers stretch out into a real mid-to-late-game grind so reaching
    // 52 decks feels earned.
    // Retuned Oct 2026 so 52 decks a table (T10) lands ~6h in, with the
    // 12th table (was T10 at 30M ≈ 15h+).
    tiers: [100, 3_000, 12_000, 40_000, 120_000, 300_000, 600_000, 1_200_000, 2_400_000, 4_500_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.shuffle_master.tiers;
      if (t >= tiers.length) return 'Mastered — tables can hold 52 decks.';
      return `Shuffle ${fmtGoal(tiers[t]!)} times`;
    },
    rewardHint: (t) =>
      t === 10
        ? `Max decks +5 · tables can reach 52 and be upgraded`
        : `Max decks +5`,
  },
  line_collector: {
    id: 'line_collector',
    name: 'Line Collector',
    emblem: '♦',
    group: 'general',
    accent: 'var(--accent-warm)',
    metric: 'lines bought',
    tiers: [5, 8, 15, 30],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.line_collector.tiers;
      if (t >= tiers.length) return 'Mastered — every line owned.';
      return `Own ${tiers[t]!} total lines bought`;
    },
    rewardHint: (t) => t <= 1 ? 'Unlocks Multi-Hand' : '+1 bonus hand per deck',
  },
  rich_player: {
    id: 'rich_player',
    name: 'Rich Player',
    emblem: '$',
    group: 'general',
    accent: 'var(--accent-gold)',
    metric: 'lifetime $',
    tiers: [1_000_000, 25_000_000, 250_000_000, 1_500_000_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.rich_player.tiers;
      if (t >= tiers.length) return 'Mastered — the house is yours.';
      return `Earn ${fmtMoneyGoal(tiers[t]!)} lifetime`;
    },
    rewardHint: (t) => `${bonusText('rich_player', t)} all payouts`,
  },
  money_bags: {
    id: 'money_bags',
    name: 'Money Bags',
    emblem: '💰',
    group: 'general',
    accent: 'var(--accent-gold)',
    metric: 'lifetime $',
    tiers: [10_000_000],
    describe: (t) => t >= 1 ? 'Mastered.' : 'Reach $10M lifetime earnings',
    rewardHint: () => 'Brag rights',
  },
  unique_finder: {
    id: 'unique_finder',
    name: 'Unique Finder',
    emblem: '⚇',
    group: 'general',
    accent: 'var(--accent-teal)',
    metric: 'unique shuffles',
    tiers: [2_500, 25_000, 250_000, 2_500_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.unique_finder.tiers;
      if (t >= tiers.length) return 'Mastered — every shuffle a first.';
      return `Find ${fmtGoal(tiers[t]!)} unique shuffles`;
    },
    rewardHint: (t) => `${bonusText('unique_finder', t)} all payouts`,
  },
  combo_chainer: {
    id: 'combo_chainer',
    name: 'Combo Chainer',
    emblem: '⚡',
    group: 'general',
    accent: 'var(--accent-crimson)',
    metric: 'manual combo',
    tiers: [10, 50, 100, 250],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.combo_chainer.tiers;
      if (t >= tiers.length) return 'Mastered — combo machine.';
      return `Reach a ${tiers[t]!}-shuffle manual combo`;
    },
    rewardHint: (t) => t === 0 ? 'Combo ribbon in HUD' : `+${5 * t}% manual combo cap`,
  },
  chain_keeper: {
    id: 'chain_keeper',
    name: 'Chain Keeper',
    emblem: '⛓',
    group: 'general',
    accent: 'var(--accent-crimson)',
    metric: 'seconds at max',
    // Seconds, in one go (state.combo.bestHold).
    tiers: [60, 120, 300],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.chain_keeper.tiers;
      if (t >= tiers.length) return 'Mastered — the chain never breaks.';
      const min = tiers[t]! / 60;
      return `Hold your shuffle chain at its max for ${min} minute${min === 1 ? '' : 's'} without letting it fall`;
    },
    rewardHint: (t) => `Shuffle chain grows ${chainSpeed(t)}× as fast (+${chainStepText(chainSpeed(t))} per shuffle)`,
  },
  /**
   * Table-upgrade milestones — tier ladder makes table types pay more.
   * Stat source: `state.totalCharms()` (run-scoped — resets on prestige).
   */
  // ============ Floor staff (Floor Manager / Pit Boss) ============
  challenge_champion: {
    id: 'challenge_champion',
    name: 'Job Master',
    emblem: '◎',
    group: 'staff',
    accent: '#3fae73',
    metric: 'Pit Boss Jobs done',
    tiers: [3, 5, 10, 20, 50],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.challenge_champion.tiers;
      if (t >= tiers.length) return 'Mastered — the Pit Boss is out of ideas.';
      return `Finish ${tiers[t]!} Pit Boss Jobs`;
    },
    // (challengeCooldownMs in challenges.ts.)
    rewardHint: (t) => `A new Pit Boss Job every ${10 - t} minutes (was ${11 - t})`,
  },
  jackpot_baron: {
    id: 'jackpot_baron',
    name: 'Jackpot Baron',
    emblem: '$',
    group: 'staff',
    accent: '#ffd23a',
    metric: 'Biggest jackpot meter',
    tiers: [5_000_000_000],
    describe: (t) => t >= 1 ? 'Mastered — a five-billion-dollar pot.' : 'Let the jackpot build past $5B',
    rewardHint: () => 'Tables put 30% of every shuffle into the jackpot (was 15%)',
  },
  tip_collector: {
    id: 'tip_collector',
    name: 'Tip Collector',
    emblem: '🫙',
    group: 'staff',
    accent: '#f0c674',
    metric: 'Tip jars emptied',
    tiers: [100, 300, 750, 1500, 3000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.tip_collector.tiers;
      if (t >= tiers.length) return 'Mastered — the tippiest casino in town.';
      return `Empty ${tiers[t]!} tip jars`;
    },
    rewardHint: (t) => `Tip jars take in +${10 * t}% (was +${10 * (t - 1)}%)`,
  },
  hot_hands: {
    id: 'hot_hands',
    name: 'Hot Hands',
    emblem: '🔥',
    group: 'staff',
    accent: '#ff7a2a',
    metric: '10-second shuffle sprees at a hot table',
    tiers: [10, 25, 50],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.hot_hands.tiers;
      if (t >= tiers.length) return 'Mastered — too hot to handle.';
      return `At a hot table, shuffle by hand non-stop for 10 seconds, ${tiers[t]!} times`;
    },
    rewardHint: (t) => `Hot tables pay ×2 for ${30 + 10 * t}s (was ${30 + 10 * (t - 1)}s)`,
  },

  casino_owner: {
    id: 'casino_owner',
    name: 'Casino Owner',
    emblem: '🏛',
    group: 'casino',
    accent: 'var(--accent-gold)',
    metric: 'Table upgrades (this run)',
    tiers: [1, 3, 5, 10],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.casino_owner.tiers;
      if (t >= tiers.length) return 'Mastered — a fully upgraded floor this run.';
      return `Upgrade tables ${tiers[t]!} time${tiers[t]! === 1 ? '' : 's'} in a single run`;
    },
    rewardHint: (t) =>
      t === 1 ? 'Brag rights · first table upgrade' :
      t === 2 ? '+10% to every table type\'s bonus' :
      t === 3 ? '+20% to every table type\'s bonus' :
      `+30% to every table type's bonus · ★ MAX`,
  },
  /**
   * One-shot badge for buying Auto-Shuffle. (It used to unlock Daily Hands;
   * missions are now on from the start.)
   */
  cashed_out: {
    id: 'cashed_out',
    name: 'Cashed Out',
    emblem: '♛',
    group: 'general',
    accent: 'var(--accent-gold)',
    metric: 'cash-outs',
    tiers: [1],
    describe: (t) => t >= 1 ? 'You closed one casino and opened a better one.' : 'Cash out for the first time',
    rewardHint: () => 'Your first platinum chip',
  },
  /** Until it's earned, time away counts for no achievement (awayHold.ts). */
  be_back_soon: {
    id: 'be_back_soon',
    name: 'Be Back Soon',
    emblem: '☾',
    group: 'general',
    accent: 'var(--accent-sky)',
    metric: 'cash while away',
    tiers: [100_000_000],
    describe: (t) => t >= 1 ? 'The casino runs just fine without you.' : `Collect ${fmtMoneyGoal(ACHIEVEMENTS.be_back_soon.tiers[0]!)} made while you're away`,
    rewardHint: () => 'Achievements finish while you\'re away too, and all you missed counts',
  },
  daily_grind: {
    id: 'daily_grind',
    name: 'Daily Grind',
    emblem: '☼',
    group: 'general',
    accent: 'var(--accent-sage)',
    metric: 'auto-shuffle',
    tiers: [1],
    describe: (t) => t >= 1 ? 'Mastered — daily routine engaged.' : 'Buy the Auto-Shuffle upgrade',
    rewardHint: () => 'Auto-Shuffle in the house',
  },

  // ============ Hand Mastery ============
  pair_master: {
    id: 'pair_master',
    name: 'Pair Master',
    emblem: 'P',
    group: 'hand',
    accent: 'var(--hand-one-pair)',
    metric: 'pairs',
    // Every hand trophy counts all the hands found in a deck, paid or not,
    // like the Hands tab. A deck holds about 20 pairs, 2.3 two pairs, 1
    // three of a kind, 0.19 straights, 0.07 full houses and 0.012 fours, so
    // goals differ by that much to come at a similar pace (docs v21).
    tiers: [20_000, 150_000, 850_000, 7_500_000, 70_000_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.pair_master.tiers;
      if (t >= tiers.length) return 'Mastered — pair sensei.';
      return `Find ${fmtGoal(tiers[t]!)} pairs`;
    },
    rewardHint: (t) => `${bonusText('pair_master', t)} One Pair value` + (FEATURES.chips ? ' · unlocks a chip booster' : ''),
  },
  two_pair_hunter: {
    id: 'two_pair_hunter',
    name: 'Double Trouble',
    emblem: '2P',
    group: 'hand',
    accent: 'var(--hand-two-pair)',
    metric: 'Two Pairs',
    tiers: [5_000, 25_000, 200_000, 2_000_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.two_pair_hunter.tiers;
      if (t >= tiers.length) return 'Mastered — always seeing double.';
      return `Find ${fmtGoal(tiers[t]!)} Two Pairs`;
    },
    rewardHint: (t) => `${bonusText('two_pair_hunter', t)} Two Pair value`,
  },
  three_kind_hunter: {
    id: 'three_kind_hunter',
    name: 'Hat Trick',
    emblem: '3',
    group: 'hand',
    accent: 'var(--hand-three)',
    metric: 'threes',
    tiers: [3_500, 25_000, 150_000, 1_200_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.three_kind_hunter.tiers;
      if (t >= tiers.length) return 'Mastered — three cheers.';
      return `Find ${fmtGoal(tiers[t]!)} Three-of-a-Kinds`;
    },
    rewardHint: (t) => `${bonusText('three_kind_hunter', t)} Three-of-a-Kind value`,
  },
  straight_shooter: {
    id: 'straight_shooter',
    name: 'Straight Shooter',
    emblem: '⇒',
    group: 'hand',
    accent: 'var(--hand-straight)',
    metric: 'straights',
    tiers: [1_000, 10_000, 100_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.straight_shooter.tiers;
      if (t >= tiers.length) return 'Mastered — every line a straight shot.';
      return `Find ${fmtGoal(tiers[t]!)} straights`;
    },
    rewardHint: (t) => `${bonusText('straight_shooter', t)} Straight value`,
  },
  full_house_hunter: {
    id: 'full_house_hunter',
    name: 'Full House Hunter',
    emblem: '⌂',
    group: 'hand',
    accent: 'var(--hand-full-house)',
    metric: 'Full Houses',
    tiers: [200, 2_500, 25_000, 250_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.full_house_hunter.tiers;
      if (t >= tiers.length) return 'Mastered — every room booked.';
      return `Find ${fmtGoal(tiers[t]!)} Full Houses`;
    },
    rewardHint: (t) => `${bonusText('full_house_hunter', t)} Full House value`,
  },
  four_kind_hunter: {
    id: 'four_kind_hunter',
    name: 'Quad Hunter',
    emblem: '4',
    group: 'hand',
    accent: 'var(--hand-four)',
    metric: 'Four of a Kinds',
    tiers: [75, 600, 6_000, 60_000],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.four_kind_hunter.tiers;
      if (t >= tiers.length) return 'Mastered — quads aplenty.';
      return `Find ${fmtGoal(tiers[t]!)} Four-of-a-Kinds`;
    },
    rewardHint: (t) => `${bonusText('four_kind_hunter', t)} Four-of-a-Kind value`,
  },
  straight_flush_hunter: {
    id: 'straight_flush_hunter',
    name: 'Razor Edge',
    emblem: '★',
    group: 'hand',
    accent: 'var(--hand-straight-flush)',
    metric: 'Straight Flushes',
    tiers: [1, 25, 250],
    describe: (t) => {
      const tiers = ACHIEVEMENTS.straight_flush_hunter.tiers;
      if (t >= tiers.length) return 'Mastered — sharp like a blade.';
      return t === 0 ? 'Land your first Straight Flush' : `Find ${tiers[t]!} Straight Flushes`;
    },
    rewardHint: (t) => `${bonusText('straight_flush_hunter', t)} Straight Flush value`,
  },
  royal_flush: {
    id: 'royal_flush',
    name: 'Royalty',
    emblem: '♛',
    group: 'hand',
    accent: 'var(--hand-royal)',
    metric: 'Royal Flushes',
    tiers: [1],
    describe: (t) => t >= 1 ? 'Mastered — crowned.' : 'Land your first Royal Flush',
    rewardHint: () => '$1,000,000 bounty',
  },

  // ============ Flush Masters (per suit) ============
  flush_master_spades: {
    id: 'flush_master_spades',
    name: 'Flush Master ♠',
    emblem: '♠',
    group: 'flush',
    accent: 'var(--accent-sky)',
    metric: 'Spade flushes',
    tiers: FLUSH_MASTER_TIERS,
    describe: (t) => t >= FLUSH_MASTER_TIERS.length ? 'Mastered.' : `Find ${fmtGoal(FLUSH_MASTER_TIERS[t]!)} Spade flushes`,
    rewardHint: (t) => `+$${flushMasterDollars(t)} per Spade flush`,
  },
  flush_master_hearts: {
    id: 'flush_master_hearts',
    name: 'Flush Master ♥',
    emblem: '♥',
    group: 'flush',
    accent: 'var(--accent-crimson)',
    metric: 'Heart flushes',
    tiers: FLUSH_MASTER_TIERS,
    describe: (t) => t >= FLUSH_MASTER_TIERS.length ? 'Mastered.' : `Find ${fmtGoal(FLUSH_MASTER_TIERS[t]!)} Heart flushes`,
    rewardHint: (t) => `+$${flushMasterDollars(t)} per Heart flush`,
  },
  flush_master_diamonds: {
    id: 'flush_master_diamonds',
    name: 'Flush Master ♦',
    emblem: '♦',
    group: 'flush',
    accent: 'var(--accent-red)',
    metric: 'Diamond flushes',
    tiers: FLUSH_MASTER_TIERS,
    describe: (t) => t >= FLUSH_MASTER_TIERS.length ? 'Mastered.' : `Find ${fmtGoal(FLUSH_MASTER_TIERS[t]!)} Diamond flushes`,
    rewardHint: (t) => `+$${flushMasterDollars(t)} per Diamond flush`,
  },
  flush_master_clubs: {
    id: 'flush_master_clubs',
    name: 'Flush Master ♣',
    emblem: '♣',
    group: 'flush',
    accent: 'var(--accent-sage)',
    metric: 'Club flushes',
    tiers: FLUSH_MASTER_TIERS,
    describe: (t) => t >= FLUSH_MASTER_TIERS.length ? 'Mastered.' : `Find ${fmtGoal(FLUSH_MASTER_TIERS[t]!)} Club flushes`,
    rewardHint: (t) => `+$${flushMasterDollars(t)} per Club flush`,
  },

  // ============ Set Bonuses (see sets.ts) ============
  // One tier each. The reward is permanent: it survives cash-outs, and a
  // Row Rebirth on the Royal Flush row doesn't take Royal Court away.
  [SET_IDS.suitMaster]: {
    id: SET_IDS.suitMaster,
    name: 'Suit Master',
    emblem: '❖',
    group: 'set',
    accent: 'var(--hand-flush)',
    metric: 'Flush Masters',
    tiers: [4],
    describe: (t) => t >= 1 ? 'Set complete — every suit mastered.' : 'Reach tier 1 of all four Flush Masters',
    rewardHint: () => `Flushes pay +${Math.round((SET_TUNING.suitMasterFlushMult - 1) * 100)}%`,
  },
  [SET_IDS.royalCourt]: {
    id: SET_IDS.royalCourt,
    name: 'Royal Court',
    emblem: '♛',
    group: 'set',
    accent: 'var(--hand-royal)',
    metric: 'Royal Flush upgrade tier',
    tiers: [SET_TUNING.royalCourtRowTier],
    describe: (t) => t >= 1 ? 'Set complete — the court is in session.' : `Take the Royal Flush Hand Upgrade to tier ${SET_TUNING.royalCourtRowTier}`,
    rewardHint: () => `Royal Flushes pay +${Math.round((SET_TUNING.royalCourtRoyalMult - 1) * 100)}% · best ones kept in the Archive`,
  },
  [SET_IDS.statistician]: {
    id: SET_IDS.statistician,
    name: 'Statistician',
    emblem: '∑',
    group: 'set',
    accent: 'var(--accent-teal)',
    metric: '% done',
    tiers: [100],
    describe: (t) => t >= 1
      ? 'Set complete — the numbers love you.'
      : `Find ${fmtGoal(SET_TUNING.statisticianUnique)} unique shuffles and shuffle ${fmtGoal(SET_TUNING.statisticianShuffles)} times`,
    rewardHint: () => `+${SET_TUNING.statisticianMultiHandTiers} Multi-Hand tier in the shop (past the old max)`,
  },
  // Chips are parked (FEATURES.chips): Coin Counter only shows while they're on.
  // Chips still accrue, so it's claimed as soon as they come back.
  ...(FEATURES.chips ? {
    [SET_IDS.coinCounter]: {
      id: SET_IDS.coinCounter,
      name: 'Coin Counter',
      emblem: '♟',
      group: 'set',
      accent: 'var(--accent-gold)',
      metric: 'lifetime chips',
      tiers: [SET_TUNING.coinCounterChips],
      describe: (t: number) => t >= 1 ? 'Set complete — every chip accounted for.' : `Earn ${fmtGoal(SET_TUNING.coinCounterChips)} chips lifetime`,
      rewardHint: () => `Chip drops +${Math.round((SET_TUNING.coinCounterDropMult - 1) * 100)}%`,
    },
  } : {}),
  [SET_IDS.comboKing]: {
    id: SET_IDS.comboKing,
    name: 'Combo King',
    emblem: '♚',
    group: 'set',
    accent: 'var(--accent-crimson)',
    metric: 'best manual combo',
    tiers: [SET_TUNING.comboKingChain],
    describe: (t) => t >= 1 ? 'Set complete — long live the chain.' : `Reach a ${SET_TUNING.comboKingChain.toLocaleString('en-US')}-shuffle manual combo`,
    rewardHint: () => 'A dropped shuffle chain slides back down at half the speed',
  },

  // ============ Rare Moments ============
  moment_pocket_aces: {
    id: 'moment_pocket_aces',
    name: 'Pocket Aces',
    emblem: 'A',
    group: 'moment',
    accent: 'var(--accent-gold)',
    metric: 'Pocket Aces',
    tiers: [1, 5, 25],
    category: 'moment',
    describe: (t) => {
      const tiers = ACHIEVEMENTS.moment_pocket_aces.tiers;
      if (t >= tiers.length) return 'Mastered.';
      return t === 0 ? 'Land Pocket Aces (4 aces up front)' : `Trigger Pocket Aces ${tiers[t]!} times`;
    },
    rewardHint: () => 'Brag rights',
  },
  moment_royale: {
    id: 'moment_royale',
    name: 'Royale With Cheese',
    emblem: '♛',
    group: 'moment',
    accent: 'var(--hand-royal)',
    metric: 'back-to-back Royals',
    tiers: [1, 5, 25],
    category: 'moment',
    describe: (t) => {
      const tiers = ACHIEVEMENTS.moment_royale.tiers;
      if (t >= tiers.length) return 'Mastered.';
      return t === 0 ? 'Two Royal Flushes within 8 seconds' : `Trigger Royale With Cheese ${tiers[t]!} times`;
    },
    rewardHint: () => 'Brag rights',
  },
  moment_rainbow: {
    id: 'moment_rainbow',
    name: 'Rainbow Sweep',
    emblem: '◧',
    group: 'moment',
    accent: 'var(--accent-plum)',
    metric: 'rainbow sweeps',
    tiers: [1, 5, 25],
    category: 'moment',
    describe: (t) => {
      const tiers = ACHIEVEMENTS.moment_rainbow.tiers;
      if (t >= tiers.length) return 'Mastered.';
      return t === 0 ? 'Flush of every suit on the same shuffle' : `Trigger Rainbow Sweep ${tiers[t]!} times`;
    },
    rewardHint: () => 'Brag rights',
  },
});

/** Ordered list of groups for UI rendering. */
export const ACHIEVEMENT_GROUPS: ReadonlyArray<{ id: AchievementGroup; title: string; blurb: string }> = Object.freeze([
  { id: 'general', title: 'General Progress', blurb: 'Core meta milestones — shuffles, lines, lifetime $.' },
  { id: 'hand',    title: 'Hand Mastery',     blurb: 'One for every hand. All the hands found in your decks count, and each tier makes that hand pay more.' },
  { id: 'flush',   title: 'Flush Masters',    blurb: 'Per-suit flush milestones. Each tier adds more dollars to that suit\'s flushes.' },
  { id: 'set',     title: 'Set Bonuses',      blurb: 'Finish a whole set of goals for a permanent bonus that stays with you for good.' },
  { id: 'casino',  title: 'Casino Floor',  blurb: 'Table-upgrade milestones. Track resets on angel prestige.' },
  { id: 'staff',   title: 'Floor Staff',   blurb: 'Pit Boss Jobs, the jackpot, tip jars and hot tables. Each tier makes that staff perk better.' },
  { id: 'moment',  title: 'Rare Moments',     blurb: 'Share-worthy one-in-a-million events.' },
]);

export interface ProgressInputs {
  /** Cash collected from trips away (state.away.cash). */
  awayCash?: number;
  totalShuffles: number;
  totalLinesBought: number;
  totalPairs: number;
  twoPairsFound: number;
  threeOfAKindsFound: number;
  flushesBySuit: Record<Suit, number>;
  royalFlushesFound: number;
  straightFlushesFound: number;
  fourOfAKindsFound: number;
  fullHousesFound: number;
  straightsFound: number;
  lifetimeMoney: number;
  /** Cumulative unique-shuffle count (state.shuffleArchive.uniqueCount). */
  uniqueShuffles?: number;
  /** Best manual combo this player has hit. */
  bestCombo?: number;
  /** Longest time the shuffle chain was kept at its cap, in ms (state.combo.bestHold). */
  bestHold?: number;
  /** Per-moment lifetime trigger counts (state.momentCounts). */
  momentCounts?: Record<string, number>;
  /** Whether the player has bought the Auto-Shuffle upgrade (for daily_grind). */
  autoShuffleUnlocked?: boolean;
  /** Number of Casinos owned this run (for casino_owner). */
  casinosOwned?: number;
  /** Times cashed out (state.angel.cashOuts, see setInputs). */
  cashOuts?: number;
  /** Floor-staff counters (see staffInputs). */
  challengesWon?: number;
  jackpotPeak?: number;
  tipJarsCollected?: number;
  hotSprees?: number;
  /** Set-bonus inputs (see setInputs). */
  royalRowTier?: number;
  chipsLifetime?: number;
  /** Tiers already claimed (state.achievementTiers). A tier once earned stays
   *  earned, even when a later update raises what it asks for. */
  claimedTiers?: Record<string, number>;
}

/** Hands found so far, for every ProgressInputs builder. */
export function handInputs(s: GameState): Pick<ProgressInputs, 'totalPairs' | 'twoPairsFound' | 'threeOfAKindsFound' | 'flushesBySuit'
  | 'royalFlushesFound' | 'straightFlushesFound' | 'fourOfAKindsFound' | 'fullHousesFound' | 'straightsFound'> {
  const st = s.stats;
  return {
    totalPairs: st.totalPairs,
    twoPairsFound: st.twoPairsFound,
    threeOfAKindsFound: st.threeOfAKindsFound,
    flushesBySuit: st.flushesBySuit,
    royalFlushesFound: st.royalFlushesFound,
    straightFlushesFound: st.straightFlushesFound,
    fourOfAKindsFound: st.fourOfAKindsFound,
    fullHousesFound: st.fullHousesFound,
    straightsFound: st.straightsFound,
  };
}

/** The floor-staff counters every ProgressInputs builder adds. */
export function staffInputs(s: GameState): Pick<ProgressInputs, 'challengesWon' | 'jackpotPeak' | 'tipJarsCollected' | 'hotSprees'> {
  return {
    challengesWon: s.pit.completed,
    jackpotPeak: s.pit.jackpotPeak,
    tipJarsCollected: s.tipJarsCollected,
    hotSprees: s.hotSprees,
  };
}

/** The set-bonus counters every ProgressInputs builder adds. */
export function setInputs(s: GameState): Pick<ProgressInputs, 'royalRowTier' | 'chipsLifetime' | 'cashOuts'> {
  return {
    royalRowTier: s.handUpgrades['royal_flush']?.tier ?? 0,
    chipsLifetime: s.chipShop.chipsLifetime,
    cashOuts: s.angel.cashOuts ?? 0,
  };
}

/** Every total as it stands. */
export function rawInputs(s: GameState): ProgressInputs {
  return {
    totalShuffles: s.stats.totalShuffles,
    totalLinesBought: s.stats.totalLinesBought,
    ...handInputs(s),
    lifetimeMoney: s.stats.lifetimeMoney,
    uniqueShuffles: s.shuffleArchive.uniqueCount,
    bestCombo: s.combo.bestChain,
    bestHold: s.combo.bestHold,
    momentCounts: s.momentCounts,
    autoShuffleUnlocked: s.shop.autoShuffleUnlocked,
    casinosOwned: s.totalCharms(),
    ...staffInputs(s),
    ...setInputs(s),
    awayCash: s.away.cash,
  };
}

/** Does time away count for achievements? */
export const awayCounts = (s: GameState): boolean => (s.achievementTiers['be_back_soon'] ?? 0) > 0;

/** What the achievements count: the totals, less what was done while away
 *  until Be Back Soon is earned (awayHold.ts). */
export function achievementInputs(s: GameState): ProgressInputs {
  const out = rawInputs(s);
  if (awayCounts(s)) return out;
  const less = (key: string, v: number): number => Math.max(0, v - (s.away.held[key] ?? 0));
  const nums = out as unknown as Record<string, number>;
  for (const key of Object.keys(s.away.held)) if (typeof nums[key] === 'number') nums[key] = less(key, nums[key]!);
  const f = out.flushesBySuit;
  out.flushesBySuit = {
    Spades: less('flush_Spades', f.Spades), Hearts: less('flush_Hearts', f.Hearts),
    Diamonds: less('flush_Diamonds', f.Diamonds), Clubs: less('flush_Clubs', f.Clubs),
  };
  return out;
}

export function progressFor(
  def: AchievementDef,
  inputs: ProgressInputs,
): AchievementProgress {
  const total = def.tiers.length;
  let current = 0;

  switch (def.id) {
    case 'shuffle_master': current = inputs.totalShuffles; break;
    case 'line_collector': current = inputs.totalLinesBought; break;
    case 'pair_master':    current = inputs.totalPairs; break;
    case 'two_pair_hunter':   current = inputs.twoPairsFound; break;
    case 'three_kind_hunter': current = inputs.threeOfAKindsFound; break;
    case 'flush_master_spades':   current = inputs.flushesBySuit.Spades; break;
    case 'flush_master_hearts':   current = inputs.flushesBySuit.Hearts; break;
    case 'flush_master_diamonds': current = inputs.flushesBySuit.Diamonds; break;
    case 'flush_master_clubs':    current = inputs.flushesBySuit.Clubs; break;
    case 'royal_flush':    current = inputs.royalFlushesFound > 0 ? 1 : 0; break;
    case 'money_bags':     current = inputs.lifetimeMoney; break;
    case 'straight_shooter': current = inputs.straightsFound; break;
    case 'full_house_hunter': current = inputs.fullHousesFound; break;
    case 'four_kind_hunter':  current = inputs.fourOfAKindsFound; break;
    case 'straight_flush_hunter': current = inputs.straightFlushesFound; break;
    case 'rich_player':    current = inputs.lifetimeMoney; break;
    case 'unique_finder':  current = inputs.uniqueShuffles ?? 0; break;
    case 'combo_chainer':  current = inputs.bestCombo ?? 0; break;
    case 'chain_keeper':   current = Math.floor((inputs.bestHold ?? 0) / 1000); break;
    case 'be_back_soon':   current = inputs.awayCash ?? 0; break;
    case 'cashed_out':     current = inputs.cashOuts ?? 0; break;
    case 'daily_grind':    current = inputs.autoShuffleUnlocked ? 1 : 0; break;
    case 'casino_owner':   current = inputs.casinosOwned ?? 0; break;
    case 'challenge_champion': current = inputs.challengesWon ?? 0; break;
    case 'jackpot_baron':      current = inputs.jackpotPeak ?? 0; break;
    case 'tip_collector':      current = inputs.tipJarsCollected ?? 0; break;
    case 'hot_hands':          current = inputs.hotSprees ?? 0; break;
    case SET_IDS.suitMaster:
      current = Object.values(inputs.flushesBySuit).filter((n) => n >= SET_TUNING.suitMasterFlushes).length;
      break;
    case SET_IDS.royalCourt:   current = inputs.royalRowTier ?? 0; break;
    case SET_IDS.statistician:
      current = Math.floor(50 * Math.min(1, (inputs.uniqueShuffles ?? 0) / SET_TUNING.statisticianUnique)
        + 50 * Math.min(1, inputs.totalShuffles / SET_TUNING.statisticianShuffles));
      break;
    case SET_IDS.coinCounter:  current = inputs.chipsLifetime ?? 0; break;
    case SET_IDS.comboKing:    current = inputs.bestCombo ?? 0; break;
    case 'moment_pocket_aces': current = inputs.momentCounts?.['pocket_aces'] ?? 0; break;
    case 'moment_royale':      current = inputs.momentCounts?.['royale_with_cheese'] ?? 0; break;
    case 'moment_rainbow':     current = inputs.momentCounts?.['rainbow'] ?? 0; break;
    default: current = 0;
  }

  let tier = 0;
  for (let i = 0; i < total; i++) {
    if (current >= def.tiers[i]!) tier = i + 1;
    else break;
  }
  // Casino Owner's card counts this run only, so it may drop back.
  if (def.id !== 'casino_owner') tier = Math.max(tier, Math.min(total, inputs.claimedTiers?.[def.id] ?? 0));
  const target = tier >= total ? def.tiers[total - 1]! : def.tiers[tier]!;
  return { current, target, tier, totalTiers: total, complete: tier >= total };
}
