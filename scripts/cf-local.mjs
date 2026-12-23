/**
 * Local stand-in for the Cloudflare deployment, for testing without an account:
 * runs worker/app.mjs on Node with an emulated Durable Object SQL API (node:sqlite)
 * and serves public/ like Workers static assets (including the _headers file).
 *   DATA_DIR=./data-cf PORT=8787 ADMIN_PASSWORD=... node scripts/cf-local.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../worker/app.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data-cf');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'durable-object.sqlite'));

/* Durable Object SQL API: exec() returns a cursor; BLOBs come back as ArrayBuffer. */
const sql = {
  exec(query, ...bindings) {
    const st = db.prepare(query);
    let rows = [];
    if (/^\s*(SELECT|PRAGMA|WITH)/i.test(query)) {
      rows = st.all(...bindings).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v])));
    } else st.run(...bindings);
    return { toArray: () => rows, one: () => { if (rows.length !== 1) throw new Error('Expected exactly one row'); return rows[0]; }, [Symbol.iterator]: () => rows[Symbol.iterator]() };
  }
};
let inTx = false;
function transactionSync(fn) {
  if (inTx) return fn();
  inTx = true; db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { inTx = false; }
}
const app = createApp({ sql, transactionSync, env: process.env });
if (process.env.SEED_DEMO === '1' && !app.store.list('products').length) {
  const { default: demo } = await import('../core/demo-data.js');
  await demo.buildDemo(app.core, app.store);
  console.log('Demo data added');
}

/* Static assets, like Workers: /admin → admin.html, _headers applied, 404 when missing. */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const assetHeaders = Object.fromEntries(fs.readFileSync(path.join(PUBLIC_DIR, '_headers'), 'utf8').split('\n').filter((l) => /^\s+\S+:/.test(l)).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
function asset(p) {
  if (p === '/') p = '/index.html';
  if (!path.extname(p) && fs.existsSync(path.join(PUBLIC_DIR, p + '.html'))) p += '.html';
  const f = path.normalize(path.join(PUBLIC_DIR, p));
  if (!f.startsWith(PUBLIC_DIR) || path.basename(f).startsWith('_') || !fs.existsSync(f) || !fs.statSync(f).isFile()) return null;
  return { body: fs.readFileSync(f), type: MIME[path.extname(f)] || 'application/octet-stream' };
}

http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const url = `http://${req.headers.host}${req.url}`;
  const p = new URL(url).pathname;
  if (p.startsWith('/api/') || p.startsWith('/files/')) {
    const headers = { ...req.headers, 'cf-connecting-ip': req.socket.remoteAddress };
    const r = await app.handle(new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    const setCookie = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    if (setCookie.length) h['set-cookie'] = setCookie;
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  const a = asset(decodeURIComponent(p));
  if (!a) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  res.writeHead(200, { ...assetHeaders, 'Content-Type': a.type }); res.end(a.body);
}).listen(Number(process.env.PORT) || 8787, () => console.log(`GO Manager (Cloudflare mode) → http://localhost:${process.env.PORT || 8787}`));
