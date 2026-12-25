/**
 * AchievementsPanel — "The Trophy Room".
 *
 * Storefront header (tiers earned, % complete, pinned trophy) with
 * filters, then one shelf per achievement group. Each trophy card: a
 * display window (emblem, tier pips, ★ pin button, MASTERED stamp), name,
 * what it asks for, NOW / NEXT reward lines and a progress meter.
 *
 * Cards rebuild only when a tier, a whole-percent of progress or the pin
 * changes — never mid-click (see paneKit.liveRender).
 */
import { GameState } from '../../game/state';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_GROUPS,
  progressFor,
  staffInputs,
  setInputs,
  type AchievementDef,
  type AchievementGroup,
} from '../../game/achievements';
import { MYSTERY_NAME, achievementMystery, rewardText } from '../../game/mysteries';
import { h } from '../../utils/dom';
import { formatShort } from '../../utils/format';
import { PaneFront, shelf, segmented, liveRender, compactCards, cardInfo, mysteryCard } from '../paneKit';
import { windowArt } from '../art/cardArt';
import { phonePager } from '../phonePager';

type Filter = 'all' | 'progress' | 'done';

export function AchievementsPanel(state: GameState): HTMLElement {
  let filter: Filter = 'all';

  const filters = segmented<Filter>('Show', [
    { id: 'all', label: 'ALL' },
    { id: 'progress', label: 'IN PROGRESS' },
    { id: 'done', label: 'MASTERED' },
  ], (f) => { filter = f; view.refresh(true); pager.reset(); });

  const front = PaneFront({
    theme: 'trophy',
    title: 'THE TROPHY ROOM',
    sub: 'Every achievement and what it pays. Press ☆ on a trophy to pin it to the top bar; tiers also unlock shop items.',
    purses: [
      { label: 'TIERS EARNED', icon: '★' },
      { label: 'COMPLETE', icon: '%', tone: 'mint' },
      { label: 'PINNED', icon: '☆', tone: 'silver' },
    ],
    tools: [filters.el],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--achievements' }, front.el, host);

  function inputs(): Parameters<typeof progressFor>[1] {
    return {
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
    };
  }

  interface Row { def: AchievementDef; prog: ReturnType<typeof progressFor>; pct: number; mystery: string | null; }
  function model(): { rows: Row[]; earned: number; total: number } {
    const inp = inputs();
    let earned = 0, total = 0;
    const rows = Object.values(ACHIEVEMENTS).map((def) => {
      const prog = progressFor(def, inp);
      earned += prog.tier;
      total += prog.totalTiers;
      const pct = prog.complete ? 100 : Math.min(100, Math.floor((prog.current / Math.max(1, prog.target)) * 100));
      return { def, prog, pct, mystery: achievementMystery(state, def.id) };
    });
    return { rows, earned, total };
  }

  function togglePin(id: string): void {
    state.pinnedAchievementId = state.pinnedAchievementId === id ? null : id;
    state.markChanged();
  }

  function meterTextFor({ def, prog }: Row): string {
    return prog.complete
      ? `${formatShort(prog.current)} ${def.metric ?? ''} · all ${prog.totalTiers} tiers`
      : `${formatShort(prog.current)} / ${formatShort(prog.target)}${def.metric ? ' ' + def.metric : ''} · tier ${prog.tier + 1}`;
  }

  function card(r: Row): HTMLElement {
    const { def, prog, pct } = r;
    if (r.mystery !== null) return mysteryCard(def.id, r.mystery);
    const pinned = state.pinnedAchievementId === def.id;
    const rows: HTMLElement[] = [];
    if (prog.tier > 0) rows.push(h('p', { class: 'fx-prod__row fx-prod__row--now' }, h('span', {}, 'NOW'), h('b', {}, rewardText(state, def, prog.tier))));
    if (!prog.complete) rows.push(h('p', { class: 'fx-prod__row' }, h('span', {}, prog.tier === 0 ? 'REWARD' : 'NEXT'), h('b', {}, rewardText(state, def, prog.tier + 1))));
    const meterText = meterTextFor(r);
    return h('article', {
      class: `fx-prod${prog.complete ? ' is-complete' : ''}${pinned ? ' is-pinned' : ''}${prog.tier === 0 ? ' is-faded' : ''}`,
      dataset: { id: def.id },
      style: def.accent ? { '--acc': def.accent } : {},
    },
      h('div', { class: 'fx-prod__window' },
        h('button', {
          class: 'fx-prod__pin' + (pinned ? ' is-on' : ''), type: 'button',
          dataset: { pin: def.id },
          title: pinned ? 'Unpin from the top bar' : 'Pin to the top bar',
          aria: { label: pinned ? `Unpin ${def.name}` : `Pin ${def.name}`, pressed: String(pinned) },
        }, pinned ? '★' : '☆'),
        ...windowArt(def.id, def.emblem ?? '★'),
        h('div', { class: 'fx-prod__pips', aria: { label: `Tier ${prog.tier} of ${prog.totalTiers}` } },
          ...Array.from({ length: prog.totalTiers }, (_, i) => h('span', { class: i < prog.tier ? 'on' : '' }))),
        h('span', { class: 'fx-prod__badge' }, prog.complete ? '★ MAX' : `T${prog.tier}/${prog.totalTiers}`),
        prog.complete ? h('span', { class: 'fx-prod__stamp' }, 'MASTERED') : null,
      ),
      cardInfo(def.name,
        h('p', { class: 'fx-prod__desc' }, def.describe(prog.tier)),
        rows.length ? h('div', { class: 'fx-prod__rows' }, ...rows) : null,
        h('div', { class: 'fx-prod__meter' },
          h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', style: { width: pct + '%' } })),
          h('span', { class: 'fx-prod__meter-text' }, meterText))),
    );
  }

  const view = liveRender({
    state, root, host,
    key: () => {
      const m = model();
      return JSON.stringify([filter, state.pinnedAchievementId, m.rows.map((r) => [r.prog.tier, r.prog.complete, r.mystery, r.mystery === null && rewardText(state, r.def, r.prog.tier + 1)])]);
    },
    render: () => {
      const m = model();
      const byGroup = new Map<AchievementGroup, Row[]>();
      for (const r of m.rows) {
        const g = r.def.group ?? 'general';
        if (!byGroup.has(g)) byGroup.set(g, []);
        byGroup.get(g)!.push(r);
      }
      const out: Node[] = [];
      for (const grp of ACHIEVEMENT_GROUPS) {
        let rows = byGroup.get(grp.id) ?? [];
        const done = rows.filter((r) => r.prog.complete).length;
        if (filter === 'progress') rows = rows.filter((r) => !r.prog.complete);
        if (filter === 'done') rows = rows.filter((r) => r.prog.complete);
        if (!rows.length) continue;
        out.push(shelf({
          slug: `trophy-${grp.id}`,
          title: grp.title,
          blurb: rows.some((r) => r.mystery !== null) ? 'Each ? is a trophy for something you haven\'t unlocked yet.' : grp.blurb,
          badge: `${done}/${(byGroup.get(grp.id) ?? []).length} MASTERED`,
          body: rows.map(card),
        }));
      }
      if (!out.length) {
        out.push(h('div', { class: 'fx-shop__empty' },
          h('b', {}, filter === 'done' ? 'NO TROPHIES MASTERED YET' : 'EVERY TROPHY MASTERED'),
          h('span', {}, filter === 'done' ? 'Max out all tiers of an achievement to see it here.' : 'Nothing left to chase. Legendary.')));
      }
      return out;
    },
    live: () => {
      const m = model();
      front.setPurse(0, `${m.earned}/${m.total}`);
      front.setPurse(1, `${m.total ? Math.floor((m.earned / m.total) * 100) : 0}%`);
      const pinId = state.pinnedAchievementId;
      const pin = !pinId ? 'NONE' : achievementMystery(state, pinId) !== null ? MYSTERY_NAME : ACHIEVEMENTS[pinId]?.name ?? '—';
      front.setPurse(2, pin.toUpperCase());
      filters.sync(filter);
      // Meters fill in place — no rebuild needed for progress.
      for (const r of m.rows) {
        const el = host.querySelector<HTMLElement>(`.fx-prod[data-id="${r.def.id}"]`);
        if (!el) continue;
        const fill = el.querySelector<HTMLElement>('.fx-prod__meter-fill');
        if (fill) fill.style.width = r.pct + '%';
        const txt = el.querySelector<HTMLElement>('.fx-prod__meter-text');
        const t = meterTextFor(r);
        if (txt && txt.textContent !== t) txt.textContent = t;
      }
    },
  });

  host.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pin]');
    if (b) togglePin(b.dataset.pin!);
  });

  // Flash a trophy when it tiers up.
  const offTier = state.events.on('achievement', (ev) => {
    const el = host.querySelector(`.fx-prod[data-id="${ev.id}"]`);
    if (!el) return;
    el.classList.remove('is-flash');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('is-flash');
  });

  const offCompact = compactCards(root);
  const pager = phonePager(root, {
    id: 'achievements',
    shelves: {
      'trophy-general': ['★', 'GENERAL'],
      'trophy-hand': ['♛', 'HANDS'],
      'trophy-flush': ['♠', 'FLUSH'],
      'trophy-set': ['▤', 'SETS'],
      'trophy-casino': ['◆', 'CASINO'],
      'trophy-staff': ['♟', 'STAFF'],
      'trophy-moment': ['✦', 'MOMENTS'],
    },
  });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offTier(); offCompact(); pager.off(); };
  return root;
}
