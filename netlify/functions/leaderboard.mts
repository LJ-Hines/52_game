/**
 * Online leaderboard — a Netlify Function backed by Netlify Blobs.
 *
 *   GET  /api/leaderboard          → every visible player + shared totals
 *   POST /api/leaderboard          → submit { clientId, name, lifetime, shuffles, unique }
 *   POST /api/leaderboard/admin    → { id, action: 'hide' | 'show' | 'delete' }
 *                                     with header  x-admin-key: <LEADERBOARD_ADMIN_KEY>
 *
 * Storage: one blob per player in the "leaderboard" store, keyed by a public
 * id (a SHA-256 of the player's private clientId). The clientId never leaves
 * the server, so nobody can read another player's id off the board and post
 * as them.
 *
 * Scores come from the player's browser, so they can be faked. The checks
 * below only stop junk and accidental drops (values can never go down);
 * the admin endpoint is there to hide anyone who cheats.
 */
import { getStore } from '@netlify/blobs';

const STORE = 'leaderboard';
const MAX_BODY = 2_000;
const MAX_VALUE = 1e300;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PlayerRow {
  id: string;
  name: string;
  lifetime: number;
  shuffles: number;
  unique: number;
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

async function readAll(store: ReturnType<typeof getStore>): Promise<PlayerRow[]> {
  const { blobs } = await store.list({ prefix: 'p/' });
  const rows = await Promise.all(
    blobs.map((b) => store.get(b.key, { type: 'json' }) as Promise<PlayerRow | null>),
  );
  return rows.filter((r): r is PlayerRow => !!r);
}

async function handleGet(store: ReturnType<typeof getStore>): Promise<Response> {
  const rows = (await readAll(store)).filter((r) => !r.hidden);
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
  // Let Netlify's CDN hold the board for a few seconds so a crowd of
  // open Hall of Fame tabs doesn't re-read every blob.
  return json({ players, totals, at: Date.now() }, 200, {
    'netlify-cdn-cache-control': 'public, s-maxage=10, stale-while-revalidate=20',
  });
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
  const clientId = typeof body.clientId === 'string' ? body.clientId : '';
  if (!UUID_RE.test(clientId)) return json({ error: 'bad clientId' }, 400);
  const lifetime = num(body.lifetime);
  const shuffles = num(body.shuffles);
  const unique = num(body.unique);
  if (lifetime === null || shuffles === null || unique === null) return json({ error: 'bad values' }, 400);

  const id = await publicId(clientId);
  const key = `p/${id}`;
  const prev = (await store.get(key, { type: 'json' })) as PlayerRow | null;
  const now = Date.now();
  const row: PlayerRow = {
    id,
    name: cleanName(body.name),
    // Lifetime stats never go down, so a stale tab or an old save can't
    // pull a player's numbers back.
    lifetime: Math.max(prev?.lifetime ?? 0, lifetime),
    shuffles: Math.floor(Math.max(prev?.shuffles ?? 0, shuffles)),
    unique: Math.floor(Math.max(prev?.unique ?? 0, unique)),
    first: prev?.first ?? now,
    ts: now,
    ...(prev?.hidden ? { hidden: true } : {}),
  };
  // Every unique shuffle is also a shuffle.
  if (row.unique > row.shuffles) row.unique = row.shuffles;
  await store.setJSON(key, row);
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

export default async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const store = getStore(STORE);
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  try {
    if (path.endsWith('/admin')) {
      return req.method === 'POST' ? await handleAdmin(req, store) : json({ error: 'method' }, 405);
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
  path: ['/api/leaderboard', '/api/leaderboard/admin'],
};
