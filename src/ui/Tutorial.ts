/**
 * Tutorial — a guided, step-by-step onboarding overlay.
 *
 * Spotlight technique: a fixed-position `<div>` is sized to the target's
 * bounding rect and given a huge solid box-shadow (`0 0 0 9999px ...`) which
 * dims everything OUTSIDE the rect while leaving the target bright. A second
 * `<div>` is the popup card, positioned above / below / beside the spotlight.
 *
 * Triggered from main.ts only when there is no save *and* the localStorage
 * "seen" flag isn't set. The flag is cleared on full reset so the tutorial
 * re-runs after the player wipes their save.
 */

import type { GameState, ViewId } from '../game/state';
import { STAFF_ROLES, type StaffRole } from '../game/visitors';
import { HOST_WALK_MS, staffPortrait } from './CasinoFloor';
import { stepAside } from './helpFirst';
import { turnToPageWith } from './phonePager';
import { uiZoom } from './uiScale';

export const TUTORIAL_FLAG_KEY = '52game:tutorial-seen-v1';
/** The staff walkthroughs (StaffTours.ts), each once per browser. */
export const FM_TOUR_FLAG_KEY = '52game:fm-tour-seen-v1';
export const PB_TOUR_FLAG_KEY = '52game:pb-tour-seen-v1';

/** The cash-out walkthrough (CashOutTour.ts), once per browser. The Casino
 *  Manager used to give it, hence the key. */
export const CASH_TOUR_FLAG_KEY = '52game:cm-tour-seen-v1';
/** The pay table walkthrough (PayTableTour.ts), once per browser. */
export const PAY_TOUR_FLAG_KEY = '52game:pay-tour-seen-v1';
/** Pages of the Manage tab (see ManagePanel). */
/** The Manage tab's sections (ManagePanel.ts). */
export type OfficePage = 'cash' | 'tables' | 'charms' | 'talents' | 'keep';

export interface TutorialStep {
  id: string;
  /** CSS selector of the element to highlight. Null = centered popup. */
  target: string | null;
  title: string;
  body: string;
  /** Where to place the popup relative to the target. Defaults to 'auto'. */
  placement?: 'auto' | 'top' | 'bottom' | 'left' | 'right' | 'center';
  /** Open this tab for this step (Manage: on one of its pages). */
  view?: ViewId;
  office?: OfficePage;
  /** Extra px of padding around the target rect when drawing the spotlight. */
  padding?: number;
  /** Phones: line the target's top up under the pinned header, for when the
   *  thing to look at is at the top of a tall target. */
  showTop?: boolean;
  /** Which part of the Game tab must be showing: the casino floor, or
   *  Table 1's card view. The Game panel switches (with the camera move)
   *  when the step opens. */
  scene?: 'floor' | 'table';
  /** One-off action when the step opens: zoom to the back wall, fit the
   *  floor, press SHUFFLE, look at the tour's Casino Manager, unveil the
   *  jackpot board, or look at the Pit Boss. */
  action?: 'wall' | 'fit' | 'shuffle' | 'host' | 'jackpot' | 'pit';
  /** Table 1's pay table window is open for this step. */
  payTable?: boolean;
  /** The player can use the highlighted thing during this step. The tour
   *  moves on by itself when this turns true (Next works too). */
  tryIt?: () => boolean;
  /** Leaderboard steps: which of its boards to open. */
  board?: 'ranks' | 'road';
  /** A text box in the popup. Saved on Next; Skip and Back leave it. */
  field?: { label: string; maxLength: number; placeholder: string; value: () => string; save: (text: string) => void };
  /** Hold everyone's goal, 52!, up in the top bar (HudStrip.ts). */
  goal?: boolean;
  /** Re-measure the spotlight after this many ms (camera moves, fades). */
  settleMs?: number;
  /** Runs each time the step comes up. */
  onShow?: () => void;
  /** Something happens on the floor first: watch it in full light for this many
   *  ms (a press skips ahead), and only then dim the rest and say the words. */
  showFirst?: number;
  /** Phones: what's different about this step there. */
  phone?: Partial<Pick<TutorialStep, 'target' | 'title' | 'body' | 'placement'>>;
}

