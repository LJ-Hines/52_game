/**
 * VisitorModals: what you see when you click a paying visitor (the High
 * Roller has his own, GamblerModal.ts).
 *
 *   Cash Prize      a wheel that pays back a multiple of what you paid
 *   The Shuffler    two wheels: a bonus on manual shuffles × how long
 *   The Card Shark  follow the queen, then take the money or go again
 *   Fortune Teller  turn one of three cards: that hand pays more for a while
 *   The Investor    hand over a stake; later, open the case he brings back
 *
 * Prices and prizes are in game/offers.ts (Cash Prize's in visitors.ts).
 */
import type { GameState } from '../game/state';
import { Card } from '../core/Card';
import {
  PRIZE, GAMBLE, feeFor, stakeFor, placeStake, payWager, spinPrizeWheel, VISITOR_NAMES, type Stake, type VisitorKind,
} from '../game/visitors';
import {
  SHUFFLER, SHARK, FORTUNE, INVESTOR, recentPay, spinShuffler, startBoost,
  dealFortunes, cardMult, startFortune, startInvestment, collectInvestment,
} from '../game/offers';
import { gameAudio } from '../game/gameAudio';
import { formatMoney, formatShort } from '../utils/format';
import { h } from '../utils/dom';
import { faceMult } from '../game/talentFx';
import { boxTag } from './tagBox';
import { playingCard } from './playingCard';
import { prizeWheel } from './prizeWheel';
import { visitorWindow, type VisitorWindow } from './visitorWindow';

export type DealKind = Exclude<VisitorKind, 'gambler' | 'applicant_floor' | 'applicant_pit' | 'applicant_casino'>;

interface Deal { state: GameState; win: VisitorWindow; reduced: boolean }

const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));
const pct = (f: number): string => `${Math.round(f * 100)}%`;
const clock = (ms: number): string => (ms < 60_000 ? `${Math.round(ms / 1000)} SEC` : `${+(ms / 60_000).toFixed(1)} MIN`);
const quote = (text: string): HTMLElement => h('p', {}, text);
const prompt = (text: string): HTMLElement => h('p', { class: 'fx-gamble__prompt', aria: { live: 'polite' } }, text);

/** "about 40 shuffles' pay", once the game has seen a few shuffles. */
function inShuffles(fee: number): string {
  const pay = recentPay();
  if (pay <= 0) return '';
  const n = fee / pay;
  return n < 1 ? 'less than one shuffle\'s pay' : `about ${formatShort(Math.round(n))} shuffle${Math.round(n) === 1 ? '\'s' : 's\''} pay`;
}

/** "YOU PUT IN $5 · THE HOUSE MAKES IT $20", or just the price when it doesn't.
 *  With a hoard of cash the stake is the most the house takes, not the share. */
export const putIn = (s: Stake, share: number, cash: number): string => {
  if (s.value > s.paid) return `YOU PUT IN ${formatMoney(s.paid)} · THE HOUSE MAKES IT ${formatMoney(s.value)}`;
  const capped = s.paid < Math.floor(cash * share);
  return `YOU PUT IN ${formatMoney(s.paid)} (${capped ? 'HOUSE LIMIT' : `${pct(share)} OF YOUR CASH`})`;
};

const tooPoor = (fee: number): boolean => fee < GAMBLE.minStake;

// ───────────────────────── Cash Prize ─────────────────────────

