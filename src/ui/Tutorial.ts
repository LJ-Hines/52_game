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

import type { ViewId } from '../game/state';
import { stepAside } from './helpFirst';
import { turnToPageWith } from './phonePager';
import { uiZoom } from './uiScale';

const TUTORIAL_FLAG_KEY = '52game:tutorial-seen-v1';
/** The staff walkthroughs (StaffTours.ts), each once per browser. */
export const FM_TOUR_FLAG_KEY = '52game:fm-tour-seen-v1';
export const PB_TOUR_FLAG_KEY = '52game:pb-tour-seen-v1';

/** The cash-out walkthrough (CashOutTour.ts), once per browser. The Casino
 *  Manager used to give it, hence the key. */
export const CASH_TOUR_FLAG_KEY = '52game:cm-tour-seen-v1';
/** The pay table walkthrough (PayTableTour.ts), once per browser. */
export const PAY_TOUR_FLAG_KEY = '52game:pay-tour-seen-v1';
/** Pages of the Manage tab (see ManagePanel). */
export type OfficePage = 'cash' | 'talents' | 'charms';

export interface TutorialStep {
  id: string;
  /** CSS selector of the element to highlight. Null = centered popup. */
  target: string | null;
  title: string;
  body: string;
  /** Things to know at a glance, listed under the body: [name, what it's for]. */
  list?: readonly (readonly [string, string])[];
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
   *  floor, or press SHUFFLE. */
  action?: 'wall' | 'fit' | 'shuffle';
  /** Table 1's pay table window is open for this step. */
  payTable?: boolean;
  /** The player can use the highlighted thing during this step. The tour
   *  moves on by itself when this turns true (Next works too). */
  tryIt?: () => boolean;
  /** Leaderboard steps: which of its boards to open. */
  board?: 'ranks' | 'road';
  /** A text box in the popup. Saved on Next; Skip and Back leave it. */
  field?: { label: string; maxLength: number; placeholder: string; value: () => string; save: (text: string) => void };
  /** Hold everyone's goal, 52!, up in the top bar (GoalTurns.ts). */
  goal?: boolean;
  /** Re-measure the spotlight after this many ms (camera moves, fades). */
  settleMs?: number;
  /** Phones: what's different about this step there. */
  phone?: Partial<Pick<TutorialStep, 'target' | 'title' | 'body' | 'placement'>>;
}

/** Event the tour uses to drive the Game tab (see GamePanel / App). */
export interface TourEventDetail {
  start?: boolean;
  end?: boolean;
  scene?: 'floor' | 'table';
  action?: 'wall' | 'fit' | 'shuffle';
  view?: ViewId;
  office?: OfficePage;
  payTable?: boolean;
  goal?: boolean;
  board?: 'ranks' | 'road';
}
export const TOUR_EVENT = 'fx:tour';
/** Presses this soon after a tour opens were meant for something else. */
const PRESS_GUARD_MS = 600;
/** At this width and under, panels stack below the stage. */
const PHONE_W = 860;
/** At this width and under, the Game tab is the one-screen phone layout. */
const DOCK_MQ = '(max-width: 600px)';
function tourEvent(detail: TourEventDetail): void {
  document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail }));
}

/**
 * The opening tour: everyone's goal first, then one shuffle, then the
 * player's own goals and every tab that's open from the start. (The
 * leaderboard steps and the last one are added in openingTour.ts.) Keep it short:
 * a sentence or two a step, and nothing here that is still locked.
 */
export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'welcome',
    target: null,
    placement: 'center',
    scene: 'floor',
    action: 'fit',
    settleMs: 900,
    title: 'One Goal, Every Player',
    body:
      'A deck of cards has 52! possible orders: an 8 with 67 digits after it. ' +
      'Together, we\'re finding them all. Every deck you shuffle counts.',
  },
  {
    id: 'together',
    target: '.fx-hud__turns',
    placement: 'bottom',
    scene: 'floor',
    goal: true,
    settleMs: 400,
    padding: 6,
    title: 'Our Goal: 52!',
    body: 'This is how close all of us are, drawn to scale. Yes, it\'s that empty! Press it any time to see more.',
  },
  {
    id: 'floor',
    target: '.fx-stage',
    placement: 'top',
    scene: 'floor',
    action: 'fit',
    settleMs: 600,
    padding: 4,
    title: 'Your Casino',
    body: 'Your part starts here, with one table. Click a table to sit down at it.',
    phone: { body: 'Your part starts here, with one table. Tap a table to sit down at it.' },
  },
  {
    id: 'shuffle',
    target: '.fx-shuffle',
    placement: 'top',
    scene: 'table',
    action: 'shuffle',
    settleMs: 900,
    padding: 8,
    title: 'Shuffle!',
    body: 'We pressed it for you. Every deck you own is shuffled and pays out. SPACE works too.',
    phone: { body: 'We pressed it for you. Every deck you own is shuffled and pays out.' },
  },
  {
    id: 'scoring',
    target: '.fx-ln',
    placement: 'bottom',
    scene: 'table',
    padding: 6,
    title: 'Hands Pay Cash',
    body: 'The outlined cards are this deck\'s best poker hand. The rarer the hand, the more it pays.',
    phone: { body: 'These cards are this deck\'s best poker hand. The rarer the hand, the more it pays.' },
  },
  {
    id: 'quick-shop',
    target: '.fx-qs',
    placement: 'right',
    scene: 'floor',
    settleMs: 900,
    padding: 4,
    title: 'Quick Shop',
    body: 'Spend your cash here. More decks mean more hands, and more shuffles towards 52!. Point at an item to read what it does.',
    phone: { body: 'Spend your cash here. More decks mean more hands, and more shuffles towards 52!. Hold a finger on an item to read what it does.' },
  },
  {
    id: 'goal',
    target: '.fx-goal',
    placement: 'top',
    scene: 'floor',
    settleMs: 900,
    padding: 9,
    title: 'Your Next Step',
    body: 'Not sure what to do? This always tells you. Press it to see every step.',
  },
  {
    id: 'pinned',
    target: '.fx-pinned',
    placement: 'top',
    scene: 'floor',
    padding: 9,
    title: 'Your Achievement',
    body: 'Finish achievements for rewards. Pick a different one to follow in ACHIEVEMENTS.',
  },
  {
    id: 'tabs',
    target: '.fx-tabs',
    placement: 'bottom',
    scene: 'floor',
    padding: 4,
    title: 'The Tabs',
    body: 'The other tabs open up later. A ? is something still locked.',
    list: [
      ['SHOP', 'Everything for sale'],
      ['ACHIEVEMENTS', 'Goals with rewards'],
      ['HANDS', 'Every hand you find'],
      ['LEADERBOARD', 'Our road to 52!'],
      ['ARCHIVE', 'Your best shuffles'],
      ['STATS', 'Numbers, settings'],
    ],
    phone: { title: 'The Menu' },
  },
];

