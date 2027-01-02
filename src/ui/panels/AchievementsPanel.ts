/**
 * AchievementsPanel — "The Trophy Room", laid out like the Shop
 * (storefront.ts): one sign per achievement group down the side, and the
 * open group's trophies as one line each: picture, name and what it asks,
 * NOW / NEXT reward (PC), progress bar, ☆ pin. On phones, tapping a line
 * opens the whole card; its ☆ pins straight from the list.
 *
 * Cards rebuild only when a tier or the pin changes — never mid-click
 * (see paneKit.liveRender). Progress bars fill in place.
 */
import { GameState } from '../../game/state';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_GROUPS,
  achievementInputs,
  awayCounts,
  progressFor,
  rawInputs,
  type AchievementDef,
  type AchievementGroup,
} from '../../game/achievements';
import { MYSTERY_ICON, MYSTERY_NAME, achievementMystery, rewardText } from '../../game/mysteries';
import { h } from '../../utils/dom';
import { formatShort } from '../../utils/format';
import { liveRender, compactCards, cardInfo, mysteryCard } from '../paneKit';
import { windowArt } from '../art/cardArt';
import { NewMarks } from '../newMarks';
import { Storefront, storeSection, sumBox, setSum } from '../storefront';

/** Short names for the signs. */
const SIGN: Record<AchievementGroup, string> = {
  general: 'GENERAL', hand: 'HANDS', flush: 'FLUSHES', set: 'SETS', casino: 'CASINO', staff: 'STAFF', moment: 'MOMENTS',
};

