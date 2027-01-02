/**
 * Hands panel — "The Collection": how many of the distinct 5-card poker
 * hands the player has found, and how close each set is to complete. Laid
 * out like the Shop (storefront.ts), with a sign for each section:
 *
 *   Hand Sets    one line per type, rarest first: picture, odds, found /
 *                total, % bar, the type's slots (by suit or by rank, see
 *                handBreakdown.ts) lighting up as they fill, and BROWSE.
 *                Phones show picture, name, count and bar; tap for the rest.
 *   Milestones   one line per milestone (1K, 5K, 10K … ALL).
 *   Rounds       rewards for finishing the book (from Round 2 on).
 *
 * Rows rebuild only when a type is first found or completed; numbers,
 * bars and slots update in place, and a row flashes on a new find.
 */
import { GameState } from '../../game/state';
import {
  TRACKED_HANDS,
  HAND_TOTALS,
  collectionTotals,
} from '../../game/handCollection';
import type { HandType } from '../../core/types';
import { h } from '../../utils/dom';
import { liveRender, compactCards, popWindow } from '../paneKit';
import { Storefront, storeSection, sumBox, setSum } from '../storefront';
import { handColor } from '../handColors';
import { LAP_HANDS, MASTERY_STEP, masteryOf, masteryPicks } from '../../game/laps';
import { payTablesUnlocked } from '../../game/payTables';
import { andTables, openMoreTables } from '../../game/mysteries';
import { handArt, windowArt } from '../art/cardArt';
import { HandBrowser } from '../HandBrowser';
import { MasteryModal } from '../MasteryModal';
import { tagBox } from '../tagBox';
import { SET_SPECS, breakdown, countSome, slotOf } from '../handBreakdown';

interface Deps {
  state: GameState;
}

const HAND_EMBLEM: Record<HandType, string> = {
  'Royal Flush':     '♛',
  'Straight Flush':  '✦',
  'Four of a Kind':  '✪',
  'Full House':      '◈',
  'Flush':           '♠',
  'Straight':        '▶',
  'Three of a Kind': '◉',
  'Two Pair':        '◎',
  'One Pair':        '○',
  'High Card':       '·',
  'Invalid Hand':    '·',
};

/** Poker odds — chance of being dealt this hand in a random 5-card draw. */
const HAND_ODDS_PCT: Partial<Record<HandType, number>> = {
  'Royal Flush':     0.000154,
  'Straight Flush':  0.00139,
  'Four of a Kind':  0.0240,
  'Full House':      0.144,
  'Flush':           0.197,
  'Straight':        0.392,
  'Three of a Kind': 2.113,
  'Two Pair':        4.754,
  'One Pair':        42.257,
};

/** What each type's slots are split by. */
const SET_CAPTION: Partial<Record<HandType, string>> = {
  'Royal Flush': 'ONE PER SUIT',
  'Straight Flush': 'BY SUIT AND TOP CARD',
  'Four of a Kind': 'BY RANK',
  'Full House': 'BY THREE-OF RANK',
  'Flush': 'BY SUIT',
  'Straight': 'BY TOP CARD',
  'Three of a Kind': 'BY RANK',
  'Two Pair': 'BY HIGHER PAIR',
  'One Pair': 'BY PAIR RANK',
};

/** Collection-wide milestones (hands found). The last is "all of them". */
const MILESTONES = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];

const fmtInt = (n: number): string => n.toLocaleString('en-US');

function fmtPct(pct: number): string {
  if (pct === 0) return '0%';
  if (pct >= 100) return '100%';
  // Never "100.0%" with some still to find.
  if (pct > 99.9) return '99.9%';
  if (pct < 0.001) return `${pct.toFixed(4)}%`;
  return `${pct.toFixed(pct < 1 ? 3 : pct < 10 ? 2 : 1)}%`;
}

function fmtOdds(odds: number): string {
  if (odds >= 1) return `${odds.toFixed(2)}% of deals`;
  if (odds >= 0.01) return `${odds.toFixed(3)}% of deals`;
  return `1 in ${Math.round(100 / odds).toLocaleString('en-US')} deals`;
}

