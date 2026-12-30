/**
 * NewsBubble — the little notice that floats up out of the bottom edge of
 * the top bar, waits about five seconds and leaves. Pressing it goes to
 * whatever it is about.
 *
 *   ┌ ACHIEVEMENT ──────────────┐
 *   │ ★  Shuffle Master II      │
 *   │    Max decks +5  TROPHIES ›│
 *   └───────────────────────────┘
 *
 * This file only knows how to show them, one at a time. What makes one, and
 * where it leads, is in news.ts.
 */
import type { ViewId } from '../game/state';
import { h } from '../utils/dom';
import { blinker } from './flicker';
import { helpFirst, onStepAside } from './helpFirst';
import { boxTag, tagBoxClass, type TagTone } from './tagBox';
import type { OfficePage } from './Tutorial';
import { uiZoom } from './uiScale';

/** Where a bubble leads (App.goTo does the walking). */
export interface Destination {
  view: ViewId;
  /** The thing to light up once there (a selector inside the tab). */
  find?: string;
  /** Sit at this table first; null for the casino floor. */
  table?: number | null;
  office?: OfficePage;
}

export interface News {
  tag: string;
  tone: TagTone;
  icon: string;
  text: string;
  sub?: string;
  /** The button's label, e.g. "TROPHIES". */
  go: string;
  to: Destination;
  /** Bigger news goes first, and pushes out smaller news when there's a pile. */
  rank: 1 | 2 | 3 | 4;
  /** False once it's too late to be any use (a hot table that cooled off). */
  fresh?: () => boolean;
}

const SHOW_MS = 5000;
/** With more news waiting, each one gives way a little sooner. */
const SHOW_BUSY_MS = 3000;
/** Pointing at it keeps it there, but not for ever. */
const SHOW_HOVERED_MS = 10_000;
const LEAVE_MS = 260;
const MAX_WAITING = 4;
/** Things that land together are sorted out before the first one shows. */
const GATHER_MS = 300;
/** Pop-ups, tours and parties: news waits until they're closed. */
const COVERED = '.fx-modal, .modal-backdrop, .tut-overlay, .rf-cel, .ms-party, .ms-pool, .fx-pop';
/** One that help pushed off the screen comes back if it was up for less than this. */
const READ_MS = 2500;

const sameThing = (a: News, b: News): boolean => JSON.stringify(a.to) === JSON.stringify(b.to);

export class NewsBubble {
  private readonly layer = h('div', { class: 'fx-news', role: 'status', aria: { live: 'polite' } });
  private waiting: News[] = [];
  private showing: News | null = null;
  private shownAt = 0;
  private hovered = false;
  /** Stops and starts the edge of the bubble on show blinking. */
  private flash: ((on: boolean) => void) | null = null;
  private timer: number | null = null;

  private readonly offAside: () => void;

  constructor(private readonly onGo: (to: Destination) => void) {
    this.offAside = onStepAside(() => {
      const n = this.showing;
      if (!n) return;
      if (performance.now() - this.shownAt < READ_MS) this.waiting.unshift(n);
      this.leave();
    });
    document.body.appendChild(this.layer);
    window.addEventListener('resize', this.place);
    window.addEventListener('scroll', this.place, { passive: true });
  }

  add(n: News): void {
    // Two bits of news about one thing: the bigger, or else the newer, stays.
    if (this.showing && sameThing(this.showing, n) && n.rank < this.showing.rank) return;
    const i = this.waiting.findIndex((w) => sameThing(w, n));
    if (i >= 0) {
      if (n.rank >= this.waiting[i]!.rank) this.waiting[i] = n;
      return;
    }
    // Small news doesn't queue behind anything.
    if (n.rank === 1 && (this.showing || this.waiting.length)) return;
    this.waiting.push(n);
    this.waiting.sort((a, b) => b.rank - a.rank);
    this.waiting.length = Math.min(this.waiting.length, MAX_WAITING);
    if (this.timer === null) this.wake(GATHER_MS);
  }

  /** Drop everything (notices switched off). */
  clear(): void {
    this.waiting = [];
    if (this.showing) this.leave();
  }

  destroy(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.offAside();
    window.removeEventListener('resize', this.place);
    window.removeEventListener('scroll', this.place);
    this.layer.remove();
  }

  private wake(ms: number): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { this.timer = null; this.tick(); }, ms);
  }

  private tick(): void {
    if (this.showing) {
      const stay = this.hovered ? SHOW_HOVERED_MS : this.waiting.length ? SHOW_BUSY_MS : SHOW_MS;
      const stale = this.showing.fresh?.() === false;
      if (stale || performance.now() - this.shownAt >= stay) this.leave();
      else this.wake(200);
      return;
    }
    this.waiting = this.waiting.filter((n) => n.fresh?.() !== false);
    if (!this.waiting.length) return;
    if (document.hidden || document.querySelector(COVERED) || helpFirst()) { this.wake(400); return; }
    this.show(this.waiting.shift()!);
  }

  private show(n: News): void {
    this.showing = n;
    this.shownAt = performance.now();
    this.hovered = false;
    const el = h('button', {
      class: `fx-news__bubble ${tagBoxClass(n.tone)}`, type: 'button',
      onClick: () => { this.leave(); this.onGo(n.to); },
    },
      boxTag(n.tag),
      h('span', { class: 'fx-news__icon', aria: { hidden: 'true' } }, n.icon),
      h('span', { class: 'fx-news__words' },
        h('b', {}, n.text),
        n.sub ? h('small', {}, n.sub) : null),
      h('span', { class: 'fx-news__go' }, `${n.go} ›`),
    );
    // Moving the mouse onto it holds it, so it never slips from under a click.
    // (Not pointerenter: it may float up under a mouse that was already there.)
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.hovered = true; });
    el.addEventListener('pointerleave', () => { this.hovered = false; });
    this.layer.replaceChildren(el);
    this.flash?.(false);
    this.flash = blinker(el, 450);
    this.flash(true);
    this.place();
    this.wake(200);
  }

  private leave(): void {
    const el = this.layer.firstElementChild;
    this.showing = null;
    this.flash?.(false);
    this.flash = null;
    el?.classList.add('is-leaving');
    window.setTimeout(() => el?.remove(), LEAVE_MS);
    this.wake(LEAVE_MS + 120);
  }

  /** Rest halfway up the top bar, having set off from its bottom edge. */
  private readonly place = (): void => {
    const el = this.layer.firstElementChild as HTMLElement | null;
    const bar = document.querySelector('.fx-hud')?.getBoundingClientRect();
    if (!el || !bar) return;
    const z = uiZoom();
    const half = el.offsetHeight / 2;
    // Scrolled away (big screens): the top of the window stands in for it.
    const rest = Math.max((bar.top + bar.height / 2) / z, half + 14);
    this.layer.style.top = `${Math.round(rest - half)}px`;
    this.layer.style.setProperty('--rise', `${Math.round(Math.max(24, bar.bottom / z - rest + half))}px`);
  };
}
