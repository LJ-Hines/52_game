/**
 * paneKit — shared building blocks for the non-game tabs, so they all
 * look like rooms of the same casino (same as the Pro Shop):
 *
 *   PaneFront   striped awning, lit sign, "purses" (headline numbers),
 *               and a toolbar row for tabs / filters.
 *   shelf       a section: coloured sign, contents, wooden plank.
 *   segmented   a row of toggle buttons (filters, board pickers).
 *   liveRender  rebuilds a host only when its content key changes, and
 *               never while the player is pressing a button or typing in
 *               it (so clicks land and inputs keep focus).
 *
 * Each tab picks a theme (`fx-front--<theme>`), which sets the awning
 * stripes and sign colour in floor-theme.css.
 */
import type { GameState } from '../game/state';
import { MYSTERY_ICON, MYSTERY_NAME } from '../game/mysteries';
import { h } from '../utils/dom';
import { onStepAside } from './helpFirst';
import { boxTag } from './tagBox';

export interface PurseSpec {
  label: string;
  /** Glyph in the round token. */
  icon: string;
  tone?: 'gold' | 'chip' | 'mint' | 'red' | 'blue' | 'silver';
}

export interface PaneFrontHandle {
  el: HTMLElement;
  /**
   * Update purse `i` (text only changes when it differs). `fill` (0 to 1)
   * fills the box behind the number, for counts that build toward a total.
   */
  setPurse(i: number, value: string, title?: string, fill?: number): void;
  setSub(text: string): void;
  setTitle(text: string): void;
}

export function PaneFront(o: {
  theme: string;
  title: string;
  sub: string;
  purses?: PurseSpec[];
  tools?: (HTMLElement | null)[];
}): PaneFrontHandle {
  const title = h('h2', { class: 'fx-front__title' }, o.title);
  const sub = h('p', { class: 'fx-front__sub' }, o.sub);
  const values: HTMLElement[] = [];
  const purses = (o.purses ?? []).map((p) => {
    const v = h('b', {}, '—');
    values.push(v);
    return h('div', { class: `fx-front__purse fx-tagbox fx-front__purse--${p.tone ?? 'gold'}` },
      h('span', { class: 'fx-front__coin', aria: { hidden: 'true' } }, p.icon),
      boxTag(p.label, 'small'),
      h('span', {}, v));
  });
  const tools = (o.tools ?? []).filter(Boolean) as HTMLElement[];
  const el = h('header', { class: `fx-front fx-front--${o.theme}` },
    h('div', { class: 'fx-front__awning', aria: { hidden: 'true' } }),
    h('div', { class: 'fx-front__row' },
      h('div', { class: 'fx-front__sign' }, title, sub),
      purses.length ? h('div', { class: 'fx-front__purses' }, ...purses) : null,
    ),
    tools.length ? h('div', { class: 'fx-front__bar' }, ...tools) : null,
  );
  return {
    el,
    setPurse(i, value, t, fill) {
      const v = values[i];
      if (!v) return;
      if (v.textContent !== value) {
        v.textContent = value;
        // Never narrower than it has been, so a count going down moves nothing.
        const ch = Math.max(value.length, Number(v.style.getPropertyValue('--chars')) || 0);
        v.style.setProperty('--chars', String(ch));
      }
      if (t !== undefined && v.title !== t) v.title = t;
      if (fill === undefined) return;
      const box = v.closest<HTMLElement>('.fx-front__purse')!;
      const part = Math.max(0, Math.min(1, fill)) || 0;
      // Anything found at all shows a sliver; only a finished count looks full.
      const f = part <= 0 ? '0' : part >= 1 ? '1' : Math.max(.03, Math.min(.98, part)).toFixed(3);
      if (box.style.getPropertyValue('--fill') !== f) box.style.setProperty('--fill', f);
      box.classList.add('is-meter');
      box.classList.toggle('is-full', part >= 1);
    },
    setSub(text) { if (sub.textContent !== text) sub.textContent = text; },
    setTitle(text) { if (title.textContent !== text) title.textContent = text; },
  };
}

/** A shelf: coloured sign (+ optional badge and blurb), body, plank. */
export function shelf(o: {
  slug: string;
  /** Page name for phonePager (default: the slug). Shelves with the same one share a page. */
  page?: string;
  title: string;
  blurb?: string;
  badge?: string | null;
  body: Node | Node[];
  /** 'grid' wraps the body in the product grid; 'free' leaves it as-is. */
  layout?: 'grid' | 'free';
  accent?: string;
}): HTMLElement {
  const body = Array.isArray(o.body) ? o.body : [o.body];
  return h('section', {
    class: `fx-shelf fx-shelf--${o.slug}`,
    dataset: { shelf: o.page ?? o.slug },
    style: o.accent ? { '--acc': o.accent } : {},
  },
    h('div', { class: 'fx-shelf__sign' },
      h('h3', {}, o.title.toUpperCase()),
      o.badge ? h('span', { class: 'fx-shelf__count' }, o.badge) : null,
      o.blurb ? h('p', {}, o.blurb) : null,
    ),
    o.layout === 'free'
      ? h('div', { class: 'fx-shelf__free' }, ...body)
      : h('div', { class: 'fx-shelf__items' }, ...body),
    h('div', { class: 'fx-shelf__plank', aria: { hidden: 'true' } }),
  );
}

