/**
 * WelcomeBackModal — celebratory "AFK earnings" reveal.
 *
 * The cash itself is already credited to state during catchUpOffline at
 * boot; this modal is a narrative reveal so players actually see what
 * happened while they were away. The optional "Double" button costs one
 * banked Angel and credits an additional pot equal to the original
 * earnings.
 */
import type { GameState } from '../game/state';
import type { HandType } from '../core/types';
import { h } from '../utils/dom';
import { formatMoney, formatFull, formatTime } from '../utils/format';
import { ACHIEVEMENTS } from '../game/achievements';

export interface WelcomeBackSummary {
  simulated: number;
  earnings: number;
  wallMs: number;
  cappedByTime: boolean;
  cappedByShuffles: boolean;
  bestHand: HandType | null;
  bestHandScore: number;
  /** Achievements that ticked up while the player was away. */
  achievementsEarned?: { id: string; fromTier: number; toTier: number }[];
  /** Part of the time was estimated from a short real sample. */
  estimated?: boolean;
}

interface Deps {
  state: GameState;
  summary: WelcomeBackSummary;
  onClose?: () => void;
}

export function WelcomeBackModal({ state, summary, onClose }: Deps): HTMLElement {
  const backdrop = h('div', { class: 'modal-backdrop modal-backdrop--welcome' });

  const stat = (label: string, value: string, extra?: string) =>
    h('div', { class: 'welcome-stat' },
      h('div', { class: 'welcome-stat__label' }, label),
      h('div', { class: 'welcome-stat__value' }, value),
      extra ? h('div', { class: 'welcome-stat__sub' }, extra) : null,
    );

  const earningsValue = h('div', { class: 'welcome-pot__value' },
    `+${formatMoney(summary.earnings)}`);
  const earningsTitle = h('div', { class: 'welcome-pot__label' }, 'YOUR TAKE');
  const earningsFull = h('div', { class: 'welcome-pot__full' },
    `+$${formatFull(summary.earnings)}`);

  const cappedNote: HTMLElement | null = summary.cappedByTime
    ? h('p', { class: 'welcome-cap' },
        'Capped at the 12-hour offline limit — play actively to keep earning.',
      )
    : summary.cappedByShuffles
      ? h('p', { class: 'welcome-cap' }, 'Capped at the offline shuffle limit (20,000).')
      : null;

  const bestHandLine = summary.bestHand
    ? h('div', { class: 'welcome-besthand' },
        h('span', { class: 'welcome-besthand__icon' }, handIcon(summary.bestHand)),
        h('span', { class: 'welcome-besthand__label' }, 'BEST HAND WHILE AWAY'),
        h('span', { class: 'welcome-besthand__hand' }, summary.bestHand),
        summary.bestHandScore > 0
          ? h('span', { class: 'welcome-besthand__score' },
              `+${formatMoney(summary.bestHandScore)}`)
          : null,
      )
    : null;

  // Achievements earned while away — surface every tier the player
  // crossed during catchup. The achievement engine ran in silent mode so
  // we aggregate them here rather than firing a toast storm.
  const earned = summary.achievementsEarned ?? [];
  const earnedRows: HTMLElement[] = [];
  let totalTiers = 0;
  for (const ev of earned) {
    const def = ACHIEVEMENTS[ev.id];
    if (!def) continue;
    for (let t = ev.fromTier + 1; t <= ev.toTier; t++) {
      totalTiers += 1;
      earnedRows.push(
        h('li', { class: 'welcome-achievements__row' },
          h('span', {
            class: 'welcome-achievements__emblem',
            style: def.accent
              ? { '--ach-accent': def.accent, color: 'var(--ach-accent)' }
              : {},
          }, def.emblem ?? '★'),
          h('div', { class: 'welcome-achievements__body' },
            h('div', { class: 'welcome-achievements__name' }, def.name),
            h('div', { class: 'welcome-achievements__reward' },
              def.rewardHint(t)),
          ),
          h('span', { class: 'welcome-achievements__tier' },
            t >= def.tiers.length
              ? `★ MAX`
              : `T${t} / ${def.tiers.length}`),
        ),
      );
    }
  }
  const achievementsBlock: HTMLElement | null = earnedRows.length > 0
    ? h('div', { class: 'welcome-achievements' },
        h('div', { class: 'welcome-achievements__title' },
          h('span', { class: 'welcome-achievements__icon' }, '🏆'),
          h('span', {}, `NEW ACHIEVEMENT TIER${totalTiers === 1 ? '' : 'S'} EARNED`),
          h('span', { class: 'welcome-achievements__count' }, `${totalTiers}`),
        ),
        h('ul', { class: 'welcome-achievements__list' }, ...earnedRows),
      )
    : null;

  const angels = state.angel.angelsBanked;
  const canDouble = angels > 0;

  const collectBtn = h('button', {
    class: 'primary welcome-collect',
    onClick: () => close(),
  },
    h('span', { class: 'welcome-collect__check' }, '✓'),
    h('span', {}, 'COLLECT'),
  ) as HTMLButtonElement;

  const doubleBtn = canDouble
    ? h('button', {
        class: 'secondary welcome-double',
        onClick: () => {
          if (state.angel.angelsBanked <= 0) return;
          state.angel.angelsBanked -= 1;
          state.cash += summary.earnings;
          state.stats.runMoney += summary.earnings;
          state.stats.lifetimeMoney += summary.earnings;
          state.markChanged();
          state.events.emit('toast', {
            message: `2× DOUBLED — +${formatMoney(summary.earnings)} bonus`,
            variant: 'success',
          });
          close();
        },
        title: `Spend 1 platinum chip to double the offline pot (+${formatMoney(summary.earnings)})`,
      },
        h('span', { class: 'welcome-double__angel' }, '★'),
        h('span', {},
          h('div', { class: 'welcome-double__title' }, '×2 DOUBLE'),
          h('div', { class: 'welcome-double__sub' }, '1 chip'),
        ),
      ) as HTMLButtonElement
    : null;

  const modal = h('div', { class: 'modal modal--welcome' },
    h('div', { class: 'welcome-header' },
      h('div', { class: 'welcome-header__deco' }, '♠  ♥  ♦  ♣'),
      h('h2', { class: 'welcome-title' }, 'WELCOME BACK'),
      h('p', { class: 'welcome-subtitle' },
        'Your dealer kept the table running.'),
    ),

    h('div', { class: 'welcome-pot' }, earningsTitle, earningsValue, earningsFull),

    h('div', { class: 'welcome-stats' },
      stat('Time Away', formatTime(summary.wallMs)),
      stat(summary.estimated ? 'Shuffles (est.)' : 'Shuffles', summary.simulated.toLocaleString()),
      stat('Avg / shuffle',
        summary.simulated > 0
          ? formatMoney(summary.earnings / summary.simulated)
          : '—'),
    ),

    bestHandLine,
    achievementsBlock,
    cappedNote,

    h('div', { class: 'modal__actions welcome-actions' },
      doubleBtn,
      collectBtn,
    ),
  );

  function close(): void {
    backdrop.classList.add('is-closing');
    window.setTimeout(() => {
      backdrop.remove();
      onClose?.();
    }, 200);
  }

  // Escape / backdrop click → collect (don't trap them).
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Enter')  { e.preventDefault(); collectBtn.click(); }
  };
  window.addEventListener('keydown', onKey);
  backdrop.addEventListener('remove', () => window.removeEventListener('keydown', onKey));
  // Fallback: also remove the listener once the node is detached.
  const observer = new MutationObserver(() => {
    if (!backdrop.isConnected) {
      window.removeEventListener('keydown', onKey);
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  backdrop.appendChild(modal);
  // Defer focus so the open transition can play before scroll-into-view.
  queueMicrotask(() => collectBtn.focus());
  return backdrop;
}

function handIcon(hand: HandType): string {
  switch (hand) {
    case 'Royal Flush':    return '♛';
    case 'Straight Flush': return '✦';
    case 'Four of a Kind': return '✪';
    case 'Full House':     return '◈';
    case 'Flush':          return '♠';
    case 'Straight':       return '▶';
    case 'Three of a Kind':return '◉';
    case 'Two Pair':       return '◎';
    case 'One Pair':       return '○';
    default:               return '·';
  }
}
