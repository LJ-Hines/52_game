# 52Game — Progression Thoughts

> Brainstorm doc. Nothing here is shipped yet — this is the design surface for
> the next sprint(s). Reference for shipped systems: `PROGRESSION_TUNING.md`,
> `PROGRESSION_PROPOSAL.md`, `IDEAS_BACKLOG.md`, `OVERHAUL_NOTES.md`.
>
> Headline pitch: extend the "buy a New Deck" loop indefinitely by
> letting the player **collapse a maxed-out set of lines into a Casino**,
> resetting the line count so they can buy back up again — without
> losing income, achievements, or hand upgrades. Casinos themselves
> become the new collectible meta-currency.

---

## 0. Where the curve hits a wall today

After the v3 tuning (`PROGRESSION_TUNING.md`), the player's pacing looks like:

| Phase | What they buy | Feel |
|---|---|---|
| 0–30 min | Lines 2–6, Turbo, Multi-Hand 1, Auto-Shuffle | Bursty, lots of unlocks |
| 30–90 min | Multi-Hand 2–5, Flush/Straight ×2, Speed 1–2 | Slowing — most shop items maxed |
| 90 min – first prestige | Hand Upgrade tier-ups, chip-shop boosters, save for first cash-out | Idle hum. **The "buy New Deck" loop is dead** — line cap reached. |
| Post-prestige | Angel upgrades, re-buy lines 2–6, then idle again | Diminished — the early excitement isn't replayed because the line cap is the same |

The pain point is that **lines are the most satisfying purchase in the game**
(they visibly add a row to the table and double-and-then-some your income),
but they cap out at ~25–30 total after a few prestige cycles. The mid- and
late-game lose their best dopamine lever. Hand Upgrades fill the income void
but they don't give the same "I'm growing the table" feeling.

The Casino idea solves that.

---

## 1. The Casino — collapsing the table to extend the loop

### Core mechanic

1. Player reaches the cap (proposal: **50 lines**, requires Shuffle Master T10
   so it's a real long-term goal — see §1.3).
2. A new shop item appears: **"Open a Casino"** (high cash + chip cost — see §1.4).
3. Buying it triggers:
   - All 50 current lines collapse into a single **Casino** entry.
   - `state.lines.length` resets to 1 (just the main deck back).
   - The Casino keeps shuffling all 50 of its decks on the normal tick
     (whether manual or auto), so income doesn't fall off a cliff.
   - The player can now buy New Decks 2–50 again — and the cost curve
     resets to base.
4. Each Casino is a permanent unlock: it persists across angel prestige and
   stacks with future Casinos.

### Why this works

- **Replays the best loop.** The "ramp from 1 line to 50" is the most
  satisfying progression beat the game has. Casinos let the player feel it
  every ~2 hours instead of once per save.
- **No income regression.** The Casino keeps its 50 decks. The new "1 line"
  starts on top of existing Casino income, so the player doesn't feel
  punished for grouping.
- **Bridges the gap between prestige and idle.** Currently the only mid-game
  decision is "save for next Speed tier vs angels". Casinos add a third
  pole: "save for next Casino".

### 1.3 Unlock condition options

Three flavours of how the Casino slot appears in the shop:

| Option | Trigger | Pros | Cons |
|---|---|---|---|
| **A** Achievement-gated | Shuffle Master T10 (new tier added, requires ~500K shuffles) | Consistent with existing pattern; trophy-driven | Players who don't open Shuffle Master see no hint until tier 5+ |
| **B** Line-count-gated | First time you own 50 lines | Discoverable: the shop item literally appears next to the New Deck slot | Less narrative payoff — no "you unlocked Casinos" moment |
| **C** Hybrid | Both — line count makes the slot visible (greyed); achievement unlocks it | Best discovery + best narrative | Most complex to communicate |

Recommendation: **Option C**, with the achievement framed as **"Casino Owner"**
(or a new Shuffle Master Tier 5 reward — same achievement, new effect tier).

### 1.4 Cost curve

Buying a Casino should feel like a **major** investment — bigger than any
single line, smaller than an angel cash-out's reward. Proposed structure:

- Cash cost: tied to **sum of line costs for the current 50** times a small
  premium. Roughly speaking the player must pay "what those 50 lines would
  cost again at today's prices" plus a chip tax.
- Chip cost: e.g. 200 chips for Casino #1, scaling 1.6×/casino (350, 560, 900…).
  This makes chip drops feel more meaningful in the late game.

Concrete sketch (using current ECONOMY constants):

```
Casino #1 cash cost  ≈ 1.0× rebuild   →  ~$5–10M (depends on milestone hits)
Casino #1 chip cost  ≈ 200 chips
Casino #2 cash cost  ≈ 0.6× rebuild   →  ~$8–15M
Casino #2 chip cost  ≈ 320 chips
```

Why "rebuild × 1.0" → "rebuild × 0.6" → "rebuild × 0.4": the rebuild cost
itself grows because line costs grow with `linePriceGrowth^49 × milestone^9`
which is astronomical. We *multiply that by a fraction so each new Casino is
within reach* without making the first Casino trivial.

### 1.5 What grouping rewards (besides reopening the loop)

A Casino is more valuable than just "a permanent batch of 50 decks". Each
Casino should give a small permanent buff so the player **feels stronger**
right after buying one:

- **+5% global income per Casino owned** (compounding additively up to 50%
  at 10 casinos — keeps it from spiraling).
- **+1 unique-shuffle hash count per Casino's manual shuffle** (small
  metagame bonus for the leaderboard pillar).
