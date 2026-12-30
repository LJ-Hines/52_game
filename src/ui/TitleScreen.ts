import { h } from '../utils/dom';
import { attachMarquee } from './Marquee';

export interface TitleScreenProps {
  hasSave: boolean;
  onPlay: () => void;
  onReset: () => void;
}

/** The hand everyone is after: a royal flush. */
const FAN = ['10', 'J', 'Q', 'K', 'A'];
const SUIT = '♥';

/** The way in: a lit marquee over a card table, with a royal flush dealt on it. */
export function TitleScreen({ hasSave, onPlay, onReset }: TitleScreenProps): HTMLElement {
  const sign = h('div', { class: 'title-screen__sign' },
    h('h1', { aria: { label: '52 Factorial' } },
      h('span', { class: 'title-screen__52', aria: { hidden: 'true' } }, '52'),
      h('span', { class: 'title-screen__name', aria: { hidden: 'true' } }, 'FACTORIAL')),
  );
  let unlight = (): void => {};
  const play = (): void => { unlight(); onPlay(); };
  const el = h('div', { class: 'title-screen' },
    h('div', { class: 'title-screen__curtain', aria: { hidden: 'true' } }),
    h('div', { class: 'title-screen__table', aria: { hidden: 'true' } }),
    h('div', { class: 'title-screen__inner' },
      sign,
      h('div', { class: 'title-screen__fan', aria: { hidden: 'true' } },
        ...FAN.map((rank, i) => h('div', { class: 'title-screen__card', style: { '--i': String(i - 2) } },
          h('span', { class: 'title-screen__corner' }, h('b', {}, rank), h('i', {}, SUIT)),
          h('span', { class: 'title-screen__pip' }, SUIT))),
      ),
      h('p', { class: 'title-screen__line' }, 'Shuffle the deck. Find the hands. Build the casino.'),
      h('div', { class: 'title-screen__actions' },
        h('button', { class: 'title-screen__play', type: 'button', onClick: play }, hasSave ? 'CONTINUE' : 'PLAY'),
        hasSave ? h('button', { class: 'title-screen__secondary', type: 'button', onClick: onReset }, 'Reset save') : null,
      ),
    ),
  );
  unlight = attachMarquee(sign);
  return el;
}
