/** SoundModal — the ♪ button: the two volume sliders, from any tab. */
import { h } from '../utils/dom';
import { VolumeSliders } from './VolumeSliders';

export function SoundModal({ onMore }: { onMore: () => void }): HTMLElement {
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-soundbox' });
  const sliders = VolumeSliders();

  function close(): void {
    window.removeEventListener('keydown', onKey);
    sliders.off();
    backdrop.remove();
    previousFocus?.focus?.();
  }

  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'fx-soundbox-title' } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '♪'),
      h('h2', { id: 'fx-soundbox-title' }, 'VOLUME')),
    sliders.el,
    h('button', { class: 'fx-soundbox__more', type: 'button', onClick: () => { close(); onMore(); } }, 'Pick tracks and sounds', h('i', { aria: { hidden: 'true' } }, '▶')),
    h('div', { class: 'fx-hire__foot' },
      h('button', { class: 'fx-modal__cancel fx-hire__no', type: 'button', onClick: () => close() }, 'CLOSE')),
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => sliders.el.querySelector('input')?.focus({ preventScroll: true }));
  return backdrop;
}
