/**
 * MilestoneParty — unique-shuffle milestones (game/milestones.ts).
 *
 *   own    a smaller Royal Flush party: the number dealt out on cards with a
 *          burst of confetti. The game carries on underneath.
 *   pool   a little pop-up when everyone's shuffles together pass a big one,
 *          with a shout-out to the three players who found the most.
 *
 * The weekly recap (ui/WeeklyRecap.ts) and matched shuffles
 * (ui/ShuffleMatch.ts) take their turn here too. All of them wait while the
 * tab is hidden, another pop-up is open or a walkthrough is due (helpFirst.ts). If several milestones were passed
 * at once (time away), only the highest is shown.
 */
import type { GameState } from '../game/state';
import {
  ownMilestones, poolMilestones, milestoneShort, milestoneName, POOL_MIN_OWN,
} from '../game/milestones';
import {
  cachedBoard, cachedWeekly, fetchBoard, fetchStarts, fetchWeekly, myPublicId, sortedFor, type OnlinePlayer,
} from '../game/onlineLeaderboard';
import { matchLastAt, popupOn, setMatchLastAt, weeklySeen } from '../game/popups';
import { matchMayShow, takeMatch } from '../game/shuffleMatch';
import { h } from '../utils/dom';
import { cueNow } from '../game/gameAudio';
import { autoCloseOrWait, showPutBack } from './autoClose';
import { helpFirst } from './helpFirst';
import { startConfetti } from './RoyalFlushCelebration';
import { tagBox } from './tagBox';
import { rankRow } from './podium';
import { showShuffleMatch } from './ShuffleMatch';
import { showWeeklyRecap } from './WeeklyRecap';

const CHECK_MS = 1_000;
/** How often the shared pool is looked up while playing. */
const POOL_EVERY_MS = 10 * 60_000;
/** How often other players' six-card starts are fetched, to match against. */
const STARTS_EVERY_MS = 60 * 60_000;
const OWN_SHOW_MS = 6_500;
const POOL_SHOW_MS = 25_000;
/** Anything that already has the player's attention. */
const BUSY = '.fx-modal, .modal-backdrop, .rf-cel, .tut-overlay, .title-screen, .ms-party, .ms-pool';

const SUITS = ['♠', '♥', '♣', '♦'] as const;

