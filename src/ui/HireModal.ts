/**
 * HireModal — a job applicant asks to be your Floor / Casino Manager.
 *
 *   HIRE      → they join the staff and walk to their post on the floor,
 *               then the window shows how they work (GOT IT closes it)
 *   There's no way to turn an applicant down (Dec 2026, the person's ask):
 *   no NOT NOW, and Esc / backdrop don't close the pitch. Applicants also
 *   wait on the floor until they're hired (visitors.ts).
 *
 *   Floor Manager (2 tables): missions and tip jars. Later he teaches hot
 *     tables (3 tables), popularity (4), and visitors (StaffTours.ts).
 *   Pit Boss (6 tables): challenges, Lucky Charms.
 *   Casino Manager (10 tables): opens pay tables for good, and walks you
 *     through one (PayTableTour).
 *
 * StaffBriefModal (bottom): click a hired manager on the floor and they go
 * over everything they do again — plus what's happening right now.
 */
import type { GameState } from '../game/state';
import {
  STAFF_ROLES, engageVisitor, releaseVisitor, hireStaff, type StaffRole,
} from '../game/visitors';
import { HOT, LESSONS, LESSON_IDS, TIPS, tipsFull, tipFill, hotTablesOn, type Lesson } from '../game/floorManager';
import { RUSH } from '../game/rushHour';
import { LUCKY_SLOTS } from '../game/challenges';
import { h } from '../utils/dom';
import { stepAside } from './helpFirst';
import { staffPortrait } from './CasinoFloor';
import { tagBox } from './tagBox';
import { PAY_STEP } from '../game/payTables';
import { Tutorial, FM_TOUR_FLAG_KEY, PB_TOUR_FLAG_KEY, PAY_TOUR_FLAG_KEY } from './Tutorial';
import { startFloorManagerTour, startPitBossTour } from './StaffTours';
import { startPayTableTour } from './PayTableTour';
import { metCasinoManager } from './openingTour';

interface Deps {
  state: GameState;
  role: StaffRole;
  onClose?: () => void;
}

const PITCH: Record<StaffRole, string> = {
  floor: 'Two tables already, boss? You need someone on the floor. I\'ll set you goals and look after the tips.',
  pit: 'Six tables and nobody handing out jobs? Finish one of mine and you win a box with a Lucky Charm in it.',
  casino: 'Ten tables! That\'s a real casino, and it needs someone on the books. Hire me and you set the prices.',
};

/** They gave the opening tour, and said they'd be back. */
const PITCH_AGAIN = 'Ten tables! Remember me, boss? I said I\'d be back. A casino this big needs someone on the books. Hire me and you set the prices.';

/** What each manager does, as [heading, text] pairs. */
function duties(role: StaffRole): [string, string][] {
  if (role === 'floor') {
    return [
      ['MISSIONS', 'Three a day, and three tougher ones a week. Finish one for a cash bonus.'],
      ['TIP JARS', `Each table's jar fills in ${TIPS.fillMs / 60_000} minutes with a share of what the casino makes. When TIP JAR at the table turns yellow, tap it to collect. I'll wave when one is full.`],
      ['MORE SOON', `I'll have more to show you at Table ${LESSONS.hot} and Table ${LESSONS.popularity}.`],
    ];
  }
  if (role === 'pit') {
    return [
      ['PIT BOSS JOBS', 'Click me and pick one of three jobs, each at one of your tables. I\'ll take you there and start the clock.'],
      ['REWARD BOXES', 'Beat the clock and you win a box. It holds a Lucky Charm or, 1 time in 10, the JACKPOT.'],
      ['LUCKY CHARMS', `Each makes one hand or suit pay more at a table. Put them on in the MANAGE tab, ${LUCKY_SLOTS} a table.`],
    ];
  }
  return [
    ['PAY TABLES', 'You decide which hands pay more at each table. Sit down and press ☰ PAY TABLE under its name.'],
    ['CUTS AND POINTS', `Slide a hand left and it pays ${PAY_STEP * 100}% less there, which gives you a point. Slide another right to spend points: ${PAY_STEP * 100}% more each.`],
    ['YOURS FOR GOOD', 'Change your prices any time. They stay with their table, even after a cash-out.'],
  ];
}

/** The manager who's talking. */
const face = (role: StaffRole): HTMLElement => h('div', { class: 'fx-hire__who' }, staffPortrait(role));

