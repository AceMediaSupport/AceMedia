#!/usr/bin/env node
'use strict';

// Writes data/leaderboard.json for the page from one of these sources, in order:
//   1. Rainbet affiliate API          (RAINBET_API_KEY set)
//   2. A CSV of username,wagered      (STANDINGS_CSV = Google Sheets "publish to web" CSV link, or a file path)
//   3. standings.csv next to this script
// Keep this script and standings.csv outside the web root (full usernames); only the masked JSON is public.

const fs = require('fs');
const path = require('path');

const API_KEY = process.env.RAINBET_API_KEY;
const API_URL = process.env.RAINBET_API_URL || 'https://services.rainbet.com/v1/external/affiliates';
const CSV_SOURCE = process.env.STANDINGS_CSV || path.join(__dirname, 'standings.csv');
const OUT_FILE = process.env.LEADERBOARD_OUT || path.join(__dirname, 'data', 'leaderboard.json');
const TOP_N = 10;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function currentPeriod(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end, lastDay: new Date(end - 864e5) };
}

// Masked server-side so full usernames never reach the public JSON.
function mask(name) {
  const s = String(name || '').trim();
  if (s.includes('*')) return s;
  if (s.length <= 2) return s.slice(0, 1) + '*';
  return s.slice(0, 2) + '*'.repeat(Math.min(5, s.length - 3)) + s.slice(-1);
}

const toNumber = (v) => Number(String(v ?? '').replace(/[$,\s]/g, '')) || 0;

async function fromApi(period) {
  const url = new URL(API_URL);
  url.searchParams.set('start_at', ymd(period.start));
  url.searchParams.set('end_at', ymd(period.lastDay));
  url.searchParams.set('key', API_KEY);
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Rainbet API HTTP ${res.status}`);
  const body = await res.json();
  const list = Array.isArray(body) ? body : body.affiliates || body.data || body.users || [];
  return list.map((u) => ({
    username: u.username || u.name || u.user || '',
    wagered: toNumber(u.wagered_amount ?? u.wagered ?? u.wager),
  }));
}

function parseCsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    rows.push(cells.map((c) => c.trim()));
  }
  if (rows.length && /user|name|player/i.test(rows[0][0])) rows.shift();
  return rows.map(([username, wagered]) => ({ username, wagered: toNumber(wagered) }));
}

async function fromCsv() {
  if (/^https?:\/\//.test(CSV_SOURCE)) {
    const res = await fetch(CSV_SOURCE);
    if (!res.ok) throw new Error(`Standings CSV HTTP ${res.status}`);
    return parseCsv(await res.text());
  }
  if (!fs.existsSync(CSV_SOURCE)) throw new Error(`No RAINBET_API_KEY and no standings file at ${CSV_SOURCE}`);
  return parseCsv(fs.readFileSync(CSV_SOURCE, 'utf8'));
}

async function main() {
  const period = currentPeriod();
  const source = API_KEY ? 'rainbet-api' : 'manual-csv';
  const raw = API_KEY ? await fromApi(period) : await fromCsv();

  const entries = raw
    .filter((e) => String(e.username || '').trim() && e.wagered > 0)
    .sort((a, b) => b.wagered - a.wagered)
    .slice(0, TOP_N)
    .map((e) => ({ username: mask(e.username), wagered: Math.round(e.wagered * 100) / 100 }));

  const out = {
    period_start: period.start.toISOString(),
    period_end: period.end.toISOString(),
    updated_at: new Date().toISOString(),
    source,
    entries,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = OUT_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
  fs.renameSync(tmp, OUT_FILE);
  console.log(`${out.updated_at} [${source}] wrote ${entries.length} entries for ${ymd(period.start)}..${ymd(period.lastDay)}`);
}

main().catch((err) => {
  console.error(new Date().toISOString(), 'update failed:', err.message);
  process.exit(1);
});