/** The last step, after the leaderboard ones (openingTour.ts). */
export const TUTORIAL_END: TutorialStep = {
    id: 'done',
    target: null,
    placement: 'center',
    scene: 'floor',
    title: 'Your Turn',
    body: 'Shuffle, earn, buy more decks, and help us get to 52!. The ? button shows you this again.',
};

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

  private readonly resizeHandler = (): void => this.reposition();
  private readonly keyHandler = (e: KeyboardEvent): void => {
    if (!this.active) return;
    if (e.key === 'Escape') { e.preventDefault(); this.finish(); }
    else if (e.key.startsWith('Arrow') && e.target === this.field) return;
    else if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); this.next(); }
    // (Typing in the popup's text box: the arrows move the cursor.)
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.back(); }
  };

  /** @param flagKey localStorage key that marks this tour as seen (the
   *  opening tour by default; mini-tours such as the Floor Manager's pass
   *  their own). */
  constructor(
    private steps: TutorialStep[],
    /** Null: whoever starts it keeps track (Introductions.ts). */
    private readonly flagKey: string | null = TUTORIAL_FLAG_KEY,
    /** After the last step, or Skip. */
    private readonly onDone?: () => void,
  ) {}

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
    tourEvent({ start: true, ...(view ? { view } : {}) });
    this.startedAt = performance.now();
    this.mount();
    this.active = true;
    this.render();
    window.addEventListener('resize', this.resizeHandler);
    window.addEventListener('scroll', this.resizeHandler, true);
    window.addEventListener('keydown', this.keyHandler);
  }

  next(): void {
    if (!this.active) return;
    if (this.field) this.steps[this.idx]?.field?.save(this.field.value);
    this.idx += 1;
    if (this.idx >= this.steps.length) { this.finish(); return; }
    this.render();
  }

  back(): void {
    if (!this.active || this.idx === 0) return;
    this.idx -= 1;
    this.render();
  }

  finish(): void {
    if (!this.active) return;
    this.mark('1');
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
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

    this.overlay.appendChild(this.spotlight);
    this.overlay.appendChild(this.popup);
    document.body.appendChild(this.overlay);
  }

  private unmount(): void {
    this.overlay?.remove();
    this.overlay = null;
    this.spotlight = null;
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
    this.popup.innerHTML = '';

    const counter = document.createElement('div');
    counter.className = 'tut-popup__counter';
    counter.textContent = `Step ${this.idx + 1} of ${this.steps.length}`;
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

    this.popup.appendChild(counter);
    this.popup.appendChild(title);
    this.popup.appendChild(body);
    if (step.list) {
      const list = document.createElement('dl');
      list.className = 'tut-popup__list';
      for (const [name, what] of step.list) {
        list.appendChild(document.createElement('dt')).textContent = name;
        list.appendChild(document.createElement('dd')).textContent = what;
      }
      this.popup.insertBefore(list, body);
    }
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
      this.popup.appendChild(input);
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
    const tgt = visible(step.target);
    if (!tgt) return;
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

  private reposition(): void {
    if (!this.popup || !this.spotlight || !this.overlay || !this.active) return;
    const step = this.steps[this.idx];
    if (!step) return;

    // A hidden target (e.g. a tab folded into the phone menu) counts as missing.
    const target = visible(step.target);
    const padding = step.padding ?? 8;

    // Centered (no spotlight) when target is missing or placement is 'center'
    this.overlay.style.clipPath = '';
    if (!target || step.placement === 'center') {
      this.spotlight.style.display = 'none';
      this.overlay.classList.add('tut-overlay--full');
      this.popup.classList.add('tut-popup--center');
      this.popup.style.left = '';
      this.popup.style.top = '';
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
    this.popup.style.left = `${at.left / z}px`;
    this.popup.style.top  = `${at.top / z}px`;
  }
}
