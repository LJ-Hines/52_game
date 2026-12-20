/**
 * shopItems — the cash shop's product list (shelves of items with a price,
 * a buy/poor/locked/owned/maxed state and a buy action). Shared by the Shop
 * tab and the Quick Shop beside the game stage, so both always agree on
 * what costs what and what can be bought.
 */
import { LUCKY_SLOT_UPGRADES, luckySlotCost, luckySlots } from '../game/challenges';
import { maxMultiHandTier } from '../game/sets';
import type { GameState } from '../game/state';
import type { Purchases } from '../game/purchase';
import { ECONOMY, computeAutoInterval } from '../game/economy';
import { autoIntervalMs } from '../game/trials';
import {
  RUSH_UPGRADES, RUSH_UPGRADE_IDS, RUSH_PER_LEVEL, rushBonus, rushDurationMs, rushBuildMs,
} from '../game/rushHour';
import {
  CONSUMABLES,
  CONSUMABLE_IDS,
  isHotStreakActive,
  isSpeedRunActive,
  type ConsumableId,
} from '../game/consumables';
import { shopUnlockState } from '../game/shopUnlocks';
import { TABLE_DECK_COUNT, TABLE_SLOT_COUNT, tableLevelMult } from '../game/tables';
import { CasinoBonusPicker } from './CasinoBonusPicker';

/** buy = can buy now · poor = unlocked, saving up · locked · owned (one-off) · maxed (all tiers) */
export type ItemState = 'buy' | 'poor' | 'locked' | 'owned' | 'maxed';

export interface Item {
  id: string;
  icon: string;
  title: string;
  /** "now → next" line; the most useful thing on the card. */
  effect?: string;
  desc: string;
  price: number;
  currency: 'cash' | 'chips';
  state: ItemState;
  lockReason?: string;
  pips?: { current: number; max: number };
  /** Inventory count badge (consumables / insurance). */
  stack?: number;
  buyLabel?: string;
  /** Extra small line (e.g. an active timer). */
  note?: string;
}

export interface Shelf {
  slug: string;
  title: string;
  blurb: string;
  items: Item[];
}

/** Locked/poor/buy from a check + unlock gate. */
export function stateFrom(ok: boolean, unlocked: boolean): ItemState {
  return !unlocked ? 'locked' : ok ? 'buy' : 'poor';
}

