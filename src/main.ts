/**
 * Entry point — wires the game systems together and mounts the UI.
 *
 * Architecture:
 *   GameState       single source of truth (no DOM)
 *   ShuffleEngine   mutates state on shuffle/tick
 *   Purchases       transactional shop operations
 *   AchievementEngine runs after every mutation
 *   SaveSystem      localStorage persistence
 *   App             DOM rendering + tab routing
 */
// Must stay first: wipes old saves once, before anything reads storage.
import './cleanSlate';
// Second: waits until this is the only tab playing, so the save is up to date.
import { playNow } from './gate';
import { onHandOver } from './oneTab';
import './styles/reset.css';
import './styles/tokens.css';
import './styles/layout.css';
import './styles/cards.css';
import './styles/panels.css';
import './styles/features.css';
import './styles/depth.css';
import './styles/8bit.css';
import './styles/tutorial.css';
import './styles/floor.css';
import './styles/floor-theme.css';
import './styles/cash-box.css';
import './styles/celebration.css';
import './styles/pit.css';
import './styles/talents.css';
import './styles/phone-pager.css';
import './styles/tagbox.css';
import './styles/card-art.css';
import './styles/hand-popups.css';
import './styles/deck-view.css';
import './styles/news.css';
import './styles/phone-game.css';
import './styles/table-strip.css';
import './styles/table-head.css';
import './styles/goal-cards.css';
import './styles/bonus.css';
import './styles/push.css';
import './styles/daily-automation.css';
import './styles/steady.css';
import './styles/full-floor.css';
import './styles/title.css';
import './styles/top-box.css';
import './styles/fame.css';
import './styles/shop.css';
import './styles/trophies-hands.css';
import './styles/vault-workshop.css';
import './styles/ledger.css';
import './styles/back-room.css';
import './styles/back-office.css';
import './styles/job-board.css';
import './styles/staff.css';
import './styles/reward-reel.css';
import './styles/ask.css';
import './styles/welcome-back.css';
import './styles/icon-font.css';

import { GameState } from './game/state';
import { ShuffleEngine, type AwayResult } from './game/shuffle';
import { Purchases } from './game/purchase';
import { SaveSystem } from './game/saveSystem';
import { AchievementEngine } from './game/achievementEngine';
import { App } from './ui/App';
import { TitleScreen } from './ui/TitleScreen';
import { WelcomeBackModal } from './ui/WelcomeBackModal';
import { Tutorial } from './ui/Tutorial';
import { startOpeningTour } from './ui/openingTour';
import { helpOpen, whenHelpDone } from './ui/helpFirst';
import { ECONOMY, awayCashCap } from './game/economy';
import { autoIntervalMs } from './game/trials';
import { h, clearNode } from './utils/dom';
import { attachGameAudio, isAutomating, setAutomating, setCatchingUp } from './game/gameAudio';
import { watchTableGlow } from './ui/tableGlow';
import { startMusic } from './game/music';
import { signStaffOn, tickVisitors } from './game/visitors';
import { awayBuyer, tickAutomation } from './game/prestigePerks';
import { tickFloorManager } from './game/floorManager';
import { tickOffers } from './game/offers';
import { tickTalents } from './game/talentFx';
import { tickRush } from './game/rushHour';
import { tickTrials } from './game/trials';
import { tickBounties } from './game/bounties';
import { notePace } from './game/dailyHands';
import { homeParts, homeWaited, resumeBonusRun, tickBonusRun } from './game/bonusSession';
import { installExitFlush } from './game/onlineLeaderboard';
import { initUiScale } from './ui/uiScale';

const mount = document.getElementById('app');
if (!mount) throw new Error('[52!] #app mount point not found');

// 8-bit theme: chunky pixel-art aesthetic. Remove this class (or comment out
// the import above) to revert to the default "Midnight Atelier" look.
document.body.classList.add('theme-8bit');

// Scale the whole UI up on big screens (see ui/uiScale.ts).
initUiScale();

// ============ Systems ============
const state = new GameState();
const engine = new ShuffleEngine(state);
const purchases = new Purchases(state);
const saveSystem = new SaveSystem(state);
const achievements = new AchievementEngine(state);

// Run achievement check on every state change (cheap — O(achievements × inputs)).
state.events.on('change', () => achievements.checkAll());

// ============ Save / load ============
const hadSave = saveSystem.load();
// Online leaderboard: one last post when the tab is hidden or closed.
installExitFlush(state);
// First run: nothing is dealt or scored until the player presses SHUFFLE
// (the table shows "SHUFFLE TO DEAL" until then).

// ============ Offline catch-up ============
// Away = the game is closed, or its tab is in the background, for more than
// 10 seconds. Only unique shuffles, hands found and cash move then (engine.catchUpOffline).
// We credit them eagerly, before the player starts interacting.
// The cash is also already added — the WelcomeBackModal is a celebratory
// reveal, not the actual transfer.
let offlineSummary: AwayResult | null = null;
/** Trips long enough for the Welcome Back pop-up are held to the Night Safe's cap. */
const awayCap = (ms: number, casino = state): number =>
  ms >= ECONOMY.awayMinMs ? awayCashCap(casino.shop.nightSafeTier) : Infinity;
