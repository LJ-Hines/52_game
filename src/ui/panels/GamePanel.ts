/**
 * GamePanel — the Game tab, casino-floor layout.
 *
 *   ┌ quick ┐┌──────────── stage ────────────┐┌─ rail ─┐
 *   │ shop  ││ casino floor                  ││ rare   │
 *   │       ││   or the selected table's     ││ hands  │
 *   │       ││   card view                   ││        │
 *   │       ││          [ SHUFFLE ]          ││        │
 *   └───────┘└───────────────────────────────┘└────────┘
 *
 * Phones fit it all on one screen: the stage, a dock with tabs under it
 * (goals | Quick Shop, PhoneDock.ts), then the SHUFFLE bar. Only
 * the casino floor scrolls, inside its own box; decks come a page at a time.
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
import { StepsModal } from '../StepsModal';
import { selectTalent } from '../TalentLedger';
import { openOfficePage } from './ManagePanel';
import type { Destination } from '../NewsBubble';
import { TableAutoSwitch } from '../AutoBuySwitch';
import { goalProgress, goalText, progressText } from '../../game/bonusRun';
import { currentGuideStep, stepOnCard, type GuideLink } from '../../game/guide';
import { h } from '../../utils/dom';
import { CasinoFloor } from '../CasinoFloor';
import { GameRail } from '../GameRail';
import { QuickShop } from '../QuickShop';
import { PhoneDock } from '../PhoneDock';
import { FloorBar } from '../FloorBar';
import { fullFloor, onFullFloor, setFullFloor } from '../fullFloor';
import { buyAllTitle } from '../BuyAllButton';
import { GLOW_MS, takeTableGlow } from '../tableGlow';
import { planBuyAll } from '../../game/buyAll';
import { markLineVisible, markLineHidden, clearLineVisibility } from '../lineVisibility';
import { TOUR_EVENT, type TourEventDetail } from '../Tutorial';
import { GamblerModal } from '../GamblerModal';
import { CasinoBonusPicker } from '../CasinoBonusPicker';
import { autoIntervalMs } from '../../game/trials';
import { attachTableFire } from '../TableFire';
import { rushActive, rushBonus, rushDurationMs } from '../../game/rushHour';
import { VISITOR_NAMES, visitorAvailable, visitorStays, applicantRole, type StaffRole } from '../../game/visitors';
import { whenHelpDone } from '../helpFirst';
import { HireModal, StaffBriefModal } from '../HireModal';
import { PitBossModal } from '../PitBossModal';
import { blinker, flameRow, onFlicker, reduced as noMotion } from '../flicker';
import { replayClass } from '../replayClass';
import { Reels, reducedMotion } from '../Reels';
import { RewardBoxModal } from '../RewardBoxModal';
import { CHALLENGES, fmtGoal, tickChallenges } from '../../game/challenges';
import { ComboMeter } from '../ComboMeter';
import { GoalCard } from '../GoalCard';
import { PinnedTracker } from '../PinnedTracker';
import { collectTips, tipFill, tipsFull, tipPercent, TIPS, HOT, hotBoostMs } from '../../game/floorManager';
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

/** The steps pane's button to the current step's place, by link. */
const GOAL_GO: Record<NonNullable<GuideLink>, string> = {
  shop: 'GO TO SHOP', achievements: 'GO TO TROPHIES', talents: 'GO TO LEDGER', hands: 'GO TO HANDS', cashout: 'GO TO CASH OUT',
};

/** The NEXT STEP card's picture for a step: the thing it's about, as in the Shop. */
const STEP_ART: readonly [RegExp, string][] = [
  [/^(shuffle_25|sm_)/, 'shuffle_master'], [/^(deck|round_|lc_|fill_)/, 'line'], [/^mh_/, 'multi'], [/^chain/, 'combo'],
  [/^auto/, 'auto'], [/^speed_/, 'speed'], [/^(table_\d|more_tables)/, 'table'], [/^(upgrade_1|table_talent)/, 'table_upgrade'],
  [/_mgr$|^pit_boss/, 'rule_no_staff'], [/^pit_win/, 'challenge_champion'], [/^doubler/, 'rich_player'],
  [/^hand_talent/, 'royal_flush'], [/^find_hands/, 'unique_finder'], [/^cash_out/, 'cashed_out'],
];
const stepArt = (id: string, link: GuideLink): string => link === 'achievements' ? 'shuffle_master'
  : STEP_ART.find(([re]) => re.test(id))?.[1] ?? '';
