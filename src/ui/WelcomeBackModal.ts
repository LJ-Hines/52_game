/**
 * WelcomeBackModal — what Auto-Shuffle did while the player was away.
 *
 *   WELCOME BACK                 2h 14m AWAY
 *   [ the Night Safe, open: a pile of gold as high as it got full ]
 *               ┌ YOUR TAKE ──┐                cash, capped by the Night Safe
 *               │ +$1.00M     │
 *   NIGHT SAFE ▓▓▓▓▓▓▓▓▓▓░░░░░ $1M OF $10M
 *   [ Hold $100M next time   UPGRADE $20M ]    only when the safe was full
 *   ┌ SHUFFLES ───────┐ ┌ HANDS FOUND ────┐    new ones in the Hands book
 *   ┌ BOUGHT ──────────────────────────────┐   if automation shops while away
 *   ┌ ACHIEVEMENTS ────────────────────────┐
 *   [ ×2 DOUBLE IT ]  [ COLLECT ]
 *
 * The cash is already credited by catchUpOffline; this only reveals it. The
 * optional ×2 button spends one platinum chip and credits the same again.
 * Looks: styles/welcome-back.css.
 */
import type { GameState } from '../game/state';
import { collectionTotals } from '../game/handCollection';
import type { AwayResult } from '../game/shuffle';
import type { Purchases } from '../game/purchase';
import { noteAwayCash } from '../game/bounties';
import { holdCash } from '../game/awayHold';
import { cueNow } from '../game/gameAudio';
import { h } from '../utils/dom';
import { boxTag, tagBox } from './tagBox';
import { hudIcon } from './art/hudArt';
import { vaultArt } from './art/vaultArt';
import { formatMoney, formatShort, formatFull, formatTime } from '../utils/format';
import { ACHIEVEMENTS, awayCounts } from '../game/achievements';
import { openMoreTables, rewardText } from '../game/mysteries';
import { ECONOMY, awayCashCap, nightSafeCost } from '../game/economy';

interface Deps {
  state: GameState;
  /** The same casino's shop, for the Night Safe button. */
  purchases: Purchases;
  summary: AwayResult;
  onClose?: () => void;
}

/** $1.00M → $1M, for the round cap amounts. */
const round = (n: number): string => formatMoney(n).replace(/\.0+(?=\D|$)/, '');

/** Full count, shortened once it would no longer fit its box. */
const count = (n: number): string => (n < 1e9 ? formatFull(n) : formatShort(n));
/** Blocks of gold in the Night Safe's meter. */
const BLOCKS = 20;

/** Before Be Back Soon is earned: why nothing finished, and how to change that. */
function waiting(state: GameState): HTMLElement {
  const def = ACHIEVEMENTS.be_back_soon!;
  const goal = def.tiers[0]!;
  const have = Math.min(goal, state.away.cash);
  return tagBox('ACHIEVEMENTS WAIT', 'brass',
    h('p', { class: 'fx-wb__wait' }, 'They only count while you play. Collect ', h('b', {}, round(goal)), ' made while away to change that.'),
    h('div', { class: 'fx-wb__safe' },
      h('span', {}, def.name.toUpperCase()),
      h('b', {}, `${formatMoney(have)} OF ${round(goal)}`),
      h('span', { class: 'fx-wb__bar', style: { '--lit': have > 0 ? Math.max(1, Math.floor((have / goal) * BLOCKS)) : 0, '--of': BLOCKS }, aria: { hidden: 'true' } }, h('i', {}))),
  );
}