if (hadSave && state.lastSaveAt > 0 && state.shop.autoShuffleEnabled) {
  const delta = Date.now() - state.lastSaveAt;
  if (delta > 10_000) {
    // Mute achievement toasts during the offline simulation — the
    // WelcomeBackModal aggregates earned tiers so the player gets one
    // clean summary instead of a barrage of celebratory toasts firing
    // at once when the catchup completes.
    achievements.silent = true;
    let result;
    try {
      result = engine.catchUpOffline(delta, awayCap(delta), awayBuyer(state, purchases));
    } finally {
      achievements.silent = false;
    }
    if (result.simulated > 0) {
      if (delta >= ECONOMY.awayMinMs) {
        // Stash for after the App mounts so the modal appears on top of
        // a populated game (cleaner than a modal over a blank canvas).
        offlineSummary = result;
      } else {
        // Quick AFK — just toast it.
        queueMicrotask(() => state.events.emit('toast', {
          message: `OFFLINE: +$${Math.round(result.earnings).toLocaleString()} (${result.simulated.toLocaleString()} shuffles)`,
          variant: 'info',
        }));
      }
      // Persist offline gains immediately so the "Saved Xs ago" pill
      // snaps to fresh, and so the simulated cash/unique-shuffle counts
      // can't be lost to an instant-kill close.
      saveSystem.save();
    }
  }
}

// The save holds the real casino, which has just been credited. If a bonus run
// was under way (game/bonusSession.ts), step back into it.
resumeBonusRun(state);

// ============ Title screen → App ============
function startApp(): void {
  new App({ state, engine, purchases, saveSystem }, mount!);
  attachGameAudio(state);
  watchTableGlow(state);
  startMusic();
  // Present the Welcome Back modal once the App is rendered. We only show
  // it after the user clicked PLAY so they aren't bombarded on the title.
  if (offlineSummary) {
    const summary = offlineSummary;
    offlineSummary = null;
    queueMicrotask(() => {
      document.body.appendChild(
        WelcomeBackModal({ state: state.home ?? state, purchases: homeParts()?.purchases ?? purchases, summary }),
      );
    });
  }
  // First-play onboarding: only show the tour when there's no existing save
  // AND the player hasn't already completed/skipped it. The reset path below
  // clears the "seen" flag so the tour re-runs after a wipe.
  // It starts over if the game was closed half way through it.
  if ((!hadSave && !Tutorial.hasSeen()) || Tutorial.cutShort()) {
    // One frame delay so the App's DOM is fully laid out before we measure
    // target bounding rects for the spotlight.
    requestAnimationFrame(() => requestAnimationFrame(() => startOpeningTour(state)));
  }
}

function showTitle(): void {
  clearNode(mount!);
  mount!.appendChild(
    TitleScreen({
      hasSave: hadSave,
      onPlay: startApp,
    }),
  );
}

if (playNow) startApp(); else showTitle();

// ============ Save policy ============
// Three layered safety nets:
//   1) Save IMMEDIATELY on every meaningful event (purchase, achievement
//      tier-up, hand-upgrade tier-up, cashout). This is the most important
//      net — it makes each shop click a durable commit, so even a forced
//      browser kill the instant after a purchase preserves it.
//   2) Autosave every 10s as a backstop for cash/stats accumulated by the
//      auto-shuffle tick loop (the tick itself doesn't fire 'purchase').
//   3) Save on tab hide / page hide / unload, for normal close paths.
const AUTO_SAVE_INTERVAL = 10_000;
/** When the tab went into the background (0 = on screen). */
let hiddenAt = document.hidden ? Date.now() : 0;

function saveNow(): void {
  // In the background nothing moves until the player is back. Saving would only
  // restamp the save, and closing the game there would lose the time away.
  if (hiddenAt) return;
  try { saveSystem.save(); } catch { /* ignore */ }
}

// Another tab is taking over: it reads the save as soon as this is done.
onHandOver(saveNow);
setInterval(saveNow, AUTO_SAVE_INTERVAL);
// (What AUTO-BUY buys can wait the two seconds too: it buys every second.)
state.events.on('purchase',        () => { if (isAutomating()) saveSoon(); else saveNow(); });
// These two come from shuffling, often several at once. Saving writes the whole
// game, so doing it on the spot made SHUFFLE hitch: save once, a moment later.
// (Leaving the page still saves straight away.)
let saveSoonTimer = 0;
function saveSoon(): void {
  if (!saveSoonTimer) saveSoonTimer = window.setTimeout(() => { saveSoonTimer = 0; saveNow(); }, 2000);
}
state.events.on('achievement',     saveSoon);
state.events.on('handUpgradeTier', saveSoon);
state.events.on('cashout',         saveNow);
state.events.on('trial',           saveNow);
state.events.on('wanted',          saveSoon);
state.events.on('bounty',          saveNow);
state.events.on('houseRule',       saveNow);
state.events.on('bonusRun',        saveNow);
state.events.on('push',            saveNow);

