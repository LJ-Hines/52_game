/**
 * Introductions — every mechanic that opens up as you play gets shown to the
 * player once. This list says which there are and when each one is due;
 * ui/Introductions.ts has the words and waits for a good moment.
 *
 * The big moments have walkthroughs of their own and aren't listed here: the
 * opening tour, the three managers (StaffTours, PayTableTour), hot tables,
 * popularity and visitors (playLesson in StaffTours), and cashing out with the talent tree (CashOutTour).
 *
 * ADDING A MECHANIC? Add it here and give it steps in ui/Introductions.ts.
 *
 * What has been shown is kept in the save (`state.introsSeen`), so it follows
 * the player to another device and lasts through cash-outs. DOM-free.
 */
import { TWO_ROUND_CASH_OUTS, perkLevel, tableUpgradesOpen } from './angelPrestige';
import { bountiesOpen } from './bounties';
import { keepTableOwned } from './keptTable';
import { tipJarCost } from './floorManager';
import { houseRulesOpen } from './houseRules';
import { POOL_MIN_OWN } from './milestones';
import { AUTO_KINDS, autoBuys, autoOwned, forgeOwned } from './prestigePerks';
import { shopUnlockState } from './shopUnlocks';
import type { GameState } from './state';
import { kingsLearned } from './talentFx';
import { TABLE_DECK_COUNT } from './tables';
import { handUpgradesOn } from './visitors';

export const INTRO_IDS = [
  // Answers to something the player just did come first.
  'multi_hand', 'jackpot', 'first_chip', 'auto_shuffle', 'chain', 'first_charm', 'payouts', 'challenges', 'daily_push', 'hand_upgrades', 'talent_map', 'kings', 'talent_reset', 'automation', 'auto_buy', 'moving_day', 'charm_forge',
  // Then what opened up by itself, roughly in the order it does.
  'missions', 'table_types', 'bounties', 'two_books', 'house_rules', 'tip_jar', 'stay_or_go', 'one_table', 'bonus_runs', 'daily_wanted', 'shared_goal', 'full_floor',
] as const;
export type IntroId = typeof INTRO_IDS[number];

export interface IntroDef {
  /** Its name in the ? button's list. */
  name: string;
  due: (s: GameState) => boolean;
  /** The player just bought or unlocked it: plays the moment it's due, on any
   *  tab, ahead of everything else. The others opened by themselves, often
   *  several together, so they wait their turn on the Game tab. */
  prompt?: boolean;
  /** For a save from before introductions existed: has the player met this
   *  already? Default: yes if it's due. */
  met?: (s: GameState) => boolean;
}

const cashOuts = (s: GameState): number => s.angel.cashOuts ?? 0;
/** Decks a table needs to have a chance at its one-table challenge: a plain
 *  one, and one upgraded to that hand (see handTrial in trials.ts). */
const ONE_TABLE_DECKS = { plain: 45, typed: 15 };

