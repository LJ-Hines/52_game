/**
 * Bonus Runs on screen (game/bonusRun.ts, game/bonusSession.ts):
 *
 *   bonusShelf        the top of the Bonus Runs tab, with PLAY (panels/BonusPanel.ts)
 *   bonusMystery      the "???" on the Challenges tab until they open
 *   openBonusPicker   the window where you pick a boost, a handicap, a goal
 *                     and a reward, three cards each, then START
 *   attachBonusRuns   the bar under the tabs while one is played, its details
 *                     window (with GIVE UP), and the window that ends it
 */
import {
  BOOSTS, GOALS, HANDICAPS, REWARDS, SIZE_NAME, goalProgress, goalTarget, goalText, goalTime, hotStartLeft,
  offeredBoosts, offeredGoals, offeredHandicaps, offeredRewards, progressText,
  type BonusPicks, type BonusRun, type GoalId,
} from '../game/bonusRun';
import { bonusBlocked, bonusPower, currentOffer, goHome, homeNews, quitBonusRun, startBonusRun, type HomeComing } from '../game/bonusSession';
import { cueNow } from '../game/gameAudio';
import { RARITIES, charmColor, charmName, charmText } from '../game/luckyCharms';
import { MYSTERY_ICON, MYSTERY_NAME, bonusRunsHint, openMoreTables } from '../game/mysteries';
import { collectionTotals } from '../game/handCollection';
import type { GameState } from '../game/state';
import { formatMoney } from '../utils/format';
import { h } from '../utils/dom';
import { onStepAside } from './helpFirst';
import { shelf } from './paneKit';
import { boxTag, tagBox, tagBoxClass, type TagTone } from './tagBox';

export const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};
/** "Earn $5M in 15 minutes", "Find every poker hand. No time limit" */
const goalLine = (r: Pick<BonusRun, 'goal' | 'target'>): string =>
  `${goalText(r)}${GOALS[r.goal].minutes ? ` ${goalTime(r.goal)}` : '. No time limit'}`;
const setText = (el: HTMLElement, text: string): void => { if (el.textContent !== text) el.textContent = text; };
/** Any window or walkthrough that has the player's attention. */
const OPEN = '.fx-modal, .modal-backdrop, .tut-overlay, .fx-case, .rf-cel';

// ── Windows ──────────────────────────────────────────────────────────────

interface Win { el: HTMLElement; close: () => void }
function openWindow(o: { cls?: string; icon: string; title: string; body: (Node | null)[]; foot: HTMLElement[]; onClose?: () => void }): Win {
  const previous = document.activeElement as HTMLElement | null;
  const titleId = 'fx-bonus-title';
  const el = h('div', { class: `fx-modal fx-bonus ${o.cls ?? ''}` },
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, o.icon),
        h('h2', { id: titleId }, o.title)),
      h('div', { class: 'fx-bonus__body' }, ...o.body.filter((x) => x !== null)),
      h('div', { class: 'fx-hire__foot' }, ...o.foot)));
  const close = (): void => {
    if (!el.isConnected) return;
    window.removeEventListener('keydown', onKey);
    el.remove();
    previous?.focus?.();
    o.onClose?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  document.body.appendChild(el);
  return { el, close };
}
const yes = (text: string, onClick: () => void): HTMLButtonElement =>
  h('button', { class: 'fx-hire__yes', type: 'button', onClick }, text) as HTMLButtonElement;
const no = (text: string, onClick: () => void): HTMLButtonElement =>
  h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick }, text) as HTMLButtonElement;

// ── Picking ──────────────────────────────────────────────────────────────

type Part = keyof BonusPicks;
const PARTS: readonly Part[] = ['boost', 'handicap', 'goal', 'reward'];
const PART: Record<Part, { ask: string; label: string; tone: TagTone; say: string }> = {
  boost: { ask: 'PICK A BOOST', label: 'BOOST', tone: 'green', say: 'Something good, for this run only.' },
  handicap: { ask: 'PICK A HANDICAP', label: 'HANDICAP', tone: 'red', say: 'And something bad. The goals are sized to fit it.' },
  goal: { ask: 'PICK A GOAL', label: 'GOAL', tone: 'gold', say: 'Reach it to win the run. Longer goals pay better rewards.' },
  reward: { ask: 'PICK A REWARD', label: 'REWARD', tone: 'plum', say: 'Your own casino gets this if you win.' },
};

