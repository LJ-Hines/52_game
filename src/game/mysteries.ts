/**
 * Mysteries — what the player hasn't unlocked yet stays a secret.
 *
 * Shop items, trophies and rooms behind an unlock show as a greyed "?" that
 * says only HOW to unlock them, never what they are. This module decides
 * what's still a secret and words the hint; shopItems, the Trophy Room, the
 * Back Office, the guide and the floor all ask here, so they always agree.
 *
 * A secret stays out once it's known, so nothing turns back into a "?" when
 * a new run locks it again (it shows as a plain locked item instead). What a
 * manager brings is known once they've been hired in any run (staffMet).
 */
import { ANGEL_UPGRADES, perkLevel, tableUpgradesOpen } from './angelPrestige';
import { ACHIEVEMENTS, type AchievementDef } from './achievements';
import { BONUS_TABLES } from './bonusRun';
import { introSeen } from './intros';
import { LESSONS, type Lesson } from './floorManager';
import { ruleOn, ruleReason, ruleTableCap } from './houseRules';
import { rushUnlocked } from './rushHour';
import { SET_IDS } from './sets';
import type { SfxId } from './sfxSettings';
import { shopUnlockState } from './shopUnlocks';
import type { GameState } from './state';
import { payoutTables, kingNow } from './talentFx';
import { CHALLENGE_TABLES, TABLE_DECK_COUNT, TABLE_SLOT_COUNT } from './tables';
import { TRIALS, HAND_TRIAL_PER_TYPE, handTrialWorth, seatedTableId, type TrialId } from './trials';
import { STAFF_ROLES, handUpgradesOn, staffRuledOut, staffTablesNeeded, type StaffRole } from './visitors';

/** What a secret is called until it's unlocked. */
export const MYSTERY_NAME = '???';
export const MYSTERY_ICON = '?';

const FIND_OUT = 'to find out what this is';
const tier = (s: GameState, id: string): number => s.achievementTiers[id] ?? 0;

/** Has cashed out before: everything a first run opens by itself has been seen. */
const veteran = (s: GameState): boolean => (s.angel.cashOuts ?? 0) > 0;

export function multiHandKnown(s: GameState): boolean {
  return veteran(s) || shopUnlockState(s, 'multi_hand').ok || s.tables.some((t) => t.multiHand > 0);
}
export function newTablesKnown(s: GameState): boolean {
  return veteran(s) || s.shop.autoShuffleUnlocked || s.tables.length > 1;
}
export function tableUpgradeKnown(s: GameState): boolean {
  return veteran(s) || tableUpgradesOpen(s.angel.levels) || tier(s, 'casino_owner') > 0
    || s.tables.some((t) => t.charms.length > 0);
}
/** Payout upgrades: come with the 7th table. */
export function payoutsKnown(s: GameState): boolean {
  return shopUnlockState(s, 'flush_2x').ok || introSeen(s, 'payouts') || s.tables.some((t) => t.doubler);
}
export function staffKnown(s: GameState, role: StaffRole): boolean {
  return s.staffMet[role];
}
/** Hand Upgrades: a talent, so named once the ledger is open. */
export function handUpgradesKnown(s: GameState): boolean {
  return veteran(s) || handUpgradesOn(s);
}
export function hotTablesKnown(s: GameState): boolean {
  return veteran(s) || s.fmLessons.hot || s.hotSprees > 0;
}

/** Popularity and Rush Hour. */
export function rushKnown(s: GameState): boolean {
  return veteran(s) || s.fmLessons.popularity || s.rush.count > 0 || rushUnlocked(s);
}

/** Can popularity not open at all this run, under its House Rule? */
export function rushRuledOut(s: GameState): boolean {
  return staffRuledOut(s, 'floor') || ruleOn(s, 'one_table');
}

/** What the popularity meter reads until the Floor Manager unlocks it.
 *  `short` fits the tag in a phone's top bar. */
