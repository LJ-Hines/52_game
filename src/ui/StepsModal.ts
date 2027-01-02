/**
 * StepsModal — the pane behind the NEXT STEP card: every step of the path
 * (game/guide.ts), ticked off or still to come, by chapter. One chapter is
 * open at a time, starting with the current step's. Locked things show as ???.
 *
 * attachGuideFinish (bottom) pays for the finished path and says well done.
 */
import type { Purchases } from '../game/purchase';
import type { GameState } from '../game/state';
import { GUIDE_REWARD, guideOverview, payGuideReward, type GuideLink } from '../game/guide';
import { cueNow } from '../game/gameAudio';
import { h } from '../utils/dom';
import { helpFirst } from './helpFirst';
import { startConfetti } from './RoyalFlushCelebration';
import { boxTag, tagBox, tagBoxClass } from './tagBox';

export const STEPS_DONE_TEXT = 'Congratulations on finishing the missions, time to keep shuffling!';

interface Deps {
  state: GameState;
  purchases: Purchases;
  /** What the button to the current step's place says, by link. */
  goLabel: (link: NonNullable<GuideLink>) => string;
  onGo: (link: NonNullable<GuideLink>, step: string, talent?: string) => void;
}

const REFRESH_MS = 500;

export function StepsModal({ state, purchases, goLabel, onGo }: Deps): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-steps' });

  function close(): void {
    window.clearInterval(timer);
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
  }

  // ── The step on the card, with the way to it ──
  const nowTag = boxTag('', 'h3');
  const nowText = h('b', {});
  const nowHint = h('span', {});
  const nowFill = h('span', { class: 'fx-goal__fill' });
  let link: GuideLink = null;
  let talent: string | undefined;
  let step = '';
  const go = h('button', { class: 'fx-hire__yes fx-steps__go', type: 'button', onClick: () => { if (link) { close(); onGo(link, step, talent); } } });
  const now = h('section', { class: `${tagBoxClass('mint')} fx-steps__now` }, nowTag, nowText, nowHint, h('span', { class: 'fx-goal__bar' }, nowFill), go);

  // ── The chapters ──
  const list = h('div', { class: 'fx-steps__list' });
  const count = h('b', {});
  const allFill = h('span', { class: 'fx-goal__fill' });
  const prize = h('span', {});
  let openAt = -1;
  let shown = '';

  function sync(): void {
    const v = guideOverview(state, purchases);
    link = v.now.link; talent = v.now.talent; step = v.now.id;
    nowTag.textContent = v.now.label;
    nowText.textContent = v.now.text;
    nowHint.textContent = v.now.hint;
    nowFill.style.width = `${Math.round(v.now.pct * 100)}%`;
    go.hidden = !link;
    if (link) go.textContent = goLabel(link);
    count.textContent = `${v.done} of ${v.total} steps done`;
    allFill.style.width = `${(v.done / v.total) * 100}%`;
    prize.textContent = v.done === v.total ? STEPS_DONE_TEXT : `Finish every step for ${GUIDE_REWARD} platinum chips.`;
    if (openAt < 0) {
      const at = v.chapters.findIndex((c) => c.rows.some((r) => r.state === 'now'));
      openAt = at >= 0 ? at : v.chapters.findIndex((c) => c.done < c.rows.length);
      if (openAt < 0) openAt = v.chapters.length;
    }
    const key = JSON.stringify([openAt, v.chapters]);
    if (key === shown) return;
    shown = key;
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.chapter;
    list.replaceChildren(...v.chapters.flatMap((c, i) => {
      const open = i === openAt;
      const full = c.done === c.rows.length;
      const head = h('button', {
        class: `fx-steps__chapter${full ? ' is-done' : ''}`, type: 'button', aria: { expanded: String(open) },
        onClick: () => { openAt = open ? v.chapters.length : i; sync(); },
      }, h('i', { aria: { hidden: 'true' } }, open ? '▼' : '▶'), h('span', {}, c.name), h('b', {}, full ? '✓' : `${c.done}/${c.rows.length}`));
      head.dataset.chapter = String(i);
      if (!open) return [head];
      return [head, h('ol', { class: 'fx-steps__rows' }, ...c.rows.map((r) => h('li', { class: `is-${r.state}` },
        h('i', { aria: { hidden: 'true' } }, r.state === 'done' ? '✓' : r.state === 'now' ? '★' : ''),
        h('span', {}, r.name, r.hint ? h('small', {}, r.hint) : null),
        h('em', {}, r.state === 'done' ? 'Done' : r.state === 'now' ? 'Now' : 'To do'))))];
    }));
    if (focused !== undefined) list.querySelector<HTMLElement>(`[data-chapter="${focused}"]`)?.focus({ preventScroll: true });
    // Its own scroll box: bring the current step (or the chapter just opened) into view.
    const mark = list.querySelector<HTMLElement>('li.is-now') ?? list.querySelector<HTMLElement>('[aria-expanded="true"]');
    if (mark) list.scrollTop += mark.getBoundingClientRect().top - list.getBoundingClientRect().top - (mark.matches('li') ? list.clientHeight / 2 : 0);
  }

  const closeBtn = h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => close() }, 'CLOSE');
  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-steps-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '★'),
      h('h2', { id: 'fx-steps-title' }, 'YOUR STEPS')),
    now,
    list,
    h('div', { class: 'fx-steps__foot' }, count, h('span', { class: 'fx-goal__bar' }, allFill), prize),
    h('div', { class: 'fx-hire__foot' }, closeBtn),
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);
  sync();
  // Again once it's on the page, for the scroll.
  requestAnimationFrame(() => { shown = ''; sync(); closeBtn.focus({ preventScroll: true }); });
  // The casino carries on behind it.
  const timer = window.setInterval(sync, REFRESH_MS);
  return backdrop;
}

// ── Every step done ──────────────────────────────────────────────────────

const CHECK_MS = 1_000;
/** Anything that already has the player's attention. */
const BUSY = '.fx-modal, .modal-backdrop, .rf-cel, .tut-overlay, .title-screen, .ms-party, .ms-pool';

export function attachGuideFinish(state: GameState, purchases: Purchases): void {
  window.setInterval(() => {
    if (state.guidePaid || document.hidden || document.querySelector(BUSY) || helpFirst()) return;
    if (payGuideReward(state, purchases)) showGuideFinished();
  }, CHECK_MS);
}

function showGuideFinished(): void {
  const canvas = h('canvas', { class: 'rf-cel__confetti' }) as HTMLCanvasElement;
  const ok = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'KEEP SHUFFLING');
  const root = h('div', { class: 'fx-modal fx-steps-done' }, canvas,
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-steps-done-title' } },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '★'),
        h('h2', { id: 'fx-steps-done-title' }, 'EVERY STEP DONE')),
      h('p', {}, STEPS_DONE_TEXT),
      tagBox('YOUR REWARD', 'silver', h('b', {}, `+${GUIDE_REWARD} platinum chips`), h('span', {}, 'Spend them in the Talent Ledger.')),
      h('div', { class: 'fx-hire__foot' }, ok)));
  let raf = 0;
  function close(): void {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    root.remove();
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);
  document.body.appendChild(root);
  cueNow('party');
  ok.focus({ preventScroll: true });
  if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    const confetti = startConfetti(canvas, true, { burst: 90, cannons: 2, perCannon: 35, rain: false, originY: 0.34 });
    const tick = (t: number): void => { confetti.step(t); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
  }
}