- **One chip per 100 hands the Casino lands** (a passive chip drip,
  so Casinos contribute to the chip economy on their own).

Pick one of these for the MVP; the other two become later expansions.

### 1.6 Visual model

Two modes:

- **Collapsed (default)** — each Casino renders as a single chunky card in
  the Game tab. Card shows: Casino name, deck count (50), aggregated per-shuffle
  payout, a tiny themed icon. Cards stack vertically with the player's
  current "in-progress" lines listed below.
- **Expanded (on click)** — the card grows to show all 50 decks inside,
  laid out as a tight grid. Click the card again to collapse.

Mockup:

```
┌──────────────────────────────────────────────────┐
│ 🏛  CASINO #1 · "Atlantic City"                  │
│     50 decks · 🎯 ~$5.2M / shuffle               │
└──────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────┐
│ 🏛  CASINO #2 · "Macau"                          │
│     50 decks · 🎯 ~$5.8M / shuffle               │
└──────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────┐
│ ♦  Currently building: 3 / 50 lines              │
│                                                  │
│ [ existing line rows here ]                      │
└──────────────────────────────────────────────────┘
```

Each Casino card is colour-tinted to a theme accent (Vegas red, Macau gold,
Monte Carlo blue) so they read as distinct trophies.

---

## 2. Hierarchy beyond a single Casino

If the player can open 1 Casino, they can open N. Where does it end?

### 2.1 Casino → District → Empire

Mirror the 50-decks-per-Casino structure one level up:

| Layer | Contains | Unlock |
|---|---|---|
| **Line** | 52 cards | Cash |
| **Casino** | 50 lines | Shuffle Master T5 + cash + chips |
| **District** | 10 Casinos | Achievement: "Strip Owner" |
| **Empire** | 5 Districts | Achievement: "Mogul" |

Each layer extends the "ramp up from 1, max out, collapse" loop. Districts
keep the loop alive at the 6-month mark; Empires reserve content for the
serious idler.

Designs above Casino are intentionally vague — they're insurance against
running out of content. Lock them behind achievements that don't exist yet,
and add the layers if/when the player base reaches them.

### 2.2 Aside: don't ship past Casino on day one

The MVP is Casino + multi-Casino. Don't ship Districts until the player
data shows people are hitting 5+ Casinos. Otherwise it's design risk for
no marginal player value.

---

## 3. Synergies between Casinos

Once a player owns multiple Casinos, **set bonuses** make them feel like
a collection instead of identical clones.

### 3.1 Suit-specialised Casinos

When a Casino is opened, the player picks a **suit specialty** (♠ / ♥ / ♦ / ♣).
That Casino:
- Pays +25% on flushes of its suit
- Drops +50% extra chips on its-suit straight flushes

So owning all four suits = a complete set. A fifth Casino is "wild" (no
specialty), or unlocks **"Rainbow Casino"** — pays +10% on every suit.

This gives the player a build-defining choice every time they open a Casino.

### 3.2 Casino set bonuses

| Set | Trigger | Reward |
|---|---|---|
| **Royal Pair** | 2 Casinos open | +5% Royal Flush payout |
| **Triple Threat** | 3 Casinos open | +1 hand/line on EVERY Casino's decks |
| **Full House Set** | 4 Casinos open (1 of each suit) | +20% Full House payout, permanent |
| **High Roller** | 5 Casinos open | Unlocks Districts |
| **Dealer's Hand** | 7 Casinos open | +1 wild card slot on the main deck |

