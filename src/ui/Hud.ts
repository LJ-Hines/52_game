/**
 * Hud — the top bar (casino-floor layout).
 *
 * Built once and updated in place on every `change`, so it never swaps
 * DOM nodes under the player's cursor:
 *   neon 52 FACTORIAL sign · LED cash window over the last shuffle (CashBox.ts) · stat plaques
 *   (lifetime / unique / chips† / platinum‡) · indicator
 *   lamps (view, auto, buffs, saved), taking turns with everyone's goal, 52! (GoalTurns.ts) · ?   (the pinned achievement lives on
 *   the Game tab now, above the next-goal card: PinnedTracker.ts)
 * Chasing marquee bulbs run along the top and bottom edges (CSS).
 *   † hidden while FEATURES.chips is off
 *   ‡ hidden until the first full collection unlocks platinum
 */
import type { GameState } from '../game/state';
import { CashBox } from './CashBox';
import { cornersIcon } from './fullFloor';
import { formatMoney, formatShort, formatFull } from '../utils/format';
import { h } from '../utils/dom';
import { autoIntervalMs, activeTrial, TRIALS, HAND_TRIAL_SHUFFLES, trialGoal, roman } from '../game/trials';
import { rushActive, rushGrowing, rushMeter, rushUnlocked } from '../game/rushHour';
import { andTables, openMoreTables, popularityLock, rushRuledOut } from '../game/mysteries';
import { LESSONS } from '../game/floorManager';
import { GoalTurns } from './GoalTurns';
import { pushLamp, pushLampTip } from './TodaysPush';
import { HelpModal } from './HelpModal';
import { SoundModal } from './SoundModal';
import { ownMilestones, milestoneShort } from '../game/milestones';
import { FEATURES } from '../game/features';
import { collectionTotals } from '../game/handCollection';
import { doubleCashOn } from '../game/bonusRun';
import { RULES } from '../game/houseRules';

import { attachMarquee } from './Marquee';
import { blinker, nowAndThen } from './flicker';
/** Write text only when it changed (a same-text write still invalidates layout). */
/** Give a lamp room for `chars` letters, so its text can change without the
 *  lamps beside it moving (steady.css). */
function hold(el: HTMLElement, chars: number): void {
  const v = String(chars);
  if (el.style.getPropertyValue('--chars') !== v) el.style.setProperty('--chars', v);
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent === text) return;
  // Edit the text in place: swapping it for a new one lays out more of the page.
  const only = el.childNodes.length === 1 ? el.firstChild! : null;
  if (only?.nodeType === Node.TEXT_NODE) only.nodeValue = text; else el.textContent = text;
}

interface Deps {
  state: GameState;
  onOpenAchievements: () => void;
  /** Stats > Sound, for picking tracks and sounds. */
  onOpenSound: () => void;
  /** The casino floor on the whole screen. */
  onFullFloor: () => void;
  /** Leaderboard > Road to 52!. */
  onOpenRoad: () => void;
  /** Challenges > Today's Push. */
  onOpenPush: () => void;
}

export class Hud {
  readonly el: HTMLElement;
  /** Replay-the-tutorial button (App moves it to the page foot on phones). */
  /** The full-screen floor, ♪ and ? buttons. */
  buttons!: HTMLElement;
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
  private readonly doublePill: HTMLElement;
  private readonly pushPill: HTMLElement;
  private readonly platPending: HTMLElement;
  /** Chips are parked (FEATURES.chips); platinum shows once every hand has been found. */
  private chipsStat!: HTMLElement;
  private platStat!: HTMLElement;
  private readonly cashBox: CashBox;
  private readonly savedPill: HTMLElement;
  private readonly rushPill: HTMLElement;
  private readonly trialPill: HTMLElement;
  private readonly trialName: HTMLElement;
  private readonly trialScore: HTMLElement;
  private readonly turns: GoalTurns;
  private readonly offs: (() => void)[] = [];
  private readonly timer: number;
  /** Lamps that blink while they're on. */
  private readonly blink: Record<'rush' | 'trial' | 'twice' | 'speed' | 'streak', (on: boolean) => void>;

