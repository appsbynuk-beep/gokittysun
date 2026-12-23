/**
 * GO Manager on Cloudflare: the whole backend inside one SQLite-backed Durable Object.
 * Runtime-agnostic on purpose: it only needs a `sql` object with exec(query, ...bindings)
 * (Durable Object SQL API) and a transactionSync(fn). The same business rules as the
 * Node server come from core/logic.js.
 */
import GOCore from '../core/logic.js';

const { createCore, ApiError } = GOCore;
const COLLECTIONS = ['settings', 'products', 'members', 'orders', 'payments', 'expenses', 'notifications', 'vouchers', 'testimonials', 'waitlist', 'suppliers', 'purchases'];
const SESSION_HOURS = 12;
const MAX_UPLOAD = 5 * 1024 * 1024;
const CHUNK = 1024 * 1024; // rows stay well under the 2 MB row limit
const PBKDF2_ITER = 100000;
const enc = new TextEncoder();

const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'"
};
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const bytes = (v) => (v instanceof Uint8Array ? v : new Uint8Array(v));

async function pbkdf2(password, saltHex, iterations = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256);
  return toHex(bits);
}
function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function sniffImage(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return 'png';
  const s = (i, j) => String.fromCharCode(...b.subarray(i, j));
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return 'webp';
  return null;
}
function limiter(max, ms) {
  const hits = new Map();
  return (key) => {
    const now = Date.now(); const e = hits.get(key);
    if (!e || e.reset < now) { hits.set(key, { n: 1, reset: now + ms }); if (hits.size > 5000) hits.clear(); return true; }
    return ++e.n <= max;
  };
}