/** One tagged box per duty, with an optional RIGHT NOW box first. */
function dutyBoxes(rows: [string, string][], now: HTMLElement[] = []): HTMLElement {
  const nowBox = now.length ? tagBox('RIGHT NOW', 'green', h('ul', {}, ...now)) : null;
  nowBox?.classList.add('is-wide');
  return h('div', { class: 'fx-duties' }, nowBox, ...rows.map(([k, v]) => tagBox(k, 'brass', h('p', {}, v))));
}

export function HireModal({ state, role, onClose }: Deps): HTMLElement {
  const def = STAFF_ROLES[role];
  engageVisitor(state);
  stepAside();
  const previousFocus = document.activeElement as HTMLElement | null;
  let decided = false;

  const backdrop = h('div', { class: 'fx-modal fx-hire' });
  function close(): void {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (!decided) releaseVisitor(state);
    previousFocus?.focus?.();
    onClose?.();
  }

  const titleId = `fx-hire-${role}`;
  const title = h('h2', { id: titleId }, `JOB APPLICANT · ${def.title.toUpperCase()}`);
  const body = h('div', { class: 'fx-hire__body' });
  const foot = h('div', { class: 'fx-hire__foot' });
  const card = h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, '✎'),
      title,
    ),
    body,
    dutyBoxes(duties(role)),
    foot,
  );

  // Step 1: the pitch.
  const hire = h('button', {
    class: 'fx-hire__yes', type: 'button',
    onClick: () => {
      decided = true;
      hireStaff(state, role);
      // The Floor Manager and Pit Boss show you around instead (once per browser).
      if (role === 'floor' && !Tutorial.hasSeenKey(FM_TOUR_FLAG_KEY)) { close(); startFloorManagerTour(); return; }
      if (role === 'pit' && !Tutorial.hasSeenKey(PB_TOUR_FLAG_KEY)) { close(); startPitBossTour(state); return; }
      // So does the Casino Manager, at Table 1's pay table.
      if (role === 'casino' && !Tutorial.hasSeenKey(PAY_TOUR_FLAG_KEY)) { close(); startPayTableTour(state); return; }
      welcome();
    },
  }, `HIRE ${def.title.toUpperCase()}`) as HTMLButtonElement;
  body.append(face(role), h('div', { class: 'fx-hire__copy' },
    h('p', {}, role === 'casino' && metCasinoManager() ? PITCH_AGAIN : PITCH[role]),
    h('dl', { class: 'fx-hire__facts' },
      h('dt', {}, 'ROLE'), h('dd', {}, def.title),
      h('dt', {}, 'WAGE'), h('dd', {}, 'Free'),
    ),
  ));
  foot.append(hire);

  // Step 2: hired — how they work.
  function welcome(): void {
    title.textContent = `YOUR ${def.title.toUpperCase()}`;
    body.replaceChildren(face(role), h('div', { class: 'fx-hire__copy' },
      h('p', {}, role === 'floor'
        ? 'Right, here\'s how I work.'
        : role === 'pit'
          ? 'I\'ll be under the 52 FACTORIAL sign. Click me when you fancy a job.'
          : 'Good to be back, boss. Your pay tables are just how you left them.'),
    ));
    const ok = h('button', {
      class: 'fx-hire__yes', type: 'button',
      onClick: () => close(),
    }, 'GOT IT') as HTMLButtonElement;
    foot.replaceChildren(ok);
    if (role === 'pit') {
      state.events.emit('toast', { message: '🎯 NEW TAB · MANAGE — your Lucky Charms live here', variant: 'success' });
    }
    requestAnimationFrame(() => ok.focus({ preventScroll: true }));
  }

  backdrop.appendChild(card);
  // Before HIRE there's no way out: the applicant must be hired.
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop && decided) close(); });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (decided) close();
  };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => hire.focus());
  return backdrop;
}

/** Duties the Floor Manager teaches in a lesson, reused by the briefing. */
const LESSON_DUTY: Record<Lesson, [string, string]> = {
  hot: ['HOT TABLES', `Every few minutes I shout which table is hot. Sit down there within ${HOT.callMs / 1000} seconds and it pays ×${HOT.mult} for ${HOT.boostMs / 1000} seconds.`],
  popularity: ['POPULARITY', `Shuffling fills the bar. When it's full it's RUSH HOUR: every table pays ×${1 + RUSH.bonus} for ${RUSH.durationMs / 1000} seconds. The Shop has upgrades for it.`],
  visitors: ['VISITORS', 'Every few minutes a guest walks in with an offer. Click them to hear it: they don\'t wait long. Valet Parking in the Shop brings them sooner.'],
};