function prize(d: Deal): void {
  const { state, win } = d;
  const stake = stakeFor(state, PRIZE.feeFraction, 'prize');
  const { paid: fee, value } = stake;
  const broke = tooPoor(fee);
  const best = Math.max(...PRIZE.wheel);
  const label = (m: number): string => '$' + formatShort(value * m);
  const wheel = prizeWheel(PRIZE.wheel.map(label), { top: label(best), hub: '$' });
  const line = prompt(broke ? 'NOT ENOUGH CASH TO PLAY'
    : `${putIn(stake, PRIZE.feeFraction, state.cash)} · WIN UP TO ${formatMoney(value * best)}`);
  const spin = win.btn('SPIN THE WHEEL', () => void go());
  const foot = win.foot();
  spin.disabled = broke;
  win.body.replaceChildren(
    quote(broke
      ? `"Come back with a little more in your pocket!" (Spins cost at least ${formatMoney(GAMBLE.minStake)}.)`
      : '"Step right up! A slice of your cash buys a spin, the house tops it up, and every slice pays out. Who\'s feeling lucky?"'),
    wheel.el, line, h('div', { class: 'fx-gamble__picks' }, spin), foot,
  );
  win.focusFirst();

  async function go(): Promise<void> {
    if (win.mode !== 'open') return;
    if (!placeStake(state, fee, 'prize')) { prize(d); return; }
    win.mode = 'playing';
    spin.remove();
    foot.remove();
    line.textContent = 'SPINNING…';
    gameAudio.coinSpin();
    const idx = spinPrizeWheel();
    await wheel.spinTo(idx, d.reduced ? 150 : 3600);
    const mult = PRIZE.wheel[idx]!;
    const won = payWager(state, stake, mult);
    if (won >= fee) gameAudio.coinWin(); else gameAudio.coinLose();
    line.textContent = `×${mult} SLICE`;
    const profit = won - fee;
    win.body.appendChild(win.result(profit >= 0, `YOU WIN ${formatMoney(won)}`,
      profit > 0 ? `That's ${formatMoney(profit)} more than you paid. "We have a winner!"`
        : profit === 0 ? 'Your money back. "Nobody leaves empty-handed!"'
        : `Paid ${formatMoney(fee)}. "Better luck on the next spin!"`));
  }
}

// ───────────────────────── The Shuffler ─────────────────────────

function shuffler(d: Deal, onWon: (restart: () => void) => void): void {
  const { state, win } = d;
  const fee = feeFor(state, SHUFFLER.feeFraction);
  const broke = tooPoor(fee);
  const bonusLabel = (b: number): string => `+${pct(b)}`;
  const secs = (ms: number): string => (ms < 60_000 ? `${ms / 1000}S` : `${ms / 60_000}M`);
  // Each prize is on the wheel twice, so it spins like a proper wheel.
  const pays = SHUFFLER.bonuses.map((b) => b * faceMult(state, 'shuffler'));
  const bonuses = [...pays, ...pays];
  const lengths = [...SHUFFLER.lengthsMs, ...SHUFFLER.lengthsMs];
  const w1 = prizeWheel(bonuses.map(bonusLabel), { top: bonusLabel(Math.max(...bonuses)), small: true, hub: '%' });
  const w2 = prizeWheel(lengths.map(secs), { top: secs(Math.max(...lengths)), small: true, hub: '◷' });
  const won1 = h('span', { class: 'fx-wheels__won' }, '?');
  const won2 = h('span', { class: 'fx-wheels__won' }, '?');
  const worth = inShuffles(fee);
  const line = prompt(broke ? 'NOT ENOUGH CASH TO PLAY' : `PAY ${formatMoney(fee)}${worth ? ` · ${worth.toUpperCase()}` : ''}`);
  const spin = win.btn('SPIN BOTH WHEELS', () => void go());
  const foot = win.foot();
  spin.disabled = broke;
  win.body.replaceChildren(
    quote(broke
      ? `"No cash, no tricks." (He wants at least ${formatMoney(GAMBLE.minStake)}.)`
      : '"A small fee, and I\'ll put some magic in those hands. How much, and for how long? Ask the wheels." Only shuffles you make yourself get the bonus.'),
    h('div', { class: 'fx-wheels' },
      h('div', { class: 'fx-tagbox' }, boxTag('SHUFFLES PAY'), w1.el, won1),
      h('div', { class: 'fx-tagbox fx-tagbox--mint' }, boxTag('FOR'), w2.el, won2),
    ),
    line, h('div', { class: 'fx-gamble__picks' }, spin), foot,
  );
  win.focusFirst();

  async function go(): Promise<void> {
    if (win.mode !== 'open') return;
    if (!placeStake(state, fee, 'shuffler')) { shuffler(d, onWon); return; }
    win.mode = 'playing';
    spin.remove();
    foot.remove();
    line.textContent = 'SPINNING…';
    const r = spinShuffler();
    const bonus = pays[r.bonus]!;
    const ms = SHUFFLER.lengthsMs[r.length]!;
    // Land on either of the prize's two slices.
    const either = (i: number, n: number): number => i + (Math.random() < 0.5 ? n : 0);
    gameAudio.coinSpin();
    const spins = [
      w1.spinTo(either(r.bonus, SHUFFLER.bonuses.length), d.reduced ? 150 : 2600).then(() => {
        won1.textContent = bonusLabel(bonus);
        gameAudio.purchase();
      }),
      w2.spinTo(either(r.length, SHUFFLER.lengthsMs.length), d.reduced ? 300 : 4000).then(() => { won2.textContent = clock(ms); }),
    ];
    await Promise.all(spins);
    // Running from now, and started afresh when the window closes.
    startBoost(state, bonus, ms, fee);
    onWon(() => startBoost(state, bonus, ms, fee));
    gameAudio.coinWin();
    line.remove();
    win.body.appendChild(win.result(true, `${bonusLabel(bonus)} FOR ${clock(ms)}`,
      'It starts when you close this. Get shuffling!', 'START SHUFFLING'));
  }
}

