/**
 * phonePager — on phones, a tab shows one screenful at a time instead of
 * one long scroll.
 *
 *   bar      pinned to the bottom: ◀ [a button per shelf] ▶
 *   pages    a shelf with more tiles than fit is cut into parts to suit the
 *            screen; ▶ steps through the parts, then on to the next shelf.
 *            Swiping left / right does the same.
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
  '.fx-shelf__items > :not([data-more])', '.fx-hrow', '.fx-urow', '.fx-ranks__row',
  '.fx-ledger__page', '.fx-shelf__free > .fx-paper', '.fx-lucky__row', '.fx-ltable',
].join(', ');
const BLOCKS = '.fx-lucky__inv, .fx-lucky__tables, .fx-ranks, .fx-ledger, .fx-hrows, .fx-urows, .fx-shelf__items, .fx-shelf__free';
/** Shown on a shelf's first part only, so later parts hold more. */
const FIRST_PART_ONLY = '.fx-podium';
/** Space kept clear under the last tile: frame, padding and a little air. */
const BOTTOM_GAP = 16;

const remembered = new Map<string, { shelf: string; part: number }>();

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
  /** Bar button per shelf slug: [icon, short name]. */
  shelves: Record<string, readonly [string, string]>;
  /** Shelf to open on the first visit (default: the first). */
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

  const shelves = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.fx-shelf[data-shelf]')];
  const slugOf = (el: HTMLElement): string => el.dataset.shelf ?? '';
  const isOff = (el: Element, off: boolean): void => { el.classList.toggle('fx-off', off); };
  const box = (el: Element): DOMRect => el.getBoundingClientRect();

  /** Where to cut `items` so each part fits above `limit` (all are laid out now). */
  function measure(items: HTMLElement[], limit: number, freed: number): number[] {
    const out = [0];
    if (!items.length) return out;
    const blockOf = (el: HTMLElement): Element => el.closest(BLOCKS) ?? el.parentElement!;
    let room = limit - box(blockOf(items[0]!)).top;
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

  function layout(): void {
    const all = shelves();
    const phone = mq.matches;
    if (!phone || !all.length) {
      for (const el of root.querySelectorAll('.fx-off')) isOff(el, false);
      root.classList.remove('has-pager');
      return;
    }
    let cur = all.findIndex((s) => slugOf(s) === at.shelf);
    if (cur < 0) { cur = 0; at.part = 0; at.shelf = slugOf(all[0]!); }
    const shelf = all[cur]!;
    all.forEach((s) => isOff(s, s !== shelf));

    const items = [...shelf.querySelectorAll<HTMLElement>(ITEMS)];
    // A tile's pop-up is out of the flow, so keep the page as it was cut.
    if (!root.querySelector('.fx-pop')) {
      for (const el of shelf.querySelectorAll('.fx-off')) isOff(el, false);
      const lead = shelf.querySelector<HTMLElement>(FIRST_PART_ONLY);
      const freed = lead ? lead.offsetHeight : 0;
      const fit = (withBar: boolean): number[] => {
        root.classList.toggle('has-pager', withBar);
        return measure(items, window.innerHeight - window.scrollY - (withBar ? bar.offsetHeight : 0) - BOTTOM_GAP, freed);
      };
      cuts = fit(all.length > 1);
      if (all.length === 1 && cuts.length > 1) cuts = fit(true);
    }
    at.part = Math.max(0, Math.min(at.part, cuts.length - 1));
    const from = cuts[at.part]!;
    const to = cuts[at.part + 1] ?? items.length;
    items.forEach((el, i) => isOff(el, (i < from || i >= to) && !el.classList.contains('fx-pop')));
    for (const el of shelf.querySelectorAll(FIRST_PART_ONLY)) isOff(el, from > 0);
    for (const b of shelf.querySelectorAll('.fx-lucky__inv, .fx-lucky__tables')) {
      const own = items.filter((el) => b.contains(el));
      isOff(b, own.length ? own.every((el) => el.classList.contains('fx-off')) : from > 0);
    }

    const text = shelf.querySelector('.fx-shelf__sign > p')?.textContent ?? '';
    if (blurb.textContent !== text) blurb.textContent = text;
    paintBar(all, cur, !!shelf.querySelector('[data-more]'));
  }

  function paintBar(all: HTMLElement[], cur: number, more: boolean): void {
    const part = cuts.length > 1 ? `${at.part + 1}/${cuts.length}${more ? '+' : ''}` : '';
    all[cur]!.querySelector<HTMLElement>('.fx-shelf__sign')?.setAttribute('data-part', all.length > 1 ? part : '');
    const model = all.map((s) => {
      const [icon, name] = opts.shelves[slugOf(s)] ?? ['·', s.querySelector('h3')?.textContent ?? ''];
      return { slug: slugOf(s), icon, name, ready: !!s.querySelector('.fx-prod.is-buy') };
    });
    const key = JSON.stringify([model, cur, part]);
    if (key === barKey) return;
    barKey = key;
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
    at.shelf = slug;
    at.part = part;
    setInfo(false);
    layout();
    window.scrollTo(0, 0);
  }

  function go(dir: 1 | -1): void {
    const all = shelves();
    const cur = Math.max(0, all.findIndex((s) => slugOf(s) === at.shelf));
    const part = at.part + dir;
    if (part >= 0 && part < cuts.length) { show(at.shelf, part); return; }
    // Past the last part of a list that has more to load: load it.
    const more = dir > 0 ? all[cur]?.querySelector<HTMLElement>('[data-more]') : null;
    if (more) { at.part = part; more.click(); layout(); return; }
    const next = all[(cur + dir + all.length) % all.length];
    if (next) show(slugOf(next), dir > 0 ? 0 : Number.MAX_SAFE_INTEGER);
  }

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
