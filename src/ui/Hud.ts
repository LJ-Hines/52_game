/**
 * Hud — the top bar (casino-floor layout).
 *
 * Built once and updated in place on every `change`, so it never swaps
 * DOM nodes under the player's cursor:
 *   neon 52! sign · LED cash window (counts up, coin flips, "+$X"
 *   rises on each shuffle, gold flash on a big one) · stat plaques
 *   (last shuffle / lifetime / unique / chips† / platinum‡) · indicator
 *   lamps (view, auto, buffs, saved) · ?   (the pinned achievement lives on
 *   the Game tab now, above the next-goal card: PinnedTracker.ts)
 * Chasing marquee bulbs run along the top and bottom edges (CSS).
 *   † hidden while FEATURES.chips is off
 *   ‡ hidden until the Casino Manager unlocks Manage / platinum
 */
import type { GameState } from '../game/state';
import { formatMoney, formatShort, formatFull } from '../utils/format';
import { h } from '../utils/dom';
import { autoIntervalMs, activeTrial, TRIALS, trialGoal, roman } from '../game/trials';
import { rushActive, rushGrowing, rushMeter, rushUnlocked } from '../game/rushHour';
import { popularityLock } from '../game/mysteries';
import { Tutorial, TUTORIAL_STEPS } from './Tutorial';
import { ownMilestones, milestoneShort } from '../game/milestones';
import { FEATURES } from '../game/features';

import { replayClass } from './replayClass';
import { attachMarquee } from './Marquee';
/** Write text only when it changed (a same-text write still invalidates layout). */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
/** (Re)start a one-shot CSS animation class without a forced style flush. */
function flash(el: HTMLElement, cls: string): void {
  replayClass(el, cls);
}

interface Deps {
  state: GameState;
  onOpenAchievements: () => void;
}

export class Hud {
  readonly el: HTMLElement;
  /** Replay-the-tutorial button (App moves it to the page foot on phones). */
  helpBtn!: HTMLElement;
  private lastGain = 0;
  private readonly cashEl: HTMLElement;
  private readonly gainEl: HTMLElement;
  private readonly lifetimeEl: HTMLElement;
  private readonly uniqueEl: HTMLElement;
  /** Progress to the next unique-shuffle milestone. */
  private readonly uniqueNext: HTMLElement;
  private readonly uniqueBar: HTMLElement;
  private uniqueStat!: HTMLElement;
  private readonly chipsEl: HTMLElement;
  private readonly platEl: HTMLElement;
  private readonly viewPill: HTMLElement;
  private readonly autoPill: HTMLElement;
  private readonly speedPill: HTMLElement;
  private readonly streakPill: HTMLElement;
  private readonly platPending: HTMLElement;
  /** Chips are parked (FEATURES.chips); platinum shows once the Casino Manager unlocks it. */
  private chipsStat!: HTMLElement;
  private platStat!: HTMLElement;
  private readonly cashBox: HTMLElement;
  private readonly coinEl: HTMLElement;
  /** Cash as currently displayed (tweens toward state.cash). */
  private shownCash = NaN;
  private cashRaf: number | null = null;
  private cashT = 0;
  /** Running average of batch payouts, to spot a big one. */
  private gainAvg = 0;
  private readonly savedPill: HTMLElement;
  private readonly rushPill: HTMLElement;
  private readonly trialPill: HTMLElement;
  private readonly offs: (() => void)[] = [];
  private readonly timer: number;

