import { GameState, ViewId } from '../game/state';
import { permanentComboInsurance } from '../game/sets';
import { ShuffleEngine } from '../game/shuffle';
import { Purchases } from '../game/purchase';
import { SaveSystem } from '../game/saveSystem';
import { h, clearNode, replaceChildren, teardownTree } from '../utils/dom';
import { Hud } from './Hud';
import { TABS } from './Tabs';
import { TOUR_EVENT, type TourEventDetail } from './Tutorial';
import { VISITOR_SHOW_EVENT } from '../game/visitors';
import { GamePanel } from './panels/GamePanel';
import { ShopPanel } from './panels/ShopPanel';
import { AchievementsPanel } from './panels/AchievementsPanel';
import { HandUpgradesPanel } from './panels/HandUpgradesPanel';
import { HandsPanel } from './panels/HandsPanel';
import { ArchivePanel } from './panels/ArchivePanel';
import { LeaderboardPanel } from './panels/LeaderboardPanel';
import { StatsPanel } from './panels/StatsPanel';
import { ManagePanel } from './panels/ManagePanel';
import { ChallengesPanel } from './panels/ChallengesPanel';
import { attachToastManager } from './Toast';
import { attachRoyalFlushCelebration } from './RoyalFlushCelebration';
import { CashFlyManager } from './CashFly';
import { COMBO_CONFIG } from '../game/combo';
import { HOT_STREAK_COMBO_WINDOW_MS } from '../game/consumables';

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
    // The guided tour lives on the Game tab.
    document.addEventListener(TOUR_EVENT, (e) => {
      if ((e as CustomEvent<TourEventDetail>).detail?.start) this.setView('game');
    });
    // A visitor walking in from the dev button: show the Game tab.
    document.addEventListener(VISITOR_SHOW_EVENT, () => this.setView('game'));

    // Combo-decay ticker: 8Hz is plenty for the visual fade. Uses the
    // effective combo window, which doubles+ during a Hot Streak Token
    // buff (see consumables.ts).
    //
    // Combo Insurance hook: when the window expires, before zeroing the
    // chain, consume one insurance charge to "save" it — refreshes the
    // lastClickAt so the chain continues from where it was. One charge
    // per save. Stops the player from losing a 100-chain to one slow click.
    this._comboTimer = window.setInterval(() => {
      const c = this.state.combo;
      const before = c.count;
      const hotStreakUp = this.state.consumables.hotStreakUntil > Date.now();
      const windowMs = hotStreakUp ? HOT_STREAK_COMBO_WINDOW_MS : COMBO_CONFIG.WINDOW_MS;
      if (c.count > 0 && Date.now() - c.lastClickAt > windowMs) {
        // Combo King (set bonus) saves every lapsed chain for free.
        const free = permanentComboInsurance(this.state);
        if (free || this.state.chipShop.comboInsurance > 0) {
          if (!free) this.state.chipShop.comboInsurance -= 1;
          c.lastClickAt = Date.now();
          this.state.events.emit('toast', {
            message: free
              ? `♚  COMBO KING — chain ${c.count} saved`
              : `🛡  COMBO INSURANCE — chain ${c.count} saved (${this.state.chipShop.comboInsurance} left)`,
            variant: 'info',
          });
          this.state.markChanged();
        } else {
          c.count = 0;
        }
      }
      if (c.count !== before) {
        this.state.events.emit('comboChange', { count: c.count, multiplier: 1 });
      }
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

  private _comboTimer: number | null = null;
  private _dailyTimer: number | null = null;
  private _buffTimer: number | null = null;
  private _lastBuffActive = false;

  private render(): void {
    clearNode(this.root);
    document.body.classList.add('fx-body');
    this.hud = new Hud({
      state: this.state,
      onOpenAchievements: () => this.setView('achievements'),
    });
    this.tabsEl = h('nav', { class: 'fx-tabs', role: 'tablist', aria: { label: 'Game sections' } },
      ...TABS.map((t) => h('button', {
        class: 'fx-tab',
        type: 'button',
        role: 'tab',
        dataset: { tab: t.id },
        onClick: () => this.setView(t.id),
      }, t.label.toUpperCase())),
    );
    this.viewHost = h('main', { class: 'fx-main' });
    const shell = h('div', { class: 'fx-app' }, this.hud.el, this.tabsEl, this.viewHost);
    this.root.appendChild(shell);
    this._updateTabActive();
    this.renderView();
  }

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
  }

  /** Manage is hidden until the Pit Boss (charms) or Casino Manager
   *  (platinum) opens it; each shows a NEW badge until the tab is opened.
   *  Leaves the tab if it locked again. */
  private _syncLockedTabs(): void {
    const st = this.state;
    const btn = this.tabsEl?.querySelector<HTMLElement>('.fx-tab[data-tab="manage"]');
    if (!btn) return;
    const open = st.manageUnlocked;
    if (btn.hidden === open) btn.hidden = !open;
    btn.classList.toggle('is-new', open && (!st.manageSeen || (st.platinumUnlocked && !st.platinumSeen)));
    if (!open && st.currentView === 'manage') this.setView('game');
  }

  private setView(id: ViewId): void {
    if (id === 'manage') {
      if (!this.state.manageUnlocked) return;
      const st = this.state;
      if (!st.manageSeen || (st.platinumUnlocked && !st.platinumSeen)) {
        st.manageSeen = true;
        if (st.platinumUnlocked) st.platinumSeen = true;
        st.markChanged();
      }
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
  }

  /** Detach external listeners (used by tests; in beta App lives for session). */
  destroy(): void {
    if (this.cashFly) this.cashFly.detach();
    if (this._comboTimer != null) clearInterval(this._comboTimer);
    if (this._dailyTimer != null) clearInterval(this._dailyTimer);
    if (this._buffTimer != null) clearInterval(this._buffTimer);
    // Walk the shell so every component's __cleanup runs.
    this.hud?.destroy();
    teardownTree(this.viewHost);
    clearNode(this.root);
  }
}
