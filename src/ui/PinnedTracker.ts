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

/** "(was …)" and the small print after a · are for the Achievements tab. */
const short = (s: string): string => s.replace(/\s*\([^)]*\)/g, '').replace(/ · .*$/, '');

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
      card.paint({ ...none, icon: '?', name: MYSTERY_NAME, text: mystery });
      return;
    }
    const prog = progressFor(def, {
      totalShuffles: state.stats.totalShuffles,
      totalLinesBought: state.stats.totalLinesBought,
      ...handInputs(state),
      lifetimeMoney: state.stats.lifetimeMoney,
      uniqueShuffles: state.shuffleArchive.uniqueCount,
      bestCombo: state.combo.bestChain,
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
        text: 'Mastered! Press ☆ on another one to follow it',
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
      text,
      noteTag: 'WIN', note: short(reward),
      meter: { pct: prog.current / Math.max(1, prog.target), have: num(prog.current), goal: num(prog.target) },
      title: `${def.name}: ${text}\nReward: ${reward}\nClick to open Achievements`,
    });
  }
  refresh();
  return { el: card.el, refresh, destroy: card.destroy };
}
