/**
 * WeeklyRecap — last week's leaderboard as a pop-up: who found the most
 * unique shuffles, and whose single run made the most money. Weeks turn over
 * on Monday at 10:00 in Sydney (netlify/lib/weekly.mts).
 *
 * It opens by itself once a week (ui/MilestoneParty.ts decides when) and from
 * the WEEKLY RECAP button in the Hall of Fame. Until a first full week has
 * scores, the button shows the week in progress instead.
 */
import {
  BOARD_GAP_MS, fetchWeekly, myPublicId, sortedFor, submitScores, type WeekPlayer, type WeekScores, type WeeklySnapshot,
} from '../game/onlineLeaderboard';
import { setWeeklySeen } from '../game/popups';
import type { GameState } from '../game/state';
import { cueNow } from '../game/gameAudio';
import { h } from '../utils/dom';
import { formatFull, formatMoney } from '../utils/format';
import { rankRow, type Ranked } from './podium';
import { beams, bulbStage, winners } from './WinnersStage';
import { startConfetti } from './RoyalFlushCelebration';
import { boxTag, tagBox, tagBoxClass, type TagTone } from './tagBox';

type Board = 'unique' | 'run';
const SHOWN = 5;
/** When first place lands (styles/celebration.css), and the confetti with it. */
const WINNER_MS = 1_300;
const CONFETTI_MS = 6_000;

const BOARDS: { id: Board; tag: string; tone: TagTone; show: (v: number) => string }[] = [
  { id: 'unique', tag: 'MOST UNIQUE SHUFFLES', tone: 'mint', show: formatFull },
  { id: 'run', tag: 'BIGGEST SINGLE RUN', tone: 'gold', show: formatMoney },
];

const day = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const dayAndTime = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });

const ranking = (week: WeekScores, board: Board): WeekPlayer[] =>
  sortedFor(board, week.players.filter((p) => p[board] > 0));

/** Read the latest scores and open the recap. Rejects if the board can't be reached. */
export async function openWeeklyRecap(state: GameState): Promise<void> {
  await submitScores(state, { gapMs: BOARD_GAP_MS });
  showWeeklyRecap(await fetchWeekly(), myPublicId(state.profile.clientId));
}

export function showWeeklyRecap(snap: WeeklySnapshot, myId: string | null): void {
  const finished = snap.last.players.length > 0;
  const week = finished ? snap.last : snap.current;
  if (finished && !week.key.startsWith('sample')) setWeeklySeen(week.key);

  const mine: { tag: string; rank: number; value: string }[] = [];
  const offs: (() => void)[] = [];
  const stage = (top: Ranked[]): HTMLElement => {
    const s = bulbStage('wk-stage');
    s.act.append(beams(), winners(top));
    offs.push(s.off);
    return s.el;
  };
  const boards = BOARDS.map(({ id, tag, tone, show }) => {
    const list = ranking(week, id);
    const at = myId ? list.findIndex((p) => p.id === myId) : -1;
    if (at >= 0) mine.push({ tag, rank: at + 1, value: show(list[at]![id]) });
    const rows: Ranked[] = list.slice(0, SHOWN).map((p) => ({ name: p.name, value: show(p[id]), me: p.id === myId }));
    return h('section', { class: `${tagBoxClass(tone)} wk-board` },
      boxTag(tag, 'h3'),
      rows.length ? stage(rows) : h('p', { class: 'wk-none' }, 'Nobody yet. It could be you!'),
      rows.length > 3 ? h('ol', { class: 'fx-ranks', start: 4 }, ...rows.slice(3).map((r, i) => rankRow(r, i + 4))) : null,
    );
  });

  const you = tagBox('YOUR WEEK', 'plum',
    ...(mine.length
      ? mine.map((m) => h('div', { class: 'wk-you' },
          h('span', {}, m.tag === BOARDS[0]!.tag ? 'Unique shuffles' : 'Best run'),
          h('b', {}, m.value),
          h('em', {}, `#${m.rank}`)))
      : [h('p', {}, finished
          ? 'You weren\'t on the board last week. Every shuffle counts toward this one.'
          : 'You\'re not on the board yet. Every shuffle counts.')]));

  const ok = h('button', { class: 'fx-hire__yes ms-pool__ok', type: 'button', onClick: () => close() },
    finished ? 'LET\'S PLAY!' : 'NICE!') as HTMLButtonElement;
  const canvas = h('canvas', { class: 'rf-cel__confetti' }) as HTMLCanvasElement;
  const root = h('div', { class: 'fx-modal wk-recap', onClick: (e) => { if (e.target === root) close(); } },
    h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: 'wk-title' } },
      h('div', { class: 'fx-modal__bar' },
        h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '♛'),
        h('h2', { id: 'wk-title' }, finished ? 'WEEKLY RECAP' : 'THIS WEEK SO FAR'),
        h('span', { class: 'fx-wb__away' }, `${day(week.start)} to ${day(week.end)}`.toUpperCase()),
      ),
      h('div', { class: 'wk-body' }, ...boards, you),
      h('p', { class: 'wk-next' }, finished
        ? `A new week is on. Next results: ${dayAndTime(snap.current.end)}.`
        : `The first results land ${dayAndTime(week.end)}.`),
      ok,
    ),
    canvas,
  ) as HTMLElement;

  let raf = 0;
  let timer = 0;
  let closed = false;
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  function close(): void {
    if (closed) return;
    closed = true;
    window.clearTimeout(timer);
    window.removeEventListener('keydown', onKey);
    root.classList.add('is-leaving');
    window.setTimeout(() => { cancelAnimationFrame(raf); offs.forEach((off) => off()); root.remove(); }, 160);
  }
  window.addEventListener('keydown', onKey);
  document.body.appendChild(root);
  ok.focus({ preventScroll: true });

  if (!week.players.length) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  timer = window.setTimeout(() => {
    cueNow('party');
    if (reduced) return;
    const confetti = startConfetti(canvas, true, { burst: 70, cannons: 2, perCannon: 30, rain: false, originY: 0.3 });
    const until = performance.now() + CONFETTI_MS;
    const tick = (now: number): void => {
      if (now > until) { canvas.remove(); return; }
      confetti.step(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }, reduced ? 0 : WINNER_MS);
}

/** Made-up scores for the Back Room preview, with the player in second place. */
export function sampleWeekly(name: string): { snap: WeeklySnapshot; myId: string } {
  const WEEK = 7 * 24 * 3600_000;
  const now = Date.now();
  const rows: [string, number, number][] = [
    ['Lucky Lou', 48_210, 3.4e9], [name, 39_875, 8.1e9], ['Riffle Rae', 31_004, 9.6e8],
    ['Ace Avery', 12_660, 2.2e8], ['Dealer Dee', 8_145, 4.7e7], ['Two Pair Pat', 2_310, 5.1e6],
  ];
  const week = (key: string, end: number): WeekScores => ({
    key, start: end - WEEK, end,
    players: rows.map(([n, unique, run], i) => ({ id: `sample-${i}`, name: n, unique, run, ts: i })),
  });
  return { snap: { at: now, last: week('sample', now), current: week('sample-next', now + WEEK) }, myId: 'sample-1' };
}