export function cashShelves(state: GameState, purchases: Purchases, actions: Map<string, () => void>): Shelf[] {
  actions.clear();
  const t = state.activeTable;
  const L = t.lines.length;

  // Tables & decks
  const tableItems: Item[] = [];
  {
    const c = purchases.canBuyLine();
    const full = L >= TABLE_DECK_COUNT;
    const capped = !full && L > state.maxLines;
    const sm = state.achievementTiers['shuffle_master'] ?? 0;
    tableItems.push({
      id: 'line', icon: '🂠', title: `New Deck · Table ${t.id}`,
      effect: full ? 'Table is full (52 decks)' : `${L} → ${L + 1} decks`,
      desc: 'Another 52-card deck on this table. Every deck shuffles and scores on every SHUFFLE.',
      price: c.cost, currency: 'cash',
      state: full ? 'maxed' : capped ? 'locked' : stateFrom(c.ok, true),
      lockReason: sm === 0 ? 'Earn Shuffle Master tier 1' : `Deck cap ${state.maxLines + 1} — raise Shuffle Master to tier ${sm + 1}`,
    });
    actions.set('line', () => { purchases.buyLine(); });
  }
  {
    const up = purchases.canUpgradeTable();
    const lv = t.charms.length;
    tableItems.push({
      id: 'table_upgrade', icon: '★', title: `Upgrade Table ${t.id}`,
      effect: `LV${lv + 1} → LV${lv + 2} · earns ×${tableLevelMult(lv).toFixed(1)} → ×${tableLevelMult(lv + 1).toFixed(1)}`,
      desc: 'Pick a charm. The table goes back to 1 deck but keeps its level and charm for the run.',
      price: up.cost, currency: 'cash',
      state: L < TABLE_DECK_COUNT ? 'locked' : stateFrom(up.ok, true),
      lockReason: `Fill Table ${t.id} to 52 decks (${L}/52)`,
      buyLabel: 'UPGRADE',
    });
    actions.set('table_upgrade', () => {
      if (purchases.canUpgradeTable().ok) document.body.appendChild(CasinoBonusPicker({ state, purchases }));
    });
  }
  {
    const tb = purchases.canBuyTable();
    const n = state.tables.length;
    tableItems.push({
      id: 'table', icon: '▦', title: 'New Table',
      effect: n >= TABLE_SLOT_COUNT ? `All ${TABLE_SLOT_COUNT} floor spots used` : `${n} → ${n + 1} tables`,
      desc: 'Opens the next spot on the casino floor with 1 deck. Its decks start cheap again.',
      price: tb.cost, currency: 'cash',
      state: n >= TABLE_SLOT_COUNT ? 'maxed' : stateFrom(tb.ok, state.shop.autoShuffleUnlocked),
      lockReason: 'Unlock Auto-Shuffle',
    });
    actions.set('table', () => { purchases.buyTable(); });
  }

  // Speed & automation
  const speedItems: Item[] = [];
  {
    const au = purchases.canBuyAutoShuffle();
    const ms = autoIntervalMs(state);
    speedItems.push({
      id: 'auto', icon: '◐', title: 'Auto-Shuffle',
      effect: `Every table shuffles every ${(ms / 1000).toFixed(1)}s`,
      desc: 'Shuffles for you, even while you are away. Toggle it with AUTO next to SHUFFLE.',
      price: ECONOMY.autoShuffleUnlockPrice, currency: 'cash',
      state: state.shop.autoShuffleUnlocked ? 'owned'
        : stateFrom(au.ok, true),
      buyLabel: 'UNLOCK',
    });
    actions.set('auto', () => { purchases.buyAutoShuffle(); });
  }
  {
    const sp = purchases.canBuySpeed();
    const lvl = state.shop.autoShuffleSpeedTier;
    const max = ECONOMY.autoShuffleSpeedMaxTier;
    const vel = state.angel.levels['velocity'] ?? 0;
    const now = computeAutoInterval(lvl, vel) / 1000;
    const next = computeAutoInterval(Math.min(max, lvl + 1), vel) / 1000;
    speedItems.push({
      id: 'speed', icon: '⚡', title: 'Auto Speed',
      effect: lvl >= max ? `Top speed: ${now.toFixed(2)}s` : `${now.toFixed(2)}s → ${next.toFixed(2)}s per shuffle`,
      desc: 'Auto-Shuffle runs faster. Each tier cuts the wait by 28%.',
      price: sp.cost, currency: 'cash',
      state: lvl >= max ? 'maxed' : stateFrom(sp.ok, state.shop.autoShuffleUnlocked),
      lockReason: 'Unlock Auto-Shuffle',
      pips: { current: lvl, max },
    });
    actions.set('speed', () => { purchases.buySpeed(); });
  }

  // Payout upgrades
  const payItems: Item[] = [];
  {
    const mh = purchases.canBuyMultiHand();
    const lvl = state.shop.handsPerLineTier;
    const max = maxMultiHandTier(state);
    const gate = shopUnlockState(state, 'multi_hand');
    payItems.push({
      id: 'multi', icon: '✦', title: 'Multi-Hand',
      effect: (() => { const now = state.handsPerLineLimit(); return lvl >= max ? `${now} hands per deck (max)` : `${now} → ${now + 1} hands per deck`; })(),
      desc: 'Each deck scores one more non-overlapping hand every shuffle.',
      price: mh.cost, currency: 'cash',
      state: lvl >= max ? 'maxed' : stateFrom(mh.ok, gate.ok),
      lockReason: gate.badge || undefined,
      pips: { current: lvl, max },
    });
    actions.set('multi', () => { purchases.buyMultiHand(); });
  }
  {
    const cb = purchases.canBuyCombo();
    payItems.push({
      id: 'combo', icon: '⚡', title: 'Shuffle Chain',
      effect: '+5% per shuffle in a row (up to ×2)',
      desc: 'Press SHUFFLE again within 3 seconds to build a chain. Every shuffle in a row pays 5% more; a meter above SHUFFLE shows it.',
      price: ECONOMY.comboUnlockPrice, currency: 'cash',
      state: state.shop.comboUnlocked ? 'owned' : stateFrom(cb.ok, true),
      buyLabel: 'UNLOCK',
    });
    actions.set('combo', () => { purchases.buyCombo(); });
  }
  {
    const ls = purchases.canBuyLuckySlot();
    const n = state.pit.slotsBought;
    payItems.push({
      id: 'lucky_slot', icon: '♣', title: 'Lucky Slot',
      effect: n >= LUCKY_SLOT_UPGRADES ? `${luckySlots(state)} charms per table (max)` : `${luckySlots(state)} → ${luckySlots(state) + 1} Lucky Charms per table`,
      desc: 'Every table holds one more Lucky Charm from the Pit Boss\'s reward boxes. Kept when you cash out.',
      price: ls.cost || luckySlotCost(Math.min(n, LUCKY_SLOT_UPGRADES - 1)), currency: 'cash',
      state: n >= LUCKY_SLOT_UPGRADES ? 'maxed' : stateFrom(ls.ok, !ls.locked),
      lockReason: ls.locked ? ls.reason : undefined,
      pips: { current: n, max: LUCKY_SLOT_UPGRADES },
    });
    actions.set('lucky_slot', () => { purchases.buyLuckySlot(); });
  }
  for (const [id, hand, icon, owned, buy, gateId] of [
    ['flush', 'Flush', '♥', state.shop.flushUpgradeBought, () => purchases.buyFlush(), 'flush_2x'],
    ['straight', 'Straight', '⇒', state.shop.straightUpgradeBought, () => purchases.buyStraight(), 'straight_2x'],
  ] as const) {
    const gate = shopUnlockState(state, gateId);
    payItems.push({
      id, icon, title: `${hand} ×2`,
      effect: `${hand} pays ×1 → ×2`,
      desc: `One-time: every ${hand} on every table pays double, forever this run.`,
      price: ECONOMY.flushStraightUpgradePrice, currency: 'cash',
      state: owned ? 'owned' : stateFrom(state.cash >= ECONOMY.flushStraightUpgradePrice, gate.ok),
      lockReason: gate.badge || undefined,
    });
    actions.set(id, () => { buy(); });
  }

  // Rush Hour
  const rushItems: Item[] = [];
  for (const id of RUSH_UPGRADE_IDS) {
    const def = RUSH_UPGRADES[id];
    const c = purchases.canBuyRush(id);
    const lvl = state.rush.levels[id];
    const x = (b: number): string => `×${(1 + b).toFixed(2).replace(/\.?0+$/, '')}`;
    const s = (ms: number): string => `${Math.round(ms / 1000)}s`;
    const m = (ms: number): string => `${(ms / 60_000).toFixed(1).replace(/\.0$/, '')} min`;
    const effect = id === 'boost'
      ? (c.maxed ? `Tables pay ${x(rushBonus(state))} (max)` : `Tables pay ${x(rushBonus(state))} → ${x(rushBonus(state) + RUSH_PER_LEVEL.boost)}`)
      : id === 'length'
        ? (c.maxed ? `Lasts ${s(rushDurationMs(state))} (max)` : `Lasts ${s(rushDurationMs(state))} → ${s(rushDurationMs(state) + RUSH_PER_LEVEL.length)}`)
        : (c.maxed ? `Meter fills in ${m(rushBuildMs(state))} (max)` : `Meter fills in ${m(rushBuildMs(state))} → ${m(rushBuildMs(state) - RUSH_PER_LEVEL.buzz)}`);
    rushItems.push({
      id: `rush_${id}`, icon: def.icon, title: def.name,
      effect, desc: def.desc,
      price: c.cost, currency: 'cash',
      state: c.maxed ? 'maxed' : stateFrom(c.ok, true),
      pips: { current: lvl, max: def.max },
    });
    actions.set(`rush_${id}`, () => { purchases.buyRush(id); });
  }

  // Consumables
  const bag: Item[] = [];
  for (const id of CONSUMABLE_IDS) {
    const def = CONSUMABLES[id];
    const c = purchases.canBuyConsumable(id);
    let note: string | undefined;
    if (id === 'speed_run_token' && isSpeedRunActive(state.consumables)) {
      note = `ACTIVE · ${Math.ceil((state.consumables.speedRunUntil - Date.now()) / 1000)}s left`;
    } else if (id === 'hot_streak_token' && isHotStreakActive(state.consumables)) {
      note = `ACTIVE · ${Math.ceil((state.consumables.hotStreakUntil - Date.now()) / 1000)}s left`;
    }
    bag.push({
      id: `c_${id}`, icon: def.icon, title: def.name,
      desc: def.desc,
      price: c.cost, currency: 'cash',
      state: stateFrom(c.ok, true),
      stack: state.consumables.inventory[id] ?? 0,
      ...(note ? { note } : {}),
    });
    actions.set(`c_${id}`, () => { purchases.buyConsumable(id as ConsumableId); });
  }

  return [
    { slug: 'tables', title: 'Tables & Decks', blurb: `For Table ${t.id} (the one you last sat at) and the casino floor.`, items: tableItems },
    { slug: 'speed', title: 'Speed & Automation', blurb: 'Auto-Shuffle plays every table for you; Auto Speed makes it faster.', items: speedItems },
    { slug: 'payouts', title: 'Payout Upgrades', blurb: 'Permanent boosts to what every deck earns.', items: payItems },
    { slug: 'rush', title: 'Rush Hour', blurb: 'Keep the game open and the popularity meter on the back wall fills. When it does, a crowd floods in and every table pays more for a while.', items: rushItems },
    { slug: 'bag', title: 'Consumables', blurb: 'One-shot charms. Buy now, they wait in your bag until used.', items: bag },
  ];
}