export function popularityLock(s: GameState, short = false): string {
  // (Nobody to unlock it this run. Still a "???" to someone who hasn't seen it.)
  if (rushRuledOut(s)) return `${rushKnown(s) ? 'POPULARITY' : MYSTERY_NAME} ${short ? 'OFF' : 'OFF THIS RUN'}`;
  if (short && rushKnown(s)) return 'POPULARITY LOCKED';
  const need = LESSONS.popularity;
  const when = s.staff.floor || s.tables.length < need ? `AT ${need} TABLES` : short ? 'HIRE MANAGER' : 'HIRE FLOOR MANAGER';
  return `${rushKnown(s) ? 'POPULARITY' : MYSTERY_NAME} ${when}`;
}

/** Decks bought towards Multi-Hand, e.g. [2, 5]. */
export function multiHandProgress(s: GameState): [number, number] {
  const need = ACHIEVEMENTS.line_collector!.tiers[0]!;
  return [Math.min(need, s.stats.totalLinesBought), need];
}

export function staffHint(s: GameState, role: StaffRole): string {
  if (staffRuledOut(s, role)) return `${ruleReason(s)}.`;
  const need = Math.min(TABLE_SLOT_COUNT, staffTablesNeeded(s, role));
  const more = s.tables.length < need ? ` They apply at ${need} tables.` : '';
  return `Hire the ${STAFF_ROLES[role].title} ${FIND_OUT}.${more}`;
}
/** Cashing out, before the first time every hand is found. */
export function cashOutHint(): string {
  return `Find every poker hand ${FIND_OUT}. The Hands page keeps count.`;
}
/** "Open 2 more tables": what a run with every hand found still needs. */
export function openMoreTables(s: GameState): string {
  return `Open ${s.tablesShort} more table${s.tablesShort === 1 ? '' : 's'}`;
}
/** " and have 6 tables open", to follow "find every hand". */
export function andTables(s: GameState): string {
  return s.cashOutTables > 1 ? ` and have ${s.cashOutTables} tables open` : '';
}
/** How to get Hand Upgrades. Cashing out is a secret of its own until every hand is found. */
export function handUpgradesHint(s: GameState): string {
  if (handUpgradesKnown(s)) return `Learn ${ANGEL_UPGRADES.hand_upgrades!.name} in the Talent Ledger`;
  return s.platinumUnlocked ? `Cash out once ${FIND_OUT}.` : cashOutHint();
}
/** How to unlock Bonus Runs. */
export function bonusRunsHint(s: GameState): string {
  if (ruleTableCap(s) < BONUS_TABLES) return `${ruleReason(s)}.`;
  const room = s.tableCap >= BONUS_TABLES ? '' : ` ${tableCapHint(s)}.`;
  return `Open ${BONUS_TABLES} tables ${FIND_OUT}.${room}`;
}
/** How to open the Challenges tab. */
export function challengesHint(s: GameState): string {
  if (ruleTableCap(s) < CHALLENGE_TABLES) return `${ruleReason(s)}.`;
  const room = s.tableCap >= CHALLENGE_TABLES ? '' : ` ${tableCapHint(s)}.`;
  return `Open ${CHALLENGE_TABLES} tables ${FIND_OUT}. You have ${s.tables.length} so far.${room}`;
}
/** What makes room for the next table: a cash-out, the More Tables talent (its
 *  chips are in hand), or nothing in this run. */
export function tableCapNeeds(s: GameState): 'cashout' | 'talent' | 'run' {
  if (s.bonusRun || ruleTableCap(s) <= s.tableCap || kingNow(s) === 'the_boutique') return 'run';
  const def = ANGEL_UPGRADES.more_tables!;
  const lvl = perkLevel(s.angel.levels, def.id);
  return (s.angel.cashOuts ?? 0) >= (def.cashOuts?.[lvl] ?? 0) && s.angel.angelsBanked >= (def.costs?.[lvl] ?? def.baseCost) ? 'talent' : 'cashout';
}
/** Why the floor can't take another table yet. */
export function tableCapHint(s: GameState): string {
  if (ruleOn(s, 'one_table')) return ruleReason(s);
  if (kingNow(s) === 'the_boutique') return `The Boutique holds ${s.tableCap} tables this run`;
  if (!s.platinumUnlocked) return `The floor holds ${s.tableCap} tables for now. Find every poker hand and cash out to make room for more`;
  const learn = `earn ${ANGEL_UPGRADES.more_tables!.name} in the Talent Ledger`;
  return tableCapNeeds(s) === 'cashout' ? `Cash out, then l${learn}` : `L${learn}`;
}
/** What 10 tables is worth, for a player who hasn't been there: that it lasts,
 *  not what it is. Null once they know. */