/**
 * StaffBriefModal — click a hired manager on the floor for a refresher on
 * everything they do (only the duties already taught; the rest are teased),
 * and a "right now" line: full jars, a live hot-table call.
 */
export function StaffBriefModal({ state, role, onGoTable, onClose }: {
  state: GameState;
  role: StaffRole;
  /** Jump straight to a table (e.g. the one with a full jar). */
  onGoTable?: (tableId: number) => void;
  onClose?: () => void;
}): HTMLElement {
  const def = STAFF_ROLES[role];
  const previousFocus = document.activeElement as HTMLElement | null;
  const backdrop = h('div', { class: 'fx-modal fx-hire fx-brief' });
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    previousFocus?.focus?.();
    onClose?.();
  }

  let rows: [string, string][];
  let quote: string;
  const now: HTMLElement[] = [];
  let goTable: number | null = null;
  if (role === 'floor') {
    quote = 'Need a refresher, boss? Here\'s what I look after.';
    const base = duties('floor').filter(([k]) => k !== 'MORE SOON');
    rows = [...base];
    for (const l of LESSON_IDS) if (state.fmLessons[l]) rows.push(LESSON_DUTY[l]);
    const next = LESSON_IDS.find((l) => !state.fmLessons[l]);
    if (next) {
      rows.push(['COMING UP', state.tables.length < LESSONS[next]
        ? `I'll have more to show you at Table ${LESSONS[next]}.`
        : 'I\'ll have more to show you soon. Keep shuffling.']);
    }

    // Right now: full jars, fullest jar, hot call.
    const full = state.tables.filter((t) => tipsFull(t));
    if (full.length) {
      goTable = full.sort((a, b) => a.slot - b.slot)[0]!.id;
      now.push(h('li', {}, `🫙 ${full.length === 1 ? `Table ${full[0]!.id}'s tip jar is` : `${full.length} tip jars are`} full.`));
    } else if (state.tables.length) {
      const best = [...state.tables].sort((a, b) => b.tipMs - a.tipMs)[0]!;
      const pct = Math.floor(tipFill(best) * 100);
      now.push(h('li', {}, `🫙 Fullest jar: Table ${best.id} at ${pct}%.`));
    }
    const call = state.hotCall;
    if (call && call.until > Date.now()) {
      const secs = Math.ceil((call.until - Date.now()) / 1000);
      now.push(h('li', { class: 'is-hot' }, `🔥 Table ${call.tableId} is HOT! ${secs}s left to sit down.`));
      goTable = call.tableId;
    } else if (hotTablesOn(state)) {
      now.push(h('li', {}, '🔥 No hot table right now. Keep an ear out.'));
    }
  } else {
    quote = 'Books are balanced, boss. Here\'s what I look after.';
    rows = duties('casino');
  }

  const ok = h('button', { class: 'fx-hire__yes', type: 'button', onClick: () => close() }, 'THANKS') as HTMLButtonElement;
  const foot = h('div', { class: 'fx-hire__foot' });
  if (goTable !== null && onGoTable) {
    const id = goTable;
    foot.append(h('button', {
      class: 'fx-modal__cancel fx-hire__no', type: 'button',
      onClick: () => { close(); onGoTable(id); },
    }, `GO TO TABLE ${id}`));
  }
  if (role === 'casino') {
    foot.append(h('button', {
      class: 'fx-modal__cancel fx-hire__no', type: 'button',
      onClick: () => { close(); startPayTableTour(state, true); },
    }, 'SHOW ME AGAIN'));
  }
  foot.append(ok);

  const titleId = `fx-brief-${role}`;
  backdrop.appendChild(h('div', { class: 'fx-modal__card', role: 'dialog', aria: { modal: 'true', labelledby: titleId } },
    h('div', { class: 'fx-modal__bar' },
      h('span', { class: 'fx-modal__icon', aria: { hidden: 'true' } }, role === 'floor' ? '📋' : '⚙'),
      h('h2', { id: titleId }, `YOUR ${def.title.toUpperCase()}`),
    ),
    h('div', { class: 'fx-hire__body' },
      face(role),
      h('div', { class: 'fx-hire__copy' },
        h('p', {}, quote),
      ),
    ),
    dutyBoxes(rows, now),
    foot,
  ));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey);
  requestAnimationFrame(() => ok.focus({ preventScroll: true }));
  return backdrop;
}