  constructor(private readonly deps: Deps) {
    const { state } = deps;
    const stat = (label: string, icon: string, tone: string, valueEl: HTMLElement, extra?: HTMLElement): HTMLElement =>
      h('div', { class: `fx-hud__stat fx-hud__stat--${tone}` },
        h('i', { class: 'fx-hud__token', aria: { hidden: 'true' } }, icon),
        h('span', { class: 'fx-hud__plate' }, h('small', {}, label), h('span', { class: 'fx-hud__val' }, valueEl, extra ?? null)));

    this.cashEl = h('b', { class: 'fx-cash' }, '$0');
    this.gainEl = h('b', {}, '+$0');
    this.lifetimeEl = h('b', {}, '$0');
    this.uniqueEl = h('b', {}, '0');
    this.uniqueNext = h('em', { class: 'ms-next' }, '');
    this.uniqueBar = h('i', {});
    this.chipsEl = h('b', {}, '0');
    this.platEl = h('b', {}, '0');
    this.viewPill = h('span', { class: 'fx-pill' }, 'TABLE');
    this.autoPill = h('span', { class: 'fx-pill' }, 'AUTO LOCKED');
    this.speedPill = h('span', { class: 'fx-pill fx-pill--buff', hidden: true }, '');
    this.streakPill = h('span', { class: 'fx-pill fx-pill--buff', hidden: true }, '');
    this.rushPill = h('span', { class: 'fx-pill fx-pill--rush', }, '');
    this.trialPill = h('span', { class: 'fx-pill fx-pill--trial', hidden: true }, '');
    this.platPending = h('em', { class: 'fx-hud__ready', hidden: true, title: 'Platinum ready to cash out in the Back Office' }, '');
    this.savedPill = h('span', { class: 'fx-pill', title: 'Time since the last save' }, 'SAVED —');

    const replay = this.helpBtn = h('button', {
      class: 'fx-hud__help',
      type: 'button',
      title: 'Replay the tutorial',
      aria: { label: 'Replay the tutorial' },
      onClick: () => new Tutorial(TUTORIAL_STEPS).forceStart(),
    }, '?');

    this.el = h('header', { class: 'fx-hud' },
      h('div', { class: 'fx-hud__logo', aria: { label: '52!' } },
        h('span', { class: 'fx-hud__suits', aria: { hidden: 'true' } }, h('i', {}, '♠'), h('i', { class: 'r' }, '♥')),
        h('span', { class: 'fx-hud__neon', aria: { hidden: 'true' } }, h('b', {}, '52'), '!'),
        h('span', { class: 'fx-hud__suits', aria: { hidden: 'true' } }, h('i', { class: 'r' }, '♦'), h('i', {}, '♣')),
      ),
      (this.cashBox = h('div', { class: 'fx-hud__cash', title: 'Cash' },
        (this.coinEl = h('span', { class: 'fx-coin', aria: { hidden: 'true' } }, '$')),
        h('small', { class: 'fx-tagbox__tag' }, 'CASH'),
        h('span', { class: 'fx-hud__led' }, this.cashEl),
      )),
      h('div', { class: 'fx-hud__stats' },
        stat('LAST SHUFFLE', '+', 'gain', this.gainEl),
        stat('LIFETIME', '$', 'life', this.lifetimeEl),
        (this.uniqueStat = stat('UNIQUE', '✦', 'unique', this.uniqueEl, this.uniqueNext)),
        (this.chipsStat = stat('CHIPS', '♟', 'chips', this.chipsEl)),
        (this.platStat = stat('PLATINUM', '♛', 'plat', this.platEl, this.platPending)),
      ),
      h('div', { class: 'fx-hud__pills' },
        this.viewPill, this.autoPill, this.rushPill, this.trialPill, this.speedPill, this.streakPill, this.savedPill,
      ),
      replay,
    );

    this.uniqueStat.querySelector('.fx-hud__plate')!.appendChild(
      h('span', { class: 'ms-bar', aria: { hidden: 'true' } }, this.uniqueBar));

    this.offs.push(attachMarquee(this.el));
    this.offs.push(state.events.on('shuffleBatch', (b) => {
      if (b.totalGained > 0 || b.lineCount > 0) this.lastGain = b.totalGained;
      if (b.totalGained > 0) this.celebrate(b.totalGained);
    }));
    this.offs.push(state.events.on('change', () => this.refresh()));
    this.timer = window.setInterval(() => this.refreshSaved(), 1000);
    this.refresh();
  }

  destroy(): void {
    for (const off of this.offs) off();
    window.clearInterval(this.timer);
    if (this.cashRaf !== null) cancelAnimationFrame(this.cashRaf);
  }

  /** A shuffle paid out: flip the coin, float "+$X" up, flash on a big one. */
  private celebrate(gain: number): void {
    const big = this.gainAvg > 0 && gain >= this.gainAvg * 3;
    this.gainAvg = this.gainAvg > 0 ? this.gainAvg * 0.9 + gain * 0.1 : gain;
    if (document.hidden || !this.el.isConnected) return;
    flash(this.coinEl, 'is-flip');
    if (big) flash(this.cashBox, 'is-big');
    // One floating "+$X" at a time keeps fast auto-shuffle tidy.
    this.cashBox.querySelector('.fx-hud__plus')?.remove();
    const plus = h('span', { class: 'fx-hud__plus' + (big ? ' is-big' : ''), aria: { hidden: 'true' } }, '+$' + formatShort(gain));
    plus.addEventListener('animationend', () => plus.remove(), { once: true });
    this.cashBox.appendChild(plus);
    flash(this.gainEl, 'is-tick');
  }

  /** Count the cash display up toward the real value (drops jump at once). */
  private cashDrawnAt = 0;
  private paintCash(): void {
    const target = this.deps.state.cash;
    if (!Number.isFinite(this.shownCash) || target < this.shownCash || !Number.isFinite(target)
        || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.shownCash = target;
    }
    const draw = (): void => {
      const t = formatShort(this.shownCash);
      if (this.cashEl.textContent !== t) this.cashEl.textContent = t;
    };
    if (this.shownCash === target) { draw(); return; }
    if (this.cashRaf !== null) return;
    this.cashT = performance.now();
    const step = (now: number): void => {
      const dt = Math.min(100, Math.max(0, now - this.cashT));
      this.cashT = now;
      const goal = this.deps.state.cash;
      if (goal < this.shownCash) this.shownCash = goal;
      // Close ~90% of the gap every 250ms; snap when within 0.1%.
      this.shownCash += (goal - this.shownCash) * (1 - Math.pow(0.1, dt / 250));
      if (Math.abs(goal - this.shownCash) <= Math.max(1, Math.abs(goal) * 0.001)) this.shownCash = goal;
      // Redraw the digits at most ~30×/s (the last step always draws).
      if (this.shownCash === goal || now - this.cashDrawnAt >= 32) { this.cashDrawnAt = now; draw(); }
      this.cashRaf = this.shownCash === goal ? null : requestAnimationFrame(step);
    };
    this.cashRaf = requestAnimationFrame(step);
  }