export const INTROS: Record<IntroId, IntroDef> = {
  first_chip: {
    name: 'Learning talents', prompt: true,
    due: (s) => cashOuts(s) > 0 && perkLevel(s.angel.levels, 'more_tables') === 0 && s.angel.angelsBanked >= 1,
    met: (s) => cashOuts(s) > 0,
  },
  // The Pit Boss's own tour shows it. This is for anyone who met him before it
  // did (January 2027). Until it's seen, a cloth covers the board (CasinoFloor).
  jackpot: { name: 'The jackpot', prompt: true, due: (s) => !s.bonusRun && s.staff.pit, met: () => false },
  auto_shuffle: { name: 'Auto-Shuffle', prompt: true, due: (s) => s.shop.autoShuffleUnlocked },
  chain: { name: 'Shuffle Chain', prompt: true, due: (s) => s.shop.comboUnlocked },
  first_charm: {
    name: 'Placing Lucky Charms', prompt: true,
    due: (s) => s.pit.charms.length > 0 && s.pit.charms.every((c) => c.tableId === null),
    met: (s) => s.pit.charms.length > 0,
  },
  // Moved here from the Pit Boss in December 2026, so older saves are shown it too.
  payouts: { name: 'Payout upgrades', prompt: true, due: (s) => shopUnlockState(s, 'flush_2x').ok, met: () => false },
  // Once the tree branches and there is a choice to regret. New in January
  // 2027, so older saves are shown it as well.
  talent_reset: {
    name: 'Resetting talents', prompt: true,
    due: (s) => !s.bonusRun && (introSeen(s, 'talent_map') && Object.values(s.angel.levels).filter((l) => l > 0).length >= 4),
    met: () => false,
  },
  // Once the way into every suit is open. The ledger was a smaller tree until
  // January 2027, so older saves are shown it as well.
  talent_map: {
    name: 'The talent map', prompt: true,
    due: (s) => !s.bonusRun && perkLevel(s.angel.levels, 'more_tables') >= 2,
    met: () => false,
  },
  kings: { name: 'Kings', prompt: true, due: (s) => !s.bonusRun && kingsLearned(s).length > 0, met: () => false },
  automation: { name: 'Automation', prompt: true, due: (s) => AUTO_KINDS.some((k) => autoOwned(s, k)) },
  auto_buy: { name: 'Auto-buy switches', due: autoBuys },
  moving_day: { name: 'Moving Day', prompt: true, due: keepTableOwned },
  charm_forge: { name: 'Charm Forge', prompt: true, due: forgeOwned },

  // The Floor Manager's tour shows them. This is for anyone who skipped out of it
  // first, and (January 2027) for saves from before this was kept track of.
  missions: { name: 'Daily and weekly missions', due: (s) => !s.bonusRun && s.staff.floor && s.missionsUnlocked, met: () => false },

  hand_upgrades: { name: 'Hand Upgrades', prompt: true, due: handUpgradesOn },
  // Line Collector's first tier: it plays as that achievement is completed.
  multi_hand: { name: 'Multi-Hand and Buy All', prompt: true, due: (s) => shopUnlockState(s, 'multi_hand').ok },
  table_types: {
    name: 'Table upgrades and types', prompt: true,
    due: (s) => tableUpgradesOpen(s.angel.levels) && (s.achievementTiers['casino_owner'] ?? 0) === 0 && fullTable(s) !== null,
    met: (s) => tableUpgradesOpen(s.angel.levels) || (s.achievementTiers['casino_owner'] ?? 0) > 0,
  },
  // New in December 2026, so older saves are shown these three as well.
  bounties: {
    name: 'Run Bounties',
    due: (s) => bountiesOpen(s) && introSeen(s, 'challenges') && perkLevel(s.angel.levels, 'more_tables') > 0,
    met: () => false,
  },
  // Its own id: the board was something else until it went daily.
  daily_wanted: { name: 'The WANTED board', due: (s) => s.wanted !== null, met: () => false },
  // The opening tour says it first; this is once the player has a real share.
  // New in January 2027, so older saves are shown it as well.
  shared_goal: { name: 'Everyone\'s goal: 52!', due: (s) => !s.bonusRun && s.shuffleArchive.uniqueCount >= POOL_MIN_OWN, met: () => false },
  // Once there's a jar behind the player and the cash for a bigger one. New in
  // January 2027, so older saves are shown it as well.
  tip_jar: {
    name: 'Bigger Tip Jars',
    due: (s) => !s.bonusRun && s.staff.floor && s.tipJarsCollected > 0 && s.shop.tipJarTier === 0 && s.cash >= tipJarCost(0),
    met: () => false,
  },
  // From the third table on there's more floor than fits. New in January 2027,
  // so older saves are shown it as well.
  full_floor: { name: 'Full-screen floor', due: (s) => !s.bonusRun && s.tables.length >= 3, met: () => false },
  two_books: { name: 'Two full books a run', due: (s) => cashOuts(s) >= TWO_ROUND_CASH_OUTS, met: () => false },
  house_rules: {
    name: 'House Rules',
    due: (s) => houseRulesOpen(s) && introSeen(s, 'two_books'),
    met: () => false,
  },
  one_table: {
    name: 'One-Table Challenges',
    due: (s) => s.introsSeen?.includes('challenges') === true && s.tables.some((t) =>
      t.lines.length >= (t.charms.length ? ONE_TABLE_DECKS.typed : ONE_TABLE_DECKS.plain)),
    met: () => false,
  },
  stay_or_go: {
    name: 'Cash out or stay', prompt: true,
    due: (s) => cashOuts(s) > 0 && cashOuts(s) < TWO_ROUND_CASH_OUTS && s.runComplete,
    met: (s) => cashOuts(s) > 1,
  },
  // Comes with the 12th table, and the player just bought it. New in January
  // 2027, so older saves are shown it as well.
  daily_push: { name: 'Today\'s Push for 52!', prompt: true, due: (s) => s.push.open, met: () => false },
  // Opens with the same table, so it waits for a quiet moment after that one.
  bonus_runs: { name: 'Bonus Runs', due: (s) => s.bonus.open, met: () => false },
  // Comes with the 8th table, and the player just bought it.
  challenges: { name: 'Challenges', prompt: true, due: (s) => s.challengesOpen },
};

/** A table with all 52 decks, if there is one. */
export function fullTable(s: GameState): number | null {
  return s.tables.find((t) => t.lines.length >= TABLE_DECK_COUNT)?.id ?? null;
}

export function loadIntrosSeen(raw: unknown): IntroId[] | null {
  return Array.isArray(raw) ? INTRO_IDS.filter((id) => raw.includes(id)) : null;
}

/** A save from before introductions: what the player already plays with counts
 *  as seen, so they aren't walked through things they know. */
export function settleOldSave(s: GameState): void {
  s.introsSeen ??= INTRO_IDS.filter((id) => (INTROS[id].met ?? INTROS[id].due)(s));
}

export const introSeen = (s: GameState, id: IntroId): boolean => s.introsSeen?.includes(id) ?? false;

export function markIntroSeen(s: GameState, id: IntroId): void {
  if (introSeen(s, id)) return;
  s.introsSeen = [...(s.introsSeen ?? []), id];
  s.markChanged();
}

/** Everything the player should be told about now, most pressing first. */
export function introsDue(s: GameState): IntroId[] {
  return INTRO_IDS.filter((id) => !introSeen(s, id) && INTROS[id].due(s));
}
