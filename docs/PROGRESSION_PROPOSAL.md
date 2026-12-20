# 52Game — Progression & Feature Proposal

> Goal restated: an idle/incremental clicker whose **headline pillar** is *unique
> shuffles found* and *player leaderboards*. Cash, lines, auto-shuffle and
> upgrades are the *engine*; the unique-shuffle counter and the leaderboard are
> the *identity*.

This document is a focused review of what we have, what's missing for that
identity to land, and a phased roadmap with concrete suggestions.

---

## 1. What the game is right now (factual)

### Core loop
1. Click **SHUFFLE** → all decks reshuffle simultaneously.
2. Engine slides a 5-card window across each deck, picking up to N hands per
   line (Multi-Hand tier).
3. Score is paid into `cash` and `lifetimeMoney`. Detected hand counts feed
   stats, achievements, and Hand-Upgrade rows.

### Progression layers (already built)

| Layer | Source | Current ceiling |
|---|---|---|
| Lines | `ECONOMY.linePriceBase * 1.88^n × 4.5^(n/5)` | Soft — driven by `maxLines` (Shuffle Master tiers raise it). |
| Multi-Hand | flat 5 tiers, +1 hand/line | Hard cap `handsPerLineUpgradeMaxTier = 5` |
| Auto-shuffle | unlock + 6 speed tiers, floor 250ms | Hard floor |
| Flush/Straight ×2 | one-time | One-shot |
| Royal Flush Charm | stackable charges | Cost 1.35× per buy |
| Hand Upgrades | 12 rows × `1.25× value / 1.5× target` per tier | **Unbounded** — current passive growth engine |
| Angel Prestige | 3 tracks (marketing/operations/velocity) | `marketing` 80, `operations` 50, `velocity` 25 |
| Achievements | 11 defs, mostly tier-based | All cap at tier ≤5 |

### What's already very good
- **Hand Upgrades** are the perfect *late-game* engine — unbounded, satisfying tier-up bursts, ~12 rows so the "next tier" is always visible.
- **Angel Prestige sqrt curve** is a sensible meta layer.
- **Multi-Hand × Lines × Hand-Upgrades** is a healthy 3-axis multiplicative growth pattern.

### What's currently weak (pre-leaderboard)
- **No unique-shuffle tracking** anywhere. The detector sees each shuffle, scores it, then forgets it. This is the centerpiece feature you described — it doesn't exist yet.
- **No persistent player identity.** Saves are `localStorage`-only; no profile, no remote anything.
- **No leaderboard surface** in UI or backend.
- Achievement design is "earn N hands" — fine fuel, but doesn't celebrate **rare events** (which is the soul of a "unique shuffles" game).
- Manual click feels under-rewarded once auto-shuffle is on (most idle games have a click bonus / combo to keep manual viable).
- No daily / weekly / event hooks → no reason to come back at a fixed cadence.

---

## 2. Headline pillar — Unique Shuffles Tracker

This is *the* feature that makes the game interesting at parties / showcases.
Build it as a first-class system.

### 2.1 What counts as a "unique shuffle"?

Pick a definition, ship it, version it. Recommended:

> A canonical **52-card permutation** of *Line 1 only* (the "Main" deck), encoded
> as a 64-bit Zobrist-style hash + the human-readable card sequence, recorded
> the first time that exact ordering is observed across all players.

Reasons:
- Line 1 is the "main" deck the player thinks of as "their hand".
- 52! permutations means *every* shuffle is essentially a global first — that's
  the magic / marketing copy: "You just made a deck order that has literally
  never existed in this universe."
- Hashing the deck order is O(52) and trivial to dedupe.

You'd track:

```ts
interface ShuffleRecord {
  hash: string;           // 16 hex chars (BigInt hash of the deck order)
  permutation: string;    // "AS,2H,9D,..." — full ordering, the trophy
  scored: number;         // line-1 score on this shuffle
  bestHand: HandType;     // top hand on this shuffle
  ts: number;             // unix ms when first observed
  ownerId: string | null; // null = local-only / anonymous
}
```

### 2.2 Local tracking (Phase A — no backend)

Even before any leaderboard exists, ship local tracking immediately:

- `state.shuffleArchive: { totalUniqueLocal, lastN: ShuffleRecord[] }`
  (cap last N at 1000 to bound storage; total count is unbounded).
- New view: **"Archive"** tab — gallery of *your* most recent / best / rarest
  shuffles. Click a card to see the full 52-card layout rendered as a fan.
- Stats integration: the existing "Recent Hands" list already gives a feed.
  Now the player can **bookmark a shuffle** so it persists and can be
  showcased in the Pinned slot like an achievement.

This alone gives the game a unique character even without a server.

### 2.3 Leaderboard tracking (Phase B — minimal backend)

You already have `shuffle-game/server/server.js` from the legacy project. Two
viable paths:

**(a) Stateless leaderboards (cheapest):** a tiny Cloudflare-Workers/Vercel-Edge
function that accepts:
```
POST /api/shuffle  { hash, score, owner, sig }
GET  /api/leaderboard?kind=lifetime
```
Backed by a single KV/Upstash table. No DB ops, no schema migrations. Good for
beta showcase.

**(b) Slightly fancier:** Supabase / Postgres with RLS. Adds account/profile
tables and the ability to host a "Hall of Firsts" (first player ever to land
each unique permutation — gameable but legendary if rare hands).

Either path: keep client trust low. The client must **not** be the source of
truth for "I scored $1B". For beta, a shared HMAC secret + timestamp +
deduplication key is fine; mark scores `unverified` until a server-side replay
exists.

### 2.4 What to put on the leaderboard

Don't just rank "lifetime money" — that's a treadmill anyone with auto-shuffle
wins. Mix in identity-specific boards:

| Board | What | Why it matters |
|---|---|---|
| **Lifetime $** | classic | Idle-game classic. |
| **Unique shuffles found** | distinct count | The headline pillar. Anti-grind: only Line 1, only manual shuffles count. |
| **Rarest hand of the week** | best `bestHand` per player this ISO week | Resets weekly → fresh competition. |
| **First-ever** | one row per legendary hand (Royal Flush per suit etc.) | Permanent bragging rights. |
| **Speed-to-N** | time-to-1M, time-to-first-RF (per run) | New-player on-ramp. |

Every one of these is a different reason to play.

---

## 3. Progression gaps & suggested fixes

### 3.1 Manual-click feels dead in late game

Add a **Combo Multiplier** to manual shuffles only:

- Two manual shuffles within 1.5s = ×1.05; up to ×3 at 20-chain.
- Resets if `>1.5s` elapse OR if you switch tabs.
- Auto-shuffle ticks **don't** affect or benefit from the combo.

This restores the click-to-play loop and gives speedrunners something to do.

### 3.2 No reason to log in tomorrow

Add **Daily Hands** — three rotating one-day objectives:

| Example | Reward |
|---|---|
| Land 50 Two Pairs today | $X cash bonus |
| Find a Flush in every suit today | 1 RF Charm |
| Earn $Y in a single shuffle | unique cosmetic / "Daily Crown" |

Cheap to implement, generates a daily login spike, prints data we can show on
the leaderboard.

### 3.3 No mid-game prestige decision

`Angel Prestige` is good but binary — one button, one curve. Add a
**Specialist Tree** at the angel level:

```
            [Houseguest]   (incomeMult)
                 │
   [Floorwalker] [Card Shark] [Statistician]
       │             │              │
  ─ +5% all     ─ +25% one      ─ Reduces RF
                  hand row         charm cost
```

Three "branches" picked at first cash-out; ~6 nodes per branch; respeccable for
a small angel cost. Gives players a build identity to talk about.

### 3.4 Deck variants (long tail content)

Once unique-shuffle tracking exists, **deck variants** become trivial to add and
multiply the fun:

- **Short Deck** (32-card, no 2-6) — different odds, smaller permutation space.
- **Two-Deck** (104 cards) — more flushes / four-of-a-kinds.
- **Wild Deck** (jokers) — exotic hand detection branch.

Each variant gets its own leaderboard slice, its own unique-shuffle archive,
and its own pricing (cost adjusts to expected payout).

### 3.5 Achievements: add the "rare moment" bucket

Current achievements are all monotonic counters. Add a new flavor: **Moments**.

| Moment | Trigger |
|---|---|
| "Pocket Aces" | Manual shuffle yields 4 Aces in line 1 |
| "Mirror Match" | Two lines score the same exact hand on the same shuffle |
| "Mirror, Mirror" | Two adjacent lines have identical 52-card orderings (vanishingly rare; print money) |
| "Royale With Cheese" | Land a Royal Flush within 5s of a previous one |
| "All Suited" | A shuffle where Line 1 contains all 13 cards of one suit in the first 13 positions |
| "Sevens Eleven" | Score $7,777,777 in a single shuffle |

These are rare, share-worthy, and **drive screenshots** — exactly what you want
for a leaderboard-driven game showcase.

### 3.6 Polish the late-game ceiling

The Hand Upgrades engine is unbounded but `1.25^tier` against a `1.5^tier`
target means progress slows fast. Add:

