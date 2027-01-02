import { addTips, TIPS, forceHotCall } from '../../game/floorManager';
import { payPerMinute } from '../../game/offers';
import { startRush, rushActive } from '../../game/rushHour';
import { showOwnMilestone, showPoolMilestone } from '../MilestoneParty';
import { showShuffleMatch } from '../ShuffleMatch';
import { sampleWeekly, showWeeklyRecap } from '../WeeklyRecap';
import { cachedBoard, fetchBoard, myPublicId } from '../../game/onlineLeaderboard';
import { devToolsOn, isDevCode, leaveHands, setDevTools } from '../../game/devTools';
import { handIndex } from '../../game/handCollection';
import { finishPushMission, openPush } from '../../game/dailyPush';
import { leaveOneWanted } from '../../game/wanted';
import { popupOn, setPopupOn, type PopupKind } from '../../game/popups';
import { sampleMatch } from '../../game/shuffleMatch';
import { ROYAL_CELEBRATE_EVENT } from '../RoyalFlushCelebration';
import { TWO_ROUND_CASH_OUTS } from '../../game/angelPrestige';
import { finishLap } from '../../game/laps';
import { forgetCashOutTour } from '../CollectionFinish';
import { CASH_DEMO_EVENT, type CashDemo } from '../CashBox';
import type { WinSize } from '../winMeter';
import { startPitBossTour } from '../StaffTours';
import { hireStaff, spawnVisitor, VISITOR_SHOW_EVENT, STAFF_ORDER, STAFF_ROLES } from '../../game/visitors';
import { GameState } from '../../game/state';
import { SaveSystem } from '../../game/saveSystem';
import { h, replaceChildren } from '../../utils/dom';
import { boxTag } from '../tagBox';
import { ask, askText, showText, tell } from '../Ask';
import { formatMoney, formatFull } from '../../utils/format';
import { sanitizeName } from '../../game/profile';
import { previewCue, sampleSfx } from '../../game/gameAudio';
import { MYSTERY_NAME, sfxMystery } from '../../game/mysteries';
import { SFX_GROUPS, SFX_IDS, isSfxEnabled, isSfxTicked, onSfxChange, setAllSfx, setSfxEnabled, setSfxTicked, sfxInGroup, sfxName, type SfxId } from '../../game/sfxSettings';
import { CUES, CUE_IDS } from '../../game/cues';
import { TRACKS, isMusicOn, isTrackOn, onMusicChange, playingTrack, setMusicOn, setTrackOn } from '../../game/music';
import { UI_SCALE_OPTIONS, getUiScalePref, setUiScalePref, uiZoom, maxZoom, onUiZoomChange } from '../uiScale';
import { ACHIEVEMENTS } from '../../game/achievements';
import { RANDOM_VISITORS, VISITOR_NAMES } from '../../game/visitors';
import { Storefront, storeSection, type SectionSign } from '../storefront';
import { sectionPages } from '../sectionPages';
import { handArt } from '../art/cardArt';
import { officeArt } from '../art/officeArt';
import { VolumeSliders } from '../VolumeSliders';
import { Tutorial } from '../Tutorial';
import { INTRO_IDS } from '../../game/intros';
import { finishGuideForTest } from '../../game/guide';
import { Purchases } from '../../game/purchase';

interface Deps {
  state: GameState;
  saveSystem: SaveSystem;
}

/** Back Room: how many hands LEAVE … HANDS TO FIND leaves. */
const HANDS_LEFT = 52;

/**
 * StatsPanel: the lifetime numbers, then the player's sound, settings and save,
 * in the signs-and-lines frame the Shop has (ui/storefront.ts). Phones cut a
 * section that is too tall into pages (ui/sectionPages.ts).
 *
 * Built once. Numbers and save status update in place on every change,
 * so the display-name box keeps focus while you type and buttons are
 * never swapped out under the cursor.
 */