/** Event the tour uses to drive the Game tab (see GamePanel / App). */
export interface TourEventDetail {
  start?: boolean;
  end?: boolean;
  scene?: 'floor' | 'table';
  action?: 'wall' | 'fit' | 'shuffle' | 'host' | 'jackpot' | 'pit';
  view?: ViewId;
  office?: OfficePage;
  payTable?: boolean;
  goal?: boolean;
  board?: 'ranks' | 'road';
  /** The Casino Manager walks in to give this tour. */
  host?: boolean;
}
export const TOUR_EVENT = 'fx:tour';

/** Who gives a tour. Someone the player hasn't met yet isn't shown (or named):
 *  the Casino Manager, who gave the opening tour, stands in for them. */
export const teacher = (state: GameState, role: StaffRole): StaffRole => (state.staffMet[role] ? role : 'casino');

/** Steps on any tab but Game: that tab's button is lit too, and the popup is a
 *  slim one at the top of the window, over the header, so the whole page shows.
 *  It has to end above the page on a 360 px phone: three lines of words. */
const onTab = (step: TutorialStep): boolean => !!step.view && step.view !== 'game';

interface TutorialOptions {
  /** localStorage key that marks this tour as seen. None: whoever starts it
   *  keeps track (Introductions.ts). */
  flagKey?: string;
  /** After the last step, or Skip. */
  onDone?: () => void;
  /** The Casino Manager walks in first (the opening tour). */
  walksIn?: boolean;
}
/** Presses this soon after a tour opens were meant for something else. */
const PRESS_GUARD_MS = 600;
/** At this width and under, panels stack below the stage. */
const PHONE_W = 860;
/** At this width and under, the Game tab is the one-screen phone layout. */
const DOCK_MQ = '(max-width: 600px)';
function tourEvent(detail: TourEventDetail): void {
  document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail }));
}

/** The first match that's on show (some buttons are drawn twice, one per layout). */
function visible(selector: string | null): HTMLElement | null {
  if (!selector) return null;
  return [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.getClientRects().length > 0) ?? null;
}

export class Tutorial {
  private idx = 0;
  private overlay: HTMLDivElement | null = null;
  private spotlight: HTMLDivElement | null = null;
  private popup: HTMLDivElement | null = null;
  private active = false;
  private timers: number[] = [];
  private startedAt = 0;
  private field: HTMLInputElement | null = null;
  private tabRing: HTMLDivElement | null = null;
  private dim: HTMLDivElement | null = null;
  /** Set while the Casino Manager is still walking in, or a step is showing
   *  something first: nothing is said yet. */
  private entering = 0;
  /** The step that has had its `showFirst`. */
  private shown = -1;

