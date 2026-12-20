/**
 * ShopPanel — the Shop tab, laid out like a casino pro shop.
 *
 *   ┌ awning ───────────────────────────────────────────┐
 *   │ THE PRO SHOP sign            wallet: $cash · ♟chips│
 *   │ [ SHOP ] [ CHIP SHOP ]        [ALL] [CAN BUY] [HIDE SOLD]
 *   └───────────────────────────────────────────────────┘
 *   shelf: sign + product cards on a wooden plank
 *
 * Each product card: display window (big icon, tier pips, price tag,
 * READY ribbon / SOLD stamp / lock panel), title, "now → next" effect,
 * short description, and a BUY button or a savings bar ("$X more").
 *
 * Cards are rebuilt only when something they show changes (affordability,
 * level, price…). Savings bars and the wallet update in place every tick,
 * so a button is never swapped out between press and release.
 */
import { LUCKY_SLOT_UPGRADES, luckySlotCost, luckySlots } from '../../game/challenges';
import { maxMultiHandTier } from '../../game/sets';
import { FEATURES } from '../../game/features';
import { GameState, type ShopSubTab } from '../../game/state';
import { Purchases } from '../../game/purchase';
import { h } from '../../utils/dom';
import { formatMoney } from '../../utils/format';
import { ECONOMY, computeAutoInterval } from '../../game/economy';
import { autoIntervalMs } from '../../game/trials';
import {
  RUSH_UPGRADES, RUSH_UPGRADE_IDS, RUSH_PER_LEVEL, rushBonus, rushDurationMs, rushBuildMs,
} from '../../game/rushHour';
import {
  CONSUMABLES,
  CONSUMABLE_IDS,
  isHotStreakActive,
  isSpeedRunActive,
  type ConsumableId,
} from '../../game/consumables';
import {
  HAND_BOOSTERS,
  HAND_BOOSTER_IDS,
  ROW_REBIRTH_COST,
  COMBO_INSURANCE_COST,
  ARCHIVE_CAP_BONUS_COST,
  ARCHIVE_CAP_BONUS_PER_PURCHASE,
  PREMIUM_THEME_COST,
  type HandBoosterId,
} from '../../game/chipShop';
import { HAND_UPGRADE_ROWS, ensureRow } from '../../game/handUpgrades';
import { shopUnlockState, type ShopUnlockId } from '../../game/shopUnlocks';
import { TABLE_DECK_COUNT, TABLE_SLOT_COUNT, tableLevelMult } from '../../game/tables';
import { CasinoBonusPicker } from '../CasinoBonusPicker';

interface Deps {
  state: GameState;
  purchases: Purchases;
}

/** buy = can buy now · poor = unlocked, saving up · locked · owned (one-off) · maxed (all tiers) */
type ItemState = 'buy' | 'poor' | 'locked' | 'owned' | 'maxed';