Set bonuses survive prestige (they're Casino-level meta).

### 3.3 Themed payouts (cosmetic + small mechanical)

Each Casino has a **theme** that's unlocked by chip-shop or achievement:

- **Vegas** (default) — no modifier, classic look
- **Macau** — pays in chips slightly more often; cosmetic gold + red palette
- **Monte Carlo** — small house edge: 5% of all earnings are "skimmed" but
  permanently boost Casino's per-shuffle output (build-up effect, opt-in)
- **Atlantis** — flushes pay 1.5× but straights pay 0.75× (specialist build)

Themes are picked once per Casino and locked in. Owning all themes is its
own achievement chain.

---

## 4. Interaction with existing systems

| System | Interaction |
|---|---|
| **Angel Prestige** | Casinos survive prestige. Cash, lines-in-progress, Turbo/Speed reset. |
| **Hand Upgrades** | Apply globally — every Casino's decks benefit from the same multiplier rows. |
| **Daily Hands** | Track across all Casinos. Daily progress fills faster with more Casinos = good. |
| **Chip Shop** | New chip sinks: Casino theme unlocks, Casino chip-cost markdown, Casino-specific hand boosters. |
| **Achievements** | New "Casino" sub-group: open first, open 3, open 5, all suits, all themes. |
| **Leaderboards** | New board: "Most Casinos owned" + "Fastest second-Casino build". |
| **Unique-shuffle archive** | Each Casino's lines contribute their own hashes; the archive scales naturally. |

### 4.1 The Multi-Hand subtlety

`shop.handsPerLineTier` is currently global — every line scores the same N
hands per shuffle. With Casinos this stays global, but consider giving each
Casino a **Multi-Hand specialty slot** (one extra hand-per-line, only for
that Casino's decks). Adds tactical choice.

### 4.2 Auto-shuffle interval

The auto-shuffle tick currently shuffles all `state.lines` at once. With
Casinos owning their own deck collections, the tick needs to iterate
**every Casino + the in-progress lines**. Trivial in terms of code — just
a nested loop — but a casino-shuffle is a heavier scoring pass (50 decks
× detect()), so we may want to:
- Spread out per-Casino shuffling across multiple animation frames
  (stagger Casinos by 50ms each so the UI doesn't stutter on the tick).
- Cache the per-shuffle yield estimate for the collapsed card display
  instead of computing it live.

---

## 5. New achievements (proposed Casino sub-group)

| ID | Name | Tiers | Reward |
|---|---|---|---|
| `casino_owner` | "Casino Owner" | [1, 3, 5, 10] | +5/15/30/50% Casino income mult |
| `suit_set` | "All Suits Spread" | [1] | "Full House Set" set bonus enabled |
| `theme_collector` | "Theme Collector" | [2, 5, 10] | Theme picker UI; +1 chip drop per theme |
| `speed_casino` | "Quick Cuts" | [1, 5, 10] | Time-to-second-Casino under N hours |
| `district_opener` | "Strip Owner" | [1, 3] | District layer unlock (see §2.1) |

These slot into the existing `AchievementGroup` enum — would need a new
`'casino'` group on top of `general / hand / flush / moment`.

---

## 6. State model sketch

What new state fields would land in `GameState`:

```ts
/** A grouped Casino — a permanent batch of 50 decks the player collapsed. */
interface Casino {
  id: number;                       // 1-indexed, monotonic
  name: string;                     // "Atlantic City Casino"
  theme: CasinoTheme;               // 'vegas' default; 'macau' / 'monaco' / …
  suitSpecialty: Suit | 'rainbow' | null;
  decks: LineState[];               // 50 entries (frozen at formation)
  formedAt: number;                 // unix ms
  /** Cached "$ per shuffle" for the collapsed card display. Recomputed
   *  on hand-upgrade tier-up or angel prestige. */
  estimatedYield: number;
}

/** Inside GameState: */
casinos: Casino[];                  // [] until first Casino opened
casinoExpandedId: number | null;    // UI: which Casino is currently expanded
```

**Save shape (in `StateSnapshot`)** — optional, backfilled with `[]` on load:

```ts
casinos?: { id, name, theme, suitSpecialty, decks: { cards, lastScore }[], formedAt }[];
```

Standard save-compat pattern: optional field, defensive loader, no version bump
required if added in a new minor.

### 6.1 Migration on add

When this feature ships, existing players have `state.lines.length` up to
30 or whatever their current cap is. They:
- See the existing N lines as their "in-progress" batch.
- Won't see any Casinos in the panel (the array is empty).
- Need to keep buying lines up to 50 to qualify for the first Casino.

If they're already at the cap of their current Shuffle Master tier, raise
their cap to 50 in the migration (extra Shuffle Master tiers added) so they
don't feel stuck.

---

## 7. Adjacent ideas — keeping progress meaningful

The Casino is the headline, but the same design philosophy ("preserve
satisfaction by extending the loop instead of resetting it") opens up a
few smaller features that complement it.

### 7.1 Run journal — already shipped in spirit, surface it

Every angel cash-out should auto-generate a "this run" snapshot:

```
RUN #4
  Duration:        4h 12m
  Shuffles:        24,331
  RFs:             12
  Best hand:       Royal Flush · $890K
  Earned:          $4.2B
  Angels gained:   42
```

Saved to a `state.runJournal: RunSummary[]` array (last 50 trimmed). Visible
on the Stats tab. Doesn't change gameplay; gives the player narrative.

### 7.2 Casino Reward Card (mini-quest on first Casino)

When the player opens their FIRST Casino, fire a one-shot tutorial-modal
narrative: "Atlantic City Casino opens its doors. You've crossed the 50-deck
threshold — welcome to the operator's tier." Then auto-grant:

- A free Premium Theme (chip-shop cosmetic unlocked)
- A "First Casino" framed achievement badge for the HUD

Big celebratory moment for crossing the bar.

### 7.3 Per-Casino chip multiplier

Some endgame casinos could **trade cash for chips** — they pay 50% less cash
but 3× more chips. Lets the player specialise their portfolio for chip-shop
spending after maxing the cash side.

### 7.4 Casino "rest day" mechanic

Once a Casino is open and the player isn't actively buying, the Casino
**slowly accumulates a payout multiplier** that releases on the next manual
shuffle. Caps at 2× after 1 hour. Encourages the "come back and click"
retention pattern without forcing it.

### 7.5 Casino-only achievements that count *manual* shuffles

The existing achievements all count total shuffles (manual + auto). Add
a "Hands-on Owner" branch: manual shuffles per Casino. Rewards combo cap
+1 per Casino at higher tiers — ties Combo Mastery into the Casino layer.

### 7.6 Themed deck-back per Casino

When a Casino is opened, the player picks a deck-back (currently themed
via `theme-premium` body class). Each Casino's expanded view shows its
chosen deck-back. Adds personality without changing balance.

### 7.7 Casino diary

Inside the expanded view of each Casino, a small log of the rarest hands
ever landed in *that* Casino. Persists across prestige. Players collect
"my Vegas casino has hit 8 Royal Flushes" as a brag-worthy stat.

### 7.8 Cross-Casino chains (combo extension)

If the player manually shuffles N Casinos in succession within 1.5s of
each other (the existing combo window), each one in the chain gets a +5%
yield boost. Rewards engaged players for clicking through their portfolio.

### 7.9 Casino Rebirth (deep chip sink)

Late game: Rebirth a Casino for chips → reset all its decks to "fresh
shuffled" and permanently boost its yield by 10%. Per-Casino cap at 5
rebirths. Mirrors the existing Hand Upgrade Row Rebirth, scaled up.

### 7.10 Visiting Casinos (live ops hook)

Once a week, a randomly-rolled "Visiting High Roller" event boosts ONE
of the player's Casinos for 24 hours (+50% yield). Discoverable via the
ticker — no notification spam — encourages players to check the Casino
view daily.

---

## 8. Phased rollout

Don't ship all of §1–§7 at once. Recommended phasing:

### Phase A — MVP (1 sprint, ~3–5 days)
- Casino state model + save persistence
- Shop slot: "Open a Casino" (gated by line count = 50)
- Engine: cascade shuffles across `state.casinos[*].decks` plus `state.lines`
- UI: one collapsed card per Casino in Game tab, expand-on-click
- A single global Casino income mult (+5% per Casino)

### Phase B — Variety (1 sprint, ~3–5 days)
- Casino themes (`'vegas' | 'macau' | 'monaco' | 'atlantis'`)
- Suit-specialty picker on open
- New "casino" achievement group (open first, open 3, all-suits set)
- Cosmetic-only — no new mechanical mults

### Phase C — Depth (1 sprint, ~5–7 days)
- Casino set bonuses (§3.2)
- Casino-specific Multi-Hand slot (§4.1)
- Per-Casino chip multiplier (§7.3)
- Themed deck-backs (§7.6)

### Phase D — Live ops (~ongoing)
- Districts (§2.1)
- Rest day mult (§7.4)
- Visiting High Roller event (§7.10)

---

## 9. Open questions

These need answers before Phase A code starts.

1. **Is 50 the right batch size?** 50 is cinematic (a "full deck" worth of
   decks) but is the build-up exciting or tedious? Smaller (25) builds faster,
   feels less "earned". Bigger (100) feels grindy. Test 50 first, tune later.

2. **What happens to Multi-Hand on group?** Does `handsPerLineTier` reset for
   the in-progress batch? Or carry over forever? Probably carry over —
   re-earning Multi-Hand 1–5 on every Casino would be tedious.

3. **Do existing Hand Upgrade tier multipliers apply to Casino decks?**
   Yes (assumed) — they're global, and gating them per-Casino would create
   confusing math.

4. **How does the manual SHUFFLE button work with N Casinos?** One click =
   all decks shuffle, including all Casinos. With 5 Casinos × 50 decks =
   250 decks → 250 × HandDetector pass = ~50ms of work. Probably fine, but
   benchmark it.

5. **Does the unique-shuffle hash deduplicate across Casinos?**  Probably yes
   — a unique 52-card permutation is unique regardless of which Casino
   produced it. But this means Casinos compete for unique-shuffle progress
   (which is fine — drives more variety).

6. **Where does the "Open a Casino" button live?** Inside the existing Shop
   tab (Cash side, top-of-page), or a new5dedicated tab? Cash shop is fine
   for MVP.

7. **Does the angel-prestige RESET the in-progress lines but KEEP Casinos?**
   Yes — that's the entire point of the meta-layer. Cash/Multi-Hand/Turbo
   reset; Casinos and their decks stay.

8. **Is "Casino" the right name?** Alternatives: "Pit", "Den", "Floor", "Hall",
   "Lounge". Casino is on-theme but visually overloaded with the game's name
   (52!). Test the name in playtesting.

9. **Should buying a Casino consume the in-progress lines (collapsing 50 into
   1 Casino), OR should it spawn a 50-deck Casino on top of the existing
   lines?** The former feels more like the design intent ("you graduate your
   lines into a Casino"); the latter is friendlier (no apparent loss). Pick
   the former — preserving income via the Casino card makes it acceptable.

10. **What's the chip cost of Casino #1?** Above I floated 200. Could be
    100 (cheaper, more accessible) or 500 (a real chip-shop event). Tune
    via the existing sim script.

---

## 10. ROI / effort ranking for the brainstorm above

Refreshed cousin of `IDEAS_BACKLOG.md`'s table:

| # | Idea | ROI | Effort | Notes |
|---|------|-----|--------|-------|
| 1 | **Casino MVP (§1, Phase A)** | Very high | 3–5 days | The whole pitch — biggest play-feel delta since v3 tuning |
| 2 | **Casino set bonuses (§3.2)** | High | 0.5–1 day | Mostly achievement plumbing once §1 ships |
| 3 | **Run journal (§7.1)** | High | 1 day | Pure narrative; no balance risk |
| 4 | **Suit-specialty Casinos (§3.1)** | High | 1 day | Adds first build-defining choice |
| 5 | **Themed Casinos (§3.3)** | Medium | 1.5 days | Mostly CSS + state field |
| 6 | **Casino rebirth (§7.9)** | Medium | 1 day | Reuses Row Rebirth UI pattern |
| 7 | **Visiting High Roller (§7.10)** | Medium | 1 day | Adds a weekly hook |
| 8 | **Districts (§2.1)** | Low (early) | 2–3 days | Don't ship until 5+ Casinos is a real player goal |

---

## 11. Cross-cutting concerns — same as before

When implementing any of the above, the rules from `IDEAS_BACKLOG.md` still
apply verbatim:

- **Save compat:** optional snapshot field + defensive loader.
- **Scroll preservation:** Casino-list view will scroll; snapshot/restore on `change`.
- **Prestige semantics:** Casinos persist across angel cash-outs (this is the
  whole point); in-progress lines + cash reset.
- **Event volume:** the auto-shuffle tick will now iterate `state.casinos[*].decks`
  every interval. Profile this on Phase A — if it's slow, batch the work
  across frames.
- **Cosmetic isolation:** each Casino theme should toggle a body class
  scoped to that Casino's expanded view (e.g., `casino-theme-macau`).

---

## TL;DR

The single biggest play-feel win is **letting the player buy lines forever**
by collapsing batches of 50 into permanent Casino cards. Everything else
in this doc — themes, sets, suit specialties, the Casino → District → Empire
ladder, the Run Journal, rebirths, visiting events — orbits that core
mechanic. Ship the MVP (§1, Phase A) first; the rest is content velocity.
