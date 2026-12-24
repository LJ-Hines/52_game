/**
 * Hands panel — "The Collection": how many of the distinct 5-card poker
 * hands the player has found, and how close each set is to complete.
 *
 *   Collection Progress  big found / total counter, a bar to the next
 *                        milestone (1K, 5K, 10K … ALL) and one badge per
 *                        hand type (lit once started, gold when complete).
 *   Hand Ladder          one row per type, rarest first: found / total,
 *                        % bar, "N to go", the type's slots (by suit or by
 *                        rank, see handBreakdown.ts) lighting up as they
 *                        fill, and BROWSE.
 *
 * Rows rebuild only when a type is first found or completed; numbers,
 * bars and slots update in place, and a row flashes on a new find.
 */
import { GameState } from '../../game/state';
import {
  TRACKED_HANDS,
  HAND_TOTALS,
  collectionTotals,
  decodeHand,
  handsOfType,
  allHandSuitMasks,
} from '../../game/handCollection';
import { SUITS } from '../../core/types';
import type { HandType, Suit } from '../../core/types';
import { SUIT_SYMBOL } from '../../core/types';
import { h, replaceChildren } from '../../utils/dom';
import { PaneFront, shelf, liveRender, compactCards } from '../paneKit';
import { phonePager } from '../phonePager';
import { handColor } from '../handColors';
import { LAP_HANDS, MASTERY_STEP, masteryOf, masteryPicks } from '../../game/laps';
import { payTablesUnlocked } from '../../game/payTables';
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
const fmtK = (n: number): string => n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1_000 ? `${n / 1_000}K` : String(n);

