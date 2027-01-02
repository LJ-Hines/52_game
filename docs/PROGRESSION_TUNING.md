# Progression tuning — v3 curve

Goal: pace the *first 30 minutes* of a fresh save so the player has time to
read every panel, build muscle memory for the manual combo, and feel each
unlock as a meaningful milestone instead of a confetti dump.

| Wall-clock | Player milestone | Notes |
|------------|------------------|-------|
| ~2 min  | **First New Deck** ($2.2K)              | Player has clicked enough to understand the loop; first cash sink lands. |
| ~5 min  | Lines 2–3 bought                        | Compounding income kicks in. |
| ~10 min | Working toward Line 5                   | Pair Master / Flush Master ticking up. |
| ~12 min | **Line Collector T1 (5 lines)**         | Auto-grants +1 hand/line *and* unlocks the Multi-Hand shop slot + Turbo Cut. |
| ~15 min | All 3 Turbo Cuts bought                 | $10 / $250 / $2.5K. T3 is now a real save. |
| ~19 min | **Multi-Hand 1 affordable**             | First $18K cash sink the player has *waited* for. |
| ~25 min | Multi-Hand 2–3                          | Income now scaling on multiple axes. |
| ~30 min | **Auto-Shuffle unlocked + bought ($120K)** | Idle-game phase begins. |
| ~45 min | Cash Flush ×2 / Straight ×2 ($140K each) | Achievement-gated by Flush Master / Straight Shooter. |
| ~75 min | Speed 1 ($450K) → late game             | Hand Upgrades engine fully online. |

These numbers come from a Node simulator (`scripts/sim-economy.mjs`) that
mirrors `HandDetector` and `ECONOMY`, simulating a realistic learning click
cadence (0.35 cps at t=0 ramping to 0.7 cps × 1.4 combo at 3+ min).

---

## What changed in `ECONOMY`

| Field | Old | New | Why |
|---|---:|---:|---|
| `linePriceBase` | 1,000 | **2,200** | Moves Line 1 from ~40s to ~2 min. |
| `linePriceGrowth` | 1.88 | **1.90** | Slightly steeper per-line ramp. |
| `lineMilestoneMultiplier` | 4.5 | **3.2** | Softer wall at line 6 (was 90×, now 60×). |
| `handsPerLineUpgradeBasePrice` | 5,500 | **18,000** | Multi-Hand is now a real ~20-min gate. |
| `handsPerLineUpgradeGrowth` | 1.72 | **1.95** | Late MH tiers cost more (260K vs 48K). |
| `autoShuffleUnlockPrice` | 95,000 | **120,000** | Auto lands at ~30 min, not ~15. |
| `autoShuffleSpeedUpgradeBasePrice` | 280,000 | **450,000** | Late game eased forward. |
| `autoShuffleSpeedUpgradeGrowth` | 1.58 | **1.62** | Same. |
| `turboCutPrices` | [10, 100, 250] | **[10, 250, 2500]** | T3 was free — now feels like a gate. |
| `flushStraightUpgradePrice` | 320,000 | **140,000** | Cheaper, but achievement-gated instead. |

---

## Achievement gates added

Shop items now check both *cash* and *achievement progress* before they're
buyable. The lock badge in the shop tells the player exactly which
achievement opens the item.

| Shop item | Gate | Where it lives |
|---|---|---|
| **Multi-Hand** (cash) | Line Collector T1 (5 lines) | `Purchases.canBuyMultiHand` |
| **Flush ×2** (cash) | Any one Flush Master complete (100 flushes of any suit) | `Purchases.canBuyFlush` |
| **Straight ×2** (cash) | Straight Shooter T1 (50 straights) | `Purchases.canBuyStraight` |
| **Pair ×2** (chip booster) | Pair Master T1 (8 pairs) | `Purchases.canBuyHandBooster` |
| **Two Pair ×2** | Pair Master T2 (50 pairs) | same |
| **3-of-a-Kind ×2** | Pair Master T3 (150 pairs) | same |
| **Straight ×2** (chip) | Straight Shooter T1 | same |
| **Flush ×2** (chip) | Any Flush Master complete | same |
| **Full House ×2** | **NEW** Full House Hunter T1 (10 FH) | same |
| **4-of-a-Kind ×2** | **NEW** Quad Hunter T1 (3 4K) | same |
| **Straight Flush ×2** | **NEW** Razor Edge T1 (1 SF) | same |

The gate logic lives in a single file (`src/game/shopUnlocks.ts`) so the
purchase layer and the shop UI both read from one source of truth.

---

## New achievements

Three rare-hand counters added in `achievements.ts` so the chip-shop
booster ladder has matching gates:

- **`full_house_hunter`** ("Full House Hunter") — tiers [10, 50, 200, 800]
  Stat source: `state.stats.fullHousesFound`
- **`four_kind_hunter`** ("Quad Hunter") — tiers [3, 15, 75, 300]
  Stat source: `state.stats.fourOfAKindsFound`
- **`straight_flush_hunter`** ("Razor Edge") — tiers [1, 8, 40]
  Stat source: `state.stats.straightFlushesFound`

All three stats were already being tracked by the engine — we just hadn't
hooked them into the achievement system yet. T1 of each unlocks the
corresponding chip booster; higher tiers are reserved for future
percentage-mult rewards (see the pattern in `straight_shooter`).

---

## Why we tuned costs, not payouts

The original instinct is to "make money slower" by halving `HAND_VALUES`.
We deliberately avoided that because:

1. **Hand Upgrades** read `HAND_VALUES` directly to compute their per-hit
   payouts. Halving the base would invalidate every existing tuning
   decision in `handUpgrades.ts`.
2. **Angel Prestige** is a sqrt curve over `lifetimeMoney`. Halving income
   would halve the sqrt and slow the meta-progression on repeat runs.
3. The user explicitly wants the *learning curve at the start* paced
   differently — that's a cost problem, not an income problem. Lines are
   the lever new players reach for; that's what we should price.

---

## Verifying the curve

```
cd 52Game
npm run sim                     # 72h, all three bot policies
npm run sim -- 24 upgrade       # 24h, one policy
npm run sim -- 72 all deckPriceStep=8 upgradeBase=1e10 flush_10=0.75
```

`scripts/sim-economy.ts` drives the **real** engine (`GameState`,
`ShuffleEngine`, `Purchases`, `AchievementEngine`) with a greedy bot — no
copied constants to drift out of sync. Each step runs a few real shuffle
ticks and scales them up to the step's length (the same estimate the game
uses for offline time). `key=value` arguments override `TABLE_TUNING` or a
charm's value for that run only. A 72h run takes about a minute.

The old `scripts/sim-economy.mjs` (a hand-copied shadow of the engine) is
retired; it now just points here.

---

## Casino floor & tables — v4 (sim-tuned)

Bot: 0.7 clicks/s until Auto-Shuffle, then idle; buys the cheapest thing it
wants; no prestige. Three runs per setting; typical numbers:

| Game time | What happens |
|---|---|
| ~2.5 min | First New Deck |
| ~7 min | Line Collector T1 (free Multi-Hand tier) |
| ~16 min | **Auto-Shuffle** — the casino floor opens |
| ~43 min | **Table 2** ($250K) |
| ~1.6 h | Table 3 ($3M) |
| ~2.3 h | Table 4 ($36M) |
| ~4 h | Table 5 ($432M) |
| ~8 h | Table 6 ($5.2B) |
| ~20 h | Table 7 ($62B) |
| ~28 h | Shuffle Master T10 → tables can hold 52 decks |
| ~29 h | **First table upgrade** ($5B) |
| 29–72 h | ~10 upgrades (about one every 4–5 h) |
| ~45 h | Table 8 ($750B); tables 9–12 are multi-day goals |

Income at 24h is ~$50–100M/s with tables, against ~$0.7M/s for a bot that
never buys a table; upgrading tables is worth ~3–8× income by 72h.

### What changed

| Knob (`TABLE_TUNING` in `src/game/tables.ts`) | Was | Now | Why |
|---|---:|---:|---|
| Deck pricing | one ladder over **all** decks on the floor | **a ladder per table**, ×`deckPriceStep` (6) per earlier table | With one shared ladder, table 3+ only added capacity no one could afford to fill (the sim bought 6 tables but held 63 decks). Now each new table brings a run of decks that are cheap next to topping up the old ones. |
| `deckPricePerCharm` | — | 4 | An upgraded table's refill costs ×4 per charm, so upgrades space out instead of chaining. |
| `newTableBase` / `newTableGrowth` | $250K / ×20 | $250K / ×12 | ×20 made tables 8–12 unreachable ever (table 12 = $2.6e18). |
| `upgradeBase` / `upgradeGrowth` | $10M / ×2 | $5B / ×6 | $10M was pocket change by the time a table can hold 52 decks. |
| `levelBonus` | — | +0.5 per level | **New.** Every upgrade lifts *everything* that table earns (LV2 ×1.5, LV3 ×2 …). |
| Charms | Flush +10% / Straight +10% / 3K +25% | Flush +50% / Straight +50% / 3K +100% | Late-game income is 85–97% Four of a Kind / Straight Flush / Full House (Hand Upgrades), so a +10% Flush charm was worth well under 1%. The charm is now the flavour on top of the level bonus. |

### Bug found by the sim

The **Royal Flush** Hand Upgrade row starts with a target of 1 and grows
×1.4 — but `round(1 × 1.4) = 1`, so its target never grew and *every*
Royal Flush was a tier-up that doubled the row (×1.6e29 after 97 RFs in
one run). Targets now always grow by at least 1, and saves with a stuck
row are rebuilt from their hit count on load (`ensureRow`).

### Still worth a look (both fixed in v5 below)

- ~~Auto-Shuffle lands at ~16 min, not the ~30 min the v3 table above
  targets.~~ Fixed in v5.
- ~~Rare-hand upgrade rows grow faster than linear, so late-game income
  climbs steeply and is very swingy between runs.~~ Fixed in v5.

---

## v5 — Auto-Shuffle at 30 min, tamer late game (Dec 2026)

### What changed

| Knob | Was | Now | Why |
|---|---:|---:|---|
| `ECONOMY.autoShuffleUnlockPrice` | $120K | **$1M** | Lands at a median of 30.0 min (40 runs, middle half 29.3–30.5 min), was 17.5 min. Pre-Auto income flattens around $2K/s once Multi-Hand 5 is bought (~22 min), so the price has to cover ~8 min of that plateau. |
| Royal Flush row `targetGrowth` | 1.40 | **1.57** | Growth exponent 1.21 → 0.90 (see below). |
| Straight Flush row `targetGrowth` | 1.40 | **1.80** | Exponent 1.58 → 0.90. |
| Four of a Kind row `targetGrowth` | 1.45 | **1.68** | Exponent 1.18 → 0.85. |
| `TABLE_TUNING.newTableGrowth` | 4.8 | **3.72** | Late income is lower now, so tables 9–12 are cheaper to keep the first run to 12 tables near 43h (Table 12: $1.62T → $127B). |