export function attachMilestones(state: GameState): void {
  const openedAt = Date.now();
  let askedAt = openedAt - POOL_EVERY_MS + 1_000; // first look 1 s in
  let askedWeekAt = openedAt - POOL_EVERY_MS + 5_000;
  let askedStartsAt = openedAt - STARTS_EVERY_MS + 8_000;
  window.setInterval(() => {
    // (Not in a bonus casino, which starts from nothing.)
    if (document.hidden || state.bonusRun) return;
    const now = Date.now();
    const joined = state.shuffleArchive.uniqueCount >= POOL_MIN_OWN;
    // Everyone reads the board, new players too: the top bar shows the shared goal.
    if (now - askedAt >= POOL_EVERY_MS) {
      askedAt = now;
      fetchBoard().catch(() => { /* offline: ask again later */ });
    }
    // Weekly scores are read once, then again when the week turns over.
    if (joined && popupOn('weekly') && !cachedWeekly() && now - askedWeekAt >= POOL_EVERY_MS) {
      askedWeekAt = now;
      fetchWeekly().catch(() => { /* offline: ask again later */ });
    }
    if (joined && popupOn('match') && now - askedStartsAt >= STARTS_EVERY_MS) {
      askedStartsAt = now;
      fetchStarts(state).catch(() => { /* offline: ask again later */ });
    }
    if (document.querySelector(BUSY) || helpFirst()) return;

    if (showPutBack()) return;

    const seen = state.milestonesSeen;
    const own = ownMilestones(state.shuffleArchive.uniqueCount).last;
    if (own > seen.own) {
      seen.own = own;
      showOwnMilestone(own);
      return;
    }
    const total = cachedBoard()?.totals.unique ?? 0;
    const pool = poolMilestones(total).last;
    if (joined && pool > seen.pool) {
      // Switched off, it still counts as seen, so it doesn't turn up late.
      seen.pool = pool;
      if (popupOn('pool')) {
        showPoolMilestone(pool, total, state.shuffleArchive.uniqueCount, cachedBoard()!.players, myPublicId(state.profile.clientId));
        return;
      }
    }
    const week = cachedWeekly();
    if (joined && week && popupOn('weekly') && week.last.players.length && week.last.key > weeklySeen()) {
      showWeeklyRecap(week, myPublicId(state.profile.clientId));
      return;
    }
    if (joined && popupOn('match') && matchMayShow(now, openedAt, matchLastAt())) {
      const match = takeMatch();
      if (match) {
        setMatchLastAt(now);
        showShuffleMatch(match);
      }
    }
  }, CHECK_MS);
}

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function showOwnMilestone(n: number): void {
  const chars = [...milestoneShort(n)];
  const mid = (chars.length - 1) / 2;
  const reduced = reducedMotion();
  const canvas = h('canvas', { class: 'rf-cel__confetti' }) as HTMLCanvasElement;
  const root = h('div', { class: 'ms-party' + (reduced ? ' is-reduced' : ''), role: 'status' },
    h('div', { class: 'ms-party__glow' }),
    canvas,
    h('div', { class: 'ms-party__stage', title: 'Close', onClick: () => close() },
      h('div', { class: 'rf-cel__kicker' }, '★ MILESTONE ★'),
      h('div', { class: 'rf-cel__cards', aria: { hidden: 'true' } },
        ...chars.map((ch, i) => {
          const suit = SUITS[i % SUITS.length]!;
          return h('div', {
            class: 'rf-cel__card' + (i % 2 ? ' is-red' : ''),
            style: { '--i': String(i), '--tilt': `${(i - mid) * 7}deg`, '--lift': `${Math.abs(i - mid) * 8}px` },
          },
            h('span', { class: 'rf-cel__corner' }, h('i', {}, suit)),
            h('span', { class: 'rf-cel__pip' }, ch),
            h('span', { class: 'rf-cel__corner rf-cel__corner--br' }, h('i', {}, suit)),
          );
        })),
      h('div', { class: 'ms-party__title' }, 'UNIQUE SHUFFLES'),
      h('div', { class: 'rf-cel__sub' }, `You've dealt ${milestoneName(n)} decks nobody has ever seen before.`),
      h('div', { class: 'ms-party__next' }, `NEXT: ${milestoneShort(ownMilestones(n).next)}`),
    ),
  );
  document.body.appendChild(root);
  cueNow('party');
  let raf = 0;
  if (!reduced) {
    const confetti = startConfetti(canvas, true, { burst: 90, cannons: 2, perCannon: 35, rain: false, originY: 0.34 });
    const tick = (now: number): void => { confetti.step(now); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  }
  const close = autoCloseOrWait(root, OWN_SHOW_MS, () => showOwnMilestone(n), () => cancelAnimationFrame(raf));
}

export function showPoolMilestone(n: number, total: number, mine: number, players: OnlinePlayer[], myId: string | null): void {
  const top = sortedFor('unique', players.filter((p) => p.unique > 0)).slice(0, 3);
  const share = total > 0 ? Math.min(100, (mine / total) * 100) : 0;
  const root = h('div', { class: 'ms-pool', role: 'status' },
    h('div', { class: 'fx-modal__card' },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '★'),
        h('h2', {}, 'WE DID IT TOGETHER'),
      ),
      h('div', { class: 'ms-pool__body' },
        tagBox('EVERY PLAYER', 'gold',
          h('b', { class: 'ms-pool__num' }, milestoneName(n).toUpperCase()),
          h('span', {}, 'unique shuffles found between us all')),
        top.length
          ? tagBox('TOP FINDERS', 'plum',
              h('ol', { class: 'fx-ranks' }, ...top.map((p, i) =>
                rankRow({ name: p.name, value: p.unique.toLocaleString('en-US'), me: p.id === myId }, i + 1))))
          : null,
        tagBox('YOUR PART', 'mint',
          h('b', { class: 'ms-pool__mine' }, Math.min(mine, total).toLocaleString('en-US')),
          h('span', {}, share < 0.1 ? 'and every one counted' : `${share < 10 ? share.toFixed(1) : Math.round(share)}% of the pool`)),
      ),
      h('button', { class: 'fx-hire__yes ms-pool__ok', type: 'button', onClick: () => close() }, 'NICE!'),
    ),
  );
  document.body.appendChild(root);
  cueNow('party');
  const close = autoCloseOrWait(root, POOL_SHOW_MS, () => showPoolMilestone(n, total, mine, players, myId));
}
