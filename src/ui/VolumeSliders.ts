/**
 * The two volume sliders, music and sound effects, always side by side. Used
 * by the ♪ pop-up (SoundModal.ts) and Stats > Sound; both follow each other.
 */
import { h } from '../utils/dom';
import { getMusicVolume, isMusicOn, onMusicChange, setMusicOn, setMusicVolume } from '../game/music';
import { SFX_IDS, getSfxVolume, isSfxEnabled, isSfxOn, onSfxChange, setSfxEnabled, setSfxVolume } from '../game/sfxSettings';
import { sampleSfx } from '../game/gameAudio';

interface Source {
  name: string;
  get(): number;
  set(v: number): void;
  isOn(): boolean;
  setOn(on: boolean): void;
  onChange(fn: () => void): () => void;
  /** Let go of the slider. */
  onRelease?(): void;
}

const MUSIC: Source = {
  name: 'Music',
  get: getMusicVolume, set: setMusicVolume, isOn: isMusicOn, setOn: setMusicOn, onChange: onMusicChange,
};
const EFFECTS: Source = {
  name: 'Sound effects',
  get: getSfxVolume, set: setSfxVolume, isOn: isSfxEnabled, setOn: setSfxEnabled, onChange: onSfxChange,
  // Play one, to hear how loud that is.
  onRelease: () => { const id = SFX_IDS.find(isSfxOn); if (id && getSfxVolume() > 0) void sampleSfx(id); },
};

function slider(s: Source): { el: HTMLElement; off: () => void } {
  const range = h('input', {
    type: 'range', min: '0', max: '100', step: '5',
    class: 'fx-vol__range',
    aria: { label: `${s.name} volume` },
    onInput: () => {
      const v = Number(range.value);
      s.set(v);
      // Turning it up is asking to hear it.
      if (v > 0 && !s.isOn()) s.setOn(true);
    },
    onChange: () => s.onRelease?.(),
  }) as HTMLInputElement;
  const value = h('b', { class: 'fx-vol__value', aria: { hidden: 'true' } }, '');
  const el = h('label', { class: 'fx-vol__row' }, h('span', { class: 'fx-vol__name' }, s.name.toUpperCase()), value, range);
  const sync = (): void => {
    const v = s.get();
    if (Number(range.value) !== v) range.value = String(v);
    range.style.setProperty('--at', `${v}%`);
    const text = s.isOn() ? `${v}%` : 'OFF';
    if (value.textContent !== text) value.textContent = text;
    range.setAttribute('aria-valuetext', text);
    el.classList.toggle('is-off', !s.isOn());
  };
  sync();
  return { el, off: s.onChange(sync) };
}

export function VolumeSliders(): { el: HTMLElement; off: () => void } {
  const rows = [slider(MUSIC), slider(EFFECTS)];
  return { el: h('div', { class: 'fx-vol' }, ...rows.map((r) => r.el)), off: () => { for (const r of rows) r.off(); } };
}
