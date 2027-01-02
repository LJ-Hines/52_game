/**
 * Purchase handlers — centralize all shop transactions so UI just calls
 * `purchase.buyLine()` etc. Each returns true on success.
 */
import { STAFF_ROLES, VALET, staffRuledOut, valetCost, visitorsOpen } from './visitors';
import { ruleBlocksMultiHand, ruleDeckPrice, ruleOn, ruleReason, ruleTableCap, startMultiHand } from './houseRules';
import { BONUS_TABLES, bonusPrice, bonusStartHands, handicapOn } from './bonusRun';
import { submitRunEnd } from './onlineLeaderboard';
import { LUCKY_SLOT_UPGRADES, luckyExtra, luckySlotCost, luckySlots } from './challenges';
import { maxMultiHandTier } from './sets';
import { planBuyAll } from './buyAll';
import { noteGuideSteps } from './guide';
import { TIP_JAR, claimHot, tipJarCost } from './floorManager';
import { markIntroSeen } from './intros';
import { RUSH_UPGRADES, rushUnlocked, rushUpgradeCost, type RushUpgradeId } from './rushHour';
import { chainStepOf } from './comboLapse';
import { GameState } from './state';
import {
  ECONOMY,
  multiHandCost,
  speedUpgradeCost,
  nightSafeCost,
} from './economy';
import {
  ANGEL_UPGRADES,
  talentOpen, talentRoute, perkLevel, stepDeckPrice, type TalentRoute,
  TALENT_RESET_FEE,
  talentNeeds,
  angelUpgradeCost,
  tableUpgradesOpen,
} from './angelPrestige';
import { tableCapHint, tableUpgradeHint } from './mysteries';
import {
  CONSUMABLES,
  type ConsumableId,
  costFor,
} from './consumables';
import { FEATURES } from './features';
import {
  HAND_BOOSTERS,
  type HandBoosterId,
  ROW_REBIRTH_COST,
  COMBO_INSURANCE_COST,
  COMBO_INSURANCE_MAX,
  ARCHIVE_CAP_BONUS_COST,
  ARCHIVE_CAP_BONUS_PER_PURCHASE,
  PREMIUM_THEME_COST,
} from './chipShop';
import { rebirthRow as doRebirthRow, getRowDef } from './handUpgrades';
import {
  shopUnlockState,
  type ShopUnlockId,
} from './shopUnlocks';
import { CASINO_BONUSES, tableTypeName, tableTypeText, timesText, type CasinoBonusType } from './casinos';
import {
  TABLE_DECK_COUNT,
  TABLE_SLOT_COUNT,
  tableUpgradeCost,
  newTableCost,
  tableDeckPrice,
  tableDeckPriceMult,
  tableHandPriceMult,
  PAYOUT_LEVELS, TABLE_TUNING,
  CHALLENGE_TABLES,
} from './tables';
import { Deck } from '../core/Deck';
import { makeTable, payoutMult, type TableDoubler, type TableState } from './state';
import { PUSH, openPush } from './dailyPush';
import { TALENT, has, onDecksBought, onLearned, planPayout } from './talentFx';

/** Which shop unlock gates each payout upgrade. */
export const DOUBLER_GATE: Record<TableDoubler, 'flush_2x' | 'straight_2x' | 'full_house_2x'> = {
  Flush: 'flush_2x',
  Straight: 'straight_2x',
  'Full House': 'full_house_2x',
};

export class Purchases {
  constructor(private readonly state: GameState) {}

  canBuyLine(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    // Each table has its own price ladder, scaled up for every table
    // opened before it and for every upgrade it's had (see TABLE_TUNING).
    const cost = this.deckCost();
    if (st.lines.length > st.maxLines) {
      const smTier = st.achievementTiers['shuffle_master'] ?? 0;
      const reason = ruleOn(st, 'short_stack') ? ruleReason(st) : smTier === 0
        ? 'Earn Shuffle Master tier 1 (100 shuffles) to unlock more decks'
        : 'Deck cap reached — raise Shuffle Master tier';
      return { ok: false, cost, reason };
    }
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }

  /** Price of the next deck on a table (or of the one after `decks` decks). */
  deckCost(tableId = this.state.activeTableId, decks?: number): number {
    const st = this.state;
    const ordinal = Math.max(0, st.tables.findIndex((t) => t.id === tableId));
    const t = st.tables[ordinal] ?? st.activeTable;
    return Math.ceil(tableDeckPrice(ordinal, decks ?? t.lines.length, !st.bonusRun, !st.shop.autoShuffleUnlocked) * tableDeckPriceMult(0, t.charms.length)
      * (tableUpgradesOpen(st.angel.levels) ? TABLE_TUNING.upgradedDeckPrice : 1) * stepDeckPrice(st.angel.levels) * ruleDeckPrice(st));
  }

