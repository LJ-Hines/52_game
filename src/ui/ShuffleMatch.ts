/**
 * ShuffleMatch — a little pop-up when the player and someone else both
 * dealt a shuffle with the same first six cards. Like the shared pool's, it doesn't stop play and leaves by
 * itself. The matching and the words are in game/shuffleMatch.ts.
 */
import { Card } from '../core/Card';
import { matchWords, type ShuffleMatch } from '../game/shuffleMatch';
import { cueNow } from '../game/gameAudio';
import { h } from '../utils/dom';
import { autoCloseOrWait } from './autoClose';
import { playingCard } from './playingCard';
import { tagBox } from './tagBox';

const SHOW_MS = 15_000;

export function showShuffleMatch(match: ShuffleMatch): void {
  const words = matchWords(match);
  const cards = match.cards.map((c) => {
    const el = playingCard(new Card(c.suit, c.rank));
    el.classList.add('is-up');
    el.setAttribute('aria-label', `${c.rank} of ${c.suit}`);
    return el;
  });
  const root = h('div', { class: 'ms-pool ms-match', role: 'status' },
    h('div', { class: 'fx-modal__card' },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '♠'),
        h('h2', {}, words.title),
      ),
      h('div', { class: 'ms-pool__body' },
        tagBox(words.tag, 'mint',
          h('div', { class: 'ms-match__cards' }, ...cards),
          h('p', { class: 'ms-match__line' }, words.line),
          h('p', { class: 'ms-match__odds' }, words.odds)),
      ),
      h('button', { class: 'fx-hire__yes ms-pool__ok', type: 'button', onClick: () => close() }, 'NICE!'),
    ),
  );
  document.body.appendChild(root);
  cueNow('party');
  const close = autoCloseOrWait(root, SHOW_MS, () => showShuffleMatch(match));
}
