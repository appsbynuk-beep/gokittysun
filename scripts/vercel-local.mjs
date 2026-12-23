/**
 * Local stand-in for the Vercel deployment, for testing without an account:
 * runs api/handler logic (lib/vercel-app.mjs) on Node with SQLite in place of Postgres,
 * applies vercel.json rewrites/cleanUrls/headers and serves public/ as static files.
 *   DATA_DIR=./data-vercel PORT=3000 ADMIN_PASSWORD=... node scripts/vercel-local.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createVercelApp } from '../lib/vercel-app.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data-vercel');
fs.mkdirSync(DATA_DIR, { recursive: true });
const sqlite = new DatabaseSync(path.join(DATA_DIR, 'postgres-standin.sqlite'));
const vcfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));

/* Postgres-like async adapter: $1 placeholders, { rows, rowCount }. Simulated network delay
   makes concurrent requests interleave like they would on Vercel. */
const delay = () => new Promise((r) => setTimeout(r, Math.random() * 4));
function run(text, params) {
  const st = sqlite.prepare(text.replace(/\$(\d+)/g, '?$1'));
  if (/^\s*(SELECT|WITH)/i.test(text)) { const rows = st.all(...params); return { rows, rowCount: rows.length }; }
  const r = st.run(...params); return { rows: [], rowCount: Number(r.changes) };
}
let lock = Promise.resolve();
const db = {
  local: true,
  async query(text, params = []) { await delay(); await lock; return run(text, params); },
  async tx(fn) {
    let release; const prev = lock; lock = new Promise((r) => { release = r; }); await prev;
    sqlite.exec('BEGIN');
    try { const r = await fn(async (t, p = []) => { await delay(); return run(t, p); }); sqlite.exec('COMMIT'); return r; }
    catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    finally { release(); }
  }
};
const app = createVercelApp({ db, env: process.env });
if (process.env.SEED_DEMO === '1') {
  const { default: demo } = await import('../core/demo-data.js');
  if (await app.seedDemo(demo.buildDemo)) console.log('Demo data added');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const staticHeaders = Object.fromEntries(vcfg.headers[0].headers.map((h) => [h.key, h.value]));
function asset(p) {
  if (p === '/') p = '/index.html';
  if (vcfg.cleanUrls && !path.extname(p) && fs.existsSync(path.join(PUBLIC_DIR, p + '.html'))) p += '.html';
  const f = path.normalize(path.join(PUBLIC_DIR, p));
  if (!f.startsWith(PUBLIC_DIR) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return null;
  return { body: fs.readFileSync(f), type: MIME[path.extname(f)] || 'application/octet-stream' };
}

http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const u = new URL(`http://${req.headers.host}${req.url}`);
  if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/files/')) {
    // vercel.json rewrites: /api/:path -> /api/handler?__p=api/:path (and /files/ likewise)  (simulate the "rewritten URL" case)
    const target = new URL('/api/handler', u); u.searchParams.forEach((v, k) => target.searchParams.set(k, v)); target.searchParams.set('__p', u.pathname.slice(1));
    const request = new Request(target, { method: req.method, headers: { ...req.headers, 'x-real-ip': req.socket.remoteAddress }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
    // Use the same path logic as api/handler.mjs, but with the local SQLite-backed app.
    let p = target.pathname; if (p === '/api/handler') p = '/' + target.searchParams.get('__p');
    const clean = new URL(target); clean.searchParams.delete('__p');
    const r = await app.handle(new Request(clean, request), p);
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    const sc = r.headers.getSetCookie(); if (sc.length) h['set-cookie'] = sc;
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  const a = asset(decodeURIComponent(u.pathname));
  if (!a) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  res.writeHead(200, { ...staticHeaders, 'Content-Type': a.type }); res.end(a.body);
}).listen(Number(process.env.PORT) || 3000, () => console.log(`GO Manager (Vercel mode) → http://localhost:${process.env.PORT || 3000}`));