  buyLine(): boolean {
    const check = this.canBuyLine();
    if (!check.ok) return false;
    const st = this.state;
    st.cash -= check.cost;
    st.stats.totalLinesBought += 1;
    st.addLine();
    onDecksBought(st, st.activeTable, check.cost);
    st.events.emit('purchase', { kind: 'line', cost: check.cost, tableId: st.activeTableId });
    st.markChanged();
    return true;
  }

  /** Rush Hour shop upgrades (Crowd Pleaser / Late License / Word of Mouth).
   *  Locked until the Floor Manager opens popularity. */
  canBuyRush(id: RushUpgradeId): { ok: boolean; cost: number; maxed: boolean; locked: boolean } {
    const st = this.state;
    const lvl = st.rush.levels[id];
    const maxed = lvl >= RUSH_UPGRADES[id].max;
    const cost = rushUpgradeCost(id, Math.min(lvl, RUSH_UPGRADES[id].max - 1));
    const locked = !rushUnlocked(st);
    return { ok: !locked && !maxed && st.cash >= cost, cost, maxed, locked };
  }
  buyRush(id: RushUpgradeId): boolean {
    const c = this.canBuyRush(id);
    if (!c.ok) return false;
    const st = this.state;
    st.cash -= c.cost;
    st.rush.levels[id] += 1;
    st.events.emit('purchase', { kind: `rush_${id}`, cost: c.cost });
    st.markChanged();
    return true;
  }

  /** Table ordinal (0 = first table) — later tables' per-table upgrades
   *  cost more, on the same ×deckPriceStep ladder as their decks. */
  private ordinal(tableId: number): number {
    return Math.max(0, this.state.tables.findIndex((t) => t.id === tableId));
  }