export function createApp({ sql, transactionSync, env = {} }) {
  const q = (query, ...b) => sql.exec(query, ...b).toArray();
  const one = (query, ...b) => q(query, ...b)[0] || null;

  /* ---------------- schema ---------------- */
  sql.exec(`CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, pass_hash TEXT NOT NULL, salt TEXT NOT NULL, iterations INTEGER NOT NULL DEFAULT ${PBKDF2_ITER}, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  sql.exec('CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, admin_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, visibility TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, chunks INTEGER NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS file_chunks (name TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (name, idx))');
  const cache = {};
  for (const c of COLLECTIONS) {
    sql.exec(`CREATE TABLE IF NOT EXISTS ${c} (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
    cache[c] = new Map();
    for (const row of q(`SELECT id, data FROM ${c}`)) cache[c].set(row.id, JSON.parse(row.data));
  }

  /* ---------------- document store (same contract as server/store-sqlite.js) ---------------- */
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const check = (c) => { if (!cache[c]) throw new Error(`Unknown collection ${c}`); };
  let depth = 0;
  let pending = null;
  function applyPendingTo(c, arr) {
    for (const [key, v] of pending) {
      const [col, id] = key.split('\u0000');
      if (col !== c) continue;
      const i = arr.findIndex((x) => String(x.id) === id);
      if (v && i >= 0) arr[i] = clone(v); else if (v) arr.push(clone(v)); else if (i >= 0) arr.splice(i, 1);
    }
  }
  const store = {
    list(c) { check(c); const out = [...cache[c].values()].map(clone); if (pending) applyPendingTo(c, out); return out; },
    get(c, id) {
      check(c);
      if (pending && pending.has(`${c}\u0000${id}`)) { const v = pending.get(`${c}\u0000${id}`); return v ? clone(v) : null; }
      const v = cache[c].get(String(id)); return v ? clone(v) : null;
    },
    put(c, obj) {
      check(c);
      if (!obj || !obj.id) throw new Error('Document needs an id');
      sql.exec(`INSERT INTO ${c} (id, data, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, String(obj.id), JSON.stringify(obj));
      if (pending) pending.set(`${c}\u0000${obj.id}`, clone(obj)); else cache[c].set(String(obj.id), clone(obj));
    },
    remove(c, id) {
      check(c);
      sql.exec(`DELETE FROM ${c} WHERE id = ?`, String(id));
      if (pending) pending.set(`${c}\u0000${id}`, null); else cache[c].delete(String(id));
    },
    batch(fn) {
      if (depth > 0) return fn();
      depth++; pending = new Map();
      try {
        const result = transactionSync(fn); // rolls back automatically if fn throws
        for (const [key, v] of pending) { const [c, id] = key.split('\u0000'); if (v) cache[c].set(id, v); else cache[c].delete(id); }
        return result;
      } finally { pending = null; depth--; }
    }
  };

  /* ---------------- files (stored in SQLite, chunked) ---------------- */
  async function saveFile(visibility, file, label) {
    if (!file || !file.data || !file.data.length) return null;
    if (file.data.length > MAX_UPLOAD) throw new ApiError(422, `${label} maksimal 5 MB.`);
    if (!/\.(jpe?g|png|webp)$/i.test(file.filename || '')) throw new ApiError(422, `${label} harus berupa JPG, JPEG, PNG, atau WEBP.`);
    const ext = sniffImage(file.data);
    if (!ext) throw new ApiError(422, `${label} bukan file gambar yang valid.`);
    const name = `${Date.now().toString(36)}-${toHex(randomBytes(10))}.${ext}`;
    const n = Math.ceil(file.data.length / CHUNK);
    transactionSync(() => {
      for (let i = 0; i < n; i++) sql.exec('INSERT INTO file_chunks (name, idx, data) VALUES (?, ?, ?)', name, i, file.data.slice(i * CHUNK, (i + 1) * CHUNK));
      sql.exec('INSERT INTO files (name, visibility, type, size, chunks) VALUES (?, ?, ?, ?, ?)', name, visibility, MIME[ext], file.data.length, n);
    });
    return visibility === 'public' ? `/files/public/${name}` : `/api/admin/files/${name}`;
  }
  function removeFile(url) {
    const m = /^\/(?:files\/public|api\/admin\/files)\/([\w.-]+)$/.exec(url || '');
    if (!m) return;
    // may run inside a store batch, so no transaction of its own (orphan chunks are harmless)
    sql.exec('DELETE FROM files WHERE name = ?', m[1]);
    sql.exec('DELETE FROM file_chunks WHERE name = ?', m[1]);
  }
  function readFile(name, visibility) {
    const f = one('SELECT * FROM files WHERE name = ? AND visibility = ?', name, visibility);
    if (!f) return null;
    const out = new Uint8Array(f.size); let off = 0;
    for (const r of q('SELECT data FROM file_chunks WHERE name = ? ORDER BY idx', name)) { const b = bytes(r.data); out.set(b, off); off += b.length; }
    return { type: f.type, data: out };
  }

  /* ---------------- courier tracking (RajaOngkir / Komerce) ---------------- */
  async function trackShipment({ courier, resi, apiKey, phoneLast5 }) {
    const base = env.TRACKING_API_URL || 'https://rajaongkir.komerce.id/api/v1/track/waybill';
    const url = `${base}?awb=${encodeURIComponent(resi)}&courier=${encodeURIComponent(courier)}`;
    const form = new URLSearchParams({ awb: resi, courier });
    if (phoneLast5) form.set('last_phone_number', phoneLast5);
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { key: apiKey, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString(), signal: AbortSignal.timeout(12000) });
    } catch { throw new Error('Layanan pelacakan kurir sedang tidak bisa dihubungi. Coba lagi nanti.'); }
    const json = await res.json().catch(() => ({}));
    const d = json && json.data;
    if (!res.ok || !d) {
      if (res.status === 401 || res.status === 403) throw new Error('API key pelacakan tidak valid. Periksa di Pengaturan.');
      throw new Error((json && json.meta && json.meta.message) || 'Resi belum ditemukan di sistem kurir. Biasanya data muncul beberapa jam setelah paket dikirim.');
    }
    const sm = d.summary || {}; const ds = d.delivery_status || {};
    const manifest = (d.manifest || []).map((m) => ({ date: m.manifest_date || '', time: m.manifest_time || '', desc: m.manifest_description || '', city: m.city_name || '' }))
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
    return {
      delivered: !!d.delivered, status: ds.status || sm.status || '', courierName: sm.courier_name || courier.toUpperCase(), service: sm.service_code || '',
      origin: sm.origin || '', destination: sm.destination || '', receiver: ds.pod_receiver || '', deliveredAt: [ds.pod_date, ds.pod_time].filter(Boolean).join(' '), manifest
    };
  }

  const core = createCore({ store, saveFile, removeFile, trackShipment, randomBytes, timezone: env.GO_TIMEZONE || 'Asia/Jakarta' });

  /* ---------------- http helpers ---------------- */
  const json = (status, data, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });
  const cookies = (req) => Object.fromEntries((req.headers.get('cookie') || '').split(';').map((p) => p.trim().split('=')).filter((p) => p.length === 2).map(([k, v]) => [k, decodeURIComponent(v)]));
  const clientIp = (req) => req.headers.get('cf-connecting-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '?';
  async function readBody(req) {
    if (req.method === 'GET' || req.method === 'HEAD') return { body: {}, files: {} };
    const type = req.headers.get('content-type') || '';
    const len = Number(req.headers.get('content-length') || 0);
    if (type.startsWith('multipart/form-data')) {
      if (len > 6 * 1024 * 1024) throw new ApiError(413, 'Ukuran upload terlalu besar (maks 5 MB).');
      let fd; try { fd = await req.formData(); } catch { throw new ApiError(400, 'Format data tidak valid.'); }
      const body = {}; const files = {};
      for (const [k, v] of fd.entries()) {
        if (typeof v === 'string') body[k] = v;
        else if (v && v.size) files[k] = { filename: v.name || '', type: v.type || '', data: new Uint8Array(await v.arrayBuffer()) };
      }
      return { body, files };
    }
    if (len > 300 * 1024) throw new ApiError(413, 'Data terlalu besar.');
    const text = await req.text();
    if (text.length > 300 * 1024) throw new ApiError(413, 'Data terlalu besar.');
    if (!text) return { body: {}, files: {} };
    try { return { body: JSON.parse(text), files: {} }; } catch { throw new ApiError(400, 'Format data tidak valid.'); }
  }

  const loginLimit = limiter(10, 15 * 60e3);
  const publicWriteLimit = limiter(30, 15 * 60e3);
  const checkLimit = limiter(40, 15 * 60e3);

  async function ensureAdmin() {
    if (one('SELECT COUNT(*) AS n FROM admins').n > 0) return;
    if (!env.ADMIN_PASSWORD) throw new ApiError(503, 'Akun admin belum disiapkan. Isi secret ADMIN_PASSWORD di Cloudflare (Settings → Variables and Secrets), lalu coba login lagi.');
    const salt = toHex(randomBytes(16));
    const hash = await pbkdf2(env.ADMIN_PASSWORD, salt);
    if (one('SELECT COUNT(*) AS n FROM admins').n > 0) return;
    sql.exec('INSERT INTO admins (username, pass_hash, salt, iterations) VALUES (?, ?, ?, ?)', String(env.ADMIN_USERNAME || 'admin').trim(), hash, salt, PBKDF2_ITER);
  }
  async function verify(row, password) { return sameHex(await pbkdf2(password, row.salt, row.iterations || PBKDF2_ITER), row.pass_hash); }
  function currentAdmin(req) {
    const t = cookies(req).gom_session;
    if (!t || !/^[a-f0-9]{64}$/.test(t)) return null;
    const row = one('SELECT s.token, s.expires_at, a.id, a.username FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token = ?', t);
    if (!row) return null;
    if (row.expires_at < Date.now()) { sql.exec('DELETE FROM sessions WHERE token = ?', t); return null; }
    return { id: row.id, username: row.username, token: t };
  }

  async function authRoute(req, p, secure) {
    if (p === '/api/admin/login' && req.method === 'POST') {
      if (!loginLimit(clientIp(req))) throw new ApiError(429, 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.');
      await ensureAdmin();
      const { body } = await readBody(req);
      const a = one('SELECT * FROM admins WHERE username = ?', String(body.username || '').trim());
      if (!a || !(await verify(a, body.password || ''))) throw new ApiError(401, 'Username atau password salah.');
      const token = toHex(randomBytes(32));
      sql.exec('DELETE FROM sessions WHERE expires_at < ?', Date.now());
      sql.exec('INSERT INTO sessions (token, admin_id, expires_at) VALUES (?, ?, ?)', token, a.id, Date.now() + SESSION_HOURS * 3600e3);
      return json(200, { admin: { username: a.username } }, { 'Set-Cookie': `gom_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${secure ? '; Secure' : ''}` });
    }
    if (p === '/api/admin/logout' && req.method === 'POST') {
      const a = currentAdmin(req);
      if (a) sql.exec('DELETE FROM sessions WHERE token = ?', a.token);
      return json(200, { ok: true }, { 'Set-Cookie': `gom_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}` });
    }
    if (p === '/api/admin/me' && req.method === 'GET') {
      const a = currentAdmin(req);
      if (!a) throw new ApiError(401, 'Belum login.');
      return json(200, { admin: { username: a.username } });
    }
    if (p === '/api/admin/password' && req.method === 'POST') {
      const a = currentAdmin(req);
      if (!a) throw new ApiError(401, 'Silakan login sebagai admin.');
      if (req.headers.get('x-requested-with') !== 'go-manager') throw new ApiError(403, 'Permintaan ditolak.');
      const { body } = await readBody(req);
      const row = one('SELECT * FROM admins WHERE id = ?', a.id);
      if (!(await verify(row, body.currentPassword || ''))) throw new ApiError(422, 'Password lama salah.', { currentPassword: 'Password salah' });
      const next = String(body.newPassword || '');
      if (next.length < 8) throw new ApiError(422, 'Password baru minimal 8 karakter.', { newPassword: 'Minimal 8 karakter' });
      const username = String(body.username || row.username).trim();
      if (!/^[A-Za-z0-9_.-]{3,40}$/.test(username)) throw new ApiError(422, 'Username hanya boleh huruf, angka, titik, strip, dan underscore.');
      const salt = toHex(randomBytes(16));
      const hash = await pbkdf2(next, salt);
      sql.exec('UPDATE admins SET username = ?, pass_hash = ?, salt = ?, iterations = ? WHERE id = ?', username, hash, salt, PBKDF2_ITER, a.id);
      sql.exec('DELETE FROM sessions WHERE admin_id = ? AND token != ?', a.id, a.token);
      return json(200, { ok: true, username });
    }
    if (p.startsWith('/api/admin/files/') && req.method === 'GET') {
      if (!currentAdmin(req)) throw new ApiError(401, 'Silakan login sebagai admin.');
      const f = readFile(decodeURIComponent(p.slice('/api/admin/files/'.length)), 'private');
      if (!f) throw new ApiError(404, 'File tidak ditemukan.');
      return new Response(f.data, { headers: { ...SECURITY, 'Content-Type': f.type, 'Cache-Control': 'private, max-age=3600' } });
    }
    return null;
  }

  async function handle(req) {
    const url = new URL(req.url);
    const p = url.pathname;
    const secure = url.protocol === 'https:';
    try {
      if (p.startsWith('/files/public/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const f = readFile(decodeURIComponent(p.slice('/files/public/'.length)), 'public');
        if (!f) return new Response('Not found', { status: 404, headers: { ...SECURITY, 'Content-Type': 'text/plain' } });
        return new Response(req.method === 'HEAD' ? null : f.data, { headers: { ...SECURITY, 'Content-Type': f.type, 'Cache-Control': 'public, max-age=86400' } });
      }
      if (!p.startsWith('/api/')) return new Response('Not found', { status: 404, headers: { ...SECURITY, 'Content-Type': 'text/plain' } });
      const auth = await authRoute(req, p, secure);
      if (auth) return auth;
      const isAdminRoute = p.startsWith('/api/admin/');
      const admin = isAdminRoute ? currentAdmin(req) : null;
      if (isAdminRoute) {
        if (!admin) throw new ApiError(401, 'Silakan login sebagai admin.');
        if (req.method !== 'GET' && req.headers.get('x-requested-with') !== 'go-manager') throw new ApiError(403, 'Permintaan ditolak.');
      } else if (req.method !== 'GET') {
        const lim = ['/api/public/check', '/api/public/track', '/api/public/voucher'].includes(p) ? checkLimit : publicWriteLimit;
        if (!lim(clientIp(req))) throw new ApiError(429, 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.');
      }
      const { body, files } = await readBody(req);
      const data = await core.handle({ method: req.method, path: p.slice(4), query: Object.fromEntries(url.searchParams), body, files, admin: !!admin });
      return json(200, data);
    } catch (err) {
      if (err instanceof ApiError || (err && err.status && err.message)) return json(err.status, { error: err.message, fields: err.fields || null });
      console.error(err);
      return json(500, { error: 'Terjadi kesalahan di server. Silakan coba lagi.' });
    }
  }

  return { handle, core, store };
}
