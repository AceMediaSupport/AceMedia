#!/usr/bin/env node
'use strict';

// Pulls this month's wagers for code AceProdigy from the Rainbet affiliate API
// and writes data/leaderboard.json for the page. Run from cron every 5-10 min:
//   */5 * * * * cd /var/www/leaderboard && RAINBET_API_KEY=xxx node update_leaderboard.js >> update.log 2>&1

const fs = require('fs');
const path = require('path');

const API_KEY = process.env.RAINBET_API_KEY;
const API_URL = process.env.RAINBET_API_URL || 'https://services.rainbet.com/v1/external/affiliates';
const OUT_FILE = path.join(__dirname, 'data', 'leaderboard.json');
const TOP_N = 10;

if (!API_KEY) {
  console.error('RAINBET_API_KEY is not set');
  process.exit(1);
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function currentPeriod(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const lastDay = new Date(end - 864e5);
  return { start, end, lastDay };
}

// Masked server-side so full usernames never reach the public JSON.
function mask(name) {
  const s = String(name || '');
  if (s.length <= 2) return s.slice(0, 1) + '*';
  return s.slice(0, 2) + '*'.repeat(Math.min(5, s.length - 3)) + s.slice(-1);
}

async function main() {
  const { start, end, lastDay } = currentPeriod();
  const url = new URL(API_URL);
  url.searchParams.set('start_at', ymd(start));
  url.searchParams.set('end_at', ymd(lastDay));
  url.searchParams.set('key', API_KEY);

  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Rainbet API HTTP ${res.status}`);
  const body = await res.json();

  const list = Array.isArray(body) ? body : body.affiliates || body.data || body.users || [];
  const entries = list
    .map((u) => ({
      username: mask(u.username || u.name || u.user || ''),
      wagered: Number(u.wagered_amount ?? u.wagered ?? u.wager ?? 0),
    }))
    .filter((e) => e.username && e.wagered > 0)
    .sort((a, b) => b.wagered - a.wagered)
    .slice(0, TOP_N)
    .map((e) => ({ ...e, wagered: Math.round(e.wagered * 100) / 100 }));

  const out = {
    period_start: start.toISOString(),
    period_end: end.toISOString(),
    updated_at: new Date().toISOString(),
    entries,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = OUT_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
  fs.renameSync(tmp, OUT_FILE);
  console.log(`${out.updated_at} wrote ${entries.length} entries for ${ymd(start)}..${ymd(lastDay)}`);
}

main().catch((err) => {
  console.error(new Date().toISOString(), 'update failed:', err.message);
  process.exit(1);
});