  constructor(private readonly deps: Deps) {
    const { state } = deps;
    const stat = (label: string, icon: string, tone: string, valueEl: HTMLElement, extra?: HTMLElement): HTMLElement =>
      h('div', { class: `fx-hud__stat fx-hud__stat--${tone}` },
        h('i', { class: 'fx-hud__token', aria: { hidden: 'true' } }, icon),
        h('span', { class: 'fx-hud__plate' }, h('small', {}, label), h('span', { class: 'fx-hud__val' }, valueEl, extra ?? null)));

    this.cashBox = new CashBox(state);
    this.lifetimeEl = h('b', {}, '$0');
    this.uniqueEl = h('b', {}, '0');
    this.uniqueNext = h('em', { class: 'ms-next' }, '');
    this.uniqueBar = h('i', {});
    this.chipsEl = h('b', {}, '0');
    this.platEl = h('b', {}, '0');
    this.viewPill = h('span', { class: 'fx-pill fx-pill--idle fx-pill--where' }, 'TABLE');
    this.autoPill = h('span', { class: 'fx-pill fx-pill--idle' }, 'AUTO LOCKED');
    this.speedPill = h('span', { class: 'fx-pill fx-pill--buff', hidden: true }, '');
    this.doublePill = h('span', { class: 'fx-pill fx-pill--buff', hidden: true, title: 'Won in a Bonus Run. It counts down while you play.' }, '');
    this.streakPill = h('span', { class: 'fx-pill fx-pill--buff', hidden: true }, '');
    this.pushPill = h('button', { class: 'fx-pill fx-pill--push', type: 'button', hidden: true, onClick: () => deps.onOpenPush() }, '');
    hold(this.pushPill, 13);
    hold(this.viewPill, 12);
    hold(this.autoPill, 11);
    hold(this.speedPill, 14);
    hold(this.doublePill, 17);
    hold(this.streakPill, 15);
    this.rushPill = h('span', { class: 'fx-pill fx-pill--rush', }, '');
    hold(this.rushPill, 15);
    this.trialName = h('span', { class: 'fx-pill__name' }, '');
    this.trialScore = h('span', {}, '');
    this.trialPill = h('span', { class: 'fx-pill fx-pill--trial', hidden: true }, this.trialName, this.trialScore);
    this.platPending = h('em', { class: 'fx-hud__ready', hidden: true, title: 'Platinum ready to cash out in the Back Office' }, '');
    this.savedPill = h('span', { class: 'fx-pill fx-pill--idle', title: 'Time since the last save' }, 'SAVED —');
    hold(this.savedPill, 13);

    const help = h('button', {
      class: 'fx-hud__help',
      type: 'button',
      title: 'Help: be shown anything you have unlocked again',
      aria: { label: 'Help', haspopup: 'dialog' },
      onClick: () => { if (!document.querySelector('.fx-helps')) document.body.appendChild(HelpModal({ state: this.deps.state })); },
    }, '?');
    const sound = h('button', {
      class: 'fx-hud__help fx-hud__sound',
      type: 'button',
      title: 'Music and sound effects volume',
      aria: { label: 'Volume', haspopup: 'dialog' },
      onClick: () => { if (!document.querySelector('.fx-soundbox')) document.body.appendChild(SoundModal({ onMore: this.deps.onOpenSound })); },
    }, '♪');
    const full = h('button', {
      class: 'fx-hud__help fx-hud__full',
      type: 'button',
      title: 'Casino floor on the whole screen',
      aria: { label: 'Full-screen casino floor' },
      onClick: () => this.deps.onFullFloor(),
    }, cornersIcon(true));
    this.buttons = h('div', { class: 'fx-hud__btns' }, full, sound, help);

    this.turns = new GoalTurns({
      state,
      lamps: h('div', { class: 'fx-hud__pills' },
        this.viewPill, this.autoPill, this.rushPill, this.pushPill, this.trialPill, this.doublePill, this.speedPill, this.streakPill, this.savedPill),
      busy: () => !this.trialPill.hidden || rushActive(state, Date.now()) || this.savedPill.classList.contains('is-error'),
      onOpen: deps.onOpenRoad,
    });
    this.el = h('header', { class: 'fx-hud' },
      h('div', { class: 'fx-hud__logo', aria: { label: '52 Factorial' } },
        h('span', { class: 'fx-hud__suits', aria: { hidden: 'true' } }, h('i', {}, '♠'), h('i', { class: 'r' }, '♥')),
        h('span', { class: 'fx-hud__neon', aria: { hidden: 'true' } }, h('b', {}, '52'), h('small', {}, 'FACTORIAL')),
        h('span', { class: 'fx-hud__suits', aria: { hidden: 'true' } }, h('i', { class: 'r' }, '♦'), h('i', {}, '♣')),
      ),
      this.cashBox.el,
      h('div', { class: 'fx-hud__stats' },
        stat('LIFETIME', '$', 'life', this.lifetimeEl),
        (this.uniqueStat = stat('UNIQUE', '✦', 'unique', this.uniqueEl, this.uniqueNext)),
        (this.chipsStat = stat('CHIPS', '♟', 'chips', this.chipsEl)),
        (this.platStat = stat('PLATINUM', '♛', 'plat', this.platEl, this.platPending)),
      ),
      this.turns.el,
      this.buttons,
    );

    this.uniqueStat.querySelector('.fx-hud__plate')!.appendChild(
      h('span', { class: 'ms-bar', aria: { hidden: 'true' } }, this.uniqueBar));

    this.offs.push(attachMarquee(this.el));
    // The sign dips twice, every 7 seconds.
    this.offs.push(nowAndThen(this.el.querySelector<HTMLElement>('.fx-hud__neon')!, [
      { opacity: 1 }, { opacity: 0.55, offset: 0.2 }, { opacity: 1, offset: 0.5 }, { opacity: 0.55, offset: 0.8 }, { opacity: 1 },
    ], 350, 7000));
    this.blink = {
      rush: blinker(this.rushPill, 250), trial: blinker(this.trialPill, 400), twice: blinker(this.doublePill, 400),
      speed: blinker(this.speedPill, 400), streak: blinker(this.streakPill, 400),
    };
    this.offs.push(() => { for (const set of Object.values(this.blink)) set(false); });
    this.offs.push(state.events.on('change', () => this.refresh()));
    this.timer = window.setInterval(() => { this.refreshSaved(); this.turns.tick(); }, 1000);
    this.refresh();
  }