export function StatsPanel({ state, saveSystem }: Deps): HTMLElement {
  // ── The books ──────────────────────────────────────────────────────
  type Line = { label: string; get: () => string; full?: () => string };
  /** For good, so not the bonus casino's (state.home). */
  const real = (): GameState => state.home ?? state;
  const s = (): typeof state.stats => state.stats;
  const groups: { title: string; lines: Line[] }[] = [
    { title: 'MONEY & PLAY', lines: [
      { label: 'Unique shuffles', get: () => formatFull(real().shuffleArchive.uniqueCount) },
      { label: 'Run shuffles', get: () => formatFull(state.runShuffles) },
      { label: 'Lifetime $ earned', get: () => formatMoney(real().stats.lifetimeMoney), full: () => formatFull(real().stats.lifetimeMoney) },
      { label: 'This-run $ earned', get: () => formatMoney(s().runMoney), full: () => formatFull(s().runMoney) },
      { label: 'Decks bought', get: () => formatFull(s().totalLinesBought) },
    ] },
    { title: 'HANDS FOUND', lines: [
      { label: 'Pairs', get: () => formatFull(s().totalPairs) },
      { label: 'Two pairs', get: () => formatFull(s().twoPairsFound) },
      { label: 'Three of a kinds', get: () => formatFull(s().threeOfAKindsFound) },
      { label: 'Straights', get: () => formatFull(s().straightsFound) },
      { label: 'Full houses', get: () => formatFull(s().fullHousesFound) },
      { label: 'Four of a kinds', get: () => formatFull(s().fourOfAKindsFound) },
      { label: 'Straight flushes', get: () => formatFull(s().straightFlushesFound) },
      { label: 'Royal flushes', get: () => formatFull(s().royalFlushesFound) },
    ] },
    { title: 'FLUSHES FOUND BY SUIT', lines: [
      { label: 'Spades ♠', get: () => formatFull(s().flushesBySuit.Spades) },
      { label: 'Hearts ♥', get: () => formatFull(s().flushesBySuit.Hearts) },
      { label: 'Diamonds ♦', get: () => formatFull(s().flushesBySuit.Diamonds) },
      { label: 'Clubs ♣', get: () => formatFull(s().flushesBySuit.Clubs) },
    ] },
  ];
  const cells: { line: Line; el: HTMLElement }[] = [];
  const books = groups.map((g) => h('div', { class: 'fx-ledger__page fx-tagbox' },
    boxTag(g.title, 'h4'),
    ...g.lines.map((line) => {
      const el = h('b', {}, '');
      cells.push({ line, el });
      return h('div', { class: 'fx-ledger__line' }, h('span', {}, line.label), h('i', { aria: { hidden: 'true' } }), el);
    }),
  ));

  // ── Paperwork ──────────────────────────────────────────────────────
  const paper = (title: string, ...children: (Node | null)[]): HTMLElement =>
    h('section', { class: 'fx-paper fx-tagbox' }, boxTag(title, 'h4'), ...children);

  const nameInput = h('input', {
    type: 'text',
    value: state.profile.displayName,
    maxLength: 20,
    class: 'fx-paper__input',
    aria: { label: 'Display name' },
    onChange: (e) => {
      const v = sanitizeName((e.target as HTMLInputElement).value);
      state.profile.displayName = v;
      (e.target as HTMLInputElement).value = v;
      saveSystem.save({ backup: false });
      state.markChanged();
    },
  }) as HTMLInputElement;
  const profile = paper('PLAYER PROFILE',
    h('p', {}, 'Shown on the leaderboards. Your save string carries this profile between devices.'),
    h('label', { class: 'fx-paper__field' }, h('span', {}, 'DISPLAY NAME'), nameInput),
    h('p', { class: 'fx-paper__fine' }, `Player id ${state.profile.clientId.slice(0, 8)}…`),
  );

  // ── Sound: both volumes, the effects, the music, then a box of switches per group ──
  const sliders = VolumeSliders();
  const volume = paper('VOLUME', sliders.el);
  const sfx = h('input', {
    type: 'checkbox',
    onChange: (e) => setSfxEnabled((e.target as HTMLInputElement).checked),
  }) as HTMLInputElement;
  const sfxCount = h('p', { class: 'fx-paper__fine' }, '');
  const audio = paper('SOUND EFFECTS',
    h('p', {}, 'Every sound has its own switch in the lists. Ticking one plays it.'),
    h('label', { class: 'fx-paper__toggle' }, sfx, h('span', {}, 'Sound effects')),
    h('div', { class: 'fx-paper__btns' },
      h('button', { class: 'fx-paper__btn', type: 'button', onClick: () => setAllSfx(true) }, 'TICK ALL'),
      h('button', { class: 'fx-paper__btn', type: 'button', onClick: () => setAllSfx(false) }, 'UNTICK ALL')),
    sfxCount,
  );
  const sfxRows = new Map(SFX_IDS.map((id) => {
    const box = h('input', {
      type: 'checkbox',
      onChange: (e) => {
        setSfxTicked(id, (e.target as HTMLInputElement).checked);
        void sampleSfx(id);
      },
    }) as HTMLInputElement;
    return [id, { box, el: h('label', { class: 'fx-paper__toggle' }, box, h('span', {}, sfxName(id))) }] as const;
  }));
  const sfxLists = SFX_GROUPS.map((g) => ({
    ids: sfxInGroup(g.id),
    title: g.title,
    el: h('div', { class: 'fx-paper__sfx', role: 'group', aria: { label: g.title } }),
  }));
  const sfxBoxes = sfxLists.map((l) => paper(l.title, l.el));
  for (const b of sfxBoxes) b.classList.add('fx-paper--wide');
  /** The sounds listed: not the ones still a secret. */
  let known: SfxId[] = [];
  const syncSfx = (): void => {
    sfx.checked = isSfxEnabled();
    for (const [id, { box }] of sfxRows) box.checked = isSfxTicked(id);
    for (const { el } of sfxLists) el.classList.toggle('is-off', !isSfxEnabled());
    const text = isSfxEnabled() ? `${known.filter(isSfxTicked).length} of ${known.length} sounds on.` : 'All sound effects are off.';
    if (sfxCount.textContent !== text) sfxCount.textContent = text;
  };
  let sfxKey = '';
  /** Cut the open section into pages again. */
  let relay = (): void => {};
  /** List every sound whose moment the player knows about. The rest stay a
   *  "???" with how to unlock them, one line per hint. */
  const listSfx = (): void => {
    const hints = new Map<SfxId, string | null>(SFX_IDS.map((id) => [id, sfxMystery(state, id)]));
    const key = JSON.stringify([...hints.values()]);
    if (key === sfxKey) return;
    sfxKey = key;
    known = SFX_IDS.filter((id) => hints.get(id) === null);
    for (const { ids, el } of sfxLists) {
      const secrets = new Set(ids.map((id) => hints.get(id)).filter((t) => t != null));
      replaceChildren(el,
        ...ids.filter((id) => known.includes(id)).map((id) => sfxRows.get(id)!.el),
        ...[...secrets].map((t) => h('p', { class: 'fx-paper__secret' }, h('b', {}, MYSTERY_NAME), ' ', t)));
    }
    syncSfx();
    relay();
  };
  listSfx();

  const musicSwitch = h('input', {
    type: 'checkbox',
    onChange: (e) => setMusicOn((e.target as HTMLInputElement).checked),
  }) as HTMLInputElement;
  const trackRows = TRACKS.map((t) => {
    const box = h('input', {
      type: 'checkbox',
      onChange: (e) => setTrackOn(t.id, (e.target as HTMLInputElement).checked),
    }) as HTMLInputElement;
    const note = h('i', { class: 'fx-paper__playing', aria: { label: 'playing now' } }, '♪');
    return { t, box, note, el: h('label', { class: 'fx-paper__toggle' }, box, h('span', {}, t.name), note) };
  });
  const trackList = h('div', { class: 'fx-paper__tracks', role: 'group', aria: { label: 'Tracks' } }, ...trackRows.map((r) => r.el));
  const music = paper('MUSIC',
    h('p', {}, 'Tick one track to loop it, or a few to have them take turns.'),
    h('label', { class: 'fx-paper__toggle' }, musicSwitch, h('span', {}, 'Music')),
    trackList,
  );
  const syncMusic = (): void => {
    musicSwitch.checked = isMusicOn();
    trackList.classList.toggle('is-off', !isMusicOn());
    const playing = playingTrack();
    for (const { t, box, note } of trackRows) {
      box.checked = isTrackOn(t.id);
      note.hidden = playing !== t.id;
    }
  };
  syncMusic();

  const popupToggle = (kind: PopupKind, label: string): HTMLElement =>
    h('label', { class: 'fx-paper__toggle' },
      h('input', {
        type: 'checkbox',
        checked: popupOn(kind),
        onChange: (e) => setPopupOn(kind, (e.target as HTMLInputElement).checked),
      }),
      h('span', {}, label));
  const popups = paper('POP-UPS',
    h('p', { class: 'fx-paper__aside' }, 'The weekly recap is always on the Leaderboard too.'),
    popupToggle('news', 'Bubbles for achievements, rare hands and more'),
    popupToggle('weekly', 'Weekly recap, every Monday'),
    popupToggle('pool', 'Shared shuffle milestones'),
    popupToggle('match', 'Matched shuffles with other players'),
  );

  const scaleNote = h('p', { class: 'fx-paper__fine' }, '');
  const scaleBtns = UI_SCALE_OPTIONS.map((o) => ({
    o,
    el: h('button', {
      class: 'fx-paper__btn fx-paper__seg', type: 'button',
      onClick: () => { setUiScalePref(o.value); syncScale(); },
    }, o.label) as HTMLButtonElement,
  }));
  const syncScale = (): void => {
    const pref = getUiScalePref();
    const max = maxZoom();
    for (const { o, el } of scaleBtns) {
      el.classList.toggle('is-on', o.value === pref);
      el.disabled = o.value !== 'auto' && o.value > max;
    }
    const pct = `${Math.round(uiZoom() * 100)}%`;
    scaleNote.textContent = pref === 'auto'
      ? `Auto is using ${pct} on this screen.`
      : `Showing at ${pct}. Bigger sizes unlock on bigger windows.`;
  };
  syncScale();
  const display = paper('DISPLAY',
    h('p', {}, 'UI size. Auto makes everything bigger on large screens; pick a size to fix it for this device.'),
    h('div', { class: 'fx-paper__btns' }, ...scaleBtns.map((b) => b.el)),
    scaleNote,
  );

  const lastSaved = h('p', {}, '');
  const saveErr = h('p', { class: 'fx-paper__error', hidden: true }, '');
  const btn = (label: string, onClick: () => void, danger = false): HTMLElement =>
    h('button', { class: 'fx-paper__btn' + (danger ? ' is-danger' : ''), type: 'button', onClick }, label);
  const save = paper('SAVE DATA',
    lastSaved,
    saveErr,
    h('p', {}, 'EXPORT copies your save as a string; IMPORT it on another device to bring everything across.'),
    h('div', { class: 'fx-paper__btns' },
      btn('SAVE NOW', () => {
        if (saveSystem.save()) void tell('SAVED', 'Your game is saved in this browser.', '✓');
        else void tell('SAVE FAILED', `The browser said: ${state.lastSaveError ?? 'unknown error'}. EXPORT still gives you a copy of your save.`);
        sync();
      }),
      btn('EXPORT', async () => {
        const code = saveSystem.exportSave();
        try {
          await navigator.clipboard.writeText(code);
          void tell('SAVE COPIED', 'Your save code is on the clipboard. Paste it somewhere safe, or into IMPORT on another device.', '✓');
        } catch {
          void showText('YOUR SAVE CODE', 'Copy all of this code and keep it somewhere safe.', code);
        }
      }),
      btn('IMPORT', async () => {
        const code = await askText({ title: 'IMPORT A SAVE', text: 'Paste a save code. It replaces the game you have here.', yes: 'IMPORT' });
        if (!code) return;
        if (saveSystem.importSave(code)) location.reload();
        else void tell('THAT DIDN\'T WORK', 'This isn\'t a save code from this version of the game.');
      }),
      btn('RESET', async () => {
        if (await ask({
          title: 'DELETE YOUR SAVE?', icon: '!', yes: 'DELETE IT', no: 'KEEP PLAYING', danger: true,
          body: ['Everything goes: cash, tables, platinum, talents and achievements. This cannot be undone.'],
        })) {
          saveSystem.suspend();
          saveSystem.clear();
          Tutorial.clearSeen();
          location.reload();
        }
      }, true),
    ),
  );

  /**
   * Dev / test shortcuts: skip the grind to verify mid/late game UX. Only on
   * the page once the code has been entered (see game/devTools.ts).
   */
  const dev = paper('DEV / TEST',
    h('p', {}, 'Testing controls. These cheat the run.'),
    h('div', { class: 'fx-paper__btns' },
        h('button', {
          class: 'fx-paper__btn is-danger', type: 'button',
          onClick: () => {
            setDevTools(false);
            syncDev();
            store.show('save');
          },
        }, 'HIDE THESE BUTTONS'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // 10,000,000 trillion = 10^19 = 10 Quintillion. Beyond IEEE-754
            // integer precision (≈9 quadrillion / 9 Qa) so individual cash
            // deductions in the noise will round-off, but for a test cheat
            // that's fine — we just want effectively unlimited bankroll.
            state.cash = Math.max(state.cash, 1e19);
            state.events.emit('toast', {
              message: 'TEST · cash set to $10Qi  (10,000,000 trillion)',
              variant: 'info',
            });
            state.markChanged();
            saveSystem.save();
          },
        }, '+$10Qi CASH'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            state.angel.angelsBanked += 100;
            state.angel.angelsLifetime += 100;
            state.events.emit('toast', { message: 'TEST · 100 platinum for the Talent Ledger', variant: 'info' });
            state.markChanged();
            saveSystem.save();
          },
        }, '+100 PLATINUM'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // Fill the selected table to 52 decks so the Upgrade Table
            // flow can be tested without the Shuffle Master grind.
            const t = state.activeTable;
            while (t.lines.length < 52) state.addLine();
            state.events.emit('toast', {
              message: `TEST · Table ${t.id} filled to 52 decks`,
              variant: 'info',
            });
            state.markChanged();
            saveSystem.save();
          },
        }, 'FILL TABLE TO 52'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            for (const t of state.tables) addTips(t, payPerMinute(state) * (TIPS.fillMs / 60_000), TIPS.fillMs, state);
            state.events.emit('toast', { message: 'TEST · every tip jar filled', variant: 'info' });
            state.markChanged();
          },
        }, 'FILL TIP JARS'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            if (!state.staff.floor) { state.staff.floor = true; state.markChanged(); }
            if (!forceHotCall(state)) {
              state.events.emit('toast', { message: 'TEST · needs 2+ tables (and no call already running)', variant: 'warn' });
            }
          },
        }, 'CALL HOT TABLE'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            if (rushActive(state)) {
              state.events.emit('toast', { message: 'TEST · Rush Hour is already on', variant: 'warn' });
              return;
            }
            startRush(state);
            document.dispatchEvent(new CustomEvent(VISITOR_SHOW_EVENT));
          },
        }, 'START RUSH HOUR'),
        ...RANDOM_VISITORS.map((kind) => h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            if (!spawnVisitor(state, kind)) {
              state.events.emit('toast', { message: 'TEST · someone is already on the floor', variant: 'warn' });
            }
            document.dispatchEvent(new CustomEvent(VISITOR_SHOW_EVENT));
          },
        }, `SPAWN ${VISITOR_NAMES[kind].toUpperCase()}`)),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // Walk in an applicant for the next unhired manager, skipping
            // the 4 / 12 table requirement.
            const role = STAFF_ORDER.find((r) => !state.staff[r]);
            if (!role) {
              state.events.emit('toast', { message: 'TEST · both managers already hired', variant: 'info' });
              return;
            }
            if (!spawnVisitor(state, STAFF_ROLES[role].applicant)) {
              state.events.emit('toast', { message: 'TEST · someone is already on the floor', variant: 'warn' });
            }
            document.dispatchEvent(new CustomEvent(VISITOR_SHOW_EVENT));
          },
        }, 'SPAWN JOB APPLICANT'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // Pit Boss: hire him, skip his break, finish the live challenge.
            if (!state.staff.pit) { state.staff.pit = true; state.events.emit('toast', { message: 'TEST · Pit Boss hired', variant: 'info' }); }
            else if (state.pit.active) { state.pit.active.progress = state.pit.active.target; state.events.emit('toast', { message: 'TEST · job goal reached (lands on the next shuffle)', variant: 'info' }); }
            else { state.pit.cooldownUntil = 0; state.events.emit('toast', { message: 'TEST · Pit Boss ready with a job', variant: 'info' }); }
            state.markChanged();
          },
        }, 'PIT BOSS: HIRE / READY / WIN'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            state.pit.boxes += 3;
            state.events.emit('toast', { message: 'TEST · 3 reward boxes added (open them in Manage or from the Pit Boss)', variant: 'info' });
            state.markChanged();
          },
        }, 'GIVE 3 REWARD BOXES'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => document.dispatchEvent(new CustomEvent(ROYAL_CELEBRATE_EVENT, {
            detail: { suit: (['Spades', 'Hearts', 'Diamonds', 'Clubs'] as const)[Math.floor(Math.random() * 4)] },
          })),
        }, 'PREVIEW ROYAL FLUSH PARTY'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // As if the last missing hand was just found. The first round ends
            // with the cash-out tour, later ones with a hand to master.
            if (state.collectionLaps === 0) forgetCashOutTour();
            finishLap(state);
            state.markChanged();
          },
        }, 'FINISH THIS ROUND (EVERY HAND)'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          // Pays the platinum and shows the message, a second later.
          onClick: () => finishGuideForTest(state, new Purchases(state)),
        }, 'FINISH EVERY NEXT STEP'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            state.angel.cashOuts = Math.max(TWO_ROUND_CASH_OUTS, state.angel.cashOuts ?? 0);
            state.challengesOpen = true;
            state.runStartedAt = Date.now();
            state.events.emit('toast', { message: 'TEST · House Rules open, and this run counts as just begun', variant: 'info' });
            state.markChanged();
          },
        }, 'OPEN HOUSE RULES'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // Locking hides the tab again, so its introductions replay when it opens.
            state.challengesOpen = !state.challengesOpen;
            if (!state.challengesOpen) {
              state.trials.active = null;
              state.wanted = null;
              state.introsSeen = (state.introsSeen ?? []).filter((id) => !['challenges', 'daily_wanted', 'one_table', 'bounties', 'house_rules'].includes(id));
            }
            state.events.emit('toast', { message: `TEST · Challenges ${state.challengesOpen ? 'open' : 'locked'}`, variant: 'info' });
            state.markChanged();
            saveSystem.save();
          },
        }, 'LOCK / OPEN CHALLENGES'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // In a run: win it. Locked: open them. Open: lock them, so the introduction plays again.
            if (state.bonusRun) { state.bonusRun.done = 'won'; state.markChanged(); return; }
            state.bonus.open = !state.bonus.open;
            if (!state.bonus.open) state.introsSeen = (state.introsSeen ?? []).filter((id) => id !== 'bonus_runs');
            state.markChanged();
            saveSystem.save();
          },
        }, 'LOCK / OPEN / WIN BONUS RUNS'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          // Locked: opens it. Open: does the next mission, and the third one pays.
          onClick: () => {
            state.challengesOpen = true;
            if (!state.push.open) openPush(state); else finishPushMission(state);
            state.markChanged();
            saveSystem.save();
          },
        }, 'OPEN PUSH / FINISH A MISSION'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          // As if it were tomorrow: new missions, and the game greets them.
          onClick: () => {
            state.push.day = '';
            state.ensureDailyFresh();
            state.markChanged();
            saveSystem.save();
            location.reload();
          },
        }, 'NEW PUSH DAY (RELOADS)'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          // His whole tour, from the moment he's hired (he joins if he hasn't yet).
          onClick: () => {
            if (state.bonusRun) return;
            hireStaff(state, 'pit');
            state.introsSeen = (state.introsSeen ?? []).filter((id) => id !== 'jackpot');
            startPitBossTour(state, true);
          },
        }, 'MEET PIT BOSS + JACKPOT'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => { state.introsSeen = [...INTRO_IDS]; state.challengesOpen = true; state.markChanged(); },
        }, 'UNLOCK EVERY HELP (? BUTTON)'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            state.introsSeen = [];
            state.fmLessons = { hot: false, popularity: false, visitors: false };
            state.markChanged();
          },
        }, 'SHOW INTRODUCTIONS AGAIN'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => showOwnMilestone(50_000),
        }, 'PREVIEW 50K UNIQUE PARTY'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // The real board's top three, or made-up names if it can't be read.
            const mine = state.shuffleArchive.uniqueCount;
            const show = (): void => {
              const real = cachedBoard()?.players;
              if (real) { showPoolMilestone(1_000_000, 1_000_000, mine, real, myPublicId(state.profile.clientId)); return; }
              const { snap, myId } = sampleWeekly(state.profile.displayName);
              showPoolMilestone(1_000_000, 1_000_000, mine,
                snap.last.players.map((p) => ({ ...p, lifetime: 0, shuffles: p.unique })), myId);
            };
            void fetchBoard().then(show, show);
          },
        }, 'PREVIEW 1 MILLION POP-UP'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => showShuffleMatch(sampleMatch()),
        }, 'PREVIEW MATCHED SHUFFLE'),
        // Real money, a slice of what's in the box, shown at the chosen size.
        ...([['SMALL', 1, 0.004], ['GOOD', 2, 0.03], ['BIG', 3, 0.2]] as [string, WinSize, number][]).map(([name, size, share]) =>
          h('button', {
            class: 'fx-paper__btn', type: 'button',
            onClick: () => document.dispatchEvent(new CustomEvent<CashDemo>(CASH_DEMO_EVENT, {
              detail: { size, amount: Math.max(size * size * 25, Math.round(state.cash * share)) },
            })),
          }, `PAY A ${name} WIN`)),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // Only the news: nothing is earned.
            state.events.emit('achievement', { id: 'shuffle_master', tier: 1 });
            const royal = (['10', 'J', 'Q', 'K', 'A'] as const).map((rank) => ({ suit: 'Spades' as const, rank }));
            state.events.emit('handDiscovered', { type: 'Royal Flush', index: handIndex(royal) });
            const mission = state.daily.objectives[0];
            if (mission) state.events.emit('dailyComplete', { id: mission.id, reward: 5000 });
          },
        }, 'PREVIEW NEWS BUBBLES'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            leaveHands(state, HANDS_LEFT);
            state.events.emit('toast', { message: `TEST · ${HANDS_LEFT} hands left to find`, variant: 'info' });
            saveSystem.save();
          },
        }, `LEAVE ${HANDS_LEFT} HANDS TO FIND`),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => { state.challengesOpen = true; leaveOneWanted(state); saveSystem.save(); },
        }, 'LEAVE 1 WANTED HAND'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            const { snap, myId } = sampleWeekly(state.profile.displayName);
            showWeeklyRecap(snap, myId);
          },
        }, 'PREVIEW WEEKLY RECAP'),
        h('button', {
          class: 'fx-paper__btn', type: 'button',
          onClick: () => {
            // Max out the Shuffle Master ladder so all 10 tiers are claimed
            // and `maxLines` (a derived getter on GameState) returns 50.
            const def = ACHIEVEMENTS['shuffle_master']!;
            const maxTier = def.tiers.length;
            const finalThreshold = def.tiers[maxTier - 1]!;
            state.achievementTiers['shuffle_master'] = maxTier;
            // Stamp totalShuffles past the final-tier threshold too, so the
            // Achievements panel's bar reads "100% / mastered" instead of
            // showing a mismatched progress count. (The achievement engine
            // recomputes tier from inputs on next checkAll — without this
            // bump it would re-display tier 1 even though we just claimed 10.)
            if (state.stats.totalShuffles < finalThreshold) {
              state.stats.totalShuffles = finalThreshold;
            }
            state.events.emit('toast', {
              message: `TEST · Shuffle Master maxed — all ${maxTier} tiers claimed, max lines = 50`,
              variant: 'info',
            });
            state.markChanged();
            saveSystem.save();
          },
        }, 'MAX SHUFFLE MASTER'),
    ),
  );

  /** Every moment's sound on a button (they play even with sound effects off). */
  const soundCheck = paper('SOUND CHECK',
    h('p', {}, 'Hear each sound without waiting for its moment.'),
    h('div', { class: 'fx-paper__btns' },
      ...CUE_IDS.map((id) => btn(CUES[id].name.toUpperCase(), () => previewCue(id)))),
  );

  // ── Code box: opens the Back Room ──────────────────────────────────
  const codeNote = h('p', { class: 'fx-paper__fine', role: 'status' }, '');
  const codeInput = h('input', {
    type: 'text', maxLength: 20, class: 'fx-paper__input',
    autocomplete: 'off', autocapitalize: 'none', spellcheck: false, enterKeyHint: 'go',
    aria: { label: 'Code' },
    onInput: () => { codeNote.textContent = ''; },
  });
  const codeForm = h('form', { class: 'fx-paper__code' },
    codeInput, h('button', { class: 'fx-paper__btn', type: 'submit' }, 'ENTER'));
  codeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!codeInput.value.trim()) return;
    if (!isDevCode(codeInput.value)) {
      codeNote.textContent = "That code doesn't open anything.";
      return;
    }
    codeInput.value = '';
    codeInput.blur(); // puts the phone keyboard away
    setDevTools(true);
    syncDev();
    store.show('dev');
  });
  const code = paper('ENTER CODE', codeForm, codeNote);

  // ── The signs, and what's behind each ──────────────────────────────
  const SECTIONS: (SectionSign & { title: string; boxes: HTMLElement[] })[] = [
    { slug: 'me', name: 'YOU', title: 'You', boxes: [profile, books[0]!], art: () => [officeArt('card')] },
    { slug: 'found', name: 'HANDS', title: 'Hands found', boxes: [books[1]!, books[2]!], art: () => [handArt('Full House')] },
    { slug: 'sound', name: 'SOUND', title: 'Sound', boxes: [volume, audio, music], art: () => [officeArt('speaker')] },
    { slug: 'effects', name: 'EFFECTS', label: 'A switch for every sound', title: 'Sound effects', boxes: sfxBoxes, art: () => [officeArt('list')] },
    { slug: 'settings', name: 'SETTINGS', title: 'Settings', boxes: [popups, display], art: () => [officeArt('sliders')] },
    { slug: 'save', name: 'SAVE', title: 'Save data', boxes: [save, code], art: () => [officeArt('disk')] },
    { slug: 'dev', name: 'TESTS', title: 'Back Room', boxes: [soundCheck, dev], art: () => [officeArt('wrench')] },
  ];
  const store = Storefront({
    id: 'stats', cls: 'fx-pane view--stats', title: 'THE LEDGER', label: 'Numbers and settings',
    onOpen: () => syncSections(),
  });
  const { root, counter } = store;
  const rooms = new Map(SECTIONS.map((x) => [x.slug, storeSection({
    slug: x.slug, title: x.title, open: false, body: h('div', { class: 'fx-shelf__free' }, ...x.boxes),
  })]));
  const pages = sectionPages(root, counter, { items: '.fx-shelf__free > *' });
  /** Show the open section. The Back Room is only there once its code is in. */
  function syncSections(): void {
    const on = SECTIONS.filter((x) => x.slug !== 'dev' || devToolsOn());
    store.setSigns(on.map(({ slug, name, label, title, art }) => ({ slug, name, label: label ?? title, art })));
    for (const [slug, el] of rooms) {
      el.hidden = slug !== store.open();
      if (!on.some((x) => x.slug === slug)) el.remove();
      else if (!el.isConnected && !counter.contains(el)) counter.append(el);
    }
    requestAnimationFrame(pages.lay);
  }
  const syncDev = syncSections;
  relay = () => requestAnimationFrame(pages.lay);
  syncSections();

  function sync(): void {
    for (const { line, el } of cells) {
      const v = line.get();
      if (el.textContent !== v) el.textContent = v;
      const t = line.full?.() ?? '';
      if (el.title !== t) el.title = t;
    }
    const ls = `Last saved: ${state.lastSaveAt ? new Date(state.lastSaveAt).toLocaleString() : 'never'}.`;
    if (lastSaved.textContent !== ls) lastSaved.textContent = ls;
    const err = state.lastSaveError;
    saveErr.hidden = !err;
    const et = err ? `⚠ The last save FAILED: ${err}. Your progress is safe in memory but is NOT being written to disk. Use EXPORT to back it up before reloading.` : '';
    if (saveErr.textContent !== et) saveErr.textContent = et;
    listSfx();
    if (document.activeElement !== nameInput && nameInput.value !== state.profile.displayName) nameInput.value = state.profile.displayName;
  }

  sync();
  const off = state.events.on('change', sync);
  const offScale = onUiZoomChange(syncScale);
  const offMusic = onMusicChange(syncMusic);
  const offSfx = onSfxChange(syncSfx);
  (root as { __cleanup?: () => void }).__cleanup = () => { off(); offScale(); offMusic(); offSfx(); sliders.off(); pages.off(); store.off(); };
  return root;
}
