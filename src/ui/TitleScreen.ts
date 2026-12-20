import { h } from '../utils/dom';

export interface TitleScreenProps {
  hasSave: boolean;
  onPlay: () => void;
  onReset: () => void;
}

interface FanCard { rank: string; suit: string; red: boolean; }
const FAN: FanCard[] = [
  { rank: '10', suit: '♠', red: false },
  { rank: 'J',  suit: '♥', red: true  },
  { rank: 'Q',  suit: '♦', red: true  },
  { rank: 'K',  suit: '♣', red: false },
  { rank: 'A',  suit: '♠', red: false },
];

export function TitleScreen({ hasSave, onPlay, onReset }: TitleScreenProps): HTMLElement {
  return h('div', { class: 'title-screen' },
    h('div', { class: 'title-screen__inner' },
      h('div', { class: 'title-screen__fan' },
        ...FAN.map((c) =>
          h('div', { class: 'card ' + (c.red ? 'card--red' : 'card--black') },
            h('div', { class: 'card__rank' }, c.rank),
            h('div', { class: 'card__suit' }, c.suit),
          ),
        ),
      ),
      h('h1', {}, '52!'),
      h('h2', {}, 'A cozy incremental card-shuffling poker game'),
      h('p', { class: 'title-screen__subtitle' },
        'Shuffle the deck. Find the hands. Grow the ledger.',
      ),
      h('div', { class: 'title-screen__actions' },
        h('button', {
          class: 'title-screen__play',
          onClick: onPlay,
        }, hasSave ? 'CONTINUE' : 'PLAY'),
        hasSave ? h('button', {
          class: 'title-screen__secondary',
          onClick: onReset,
        }, 'Reset Save') : null,
      ),
    ),
  );
}
