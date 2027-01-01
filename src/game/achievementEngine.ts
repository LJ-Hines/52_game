import { ACHIEVEMENTS, progressFor, ProgressInputs, handInputs, staffInputs, setInputs } from './achievements';
import { SET_IDS, SET_TUNING } from './sets';
import { chainSpeed } from './combo';
import { bonusText, flushMasterDollars } from './achievementBonuses';

const pct = (mult: number): number => Math.round((mult - 1) * 100);
import { GameState } from './state';

/**
 * AchievementEngine — scans achievement progress after events,
 * auto-claims completed tiers, and applies their rewards.
 */
export class AchievementEngine {
  /**
   * When true, tier-up toasts are suppressed. The state mutation and
   * `achievement` event still fire so external listeners (offline catch-up,
   * UI animations) can react — but the in-engine toast is silenced.
   * Used during offline catch-up so the WelcomeBackModal can aggregate
   * earned tiers instead of unleashing a toast-storm.
   */
  silent = false;

  constructor(private readonly state: GameState) {}

  /** Call after any action that could change achievement progress. */
  checkAll(): void {
    // A bonus casino has a copy of the trophies: only the real one adds to them.
    if (this.state.bonusRun) return;
    const inputs = this._inputs();
    for (const def of Object.values(ACHIEVEMENTS)) {
      const prog = progressFor(def, inputs);
      const claimed = this.state.achievementTiers[def.id] ?? 0;
      if (prog.tier > claimed) {
        // Claim all newly-unlocked tiers in one go
        for (let t = claimed + 1; t <= prog.tier; t++) {
          this._applyTier(def.id, t);
          this.state.events.emit('achievement', { id: def.id, tier: t });
        }
        this.state.achievementTiers[def.id] = prog.tier;
      }
    }
  }

