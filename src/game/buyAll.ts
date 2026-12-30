/**
 * Buy All: the decks and Multi-Hand one table can buy with the cash in hand,
 * in one go. New decks come first, as many as the cash covers, then Multi-Hand,
 * then the dearer rounds of decks that go with a newer table (see tables.ts).
 *
 * The rest is left for the player to buy: payout and table upgrades are
 * choices (one hand or type over another), and Lucky Slots are a luxury.
 *
 * The plan is worked out from prices alone, so buttons can show it before
 * anything is bought; `Purchases.buyAllForTable` carries it out.
 */
import type { Purchases } from './purchase';
import { maxMultiHandTier } from './sets';
import { shopUnlockState } from './shopUnlocks';
import type { GameState } from './state';
import { DECKS_PER_ROUND, ROTATION_ROUND, TABLE_DECK_COUNT } from './tables';

export interface BuyAllPlan {
  decks: number;
  multiHand: number;
  /** How many things that is, and what they cost together. */
  count: number;
  cost: number;
}

export function planBuyAll(state: GameState, purchases: Purchases, tableId = state.activeTableId): BuyAllPlan {
  const t = state.tableById(tableId) ?? state.activeTable;
  const plan: BuyAllPlan = { decks: 0, multiHand: 0, count: 0, cost: 0 };
  /** Adds one thing to the plan if there's cash left for it. */
  const take = (cost: number): boolean => {
    if (plan.cost + cost > state.cash) return false;
    plan.cost += cost;
    plan.count += 1;
    return true;
  };

  const maxDecks = Math.min(TABLE_DECK_COUNT, state.maxLines + 1);
  const takeDecks = (upTo: number): void => {
    while (t.lines.length + plan.decks < upTo
      && take(purchases.deckCost(t.id, t.lines.length + plan.decks))) plan.decks += 1;
  };
  takeDecks(Math.min(maxDecks, 1 + DECKS_PER_ROUND * ROTATION_ROUND));

  if (shopUnlockState(state, 'multi_hand').ok) {
    const max = maxMultiHandTier(state);
    while (t.multiHand + plan.multiHand < max
      && take(purchases.multiHandCostFor(t.id, t.multiHand + plan.multiHand))) plan.multiHand += 1;
  }
  takeDecks(maxDecks);
  return plan;
}

/** The cheapest thing BUY ALL is waiting for on this table, whether or not the
 *  cash is there yet. Null: nothing left for it to buy here for now. */
export function nextBuyAll(state: GameState, purchases: Purchases, tableId = state.activeTableId): { what: string; cost: number } | null {
  const t = state.tableById(tableId) ?? state.activeTable;
  const next: { what: string; cost: number }[] = [];
  if (t.lines.length < Math.min(TABLE_DECK_COUNT, state.maxLines + 1)) {
    next.push({ what: 'deck', cost: purchases.deckCost(t.id, t.lines.length) });
  }
  if (shopUnlockState(state, 'multi_hand').ok && t.multiHand < maxMultiHandTier(state)) {
    next.push({ what: 'Multi-Hand', cost: purchases.multiHandCostFor(t.id, t.multiHand) });
  }
  return next.sort((a, b) => a.cost - b.cost)[0] ?? null;
}

/** "12 decks · 2 Multi-Hand" */
export function buyAllText(p: BuyAllPlan): string {
  return [
    p.decks ? `${p.decks} ${p.decks === 1 ? 'deck' : 'decks'}` : '',
    p.multiHand ? `${p.multiHand} Multi-Hand` : '',
  ].filter(Boolean).join(' · ');
}
