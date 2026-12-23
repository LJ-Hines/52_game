/**
 * MilestoneParty — unique-shuffle milestones (game/milestones.ts).
 *
 *   own    a smaller Royal Flush party: the number dealt out on cards with a
 *          burst of confetti. The game carries on underneath.
 *   pool   a little pop-up when everyone's shuffles together pass a big one.
 *
 * Both wait while the tab is hidden or another pop-up is open. If several
 * were passed at once (time away), only the highest is shown.
 */
import type { GameState } from '../game/state';
import {
  milestones, milestoneShort, milestoneName, OWN_FIRST, POOL_FIRST, POOL_MIN_OWN,
} from '../game/milestones';
import { cachedBoard, fetchBoard } from '../game/onlineLeaderboard';
import { h } from '../utils/dom';
import { gameAudio } from '../game/gameAudio';
import { startConfetti } from './RoyalFlushCelebration';
import { tagBox } from './tagBox';

const CHECK_MS = 1_000;
/** How often the shared pool is looked up while playing. */
const POOL_EVERY_MS = 10 * 60_000;
const OWN_SHOW_MS = 6_500;
const POOL_SHOW_MS = 25_000;
/** Anything that already has the player's attention. */
const BUSY = '.fx-modal, .modal-backdrop, .rf-cel, .tut-overlay, .title-screen, .ms-party, .ms-pool';

const SUITS = ['♠', '♥', '♣', '♦'] as const;

export function attachMilestones(state: GameState): void {
  let askedAt = Date.now() - POOL_EVERY_MS + 5_000; // first look 5 s in
  window.setInterval(() => {
    if (document.hidden) return;
    const now = Date.now();
    const joined = state.shuffleArchive.uniqueCount >= POOL_MIN_OWN;
    if (joined && now - askedAt >= POOL_EVERY_MS) {
      askedAt = now;
      fetchBoard().catch(() => { /* offline: ask again later */ });
    }
    if (document.querySelector(BUSY)) return;

    const seen = state.milestonesSeen;
    const own = milestones(state.shuffleArchive.uniqueCount, OWN_FIRST).last;
    if (own > seen.own) {
      seen.own = own;
      showOwnMilestone(own);
      return;
    }
    const total = cachedBoard()?.totals.unique ?? 0;
    const pool = milestones(total, POOL_FIRST).last;
    if (joined && pool > seen.pool) {
      seen.pool = pool;
      showPoolMilestone(pool, total, state.shuffleArchive.uniqueCount);
    }
  }, CHECK_MS);
}

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Fade an overlay out after `ms`, or sooner through the returned function. */
function autoClose(root: HTMLElement, ms: number, onGone?: () => void): () => void {
  let done = false;
  const close = (): void => {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    root.classList.add('is-leaving');
    window.setTimeout(() => { root.remove(); onGone?.(); }, 400);
  };
  const timer = window.setTimeout(close, ms);
  return close;
}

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
      h('div', { class: 'ms-party__next' }, `NEXT: ${milestoneShort(milestones(n, OWN_FIRST).next)}`),
    ),
  );
  document.body.appendChild(root);
  gameAudio.coinWin();
  let raf = 0;
  if (!reduced) {
    const confetti = startConfetti(canvas, true, { burst: 90, cannons: 2, perCannon: 35, rain: false, originY: 0.34 });
    const tick = (now: number): void => { confetti.step(now); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  }
  const close = autoClose(root, OWN_SHOW_MS, () => cancelAnimationFrame(raf));
}

export function showPoolMilestone(n: number, total: number, mine: number): void {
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
        tagBox('YOUR PART', 'mint',
          h('b', { class: 'ms-pool__mine' }, Math.min(mine, total).toLocaleString('en-US')),
          h('span', {}, share < 0.1 ? 'and every one counted' : `${share < 10 ? share.toFixed(1) : Math.round(share)}% of the pool`)),
      ),
      h('button', { class: 'fx-hire__yes ms-pool__ok', type: 'button', onClick: () => close() }, 'NICE!'),
    ),
  );
  document.body.appendChild(root);
  gameAudio.coinWin();
  const close = autoClose(root, POOL_SHOW_MS);
}
