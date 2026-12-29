# 52Game — Ideas Backlog

> Snapshot from a brainstorm pass focused on shop & progression depth for
> the mid-to-late game. Sections **A** (consumable charms) and **C** (chip
> currency + chip shop) have already shipped; this doc preserves the rest
> for later sprints.
>
> Where a section overlaps with already-shipped systems, the overlap is
> called out so we don't duplicate.

---

## A. Consumable charms — ⏸ PARKED (Dec 2026)

Built, but switched off with `FEATURES.consumables` in `src/game/features.ts`
until we come back to them. The activated ones (Re-Cut, Speed Run, Hot
Streak) have no USE button at the moment, so they need one first.

Lucky Cut, Re-Cut, Speed Run Token, Wild Pip, Hot Streak Token.
See `src/game/consumables.ts` and the "Consumable charms" section in
both the standalone Shop tab and the right-rail Sidebar.

## C. Sub-currency: Chips — ✅ SHIPPED

Currency drops from rare hands + Moments. Chip Shop includes:
- 8 chip-priced **hand boosters** (One Pair → Straight Flush, ×2 each;
  Straight/Flush versions stack with the cash ×2 upgrades for ×4 total)
- **Row Rebirth** (reset a Hand Upgrade row for permanent +25% per rebirth)
- **Combo Insurance** (charges that prevent one combo break each)
- **Archive Expansion** (+250 archive slots per purchase)
- **Premium Card Theme** (cosmetic — warm gloss + gold-tinted felt)

See `src/game/chipShop.ts` and the "Chip Shop" section in ShopPanel/Sidebar.

---

## B. Permanent ×N hand boosters as a tier ladder

> Largely implemented inside C's chip shop, but the original B framing
> was *cash-priced* and *gated as a ladder* (each tier unlocks the next).
> Keeping the framing here in case we want a cash-priced parallel later.

The chip-shop boosters are independent one-time purchases. The B
framing was a single shop item with six progressive tiers, each unlock
costing 50× more than the previous, all cash-priced:

| Tier | Unlocks       |
|-----:|---------------|
| 1    | One Pair ×2   |
| 2    | Two Pair ×2   |
| 3    | Three of a Kind ×2 |
| 4    | Full House ×2 |
| 5    | Four of a Kind ×2 |
| 6    | Straight Flush ×2 |

If we want a cash-priced sink mid-game we could revive this as the
"Mastery Track" and keep chip boosters as the *additional* multiplier
on top. Same effect, two acquisition paths.

---

## D. Shop QoL that quietly extends the late-game ceiling

Numerically small but felt every minute of play. None of these add
mechanical depth — they remove friction from the existing systems.

- **Buy ×10 / ×25 / Max-Affordable** modifiers on Lines and tiered upgrades.
  At $100B/sec income the click economy becomes the bottleneck; this
  scales the purchase action with the player's wealth.
  - State: probably none — just multi-click in the handler.
  - UI: a small modifier toggle row at the top of the shop ("Buy ×1 | ×10 | ×25 | MAX").

- **Auto-buy threshold** — toggle per item: "auto-purchase whenever cost <
  $X". Player picks the threshold; engine ticks on `purchase` event /
  every shuffle batch.
  - State: `state.autoBuy: Record<ItemId, { enabled: boolean, threshold: number }>`.
  - Persisted across runs since it's behavioral, not progression.

- **Pinned shop slot in the sidebar** — pick 1–3 shop items to keep
  one-click accessible. Replaces the manual sidebar/main shop dance.
  - State: `state.pinnedShopItems: ItemId[]`.

- **Sort/filter the standalone Shop tab** — "Cheapest affordable",
  "Maxed", "Locked" toggles. Becomes essential once we have 15+ items.

- **Maxed footer** — automatically demote one-time purchases the player
  already owns into a thin "trophies" strip at the bottom of the shop.
  Keeps the live list short.

**Effort estimate:** ~1 day for all of these together. High value.

---

## E. Run-modifier system (rogueliteish)

Currently a run differs from the last one only by your starting angel
income mult. After a few prestiges, runs feel identical. **Run Modifiers**
add per-run flavor.

**Mechanic:** at run start (or after each angel cash-out), the player is
offered three random modifiers; they pick one. The chosen modifier is
shown as a banner above the shuffle button for the whole run.

**Examples:**
- **Suit Fever** — one randomly chosen suit pays 1.6×, others 0.8×.
- **Pair Palace** — pairs pay 4×, flushes pay 0.7×.
- **Tight Deck** — Hand Upgrade progress 2× faster, Multi-Hand cap −1.
- **Speed Sprint** — auto-shuffle starts at tier 3, but max angel income
  mult capped at +50% this run.
- **Lucky Sevens** — Sevens-Eleven moments pay 100× cash, but other
  moments are silent.
