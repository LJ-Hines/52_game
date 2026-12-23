/**
 * WelcomeBackModal — what Auto-Shuffle did while the player was away.
 *
 *   WELCOME BACK                 2h 14m AWAY
 *   ┌ YOUR TAKE ───────────────────────────┐
 *   │ +$1.00M   ▓▓▓▓▓▓  SAFE FULL           │  cash, capped by the Night Safe
 *   └──────────────────────────────────────┘
 *   ┌ SHUFFLES ───────┐ ┌ BEST HAND ───────┐
 *   ┌ ACHIEVEMENTS ────────────────────────┐
 *   [ ×2 · 1 CHIP ]  [ COLLECT ]
 *
 * The cash is already credited by catchUpOffline; this only reveals it. The
 * optional ×2 button spends one platinum chip and credits the same again.
 */
import type { GameState } from '../game/state';
import type { HandType } from '../core/types';
import { h } from '../utils/dom';
import { formatMoney, formatFull, formatTime } from '../utils/format';
import { ACHIEVEMENTS } from '../game/achievements';
import { rewardText } from '../game/mysteries';
import { ECONOMY, awayCashCap, nightSafeCost } from '../game/economy';

export interface WelcomeBackSummary {
  /** Decks shuffled, and how many of those were new to the player. */
  simulated: number;
  unique: number;
  /** Shuffle cash credited (after the cap), and what it was before the cap. */
  earnings: number;
  uncapped: number;
  cashCap: number;
  /** Mission rewards finished while away, paid on top. */
  missionCash: number;
  wallMs: number;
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

/** $1.00M → $1M, for the round cap amounts. */
const round = (n: number): string => formatMoney(n).replace(/\.0+(?=\D|$)/, '');

export function WelcomeBackModal({ state, summary, onClose }: Deps): HTMLElement {
  const backdrop = h('div', { class: 'fx-modal fx-wb' });
  const { earnings, uncapped, cashCap } = summary;

  /** A bordered box with its heading on a coloured tag. */
  const box = (tag: string, tone: string, ...body: (Node | null)[]): HTMLElement =>
    h('section', { class: `fx-wb__box fx-wb__box--${tone}` }, h('h3', { class: 'fx-wb__tag' }, tag), ...body);

  // Your take, against what the Night Safe holds.
  const full = uncapped > cashCap;
  const tier = state.shop.nightSafeTier;
  const take = box('YOUR TAKE', 'take',
    h('div', { class: 'fx-wb__cash', title: `$${formatFull(earnings)}` }, `+${formatMoney(earnings)}`),
    h('div', { class: 'fx-wb__safe' },
      h('span', { class: 'fx-wb__bar', aria: { hidden: 'true' } },
        h('span', { style: { width: `${Math.min(100, (earnings / cashCap) * 100)}%` } })),
      h('span', {}, full ? `Night Safe full at ${round(cashCap)}` : `Night Safe holds ${round(cashCap)}`),
    ),
    full && tier < ECONOMY.nightSafeMaxTier
      ? h('p', { class: 'fx-wb__note' },
          `Hold ${round(awayCashCap(tier + 1))} next time: upgrade it in the Shop for ${round(nightSafeCost(tier))}.`)
      : null,
    summary.missionCash > 0
      ? h('p', { class: 'fx-wb__note' }, `+${formatMoney(summary.missionCash)} more from missions.`)
      : null,
  );

  const shuffles = box('SHUFFLES', 'mint',
    h('b', {}, summary.simulated.toLocaleString('en-US')),
    h('span', {}, summary.unique >= summary.simulated ? 'all unique' : `${summary.unique.toLocaleString('en-US')} unique`),
  );
  const best = summary.bestHand
    ? box('BEST HAND', 'plum',
        h('b', {}, `${handIcon(summary.bestHand)} ${summary.bestHand}`),
        summary.bestHandScore > 0 ? h('span', {}, `paid ${formatMoney(summary.bestHandScore)}`) : null)
    : null;

  // Achievement tiers earned while away (the engine ran silently), one row each.
  const rows: HTMLElement[] = [];
  let tiers = 0;
  for (const ev of summary.achievementsEarned ?? []) {
    const def = ACHIEVEMENTS[ev.id];
    if (!def) continue;
    tiers += ev.toTier - ev.fromTier;
    rows.push(h('li', {},
      h('span', { class: 'fx-wb__emblem', style: def.accent ? { color: def.accent } : {}, aria: { hidden: 'true' } }, def.emblem ?? '★'),
      h('span', { class: 'fx-wb__name' }, def.name, h('small', {}, rewardText(state, def, ev.toTier))),
      h('span', { class: 'fx-wb__tier' }, ev.toTier >= def.tiers.length ? 'MAX' : `TIER ${ev.toTier}`),
    ));
  }
  const achievements = rows.length
    ? box(`${tiers} ACHIEVEMENT${tiers === 1 ? '' : 'S'}`, 'gold', h('ul', {}, ...rows))
    : null;

  const collectBtn = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'COLLECT') as HTMLButtonElement;
  const doubleBtn = state.angel.angelsBanked > 0
    ? h('button', {
        class: 'fx-modal__cancel fx-hire__no',
        type: 'button',
        onClick: () => {
          if (closing || state.angel.angelsBanked <= 0) return;
          state.angel.angelsBanked -= 1;
          state.cash += earnings;
          state.stats.runMoney += earnings;
          state.stats.lifetimeMoney += earnings;
          state.markChanged();
          state.events.emit('toast', {
            message: `2× DOUBLED — +${formatMoney(earnings)} bonus`,
            variant: 'success',
          });
          close();
        },
        title: `Spend 1 platinum chip to double your take (+${formatMoney(earnings)})`,
      }, '×2 FOR 1 CHIP')
    : null;

  const modal = h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-wb-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '☾'),
      h('h2', { id: 'fx-wb-title' }, 'WELCOME BACK'),
      h('span', { class: 'fx-wb__away' }, `${formatTime(summary.wallMs)} AWAY`),
    ),
    h('div', { class: 'fx-wb__body' },
      take,
      h('div', { class: 'fx-wb__pair' }, shuffles, best),
      achievements,
    ),
    h('div', { class: 'fx-hire__foot' }, doubleBtn, collectBtn),
  );

  let closing = false;
  function close(): void {
    if (closing) return;
    closing = true;
    backdrop.classList.add('is-closing');
    window.setTimeout(() => {
      backdrop.remove();
      onClose?.();
    }, 160);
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
