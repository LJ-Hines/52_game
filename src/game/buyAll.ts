/**
 * Buy All: everything one table can buy with the cash in hand, in one go.
 *
 * The order is fixed: new decks first, then Multi-Hand, then the rest (its ×2
 * payout, then Lucky Slots). Each step buys as much as it can before the next
 * one gets a look in. Upgrading a full table is left out on purpose: it sends
 * the table back to 1 deck and needs a type picked.
 *
 * The plan is worked out from prices alone, so buttons can show it before
 * anything is bought; `Purchases.buyAllForTable` carries it out.
 */
import { DOUBLER_GATE, type Purchases } from './purchase';
import { LUCKY_SLOT_UPGRADES, luckyExtra, luckySlotCost } from './challenges';
import { maxMultiHandTier } from './sets';
import { shopUnlockState } from './shopUnlocks';
import { DOUBLER_PREFERENCE, TABLE_DOUBLERS, type GameState, type TableDoubler, type TableState } from './state';
import { TABLE_DECK_COUNT } from './tables';
import { CASINO_BONUSES } from './casinos';

export interface BuyAllPlan {
  decks: number;
  multiHand: number;
  doubler: TableDoubler | null;
  luckySlots: number;
  /** How many things that is, and what they cost together. */
  count: number;
  cost: number;
}

/** The ×2 to buy: the hand this table's type already pays extra for, or the
 *  one that usually earns most. */
function pickDoubler(state: GameState, t: TableState): TableDoubler | null {
  const open = (d: TableDoubler): boolean => shopUnlockState(state, DOUBLER_GATE[d]).ok;
  for (const type of [...t.charms].reverse()) {
    const match = TABLE_DOUBLERS.find((d) => d === CASINO_BONUSES[type]?.target);
    if (match && open(match)) return match;
  }
  return DOUBLER_PREFERENCE.find(open) ?? null;
}

export function planBuyAll(state: GameState, purchases: Purchases, tableId = state.activeTableId): BuyAllPlan {
  const t = state.tableById(tableId) ?? state.activeTable;
  const plan: BuyAllPlan = { decks: 0, multiHand: 0, doubler: null, luckySlots: 0, count: 0, cost: 0 };
  /** Adds one thing to the plan if there's cash left for it. */
  const take = (cost: number): boolean => {
    if (plan.cost + cost > state.cash) return false;
    plan.cost += cost;
    plan.count += 1;
    return true;
  };

  const maxDecks = Math.min(TABLE_DECK_COUNT, state.maxLines + 1);
  while (t.lines.length + plan.decks < maxDecks
    && take(purchases.deckCost(t.id, t.lines.length + plan.decks))) plan.decks += 1;

  if (shopUnlockState(state, 'multi_hand').ok) {
    const max = maxMultiHandTier(state);
    while (t.multiHand + plan.multiHand < max
      && take(purchases.multiHandCostFor(t.id, t.multiHand + plan.multiHand))) plan.multiHand += 1;
  }

  if (!t.doubler) {
    const pick = pickDoubler(state, t);
    if (pick && take(purchases.doublerCostFor(pick, t.id))) plan.doubler = pick;
  }

  if (state.staff.pit) {
    const have = luckyExtra(state, t.id);
    while (have + plan.luckySlots < LUCKY_SLOT_UPGRADES
      && take(luckySlotCost(have + plan.luckySlots))) plan.luckySlots += 1;
  }
  return plan;
}

/** "12 decks · 2 Multi-Hand · Full House ×2 · 1 Lucky Slot" */
export function buyAllText(p: BuyAllPlan): string {
  const n = (k: number, one: string, many = one): string | null => (k ? `${k} ${k === 1 ? one : many}` : null);
  return [
    n(p.decks, 'deck', 'decks'),
    n(p.multiHand, 'Multi-Hand'),
    p.doubler ? `${p.doubler} ×2` : null,
    n(p.luckySlots, 'Lucky Slot', 'Lucky Slots'),
  ].filter(Boolean).join(' · ');
}
