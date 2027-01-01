/**
 * Today's Push for 52! on screen (game/dailyPush.ts):
 *
 *   pushShelf         its page on the Challenges tab: the three missions, what
 *                     they pay, and what all players have added together
 *   attachTodaysPush  the window that greets the player with a new day's
 *                     missions, and the one that pays for finishing them
 *
 * 52! itself never visibly gets closer, so what's shown is what moved since
 * the player was last here, and how near everyone is to the next ten times more.
 */
import {
  PUSH, PUSH_MISSIONS, attachPush, notePool, pushBoosted, pushCount, pushForGood, pushGoal, pushMissionDone, pushPool, type PushMission,
} from '../game/dailyPush';
import { dateKeyFor, missionEndsAt } from '../game/dailyHands';
import { nextSquareAt } from '../game/factorial';
import { cueNow } from '../game/gameAudio';
import { introSeen } from '../game/intros';
import { milestoneName } from '../game/milestones';
import { sharedTotal } from '../game/onlineLeaderboard';
import { activeTrial } from '../game/trials';
import type { GameState } from '../game/state';
import { formatShort } from '../utils/format';
import { h } from '../utils/dom';
import { helpFirst } from './helpFirst';
import { shelf } from './paneKit';
import { tagBox } from './tagBox';

const full = (n: number): string => Math.floor(n).toLocaleString('en-US');
/** "18h", or "42m" in the last hour. */
export function hoursLeft(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  return min > 60 ? `${Math.ceil(min / 60)}h` : `${min}m`;
}
const forGoodText = (s: GameState): string => `+${Math.round((pushForGood(s) - 1) * 100)}%`;

// ── The boxes ────────────────────────────────────────────────────────────

const progress = (m: PushMission): string => (pushMissionDone(m) ? 'DONE'
  : m.id === 'chain' ? `×${Math.max(1, m.have).toFixed(2)}` : `${full(m.have)}/${full(pushGoal(m))}`);
/** (A chain starts at ×1, so that's its zero.) */
const share = (m: PushMission): number => (m.id === 'chain' ? Math.max(0, m.have - 1) / (pushGoal(m) - 1) : m.have / pushGoal(m));

function missionsBox(s: GameState): HTMLElement {
  const box = tagBox('TODAY\'S MISSIONS', 'gold', ...s.push.missions.map((m) => {
    const def = PUSH_MISSIONS[m.id];
    return h('div', { class: `fx-push__row${pushMissionDone(m) ? ' is-done' : ''}`, dataset: { mission: m.id } },
      h('i', { aria: { hidden: 'true' } }, pushMissionDone(m) ? '✓' : def.icon),
      h('span', { class: 'fx-push__what' }, h('b', {}, def.label), h('small', {}, def.how)),
      h('span', { class: 'fx-push__have' }, progress(m)),
      h('span', { class: 'fx-push__bar' }, h('span', { style: { width: `${Math.floor(share(m) * 100)}%` } })));
  }));
  box.classList.add('fx-push__missions');
  return box;
}

function speedBox(s: GameState): HTMLElement {
  const on = pushBoosted(s);
  return tagBox(`${PUSH.boost}× SPEED`, 'green',
    h('b', { dataset: { pushSpeed: '1' } }, on ? `${hoursLeft(s.push.until - Date.now())} left` : '24 hours'),
    h('span', {}, on ? 'Also while you\'re away' : 'For all three, also while you\'re away'));
}

function forGoodBox(s: GameState): HTMLElement {
  return tagBox('FOR GOOD', 'mint',
    h('b', {}, s.push.days ? forGoodText(s) : '+1% speed'),
    h('span', {}, s.push.days ? `${full(s.push.days)} day${s.push.days === 1 ? '' : 's'} finished, +1% speed each` : 'For each day you finish'));
}

/** "TODAY", "SINCE YESTERDAY", "SINCE 28 DEC" */
function sinceText(at: number, now = Date.now()): string {
  const d = new Date(at);
  if (dateKeyFor(d) === dateKeyFor(new Date(now))) return 'TODAY';
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (dateKeyFor(d) === dateKeyFor(y)) return 'SINCE YESTERDAY';
  return `SINCE ${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' }).toUpperCase()}`;
}

function togetherBox(s: GameState): HTMLElement {
  const pool = pushPool(s);
  const total = s.push.last?.total ?? 0;
  const body = (): (HTMLElement | null)[] => {
    if (!pool) return [h('span', {}, 'Go online to see what all players have found together.')];
    const part = pool.ours > 0 ? (pool.mine / pool.ours) * 100 : 0;
    const next = nextSquareAt(total);
    return [
      h('b', {}, `+${full(pool.ours)} decks`),
      h('span', {}, pool.mine <= 0 ? 'found by all players together'
        : `all players together. You found ${formatShort(pool.mine)}, ${part >= 99.5 ? 'nearly all' : part < 1 ? 'under 1%' : `${Math.round(part)}%`} of them`),
      h('span', { class: 'fx-push__bar' }, h('span', { style: { width: `${Math.min(100, (total / next) * 100)}%` } })),
      h('span', {}, `${formatShort(total)} of ${milestoneName(next)}, our next step to 52!`),
    ];
  };
  const box = tagBox(pool ? `EVERYONE, ${sinceText(pool.since)}` : 'EVERYONE', 'plum', ...body());
  box.classList.add('fx-push__together');
  return box;
}