// ============ Background tab catch-up ============
// Browsers throttle timers in hidden tabs, so auto-shuffle income stalls
// there. While hidden we stop ticking, and on return we credit the gap the
// same way as offline time, so the same few things move.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    saveNow();
    hiddenAt = Date.now();
    return;
  }
  const since = hiddenAt;
  hiddenAt = 0;
  lastTickMs = performance.now();
  // A bonus run waits for the player; the real casino is what kept dealing.
  const home = homeParts();
  const casino = home ?? { state, engine, purchases, achievements };
  if (!since || !casino.state.shop.autoShuffleUnlocked || !casino.state.shop.autoShuffleEnabled) return;
  const away = Date.now() - since;
  if (away <= 10_000) {
    if (home) homeWaited(away);
    else engine.tickAutoShuffle(away, autoIntervalMs(state));
    return;
  }
  casino.achievements.silent = true;
  setCatchingUp(true);
  let result;
  try {
    result = casino.engine.catchUpOffline(away, awayCap(away, casino.state), awayBuyer(casino.state, casino.purchases));
  } finally {
    casino.achievements.silent = false;
    setCatchingUp(false);
  }
  state.markChanged();
  if (result.simulated > 0 && away >= ECONOMY.awayMinMs && document.querySelector('.fx-app')) {
    const summary = result;
    const show = (): void => { document.body.appendChild(WelcomeBackModal({ state: casino.state, purchases: casino.purchases, summary })); };
    // A run finished meanwhile: say so before its party and walkthrough start.
    if (summary.rounds && !helpOpen()) show(); else whenHelpDone(show);
  }
  saveNow();
});
window.addEventListener('pagehide', saveNow);
window.addEventListener('beforeunload', saveNow);

// ============ Auto-shuffle tick (RAF) ============
let lastTickMs = performance.now();
function tick(now: number): void {
  const delta = Math.min(now - lastTickMs, 1000);
  lastTickMs = now;
  // Hidden tab: the visibilitychange handler credits the whole gap on return.
  if (hiddenAt && state.shop.autoShuffleUnlocked && state.shop.autoShuffleEnabled) {
    requestAnimationFrame(tick);
    return;
  }

  // Speed Run Token forces auto-shuffle at the minimum interval regardless
  // of whether the player has unlocked / enabled auto-shuffle. Once the
  // timer lapses, the regular check resumes — no special teardown needed.
  const speedRunActive = state.consumables.speedRunUntil > Date.now();
  if (speedRunActive) {
    engine.tickAutoShuffle(delta, ECONOMY.autoShuffleMinIntervalMs, { force: true });
  } else if (state.shop.autoShuffleUnlocked && state.shop.autoShuffleEnabled) {
    const interval = autoIntervalMs(state);
    engine.tickAutoShuffle(delta, interval);
  }

  requestAnimationFrame(tick);
}
requestAnimationFrame((n) => { lastTickMs = n; requestAnimationFrame(tick); });

// ============ Casino visitors ============
// Staff who know the place join the moment there are tables enough.
state.events.on('purchase', ({ kind }) => { if (kind === 'table') signStaffOn(state); });
// Walks visitors in/out and (when VISITOR_TUNING.randomEnabled) rolls
// random arrivals. Never spawns into a hidden tab.
setInterval(() => {
  tickVisitors(state, Date.now(), { canSpawn: !document.hidden });
  if (!document.hidden) tickFloorManager(state);
  // Rush Hour: the popularity meter only fills while the game is on
  // screen, for 20 s after the last shuffle.
  tickRush(state, Date.now(), !document.hidden);
  if (!document.hidden && !state.bonusRun) tickTalents(state);
  // Challenges: end one whose 3 minutes are up.
  tickTrials(state);
  if (!state.bonusRun) tickBounties(state);
  if (!document.hidden) tickBonusRun(state, 1000);
  // Missions are sized for how fast the casino deals.
  if (!document.hidden && !state.bonusRun) notePace(state, 1000);
  // Automation Desk (platinum): tip runs, deck buyer, Pit Boss runs.
  // While hidden it waits: catchUpOffline does the buying that works then.
  if (document.hidden) return;
  setAutomating(true);
  try { tickAutomation(state, purchases); } finally { setAutomating(false); }
}, 1000);

// Visitors' deals that run on a clock: to the nearest quarter second.
setInterval(() => tickOffers(state), 250);

// Swallow unused helper reference in non-title path (TS strict would complain otherwise)
void h;

// Register service worker in production builds only.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const register = (): void => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('[52!] SW registration failed:', err);
    });
  };
  // The page may have finished loading while gate.ts waited.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

// Expose a debug handle in dev for inspection from console.
if (import.meta.env.DEV) {
  (window as unknown as { __game?: unknown }).__game = { state, engine, purchases, saveSystem };
}