**The growth exponent.** After N hits a Hand Upgrade row's multiplier is
about N^(ln valueGrowth / ln targetGrowth). Above 1, every hit is worth
more than the one before, so income grows faster than the decks feeding
it and a lucky streak of rare hands snowballs. Every row is now under 1
(Full House 0.83 is the highest after the three above). Only
`targetGrowth` moved: each tier-up is still the same chunky ×1.5 / ×1.7
/ ×1.55, it just takes more hits to reach. Saves keep the multipliers
they've earned; their next targets grow at the new rate.

The first Royal Flush still pays the $1M bounty, so about 1 run in 10
buys Auto-Shuffle early (10–20 min). That's a jackpot, left as is.

### Sim results (eager bot, before → after)

Income is the **average since the previous checkpoint** (new column in
`sim-economy.ts`; the old per-step figure is one scaled sample and a
single Straight Flush in it swung it up to 11× between runs).

| | Before | After |
|---|---|---|
| Auto-Shuffle (median) | 17.5 min | 30.0 min |
| 12 tables, single runs | 34.2–44.1 h (8 runs) | 41.2–42.8 h (4 runs) |
| 12 tables, campaign first run | 44.5 h, 44.9 h | 42.0 h |
| Avg income at 24 h | $155–169M/s | $25.0–25.8M/s |
| Avg income at 48 h | $796–919M/s | $71–73M/s |
| Avg income at 72 h | $2.28–2.75B/s | $156.5–158.4M/s |
| Growth 24→48 h / 48→72 h | ×5.1–5.5 / ×2.9–3.0 | ×2.8–2.9 / ×2.2 |
| Table upgrades by 72 h | 20–21 (first ~10 h) | 9 (first ~15 h) |
| Late income by hand (table 1) | 4K 41–73%, SF up to 47% | Full House ~70%, Flush/4K ~13% each |

Late-game income is now driven by what the player buys (tables, decks,
upgrades) rather than by rare-hand compounding, and three runs land
within ~1% of each other at 72 h. Upgrades come about every 6 h, close
to the v4 intent of "one every 4–5 h"; before this change they chained
to ~20.

## v6 — Table 2 after Auto-Shuffle, ×2s with the Floor Manager (Dec 2026)

| Knob | Was | Now | Why |
|---|---|---|---|
| `TABLE_TUNING.newTableBase` | $250K | **$2M** | Table 2 now costs more than Auto-Shuffle ($1M), so it's the next big goal after it. |
| `TABLE_TUNING.newTableGrowth` | 3.95 | **3.2** | Keeps 12 tables near 43h with the dearer Table 2. |
| Flush / Straight / Full House ×2 | $140K / $140K / $1M, achievement gates | **$50M each on Table 1** (`TABLE_TUNING.doublerBase`, ×2.5 per later table), unlock when the Pit Boss is hired | One price, one choice per table; the Pit Boss's walkthrough explains them. At $1M they were near-free by 6 tables. |
| Pit Boss / Casino Manager | 8 / 12 tables | **6 / 10 tables** | Person's ask. Staff Contracts still takes up to 3 off the Pit Boss. |

Sim (eager, 72h, one run each, doublerBase $1M / $20M / $50M / $100M): first ×2 lands 0 / 12 / 30 / 72 min after the Pit Boss (~3h); Table 6's ×2 at 3.9 / 7.9 / 10.8 / 13.6h; Table 12 at 43.3 / 44.2 / 46.2 / 45.3h. Picked $50M. `sim-economy` hires the Floor Manager and Pit Boss as soon as they apply.

---

## v7 — Hand Upgrades climb together, achievement bonuses paid (Dec 2026)

### One curve for every Hand Upgrade row

Each row used to have its own curve, so after 1M shuffles Full House paid
×305 and One Pair ×1.9, and Full House was 83–90% of late income. Now after
S deck shuffles every row's multiplier is about

    (1 + S / 6000) ^ 0.75        (HAND_CURVE in src/game/handUpgrades.ts)

A row is defined by how many of the 2,598,960 hands it covers and its step
size (`valueGrowth`); the targets follow from those:

    targetGrowth  = valueGrowth ^ (1 / 0.75)
    initialTarget = hits per shuffle × 6000 × (targetGrowth − 1)

The hit rate cancels out when the passed targets are added up, so rows only
differ in step size. The exponent is 0.75 for every row, under the limit of
1 set in v5.

| Row | Step | First tier at | After 100K shuffles | After 1M |
|---|---:|---:|---:|---:|
| One Pair | ×1.05 | 8,180 hits | ×8.6 (tier 44) | ×45 (tier 78) |
| Two Pair | ×1.08 | 1,480 | ×8.0 (27) | ×43 (49) |
| Three of a Kind | ×1.10 | 825 | ×8.1 (22) | ×45 (40) |
| Straight | ×1.20 | 311 | ×7.4 (11) | ×46 (21) |
| Flush (per suit) | ×1.30 | 59 | ×8.2 (8) | ×39 (14) |
| Full House | ×1.35 | 204 | ×8.2 (7) | ×37 (12) |
| Four of a Kind | ×1.45 | 44 | ×6.4 (5) | ×41 (10) |
| Straight Flush | ×1.70 | 4 | ×8.4 (4) | ×41 (7) |
| Royal Flush | ×2.42 | 1 | ×5.9 (2) | ×34 (4) |

Hits are the average number for that many shuffles.

- **Pair Master** stays a flat +$ per pair: the row multiplier no longer
  scales it. Scaled, a pair ($6 + $10) would outpay Two Pair ($12) for good.
- **Royal Court** needs Royal Flush tier 5 (was 10). Both are ~160 Royals.
- **Old saves** are converted once on load (`toSharedCurve`): the row's hits
  are replayed on the new curve and it keeps the higher of its old and new
  multiplier. Rows that were ahead (Full House, Four of a Kind, Straight
  Flush) stay ahead on those saves.

### Achievement bonuses that were never paid

Rich Player (+5% a tier on everything), Unique Finder (+2% on everything),
Straight Shooter, Full House Hunter and Razor Edge (+5% on their hand) and
Quad Hunter (+10%) showed a bonus the engine never applied. The card text and
the payout now both come from `src/game/achievementBonuses.ts`. Pair Master's
card was one tier ahead of what it paid; the text now matches the payout.

### Sim results (eager bot; the curve was fitted with these bonuses paid)

| | Before | After |
|---|---|---|
| Auto-Shuffle (median of 14) | 29.1 min | 32.2 min |
| Table 2 (median of 14) | 79.7 min | 78.2 min |
| Table 6, Pit Boss (median of 14) | 3.2 h | 2.9 h |
| 10 tables, Casino Manager (campaign) | 14.9–15.2 h (3 runs) | 14.8 h (2 runs) |
| 10 tables on the second run (campaign) | 42–50 min (3 runs) | 29 min (2 runs) |
| Table 12 | 44.7–45.2 h (3 runs) | 47.4 h (1 run) |
| Avg income 12–24 h | $36–38M/s | $36M/s |
| Avg income 48–72 h | $270–281M/s | $230M/s |
| Biggest earner at 72 h (table 1) | Full House 83–90% | Three of a Kind 34%, One Pair 24% |

Three of a Kind leads late because the bot now picks its +100% charm.

---

## v8 — Dearer Seed Money, bigger Challenge rewards (Dec 2026)

**Seed Money** costs 1, 2, 4, 7 and 12 platinum a level (was 1 each, 5 in
all). Levels already owned are kept.

`sim-campaign` cashes out at 2 platinum, so every run after the first lasts
the 60 minutes the platinum clock asks for. What changes is how soon it's
back at 10 tables (one campaign each; the bot buys the first talent it can
afford):

| Run | v6 (before the shared curve) | v7, Seed Money 1 each | v8 |
|---|---:|---:|---:|
| 2 | 39 min | 30 min | 31 min |
| 3 | 30 min | 26 min | 27 min |
| 4 | 27 min | 24 min | 24 min |
| 5 | 21 min | 18 min | 17 min |
| 6 | at once | at once | 8 min |
| 9 | at once | at once | 4 min |

A bot that saves for Seed Money before anything else is at 11 min on run 10.
Run 2 can't change: the first cash-out's 5 chips all go on House Edge, so no
Seed Money is owned yet. It's quick because Hand Upgrades and achievements
survive a cash-out.

**Challenges tab rewards** (`TRIAL_REWARD`) doubled, per tier beaten: club
hands +20%, every hand +10%, Auto-Shuffle 10% faster, Rush Hour +10 s. They
are worked out from tiers beaten, so earned ones went up too. With a bot
that is credited with a tier once its income would plausibly beat it (5 tiers
in the first run), the Casino Manager comes at ~10 h, against ~12 h with
the old rewards and ~15 h without playing challenges.

---

## v9 — Hand Upgrades fade at a cash-out (Dec 2026)

A cash-out now leaves every Hand Upgrade row 20% of its tiers (`fadeRows`);
the part tier left over becomes progress. All rows share a curve, so they
stay level with each other. The multiplier drops from about ×200–300 to
about ×3 at the end of a first run.

**Card Memory** (Talent Ledger, tier 4, opens from Combo Amplifier or Pit
Crew) keeps more: 50 / 65 / 80 / 90% for 1 / 2 / 3 / 4 platinum. The quickest
way to it takes 4 chips after House Edge is full, so it's a third cash-out
purchase and first counts at the fourth.

`sim-campaign` at 2 platinum per run. A run lasts until 10 tables, or 60
minutes if that's later (rounded averages of two campaigns; "before" is one
v8 campaign, by time to 10 tables). Both bots take the same talents up to
Pit Crew; then one buys Card Memory and the other Head Start and Table Deeds.

| Run | v8, nothing lost | 20% kept, no Card Memory | 20% kept, with Card Memory |
|---|---:|---:|---:|
| 2 | 31 min | 8.2 h | 8.0 h |
| 3 | 27 min | 5.9 h | 5.9 h |
| 4 | 24 min | 3.8 h | 3.8 h |
| 5 | 17 min | 2.9 h | 2.9 h |
| 6 | 8 min | 81 min | 2.0 h |
| 7 | 7 min | 68 min | 51 min |
| 8 | 5 min | 59 min | 48 min |

How much is kept matters little below 30% and a lot above 50%. With that
share kept from the first cash-out on, and no other change:

| Kept | 10% | 20% | 30% | 50% | 65% | 80% | 90% |
|---|---:|---:|---:|---:|---:|---:|---:|
| Run 2 | 8.6 h | 8.1 h | 7.9 h | 7.0 h | 6.1 h | 4.4 h | 2.3 h |
| Run 3 | 7.4 h | 7.1 h | 7.0 h | 6.3 h | 5.4 h | 4.4 h | 3.1 h |

So the first level jumps straight to 50%.

## v10 — Visitors' prices (Dec 2026)

(The prices and prizes here were replaced by v15, below. Arrival times still hold.)

All numbers are in `src/game/offers.ts`. Measured with the simulator's bot (eager and upgrade policies, 24h) from 4 tables on, when visitors start.

