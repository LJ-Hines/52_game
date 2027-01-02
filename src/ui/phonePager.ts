/**
 * phonePager — on phones, a tab shows one screenful at a time instead of
 * one long scroll.
 *
 *   bar      pinned to the bottom: ◀ [a button per shelf] ▶
 *   pages    shelves that share a `page` name show together; a page
 *            with more tiles than fit is cut into parts to suit the
 *            screen; ▶ steps through the parts, then on to the next page.
 *            Swiping left / right does the same.
 *            A tab that is one shelf shows PAGE 1 / 3, or a button per part
 *            when what each part starts with has a `data-page-name`.
 *   fill     a `.fx-fill` block gets `--room`, the height left on the screen,
 *            to stretch to (its CSS says how).
 *   ⓘ sign   the room's description (and the shelf's) opens from its sign.
 *
 * Panels keep rendering every shelf; this only hides what isn't on the
 * current page, so desktop is untouched. The last page of each tab is
 * remembered while the game is open.
 */
import { h, replaceChildren } from '../utils/dom';
import { COMPACT_CARDS_MQ } from './paneKit';

/** Things a page can be cut between, and the block (with its heading) each sits in. */
const ITEMS = [
  '.fx-shelf__items > :not([data-more])', '.fx-hrow', '.fx-urow', '.fx-ranks__row', '.fx-ranks__open',
  '.fx-ledger__page', '.fx-shelf__free > .fx-paper', '.fx-part', '.fx-ltable', '.fx-spare', '.fx-desk > *', '.fx-wanted__poster', '.fx-laps > *', '.fx-push__shelf > *',
  '.fx-msn__set', '.fx-auto-desk__btn', '.fx-auto-tables > *', '.fx-bgoal', '.fx-blog__row',
].join(', ');
const BLOCKS = '.fx-bgoals, .fx-blog, .fx-msn, .fx-auto-desk, .fx-auto-tables, .fx-push__shelf, .fx-laps, .fx-wanted, .fx-lucky__grid, .fx-spares, .fx-desk, .fx-ranks, .fx-ledger, .fx-hrows, .fx-urows, .fx-shelf__items, .fx-shelf__free';
/** Shown on a shelf's first part only, so later parts hold more. */
const FIRST_PART_ONLY = '.fx-fame__stage, .fx-wanted__top';
/** Space kept clear under the last tile: frame, padding and a little air. */
const BOTTOM_GAP = 16;

const remembered = new Map<string, { shelf: string; part: number }>();

const turners = new WeakMap<Element, (el: Element) => void>();
/** Turn a tab to the page holding `el` (does nothing on a tab without pages). */
export function turnToPageWith(el: Element): void {
  for (let root: Element | null = el; root; root = root.parentElement) turners.get(root)?.(el);
}
/** Anything else with pages of its own (the Game tab's dock) can join in. */
export function onTurnTo(root: Element, turn: (el: Element) => void): void { turners.set(root, turn); }

export interface PhonePager {
  /** Back to the first part of the shelf (after a filter change). */
  reset(): void;
  /** Open a shelf by slug. */
  show(slug: string): void;
  off(): void;
}

