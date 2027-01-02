/**
 * AchievementsPanel — "The Trophy Room", laid out like the Shop
 * (storefront.ts): HOME, then one sign per achievement group down the side.
 * HOME has the tracked (pinned) trophy, the one closest to its next tier, and
 * every trophy finished since the player last looked. The tab always opens
 * there, and it's the only section that says NEW. An open group shows its trophies as one line each: picture, name and what it asks,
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
import { officeArt } from '../art/officeArt';
import { shortReward } from '../PinnedTracker';
import { NewMarks } from '../newMarks';
import { roman } from '../../game/trials';
import { sectionPages } from '../sectionPages';
import { tagBox, type TagTone } from '../tagBox';
import { unseen } from '../../game/whatsNew';
import { Storefront, storeSection, sumBox, setSum } from '../storefront';

/** Short names for the signs. */
const SIGN: Record<AchievementGroup, string> = {
  general: 'GENERAL', hand: 'HANDS', flush: 'FLUSHES', set: 'SETS', casino: 'CASINO', staff: 'STAFF', moment: 'MOMENTS',
};

const HOME = 'trophy-home';

export function AchievementsPanel(state: GameState): HTMLElement {
  const store = Storefront({
    id: 'achievements', cls: 'fx-pane view--achievements', title: 'THE TROPHY ROOM', label: 'Achievement groups',
    onOpen: () => view.refresh(true),
  });
  const { root, counter: host } = store;
  const news = NewMarks(state, 'achievements');
  store.startOn(HOME);
  const pages = sectionPages(root, host, { items: '.fx-tgoal, .fx-thome__lead, .fx-thome > .fx-tnew' });

  /** Finished since the last visit, and the tier each was on then. They stay
   *  listed until the tab is left, so looking at one doesn't lose the rest. */
  const fresh = new Map<string, number>();
  function gather(): void {
    for (const id of unseen(state, 'achievements')) if (!fresh.has(id)) fresh.set(id, state.trophySeen?.[id] ?? 0);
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

  // ---------- HOME ----------

  /** The trophy furthest along to its next tier, the tracked one aside. Picked
   *  again only when something finishes, the star moves or HOME is opened, so
   *  two close ones never swap places while you read. */
  let closest: string | null = null;
  let pickedFor = '';
  function pickClosest(rows: Row[]): void {
    const now = JSON.stringify([store.open(), state.pinnedAchievementId, rows.map((r) => [r.prog.tier, r.mystery === null])]);
    if (now === pickedFor) return;
    pickedFor = now;
    const far = (r: Row): number => r.prog.current / Math.max(1, r.prog.target);
    closest = rows.filter((r) => !r.prog.complete && r.mystery === null && r.def.id !== state.pinnedAchievementId)
      .sort((a, b) => far(b) - far(a))[0]?.def.id ?? null;
  }

  /** One of the two boxes at the top of HOME. */
  function goal(tag: string, tone: TagTone, r: Row | undefined, none: string): HTMLElement {
    const box = ((): HTMLElement => {
      if (!r) return tagBox(tag, tone, h('p', { class: 'fx-tgoal__none' }, none));
      const { def, prog, pct } = r;
      const on = state.pinnedAchievementId === def.id;
      const secret = r.mystery !== null;
      const star = h('button', {
        class: 'fx-tgoal__star' + (on ? ' is-on' : ''), type: 'button', dataset: { pin: def.id },
        aria: { label: on ? `Stop tracking ${secret ? MYSTERY_NAME : def.name}` : `Track ${def.name}`, pressed: String(on) },
      }, h('i', { aria: { hidden: 'true' } }, on ? '★' : '☆'), on ? null : 'TRACK');
      return tagBox(tag, tone, h('div', { class: 'fx-tgoal__in', dataset: { goal: def.id } },
        h('div', { class: 'fx-store__pic', aria: { hidden: 'true' } }, ...windowArt(secret ? '' : def.id, secret ? MYSTERY_ICON : def.emblem ?? '★')),
        h('div', { class: 'fx-tgoal__what' },
          h('b', {}, secret ? MYSTERY_NAME : def.name),
          h('p', {}, secret ? r.mystery : prog.complete ? 'Mastered! Pick another one to track.' : def.describe(prog.tier))),
        star,
        secret ? null : h('div', { class: 'fx-prod__meter' },
          h('span', { class: 'fx-prod__meter-bar' }, h('span', { class: 'fx-prod__meter-fill', style: { width: pct + '%' } })),
          h('b', { class: 'fx-prod__meter-short' }, meterShortFor(r))),
        secret || prog.complete ? null : h('p', { class: 'fx-tgoal__win' }, h('small', {}, 'UNLOCKS'), shortReward(rewardText(state, def, prog.tier + 1)))));
    })();
    box.classList.add('fx-tgoal');
    return box;
  }

  /** A trophy finished since the last visit: what it was and what it won. */
  function newRow(r: Row, from: number): HTMLElement {
    const { def, prog } = r;
    const tiers = prog.totalTiers < 2 ? '' : prog.tier - from > 1 ? ` ${roman(from + 1)}-${roman(prog.tier)}` : ` ${roman(prog.tier)}`;
    return h('button', {
      class: 'fx-tnew', type: 'button', dataset: { id: def.id }, style: def.accent ? { '--acc': def.accent } : {},
      aria: { label: `${def.name}${tiers}, done. Open it` }, onClick: () => store.show(`trophy-${groupOf(r)}`),
    },
      h('span', { class: 'fx-store__pic', aria: { hidden: 'true' } }, ...windowArt(def.id, def.emblem ?? '★')),
      h('b', {}, def.name + tiers),
      h('span', { class: 'fx-tnew__win' }, shortReward(rewardText(state, def, prog.tier))),
      h('i', { aria: { hidden: 'true' } }, '›'));
  }

  function homeSection(rows: Row[]): HTMLElement {
    const byId = (id: string | null): Row | undefined => rows.find((r) => r.def.id === id);
    const list = [...fresh].flatMap(([id, from]) => { const r = byId(id); return r ? [newRow(r, from)] : []; });
    return storeSection({
      slug: HOME, title: 'Home', open: store.open() === HOME,
      head: [sumBox('tiers', 'TIERS EARNED')],
      body: h('div', { class: 'fx-thome' },
        h('div', { class: 'fx-tgoals' },
          goal('TRACKING', 'gold', byId(state.pinnedAchievementId), 'Nothing yet. Press ☆ on any achievement to follow it here and on the Game tab.'),
          goal('NEXT CLOSEST', 'green', byId(closest), 'Nothing left to chase. You have mastered them all!')),
        // (The heading and the first line stay on one page.)
        h('div', { class: 'fx-thome__lead' },
          h('h3', { class: 'fx-thome__h' }, 'NEWLY EARNED', list.length ? h('small', {}, String(list.length)) : null),
          list[0] ?? h('p', { class: 'fx-thome__none' }, 'You\'re all caught up. Achievements you finish wait here until you\'ve seen them.')),
        ...list.slice(1)),
    });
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
    const waiting = store.open() === HOME ? 0 : unseen(state, 'achievements').length;
    store.setSigns([{ slug: HOME, name: 'HOME', fresh: waiting, label: 'Home', art: () => [officeArt('list')] }, ...ACHIEVEMENT_GROUPS.map((g) => {
      const mine = rows.filter((r) => groupOf(r) === g.id);
      const done = mine.filter((r) => r.prog.complete).length;
      // The first trophy that isn't a secret lends the sign its picture.
      const face = mine.find((r) => r.mystery === null)?.def;
      pics.push(face?.id ?? '');
      return {
        slug: `trophy-${g.id}`, name: SIGN[g.id], note: `${done}/${mine.length}`,
        label: `${g.title}, ${done} of ${mine.length} mastered`,
        art: () => windowArt(face?.id ?? '', face ? face.emblem ?? '★' : MYSTERY_ICON),
      };
    })], undefined, pics);
  }

  const view = liveRender({
    state, root, host,
    key: () => {
      const m = model();
      gather();
      if (store.open() === HOME) news.look(HOME, [...fresh.keys()]);
      pickClosest(m.rows);
      return JSON.stringify([state.pinnedAchievementId, closest, [...fresh.keys()], store.open() !== HOME && news.key(), m.rows.map((r) => [r.prog.tier, r.prog.complete, r.mystery, waitingFor(r), r.mystery === null && rewardText(state, r.def, r.prog.tier + 1)])]);
    },
    render: () => {
      const m = model();
      signs(m.rows);
      sink(m.rows);
      // (Cut into pages on phones once it's laid out.)
      requestAnimationFrame(pages.lay);
      return [homeSection(m.rows), ...ACHIEVEMENT_GROUPS.map((g) => {
        const rows = m.rows.filter((r) => groupOf(r) === g.id)
          .sort((a, b) => Number(sunk.has(a.def.id)) - Number(sunk.has(b.def.id)));
        return storeSection({
          slug: `trophy-${g.id}`, title: g.title, open: store.open() === `trophy-${g.id}`,
          head: [sumBox('tiers', 'TIERS EARNED'), sumBox('pin', 'PINNED', 'is-extra')],
          body: h('div', { class: 'fx-store__rows' }, ...rows.map(card)),
          about: rows.some((r) => r.mystery !== null) ? 'Each ? is a trophy for something you haven\'t unlocked yet.' : g.blurb,
        });
      })];
    },
    live: () => {
      const m = model();
      setSum(host, 'tiers', `${m.earned}/${m.total}`, m.earned / m.total, `${Math.floor((m.earned / m.total) * 100)}%`);
      const pinId = state.pinnedAchievementId;
      const pin = !pinId ? 'NONE' : achievementMystery(state, pinId) !== null ? MYSTERY_NAME : ACHIEVEMENTS[pinId]?.name ?? '—';
      setSum(host, 'pin', pin);
      // Meters fill in place — no rebuild needed for progress.
      for (const r of m.rows) {
        for (const el of host.querySelectorAll<HTMLElement>(`.fx-prod[data-id="${r.def.id}"], [data-goal="${r.def.id}"]`)) {
        const fill = el.querySelector<HTMLElement>('.fx-prod__meter-fill');
        if (fill) fill.style.width = r.pct + '%';
        const txt = el.querySelector<HTMLElement>('.fx-prod__meter-text');
        const t = meterTextFor(r);
        if (txt && txt.textContent !== t) txt.textContent = t;
        const short = el.querySelector<HTMLElement>('.fx-prod__meter-short');
        const ts = meterShortFor(r);
        if (short && short.textContent !== ts) short.textContent = ts;
        }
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
  (root as { __cleanup?: () => void }).__cleanup = () => { view.off(); offTier(); offCompact(); news.off(); pages.off(); store.off(); };
  return root;
}
