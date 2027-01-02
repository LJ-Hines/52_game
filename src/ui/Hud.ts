/**
 * Hud — the top bar: a show board on a red velvet curtain.
 *
 * Built once and updated in place on every `change`, so it never swaps
 * DOM nodes under the player's cursor:
 *   52 as two cards · lifetime / unique / chips† / platinum‡ · the big cash window with
 *   the last shuffle beside it (CashBox.ts) · lights (shuffles a minute, popularity, Today's Push or cash a minute) · ♪ ?
 *   under them all, a strip with everyone's goal, 52!, or what's going on (HudStrip.ts)
 * (The pinned achievement lives on the Game tab: PinnedTracker.ts.)
 * Marquee bulbs run round the edge (Marquee.ts). The look is in top-box.css.
 *   † hidden while FEATURES.chips is off
 *   ‡ hidden until the first full collection unlocks platinum
 */
import type { GameState } from '../game/state';
import { CashBox } from './CashBox';
import { cornersIcon } from './fullFloor';
import { formatMoney, formatShort, formatFull } from '../utils/format';
import { h, setText } from '../utils/dom';
import { autoIntervalMs, activeTrial, TRIALS, HAND_TRIAL_SHUFFLES, trialGoal, roman } from '../game/trials';
import { openHouse, openHouseMult, rushActive, rushDurationMs, rushGrowing, rushMeter, rushMult, rushUnlocked } from '../game/rushHour';
import { andTables, openMoreTables, popularityLock, rushRuledOut } from '../game/mysteries';
import { LESSONS } from '../game/floorManager';
import type { HandType } from '../core/types';
import { TALENT, overdueNow, ripplesOn } from '../game/talentFx';
import { HudStrip, type StripNote, type StripNotes } from './HudStrip';
import { hudIcon, type HudIcon } from './art/hudArt';
import { MinuteRate } from './MinuteRate';
import { boxTag } from './tagBox';
import { pushLamp, pushLampTip } from './TodaysPush';
import { HelpModal } from './HelpModal';
import { SoundModal } from './SoundModal';
import { ownMilestones, milestoneShort } from '../game/milestones';
import { FEATURES } from '../game/features';
import { collectionTotals } from '../game/handCollection';
import { doubleCashOn } from '../game/bonusRun';
import { RULES } from '../game/houseRules';