interface Item {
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

interface Shelf {
  slug: string;
  title: string;
  blurb: string;
  items: Item[];
}

type Filter = 'all' | 'ready';
const PREF_KEY = '52game.shopFilter';

function loadPrefs(): { filter: Filter; hideSold: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as { filter?: Filter; hideSold?: boolean };
    return { filter: raw.filter === 'ready' ? 'ready' : 'all', hideSold: raw.hideSold === true };
  } catch {
    return { filter: 'all', hideSold: false };
  }
}
function savePrefs(p: { filter: Filter; hideSold: boolean }): void {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

const priceText = (n: number, cur: 'cash' | 'chips'): string =>
  cur === 'chips' ? `♟ ${n.toLocaleString()}` : formatMoney(n);

/** Locked/poor/buy from a check + unlock gate. */
function stateFrom(ok: boolean, unlocked: boolean): ItemState {
  return !unlocked ? 'locked' : ok ? 'buy' : 'poor';
}

export function ShopPanel(deps: Deps): HTMLElement {
  const { state, purchases } = deps;
  const prefs = loadPrefs();

  // ── Static frame ────────────────────────────────────────────────────
  const cashEl = h('b', {}, '');
  const chipsEl = h('b', {}, '');
  const signTitle = h('h2', { class: 'fx-shop__sign-title' }, '');
  const signSub = h('p', { class: 'fx-shop__sign-sub' }, '');
  const tabBtns: Record<ShopSubTab, HTMLButtonElement> = {
    cash: h('button', { class: 'fx-shop__tab', type: 'button', onClick: () => setTab('cash') },
      h('span', { aria: { hidden: 'true' } }, '◆'), 'SHOP') as HTMLButtonElement,
    chip: h('button', { class: 'fx-shop__tab fx-shop__tab--chip', type: 'button', onClick: () => setTab('chip') },
      h('span', { aria: { hidden: 'true' } }, '♟'), 'CHIP SHOP') as HTMLButtonElement,
  };
  const fAll = h('button', { class: 'fx-shop__filter', type: 'button', onClick: () => setFilter('all') }, 'ALL') as HTMLButtonElement;
  const fReady = h('button', { class: 'fx-shop__filter', type: 'button', onClick: () => setFilter('ready') }, 'CAN BUY') as HTMLButtonElement;
  const fSold = h('button', { class: 'fx-shop__filter', type: 'button', onClick: () => { prefs.hideSold = !prefs.hideSold; savePrefs(prefs); sync(true); } }, 'HIDE SOLD') as HTMLButtonElement;

  const front = h('header', { class: 'fx-shop__front' },
    h('div', { class: 'fx-shop__awning', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-shop__frontrow' },
      h('div', { class: 'fx-shop__sign' }, signTitle, signSub),
      h('div', { class: 'fx-shop__wallet', aria: { label: 'Your wallet' } },
        h('div', { class: 'fx-shop__purse' },
          h('span', { class: 'fx-shop__coin', aria: { hidden: 'true' } }, '$'),
          h('span', {}, h('small', {}, 'CASH'), cashEl)),
        h('div', { class: 'fx-shop__purse fx-shop__purse--chips', hidden: !FEATURES.chips },
          h('span', { class: 'fx-shop__coin fx-shop__coin--chip', aria: { hidden: 'true' } }, '♟'),
          h('span', {}, h('small', {}, 'CHIPS'), chipsEl)),
      ),
    ),
    h('div', { class: 'fx-shop__bar' },
      // Chip shop parked for now (FEATURES.chips): no tab strip with one tab.
      h('div', { class: 'fx-shop__tabs', role: 'tablist', hidden: !FEATURES.chips }, tabBtns.cash, tabBtns.chip),
      h('div', { class: 'fx-shop__filters', role: 'group', aria: { label: 'Filter' } }, fAll, fReady, fSold),
    ),
  );
  const shelvesEl = h('div', { class: 'fx-shop__shelves' });
  const root = h('div', { class: 'view fx-shop' }, front, shelvesEl);

  function setTab(id: ShopSubTab): void {
    if (state.shopSubTab === id) return;
    state.shopSubTab = id;
    state.markChanged();
  }
  function setFilter(f: Filter): void {
    prefs.filter = f;
    savePrefs(prefs);
    sync(true);
  }

  // ── Model ───────────────────────────────────────────────────────────
  const actions = new Map<string, () => void>();

  function cashShelves(): Shelf[] {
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

  function chipShelves(): Shelf[] {
    actions.clear();
    const chips = state.chipShop.chips;

    const boosters: Item[] = HAND_BOOSTER_IDS.map((id) => {
      const def = HAND_BOOSTERS[id];
      const owned = state.chipShop.handBoosters[id] === true;
      const gate = shopUnlockState(state, id as ShopUnlockId);
      actions.set(`b_${id}`, () => { purchases.buyHandBooster(id as HandBoosterId); });
      return {
        id: `b_${id}`, icon: def.icon, title: def.name,
        effect: 'Pays ×1 → ×2',
        desc: def.desc,
        price: def.cost, currency: 'chips' as const,
        state: owned ? 'owned' as const : stateFrom(purchases.canBuyHandBooster(id).ok, gate.ok),
        lockReason: gate.badge || undefined,
      };
    });

    const rebirths: Item[] = HAND_UPGRADE_ROWS.map((def) => {
      const st = ensureRow(state.handUpgrades, def.id);
      const r = st.rebirthCount ?? 0;
      const bonus = Math.round((Math.pow(1.25, r + 1) - 1) * 100);
      actions.set(`r_${def.id}`, () => { purchases.rebirthRow(def.id); });
      return {
        id: `r_${def.id}`, icon: def.emblem, title: `Rebirth · ${def.label}`,
        effect: `Tier ${st.tier ?? 0} → 0 · +${bonus}% forever`,
        desc: `Resets the ${def.label} upgrade row for a permanent +25% (stacks per rebirth).`,
        price: ROW_REBIRTH_COST, currency: 'chips' as const,
        state: stateFrom(chips >= ROW_REBIRTH_COST, true),
        buyLabel: 'REBIRTH',
        ...(r > 0 ? { note: `Reborn ×${r}` } : {}),
      };
    });

    const utility: Item[] = [];
    utility.push({
      id: 'insurance', icon: '🛡', title: 'Combo Insurance',
      effect: `${state.chipShop.comboInsurance} → ${state.chipShop.comboInsurance + 1} charges`,
      desc: 'Each charge saves one combo from breaking. Kept across runs.',
      price: COMBO_INSURANCE_COST, currency: 'chips',
      state: stateFrom(purchases.canBuyComboInsurance().ok, true),
      stack: state.chipShop.comboInsurance,
    });
    actions.set('insurance', () => { purchases.buyComboInsurance(); });
    utility.push({
      id: 'archive', icon: '📜', title: 'Archive Expansion',
      effect: `+${state.chipShop.archiveCapBonus} → +${state.chipShop.archiveCapBonus + ARCHIVE_CAP_BONUS_PER_PURCHASE} slots`,
      desc: 'More room in your shuffle archive for the hands worth keeping.',
      price: ARCHIVE_CAP_BONUS_COST, currency: 'chips',
      state: stateFrom(purchases.canBuyArchiveCap().ok, true),
    });
    actions.set('archive', () => { purchases.buyArchiveCap(); });
    utility.push({
      id: 'theme', icon: '✨', title: 'Premium Card Theme',
      desc: 'A richer card-back gloss and gold-tinted felt.',
      price: PREMIUM_THEME_COST, currency: 'chips',
      state: state.chipShop.premiumThemeUnlocked ? 'owned' : stateFrom(purchases.canBuyPremiumTheme().ok, true),
    });
    actions.set('theme', () => { purchases.buyPremiumTheme(); });

    return [
      { slug: 'boosters', title: 'Hand Boosters', blurb: 'Permanent ×2 for one hand type. Stacks with the cash ×2 upgrades.', items: boosters },
      { slug: 'rebirth', title: 'Row Rebirth', blurb: 'Trade a Hand Upgrade row\'s tiers for a permanent bonus.', items: rebirths },
      { slug: 'utility', title: 'Utility', blurb: 'Insurance, archive space and cosmetics.', items: utility },
    ];
  }

  // ── Rendering ───────────────────────────────────────────────────────
  let key = '';
  let flashId: string | null = null;

  function card(it: Item): HTMLElement {
    const sold = it.state === 'owned' || it.state === 'maxed';
    const price = priceText(it.price, it.currency);
    const pips = it.pips
      ? h('div', { class: 'fx-prod__pips', aria: { label: `Tier ${it.pips.current} of ${it.pips.max}` } },
          ...Array.from({ length: it.pips.max }, (_, i) => h('span', { class: i < it.pips!.current ? 'on' : '' })))
      : null;

    let foot: HTMLElement;
    if (it.state === 'locked') {
      foot = h('div', { class: 'fx-prod__lock' }, h('span', { aria: { hidden: 'true' } }, '🔒'), it.lockReason ?? 'Locked');
    } else if (sold) {
      foot = h('div', { class: 'fx-prod__sold' }, it.state === 'owned' ? '✓ IN YOUR COLLECTION' : '★ FULLY UPGRADED');
    } else if (it.state === 'buy') {
      foot = h('button', { class: 'fx-prod__buy', type: 'button', dataset: { buy: it.id } },
        h('b', {}, it.buyLabel ?? 'BUY'), h('span', {}, price));
    } else {
      foot = h('div', { class: 'fx-prod__save', dataset: { save: it.id } },
        h('span', { class: 'fx-prod__save-bar' }, h('span', { class: 'fx-prod__save-fill' })),
        h('span', { class: 'fx-prod__save-text' }, ''));
    }

    return h('article', {
      class: `fx-prod is-${it.state}${flashId === it.id ? ' is-bought' : ''}`,
      dataset: { id: it.id },
      aria: { label: `${it.title}, ${sold ? (it.state === 'owned' ? 'owned' : 'maxed') : price}` },
    },
      h('div', { class: 'fx-prod__window' },
        h('span', { class: 'fx-prod__icon', aria: { hidden: 'true' } }, it.icon),
        pips,
        !sold ? h('span', { class: 'fx-prod__tag' }, price) : null,
        it.state === 'buy' ? h('span', { class: 'fx-prod__ribbon' }, 'READY') : null,
        sold ? h('span', { class: 'fx-prod__stamp' }, it.state === 'owned' ? 'SOLD' : 'MAXED') : null,
        it.stack ? h('span', { class: 'fx-prod__stack' }, `×${it.stack}`) : null,
      ),
      h('h3', { class: 'fx-prod__title' }, it.title),
      it.effect ? h('p', { class: 'fx-prod__effect' }, it.effect) : null,
      h('p', { class: 'fx-prod__desc' }, it.desc),
      it.note ? h('p', { class: 'fx-prod__note' }, it.note) : null,
      foot,
    );
  }

  function render(shelves: Shelf[]): void {
    const prevScroll = root.scrollTop;
    const nodes: HTMLElement[] = [];
    for (const s of shelves) {
      let items = s.items;
      if (prefs.filter === 'ready') items = items.filter((i) => i.state === 'buy');
      if (prefs.hideSold) items = items.filter((i) => i.state !== 'owned' && i.state !== 'maxed');
      if (!items.length) continue;
      const ready = s.items.filter((i) => i.state === 'buy').length;
      nodes.push(h('section', { class: `fx-shelf fx-shelf--${s.slug}` },
        h('div', { class: 'fx-shelf__sign' },
          h('h3', {}, s.title.toUpperCase()),
          ready ? h('span', { class: 'fx-shelf__count' }, `${ready} READY`) : null,
          h('p', {}, s.blurb),
        ),
        h('div', { class: 'fx-shelf__items' }, ...items.map(card)),
        h('div', { class: 'fx-shelf__plank', aria: { hidden: 'true' } }),
      ));
    }
    if (!nodes.length) {
      nodes.push(h('div', { class: 'fx-shop__empty' },
        h('b', {}, prefs.filter === 'ready' ? 'NOTHING YOU CAN AFFORD YET' : 'SOLD OUT'),
        h('span', {}, prefs.filter === 'ready' ? 'Keep shuffling. Items appear here the moment you can buy them.' : 'You own everything on these shelves.'),
      ));
    }
    shelvesEl.replaceChildren(...nodes);
    if (prevScroll > 0) root.scrollTop = prevScroll;
  }

  /** Wallet, savings bars, tabs: cheap in-place updates every change. */
  function syncLive(shelves: Shelf[]): void {
    cashEl.textContent = formatMoney(state.cash);
    chipsEl.textContent = state.chipShop.chips.toLocaleString();
    for (const s of shelves) for (const it of s.items) {
      if (it.state !== 'poor') continue;
      const el = shelvesEl.querySelector<HTMLElement>(`[data-save="${it.id}"]`);
      if (!el) continue;
      const have = it.currency === 'chips' ? state.chipShop.chips : state.cash;
      const pct = Math.max(0, Math.min(1, have / Math.max(1, it.price)));
      (el.firstElementChild!.firstElementChild as HTMLElement).style.width = `${Math.floor(pct * 100)}%`;
      const text = `${Math.floor(pct * 100)}% · ${priceText(Math.max(0, it.price - have), it.currency)} more`;
      const t = el.lastElementChild as HTMLElement;
      if (t.textContent !== text) t.textContent = text;
    }
  }

  function sync(force = false): void {
    if (!FEATURES.chips && state.shopSubTab === 'chip') state.shopSubTab = 'cash';
    const chip = state.shopSubTab === 'chip';
    root.classList.toggle('is-chip', chip);
    signTitle.textContent = chip ? 'THE CHIP EXCHANGE' : 'THE PRO SHOP';
    signSub.textContent = chip
      ? 'Chips drop from Four of a Kinds, Straight Flushes, Royal Flushes and Moments. They survive prestige.'
      : 'Decks, tables and upgrades for the serious shuffler.';
    for (const id of ['cash', 'chip'] as ShopSubTab[]) {
      const on = state.shopSubTab === id;
      tabBtns[id].classList.toggle('is-on', on);
      tabBtns[id].setAttribute('aria-selected', String(on));
    }
    const shelves = chip ? chipShelves() : cashShelves();
    const readyCount = shelves.reduce((n, s) => n + s.items.filter((i) => i.state === 'buy').length, 0);
    fReady.textContent = `CAN BUY (${readyCount})`;
    fAll.classList.toggle('is-on', prefs.filter === 'all');
    fReady.classList.toggle('is-on', prefs.filter === 'ready');
    fSold.classList.toggle('is-on', prefs.hideSold);
    fAll.setAttribute('aria-pressed', String(prefs.filter === 'all'));
    fReady.setAttribute('aria-pressed', String(prefs.filter === 'ready'));
    fSold.setAttribute('aria-pressed', String(prefs.hideSold));

    const k = JSON.stringify([state.shopSubTab, prefs, flashId, shelves]);
    if (force || k !== key) {
      key = k;
      render(shelves);
    }
    syncLive(shelves);
  }

  // One delegated listener: buttons are never re-bound per render.
  shelvesEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-buy]');
    if (!b || b.disabled) return;
    const id = b.dataset.buy!;
    const act = actions.get(id);
    if (!act) return;
    flashId = id;
    act();
    window.setTimeout(() => { if (flashId === id) { flashId = null; sync(); } }, 700);
    sync();
  });

  sync(true);
  const off = state.events.on('change', () => sync());
  (root as { __cleanup?: () => void }).__cleanup = off;
  return root;
}