/** A card's name and details. Laid out as if it weren't there, until the card
 *  opens as a phone pop-up: then it is a box with the name as its heading tag. */
export function cardInfo(title: string, ...body: (Node | null)[]): HTMLElement {
  return h('div', { class: 'fx-prod__info' }, h('h3', { class: 'fx-prod__title' }, title), ...body);
}

/** A card for something not unlocked yet: a greyed "?" that says how to
 *  unlock it and nothing else (see game/mysteries.ts). */
export function mysteryCard(id: string, hint: string): HTMLElement {
  return h('article', {
    class: 'fx-prod is-locked is-mystery',
    dataset: { id },
    aria: { label: `Mystery, locked. ${hint}` },
  },
    h('div', { class: 'fx-prod__window' },
      h('span', { class: 'fx-prod__icon', aria: { hidden: 'true' } }, MYSTERY_ICON)),
    cardInfo(MYSTERY_NAME,
      h('div', { class: 'fx-prod__lock' }, h('span', { aria: { hidden: 'true' } }, '🔒'), h('span', {}, hint))),
  );
}

/** The picture at the top of an opened Hands or Upgrades pop-up. */
export function popWindow(art: HTMLElement, o: { kind: string; badge?: string; note?: string; stamp?: string }): HTMLElement {
  const label = (cls: string, text?: string): HTMLElement | null => text ? h('span', { class: cls }, text) : null;
  return h('div', { class: 'fx-prod__window' }, art,
    label('fx-popwin__kind', o.kind),
    label('fx-prod__badge', o.badge),
    label('fx-popwin__note', o.note),
    label('fx-prod__stamp', o.stamp));
}

/** Toggle-button group. Returns the group and a sync(active) to restyle. */
export function segmented<T extends string>(
  label: string,
  options: { id: T; label: string }[],
  onPick: (id: T) => void,
): { el: HTMLElement; sync(active: T, labels?: Partial<Record<T, string>>): void } {
  const btns = options.map((opt) => h('button', {
    class: 'fx-front__filter', type: 'button', dataset: { id: opt.id },
    onClick: () => onPick(opt.id),
  }, opt.label) as HTMLButtonElement);
  return {
    el: h('div', { class: 'fx-front__filters', role: 'group', aria: { label } }, ...btns),
    sync(active, labels) {
      btns.forEach((b, i) => {
        const id = options[i]!.id;
        const on = id === active;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
        const text = labels?.[id] ?? options[i]!.label;
        if (b.textContent !== text) b.textContent = text;
      });
    },
  };
}

/**
 * Rebuild `host` from `render()` whenever `key()` changes. Rebuilds wait
 * while a pointer is held down inside `root` or an input/textarea/select
 * in it has focus, then run once that ends. Scroll position is kept.
 * `live()` (optional) runs on every change for cheap in-place updates.
 * Returns an unsubscribe function.
 */
export function liveRender(o: {
  state: GameState;
  root: HTMLElement;
  host: HTMLElement;
  key: () => string;
  render: () => Node[];
  live?: () => void;
  /** Extra bus events that should trigger a check. */
  also?: (keyof import('../game/state').GameEvents)[];
}): { off: () => void; refresh: (force?: boolean) => void } {
  let last = '';
  let pending = false;
  let held = false;

  const busy = (): boolean => {
    if (held) return true;
    const a = document.activeElement as HTMLElement | null;
    return !!a && o.root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  };

  function refresh(force = false): void {
    const k = o.key();
    if (force || k !== last) {
      if (!force && busy()) { pending = true; }
      else {
        last = k;
        pending = false;
        const prev = o.root.scrollTop;
        o.host.replaceChildren(...o.render());
        if (prev > 0) o.root.scrollTop = prev;
      }
    }
    o.live?.();
  }

  const onDown = (): void => { held = true; };
  const onUp = (): void => {
    held = false;
    // Let the click fire on the element that was pressed, then catch up.
    if (pending) window.setTimeout(() => refresh(), 0);
  };
  const onFocusOut = (): void => { if (pending) window.setTimeout(() => refresh(), 0); };
  o.root.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  o.root.addEventListener('focusout', onFocusOut);

  const offs = [o.state.events.on('change', () => refresh())];
  for (const ev of o.also ?? []) offs.push(o.state.events.on(ev, () => refresh()));
  refresh(true);

  return {
    refresh,
    off: () => {
      for (const f of offs) f();
      o.root.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      o.root.removeEventListener('focusout', onFocusOut);
    },
  };
}

