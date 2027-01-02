import { GameState, ViewId } from '../game/state';
import { ShuffleEngine } from '../game/shuffle';
import { Purchases } from '../game/purchase';
import { SaveSystem } from '../game/saveSystem';
import { h, clearNode, replaceChildren, teardownTree } from '../utils/dom';
import { Hud } from './Hud';
import { TABS } from './Tabs';
import { helpOpen, onStepAside } from './helpFirst';
import { TOUR_EVENT, type TourEventDetail } from './Tutorial';
import { VISITOR_SHOW_EVENT } from '../game/visitors';
import { CASH_DEMO_EVENT } from './CashBox';
import { GamePanel } from './panels/GamePanel';
import { ShopPanel } from './panels/ShopPanel';
import { AchievementsPanel } from './panels/AchievementsPanel';
import { HandUpgradesPanel } from './panels/HandUpgradesPanel';
import { HandsPanel } from './panels/HandsPanel';
import { ArchivePanel } from './panels/ArchivePanel';
import { LeaderboardPanel, openBoard } from './panels/LeaderboardPanel';
import { StatsPanel } from './panels/StatsPanel';
import { ManagePanel, openOfficePage } from './panels/ManagePanel';
import { BonusPanel } from './panels/BonusPanel';
import { ChallengesPanel } from './panels/ChallengesPanel';
import { DailyPanel } from './panels/DailyPanel';
import { AutomationPanel } from './panels/AutomationPanel';
import { attachToastManager } from './Toast';
import { attachRoyalFlushCelebration } from './RoyalFlushCelebration';
import { attachCollectionFinish } from './CollectionFinish';
import { attachIntroductions } from './Introductions';
import { attachGuideFinish } from './StepsModal';
import { attachMilestones } from './MilestoneParty';
import { CashFlyManager } from './CashFly';
import { attachBonusRuns } from './BonusRuns';
import { attachTodaysPush } from './TodaysPush';
import { settleCombo } from '../game/comboLapse';
import { holdChain } from '../game/combo';
import { HOLDS_CHAIN } from './helpFirst';
import { attachJobDone } from './JobDoneModal';
import { attachNews } from './news';
import type { Destination } from './NewsBubble';
import { COMPACT_CARDS_MQ } from './paneKit';
import { turnToPageWith } from './phonePager';
import { replayClass } from './replayClass';
import { setFullFloor } from './fullFloor';
import { cashShelves } from './shopItems';
import { boughtItem, forgetShopNews, markSeen, spotShopNews, spotTrophyNews, unseen } from '../game/whatsNew';

const AT_HOME: ReadonlySet<ViewId> = new Set<ViewId>(['achievements', 'challenges', 'daily', 'manage', 'leaderboard', 'archive']);
/** Tabs that open during play and say NEW until they've been looked at. */
const WEARS_NEW: ReadonlySet<ViewId> = new Set<ViewId>(['daily', 'automation', 'bonus']);

interface AppDeps {
  state: GameState;
  engine: ShuffleEngine;
  purchases: Purchases;
  saveSystem: SaveSystem;
}

/** Root application component. Mounted into #app. */
export class App {
  private readonly state: GameState;
  private readonly engine: ShuffleEngine;
  private readonly purchases: Purchases;
  private readonly saveSystem: SaveSystem;
  private readonly root: HTMLElement;

  private readonly bonusBar: HTMLElement;
  private hud: Hud | null = null;
  private tabsEl!: HTMLElement;
  private viewHost!: HTMLElement;

  private cashFly: CashFlyManager | null = null;