/** Bar width: never a hairline for a started set, never 100% until done. */
const barPct = (f: number, total: number): number =>
  f <= 0 ? 0 : f >= total ? 100 : Math.min(99.5, Math.max(1, (f / total) * 100));

export function HandsPanel({ state }: Deps): HTMLElement {
  const store = Storefront({
    id: 'hands', cls: 'fx-pane view--hands', title: 'THE COLLECTION', label: 'Collection sections',
    onOpen: () => view.refresh(true),
  });
  const { root, counter: host } = store;

  const setOf = (t: HandType): Set<number> => state.handCollection.found[t] ?? new Set<number>();
  const found = (t: HandType): number => state.handCollection.found[t]?.size ?? 0;
  const done = (t: HandType): boolean => found(t) >= HAND_TOTALS[t];

  /** The line of totals at the top of each section. */
  const head = (): HTMLElement[] => [
    sumBox('found', state.collectionLaps ? 'THIS ROUND' : 'HANDS FOUND', 'fx-cprog__count'),
    sumBox('sets', 'SETS COMPLETE', 'is-extra'),
  ];

  // ── Milestones ──────────────────────────────────────────────────────
  const stones = (total: number): number[] => [...MILESTONES.filter((m) => m < total), total];
  function milestones(): HTMLElement {
    const { total } = collectionTotals(state.handCollection);
    return h('div', { class: 'fx-store__rows fx-miles' }, ...stones(total).map((m) => h('div', { class: 'fx-mile', dataset: { at: String(m) } },
      h('i', { aria: { hidden: 'true' } }, '★'),
      h('b', {}, m === total ? `ALL ${fmtInt(m)}` : `${fmtInt(m)} HANDS`),
      h('span', { class: 'fx-mile__bar' }, h('span', {}), h('em', {}, '')))));
  }

  // ── Lap rewards (from Lap 2 on) ─────────────────────────────────────
  function lapShelf(): HTMLElement {
    const laps = state.collectionLaps;
    const owed = masteryPicks(state);
    const mastered = TRACKED_HANDS.filter((t) => masteryOf(state, t) > 0);
    return storeSection({
      slug: 'album-laps', title: 'Rounds', open: store.open() === 'album-laps', head: head(),
      body: h('div', { class: 'fx-laps' },
        tagBox(`FINISH ROUND ${state.runRounds + 1}`, 'mint',
          h('p', {}, `${state.nextRoundChips ? `+${state.nextRoundChips} platinum when you cash out. ` : ''}You pick a hand to pay 10% more on every table, for good.${payTablesUnlocked(state) ? ' Every table gets a free pay table point too.' : ''}`)),
        tagBox('LIFETIME RECORD', 'gold',
          h('b', {}, `ALL ${fmtInt(LAP_HANDS)}`),
          h('p', {}, `hands found · ${laps} time${laps === 1 ? '' : 's'} over`)),
        tagBox('MASTERED HANDS', 'plum',
          mastered.length
            ? h('div', { class: 'fx-laps__list' }, ...mastered.map((t) =>
              h('span', { style: { '--acc': handColor(t) } }, t, h('em', {}, ` +${masteryOf(state, t) * Math.round(MASTERY_STEP * 100)}%`))))
            : h('p', {}, owed > 0 ? 'Pick your first.' : 'None yet. The next round brings one.'),
          owed > 0
            ? h('button', { class: 'fx-laps__pick', type: 'button', dataset: { master: '1' } }, `MASTER A HAND${owed > 1 ? ` (${owed})` : ''}`)
            : null),
      ),
    });
  }

  // ── Hand Ladder rows ────────────────────────────────────────────────
  function slots(type: HandType): HTMLElement | null {
    const spec = SET_SPECS[type];
    if (!spec) return null;
    const cell = (label: string, i: number): HTMLElement =>
      h('span', { class: 'fx-slot', dataset: { i: String(i) } }, h('i', {}), h('b', {}, label));
    if (spec.layout === 'grid') {
      const cols = spec.labels.length;
      return h('div', { class: 'fx-slots fx-slots--grid', style: { '--cols': String(cols) } },
        h('span', { class: 'fx-slots__corner' }),
        ...spec.labels.map((l) => h('span', { class: 'fx-slots__col' }, l)),
        ...spec.rows!.flatMap((row, r) => [
          h('span', { class: 'fx-slots__row' + (r === 1 || r === 2 ? ' is-red' : '') }, row),
          ...spec.labels.map((_, c) => cell('', r * cols + c)),
        ]),
      );
    }
    return h('div', { class: 'fx-slots', style: { '--cols': String(spec.labels.length) } },
      ...spec.labels.map((l, i) => {
        const el = cell(l, i);
        if (l === '♥' || l === '♦') el.classList.add('is-red');
        return el;
      }));
  }

  function row(type: HandType, rank: number): HTMLElement {
    const total = HAND_TOTALS[type];
    const f = found(type);
    const complete = f >= total;
    const odds = HAND_ODDS_PCT[type];
    return h('article', {
      class: `fx-hrow${complete ? ' is-complete' : ''}${f === 0 ? ' is-empty' : ''}`,
      dataset: { hand: type },
      style: { '--acc': handColor(type) },
    },
      popWindow(handArt(type), { kind: rank <= 4 ? 'PREMIUM' : rank <= 6 ? 'MID' : 'COMMON', stamp: complete ? 'COMPLETE' : '' }),
      h('div', { class: 'fx-hrow__info fx-popbox' },
        h('div', { class: 'fx-hrow__id' },
          h('h3', { class: 'fx-poptag' }, type.toUpperCase()),
          h('span', { class: 'fx-hrow__odds' }, odds === undefined ? '' : fmtOdds(odds)),
        ),
        h('div', { class: 'fx-hrow__prog' },
          h('div', { class: 'fx-hrow__nums' },
            h('b', { class: 'fx-hrow__found' }, fmtInt(f)),
            h('span', {}, `\u00a0/\u00a0${fmtInt(total)}`),
          ),
          h('span', { class: 'fx-hrow__bar' }, h('span', { class: 'fx-hrow__fill', style: { width: `${barPct(f, total)}%` } })),
          h('span', { class: 'fx-hrow__sub' },
            h('em', { class: 'fx-hrow__pct' }, fmtPct((f / total) * 100)),
            h('span', { class: 'fx-hrow__togo' }, '')),
        ),
      ),
      h('div', { class: 'fx-hrow__set fx-popbox' },
        h('small', { class: 'fx-hrow__cap fx-poptag' }, SET_CAPTION[type] ?? ''),
        slots(type),
      ),
      h('button', { class: 'fx-hrow__browse', type: 'button', dataset: { browse: type } },
        'BROWSE', h('span', {}, `${fmtInt(total)} hands`)),
    );
  }

  // ── Live updates ────────────────────────────────────────────────────
  function paintRow(t: HandType): void {
    const el = host.querySelector<HTMLElement>(`.fx-hrow[data-hand="${t}"]`);
    if (!el) return;
    const total = HAND_TOTALS[t], f = found(t);
    const set = (sel: string, text: string): void => {
      const n = el.querySelector<HTMLElement>(sel);
      if (n && n.textContent !== text) n.textContent = text;
    };
    set('.fx-hrow__found', fmtInt(f));
    set('.fx-hrow__pct', fmtPct((f / total) * 100));
    set('.fx-hrow__togo', f === 0 ? 'Not found yet. Keep shuffling!' : f >= total ? 'Every one found!' : `${fmtInt(total - f)} to go`);
    const fill = el.querySelector<HTMLElement>('.fx-hrow__fill');
    const w = `${Math.round(barPct(f, total) * 10) / 10}%`;
    if (fill && fill.style.width !== w) fill.style.width = w;
    const spec = SET_SPECS[t];
    if (!spec) return;
    const b = breakdown(t, setOf(t));
    el.classList.toggle('is-counting', !b.ready);
    el.querySelectorAll<HTMLElement>('.fx-slot').forEach((s) => {
      const i = Number(s.dataset.i);
      const n = b.counts[i] ?? 0, tot = spec.totals[i] ?? 1;
      const frac = n / tot;
      const fv = String(frac <= 0 ? 0 : Math.max(0.08, Math.round(frac * 100) / 100));
      if (s.style.getPropertyValue('--f') !== fv) s.style.setProperty('--f', fv);
      s.classList.toggle('is-on', n > 0);
      s.classList.toggle('is-full', n >= tot);
      const tip = `${s.querySelector('b')?.textContent || ''} ${n} / ${tot}`.trim();
      if (s.title !== tip) s.title = tip;
    });
  }

  function paintBoard(): void {
    const totals = collectionTotals(state.handCollection);
    const d = totals.discovered;
    const share = totals.total ? d / totals.total : 0;
    setSum(host, 'found', `${fmtInt(d)} / ${fmtInt(totals.total)}`, share, fmtPct(share * 100));
    const complete = TRACKED_HANDS.filter(done).length;
    setSum(host, 'sets', `${complete}/${TRACKED_HANDS.length}`, complete / TRACKED_HANDS.length);
    signs(d, totals.total, complete);
    const next = stones(totals.total).find((m) => d < m);
    host.querySelectorAll<HTMLElement>('.fx-mile').forEach((el) => {
      const at = Number(el.dataset.at);
      const hit = d >= at;
      el.classList.toggle('is-hit', hit);
      el.classList.toggle('is-next', at === next);
      const text = el.querySelector('em')!;
      const t = hit ? '✓ FOUND' : `${fmtInt(at - d)} to go`;
      if (text.textContent !== t) text.textContent = t;
      const fill = el.querySelector<HTMLElement>('.fx-mile__bar > span')!;
      const w = `${Math.round(barPct(d, at) * 10) / 10}%`;
      if (fill.style.width !== w) fill.style.width = w;
    });
  }

  function signs(d: number, total: number, complete: number): void {
    const all = stones(total);
    store.setSigns([
      { slug: 'album-ladder', name: 'HANDS', note: `${complete}/${TRACKED_HANDS.length}`, art: () => [handArt('Royal Flush')], label: `Hand sets, ${complete} of ${TRACKED_HANDS.length} complete` },
      { slug: 'album-progress', name: 'GOALS', note: `${all.filter((m) => d >= m).length}/${all.length}`, art: () => windowArt('challenge_champion', '★'), label: 'Milestones' },
      ...(state.collectionLaps ? [{ slug: 'album-laps', name: 'ROUNDS', note: `×${fmtInt(state.collectionLaps)}`, ready: masteryPicks(state), art: () => [handArt('Full House')], label: 'Rounds' }] : []),
    ]);
  }

  // Count each set's slots a slice per frame (only while this tab is open).
  let countRaf: number | null = null;
  function countStep(): void {
    countRaf = null;
    if (!root.isConnected) return;
    const left = countSome(TRACKED_HANDS.map((t) => [t, setOf(t)] as [HandType, Set<number>]), 15_000);
    for (const t of TRACKED_HANDS) paintRow(t);
    if (left > 0) countRaf = requestAnimationFrame(countStep);
  }
  const kickCount = (): void => { if (countRaf === null) countRaf = requestAnimationFrame(countStep); };

  let paintTimer: number | null = null;
  let lastPaint = 0;
  function schedulePaint(): void {
    if (paintTimer !== null) return;
    const wait = Math.max(0, 250 - (performance.now() - lastPaint));
    paintTimer = window.setTimeout(() => {
      paintTimer = null;
      if (!root.isConnected) return;
      lastPaint = performance.now();
      paintBoard();
      for (const t of TRACKED_HANDS) paintRow(t);
      kickCount();
    }, wait);
  }

  const view = liveRender({
    state, root, host,
    // Rebuild only when a type is first found or completed, or a lap ends.
    key: () => JSON.stringify([state.collectionLaps, state.runRounds, state.handsComplete && state.tablesShort, state.cashOutTables, payTablesUnlocked(state), state.handMastery, TRACKED_HANDS.map((t) => [found(t) > 0, done(t)])]),
    render: () => {
      // Rarest first: sort by total ascending.
      const order = [...TRACKED_HANDS].sort((a, b) => HAND_TOTALS[a] - HAND_TOTALS[b]);
      const totals = collectionTotals(state.handCollection);
      signs(totals.discovered, totals.total, TRACKED_HANDS.filter(done).length);
      return [
        storeSection({
          slug: 'album-ladder', title: 'Hand Sets', open: store.open() === 'album-ladder', head: head(),
          body: h('div', { class: 'fx-store__rows fx-hrows' }, ...order.map((t, i) => row(t, i + 1))),
          about: 'Any five cards in a row that make a hand count as found, whether or not they scored.',
        }),
        storeSection({
          slug: 'album-progress', title: 'Milestones', open: store.open() === 'album-progress', head: head(),
          body: milestones(),
          about: state.runComplete
            ? 'Every hand found, so you can cash out this run whenever you like. This is a fresh book for the next round; a cash-out empties it.'
            : state.handsComplete
            ? `Every hand found! ${openMoreTables(state)} and you can cash out this run. This is a fresh book for the next round; a cash-out empties it.`
            : state.platinumUnlocked
              ? state.roundsNeeded > 1
                ? `Find every hand ${state.roundsNeeded} times this run${andTables(state)}, and you can cash out for platinum. ${state.runRounds} of ${state.roundsNeeded} done.`
                : `A fresh book for this run. Find every hand${andTables(state)}, and you can cash out for platinum.`
              : 'Every new hand you are dealt goes in the book. Find them all to unlock something big.',
        }),
        ...(state.collectionLaps ? [lapShelf()] : []),
      ];
    },
    // Auto-shuffle can fire `change` many times a second and find
    // thousands of hands a second, so numbers repaint at most 4×/s.
    live: () => schedulePaint(),
  });

  // Flash the row (and slot) of a newly found hand: only the latest find
  // per type, at most once per row every 700ms, applied in one frame.
  const pendingFlash = new Map<HandType, number>();
  const lastFlash = new Map<HandType, number>();
  let flashRaf: number | null = null;
  const offFound = state.events.on('handDiscovered', (ev) => {
    pendingFlash.set(ev.type, ev.index);
    if (flashRaf === null) flashRaf = requestAnimationFrame(applyFlashes);
  });
  function applyFlashes(): void {
    flashRaf = null;
    const now = performance.now();
    for (const [type, index] of pendingFlash) {
      if (now - (lastFlash.get(type) ?? 0) < 700) continue;
      lastFlash.set(type, now);
      const el = host.querySelector<HTMLElement>(`.fx-hrow[data-hand="${type}"]`);
      if (!el) continue;
      const s = el.querySelector<HTMLElement>(`.fx-slot[data-i="${slotOf(type, index)}"]`);
      // Drop the class now, re-add next frame: restarts the animation without a forced layout.
      el.classList.remove('is-new');
      s?.classList.remove('is-new');
      requestAnimationFrame(() => { el.classList.add('is-new'); s?.classList.add('is-new'); });
    }
    pendingFlash.clear();
  }

  host.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-master]')) {
      document.body.appendChild(MasteryModal({ state }));
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-browse]');
    if (b && !b.disabled) {
      const type = b.dataset.browse as HandType;
      document.body.appendChild(HandBrowser({ state, type, emblem: HAND_EMBLEM[type] }));
    }
  });

  const offCompact = compactCards(root, { card: '.fx-hrow', key: 'hand', through: '.fx-hrow__browse' });
  (root as { __cleanup?: () => void }).__cleanup = () => {
    view.off();
    offFound();
    offCompact();
    store.off();
    if (countRaf !== null) cancelAnimationFrame(countRaf);
    if (flashRaf !== null) cancelAnimationFrame(flashRaf);
    if (paintTimer !== null) window.clearTimeout(paintTimer);
  };
  return root;
}