**Cash in hand, in shuffles' worth of pay** (median): about 170 at 4 to 5 tables, 120 to 200 at 6 to 7, 520 to 720 at 8 to 9, 850 at 10+. The top tenth is around 1,000. A player who saves up holds more, so a fee that is a share of cash costs them more. Auto-Shuffle deals every 0.7 to 1 s. Tapping 3 times a second with a full ×2 chain earns 6 shuffles' pay a second.

**The Shuffler** (20% of cash, average length 55 s, that tapping speed):

| First wheel | Average gain | Pays back for cash up to |
| --- | --- | --- |
| +5 / 10 / 25 / 50% (first idea) | 74 shuffles | 370 shuffles |
| **+25 / 50 / 100 / 200%** | 310 shuffles | 1,550 shuffles |
| ×2 / 3 / 5 / 10 | 1,320 shuffles | 6,600 shuffles |

The chosen row is a profit on about 14 of 16 spins at 5 tables and 9 of 16 at 10 tables.

**Fortune Teller** (15%, 2 min): each card lifts all pay by 42 to 76%, measured by turning it on and off every other shuffle at 4, 7 and 9 tables.

**The Investor**: average return ×1.32, a loss 4 times in 10. **Card Shark**: a blind guess is right 1 time in 3; the speeds are not yet tested on people.

**How often they come**: every 5 minutes (was 5 to 7). Valet Parking in the Shop takes off 30 s a level, four levels, down to 3 minutes. It costs $30M, $240M, $1.9B and $15.4B, which is about half of table 5, a bit over table 6, a bit under table 8, and between tables 9 and 10. It unlocks with visitors and resets at a cash-out. Six visitors taking turns means each one comes every 30 minutes, or every 18 with all four levels.

## Lucky Charms by hand and suit (Dec 2026)

Lucky Charms used to add +2% to +10% to everything a table earned. Now each
one is for a single hand or suit, with a bonus sized to how much that hand
brings in (`CHARMS` in `src/game/luckyCharms.ts`). `npm run sim:charms`, on a
save 6 hours into a first run:

| Charm | Common to Legendary | Lifts a plain table | On its own ×2 table |
|---|---|---|---|
| Pair | +5% to +25% | 1.8% to 9.2% | |
| Two Pair | +10% to +50% | 1.8% to 9.2% | |
| Three of a Kind | +15% to +75% | 1.5% to 7.7% | |
| Straight | +20% to +100% | 1.5% to 7.7% | 2.9% to 14.3% |
| Flush | +10% to +50% | 1.5% to 7.6% | 2.6% to 13.1% |
| Full House | +20% to +100% | 1.6% to 8.1% | 3.0% to 15.0% |
| Four of a Kind | +50% to +250% | 1.6% to 7.9% | |
| Straight Flush (and Royals) | +300% to +1500% | 1.5% to 7.7% | |
| Each suit | +6% to +30% | 1.5% to 7.5% | |
| Golden Crown (every hand, about 1 charm in 33) | +2% to +10% | 2% to 10% | |

An average charm is worth 3.6% placed anywhere and 4.4% matched to a table's
×2; the old average was 4.4%. Charms owned before the change stay every-hand
charms with the bonus they had.

---

## v11 — Table upgrades start with the first cash-out (Dec 2026)

Upgrading a full table now needs the first talent, **Table Upgrades** (1 chip),
which sits above House Edge. Before, the first upgrade came ~2 h before the
first cash-out, which then wiped it. A 5-chip first cash-out buys the talent and
4 of House Edge's 5 levels.

On its own the talent did nothing in run 2: no table reached 52 decks before the
next cash-out. Two changes, both invisible in run 1:

| Knob | Old | New |
|---|---:|---:|
| `upgradedDeckPrice` (deck prices once the talent is learned) | ×1 | **×0.25** |
| `upgradeBase` | $5B | **$1B** |

`sim-campaign.ts 2 6`, one campaign each, continuing from the same first run
(hours to 10 tables; the bot always plays, so real runs differ):

| Run | No upgrades, full deck price | New | First upgrade | Upgrades |
|---|---:|---:|---:|---:|
| 2 | 8.8 | 6.8 | 5.1 h | 1 |
| 3 | 7.2 | 5.5 | 4.5 h | 1 |
| 4 | 6.3 | 4.6 | 3.7 h | 1 |
| 5 | 4.3 | 2.5 | 75 min | 8 |
| 6 | 1.9 | 2.4 | 48 min | 9 |

Run 1 is unchanged (14.8–15.3 h over three sims). Half-price decks put the first
upgrade at 6.6 h of a 7.2 h run 2, too late to enjoy; $5B put it at 5.9 h of 6.8 h.

### Table types

13 types instead of 3. Common hands give a small steady bonus, rare ones a big
streaky one, set so each is worth roughly +15–30% to a table (on top of its
level). `sim-types.ts` on a save at the end of run 1, 30,000 decks:

| Type | Pays | 2 hands | 6 hands | 6 hands with its own ×2 |
|---|---:|---:|---:|---:|
| Pairs | ×1.5 | +20% | +29% | |
| Two Pairs | ×2.5 | +33% | +26% | |
| Three of a Kind | ×3.5 | +26% | +21% | |
| Straights | ×3 | +16% | +14% | +25% |
| Flushes | ×2 | +16% | +13% | +23% |
| Full Houses | ×3 | +19% | +15% | +29% |
| Four of a Kind | ×10 | +26% | +22% | |
| Straight Flushes (and Royals) | ×50 | +26% | +20% | |
| Royal Flushes | ×250 | about +15%, noisy | | |
| Any suit | ×2 | +30% | +25% | |

Straights, Flushes and Full Houses are lower alone because they're the ones that
stack with a ×2. A suit's bonus follows the cards: a hand with 2 spades of 5 gets
2/5 of it. The old three types all went up (Flush was +50%, Straight +50%, Three
of a Kind +100%), so nobody's upgraded table pays less.

## v12 — Collection laps (Dec 2026)

Finishing the Hands collection now starts a new lap. The first opens pay tables;
each later one gives a free point on every pay table and +10% on a chosen hand
everywhere (`laps.ts`).

`sim-campaign.ts 2 14`, one campaign each. `LAPS=0` plays without pay tables,
`LAPS=1` with them but no lap rewards. The bot always plays, spends every point
at once and stacks it all on Pairs, so real players gain less.

| | No pay tables | Pay tables only | With lap rewards |
|---|---:|---:|---:|
| First lap ends | 3.6 h | 3.5 h | 3.4 h |
| Run 1, to 10 tables | 14.8 h | 12.7 h | 9.1 h |
| Run 2 | 6.6 h | 5.8 h | 3.9 h |
| Run 3 | 5.6 h | 4.7 h | 2.8 h |
| Run 4 | 4.6 h | 4.5 h | 2.6 h |
| Laps finished by 24 h | 16 | 15 | 15 |

Later laps take 1 to 1.4 h (up to 2 h right after a cash-out) and don't speed up
with the casino: past 104 decks only 13 decks a background table are really
dealt, so finds stop growing. With 12 full tables at top speed a lap is about
40 minutes. Time away finds no hands.

Limits: a hand can be mastered 5 times (+50%) and a table holds 20 points a hand
(+200%).

## v13 — Runs end with every hand found (Dec 2026)

Person's ask: finding every hand opens the cash-out and the Talent Ledger, and
the Casino Manager opens pay tables. The first run holds 6 tables; More Tables
raises it to 8, 10 and 12, one level per cash-out at the most. Platinum comes
from rounds of the collection (1, +2, +3 a run) instead of run time.

`sim-campaign.ts <chips>`, one campaign each, bot always on. It leaves out Rush
Hour, visitors, hot tables, charms, missions and challenges.

| Cash out after | Run 1 | Run 2 | Run 3 | Run 4 | Run 5 | Run 6 | Chips an hour, run 1 / 5 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Round 1 (1 chip) | 3.8 h | 2.9 h | 2.8 h | 2.8 h | 2.7 h | 2.6 h | 0.26 / 0.37 |
| Round 2 (3 chips) | 5.4 h | 4.0 h | 3.7 h | 3.6 h | 3.5 h | 3.5 h | 0.56 / 0.86 |
| Round 3 (6 chips) | 6.8 h | 5.1 h | 4.6 h | 4.3 h | 3.0 h | 2.8 h | 0.88 / 2.0 |

A round after the first takes 65 to 95 minutes, against 2 to 4 hours for the
first in a new run, so staying pays better until the third round. The cap is
what makes cashing out right after that.

The Casino Manager comes at the earliest in run 3. The bot reaches 10 tables 3.5
hours into run 4 when it plays three rounds a run. Cashing out after round 1
every time, it doesn't get there in 12 runs unless it stays on for him.

### Run bounties

One chip a tier, 8 a run at the most, on top of the 6 from rounds. Set against
the same bot with `LOG=1`.

| Bounty | Tier 1 | Tier 2 | When the bot gets there |
|---|---:|---:|---|
| Royal Run | 150 | 400 Royal Flushes | tier 1 late in a run's rounds |
| Big Earner | $50B | $1T | run 2 round 2; run 5 round 3 |
| Star Table | level 2 | level 4 | run 2 round 3; run 6 round 3 |
| Boss's Favourite | 5 | 15 Pit Boss wins | not in the sim |

### Moving Day (one table comes along)

5 chips, opened by Table Deeds, and only when the cash-out pays 3 platinum or
more. Same bot, one run each, starting a fourth run with 9 to 10 chips of early
talents:

| Start | Round 1 | Whole run (3 rounds) |
|---|---:|---:|
| Without it | 2.5 h | 4.7 h |
| With a full level 2 table | 1.8 h | 4.0 h |
| Comps & Draws 4 + Seed Money 2 instead | 1.7 h | 3.8 h |

Deep in the tree it saves next to nothing (3.0 h a run either way), because seed
money fills Table 1 at once and finding hands sets the pace. That is why it sits
off Table Deeds and not below Deck Buyer. The moved table doesn't count for the
Star Table bounty.

## v14 — One platinum a round (Dec 2026)

Replaces v13's 1, +2, +3. Every round pays 1 with no limit, except that the
first run pays 1 at the most, and from the fourth run on a run needs two rounds
before it can be cashed out. More Tables costs 1 for each of its first two
levels; every other talent starts at 3 (187 platinum for the whole ledger, was
107). Tables after the sixth grow ×2 in price, was ×3.2 (`lateTableGrowth`), so
Table 10 costs $3.4B, was $22B.

`PATTERN=1,1,3,3,4 npx tsx scripts/sim-campaign.ts` (now with the bounties a bot
can reach, no Pit Boss wins):

| Run | Rounds | Length | Casino Manager | Platinum |
|---|---:|---:|---:|---:|
| 1 | 1 | 3.7 h | no | 1 |
| 2 | 1 | 3.2 h | no | 1 |
| 3 | 3 | 5.4 h | 4.2 h | 5 |
| 4 | 3 | 4.6 h | 2.5 h | 5 |
| 5 | 4 | 4.7 h | 1.6 h | 8 |
| 6 | 4 | 4.2 h | 60 min | 8 |

