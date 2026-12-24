/**
 * GamePanel — the Game tab, casino-floor layout.
 *
 *   ┌ quick ┐┌──────────── stage ────────────┐┌─ rail ─┐
 *   │ shop  ││ casino floor                  ││missions│
 *   │       ││   or the selected table's     ││ rare   │
 *   │       ││   card view                   ││ hands  │
 *   │       ││          [ SHUFFLE ]          ││        │
 *   └───────┘└───────────────────────────────┘└────────┘
 *
 * The stage is the casino floor from the start. Clicking a table zooms
 * in and opens its card view; ◀ FLOOR (or Esc) goes back.
 *
 * Card rows are virtualised: every row keeps its header (hands + payout)
 * up to date, but only rows near the viewport hold their 52 card nodes.
 */
import type { GameState, LineState } from '../../game/state';
import { maxMultiHandTier } from '../../game/sets';
import type { ShuffleEngine } from '../../game/shuffle';
import type { Purchases } from '../../game/purchase';
import type { HandType } from '../../core/types';
import { SUIT_SYMBOL } from '../../core/types';
import { TABLE_DECK_COUNT, charmSummary } from '../../game/tables';
import { formatMoney } from '../../utils/format';
import { tableUpgradesOpen } from '../../game/angelPrestige';
import { selectTalent } from '../TalentLedger';
import { openOfficePage } from './ManagePanel';
import type { Destination } from '../NewsBubble';
import { TableAutoSwitch } from '../AutoBuySwitch';
import { currentGuideStep, type GuideLink } from '../../game/guide';
import { h } from '../../utils/dom';
import { CasinoFloor } from '../CasinoFloor';
import { GameRail } from '../GameRail';
import { QuickShop } from '../QuickShop';
import { buyAllTitle } from '../BuyAllButton';
import { planBuyAll } from '../../game/buyAll';
import { markLineVisible, markLineHidden, clearLineVisibility } from '../lineVisibility';
import { TOUR_EVENT, type TourEventDetail } from '../Tutorial';
import { GamblerModal } from '../GamblerModal';
import { CasinoBonusPicker } from '../CasinoBonusPicker';
import { autoIntervalMs } from '../../game/trials';
import { rushActive, rushBonus, rushDurationMs } from '../../game/rushHour';
import { VISITOR_NAMES, visitorAvailable, visitorStays, applicantRole, type StaffRole } from '../../game/visitors';
import { HireModal, FMLessonModal, StaffBriefModal } from '../HireModal';
import { PitBossModal } from '../PitBossModal';
import { replayClass } from '../replayClass';
import { RewardBoxModal } from '../RewardBoxModal';
import { CHALLENGES, fmtGoal, tickChallenges } from '../../game/challenges';
import { ComboMeter } from '../ComboMeter';
import { PinnedTracker } from '../PinnedTracker';
import { collectTips, tipCap, tipsFull, TIPS, HOT, pendingLesson, hotBoostMs } from '../../game/floorManager';
import { VisitorModal, type DealKind } from '../VisitorModals';
import { OfferChip } from '../OfferChip';
import { PayTableModal, PAY_TABLE_CLOSE_EVENT } from '../PayTableModal';
import { MYSTERY_NAME, multiHandHint, multiHandKnown, multiHandProgress, tableUpgradeKnown } from '../../game/mysteries';
import { payTablesUnlocked, payPoints } from '../../game/payTables';
import { autoOn } from '../../game/prestigePerks';

interface Deps {
  state: GameState;
  engine: ShuffleEngine;
  purchases: Purchases;
  onOpenShop?: () => void;
  /** Open another tab (the floor's scoreboards link to Archive / Leaderboard). */
  onOpenView?: (view: 'archive' | 'leaderboard' | 'hands' | 'achievements' | 'manage') => void;
  /** Go to one thing on another tab and light it up. */
  onGoTo?: (to: Destination) => void;
}

const HAND_VAR: Partial<Record<HandType, string>> = {
  'One Pair': 'var(--hand-one-pair)',
  'Two Pair': 'var(--hand-two-pair)',
  'Three of a Kind': 'var(--hand-three)',
  'Straight': 'var(--hand-straight)',
  'Flush': 'var(--hand-flush)',
  'Full House': 'var(--hand-full-house)',
  'Four of a Kind': 'var(--hand-four)',
  'Straight Flush': 'var(--hand-straight-flush)',
  'Royal Flush': 'var(--hand-royal)',
};
const handColor = (t: HandType): string => HAND_VAR[t] ?? 'var(--text-dim)';

/** Pixel-art tip jar (16×20): glass with a brass lid, filling with coins. */
function jarIcon(frac: number, full: boolean): string {
  const f = Math.round(Math.max(0, Math.min(1, frac)) * 13); // coin rows, bottom up (y 18 → 6)
  let coins = '';
  for (let k = 0; k < f; k++) {
    const y = 18 - k;
    const x = y === 18 ? 4 : 3, w = y === 18 ? 8 : 10;
    coins += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${k % 2 ? '#d68f1c' : '#b8740f'}"/>`;
    // coin rims: a staggered row of darker edges
    if (k % 2 === 0) for (let cx = x + (k % 4 ? 1 : 0); cx < x + w; cx += 3) coins += `<rect x="${cx}" y="${y}" width="1" height="1" fill="#6e4206"/>`;
  }
  if (f > 0) {
    const top = 19 - f;
    coins += `<rect x="3" y="${top}" width="10" height="1" fill="${full ? '#fff1c4' : '#f6c64a'}"/>`;
    if (full) coins += '<rect x="6" y="5" width="3" height="1" fill="#f6c64a"/><rect x="5" y="4" width="2" height="1" fill="#fff1c4"/>';
  }
  return '<svg class="fx-tv__ico fx-tv__ico--jar" viewBox="0 0 16 20" shape-rendering="crispEdges" aria-hidden="true">'
    // lid
    + '<rect x="3" y="0" width="10" height="4" fill="#1a0e06"/><rect x="4" y="1" width="8" height="2" fill="#c9a14a"/><rect x="4" y="1" width="8" height="1" fill="#f0c674"/>'
    // glass: neck, shoulders, body, base (dark outline, blue-grey glass)
    + '<rect x="4" y="4" width="8" height="1" fill="#1a0e06"/>'
    + '<rect x="2" y="5" width="12" height="14" fill="#1a0e06"/><rect x="3" y="19" width="10" height="1" fill="#1a0e06"/>'
    + '<rect x="3" y="6" width="10" height="12" fill="#3d6670"/><rect x="4" y="5" width="8" height="1" fill="#3d6670"/><rect x="4" y="18" width="8" height="1" fill="#3d6670"/>'
    + coins
    // shine on the glass
    + '<rect x="4" y="7" width="1" height="8" fill="#d6f1f5" opacity=".8"/><rect x="5" y="6" width="1" height="1" fill="#d6f1f5" opacity=".8"/>'
    + '</svg>';
}
/** Pixel-art deck of cards (a fanned stack of three, red backs). */
const DECK_ICON = '<svg class="fx-tv__ico fx-tv__ico--deck" viewBox="0 0 20 20" shape-rendering="crispEdges" aria-hidden="true">'
  + '<rect x="7" y="1" width="12" height="16" fill="#1a0e06"/><rect x="8" y="2" width="10" height="14" fill="#f6ecd8"/>'
  + '<rect x="4" y="2" width="12" height="16" fill="#1a0e06"/><rect x="5" y="3" width="10" height="14" fill="#f6ecd8"/>'
  + '<rect x="1" y="3" width="12" height="16" fill="#1a0e06"/><rect x="2" y="4" width="10" height="14" fill="#f6ecd8"/>'
  + '<rect x="3" y="5" width="8" height="12" fill="#b3263a"/>'
  + '<rect x="4" y="6" width="6" height="10" fill="#d8475c"/>'
  + '<rect x="6" y="8" width="2" height="6" fill="#f6ecd8"/><rect x="5" y="10" width="4" height="2" fill="#f6ecd8"/>'
  + '</svg>';