  refresh(): void {
    const { state } = this.deps;
    this.paintCash();
    this.cashEl.title = formatFull(state.cash);
    setText(this.gainEl, '+' + formatMoney(this.lastGain));
    setText(this.lifetimeEl, formatMoney(state.stats.lifetimeMoney));
    const unique = state.shuffleArchive.uniqueCount;
    const goal = ownMilestones(unique);
    setText(this.uniqueEl, formatShort(unique));
    setText(this.uniqueNext, `/ ${milestoneShort(goal.next)}`);
    const width = `${(goal.pct * 100).toFixed(1)}%`;
    if (this.uniqueBar.style.width !== width) this.uniqueBar.style.width = width;
    const tip = `${formatFull(unique)} unique shuffles found, all time. Next milestone: ${formatFull(goal.next)}.`;
    if (this.uniqueStat.title !== tip) this.uniqueStat.title = tip;
    setText(this.chipsEl, formatShort(state.chipShop.chips));
    const pending = state.platinumPending;
    this.chipsStat.hidden = !FEATURES.chips;
    this.platStat.hidden = !state.platinumUnlocked;
    setText(this.platEl, formatShort(state.angel.angelsBanked));
    this.platPending.hidden = pending <= 0;
    if (pending > 0) setText(this.platPending, `+${formatShort(pending)}`);

    const onFloor = state.floorMode && state.floorOpenTableId === null;
    setText(this.viewPill, onFloor ? 'CASINO FLOOR' : `TABLE ${state.activeTableId}`);
    this.viewPill.classList.toggle('is-on', onFloor);

    if (!state.shop.autoShuffleUnlocked) {
      setText(this.autoPill, 'AUTO LOCKED');
    } else if (state.shop.autoShuffleEnabled) {
      const ms = autoIntervalMs(state);
      setText(this.autoPill, `AUTO ${(ms / 1000).toFixed(2)}S`);
    } else {
      setText(this.autoPill, 'AUTO OFF');
    }
    this.autoPill.classList.toggle('is-on', state.shop.autoShuffleUnlocked && state.shop.autoShuffleEnabled);

    const now = Date.now();
    const c = state.consumables;
    this.speedPill.hidden = c.speedRunUntil <= now;
    if (!this.speedPill.hidden) setText(this.speedPill, `SPEED RUN ${Math.ceil((c.speedRunUntil - now) / 1000)}S`);
    this.streakPill.hidden = c.hotStreakUntil <= now;
    if (!this.streakPill.hidden) setText(this.streakPill, `HOT STREAK ${Math.ceil((c.hotStreakUntil - now) / 1000)}S`);

    const rush = rushActive(state, now);
    const locked = !rushUnlocked(state);
    setText(this.rushPill, rush
      ? `RUSH HOUR ${Math.max(0, Math.ceil((state.rush.until - now) / 1000))}S`
      : locked ? popularityLock(state, true)
      : `POPULARITY ${Math.floor(rushMeter(state, now) * 100)}%`);
    // The lamp warms from dark to a glowing orange as the crowd builds.
    this.rushPill.style.setProperty('--heat', String(locked && !rush ? 0 : Math.round(rushMeter(state, now) * 20) * 5));
    this.rushPill.classList.toggle('is-on', rush);
    this.rushPill.classList.toggle('is-paused', !rush && (locked || !rushGrowing(now)));
    const rushTip = locked && !rush
      ? 'Hire the Floor Manager to unlock this.'
      : 'Rush Hour: keep shuffling to fill the popularity meter. It stops 20 seconds after the last shuffle.';
    if (this.rushPill.title !== rushTip) this.rushPill.title = rushTip;

    const tr = activeTrial(state, now);
    this.trialPill.hidden = !tr;
    if (tr) {
      const secs = Math.max(0, Math.ceil((tr.endsAt - now) / 1000));
      const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      setText(this.trialPill, `${TRIALS[tr.id].name.toUpperCase()} ${roman(tr.tier + 1)} · ${formatShort(tr.score)}/${formatShort(trialGoal(tr.id, tr.tier))} · ${clock}`);
    }

    this.refreshSaved();
  }

  private refreshSaved(): void {
    const { state } = this.deps;
    const failed = state.lastSaveError && state.lastSaveAttemptAt > state.lastSaveAt;
    if (failed) {
      setText(this.savedPill, `SAVE FAILED · ${state.lastSaveError}`);
      this.savedPill.classList.add('is-error');
      return;
    }
    this.savedPill.classList.remove('is-error');
    if (!state.lastSaveAt) { this.savedPill.textContent = 'NOT SAVED YET'; return; }
    const s = Math.max(0, Math.floor((Date.now() - state.lastSaveAt) / 1000));
    setText(this.savedPill, `SAVED ${s < 60 ? s + 'S' : Math.floor(s / 60) + 'M'} AGO`);
  }
}