  private readonly resizeHandler = (): void => this.reposition();
  private readonly keyHandler = (e: KeyboardEvent): void => {
    if (!this.active) return;
    if (e.key === 'Escape') { e.preventDefault(); this.finish(); }
    else if (e.key.startsWith('Arrow') && e.target instanceof HTMLInputElement) return;
    else if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); this.next(); }
    // (In the popup's text box or on a slider, the arrows belong to that.)
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.back(); }
  };

  private readonly flagKey: string | undefined;
  private readonly onDone: (() => void) | undefined;
  private readonly walksIn: boolean;

  constructor(
    private steps: TutorialStep[],
    /** The manager giving it: their face and name are on every popup. */
    private readonly by: StaffRole,
    { flagKey, onDone, walksIn = false }: TutorialOptions = {},
  ) {
    this.flagKey = flagKey;
    this.onDone = onDone;
    this.walksIn = walksIn;
  }

  private seen(): boolean {
    if (!this.flagKey) return false;
    try { return localStorage.getItem(this.flagKey) === '1'; } catch { return false; }
  }
  /** '0' once started, '1' once finished or skipped. */
  private mark(flag: '0' | '1'): void {
    if (!this.flagKey) return;
    try { localStorage.setItem(this.flagKey, flag); } catch { /* ignore */ }
  }

  static hasSeen(): boolean {
    try { return localStorage.getItem(TUTORIAL_FLAG_KEY) === '1'; }
    catch { return false; }
  }
  static hasSeenKey(key: string): boolean {
    try { return localStorage.getItem(key) === '1'; }
    catch { return false; }
  }
  /** Started but never finished or skipped: the game was closed half way. */
  static cutShort(key: string = TUTORIAL_FLAG_KEY): boolean {
    try { return localStorage.getItem(key) === '0'; }
    catch { return false; }
  }
  static markSeen(): void {
    try { localStorage.setItem(TUTORIAL_FLAG_KEY, '1'); } catch { /* ignore */ }
  }
  static clearSeen(): void {
    try {
      localStorage.removeItem(TUTORIAL_FLAG_KEY);
      localStorage.removeItem(FM_TOUR_FLAG_KEY);
      localStorage.removeItem(PB_TOUR_FLAG_KEY);
      localStorage.removeItem(CASH_TOUR_FLAG_KEY);
      localStorage.removeItem(PAY_TOUR_FLAG_KEY);
    } catch { /* ignore */ }
  }

  /** Force-show even if previously seen. Used by a "Replay tutorial" button. */
  forceStart(): void {
    try { if (this.flagKey) localStorage.removeItem(this.flagKey); } catch { /* ignore */ }
    this.start();
  }

  start(): void {
    if (this.active) return;
    if (this.seen()) return;
    if (this.steps.length === 0) return;
    if (window.matchMedia(DOCK_MQ).matches) this.steps = this.steps.map((s) => ({ ...s, ...s.phone }));
    this.idx = 0;
    this.mark('0');
    stepAside();
    const { view } = this.steps[0]!;
    tourEvent({ start: true, ...(this.walksIn ? { host: true } : {}), ...(view ? { view } : {}) });
    this.startedAt = performance.now();
    this.mount();
    if (this.walksIn && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.overlay?.classList.add('is-entering');
      this.entering = window.setTimeout(() => this.arrived(), HOST_WALK_MS + 150);
    }
    this.active = true;
    this.render();
    window.addEventListener('resize', this.resizeHandler);
    window.addEventListener('scroll', this.resizeHandler, true);
    window.addEventListener('keydown', this.keyHandler);
  }

  /** The Casino Manager is here (or the player pressed to get on with it). */
  private arrived(): void {
    if (!this.entering) return;
    window.clearTimeout(this.entering);
    this.entering = 0;
    this.overlay?.classList.remove('is-entering');
    this.startedAt = performance.now();
    this.render();
  }

  next(): void {
    if (!this.active) return;
    if (this.entering) { this.arrived(); return; }
    if (this.field) this.steps[this.idx]?.field?.save(this.field.value);
    this.idx += 1;
    if (this.idx >= this.steps.length) { this.finish(); return; }
    this.render();
  }

  back(): void {
    if (!this.active || this.idx === 0 || this.entering) return;
    this.idx -= 1;
    this.shown = -1;
    this.render();
  }

  finish(): void {
    if (!this.active) return;
    this.mark('1');
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    window.clearTimeout(this.entering);
    this.entering = 0;
    this.unmount();
    this.active = false;
    tourEvent({ end: true });
    window.removeEventListener('resize', this.resizeHandler);
    window.removeEventListener('scroll', this.resizeHandler, true);
    window.removeEventListener('keydown', this.keyHandler);
    this.onDone?.();
  }

  // ---------- internals ----------

  private mount(): void {
    this.overlay = document.createElement('div');
    this.overlay.className = 'tut-overlay';

    this.spotlight = document.createElement('div');
    this.spotlight.className = 'tut-spotlight';

    this.popup = document.createElement('div');
    this.popup.className = 'tut-popup';
    // Stop clicks inside the popup from bubbling to the overlay (which would
    // otherwise be a tempting place to attach "click anywhere to advance").
    this.popup.addEventListener('click', (e) => e.stopPropagation());

    // Holds the dark around the spotlight, so a second hole can be cut in it.
    this.dim = document.createElement('div');
    this.dim.className = 'tut-dim';
    this.dim.appendChild(this.spotlight);
    this.tabRing = document.createElement('div');
    this.tabRing.className = 'tut-tabring';
    this.tabRing.hidden = true;
    this.overlay.addEventListener('click', () => this.arrived());

    this.overlay.appendChild(this.dim);
    this.overlay.appendChild(this.tabRing);
    this.overlay.appendChild(this.popup);
    document.body.appendChild(this.overlay);
  }

  private unmount(): void {
    this.overlay?.remove();
    this.overlay = null;
    this.spotlight = null;
    this.dim = null;
    this.tabRing = null;
    this.popup = null;
  }

  private render(): void {
    if (!this.popup) return;
    const step = this.steps[this.idx];
    if (!step) return;
    const isLast = this.idx === this.steps.length - 1;
    const isFirst = this.idx === 0;

    // Drive the Game tab into the scene this step needs, then re-measure
    // once the camera / fade has settled.
    if (step.scene || step.action || step.view || step.payTable || step.goal) {
      tourEvent({ ...(step.goal ? { goal: true } : {}), ...(step.board ? { board: step.board } : {}), ...(step.payTable ? { payTable: true } : {}), ...(step.view ? { view: step.view } : {}), ...(step.office ? { office: step.office } : {}), ...(step.scene ? { scene: step.scene } : {}), ...(step.action ? { action: step.action } : {}) });
    }
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    if (step.showFirst && this.shown !== this.idx && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.shown = this.idx;
      this.overlay?.classList.add('is-entering');
      this.entering = window.setTimeout(() => this.arrived(), step.showFirst);
      return;
    }
    step.onShow?.();
    this.reveal(step);
    const settle = step.settleMs ?? 0;
    for (const ms of [60, settle, settle + 350]) {
      if (ms > 0) this.timers.push(window.setTimeout(() => this.reposition(), ms));
    }
    if (step.tryIt && !step.tryIt()) {
      const done = step.tryIt;
      const poll = window.setInterval(() => {
        if (!done()) return;
        window.clearInterval(poll);
        // A beat to see what it did.
        this.timers.push(window.setTimeout(() => this.next(), 700));
      }, 100);
      this.timers.push(poll);
    }
    // Sitting down at a table makes a phone page much longer, which pushes
    // the target away again: line it up once more when the scene is in.
    if (step.scene || step.payTable || step.view) this.timers.push(window.setTimeout(() => { this.reveal(step); this.reposition(); }, settle + 350));

    // Build popup content
    this.popup.classList.toggle('tut-popup--slim', onTab(step));
    this.popup.innerHTML = '';

    const counter = document.createElement('div');
    counter.className = 'tut-popup__counter';
    counter.textContent = `${this.idx + 1} / ${this.steps.length}`;
    counter.hidden = this.steps.length === 1;

    const title = document.createElement('div');
    title.className = 'tut-popup__title';
    title.textContent = step.title;

    const body = document.createElement('div');
    body.className = 'tut-popup__body';
    body.textContent = step.body;

    const actions = document.createElement('div');
    actions.className = 'tut-popup__actions';

    const skipBtn = document.createElement('button');
    skipBtn.className = 'tut-btn tut-btn--skip';
    skipBtn.type = 'button';
    skipBtn.textContent = 'Skip';
    skipBtn.addEventListener('click', () => this.finish());
    skipBtn.hidden = this.steps.length === 1;

    const spacer = document.createElement('div');
    spacer.className = 'tut-popup__spacer';

    const backBtn = document.createElement('button');
    backBtn.className = 'tut-btn tut-btn--back';
    backBtn.type = 'button';
    backBtn.textContent = 'Back';
    backBtn.addEventListener('click', () => this.back());
    if (isFirst) backBtn.style.visibility = 'hidden';

    const nextBtn = document.createElement('button');
    nextBtn.className = 'tut-btn tut-btn--next';
    nextBtn.type = 'button';
    nextBtn.textContent = isLast ? 'Got it' : 'Next';
    // It can turn up under a SPACE or a tap meant for SHUFFLE.
    nextBtn.addEventListener('click', () => { if (performance.now() - this.startedAt > PRESS_GUARD_MS) this.next(); });

    actions.appendChild(skipBtn);
    actions.appendChild(spacer);
    actions.appendChild(backBtn);
    actions.appendChild(nextBtn);

    const says = document.createElement('div');
    says.className = 'tut-popup__says';
    const who = document.createElement('div');
    who.className = 'tut-popup__who';
    who.append(STAFF_ROLES[this.by].title, counter);
    const words = document.createElement('div');
    words.append(who, body);
    says.append(staffPortrait(this.by), words);
    this.popup.append(title, says);
    this.field = null;
    if (step.field) {
      const input = this.field = document.createElement('input');
      input.type = 'text';
      input.className = 'fx-paper__input';
      input.maxLength = step.field.maxLength;
      input.placeholder = step.field.placeholder;
      input.value = step.field.value();
      input.autocomplete = 'off';
      input.enterKeyHint = 'done';
      input.setAttribute('aria-label', step.field.label);
      (onTab(step) ? words : this.popup).appendChild(input);
    }
    this.popup.appendChild(actions);

    // Focus the Next button so Enter/Space work immediately
    // (or the text box, except on phones, where that brings the keyboard up).
    const first = this.field && !window.matchMedia('(pointer: coarse)').matches ? this.field : nextBtn;
    requestAnimationFrame(() => first.focus());

    this.reposition();
  }

  /** Scroll the step's target into view if it's off-screen (phones: the
   *  Quick Shop sits below the stage). */
  private reveal(step: TutorialStep): void {
    // Phones: turn the tab to the page it's on first.
    if (step.target && !visible(step.target)) {
      const hidden = document.querySelector(step.target);
      if (hidden) turnToPageWith(hidden);
    }
    const spot = visible(step.target);
    if (!spot) return;
    // Something in the room: the floor's camera brings it into its box, so the
    // page only has to show the box (the spot may still be on its way there).
    const tgt = spot.closest<HTMLElement>('.casino-floor') ?? spot;
    const r = tgt.getBoundingClientRect();
    // Manage scrolls inside its own frame (and under the phone header), so
    // being on screen isn't enough there: always line the target up.
    if (step.view && step.view !== 'game') {
      const tall = r.height > window.innerHeight * 0.6;
      tgt.scrollIntoView({ block: tall ? 'start' : 'center' });
      // Phones: not behind the pinned header.
      const under = tall && window.innerWidth <= PHONE_W
        ? (document.querySelector('.fx-top')?.getBoundingClientRect().bottom ?? 0) + (step.padding ?? 8) + 4 - tgt.getBoundingClientRect().top : 0;
      if (under > 0) window.scrollBy(0, -under);
      return;
    }
    // Phones: a panel goes right under the pinned header, so its top stays
    // readable above the popup.
    const besideOnly = step.placement === 'left' || step.placement === 'right' || step.showTop;
    if (besideOnly && window.innerWidth <= PHONE_W) {
      const header = document.querySelector('.fx-top')?.getBoundingClientRect().bottom ?? 0;
      window.scrollBy(0, r.top - Math.max(0, header) - (step.padding ?? 8) - 4);
    } else if (r.bottom > window.innerHeight || r.top < 0) tgt.scrollIntoView({ block: 'center' });
  }

  /** Cut the step's tab button out of the dark too, with a ring round it. */
  private lightTab(step: TutorialStep): void {
    const tab = onTab(step)
      ? visible(`.fx-tab[data-tab="${step.view}"]`) ?? visible('.fx-tabs__toggle') : null;
    this.tabRing!.hidden = !tab;
    this.dim!.style.clipPath = '';
    if (!tab) return;
    const z = uiZoom();
    const { left, top, right, bottom } = tab.getBoundingClientRect();
    const [l, t, r, b] = [left / z, top / z, right / z, bottom / z];
    this.dim!.style.clipPath =
      `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`;
    Object.assign(this.tabRing!.style, { left: `${l - 4}px`, top: `${t - 4}px`, width: `${r - l + 8}px`, height: `${b - t + 8}px` });
  }

  private putOnTop(): void {
    const z = uiZoom();
    this.popup!.style.left = `${(window.innerWidth - this.popup!.getBoundingClientRect().width) / 2 / z}px`;
    this.popup!.style.top = `${4 / z}px`;
  }

  private reposition(): void {
    if (!this.popup || !this.spotlight || !this.overlay || !this.active) return;
    const step = this.steps[this.idx];
    if (!step) return;

    // A hidden target (e.g. a tab folded into the phone menu) counts as missing.
    const target = visible(step.target);
    const padding = step.padding ?? 8;

    // Centered (no spotlight) when target is missing or placement is 'center'
    this.overlay.style.clipPath = '';
    this.lightTab(step);
    if (!target || step.placement === 'center') {
      this.spotlight.style.display = 'none';
      this.overlay.classList.add('tut-overlay--full');
      this.popup.classList.toggle('tut-popup--center', !onTab(step));
      this.popup.style.left = '';
      this.popup.style.top = '';
      if (onTab(step)) this.putOnTop();
      return;
    }

    this.overlay.classList.remove('tut-overlay--full');
    this.popup.classList.remove('tut-popup--center');
    this.spotlight.style.display = 'block';

    const rect = (target as HTMLElement).getBoundingClientRect();
    const sLeft = rect.left - padding;
    const sTop = rect.top - padding;
    const sWidth = rect.width + padding * 2;
    const sHeight = rect.height + padding * 2;
    // Rects are in viewport px; style px are divided by the UI zoom.
    const z = uiZoom();
    this.spotlight.style.left = `${sLeft / z}px`;
    this.spotlight.style.top = `${sTop / z}px`;
    this.spotlight.style.width = `${sWidth / z}px`;
    this.spotlight.style.height = `${sHeight / z}px`;
    // Cut the target out of the overlay, so it can be clicked and nothing
    // else can (the ring around it sits outside the hole).
    if (step.tryIt) {
      const [l, t, r, b] = [rect.left / z, rect.top / z, rect.right / z, rect.bottom / z];
      this.overlay.style.clipPath =
        `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`;
    }

    // Measure the popup so we can place it relative to the spotlight
    const pRect = this.popup.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 16;

    let placement = step.placement ?? 'auto';
    // No room beside a panel on a phone: the popup goes to the bottom, or
    // over a panel that's low on the screen (the Game tab's dock).
    if ((placement === 'left' || placement === 'right') && viewportW <= PHONE_W) {
      const need = pRect.height + margin * 2;
      placement = viewportH - sTop - sHeight < need && sTop >= need ? 'top' : 'bottom';
    }
    if (placement === 'auto') {
      const spaceBelow = viewportH - (sTop + sHeight);
      const spaceAbove = sTop;
      const spaceLeft = sLeft;
      const spaceRight = viewportW - (sLeft + sWidth);
      // Tall targets (e.g. sidebar) → prefer side placement
      if (sHeight > viewportH * 0.5) {
        if (spaceLeft >= pRect.width + margin) placement = 'left';
        else if (spaceRight >= pRect.width + margin) placement = 'right';
        else placement = 'bottom'; // over its lower end: the top says what it is
      } else {
        placement =
          spaceBelow >= pRect.height + margin ? 'bottom' :
          spaceAbove >= pRect.height + margin ? 'top'    :
          spaceRight >= pRect.width + margin  ? 'right'  :
          spaceLeft  >= pRect.width + margin  ? 'left'   :
          'bottom';
      }
    }

    // Where it lands on each side, kept inside the window, and how much of
    // the target it would hide there.
    const spot = (side: typeof placement): { left: number; top: number; hides: number } => {
      const beside = side === 'left' || side === 'right';
      let left = beside ? (side === 'left' ? sLeft - pRect.width - margin : sLeft + sWidth + margin) : sLeft + sWidth / 2 - pRect.width / 2;
      let top = beside ? sTop + sHeight / 2 - pRect.height / 2 : side === 'top' ? sTop - pRect.height - margin : sTop + sHeight + margin;
      left = Math.max(margin, Math.min(viewportW - pRect.width - margin, left));
      top = Math.max(margin, Math.min(viewportH - pRect.height - margin, top));
      const w = Math.min(left + pRect.width, rect.right) - Math.max(left, rect.left);
      const t = Math.min(top + pRect.height, rect.bottom) - Math.max(top, rect.top);
      return { left, top, hides: w > 0 && t > 0 ? w * t : 0 };
    };
    // The side asked for, unless there's no room and another one hides less.
    let at = spot(placement);
    if (at.hides > 0 && sHeight <= viewportH * 0.5) {
      for (const side of ['top', 'right', 'left', 'bottom'] as const) {
        const other = spot(side);
        if (other.hides < at.hides) at = other;
      }
    }
    if (onTab(step)) { this.putOnTop(); return; }
    this.popup.style.left = `${at.left / z}px`;
    this.popup.style.top  = `${at.top / z}px`;
  }
}
