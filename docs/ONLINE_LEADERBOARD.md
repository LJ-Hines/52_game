# Online leaderboard

The Hall of Fame tab shows boards shared by every player:

- **Lifetime Earnings** (`stats.lifetimeMoney`, kept across cash-outs)
- **Unique Shuffles** (`shuffleArchive.uniqueCount`)
- **Shared Shuffle Pool**: everyone's unique shuffles added together.

Lifetime shuffles (`stats.totalShuffles`) are still sent and stored, but no longer have
a board, because they come out almost the same as unique shuffles.

## How it works

- `netlify/functions/leaderboard.mts` is a Netlify Function at `/api/leaderboard`.
  It stores one small JSON blob per player in Netlify Blobs (store `leaderboard`).
  Nothing to set up: Netlify Blobs is on for every Netlify site.
- `src/game/onlineLeaderboard.ts` posts the player's numbers at most once a minute,
  again when the tab is hidden or closed, and when the Hall of Fame tab opens.
- The website uses its own `/api/leaderboard`. The single-file playtest `.html`,
  the `.exe` and `npm run dev` use `https://52factorial.netlify.app`.
  Set `VITE_LEADERBOARD_URL` at build time to point somewhere else.
- `npm run dev` only reads the board, it never posts, so dev cheats stay off it.
- Players are keyed by a hash of their private `clientId`; the board only shows
  that hash, so nobody can post as someone else by reading the board.
- Values can only go up. Netlify deploy previews share the same board.

## Milestones

`src/ui/MilestoneParty.ts` reads the board every 10 minutes while the game is on
screen and shows a pop-up when the pool passes 1 million, then 5M, 10M, 50M and so on
(`src/game/milestones.ts`). Each player sees each one once (`milestonesSeen` in the
save), even if they open the game after it happened, once they have 1,000 unique
shuffles of their own.

## Why the pool is a sum

A deck has 52! ≈ 8.07 × 10^67 orders. Even a trillion shuffles across all players
gives roughly a 1 in 10^44 chance that any two ever match, so adding up each
player's unique count is exact in practice. Checking every shuffle against every
other player's would mean storing every deck order ever dealt (billions of rows)
to confirm something that will never happen.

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
