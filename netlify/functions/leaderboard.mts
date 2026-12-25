/**
 * Online leaderboard — a Netlify Function backed by Netlify Blobs.
 *
 *   GET  /api/leaderboard          → every visible player + shared totals
 *   GET  /api/leaderboard/weekly   → last week's and this week's scores
 *   GET  /api/leaderboard/starts   → a sample of the six-card starts players dealt
 *   POST /api/leaderboard          → submit { season, clientId, name, lifetime, shuffles, unique, run, runStart, starts }
 *   POST /api/leaderboard/admin    → { id, action: 'hide' | 'show' | 'delete' }
 *                                     with header  x-admin-key: <LEADERBOARD_ADMIN_KEY>
 *
 * Storage: one blob per player in the "leaderboard" store, keyed by a public
 * id (a SHA-256 of the player's private clientId). The clientId never leaves
 * the server, so nobody can read another player's id off the board and post
 * as them. Weekly scores (lib/weekly.mts) are one more blob per player per
 * week, and six-card starts (lib/starts.mts) one per player. Deploy previews
 * have a store of their own, so testing stays off the board.
 *
 * To clear everything, raise SEASON here and in src/game/onlineLeaderboard.ts:
 * the board moves to an empty store, and games still open on the version
 * before can't send their old scores back. The old store is left as it was.
 *
 * Scores come from the player's browser, so they can be faked. The checks
 * below only stop junk and accidental drops (values can never go down);
 * the admin endpoint is there to hide anyone who cheats.
 */
import { getStore } from '@netlify/blobs';
import { addStarts, shareStarts, type StartsRow } from '../lib/starts.mts';
import { scoreWeek, weekAt, type Week, type WeekRow } from '../lib/weekly.mts';

const SEASON = 2;
const STORE = `leaderboard-${SEASON}`;
const MAX_BODY = 8_000;
const MAX_VALUE = 1e300;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PlayerRow {
  id: string;
  name: string;
  lifetime: number;
  shuffles: number;
  unique: number;
  /** Money made by the current run, and when it began (newer game versions). */
  run?: number;
  runStart?: number;
  /** Unix ms of the first and the latest submission. */
  first: number;
  ts: number;
  hidden?: boolean;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, x-admin-key',
  'access-control-max-age': '86400',
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS, ...extra },
  });
}

