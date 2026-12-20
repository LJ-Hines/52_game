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

### Still worth a look

- Auto-Shuffle lands at ~16 min, not the ~30 min the v3 table above
  targets — the old shadow sim didn't model Hand Upgrades or the free
  Multi-Hand tier from Line Collector.
- Rare-hand upgrade rows grow faster than linear (Royal Flush value ∝
  hits², Straight Flush ∝ hits^1.6), and more decks mean more hits, so
  late-game income climbs steeply and is very swingy between runs.