import { attachMarquee } from './Marquee';
import { nowAndThen } from './flicker';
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
  /** The next unique-shuffle milestone. */
  private readonly uniqueNext: HTMLElement;
  private uniqueStat!: HTMLElement;
  private readonly chipsEl: HTMLElement;
  private readonly platEl: HTMLElement;
  private readonly platPending: HTMLElement;
  /** Chips are parked (FEATURES.chips); platinum shows once every hand has been found. */
  private chipsStat!: HTMLElement;
  private platStat!: HTMLElement;
  private readonly cashBox: CashBox;
  /** Decks shuffled a minute. Its bolt is lit while Auto-Shuffle is on. */
  private readonly pace = light('bolt', 'SHUFFLES/MIN');
  private readonly paceRate = new MinuteRate();
  private readonly rush = light('fire', 'POPULARITY', true);
  private readonly push: Light;
  /** Until there's a Push to show: what shuffles pay a minute. */
  private readonly rate = light('rise', 'CASH/MIN');
  private readonly payRate = new MinuteRate();
  private ticks = 0;
  /** Which casino the rates are about, and how much it had made. */
  private rateFor = { bonus: false, made: 0 };
  private readonly strip: HudStrip;
  private readonly offs: (() => void)[] = [];
  private readonly timer: number;

  constructor(private readonly deps: Deps) {
    const { state } = deps;
    const stat = (label: string, icon: HudIcon, tone: string, valueEl: HTMLElement, extra?: HTMLElement): HTMLElement =>
      h('div', { class: `fx-hud__stat fx-hud__stat--${tone}` }, boxTag(label), hudIcon(icon), valueEl, extra ?? null);

    this.cashBox = new CashBox(state);
    this.lifetimeEl = h('b', {}, '$0');
    this.uniqueEl = h('b', {}, '0');
    this.uniqueNext = h('em', { class: 'ms-next' }, '');
    this.chipsEl = h('b', {}, '0');
    this.platEl = h('b', {}, '0');
    this.push = light('star', 'PUSH', false, () => deps.onOpenPush());
    this.platPending = h('em', { class: 'fx-hud__ready', hidden: true, title: 'Platinum ready to cash out in the Back Office' }, '');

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

    this.strip = new HudStrip({ state, notes: () => this.notes(), onOpen: deps.onOpenRoad });
    const two = h('i', {}, h('s', {}, '♥'), '2');
    this.el = h('header', { class: 'fx-hud' },
      h('div', { class: 'fx-hud__logo', role: 'img', aria: { label: '52 Factorial' } },
        h('i', {}, h('s', {}, '♠'), '5'), two, h('small', {}, 'FACTORIAL')),
      h('div', { class: 'fx-hud__stats' },
        stat('LIFETIME', 'coin', 'life', this.lifetimeEl),
        (this.uniqueStat = stat('UNIQUE', 'heart', 'unique', this.uniqueEl, this.uniqueNext)),
        (this.chipsStat = stat('CHIPS', 'coin', 'chips', this.chipsEl)),
        (this.platStat = stat('PLATINUM', 'crown', 'plat', this.platEl, this.platPending)),
      ),
      this.cashBox.el,
      h('div', { class: 'fx-hud__lights' }, this.pace.el, this.rush.el, this.push.el, this.rate.el),
      this.buttons,
      this.strip.el,
    );

    this.offs.push(attachMarquee(this.el));
    // The 2 hops out of its plate and back, every 7 seconds.
    this.offs.push(nowAndThen(two, [
      { translate: '0 0' }, { translate: '0 -3px', rotate: '5deg', offset: 0.4 }, { translate: '0 0' },
    ], 350, 7000));
    this.offs.push(state.events.on('change', () => this.refresh()));
    this.offs.push(state.events.on('shuffleBatch', (b) => { this.payRate.add(b.totalGained); this.paceRate.add(b.lineCount); }));
    this.timer = window.setInterval(() => {
      this.strip.tick();
      // Every few seconds is enough: any faster and it only flickers.
      if (this.ticks++ % 3 === 0) this.showRates();
      // (Its countdown is on the lights too.)
      if (rushActive(state, Date.now())) this.refresh();
    }, 1000);
    this.showRates();
    this.refresh();
  }

  destroy(): void {
    for (const off of this.offs) off();
    window.clearInterval(this.timer);
    this.cashBox.destroy();
    this.strip.destroy();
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
    const tip = `${formatFull(unique)} unique shuffles found, all time. Next milestone: ${formatFull(goal.next)}.`;
    if (this.uniqueStat.title !== tip) this.uniqueStat.title = tip;
    setText(this.chipsEl, formatShort(state.chipShop.chips));
    const pending = real.platinumPending;
    this.chipsStat.hidden = !FEATURES.chips;
    this.platStat.hidden = !real.platinumUnlocked;
    setText(this.platEl, formatShort(real.angel.angelsBanked));
    this.platPending.hidden = pending <= 0;
    if (pending > 0) setText(this.platPending, `+${formatShort(pending)}`);

    this.pace.el.classList.toggle('is-on', this.autoOn());

    const now = Date.now();
    const rush = rushActive(state, now);
    const locked = !rushUnlocked(state) && !rush;
    const open = !rush && openHouse(state);
    const meter = locked ? 0 : open ? 1 : rush ? (state.rush.until - now) / rushDurationMs(state) : rushMeter(state, now);
    // "??? AT 4 TABLES": what it is, then what it's waiting for.
    const lock = locked ? /^(\?+|POPULARITY) (.*)$/.exec(popularityLock(state, true)) : null;
    set(this.rush, rush || open || (!locked && rushGrowing(now)),
      lock ? lock[2]! : rush ? `${secsLeft(state.rush.until, now)}S` : open ? `×${openHouseMult(state).toFixed(2).replace(/\.?0+$/, '')}` : `${Math.floor(meter * 100)}%`,
      lock ? lock[1]! : rush ? 'RUSH HOUR' : open ? 'OPEN HOUSE' : 'POPULARITY',
      locked
        ? rushRuledOut(state) ? 'Not in this run.' : `Open ${LESSONS.popularity} tables and the Floor Manager will unlock this.`
        : open ? 'Open House: the crowd never goes home, so every table pays this much more all the time.'
        : 'Rush Hour: keep shuffling to fill the popularity meter. It stops 20 seconds after the last shuffle.');
    this.rush.el.classList.toggle('is-locked', locked);
    const p = `${Math.round(meter * 50) * 2}%`;
    if (this.rush.el.style.getPropertyValue('--p') !== p) this.rush.el.style.setProperty('--p', p);

    const push = pushLamp(state);
    this.push.el.hidden = push === null;
    this.rate.el.hidden = push !== null;
    if (push !== null) set(this.push, push.includes('×'), push.replace(/^PUSH /, '').replace(' SPEED', ' ·'), 'PUSH', pushLampTip(state));

    this.strip.refresh();
  }

  private autoOn(): boolean {
    const { shop } = this.deps.state;
    return shop.autoShuffleUnlocked && shop.autoShuffleEnabled;
  }

  private showRates(): void {
    const { state } = this.deps;
    // A cash-out or a Bonus Run is another casino: start counting again.
    const now = { bonus: !!state.bonusRun, made: state.stats.runMoney };
    if (now.bonus !== this.rateFor.bonus || now.made < this.rateFor.made) { this.payRate.reset(); this.paceRate.reset(); }
    this.rateFor = now;
    const rate = this.payRate.perMinute();
    set(this.rate, false, rate === null ? '...' : formatMoney(rate), 'CASH/MIN', 'What your shuffles pay a minute, going by about the last minute of play.');
    const pace = this.paceRate.perMinute();
    set(this.pace, this.autoOn(), pace === null ? '...' : formatShort(Math.round(pace)), 'SHUFFLES/MIN',
      `Decks shuffled a minute on all tables, going by about the last minute of play. Auto-Shuffle is ${this.autoOn() ? `on, every ${(autoIntervalMs(state) / 1000).toFixed(2)}s` : 'off'}.`);
  }

  /** What the strip has to say besides the goal. */
  private notes(): StripNotes {
    const { state } = this.deps;
    const now = Date.now();
    const turns: StripNote[] = [];
    // A run under a House Rule shows the rule and how full its Hands book is.
    const rule = state.house.active;
    if (rule) {
      const book = collectionTotals(state.handCollection);
      const pct = book.discovered / book.total;
      turns.push({
        tone: 'rule', name: RULES[rule].name.toUpperCase(), pct: state.handsComplete ? 1 : pct,
        text: state.handsComplete ? 'EVERY HAND FOUND' : `${Math.floor(pct * 100)}% OF HANDS FOUND`,
        tip: `House Rule: ${RULES[rule].rule} ${state.runComplete ? 'Cash out to beat it.' : state.handsComplete ? `${openMoreTables(state)}, then cash out.` : `Find every hand${andTables(state)}, then cash out.`}`,
      });
    }
    if (doubleCashOn(state)) {
      turns.push({ tone: 'gold', name: 'DOUBLE CASH', text: 'THE CASINO PAYS ×2', end: clock(state.bonus.doubleMs), pct: 1, tip: 'Won in a Bonus Run. It counts down while you play.' });
    }
    // Talents on a clock: the hand that's overdue, and the jackpot's ripples.
    if (ripplesOn(state, now)) {
      turns.push({ tone: 'gold', name: 'RIPPLES', text: `EVERY TABLE PAYS ×${TALENT.rippleMult}`, end: clock(state.ripplesUntil - now), pct: (state.ripplesUntil - now) / TALENT.rippleMs });
    }
    const due = overdueNow(state, now);
    if (due) {
      turns.push({
        tone: 'gold', name: 'OVERDUE', text: `${HAND_PLURAL[due.hand]!} ×${TALENT.overdueMult}`, end: `${secsLeft(due.until, now)}S`,
        pct: (due.until - now) / TALENT.overdueMs, tip: 'Your Overdue talent: a different hand every minute.',
      });
    }
    const c = state.consumables;
    if (c.speedRunUntil > now) turns.push({ tone: 'gold', name: 'SPEED RUN', text: '', end: `${secsLeft(c.speedRunUntil, now)}S`, pct: 1 });
    if (c.hotStreakUntil > now) turns.push({ tone: 'gold', name: 'HOT STREAK', text: '', end: `${secsLeft(c.hotStreakUntil, now)}S`, pct: 1 });
    return { stay: this.urgent(now), turns };
  }

  private urgent(now: number): StripNote | null {
    const { state } = this.deps;
    if (state.lastSaveError && state.lastSaveAttemptAt > state.lastSaveAt) {
      return { tone: 'error', name: 'SAVE FAILED', text: String(state.lastSaveError), pct: 1 };
    }
    const tr = activeTrial(state, now);
    if (tr) {
      const goal = trialGoal(tr.id, tr.tier);
      const left = TRIALS[tr.id].hand ? ` · ${HAND_TRIAL_SHUFFLES - tr.shuffles} LEFT` : '';
      return {
        tone: 'trial', name: `${TRIALS[tr.id].name.toUpperCase()} ${roman(tr.tier + 1)}`,
        text: `${formatShort(tr.score)}/${formatShort(goal)}${left}`, end: clock(tr.endsAt - now), pct: tr.score / goal,
      };
    }
    if (rushActive(state, now)) {
      return {
        tone: 'rush', name: 'RUSH HOUR', text: `EVERY TABLE PAYS ×${rushMult(state, now)}`,
        end: `${secsLeft(state.rush.until, now)}S`, pct: (state.rush.until - now) / rushDurationMs(state),
      };
    }
    return null;
  }
}

