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
