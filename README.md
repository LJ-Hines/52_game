# 52Game

> A cozy, retro incremental card-shuffling poker game.
> Beta rebuild of the original `shuffle-game/`, re-architected for showcase and deployment.

![build size](https://img.shields.io/badge/JS-15KB%20gzip-informational)
![build size](https://img.shields.io/badge/CSS-5KB%20gzip-informational)
![tech](https://img.shields.io/badge/Vite-5-646cff)
![tech](https://img.shields.io/badge/TypeScript-5-3178c6)

## What is this?

You shuffle a 52-card deck — over and over. Poker hands detected in sliding 5-card windows pay out cash. Cash buys more decks (lines), upgrades, auto-shuffle, and eventually angel prestige resets.

Inspired by Adventure Capitalist, Cookie Clicker, and a love of card-shuffle math (52! ≈ 8 × 10⁶⁷ unique orderings).

## Run locally

```bash
cd 52Game
npm install
npm run dev
```

Opens on `http://localhost:5173`.

## Production build

```bash
npm run build       # tsc --noEmit && vite build
npm run preview     # serves dist/ on http://localhost:4173
```

Output is a single static `dist/` folder. Deploy it anywhere (Netlify / Vercel / Cloudflare Pages / S3 / GitHub Pages).

## One-click deploy

- **Netlify** — drop `52Game/` into Netlify Drop, or point it at the repo (it will pick up `netlify.toml`).
- **Vercel** — import the repo; Vercel picks up `vercel.json`.
- **GitHub Pages** — `npm run build`, push the `dist/` contents to your `gh-pages` branch (or use `actions/deploy-pages`).

No backend required.

## Controls

| Action | |
|---|---|
| SHUFFLE | Click the big gold button (all lines shuffle at once) |
| AUTO · ON/OFF | Toggle auto-shuffle once unlocked |
| Tabs | `Game / Shop / Achievements / Stats / Manage` |
| Save | Auto every 30s, on tab hide/unload, or via Manage → SAVE NOW |
| Export / Import | Base64 string in Manage tab |

## Features in this beta

- ✅ Fisher-Yates shuffle, poker hand detection (2,598,960 possible hands)
- ✅ 9 hand types scored; Multi-Hand upgrade scores 1..6 non-overlapping hands per line
- ✅ Shop: Lines, Multi-Hand, Turbo Cut, Auto-Shuffle, Speed, Flush/Straight ×2, Royal Flush Charm
- ✅ Achievements (11 defs, multi-tier) with auto-claim + toast
- ✅ Prestige: finding every hand lets you cash out a run for platinum chips (1, then +2 and +3 for finding them all again) and spend them on the Talent Ledger
- ✅ Time away (game closed or in a background tab for over 10 seconds): only unique shuffles and cash move, plus automatic buying at its last talent level. Every auto-shuffle counts however long you're away; the cash is capped at $1M per return, raised ×10 a level (to $1T) by the Night Safe in the Shop. Missions, the Hands book, Hand Upgrades, bounties, challenges, tips and the jackpot wait. So do achievements, until Be Back Soon ($100M made while away) is earned (`src/game/awayHold.ts`) (`catchUpOffline` in `src/game/shuffle.ts`)
- ✅ LocalStorage save with backup, import/export codes
- ✅ PWA (installable, offline shell)
- ✅ Retro VT323 + Press Start 2P typography, midnight-atelier palette
- ✅ Responsive card sizing for smaller viewports (desktop-first, but gracefully shrinks)

## Casino floor (tables + types)

- Until Auto-Shuffle is bought, the Game tab is the classic card table.
- Buying Auto-Shuffle pulls the camera back to a 3/4 top-down pixel **casino floor** (`src/ui/CasinoFloor.ts`, drawn on a canvas). Drag or click the floor to scroll, wheel or +/−/FIT to zoom, click a table to open its card view, **◀ FLOOR** to go back. SHUFFLE stays in the header.
- **New Table** (shop, or click the "TABLE FOR SALE" spot) opens another table. Every table shuffles every time; New Deck buys into the selected table.
- At **52 decks** a table can be **upgraded**, once the Talent Ledger's Table Upgrades talent is learned, so from the second run on. It goes back to 1 deck, gains a level (+×0.5 on everything) and becomes a **table type**: one of nine poker hands or four suits that pays extra there (Flush Table, Spades Table …). Types stack with each other and multiply with the ×2 payouts. Values, felts and names are in `src/game/casinos.ts`; what counts as a hand or suit is the shared rule in `src/game/boosts.ts`. `npx tsx scripts/sim-types.ts` shows what each type is worth.
- The floor holds **6 tables** at first. The More Tables talent raises that to 8, 10 (where the Casino Manager applies) and 12, one level per cash-out at the most (`state.tableCap`). Saves from before it keep what they had.
- Tables and their types reset on a cash-out. Old saves migrate: in-progress lines become Table 1 and each Casino becomes a type on it. Saves from before the talent get it free if they had already cashed out, upgraded or filled a table.
- Prices are first-pass placeholders in `src/game/tables.ts`.

## Music

- Three original loops (Lo-fi 52, Jazzy Casino, Chiptown) in `src/assets/music/`, composed and rendered by `scripts/make-music.py` (needs Python, numpy, scipy and ffmpeg). No samples, so there is nothing to license.
- Player: `src/game/music.ts`. Switch, tracks and volume are in Stats > Music, saved per device. One ticked track loops; several take turns. It pauses while the game is hidden.
- To add a track, drop in the file and add a line to `TRACKS` with its exact loop length (the script prints it).

## Rush Hour and Challenges

- **Rush Hour** (`src/game/rushHour.ts`): while the game is open and on screen, a POPULARITY meter under the 52 CLUB sign fills (5 minutes). It only grows for 20 seconds after the last shuffle (by hand or Auto-Shuffle; presses don't stack), then holds until the next one. When it's full a crowd walks in, gathers round every table, and every table pays ×1.5 for 30 seconds. It unlocks with the Floor Manager (2 tables), and locks again after a cash-out until he's rehired; until then the meter and its Shop upgrades show as locked. Three Shop upgrades (Crowd Pleaser, Late License, Word of Mouth) raise the bonus, lengthen the rush and speed up the meter. They reset on cash-out like the rest of the shop. The meter never fills offline.
- The **Challenges tab** is locked until the 8th table is bought (`CHALLENGE_TABLES` in `src/game/tables.ts`), then open for good. The first run holds 6 tables, so that is the second run at the earliest. Everything below that lives in the tab waits for it: Challenges, One-Table Challenges, House Rules and Run Bounties. Pit Boss Jobs, his own quick goals on the floor, don't.
- The **Daily tab** (`src/ui/panels/DailyPanel.ts`) opens with the first Floor Manager and stays: Today's Push for 52! (from 12 tables), the Daily Hands and Weekly Missions, and the WANTED board (once Challenges are open).
- The **Control Room tab** (`src/ui/panels/AutomationPanel.ts`) opens with Auto-Shuffle and stays: its switch, Auto Speed and the Night Safe (also in the Shop), a switch per automation talent, and which tables auto-buy may spend on.
- **Challenges** (`src/game/trials.ts`, the Challenges tab): optional 3-minute runs under a handicap (Club Night, Small Ball, Hands Only, Skeleton Crew). Hit the goal to beat a tier and keep its reward for good, across cash-outs. Per tier: club hands +20%, every hand +10%, Auto-Shuffle 10% faster, Rush Hour +10 s. Goals are fixed amounts, so they start out of reach and get easier as the casino grows. `npm run sim:challenges` shows what each one would earn at points of a first run.
- **One-Table Challenges** (same file, their own shelf): one per poker hand (Pairs Night, Double Date, Three's Company, Straight Laced, Flushed Out, Packed House, Quad Squad, Perfect Order). Only that hand pays, only at the table you sit at, and you get 200 shuffles. The goal is a number of hands, not cash, so income and fast clicking don't help. Every matching upgrade makes each hand count for 2 more (×3 on a Flush Table, ×5 with Flush picked twice). Tier I takes about 45 plain decks or 15 on the matching table, tier II needs the matching table, tier III needs the type twice. Per tier that hand pays +10% for good (Four of a Kind +20%, Straight Flush and Royals +50%). `npm run sim:challenges -- hands` prints the chance of beating each tier.
- **House Rules** (`src/game/houseRules.ts`, their own shelf): from the third cash-out, a whole run under one limit: no managers, 13 decks a table, one hand a deck, no pairs, only spades, or one table. Picked for the next run, or started straight away in a run's first 15 minutes. One full Hands book finishes it (a normal run needs two by then) and cashing out beats the rule: 2 extra platinum and a reward for good. It can be dropped but not lost, and each is beaten once. `RULE=spades_only npx tsx scripts/sim-campaign.ts 1 4` plays one to its cash-out.
- **Run Bounties** (`src/game/bounties.ts`, under the Challenges): open with the tab, with nothing to start. Royal Flushes found, money made, a table's level and Pit Boss wins each have two tiers worth 1 platinum, counted afresh every run and banked at the cash-out.
- **Moving Day** (`src/game/keptTable.ts`, a late talent): one table, picked at the cash-out desk, opens the next run as Table 1 with its decks, level, types, ×2, Multi-Hand, charms and pay table. The cash-out must pay 3 platinum or more.

## Finishing a run: every hand found

- Each run fills its own Hands book. Finding every hand from a pair up finishes a **round** (`finishLap` in `src/game/laps.ts`): the run can be cashed out from then on (`state.runRounds`), and the book starts again from empty.
- Platinum: every round pays 1, as many as a run can fit (`platinumForRounds` in `src/game/angelPrestige.ts`, the one place to change it). The first run ever pays 1 at the most, and after 3 cash-outs (`TWO_ROUND_CASH_OUTS`) a run needs two rounds before it can be cashed out. `state.runBonusChips` holds what the run's bounties add.
- The first time ever, the party leads into the cash-out walkthrough (`src/ui/CashOutTour.ts`) and the Talent Ledger opens for good. `src/ui/CollectionFinish.ts` runs what follows a round.
- From the second round of a lifetime on (`collectionLaps`), each one also gives a hand to **master** (+10% on every table for good, up to 5 times a hand, `src/ui/MasteryModal.ts`) and one free pay table point on every table.
- A cash-out empties the book. Unfinished finds are kept in `handsBanked` so missions never count backwards. Hand trophies count hits, not finds.
- Saves from before (Dec 2026): a run with its Casino Manager hired can still be cashed out, for at least the chips its run time had earned.
- Testing: FINISH THIS ROUND in the Back Room.

## Pay tables (the Casino Manager)

- The first Casino Manager (10 tables) opens **pay tables** for good: cut a hand by 10% on one table to get a point, and spend it on +10% for another hand there. Rules: `src/game/payTables.ts`, window: `src/ui/PayTableModal.ts`. A pay table holds at most 20 points a hand.
- The walkthrough is `src/ui/PayTableTour.ts`. Two of its steps let the player press the real buttons (`tryIt` in `Tutorial.ts`).
- Settings are kept by table number through a cash-out. The old Pay Table Contracts talent did that; it's gone, and its 2 chips are paid back on load.

## Talent Ledger (platinum skill tree)

- Data: `ANGEL_UPGRADES` in `src/game/angelPrestige.ts`. Each talent has a place on the page (`at`) and what opens it (`after`: any one of the talents listed, at that level). Only More Tables is open from the start, at 1 platinum a level. Its second level (10 tables) opens Table Upgrades and House Edge (+10% cash, 5 levels), and House Edge opens the rest. Every other talent starts at 3. `cashOuts` makes a level wait for a number of cash-outs.
- Screen: `src/ui/TalentLedger.ts` + `src/styles/talents.css`, on the Manage tab's TALENT LEDGER page. Walkthrough: `src/ui/CashOutTour.ts`.
- RESET TALENTS (`Purchases.resetTalents`) unlearns everything for `TALENT_RESET_FEE` (1) and pays back `angel.talentsPaid`, what the talents really cost. The fee can come out of the refund. Tables past the smaller floor limit stay open for that run. Not during a bonus run.
- Levels are saved by talent id, and a cash-out never resets them. Levels owned from before the tree still work, and stay upgradable even if the talents above them were skipped.
- `npx tsx scripts/sim-campaign.ts` plays run after run until every talent is bought.

## Deferred for post-beta

These were in the original `shuffle-game/` but removed from the beta scope to ship cleanly:

- Multiplayer leaderboard / global unique-shuffles counter
- User accounts (login / signup)
- Challenge system (`speed_run`, `suit_filter`, `the_gauntlet`, etc.)
- Hand history database (IndexedDB)

Design hooks still exist where possible so these can slot back in without major refactors.

## Project structure

```
52Game/
├── index.html              Entry HTML (Vite picks up /src/main.ts)
├── vite.config.ts          Build config
├── tsconfig.json           Strict TS
├── package.json            Only devDeps (vite, typescript)
├── netlify.toml            Netlify deploy config
├── vercel.json             Vercel deploy config
├── public/
│   ├── manifest.webmanifest  PWA manifest
│   ├── favicon.svg, icon-*.png, apple-touch-icon.png   Drawn by scripts/make-icons.py
│   └── sw.js                 Service worker (offline shell)
└── src/
    ├── main.ts             Bootstraps: state, engine, save, app
    ├── gate.ts             First: one tab at a time, phones upright
    ├── styles/             Design tokens + scoped stylesheets
    │   ├── tokens.css        All design tokens (colors, fonts, sizing)
    │   ├── reset.css
    │   ├── layout.css        App shell, header, tabs, footer, sidebar
    │   ├── cards.css         Card rendering, line rows, shuffle btn
    │   └── panels.css        Shop, achievements, manage, modals, toasts
    ├── core/               Pure domain (no DOM)
    │   ├── Card.ts
    │   ├── Deck.ts           Fisher-Yates + biased shuffles (RF Charm, 4-lead)
    │   ├── HandDetector.ts   One-pass 48-window scan + small-run sweep
    │   └── types.ts
    ├── game/               Game systems
    │   ├── state.ts          GameState (single source of truth)
    │   ├── economy.ts        ECONOMY config, price formulas
    │   ├── shuffle.ts        ShuffleEngine (scoring, auto-tick, offline catch-up)
    │   ├── purchase.ts       Purchases (all shop transactions)
    │   ├── achievements.ts   Achievement defs + progress fn
    │   ├── achievementEngine.ts  Auto-claim + rewards
    │   ├── angelPrestige.ts  Angel math
    │   └── saveSystem.ts     LocalStorage + import/export codes
    ├── ui/                 DOM rendering (no framework)
    │   ├── App.ts            Root component
    │   ├── Header.ts
    │   ├── Tabs.ts
    │   ├── TitleScreen.ts
    │   ├── Ticker.ts
    │   ├── Sidebar.ts
    │   ├── CardView.ts
    │   ├── Toast.ts
    │   └── panels/
    │       ├── GamePanel.ts
    │       ├── ShopPanel.ts
    │       ├── AchievementsPanel.ts
    │       ├── StatsPanel.ts
    │       └── ManagePanel.ts
    ├── utils/
    │   ├── dom.ts            h() helper, replaceChildren, clearNode
    │   ├── events.ts         Typed pub/sub EventBus
    │   └── format.ts         formatMoney, formatShort, formatTime
    └── data/
        └── news.ts           Scrolling ticker copy
```

## Economy tuning

Balance constants live in **one place** — `src/game/economy.ts`. Edit `ECONOMY` to rebalance; prices, growth rates, caps, and the angel curve are all there.

```ts
export const ECONOMY = Object.freeze({
  linePriceBase: 1000,
  linePriceGrowth: 1.88,
  lineMilestoneInterval: 5,
  lineMilestoneMultiplier: 4.5,
  // ...
});
```

Achievement thresholds: `src/game/achievements.ts` (`ACHIEVEMENTS[id].tiers`).

## Debugging

In dev mode, the app exposes `window.__game` with:
- `.state` — current game state
- `.engine` — shuffle engine (`engine.shuffleAll()`)
- `.purchases` — shop transactions
- `.saveSystem` — `.save()`, `.load()`, `.clear()`, `.exportSave()`

## Browser support

- Chrome / Edge (latest)
- Firefox (latest)
- Safari (14+)
- LocalStorage required. Service worker used for offline (optional; degrades gracefully).

## License

No license chosen yet — beta/private. Ask the author before redistributing.