- **Mirror Run** — every shuffle, two adjacent lines roll the same hash
  (gentle nudge toward Mirror Match moments).
- **No-Auto** — auto-shuffle disabled this run, but manual payouts ×2.5.

**Implementation:** one new state field `state.activeModifierId`, a
small `RUN_MODIFIERS` table mapping id → effect knobs, a few new hooks
in the detector / engine. Maybe 2 days of work, big play-feel impact.

**Stretch:** *Modifier Library* — Stats tab tracks which modifiers
you've completed at least one full run with. After unlocking 10,
unlock a "Custom Modifier" slot — let the player pick a saved combo.

---

## F. Set bonuses (synergy across existing systems) — 🟡 PARTLY SHIPPED

Shipped (Dec 2026): Suit Master, Royal Court, Statistician, Coin Counter (hidden while chips are parked),
Combo King. See `src/game/sets.ts` and the "Set Bonuses" shelf in the
Trophy Room. Not built yet: Speed Demon (Turbo Cut is retired and manual
shuffles already hit every deck, so it needs a new trigger and reward) and
Daily Devotee (there is no login streak to read yet; see G.2). Suit
medallions in the header were left out.

The data is already in state — we just have to reward combinations.
Zero new mechanics, satisfying meta-goals.

| Set | Trigger | Reward |
|-----|---------|--------|
| **Suit Master** | All 4 Flush Masters complete | Permanent +20% flush income; 4 suit medallions appear in header |
| **Royal Court** | Royal Flush Hand Upgrade row at tier 5 | Royal Flushes pay +50% AND auto-pin in the archive |
| **Speed Demon** | Max Velocity + Max Speed Upgrade + Turbo 3/3 | Manual click triggers all lines simultaneously |
| **Statistician** | 1,000 unique shuffles + 50,000 lifetime shuffles | +1 max Multi-Hand cap (first way to break the 5-tier wall) |
| **Daily Devotee** | 7-day daily-login streak | Daily Hands give 2× cash, +1 extra objective slot |
| **Coin Counter** | 10K chips earned lifetime | Chip drops +25% for the rest of the save |
| **Combo King** | 2,000-shuffle combo achieved | Combo Insurance becomes permanent (no need to buy charges); it saves a chain once per pause |

**Implementation:** new achievement category `set` in
`src/game/achievements.ts`. Tier-based progress already exists; sets
just need a different "is complete" check and a reward hook (could
re-use the existing `achievement` event).

**Effort:** half a day per set. Cheapest content expansion in this doc.

---

## G. Daily / weekly retention layer

Daily Hands ships. The missing slot is **weekly** — slower cadence for
players who don't open the game every day.

### G.1 Weekly Bounty
One rotating objective per ISO week. Examples:
- "Land 10 Royal Flushes this week"
- "Hit a 200-combo"
- "Discover 50 new unique shuffles"

**Reward:** ~25 chips + a unique card-back cosmetic.

**State:** mirror DailyProgress but keyed by ISO week. A new
`src/game/weeklyBounty.ts` modeled on `dailyHands.ts`.