export function phonePager(root: HTMLElement, opts: {
  /** Names the tab, to remember its page. */
  id: string;
  /** Bar button per page (a shelf's `page` or slug): [icon, short name]. */
  shelves: Record<string, readonly [string, string]>;
  /** Page to open on the first visit (default: the first). */
  first?: string;
}): PhonePager {
  const mq = window.matchMedia(COMPACT_CARDS_MQ);
  const at = remembered.get(opts.id) ?? { shelf: opts.first ?? '', part: 0 };
  remembered.set(opts.id, at);
  /** First item of each part of the current shelf. */
  let cuts: number[] = [0];
  let barKey = '';

  const middle = h('div', { class: 'fx-pager__tabs', role: 'group', aria: { label: 'Pages' } });
  const arrow = (dir: 1 | -1): HTMLElement => h('button', {
    class: 'fx-pager__arrow', type: 'button',
    aria: { label: dir > 0 ? 'Next page' : 'Previous page' },
    onClick: () => go(dir),
  }, dir > 0 ? '▶' : '◀');
  const bar = h('nav', { class: 'fx-pager', aria: { label: 'Flick through this tab' } }, arrow(-1), middle, arrow(1));
  root.classList.add('fx-paged');
  root.appendChild(bar);

  // The sign doubles as the ⓘ button for the descriptions hidden on phones.
  const sign = root.querySelector<HTMLElement>('.fx-front__sign, .fx-shop__sign');
  const about = h('p', {}, '');
  const blurb = h('p', {}, '');
  const info = h('button', {
    class: 'fx-paged__info', type: 'button', aria: { label: 'About this tab', expanded: 'false' },
  }, 'i');
  sign?.append(info, h('div', { class: 'fx-paged__about' }, about, blurb));
  const setInfo = (open: boolean): void => {
    if (open) about.textContent = sign?.querySelector('.fx-front__sub, .fx-shop__sign-sub')?.textContent ?? '';
    sign?.classList.toggle('is-info', open);
    info.setAttribute('aria-expanded', String(open));
  };
  const onSign = (): void => setInfo(!sign!.classList.contains('is-info'));
  sign?.addEventListener('click', onSign);

  /** Shelves grouped into pages, in order. */
  interface Page { slug: string; shelves: HTMLElement[] }
  const pages = (): Page[] => {
    const out: Page[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.fx-shelf[data-shelf]')) {
      const slug = el.dataset.shelf!;
      const same = out.find((p) => p.slug === slug);
      if (same) same.shelves.push(el);
      else out.push({ slug, shelves: [el] });
    }
    return out;
  };
  const within = <T extends HTMLElement>(p: Page, sel: string): T[] => p.shelves.flatMap((s) => [...s.querySelectorAll<T>(sel)]);
  const isOff = (el: Element, off: boolean): void => { el.classList.toggle('fx-off', off); };
  const box = (el: Element): DOMRect => el.getBoundingClientRect();

  const typing = (): HTMLElement | null =>
    root.querySelector<HTMLElement>('input:not([type="checkbox"]):focus, textarea:focus');

  /** Where to cut `items` so each part fits above `limit` (all are laid out now). */
  function measure(items: HTMLElement[], limit: number, freed: number): number[] {
    const out = [0];
    if (!items.length) return out;
    const blockOf = (el: HTMLElement): Element => el.closest(BLOCKS) ?? el.parentElement!;
    let room = limit - box(blockOf(items[0]!)).top;
    // The desk is a frame round its boxes: leave room for its lower edge.
    // (And the Hall of Fame has your own box under the list.)
    const desk = items[0]!.closest('.fx-desk, .fx-fame');
    if (desk) room -= box(desk).bottom - box(items[items.length - 1]!).bottom;
    let block: Element | null = null;
    let heading = 0;
    let start = 0;
    for (let i = 0; i < items.length; i++) {
      const el = items[i]!;
      const r = box(el);
      const b = blockOf(el);
      const firstInBlock = b !== block;
      if (firstInBlock) { block = b; heading = r.top - box(b).top; }
      const top = r.top - heading;
      if (i === 0) start = top;
      else if (r.bottom - start > room) {
        if (out.length === 1) room += freed;
        out.push(i);
        start = top;
      }
    }
    return out;
  }

  /** The app needs to know too, to leave room for the bar (see App.renderView). */
  function setPager(on: boolean): void {
    root.classList.toggle('has-pager', on);
    root.closest('.fx-app')?.classList.toggle('app-pager', on);
  }

  function layout(): void {
    const all = pages();
    if (!mq.matches || !all.length) {
      for (const el of root.querySelectorAll('.fx-off')) isOff(el, false);
      setPager(false);
      return;
    }
    let cur = all.findIndex((p) => p.slug === at.shelf);
    if (cur < 0) { cur = 0; at.part = 0; at.shelf = all[0]!.slug; }
    const page = all[cur]!;
    for (const p of all) for (const s of p.shelves) isOff(s, p !== page);
    root.dataset.page = page.slug;

    const items = within(page, ITEMS);
    // A tile's pop-up is out of the flow, so keep the page as it was cut. Same
    // while typing: the phone's keyboard shrinks the screen, and a fresh cut
    // could move the text box to another page.
    const fills = within(page, '.fx-fill');
    if (!root.querySelector('.fx-pop') && !typing()) {
      // (Cut at its natural height, stretched afterwards.)
      for (const el of fills) el.style.removeProperty('--room');
      for (const el of within(page, '.fx-off')) isOff(el, false);
      const freed = within(page, FIRST_PART_ONLY).reduce((n, el) => n + el.offsetHeight, 0);
      const fit = (withBar: boolean): number[] => {
        setPager(withBar);
        return measure(items, window.innerHeight - window.scrollY - (withBar ? bar.offsetHeight : 0) - BOTTOM_GAP, freed);
      };
      cuts = fit(all.length > 1);
      if (all.length === 1 && cuts.length > 1) cuts = fit(true);
    }
    at.part = Math.max(0, Math.min(at.part, cuts.length - 1));
    const from = cuts[at.part]!;
    const to = cuts[at.part + 1] ?? items.length;
    items.forEach((el, i) => isOff(el, (i < from || i >= to) && !el.classList.contains('fx-pop')));
    for (const el of within(page, FIRST_PART_ONLY)) isOff(el, from > 0);
    // A block (or a shelf sharing the page) with nothing left on this part goes too.
    const holders = page.shelves.length > 1 ? page.shelves : [];
    for (const b of holders) {
      const own = items.filter((el) => b.contains(el));
      isOff(b, own.length ? own.every((el) => el.classList.contains('fx-off')) : from > 0);
    }

    // Pages that fill the screen, so nothing is left over at the bottom.
    const floor = window.innerHeight - (all.length > 1 || cuts.length > 1 ? bar.offsetHeight : 0) - BOTTOM_GAP;
    for (const el of fills) el.style.setProperty('--room', `${Math.floor(floor - window.scrollY - box(el).top) - 2}px`);

    const text = within(page, '.fx-shelf__sign > p').map((p) => p.textContent).join(' ');
    if (blurb.textContent !== text) blurb.textContent = text;
    paintBar(all, cur, within(page, '[data-more]').length > 0, cuts.map((c) => items[c]?.dataset.pageName ?? ''));
  }

  function paintBar(all: Page[], cur: number, more: boolean, names: string[]): void {
    const part = cuts.length > 1 ? `${at.part + 1}/${cuts.length}${more ? '+' : ''}` : '';
    all[cur]!.shelves.forEach((s) => s.querySelector('.fx-shelf__sign')
      ?.setAttribute('data-part', all.length > 1 && all[cur]!.shelves.length === 1 ? part : ''));
    const model = all.map((p) => {
      const [icon, name] = opts.shelves[p.slug] ?? ['·', within(p, 'h3')[0]?.textContent ?? ''];
      return { slug: p.slug, icon, name, ready: within(p, '.fx-prod.is-buy').length > 0 };
    });
    const key = JSON.stringify([model, cur, part, names]);
    if (key === barKey) return;
    barKey = key;
    if (all.length === 1 && names.every(Boolean)) {
      replaceChildren(middle, ...names.map((name, i) => h('button', {
        class: `fx-pager__tab is-named${i === at.part ? ' is-on' : ''}`, type: 'button',
        aria: { pressed: String(i === at.part) }, onClick: () => show(at.shelf, i),
      }, h('span', {}, name))));
      return;
    }
    if (all.length === 1) {
      replaceChildren(middle, h('span', { class: 'fx-pager__count' }, h('small', {}, 'PAGE'), part.replace('/', ' / ')));
      return;
    }
    replaceChildren(middle, ...model.map((m, i) => h('button', {
      class: `fx-pager__tab${i === cur ? ' is-on' : ''}${i === cur && cuts.length > 1 ? ' is-split' : ''}${m.ready ? ' is-ready' : ''}`, type: 'button',
      aria: { pressed: String(i === cur), ...(i === cur && part ? { label: `${m.name}, page ${at.part + 1} of ${cuts.length}` } : {}) },
      // One segment per page of this section, the current one lit.
      ...(i === cur && cuts.length > 1 ? { style: { '--parts': String(cuts.length), '--part': String(at.part) } } : {}),
      // Tapping the open section steps through its pages.
      onClick: () => show(m.slug, i === cur ? (at.part + 1) % cuts.length : 0),
    }, h('i', { aria: { hidden: 'true' } }, m.icon), h('span', {}, m.name))));
  }

  function show(slug: string, part: number): void {
    typing()?.blur();
    at.shelf = slug;
    at.part = part;
    setInfo(false);
    layout();
    window.scrollTo(0, 0);
  }

  function go(dir: 1 | -1): void {
    const all = pages();
    const cur = Math.max(0, all.findIndex((p) => p.slug === at.shelf));
    const part = at.part + dir;
    if (part >= 0 && part < cuts.length) { show(at.shelf, part); return; }
    // Past the last part of a list that has more to load: load it.
    const more = dir > 0 && all[cur] ? within(all[cur]!, '[data-more]')[0] : undefined;
    if (more) { at.part = part; more.click(); layout(); return; }
    const next = all[(cur + dir + all.length) % all.length];
    if (next) show(next.slug, dir > 0 ? 0 : Number.MAX_SAFE_INTEGER);
  }

  turners.set(root, (el) => {
    const slug = el.closest<HTMLElement>('.fx-shelf[data-shelf]')?.dataset.shelf;
    if (!slug || !mq.matches) return;
    show(slug, 0);
    const page = pages().find((p) => p.slug === slug);
    const i = page ? within(page, ITEMS).findIndex((item) => item === el || item.contains(el)) : -1;
    if (i > 0) show(slug, cuts.filter((c) => c <= i).length - 1);
  });

  // Swipe sideways to flick pages (vertical swipes still scroll).
  let sx = 0, sy = 0, swiping = false;
  const onStart = (e: TouchEvent): void => {
    const t = e.touches[0]!;
    sx = t.clientX; sy = t.clientY;
    swiping = e.touches.length === 1 && root.classList.contains('has-pager') && !root.querySelector('.fx-pop')
      && !(e.target as Element).closest('input, select, textarea');
  };
  const onEnd = (e: TouchEvent): void => {
    if (!swiping) return;
    swiping = false;
    const t = e.changedTouches[0]!;
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 2) go(dx < 0 ? 1 : -1);
  };
  const onDown = (e: PointerEvent): void => {
    if (sign?.classList.contains('is-info') && !sign.contains(e.target as Node)) setInfo(false);
  };

  // Panels rebuild shelves and cards as the game ticks; re-cut when elements
  // come or go (text-only updates are ignored). Runs before the next paint.
  const mo = new MutationObserver((recs) => {
    const hit = recs.some((r) => !bar.contains(r.target) && !sign?.contains(r.target)
      && [...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === Node.ELEMENT_NODE && n !== bar));
    if (hit) layout();
  });
  mo.observe(root, { childList: true, subtree: true });
  // First layout once the tab is on the page, and again whenever the space changes.
  const ro = new ResizeObserver(() => layout());
  ro.observe(document.documentElement);
  const top = document.querySelector('.fx-top');
  if (top) ro.observe(top);
  requestAnimationFrame(layout);
  window.addEventListener('resize', layout);
  mq.addEventListener('change', layout);
  document.addEventListener('pointerdown', onDown, true);
  root.addEventListener('touchstart', onStart, { passive: true });
  root.addEventListener('touchend', onEnd, { passive: true });

  return {
    reset() { at.part = 0; layout(); },
    show(slug) { show(slug, 0); },
    off() {
      mo.disconnect();
      ro.disconnect();
      window.removeEventListener('resize', layout);
      mq.removeEventListener('change', layout);
      document.removeEventListener('pointerdown', onDown, true);
    },
  };
}