export async function publicId(clientId: string): Promise<string> {
  const bytes = new TextEncoder().encode('52game-lb:' + clientId.toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Same rule as the game's sanitizeName, plus a fallback. */
export function cleanName(raw: unknown): string {
  const s = String(raw ?? '').trim().slice(0, 20).replace(/[^A-Za-z0-9 _.\-]/g, '').trim();
  return s || 'Shuffler';
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number.NaN;
  if (!Number.isFinite(n) || n < 0 || n > MAX_VALUE) return null;
  return n;
}

async function readRows<T>(store: ReturnType<typeof getStore>, prefix: string): Promise<T[]> {
  const { blobs } = await store.list({ prefix });
  const rows = await Promise.all(blobs.map((b) => store.get(b.key, { type: 'json' }) as Promise<T | null>));
  return rows.filter((r) => !!r) as T[];
}

/** Where a week's blobs live. */
const weekPrefix = (week: Week): string => `w/${week.key}/`;

async function handleWeekly(store: ReturnType<typeof getStore>): Promise<Response> {
  const now = Date.now();
  const current = weekAt(now);
  const last = weekAt(current.start - 1);
  const [players, ...weeks] = await Promise.all([
    readRows<PlayerRow>(store, 'p/'),
    ...[current, last].map((w) => readRows<WeekRow>(store, weekPrefix(w))),
  ]);
  // Names (and who is hidden) come from the main board, so a rename or a
  // hide applies to past weeks too.
  const shown = new Map(players.filter((p) => !p.hidden).map((p) => [p.id, p.name]));
  const board = (week: Week, rows: WeekRow[]) => ({
    ...week,
    players: rows
      .filter((r) => shown.has(r.id) && (r.unique > 0 || r.run > 0))
      .map((r) => ({ id: r.id, name: shown.get(r.id)!, unique: r.unique, run: r.run, ts: r.ts })),
  });
  return json({ at: now, current: board(current, weeks[0]!), last: board(last, weeks[1]!) }, 200, CDN_CACHE);
}

/** Where the six-card starts live. */
const STARTS_PREFIX = 's/';

async function handleStarts(store: ReturnType<typeof getStore>): Promise<Response> {
  const [players, rows] = await Promise.all([
    readRows<PlayerRow>(store, 'p/'),
    readRows<StartsRow>(store, STARTS_PREFIX),
  ]);
  const shown = new Map(players.filter((p) => !p.hidden).map((p) => [p.id, p.name]));
  return json({ players: shareStarts(rows, shown) }, 200, {
    // Hour-old starts match just as well, and each run and download costs credits.
    'cache-control': 'public, max-age=3600',
    'netlify-cdn-cache-control': 'public, s-maxage=3600, stale-while-revalidate=3600',
  });
}

// Let Netlify's CDN hold the board for a few seconds so a crowd of
// open Hall of Fame tabs doesn't re-read every blob.
const CDN_CACHE = { 'netlify-cdn-cache-control': 'public, s-maxage=10, stale-while-revalidate=20' };

async function handleGet(store: ReturnType<typeof getStore>): Promise<Response> {
  const rows = (await readRows<PlayerRow>(store, 'p/')).filter((r) => !r.hidden);
  const totals = rows.reduce(
    (t, r) => ({
      players: t.players + 1,
      lifetime: t.lifetime + r.lifetime,
      shuffles: t.shuffles + r.shuffles,
      unique: t.unique + r.unique,
    }),
    { players: 0, lifetime: 0, shuffles: 0, unique: 0 },
  );
  const players = rows.map(({ id, name, lifetime, shuffles, unique, ts }) => ({ id, name, lifetime, shuffles, unique, ts }));
  return json({ players, totals, at: Date.now() }, 200, CDN_CACHE);
}

async function handlePost(req: Request, store: ReturnType<typeof getStore>): Promise<Response> {
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: 'too large' }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  // A game from before the board was cleared. Answered as if it had worked, or
  // it would try again every minute.
  if (body.season !== SEASON) return json({ ok: true });
  const clientId = typeof body.clientId === 'string' ? body.clientId : '';
  if (!UUID_RE.test(clientId)) return json({ error: 'bad clientId' }, 400);
  const lifetime = num(body.lifetime);
  const shuffles = num(body.shuffles);
  const unique = num(body.unique);
  if (lifetime === null || shuffles === null || unique === null) return json({ error: 'bad values' }, 400);
  // Older copies of the game don't send these two.
  const run = num(body.run) ?? undefined;
  const runStart = num(body.runStart) ?? undefined;

  const id = await publicId(clientId);
  const key = `p/${id}`;
  const now = Date.now();
  const week = weekAt(now);
  const weekKey = weekPrefix(week) + id;
  const [prev, prevWeek] = await Promise.all([
    store.get(key, { type: 'json' }) as Promise<PlayerRow | null>,
    store.get(weekKey, { type: 'json' }) as Promise<WeekRow | null>,
  ]);
  const row: PlayerRow = {
    id,
    name: cleanName(body.name),
    // Lifetime stats never go down, so a stale tab or an old save can't
    // pull a player's numbers back.
    lifetime: Math.max(prev?.lifetime ?? 0, lifetime),
    shuffles: Math.floor(Math.max(prev?.shuffles ?? 0, shuffles)),
    unique: Math.floor(Math.max(prev?.unique ?? 0, unique)),
    run: run ?? prev?.run,
    runStart: runStart ?? prev?.runStart,
    first: prev?.first ?? now,
    ts: now,
    ...(prev?.hidden ? { hidden: true } : {}),
  };
  // Every unique shuffle is also a shuffle.
  if (row.unique > row.shuffles) row.unique = row.shuffles;
  const weekRow = scoreWeek(id, week, prevWeek, prev, { unique: row.unique, run, runStart }, now);
  await Promise.all([store.setJSON(key, row), store.setJSON(weekKey, weekRow)]);
  if (body.starts !== undefined) {
    const startsKey = STARTS_PREFIX + id;
    const added = addStarts(id, (await store.get(startsKey, { type: 'json' })) as StartsRow | null, body.starts, now);
    if (added) await store.setJSON(startsKey, added);
  }
  return json({ ok: true, id });
}

async function handleAdmin(req: Request, store: ReturnType<typeof getStore>): Promise<Response> {
  const want = process.env.LEADERBOARD_ADMIN_KEY ?? '';
  if (!want || req.headers.get('x-admin-key') !== want) return json({ error: 'forbidden' }, 403);
  let body: { id?: unknown; action?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const id = typeof body.id === 'string' && /^[0-9a-f]{16}$/.test(body.id) ? body.id : '';
  if (!id) return json({ error: 'bad id' }, 400);
  const key = `p/${id}`;
  if (body.action === 'delete') {
    await store.delete(key);
    return json({ ok: true, deleted: id });
  }
  const prev = (await store.get(key, { type: 'json' })) as PlayerRow | null;
  if (!prev) return json({ error: 'not found' }, 404);
  if (body.action === 'hide') prev.hidden = true;
  else if (body.action === 'show') delete prev.hidden;
  else return json({ error: 'action must be hide, show or delete' }, 400);
  await store.setJSON(key, prev);
  return json({ ok: true, id, hidden: !!prev.hidden });
}

/** The part of Netlify's function context used here. */
interface FnContext { deploy?: { context?: string } }

export default async (req: Request, context?: FnContext): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  // Preview addresses look like deploy-preview-12--52factorial.netlify.app.
  const preview = (context?.deploy?.context ?? 'production') !== 'production' || url.hostname.includes('--');
  const store = getStore(preview ? `${STORE}-preview` : STORE);
  try {
    if (path.endsWith('/admin')) {
      return req.method === 'POST' ? await handleAdmin(req, store) : json({ error: 'method' }, 405);
    }
    if (path.endsWith('/weekly')) {
      return req.method === 'GET' ? await handleWeekly(store) : json({ error: 'method' }, 405);
    }
    if (path.endsWith('/starts')) {
      return req.method === 'GET' ? await handleStarts(store) : json({ error: 'method' }, 405);
    }
    if (req.method === 'GET') return await handleGet(store);
    if (req.method === 'POST') return await handlePost(req, store);
    return json({ error: 'method' }, 405);
  } catch (err) {
    console.error('[leaderboard]', err);
    return json({ error: 'server error' }, 500);
  }
};

export const config = {
  path: ['/api/leaderboard', '/api/leaderboard/weekly', '/api/leaderboard/starts', '/api/leaderboard/admin'],
};
