/**
 * RoyalFlushCelebration — full-screen parties for the big milestones:
 *   • the player's FIRST Royal Flush ever, and
 *   • completing the Hands collection (every unique poker hand found).
 * Both share one layout. A white-gold flash, a screen shake, spinning light
 * rays, the five cards slamming down one by one, a counting $1M bounty
 * and a canvas of confetti, chips and suit pips.
 *
 * The collection's party is started by ui/CollectionFinish.ts.
 *
 * Royal Flush trigger: the `royal_flush` achievement claiming tier 1 (that only
 * happens once per save — achievement tiers survive cash-outs). The suit
 * comes from the `handDiscovered` event fired earlier in the same shuffle.
 */
import type { GameState } from '../game/state';
import type { Suit } from '../core/types';
import { decodeHand, HAND_TOTALS, TRACKED_HANDS } from '../game/handCollection';
import type { HandType } from '../core/types';
import { roundChips } from '../game/angelPrestige';
import { openMoreTables } from '../game/mysteries';
import { payTablesUnlocked } from '../game/payTables';
import { cueNow } from '../game/gameAudio';
import type { CueId } from '../game/cues';
import { h } from '../utils/dom';
import { helpFirst, helpOpen } from './helpFirst';

/** Dispatch on `document` to preview the celebration (dev button). */
export const ROYAL_CELEBRATE_EVENT = '52:royal-celebrate';

const SUIT_GLYPH: Record<Suit, string> = { Spades: '♠', Hearts: '♥', Diamonds: '♦', Clubs: '♣' };
const RED: ReadonlySet<Suit> = new Set<Suit>(['Hearts', 'Diamonds']);
const RANKS = ['10', 'J', 'Q', 'K', 'A'] as const;
const BOUNTY = 1_000_000;
const AUTO_CLOSE_MS = 10_000;

let open = false;
/** Parties waiting for another one, or for help, to finish. */
const queue: CelebrationOpts[] = [];
let queueTimer = 0;

export function attachRoyalFlushCelebration(state: GameState): void {
  let lastSuit: Suit = 'Spades';
  state.events.on('handDiscovered', (ev) => {
    if (ev.type === 'Royal Flush') {
      const s = decodeHand(ev.index)[0]?.suit;
      if (s) lastSuit = s;
    }
  });
  state.events.on('achievement', (ev) => {
    if (ev.id === 'royal_flush' && ev.tier === 1) showRoyalFlushCelebration(lastSuit);
  });
  document.addEventListener(ROYAL_CELEBRATE_EVENT, (e) => {
    const suit = (e as CustomEvent<{ suit?: Suit }>).detail?.suit;
    showRoyalFlushCelebration(suit ?? lastSuit);
  });
}

export function showRoyalFlushCelebration(suit: Suit = 'Spades'): void {
  const glyph = SUIT_GLYPH[suit];
  const red = RED.has(suit);
  showCelebration({
    kicker: '★ FIRST EVER ★',
    title: 'ROYAL FLUSH',
    centerpiece: h('div', { class: 'rf-cel__cards' },
      ...RANKS.map((r, i) => h('div', {
        class: 'rf-cel__card' + (red ? ' is-red' : ''),
        style: { '--i': String(i), '--tilt': `${(i - 2) * 7}deg`, '--lift': `${Math.abs(i - 2) * 10}px` },
      },
        h('span', { class: 'rf-cel__corner' }, r, h('i', {}, glyph)),
        h('span', { class: 'rf-cel__pip' }, glyph),
        h('span', { class: 'rf-cel__corner rf-cel__corner--br' }, r, h('i', {}, glyph)),
      )),
    ),
    sub: `${glyph} 10 · J · Q · K · A of ${suit} ${glyph}`,
    counterLabel: 'BOUNTY', counterTo: BOUNTY, counterPrefix: '+$',
    footnote: 'Odds per 5-card window: about 1 in 650,000',
    ariaLabel: `Royal Flush in ${suit}! First ever. Plus one million dollars bounty.`,
    redConfetti: red,
    sound: 'royal',
  });
}