Leaving as early as allowed (`PATTERN=1`), he turns up 4.1 h into run 4, and
runs 4 to 6 pay about half as much an hour. With every talent learned, 12
rounds in one run took 42 to 48 minutes each without speeding up, because
dealing speed sets the pace. So long runs can't run away.

## Automatic buying (Dec 2026)

Both are platinum talents, 3 chips each, with an on/off switch under Automation:

- **Deck Buyer** (after Table Deeds): the Floor Manager buys decks, so it starts
  each run once he is hired (2 tables, or 1 with Staff Contracts 2).
- **Floor Expansion** (after Deck Buyer): the Casino Manager buys tables. It can
  only be learned once he has been hired in some run, then works from the start
  of every run. If it waited for him each run it would only ever buy Tables 11
  and 12.

The cheapest way there is 21 chips for Deck Buyer and 24 for both. At the v14
pace (1, 1, 5, 5, 8, 8 chips a run) that is after run 6.

Each table has an AUTO-BUY switch (Quick Shop and the table's header) that stops
decks, Multi-Hand, ×2, Lucky Slots and upgrades being bought for it. With every
table off, the Shop Steward stops buying Auto-Shuffle and speed too, so all cash
goes to the next table. New tables still open if Floor Expansion is on, and start
off. A cash-out turns the switches back on.

Deck Buyer, Floor Expansion, Shop Steward and Renovations have a second level,
3 chips each (12 in all), that keeps them buying while the player is away. They
shop 60 times over the trip with the normal spending rules, and what they buy
earns from then on, but the trip's total takings stay under the Night Safe's cap.
Tip Runs and Pit Boss Runs have one level: tips and challenges wait for the player.

## v15 — Visitors worth a visit (Dec 2026)

Everything a visitor paid was a share of cash in hand, and a player who spends
as they go holds little: a median of about 1 minute of the casino's pay from 4
tables on, 2.5 on average, next to nothing at the end of a run. So most visits
came to a few seconds of income. Now `HOUSE` (offers.ts) sets what's at stake:

- A stake still costs a share of cash, but plays as a share of at least **6
  minutes of the casino's pay**. The house puts up the difference.
- Cash above **30 minutes** of pay isn't counted, so a hoard can't snowball.
- The Shuffler and Fortune Teller cost 10% of cash, never over 1 minute of pay.
- "Pay" is Auto-Shuffle's pace, or real recent income if tapping makes more. One
  shuffle counts for at most ten usual ones, so a Royal Flush can't set stakes.

Average worth of a visit after its price, in minutes of pay, holding 2.5 minutes
of cash. The Shuffler and Fortune Teller rows are measured in the simulator, the
rest worked out from the odds:

| Visitor | Before | Now | What else changed |
|---|---:|---:|---|
| High Roller, coin at 50% | 0 | 2.5 | pays ×2.5, was ×2 |
| High Roller, Ride the Bus at 50% | -1.0 | 2.6 | ×0.5 / 1.5 / 3 / 12 for 1 to 4 right, was ×4 for all four |
| Cash Prize | 0.3 | 2.9 | wheel averages ×2.4, was ×1.5 |
| Card Shark, stopping after round 2 | 0.3 | 2.5 | pays ×2 / 4 / 8, was ×1.5 / 2.5 / 5 (finding her 90%, then 70%) |
| Investor at 50% | 0.4 | 3.7 | averages ×1.65, was ×1.3; loses 15 in 100, was 40 |
| Fortune Teller, Auto only | 0.4 | about 4 | 3 minutes, was 2; see below |
| Shuffler, 2 taps a second | 2.6 | about 7 | +50 to 300% for 30 s to 2 min, was +25 to 200% for 10 s to 2 min |

**Fortune cards** now multiply a hand by however much adds 125% to all pay, given
its share lately (up to ×40). Fixed numbers broke once pay tables put 85% of the
pay on Pairs: a Flush at ×5 then added a quarter, and Twins more than double.

**Pace** (`PATTERN=1,1,3,3,4 VISITORS=1 npx tsx scripts/sim-campaign.ts 1 5`, a
bot that never misses a visitor but doesn't tap): five runs take 20.5 to 20.7 h
in all, against 21.2 h with the old visitors. The time to find every hand sets a
run's length, so extra cash doesn't shorten it much.

## v16 — Slower first trophies (Dec 2026)

Pair Master I came after 6 shuffles and the whole Pair Master ladder after 265,
because every scored hand on every deck adds its pairs. The hand trophies and
Unique Finder now ask for more, in steeper steps that follow the growing count:

| Trophy | Before | Now |
|---|---|---|
| Pair Master | 8 / 50 / 150 / 320 / 650 | 75 / 500 / 2,500 / 15,000 / 100,000 |
| Straight Shooter | 50 / 200 / 750 | 75 / 600 / 5,000 |
| Full House Hunter | 10 / 50 / 200 / 800 | 25 / 200 / 1,500 / 10,000 |
| Quad Hunter | 3 / 15 / 75 / 300 | 5 / 40 / 250 / 2,000 |
| Razor Edge | 1 / 8 / 40 | 1 / 10 / 75 |
| Unique Finder | 100 / 1K / 10K / 100K | 250 / 2,500 / 25K / 250K |

Median shuffles to get there (20 fresh games, every shuffle dealt for real):

| Trophy | Before | Now |
|---|---:|---:|
| Pair Master I | 6 | 63 |
| Pair Master II / III / IV | 44 / 110 / 181 | 214 / 452 / 771 |
| Shuffle Master I (unchanged) | 93 | 95 |
| Unique Finder I | 93 | 162 |
| Full House Hunter I | 111 | 203 |
| Straight Shooter I | 160 | 203 |
| Quad Hunter I | 175 | 223 |

Shuffle Master and Line Collector stay as they were: they open the deck cap and
Multi-Hand. Razor Edge I and Royalty are still a first lucky hit at any time.
In `sim-economy` (eager, 3 runs each) table 2 and table 6 come no later than
before; Multi-Hand comes about 1.5 minutes later. Tiers already earned are kept
(`claimedTiers`), and the card then shows the next tier's new goal.

## v17: missions, tip jars, jackpot and the WANTED board (Dec 2026)

A review found missions finishing in under a second from about 6 tables, a full
tip jar worth about 1 second of income, and an average jackpot worth 1 minute.
Everything below is sized in minutes of the casino's own play instead.

| What | Before | Now |
|---|---|---|
| Daily missions | fixed goals | about 10 / 20 / 30 min of dealing, all three at once; pay 3 / 5 / 8 min of income |
| Weekly missions | fixed goals | about 90 / 150 / 240 min; pay 12 / 20 / 35 min |
| Tip share | 2% of a shuffle | 100% ÷ tables, never under 10% (50% at 2 tables) (v23 changes it) |
| Full tip jar | 5 best shuffles | fills in 10 min + 1 min a table: 3 min of income at 2 tables, about 0.4 at 12 (v23 changes it) |
| Jackpot | 1% (3% Jackpot Baron, $1B) | 5% (10% Jackpot Baron, $5B) |
| WANTED board | none | last 52 hands of a book pay 15 s of income each, the last one 3 min |

- Goals follow `state.dealPace`, decks a minute averaged over about 90 minutes of
  play, and are fixed when a set is dealt. Pairs, two pairs and threes aren't
  asked for: they count when they score, which a cut pay table or a House Rule stops.
- `sim-campaign.ts` (PATTERN=1,1,3,3,4), runs 1 to 7: 3.8 / 2.9 / 4.9 / 4.0 / 4.5 /
  4.0 / 3.9 h, against 3.9 / 3.2 / 5.4 / 4.5 / 4.7 / 4.2 / 3.8 h before.
- In that run a daily set took 18 to 24 minutes in most checks from hour 6 to 31,
  up to about an hour and a half when a cash-out fell in the middle. The jackpot
  meter stood at 2 to 8 minutes of income once it had built up.
- A held SPACE or Enter now shuffles once.

## v18: Hand Upgrades come with the Pit Boss (Dec 2026)

The first runs reached 6 tables and very large shuffles too soon. Hand Upgrades
were the main cause: by the sixth table they had multiplied pay by about 16.
Without them, a player who taps now and then didn't get past 4 or 5 tables in a
first run.

- **Hand Upgrades run while the Pit Boss is on the floor** (`handUpgradesOn`),
  in every run. Until he's hired hands don't count towards them, and tiers kept
  from the last run rest. A House Rule that keeps him out leaves them on from
  the start. A first run already under way when this shipped keeps them until
  its cash-out (`handUpgradesEarly`).
- **Tables 2 to 6** cost $1.25M growing ×2 (was $2M, ×3.2), so a first run still
  reaches him. **Tables 7 on** grow ×3.1 (was ×2; v19 makes it
  ×2.4). Table 6 costs $20M (was $210M).

`PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 4`: taps
quickly until Auto-Shuffle, then now and then. "Before" is 3 to 5 games, "now" 3:

| Run | Table 6 before | Table 6 now | Run length before | Now |
|---|---:|---:|---:|---:|
| 1 | 61 to 84 min | 2.1 to 2.2 h | 2.3 h | 2.9 to 3.0 h |
| 2 | 28 to 63 min | 78 to 96 min | 1.7 to 1.9 h | 2.3 to 2.5 h |
| 3 | 26 to 57 min | 72 to 79 min | 2.5 to 2.7 h | 3.1 to 3.2 h |
| 4 | 36 min | 32 min | 2.5 h | 2.5 h |

Tapping 1.5 times a second without a break, table 6 comes at 44 to 46 min of the
first run, was 41, but shuffles there no longer carry the ×15. Never tapping after
Auto-Shuffle, it comes at 4.5 to 5.0 h of a 5.0 to 5.4 h run.

**As a talent instead** (from the third cash-out on, not counting its price): runs
2 and 3 took 2.7 and 3.9 h, the third stopped at 7 tables, so no Casino Manager,
and the Pit Boss brought nothing for it. Hiring him makes a better moment, and it
comes in the first run.

House Rules in run 4: Self-Service 3.9 h, Table for One 7.7 h (measured without
taps, one game each, just before the last price change).

## v19: Slower hand trophies and Hand Upgrades (Dec 2026)

v16's trophies still came too fast: most hand trophies were finished within the
first hour or two. And 69 Hand Upgrade tiers landed in the Pit Boss's first two
minutes.

| Trophy | Before | Now |
|---|---|---|
| Pair Master | 75 / 500 / 2,500 / 15K / 100K | 1,000 / 25K / 250K / 2.5M / 25M |
| Straight Shooter | 75 / 600 / 5,000 | 1,000 / 10K / 100K |
| Full House Hunter | 25 / 200 / 1,500 / 10K | 200 / 2,500 / 25K / 250K |
| Quad Hunter | 5 / 40 / 250 / 2,000 | 75 / 600 / 6,000 / 60K |
| Razor Edge | 1 / 10 / 75 | 1 / 25 / 250 |
| Flush Masters (and Suit Master) | 100 | 500 |
| Unique Finder | 250 / 2,500 / 25K / 250K | 2,500 / 25K / 250K / 2.5M |

When they come in one simulated game (`TAPS=1.5,0.3`): first tiers at 3 to 19
minutes, second tiers at 11 to 56, third at 44 minutes to 2.7 hours, and the last
tiers of the longest ladders in runs 3 and 4.

- **Hand Upgrades** need 5 times the hits for every tier (`HAND_CURVE.shuffles`
  6,000 to 30,000). In the Pit Boss's first minute 7 tiers land instead of about
  50, 28 after two minutes instead of 69. Saved rows keep their tiers. Royal Court
  asks for tier 4 of the Royal Flush row (was 5), about 245 royals.
- **Pair Master** pays $4 / 8 / 10 / 12 / 15 a pair (was $2 / 4 / 6 / 8 / 10). With
  the bonuses later, a player who never taps reached Table 6 only at 6.1 to 6.6 h;
  with this it's 5.1 to 5.3 h of a 5.5 to 5.7 h run.
- **Tables 7 on** grow ×2.4, so Table 10 costs $664M and run 3 still gets there.

Table 6 in runs 1 to 3: 2.3 h, 78 min and 68 min; run lengths 3.0, 2.4 and 3.3 h.
So the pace of runs stays where v18 put it.

## v20: Hand Upgrades come with the first cash-out (Dec 2026)

A new achievement, **Cashed Out**, is earned by the first cash-out and unlocks Hand
Upgrades for good (`handUpgradesOn`). This replaces v18's rule that they run only
while the Pit Boss is hired. A first run already under way when this shipped, with
tiers in it, keeps them.

- **The curve** is twice as long (`HAND_CURVE.shuffles` 30,000 to 60,000), as they now
  run from the first minute of run 2. There 2 tiers land in the first 5 minutes, 9 by
  20 and 54 in an hour, for ×2.2 on pairs at an hour. Saved rows keep their tiers.
- **Tables 7 on** grow ×2.1 (was ×2.4), so Table 10 costs $389M. At ×2.4 with the
  longer curve the Casino Manager slipped to the last minutes of run 3.
- **Royal Court** asks for tier 3 of the Royal Flush row (was 4).

`PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3`, 3 games:

| Run | Table 6 in v19 | Now | Run length in v19 | Now |
|---|---:|---:|---:|---:|
| 1 | 2.3 h | 1.9 to 2.2 h | 3.0 h | 2.9 to 3.0 h |
| 2 | 78 min | 59 to 65 min | 2.4 h | 2.3 to 2.4 h |
| 3 | 68 min | 43 to 49 min | 3.3 h | 2.9 to 3.1 h |
| 4 | 32 min | 19 to 21 min | 2.5 h | 2.5 to 2.6 h |

Never tapping after Auto-Shuffle: runs of 5.0, 3.7, 4.4 and 3.7 h. Tapping without a
break: 1.6, 1.2, 1.6 and 1.4 h, with table 6 at 42 minutes of run 1. The Casino Manager
comes in run 3 every time. A curve of 120,000 lost him in runs 3 and 4.

## v21: Hands take turns as the top earner (Dec 2026)

The colour of LAST SHUFFLE, the floor's totals and the pops is the hand type that
earned the most. From about 10 minutes into run 1 that was One Pair in nearly every
shuffle, for good. With Multi-Hand bought a deck scores about five pairs but one
straight in six shuffles, and Pair Master's flat dollars were made for one hand a deck:
at tier 2 a pair ($14) paid more than Two Pair ($12), which then stopped scoring at
all, and at tier 3 more than Three of a Kind.

**Every hand trophy now counts every hand found**, paid or not, and each pays a share
of its own hand (`HAND_BONUS` in achievementBonuses.ts). Two Pair (Double Trouble) and
Three of a Kind (Hat Trick) are new.

| Trophy | Goals | Bonus on that hand |
|---|---|---|
| Pair Master | 20K / 150K / 850K / 7.5M / 70M (was 1K / 25K / 250K / 2.5M / 25M scored) | +10 / 20 / 30 / 40 / 45% (was $4 to $15 a pair) |
| Double Trouble | 5K / 25K / 200K / 2M | +20 / 100 / 110 / 120% |
| Hat Trick | 3,500 / 25K / 150K / 1.2M | +70 / 200 / 300 / 320% |
| Straight Shooter | same | +30 / 390 / 450% (was +5% a tier) |
| Flush Masters | 500, new: 5K / 25K a suit | $100 / 240 / 300 a flush |
| Full House Hunter | same | +100 / 290 / 430 / 500% (was +5% a tier) |
| Quad Hunter | same | +100 / 170 / 300 / 400% (was +10% a tier) |
| Razor Edge | same | +10 / 60 / 95% (was +5% a tier) |

Pair Master's tiers come at the same moments as before (4, 12, 45 minutes, 2.1 hours,
7 hours in the sim). One Pair is worth $5 (was $6).

By the end of the first run each of the six hands from One Pair to Full House brings in
about a sixth of the pay, so tiers and Hand Upgrades (which step at different times)
decide who's ahead. `npm run sim:hands` prints each hand's income per deck stage by
stage, and fails if a better hand would ever pay less than a worse one.

`LEAD=10 PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 4`,
how often each hand led:

| When | Before | Now |
|---|---|---|
| Run 1, 20 min | One Pair 100% | Two Pair 53, One Pair 40, Full House 5 |
| Run 1, 1 h | One Pair 100% | Two Pair 30, One Pair 25, Straight 25, Full House 18 |
| Run 1, 2 h | One Pair 100% | Flush 36, Full House 24, One Pair 13, Straight 12, Threes 12 |
| Run 2, 1 h | One Pair 100% | Threes 29, Straight 24, Flush 23, Full House 17, Two Pair 7 |

A ×2, a table type or a pay table still puts one hand in front at that table: that's the
player's own choice.

**What had to follow**

- **Tables 3 to 6** grow ×2.15 (was ×2), as the hands together earn up to a quarter more
  late in run 1 and after. Table 6 costs $27M, Table 10 $519M.
- **Table types** for One Pair to Full House all pay ×2.5 (were ×1.5, 2.5, 3.5, 3, 2, 3),
  each worth about +25% to a table. **Lucky Charms** for them are all +10% a step.
- **Automation Desk** buys Full House, Flush and Straight ×2s in turn, table by table.
- The Pit Boss's Triple Threat counts every three of a kind found, like his others.
- **Old saves**: pairs, two pairs and threes found are worked out from the decks shuffled.
  Tiers already earned stay.

| Run | Table 6 before | Now | Run length before | Now |
|---|---:|---:|---:|---:|
| 1 | 2.2 to 2.3 h | 2.1 to 2.3 h | 3.0 to 3.1 h | 2.9 to 3.0 h |
| 2 | 63 to 68 min | 48 to 55 min | 2.2 to 2.3 h | 2.0 to 2.2 h |
| 3 | 43 to 50 min | 29 to 32 min | 3.0 to 3.1 h | 2.7 h |
| 4 | 18 to 23 min | 22 to 28 min | 2.5 to 2.6 h | 2.5 to 2.6 h |

**Win sizes.** The floor's pops were sized against one average for all tables and at a
fixed 1.6 times, which a table with 20 decks almost never reaches, so they never grew.
They now use the CASH box's rule (`winMeter.ts`), table by table. With no one hand
carrying the pay, shuffles vary less, so a BIG WIN needs 3.3 times the usual swing
(was 4) to stay at about 1 shuffle in 100, 1 in 30 with five decks.

## v22: Buying goes round in a loop (Dec 2026)

Table 1 used to reach 17 decks before Table 2 opened, as decks 12 to 16 cost $48K to
$119K each. Now the prices send the player round: open a table, fill its first decks,
buy its Multi-Hand, add decks to an older table, open the next table.

**Decks are sold in rounds of five** (`tableDeckPrice` in tables.ts). The first two rounds
(decks 2 to 11) keep their old prices. From the third round on, a round goes with a newer
table, and each deck in it costs 1.05 to 1.4 times what that table did:

| Newest table | Its price (was) | Table 1's round | Each deck (was) |
|---|---:|---|---:|
| 2 | $1.25M (same) | decks 12 to 16 | $1.31M to $1.60M ($48K to $119K) |
| 3 | $2.38M ($2.69M) | decks 17 to 21 | $2.49M to $3.03M ($223K to $554K) |
| 4 | $4.51M ($5.78M) | decks 22 to 26 | $4.74M to $5.76M ($1.04M to $2.58M) |
| 5 | $8.57M ($12.4M) | decks 27 to 31 | $9.00M to $12.1M ($4.89M to $12.1M) |
| 6 | $16.3M ($26.7M) | decks 32 to 36 | $22.8M to $56.6M (same) |

Table 2's third round goes with Table 3, and so on. It's price only: nothing is locked.
Tables 5 and up all start their third round at table 6's price, and further on the old
ladder catches up.

**Paying for it.** Five decks at a table's price each cost far more than the table, so:
- **Tables 3 to 6** grow ×1.9 (was ×2.15). Tables 7+ grow ×2.4 (was ×2.1), so Table 10
  stays near its old price ($540M, was $519M).
- **Auto Speed** starts at $100K and grows ×1.7 (was $450K, ×1.62): all six cost $3.3M
  (was $12.4M). This makes up for the income of the decks that now wait for Table 2.

**NEXT STEP** follows the same loop up to the Pit Boss (guide.ts). Table 1's rounds are
only on the cards in the first run: later runs would open their tables much later with
them (table 6 in run 2 at 1.6 h instead of 48 min). **BUY ALL** buys the first two rounds,
then Multi-Hand, then the dear rounds.

`ROTATE=1` in sim-campaign.ts plays the first run in the order of the cards (8 runs; 2 for the last column;
`TAPS=1.5,0.3 VISITORS=1`):

| First run | Before | Following the cards | Tables first, skipping the rounds |
|---|---:|---:|---:|
| Table 2 | 36 to 40 min | 37 to 50 min | 45 to 50 min |
| Table 6 | 2.1 to 2.3 h | 2.0 to 2.2 h | 1.5 to 1.6 h |
| Run length | 2.9 to 3.0 h | 2.6 to 2.8 h | 2.6 to 2.7 h |

Runs 2 to 4 are about as long as before (2.0, 2.7 and 2.6 h).

## v23: tip jars fill in two minutes and pay 20% (Dec 2026)

A jar used to be full after a set number of shuffles' worth of tips (144 plain ones at two
tables before any Auto Speed), so tapping four times a second with a full ×2 chain filled
every jar in about 18 seconds, each worth a few seconds of that tapping.

