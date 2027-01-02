/**
 * shopItems — the cash shop's product list (shelves of items with a price,
 * a buy/poor/locked/owned/maxed state and a buy action). Shared by the Shop
 * tab and the Quick Shop beside the game stage, so both always agree on
 * what costs what and what can be bought.
 */
import { stepSpeed } from '../game/angelPrestige';
import { LUCKY_SLOT_UPGRADES, luckyExtra, luckySlotCost, luckySlots } from '../game/challenges';
import { ruleBlocksMultiHand, ruleOn, ruleReason } from '../game/houseRules';
import { maxMultiHandTier } from '../game/sets';
import type { GameState } from '../game/state';
import { DOUBLER_GATE, type Purchases } from '../game/purchase';
import { ECONOMY, awayCashCap, computeAutoInterval } from '../game/economy';
import { autoIntervalMs } from '../game/trials';
import { formatMoney } from '../utils/format';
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
import { COMBO_CONFIG } from '../game/combo';
import { chainStepOf } from '../game/comboLapse';
import { FEATURES } from '../game/features';
import { LESSONS, TIPS, TIP_JAR } from '../game/floorManager';
import { staffRuledOut, VALET, visitorGapMs } from '../game/visitors';
import { shopUnlockState } from '../game/shopUnlocks';
import { PAYOUT_LEVELS, PAYOUT_STEPS, TABLE_DECK_COUNT, TABLE_SLOT_COUNT, tableLevelMult } from '../game/tables';
import { timesText } from '../game/casinos';
import { MYSTERY_ICON, MYSTERY_NAME, rushKnown, rushRuledOut, shopMystery } from '../game/mysteries';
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
  /** Still a secret: shown as a greyed "?" with only how to unlock it. */
  mystery?: boolean;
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

/** Swap locked items the player hasn't discovered for a "?". The real name,
 *  icon, price and tiers are dropped here, so no view can give them away. */
function hideMysteries(state: GameState, shelves: Shelf[]): Shelf[] {
  return shelves.map((s) => {
    const items = s.items.map((it): Item => {
      const hint = it.state === 'locked' ? shopMystery(state, it.id, it.lockReason) : null;
      if (hint === null) return it;
      return {
        id: it.id, icon: MYSTERY_ICON, title: MYSTERY_NAME, desc: '',
        price: 0, currency: it.currency, state: 'locked', lockReason: hint, mystery: true,
      };
    });
    // The shelf's own blurb names what's on it, so it waits too.
    if (!items.some((i) => i.mystery)) return s;
    const who = s.slug === 'tables' ? `Upgrades for Table ${state.activeTableId}.` : 'Upgrades for the whole casino.';
    return { ...s, items, blurb: `${who} Each ? is something you haven't unlocked yet.` };
  });
}

/** The cash shop's shelves, with undiscovered items hidden. */
export function cashShelves(state: GameState, purchases: Purchases, actions: Map<string, () => void>): Shelf[] {
  return hideMysteries(state, allShelves(state, purchases, actions));
}

