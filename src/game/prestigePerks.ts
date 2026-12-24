/**
 * Platinum perks that act during play: the Automation Desk (tip runs,
 * deck buyer, Pit Boss runs) and the Charm Forge. DOM-free; main.ts ticks
 * the desk once a second.
 */
import { DOUBLER_PREFERENCE, type GameState, type TableDoubler } from './state';
import type { CasinoBonusType } from './casinos';
import type { Purchases } from './purchase';
import { collectTips, tipsFull } from './floorManager';
import { TABLE_DECK_COUNT } from './tables';
import {
  autoPlaceCharms, pitMode, currentOffer, startChallenge, openBox,
} from './challenges';
import { CHARM_TARGETS, RARITIES, RARITY_ORDER, charmText, type LuckyCharm, type Rarity } from './luckyCharms';
import { Deck } from '../core/Deck';
import { ANGEL_UPGRADES } from './angelPrestige';
import { formatMoney } from '../utils/format';

export type AutoKind = 'tips' | 'decks' | 'pit' | 'tables' | 'shop' | 'upgrades';
export const AUTO_KINDS: AutoKind[] = ['tables', 'shop', 'upgrades', 'decks', 'tips', 'pit'];
const UPGRADE: Record<AutoKind, string> = {
  tips: 'auto_tips', decks: 'auto_decks', pit: 'auto_pit',
  tables: 'auto_tables', shop: 'auto_shop', upgrades: 'auto_upgrades',
};

/** Owned (bought with platinum). */
export function autoOwned(s: GameState, kind: AutoKind): boolean {
  return (s.angel.levels[UPGRADE[kind]] ?? 0) >= 1;
}
/** Owned and switched on. */
export function autoOn(s: GameState, kind: AutoKind): boolean {
  return autoOwned(s, kind) && s.autoDesk[kind];
}

// ── Auto-buy, table by table ─────────────────────────────────────────────
/** Is there automation on that spends cash on tables? (New tables themselves
 *  have only the switch in the Back Office.) */
export function autoBuys(s: GameState): boolean {
  return autoOn(s, 'decks') || autoOn(s, 'shop') || autoOn(s, 'upgrades');
}
/** What it buys, for labels: "decks, Multi-Hand, ×2". */
export function autoBuyText(s: GameState): string {
  const parts = [
    autoOn(s, 'decks') ? 'decks' : null,
    autoOn(s, 'shop') ? 'Multi-Hand, ×2' : null,
    autoOn(s, 'upgrades') ? 'upgrades' : null,
  ].filter((x) => x !== null);
  return parts.join(', ');
}
export function setAutoBuy(s: GameState, tables: readonly GameState['tables'][number][], on: boolean): void {
  for (const t of tables) t.autoOff = !on;
  s.markChanged();
}

/** The Deck Buyer only spends up to this share of your cash on one deck. */
export const AUTO_DECK_CASH_SHARE = 0.25;
/** Shop Steward and Renovations spend up to this share on one purchase. */
export const AUTO_BIG_CASH_SHARE = 0.5;
/** The type Renovations gives a table: the same as last time, or the one that
 *  goes with its ×2 payout, or Pairs. */
const DOUBLER_TYPE: Record<TableDoubler, CasinoBonusType> = { Flush: 'flush_10', Straight: 'straight_10', 'Full House': 'full_house' };
function renovationType(t: GameState['tables'][number]): CasinoBonusType {
  return t.charms.at(-1) ?? (t.doubler ? DOUBLER_TYPE[t.doubler] : 'one_pair');
}
const TOAST_GAP_MS = 30_000;
let tipTally = { n: 0, amt: 0, at: 0 };

