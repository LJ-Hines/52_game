/**
 * GamblerModal — what happens when you click the High Roller.
 *
 *   intro  → pick a stake (10 / 25 / 50% of cash) and a game
 *   coin   → call heads or tails; win = stake ×2
 *   bus    → Ride the Bus: red/black, odd/even, higher/lower, suit;
 *            all four right = stake ×4
 *   result → DONE, and he walks back out
 *
 * The stake leaves your cash the moment you commit, so closing mid-game
 * can't dodge a loss. Before committing, Esc / the backdrop just closes
 * the window and he keeps waiting ("maybe later").
 */
import type { GameState } from '../game/state';
import type { Card } from '../core/Card';
import type { Suit } from '../core/types';
import { SUIT_SYMBOL } from '../core/types';
import {
  GAMBLE, BUS_STEPS, RideTheBus, flipCoin, payWager, placeStake, stakeFor,
  engageVisitor, releaseVisitor, dismissVisitor, type BusGuess, type CoinSide,
} from '../game/visitors';
import { gameAudio } from '../game/gameAudio';
import { formatMoney } from '../utils/format';
import { h } from '../utils/dom';
import { boxTag } from './tagBox';

interface Deps {
  state: GameState;
  onClose?: () => void;
}

const SUITS: Suit[] = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];

