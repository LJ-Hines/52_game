# Online leaderboard

The Hall of Fame tab shows boards shared by every player:

- **Lifetime Earnings** (`stats.lifetimeMoney`, kept across cash-outs)
- **Unique Shuffles** (`shuffleArchive.uniqueCount`)
- **Shared Shuffle Pool**: everyone's unique shuffles added together.
- **The Road to 52!**: that total against every possible deck, as a bar drawn to scale and
  a square per digit of 52! (`src/ui/FactorialRoad.ts`). It reads nothing extra from the server.

Lifetime shuffles (`stats.totalShuffles`) are still sent and stored, but no longer have
a board, because they come out almost the same as unique shuffles.

## How it works

- `netlify/functions/leaderboard.mts` is a Netlify Function at `/api/leaderboard`.
  It stores one small JSON blob per player in Netlify Blobs (store `leaderboard`).
  Nothing to set up: Netlify Blobs is on for every Netlify site.
- `src/game/onlineLeaderboard.ts` posts the player's numbers every ten minutes
  while they change, and also when the game is closed, on a cash-out, when the tab is hidden
  (at most every two minutes) and when the Hall of Fame opens (at most every minute).
  An open Hall of Fame reads the board again every ten minutes. Each call costs Netlify
  credits, so think twice before making any of these more frequent.
- The website uses its own `/api/leaderboard`. The single-file playtest `.html`,
  the `.exe` and `npm run dev` use `https://52factorial.netlify.app`.
  Set `VITE_LEADERBOARD_URL` at build time to point somewhere else.
- `npm run dev` only reads the board, it never posts, so dev cheats stay off it.
- Players are keyed by a hash of their private `clientId`; the board only shows
  that hash, so nobody can post as someone else by reading the board.
- Values can only go up. Netlify deploy previews have a board of their own.

## Milestones

`src/ui/MilestoneParty.ts` reads the board every 10 minutes while the game is on
screen and shows a pop-up when the pool passes 1 million, 10M, 100M, 500M, 1 billion, then every billion after that
(`src/game/milestones.ts`). Each player sees each one once (`milestonesSeen` in the
save), even if they open the game after it happened, once they have 1,000 unique
shuffles of their own.

It also names the three players with the most unique shuffles.

## Weekly recap

`/api/leaderboard/weekly` returns last week's and this week's scores; the maths is in
`netlify/lib/weekly.mts` and the pop-up in `src/ui/WeeklyRecap.ts`.

- **Weeks** turn over on Monday at 10:00 Sydney time (daylight saving included), for everyone.
- **Most unique shuffles**: a player's all-time count minus what it was when their week began,
  so old totals never count. A player the board has never seen counts from their first post.
- **Biggest single run**: the most money one run made during the week. A run that began in an
  earlier week only counts what it earned since Monday. A run that ends keeps its score.
- Scores count in the week they reach the server, so shuffles made offline or while away
  land in the week the player comes back.
- Stored as one blob per player per week (`w/<Monday>/<id>`), which stops changing once the
  week is over.
- Each player sees the recap once per week (`52game:weekly-seen`), whenever they next play,
  once they have 1,000 unique shuffles. It is skipped if nobody scored. The Hall of Fame
  button opens it any time, and shows the week in progress until a first week has finished.
- Stats > Settings > Pop-ups switches this and the shared milestone pop-up off, per device.
- The Back Room previews use made-up scores for the recap and never post.

## Matched shuffles

Now and then a pop-up says that you and another player both dealt a shuffle starting with
the same six cards. The matches are real (`src/game/shuffleMatch.ts`):

- Every half hour the game sends up to 1,000 of the six-card starts it dealt. The function
  keeps each player's newest 5,000 (`s/<id>`).
- `/api/leaderboard/starts` returns up to 20,000 of them, shared evenly between the players
  seen most recently. The game reads it once an hour and looks up every deck it deals.
- There are 14,658,134,400 possible starts, so against 20,000 of them a casino dealing a
  million decks an hour finds about 1.4 an hour, and a small one hardly ever does.
- Netlify credits: a player costs well under 0.01 credits an hour for this. The reply is held for an
  hour by the CDN and the browser, and starts travel with a score post that was going anyway.
- Only decks that are really dealt count, not the ones estimated on big floors or while away.
- The pop-up shows at most once a day per device, never in the first five minutes, and only
  with 1,000 unique shuffles. Stats > Settings > Pop-ups switches it off.

## Why the pool is a sum

A deck has 52! ≈ 8.07 × 10^67 orders. Even a trillion shuffles across all players
gives roughly a 1 in 10^44 chance that any two ever match, so there is nothing to
take off the sum for shuffles two players share. Checking every shuffle against every
other player's would mean storing every deck order ever dealt (billions of rows)
to confirm something that will never happen.

Each player's own count does include made-up repeats, because a number that never misses
looked fake: past a million shuffles, a growing share of new ones isn't counted as unique
(`UNIQUE_CURVE` in `src/game/uniqueShuffle.ts`). Totals from before that change were kept.

## Removing a cheater or a rude name

Scores come from the player's browser, so a determined player can fake them.
To hide someone:

1. In Netlify, Site configuration > Environment variables, add
   `LEADERBOARD_ADMIN_KEY` with a long random value, then redeploy.
2. Find the player's `id` in https://52factorial.netlify.app/api/leaderboard
3. From PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri https://52factorial.netlify.app/api/leaderboard/admin `
  -Headers @{ "x-admin-key" = "YOUR_KEY" } -ContentType "application/json" `
  -Body '{"id":"PLAYER_ID","action":"hide"}'
```

`action` can be `hide` (stays hidden even if they keep playing), `show`, or `delete`.

## Clearing the board

Raise `SEASON` in `netlify/functions/leaderboard.mts` and in
`src/game/onlineLeaderboard.ts` together. The board, the shared pool, the weekly
scores and the six-card starts move to an empty Blobs store
(`leaderboard-<season>`), and posts from games still open on an older version are
ignored. The old store is left alone; delete it in Netlify when nobody needs it.
Season 2 began with the clean slate in PR #76, season 3 with the one in PR #153
(see `src/cleanSlate.ts`).
