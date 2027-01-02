/**
 * What's new to look at: shop items that have opened for the first time, and
 * trophies with a tier finished since they were last looked at. The menu
 * counts them on SHOP and ACHIEVEMENTS, and the tabs mark them until seen.
 *
 * Both lists are null until the first look, which takes in whatever is open
 * by then: nothing on an older save, or at the very start, is "new".
 */
import { ACHIEVEMENTS } from './achievements';
import type { GameState } from './state';

export type NewsTab = 'shop' | 'achievements';

/** The shop as it stands. `hidden` = still a "?", `open` = not locked. */
export interface ShopLook { id: string; open: boolean; hidden: boolean; }

/** Note items that have just opened. True if there are any. */
export function spotShopNews(s: GameState, items: readonly ShopLook[]): boolean {
  if (s.shopSeen === null) {
    s.shopSeen = items.filter((i) => !i.hidden).map((i) => i.id);
    return false;
  }
  const found = items.filter((i) => i.open && !s.shopSeen!.includes(i.id) && !s.shopNew.includes(i.id));
  s.shopNew.push(...found.map((i) => i.id));
  return found.length > 0;
}

export function spotTrophyNews(s: GameState): void {
  s.trophySeen ??= { ...s.achievementTiers };
}

/** Ids of what hasn't been looked at. Nothing during a bonus run: that shop is borrowed. */
export function unseen(s: GameState, tab: NewsTab): string[] {
  if (s.bonusRun) return [];
  if (tab === 'shop') return s.shopNew;
  const seen = s.trophySeen;
  if (!seen) return [];
  return Object.keys(s.achievementTiers).filter((id) => ACHIEVEMENTS[id] && s.achievementTiers[id]! > (seen[id] ?? 0));
}

export function markSeen(s: GameState, tab: NewsTab, ids: readonly string[]): void {
  if (tab === 'achievements') {
    for (const id of ids) (s.trophySeen ??= {})[id] = s.achievementTiers[id] ?? 0;
    return;
  }
  s.shopNew = s.shopNew.filter((id) => !ids.includes(id));
  const seen = (s.shopSeen ??= []);
  for (const id of ids) if (!seen.includes(id)) seen.push(id);
}

/** A cash-out locks things again: what wasn't looked at can be new next time. */
export function forgetShopNews(s: GameState): void { s.shopNew = []; }

const KINDS: Record<string, string> = {
  multi_hand: 'multi', auto_shuffle: 'auto', combo_unlock: 'combo',
  flush_2x: 'flush', straight_2x: 'straight', full_house_2x: 'full_house',
};
/** The shop item a `purchase` event was for: bought (in the Quick Shop, say) is seen. */
export function boughtItem(kind: string): string {
  return kind.startsWith('table_upgrade_') ? 'table_upgrade' : KINDS[kind] ?? kind;
}