  /** Multi-Hand is per table: each table buys its own tiers. */
  multiHandCostFor(tableId: number = this.state.activeTableId, tier?: number): number {
    const t = this.state.tableById(tableId) ?? this.state.activeTable;
    return Math.ceil(multiHandCost(tier ?? t.multiHand) * tableHandPriceMult(this.ordinal(t.id), !this.state.bonusRun));
  }
  canBuyMultiHand(tableId: number = this.state.activeTableId): { ok: boolean; cost: number; reason?: string; locked?: boolean } {
    const st = this.state;
    const t = st.tableById(tableId) ?? st.activeTable;
    if (ruleBlocksMultiHand(st)) return { ok: false, cost: this.multiHandCostFor(t.id), reason: ruleReason(st), locked: true };
    if (t.multiHand >= maxMultiHandTier(st)) {
      return { ok: false, cost: 0, reason: 'Max tier reached' };
    }
    const cost = this.multiHandCostFor(t.id);
    const unlock = shopUnlockState(st, 'multi_hand');
    if (!unlock.ok) return { ok: false, cost, reason: unlock.reason, locked: true };
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  buyMultiHand(tableId: number = this.state.activeTableId): boolean {
    const check = this.canBuyMultiHand(tableId);
    if (!check.ok) return false;
    const st = this.state;
    const t = st.tableById(tableId) ?? st.activeTable;
    st.cash -= check.cost;
    t.multiHand += 1;
    st.events.emit('purchase', { kind: 'multi_hand', cost: check.cost, tableId: t.id });
    st.markChanged();
    return true;
  }

  canBuyAutoShuffle(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    if (st.shop.autoShuffleUnlocked) return { ok: false, cost: 0, reason: 'Already unlocked' };
    const cost = ECONOMY.autoShuffleUnlockPrice;
    if (handicapOn(st, 'no_auto')) return { ok: false, cost, reason: ruleReason(st) };
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  buyAutoShuffle(): boolean {
    const check = this.canBuyAutoShuffle();
    if (!check.ok) return false;
    const st = this.state;
    st.cash -= check.cost;
    st.shop.autoShuffleUnlocked = true;
    st.shop.autoShuffleEnabled = true;
    st.events.emit('purchase', { kind: 'auto_shuffle', cost: check.cost });
    st.markChanged();
    return true;
  }

  toggleAutoShuffle(): void {
    if (!this.state.shop.autoShuffleUnlocked) return;
    this.state.shop.autoShuffleEnabled = !this.state.shop.autoShuffleEnabled;
    this.state.markChanged();
  }

  canBuySpeed(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    if (!st.shop.autoShuffleUnlocked) {
      return { ok: false, cost: 0, reason: 'Unlock Auto-Shuffle first' };
    }
    const t = st.shop.autoShuffleSpeedTier;
    if (t >= ECONOMY.autoShuffleSpeedMaxTier) return { ok: false, cost: 0, reason: 'Max speed' };
    const cost = speedUpgradeCost(t);
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  buySpeed(): boolean {
    const check = this.canBuySpeed();
    if (!check.ok) return false;
    const st = this.state;
    st.cash -= check.cost;
    st.shop.autoShuffleSpeedTier += 1;
    st.events.emit('purchase', { kind: 'speed', cost: check.cost });
    st.markChanged();
    return true;
  }

  /** Night Safe: raises how much cash a trip away can bring in. */
  canBuyNightSafe(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    const t = st.shop.nightSafeTier;
    if (t >= ECONOMY.nightSafeMaxTier) return { ok: false, cost: 0, reason: 'Max level' };
    const cost = nightSafeCost(t);
    if (!st.shop.autoShuffleUnlocked) return { ok: false, cost, reason: 'Unlock Auto-Shuffle first' };
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  buyNightSafe(): boolean {
    const check = this.canBuyNightSafe();
    if (!check.ok) return false;
    const st = this.state;
    st.cash -= check.cost;
    st.shop.nightSafeTier += 1;
    st.events.emit('purchase', { kind: 'night_safe', cost: check.cost });
    st.markChanged();
    return true;
  }

  /** Valet Parking: visitors come sooner. */
  canBuyValet(): { ok: boolean; cost: number; maxed: boolean; locked: boolean } {
    const st = this.state;
    const t = st.shop.valetTier;
    const maxed = t >= VALET.max;
    const cost = valetCost(Math.min(t, VALET.max - 1));
    const locked = !visitorsOpen(st);
    return { ok: !locked && !maxed && st.cash >= cost, cost, maxed, locked };
  }
  buyValet(): boolean {
    const c = this.canBuyValet();
    if (!c.ok) return false;
    const st = this.state;
    st.cash -= c.cost;
    st.shop.valetTier += 1;
    st.events.emit('purchase', { kind: 'valet', cost: c.cost });
    st.markChanged();
    return true;
  }

  /** Bigger Tip Jars: every table's jar holds more. Comes with the Floor Manager. */
  canBuyTipJar(): { ok: boolean; cost: number; maxed: boolean; locked: boolean } {
    const st = this.state;
    const t = st.shop.tipJarTier;
    const maxed = t >= TIP_JAR.max;
    const cost = tipJarCost(Math.min(t, TIP_JAR.max - 1));
    const locked = !st.staff.floor;
    return { ok: !locked && !maxed && st.cash >= cost, cost, maxed, locked };
  }
  buyTipJar(): boolean {
    const c = this.canBuyTipJar();
    if (!c.ok) return false;
    const st = this.state;
    st.cash -= c.cost;
    st.shop.tipJarTier += 1;
    markIntroSeen(st, 'tip_jar'); // found it without being told
    st.events.emit('purchase', { kind: 'tip_jar', cost: c.cost });
    st.markChanged();
    return true;
  }

  /** Payout upgrade: one hand per table (Flush, Straight OR Full House), raised
   *  level by level to ×2. The price of its next level. */
  doublerCostFor(hand: TableDoubler, tableId: number = this.state.activeTableId): number {
    // The three hands cost the same (they differ only in which one pays).
    const t = this.state.tableById(tableId);
    const level = t?.doubler === hand ? Math.min(t.doublerLevel, PAYOUT_LEVELS - 1) : 0;
    return Math.ceil(TABLE_TUNING.doublerBase * Math.pow(TABLE_TUNING.doublerStep, level) * tableDeckPriceMult(this.ordinal(tableId), 0));
  }
  canBuyDoubler(hand: TableDoubler, tableId: number = this.state.activeTableId): { ok: boolean; cost: number; reason?: string; locked?: boolean } {
    const st = this.state;
    const t = st.tableById(tableId) ?? st.activeTable;
    // Payout Plan's free level can still move to another hand.
    if (this.canSwitchPayout(t, hand)) return { ok: true, cost: 0 };
    if (t.doubler && t.doubler !== hand) return { ok: false, cost: 0, reason: `Table ${t.id} raises its ${t.doubler} payout` };
    if (t.doublerLevel >= PAYOUT_LEVELS) return { ok: false, cost: 0, reason: 'Max level' };
    const cost = this.doublerCostFor(hand, t.id);
    const unlock = shopUnlockState(st, DOUBLER_GATE[hand]);
    if (!unlock.ok) return { ok: false, cost, reason: unlock.reason, locked: true };
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  canSwitchPayout(t: TableState, hand: TableDoubler): boolean {
    return has(this.state, 'payout_plan') && t.doublerLevel === 1 && t.doubler !== null && t.doubler !== hand
      && shopUnlockState(this.state, DOUBLER_GATE[hand]).ok;
  }
  buyDoubler(hand: TableDoubler, tableId: number = this.state.activeTableId): boolean {
    const c = this.canBuyDoubler(hand, tableId);
    if (!c.ok) return false;
    const st = this.state;
    const t = st.tableById(tableId) ?? st.activeTable;
    st.cash -= c.cost;
    if (!t.doubler || t.doubler === hand) t.doublerLevel += 1;
    t.doubler = hand;
    st.events.emit('purchase', { kind: DOUBLER_GATE[hand], cost: c.cost, tableId: t.id });
    st.events.emit('toast', { message: `TABLE ${t.id} · ${hand.toUpperCase()} PAYS ${timesText(payoutMult(t, hand))}`, variant: 'success' });
    st.markChanged();
    return true;
  }

  /** Lucky Slot: one table holds one more Lucky Charm (up to +5 per table). */
  canBuyLuckySlot(tableId: number = this.state.activeTableId): { ok: boolean; cost: number; reason?: string; locked?: boolean } {
    const st = this.state;
    const n = luckyExtra(st, tableId);
    if (n >= LUCKY_SLOT_UPGRADES) return { ok: false, cost: 0, reason: 'All slots bought' };
    const cost = luckySlotCost(n);
    if (!st.staff.pit) return { ok: false, cost, reason: staffRuledOut(st, 'pit') ? ruleReason(st) : 'Hire the Pit Boss (6 tables)', locked: true };
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  buyLuckySlot(tableId: number = this.state.activeTableId): boolean {
    const c = this.canBuyLuckySlot(tableId);
    if (!c.ok) return false;
    const st = this.state;
    const t = st.tableById(tableId) ?? st.activeTable;
    st.cash -= c.cost;
    t.luckySlots += 1;
    st.events.emit('purchase', { kind: 'lucky_slot', cost: c.cost, tableId: t.id });
    st.events.emit('toast', { message: `♣ LUCKY SLOT · Table ${t.id} now holds ${luckySlots(st, t.id)} Lucky Charms`, variant: 'success' });
    st.markChanged();
    return true;
  }

  /** Buy All: decks, then Multi-Hand, as far as the cash goes
   *  (see buyAll.ts). One purchase event for the lot, so it saves and sounds once. */
  buyAllForTable(tableId: number = this.state.activeTableId): boolean {
    const st = this.state;
    const t = st.tableById(tableId) ?? st.activeTable;
    const plan = planBuyAll(st, this, t.id);
    if (!plan.count) return false;
    const have = t.lines.length;
    let decksCost = 0;
    for (let i = 0; i < plan.decks; i++) decksCost += this.deckCost(t.id, have + i);
    st.cash -= plan.cost;
    st.addDecks(t, plan.decks);
    st.stats.totalLinesBought += plan.decks;
    t.multiHand += plan.multiHand;
    if (plan.decks) onDecksBought(st, t, decksCost);
    st.events.emit('purchase', { kind: 'buy_all', cost: plan.cost, tableId: t.id });
    st.markChanged();
    return true;
  }

  /** Shuffle Chain: the manual combo (a little more per shuffle in a row). */
  canBuyCombo(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    const cost = ECONOMY.comboUnlockPrice;
    if (st.shop.comboUnlocked) return { ok: false, cost: 0, reason: 'Already owned' };
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  buyCombo(): boolean {
    const c = this.canBuyCombo();
    if (!c.ok) return false;
    this.state.cash -= c.cost;
    this.state.shop.comboUnlocked = true;
    this.state.events.emit('purchase', { kind: 'combo_unlock', cost: c.cost });
    this.state.events.emit('toast', { message: `⚡ SHUFFLE CHAIN UNLOCKED · shuffle within 3s for +${chainStepOf(this.state)} a shuffle`, variant: 'success' });
    this.state.markChanged();
    return true;
  }

  /** ================= Tables (casino floor) ================= */

  /** Buy the next table. Needs Auto-Shuffle (the floor itself is always open). */
  /** `locked`: every table the floor holds for now is open (More Tables). */
  canBuyTable(): { ok: boolean; cost: number; reason?: string; locked?: boolean } {
    const st = this.state;
    const cost = Math.ceil(newTableCost(st.tables.length) * bonusPrice(st));
    if (st.tables.length >= ruleTableCap(st)) return { ok: false, cost, reason: ruleReason(st), locked: true };
    if (!st.shop.autoShuffleUnlocked && !handicapOn(st, 'no_auto')) return { ok: false, cost, reason: 'Unlock Auto-Shuffle to buy more tables' };
    if (st.tables.length >= TABLE_SLOT_COUNT) return { ok: false, cost: 0, reason: 'The floor is full' };
    if (st.tables.length >= st.tableCap) return { ok: false, cost, reason: tableCapHint(st), locked: true };
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  buyTable(): boolean {
    const check = this.canBuyTable();
    if (!check.ok) return false;
    const st = this.state;
    st.cash -= check.cost;
    const used = new Set(st.tables.map((t) => t.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const id = Math.max(...st.tables.map((t) => t.id)) + 1;
    const table = makeTable(id, slot);
    const newest = st.tables[st.tables.length - 1]!;
    table.multiHand = Math.max(startMultiHand(st), bonusStartHands(st), has(st, 'hand_me_downs') && !ruleBlocksMultiHand(st) ? Math.floor(newest.multiHand / 2) : 0);
    planPayout(st, table);
    if (has(st, 'ribbon_cutting')) table.ribbonUntil = Date.now() + TALENT.ribbonMs;
    st.fillStartingDecks(table);
    // Auto-buy off everywhere stays off: the player is saving up.
    table.autoOff = st.tables.every((t) => t.autoOff);
    st.tables.push(table);
    if (st.tables.length >= CHALLENGE_TABLES && !st.bonusRun) st.challengesOpen = true;
    if (st.tables.length >= BONUS_TABLES && !st.bonusRun && !st.bonus.open) {
      st.bonus.open = true;
      st.events.emit('bonusRun', { phase: 'open' });
    }
    if (st.tables.length >= PUSH.tables) openPush(st);
    st.activeTableId = id;
    st.events.emit('purchase', { kind: 'table', cost: check.cost, tableId: id });
    st.events.emit('toast', { message: `TABLE ${id} OPENS ON THE FLOOR`, variant: 'success' });
    st.markChanged();
    return true;
  }

  /** Upgrade price for any table (its next level), without selecting it. */
  tableUpgradeCostFor(tableId: number): number {
    const t = this.state.tableById(tableId);
    return t ? tableUpgradeCost(t.charms.length) : 0;
  }

  /** Upgrade the selected table: needs the talent, 52 decks and cash. */
  canUpgradeTable(): { ok: boolean; cost: number; reason?: string; locked?: boolean } {
    const st = this.state;
    const t = st.activeTable;
    const cost = tableUpgradeCost(t.charms.length);
    if (!tableUpgradesOpen(st.angel.levels)) return { ok: false, cost, reason: tableUpgradeHint(st), locked: true };
    if (t.lines.length < TABLE_DECK_COUNT) {
      return { ok: false, cost, reason: ruleOn(st, 'short_stack') ? ruleReason(st) : `Table ${t.id} needs ${TABLE_DECK_COUNT} decks (has ${t.lines.length})` };
    }
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }
  /** Give the selected table a type (Flush Table …) and reset it to a single deck. */
  upgradeTable(bonus: CasinoBonusType): boolean {
    const def = CASINO_BONUSES[bonus];
    if (!def) return false;
    const check = this.canUpgradeTable();
    if (!check.ok) return false;
    const st = this.state;
    const t = st.activeTable;
    st.cash -= check.cost;
    t.charms.push(bonus);
    const fresh = new Deck();
    fresh.shuffle();
    t.lines = [{ id: 0, deck: fresh, highlighted: {}, lastScore: 0 }];
    t.deckSpend = 0;
    t.lastBestHand = null;
    t.lastBestCards = [];
    st.events.emit('purchase', { kind: `table_upgrade_${bonus}`, cost: check.cost, tableId: t.id });
    st.events.emit('toast', {
      message: `TABLE ${t.id} → LEVEL ${t.charms.length + 1} · ${tableTypeName(bonus)}, ${tableTypeText(bonus)} · back to 1 deck`,
      variant: 'success',
    });
    st.markChanged();
    return true;
  }

  /** Select which table New Deck / Upgrade act on. */
  selectTable(id: number): void {
    const st = this.state;
    if (!st.tableById(id) || st.activeTableId === id) return;
    st.activeTableId = id;
    st.markChanged();
  }

  /** Open a table's card view from the floor (null = back to the floor). */
  openTable(id: number | null): void {
    const st = this.state;
    if (id !== null) {
      if (!st.tableById(id)) return;
      st.activeTableId = id;
    }
    st.floorOpenTableId = id;
    // Sitting down at the Floor Manager's hot table claims its bonus.
    if (id !== null) claimHot(st, id);
    st.markChanged();
  }

  /** ================= Consumables ================= */
  canBuyConsumable(id: ConsumableId): { ok: boolean; cost: number; reason?: string } {
    const def = CONSUMABLES[id];
    if (!def || !FEATURES.consumables) return { ok: false, cost: 0, reason: 'Unknown item' };
    const st = this.state;
    const cost = costFor(id, st.consumables.bought[id] ?? 0);
    if (st.cash < cost) return { ok: false, cost, reason: 'Not enough cash' };
    return { ok: true, cost };
  }

  buyConsumable(id: ConsumableId): boolean {
    const c = this.canBuyConsumable(id);
    if (!c.ok) return false;
    const st = this.state;
    st.cash -= c.cost;
    st.consumables.bought[id] = (st.consumables.bought[id] ?? 0) + 1;
    st.consumables.inventory[id] = (st.consumables.inventory[id] ?? 0) + 1;
    st.events.emit('purchase', { kind: `consumable_${id}`, cost: c.cost });
    st.markChanged();
    return true;
  }

  /**
   * Activate a 'timed' or 'instant' consumable. Returns true on success.
   * Queued consumables (Lucky Cut, Wild Pip) are never activated through
   * this — they consume themselves on the next manual shuffle.
   *
   * Re-Cut needs the ShuffleEngine to reshuffle Line 1; we expose a callback
   * to avoid a hard dep cycle between Purchases and ShuffleEngine.
   */
  activateConsumable(
    id: ConsumableId,
    helpers: { reCutLine1?: () => void } = {},
  ): boolean {
    const def = CONSUMABLES[id];
    if (!def || !FEATURES.consumables) return false;
    if (def.activation === 'queued') return false;
    const st = this.state;
    const owned = st.consumables.inventory[id] ?? 0;
    if (owned <= 0) return false;

    const now = Date.now();
    switch (id) {
      case 're_cut': {
        if (!helpers.reCutLine1) return false;
        helpers.reCutLine1();
        break;
      }
      case 'speed_run_token': {
        const dur = def.durationMs ?? 60_000;
        // Stack by extending — if a buff is already up, add to it.
        const base = Math.max(now, st.consumables.speedRunUntil);
        st.consumables.speedRunUntil = base + dur;
        break;
      }
      case 'hot_streak_token': {
        const dur = def.durationMs ?? 30_000;
        const base = Math.max(now, st.consumables.hotStreakUntil);
        st.consumables.hotStreakUntil = base + dur;
        break;
      }
      default:
        return false;
    }

    st.consumables.inventory[id] = owned - 1;
    st.events.emit('toast', {
      message: `${def.icon}  ${def.name.toUpperCase()} ACTIVATED`,
      variant: 'success',
    });
    st.markChanged();
    return true;
  }

  /** ================= Chip Shop ================= */

  canBuyHandBooster(id: HandBoosterId): { ok: boolean; cost: number; reason?: string; locked?: boolean } {
    const def = HAND_BOOSTERS[id];
    if (!def) return { ok: false, cost: 0, reason: 'Unknown booster' };
    const st = this.state;
    if (st.chipShop.handBoosters[id]) return { ok: false, cost: def.cost, reason: 'Already owned' };
    const unlock = shopUnlockState(st, id as ShopUnlockId);
    if (!unlock.ok) return { ok: false, cost: def.cost, reason: unlock.reason, locked: true };
    if (st.chipShop.chips < def.cost) return { ok: false, cost: def.cost, reason: 'Not enough chips' };
    return { ok: true, cost: def.cost };
  }

  buyHandBooster(id: HandBoosterId): boolean {
    const c = this.canBuyHandBooster(id);
    if (!c.ok) return false;
    const st = this.state;
    st.chipShop.chips -= c.cost;
    st.chipShop.handBoosters[id] = true;
    st.events.emit('purchase', { kind: `booster_${id}`, cost: c.cost });
    st.events.emit('toast', {
      message: `${HAND_BOOSTERS[id].icon}  ${HAND_BOOSTERS[id].name.toUpperCase()} — UNLOCKED`,
      variant: 'success',
    });
    st.markChanged();
    return true;
  }

  canRebirthRow(rowId: string): { ok: boolean; cost: number; reason?: string } {
    const def = getRowDef(rowId);
    if (!def) return { ok: false, cost: 0, reason: 'Unknown row' };
    const st = this.state;
    if (st.chipShop.chips < ROW_REBIRTH_COST) {
      return { ok: false, cost: ROW_REBIRTH_COST, reason: 'Not enough chips' };
    }
    return { ok: true, cost: ROW_REBIRTH_COST };
  }

  /**
   * Rebirth a Hand Upgrade row — pays chips, resets tier/progress/valueMult
   * on that row, and increments its `rebirthCount` for a permanent +25%
   * multiplier on top of the tier mult.
   */
  rebirthRow(rowId: string): boolean {
    const c = this.canRebirthRow(rowId);
    if (!c.ok) return false;
    const def = getRowDef(rowId);
    if (!def) return false;
    const st = this.state;
    st.chipShop.chips -= c.cost;
    const newRebirth = doRebirthRow(st.handUpgrades, rowId);
    st.events.emit('purchase', { kind: `rebirth_${rowId}`, cost: c.cost });
    st.events.emit('toast', {
      message: `${def.emblem}  ${def.label.toUpperCase()} — REBIRTH ×${newRebirth} (+${Math.round((Math.pow(1.25, newRebirth) - 1) * 100)}%)`,
      variant: 'success',
    });
    st.markChanged();
    return true;
  }

  canBuyComboInsurance(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    if (st.chipShop.comboInsurance >= COMBO_INSURANCE_MAX) return { ok: false, cost: 0, reason: 'Maxed' };
    if (st.chipShop.chips < COMBO_INSURANCE_COST) {
      return { ok: false, cost: COMBO_INSURANCE_COST, reason: 'Not enough chips' };
    }
    return { ok: true, cost: COMBO_INSURANCE_COST };
  }

  buyComboInsurance(): boolean {
    const c = this.canBuyComboInsurance();
    if (!c.ok) return false;
    const st = this.state;
    st.chipShop.chips -= c.cost;
    st.chipShop.comboInsurance += 1;
    st.events.emit('purchase', { kind: 'combo_insurance', cost: c.cost });
    st.events.emit('toast', {
      message: `🛡  COMBO INSURANCE — Level ${st.chipShop.comboInsurance}`,
      variant: 'success',
    });
    st.markChanged();
    return true;
  }

  canBuyArchiveCap(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    if (st.chipShop.chips < ARCHIVE_CAP_BONUS_COST) {
      return { ok: false, cost: ARCHIVE_CAP_BONUS_COST, reason: 'Not enough chips' };
    }
    return { ok: true, cost: ARCHIVE_CAP_BONUS_COST };
  }

  buyArchiveCap(): boolean {
    const c = this.canBuyArchiveCap();
    if (!c.ok) return false;
    const st = this.state;
    st.chipShop.chips -= c.cost;
    st.chipShop.archiveCapBonus += ARCHIVE_CAP_BONUS_PER_PURCHASE;
    st.events.emit('purchase', { kind: 'archive_cap', cost: c.cost });
    st.events.emit('toast', {
      message: `📜  ARCHIVE +${ARCHIVE_CAP_BONUS_PER_PURCHASE} SLOTS — Total bonus: +${st.chipShop.archiveCapBonus}`,
      variant: 'success',
    });
    st.markChanged();
    return true;
  }

  canBuyPremiumTheme(): { ok: boolean; cost: number; reason?: string } {
    const st = this.state;
    if (st.chipShop.premiumThemeUnlocked) return { ok: false, cost: 0, reason: 'Already owned' };
    if (st.chipShop.chips < PREMIUM_THEME_COST) {
      return { ok: false, cost: PREMIUM_THEME_COST, reason: 'Not enough chips' };
    }
    return { ok: true, cost: PREMIUM_THEME_COST };
  }

  buyPremiumTheme(): boolean {
    const c = this.canBuyPremiumTheme();
    if (!c.ok) return false;
    const st = this.state;
    st.chipShop.chips -= c.cost;
    st.chipShop.premiumThemeUnlocked = true;
    st.events.emit('purchase', { kind: 'premium_theme', cost: c.cost });
    st.events.emit('toast', {
      message: '✨  PREMIUM THEME — Card backs upgraded',
      variant: 'success',
    });
    st.markChanged();
    return true;
  }

  /** ================= Angel Prestige ================= */
  canCashOut(): { ok: boolean; angels: number; reason?: string } {
    const st = this.state;
    const pending = st.platinumPending;
    if (pending <= 0) {
      return { ok: false, angels: 0, reason: 'No platinum chips to cash out yet' };
    }
    return { ok: true, angels: pending };
  }
  cashOut(): boolean {
    const c = this.canCashOut();
    if (!c.ok) return false;
    const st = this.state;
    // Before it counts as the next run: what this one got done.
    noteGuideSteps(st, this);
    st.angel.angelsBanked += c.angels;
    st.angel.angelsLifetime += c.angels;
    st.angel.cashOuts = (st.angel.cashOuts ?? 0) + 1;
    // Jackpot Seed starts the next run from a share of this run's best.
    st.angel.lastJackpotPeak = st.pit.runPeak;
    // The run's final money, for the weekly board (it is about to be reset).
    submitRunEnd(st);
    const rule = st.house.active;
    st.resetRun();
    st.events.emit('cashout', { angelsGained: c.angels });
    if (rule) st.events.emit('houseRule', { phase: 'beaten', id: rule });
    if (st.house.active) st.events.emit('houseRule', { phase: 'start', id: st.house.active });
    st.markChanged();
    return true;
  }

  /** `wait`: open, but its next level needs more cash-outs first. */
  canBuyAngelUpgrade(id: string): { ok: boolean; cost: number; reason?: string; locked?: boolean; wait?: boolean } {
    const def = ANGEL_UPGRADES[id];
    if (!def) return { ok: false, cost: 0, reason: 'Unknown upgrade' };
    const st = this.state;
    const lvl = st.angel.levels[id] ?? 0;
    if (lvl >= def.maxLevel) return { ok: false, cost: 0, reason: 'Maxed' };
    if (!talentOpen(st.angel.levels, def)) {
      return { ok: false, cost: angelUpgradeCost(def, lvl), reason: `Needs ${talentNeeds(def)}`, locked: true };
    }
    if (st.bonusRun) return { ok: false, cost: angelUpgradeCost(def, lvl), reason: 'Not during a bonus run', wait: true };
    const cost = angelUpgradeCost(def, lvl);
    if (lvl === 0 && def.needsStaff && !st.staffMet[def.needsStaff]) {
      return { ok: false, cost, reason: `Hire the ${STAFF_ROLES[def.needsStaff].title} first`, locked: true };
    }
    const from = def.cashOuts?.[lvl] ?? 0;
    if ((st.angel.cashOuts ?? 0) < from) return { ok: false, cost, reason: `After cash-out ${from}`, wait: true };
    if (st.angel.angelsBanked < cost) return { ok: false, cost, reason: 'Not enough platinum chips' };
    return { ok: true, cost };
  }
  /** `quiet`: part of a longer way, which says so once at the end. */
  buyAngelUpgrade(id: string, quiet = false): boolean {
    const c = this.canBuyAngelUpgrade(id);
    if (!c.ok) return false;
    const st = this.state;
    st.angel.angelsBanked -= c.cost;
    st.angel.levels[id] = (st.angel.levels[id] ?? 0) + 1;
    st.angel.talentsPaid = (st.angel.talentsPaid ?? 0) + c.cost;
    onLearned(st, id);
    if (quiet) return true;
    st.events.emit('purchase', { kind: `angel_${id}`, cost: c.cost });
    st.markChanged();
    return true;
  }

  /** The cheapest way to a talent the player can't learn yet, or null. `ok`: they can pay for it. */
  talentWay(id: string): (TalentRoute & { ok: boolean }) | null {
    const st = this.state;
    if (st.bonusRun || perkLevel(st.angel.levels, id) > 0) return null;
    const way = talentRoute(st.angel.levels, id, (x, level) => {
      const def = ANGEL_UPGRADES[x]!;
      return !(def.needsStaff && !st.staffMet[def.needsStaff]) && (st.angel.cashOuts ?? 0) >= (def.cashOuts?.[level] ?? 0);
    });
    return way && { ...way, ok: st.angel.angelsBanked >= way.cost };
  }
  /** Learn everything on the way to a talent, and the talent. */
  learnWay(id: string): boolean {
    const way = this.talentWay(id);
    if (!way?.ok) return false;
    return way.path.every((step, i) => this.buyAngelUpgrade(step, i < way.path.length - 1));
  }

  /** Unlearn every talent and get back what they cost, less the fee. The fee
   *  can come out of the refund, so an empty bank is no obstacle; a refund
   *  that the fee would swallow whole is. `after`: platinum in the bank then. */
  canResetTalents(): { ok: boolean; refund: number; after: number; reason?: string } {
    const st = this.state;
    const refund = st.angel.talentsPaid ?? 0;
    const after = st.angel.angelsBanked + refund - TALENT_RESET_FEE;
    if (st.bonusRun) return { ok: false, refund, after, reason: 'Not during a bonus run' };
    if (refund <= TALENT_RESET_FEE) return { ok: false, refund, after, reason: 'Nothing to get back yet' };
    return { ok: true, refund, after };
  }
  /** What the talents already did this run stays: open tables (even past the
   *  floor's limit), table types and decks. They just stop working from here. */
  resetTalents(): boolean {
    const c = this.canResetTalents();
    if (!c.ok) return false;
    const st = this.state;
    st.angel.angelsBanked = c.after;
    st.angel.levels = {};
    st.angel.talentsPaid = 0;
    st.events.emit('purchase', { kind: 'talent_reset', cost: TALENT_RESET_FEE });
    st.events.emit('toast', { message: `TALENTS RESET · ♛ ${c.after} TO SPEND`, variant: 'success' });
    st.markChanged();
    return true;
  }
}
