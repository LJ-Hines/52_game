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
 *     tables (3 tables), popularity (4), and visitors (FMLesson.ts).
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
import { dutyBoxes } from './FMLesson';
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
  floor: '"Evening, boss. Two tables already? Then you need someone on the floor. I\'ll set you goals and look after the tips, and there\'s more I can do as the place grows."',
  pit: '"Six tables and nobody keeping the players on their toes? I hand out jobs, boss. Finish one and you get a reward box, and inside are Lucky Charms for your tables."',
  casino: '"Ten tables. That\'s not a room any more, that\'s a casino, and a casino needs someone running the books. Hire me and you\'ll set the prices at every table."',
};

/** They gave the opening tour, and said they'd be back. */
const PITCH_AGAIN = '"Ten tables! Remember me, boss? I showed you round when you had one, and I said I\'d be back. A casino this big needs someone running the books. Hire me and you\'ll set the prices at every table."';

/** What each manager does, as [heading, text] pairs. */
function duties(role: StaffRole): [string, string][] {
  if (role === 'floor') {
    return [
      ['MISSIONS', 'I\'ll hand you three daily missions and three tougher weekly ones; they show next to the floor. Finish one for a cash bonus.'],
      ['TIP JARS', `Every table gets a tip jar. It fills in ${TIPS.fillMs / 60_000} minutes of dealing with a share of what the whole casino makes, on top of your payout. The more you earn while it fills, the more is in it. Sit at the table and tap TIP JAR to collect. When a jar is full I'll walk over and wave so you know.`],
      ['MORE SOON', `I'll have something new to show you when you open Table ${LESSONS.hot}, and again at Table ${LESSONS.popularity}.`],
    ];
  }
  if (role === 'pit') {
    return [
      ['PIT BOSS JOBS', 'Click me and I\'ll offer three jobs, each on one of your tables. Pick one and I\'ll walk over and start the clock.'],
      ['REWARD BOXES', 'Finish the job in time and you win a reward box. Open it and it spins out a Lucky Charm, or 1 time in 10 the JACKPOT. The jackpot builds from 15% of every shuffle and shows on the top-left board.'],
      ['LUCKY CHARMS', `Each charm makes one hand or one suit pay more, like "Straights +20%". Put them on your tables in the MANAGE tab, ${LUCKY_SLOTS} per table (more slots in the Shop). They multiply with the table's other bonuses.`],
    ];
  }
  return [
    ['PAY TABLES', 'Every table has its own pay table: sit down and press ☰ PAY TABLE under its name. You decide which hands pay more there.'],
    ['CUTS AND POINTS', `Cut a hand and it pays ${PAY_STEP * 100}% less at that table, which gives you a point. Each point adds ${PAY_STEP * 100}% to another hand there, and points stack.`],
    ['YOURS FOR GOOD', 'Change your prices any time. They stay when you cash out: buy a table again and it opens with the same ones.'],
  ];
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

  const badge = (): HTMLElement => h('div', { class: `fx-hire__badge fx-hire__badge--${role}`, aria: { hidden: 'true' } },
    h('b', {}, role === 'floor' ? 'FM' : role === 'pit' ? 'PB' : 'CM'),
    h('span', {}, def.post === 'left' ? 'TOP-LEFT POST' : def.post === 'centre' ? 'UNDER THE SIGN' : 'TOP-RIGHT POST'));

  // Step 1: the pitch.
  const hire = h('button', {
    class: 'fx-hire__yes', type: 'button',
    onClick: () => {
      decided = true;
      hireStaff(state, role);
      // The Floor Manager and Pit Boss show you around instead (once per browser).
      if (role === 'floor' && !Tutorial.hasSeenKey(FM_TOUR_FLAG_KEY)) { close(); startFloorManagerTour(); return; }
      if (role === 'pit' && !Tutorial.hasSeenKey(PB_TOUR_FLAG_KEY)) { close(); startPitBossTour(); return; }
      // So does the Casino Manager, at Table 1's pay table.
      if (role === 'casino' && !Tutorial.hasSeenKey(PAY_TOUR_FLAG_KEY)) { close(); startPayTableTour(state); return; }
      welcome();
    },
  }, `HIRE ${def.title.toUpperCase()}`) as HTMLButtonElement;
  body.append(badge(), h('div', { class: 'fx-hire__copy' },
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
    body.replaceChildren(badge(), h('div', { class: 'fx-hire__copy' },
      h('p', {}, role === 'floor'
        ? '"Right, here\'s how I work."'
        : role === 'pit'
          ? '"I\'ll be under the 52 FACTORIAL sign. Come and see me when you fancy a job. Your charms live in the new MANAGE tab."'
          : '"Good to be back, boss. Your pay tables are just how you left them."'),
    ));
    const ok = h('button', {
      class: 'fx-hire__yes', type: 'button',
      onClick: () => close(),
    }, 'GOT IT') as HTMLButtonElement;
    foot.replaceChildren(ok);
    if (role === 'pit') {
      state.events.emit('toast', { message: '🎯 NEW TAB · MANAGE — your Lucky Charms live here', variant: 'success' });
    }
    requestAnimationFrame(() => ok.focus());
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
  hot: ['HOT TABLES', `Every few minutes I shout "TABLE N IS HOT!" and that table lights up on the floor. Sit down at it within ${HOT.callMs / 1000} seconds and it pays ×${HOT.mult} for ${HOT.boostMs / 1000} seconds.`],
  popularity: ['POPULARITY', `Keep shuffling and the popularity meter fills. When it's full it's RUSH HOUR: a crowd pours in and every table pays ×${1 + RUSH.bonus} for ${RUSH.durationMs / 1000} seconds. Three Shop upgrades make it even better.`],
  visitors: ['VISITORS', 'Every few minutes a guest walks in: a High Roller, the Shuffler, the Cash Prize host and others, each with their own offer. Click them (or the "IS HERE" sign) to hear them out. They don\'t wait around for long. Valet Parking in the Shop brings them sooner.'],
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
    quote = '"Need a refresher, boss? Here\'s everything I look after."';
    const base = duties('floor').filter(([k]) => k !== 'MORE SOON');
    rows = [...base];
    for (const l of LESSON_IDS) if (state.fmLessons[l]) rows.push(LESSON_DUTY[l]);
    const next = LESSON_IDS.find((l) => !state.fmLessons[l]);
    if (next) {
      rows.push(['COMING UP', state.tables.length < LESSONS[next]
        ? `I'll have something new to show you when you open Table ${LESSONS[next]}.`
        : 'I\'ll have something new to show you soon. Keep shuffling.']);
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
    quote = '"Books are balanced, boss. Here\'s what I look after."';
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
      h('div', { class: `fx-hire__badge fx-hire__badge--${role}`, aria: { hidden: 'true' } },
        h('b', {}, role === 'floor' ? 'FM' : role === 'pit' ? 'PB' : 'CM'), h('span', {}, 'ON DUTY')),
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
  requestAnimationFrame(() => ok.focus());
  return backdrop;
}