### G.2 Login streak
Daily streak counter in the header. 3-day, 7-day, 30-day milestones
each give a small permanent bonus (cap +5% so they're not mandatory).

**State:** `state.loginStreak: { current: number; best: number; lastUtcDay: number }`.

### G.3 Friday "Hot Hand"
Every Friday one random hand type pays 3× all day. Forces a different
play style without forcing a different run. ISO-week-derived RNG so all
players see the same hand-of-the-day globally.

### G.4 Mystery Box (free pull / paid pulls)
Once-daily free pull. Cash to buy more. Loot table:
- 60% small cash
- 30% medium cash
- 9% cosmetic (deck back / table felt fragment)
- 1% usable consumable charm (from section A)

Gambling vibe matches the casino theme. Re-uses the coin-flip RNG.

---

## H. Title-screen / meta-progression visibility

Players at $1B+/run lose visibility on progress because the numbers are
so big. Make the *story* visible.

- **Run journal** — at angel cash-out, auto-generate a one-line recap:
  "You played 4h 12m, shuffled 24,331 times, hit 12 RFs, earned $4.2B."
  Saved to a Run History list. Shareable text.

- **Best-ever badges** — header pinning expands to support
  "Best Shuffle Ever" (auto-updates), "Longest Combo Ever",
  "Speed-to-1M PB". The pinned-achievement slot becomes a slot system.

- **Title-screen Hall of Bests** — when the game loads, show three
  stats from your save: most unique shuffles in a day, best single
  payout, longest streak.

- **News ticker integration** — the existing ticker (currently fed
  by `src/data/news.ts` static strings) can pull from real save
  events: "You hit your 50th Royal Flush!" / "New unique-shuffle record!"

Foundational for the leaderboard pillar (every one of these becomes a
leaderboard candidate later).

---

## I. The casino lean-in track

CoinFlipPanel exists. Build on the casino metaphor instead of around it.

### I.1 Side-bet popover on rare hands
When you land Quads/SF/RF, a small "Double-or-Nothing this payout?"
modal pops up for 3 seconds. Cancels itself if you ignore it.
- **Implementation:** reuses CoinFlip RNG and modal infrastructure.
- **Risk:** if too aggressive, breaks the dopamine loop on rare hands.
  Maybe gate behind "you've banked at least one RF" + an opt-out toggle
  in Manage.

### I.2 Insurance
One-time per-run "pay $X now, get +50% refund if you fail to hit $1M
in 10 minutes this run." Pure flavor, near-zero balance impact.

### I.3 Mystery Box
Already covered in G.4 — restating because it fits the casino theme
better than the retention theme.

### I.4 VIP Tier (lifetime milestone)
Reach $X lifetime → unlock VIP perks. Each tier:
- +1 daily quest slot
- +1 Multi-Hand cap headroom
- One free Mystery Box pull/day
- Special golden header border

Tier thresholds: $1M / $100M / $10B / $1T / $100T lifetime.

---

## J. Big swing — "Tells" (deck-knowledge meta-game)

The most ambitious idea in this doc, and the one that *most strongly
reinforces* the unique-shuffle identity.

> After enough shuffles, the player unlocks **Tells** — hints about the
> next shuffle. "Spades cluster expected", "Royal-Flush adjacency suggests
> a Straight". Each Tell is a permanent unlock costing Chips.

### Why it's worth considering
- Gives the player a sense of mastery the leaderboard doesn't currently
  support.
- Turns "unique shuffles" from a passive counter into something the
  player *interacts with*.
- Implementable as a thin layer over the deck hash (the hash already
  exists for unique tracking).

### Mechanic sketch
A "Tell" is a function that runs on the freshly-shuffled deck *before*
the player clicks shuffle (or in a peek phase). Examples:
- **Suit Detector** — flashes the dominant suit in the first 13 cards.
- **Adjacency Hint** — highlights any 3-of-a-kind clusters before scoring.
- **Run Sniffer** — calls out "a 4-card straight is brewing" if one exists.
- **Royal Whisper** — once per session, fires a chip-purchased "next
  shuffle has a Royal Flush" alarm. Probabilistic, not guaranteed.

### Open questions before building this
- Should Tells fire on every shuffle (informational) or only on demand
  (consumable charges)?
- How do we keep them from *replacing* skill instead of *augmenting* it?
- Do Tells trigger on auto-shuffles? (Probably not — too noisy.)

### Effort estimate
~1 week of design + implementation. Defer until after E (Run Modifiers)
because the modifier system can build on the same "pre-shuffle peek"
hook.

---

## Quick gut ranking by ROI / effort

Refreshed after A and C shipped:

| # | Idea | ROI | Effort | Notes |
|---|------|-----|--------|-------|
| 1 | **F. Set bonuses** | High | 0.5d each | Data exists; pure achievement plumbing |
| 2 | **D. Buy ×N + auto-buy + sort** | High | ~1d | Removes the click-economy bottleneck |
| 3 | **E. Run modifiers** | Very high | ~2d | Biggest play-feel delta per LoC |
| 4 | **H. Run journal + Best-ever badges** | High | ~2d | Lays groundwork for leaderboard storytelling |
| 5 | **G. Weekly bounty + login streak** | Medium | ~2d | Retention layer, needs less than dailies did |
| 6 | **I. Side-bet popover** | Medium | ~1d | Reuses CoinFlip infrastructure |
| 7 | **J. Tells** | Very high | ~1wk | Wait for E to land first |
| 8 | **B. Cash-priced Mastery Track** | Low | ~1d | Mostly redundant with shipped C; revisit only if mid-game lacks sinks |

---

## Cross-cutting concerns to remember when implementing any of these

- **Save compat:** every new state field should be optional in the
  snapshot type and backfilled defensively on load. Follow the pattern
  in `loadConsumables` / `loadChipShop`.
- **Scroll preservation:** any view that re-renders on `change` events
  must snapshot/restore `scrollTop` if it owns its scroll container
  (see the fixes in Sidebar.ts / ShopPanel.ts).
- **Prestige semantics:** decide *per feature* whether it persists
  across angel cash-outs. Cash-priced things reset; meta-progression
  (chips, hand upgrades, login streak, run journal) persists.
- **Event volume:** mass-emitting `change` on a fast tick (combo
  ticker, buff ticker) is fine because we snapshot scroll, but adding
  a new high-frequency listener should still be a deliberate choice.
- **Cosmetic isolation:** the `theme-premium` body-class pattern is
  the right primitive for future cosmetics. Don't bake cosmetics into
  the main game CSS — toggle them via a body class.