function allShelves(state: GameState, purchases: Purchases, actions: Map<string, () => void>): Shelf[] {
  actions.clear();
  const t = state.activeTable;
  const L = t.lines.length;

  // Table upgrades: everything here is for the selected table (the
  // Quick Shop's / Shop tab's ◀ TABLE N ▶ picker, or the one you sit at).
  const tableItems: Item[] = [];
  {
    const c = purchases.canBuyLine();
    const full = L >= TABLE_DECK_COUNT;
    const capped = !full && L > state.maxLines;
    const sm = state.achievementTiers['shuffle_master'] ?? 0;
    tableItems.push({
      id: 'line', icon: '🂠', title: 'New Deck',
      effect: full ? 'Table is full (52 decks)' : `${L} → ${L + 1} decks`,
      desc: 'Another 52-card deck on this table. Every deck shuffles and scores on every SHUFFLE.',
      price: c.cost, currency: 'cash',
      state: full ? 'maxed' : capped ? 'locked' : stateFrom(c.ok, true),
      lockReason: ruleOn(state, 'short_stack') ? ruleReason(state) : sm === 0 ? 'Earn Shuffle Master tier 1' : `Deck cap ${state.maxLines + 1} — raise Shuffle Master to tier ${sm + 1}`,
    });
    actions.set('line', () => { purchases.buyLine(); });
  }
  {
    const up = purchases.canUpgradeTable();
    const lv = t.charms.length;
    tableItems.push({
      id: 'table_upgrade', icon: '★', title: 'Upgrade Table',
      effect: `LV${lv + 1} → LV${lv + 2} · earns ×${tableLevelMult(lv).toFixed(1)} → ×${tableLevelMult(lv + 1).toFixed(1)}`,
      desc: 'Make it a Flush Table, a Pair Table, a Spades Table and more: you pick what pays extra. The table goes back to 1 deck but keeps its level, type and other upgrades for the run.',
      price: up.cost, currency: 'cash',
      state: up.locked || L < TABLE_DECK_COUNT ? 'locked' : stateFrom(up.ok, true),
      lockReason: up.locked || ruleOn(state, 'short_stack') ? up.reason! : `Fill Table ${t.id} to 52 decks (${L}/52)`,
      buyLabel: 'UPGRADE',
    });
    actions.set('table_upgrade', () => {
      if (purchases.canUpgradeTable().ok) document.body.appendChild(CasinoBonusPicker({ state, purchases }));
    });
  }
  {
    const mh = purchases.canBuyMultiHand();
    const lvl = t.multiHand;
    const max = maxMultiHandTier(state);
    const gate = shopUnlockState(state, 'multi_hand');
    const now = state.handsPerLineLimit(t.id);
    tableItems.push({
      id: 'multi', icon: '✦', title: 'Multi-Hand',
      effect: ruleBlocksMultiHand(state) ? '1 hand per deck' : lvl >= max ? `${now} hands per deck (max)` : `${now} → ${now + 1} hands per deck`,
      desc: `Each deck on Table ${t.id} scores one more non-overlapping hand every shuffle. Every table buys its own.`,
      price: mh.cost || purchases.multiHandCostFor(t.id), currency: 'cash',
      state: ruleBlocksMultiHand(state) ? 'locked' : lvl >= max ? 'maxed' : stateFrom(mh.ok, gate.ok),
      lockReason: ruleBlocksMultiHand(state) ? ruleReason(state) : gate.badge || undefined,
      ...(max ? { pips: { current: lvl, max } } : {}),
    });
    actions.set('multi', () => { purchases.buyMultiHand(); });
  }
  for (const [id, hand, icon] of [
    ['flush', 'Flush', '♥'],
    ['straight', 'Straight', '⇒'],
    ['full_house', 'Full House', '⌂'],
  ] as const) {
    const c = purchases.canBuyDoubler(hand);
    const gate = shopUnlockState(state, DOUBLER_GATE[hand]);
    const lvl = t.doubler === hand ? t.doublerLevel : 0;
    const other = t.doubler !== null && t.doubler !== hand;
    const now = timesText(PAYOUT_STEPS[lvl]!);
    tableItems.push({
      id, icon, title: `${hand} Payout`,
      effect: lvl >= PAYOUT_LEVELS ? `${hand} pays ${now} (max)` : `${hand} pays ${now} → ${timesText(PAYOUT_STEPS[lvl + 1]!)}`,
      desc: `Every ${hand} on Table ${t.id} pays more, up to ${timesText(PAYOUT_STEPS[PAYOUT_LEVELS]!)}. Each table picks one hand for the run: Flush, Straight or Full House.`,
      price: c.cost || purchases.doublerCostFor(hand, t.id), currency: 'cash',
      state: lvl >= PAYOUT_LEVELS ? 'maxed' : other ? 'locked' : stateFrom(c.ok, gate.ok),
      lockReason: other ? `Table ${t.id} picked ${t.doubler}` : gate.badge || undefined,
      pips: { current: lvl, max: PAYOUT_LEVELS },
    });
    actions.set(id, () => { purchases.buyDoubler(hand); });
  }
  {
    const ls = purchases.canBuyLuckySlot();
    const n = luckyExtra(state, t.id);
    const now = luckySlots(state, t.id);
    tableItems.push({
      id: 'lucky_slot', icon: '♣', title: 'Lucky Slot',
      effect: n >= LUCKY_SLOT_UPGRADES ? `${now} Lucky Charms (max)` : `${now} → ${now + 1} Lucky Charms`,
      desc: `Table ${t.id} holds one more Lucky Charm from the Pit Boss's reward boxes. Every table buys its own.`,
      price: ls.cost || luckySlotCost(Math.min(n, LUCKY_SLOT_UPGRADES - 1)), currency: 'cash',
      state: n >= LUCKY_SLOT_UPGRADES ? 'maxed' : stateFrom(ls.ok, !ls.locked),
      lockReason: ls.locked ? ls.reason : undefined,
      pips: { current: n, max: LUCKY_SLOT_UPGRADES },
    });
    actions.set('lucky_slot', () => { purchases.buyLuckySlot(); });
  }

  // Speed & automation: global upgrades, the same whichever table is picked.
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
    const steps = stepSpeed(state.angel.levels);
    const now = computeAutoInterval(lvl, vel, undefined, steps) / 1000;
    const next = computeAutoInterval(Math.min(max, lvl + 1), vel, undefined, steps) / 1000;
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
  {
    const ns = purchases.canBuyNightSafe();
    const lvl = state.shop.nightSafeTier;
    const max = ECONOMY.nightSafeMaxTier;
    const cap = (n: number): string => formatMoney(awayCashCap(n)).replace(/\.0+(?=\D|$)/, '');
    speedItems.push({
      id: 'night_safe', icon: '☾', title: 'Night Safe',
      effect: lvl >= max ? `Holds ${cap(lvl)} while away (max)` : `Holds ${cap(lvl)} → ${cap(lvl + 1)} while away`,
      desc: 'The most cash Auto-Shuffle can bring in each time you leave the game and come back. Shuffles always count, however long you are gone.',
      price: ns.cost, currency: 'cash',
      state: lvl >= max ? 'maxed' : stateFrom(ns.ok, state.shop.autoShuffleUnlocked),
      lockReason: 'Unlock Auto-Shuffle',
      pips: { current: lvl, max },
    });
    actions.set('night_safe', () => { purchases.buyNightSafe(); });
  }
  {
    const cb = purchases.canBuyCombo();
    speedItems.push({
      id: 'combo', icon: '⛓', title: 'Shuffle Chain',
      effect: `+${chainStepOf(state)} a shuffle, up to ×${COMBO_CONFIG.BASE_CAP}`,
      desc: `Press SHUFFLE again within 3 seconds to build a chain. Every shuffle in a row pays ${chainStepOf(state)} more, so a long chain is worth protecting: stop for longer and it slides back down until you press again.`,
      price: ECONOMY.comboUnlockPrice, currency: 'cash',
      state: state.shop.comboUnlocked ? 'owned' : stateFrom(cb.ok, true),
      buyLabel: 'UNLOCK',
    });
    actions.set('combo', () => { purchases.buyCombo(); });
  }
  {
    const tb = purchases.canBuyTable();
    const n = state.tables.length;
    speedItems.push({
      id: 'table', icon: '▦', title: 'New Table',
      effect: n >= TABLE_SLOT_COUNT ? `All ${TABLE_SLOT_COUNT} floor spots used` : tb.locked ? (n > state.tableCap ? `${n} tables open` : `${n} of ${state.tableCap} tables open`) : `${n} → ${n + 1} tables`,
      desc: 'Opens the next spot on the casino floor with 1 deck. Its decks start cheap again; it buys its own upgrades.',
      price: tb.cost, currency: 'cash',
      state: n >= TABLE_SLOT_COUNT ? 'maxed' : stateFrom(tb.ok, state.shop.autoShuffleUnlocked && !tb.locked),
      lockReason: tb.locked ? tb.reason : 'Unlock Auto-Shuffle',
    });
    actions.set('table', () => { purchases.buyTable(); });
  }
  {
    const v = purchases.canBuyValet();
    const lvl = state.shop.valetTier;
    const m = (n: number): string => `${+(visitorGapMs(n) / 60_000).toFixed(1)}`;
    speedItems.push({
      id: 'valet', icon: '⚑', title: 'Valet Parking',
      effect: v.maxed ? `A visitor every ${m(lvl)} min (max)` : `A visitor every ${m(lvl)} → ${m(lvl + 1)} min`,
      desc: 'Someone to park the cars, so guests get to the door sooner. Each level takes 30 seconds off the wait for the next visitor.',
      price: v.cost, currency: 'cash',
      state: v.maxed ? 'maxed' : stateFrom(v.ok, !v.locked),
      lockReason: staffRuledOut(state, 'floor') ? ruleReason(state) : 'Visitors come at 4 tables',
      pips: { current: lvl, max: VALET.max },
    });
    actions.set('valet', () => { purchases.buyValet(); });
  }
  {
    const c = purchases.canBuyTipJar();
    const lvl = state.shop.tipJarTier;
    const more = (n: number): string => `+${Math.round(TIP_JAR.perLevel * 100 * n)}%`;
    speedItems.push({
      id: 'tip_jar', icon: '🫙', title: 'Bigger Tip Jars',
      effect: c.maxed ? `Jars hold ${more(lvl)} (max)` : lvl ? `Jars hold ${more(lvl)} → ${more(lvl + 1)}` : `Jars hold ${more(1)}`,
      desc: `Every table's tip jar holds more, so a full one is worth more when you empty it. They still fill in ${TIPS.fillMs / 60_000} minutes.`,
      price: c.cost, currency: 'cash',
      state: c.maxed ? 'maxed' : stateFrom(c.ok, !c.locked),
      lockReason: staffRuledOut(state, 'floor') ? ruleReason(state) : 'Hire the Floor Manager',
      pips: { current: lvl, max: TIP_JAR.max },
    });
    actions.set('tip_jar', () => { purchases.buyTipJar(); });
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
      state: c.maxed ? 'maxed' : stateFrom(c.ok, !c.locked),
      lockReason: rushRuledOut(state) ? ruleReason(state) : state.tables.length < LESSONS.popularity ? `Opens at ${LESSONS.popularity} tables` : 'Hire the Floor Manager',
      pips: { current: lvl, max: def.max },
    });
    actions.set(`rush_${id}`, () => { purchases.buyRush(id); });
  }

  // Consumables (parked: FEATURES.consumables)
  const bag: Item[] = [];
  for (const id of FEATURES.consumables ? CONSUMABLE_IDS : []) {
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

  const shelves: Shelf[] = [
    { slug: 'tables', title: `Table ${t.id} Upgrades`, blurb: `Decks, Multi-Hand and more for Table ${t.id}. Every table buys its own.`, items: tableItems },
    { slug: 'speed', title: 'Speed & Automation', blurb: 'For the whole casino: speed, the Night Safe, new tables, visitors and tip jars.', items: speedItems },
    { slug: 'rush', title: rushKnown(state) ? 'Rush Hour' : MYSTERY_NAME, blurb: 'Keep shuffling, by hand or with Auto-Shuffle, and the popularity meter on the back wall fills. It stops 20 seconds after your last shuffle. When it does, a crowd floods in and every table pays more for a while.', items: rushItems },
  ];
  if (FEATURES.consumables) {
    shelves.push({ slug: 'bag', title: 'Consumables', blurb: 'One-shot charms. Buy now, they wait in your bag until used.', items: bag });
  }
  return shelves;
}
