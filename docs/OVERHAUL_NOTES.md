# 52Game Overhaul Notes

This document summarizes what changed when rebuilding `shuffle-game/` as `52Game/`.

## Why a rebuild

The original `shuffle-game/` grew organically into a hard-to-maintain shape:

| Metric | Original | 52Game | Delta |
|---|---:|---:|---|
| Total LOC (JS/TS + CSS + HTML) | ~19,500 | ~3,600 | **-82%** |
| Largest single file | `renderer.js` 8,386 lines | `GamePanel.ts` ~90 lines | 99% smaller |
| Number of JS/TS files | 21 | 27 (smaller modules) | +6 modules, tiny each |
| Build system | none (script tags) | Vite + TS | ✓ |
| Type safety | none | strict TS | ✓ |
| Bundle size (gzipped) | N/A (20+ script tags, ~110KB uncached) | **15KB JS + 5KB CSS** | 5× smaller |
| Rendering | Canvas (all 8k lines in one file) | DOM + CSS (stylable, a11y) | ✓ |
| Known bugs (`SUGGESTED_UPDATES.md`) | 5 red + 5 medium outstanding | all fixed or N/A | ✓ |

## Key architectural changes

### 1. Rendering: Canvas → DOM

The original drew every pixel with `ctx.fillRect`, `ctx.fillText`, etc. — including buttons, text, progress bars, modals, tabs. Results:
- Accessibility was impossible (no focusable DOM).
- Text was rasterized — blurry on zoom, no i18n.
- Layout was hand-computed with pixel math.
- Hit-testing was rolled by hand for every clickable region.

**Now:** Plain HTML elements styled with CSS. Cards are `<div class="card">` with suit/rank nodes. Layout is flex/grid. Highlights are CSS `box-shadow` on `[data-hand]` selectors. No hit-testing needed — the browser does it.

The retro pixel/VT323 feel is preserved via the same fonts and the same "Midnight Atelier" palette — carried into CSS custom properties in `styles/tokens.css`.

### 2. State model: scattered fields → single `GameState`

Original `game.js` was a 5,438-line class with ~80 fields mixing state, cache, UI flags, DB handles, and input handlers.

**Now:** `GameState` owns everything. It's a plain class with clear sections (stats / shop / angel / achievements). It emits `change` events when mutated; UI subscribes. There's no polling and no global flags.

### 3. Build system

Original had **no build** — 20+ `<script>` tags loaded in order from `index.html`, everything attached to `window`. Production hosting required serving 20 requests uncompressed.

**Now:** Vite + TS. One bundled JS, one bundled CSS. Source maps in prod. Auto reload in dev. Type errors caught before they reach the browser.

### 4. Scope trim

Per the overhaul direction, the following were deferred:
- **Multiplayer/leaderboard** — removed API, IndexedDB shuffle dedup, account system, login UI. Hooks remain (`state.lastSaveAt`, event-driven architecture), so reattachment is possible.
- **Challenges** — the original `challengeSystem.js` had 5 broken restriction paths per `SUGGESTED_UPDATES.md`. Removed entirely rather than carrying broken code forward.
- **Sound** — `soundManager.js` removed; UI has no SFX for beta.

### 5. Bug fixes carried from `SUGGESTED_UPDATES.md`

All of the following items from the suggested-updates doc are resolved (or made moot by rebuild):

| # | Original bug | Status |
|---|---|---|
| 1 | `permanentBonuses` challenge rewards have no effect | N/A (challenge system removed) |
| 2 | Auto-shuffle stripped after speed_run | N/A |
| 3 | `suit_filter` challenge doesn't work | N/A |
| 4 | `the_gauntlet` never fires | N/A |
| 5 | `logoutUser` zeroes global unique count | N/A (no multiplayer in beta) |
| 6 | Background redrawn every frame | FIXED — CSS background, zero per-frame JS draw |
| 7 | Duplicate DB sync intervals | FIXED — no DB, no double intervals |
| 8 | `_handsTabCountDisplay` recalc every frame | FIXED — event-driven render |
| 9 | `detectBigHands` + `detectPokerHands` = triple scan | FIXED — single-pass in `HandDetector.detect` |
| 10 | `classifyPokerHandsForLine` runs every shuffle | N/A (hand-discovery system removed) |
| 11 | Dead code: `getHandTypeContribution` | FIXED — removed |
| 12 | Dead code: `backgroundCache` / `backgroundCacheDirty` | FIXED |
| 13 | `console.log` spam in `checkAchievements` | FIXED — no logs in hot path |
| 14 | `pokerHandsDiscovered` declared twice | N/A |

### 6. Performance wins

- **Rendering:** Only the affected view re-renders on `change`; no per-frame canvas redraw.
- **Hand detection:** One 48-window pass per line (was three: score + big-hand + classify).
- **Auto-shuffle:** Accumulator pattern — no `setInterval`; catches up precisely on variable frame rates.
- **Offline catch-up:** No limit on time or shuffles; only the cash is capped (Night Safe), and Hand Upgrades learn from the first 12h. Runs synchronously but returns in <100ms on modern hardware.
- **Save:** One `JSON.stringify` per 30s + on hide/unload. Backup-before-overwrite.

## What was **not** changed

- **Game feel / numbers** — ECONOMY values, hand base scores, achievement tiers, angel curve: all carried over unchanged from `shuffle-game/` (see `game.js` → `ECONOMY` const, `handDetector.js` → `handValues`).
- **Aesthetic direction** — VT323 / Press Start 2P retro pixel fonts preserved per your direction.
- **Base gameplay loop** — shuffle → score → buy lines → buy upgrades → prestige. Identical.

## Ready for beta showcase

- `npm run build` produces a single static folder.
- No server required.
- One-click Netlify / Vercel via included configs.
- PWA installable (add to home screen works).
- Save/load + export codes let testers move progress between browsers.