export function tenTablesHint(s: GameState): string | null {
  const need = staffTablesNeeded(s, 'casino');
  if (s.staffMet.casino || !s.platinumUnlocked || staffRuledOut(s, 'casino')) return null;
  if (s.tables.length >= need) return `You have ${need} tables. Hire the job applicant before you cash out: it brings something new on every table, yours for good.`;
  const have = `${s.tables.length} of ${need} tables open. `;
  return s.tableCap < need
    ? `Reach ${need} tables in one run for something new on every table, yours for good. Learn ${ANGEL_UPGRADES.more_tables!.name} to make room.`
    : `${have}Reach ${need} before you cash out for something new on every table, yours for good.`;
}
/** What stands between the player and upgrading full tables: the first full
 *  collection and cash-out, then the Talent Ledger's first talent. */
export function tableUpgradeHint(s: GameState): string {
  if (tableUpgradeKnown(s)) return `Learn ${ANGEL_UPGRADES.table_upgrades!.name} in the Talent Ledger`;
  return s.platinumUnlocked ? `Cash out once ${FIND_OUT}.` : cashOutHint();
}
/** Something the Floor Manager explains once you have enough tables. */
function lessonHint(s: GameState, lesson: Lesson): string {
  if (staffRuledOut(s, 'floor') || ruleOn(s, 'one_table')) return `${ruleReason(s)}.`;
  if (!staffKnown(s, 'floor')) return staffHint(s, 'floor');
  return s.staff.floor && s.tables.length >= LESSONS[lesson]
    ? `Keep shuffling ${FIND_OUT}. The Floor Manager will tell you.`
    : `Open ${LESSONS[lesson]} tables and the Floor Manager will show you what this is.`;
}
export function multiHandHint(s: GameState): string {
  const [have, need] = multiHandProgress(s);
  return `Buy ${need} decks ${FIND_OUT} (${have}/${need}).`;
}

/**
 * How to unlock a locked shop item that's still a secret, or null if the
 * player already knows it. Items without a rule of their own (Auto Speed,
 * New Table, anything added later) are secrets for as long as they're
 * locked, and use their own lock reason, e.g. "Unlock Auto-Shuffle".
 */
export function shopMystery(s: GameState, id: string, lockReason?: string): string | null {
  switch (id) {
    case 'line': return null; // on sale from the first minute; only ever capped
    case 'table': if (newTablesKnown(s)) return null; break; // later only capped
    case 'table_upgrade': return tableUpgradeKnown(s) ? null : tableUpgradeHint(s);
    case 'multi': return multiHandKnown(s) ? null : multiHandHint(s);
    case 'flush':
    case 'straight':
    case 'full_house': {
      if (payoutsKnown(s)) return null;
      return ruleTableCap(s) < payoutTables(s) ? `${ruleReason(s)}.` : `Open ${payoutTables(s)} tables ${FIND_OUT}.`;
    }
    case 'lucky_slot': return staffKnown(s, 'pit') ? null : staffHint(s, 'pit');
    case 'rush_boost':
    case 'rush_length':
    case 'rush_buzz': return rushKnown(s) ? null : lessonHint(s, 'popularity');
    case 'tip_jar': return staffKnown(s, 'floor') ? null : staffHint(s, 'floor');
    case 'valet': return s.fmLessons.visitors ? null : lessonHint(s, 'visitors');
  }
  if (veteran(s)) return null;
  return lockReason ? `${lockReason} ${FIND_OUT}.` : 'Keep playing to find out what this is.';
}