// ── Challenges tab ───────────────────────────────────────────────────────

export function pushShelf(state: GameState): HTMLElement {
  return shelf({
    slug: 'push', title: 'Today\'s Push for 52!', layout: 'free',
    blurb: 'Three missions a day to help find every deck order. New ones at midnight. Miss a day and you lose nothing.',
    badge: state.push.done ? 'DONE TODAY' : `${pushCount(state)}/${state.push.missions.length} DONE`,
    body: h('div', { class: 'fx-push__shelf' }, missionsBox(state), speedBox(state), forGoodBox(state), togetherBox(state)),
  });
}
/** The shelf is drawn again when this changes: progress, and each minute or so. */
export const pushKey = (s: GameState): unknown => {
  const p = s.push;
  return [p.open, p.day, p.days, p.done, p.missions.map((m) => [m.id, progress(m)]), pushBoosted(s) && hoursLeft(p.until - Date.now()),
    p.last && Math.floor(p.last.at / 60_000)];
};

// ── Windows ──────────────────────────────────────────────────────────────

/** Any window or walkthrough that has the player's attention. */
const OPEN = '.fx-modal, .modal-backdrop, .tut-overlay, .fx-case, .rf-cel, .ms-party, .ms-pool';
/** Presses meant for SHUFFLE don't count as an answer. */
const DEAF_MS = 800;

function openWindow(title: string, button: string, body: (Node | null)[], cls = ''): void {
  const previous = document.activeElement as HTMLElement | null;
  const openedAt = performance.now();
  const close = (): void => {
    if (!el.isConnected || performance.now() - openedAt < DEAF_MS) return;
    window.removeEventListener('keydown', onKey, true);
    el.remove();
    previous?.focus?.();
  };
  const ok = h('button', { class: 'fx-hire__yes', type: 'button', onClick: close }, button);
  const el = h('div', { class: `fx-modal fx-push ${cls}`, onClick: (e: Event) => { if (e.target === el) close(); } },
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-push-title' } },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '★'),
        h('h2', { id: 'fx-push-title' }, title)),
      h('div', { class: 'fx-push__body' }, ...body.filter((x) => x !== null)),
      h('div', { class: 'fx-hire__foot' }, ok)));
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(el);
  window.setTimeout(() => { if (el.isConnected) ok.focus(); }, DEAF_MS);
}

const greet = (s: GameState): void => openWindow('TODAY\'S PUSH FOR 52!', 'LET\'S GO',
  [togetherBox(s), missionsBox(s), speedBox(s), forGoodBox(s)]);

function celebrate(s: GameState): void {
  openWindow('TODAY\'S PUSH DONE!', 'NICE!', [
    h('p', { class: 'fx-push__say' }, 'Your whole casino is racing now. Come back tomorrow to keep it going.'),
    speedBox(s), forGoodBox(s), togetherBox(s),
  ], 'is-won');
  cueNow('party');
}

const CHECK_MS = 1_000;
/** How long the greeting waits for the shared total. */
const TOTAL_WAIT_MS = 6_000;

export function attachTodaysPush(state: GameState): void {
  attachPush(state);
  const openedAt = performance.now();
  let won = false;
  let heard = false;
  /** Just opened, or back after a while: that's when a new day is greeted. */
  let fresh = true;
  let hiddenAt = 0;
  state.events.on('push', ({ phase }) => { if (phase === 'done') won = true; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Date.now() - hiddenAt > 60_000) fresh = true;
  });
  window.setInterval(() => {
    if (document.hidden) return;
    const real = state.home ?? state;
    const total = sharedTotal(state);
    if (total !== null) { notePool(real, total); heard = true; }
    if (state.bonusRun || !state.push.open) return;
    if (document.querySelector(OPEN) || helpFirst() || activeTrial(state)) return;
    if (won) { won = false; celebrate(state); return; }
    if (state.push.seen || !introSeen(state, 'daily_push')) { fresh = false; return; }
    if (fresh && !heard && performance.now() - openedAt < TOTAL_WAIT_MS) return;
    state.push.seen = true;
    // Midnight came while they were playing: that's no time for a window.
    if (fresh) greet(state); else state.events.emit('push', { phase: 'new' });
    fresh = false;
    state.markChanged();
  }, CHECK_MS);
}

/** The top bar's lamp: "PUSH 1/3", and how long the double speed has left. */
export function pushLamp(s: GameState): string | null {
  const p = s.push;
  if (!p.open || s.bonusRun) return null;
  const fast = pushBoosted(s);
  if (p.done && fast) return `${PUSH.boost}× SPEED ${hoursLeft(p.until - Date.now()).toUpperCase()}`;
  return `PUSH ${pushCount(s)}/${p.missions.length}${fast ? ` · ${PUSH.boost}×` : ''}`;
}
export const pushLampTip = (s: GameState): string =>
  `Today's Push for 52!: ${s.push.done ? 'done. New missions' : 'three missions, and new ones'} in ${hoursLeft(missionEndsAt('daily') - Date.now())}. Click to see it.`;