export function WelcomeBackModal({ state, purchases, summary, onClose }: Deps): HTMLElement {
  const backdrop = h('div', { class: 'fx-modal fx-wb' });
  const { earnings, uncapped, cashCap } = summary;

  // Your take, against what the Night Safe holds.
  const full = uncapped > cashCap;
  const filled = full ? 1 : Math.min(1, earnings / cashCap);
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const vault = h('div', { class: 'fx-wb__vault' },
    vaultArt(filled, still),
    h('div', { class: 'fx-wb__take fx-tagbox--green' },
      boxTag('YOUR TAKE', 'h3'),
      hudIcon('coin'),
      h('b', { title: `$${formatFull(earnings)}` }, `+${formatMoney(earnings)}`),
    ),
  );
  const lit = earnings > 0 ? Math.max(1, Math.floor(filled * BLOCKS)) : 0;
  const safe = h('div', { class: 'fx-wb__safe' },
    h('span', {}, 'NIGHT SAFE'),
    h('b', { class: full ? 'is-full' : '' }, full ? `FULL · ${round(cashCap)}` : `${formatMoney(earnings)} OF ${round(cashCap)}`),
    h('span', { class: 'fx-wb__bar', style: { '--lit': lit, '--of': BLOCKS }, aria: { hidden: 'true' } }, h('i', {})),
  );

  // It was full: a bigger one, bought right here.
  let upgrade: HTMLButtonElement | null = null;
  const tier = state.shop.nightSafeTier;
  const price = h('em', {});
  const syncUpgrade = (): void => {
    if (!upgrade) return;
    // (Automation may have bought it since this opened.)
    const ok = state.shop.nightSafeTier > tier || purchases.canBuyNightSafe().ok;
    upgrade.disabled = !ok;
    const text = `${ok ? 'UPGRADE' : 'NEEDS'} ${round(nightSafeCost(tier))}`;
    if (price.textContent !== text) price.textContent = text;
  };
  if (full && tier < ECONOMY.nightSafeMaxTier) {
    upgrade = h('button', {
      class: 'fx-wb__up',
      type: 'button',
      onClick: () => {
        if (state.shop.nightSafeTier === tier && !purchases.buyNightSafe()) return;
        const done = h('p', { class: 'fx-wb__up is-done', role: 'status' },
          h('span', {}, 'Night Safe now holds ', h('b', {}, round(awayCashCap(state.shop.nightSafeTier)))), h('em', {}, 'DONE'));
        upgrade?.replaceWith(done);
        upgrade = null;
        collectBtn.focus();
      },
    },
      h('span', {}, 'Hold ', h('b', {}, round(awayCashCap(tier + 1))), ' next time'),
      price,
    ) as HTMLButtonElement;
    syncUpgrade();
  }
  const offChange = state.events.on('change', syncUpgrade);

  const shuffles = tagBox('SHUFFLES', 'mint',
    h('b', {}, hudIcon('heart'), count(summary.simulated)),
    h('span', {}, summary.unique >= summary.simulated ? 'all unique' : `${count(summary.unique)} unique`),
  );
  const book = collectionTotals(state.handCollection);
  const hands = summary.hands > 0 ? tagBox('HANDS FOUND', 'gold',
    h('b', {}, hudIcon('star'), count(summary.hands)),
    h('span', { class: summary.rounds ? 'is-good' : '' }, summary.rounds && state.runComplete ? 'Every hand found! You can cash out.'
      : summary.rounds && state.handsComplete ? `Every hand found! ${openMoreTables(state)} to cash out.`
      : summary.rounds ? `Hands book finished! ${state.runRounds} of ${state.roundsNeeded} this run`
        : `Hands book ${(Math.floor((book.discovered / book.total) * 1000) / 10).toFixed(1)}% full`),
  ) : null;
  // What automation bought, once a talent lets it work while away.
  const b = summary.bought;
  const lines = b ? [
    [b.tables, 'table'], [b.decks, 'deck'], [b.tableUpgrades, 'table upgrade'], [b.shopUpgrades, 'shop upgrade'],
  ].filter(([n]) => (n as number) > 0).map(([n, what]) => `${(n as number).toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`) : [];
  const bought = b && lines.length
    ? tagBox('BOUGHT', 'plum',
        h('b', {}, lines.join(', ')),
        h('span', {}, `for ${formatMoney(b.spent)}`))
    : null;

  // Achievement tiers earned while away (the engine ran silently), one row each.
  const rows: HTMLElement[] = [];
  let tiers = 0;
  for (const ev of summary.achievementsEarned) {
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
    ? tagBox(`${tiers} ACHIEVEMENT${tiers === 1 ? '' : 'S'}`, 'brass', h('ul', {}, ...rows))
 : !awayCounts(state) ? waiting(state) : null;

  const collectBtn = h('button', { class: 'fx-wb__ok', type: 'button', onClick: () => close() }, 'COLLECT') as HTMLButtonElement;
  const doubleBtn = state.angel.angelsBanked > 0
    ? h('button', {
        class: 'fx-wb__x2',
        type: 'button',
        onClick: () => {
          if (closing || state.angel.angelsBanked <= 0) return;
          state.angel.angelsBanked -= 1;
          state.cash += earnings;
          state.stats.runMoney += earnings;
          state.stats.lifetimeMoney += earnings;
          noteAwayCash(state, earnings);
          holdCash(state, earnings);
          state.markChanged();
          state.events.emit('toast', {
            message: `2× DOUBLED — +${formatMoney(earnings)} bonus`,
            variant: 'success',
          });
          close();
        },
        title: `Spend 1 platinum chip to double your take (+${formatMoney(earnings)})`,
      }, h('b', {}, '×2'), h('span', {}, 'DOUBLE IT', h('small', {}, 'for 1 chip')))
    : null;

  const modal = h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-wb-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '☾'),
      h('h2', { id: 'fx-wb-title' }, 'WELCOME BACK'),
      h('span', { class: 'fx-wb__away' }, `${formatTime(summary.wallMs)} AWAY`),
    ),
    vault,
    h('div', { class: 'fx-wb__body' },
      safe,
      upgrade,
      h('div', { class: 'fx-wb__pair' }, shuffles, hands, bought),
      achievements,
    ),
    h('div', { class: 'fx-wb__foot' }, doubleBtn, collectBtn),
  );

  let closing = false;
  function close(): void {
    if (closing) return;
    closing = true;
    offChange();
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
    // (Enter on another button presses that one.)
    if (e.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement && modal.contains(document.activeElement))) {
      e.preventDefault();
      collectBtn.click();
    }
  };
  window.addEventListener('keydown', onKey);
  // Let go of everything once the node is detached, however that happened.
  const observer = new MutationObserver(() => {
    if (!backdrop.isConnected) {
      window.removeEventListener('keydown', onKey);
      offChange();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  backdrop.appendChild(modal);
  queueMicrotask(() => collectBtn.focus());
  cueNow('welcome');
  return backdrop;
}