const HAND_PLURAL: Partial<Record<HandType, string>> = {
  'One Pair': 'PAIRS', 'Two Pair': 'TWO PAIRS', 'Three of a Kind': 'THREES', 'Straight': 'STRAIGHTS',
  'Flush': 'FLUSHES', 'Full House': 'FULL HOUSES', 'Four of a Kind': 'FOURS',
};
const secsLeft = (until: number, now: number): number => Math.max(0, Math.ceil((until - now) / 1000));
/** 3:05 */
const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** One light: its name on the box's tag, a picture, the value. */
interface Light { el: HTMLElement; name: HTMLElement; value: HTMLElement }
function light(icon: HudIcon, label: string, bar = false, onClick?: () => void): Light {
  const name = boxTag(label);
  const value = h('b', {}, '');
  const cls = `fx-light fx-light--${icon}`;
  const kids = [name, bar ? h('u', { aria: { hidden: 'true' } }) : null, value];
  const el = onClick ? h('button', { class: cls, type: 'button', onClick }, ...kids) : h('div', { class: cls }, ...kids);
  el.prepend(hudIcon(icon));
  return { el, name, value };
}
function set(l: Light, on: boolean, value: string, label = l.name.textContent!, tip = `${label}: ${value}`): void {
  setText(l.value, value);
  setText(l.name, label);
  l.el.classList.toggle('is-on', on);
  if (l.el.title !== tip) l.el.title = tip;
}