/** How to unlock a trophy whose whole subject is still a secret, or null. */
export function achievementMystery(s: GameState, id: string): string | null {
  if (tier(s, id) > 0) return null;
  switch (id) {
    case 'casino_owner': return tableUpgradeKnown(s) ? null : tableUpgradeHint(s);
    case 'challenge_champion':
    case 'jackpot_baron': return staffKnown(s, 'pit') ? null : staffHint(s, 'pit');
    case 'tip_collector': return staffKnown(s, 'floor') ? null : staffHint(s, 'floor');
    case 'cashed_out': return s.platinumUnlocked ? null : cashOutHint();
    case SET_IDS.royalCourt: return handUpgradesKnown(s) ? null : handUpgradesHint(s);
    case 'hot_hands': return hotTablesKnown(s) ? null : lessonHint(s, 'hot');
    default: return null;
  }
}

/** How to unlock the thing a sound belongs to while it's a secret, or null. */
export function sfxMystery(s: GameState, id: SfxId): string | null {
  switch (id) {
    case 'mission':
    case 'weekly':
    case 'tips': return staffKnown(s, 'floor') ? null : staffHint(s, 'floor');
    case 'warm':
    case 'rushStart':
    case 'rushEnd': return rushKnown(s) ? null : lessonHint(s, 'popularity');
    case 'hotCall':
    case 'hotClaim': return hotTablesKnown(s) ? null : lessonHint(s, 'hot');
    case 'betSpin':
    case 'betWin':
    case 'betLose': return veteran(s) || s.fmLessons.visitors ? null : lessonHint(s, 'visitors');
    case 'handUp': return handUpgradesKnown(s) ? null : handUpgradesHint(s);
    case 'boxSpin':
    case 'charm':
    case 'charmBig':
    case 'jackpot': return staffKnown(s, 'pit') ? null : staffHint(s, 'pit');
    case 'table': return newTablesKnown(s) ? null : `Unlock Auto-Shuffle ${FIND_OUT}.`;
    case 'tableUp': return tableUpgradeKnown(s) ? null : tableUpgradeHint(s);
    case 'cashout': return s.platinumUnlocked ? null : cashOutHint();
    default: return null;
  }
}

/** A Back Room challenge's reward, without naming anything still secret. */
export function trialReward(s: GameState, id: TrialId, tiers: number): string {
  if (id === 'skeleton_crew' && !rushKnown(s)) return `A mystery bonus. Open ${LESSONS.popularity} tables to see it`;
  return TRIALS[id].reward(tiers);
}

/** What one hand counts for in a one-table challenge, here and on a better
 *  table, or '' for the other challenges. */
export function trialWorthText(s: GameState, id: TrialId): string {
  const { hand } = TRIALS[id];
  const table = s.tables.find((t) => t.id === seatedTableId(s));
  if (!hand || !table) return '';
  if (!tableUpgradeKnown(s)) return 'A mystery upgrade makes each one count for more';
  const now = handTrialWorth(hand, table);
  const type = hand === 'One Pair' ? 'Pair' : hand;
  const next = now + HAND_TRIAL_PER_TYPE;
  return `×${now} at Table ${table.id} · ${now > 1 ? `×${next} with another ${type} upgrade` : `×${next} on a ${type} Table`}`;
}

/** A trophy's reward line, without naming anything still secret. */
export function rewardText(s: GameState, def: AchievementDef, t: number): string {
  if (!multiHandKnown(s)) {
    if (def.id === 'line_collector' && t <= 1) return 'Unlocks a mystery upgrade in the Shop';
    if (def.id === SET_IDS.statistician) return 'Improves a mystery upgrade in the Shop';
  }
  if (def.id === 'shuffle_master' && t === def.tiers.length && !tableUpgradeKnown(s)) {
    return `Max decks +5 · tables can reach ${TABLE_DECK_COUNT}, and then…?`;
  }
  return def.rewardHint(t);
}
