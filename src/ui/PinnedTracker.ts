/**
 * PinnedTracker — the pinned achievement's progress card. Sits on the Game
 * tab's stage, just above the "next goal" card (bottom-left). Click it to
 * open Achievements; pin a different one with ☆ on any achievement card.
 */
import type { GameState } from '../game/state';
import { ACHIEVEMENTS, progressFor, staffInputs, setInputs } from '../game/achievements';
import { MYSTERY_NAME, achievementMystery } from '../game/mysteries';
import { h } from '../utils/dom';
import { formatShort } from '../utils/format';

export function PinnedTracker({ state, onOpen }: { state: GameState; onOpen: () => void }): { el: HTMLElement; refresh: () => void } {
  const tier = h('span', { class: 'fx-pinned__tier' }, '');
  const name = h('span', { class: 'fx-pinned__name' }, '');
  const fill = h('span', { class: 'fx-pinned__fill' });
  const meta = h('span', { class: 'fx-pinned__meta' }, '');
  const el = h('button', {
    class: 'fx-pinned',
    type: 'button',
    title: 'Pinned achievement — click to open Achievements',
    onClick: onOpen,
  },
    h('span', { class: 'fx-tagbox__tag fx-cardtag' }, 'CURRENT', h('br'), 'ACHIEVEMENT'),
    h('i', { class: 'fx-pinned__cup', aria: { hidden: 'true' } }, '★'),
    // Same stack as the NEXT STEP card: small label, white text, bar.
    h('span', { class: 'fx-pinned__body' }, tier, name, meta, h('span', { class: 'fx-pinned__bar' }, fill)),
  );

  function refresh(): void {
    const id = state.pinnedAchievementId;
    const def = id ? ACHIEVEMENTS[id] : null;
    const set = (n: HTMLElement, t: string): void => { if (n.textContent !== t) n.textContent = t; };
    if (!def) {
      set(tier, '');
      set(name, 'Pin an achievement');
      fill.style.width = '0%';
      set(meta, '');
      return;
    }
    if (achievementMystery(state, def.id) !== null) {
      set(tier, 'LOCKED');
      set(name, MYSTERY_NAME);
      fill.style.width = '0%';
      set(meta, '');
      return;
    }
    const prog = progressFor(def, {
      totalShuffles: state.stats.totalShuffles,
      totalLinesBought: state.stats.totalLinesBought,
      totalPairs: state.stats.totalPairs,
      flushesBySuit: state.stats.flushesBySuit,
      royalFlushesFound: state.stats.royalFlushesFound,
      straightFlushesFound: state.stats.straightFlushesFound,
      fourOfAKindsFound: state.stats.fourOfAKindsFound,
      fullHousesFound: state.stats.fullHousesFound,
      straightsFound: state.stats.straightsFound,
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
    const pct = prog.complete ? 100 : Math.min(100, Math.floor((prog.current / Math.max(1, prog.target)) * 100));
    set(name, def.name);
    if (fill.style.width !== pct + '%') fill.style.width = pct + '%';
    set(tier, prog.complete ? 'COMPLETE' : `TIER ${prog.tier} OF ${prog.totalTiers}`);
    set(meta, prog.complete ? '' : `${formatShort(prog.current)} / ${formatShort(prog.target)}`);
  }
  refresh();
  return { el, refresh };
}