- **Prestige multiplier on Hand Upgrades** (angels can buy a small "all rows
  fill +5%" node).
- **Synergy bonuses**: every 5 tiers across all rows = global ×1.1.
- **Rebirth node**: at angel cost N, *reset* one row's tier in exchange for a
  larger permanent multiplier. Adds optimization minigame.

---

## 4. Backend / leaderboard design (concrete)

### 4.1 Identity

- Anonymous-first: on first run, generate a `clientId` (UUID) + a friendly
  display name like `Shuffler-7K2A`. Store both locally.
- Optional sign-in (email magic link, Discord OAuth) to **claim** a
  `clientId` so players can play across devices and get a stable name.
- All scores are written under `clientId` first, attributed to the account on
  claim.

### 4.2 Anti-cheat (beta-grade)

Don't try to be perfect; aim to make casual cheating annoying:

- HMAC every submission with a key fetched at session start (rotates per session).
- Send the `(prevHash, prevScore, currentDelta)` chain so the server can
  reject impossible jumps (e.g. $0 → $1B in one POST).
- Top-N leaderboards do a server-side "replay sanity": given the player's
  declared upgrade state, is this score within 3× of the analytic max?
- Mark unverified scores with a small icon; verified-replay icon for ones we've
  re-simulated.

### 4.3 What to ship for showcase week

Minimum viable leaderboard:

1. `POST /api/score` (HMAC, dedup by `(clientId, runId)`).
2. `GET /api/top?board=lifetime|weekly|unique&limit=100`.
3. `GET /api/me` → your rank on each board.
4. UI: a new **Leaderboard** tab with the 4 boards above, refresh every 30s.

That's it. Don't build profiles, comments, friends — those are post-beta.

---

## 5. UX/UI gaps surfaced by the new pillar

- **Pinned achievement** in the header should support pinning a *shuffle* too,
  not just an achievement. The slot becomes "pin anything you want to flex."
- **Manual-shuffle button** should display the manual-shuffle combo
  multiplier overlaid (×1.4 → ×1.6 → … fades when you stop clicking).
- **Title screen** should show your global rank if signed-in; otherwise a
  "join the leaderboard" call to action.
- **Stats** should grow a "Your bests" panel: best hand seen, best single-shuffle
  score, longest combo, day-streak.
- **News ticker** should pull from a real feed: "PlayerX just landed their 50th
  Royal Flush." This is essentially free social proof and we already have the
  ticker UI.

---

## 6. Phased plan

### Phase 1 — Identity & local archive (1–2 days)
- Add `shuffleArchive` to state.
- Hash the deck order on every Line 1 shuffle.
- Build the **Archive tab** + ability to bookmark a shuffle.
- Emit "first manual RF / first SF / first FH" moments as toasts.

### Phase 2 — Replayability (2–3 days)
- Manual-click combo multiplier.
- Daily Hands system (rotating objectives).
- "Moments" achievement bucket (the rare-event ones).
- Header pin-anything refactor.

### Phase 3 — Leaderboard MVP (3–5 days)
- Identity + clientId + optional sign-in.
- Tiny Edge backend (Workers/Vercel) with KV/Upstash.
- 4 boards: lifetime, weekly rare hand, unique-shuffles, speedrun-to-1M.
- Leaderboard tab in UI.
- News-ticker plumbing pulls from `/api/recent-events`.

### Phase 4 — Variants & specialists (1–2 weeks)
- Specialist Tree (3 angel branches).
- Short Deck / Two-Deck variants.
- Per-variant leaderboards.
- Synergy & rebirth nodes for Hand Upgrades.

### Phase 5 — Live ops (ongoing)
- Weekly events ("Hearts week — Heart flushes pay 3×").
- Seasonal cosmetic skins (card backs, table felts) earned by archive milestones.
- Tournaments: 24-hour windows where everyone races to top a target board.

---

## 7. Quick wins I'd do this week regardless of phase

1. **Hash + count unique Line 1 shuffles locally**. Add a `Unique: 1,234` stat
   to the header next to Cash. It costs ~30 lines of code and gives the game
   its identity overnight.
2. **Manual-click combo**. A 2× ceiling, 1.5s timeout window. Tiny addition,
   noticeable feel improvement.
3. **Pin a shuffle** in addition to pin-an-achievement. The HUD becomes a
   trophy case for your favorite deck order.
4. **"Rarity Moments"**: celebrate the rare events (4 of a kind, RF) with a
   bigger toast + auto-bookmark in the archive.
5. **Trim the Achievement tab** down to active goals + completed; show
   completed ones in a collapsed "trophies" footer. The list is going to grow
   fast as we add Moments.

These five together = the fastest path to "this is a leaderboard game" without
needing any server work yet.

---

## 8. Open questions before we start coding

1. **Backend hosting?** Cloudflare Workers + KV is cheapest; Supabase is more
   "full" but has cold-starts. Pick before Phase 3.
2. **Sign-in mandatory or optional?** Optional is friendlier for showcase; but
   anonymous boards get griefed.
3. **Anti-cheat appetite?** HMAC + heuristics will catch 95%. Full replay
   verification is much more work.
4. **Variant priority?** Short Deck adds depth fastest; Wild Deck adds the
   most marketing copy.
5. **Manual-only unique-shuffle tracking, or all shuffles?** I lean *manual
   only* because (a) 250ms auto-shuffle would saturate the archive instantly,
   (b) it gives a reason to click.

Pick answers to these and the next sprint becomes very concrete.