- **Time:** a jar fills in 2 minutes of dealing, at any speed (`TIPS.fillMs`). Pauses
  count for up to 10 seconds, so jars wait when nothing is dealt.
- **Worth:** while it fills it takes 20% of what the whole casino makes, chain and bonuses
  included. A full jar is 20% of what you earned in those two minutes: about 24 seconds
  of pay. Shuffling harder makes it bigger, not quicker.
- **Big floors:** all jars together take at most 80% (`TIPS.floorShare`), so each gets 20%
  up to 4 tables, 13% at 6, 8% at 10. Without this the Automation Desk's Tip
  Runs would triple a 10-table casino's income.
- **Tip Collector:** +10% a tier (was +25%), as the jars are far bigger. Its goals are
  100 / 300 / 750 / 1,500 / 3,000 jars (were 50 / 150 / 300 / 600 / 1,000), because
  two-minute jars are emptied more often. Tiers already earned stay.
- **Old saves:** a jar with something in it loads as full.

`PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 4`. The bot
empties every jar as soon as it's full, so these are the most tips can do:

| Run | Tips' share of money before | Now | Table 6 before | Now | Run length before | Now |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 10% | 36 to 37% | 1.7 h | 80 to 83 min | 2.7 h | 2.6 to 2.7 h |
| 2 | 7% | 38 to 41% | 42 to 46 min | 40 to 41 min | 2.0 h | 1.9 h |
| 3 | 6% | 43% | 29 to 30 min | 26 to 27 min | 2.6 to 2.7 h | 2.5 h |
| 4 | 6% | 42 to 46% | 23 to 24 min | 17 to 18 min | 2.5 to 2.6 h | 2.3 h |

