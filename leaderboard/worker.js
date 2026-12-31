// Cloudflare Worker for acerewards.net.
// Serves the leaderboard page with the current standings already inside it (no extra request
// before the board can draw), plus small JSON endpoints the page refreshes from:
//   /data/leaderboard.json  this month's top 10 from the Rainbet affiliate API (5 min cache)
//   /data/history.json      top 3 of the last 3 finished months (6 h cache)
//   /data/live.json         whether Ace Prodigy is live on Kick (1 min cache)
//   /overlay                OBS browser-source overlay (see overlay.html)
//   /c/<CONTROL_PIN>        private phone link to set the stream's Spent / Won boxes
//   /data/session.json      current Spent / Won, stored in the SessionStore Durable Object
// Secrets: RAINBET_API_KEY (required); CONTROL_PIN (for /control); KICK_CLIENT_ID + KICK_CLIENT_SECRET (optional, official Kick API).
// Usernames are masked here, before anything leaves the Worker.
import PAGE from './index.html';
import OVERLAY from './overlay.html';
import CONTROL from './control.html';
import FONT from './inter.woff2';
import OG from './og.jpg';

const SITE = 'https://acerewards.net';
const RAINBET_API = 'https://services.rainbet.com/v1/external/affiliates';
const KICK_SLUG = 'aceprodigy';
const PRIZES = [300, 200, 100];
const TOP_N = 10;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'SAMEORIGIN',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const monthOf = (y, m) => {
  const start = new Date(Date.UTC(y, m, 1));
  const end = new Date(Date.UTC(y, m + 1, 1));
  return { start, end, lastDay: new Date(end - 864e5) };
};

// The first board launched Dec 31, 2026 and runs through the end of January 2027.
// After that every board is one calendar month.
const FIRST_BOARD = { y: 2027, m: 0, start: Date.UTC(2026, 11, 31) };
const boardFor = (y, m) => {
  const p = monthOf(y, m);
  if (y === FIRST_BOARD.y && m === FIRST_BOARD.m) p.start = new Date(FIRST_BOARD.start);
  return p;
};
const currentBoard = (now) => (now < Date.UTC(FIRST_BOARD.y, FIRST_BOARD.m, 1)
  ? boardFor(FIRST_BOARD.y, FIRST_BOARD.m)
  : boardFor(now.getUTCFullYear(), now.getUTCMonth()));
const CACHE_VERSION = '2';

function mask(name) {
  const s = String(name || '').trim();
  if (s.length <= 2) return s.slice(0, 1) + '*';
  return s.slice(0, 2) + '*'.repeat(Math.min(5, s.length - 3)) + s.slice(-1);
}
const toNumber = (v) => Number(String(v ?? '').replace(/[$,\s]/g, '')) || 0;