/** Every unique poker hand in the Hands collection has been found. */
export function showCollectionCelebration(state: GameState, onGone?: () => void): void {
  const lap = state.collectionLaps;
  const first = lap <= 1;
  const point = payTablesUnlocked(state);
  const chips = roundChips(state.runRounds, state.angel.cashOuts ?? 0);
  const short = state.handsComplete && state.tablesShort ? openMoreTables(state) : '';
  const extras = [
    chips ? `+${chips} PLATINUM` : '',
    first ? (short ? `${short.toUpperCase()} TO CASH OUT` : 'CASHING OUT UNLOCKED') : '1 HAND TO MASTER',
    !first && point ? '+1 PAY TABLE POINT' : '',
  ].filter(Boolean).join(' · ');
  const total = TRACKED_HANDS.reduce((n, t) => n + HAND_TOTALS[t], 0);
  showCelebration({
    kicker: '★ EVERY HAND FOUND ★',
    title: first ? 'COLLECTION COMPLETE' : `ROUND ${state.runRounds} COMPLETE`,
    titleClass: 'is-long',
    centerpiece: h('div', { class: 'rf-cel__tiles' },
      ...TRACKED_HANDS.map((t, i) => h('div', {
        class: 'rf-cel__tile', style: { '--i': String(i) },
      },
        h('span', { class: 'rf-cel__tile-emblem' }, HAND_EMBLEM[t] ?? '★'),
        h('span', { class: 'rf-cel__tile-name' }, t),
        h('span', { class: 'rf-cel__tile-count' }, HAND_TOTALS[t].toLocaleString('en-US')),
      )),
    ),
    sub: first ? 'Every one of the 9 hand types, in every possible combination.' : `You have found every hand ${lap} times now. ${short ? `${short} and you can cash out this run.` : !state.runComplete ? `Find them ${state.roundsNeeded - state.runRounds === 1 ? 'once' : `${state.roundsNeeded - state.runRounds} times`} more and you can cash out this run.` : state.nextRoundChips ? 'Cash out, or find them again for 1 more platinum.' : 'Cash out whenever you like.'}`,
    counterLabel: 'UNIQUE HANDS', counterTo: total, counterPrefix: '',
    footnote: `♛ ${extras}`,
    unlock: true,
    ariaLabel: first
      ? `Collection complete! All ${total.toLocaleString('en-US')} unique poker hands found. ${short ? `${short} to cash out.` : 'Cashing out is unlocked.'}`
      : `Round ${state.runRounds} complete! ${state.runComplete ? 'You can cash out this run, and you' : 'You'} have a hand to master.`,
    onGone,
    prompt: true,
    redConfetti: true,
    sound: 'royal',
  });
}

/** A reward box paid out the Pit Boss's jackpot. */
export function showJackpotCelebration(amount: number): void {
  showCelebration({
    kicker: '★ PIT BOSS REWARD BOX ★',
    title: 'JACKPOT!',
    centerpiece: h('div', { class: 'rf-cel__coins', aria: { hidden: 'true' } },
      ...[0, 1, 2, 3, 4].map((i) => h('span', { class: 'rf-cel__coin', style: { '--i': String(i) } }, '$'))),
    sub: 'The whole meter is yours. It starts building again from zero.',
    counterLabel: 'PAID OUT', counterTo: amount, counterPrefix: '+$',
    footnote: '1 reward box in 10 holds the jackpot.',
    ariaLabel: `Jackpot! Plus ${Math.floor(amount).toLocaleString('en-US')} dollars.`,
    prompt: true,
    redConfetti: false,
    sound: 'jackpot',
  });
}

const HAND_EMBLEM: Partial<Record<HandType, string>> = {
  'Royal Flush': '♛', 'Straight Flush': '★', 'Four of a Kind': '4', 'Full House': '⌂',
  'Flush': '♦', 'Straight': '⇒', 'Three of a Kind': '3', 'Two Pair': '2P', 'One Pair': 'P',
};