// ───────────────────────── The Card Shark ─────────────────────────

function shark(d: Deal): void {
  const { state, win } = d;
  const stake = stakeFor(state, SHARK.feeFraction, 'shark');
  const { paid: fee, value } = stake;
  const broke = tooPoor(fee);
  const { rounds } = SHARK;
  const ladder = h('div', { class: 'fx-monte__ladder' }, ...rounds.map((r, i) =>
    h('span', {}, h('b', {}, `ROUND ${i + 1}`), formatMoney(value * r.payout))));

  const queen = new Card('Hearts', 'Q');
  const faces = [new Card('Spades', '7'), queen, new Card('Clubs', '4')];
  /** Which slot (0 left … 2 right) each card is in. */
  const slot = [0, 1, 2];
  const cards = faces.map((c, i) => {
    const el = h('button', { class: 'fx-monte__card', type: 'button', disabled: true, onClick: () => picked?.(i) }, playingCard(c));
    return el;
  });
  let picked: ((i: number) => void) | null = null;
  const x = (s: number): string => `translateX(calc(${s - 1} * var(--step)))`;
  const place = (): void => cards.forEach((el, i) => { el.style.transform = x(slot[i]!); });
  const flip = (el: HTMLElement, up: boolean): void => { el.querySelector('.fx-pcard')!.classList.toggle('is-up', up); };
  place();
  flip(cards[1]!, true);

  const line = prompt(broke ? 'NOT ENOUGH CASH TO PLAY' : putIn(stake, SHARK.feeFraction, state.cash));
  const picks = h('div', { class: 'fx-gamble__picks' });
  const deal = win.btn('DEAL ME IN', () => {
    if (win.mode !== 'open') return;
    if (!placeStake(state, fee, 'shark')) { shark(d); return; }
    win.mode = 'playing';
    foot.remove();
    void round(0);
  });
  const foot = win.foot();
  deal.disabled = broke;
  picks.append(deal);
  win.body.replaceChildren(
    quote(broke
      ? `"I don't deal for pennies, darling." (She wants at least ${formatMoney(GAMBLE.minStake)}.)`
      : '"Keep your eye on the queen. Find her and you\'re paid. Then stop, or let me go faster for more. Lose her and it\'s all mine."'),
    ladder,
    h('div', { class: 'fx-monte', role: 'group', aria: { label: 'Three cards' } }, ...cards),
    line, picks, foot,
  );
  win.focusFirst();

  /** Two cards trade places, one passing in front of the other. */
  async function swap(a: number, b: number, ms: number): Promise<void> {
    const move = (i: number, to: number, lift: number): Promise<unknown> => {
      const from = x(slot[i]!), end = x(to);
      const mid = `translateX(calc(${(slot[i]! + to) / 2 - 1} * var(--step))) translateY(${lift}px)`;
      cards[i]!.style.zIndex = lift > 0 ? '2' : '1';
      return cards[i]!.animate([{ transform: from }, { transform: mid }, { transform: end }], { duration: ms, easing: 'ease-in-out' }).finished;
    };
    const [sa, sb] = [slot[a]!, slot[b]!];
    const moves = [move(a, sb, 16), move(b, sa, -16)];
    slot[a] = sb; slot[b] = sa;
    place();
    await Promise.all(moves);
  }

  async function round(n: number): Promise<void> {
    const r = rounds[n]!;
    [...ladder.children].forEach((el, i) => el.classList.toggle('is-on', i === n));
    picks.replaceChildren();
    line.textContent = `ROUND ${n + 1} OF ${rounds.length} · THERE SHE IS`;
    cards.forEach((el, i) => { flip(el, i === 1); el.classList.remove('is-right', 'is-wrong'); });
    await wait(n === 0 ? 700 : 1100);
    flip(cards[1]!, false);
    await wait(550);
    line.textContent = 'WATCH THE QUEEN…';
    let last = -1;
    for (let i = 0; i < r.swaps; i++) {
      // The odd one out: never the same pair twice running.
      let out: number;
      do out = Math.floor(Math.random() * 3); while (out === last);
      last = out;
      const [a, b] = [0, 1, 2].filter((k) => slot[k] !== out) as [number, number];
      gameAudio.coinTick();
      await swap(a, b, r.swapMs);
      await wait(r.swapMs * 0.15);
    }
    line.textContent = 'WHERE IS SHE?';
    cards.forEach((el, i) => {
      el.disabled = false;
      el.setAttribute('aria-label', ['Left', 'Middle', 'Right'][slot[i]!]! + ' card');
    });
    const i = await new Promise<number>((res) => { picked = res; });
    picked = null;
    cards.forEach((el) => { el.disabled = true; });
    flip(cards[i]!, true);
    await wait(450);
    const right = i === 1;
    cards[i]!.classList.add(right ? 'is-right' : 'is-wrong');
    if (!right) {
      flip(cards[1]!, true);
      gameAudio.coinLose();
      line.textContent = 'NOT HER.';
      win.body.appendChild(win.result(false, `YOU LOSE ${formatMoney(fee)}`, '"So close. She does that to people."'));
      return;
    }
    const pot = value * r.payout;
    const take = (): void => {
      if (win.mode !== 'playing') return;
      payWager(state, stake, r.payout);
      gameAudio.coinWin();
      picks.replaceChildren();
      win.body.appendChild(win.result(true, `YOU WIN ${formatMoney(pot)}`,
        n === rounds.length - 1 ? '"Three for three. Remind me never to play you again."' : '"Quit while you\'re ahead. Smart."'));
    };
    if (n === rounds.length - 1) { line.textContent = 'FOUND HER THREE TIMES!'; take(); return; }
    gameAudio.purchase();
    line.textContent = 'FOUND HER! STOP HERE, OR GO FASTER?';
    picks.replaceChildren(
      win.btn(`TAKE ${formatMoney(pot)}`, take),
      win.btn(`GO FOR ${formatMoney(value * rounds[n + 1]!.payout)}`, () => void round(n + 1)),
    );
    win.focusFirst();
  }
}

