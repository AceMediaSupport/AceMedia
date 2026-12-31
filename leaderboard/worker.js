// Cloudflare Worker for acerewards.net: serves the leaderboard page and builds
// /data/leaderboard.json from the Rainbet affiliate API (key in the RAINBET_API_KEY secret),
// cached at the edge for 5 minutes. Usernames are masked before they leave the Worker.
import PAGE from './index.html';

const API = 'https://services.rainbet.com/v1/external/affiliates';
const TTL = 300;
const TOP_N = 10;
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'SAMEORIGIN',
};

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function period(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end, lastDay: new Date(end - 864e5) };
}

function mask(name) {
  const s = String(name || '').trim();
  if (s.length <= 2) return s.slice(0, 1) + '*';
  return s.slice(0, 2) + '*'.repeat(Math.min(5, s.length - 3)) + s.slice(-1);
}

const toNumber = (v) => Number(String(v ?? '').replace(/[$,\s]/g, '')) || 0;

async function standings(env) {
  const { start, end, lastDay } = period();
  const url = new URL(env.RAINBET_API_URL || API);
  url.searchParams.set('start_at', ymd(start));
  url.searchParams.set('end_at', ymd(lastDay));
  url.searchParams.set('key', env.RAINBET_API_KEY);
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Rainbet API HTTP ${res.status}`);
  const body = await res.json();
  const list = Array.isArray(body) ? body : body.affiliates || body.data || [];
  const entries = list
    .map((u) => ({ username: u.username || u.name || '', wagered: toNumber(u.wagered_amount ?? u.wagered) }))
    .filter((e) => e.username && e.wagered > 0)
    .sort((a, b) => b.wagered - a.wagered)
    .slice(0, TOP_N)
    .map((e) => ({ username: mask(e.username), wagered: Math.round(e.wagered * 100) / 100 }));
  return {
    period_start: start.toISOString(),
    period_end: end.toISOString(),
    updated_at: new Date().toISOString(),
    source: 'rainbet-api',
    entries,
  };
}

async function leaderboardJson(url, env, ctx) {
  const cache = caches.default;
  const key = new Request(`${url.origin}/data/leaderboard.json`);
  const hit = await cache.match(key);
  if (hit) return hit;
  let data;
  try {
    data = await standings(env);
  } catch (err) {
    console.error(err.message);
    return new Response(JSON.stringify({ error: 'standings unavailable' }), {
      status: 502,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY },
    });
  }
  const res = new Response(JSON.stringify(data), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${TTL}`, ...SECURITY },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname.startsWith('www.') || url.protocol === 'http:') {
      url.hostname = url.hostname.replace(/^www\./, '');
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === '/data/leaderboard.json') return leaderboardJson(url, env, ctx);
    if (url.pathname === '/robots.txt') {
      return new Response('User-agent: *\nAllow: /\n', { headers: { 'content-type': 'text/plain' } });
    }
    return new Response(PAGE, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', ...SECURITY },
    });
  },
};