`TIPS=2,0.2,0.8` tries other values (minutes, share, share for all jars together).

## v24: Shop prices that grow through the run (Dec 2026)

The popularity upgrades cost $15K to $40K when they opened, which was nothing beside the
$1M in hand by then. The first level of each is now a real purchase, and each later one
waits for a later stage.

| Item | Before | Now, level by level |
|---|---|---|
| Auto Speed | $100K ×1.7 | $100K, $240K, $576K, $1.38M, $3.32M, $7.96M (×2.4) |
| Late License | $15K ×12 | $750K, $3.75M, $18.8M, $93.8M, $469M (×5) |
| Crowd Pleaser | $25K ×12 | $1M, $5M, $25M, $125M, $625M (×5) |
| Word of Mouth | $40K ×12 | $1.5M, $7.5M, $37.5M, $188M, $938M (×5) |
| Night Safe | $5M ×10 | $2M, $20M, $200M, $2B, $20B, $200B (×10) |
| Valet Parking | $30M ×8 | $5M, $40M, $320M, $2.56B (×8) |

Night Safe and Valet Parking start cheaper, so the first level comes while they are new.
One full trip away still can't pay for the next Night Safe level.

**NEXT STEP** asks for one more Auto Speed tier with every table (tier 3 at table 2, up to
tier 6 at table 5).

`SHOP=1 ROTATE=1 PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 4`
buys them all and prints when. The bot saves for tables first, so a player gets the first
levels sooner. Levels owned by the end of runs 1 / 2 / 3: popularity upgrades 1 to 2 / 3 / 4,
Night Safe 1 / 2 / 3, Valet Parking 0 to 1 / 2 / 2 to 3.