let picking: Win | null = null;
export function openBonusPicker(state: GameState): void {
  if (picking || bonusBlocked(state)) return;
  const offer = currentOffer(state);
  const power = bonusPower(state);
  const picks: Partial<BonusPicks> = {};
  let step = 0;
  const target = (goal: GoalId): number => goalTarget(goal, picks.handicap!, power);

  /** What a card says: [name, icon, text, small print]. */
  const words = (part: Part, id: string): [string, string, string, string] => {
    if (part === 'boost') { const d = BOOSTS[id as BonusPicks['boost']]; return [d.name, d.icon, d.text, '']; }
    if (part === 'handicap') { const d = HANDICAPS[id as BonusPicks['handicap']]; return [d.name, d.icon, d.text, '']; }
    if (part === 'goal') {
      const g = id as GoalId;
      return [GOALS[g].name, GOALS[g].icon, GOALS[g].text(target(g)), `${goalTime(g)} · ${SIZE_NAME[GOALS[g].size]}`];
    }
    const d = REWARDS[id as BonusPicks['reward']];
    return [d.name, d.icon, d.text(GOALS[picks.goal!].size), ''];
  };
  const cards = (part: Part): readonly string[] =>
    part === 'boost' ? offeredBoosts(offer)
      : part === 'handicap' ? offeredHandicaps(offer, picks.boost!)
        : part === 'goal' ? offeredGoals(offer, picks.handicap!, picks.boost!)
          : offeredRewards(offer, picks.goal!, state.bonus);

  const card = (part: Part, id: string): HTMLElement => {
    const [name, icon, text, small] = words(part, id);
    return h('button', {
      class: `${tagBoxClass(PART[part].tone)} fx-bonus__card`, type: 'button', dataset: { pick: id },
      onClick: () => { (picks as Record<Part, string>)[part] = id; step++; paint(); },
    },
      boxTag(name),
      h('span', { class: 'fx-bonus__icon', aria: { hidden: 'true' } }, icon),
      h('span', { class: 'fx-bonus__text' }, text),
      small ? h('small', {}, small) : null);
  };

  const body = h('div', { class: 'fx-bonus__step' });
  const back = no('NOT NOW', () => { if (step === 0) win.close(); else { step--; paint(); } });
  const start = yes('START THE RUN', () => {
    const p = picks as BonusPicks;
    const goal = target(p.goal);
    win.close();
    startBonusRun(state, p, goal);
  });
  const win = picking = openWindow({
    cls: 'fx-bonus--pick', icon: '♜', title: 'BONUS RUN', body: [body], foot: [back, start],
    onClose: () => { picking = null; },
  });
  const title = win.el.querySelector<HTMLElement>('h2')!;

  function paint(): void {
    const part = PARTS[step];
    // What's been picked so far; the last step lists all four.
    const chosen = PARTS.slice(0, step).map((p) => {
      const [name, icon, text, small] = words(p, picks[p]!);
      return part
        ? h('span', { class: `fx-bonus__chip is-${PART[p].tone}`, title: text }, `${icon} ${name}`)
        : tagBox(PART[p].label, PART[p].tone, h('b', {}, `${icon} ${name}`), h('span', {}, small ? goalLine({ goal: picks.goal!, target: target(picks.goal!) }) : text));
    });
    title.textContent = part ? `BONUS RUN · ${step + 1} OF ${PARTS.length}` : 'READY?';
    body.replaceChildren(...(part ? [
      h('h3', { class: 'fx-bonus__ask' }, PART[part].ask),
      h('p', { class: 'fx-bonus__say' }, PART[part].say),
      h('div', { class: 'fx-bonus__cards' }, ...cards(part).map((id) => card(part, id))),
      ...(chosen.length ? [h('div', { class: 'fx-bonus__chosen' }, ...chosen)] : []),
    ] : [
      h('div', { class: 'fx-bonus__sum' }, ...chosen),
      h('p', { class: 'fx-bonus__say' }, 'You start with one table and no cash, as after a cash-out. Your own casino keeps dealing by itself until you are back. Lose or give up and it costs you nothing.'),
    ]));
    if (!part && picks.boost === 'four_tables') body.querySelector('.fx-bonus__say')!.textContent = body.querySelector('.fx-bonus__say')!.textContent!.replace('one table', '4 tables');
    back.textContent = step === 0 ? 'NOT NOW' : 'BACK';
    start.hidden = !!part;
    requestAnimationFrame(() => (part ? body.querySelector<HTMLElement>('button') : start)?.focus({ preventScroll: true }));
  }
  paint();
}

// ── Their tab (panels/BonusPanel.ts) ─────────────────────────────────────

/** On the Challenges tab until they open: something is coming, and how to get it. */
export function bonusMystery(state: GameState): HTMLElement {
  return shelf({
    slug: 'bonus', title: MYSTERY_NAME, layout: 'free',
    body: h('div', { class: 'fx-lucky__locked' },
      h('span', { class: 'fx-lucky__what', aria: { hidden: 'true' } }, MYSTERY_ICON),
      h('div', {}, h('b', {}, MYSTERY_NAME), h('span', {}, `🔒 ${bonusRunsHint(state)}`))),
  });
}