async function rainbet(env, { start, lastDay }, limit) {
  const url = new URL(env.RAINBET_API_URL || RAINBET_API);
  url.searchParams.set('start_at', ymd(start));
  url.searchParams.set('end_at', ymd(lastDay));
  url.searchParams.set('key', env.RAINBET_API_KEY);
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Rainbet API HTTP ${res.status}`);
  const body = await res.json();
  const list = Array.isArray(body) ? body : body.affiliates || body.data || [];
  return list
    .map((u) => ({ username: u.username || u.name || '', wagered: toNumber(u.wagered_amount ?? u.wagered) }))
    .filter((e) => e.username && e.wagered > 0)
    .sort((a, b) => b.wagered - a.wagered)
    .slice(0, limit)
    .map((e) => ({ username: mask(e.username), wagered: Math.round(e.wagered * 100) / 100 }));
}

async function standings(env) {
  const p = currentBoard(new Date());
  return {
    period_start: p.start.toISOString(),
    period_end: p.end.toISOString(),
    updated_at: new Date().toISOString(),
    source: 'rainbet-api',
    entries: await rainbet(env, p, TOP_N),
  };
}

async function history(env) {
  const now = new Date();
  const cur = currentBoard(now);
  const firstMonth = Date.UTC(FIRST_BOARD.y, FIRST_BOARD.m, 1);
  const boards = [1, 2, 3]
    .map((back) => boardFor(cur.lastDay.getUTCFullYear(), cur.lastDay.getUTCMonth() - back))
    .filter((p) => p.lastDay >= firstMonth); // no boards before launch
  const months = await Promise.all(boards.map(async (p) => {
    const top = await rainbet(env, p, PRIZES.length);
    return {
      label: `${MONTHS[p.lastDay.getUTCMonth()]} ${p.lastDay.getUTCFullYear()}`,
      start: ymd(p.start),
      winners: top.map((w, i) => ({ ...w, prize: PRIZES[i] })),
    };
  }));
  return { updated_at: new Date().toISOString(), months };
}

async function kickStatus(env) {
  const slug = env.KICK_SLUG || KICK_SLUG;
  try {
    if (env.KICK_CLIENT_ID && env.KICK_CLIENT_SECRET) {
      const t = await fetch('https://id.kick.com/oauth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.KICK_CLIENT_ID, client_secret: env.KICK_CLIENT_SECRET }),
      });
      if (!t.ok) throw new Error(`Kick token HTTP ${t.status}`);
      const { access_token } = await t.json();
      const r = await fetch(`https://api.kick.com/public/v1/channels?slug=${slug}`, {
        headers: { Authorization: `Bearer ${access_token}`, Accept: 'application/json' },
      });
      if (!r.ok) throw new Error(`Kick API HTTP ${r.status}`);
      const c = (await r.json()).data?.[0];
      return { live: !!c?.stream?.is_live, title: c?.stream_title || '', viewers: c?.stream?.viewer_count || 0, source: 'kick-api' };
    }
    const r = await fetch(`https://kick.com/api/v2/channels/${slug}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; acerewards.net live check)' },
    });
    if (!r.ok) throw new Error(`Kick HTTP ${r.status}`);
    const s = (await r.json()).livestream;
    return { live: !!s?.is_live, title: s?.session_title || '', viewers: s?.viewer_count || 0, source: 'kick' };
  } catch (err) {
    console.error(err.message);
    return { live: false, error: err.message };
  }
}

const json = (text, status, cache) => new Response(text, {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, ...SECURITY },
});

// Returns { text, res } for a JSON endpoint, from the edge cache when fresh.
async function cachedJson(origin, path, ttl, ctx, make) {
  const cache = caches.default;
  const key = new Request(`${origin}${path}?v=${CACHE_VERSION}`);
  const hit = await cache.match(key);
  if (hit) return { text: await hit.clone().text(), res: hit };
  let text;
  try {
    text = JSON.stringify(await make());
  } catch (err) {
    console.error(path, err.message);
    return { text: null, res: json(JSON.stringify({ error: 'unavailable' }), 502, 'no-store') };
  }
  const res = json(text, 200, `public, max-age=${ttl}`);
  ctx.waitUntil(cache.put(key, res.clone()));
  return { text, res };
}

// ---------- stream session (Spent / Won) ----------
export class SessionStore {
  constructor(state) { this.state = state; }
  async fetch(request) {
    if (request.method === 'POST') {
      const data = await request.json();
      await this.state.storage.put('session', data);
      return Response.json(data);
    }
    return Response.json((await this.state.storage.get('session')) || { spent: 0, won: 0, mode: 'pl', updated_at: null });
  }
}
const sessionStub = (env) => env.SESSION.get(env.SESSION.idFromName('main'));
const NO_STORE = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...SECURITY };

async function pinOk(env, given) {
  const a = new TextEncoder().encode(String(given || ''));
  const b = new TextEncoder().encode(String(env.CONTROL_PIN || ''));
  return env.CONTROL_PIN && a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

async function saveSession(request, env) {
  if (!(await pinOk(env, request.headers.get('x-pin')))) {
    return new Response(JSON.stringify({ error: 'bad pin' }), { status: 401, headers: NO_STORE });
  }
  let body;
  try { body = await request.json(); } catch { body = {}; }
  if (body.check) return new Response('{"ok":true}', { headers: NO_STORE });
  const money = (v) => Math.min(1e9, Math.max(0, Math.round((Number(v) || 0) * 100) / 100));
  const data = { spent: money(body.spent), won: money(body.won), mode: body.mode === 'lb' ? 'lb' : 'pl', updated_at: new Date().toISOString() };
  const res = await sessionStub(env).fetch('https://session/', { method: 'POST', body: JSON.stringify(data) });
  return new Response(await res.text(), { headers: NO_STORE });
}

const ROUTES = {
  '/data/leaderboard.json': [300, standings],
  '/data/history.json': [21600, history],
  '/data/live.json': [60, kickStatus],
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname.startsWith('www.') || url.protocol === 'http:') {
      url.hostname = url.hostname.replace(/^www\./, '');
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    const route = ROUTES[url.pathname];
    if (route) return (await cachedJson(url.origin, url.pathname, route[0], ctx, () => route[1](env))).res;

    // Private control link: /c/<CONTROL_PIN>. Anything else under /c/ is a 404.
    if (url.pathname.startsWith('/c/')) {
      if (!(await pinOk(env, decodeURIComponent(url.pathname.slice(3))))) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', ...SECURITY } });
      return new Response(CONTROL, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' } });
    }
    switch (url.pathname) {
      case '/data/session.json':
        return new Response(await (await sessionStub(env).fetch('https://session/')).text(), { headers: NO_STORE });
      case '/api/session':
        if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
        return saveSession(request, env);
      case '/overlay':
        return new Response(OVERLAY, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' } });
      case '/inter.woff2':
        return new Response(FONT, { headers: { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' } });
      case '/og.jpg':
      case '/og.png':
        return new Response(OG, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' } });
      case '/robots.txt':
        return new Response(`User-agent: *\nAllow: /\nDisallow: /data/\nDisallow: /overlay\nDisallow: /c/\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
      case '/sitemap.xml':
        return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE}/</loc><lastmod>${ymd(new Date())}</lastmod><changefreq>hourly</changefreq><priority>1.0</priority></url></urlset>\n`,
          { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
      case '/':
      case '/index.html':
        break;
      default:
        return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', ...SECURITY } });
    }

    const { text } = await cachedJson(url.origin, '/data/leaderboard.json', 300, ctx, () => standings(env));
    const seed = text ? `<script id="initial-data" type="application/json">${text.replace(/</g, '\\u003c')}</script>` : '';
    return new Response(PAGE.replace('<!--INITIAL_DATA-->', seed), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60', ...SECURITY },
    });
  },
};