/** And the line that says where it's done. */
const stepWhere = (id: string, link: GuideLink): string => id === 'shuffle_25' || link === 'achievements' || link === 'hands' ? 'Keep shuffling'
  : link === 'shop' ? 'In the Shop' : link === 'talents' ? 'Talent Ledger' : link === 'cashout' ? 'Cash Out desk' : 'On the casino floor';

/** Up to this width of stage, the goal cards would hide Table 1 on the floor. */
const STRIP_FLOOR_W = 1060;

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
  const nudge = blinker(visitorChip, 1200, 'is-up');
  function syncVisitor(): void {
    const v = state.visitor;
    const show = !!v && visitorAvailable(state);
    visitorChip.hidden = !show;
    nudge(show);
    dock.el.classList.toggle('has-visitor', show);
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
      if (state.staff.floor && tipsFull(t)) tg.push(['is-tips', 'TIPS FULL']);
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
    stage.classList.add('has-menu');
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
    stage.classList.remove('has-menu');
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
  // Phones: decks come a page at a time, turned with these or a sideways swipe.
  const pageBtn = (dir: -1 | 1): HTMLButtonElement => h('button', {
    class: 'fx-tv__page', type: 'button', aria: { label: dir < 0 ? 'Previous decks' : 'More decks' },
    onClick: () => turnDecks(dir),
  }, dir < 0 ? '◀' : '▶') as HTMLButtonElement;
  const pgPrev = pageBtn(-1), pgNext = pageBtn(1);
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
  const tvReels = new Reels('fx-tv__gain', true);
  const tvGain = tvReels.el;
  let gainTable = -1;
  // Rush Hour: a row of flames along the top of the value box, and its ×N and
  // clock on the box's tag, so the buff shows on the table and nothing moves.
  const rushFire = flameRow('fx-tv__rush-fire', 14, 'row');
  // The box's own glow, flickering while it burns.
  const tvGlowBox = h('i', { class: 'fx-tv__glow', aria: { hidden: 'true' } });
  let glowOff: (() => void) | null = null;
  function burn(on: boolean): void {
    if (on === !!glowOff) return;
    glowOff?.();
    const beats = [1, 0.65, 0.95, 0.55, 1];
    glowOff = !on ? null : noMotion ? () => {} : onFlicker((now) => {
      const at = (now % 1100) / 275, i = Math.floor(at);
      tvGlowBox.style.opacity = (beats[i]! + (beats[i + 1]! - beats[i]!) * (at - i)).toFixed(2);
    });
    tvGlowBox.hidden = !on;
  }
  tvGlowBox.hidden = true;
  const tvValue = h('div', { class: 'fx-tv__value', title: 'What this table made on its last shuffle' },
    rushFire.el, tvGlowBox, h('small', { class: 'fx-tagbox__tag' }, 'SHUFFLE VALUE'), tvGain);
  const tvValueLabel = tvValue.querySelector('small')!;
  const rushFill = h('i', {});
  tvValue.appendChild(h('span', { class: 'fx-tv__rush-bar', aria: { hidden: 'true' } }, rushFill));
  // Table actions: buy a deck for this table / upgrade it once it's full.
  // (Phones hide the buying ones: the Quick Shop right below has them.)
  const deckBtn = h('button', {
    class: 'fx-tv__act fx-tv__act--deck', type: 'button',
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
  const hotFlames = flameRow('fx-fire', 5, 'tuft');
  const callFlames = flameRow('fx-fire', 5, 'tuft');
  const hotTime = h('b', { class: 'fx-tv__hot-time' }, '');
  const hotFill = h('i', {});
  const hotBadge = h('div', { class: 'fx-tv__hot', hidden: true, role: 'status' },
    hotFlames.el,
    h('small', { class: 'fx-tagbox__tag' }, `HOT TABLE · ×${HOT.mult}`),
    h('div', { class: 'fx-tv__hot-txt' }, hotTime),
    h('span', { class: 'fx-tv__hot-bar', aria: { hidden: 'true' } }, hotFill),
  );
  // Phones: flames round the whole table instead, and the time left in a small
  // chip on its frame, so nothing moves when a table gets hot.
  const hotChip = h('div', { class: 'fx-hotchip', hidden: true, role: 'status' }, '');
  // Another table is hot: a one-click jump there.
  const hotCallBtn = h('button', {
    class: 'fx-tv__hotcall', type: 'button', hidden: true,
    onClick: () => { const c = state.hotCall; if (c) purchases.openTable(c.tableId); },
  }, callFlames.el, h('span', {}, '')) as HTMLButtonElement;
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
  const tvMid = h('div', { class: 'fx-tv__mid' }, tvValue);
  // Timers and jump buttons sit on the table's top rim, hot table on the left
  // and the Pit Boss's job on the right, so they never push the decks down.
  const rimHot = h('div', {}, hotBadge);
  const rimJob = h('div', {});
  const tvRim = h('div', { class: 'fx-tv__rim' }, rimHot, rimJob);
  const tvActs = h('div', { class: 'fx-tv__acts' }, tipBtn, multiBtn, deckBtn, upBtn, allBtn);
  const linesEl = h('div', { class: 'fx-lines' });
  const tvTitles = h('div', { class: 'fx-tv__titles' }, h('div', { class: 'fx-tv__titlerow' }, tvPrev, tvTitle, tvNext), tvMenu, h('div', { class: 'fx-tv__strip' }, pgPrev, tvSub, pgNext), h('div', { class: 'fx-tv__tools' }, payBtn, autoBuyBtn.el), hotCallBtn, chOther);
  const tvHead = h('div', { class: 'fx-tv__head' }, h('div', { class: 'fx-tv__left' }, backBtn, tvTitles), tvMid, tvActs);
  const tableview = h('div', { class: 'fx-tableview' }, tvHead, linesEl);
  // Bought something for the table you're at: its edge lights up and fades.
  const tvGlow = h('div', { class: 'fx-tvglow', aria: { hidden: 'true' } });
  let glowAnim: Animation | null = null;
  function syncGlow(): void {
    const col = takeTableGlow(state.activeTableId);
    if (!col) return;
    tvGlow.style.setProperty('--glow', col);
    glowAnim?.cancel();
    glowAnim = tvGlow.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: GLOW_MS });
  }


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
      <text class="arc"><textPath href="#fx-felt-top" startOffset="50%" text-anchor="middle">★ THE 52 FACTORIAL CASINO ★</textPath></text>
      <text class="arc arc--sm"><textPath href="#fx-felt-bot" startOffset="50%" text-anchor="middle">PAIRS PAY · FLUSHES PAY MORE · ROYALS PAY THE HOUSE</textPath></text>
      <text x="200" y="182" class="big" text-anchor="middle">52</text>
      <text x="200" y="208" class="name" text-anchor="middle">FACTORIAL</text>
      <text x="138" y="248" class="suit" text-anchor="middle">♠</text>
      <text x="179" y="248" class="suit r" text-anchor="middle">♥</text>
      <text x="221" y="248" class="suit r" text-anchor="middle">♦</text>
      <text x="262" y="248" class="suit" text-anchor="middle">♣</text>
    </svg>
    <span class="fx-felt__plate"></span>`;
  const feltPlate = felt.querySelector<HTMLElement>('.fx-felt__plate')!;

  // ── Current goal (bottom-left) + controls (bottom-right, floor only) ──
  /** Where the current step is done. */
  function goToStep(link: NonNullable<GuideLink>, talent = 'table_upgrades'): void {
    if (link === 'achievements') onOpenView?.('achievements');
    else if (link === 'talents') { openOfficePage('talents'); selectTalent(talent); onOpenView?.('manage'); }
    else if (link === 'cashout') { openOfficePage('cash'); onOpenView?.('manage'); }
    else if (link === 'hands') onOpenView?.('hands');
    else onOpenShop?.();
  }
  const goalTag = h('span', { class: 'fx-tagbox__tag fx-cardtag fx-cardtag--next' }, 'NEXT ', h('br'), 'STEP');
  const goalCard = GoalCard({
    class: 'fx-goal', tag: goalTag,
    // (A bonus run's goal has no steps behind it.)
    onClick: () => {
      if (state.bonusRun || document.querySelector('.fx-steps')) return;
      document.body.appendChild(StepsModal({ state, purchases, goLabel: (link) => GOAL_GO[link], onGo: goToStep }));
    },
  });
  const goal = goalCard.el;
  // The pinned achievement, beside it.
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
   *  (src/game/guide.ts), then the run's own goal. */
  /** Step shown last. */
  let lastStepN: number | undefined;
  let lastStepId = '';
  let starTimer = 0;
  /** During a bonus run its goal takes the card's place. */
  function syncBonusGoal(run: NonNullable<GameState['bonusRun']>): void {
    const [have, target] = progressText(state).split(' / ');
    goalCard.paint({
      kind: '', place: 'BONUS RUN', art: 'challenge_champion', icon: '★',
      name: '', text: goalText(run), noteTag: '', note: '',
      meter: { pct: goalProgress(state) / run.target, have: have!, goal: target ?? '100%' },
      title: '',
    });
  }
  function syncGoal(): void {
    pinned.el.classList.toggle('is-away', !!state.bonusRun);
    if (state.bonusRun) { syncBonusGoal(state.bonusRun); return; }
    pinned.refresh();
    const g = currentGuideStep(state, purchases);
    // A step just finished: the card flashes and shows a tick for a moment.
    // (Steps can also be done out of turn: then the one on the card stays.)
    const n = g.n;
    if (lastStepN !== undefined && n > lastStepN && g.id !== lastStepId) {
      replayClass(goal, 'is-done');
      dock.nudge('goals');
      window.clearTimeout(starTimer);
      starTimer = window.setTimeout(() => goal.classList.remove('is-done'), 1600);
    }
    lastStepN = n;
    lastStepId = g.id;
    const { text, meter, buy } = stepOnCard(g, state.cash);
    const at = /^(STEP|RUN) (\d+)(?: OF (\d+))?$/.exec(g.label);
    // Bought with cash you have, a chip to spend, or somebody waiting for you.
    const ready = g.pct >= 1 && (buy || !meter);
    goalCard.paint({
      kind: at ? `${at[1]} ` : '',
      place: at ? `${at[2]}${at[3] ? `/${at[3]}` : ''} ›` : 'ALL DONE ›',
      art: stepArt(g.id, g.link), icon: '★',
      name: '', text,
      noteTag: 'WHERE', note: stepWhere(g.id, g.link),
      meter: ready ? { pct: 1, have: '', goal: '', full: buy ? 'READY TO BUY' : 'READY' } : meter && { pct: g.pct, ...meter },
      title: `${g.hint}\nClick to see every step`,
      ready,
    });
  }

  const shuffleBtn = h('button', {
    class: 'fx-shuffle', type: 'button',
    onClick: () => doShuffle(),
  }, 'SHUFFLE');
  // Enter held on a focused button clicks it over and over.
  shuffleBtn.addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); });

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
    floor.el, felt, tableview, tvGlow, hotChip, tvRim, goalStack, controls, shuffleBtn, autoBtn, combo.el, visitorChip, offers.el,
  );
  // Phones: goals and the Quick Shop share one box under the stage.
  const dock = PhoneDock();
  const rail = GameRail({ state, purchases, onOpenShop: onOpenShop ?? (() => {}) });
  const quickShop = QuickShop({
    state, purchases, onOpenShop: onOpenShop ?? (() => {}),
    onReady: (n, auto) => {
      dock.badge('shop', n ? String(n) : '', n > 0);
      dock.el.classList.toggle('has-auto', auto);
    },
  });
  const fire = attachTableFire(stage);
  // Phones: AUTO + SHUFFLE + chain live in a bar at the bottom of the screen.
  const shufBar = h('div', { class: 'fx-shufbar' });
  // The full-screen floor's own row: cash, zoom and the way back.
  const floorBar = FloorBar({ state, zoom: (dir) => floor.zoomBy(dir) });
  const root = h('div', { class: 'view view--game fx-game' }, quickShop, stage, rail, dock.el, floorBar.el, shufBar);

  // Where things sit at this width. Phones: in the dock and the bottom bar.
  // Tablets: the goal cards go above the stage so they don't cover the tables.
  const phoneMq = window.matchMedia('(max-width: 600px)');
  const goalsAboveMq = window.matchMedia('(max-width: 860px)');
  const place = (): void => {
    if (goalsAboveMq.matches) root.insertBefore(floorBar.el, shufBar);
    else stage.append(floorBar.el);
    if (phoneMq.matches) {
      dock.slots.goals.append(goalStack);
      dock.slots.shop.append(quickShop);
      dock.el.append(offers.timed);
      shufBar.append(autoBtn, shuffleBtn, combo.el);
      // These sit on the table's frame, so they never push the decks down.
      stage.append(chBadge, chOther, hotCallBtn);
      return;
    }
    root.prepend(quickShop);
    rimHot.append(hotCallBtn);
    rimJob.append(chBadge, chOther);
    offers.el.append(offers.timed);
    for (const el of [shuffleBtn, autoBtn, combo.el]) stage.insertBefore(el, visitorChip);
    if (goalsAboveMq.matches) root.insertBefore(goalStack, stage);
    else stage.insertBefore(goalStack, controls);
  };
  place();
  phoneMq.addEventListener('change', place);
  goalsAboveMq.addEventListener('change', place);

  // ── View switching ──────────────────────────────────────────────────
  const floorShowing = (): boolean => state.floorMode && state.floorOpenTableId === null;
  let floorWas: boolean | null = null;
  let lastOpen: number | null = null;

  /** The goals and SHUFFLE get a strip of their own under the decks, and on
   *  a narrow stage under the floor as well (table-strip.css). */
  function syncStrip(): void {
    stage.classList.toggle('has-strip', !floorShowing() || fullFloor() || (stage.clientWidth > 0 && stage.clientWidth <= STRIP_FLOOR_W));
  }
  const stageSize = new ResizeObserver(syncStrip);
  stageSize.observe(stage);

  function syncView(): void {
    const showFloor = floorShowing();
    floor.el.hidden = !state.floorMode;
    backBtn.hidden = !state.floorMode;
    controls.hidden = !showFloor;
    stage.classList.toggle('is-floor', showFloor);
    // At a table, short phones trim the header and dock to fit more decks in
    // (phone-game.css). App.ts puts the class on when this view is mounted.
    root.classList.toggle('at-table', !showFloor);
    root.closest('.fx-app')?.classList.toggle('app-table', !showFloor);
    const full = showFloor && fullFloor();
    root.classList.toggle('is-fullfloor', full);
    root.closest('.fx-app')?.classList.toggle('app-floor', full);
    syncStrip();
    if (showFloor) { floorBar.refresh(); floor.setFull(full); }
    if (showFloor !== floorWas) {
      tableview.classList.toggle('is-hidden', showFloor);
      if (showFloor) {
        if (floorWas === false && lastOpen !== null) floor.returnFrom(lastOpen);
        floor.show();
        glowAnim?.cancel();
        douse();
        hotBadge.hidden = hotChip.hidden = hotCallBtn.hidden = chBadge.hidden = chOther.hidden = true;
      } else {
        floor.hide();
        paintedAt.clear();
      }
      floorWas = showFloor;
    }
    if (!showFloor) lastOpen = state.activeTableId;
    else closeMenu();
  }

  /** Every flame at the table out (it isn't on show). */
  function douse(): void {
    fire.set(0);
    burn(false);
    for (const f of [rushFire, hotFlames, callFlames]) f.set(false);
  }

  function syncHead(): void {
    const t = state.activeTable;
    /** Flames only burn while the table is on show. */
    const here = !floorShowing();
    const hpl = state.handsPerLineLimit();
    // (Phones: Rush Hour widens the value box, so the level makes way.)
    const tt = `TABLE ${t.id}` + (!phoneMq.matches ? ` · LEVEL ${t.charms.length + 1}` : ` LV${t.charms.length + 1}`);
    if (tvTitleText.textContent !== tt) tvTitleText.textContent = tt;
    tvTitle.classList.toggle('is-solo', state.tables.length < 2);
    tvPrev.hidden = tvNext.hidden = state.tables.length < 2;
    if (menuOpen && performance.now() - menuPaintAt > 500) paintMenu();
    const hands = `${hpl} hand${hpl === 1 ? '' : 's'}/deck`;
    const pg = deckPage();
    pgPrev.disabled = pg.at === 0;
    pgNext.disabled = pg.at >= pg.pages - 1;
    const sub = phoneMq.matches
      ? (pg.pages > 1 ? `Decks ${pg.from + 1}-${pg.to}/${t.lines.length}` : `${t.lines.length} deck${t.lines.length === 1 ? '' : 's'} · ${hands}`)
      : `${t.lines.length}/${TABLE_DECK_COUNT} decks · ${hands}` + (t.charms.length ? ` · ${charmSummary(t.charms)}` : '');
    if (tvSub.textContent !== sub) tvSub.textContent = sub;
    {
      const on = payTablesUnlocked(state);
      payBtn.hidden = !on;

      if (on) {
        const p = payPoints(state, t.id);
        const txt = (phoneMq.matches ? (innerWidth <= 380 ? 'PAY' : '☰ PAY') : '☰ PAY TABLE' + (p.cuts > 0 ? ` · ${p.cuts} CUT` : '')) + (p.free > 0 ? ` · ${p.free} FREE` : '');
        if (payBtn.textContent !== txt) payBtn.textContent = txt;
        payBtn.classList.toggle('has-free', p.free > 0);
      }
    }
    autoBuyBtn.sync();
    // The digits roll to each new value, but not when another table opens.
    tvReels.show('+' + formatMoney(Math.max(0, t.lastShuffleGain)), gainTable === t.id && !document.hidden && !reducedMotion());
    gainTable = t.id;
    // Coloured by the hand type that earned this table the most.
    tvGain.style.setProperty('--hand', t.lastTopHand ? handColor(t.lastTopHand) : '');

    // Tip jar (comes with the Floor Manager)
    tipBtn.hidden = !state.staff.floor;
    const tips = Math.floor(t.tips);
    const jarFull = tipsFull(t);
    setBtn(tipBtn, jarFull ? 'JAR FULL!' : 'TIP JAR', tips > 0 ? '+' + formatMoney(tips) : 'empty', tips > 0,
      jarFull ? `Collect ${formatMoney(tips)} in tips`
        : `${tipPercent(state)} of what the casino makes drops in for another ${Math.ceil((TIPS.fillMs - t.tipMs) / 1000)}s of dealing, then the jar is full`,
      jarIcon(tipFill(t), jarFull));
    tipBtn.classList.toggle('is-full', jarFull);
    // Hot bonus
    const msLeft = t.boostUntil - Date.now();
    const left = Math.ceil(msLeft / 1000);
    const phoneHot = left > 0 && phoneMq.matches;
    hotBadge.hidden = left <= 0 || phoneHot;
    hotChip.hidden = !phoneHot;
    // The flames die down over the last few seconds.
    fire.set(phoneHot && here ? Math.min(1, 0.4 + left * 0.1) : 0);
    if (phoneHot) {
      const ct = `HOT ×${HOT.mult} · ${left}S`;
      if (hotChip.textContent !== ct) hotChip.textContent = ct;
      hotChip.classList.toggle('is-ending', left <= 5);
    }
    tvMid.classList.toggle('is-hot', left > 0);
    hotFlames.set(here && !hotBadge.hidden);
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
      tvMid.classList.toggle('is-rush', on);
      rushFire.set(here && on);
      // (On phones a hot table burns round its frame instead.)
      burn(here && (on || (left > 0 && !phoneHot)));
      if (on) {
        const rMs = state.rush.until - now;
        const rLeft = Math.max(0, Math.ceil(rMs / 1000));
        const x = '×' + (1 + rushBonus(state)).toFixed(2).replace(/\.?0+$/, '');
        const lbl = `RUSH ${x} · ${rLeft}S`;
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
          // Room for the longest count toward this goal, so the badge never resizes.
          const room = `${(fmtGoal(a).startsWith('$') ? 7 : fmtGoal(a).length) + 3 + fmtGoal(a).length + 7}ch`;
          if (chNum.style.minWidth !== room) chNum.style.minWidth = room;
          chFill.style.transform = `scaleX(${Math.max(0, Math.min(1, a.progress / a.target)).toFixed(3)})`;
          chBadge.classList.toggle('is-ending', secs <= 15);
        } else {
          const tx = `◎ JOB AT TABLE ${a.tableId} · ${clock}`;
          if (chOther.textContent !== tx) chOther.textContent = tx;
        }
      }
    }
    const call = state.hotCall;
    const otherHot = !!call && call.tableId !== t.id && call.until > Date.now();
    hotCallBtn.hidden = !otherHot;
    callFlames.set(here && otherHot);
    // (Phones: it goes where the timer chip does, or below if that's up.)
    hotCallBtn.classList.toggle('is-low', phoneHot);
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
    if (b.disabled === ok) b.disabled = !ok;
    if (b.title !== title) b.title = title;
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
          paintHead(el.firstElementChild as HTMLElement, line, Math.max(0, idx));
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
  /** On phones the table doesn't scroll (decks come in pages), so "on
   *  screen" is measured against the window there. */
  const watchRows = (): IntersectionObserver =>
    new IntersectionObserver(onSight, { root: phoneMq.matches ? null : tableview, rootMargin: '120px 0px' });
  let observer = watchRows();

  /** The line above a deck's cards: its name, the hands it holds, its pay.
   *  Built once; after that only the words that changed are written. */
  interface Head { name: HTMLElement; tags: HTMLElement; score: HTMLElement }
  const heads = new WeakMap<HTMLElement, Head>();
  function write(el: HTMLElement, text: string): void {
    const t = el.firstChild;
    if (!t) el.textContent = text;
    else if (t.nodeValue !== text) t.nodeValue = text;
  }
  function paintHead(head: HTMLElement, line: LineState, idx: number): void {
    let p = heads.get(head);
    if (!p) {
      p = { name: h('span', { class: 'fx-ln__name' }), tags: h('span', { class: 'fx-ln__tags' }), score: h('span', { class: 'fx-ln__score' }) };
      heads.set(head, p);
      head.replaceChildren(p.name, p.tags, p.score);
    }
    const phone = fiveMq.matches;
    const only = phone ? line.highlighted[bestStart(line)] : undefined;
    let n = 0;
    for (const hc of Object.values(line.highlighted)) {
      if (!hc.isFirst || (only && hc !== only)) continue;
      // `score` is one card's share of what the hand paid.
      // (Phones: the deck's total is right beside it, so the hand's name will do.)
      const name = only ? hc.handType.replace(/^(Three|Four) of/, (w) => (w[0] === 'T' ? '3 of' : '4 of')) : hc.handType;
      const tag = (p.tags.children[n++] ?? p.tags.appendChild(h('span', { class: 'fx-tag' }))) as HTMLElement;
      const colour = handColor(hc.handType);
      if (tag.style.getPropertyValue('--hc') !== colour) tag.style.setProperty('--hc', colour);
      write(tag, name.toUpperCase() + (only ? '' : ` +${formatMoney(hc.score * hc.cardCount)}`));
    }
    while (p.tags.children.length > n) p.tags.lastElementChild!.remove();
    write(p.name, phone ? String(idx + 1) : idx === 0 ? 'MAIN' : 'LINE ' + (idx + 1));
    write(p.score, line.lastScore > 0 ? '+' + formatMoney(line.lastScore) : '—');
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
  /** The turn is a handful of still pictures, all rows in step (`data-turn`,
   *  floor-theme.css). Animating every card put each one on two layers of its
   *  own, which cost a phone far more than the turn itself. */
  const TURN_MS = 45, TURNS = 5;
  const turning = new Map<HTMLElement, number>();
  let turnTimer = 0;
  function turnCards(): void {
    for (const [el, at] of turning) {
      if (at < TURNS) { el.dataset.turn = String(at); turning.set(el, at + 1); }
      else { delete el.dataset.turn; turning.delete(el); }
    }
    if (!turning.size) { window.clearInterval(turnTimer); turnTimer = 0; }
  }

  /** Phones show 5 cards per deck: the best hand's window (or the top 5). */
  const fiveMq = phoneMq;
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
    // Spin in place — at most once per SPIN_GAP_MS per row.
    if (deal && !reduced) {
      const now = performance.now();
      const prev = dealtAt.get(cardsEl) ?? -1e9;
      dealtAt.set(cardsEl, now);
      if (now - prev >= SPIN_GAP_MS) {
        cardsEl.dataset.turn = '0';
        turning.set(cardsEl, 1);
        turnTimer ||= window.setInterval(turnCards, TURN_MS);
      }
    }
  }

  // Phones: as many decks as fit, a page at a time. One column while the whole
  // table fits in it, else two.
  const DECK_H = 43, DECK_GAP = 5;
  /** Six decks (three rows of two) always show if they can be this tall. */
  const DECK_MIN_H = 34;
  let deckRows = 2;
  let deckAt = 0;
  let deckTable = -1;
  function deckPage(): { at: number; pages: number; from: number; to: number; cols: number } {
    const t = state.activeTable;
    const n = t.lines.length;
    if (t.id !== deckTable) { deckTable = t.id; deckAt = 0; }
    if (!phoneMq.matches) return { at: 0, pages: 1, from: 0, to: n, cols: 1 };
    const cols = n <= deckRows ? 1 : 2;
    const per = deckRows * cols;
    const pages = Math.max(1, Math.ceil(n / per));
    deckAt = Math.min(deckAt, pages - 1);
    return { at: deckAt, pages, from: deckAt * per, to: Math.min(n, (deckAt + 1) * per), cols };
  }
  function turnDecks(dir: -1 | 1): void {
    const { at, pages } = deckPage();
    const to = Math.max(0, Math.min(pages - 1, at + dir));
    if (to === at) return;
    deckAt = to;
    syncHead();
    renderRows(false);
  }
  /** Recount how many rows fit whenever the space for them changes. */
  const deckSize = new ResizeObserver(() => {
    const room = linesEl.clientHeight;
    if (!phoneMq.matches || !room) return;
    const rows = (tall: number): number => Math.floor((room + DECK_GAP) / (tall + DECK_GAP));
    const fit = Math.max(1, rows(DECK_H), Math.min(3, rows(DECK_MIN_H)));
    linesEl.style.setProperty('--deck-rows', String(fit));
    if (fit === deckRows) return;
    // Stay on the page holding the deck that was first.
    const { from } = deckPage();
    deckRows = fit;
    deckAt = Math.floor(from / (fit * (state.activeTable.lines.length <= fit ? 1 : 2)));
    if (floorShowing()) return;
    syncHead();
    renderRows(false);
  });
  deckSize.observe(linesEl);
  let swipe: { x: number; y: number } | null = null;
  tableview.addEventListener('touchstart', (e) => {
    const f = e.touches[0]!;
    swipe = e.touches.length === 1 && phoneMq.matches && !menuOpen ? { x: f.clientX, y: f.clientY } : null;
  }, { passive: true });
  tableview.addEventListener('touchend', (e) => {
    if (!swipe) return;
    const f = e.changedTouches[0]!;
    const dx = f.clientX - swipe.x, dy = f.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 2) turnDecks(dx < 0 ? 1 : -1);
  }, { passive: true });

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
    const pg = deckPage();
    linesEl.classList.toggle('is-two', pg.cols === 2);
    t.lines.slice(pg.from, pg.to).forEach((line, i) => {
      const idx = pg.from + i;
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
        paintHead(row.firstElementChild as HTMLElement, line, idx);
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
      syncGlow();
    }
    dealNext = false;
  }));

  offs.push(onFullFloor(syncView), () => floorBar.destroy());

  const onKey = (e: KeyboardEvent): void => {
    if (!root.isConnected) return;
    const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (document.querySelector('.modal-backdrop, .fx-modal, .tut-overlay')) return;
    if (e.code === 'Space' && tag !== 'button') {
      e.preventDefault();
      // One press, one shuffle: a key held down keeps sending presses.
      if (!e.repeat) doShuffle();
    } else if (e.key === 'Escape' && state.floorMode && state.floorOpenTableId !== null) {
      purchases.openTable(null);
    } else if (e.key === 'Escape' && fullFloor()) {
      setFullFloor(false);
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
    else if (d.action === 'host') floor.focusHost();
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
  if (!floorShowing()) syncGlow();
  const visitorTimer = window.setInterval(() => { tickChallenges(state); syncVisitor(); if (!floorShowing()) syncHead(); }, 1000);
  // A won challenge pops its reward box straight open (unless a popup is up).
  offs.push(state.events.on('challenge', (ev) => {
    if (ev.phase !== 'complete') return;
    window.setTimeout(() => whenHelpDone(() => {
      if (!root.isConnected || document.querySelector('.fx-modal, .modal-backdrop')) return;
      // Pit Boss Runs (platinum) opens boxes by itself.
      if (autoOn(state, 'pit')) return;
      openBoxes();
    }), 900);
  }));

  (root as { __cleanup?: () => void }).__cleanup = () => {
    goalsAboveMq.removeEventListener('change', place);
    goalCard.destroy();
    phoneMq.removeEventListener('change', place);
    fiveMq.removeEventListener('change', onFive);
    deckSize.disconnect();
    stageSize.disconnect();
    window.clearTimeout(cardsTimer);
    window.clearInterval(turnTimer);
    for (const off of offs) off();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener(TOUR_EVENT, onTour);
    window.clearInterval(visitorTimer);
    observer.disconnect();
    floor.destroy();
    nudge(false);
    douse();
    fire.destroy();
    combo.destroy();
    pinned.destroy();
    offers.destroy();
    clearLineVisibility();
  };
  return root;
}
