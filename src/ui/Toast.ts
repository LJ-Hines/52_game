import type { GameState } from '../game/state';

/**
 * Top-of-screen toast feature — currently DISABLED per design.
 *
 * The codebase has many `state.events.emit('toast', …)` call sites
 * (hand discoveries, moments, hand-upgrade tier-ups, daily completes,
 * achievement unlocks, coin flips, offline summary, etc.). With no
 * listener attached, those emits become harmless no-ops, so we don't
 * have to scrub every call site to remove the visual feature.
 *
 * To re-enable the stack, restore the listener body shown below.
 */
export function attachToastManager(_state: GameState, _root: HTMLElement): void {
  // Intentionally empty — toast popups are disabled.
  //
  // Reference implementation, kept here for easy reinstatement:
  //
  //   import { h } from '../utils/dom';
  //   const stack = h('div', { class: 'toast-stack', aria: { live: 'polite' } });
  //   _root.appendChild(stack);
  //   _state.events.on('toast', ({ message, variant }) => {
  //     const el = h('div', { class: 'toast', dataset: { variant: variant ?? 'info' } }, message);
  //     if (variant === 'error') el.style.borderColor = 'var(--accent-crimson)';
  //     if (variant === 'success') el.style.borderColor = 'var(--accent-sage)';
  //     stack.prepend(el);
  //     while (stack.childElementCount > 6) stack.lastElementChild?.remove();
  //     setTimeout(() => el.classList.add('is-fade'), 2200);
  //     setTimeout(() => el.remove(), 2800);
  //   });
}