export function AchievementsPanel(state: GameState): HTMLElement {
  const store = Storefront({
    id: 'achievements', cls: 'fx-pane view--achievements', title: 'THE TROPHY ROOM', label: 'Achievement groups',
    onOpen: () => view.refresh(true),
  });
  const { root, counter: host } = store;
  const news = NewMarks(state, 'achievements');
  const idsIn = (slug: string): string[] =>
    Object.values(ACHIEVEMENTS).filter((d) => `trophy-${d.group ?? 'general'}` === slug).map((d) => d.id);
  // Opened from the menu's count: start on the first group with something new.
  {
    const first = ACHIEVEMENT_GROUPS.map((g) => `trophy-${g.id}`).find((slug) => news.count(idsIn(slug)) > 0);
    if (first && !news.count(idsIn(store.open()))) store.startOn(first);
  }

  function inputs(): Parameters<typeof progressFor>[1] {
    return { ...achievementInputs(state), claimedTiers: state.achievementTiers };
  }

  /** Done while away, so not counted until Be Back Soon is earned. */
  function waitingFor({ def, prog }: Row): number {
    if (prog.complete || awayCounts(state)) return 0;
    return progressFor(def, rawInputs(state)).current - progressFor(def, achievementInputs(state)).current;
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

  /** The same, short enough to sit on the bar of a closed row. */
  function meterShortFor({ prog }: Row): string {
    return prog.complete ? 'MASTERED' : `${formatShort(prog.current)} / ${formatShort(prog.target)}`;
  }

  function card(r: Row): HTMLElement {
    const { def, prog, pct } = r;
    if (r.mystery !== null) return mysteryCard(def.id, r.mystery);
    const pinned = state.pinnedAchievementId === def.id;
    const rows: HTMLElement[] = [];
    if (prog.tier > 0) rows.push(h('p', { class: 'fx-prod__row fx-prod__row--now' }, h('span', {}, 'NOW'), h('b', {}, rewardText(state, def, prog.tier))));
    if (!prog.complete) rows.push(h('p', { class: 'fx-prod__row' }, h('span', {}, prog.tier === 0 ? 'REWARD' : 'NEXT'), h('b', {}, rewardText(state, def, prog.tier + 1))));
    const wait = waitingFor(r);
    if (wait) rows.push(h('p', { class: 'fx-prod__row' }, h('span', {}, 'AWAY'), h('b', {}, `+${formatShort(wait)} waits for ${ACHIEVEMENTS.be_back_soon!.name}`)));
    const meterText = meterTextFor(r);
    return h('article', {
      class: `fx-prod${prog.complete ? ' is-complete' : ''}${pinned ? ' is-pinned' : ''}${prog.tier === 0 ? ' is-faded' : ''}`,
      dataset: { id: def.id },
      style: def.accent ? { '--acc': def.accent } : {},
    },
      h('button', {
        class: 'fx-prod__pin' + (pinned ? ' is-on' : ''), type: 'button',
        dataset: { pin: def.id },
        title: pinned ? 'Unpin from the top bar' : 'Pin to the top bar',
        aria: { label: pinned ? `Unpin ${def.name}` : `Pin ${def.name}`, pressed: String(pinned) },
      }, pinned ? '★' : '☆'),
      h('div', { class: 'fx-prod__window' },
        ...windowArt(def.id, def.emblem ?? '★'),
        news.has(def.id) ? h('span', { class: 'fx-prod__new' }, 'NEW') : null,
        h('div', { class: 'fx-prod__pips', aria: { label: `Tier ${prog.tier} of ${prog.totalTiers}` } },
          ...Array.from({ length: prog.totalTiers }, (_, i) => h('span', { class: i < prog.tier ? 'on' : '' }))),
        h('span', { class: 'fx-prod__badge' }, prog.complete ? '★ MAX' : `T${prog.tier}/${prog.totalTiers}`),
        prog.complete ? h('span', { class: 'fx-prod__stamp' }, 'MASTERED') : null,
      ),
      cardInfo(def.name,
        h('p', { class: 'fx-prod__desc', title: def.describe(prog.tier) }, def.describe(prog.tier)),
        rows.length ? h('div', { class: 'fx-prod__rows' }, ...rows) : null,
        h('div', { class: 'fx-prod__meter' },
          h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', style: { width: pct + '%' } })),
          h('b', { class: 'fx-prod__meter-short' }, meterShortFor(r)),
          h('span', { class: 'fx-prod__meter-text' }, meterText))),
    );
  }

  const groupOf = (r: Row): AchievementGroup => r.def.group ?? 'general';

  /** Mastered trophies go to the end of the list, but only when a list is
   *  opened, so no line moves while you are reading. */
  let sunkFor = '';
  const sunk = new Set<string>();
  function sink(rows: Row[]): void {
    if (sunkFor === store.open()) return;
    sunkFor = store.open();
    sunk.clear();
    for (const r of rows) if (r.prog.complete) sunk.add(r.def.id);
  }

  function signs(rows: Row[]): void {
    const pics: string[] = [];
    store.setSigns(ACHIEVEMENT_GROUPS.map((g) => {
      const mine = rows.filter((r) => groupOf(r) === g.id);
      const done = mine.filter((r) => r.prog.complete).length;
      // The first trophy that isn't a secret lends the sign its picture.
      const face = mine.find((r) => r.mystery === null)?.def;
      pics.push(face?.id ?? '');
      return {
        slug: `trophy-${g.id}`, name: SIGN[g.id], fresh: `trophy-${g.id}` !== store.open() && news.count(mine.map((r) => r.def.id)) > 0, note: `${done}/${mine.length}`,
        label: `${g.title}, ${done} of ${mine.length} mastered`,
        art: () => windowArt(face?.id ?? '', face ? face.emblem ?? '★' : MYSTERY_ICON),
      };
    }), undefined, pics);
  }

  const view = liveRender({
    state, root, host,
    key: () => {
      const m = model();
      news.look(store.open(), idsIn(store.open()));
      return JSON.stringify([state.pinnedAchievementId, news.key(), m.rows.map((r) => [r.prog.tier, r.prog.complete, r.mystery, waitingFor(r), r.mystery === null && rewardText(state, r.def, r.prog.tier + 1)])]);
    },
    render: () => {
      const m = model();
      signs(m.rows);
      sink(m.rows);
      return ACHIEVEMENT_GROUPS.map((g) => {
        const rows = m.rows.filter((r) => groupOf(r) === g.id)
          .sort((a, b) => Number(sunk.has(a.def.id)) - Number(sunk.has(b.def.id)));
        return storeSection({
          slug: `trophy-${g.id}`, title: g.title, open: store.open() === `trophy-${g.id}`,
          head: [sumBox('tiers', 'TIERS EARNED'), sumBox('pin', 'PINNED', 'is-extra')],
          body: h('div', { class: 'fx-store__rows' }, ...rows.map(card)),
          about: rows.some((r) => r.mystery !== null) ? 'Each ? is a trophy for something you haven\'t unlocked yet.' : g.blurb,
        });
      });
    },
    live: () => {
      const m = model();
      setSum(host, 'tiers', `${m.earned}/${m.total}`, m.earned / m.total, `${Math.floor((m.earned / m.total) * 100)}%`);
      const pinId = state.pinnedAchievementId;
      const pin = !pinId ? 'NONE' : achievementMystery(state, pinId) !== null ? MYSTERY_NAME : ACHIEVEMENTS[pinId]?.name ?? '—';
      setSum(host, 'pin', pin);
      // Meters fill in place — no rebuild needed for progress.
      for (const r of m.rows) {
        const el = host.querySelector<HTMLElement>(`.fx-prod[data-id="${r.def.id}"]`);
        if (!el) continue;
        const fill = el.querySelector<HTMLElement>('.fx-prod__meter-fill');
        if (fill) fill.style.width = r.pct + '%';
        const txt = el.querySelector<HTMLElement>('.fx-prod__meter-text');
        const t = meterTextFor(r);
        if (txt && txt.textContent !== t) txt.textContent = t;
        const short = el.querySelector<HTMLElement>('.fx-prod__meter-short');
        const ts = meterShortFor(r);
        if (short && short.textContent !== ts) short.textContent = ts;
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

  const offCompact = compactCards(root, { through: '.fx-prod__pin' });
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offTier(); offCompact(); news.off(); store.off(); };
  return root;
}