  constructor(deps: AppDeps, mount: HTMLElement) {
    this.state = deps.state;
    this.engine = deps.engine;
    this.purchases = deps.purchases;
    this.saveSystem = deps.saveSystem;
    this.root = mount;
    attachToastManager(this.state, document.body);
    attachRoyalFlushCelebration(this.state);
    attachCollectionFinish(this.state);
    attachIntroductions(this.state);
    attachMilestones(this.state);
    attachGuideFinish(this.state, this.purchases);
    this.bonusBar = attachBonusRuns(this.state, () => this._casinoChanged());
    attachTodaysPush(this.state);
    this.state.ensureDailyFresh();
    this.applyPremiumTheme();
    this.render();
    this.cashFly = new CashFlyManager(
      this.state,
      this.engine,
      () => this.state.currentView,
      document.body,
    );
    // The HUD updates itself in place on `change`; the tab strip is only
    // touched by setView(), so buttons are never swapped mid-click.
    this.state.events.on('change', () => { this.applyPremiumTheme(); this._syncLockedTabs(); });
    this._offNews = attachNews(this.state, this.purchases, (to) => this._goTo(to));
    // What just opened in the shop: counted on the menu until it's looked at.
    this._newsTimer = window.setInterval(() => this._spotNews(), 1000);
    this._spotNews();
    this.state.events.on('purchase', ({ kind }) => {
      const id = boughtItem(kind);
      if (this.state.shopNew.includes(id)) markSeen(this.state, 'shop', [id]);
    });
    this.state.events.on('cashout', () => forgetShopNews(this.state));
    attachJobDone(this.state, (to) => this._goTo(to));
    // Guided tours live on the Game tab, except for steps that open another.
    document.addEventListener(TOUR_EVENT, (e) => {
      const d = (e as CustomEvent<TourEventDetail>).detail ?? {};
      // (The Game tab clears this itself, but isn't there if a tour ends elsewhere.)
      if (d.end) this.state.floorTour = false;
      // The Casino Manager walks in to give the opening tour, and out after it.
      if (d.host) this.state.tourHost = { phase: 'arriving', at: performance.now() };
      else if (d.end && this.state.tourHost) this.state.tourHost = { phase: 'leaving', at: performance.now() };
      if (d.view) {
        if (d.office) openOfficePage(d.office);
        if (d.board) openBoard(d.board);
        this.setView(d.view);
      } else if (d.start || d.scene) {
        const back = this.state.currentView !== 'game';
        this.setView('game');
        // The Game tab was only just drawn, so it missed this: once it's laid out, tell it.
        if (back && !d.start) requestAnimationFrame(() => requestAnimationFrame(() => {
          if (this.state.currentView === 'game' && helpOpen()) document.dispatchEvent(new CustomEvent<TourEventDetail>(TOUR_EVENT, { detail: d }));
        }));
      }
    });
    onStepAside(() => this._setMenuOpen(false));
    // A visitor walking in from the dev button: show the Game tab.
    document.addEventListener(VISITOR_SHOW_EVENT, () => this.setView('game'));
    // Same for a test win.
    document.addEventListener(CASH_DEMO_EVENT, () => this.setView('game'), true);

    // Shuffle-chain ticker: ends the chain (or spends its one save) soon
    // after the window runs out. 8Hz is plenty for the visual fade.
    this._comboTimer = window.setInterval(() => {
      settleCombo(this.state);
      // A walkthrough or a party stops play: that's not the player's pause.
      if (document.querySelector(HOLDS_CHAIN)) holdChain(this.state.combo);
    }, 125);

    // Hourly daily-fresh check (also runs on every shuffle through engine).
    this._dailyTimer = window.setInterval(() => {
      if (this.state.ensureDailyFresh()) this.state.markChanged();
    }, 60 * 1000);

    // Buff-countdown ticker — pulses `change` ~2Hz while a timed consumable
    // (Speed Run / Hot Streak) is active so the UI countdown stays live.
    // Also fires once on transition active→expired so chips remove themselves.
    this._buffTimer = window.setInterval(() => {
      const now = Date.now();
      const c = this.state.consumables;
      const active = c.speedRunUntil > now || c.hotStreakUntil > now;
      if (active || this._lastBuffActive) {
        this.state.markChanged();
      }
      this._lastBuffActive = active;
    }, 500);
  }