// ───────────────────────── Fortune Teller ─────────────────────────

function fortune(d: Deal, onWon: (restart: () => void) => void): void {
  const { state, win } = d;
  const fee = feeFor(state, FORTUNE.feeFraction);
  const broke = tooPoor(fee);
  const dealt = dealFortunes();
  const mults = dealt.map((id) => Math.round(cardMult(id) * faceMult(state, 'fortune') * 2) / 2);
  const cards = dealt.map((id, i) => {
    const c = FORTUNE.cards[id]!;
    return h('button', {
      class: 'fx-tarot', type: 'button', disabled: broke, aria: { label: `Face-down card ${i + 1}` }, onClick: () => void turn(i),
    }, h('span', { class: 'fx-tarot__inner' },
      h('span', { class: 'fx-tarot__back', aria: { hidden: 'true' } }, '☾'),
      h('span', { class: 'fx-tarot__face' }, h('b', {}, c.name), h('i', {}, `×${mults[i]!}`), h('span', {}, c.hand.toUpperCase())),
    ));
  });
  const worth = inShuffles(fee);
  const line = prompt(broke ? 'NOT ENOUGH CASH TO PLAY' : `PAY ${formatMoney(fee)}${worth ? ` · ${worth.toUpperCase()}` : ''} · PICK A CARD`);
  const foot = win.foot();
  win.body.replaceChildren(
    quote(broke
      ? `"The spirits don't work for free." (She wants at least ${formatMoney(GAMBLE.minStake)}.)`
      : `"Cross my palm and turn a card. The hand it names will shine for you." That hand pays many times more on every table for ${clock(FORTUNE.lengthMs).toLowerCase()}, by hand or on Auto.`),
    h('div', { class: 'fx-tarots' }, ...cards), line, foot,
  );
  win.focusFirst();

  async function turn(i: number): Promise<void> {
    if (win.mode !== 'open') return;
    if (!placeStake(state, fee, 'fortune')) { fortune(d, onWon); return; }
    win.mode = 'playing';
    foot.remove();
    cards.forEach((el) => { el.disabled = true; });
    line.textContent = 'THE CARD TURNS…';
    gameAudio.coinSpin();
    cards[i]!.classList.add('is-up', 'is-picked');
    const card = FORTUNE.cards[dealt[i]!]!;
    const mult = mults[i]!;
    cards[i]!.setAttribute('aria-label', `${card.name}: ${card.hand} pays ×${mult}`);
    // Running from now, and started afresh when the window closes.
    startFortune(state, dealt[i]!, mult, fee);
    onWon(() => startFortune(state, dealt[i]!, mult, fee));
    await wait(d.reduced ? 100 : 900);
    cards.forEach((el) => el.classList.add('is-up'));
    gameAudio.coinWin();
    line.remove();
    win.body.appendChild(win.result(true, `${card.plural.toUpperCase()} PAY ×${mult}`,
      `For ${clock(FORTUNE.lengthMs).toLowerCase()} on every table, starting when you close this.`, 'SO BE IT'));
  }
}