function fmtPct(pct: number): string {
  if (pct === 0) return '0%';
  if (pct >= 100) return '100%';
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
  const front = PaneFront({
    theme: 'album',
    title: 'THE COLLECTION',
    sub: 'Every distinct 5-card poker hand you can be dealt. Shuffle to find new ones; each set lights up slot by slot as you collect it.',
    purses: [
      { label: 'HANDS FOUND', icon: '♣', tone: 'mint' },
      { label: 'COLLECTED', icon: '%', tone: 'gold' },
      { label: 'SETS COMPLETE', icon: '★', tone: 'silver' },
    ],
  });
  const host = h('div', { class: 'fx-pane__host' });
  const root = h('div', { class: 'view fx-pane view--hands hands-view' }, front.el, host);

  const setOf = (t: HandType): Set<number> => state.handCollection.found[t] ?? new Set<number>();
  const found = (t: HandType): number => state.handCollection.found[t]?.size ?? 0;
  const done = (t: HandType): boolean => found(t) >= HAND_TOTALS[t];

  // ── Collection Progress board ───────────────────────────────────────
  function progressBoard(): HTMLElement {
    const totals = collectionTotals(state.handCollection);
    const stones = [...MILESTONES.filter((m) => m < totals.total), totals.total];
    return h('div', { class: 'fx-cprog' },
      h('div', { class: 'fx-cprog__count' },
        h('small', {}, state.collectionLaps ? 'FOUND THIS ROUND' : 'HANDS FOUND'),
        h('b', { class: 'fx-cprog__found' }, '0'),
        h('span', { class: 'fx-cprog__of' }, `of ${fmtInt(totals.total)} · `, h('em', { class: 'fx-cprog__pct' }, '0%')),
      ),
      h('div', { class: 'fx-cprog__track' },
        h('div', { class: 'fx-cprog__next' }, h('small', {}, 'NEXT MILESTONE'), h('b', { class: 'fx-cprog__goal' }, '')),
        h('span', { class: 'fx-cprog__bar' }, h('span', { class: 'fx-cprog__fill' })),
        h('span', { class: 'fx-cprog__togo' }, ''),
        h('div', { class: 'fx-cprog__stones', role: 'list', aria: { label: 'Milestones' } },
          ...stones.map((m, i) => h('span', {
            class: 'fx-cprog__stone', role: 'listitem', dataset: { at: String(m) },
            title: `${fmtInt(m)} hands`,
          }, i === stones.length - 1 ? 'ALL' : fmtK(m))),
        ),
      ),
      h('div', { class: 'fx-cprog__sets' },
        h('small', {}, 'SETS'),
        h('div', { class: 'fx-cprog__badges' },
          ...TRACKED_HANDS.map((t) => h('span', {
            class: 'fx-cprog__badge', dataset: { hand: t }, style: { '--acc': handColor(t) },
            title: t,
          }, HAND_EMBLEM[t] ?? '·'))),
      ),
    );
  }

  // ── Lap rewards (from Lap 2 on) ─────────────────────────────────────
  function lapShelf(): HTMLElement {
    const laps = state.collectionLaps;
    const owed = masteryPicks(state);
    const mastered = TRACKED_HANDS.filter((t) => masteryOf(state, t) > 0);
    return shelf({
      slug: 'album-laps', title: 'Rounds', layout: 'free',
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
      h('div', { class: 'fx-hrow__id' },
        h('span', { class: 'fx-hrow__emblem', aria: { hidden: 'true' } }, HAND_EMBLEM[type] ?? '·'),
        h('div', {},
          h('small', {}, rank <= 4 ? 'PREMIUM' : rank <= 6 ? 'MID' : 'COMMON'),
          h('h3', {}, type.toUpperCase()),
          h('span', { class: 'fx-hrow__odds' }, odds === undefined ? '' : fmtOdds(odds)),
        ),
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
      h('div', { class: 'fx-hrow__set' },
        h('small', { class: 'fx-hrow__cap' }, SET_CAPTION[type] ?? ''),
        slots(type),
      ),
      h('button', { class: 'fx-hrow__browse', type: 'button', dataset: { browse: type } },
        'BROWSE'),
      complete ? h('span', { class: 'fx-hrow__stamp' }, 'COMPLETE') : null,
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
    front.setPurse(0, fmtInt(d), `${fmtInt(d)} of ${fmtInt(totals.total)}`, share);
    front.setPurse(1, fmtPct(share * 100), undefined, share);
    const complete = TRACKED_HANDS.filter(done).length;
    front.setPurse(2, `${complete}/${TRACKED_HANDS.length}`, undefined, complete / TRACKED_HANDS.length);
    const board = host.querySelector<HTMLElement>('.fx-cprog');
    if (!board) return;
    const stones = [...MILESTONES.filter((m) => m < totals.total), totals.total];
    const next = stones.find((m) => d < m) ?? totals.total;
    const prev = [...stones].reverse().find((m) => m <= d && m < next) ?? 0;
    const set = (sel: string, text: string): void => {
      const n = board.querySelector<HTMLElement>(sel);
      if (n && n.textContent !== text) n.textContent = text;
    };
    set('.fx-cprog__found', fmtInt(d));
    set('.fx-cprog__pct', fmtPct((d / totals.total) * 100));
    set('.fx-cprog__goal', d >= totals.total ? 'EVERY HAND FOUND!' : next === totals.total ? `ALL ${fmtInt(next)} HANDS` : `${fmtInt(next)} HANDS`);
    set('.fx-cprog__togo', d >= totals.total ? 'The collection is complete.' : `${fmtInt(d)} / ${fmtInt(next)} · ${fmtInt(next - d)} to go`);
    const fill = board.querySelector<HTMLElement>('.fx-cprog__fill');
    const w = `${Math.round((d >= totals.total ? 100 : Math.max(1, ((d - prev) / Math.max(1, next - prev)) * 100)) * 10) / 10}%`;
    if (fill && fill.style.width !== w) fill.style.width = w;
    board.querySelectorAll<HTMLElement>('.fx-cprog__stone').forEach((s) => {
      const at = Number(s.dataset.at);
      s.classList.toggle('is-hit', d >= at);
      s.classList.toggle('is-next', at === next && d < at);
    });
    board.querySelectorAll<HTMLElement>('.fx-cprog__badge').forEach((b) => {
      const t = b.dataset.hand as HandType;
      const f = found(t);
      b.classList.toggle('is-on', f > 0);
      b.classList.toggle('is-full', f >= HAND_TOTALS[t]);
      const tip = `${t}: ${fmtInt(f)} / ${fmtInt(HAND_TOTALS[t])}`;
      if (b.title !== tip) b.title = tip;
    });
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
    key: () => JSON.stringify([state.collectionLaps, state.runRounds, payTablesUnlocked(state), state.handMastery, TRACKED_HANDS.map((t) => [found(t) > 0, done(t)])]),
    render: () => {
      // Rarest first: sort by total ascending.
      const order = [...TRACKED_HANDS].sort((a, b) => HAND_TOTALS[a] - HAND_TOTALS[b]);
      const complete = TRACKED_HANDS.filter(done).length;
      const started = TRACKED_HANDS.filter((t) => found(t) > 0).length;
      return [
        shelf({
          slug: 'album-progress', title: state.collectionLaps ? `Round ${state.runRounds + 1} Progress` : 'Collection Progress',
          blurb: state.runComplete
            ? 'Every hand found, so you can cash out this run whenever you like. This is a fresh book for the next round; a cash-out empties it.'
            : state.platinumUnlocked
              ? state.roundsNeeded > 1
                ? `Find every hand ${state.roundsNeeded} times this run and you can cash out for platinum. ${state.runRounds} of ${state.roundsNeeded} done.`
                : 'A fresh book for this run. Find every hand and you can cash out for platinum.'
              : 'Every new hand you are dealt goes in the book. Find them all to unlock something big.',
          body: progressBoard(), layout: 'free',
        }),
        ...(state.collectionLaps ? [lapShelf()] : []),
        shelf({
          slug: 'album-ladder', title: 'Hand Sets',
          blurb: 'Rarest first. Slots light up as you find hands in them and turn gold when full.',
          badge: `${complete}/${TRACKED_HANDS.length} COMPLETE · ${started} STARTED`,
          body: h('div', { class: 'fx-hrows' }, ...order.map((t, i) => row(t, i + 1))),
          layout: 'free',
        }),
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
    if (b && !b.disabled) openBrowseModal(b.dataset.browse as HandType);
  });

  const offCompact = compactCards(root, { card: '.fx-hrow', key: 'hand' });
  const pager = phonePager(root, {
    id: 'hands',
    shelves: { 'album-progress': ['▲', 'PROGRESS'], 'album-laps': ['★', 'ROUNDS'], 'album-ladder': ['♣', 'HAND SETS'] },
    first: 'album-ladder',
  });
  (root as { __cleanup?: () => void }).__cleanup = () => {
    view.off();
    offFound();
    offCompact();
    pager.off();
    if (countRaf !== null) cancelAnimationFrame(countRaf);
    if (flashRaf !== null) cancelAnimationFrame(flashRaf);
    if (paintTimer !== null) window.clearTimeout(paintTimer);
  };
  return root;

  // ─────────────────────────────────────────────────────────
  // Browse modal
  // ─────────────────────────────────────────────────────────
  function openBrowseModal(type: HandType): void {
    const PAGE_SIZE = 60;
    const total = HAND_TOTALS[type];
    const slug = type.toLowerCase().replace(/\s+/g, '-');

    const backdrop = h('div', { class: 'modal-backdrop modal-backdrop--hands' });
    const modal = h('div', { class: `modal modal--hands modal--hands-${slug}` });

    let page = 0;
    let suitFilter: Suit | 'all' = 'all';
    /** Browse the hands still to find (default), or the ones found. */
    let mode: 'missing' | 'found' = 'missing';
    // The list only changes with the mode / suit filter, not per page.
    let cacheKey = '';
    let cached: ArrayLike<number> = [];

    function getEntries(): ArrayLike<number> {
      const set = state.handCollection.found[type] ?? new Set<number>();
      const key = `${mode}|${suitFilter}|${set.size}`;
      if (key === cacheKey) return cached;
      cacheKey = key;
      const masks = allHandSuitMasks();
      const bit = suitFilter === 'all' ? 0 : 1 << SUITS.indexOf(suitFilter);
      if (mode === 'found') {
        // Contains at least one card of the chosen suit.
        cached = bit ? [...set].filter((idx) => (masks[idx]! & bit) !== 0) : [...set];
      } else {
        const all = handsOfType(type);
        const out = new Int32Array(all.length);
        let n = 0;
        for (let i = 0; i < all.length; i++) {
          const idx = all[i]!;
          if (bit && !(masks[idx]! & bit)) continue;
          if (!set.has(idx)) out[n++] = idx;
        }
        cached = out.subarray(0, n);
      }
      return cached;
    }

    function renderModal(): void {
      const entries = getEntries();
      const found = state.handCollection.found[type]?.size ?? 0;
      const missing = total - found;
      const totalPages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
      page = Math.min(page, totalPages - 1);
      const start = page * PAGE_SIZE;
      const slice = Array.prototype.slice.call(entries, start, start + PAGE_SIZE) as number[];

      replaceChildren(modal,
        h('div', { class: 'modal--hands__head' },
          h('div', { class: `modal--hands__emblem modal--hands__emblem--${slug}` },
            HAND_EMBLEM[type] ?? '·'),
          h('div', {},
            h('h3', { class: 'modal--hands__title' }, type),
            h('p', { class: 'muted' },
              `${fmtInt(missing)} still to find  ·  ${fmtInt(found)} / ${fmtInt(total)} found`,
              suitFilter === 'all' ? '' : `  ·  ${fmtInt(entries.length)} with ${suitFilter}`,
            ),
          ),
          h('button', {
            class: 'modal--hands__close',
            title: 'Close',
            onClick: () => backdrop.remove(),
          }, '✕'),
        ),

        // Still to find / found, then suit filter chips
        h('div', { class: 'modal--hands__filters' },
          modeChip('missing', `STILL TO FIND (${fmtInt(missing)})`),
          modeChip('found', `FOUND (${fmtInt(found)})`),
          h('span', { class: 'modal--hands__sep', aria: { hidden: 'true' } }),
          filterChip('all', 'All'),
          filterChip('Spades',   '♠'),
          filterChip('Hearts',   '♥'),
          filterChip('Diamonds', '♦'),
          filterChip('Clubs',    '♣'),
        ),

        // Hands grid
        entries.length === 0
          ? h('div', { class: 'modal--hands__empty' },
              mode === 'missing'
                ? (missing === 0 ? `Set complete! You've found every ${type}.` : `You've found every ${type} with ${suitFilter}.`)
                : `No discovered ${type} hands match this filter yet.`)
          : h('div', { class: `modal--hands__grid${mode === 'missing' ? ' is-missing' : ''}` },
              ...slice.map(renderHandRow),
            ),

        // Pager
        h('div', { class: 'modal--hands__pager' },
          h('button', {
            class: 'pager-btn',
            disabled: page === 0,
            onClick: () => { page = Math.max(0, page - 1); renderModal(); },
          }, '‹ Prev'),
          h('span', { class: 'pager-info' },
            `Page ${page + 1} / ${fmtInt(totalPages)}`),
          h('button', {
            class: 'pager-btn',
            disabled: page >= totalPages - 1,
            onClick: () => { page = Math.min(totalPages - 1, page + 1); renderModal(); },
          }, 'Next ›'),
        ),
      );
    }

    function modeChip(value: 'missing' | 'found', label: string): HTMLElement {
      return h('button', {
        class: 'modal--hands__chip modal--hands__chip--mode' + (mode === value ? ' is-active' : ''),
        onClick: () => { mode = value; page = 0; renderModal(); },
      }, label);
    }

    function filterChip(value: Suit | 'all', label: string): HTMLElement {
      const isActive = suitFilter === value;
      const colorClass = (value === 'Hearts' || value === 'Diamonds')
        ? 'modal--hands__chip--red'
        : value === 'all' ? '' : 'modal--hands__chip--black';
      return h('button', {
        class: `modal--hands__chip ${colorClass}` + (isActive ? ' is-active' : ''),
        onClick: () => { suitFilter = value; page = 0; renderModal(); },
      }, label);
    }

    function renderHandRow(idx: number): HTMLElement {
      const cards = decodeHand(idx);
      // Sort cards visually: by rank (with A high) descending for a nice display
      const RANK_ORDER = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
      const display = [...cards].sort(
        (a, b) => RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank),
      );

      return h('div', { class: 'hand-row', title: `Hand index ${fmtInt(idx)}` },
        ...display.map((c) => h('div', {
          class: `hand-card hand-card--${c.suit === 'Hearts' || c.suit === 'Diamonds' ? 'red' : 'black'}`,
        },
          h('span', { class: 'hand-card__r' }, c.rank),
          h('span', { class: 'hand-card__s' }, SUIT_SYMBOL[c.suit]),
        )),
      );
    }

    renderModal();
    backdrop.appendChild(modal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.remove();
    });
    document.body.appendChild(backdrop);
  }
}