  destroy(): void {
    for (const off of this.offs) off();
    window.clearInterval(this.timer);
    this.cashBox.destroy();
    this.turns.destroy();
  }

  refresh(): void {
    const { state } = this.deps;
    this.cashBox.refresh();
    // These are for good, so during a bonus run they're the real casino's.
    const real = state.home ?? state;
    setText(this.lifetimeEl, formatMoney(real.stats.lifetimeMoney));
    const unique = real.shuffleArchive.uniqueCount;
    const goal = ownMilestones(unique);
    setText(this.uniqueEl, formatShort(unique));
    setText(this.uniqueNext, `/ ${milestoneShort(goal.next)}`);
    const width = `${(goal.pct * 100).toFixed(1)}%`;
    if (this.uniqueBar.style.width !== width) this.uniqueBar.style.width = width;
    const tip = `${formatFull(unique)} unique shuffles found, all time. Next milestone: ${formatFull(goal.next)}.`;
    if (this.uniqueStat.title !== tip) this.uniqueStat.title = tip;
    setText(this.chipsEl, formatShort(state.chipShop.chips));
    const pending = real.platinumPending;
    this.chipsStat.hidden = !FEATURES.chips;
    this.platStat.hidden = !real.platinumUnlocked;
    setText(this.platEl, formatShort(real.angel.angelsBanked));
    this.platPending.hidden = pending <= 0;
    if (pending > 0) setText(this.platPending, `+${formatShort(pending)}`);

    const onFloor = state.floorMode && state.floorOpenTableId === null;
    // A run under a House Rule shows the rule and how full its Hands book is.
    const rule = state.house.active;
    const book = collectionTotals(state.handCollection);
    hold(this.viewPill, rule ? RULES[rule].name.length + 5 : 12);
    setText(this.viewPill, !rule ? (onFloor ? 'CASINO FLOOR' : `TABLE ${state.activeTableId}`)
      : `${RULES[rule].name.toUpperCase()} ${state.handsComplete ? '✓' : `${Math.floor((book.discovered / book.total) * 100)}%`}`);
    this.viewPill.classList.toggle('is-on', onFloor && !rule);
    this.viewPill.classList.toggle('fx-pill--rule', !!rule);
    const ruleTip = rule ? `House Rule: ${RULES[rule].rule} ${state.runComplete ? 'Cash out to beat it.' : state.handsComplete ? `${openMoreTables(state)}, then cash out.` : `Find every hand${andTables(state)}, then cash out.`}` : '';
    if (this.viewPill.title !== ruleTip) this.viewPill.title = ruleTip;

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
      ? rushRuledOut(state) ? 'Not in this run.' : `Open ${LESSONS.popularity} tables and the Floor Manager will unlock this.`
      : 'Rush Hour: keep shuffling to fill the popularity meter. It stops 20 seconds after the last shuffle.';
    if (this.rushPill.title !== rushTip) this.rushPill.title = rushTip;

    const twice = doubleCashOn(state) ? Math.ceil(state.bonus.doubleMs / 1000) : 0;
    this.doublePill.hidden = !twice;
    if (twice) setText(this.doublePill, `DOUBLE CASH ${Math.floor(twice / 60)}:${String(twice % 60).padStart(2, '0')}`);

    const push = pushLamp(state);
    if (this.pushPill.hidden !== (push === null)) this.pushPill.hidden = push === null;
    this.pushPill.parentElement?.classList.toggle('has-push', push !== null);
    if (push !== null) {
      setText(this.pushPill, push);
      const pushTip = pushLampTip(state);
      if (this.pushPill.title !== pushTip) this.pushPill.title = pushTip;
    }

    const tr = activeTrial(state, now);
    this.trialPill.hidden = !tr;
    this.trialPill.parentElement?.classList.toggle('has-trial', !!tr);
    if (tr) {
      const secs = Math.max(0, Math.ceil((tr.endsAt - now) / 1000));
      const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      const left = TRIALS[tr.id].hand ? ` · ${HAND_TRIAL_SHUFFLES - tr.shuffles} LEFT` : '';
      setText(this.trialName, `${TRIALS[tr.id].name.toUpperCase()} ${roman(tr.tier + 1)}`);
      const goal = formatShort(trialGoal(tr.id, tr.tier));
      setText(this.trialScore, `${formatShort(tr.score)}/${goal}${left} · ${clock}`);
      // Room for the longest score and count: 1.25Qa/5.00B · 100 LEFT · 3:00.
      hold(this.trialScore, 6 + 1 + goal.length + (left ? 3 + String(HAND_TRIAL_SHUFFLES).length + 5 : 0) + 7);
    }

    this.blink.rush(rush);
    this.blink.trial(!!tr);
    this.blink.twice(!!twice);
    this.blink.speed(!this.speedPill.hidden);
    this.blink.streak(!this.streakPill.hidden);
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