  private _inputs(): ProgressInputs {
    const s = this.state;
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
    };
  }

  /** Emit a success toast only if not in silent (offline-catchup) mode. */
  private _toast(message: string): void {
    if (this.silent) return;
    this.state.events.emit('toast', { message, variant: 'success' });
  }

  /** Apply the reward for hitting a given tier. */
  private _applyTier(id: string, tier: number): void {
    const s = this.state;
    switch (id) {
      case 'shuffle_master':
        // maxLines is derived from achievementTiers (see GameState.maxLines
        // getter) — no field mutation needed here.
        this._toast(tier === 10
          ? `SHUFFLE MASTER TIER 10 — tables can now reach 52 decks`
          : `SHUFFLE MASTER TIER ${tier} — max decks +5`);
        break;
      case 'line_collector':
        // Tier 1 unlocks Multi-Hand in the shop (the first upgrade is bought,
        // not given). Tiers 2–4 add a bonus hand per deck (handsPerLineLimit).
        this._toast(tier === 1
          ? 'LINE COLLECTOR TIER 1 — Multi-Hand unlocked (beside BUY DECK and in the Shop)'
          : `LINE COLLECTOR TIER ${tier} — +1 bonus hand per deck`);
        break;
      case 'pair_master':
        this._toast(`PAIR MASTER TIER ${tier} — pairs pay ${bonusText('pair_master', tier)}`);
        break;
      case 'two_pair_hunter':
        this._toast(`DOUBLE TROUBLE TIER ${tier} — Two Pairs pay ${bonusText('two_pair_hunter', tier)}`);
        break;
      case 'three_kind_hunter':
        this._toast(`HAT TRICK TIER ${tier} — Three of a Kinds pay ${bonusText('three_kind_hunter', tier)}`);
        break;
      case 'flush_master_spades':
        s.flushMaster.Spades.completed = true;
        this._toast(`FLUSH MASTER ♠ TIER ${tier} — +$${flushMasterDollars(tier)} per spade flush`);
        break;
      case 'flush_master_hearts':
        s.flushMaster.Hearts.completed = true;
        this._toast(`FLUSH MASTER ♥ TIER ${tier} — +$${flushMasterDollars(tier)} per heart flush`);
        break;
      case 'flush_master_diamonds':
        s.flushMaster.Diamonds.completed = true;
        this._toast(`FLUSH MASTER ♦ TIER ${tier} — +$${flushMasterDollars(tier)} per diamond flush`);
        break;
      case 'flush_master_clubs':
        s.flushMaster.Clubs.completed = true;
        this._toast(`FLUSH MASTER ♣ TIER ${tier} — +$${flushMasterDollars(tier)} per club flush`);
        break;
      case 'royal_flush':
        if (!s.royalFlushRewardClaimed) {
          s.royalFlushRewardClaimed = true;
          s.cash += 1_000_000;
          s.stats.runMoney += 1_000_000;
          s.stats.lifetimeMoney += 1_000_000;
          this._toast(`ROYAL FLUSH! +$1,000,000 bounty`);
        }
        break;
      case 'chain_keeper':
        this._toast(`CHAIN KEEPER TIER ${tier} — your shuffle chain now grows ${chainSpeed(tier)}× as fast`);
        break;
      case 'money_bags':
        this._toast(`MONEY BAGS — $10M lifetime`);
        break;
      case 'cashed_out':
        this._toast('CASHED OUT — your first platinum chip! Spend it in the Talent Ledger');
        break;
      case 'daily_grind':
        this._toast(`DAILY GRIND — Daily Hands unlocked! Check your sidebar.`);
        break;
      case 'casino_owner':
        this._toast(tier === 1
          ? `CASINO OWNER — your first table upgrade!`
          : `CASINO OWNER TIER ${tier} — every table type pays more`);
        break;
      case 'straight_shooter':
        this._toast(`STRAIGHT SHOOTER TIER ${tier} — straights pay ${bonusText('straight_shooter', tier)}`);
        break;
      case 'full_house_hunter':
        this._toast(`FULL HOUSE HUNTER TIER ${tier} — Full Houses pay ${bonusText('full_house_hunter', tier)}`);
        break;
      case 'four_kind_hunter':
        this._toast(`QUAD HUNTER TIER ${tier} — Four of a Kinds pay ${bonusText('four_kind_hunter', tier)}`);
        break;
      case 'straight_flush_hunter':
        this._toast(`RAZOR EDGE TIER ${tier} — Straight Flushes pay ${bonusText('straight_flush_hunter', tier)}`);
        break;
      case 'rich_player':
        this._toast(`RICH PLAYER TIER ${tier} — all payouts ${bonusText('rich_player', tier)}`);
        break;
      case 'unique_finder':
        this._toast(`UNIQUE FINDER TIER ${tier} — all payouts ${bonusText('unique_finder', tier)}`);
        break;
      case 'challenge_champion':
        this._toast(`JOB MASTER TIER ${tier} — Pit Boss break now ${(5 * 60 - 30 * tier)}s`);
        break;
      case 'jackpot_baron':
        this._toast('JACKPOT BARON — tables now put 30% of every shuffle into the jackpot');
        break;
      case 'tip_collector':
        this._toast(`TIP COLLECTOR TIER ${tier} — tip jars take in +${10 * tier}%`);
        break;
      case 'hot_hands':
        this._toast(`HOT HANDS TIER ${tier} — hot tables pay ×2 for ${30 + 10 * tier}s`);
        break;
      case SET_IDS.suitMaster:
        this._toast(`SET COMPLETE: SUIT MASTER — flushes pay +${pct(SET_TUNING.suitMasterFlushMult)}%`);
        break;
      case SET_IDS.royalCourt:
        this._toast(`SET COMPLETE: ROYAL COURT — Royal Flushes pay +${pct(SET_TUNING.royalCourtRoyalMult)}% and the best are kept in the Archive`);
        break;
      case SET_IDS.statistician:
        this._toast('SET COMPLETE: STATISTICIAN — one more Multi-Hand tier in the shop');
        break;
      case SET_IDS.coinCounter:
        this._toast(`SET COMPLETE: COIN COUNTER — chip drops +${pct(SET_TUNING.coinCounterDropMult)}%`);
        break;
      case SET_IDS.comboKing:
        this._toast('SET COMPLETE: COMBO KING — a dropped chain slides back at half the speed');
        break;
      default:
        break;
    }
  }
}