/** Goal card: the button's label, and the page it opens, by link. */
const GOAL_GO: Record<NonNullable<GuideLink>, [string, string]> = {
  shop: ['SHOP ›', 'the Shop'],
  achievements: ['TROPHIES ›', 'Achievements'],
  talents: ['LEDGER ›', 'the Talent Ledger'],
  hands: ['HANDS ›', 'the Collection'],
  cashout: ['CASH OUT ›', 'the cash-out desk'],
};

export function GamePanel({ state, engine, purchases, onOpenShop, onOpenView, onGoTo }: Deps): HTMLElement {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── Stage ───────────────────────────────────────────────────────────
  // Clicking the visitor (on the floor or via the stage chip) opens his game.
  let gambleOpen = false;
  function openVisitor(): void {
    if (gambleOpen || !visitorAvailable(state)) return;
    gambleOpen = true;
    const onClose = (): void => { gambleOpen = false; syncVisitor(); };
    const kind = state.visitor?.kind;
    const role = kind ? applicantRole(kind) : null;
    document.body.appendChild(role
      ? HireModal({ state, role, onClose })
      : !kind || kind === 'gambler' || applicantRole(kind)
        ? GamblerModal({ state, onClose })
        : VisitorModal({ state, kind: kind as DealKind, onClose }));
  }
  // Table upgrade picker — from the table header or a table's floor tag.
  let pickerOpen = false;
  function openUpgrade(tableId?: number): void {
    if (pickerOpen) return;
    if (tableId !== undefined && tableId !== state.activeTableId) purchases.selectTable(tableId);
    if (!purchases.canUpgradeTable().ok) return;
    pickerOpen = true;
    document.body.appendChild(CasinoBonusPicker({ state, purchases, onClose: () => { pickerOpen = false; } }));
  }
  // Click a hired manager on the floor: they go over their duties again.
  let briefOpen = false;
  /** Jump to a table from a modal: zoom in from the floor, or switch seats. */
  function goTable(id: number): void {
    if (floorShowing()) floor.enterTable(id);
    else purchases.openTable(id);
  }
  /** Reward boxes: the case-opening popup. */
  function openBoxes(): void {
    if (document.querySelector('.fx-case')) return;
    document.body.appendChild(RewardBoxModal({
      state,
      onManage: (charm) => onGoTo?.({ view: 'manage', office: 'charms', find: `.fx-charm[data-charm="${charm.id}"]` }),
    }));
  }
  function openStaffBrief(role: StaffRole): void {
    if (briefOpen) return;
    briefOpen = true;
    if (role === 'pit') {
      document.body.appendChild(PitBossModal({
        state, onGoTable: goTable, onOpenBox: openBoxes,
        onClose: () => { briefOpen = false; },
      }));
      return;
    }
    document.body.appendChild(StaffBriefModal({
      state, role,
      onGoTable: (id) => floor.enterTable(id),
      onClose: () => { briefOpen = false; },
    }));
  }
  const floor = new CasinoFloor({
    state, purchases, onVisitor: openVisitor, onOpenView, onStaff: openStaffBrief,
    onUpgradeTable: (id) => openUpgrade(id),
  });

  // "Someone walked in" chip — works on the floor, at a table, or before
  // the floor is unlocked.
  const visitorText = h('span', { class: 'fx-visitor__text' }, '');
  const visitorChip = h('button', {
    class: 'fx-visitor', type: 'button', hidden: true,
    title: 'Someone walked into the casino: click to talk to them',
    onClick: () => openVisitor(),
  },
    h('span', { class: 'fx-visitor__icon', aria: { hidden: 'true' } }, '!'),
    visitorText,
  );
  function syncVisitor(): void {
    const v = state.visitor;
    const show = !!v && visitorAvailable(state);
    visitorChip.hidden = !show;
    if (!show || !v) return;
    const secs = Math.max(0, Math.ceil((v.leaveAt - Date.now()) / 1000));
    const text = `${VISITOR_NAMES[v.kind].toUpperCase()} IS HERE` + (v.phase === 'waiting' && !visitorStays(state, v.kind) ? ` · ${secs}S` : '');
    if (visitorText.textContent !== text) visitorText.textContent = text;
  }

  const backBtn = h('button', {
    class: 'fx-back', type: 'button', title: 'Back to the casino floor (Esc)',
    onClick: () => purchases.openTable(null),
  }, '◀ FLOOR');
  // Table title doubles as a table switcher: click it for every table on
  // the floor and jump straight to another one (no trip back to the floor).
  const tvTitleText = h('span', {}, 'TABLE 1');
  const tvTitle = h('button', {
    class: 'fx-tv__title fx-tv__switch', type: 'button',
    title: 'Switch table',
    aria: { haspopup: 'listbox', expanded: 'false' },
    onClick: () => (menuOpen ? closeMenu() : openMenu()),
  }, tvTitleText, h('span', { class: 'fx-tv__caret', aria: { hidden: 'true' } }, '▾')) as HTMLButtonElement;
  const tvMenu = h('div', { class: 'fx-tv__menu', role: 'listbox', aria: { label: 'Tables' }, hidden: true });
  /** Step to the previous / next table (wraps around); [ and ] do the same. */
  function stepTable(dir: -1 | 1): void {
    const n = state.tables.length;
    if (n < 2) return;
    const cur = state.floorOpenTableId ?? state.activeTableId;
    const i = Math.max(0, state.tables.findIndex((t) => t.id === cur));
    const next = state.tables[(i + dir + n) % n]!;
    closeMenu();
    purchases.openTable(next.id);
  }
  const tvPrev = h('button', {
    class: 'fx-tv__nav fx-tv__nav--prev', type: 'button', title: 'Previous table ([)', aria: { label: 'Previous table' },
    onClick: () => stepTable(-1),
  }, '◀') as HTMLButtonElement;
  const tvNext = h('button', {
    class: 'fx-tv__nav fx-tv__nav--next', type: 'button', title: 'Next table (])', aria: { label: 'Next table' },
    onClick: () => stepTable(1),
  }, '▶') as HTMLButtonElement;
  let menuOpen = false;
  let menuPaintAt = 0;
  // Rows are built once per table and updated in place, so a repaint never
  // swaps a button out from under a click or keyboard focus.
  const menuRows = new Map<number, { btn: HTMLElement; meta: HTMLElement; tags: HTMLElement; earn: HTMLElement; sig: string }>();
  const menuHead = h('div', { class: 'fx-tv__menu-head' }, h('span', {}, 'JUMP TO TABLE'), h('span', {}, 'EARNED'));
  function paintMenu(): void {
    menuPaintAt = performance.now();
    const now = Date.now();
    const cur = state.activeTableId;
    const call = state.hotCall && state.hotCall.until > now ? state.hotCall.tableId : null;
    if (menuRows.size !== state.tables.length) {
      menuRows.clear();
      for (const t of state.tables) {
        const meta = h('span', { class: 'fx-tv__opt-meta' });
        const tags = h('span', { class: 'fx-tv__opt-tags' });
        const earn = h('span', { class: 'fx-tv__opt-earn' });
        const id = t.id;
        const btn = h('button', {
          class: 'fx-tv__opt', type: 'button', role: 'option', dataset: { table: String(id) },
          onClick: () => { closeMenu(); if (state.floorOpenTableId !== id) purchases.openTable(id); },
        }, h('span', { class: 'fx-tv__opt-name' }, `TABLE ${id}`), meta, tags, earn);
        menuRows.set(id, { btn, meta, tags, earn, sig: '' });
      }
      tvMenu.replaceChildren(menuHead, ...Array.from(menuRows.values(), (r) => r.btn));
    }
    for (const t of state.tables) {
      const r = menuRows.get(t.id);
      if (!r) continue;
      const isCur = t.id === cur;
      r.btn.classList.toggle('is-current', isCur);
      r.btn.setAttribute('aria-selected', String(isCur));
      const m = `LV ${t.charms.length + 1} · ${t.lines.length}/${TABLE_DECK_COUNT} decks`;
      if (r.meta.textContent !== m) r.meta.textContent = m;
      const e = formatMoney(t.earned);
      if (r.earn.textContent !== e) r.earn.textContent = e;
      const tg: [string, string][] = [];
      if (call === t.id) tg.push(['is-hot', '🔥 HOT']);
      if (t.boostUntil > now) tg.push(['is-boost', `×${HOT.mult}`]);
      if (rushActive(state, now)) tg.push(['is-boost', `RUSH ×${(1 + rushBonus(state)).toFixed(2).replace(/\.?0+$/, '')}`]);
      if (state.staff.floor && tipsFull(t, state)) tg.push(['is-tips', 'TIPS FULL']);
      if (t.lines.length >= TABLE_DECK_COUNT) tg.push(['is-up', 'FULL']);
      const sig = tg.map((x) => x[1]).join('|');
      if (sig !== r.sig) {
        r.sig = sig;
        r.tags.replaceChildren(...tg.map(([c, txt]) => h('span', { class: 'fx-tv__tag ' + c }, txt)));
      }
    }
  }
  function openMenu(): void {
    if (menuOpen) return;
    menuOpen = true;
    paintMenu();
    tvMenu.hidden = false;
    tvTitle.setAttribute('aria-expanded', 'true');
    tvTitle.classList.add('is-open');
    document.addEventListener('pointerdown', onMenuOutside, true);
    document.addEventListener('keydown', onMenuKey, true);
    requestAnimationFrame(() => tvMenu.querySelector<HTMLElement>('.fx-tv__opt.is-current')?.focus());
  }
  function closeMenu(): void {
    if (!menuOpen) return;
    menuOpen = false;
    tvMenu.hidden = true;
    tvTitle.setAttribute('aria-expanded', 'false');
    tvTitle.classList.remove('is-open');
    document.removeEventListener('pointerdown', onMenuOutside, true);
    document.removeEventListener('keydown', onMenuKey, true);
  }
  function onMenuOutside(e: Event): void {
    const t = e.target as Node | null;
    if (t && (tvMenu.contains(t) || tvTitle.contains(t))) return;
    closeMenu();
  }
  function onMenuKey(e: KeyboardEvent): void {
    const opts = Array.from(tvMenu.querySelectorAll<HTMLElement>('.fx-tv__opt'));
    const i = opts.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); tvTitle.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      const n = opts.length; if (!n) return;
      const next = e.key === 'ArrowDown' ? (i + 1 + n) % n : (i - 1 + n) % n;
      opts[i < 0 ? 0 : next]?.focus();
    } else if (e.code === 'Space') {
      // Don't shuffle while picking; Space/Enter press the focused option.
      e.stopPropagation();
    }
  }
  const tvSub = h('div', { class: 'fx-tv__sub' }, '');
  // Pay table (unlocked by the Casino Manager): this table's tuning.
  function openPayTable(tableId: number): void {
    if (document.querySelector('.fx-paytable')) return;
    document.body.appendChild(PayTableModal({ state, tableId, onClose: () => syncHead() }));
  }
  const payBtn = h('button', {
    class: 'fx-tv__pay', type: 'button', hidden: true,
    title: 'Tune what this table pays for each hand',
    onClick: () => openPayTable(state.activeTable.id),
  }, '') as HTMLButtonElement;
  // Automatic buying for this table, on or off.
  const autoBuyBtn = TableAutoSwitch(state, 'fx-tv__auto');
  // Shuffle value: what this table made on its last shuffle, centred on
  // the top of the table, with the hot-table timer beside it.
  const tvGain = h('b', { class: 'fx-tv__gain' }, '$0');
  // Rush Hour: a row of flames along the top of the value box and a ×N tag
  // beside the number, so the buff shows on the table itself.
  const rushTag = h('span', { class: 'fx-tv__rush-x', hidden: true }, '');
  const rushFire = h('span', { class: 'fx-tv__rush-fire', aria: { hidden: 'true' } },
    ...Array.from({ length: 14 }, (_, i) => h('i', { style: { '--i': String(i) } })));
  const tvValue = h('div', { class: 'fx-tv__value', title: 'What this table made on its last shuffle' },
    rushFire, h('small', { class: 'fx-tagbox__tag' }, 'SHUFFLE VALUE'), h('div', { class: 'fx-tv__gainrow' }, tvGain, rushTag));
  const tvValueLabel = tvValue.querySelector('small')!;
  const rushFill = h('i', {});
  tvValue.appendChild(h('span', { class: 'fx-tv__rush-bar', aria: { hidden: 'true' } }, rushFill));
  // Table actions: buy a deck for this table / upgrade it once it's full.
  const deckBtn = h('button', {
    class: 'fx-tv__act', type: 'button',
    onClick: () => { purchases.buyLine(); },
  }) as HTMLButtonElement;
  const upBtn = h('button', {
    class: 'fx-tv__act fx-tv__act--up', type: 'button', hidden: true,
    onClick: () => openUpgrade(),
  }) as HTMLButtonElement;
  // Tip jar: empties into cash; glows when full.
  const tipBtn = h('button', {
    class: 'fx-tv__act fx-tv__act--tip', type: 'button',
    onClick: () => {
      const amt = collectTips(state, state.activeTable.id);
      if (amt > 0) {
        state.events.emit('toast', { message: `TIP JAR EMPTIED · +${formatMoney(amt)}`, variant: 'success' });
        tipBtn.classList.remove('is-collect'); requestAnimationFrame(() => tipBtn.classList.add('is-collect'));
      }
    },
  }) as HTMLButtonElement;
  // Multi-Hand lives beside BUY DECK (one more scored hand per deck).
  const multiBtn = h('button', {
    class: 'fx-tv__act fx-tv__act--multi', type: 'button',
    onClick: () => { purchases.buyMultiHand(); },
  }) as HTMLButtonElement;
  // Buy All: the decks and Multi-Hand this table can afford.
  const allBtn = h('button', {
    class: 'fx-tv__act fx-tv__act--all', type: 'button',
    onClick: () => { purchases.buyAllForTable(); },
  }) as HTMLButtonElement;
  // Hot-table bonus countdown (Floor Manager's call, claimed by sitting down).
  const flames = (): HTMLElement => h('span', { class: 'fx-fire', aria: { hidden: 'true' } },
    ...[0, 1, 2, 3, 4].map((i) => h('i', { style: { '--i': String(i) } })));
  const hotTime = h('b', { class: 'fx-tv__hot-time' }, '');
  const hotFill = h('i', {});
  const hotBadge = h('div', { class: 'fx-tv__hot', hidden: true, role: 'status' },
    flames(),
    h('small', { class: 'fx-tagbox__tag' }, `HOT TABLE · ×${HOT.mult}`),
    h('div', { class: 'fx-tv__hot-txt' }, hotTime),
    h('span', { class: 'fx-tv__hot-bar', aria: { hidden: 'true' } }, hotFill),
  );
  // Another table is hot: a one-click jump there.
  const hotCallBtn = h('button', {
    class: 'fx-tv__hotcall', type: 'button', hidden: true,
    onClick: () => { const c = state.hotCall; if (c) purchases.openTable(c.tableId); },
  }, flames(), h('span', {}, '')) as HTMLButtonElement;
  // Pit Boss challenge running at this table: goal, progress and clock.
  const chName = h('small', { class: 'fx-tagbox__tag' }, '');
  const chNum = h('b', {}, '');
  const chFill = h('i', {});
  const chBadge = h('div', { class: 'fx-tv__ch', hidden: true, role: 'status' },
    h('span', { class: 'fx-tv__ch-icon', aria: { hidden: 'true' } }, '◎'),
    chName,
    h('div', { class: 'fx-tv__ch-txt' }, chNum),
    h('span', { class: 'fx-tv__ch-bar', aria: { hidden: 'true' } }, chFill),
  );
  // …or at another table: a jump button.
  const chOther = h('button', {
    class: 'fx-tv__chcall', type: 'button', hidden: true,
    onClick: () => { const a = state.pit.active; if (a) purchases.openTable(a.tableId); },
  }, '') as HTMLButtonElement;
  const tvMid = h('div', { class: 'fx-tv__mid' }, tvValue, hotBadge, chBadge);
  let gainShownAt = 0;
  const tvActs = h('div', { class: 'fx-tv__acts' }, tipBtn, multiBtn, deckBtn, upBtn, allBtn);
  const linesEl = h('div', { class: 'fx-lines' });
  const tableview = h('div', { class: 'fx-tableview' },
    h('div', { class: 'fx-tv__head' },
      h('div', { class: 'fx-tv__left' },
        backBtn,
        h('div', { class: 'fx-tv__titles' }, h('div', { class: 'fx-tv__titlerow' }, tvPrev, tvTitle, tvNext), tvMenu, tvSub, h('div', { class: 'fx-tv__tools' }, payBtn, autoBuyBtn.el), hotCallBtn, chOther),
      ),
      tvMid,
      tvActs,
    ),
    linesEl,
  );


  // ── The felt under the card view: padded rail, weave and a printed
  // casino emblem (DOM SVG so it uses the game's pixel font). It sits behind
  // the scrolling rows and doesn't scroll with them.
  const felt = h('div', { class: 'fx-felt', aria: { hidden: 'true' } });
  felt.innerHTML = `
    <svg class="fx-felt__print" viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <path id="fx-felt-top" d="M 60 200 A 140 140 0 0 1 340 200" />
        <path id="fx-felt-bot" d="M 52 205 A 148 148 0 0 0 348 205" />
      </defs>
      <circle cx="200" cy="200" r="168" class="ring" />
      <circle cx="200" cy="200" r="112" class="ring ring--in" />
      <text class="arc"><textPath href="#fx-felt-top" startOffset="50%" text-anchor="middle">★ THE 52! CASINO ★</textPath></text>
      <text class="arc arc--sm"><textPath href="#fx-felt-bot" startOffset="50%" text-anchor="middle">PAIRS PAY · FLUSHES PAY MORE · ROYALS PAY THE HOUSE</textPath></text>
      <text x="200" y="196" class="big" text-anchor="middle">52!</text>
      <text x="138" y="248" class="suit" text-anchor="middle">♠</text>
      <text x="179" y="248" class="suit r" text-anchor="middle">♥</text>
      <text x="221" y="248" class="suit r" text-anchor="middle">♦</text>
      <text x="262" y="248" class="suit" text-anchor="middle">♣</text>
    </svg>
    <span class="fx-felt__plate"></span>`;
  const feltPlate = felt.querySelector<HTMLElement>('.fx-felt__plate')!;

  // ── Current goal (bottom-left) + controls (bottom-right, floor only) ──
  const goalStar = h('span', { class: 'fx-goal__star', aria: { hidden: 'true' } }, '★');
  const goalStep = h('div', { class: 'fx-goal__step', hidden: true }, '');
  const goalText = h('div', { class: 'fx-goal__text' }, '');
  const goalFill = h('span', { class: 'fx-goal__fill' });
  const goalGo = h('span', { class: 'fx-goal__go', hidden: true }, 'SHOP ›');
  const goal = h('div', { class: 'fx-goal', aria: { live: 'polite' } },
    h('span', { class: 'fx-tagbox__tag fx-cardtag fx-cardtag--next' }, 'NEXT', h('br'), 'STEP'),
    goalStar,
    h('div', { class: 'fx-goal__body' }, goalStep, goalText, h('span', { class: 'fx-goal__bar' }, goalFill)),
    goalGo,
  );
  // Most steps are bought in the Shop; achievement steps open Achievements.
  goal.addEventListener('click', () => {
    if (goalLink === 'achievements') onOpenView?.('achievements');
    else if (goalLink === 'talents') { openOfficePage('talents'); selectTalent(goalTalent); onOpenView?.('manage'); }
    else if (goalLink === 'cashout') { openOfficePage('cash'); onOpenView?.('manage'); }
    else if (goalLink === 'hands') onOpenView?.('hands');
    else if (goalLink === 'shop') onOpenShop?.();
  });
  // Pinned achievement sits just above the goal card.
  const pinned = PinnedTracker({ state, onOpen: () => onOpenView?.('achievements') });
  const goalStack = h('div', { class: 'fx-goalstack' }, pinned.el, goal);
  const keyRow = (k: string, what: string): HTMLElement =>
    h('div', { class: 'fx-controls__row' }, h('kbd', {}, k), h('span', {}, what));
  const controls = h('div', { class: 'fx-controls' },
    keyRow('DRAG', 'move the camera'),
    keyRow('WHEEL', 'zoom in and out'),
    keyRow('CLICK', 'sit at a table'),
    keyRow('SPACE', 'shuffle'),
    keyRow('ESC', 'back to the floor'),
  );

  /** One clear next step, like a quest tracker: the guided path first
   *  (src/game/guide.ts), then the endless fill-and-upgrade goal. */
  let goalLink: GuideLink = null;
  let goalTalent = 'table_upgrades';
  /** Step number shown last (Infinity once the path is done). */
  let lastStepN: number | undefined;
  let starTimer = 0;
  function syncGoal(): void {
    pinned.refresh();
    const t = state.activeTable;
    let text: string;
    let pct: number;
    let hint = '';
    let step = '';
    const g = currentGuideStep(state, purchases);
    const canUpgrade = tableUpgradesOpen(state.angel.levels);
    if (g) {
      text = g.text; pct = g.pct; hint = g.hint; goalLink = g.link;
      if (g.talent) goalTalent = g.talent;
      step = `STEP ${g.n} OF ${g.total}`;
    } else if (t.lines.length < TABLE_DECK_COUNT || !canUpgrade) {
      text = `Fill Table ${t.id} to 52 decks${canUpgrade ? ' to upgrade it' : ''} (${t.lines.length}/52)`;
      pct = t.lines.length / TABLE_DECK_COUNT;
      goalLink = 'shop';
    } else {
      const cost = purchases.canUpgradeTable().cost;
      text = `Upgrade Table ${t.id} to level ${t.charms.length + 2} (${formatMoney(cost)}) and pick its type`;
      pct = Math.min(1, state.cash / cost);
      goalLink = 'shop';
    }
    // A step just finished: the card flashes and shows a tick for a moment.
    // (Only forwards: a cash-out sends the path back a few steps quietly.)
    const n = g ? g.n : Infinity;
    if (lastStepN !== undefined && n > lastStepN) {
      replayClass(goal, 'is-done');
      goalStar.textContent = '✓';
      window.clearTimeout(starTimer);
      starTimer = window.setTimeout(() => { goalStar.textContent = '★'; goal.classList.remove('is-done'); }, 1600);
    }
    lastStepN = n;
    const link = goalLink !== null;
    goal.classList.toggle('is-link', link);
    goalGo.hidden = !link;
    const [go, opens] = GOAL_GO[goalLink ?? 'shop'];
    if (goalGo.textContent !== go) goalGo.textContent = go;
    goal.title = hint + (link ? (hint ? '\n' : '') + `Click to open ${opens}` : '');
    if (goalStep.textContent !== step) goalStep.textContent = step;
    goalStep.hidden = !step;
    if (goalText.textContent !== text) goalText.textContent = text;
    goalFill.style.width = `${Math.round(pct * 100)}%`;
  }

  const shuffleBtn = h('button', {
    class: 'fx-shuffle', type: 'button',
    onClick: () => doShuffle(),
  }, 'SHUFFLE');

  function doShuffle(): void {
    shuffleBtn.classList.add('is-press');
    window.setTimeout(() => shuffleBtn.classList.remove('is-press'), 90);
    engine.shuffleAll({ manual: true });
  }

  // Shuffle-chain meter, just above SHUFFLE.
  const combo = ComboMeter(state);
  // The Shuffler's bonus, the Fortune Teller's card and money out with the Investor.
  const offers = OfferChip(state);

  // Auto-Shuffle lives beside SHUFFLE: locked → buy → on/off.
  const autoBtn = h('button', {
    class: 'fx-auto', type: 'button',
    onClick: () => {
      if (state.shop.autoShuffleUnlocked) purchases.toggleAutoShuffle();
      else purchases.buyAutoShuffle();
    },
  }) as HTMLButtonElement;
  function syncAuto(): void {
    const shop = state.shop;
    let sub: string; let ok = true; let title: string;
    if (shop.autoShuffleUnlocked) {
      const ms = autoIntervalMs(state);
      sub = shop.autoShuffleEnabled ? `ON · ${(ms / 1000).toFixed(1)}S` : 'OFF';
      title = shop.autoShuffleEnabled ? 'Auto-Shuffle is on — click to pause it' : 'Auto-Shuffle is off — click to turn it on';
    } else {
      const c = purchases.canBuyAutoShuffle();
      sub = formatMoney(c.cost); ok = c.ok;
      title = 'Unlock Auto-Shuffle: every table shuffles itself';
    }
    const html = `<b>AUTO</b><span>${sub}</span>`;
    if (autoBtn.innerHTML !== html) autoBtn.innerHTML = html;
    autoBtn.disabled = !ok;
    autoBtn.title = title;
    autoBtn.classList.toggle('is-on', shop.autoShuffleUnlocked && shop.autoShuffleEnabled);
    autoBtn.classList.toggle('is-buy', !shop.autoShuffleUnlocked && ok);
    autoBtn.setAttribute('aria-pressed', String(shop.autoShuffleUnlocked && shop.autoShuffleEnabled));
  }

  const stage = h('section', { class: 'fx-stage', aria: { label: 'Game stage' } },
    floor.el, felt, tableview, goalStack, controls, shuffleBtn, autoBtn, combo.el, visitorChip, offers.el,
  );
  const rail = GameRail({ state, purchases, onOpenShop: onOpenShop ?? (() => {}) });
  const quickShop = QuickShop({ state, purchases, onOpenShop: onOpenShop ?? (() => {}) });
  // Phones: AUTO + SHUFFLE + chain live in a bar pinned to the bottom of
  // the screen (floor-theme.css), so SHUFFLE is always in reach.
  const shufBar = h('div', { class: 'fx-shufbar' });
  const root = h('div', { class: 'view view--game fx-game' }, quickShop, stage, rail, shufBar);
  const barMq = window.matchMedia('(max-width: 600px)');
  const placeShuffle = (): void => {
    (barMq.matches ? shufBar : offers.el).append(offers.timed);
    if (barMq.matches) { if (shuffleBtn.parentElement !== shufBar) shufBar.append(autoBtn, shuffleBtn, combo.el); }
    else if (shuffleBtn.parentElement !== stage) { stage.insertBefore(shuffleBtn, visitorChip); stage.insertBefore(autoBtn, visitorChip); stage.insertBefore(combo.el, visitorChip); }
  };
  placeShuffle();
  barMq.addEventListener('change', placeShuffle);

  // Narrow screens: the pinned achievement + next goal cards leave the floor
  // so they don't cover the tables. Phones on the floor view: under SHUFFLE
  // (the stage turns into a column there, see floor-theme.css). Otherwise
  // (tablets): above the stage, below the menu. Phone at a table: below it.
  const goalsAboveMq = window.matchMedia('(max-width: 860px)');
  const goalsUnderMq = window.matchMedia('(max-width: 600px)');
  const placeGoals = (): void => {
    const phone = goalsUnderMq.matches;
    const under = phone && stage.classList.contains('is-floor');
    if (under) { if (goalStack.parentElement !== stage || goalStack.previousSibling !== floor.el) floor.el.after(goalStack); }
    // Phone at a table: below the table, so SHUFFLE and the top decks lead.
    else if (phone) { if (goalStack.parentElement !== root || goalStack.previousSibling !== stage) stage.after(goalStack); }
    else if (goalsAboveMq.matches) { if (goalStack.parentElement !== root) root.insertBefore(goalStack, stage); }
    else if (goalStack.parentElement !== stage || goalStack.nextSibling !== controls) stage.insertBefore(goalStack, controls);
  };
  placeGoals();
  goalsAboveMq.addEventListener('change', placeGoals);
  goalsUnderMq.addEventListener('change', placeGoals);

  // ── View switching ──────────────────────────────────────────────────
  const floorShowing = (): boolean => state.floorMode && state.floorOpenTableId === null;
  let floorWas: boolean | null = null;
  let lastOpen: number | null = null;

  function syncView(): void {
    const showFloor = floorShowing();
    floor.el.hidden = !state.floorMode;
    backBtn.hidden = !state.floorMode;
    controls.hidden = !showFloor;
    stage.classList.toggle('is-floor', showFloor);
    placeGoals();
    if (showFloor !== floorWas) {
      tableview.classList.toggle('is-hidden', showFloor);
      if (showFloor) {
        if (floorWas === false && lastOpen !== null) floor.returnFrom(lastOpen);
        floor.show();
      } else {
        floor.hide();
        paintedAt.clear();
        // Phones: bring the SHUFFLE row up under the pinned header.
        if (floorWas === true && goalsUnderMq.matches) requestAnimationFrame(() => {
          const top = document.querySelector<HTMLElement>('.fx-top');
          const y = stage.getBoundingClientRect().top + window.scrollY - (top?.offsetHeight ?? 0) - 6;
          window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
        });
      }
      floorWas = showFloor;
    }
    if (!showFloor) lastOpen = state.activeTableId;
    else closeMenu();
  }

  function syncHead(): void {
    const t = state.activeTable;
    const hpl = state.handsPerLineLimit();
    const tt = `TABLE ${t.id} · LEVEL ${t.charms.length + 1}`;
    if (tvTitleText.textContent !== tt) tvTitleText.textContent = tt;
    tvTitle.classList.toggle('is-solo', state.tables.length < 2);
    tvPrev.hidden = tvNext.hidden = state.tables.length < 2;
    if (menuOpen && performance.now() - menuPaintAt > 500) paintMenu();
    const sub = `${t.lines.length}/${TABLE_DECK_COUNT} decks · ${hpl} hand${hpl === 1 ? '' : 's'}/deck` +
      (t.charms.length ? ` · ${charmSummary(t.charms)}` : '');
    if (tvSub.textContent !== sub) tvSub.textContent = sub;
    {
      const on = payTablesUnlocked(state);
      payBtn.hidden = !on;
      if (on) {
        const p = payPoints(state, t.id);
        const txt = '☰ PAY TABLE' + (p.cuts > 0 ? ` · ${p.cuts} CUT` : '') + (p.free > 0 ? ` · ${p.free} FREE` : '');
        if (payBtn.textContent !== txt) payBtn.textContent = txt;
        payBtn.classList.toggle('has-free', p.free > 0);
      }
    }
    autoBuyBtn.sync();
    const gv = '+' + formatMoney(Math.max(0, t.lastShuffleGain));
    if (tvGain.textContent !== gv) tvGain.textContent = gv;
    // Coloured by the hand type that earned this table the most.
    tvGain.style.setProperty('--hand', t.lastTopHand ? handColor(t.lastTopHand) : '');
    // Pop the value on each new shuffle (rewind a running pop, no reflow).
    if (t.lastShuffleAt && t.lastShuffleAt !== gainShownAt) {
      gainShownAt = t.lastShuffleAt;
      replayClass(tvValue, 'is-pop');
    }

    // Tip jar (comes with the Floor Manager)
    tipBtn.hidden = !state.staff.floor;
    const tips = Math.floor(t.tips);
    const jarFull = tipsFull(t, state);
    setBtn(tipBtn, jarFull ? 'TIP JAR FULL!' : 'TIP JAR', tips > 0 ? '+' + formatMoney(tips) : 'empty', tips > 0,
      tips > 0 ? `Collect ${formatMoney(tips)} in tips (the jar holds up to ${formatMoney(tipCap(t, state))})`
        : `${Math.round(TIPS.rate * 100)}% of every shuffle's value drops into the jar`,
      jarIcon(tips / Math.max(1, tipCap(t, state)), jarFull));
    tipBtn.classList.toggle('is-full', jarFull);
    // Hot bonus
    const msLeft = t.boostUntil - Date.now();
    const left = Math.ceil(msLeft / 1000);
    hotBadge.hidden = left <= 0;
    tvMid.classList.toggle('is-hot', left > 0);
    if (left > 0) {
      const ht = `${left}S LEFT`;
      if (hotTime.textContent !== ht) hotTime.textContent = ht;
      hotFill.style.transform = `scaleX(${Math.max(0, Math.min(1, msLeft / hotBoostMs(state))).toFixed(3)})`;
      hotBadge.classList.toggle('is-ending', left <= 5);
    }
    // Rush Hour (all tables)
    {
      const now = Date.now();
      const on = rushActive(state, now);
      rushTag.hidden = !on;
      tvMid.classList.toggle('is-rush', on);
      if (on) {
        const rMs = state.rush.until - now;
        const rLeft = Math.max(0, Math.ceil(rMs / 1000));
        const x = '×' + (1 + rushBonus(state)).toFixed(2).replace(/\.?0+$/, '');
        if (rushTag.textContent !== x) rushTag.textContent = x;
        const lbl = `RUSH HOUR · ${rLeft}S`;
        if (tvValueLabel.textContent !== lbl) tvValueLabel.textContent = lbl;
        rushFill.style.transform = `scaleX(${Math.max(0, Math.min(1, rMs / rushDurationMs(state))).toFixed(3)})`;
        tvValue.classList.toggle('is-ending', rLeft <= 5);
        tvValue.title = `Rush Hour: this table pays ${x} for ${rLeft} more seconds`;
      } else if (tvValue.title !== 'What this table made on its last shuffle') {
        tvValue.title = 'What this table made on its last shuffle';
        tvValueLabel.textContent = 'SHUFFLE VALUE';
        tvValue.classList.remove('is-ending');
      }
    }
    // Pit Boss challenge
    {
      const a = state.pit.active;
      const here = !!a && a.tableId === t.id;
      chBadge.hidden = !here;
      chOther.hidden = !a || here;
      if (a) {
        const secs = Math.max(0, Math.ceil((a.endsAt - Date.now()) / 1000));
        const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
        if (here) {
          const nm = CHALLENGES[a.defId].name.toUpperCase();
          if (chName.textContent !== nm) chName.textContent = nm;
          const nn = `${fmtGoal(a, a.progress)} / ${fmtGoal(a)} · ${clock}`;
          if (chNum.textContent !== nn) chNum.textContent = nn;
          chFill.style.transform = `scaleX(${Math.max(0, Math.min(1, a.progress / a.target)).toFixed(3)})`;
          chBadge.classList.toggle('is-ending', secs <= 15);
        } else {
          const tx = `◎ CHALLENGE AT TABLE ${a.tableId} · ${clock}`;
          if (chOther.textContent !== tx) chOther.textContent = tx;
        }
      }
    }
    const call = state.hotCall;
    const otherHot = !!call && call.tableId !== t.id && call.until > Date.now();
    hotCallBtn.hidden = !otherHot;
    if (otherHot && call) {
      const txt = `TABLE ${call.tableId} IS HOT! ${Math.ceil((call.until - Date.now()) / 1000)}S`;
      const sp = hotCallBtn.querySelector('span:last-child')!;
      if (sp.textContent !== txt) sp.textContent = txt;
      hotCallBtn.title = `Jump to Table ${call.tableId} for ×${HOT.mult} payouts`;
    }

    // Multi-Hand
    {
      const mh = purchases.canBuyMultiHand();
      const tier = t.multiHand;
      const max = maxMultiHandTier(state);
      multiBtn.hidden = tier >= max;
      if (tier < max && !multiHandKnown(state)) {
        const [have, need] = multiHandProgress(state);
        setBtn(multiBtn, MYSTERY_NAME, `${have}/${need} DECKS`, false, multiHandHint(state));
      } else if (tier < max) {
        const now = state.handsPerLineLimit();
        setBtn(multiBtn, `MULTI-HAND ${now}→${now + 1}`, mh.locked ? 'LOCKED' : formatMoney(mh.cost), mh.ok,
          mh.locked ? (mh.reason ?? 'Locked') : `Every deck scores ${now + 1} hands per shuffle (now ${now})`);
      }
    }
    // Buy All
    {
      const plan = planBuyAll(state, purchases);
      setBtn(allBtn, 'BUY ALL', plan.count ? formatMoney(plan.cost) : '—', plan.count > 0, buyAllTitle(plan, t.id));
    }
    // Felt print shows this table
    const fl = `TABLE ${t.id} · LEVEL ${t.charms.length + 1}`;
    if (feltPlate.textContent !== fl) feltPlate.textContent = fl;

    const full = t.lines.length >= TABLE_DECK_COUNT;
    deckBtn.hidden = full;
    upBtn.hidden = !full;
    if (!full) {
      const line = purchases.canBuyLine();
      const capped = !line.ok && line.reason && line.reason !== 'Not enough cash';
      setBtn(deckBtn, capped ? 'DECK CAP' : 'BUY DECK', capped ? `${t.lines.length}/${state.maxLines + 1}` : formatMoney(line.cost), line.ok,
        capped ? line.reason! : `Add deck ${t.lines.length + 1} to Table ${t.id}`, DECK_ICON);
    } else {
      const up = purchases.canUpgradeTable();
      if (up.locked) {
        // Full, but upgrading waits for the first cash-out's talent.
        const known = tableUpgradeKnown(state);
        setBtn(upBtn, known ? 'UPGRADE' : MYSTERY_NAME, known ? 'NEEDS TALENT' : state.platinumUnlocked ? 'CASH OUT ONCE' : 'TABLE FULL', false, up.reason!);
      } else {
        setBtn(upBtn, `UPGRADE → LV${t.charms.length + 2}`, formatMoney(up.cost), up.ok,
          up.ok ? 'Pick its type: the table goes back to 1 deck, keeps its level and type' : (up.reason ?? 'Not enough cash'));
      }
    }
  }
  /** Update a two-line action button in place (never swapped mid-click). */
  const btnHtml = new WeakMap<HTMLButtonElement, string>();
  function setBtn(b: HTMLButtonElement, label: string, sub: string, ok: boolean, title: string, icon = ''): void {
    const html = `${icon}<b>${label}</b><span>${sub}</span>`;
    // Compare with what we last wrote (the browser re-serialises SVG, so
    // reading innerHTML back would never match and rebuild every update).
    if (btnHtml.get(b) !== html) {
      btnHtml.set(b, html);
      b.innerHTML = html;
      b.classList.toggle('has-ico', icon !== '');
    }
    b.disabled = !ok;
    b.title = title;
  }

  // ── Card rows (virtualised) ─────────────────────────────────────────
  let shuffleTick = 0;
  const rows = new Map<string, HTMLElement>();
  const lineByKey = new Map<string, LineState>();
  const visible = new Set<string>();
  /** key → shuffleTick when its cards were last painted. */
  const paintedAt = new Map<string, number>();

  const onSight = (entries: IntersectionObserverEntry[]): void => {
    for (const e of entries) {
      const el = e.target as HTMLElement;
      const key = el.dataset.key!;
      const line = lineByKey.get(key);
      if (e.isIntersecting) {
        visible.add(key);
        if (line) {
          markLineVisible(line.id); paintCards(el, line, false); paintedAt.set(key, shuffleTick);
          const idx = state.activeTable.lines.indexOf(line);
          const head = el.firstElementChild as HTMLElement;
          const hh = headHtml(line, Math.max(0, idx));
          if (headCache.get(head) !== hh) { headCache.set(head, hh); head.innerHTML = hh; }
        }
      } else {
        visible.delete(key);
        if (line) markLineHidden(line.id);
        const cards = el.querySelector<HTMLElement>('.fx-cards');
        if (cards && cards.childElementCount) { cards.replaceChildren(); slotsOf.delete(cards); }
        paintedAt.delete(key);
      }
    }
  };
  /** On phones the whole page scrolls, not the table, so "on screen" is
   *  measured against the window there. (Against the table every row counts
   *  as on screen, and all of them were repainted on every shuffle.) */
  const watchRows = (): IntersectionObserver =>
    new IntersectionObserver(onSight, { root: goalsUnderMq.matches ? null : tableview, rootMargin: '120px 0px' });
  let observer = watchRows();

  function headHtml(line: LineState, idx: number): string {
    const tags: string[] = [];
    const only = fiveMq.matches ? line.highlighted[bestStart(line)] : undefined;
    for (const hc of Object.values(line.highlighted)) {
      if (!hc.isFirst || (only && hc !== only)) continue;
      tags.push(`<span class="fx-tag" style="--hc:${handColor(hc.handType)}">${hc.handType.toUpperCase()} +${formatMoney(hc.score)}</span>`);
    }
    return `<span class="fx-ln__name">${idx === 0 ? 'MAIN' : 'LINE ' + (idx + 1)}</span>` +
      `<span class="fx-ln__tags">${tags.join('')}</span>` +
      `<span class="fx-ln__score">${line.lastScore > 0 ? '+' + formatMoney(line.lastScore) : '—'}</span>`;
  }

  /** Card glyph cache so a repaint only touches cards that changed. */
  interface CardSlot { el: HTMLElement; b: HTMLElement; i: HTMLElement; sig: string }
  const slotsOf = new WeakMap<HTMLElement, CardSlot[]>();
  /** Last deal per row. Cards only spin when the previous deal was at least
   *  SPIN_GAP_MS ago: single clicks and auto-shuffle spin, spam-shuffling
   *  just swaps the faces (spinning 50+ cards a row many times a second
   *  was most of the lag). */
  const dealtAt = new WeakMap<HTMLElement, number>();
  const SPIN_GAP_MS = 600;
  const spinEnd = new WeakSet<HTMLElement>();

  /** Phones show 5 cards per deck: the best hand's window (or the top 5). */
  const fiveMq = goalsUnderMq;
  const HAND_RANK: Record<string, number> = {
    'Royal Flush': 10, 'Straight Flush': 9, 'Four of a Kind': 8, 'Full House': 7, 'Flush': 6,
    'Straight': 5, 'Three of a Kind': 4, 'Two Pair': 3, 'One Pair': 2, 'High Card': 1,
  };
  /** Crossing the phone width: repaint every row with the other card count. */
  const onFive = (): void => {
    observer.disconnect();
    observer = watchRows();
    for (const row of rows.values()) observer.observe(row);
    paintedAt.clear();
    if (root.isConnected && !floorShowing()) renderRows(false);
  };
  fiveMq.addEventListener('change', onFive);
  /** First card of the line's best hand: highest hand type, then highest score. */
  function bestStart(line: LineState): number {
    let best = -1, bestRank = 0, bestScore = 0;
    for (const [k, hc] of Object.entries(line.highlighted)) {
      if (!hc.isFirst) continue;
      const r = HAND_RANK[hc.handType] ?? 0;
      if (r > bestRank || (r === bestRank && hc.score > bestScore)) { best = +k; bestRank = r; bestScore = hc.score; }
    }
    return Math.max(0, best);
  }

  function paintCards(row: HTMLElement, line: LineState, deal: boolean): void {
    const cardsEl = row.querySelector<HTMLElement>('.fx-cards');
    if (!cardsEl) return;
    const all = line.deck.cards;
    let from = 0, count = all.length;
    if (fiveMq.matches) {
      count = Math.min(5, all.length);
      from = Math.min(bestStart(line), all.length - count);
    }
    let slots = slotsOf.get(cardsEl);
    if (!slots || slots.length !== count || cardsEl.childElementCount !== count) {
      // First paint (or the row was emptied while off screen): build once.
      slots = [];
      const frag = document.createDocumentFragment();
      for (let i = 0; i < count; i++) {
        const b = document.createElement('b');
        const ic = document.createElement('i');
        const el = document.createElement('div');
        el.className = 'fx-c';
        el.style.setProperty('--k', String(i));
        el.append(b, ic);
        frag.appendChild(el);
        slots.push({ el, b, i: ic, sig: '' });
      }
      cardsEl.replaceChildren(frag);
      slotsOf.set(cardsEl, slots);
    }
    for (let j = 0; j < count; j++) {
      const i = from + j;
      const c = all[i]!;
      const hi = line.highlighted[i];
      const sig = c.rank + c.suit + (hi ? hi.handType : '');
      const sl = slots[j]!;
      if (sl.sig === sig) continue;
      sl.sig = sig;
      // Edit the existing text nodes (replacing them re-styles the card).
      if (sl.b.firstChild) sl.b.firstChild.nodeValue = c.rank; else sl.b.textContent = c.rank;
      if (sl.i.firstChild) sl.i.firstChild.nodeValue = SUIT_SYMBOL[c.suit]; else sl.i.textContent = SUIT_SYMBOL[c.suit];
      sl.el.className = (c.suit === 'Hearts' || c.suit === 'Diamonds') ? 'fx-c r' : 'fx-c';
      if (hi) { sl.el.setAttribute('data-h', ''); sl.el.style.setProperty('--hc', handColor(hi.handType)); }
      else if (sl.el.hasAttribute('data-h')) { sl.el.removeAttribute('data-h'); sl.el.style.removeProperty('--hc'); }
    }
    // Spin in place — at most once per SPIN_GAP_MS per row, restarted on
    // the next frame (no forced layout).
    if (deal && !reduced) {
      const now = performance.now();
      const prev = dealtAt.get(cardsEl) ?? -1e9;
      dealtAt.set(cardsEl, now);
      if (now - prev >= SPIN_GAP_MS) {
        if (!spinEnd.has(cardsEl)) {
          // Drop the class when the spin ends (removes the card-back overlays).
          spinEnd.add(cardsEl);
          cardsEl.addEventListener('animationend', (e) => {
            if ((e.target as HTMLElement).classList?.contains('fx-c') && e.animationName === 'fx-spin') cardsEl.classList.remove('is-deal');
          });
        }
        replayClass(cardsEl, 'is-deal');
      }
    }
  }

  const headCache = new WeakMap<HTMLElement, string>();
  /** Card faces repaint at most every CARD_PAINT_MS: spam-shuffling 15×/s
   *  only shows the latest deal (a trailing repaint catches up). */
  const CARD_PAINT_MS = 120;
  let lastCardsAt = 0;
  let cardsThrottled = false;
  let needCards = false;
  let cardsTimer = 0;
  function renderRows(deal: boolean): void {
    const nowMs = performance.now();
    cardsThrottled = nowMs - lastCardsAt < CARD_PAINT_MS;
    needCards = false;
    if (!cardsThrottled) lastCardsAt = nowMs;
    const t = state.activeTable;
    const wanted = new Set<string>();
    const order: HTMLElement[] = [];
    t.lines.forEach((line, idx) => {
      const key = `t${t.id}:${line.id}`;
      wanted.add(key);
      lineByKey.set(key, line);
      let row = rows.get(key);
      if (!row) {
        row = h('div', { class: 'fx-ln', dataset: { key, lineId: line.id } },
          h('div', { class: 'fx-ln__head' }),
          h('div', { class: 'fx-cards' }),
        );
        rows.set(key, row);
        observer.observe(row);
      }
      // Off-screen rows keep stale heads; they repaint when scrolled in.
      // (Like the cards, heads wait while SHUFFLE is being spammed.)
      if (visible.has(key) && cardsThrottled) needCards = true;
      if ((visible.has(key) && !cardsThrottled) || !row.firstElementChild!.childElementCount) {
        const hh = headHtml(line, idx);
        const head = row.firstElementChild as HTMLElement;
        if (headCache.get(head) !== hh) { headCache.set(head, hh); head.innerHTML = hh; }
      }
      if (visible.has(key) && paintedAt.get(key) !== shuffleTick) {
        if (cardsThrottled) needCards = true;
        else {
          paintCards(row, line, deal);
          paintedAt.set(key, shuffleTick);
        }
      }
      order.push(row);
    });
    for (const [key, row] of rows) {
      if (wanted.has(key)) continue;
      observer.unobserve(row);
      rows.delete(key);
      lineByKey.delete(key);
      visible.delete(key);
      paintedAt.delete(key);
    }
    if (needCards && !cardsTimer) {
      cardsTimer = window.setTimeout(() => {
        cardsTimer = 0;
        if (root.isConnected && !floorShowing()) renderRows(true);
      }, CARD_PAINT_MS - (nowMs - lastCardsAt));
    }
    // Only touch the DOM order when the row set actually changed.
    const current = Array.from(linesEl.children);
    if (current.length !== order.length || order.some((r, i) => current[i] !== r)) {
      linesEl.replaceChildren(...order);
    }
  }

  // ── Wiring ──────────────────────────────────────────────────────────
  let dealNext = false;
  const offs: (() => void)[] = [];
  offs.push(state.events.on('shuffleBatch', () => { shuffleTick++; dealNext = true; }));
  offs.push(state.events.on('change', () => {
    syncView();
    syncGoal();
    syncVisitor();
    syncAuto();
    if (!floorShowing()) {
      syncHead();
      renderRows(dealNext);
    }
    dealNext = false;
  }));

  const onKey = (e: KeyboardEvent): void => {
    if (!root.isConnected) return;
    const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (document.querySelector('.modal-backdrop, .fx-modal')) return;
    if (e.code === 'Space' && tag !== 'button') {
      e.preventDefault();
      doShuffle();
    } else if (e.key === 'Escape' && state.floorMode && state.floorOpenTableId !== null) {
      purchases.openTable(null);
    } else if ((e.key === '[' || e.key === ']') && state.floorOpenTableId !== null) {
      e.preventDefault();
      stepTable(e.key === '[' ? -1 : 1);
    }
  };
  document.addEventListener('keydown', onKey);

  // Guided tour: switch between the floor and Table 1, run its actions.
  const onTour = (e: Event): void => {
    const d = (e as CustomEvent<TourEventDetail>).detail ?? {};
    if (d.end) {
      state.floorTour = false;
      state.markChanged();
      return;
    }
    // Pay table tour: its window opens and closes with the steps, and
    // is left open at the end.
    if (d.payTable) openPayTable(state.tables[0]?.id ?? 1);
    else document.querySelector('.fx-paytable')?.dispatchEvent(new CustomEvent(PAY_TABLE_CLOSE_EVENT));
    if (d.scene === 'floor') {
      state.floorTour = true;
      if (state.floorOpenTableId !== null) purchases.openTable(null);
      else state.markChanged();
    } else if (d.scene === 'table') {
      state.floorTour = true;
      if (state.floorOpenTableId === null) {
        const first = state.tables[0];
        if (first) {
          state.markChanged();
          floor.enterTable(first.id);
        }
      } else if (state.floorOpenTableId !== (state.tables[0]?.id ?? 1)) {
        purchases.openTable(state.tables[0]?.id ?? 1);
      }
    }
    if (d.action === 'wall') floor.focusWall();
    else if (d.action === 'fit') floor.fitView();
    else if (d.action === 'shuffle') doShuffle();
  };
  document.addEventListener(TOUR_EVENT, onTour);

  syncView();
  syncGoal();
  syncHead();
  syncVisitor();
  syncAuto();
  renderRows(false);
  // Floor Manager lessons (hot tables at 3 tables, visitors at 4) pop up on
  // the Game tab when nothing else is open.
  let lessonOpen = false;
  function checkLesson(): void {
    if (lessonOpen || gambleOpen || pickerOpen || !root.isConnected) return;
    if (document.querySelector('.fx-modal, .tut-overlay')) return;
    const lesson = pendingLesson(state);
    if (!lesson) return;
    lessonOpen = true;
    document.body.appendChild(FMLessonModal({ state, lesson, onClose: () => { lessonOpen = false; } }));
  }
  const visitorTimer = window.setInterval(() => { tickChallenges(state); syncVisitor(); checkLesson(); if (!floorShowing()) syncHead(); }, 1000);
  // A won challenge pops its reward box straight open (unless a popup is up).
  offs.push(state.events.on('challenge', (ev) => {
    if (ev.phase !== 'complete') return;
    window.setTimeout(() => {
      if (!root.isConnected || document.querySelector('.fx-modal, .modal-backdrop')) return;
      // Pit Boss Runs (platinum) opens boxes by itself.
      if (autoOn(state, 'pit')) return;
      openBoxes();
    }, 900);
  }));

  (root as { __cleanup?: () => void }).__cleanup = () => {
    goalsAboveMq.removeEventListener('change', placeGoals);
    goalsUnderMq.removeEventListener('change', placeGoals);
    fiveMq.removeEventListener('change', onFive);
    barMq.removeEventListener('change', placeShuffle);
    window.clearTimeout(cardsTimer);
    for (const off of offs) off();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener(TOUR_EVENT, onTour);
    window.clearInterval(visitorTimer);
    observer.disconnect();
    floor.destroy();
    combo.destroy();
    offers.destroy();
    clearLineVisibility();
  };
  return root;
}