Checked together with the new tip jars (PR #84), every jar emptied at once or half as often:
run 1 is 2.9 to 3.2 h with table 6 at 1.9 to 2.6 h, runs 2 to 4 are 2.0 to 2.3, 2.6 to 2.8
and 2.3 to 2.6 h.

## v25: The Floor Manager's unlocks are spaced out (Dec 2026)

| Tables | New | How it's taught |
|---:|---|---|
| 2 | Missions, tip jars | his walkthrough on hiring |
| 3 | Hot tables (as before) | his window, as the table is bought |
| 4 | Popularity, Rush Hour and its three Shop upgrades (was 2) | a walkthrough, as the table is bought |
| 4, after the first Rush Hour | Visitors, Valet Parking (was right at 4) | his window |
| 5 | nothing | |
| 6 | Pit Boss (as before) | his walkthrough |

After a cash-out each opens again at the same table count, without the lesson.

**Tips go first.** Help for something the player just bought or unlocked, and these
lessons, now play at once on any tab. Before, most waited for the Game tab, for a
shuffle chain to end, or for an open card to be closed. Only a running challenge or a
window that's already open holds them back.

## v26: Payout upgrades build up to ×2, from table 7 (Dec 2026)

The Flush, Straight and Full House ×2 were one $50M purchase per table, on sale once the
Pit Boss was hired (6 tables). Now they open with the **7th table**, each run, and build
up over five levels. A table still picks one of the three hands.

| Level | Pays | Table 1 | Table 2 | Table 3 |
|---:|---:|---:|---:|---:|
| 1 | ×1.2 | $10M | $25M | $62.5M |
| 2 | ×1.4 | $20M | $50M | $125M |
| 3 | ×1.6 | $40M | $100M | $250M |
| 4 | ×1.8 | $80M | $200M | $500M |
| 5 | ×2 | $160M | $400M | $1B |

Knobs: `PAYOUT_STEPS`, `PAYOUT_TABLES`, `TABLE_TUNING.doublerBase` and `doublerStep` in
tables.ts. The first run holds 6 tables, so they are new in the second run. A walkthrough
shows them as table 7 is bought, NEXT STEP then asks for the first one, and the Pit Boss no
longer mentions them. Self-Service (no managers) allows them now. A table saved with the
old ×2 keeps the whole ×2.

One playthrough each, `SHOP=1 ROTATE=1 PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3 npx tsx
scripts/sim-campaign.ts 1 4`: runs 1 to 4 take 3.1, 2.1, 2.6 and 2.5 h (3.0, 2.0, 2.7 and
2.4 h before). The bot buys its first level 24 to 30 minutes after table 7, as it saves for
tables first, and has Table 1 at ×1.8 by the end of run 2 and ×2 at 1.8 to 1.9 h into runs 3 and 4.

## v27: Comps & Draws keeps climbing (Dec 2026)

Comps & Draws has 8 levels but only had prices for 5, so levels 6 to 8 fell back to 1
platinum each after a level 5 at 12. They now cost 16, 20 and 25. All 8 levels cost 90
(was 32), and the whole ledger 251 (was 193). No other talent was missing prices. Levels
already bought stay.

## v28: The WANTED board goes daily (Dec 2026)

Was: the last 52 hands of a book, each paying 15 s of income (v17). Now: 52 hands picked
from the date, the same for everyone, on the Challenges tab right under the Challenges. A
new board goes up at local midnight. It only watches what is dealt: the hands themselves
score and count as usual, and finding all 52 pays a flat **$5M** once a day
(`WANTED.reward` in `src/game/wanted.ts`).

It opens once the Challenges have been introduced. In `sim-campaign.ts` that is around
1.9 to 2.0 h, with 5 tables, and a board then takes about 28 minutes of steady play. Any
five exact cards turn up equally often, so a board takes about 250,000 decks looked
through whatever is on it. At that point $5M is about 3 minutes of income. It is flat,
so it is worth less and less as the casino grows.

## v29: Multi-Hand levels spread out (Dec 2026)

A new table's first three Multi-Hand levels were bought within about a minute of each other,
and Table 1's five within 8 minutes. Two changes:

- **Price:** each level costs ×2.4 the one before (was ×1.95). The first level is the same.

| Level | Table 1 was | Now | Table 2 now | Table 3 now |
|---:|---:|---:|---:|---:|
| 1 | $18K | $18K | $45K | $113K |
| 2 | $35K | $43K | $108K | $270K |
| 3 | $68K | $104K | $259K | $648K |
| 4 | $133K | $249K | $622K | $1.56M |
| 5 | $260K | $597K | $1.49M | $3.73M |

- **NEXT STEP:** the levels take turns with other buys. A new table gets 6 decks, level 1,
  11 decks, Auto Speed, level 2, Table 1's round of decks (first run), then level 3. On Table 1
  it asks for 8 decks between levels 2 and 3, and 11 before level 4.

`SHOP=1` in sim-campaign.ts now prints when every level was bought. First run, three playthroughs
each, `SHOP=1 ROTATE=1 PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3`:

| First run | Before | Now |
|---|---:|---:|
| Table 1, levels 1 to 5 | 7 to 8 min | 10 to 11 min |
| Tables 2 to 4, levels 1 to 3 | 0 to 2 min | 11 to 26 min |
| Table 5, levels 1 to 3 | 1 to 2 min | 6 to 8 min |
| Auto-Shuffle | 17 to 18 min | 17 to 21 min |
| Table 2 | 46 min | 38 to 47 min |
| Table 6 | 2.0 to 2.2 h | 2.0 to 2.1 h |
| Run length | 3.0 to 3.2 h | 3.0 to 3.1 h |

Runs 2 to 4 are as long as before (2.0, 2.5 to 2.6 and 2.4 to 2.5 h). **BUY ALL** still buys every level the
cash covers in one go.

## v30: Challenges wait for the 9th table (Dec 2026)

The Challenges tab (Challenges, WANTED board, One-Table Challenges, House Rules, Run Bounties)
used to be there from the start, with its introduction at around 5 tables. It is now locked
until the 9th table is bought (`CHALLENGE_TABLES`), and then open for good
(`state.challengesOpen`). Floors hold 6, 8 and 10 tables in runs 1 to 3, so that is run 3 at
the earliest. Bounties can't pay before then; in the run that opens the tab they count from
the start of the run. The Pit Boss's own challenges still come with him at 6 tables.

Saves from before this keep the tab if they had been shown it or used it.

One playthrough each, `SHOP=1 ROTATE=1 PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3 npx tsx
scripts/sim-campaign.ts 1 4`: table 9 comes 70 minutes into run 3, about 6.3 h of play. Runs
1 to 4 take 3.0, 2.1, 2.7 and 2.5 h (3.1, 2.0, 2.7 and 2.5 h before). The bot takes bounties
but doesn't play challenges.

## v31: The Shuffle Chain builds slowly (Dec 2026)

Each shuffle in a row adds **0.1%** (was 5%; 0.05% was tried first), so a dropped chain hurts. The window (3 s) and
the caps (×2, up to ×7 with talents, +0.05 a Combo Chainer tier) are unchanged. `COMBO_CONFIG.STEP`
in `src/game/combo.ts` is the only number to change: every text and the meter follow it.

| To reach | Presses in a row | At 2 a second | At 4 a second |
|---|---:|---:|---:|
| ×1.1 | 101 | 50 s | 25 s |
| ×1.5 | 501 | 4 min | 2 min |
| ×2 | 1,001 | 8 min | 4 min |
| ×3 (Combo Mastery) | 2,001 | 17 min | 8 min |
| ×7 (all of Combo Amplifier) | 6,001 | 50 min | 25 min |

Walkthroughs, job applicants and the full-screen parties hold the chain while they are open,
so only the player's own pause drops it.

`CHAIN_MIN=10 SHOP=1 ROTATE=1 PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3`, three playthroughs each
(`CHAIN_MIN`: the bot drops its chain every 10 minutes; one more never dropped it):

| | At 5% | At 0.1% | At 0.1%, never dropped |
|---|---:|---:|---:|
| Auto-Shuffle, first run | 19 to 20 min | 25 min | 23 min |
| Table 2 | 47 to 48 min | 42 to 59 min | 48 to 50 min |
| Run 1 | 3.1 h | 3.2 to 3.5 h | 3.1 h |
| Run 2 | 2.0 to 2.1 h | 2.3 h | 2.1 h |

**Combo King** now needs a best chain of **2,000**, was
250: twice as long as ×2 takes, and where ×3 is with Combo Mastery. Anyone who already has it keeps it.

**A pause slides the chain, it doesn't reset it.** Once the 3 s window is out the multiplier loses
`COMBO_CONFIG.SLIDE` (0.05) a second, from the cap down, until the next press picks it up from there.
Combo King halves the speed (it used to save a chain once a pause), and each of Combo Insurance's 5
levels takes 10% off (they were charges; any past the fifth are paid back in chips).

| From ×2 to ×1, after the 3 s | |
|---|---:|
| Plain | 20 s |
| Combo King | 40 s |
| Combo King and full Insurance | 80 s |

The Pit Boss's Hot Hands job counts presses without a 3 s break, since a chain can now be carried into it.
With a 15 s pause every 10 minutes run 1 takes 3.3 to 3.5 h, the same as with a reset (3.4 to 3.5 h, same day),
and the bonus goals still fit.

**Bonus Runs** were first sized with the old chain, which reached ×2 within seconds. With the slow one a
bonus casino earns about 40% as much in its first 15 minutes and half as much by 45, so every goal was
resized (`GOALS` and `LEFT` in `src/game/bonusRun.ts`) to 40 to 50% of what `scripts/sim-bonus.ts` reaches,
four playthroughs for each handicap. Grand Opening is no longer offered with No Spades.

## v32: Half-price decks from the 12th, a jackpot that builds three times as fast (Dec 2026)

**Decks.** A table with 11 decks used to face a wall: Table 1's 11th deck costs $25.5K and its 12th cost
$1.31M. Every deck from the 12th on is now half price, on every table (`roundDiscount`, 0.5). Decks 2 to 11
are unchanged, and deck 12 never costs less than deck 11 (it would on tables 8 and up).

| Table | Deck 11 | Deck 12 (was) | Deck 17 (was) |
|---|---:|---:|---:|
| 1 | $25.5K | $1.05M ($1.31M) | $1.25M ($2.49M) |
| 2 | $63.7K | $1.25M ($2.49M) | $2.37M ($4.74M) |
| 3 | $159K | $2.37M ($4.74M) | $4.50M ($9.00M) |
| 6 | $2.49M | $8.55M ($17.1M) | $16.3M ($32.5M) |

Table 1's decks 12 to 16 are the exception: $1.05M to $1.18M (`firstTableMarkup`, `firstTableStep`), just above
Auto-Shuffle ($1M). At half price ($656K) a player buying the cheapest thing got Auto-Shuffle at 33 to 36 minutes.

This undoes one rule of v22: a round no longer costs more than the table it goes with, so Table 1's decks 12 to 16
are now cheaper than Table 2 ($1.25M). NEXT STEP still leads round the same loop.

`CHAIN_MIN=10 SHOP=1 ROTATE=1 PATTERN=1,1,2,2 VISITORS=1 TAPS=1.5,0.3`, two playthroughs before and three now:

| | Before | Now |
|---|---:|---:|
| Auto-Shuffle, run 1 | 23 to 24 min | 23 to 24 min |
| Table 2, run 1 (the bot buys the cheaper decks 12 to 16 first) | 42 to 57 min | 60 to 90 min |
| Table 6, run 1 | 2.6 to 2.7 h | 2.2 to 2.8 h |
| Runs 1 / 2 / 3 / 4 | 3.2 to 3.4 / 2.2 to 2.3 / 3.0 / 2.7 h | 3.3 to 3.6 / 2.2 to 2.3 / 2.8 to 2.9 / 2.6 h |

**Jackpot.** Tables put 15% of every shuffle into it (was 5%), and 30% with Jackpot Baron (was 10%).
Jackpot Baron's $5B goal is unchanged, so it comes after a third of the earnings. The sim opens no reward
boxes, so the times above don't include jackpot wins.

**Bonus Runs.** The goals were left alone. In `scripts/sim-bonus.ts` a bonus casino earned about 25% more by 45
minutes (measured before Table 1's exception), so the medium goals are a bit easier. Tourist Prices went the
other way: the bot buys Table 1's decks 12 to 16 before Table 2 and falls short of Grand Opening and Big Haul there.
Nothing costs more than it did, so a player who opens tables first still gets there.

## v33: Hand Upgrades are a talent (Dec 2026)

Hand Upgrades used to come with the Cashed Out achievement (v20). Now they're a talent in the Talent Ledger's
second row, beside House Edge and across from Table Upgrades: 1 chip, open from More Tables 2, for every run after it.
Cashed Out is still earned by the first cash-out, for the first platinum chip.

- Without the talent hands don't count toward tiers and pay ×1. After a talent reset the tiers rest, and carry on
  once it's learned again.
- Saves that had cashed out, or had any tiers, get the talent free. It isn't counted as paid, so a reset doesn't refund it.
- The whole ledger costs 252 (was 251).

`CHAIN_MIN=10 SHOP=1 VISITORS=1 TAPS=1.5,0.3`, two playthroughs each. "1 round" and "2 rounds" are how many times run 2
finds every hand before cashing out; two rounds pay the extra chip that buys the talent for run 3.

| | Before (1 round) | 1 chip, 1 round | 1 chip, 2 rounds | 3 chips, 1 round |
|---|---:|---:|---:|---:|
| Learned after run | 1 (free) | 3 | 2 | 4 |
| Run 2 | 2.3 h | 2.5 to 2.6 h | 3.7 h | 2.6 h |
| Run 3 | 2.8 to 2.9 h | 3.7 to 3.8 h | 3.0 h | 3.6 to 3.7 h |
| Run 4 | 2.5 to 2.6 h | 2.9 h | 2.6 h | 3.4 to 3.5 h |
| Casino Manager first hired in run | 3 | 4 | 3 | 5 |

At 3 chips, like the talents beside it, the Casino Manager slipped to run 5, so it costs 1.

## v34: NEXT STEP runs across cash-outs (Dec 2026)

The steps used to be read from the run, so a cash-out sent the card back to the start of the floor. Now it's one path of
67 steps over about three runs, and a step done in any run stays done (`state.guideDone`, saved). Older saves are placed by
what their save shows: any cash-out finishes run 1's lessons, and staff met tell how many tables were open.

- **Early in a new run** the next step is far off, so the card counts the tables back up to it ("Open Table 7 (1 of 7
  tables open)") and its hint names the next thing to buy. Nothing from run 1 is asked for twice.
- **Steps this run can't do** (no room for the table, a House Rule) are passed over. With none left the card shows the
  run's own goal: find every hand, then cash out.
- **Platinum to spend** on More Tables, Hand Upgrades or Table Upgrades goes first.
- **The pane:** pressing the card opens every step, by chapter, with a button to where the current one is done
  (`src/ui/StepsModal.ts`). Locked things are listed as ???.
- **Every step done** pays 10 platinum, once ever, with a pop-up. The longest ones are filling a table to 52 decks and
  upgrading it, which needs the 3-chip Table Upgrades talent.

`npx tsx scripts/check-guide.ts` checks the path, older saves and the reward. The Back Room has FINISH EVERY NEXT STEP.

## v35: Challenges open with the 8th table (Dec 2026)

Was the 9th (v30). The second run's floor holds 8 tables, so the tab can now open there instead of in the third run. A save
with 8 tables open gets it as it loads.

`CHAIN_MIN=10 VISITORS=1 SHOP=1 ROTATE=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 4`, eight playthroughs, half with
one book in run 2 (`PATTERN=1,1,2,2`) and half with two (`1,2,2,2`). Total play time:

| | Playthroughs | Table 8 (now) | Table 9 (before) |
|---|---:|---:|---:|
| Table 8 bought in run 2 | 3 | 5.6 to 5.8 h | 8.9 to 10.9 h |
| Table 8 not until run 3 | 5 | 8.4 to 9.4 h | 8.6 to 11.1 h |

The bot cashes out as soon as it can, which often comes just before it can afford table 8 in run 2. Run lengths are the same
as before.

## v36: Faster Deals does what it says (Dec 2026)

The talent's text and the Talent Ledger said -8% Auto-Shuffle wait a level, but the game took off 3.5%. All four levels now
cut the wait by 28% (was 13%), which is about a fifth more shuffles a minute. Both read `FASTER_DEALS_CUT` (economy.ts), and
`scripts/check-talents.ts` checks it.

## v37: Chain Keeper (Dec 2026)

A trophy for holding the shuffle chain at its cap for 1, 2 and 5 minutes in one go. Each tier doubles how fast the chain
grows, on top of the last: ×2, ×4, ×8, so +0.2%, +0.4% and +0.8% a shuffle (v31's 0.1% before the first).

- **Holding** runs from press to press (`state.combo.held`). Letting the chain slide starts it over; a walkthrough or party
  that pauses the chain adds nothing. The best is saved (`bestHold`). The meter's tag counts it: MAX 0:42.
- **The chain still counts presses**, so best chains, Combo King's 2,000 and the leaderboard are unchanged. The cap and the
  slide (0.05 off the multiplier a second) are unchanged too.

| Presses to the cap | Tier 0 | Tier 1 | Tier 2 | Tier 3 |
|---|---:|---:|---:|---:|
| ×2.2 (no talents, Combo Chainer done) | 1,201 | 601 | 301 | 151 |
| ×7.2 (every talent) | 6,201 | 3,101 | 1,551 | 776 |

The most it can do to pacing, with all three tiers from the first shuffle of a new save (`KEEPER=3 CHAIN_MIN=10 VISITORS=1
SHOP=1 ROTATE=1 TAPS=1.5,0.3`, two playthroughs each):

| Run | Without | All three tiers |
|---|---:|---:|
| 1 | 3.5 h | 2.9 to 3.2 h |
| 2 | 2.6 h | 2.2 to 2.4 h |
| 3 | 2.4 to 2.5 h | 1.9 to 2.2 h |
| 4 | 2.9 h | 2.6 to 2.8 h |

`npx tsx scripts/check-chain.ts` checks the timing and the speeds.

## v38: Cheaper decks and Multi-Hand on every table after the first (Dec 2026)

With 6 tables open and nearly 300K shuffles (Shuffle Master's step from 27 to 32 decks a table), only Table 1 was near its
cap: the others sat at 11 decks, where the dear rounds start. The aim is most tables close to 27 at that point.

- **Tables 2 and up pay 30%** for decks and Multi-Hand (`newerTableShare`). Opening a table costs the same as before.
- **Their decks 12 to 27 drop further**, by half on Table 2 and by another 40% for each table after it up to the 6th
  (`newerRoundShare`, `newerRoundStep`). That wears off from deck 27 and is gone at deck 52.
- Table 1's prices, payout upgrades and table upgrades are unchanged. Multi-Hand levels still cost x2.4 each.
- **Bonus casinos keep the old prices.** With the new ones they earned about twice as much by 45 minutes, and the goals
  are sized for the old ones.

Decks 12 to 27 together: Table 2 $53M to $8M, Table 3 $101M to $9M, Table 4 $201M to $11M, Table 5 $421M to $14M,
Table 6 $809M to $23M.

`CHAIN_MIN=10 VISITORS=1 SHOP=1 ROTATE=1 ROUNDS=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 1`, typical of four or
more playthroughs each:

| Decks on tables 1 to 6 | At 300K shuffles | At 600K shuffles | At the first cash-out |
|---|---|---|---|
| Before | 28/11/11/11/11/11 | 32/26/21/15/11/11 | 36/29/25/19/14/14 |
| 30% on everything, nothing further | 27/22/17/12/11/11 | 32/31/27/22/17/17 | 36/34/31/28/26/21 |
| Now | 27/26/25/22/21/14 | 32/32/31/31/29/28 | 36/37/36/34/32/31 |

Run 1 takes 3.0 to 3.4 h (was 3.3 to 3.5 h), and table 6 opens at 2.1 to 2.4 h (was 2.4 to 2.5 h). In two playthroughs of
four runs each, runs 2 to 4 came out about 5 to 25% shorter. Table 1's third round of decks no longer has to come before
Table 2's: the newer tables' rounds are far cheaper, and the NEXT STEP hint says so.

## v39: Tip Runs from the second cash-out (Dec 2026)

After Auto Speed nothing new was automated for over 16 hours, and emptying tip jars is the most repetitive job there is.
Tip Runs was 3 chips below Staff Contracts. It's now 1 chip, opened by More Tables 1, so the second cash-out can buy it.

- **Pit Boss Runs** took its old place, straight below Staff Contracts. Still 3 chips.
- The whole ledger costs 250 (was 252). Levels already owned stay, and a reset still refunds what was really paid.

`CHAIN_MIN=10 VISITORS=1 SHOP=1 ROTATE=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 5`, two playthroughs each. The bot
always empties every jar the moment it's full, so this shows only what the chip delays, not what Tip Runs earns.

| | Tip Runs learned at | Run 3 | Run 4 | Casino Manager first hired |
|---|---:|---:|---:|---|
| 1 round in run 2, More Tables 2 first | 9.5 to 9.8 h | 3.6 to 3.8 h | 2.8 to 3.0 h | run 4 |
| 1 round in run 2, Tip Runs first | 5.9 to 6.3 h | 3.6 h | 2.9 h | run 4 |
| 2 rounds in run 2, More Tables 2 first | 7.1 to 10.4 h | 2.9 to 3.0 h | 2.5 to 2.6 h | run 3 |
| 2 rounds in run 2, Tip Runs first | 7.1 to 7.3 h | 2.9 to 3.0 h | 2.4 to 2.5 h | run 3 |

Taking it before More Tables 2 costs nothing in run 3 at these prices: that run doesn't get past 8 tables either way.
With the cheaper decks of v38 one of two playthroughs that took More Tables 2 opened a 9th, near the end of the run.
Taking it instead of Hand Upgrades does cost something: the Casino Manager was hired in run 4, not run 3.

## v40: Table 1's decks in line with the other tables (Jan 2027)

After v38 Table 1's 12th deck still cost $1.05M against $187K on Table 2, so Table 2 overtook it. From deck 12 on Table 1
now pays 87.5% of Table 2's price for the same deck (`firstTableShare`): deck 12 $164K, deck 17 $311K, deck 27 $1.12M
(was $1.05M, $1.25M, $4.50M). Decks 2 to 11 and Multi-Hand are unchanged.

- **Auto-Shuffle still comes first.** Until it's bought, Table 1's 12th deck keeps its $1.05M price (v32), then drops.
  Without that the bot bought deck 12 first and Auto-Shuffle came about 2 minutes later.
- **Bonus casinos** keep the old prices, as in v38.

`PATTERN=1,1,2,2 CHAIN_MIN=10 VISITORS=1 SHOP=1 ROTATE=1 ROUNDS=1 TAPS=1.5,0.3`, 6 playthroughs of run 1 each, two of them
carried on to run 4:

| | Before | Now |
|---|---:|---:|
| Auto-Shuffle | 23 to 24 min | 23 to 24 min |
| Table 6 | 2.2 to 2.4 h | 1.4 to 1.6 h |
| Run 1 | 3.1 to 3.3 h | 2.5 to 2.7 h |
| Runs 2 to 4 together | 7.3 to 8.3 h | 7.2 to 8.2 h |
| Decks at 300K shuffles | 27/24/22/21/21/11 | 28/27/27/26/25/24 |

The bot fills each of Table 1's rounds before the next table, as the NEXT STEP cards say, so cheaper rounds open tables
sooner. Before, a bot that left decks 12 to 16 until Table 2 was open took 3.0 to 3.1 h.

## v41: Smaller tip jars, and a shop item that grows them (Jan 2027)

A jar now takes 10% of what the whole casino makes while it fills (was 20%), and all jars together at most 40% (was 80%).
The 2 minutes to fill are unchanged, so there's no more emptying to do. **Bigger Tip Jars** (Shop, CASINO) grows every
jar on the floor: +50% of a plain jar a level, 4 levels, $250K x10 a level. It comes with the Floor Manager and resets
with the rest of the cash shop.

| Level | Price | A full jar holds | Against v40 |
|---|---:|---:|---:|
| 0 | | 10% | half |
| 1 | $250K | 15% | three quarters |
| 2 | $2.5M | 20% | the same |
| 3 | $25M | 25% | a quarter more |
| 4 | $250M | 30% | half more |

(Shares for up to 4 tables, before Tip Collector.) Bonus casinos open at level 2, so their goals still fit.

`CHAIN_MIN=10 VISITORS=1 SHOP=1 ROTATE=1 ROUNDS=1 TAPS=1.5,0.3 npx tsx scripts/sim-campaign.ts 1 4`, 4 playthroughs each.
The bot empties every jar at once:

| | Before | Now |
|---|---:|---:|
| Table 3 | 62 to 73 min | 63 to 73 min |
| Table 6 | 1.5 to 1.7 h | 1.6 to 1.9 h |
| Run 1 | 2.6 to 2.7 h | 2.6 to 2.8 h |
| Runs 2 to 4 together | 7.1 to 7.2 h | 6.9 to 7.7 h |
| Tips, share of run 1's money | 35 to 38% | 33 to 41% |
| Level 1 / 2 / 3 bought in run 1 | | 1.0 to 1.8 h / 1.8 to 2.1 h / 2.3 to 2.8 h |

Level 4 first comes in run 4, at 10 tables. A first level at $500K (x8) came at 1.6 to 1.9 h, after the 6th table.

## v42: Pit Boss Jobs every 10 minutes, Job Master from 3 jobs (Jan 2027)

The break between jobs starts at 10 minutes (was 5) and each Job Master tier takes 1 minute off (was 30 s), so 5 minutes
at the best (was 2:30). Job Master's tiers are 3 / 5 / 10 / 20 / 50 finished jobs (were 5 / 10 / 15 / 20 / 25); tiers
already claimed are kept. The Boss's Favourite bounty asks for 5 and 10 jobs in a run (was 5 and 15) to match.

## v43: The talent map (Jan 2027)

The Talent Ledger is a map: 52 cards (23 talents from before at the same prices, 29 new) and 1-chip steps between them,
474 chips in all (was 250). House Edge no longer holds the rest back. Kings change the rules and work one at a time.
Talents live in `angelPrestige.ts`, their places in `talentMap.ts`, and what they do in `talentFx.ts`.

`CHAIN_MIN=10 VISITORS=1 SHOP=1 ROTATE=1 TAPS=1.5,0.3 PATTERN=1,2,2,2 npx tsx scripts/sim-campaign.ts 2 14`, one
playthrough of each, with the real talents. The bot buys from a list, a step at a time:

| Run | Before | Old favourites first | All or Nothing first | The Boutique first |
|---|---:|---:|---:|---:|
| 1 | 2.7 h | 2.8 h | 2.7 h | 2.8 h |
| 3 | 2.8 h | 2.8 h | 2.8 h | 2.8 h |
| 5 | 1.8 h | 1.6 h | 2.0 h | 1.8 h |
| 7 | 1.5 h | 1.5 h | 1.7 h | 1.6 h |
| 10 | 80 min | 84 min | 1.5 h | 87 min |
| 12 | 74 min | 78 min | 87 min | 84 min |

Skipping More Tables 3 and Hand Upgrades to save for a King is slow (runs 4 to 8 stay around 3 h).
With everything learned (`ALL=1 KING=…`) a run takes 51 min with All or Nothing or The Conductor, 52 with
Open House and 45 in The Boutique; with only the old talents (`ALL=old`) 58 to 65 min.

The Boutique first paid x2 and dealt at the normal speed. Late runs took 2.3 h, as 6 tables find hands at half the
speed of 12. Now its tables deal twice as fast instead.

## v44: Keep Auto-Shuffle beside More Tables (Jan 2027)

Head Start is now Keep Auto-Shuffle: the ace of Hearts, opened by More Tables 1, with level 1 at 1 chip (was 3, behind
Table Upgrades). Learning it also switches Auto-Shuffle on in the current run. Tip Runs sits right behind it, and Hot
Streak took its old place in Clubs. The map costs 472 chips.

Chips to the first level of each automation talent, from nothing by the cheapest way:

| | Before | Now |
|---|---:|---:|
| Keep Auto-Shuffle | 9 | 2 |
| Tip Runs | 2 | 3 |
| Pit Boss Runs | 10 | 10 |
| Deck Buyer | 11 | 11 |
| Shop Steward | 19 | 19 |
| Renovations | 20 | 20 |
| Floor Expansion | 22 | 20 |

Same bot as v43, one playthrough each: learning it second, before More Tables 2, leaves runs 1 to 11 the same length to
within 0.2 h. The second cash-out came at 6.2 h (6.1 h before), with 4 chips earned in all by then, 8 by 9 h, 12 by 11 h,
17 by 13 h and 22 by 14.7 h.

## v45: Automation closer to the middle (Jan 2027)

Deck Buyer is joined straight to Tip Runs, and the other automation talents moved in. Prices are the same; only places
changed (472 chips). Familiar Faces went to Clubs, and Encore, Staff Contracts and Hot Streak further out.

| Chips to level 1, cheapest way | v44 | Now |
|---|---:|---:|
| Keep Auto-Shuffle / Tip Runs | 2 / 3 | 2 / 3 |
| Deck Buyer | 11 | 6 |
| Pit Boss Runs | 10 | 6 |
| Floor Expansion | 20 | 9 |
| Renovations | 20 | 11 |
| Shop Steward | 19 | 11 |
| All seven | 61 | 29 |

Same bot, one playthrough each: chips earned by each cash-out were 1 / 4 / 7 / 11 / 16 / 21 / 26, at 2.8 / 6.3 / 9.0 /
11.2 / 13.1 / 14.9 / 16.5 h. Buying the automation first instead of cash talents made runs 3 to 6 up to 0.5 h longer.
The bot already buys everything at once, so it can't show the time automation saves a real player.