// ───────────────────────── The Investor ─────────────────────────

let stakeChoice: number = INVESTOR.stakeFractions[0];

function investor(d: Deal): void {
  const { state, win } = d;
  if (state.offers.invest) { investorBack(d); return; }
  const stake = stakeFor(state, stakeChoice, 'investor');
  const fee = stake.paid;
  const { stakeFractions, returns } = INVESTOR;
  const broke = tooPoor(stakeFor(state, stakeFractions[stakeFractions.length - 1]!, 'investor').paid);
  const mults = returns.map((r) => r.mult);
  const away = clock(INVESTOR.awayMs).toLowerCase().replace('min', 'minutes');
  const go = win.btn(`HAND OVER ${formatMoney(fee)}`, () => {
    if (win.mode !== 'open') return;
    if (!placeStake(state, fee, 'investor')) { investor(d); return; }
    startInvestment(state, stake);
    win.body.replaceChildren(win.result(true, `${formatMoney(fee)} INVESTED`,
      `"Pleasure doing business." He's back in about ${away}, even if you close the game.`));
  });
  go.disabled = tooPoor(fee);
  win.body.replaceChildren(
    quote(broke
      ? `"Call me when you have some capital." (He wants at least ${formatMoney(GAMBLE.minStake)}.)`
      : `"I have a sure thing. Well, nearly sure. Give me ${away} with your money." He brings back anything from ×${Math.min(...mults)} to ×${Math.max(...mults)} of the stake, and it's usually a profit.`),
    h('div', { class: 'fx-gamble__stakes', role: 'radiogroup', aria: { label: 'How much to invest' } },
      ...stakeFractions.map((f) => {
        const amt = stakeFor(state, f, 'investor').paid;
        const b = win.btn('', () => { stakeChoice = f; investor(d); }, `fx-gamble__stake${f === stakeChoice ? ' is-on' : ''}`);
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(f === stakeChoice));
        b.disabled = tooPoor(amt);
        b.append(h('b', {}, pct(f)), h('span', {}, formatMoney(amt)));
        return b;
      })),
    prompt(putIn(stake, stakeChoice, state.cash)),
    prompt('YOU CAN\'T SPEND IT WHILE HE\'S OUT · CASHING OUT LOSES IT'),
    h('div', { class: 'fx-gamble__picks' }, go),
    win.foot(),
  );
}