interface CelebrationOpts {
  kicker: string;
  title: string;
  titleClass?: string;
  centerpiece: HTMLElement;
  sub: string;
  counterLabel: string;
  counterTo: number;
  counterPrefix: string;
  footnote: string;
  /** The footnote is news: show it as a gold plate. */
  unlock?: boolean;
  ariaLabel: string;
  redConfetti: boolean;
  sound: CueId;
  /** Follows from what the player just did, or leads into a walkthrough itself:
   *  only waits for help that's already open. */
  prompt?: boolean;
  /** Runs once the party has cleared. */
  onGone?: () => void;
}

const mayStart = (o: CelebrationOpts): boolean => !open && !(o.prompt ? helpOpen() : helpFirst());

function wait(o: CelebrationOpts): void {
  // Once-only parties are never dropped, and go ahead of jackpots.
  if (o.sound === 'royal') queue.unshift(o);
  else if (queue.length < 2) queue.push(o);
  queueTimer ||= window.setInterval(() => {
    const at = queue.findIndex(mayStart);
    if (at >= 0) showCelebration(queue.splice(at, 1)[0]!);
    if (!queue.length) { window.clearInterval(queueTimer); queueTimer = 0; }
  }, 200);
}

function showCelebration(o: CelebrationOpts): void {
  if (!mayStart(o)) { wait(o); return; }
  open = true;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const canvas = h('canvas', { class: 'rf-cel__confetti' }) as HTMLCanvasElement;
  const amount = h('div', { class: 'rf-cel__amount' }, o.counterPrefix + '0');
  const hint = h('div', { class: 'rf-cel__hint' }, 'CLICK ANYWHERE TO CONTINUE');
  const root = h('div', {
    class: 'rf-cel' + (reduced ? ' is-reduced' : ''),
    role: 'dialog',
    aria: { label: o.ariaLabel, modal: 'true' },
  },
    h('div', { class: 'rf-cel__flash' }),
    h('div', { class: 'rf-cel__rays' }),
    h('div', { class: 'rf-cel__glow' }),
    canvas,
    h('div', { class: 'rf-cel__stage' },
      h('div', { class: 'rf-cel__kicker' }, o.kicker),
      h('div', { class: 'rf-cel__title' + (o.titleClass ? ' ' + o.titleClass : '') }, o.title),
      o.centerpiece,
      h('div', { class: 'rf-cel__sub' }, o.sub),
      h('div', { class: 'rf-cel__bounty' },
        h('span', {}, o.counterLabel), amount),
      h('div', { class: 'rf-cel__odds' + (o.unlock ? ' is-unlock' : '') }, o.footnote),
      hint,
    ),
  );
  document.body.appendChild(root);
  cueNow(o.sound);

  // Screen shake on the whole app (CSS on body).
  if (!reduced) {
    document.body.classList.add('rf-shake');
    window.setTimeout(() => document.body.classList.remove('rf-shake'), 900);
  }

  // Counter count-up, after the centrepiece lands.
  const countStart = performance.now() + (reduced ? 0 : 1500);
  const countDur = reduced ? 1 : 1600;
  let raf = 0;
  const confetti = reduced ? null : startConfetti(canvas, o.redConfetti);
  const tick = (now: number): void => {
    const t = Math.max(0, Math.min(1, (now - countStart) / countDur));
    const eased = 1 - Math.pow(1 - t, 3);
    amount.textContent = o.counterPrefix + Math.round(o.counterTo * eased).toLocaleString('en-US');
    if (t >= 1) amount.classList.add('is-done');
    confetti?.step(now);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  let closable = false;
  window.setTimeout(() => { closable = true; hint.classList.add('is-on'); }, reduced ? 300 : 2600);

  const close = (): void => {
    if (!closable) return;
    closable = false;
    root.classList.add('is-leaving');
    document.removeEventListener('keydown', onKey, true);
    window.clearTimeout(autoTimer);
    window.setTimeout(() => {
      cancelAnimationFrame(raf);
      root.remove();
      open = false;
      o.onGone?.();
    }, 450);
  };
  const onKey = (e: KeyboardEvent): void => {
    // Swallow keys (SPACE would shuffle underneath) and close on any key.
    e.preventDefault(); e.stopPropagation();
    close();
  };
  root.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  const autoTimer = window.setTimeout(() => { closable = true; close(); }, AUTO_CLOSE_MS);
}

/* ── Confetti ─────────────────────────────────────────────────────────── */

interface Bit {
  x: number; y: number; vx: number; vy: number;
  rot: number; vr: number; size: number; color: string;
  kind: 0 | 1 | 2; // 0 ribbon, 1 chip, 2 suit glyph
  glyph: string;
}

export interface ConfettiOpts {
  /** Pieces in the opening burst, and how high up the screen (0..1) it starts. */
  burst: number;
  originY: number;
  /** Side cannons fired, and pieces in each. */
  cannons: number;
  perCannon: number;
  /** A gentle fall afterwards. */
  rain: boolean;
}
const FULL_PARTY: ConfettiOpts = { burst: 220, originY: 0.42, cannons: 6, perCannon: 70, rain: true };

export function startConfetti(canvas: HTMLCanvasElement, red: boolean, o: ConfettiOpts = FULL_PARTY): { step(now: number): void } {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let w = 0; let hgt = 0;
  const resize = (): void => {
    w = window.innerWidth; hgt = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr);
  };
  resize();
  const colors = ['#f0c674', '#ffe9a8', '#fff6d8', '#e8b08c', red ? '#e85d5d' : '#cfd6e6', '#8fbc9d', '#c9a227'];
  const glyphs = ['♠', '♥', '♦', '♣'];
  const bits: Bit[] = [];
  const spawn = (n: number, burst: boolean): void => {
    for (let i = 0; i < n; i++) {
      const fromLeft = Math.random() < 0.5;
      const x = burst ? w / 2 + (Math.random() - 0.5) * 80 : (fromLeft ? -10 : w + 10);
      const y = burst ? hgt * o.originY : hgt * (0.55 + Math.random() * 0.3);
      const a = burst ? Math.random() * Math.PI * 2 : (fromLeft ? -Math.PI / 3 : -Math.PI * 2 / 3) + (Math.random() - 0.5) * 0.5;
      const sp = burst ? 6 + Math.random() * 12 : 14 + Math.random() * 8;
      const r = Math.random();
      bits.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (burst ? 4 : 0),
        rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 0.4,
        size: 6 + Math.random() * 9,
        color: colors[(Math.random() * colors.length) | 0]!,
        kind: r < 0.6 ? 0 : r < 0.85 ? 1 : 2,
        glyph: glyphs[(Math.random() * 4) | 0]!,
      });
    }
  };
  spawn(o.burst, true);
  let last = performance.now();
  const started = last;
  let cannons = 0;
  return {
    step(now: number) {
      if (!ctx) return;
      if (canvas.width !== Math.round(window.innerWidth * dpr)) resize();
      const dt = Math.min(2.5, (now - last) / 16.67); last = now;
      // Side cannons every 700ms for the first ~4s, then a gentle rain.
      const el = now - started;
      if (el > 500 + cannons * 700 && cannons < o.cannons) { spawn(o.perCannon, false); cannons++; }
      if (o.rain && el > 4000 && el < 9000 && bits.length < 160) spawn(2, false);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, hgt);
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i]!;
        b.vx *= Math.pow(0.985, dt); b.vy = b.vy * Math.pow(0.985, dt) + 0.32 * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vr * dt;
        if (b.y > hgt + 40) { bits.splice(i, 1); continue; }
        ctx.save();
        ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        if (b.kind === 0) {
          ctx.fillStyle = b.color;
          ctx.fillRect(-b.size / 2, -b.size / 5, b.size, b.size / 2.5 * Math.abs(Math.cos(b.rot * 2)) + 1);
        } else if (b.kind === 1) {
          const s = b.size * 0.8;
          ctx.scale(1, Math.abs(Math.cos(b.rot)) * 0.8 + 0.2);
          ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.fillStyle = b.glyph === '♥' || b.glyph === '♦' ? '#e85d5d' : '#fff6d8';
          ctx.font = `${Math.round(b.size * 1.8)}px Georgia, serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(b.glyph, 0, 0);
        }
        ctx.restore();
      }
    },
  };
}