/** Run the Automation Desk. Call about once a second while the game is on screen. */
export function tickAutomation(s: GameState, purchases: Purchases, now = Date.now()): void {
  let changed = false;

  // Tip runs: the Floor Manager empties full jars into your cash.
  if (autoOn(s, 'tips') && s.staff.floor) {
    for (const t of s.tables) {
      if (!tipsFull(t, s)) continue;
      const amt = collectTips(s, t.id);
      if (amt > 0) { tipTally.n++; tipTally.amt += amt; changed = true; }
    }
    if (tipTally.n && now - tipTally.at >= TOAST_GAP_MS) {
      s.events.emit('toast', { message: `⛁ FLOOR MANAGER EMPTIED ${tipTally.n} TIP JAR${tipTally.n === 1 ? '' : 'S'} · +${formatMoney(tipTally.amt)}`, variant: 'success' });
      tipTally = { n: 0, amt: 0, at: now };
    }
  }

  if (autoBuyPass(s, purchases, (kind) => autoOn(s, kind))) changed = true;

  // Pit Boss runs: start a challenge as soon as his break ends (on your
  // busiest table), open boxes, and put new charms in empty slots.
  if (autoOn(s, 'pit') && s.staff.pit) {
    if (pitMode(s, now) === 'offer') {
      const offer = currentOffer(s);
      if (offer.length) {
        const gain = (id: number): number => s.tableById(id)?.bestShuffleGain ?? 0;
        let idx = 0;
        offer.forEach((o, i) => { if (gain(o.tableId) > gain(offer[idx]!.tableId)) idx = i; });
        if (startChallenge(s, idx, now)) changed = true;
      }
    }
    while (s.pit.boxes > 0) {
      const res = openBox(s);
      if (!res) break;
      changed = true;
      if (res.kind === 'jackpot') {
        s.events.emit('toast', { message: `💰 JACKPOT! +${formatMoney(res.amount)} (Pit Boss opened the box)`, variant: 'success' });
      } else {
        const placed = autoPlaceCharms(s, res.charm)[0];
        s.events.emit('toast', { message: `♣ ${RARITIES[res.charm.rarity].label.toUpperCase()} CHARM · ${charmText(res.charm)}${placed ? ` · on Table ${placed.tableId}` : ''}`, variant: 'success' });
      }
    }
  }

  if (changed) s.markChanged();
}

/** One round of automatic buying with the kinds that `runs`. True if it bought anything. */
function autoBuyPass(s: GameState, purchases: Purchases, runs: (kind: AutoKind) => boolean): boolean {
  let changed = false;
  // Spending order: new tables first (the big goal), then shop upgrades and
  // table upgrades (≤ half your cash each), then decks (≤ a quarter).
  // The Casino Manager buys tables, without moving you off the one you're at.
  if (runs('tables')) {
    const at = s.activeTableId;
    for (let i = 0; i < 12 && purchases.canBuyTable().ok; i++) {
      if (!purchases.buyTable()) break;
      changed = true;
    }
    s.activeTableId = at;
  }
  // Tables with auto-buy off are left alone. With every table off nothing
  // else is bought either, so the cash is saved for the next table.
  const buying = s.tables.filter((t) => !t.autoOff);
  if (runs('shop') && buying.length) {
    const items: [() => { ok: boolean; cost: number }, () => boolean][] = [
      [() => purchases.canBuyAutoShuffle(), () => purchases.buyAutoShuffle()],
      [() => purchases.canBuySpeed(), () => purchases.buySpeed()],
    ];
    // Per-table upgrades: Multi-Hand, Lucky Slot, and a ×2 (the first one unlocked of
    // Full House, Flush, Straight) for every table.
    for (const t of buying) {
      items.push([() => purchases.canBuyMultiHand(t.id), () => purchases.buyMultiHand(t.id)]);
      items.push([() => purchases.canBuyLuckySlot(t.id), () => purchases.buyLuckySlot(t.id)]);
      const pick = (): TableDoubler | null => DOUBLER_PREFERENCE.find((d) => !purchases.canBuyDoubler(d, t.id).locked) ?? null;
      items.push([
        () => { const d = pick(); return d ? purchases.canBuyDoubler(d, t.id) : { ok: false, cost: 0 }; },
        () => { const d = pick(); return !!d && purchases.buyDoubler(d, t.id); },
      ]);
    }
    for (let i = 0; i < 20; i++) {
      // Cheapest affordable item that fits the budget.
      let best: { cost: number; buy: () => boolean } | null = null;
      for (const [can, buy] of items) {
        const c = can();
        if (c.ok && c.cost <= s.cash * AUTO_BIG_CASH_SHARE && (!best || c.cost < best.cost)) best = { cost: c.cost, buy };
      }
      if (!best || !best.buy()) break;
      changed = true;
    }
  }
  if (runs('upgrades')) {
    for (const t of buying) {
      if (t.lines.length < TABLE_DECK_COUNT) continue;
      const prev = s.activeTableId;
      s.activeTableId = t.id;
      const c = purchases.canUpgradeTable();
      const ok = c.ok && c.cost <= s.cash * AUTO_BIG_CASH_SHARE && purchases.upgradeTable(renovationType(t));
      s.activeTableId = prev;
      if (ok) { s.fillStartingDecks(t); changed = true; }
    }
  }

  // Deck buyer: the Floor Manager buys the cheapest deck on the floor, while it
  // costs at most a quarter of your cash (several a tick when they're that cheap).
  if (runs('decks') && s.staff.floor) {
    for (let i = 0; i < 25; i++) {
      let best: { t: GameState['tables'][number]; cost: number } | null = null;
      for (const t of buying) {
        if (t.lines.length > s.maxLines || t.lines.length >= TABLE_DECK_COUNT) continue;
        const cost = purchases.deckCost(t.id);
        if (!best || cost < best.cost) best = { t, cost };
      }
      if (!best || best.cost > s.cash * AUTO_DECK_CASH_SHARE) break;
      s.cash -= best.cost;
      s.stats.totalLinesBought += 1;
      const deck = new Deck();
      deck.shuffle();
      best.t.lines.push({ id: best.t.lines.length, deck, highlighted: {}, lastScore: 0 });
      changed = true;
    }
  }
  return changed;
}