/** PLAY, or the terms of the run under way. */
export function bonusShelf(state: GameState): HTMLElement {
  const b = state.bonus, r = state.bonusRun;
  const why = bonusBlocked(state);
  const button = (big: string, small: string, onClick: () => void): HTMLElement =>
    h('button', { class: 'fx-prod__buy', type: 'button', onClick }, h('b', {}, big), h('span', {}, small));
  const best = r ? b.records.goals[r.goal]?.best : null;
  return shelf({
    slug: 'bonus', title: r ? 'Your Bonus Run' : 'Play', layout: 'free',
    blurb: r ? 'Your own casino keeps dealing while you\'re here.'
      : 'A separate casino, played your way. Pick a boost, a handicap, a goal and a reward. Your own casino keeps dealing while you\'re gone.',
    body: h('div', { class: `fx-bonus__shelf${r ? ' is-live' : ''}` },
      ...(r ? runTerms(r, best ? `Your fastest: ${clock(best.ms)}` : undefined)
        : PARTS.map((p) => tagBox(PART[p].label, PART[p].tone, h('b', {}, 'Pick 1 of 3'), h('span', {}, PART[p].say)))),
      h('div', { class: 'fx-bonus__go' },
        r ? button('DETAILS', 'OR GIVE UP', () => openDetails(state))
          : why ? h('div', { class: 'fx-prod__lock' }, why)
            : button('PLAY', 'SEE THE CARDS', () => openBonusPicker(state)),
        !r && b.doubleMs > 0 ? h('p', {}, '×2 Double Cash is running.') : null)),
  });
}
export const bonusKey = (s: GameState): unknown => [s.bonus.pay, s.bonus.doubleMs > 0, bonusBlocked(s), s.bonusRun && [s.bonusRun.goal, s.bonusRun.target]];

/** Goal, reward, boost and handicap, a box each. */
function runTerms(r: BonusRun, goalNote?: string, goalHead?: string): HTMLElement[] {
  const g = GOALS[r.goal], w = REWARDS[r.reward], b = BOOSTS[r.boost], x = HANDICAPS[r.handicap];
  return [
    tagBox('GOAL', 'gold', h('b', {}, `${g.icon} ${goalHead ?? g.name}`), h('span', {}, goalLine(r)), goalNote ? h('span', {}, goalNote) : null),
    tagBox('REWARD', 'plum', h('b', {}, `${w.icon} ${w.name}`), h('span', {}, w.text(r.size))),
    tagBox('BOOST', 'green', h('b', {}, `${b.icon} ${b.name}`), h('span', {}, b.text)),
    tagBox('HANDICAP', 'red', h('b', {}, `${x.icon} ${x.name}`), h('span', {}, x.text)),
  ];
}

// ── Playing ──────────────────────────────────────────────────────────────

/** Real casino, while away from it. */
function newsText(state: GameState): string {
  const n = homeNews(state);
  return `+${formatMoney(n.earned)}`;
}

function newsBox(real: GameState, n: { earned: number; shuffles: number; tiers: number; hands: number }): HTMLElement {
  const book = collectionTotals(real.handCollection);
  return tagBox('YOUR OWN CASINO', 'mint',
    h('b', {}, `+${formatMoney(n.earned)}`),
    h('span', {}, `${n.shuffles.toLocaleString('en-US')} shuffles${n.tiers ? ` · ${n.tiers} achievement tier${n.tiers === 1 ? '' : 's'}` : ''} while you were here`),
    h('span', {}, `${n.hands.toLocaleString('en-US')} new hands · Hands book ${(Math.floor((book.discovered / book.total) * 1000) / 10).toFixed(1)}% full${real.runComplete ? ' · ready to cash out' : real.handsComplete ? ` · ${openMoreTables(real).toLowerCase()} to cash out` : ''}`));
}

function openDetails(state: GameState): void {
  const r = state.bonusRun;
  if (!r || r.done || document.querySelector('.fx-bonus')) return;
  const best = state.bonus.records.goals[r.goal]?.best;
  const quit = no('GIVE UP', () => {
    if (quit.dataset.sure) { win.close(); quitBonusRun(state); return; }
    quit.dataset.sure = '1';
    quit.textContent = 'SURE? GIVE UP';
  });
  const win = openWindow({
    icon: '♜', title: 'YOUR BONUS RUN',
    body: [h('div', { class: 'fx-bonus__sum' },
      ...runTerms(r, best ? `Your fastest: ${clock(best.ms)}` : undefined, progressText(state)),
      newsBox(state.home ?? state, homeNews(state)))],
    foot: [quit, yes('KEEP PLAYING', () => win.close())],
  });
}