  /** Follow a news bubble (or a charm just won): open the tab, find the thing and light it up. */
  private _goTo(to: Destination): void {
    this._setMenuOpen(false);
    if (to.table !== undefined && this.state.floorMode) this.purchases.openTable(to.table);
    if (to.office) openOfficePage(to.office);
    this.setView(to.view);
    const { find } = to;
    if (!find) { window.scrollTo(0, 0); return; }
    const look = (): HTMLElement | null => this.viewHost.querySelector<HTMLElement>(find);
    if (!look()) {
      // Filtered out: put it back on show.
      if (to.view !== 'game') this.renderView();
    }
    // Two frames: the phone pager lays a new tab out on the first.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const hidden = look();
      if (!hidden) return;
      turnToPageWith(hidden);
      // (Opening its section draws the lines again.)
      const el = look() ?? hidden;
      const phone = window.matchMedia(COMPACT_CARDS_MQ).matches;
      const { top, bottom } = el.getBoundingClientRect();
      const inView = top >= this.tabsEl.getBoundingClientRect().bottom && bottom <= window.innerHeight;
      if (phone && el.matches('.fx-prod, .fx-urow, .fx-hrow')) {
        // Phones show tiles; open this one so its details are there to read.
        if (!el.classList.contains('fx-pop')) el.click();
      } else if (!phone || !inView) el.scrollIntoView({ block: 'center' });
      replayClass(el, 'is-spot');
      window.setTimeout(() => el.classList.remove('is-spot'), 3200);
    }));
  }

  private _newsTimer: number | null = null;
  /** Items in the shop: once all have been noticed there's nothing to check. */
  private _shopSize = Infinity;
  private _spotNews(): void {
    const st = this.state;
    if (st.bonusRun) return;
    spotTrophyNews(st);
    if (st.shopSeen && st.shopSeen.length + st.shopNew.length >= this._shopSize) return;
    const items = cashShelves(st, this.purchases, new Map()).flatMap((s) => s.items);
    this._shopSize = items.length;
    if (spotShopNews(st, items.map((i) => ({ id: i.id, open: i.state !== 'locked', hidden: !!i.mystery })))) st.markChanged();
  }

  private _offNews: (() => void) | null = null;
  private _comboTimer: number | null = null;
  private _dailyTimer: number | null = null;
  private _buffTimer: number | null = null;
  private _lastBuffActive = false;

  private render(): void {
    clearNode(this.root);
    document.documentElement.classList.add('fx-html');
    document.body.classList.add('fx-body');
    this.hud = new Hud({
      state: this.state,
      onOpenAchievements: () => this.setView('achievements'),
      onOpenRoad: () => {
        if (!this._tabOpen('leaderboard')) return;
        this._setMenuOpen(false);
        openBoard('road');
        this.setView('leaderboard');
      },
      onOpenPush: () => this._goTo({ view: 'daily', find: '.fx-push__missions' }),
      onFullFloor: () => {
        this._setMenuOpen(false);
        if (this.state.floorOpenTableId !== null) this.purchases.openTable(null);
        setFullFloor(true);
        this.setView('game');
      },
      onOpenSound: () => {
        this.setView('stats');
        const el = this.viewHost.querySelector<HTMLElement>('.fx-shelf--sound');
        if (!el) return;
        turnToPageWith(el);
        if (!this._phoneMq.matches) el.scrollIntoView({ block: 'start' });
      },
    });
    // On phones the tab strip collapses into a GAME button that is always
    // there, plus one button that opens a drop-down list of the other tabs
    // (CSS shows both only at narrow widths).
    this.tabsHome = h('button', {
      class: 'fx-tabs__home',
      type: 'button',
      onClick: () => { this._setMenuOpen(false); this.setView('game'); },
    }, h('span', { aria: { hidden: 'true' } }, '♠'), 'GAME');
    this.tabsToggleLabel = h('span', { class: 'fx-tabs__label' });
    this.tabsToggle = h('button', {
      class: 'fx-tabs__toggle',
      type: 'button',
      aria: { haspopup: 'true', expanded: 'false', controls: 'fx-tabs-menu' },
      onClick: () => this._setMenuOpen(!this.tabsEl.classList.contains('is-open')),
    }, h('span', { class: 'fx-tabs__burger', aria: { hidden: 'true' } }, '☰'),
      this.tabsToggleLabel,
      h('span', { class: 'fx-tabs__caret', aria: { hidden: 'true' } }, '▾'));
    this.tabsEl = h('nav', { class: 'fx-tabs', aria: { label: 'Game sections' } },
      this.tabsHome,
      this._tabStep(-1),
      this.tabsToggle,
      this._tabStep(1),
      h('div', { class: 'fx-tabs__menu', id: 'fx-tabs-menu', role: 'tablist' },
        ...TABS.map((t) => h('button', {
          class: 'fx-tab',
          type: 'button',
          role: 'tab',
          dataset: { tab: t.id },
          onClick: () => { this._setMenuOpen(false); this.setView(t.id); },
        }, t.label.toUpperCase())),
      ),
    );
    if (!this._menuListeners) {
      this._menuListeners = true;
      document.addEventListener('pointerdown', this._onDocPointer, true);
      document.addEventListener('keydown', this._onMenuKey);
    }
    this.viewHost = h('main', { class: 'fx-main' });
    // Phones: the HUD + menu stay pinned to the top (.fx-top is sticky
    // there; on desktop it is display: contents), and the ? help button
    // moves to the Game tab's dock.
    const top = h('div', { class: 'fx-top' }, this.hud.el, this.tabsEl, this.bonusBar);
    const foot = h('footer', { class: 'fx-foot' });
    const shell = h('div', { class: 'fx-app' }, top, this.viewHost, foot);
    this.root.appendChild(shell);
    const help = this.hud.buttons;
    const placeHelp = (): void => {
      const spot = this.viewHost.querySelector('.fx-dock__help') ?? foot;
      if (this._phoneMq.matches) { if (help.parentElement !== spot) spot.appendChild(help); }
      else if (help.parentElement !== this.hud!.el) this.hud!.el.appendChild(help);
    };
    this._placeHelp = placeHelp;
    this._phoneMq.onchange = placeHelp;
    this._updateTabActive();
    this.renderView();
  }

  private readonly _phoneMq = window.matchMedia('(max-width: 600px)');
  private _placeHelp: () => void = () => {};
  private tabsHome!: HTMLElement;
  private tabsToggle!: HTMLElement;
  private tabsToggleLabel!: HTMLElement;
  private _menuListeners = false;

  /** Phones: an arrow beside the menu button that steps to the next open tab.
   *  Game has its own button, so the arrows only go round the other tabs. */
  private _tabStep(dir: 1 | -1): HTMLElement {
    return h('button', {
      class: 'fx-tabs__step', type: 'button',
      aria: { label: dir > 0 ? 'Next section' : 'Previous section' },
      onClick: () => {
        this._setMenuOpen(false);
        const open = TABS.filter((t) => t.id !== 'game' && this._tabOpen(t.id));
        const at = open.findIndex((t) => t.id === this.state.currentView);
        // From Game (not in the list): forward to the first, back to the last.
        const to = at < 0 ? (dir > 0 ? 0 : open.length - 1) : (at + dir + open.length) % open.length;
        this.setView(open[to]!.id);
      },
    }, dir > 0 ? '▶' : '◀');
  }

  private _setMenuOpen(open: boolean): void {
    this.tabsEl.classList.toggle('is-open', open);
    this.tabsToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  private _onDocPointer = (e: PointerEvent): void => {
    if (this.tabsEl?.classList.contains('is-open') && !this.tabsEl.contains(e.target as Node)) this._setMenuOpen(false);
  };
  private _onMenuKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.tabsEl?.classList.contains('is-open')) { this._setMenuOpen(false); this.tabsToggle.focus(); }
  };

  /** Reflect the premium-theme cosmetic on <body>. Idempotent. */
  private applyPremiumTheme(): void {
    const want = this.state.chipShop.premiumThemeUnlocked;
    document.body.classList.toggle('theme-premium', want);
  }

  /**
   * Update the active-tab marker in-place rather than rebuilding the tab strip.
   *
   * The tab strip is otherwise static, and rebuilding it on every state change
   * (every shuffle, cash tick, etc.) caused intermittent dropped clicks — if a
   * `change` event fired between the user's pointerdown and mouseup, the button
   * DOM node was swapped out and the browser would refuse to fire `click`.
   */
  private _updateTabActive(): void {
    this._syncLockedTabs();
    const id = this.state.currentView;
    const buttons = this.tabsEl.querySelectorAll<HTMLElement>('.fx-tab');
    for (const btn of buttons) {
      const tabId = btn.dataset.tab;
      if (!tabId) continue;
      btn.setAttribute('aria-selected', tabId === id ? 'true' : 'false');
    }
    const cur = TABS.find((t) => t.id === id);
    const inGame = id === 'game';
    this.tabsHome.setAttribute('aria-current', inGame ? 'page' : 'false');
    this.tabsToggle.classList.toggle('is-current', !inGame);
    this.tabsToggleLabel.textContent = (inGame || !cur ? 'Menu' : cur.label).toUpperCase();
  }

  /** Whether platinum was unlocked when the Manage tab was last checked. */
  private managePlat = false;
  /** Daily is hidden until the Floor Manager (missions), Automation until
   *  Auto-Shuffle and Bonus Runs until the 12th table. Manage is hidden until the Pit Boss (charms) or the first
   *  full collection (platinum) opens it; each shows a NEW badge until the tab is opened.
   *  Leaves the tab if it locked again. */
  private _syncLockedTabs(): void {
    const st = this.state;
    const btn = this.tabsEl?.querySelector<HTMLElement>('.fx-tab[data-tab="manage"]');
    if (!btn) return;
    for (const tab of this.tabsEl.querySelectorAll<HTMLElement>('.fx-tab')) {
      const id = tab.dataset.tab as ViewId;
      const shut = !this._tabOpen(id);
      if (id !== 'manage' && tab.hidden !== shut) tab.hidden = shut;
      if (WEARS_NEW.has(id)) tab.classList.toggle('is-new', !shut && !st.tabsSeen.includes(id));
    }
    const open = this._tabOpen('manage');
    if (btn.hidden === open) btn.hidden = !open;
    btn.classList.toggle('is-new', open && (!st.manageSeen || (st.platinumUnlocked && !st.platinumSeen)));
    // Shop and Achievements count what there is to look at.
    let total = 0;
    for (const id of ['shop', 'achievements'] as const) {
      const n = this._tabOpen(id) ? unseen(st, id).length : 0;
      total += n;
      this._flagTab(this.tabsEl.querySelector<HTMLElement>(`.fx-tab[data-tab="${id}"]`)!, n ? String(n) : '', n ? `${id}, ${n} new` : '');
    }
    // Carry it all onto the collapsed phone button: "NEW" for a new tab alone, else how many.
    const tabs = this.tabsEl.querySelectorAll('.fx-tab.is-new:not([data-new])').length;
    this._flagTab(this.tabsToggle, total ? `${total + tabs} NEW` : tabs ? 'NEW' : '');
    if (!open && st.currentView === 'manage') this.setView('game');
    // Its pages are laid out when it opens: lay them out again if the last
    // hand is found (or platinum opens some other way) while it's showing.
    if (this.managePlat !== st.platinumUnlocked) {
      this.managePlat = st.platinumUnlocked;
      if (open && st.currentView === 'manage') { st.platinumSeen = true; this.renderView(); }
    }
  }

  /** Put a badge on a menu button, or take it off. */
  private _flagTab(el: HTMLElement, text: string, label = ''): void {
    if ((el.dataset.new ?? '') === text) return;
    el.classList.toggle('is-new', text !== '');
    if (text) el.dataset.new = text; else delete el.dataset.new;
    if (label) el.setAttribute('aria-label', label); else el.removeAttribute('aria-label');
  }

  /** A bonus run began or ended: another casino is on the floor. */
  private _casinoChanged(): void {
    this._setMenuOpen(false);
    this.state.currentView = 'game';
    this.renderView();
    this._updateTabActive();
    this.hud?.refresh();
    window.scrollTo(0, 0);
  }

  /** Tabs about the real casino are closed during a bonus run. */
  private _tabOpen(id: ViewId): boolean {
    if (this.state.bonusRun && AT_HOME.has(id)) return false;
    if (id === 'daily') return this.state.dailyUnlocked;
    if (id === 'automation') return this.state.automationUnlocked;
    if (id === 'bonus') return this.state.bonus.open;
    return id !== 'manage' || this.state.manageUnlocked;
  }

  private setView(id: ViewId): void {
    if (!this._tabOpen(id)) return;
    if (id === 'manage') {
      const st = this.state;
      if (!st.manageSeen || (st.platinumUnlocked && !st.platinumSeen)) {
        st.manageSeen = true;
        if (st.platinumUnlocked) st.platinumSeen = true;
        st.markChanged();
      }
    }
    if (WEARS_NEW.has(id) && !this.state.tabsSeen.includes(id)) {
      this.state.tabsSeen.push(id);
      // (Opened during a bonus run: the real casino's save is the one that stays.)
      if (this.state.home && !this.state.home.tabsSeen.includes(id)) this.state.home.tabsSeen.push(id);
      this.state.markChanged();
    }
    if (id === this.state.currentView) { this._syncLockedTabs(); return; }
    this.state.currentView = id;
    this.renderView();
    this._updateTabActive();
    this.hud?.refresh();
  }

  private renderView(): void {
    let view: HTMLElement;
    switch (this.state.currentView) {
      case 'game':
        view = GamePanel({
          state: this.state, engine: this.engine, purchases: this.purchases,
          onOpenShop: () => this.setView('shop'),
          onOpenView: (v) => this.setView(v),
          onGoTo: (to) => this._goTo(to),
        });
        break;
      case 'shop':
        view = ShopPanel({ state: this.state, purchases: this.purchases });
        break;
      case 'upgrades':
        view = HandUpgradesPanel({ state: this.state });
        break;
      case 'hands':
        view = HandsPanel({ state: this.state });
        break;
      case 'archive':
        view = ArchivePanel({ state: this.state });
        break;
      case 'leaderboard':
        view = LeaderboardPanel({ state: this.state });
        break;
      case 'achievements':
        view = AchievementsPanel(this.state);
        break;
      case 'challenges':
        view = ChallengesPanel(this.state);
        break;
      case 'bonus':
        view = BonusPanel(this.state);
        break;
      case 'daily':
        view = DailyPanel(this.state);
        break;
      case 'automation':
        view = AutomationPanel({ state: this.state, purchases: this.purchases });
        break;
      case 'stats':
        view = StatsPanel({
          state: this.state,
          saveSystem: this.saveSystem,
        });
        break;
      case 'manage':
        view = ManagePanel({
          state: this.state,
          purchases: this.purchases,
          saveSystem: this.saveSystem,
        });
        break;
      default:
        view = h('div', { class: 'view' }, 'Unknown view');
    }
    // Tear down the outgoing view's listeners before swapping it out.
    for (const child of Array.from(this.viewHost.children)) teardownTree(child);
    this.viewHost.classList.toggle('fx-main--pane', this.state.currentView !== 'game');
    replaceChildren(this.viewHost, view);
    this._placeHelp();
    // What's on show, as classes on the app for the CSS. Not `.fx-app:has(...)`:
    // that makes the browser restyle the whole page whenever anything inside
    // changes, which is every shuffle.
    const app = this.viewHost.closest('.fx-app');
    app?.classList.toggle('app-game', this.state.currentView === 'game');
    app?.classList.toggle('app-table', view.classList.contains('at-table'));
    app?.classList.toggle('app-floor', view.classList.contains('is-fullfloor'));
    app?.classList.toggle('app-paged', view.matches('.fx-paged, .fx-store'));
    app?.classList.toggle('app-pager', view.classList.contains('has-pager'));
    app?.classList.remove('app-pop');
  }

  /** Detach external listeners (used by tests; in beta App lives for session). */
  destroy(): void {
    if (this.cashFly) this.cashFly.detach();
    this._offNews?.();
    if (this._newsTimer != null) clearInterval(this._newsTimer);
    if (this._comboTimer != null) clearInterval(this._comboTimer);
    if (this._dailyTimer != null) clearInterval(this._dailyTimer);
    if (this._buffTimer != null) clearInterval(this._buffTimer);
    // Walk the shell so every component's __cleanup runs.
    this.hud?.destroy();
    document.removeEventListener('pointerdown', this._onDocPointer, true);
    document.removeEventListener('keydown', this._onMenuKey);
    teardownTree(this.viewHost);
    clearNode(this.root);
  }
}