/** Phone width at which shop / trophy cards shrink to icon + name tiles. */
export const COMPACT_CARDS_MQ = '(max-width: 600px)';

/**
 * On phones, cards (`.fx-prod` by default) inside `root` show only their icon and
 * name (CSS: `.fx-compact`). Tapping one opens it as a pop-up with all
 * its details and buttons; tapping outside, ✕ or Escape closes it. The
 * open card survives the panel rebuilding its cards. Returns a cleanup.
 */
export function compactCards(
  root: HTMLElement,
  /** Card selector and the dataset key that names each card. */
  opts: {
    card?: string; key?: string;
    /** Buttons on a closed card that work right away instead of opening it. */
    through?: string;
    /** Builds the picture for cards that only have one while open. */
    window?: (card: HTMLElement) => HTMLElement;
  } = {},
): () => void {
  const sel = opts.card ?? '.fx-prod';
  const key = opts.key ?? 'id';
  const mq = window.matchMedia(COMPACT_CARDS_MQ);
  root.classList.add('fx-compact');
  let openId: string | null = null;

  const findOpen = (): HTMLElement | null => {
    if (!openId) return null;
    for (const el of root.querySelectorAll<HTMLElement>(sel)) if (el.dataset[key] === openId) return el;
    return null;
  };

  /** Detail boxes take the shared heading-tag look only while open. */
  const boxInfo = (card: HTMLElement, on: boolean): void => {
    card.querySelectorAll('.fx-prod__info, .fx-popbox').forEach((el) => el.classList.toggle('fx-tagbox', on));
    card.querySelectorAll('.fx-prod__info > .fx-prod__title, .fx-poptag').forEach((el) => el.classList.toggle('fx-tagbox__tag', on));
    if (!opts.window) return;
    if (on) card.prepend(opts.window(card));
    else card.querySelector(':scope > .fx-prod__window')?.remove();
  };

  function apply(): void {
    for (const el of root.querySelectorAll<HTMLElement>('.fx-pop')) {
      if (el.dataset[key] !== openId) { el.classList.remove('fx-pop', 'is-open'); boxInfo(el, false); el.querySelector(':scope > .fx-prod__close')?.remove(); }
    }
    const card = findOpen();
    // The pinned header steps back while a pop-up is open (App.renderView).
    root.closest('.fx-app')?.classList.toggle('app-pop', !!card);
    if (!card) { if (openId) close(); return; }
    if (!card.classList.contains('fx-pop')) {
      card.classList.add('fx-pop', 'is-open');
      boxInfo(card, true);
      card.setAttribute('role', 'dialog');
      card.prepend(h('button', {
        class: 'fx-prod__close', type: 'button', aria: { label: 'Close' },
        onClick: (e) => { e.stopPropagation(); close(); },
      }, '✕'));
    }
  }
  function open(id: string): void { openId = id; apply(); }
  function close(): void { openId = null; apply(); }

  const onClick = (e: MouseEvent): void => {
    if (!mq.matches || (opts.through && (e.target as HTMLElement).closest(opts.through))) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>(sel);
    const id = card?.dataset[key];
    if (!card || !id || !root.contains(card) || card.classList.contains('fx-pop')) return;
    e.preventDefault(); e.stopPropagation();
    open(id);
  };
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape' && openId) close(); };
  // A tap anywhere outside the open card closes it (the card's own shadow
  // dims the screen, so there is no separate backdrop to stack).
  const onDocDown = (e: PointerEvent): void => {
    if (!openId) return;
    const card = findOpen();
    const t = e.target as Node;
    // Modals (e.g. BROWSE, the charm picker) live outside the game root:
    // taps in them must not close the card underneath.
    const app = root.closest('#app') ?? root.ownerDocument.body;
    if (card && !card.contains(t) && app.contains(t)) {
      e.preventDefault(); e.stopPropagation();
      // Swallow the click that follows this press too.
      const eat = (ev: Event): void => { ev.preventDefault(); ev.stopPropagation(); };
      document.addEventListener('click', eat, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener('click', eat, true), 500);
      close();
    }
  };
  const onMq = (): void => { if (!mq.matches && openId) close(); };
  // Cards are rebuilt as the game ticks: keep the open one open.
  const mo = new MutationObserver(() => { if (openId) apply(); });
  mo.observe(root, { childList: true, subtree: true });
  root.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', onDocDown, true);
  mq.addEventListener('change', onMq);
  // Help for something just bought from an open card goes first.
  const offAside = onStepAside(() => { if (openId) close(); });
  return () => {
    offAside();
    document.removeEventListener('pointerdown', onDocDown, true);
    mo.disconnect();
    root.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey);
    mq.removeEventListener('change', onMq);
  };
}