/** He's back: open the case. */
function investorBack(d: Deal): void {
  const { state, win } = d;
  const { paid } = state.offers.invest!;
  const box = h('div', { class: 'fx-case-shut', aria: { hidden: 'true' } }, h('span', {}, '$'));
  const line = prompt(`YOU GAVE HIM ${formatMoney(paid)}`);
  const open = win.btn('OPEN THE CASE', () => void go());
  win.body.replaceChildren(
    quote('He sets the case down on the table and gives nothing away. "Go on. Have a look."'),
    box, line, h('div', { class: 'fx-gamble__picks' }, open),
  );
  win.focusFirst();

  async function go(): Promise<void> {
    if (win.mode !== 'open') return;
    win.mode = 'playing';
    open.remove();
    box.classList.add('is-shaking');
    gameAudio.coinSpin();
    await wait(d.reduced ? 100 : 1100);
    const r = collectInvestment(state);
    if (!r) { win.mode = 'done'; win.close(); return; }
    const profit = r.back - r.put;
    if (profit >= 0) gameAudio.coinWin(); else gameAudio.coinLose();
    box.classList.remove('is-shaking');
    box.classList.add('is-open');
    line.textContent = `×${r.mult}`;
    win.body.appendChild(win.result(profit >= 0, `${formatMoney(r.back)} BACK`,
      profit === 0 ? 'Your money back, to the dollar. "Quiet day at the office."'
        : profit > 0 ? `That's ${formatMoney(profit)} profit. "${r.mult >= 2.5 ? 'I told you it was a sure thing!' : 'Steady money. My favourite kind.'}"`
        : `${formatMoney(-profit)} down. "${r.mult <= 0.5 ? 'We do not speak of this.' : 'The market was in a mood.'}"`));
  }
}

const ICONS: Record<DealKind, string> = { prize: '✦', shuffler: '⚡', shark: '♥', fortune: '☾', investor: '$' };

export function VisitorModal({ state, kind, onClose }: { state: GameState; kind: DealKind; onClose?: () => void }): HTMLElement {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let onClosing: (() => void) | null = null;
  const win = visitorWindow({
    state, id: kind, title: VISITOR_NAMES[kind].toUpperCase(), icon: ICONS[kind],
    beforeClose: () => onClosing?.(), onClose,
  });
  const d: Deal = { state, win, reduced };
  if (kind === 'prize') prize(d);
  else if (kind === 'shuffler') shuffler(d, (restart) => { onClosing = restart; });
  else if (kind === 'shark') shark(d);
  else if (kind === 'fortune') fortune(d, (restart) => { onClosing = restart; });
  else investor(d);
  return win.el;
}