// ── Buying while the player is away ──────────────────────────────────────
/** The automation that can learn to work while away. Tip runs and Pit Boss
 *  runs can't: tips and challenges wait for the player. */
const AWAY_KINDS: readonly AutoKind[] = ['tables', 'shop', 'upgrades', 'decks'];
/** Switched on, and at its last level. */
export function autoOnAway(s: GameState, kind: AutoKind): boolean {
  const id = UPGRADE[kind];
  return AWAY_KINDS.includes(kind) && autoOn(s, kind) && (s.angel.levels[id] ?? 0) >= ANGEL_UPGRADES[id]!.maxLevel;
}

/** What automation bought during a trip away. */
export interface AwayBuys { tables: number; decks: number; tableUpgrades: number; shopUpgrades: number; spent: number }
export interface AwayBuyer { shop: () => void; bought: () => AwayBuys }

/** The buyer for a trip away, or null if no automation works then. */
export function awayBuyer(s: GameState, purchases: Purchases): AwayBuyer | null {
  if (!AWAY_KINDS.some((k) => autoOnAway(s, k))) return null;
  const count = (): Omit<AwayBuys, 'spent'> => ({
    tables: s.tables.length,
    decks: s.stats.totalLinesBought,
    tableUpgrades: s.totalCharms(),
    shopUpgrades: s.shop.autoShuffleSpeedTier
      + s.tables.reduce((n, t) => n + t.multiHand + t.luckySlots + (t.doubler ? 1 : 0), 0),
  });
  const from = count();
  let spent = 0;
  return {
    // Quietly: the Welcome Back window sums it up, and the game saves after.
    shop: () => s.events.hush(['purchase', 'toast', 'change'], () => {
      const before = s.cash;
      // A shop round is a second's worth, so go on until there's nothing left to buy.
      for (let i = 0; i < 40 && autoBuyPass(s, purchases, (kind) => autoOnAway(s, kind)); i++) { /* again */ }
      spent += before - s.cash;
    }),
    bought: () => {
      const to = count();
      return {
        tables: to.tables - from.tables, decks: to.decks - from.decks,
        tableUpgrades: to.tableUpgrades - from.tableUpgrades, shopUpgrades: to.shopUpgrades - from.shopUpgrades,
        spent,
      };
    },
  };
}

// ── Charm Forge ──────────────────────────────────────────────────────────
export const FORGE_COST = 3;
export function forgeOwned(s: GameState): boolean {
  return (s.angel.levels['charm_forge'] ?? 0) >= 1;
}
/** The rarity a forge of `r` makes, or null for Legendary. */
export function forgeResult(r: Rarity): Rarity | null {
  return RARITY_ORDER[RARITY_ORDER.indexOf(r) + 1] ?? null;
}
/** Charms of a rarity that are free to forge (not on a table), in the order
 *  the forge takes them: three alike first, then oldest, all-hands ones last. */
export function forgeable(s: GameState, r: Rarity): LuckyCharm[] {
  const free = s.pit.charms.filter((c) => c.rarity === r && c.tableId === null);
  const alike = (c: LuckyCharm): number => free.filter((x) => x.target === c.target).length;
  const rank = (c: LuckyCharm): number => (c.target === 'All' ? 2 : alike(c) >= FORGE_COST ? 0 : 1);
  const order = (c: LuckyCharm): number => (rank(c) === 0 ? CHARM_TARGETS.indexOf(c.target) : 0);
  return free.sort((a, b) => rank(a) - rank(b) || order(a) - order(b) || a.id - b.id);
}
/** Melt three free charms of one rarity into one of the next rarity up. It
 *  is for the same hand or suit as one of the three. */
export function forgeCharms(s: GameState, r: Rarity, rnd = Math.random): LuckyCharm | null {
  const next = forgeResult(r);
  if (!forgeOwned(s) || !next) return null;
  const melt = forgeable(s, r).slice(0, FORGE_COST);
  if (melt.length < FORGE_COST) return null;
  const gone = new Set(melt.map((c) => c.id));
  s.pit.charms = s.pit.charms.filter((c) => !gone.has(c.id));
  const target = melt[Math.floor(rnd() * melt.length)]!.target;
  const charm: LuckyCharm = { id: s.pit.nextCharmId++, rarity: next, target, tableId: null, at: Date.now() };
  s.pit.charms.push(charm);
  s.events.emit('purchase', { kind: 'forge', cost: 0 });
  s.markChanged();
  return charm;
}