function openResult(state: GameState, run: BonusRun, got: HomeComing): void {
  const w = REWARDS[run.reward];
  const c = got.charm;
  const prize = c
    ? [h('b', { style: { color: charmColor(c.target) } }, `${RARITIES[c.rarity].label} ${charmName(c)}`), h('span', {}, `${charmText(c)}. Put it on a table in the MANAGE tab.`)]
    : [h('b', {}, `${w.icon} ${w.name}`), h('span', {}, got.cash ? `+${formatMoney(got.cash)}: ${w.text(run.size)}` : w.text(run.size))];
  const win = openWindow({
    cls: got.won ? 'is-won' : '', icon: got.won ? '★' : '♜',
    title: got.won ? 'BONUS RUN WON!' : run.done === 'quit' ? 'BONUS RUN ENDED' : 'OUT OF TIME',
    body: [
      h('p', { class: 'fx-bonus__say' }, got.won
        ? `${goalText(run)}: done in ${clock(run.playedMs)}. Welcome back to your own casino.`
        : 'No reward this time, but nothing is lost. Welcome back to your own casino.'),
      got.best ? h('p', { class: 'fx-bonus__best' }, got.best.beat === null ? '★ First time! Your time to beat.' : `★ New fastest time! It was ${clock(got.best.beat)}.`) : null,
      h('div', { class: 'fx-bonus__sum' }, got.won ? tagBox('YOUR REWARD', 'gold', ...prize) : null, newsBox(state, got)),
    ],
    foot: [yes(got.won ? 'COLLECT' : 'CARRY ON', () => win.close())],
  });
  cueNow(got.won ? 'challengeWin' : 'challengeFail');
  requestAnimationFrame(() => win.el.querySelector<HTMLElement>('.fx-hire__yes')?.focus());
}

/** The bar for the run. `onSwap`: the casino on screen is another one now. */
export function attachBonusRuns(state: GameState, onSwap: () => void): HTMLElement {
  const text = h('b', {}, '');
  const fill = h('i', {});
  const have = h('span', { class: 'fx-bbar__have' }, '');
  const time = h('span', { class: 'fx-bbar__time' }, '');
  const terms = h('span', { class: 'fx-bbar__terms' }, '');
  const own = h('span', { class: 'fx-bbar__own' }, '');
  const bar = h('button', {
    class: 'fx-bbar fx-tagbox fx-tagbox--gold', type: 'button', hidden: true,
    title: 'Your bonus run: see its terms, or give up', onClick: () => openDetails(state),
  },
    boxTag('BONUS RUN'),
    h('span', { class: 'fx-bbar__goal' }, text, h('span', { class: 'fx-bbar__meter' }, fill, have)),
    time, terms, own, h('span', { class: 'fx-bbar__more', aria: { hidden: 'true' } }, 'DETAILS ›'));

  const paint = (): void => {
    const r = state.bonusRun;
    if (bar.hidden !== !r) bar.hidden = !r;
    if (!r) return;
    setText(text, `${GOALS[r.goal].icon} ${goalText(r)}`);
    setText(have, progressText(state));
    const width = `${Math.min(100, (goalProgress(state) / r.target) * 100).toFixed(1)}%`;
    if (fill.style.width !== width) fill.style.width = width;
    const left = r.limitMs === null ? null : r.limitMs - r.playedMs;
    setText(time, left === null ? clock(r.playedMs) : clock(left));
    time.title = left === null ? 'No time limit' : 'Time left';
    time.classList.toggle('is-low', left !== null && left < 60_000);
    const hot = hotStartLeft(state);
    setText(terms, `${BOOSTS[r.boost].icon} ${BOOSTS[r.boost].name}${hot > 0 ? ` ${clock(hot)}` : ''} · ${HANDICAPS[r.handicap].icon} ${HANDICAPS[r.handicap].name}`);
    setText(own, `YOUR CASINO ${newsText(state)}`);
  };

  /** Once nothing else is open, so no window is left asking about a casino that's gone. */
  const settle = (): void => {
    const r = state.bonusRun;
    if (!r?.done || document.querySelector(OPEN)) return;
    const got = goHome(state);
    if (got) openResult(state, r, got);
  };
  state.events.on('change', paint);
  state.events.on('bonusRun', ({ phase }) => {
    if (phase === 'start' || phase === 'home') onSwap();
    if (phase === 'start') cueNow('challengeStart');
    paint();
  });
  window.setInterval(() => { if (!document.hidden) settle(); }, 300);
  // Help is opening: put the cards down.
  onStepAside(() => picking?.close());
  paint();
  return bar;
}
