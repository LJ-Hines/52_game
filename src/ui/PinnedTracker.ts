/**
 * PinnedTracker: the pinned achievement's card on the Game tab, beside the NEXT
 * STEP card (both drawn by GoalCard.ts). It says what to do and what that wins.
 * Click it to open Achievements; pin a different one with ☆ on any card there.
 */
import type { GameState } from '../game/state';
import { ACHIEVEMENTS, progressFor, handInputs, staffInputs, setInputs } from '../game/achievements';
import { MYSTERY_NAME, achievementMystery, rewardText } from '../game/mysteries';
import { h } from '../utils/dom';
import { formatMoney, formatShort } from '../utils/format';
import { GoalCard } from './GoalCard';

/** A reward in a few words: the card has one line for it, the Achievements tab has the rest. */
const short = (s: string): string => s
  .replace(/\s*\([^)]*\)/g, '').replace(/ · .*$/, '')
  .replace(/ (value|in the [Ss]hop|in the house|between jobs)$/, '')
  .replace(/ per (Spade|Heart|Diamond|Club) flush$/, ' per flush')
  .replace(/^Unlocks a mystery/, 'A mystery').replace(/^Shuffle chain/, 'Chain')
  .replace(/^Hot tables pay/, 'Hot tables').replace(/^A dropped shuffle chain.*half the speed$/, 'Slower chain drops')
  .replace(/^Tables put (\d+%).*jackpot$/, 'Jackpot takes $1');

export function PinnedTracker({ state, onOpen }: { state: GameState; onOpen: () => void }): { el: HTMLElement; refresh: () => void; destroy: () => void } {
  const card = GoalCard({
    class: 'fx-pinned',
    tag: h('span', { class: 'fx-tagbox__tag fx-cardtag' }, 'CURRENT ', h('br'), 'ACHIEVEMENT'),
    onClick: onOpen,
  });

  function refresh(): void {
    const id = state.pinnedAchievementId;
    const def = id ? ACHIEVEMENTS[id] : null;
    const none = { kind: '', place: '›', art: '', icon: '★', name: '', noteTag: '', note: '', meter: null, title: 'Click to open Achievements' };
    if (!def) {
      card.paint({ ...none, icon: '☆', name: 'None picked', text: 'Press ☆ on an achievement to follow it here' });
      return;
    }
    const mystery = achievementMystery(state, def.id);
    if (mystery !== null) {
      card.paint({ ...none, icon: '?', name: MYSTERY_NAME, text: mystery.split('. ')[0]!, title: `${mystery}\n${none.title}` });
      return;
    }
    const prog = progressFor(def, {
      totalShuffles: state.stats.totalShuffles,
      totalLinesBought: state.stats.totalLinesBought,
      ...handInputs(state),
      lifetimeMoney: state.stats.lifetimeMoney,
      uniqueShuffles: state.shuffleArchive.uniqueCount,
      bestCombo: state.combo.bestChain,
      bestHold: state.combo.bestHold,
      momentCounts: state.momentCounts,
      autoShuffleUnlocked: state.shop.autoShuffleUnlocked,
      casinosOwned: state.totalCharms(),
      ...staffInputs(state),
      ...setInputs(state),
      claimedTiers: state.achievementTiers,
    });
    const look = { art: def.id, icon: def.emblem ?? '★', name: def.name };
    if (prog.complete) {
      card.paint({
        ...none, ...look,
        text: 'Mastered! Pick another ☆',
        meter: { pct: 1, have: '', goal: '', full: prog.totalTiers > 1 ? 'ALL TIERS DONE' : 'DONE' },
      });
      return;
    }
    const num = def.metric === 'lifetime $' ? formatMoney : formatShort;
    const text = def.describe(prog.tier);
    const reward = rewardText(state, def, prog.tier + 1);
    card.paint({
      ...look,
      kind: 'TIER ', place: `${prog.tier + 1}/${prog.totalTiers} ›`,
      text: text.replace(/ without letting it fall$/, ''),
      noteTag: 'WIN', note: short(reward),
      meter: { pct: prog.current / Math.max(1, prog.target), have: num(prog.current), goal: num(prog.target) },
      title: `${def.name}: ${text}\nReward: ${reward}\nClick to open Achievements`,
    });
  }
  refresh();
  return { el: card.el, refresh, destroy: card.destroy };
}