export function GamblerModal({ state, onClose }: Deps): HTMLElement {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, reduced ? Math.min(ms, 120) : ms));

  engageVisitor(state);
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-gamble' });
  const body = h('div', { class: 'fx-gamble__body' });
  const titleId = 'fx-gamble-title';
  const card = h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '$'),
      h('h2', { id: titleId }, 'THE HIGH ROLLER'),
    ),
    body,
  );
  backdrop.appendChild(card);

  /** 'open' = nothing at stake yet; 'playing' = locked; 'done' = finished. */
  let mode: 'open' | 'playing' | 'done' = 'open';
  let closed = false;

  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (mode === 'open') releaseVisitor(state);
    else dismissVisitor(state);
    previousFocus?.focus?.();
    onClose?.();
  }
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop && mode !== 'playing') close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && mode !== 'playing') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  window.addEventListener('keydown', onKey);

  const btn = (label: string, onClick: () => void, cls = 'fx-gamble__btn'): HTMLButtonElement =>
    h('button', { class: cls, type: 'button', onClick }, label) as HTMLButtonElement;
  const focusFirst = (): void => {
    requestAnimationFrame(() => body.querySelector<HTMLElement>('button:not([disabled])')?.focus());
  };

  // ── Intro: stake + game ─────────────────────────────────────────────
  let fraction: number = GAMBLE.stakeFractions[0];

  function intro(): void {
    const stake = stakeFor(state.cash, fraction);
    const broke = stakeFor(state.cash, GAMBLE.stakeFractions[GAMBLE.stakeFractions.length - 1]!) < GAMBLE.minStake;
    const stakes = h('div', { class: 'fx-gamble__stakes', role: 'radiogroup', aria: { label: 'Stake' } },
      ...GAMBLE.stakeFractions.map((f) => {
        const amt = stakeFor(state.cash, f);
        const b = btn('', () => { fraction = f; intro(); }, 'fx-gamble__stake');
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(f === fraction));
        b.classList.toggle('is-on', f === fraction);
        b.disabled = amt < GAMBLE.minStake;
        b.append(h('b', {}, `${Math.round(f * 100)}%`), h('span', {}, formatMoney(amt)));
        return b;
      }),
    );
    const game = (name: string, odds: string, text: string, go: () => void): HTMLElement => {
      const b = h('button', { class: 'fx-modal__choice fx-tagbox', type: 'button', onClick: go },
        boxTag(name),
        h('span', { class: 'fx-gamble__odds' }, odds),
        h('span', {}, text),
      ) as HTMLButtonElement;
      b.disabled = broke || stake < GAMBLE.minStake;
      return b;
    };
    body.replaceChildren(
      h('p', {}, broke
        ? '"Come back when your pockets are heavier, friend." (He wants at least ' + formatMoney(GAMBLE.minStake) + '.)'
        : '"Evening. You look like someone who enjoys a little risk." Pick a stake, then a game.'),
      stakes,
      h('div', { class: 'fx-modal__choices' },
        game('COIN FLIP', `WIN ×${GAMBLE.coinPayout}`, `Call heads or tails. Right: ${formatMoney(stake * GAMBLE.coinPayout)} back. Wrong: lose ${formatMoney(stake)}.`, () => startCoin(stake)),
        game('RIDE THE BUS', `WIN ×${GAMBLE.busPayout}`, `Red or black, odd or even, higher or lower, then the suit. All four right: ${formatMoney(stake * GAMBLE.busPayout)} back.`, () => startBus(stake)),
      ),
      h('div', { class: 'fx-gamble__foot' },
        btn('MAYBE LATER', () => close(), 'fx-modal__cancel fx-gamble__alt'),
        btn('NOT TONIGHT', () => { mode = 'done'; close(); }, 'fx-modal__cancel'),
      ),
    );
    focusFirst();
  }

  // ── Result footer (shared) ──────────────────────────────────────────
  function finish(won: boolean, stake: number, payout: number, line: string): HTMLElement {
    mode = 'done';
    if (won) { payWager(state, stake, payout); gameAudio.coinWin(); } else gameAudio.coinLose();
    const res = h('div', { class: `fx-gamble__result ${won ? 'is-win' : 'is-lose'}`, aria: { live: 'assertive' } },
      h('b', {}, won ? `YOU WIN ${formatMoney(stake * payout)}` : `YOU LOSE ${formatMoney(stake)}`),
      h('span', {}, line),
    );
    const done = btn('DONE', () => close(), 'fx-modal__cancel');
    window.setTimeout(() => done.focus(), 30);
    return h('div', { class: 'fx-gamble__end' }, res, done);
  }

  // ── Coin flip ───────────────────────────────────────────────────────
  function startCoin(stake: number): void {
    const coin = h('div', { class: 'fx-coin3d', aria: { hidden: 'true' } },
      h('div', { class: 'fx-coin3d__face fx-coin3d__face--h' }, 'H'),
      h('div', { class: 'fx-coin3d__face fx-coin3d__face--t' }, 'T'),
    );
    const prompt = h('p', { class: 'fx-gamble__prompt' }, `STAKE ${formatMoney(stake)} · CALL IT`);
    const call = (side: CoinSide) => async () => {
      if (mode !== 'open') return;
      if (!placeStake(state, stake)) { intro(); return; }
      mode = 'playing';
      picks.querySelectorAll('button').forEach((b) => ((b as HTMLButtonElement).disabled = true));
      const result = flipCoin();
      prompt.textContent = `YOU CALLED ${side.toUpperCase()}…`;
      gameAudio.coinSpin();
      coin.classList.add(result === 'heads' ? 'is-spin-h' : 'is-spin-t');
      await wait(1300);
      const won = result === side;
      prompt.textContent = `${result.toUpperCase()}!`;
      body.appendChild(finish(won, stake, GAMBLE.coinPayout,
        won ? '"Well called." He slides the chips across.' : '"Better luck next time." He pockets your stake.'));
    };
    const picks = h('div', { class: 'fx-gamble__picks' },
      btn('HEADS', call('heads')), btn('TAILS', call('tails')));
    body.replaceChildren(h('div', { class: 'fx-gamble__stage' }, coin), prompt, picks);
    focusFirst();
  }

  // ── Ride the Bus ────────────────────────────────────────────────────
  function startBus(stake: number): void {
    if (!placeStake(state, stake)) { intro(); return; }
    mode = 'playing';
    const game = new RideTheBus();
    const slots = game.cards.map((c, i) => {
      const el = playingCard(c);
      return h('div', { class: 'fx-bus__slot' }, el, h('span', { class: 'fx-bus__label' }, BUS_STEPS[i]!.short));
    });
    const prompt = h('p', { class: 'fx-gamble__prompt', aria: { live: 'polite' } }, '');
    const picks = h('div', { class: 'fx-gamble__picks' });
    body.replaceChildren(
      h('p', {}, `Stake ${formatMoney(stake)} is on the table. Get all four right for ${formatMoney(stake * GAMBLE.busPayout)}.`),
      h('div', { class: 'fx-bus' }, ...slots),
      prompt,
      picks,
    );

    const ask = (): void => {
      const s = game.step as 0 | 1 | 2 | 3;
      prompt.textContent = `CARD ${s + 1} OF 4 · ${BUS_STEPS[s]!.label}`;
      slots.forEach((el, i) => el.classList.toggle('is-current', i === s));
      const opts: [string, BusGuess][] =
        s === 0 ? [['RED', { step: 0, pick: 'red' }], ['BLACK', { step: 0, pick: 'black' }]]
        : s === 1 ? [['ODD', { step: 1, pick: 'odd' }], ['EVEN', { step: 1, pick: 'even' }]]
        : s === 2 ? [['HIGHER', { step: 2, pick: 'higher' }], ['LOWER', { step: 2, pick: 'lower' }]]
        : SUITS.map((suit) => [SUIT_SYMBOL[suit] + ' ' + suit.toUpperCase(), { step: 3, pick: suit }] as [string, BusGuess]);
      picks.replaceChildren(...opts.map(([label, g]) => {
        const b = btn(label, () => void answer(g));
        if (g.step === 3) b.classList.add(g.pick === 'Hearts' || g.pick === 'Diamonds' ? 'is-red' : 'is-black');
        if (g.step === 0) b.classList.add(g.pick === 'red' ? 'is-red' : 'is-black');
        return b;
      }));
      focusFirst();
    };

    const answer = async (g: BusGuess): Promise<void> => {
      picks.querySelectorAll('button').forEach((b) => ((b as HTMLButtonElement).disabled = true));
      const { correct, card } = game.guess(g);
      const slot = slots[g.step]!;
      const pc = slot.querySelector('.fx-pcard')!;
      pc.classList.add('is-up');
      pc.setAttribute('aria-label', `${card.rank} of ${card.suit}`);
      gameAudio.purchase();
      await wait(450);
      slot.classList.add(correct ? 'is-right' : 'is-wrong');
      if (!correct) {
        prompt.textContent = `${card.rank}${SUIT_SYMBOL[card.suit]} — WRONG.`;
        picks.replaceChildren();
        // Show the cards you didn't reach, for the "so close" feeling.
        await wait(250);
        slots.forEach((el) => el.querySelector('.fx-pcard')!.classList.add('is-up'));
        body.appendChild(finish(false, stake, GAMBLE.busPayout, `"Off the bus at card ${g.step + 1}." He gathers the cards.`));
        return;
      }
      if (game.won) {
        prompt.textContent = 'ALL FOUR! YOU RODE THE BUS.';
        picks.replaceChildren();
        body.appendChild(finish(true, stake, GAMBLE.busPayout, '"Four for four. I don\'t see that often."'));
        return;
      }
      await wait(250);
      ask();
    };
    ask();
  }

  intro();
  return backdrop;
}

/** A face-down card that flips (add .is-up) to show its face. */
function playingCard(c: Card): HTMLElement {
  const sym = SUIT_SYMBOL[c.suit];
  return h('div', { class: `fx-pcard ${c.isRed ? 'is-red' : 'is-black'}`, aria: { label: 'Face-down card' } },
    h('div', { class: 'fx-pcard__inner' },
      h('div', { class: 'fx-pcard__back' }),
      h('div', { class: 'fx-pcard__face' },
        h('span', { class: 'fx-pcard__corner' }, c.rank, h('br'), sym),
        h('span', { class: 'fx-pcard__suit' }, sym),
        h('span', { class: 'fx-pcard__corner fx-pcard__corner--br' }, c.rank, h('br'), sym),
      ),
    ),
  );
}
