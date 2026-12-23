/**
 * GO Manager on Vercel: serverless functions + Postgres (Neon from Vercel Storage).
 *
 * The business rules in core/logic.js work on a synchronous document store, so each request:
 *   1. loads a snapshot of all documents (cached per warm instance, refreshed only when the
 *      database version changed),
 *   2. runs the request against that snapshot in memory,
 *   3. commits its writes in one transaction guarded by a version number
 *      (optimistic locking). If another request committed first, it reloads and retries,
 *      so quotas, stock and order numbers never double-count.
 * Images are stored in Postgres too, so there is only one service to set up.
 *
 * `db` = { query(text, params) -> { rows, rowCount }, tx(async (query) => ...) }
 */
import GOCore from '../core/logic.js';

const { createCore, ApiError } = GOCore;
const COLLECTIONS = ['settings', 'products', 'members', 'orders', 'payments', 'expenses', 'notifications', 'vouchers', 'testimonials', 'waitlist', 'suppliers', 'purchases'];
const SESSION_HOURS = 12;
const MAX_UPLOAD = 4 * 1024 * 1024; // Vercel functions accept request bodies up to 4.5 MB
const PBKDF2_ITER = 100000;
const enc = new TextEncoder();
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'"
};
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const CONFLICT = Symbol('conflict');

const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

async function pbkdf2(password, saltHex, iterations = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256));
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
const clone = (o) => JSON.parse(JSON.stringify(o));

async function trackShipment(env, { courier, resi, apiKey, phoneLast5 }) {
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

export function createVercelApp({ db, env = {} }) {
  /* ---------------- schema (once per instance) ---------------- */
  let ready = null;
  const init = () => (ready ||= (async () => {
    await db.query('CREATE TABLE IF NOT EXISTS gm_docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (col, id))');
    await db.query('CREATE TABLE IF NOT EXISTS gm_meta (k TEXT PRIMARY KEY, v BIGINT NOT NULL)');
    await db.query("INSERT INTO gm_meta (k, v) VALUES ('ver', 0) ON CONFLICT (k) DO NOTHING");
    await db.query('CREATE TABLE IF NOT EXISTS gm_admins (id TEXT PRIMARY KEY, username TEXT NOT NULL, pass_hash TEXT NOT NULL, salt TEXT NOT NULL, iterations INTEGER NOT NULL)');
    await db.query('CREATE TABLE IF NOT EXISTS gm_sessions (token TEXT PRIMARY KEY, admin_id TEXT NOT NULL, expires_at BIGINT NOT NULL)');
    await db.query('CREATE TABLE IF NOT EXISTS gm_files (name TEXT PRIMARY KEY, visibility TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, data BYTEA NOT NULL)');
  })().catch((e) => { ready = null; throw e; }));

  /* ---------------- snapshot cache ---------------- */
  let snap = null; // { ver, docs: { col: Map(id -> doc) } }
  async function loadSnapshot() {
    const v = Number((await db.query("SELECT v FROM gm_meta WHERE k = 'ver'")).rows[0].v);
    if (snap && snap.ver === v) return snap;
    const docs = Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()]));
    for (const r of (await db.query('SELECT col, id, data FROM gm_docs')).rows) if (docs[r.col]) docs[r.col].set(r.id, JSON.parse(r.data));
    // Another request may have committed while we were reading; only cache if still the same version.
    const v2 = Number((await db.query("SELECT v FROM gm_meta WHERE k = 'ver'")).rows[0].v);
    const s = { ver: v2, docs };
    if (v2 !== v) return loadSnapshot();
    snap = s; return s;
  }

  /* A request-scoped synchronous store over the snapshot, collecting writes. */
  function requestStore(base) {
    let pending = new Map(); // "col\0id" -> doc | null
    let depth = 0;
    const check = (c) => { if (!base.docs[c]) throw new Error(`Unknown collection ${c}`); };
    const store = {
      list(c) {
        check(c);
        const m = new Map(base.docs[c]);
        for (const [k, v] of pending) { const [col, id] = k.split('\u0000'); if (col !== c) continue; if (v) m.set(id, v); else m.delete(id); }
        return [...m.values()].map(clone);
      },
      get(c, id) {
        check(c);
        const k = `${c}\u0000${id}`;
        if (pending.has(k)) { const v = pending.get(k); return v ? clone(v) : null; }
        const v = base.docs[c].get(String(id)); return v ? clone(v) : null;
      },
      put(c, obj) { check(c); if (!obj || !obj.id) throw new Error('Document needs an id'); pending.set(`${c}\u0000${obj.id}`, clone(obj)); },
      remove(c, id) { check(c); pending.set(`${c}\u0000${id}`, null); },
      batch(fn) {
        if (depth > 0) return fn();
        const saved = new Map(pending); depth++;
        try { return fn(); } catch (e) { pending = saved; throw e; } finally { depth--; }
      }
    };
    return { store, writes: () => pending };
  }

  async function commit(base, writes) {
    if (!writes.size) return;
    await db.tx(async (q) => {
      const r = await q("UPDATE gm_meta SET v = v + 1 WHERE k = 'ver' AND v = $1", [base.ver]);
      if (r.rowCount !== 1) throw CONFLICT;
      for (const [k, v] of writes) {
        const [col, id] = k.split('\u0000');
        if (v) await q('INSERT INTO gm_docs (col, id, data) VALUES ($1, $2, $3) ON CONFLICT (col, id) DO UPDATE SET data = EXCLUDED.data', [col, id, JSON.stringify(v)]);
        else await q('DELETE FROM gm_docs WHERE col = $1 AND id = $2', [col, id]);
      }
    });
    // Our commit is now the latest version: update the instance cache without a reload.
    if (snap === base) {
      for (const [k, v] of writes) { const [col, id] = k.split('\u0000'); if (v) base.docs[col].set(id, v); else base.docs[col].delete(id); }
      base.ver += 1;
    }
  }

  /* ---------------- files ---------------- */
  function fileUrl(visibility, name) { return visibility === 'public' ? `/files/public/${name}` : `/api/admin/files/${name}`; }
  async function storeFile(visibility, file, label) {
    if (!file || !file.data || !file.data.length) return null;
    if (file.data.length > MAX_UPLOAD) throw new ApiError(422, `${label} maksimal 4 MB.`);
    if (!/\.(jpe?g|png|webp)$/i.test(file.filename || '')) throw new ApiError(422, `${label} harus berupa JPG, JPEG, PNG, atau WEBP.`);
    const ext = sniffImage(file.data);
    if (!ext) throw new ApiError(422, `${label} bukan file gambar yang valid.`);
    const name = `${Date.now().toString(36)}-${toHex(randomBytes(10))}.${ext}`;
    await db.query('INSERT INTO gm_files (name, visibility, type, size, data) VALUES ($1, $2, $3, $4, $5)', [name, visibility, MIME[ext], file.data.length, file.data]);
    return fileUrl(visibility, name);
  }
  async function deleteFile(url) {
    const m = /^\/(?:files\/public|api\/admin\/files)\/([\w.-]+)$/.exec(url || '');
    if (m) await db.query('DELETE FROM gm_files WHERE name = $1', [m[1]]);
  }
  async function readFile(name, visibility) {
    const r = (await db.query('SELECT type, data FROM gm_files WHERE name = $1 AND visibility = $2', [name, visibility])).rows[0];
    return r ? { type: r.type, data: new Uint8Array(r.data) } : null;
  }

  /* ---------------- http helpers ---------------- */
  const json = (status, data, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });
  const cookies = (req) => Object.fromEntries((req.headers.get('cookie') || '').split(';').map((p) => p.trim().split('=')).filter((p) => p.length === 2).map(([k, v]) => [k, decodeURIComponent(v)]));
  const clientIp = (req) => (req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0]).trim() || '?';
  async function readBody(req) {
    if (req.method === 'GET' || req.method === 'HEAD') return { body: {}, files: {} };
    const type = req.headers.get('content-type') || '';
    const len = Number(req.headers.get('content-length') || 0);
    if (type.startsWith('multipart/form-data')) {
      if (len > 4.5 * 1024 * 1024) throw new ApiError(413, 'Ukuran upload terlalu besar (maks 4 MB).');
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
  const trackCache = new Map();

  /* ---------------- admin auth ---------------- */
  async function ensureAdmin() {
    const n = Number((await db.query('SELECT COUNT(*) AS n FROM gm_admins')).rows[0].n);
    if (n > 0) return;
    if (!env.ADMIN_PASSWORD) throw new ApiError(503, 'Akun admin belum disiapkan. Isi Environment Variable ADMIN_PASSWORD di Vercel (Settings → Environment Variables), lalu Redeploy.');
    const salt = toHex(randomBytes(16));
    const hash = await pbkdf2(env.ADMIN_PASSWORD, salt);
    await db.query("INSERT INTO gm_admins (id, username, pass_hash, salt, iterations) VALUES ('main', $1, $2, $3, $4) ON CONFLICT (id) DO NOTHING", [String(env.ADMIN_USERNAME || 'admin').trim(), hash, salt, PBKDF2_ITER]);
  }
  const verify = async (row, password) => sameHex(await pbkdf2(password, row.salt, Number(row.iterations) || PBKDF2_ITER), row.pass_hash);
  async function currentAdmin(req) {
    const t = cookies(req).gom_session;
    if (!t || !/^[a-f0-9]{64}$/.test(t)) return null;
    const row = (await db.query('SELECT s.token, s.expires_at, a.id, a.username FROM gm_sessions s JOIN gm_admins a ON a.id = s.admin_id WHERE s.token = $1', [t])).rows[0];
    if (!row) return null;
    if (Number(row.expires_at) < Date.now()) { await db.query('DELETE FROM gm_sessions WHERE token = $1', [t]); return null; }
    return { id: row.id, username: row.username, token: t };
  }

  async function authRoute(req, p, secure) {
    const cookie = (v, age) => `gom_session=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
    if (p === '/api/admin/login' && req.method === 'POST') {
      if (!loginLimit(clientIp(req))) throw new ApiError(429, 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.');
      await ensureAdmin();
      const { body } = await readBody(req);
      const a = (await db.query('SELECT * FROM gm_admins WHERE lower(username) = lower($1)', [String(body.username || '').trim()])).rows[0];
      if (!a || !(await verify(a, body.password || ''))) throw new ApiError(401, 'Username atau password salah.');
      const token = toHex(randomBytes(32));
      await db.query('DELETE FROM gm_sessions WHERE expires_at < $1', [Date.now()]);
      await db.query('INSERT INTO gm_sessions (token, admin_id, expires_at) VALUES ($1, $2, $3)', [token, a.id, Date.now() + SESSION_HOURS * 3600e3]);
      return json(200, { admin: { username: a.username } }, { 'Set-Cookie': cookie(token, SESSION_HOURS * 3600) });
    }
    if (p === '/api/admin/logout' && req.method === 'POST') {
      const a = await currentAdmin(req);
      if (a) await db.query('DELETE FROM gm_sessions WHERE token = $1', [a.token]);
      return json(200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    if (p === '/api/admin/me' && req.method === 'GET') {
      const a = await currentAdmin(req);
      if (!a) throw new ApiError(401, 'Belum login.');
      return json(200, { admin: { username: a.username } });
    }
    if (p === '/api/admin/password' && req.method === 'POST') {
      const a = await currentAdmin(req);
      if (!a) throw new ApiError(401, 'Silakan login sebagai admin.');
      if (req.headers.get('x-requested-with') !== 'go-manager') throw new ApiError(403, 'Permintaan ditolak.');
      const { body } = await readBody(req);
      const row = (await db.query('SELECT * FROM gm_admins WHERE id = $1', [a.id])).rows[0];
      if (!(await verify(row, body.currentPassword || ''))) throw new ApiError(422, 'Password lama salah.', { currentPassword: 'Password salah' });
      const next = String(body.newPassword || '');
      if (next.length < 8) throw new ApiError(422, 'Password baru minimal 8 karakter.', { newPassword: 'Minimal 8 karakter' });
      const username = String(body.username || row.username).trim();
      if (!/^[A-Za-z0-9_.-]{3,40}$/.test(username)) throw new ApiError(422, 'Username hanya boleh huruf, angka, titik, strip, dan underscore.');
      const salt = toHex(randomBytes(16));
      await db.query('UPDATE gm_admins SET username = $1, pass_hash = $2, salt = $3, iterations = $4 WHERE id = $5', [username, await pbkdf2(next, salt), salt, PBKDF2_ITER, a.id]);
      await db.query('DELETE FROM gm_sessions WHERE admin_id = $1 AND token <> $2', [a.id, a.token]);
      return json(200, { ok: true, username });
    }
    if (p.startsWith('/api/admin/files/') && req.method === 'GET') {
      if (!(await currentAdmin(req))) throw new ApiError(401, 'Silakan login sebagai admin.');
      const f = await readFile(decodeURIComponent(p.slice('/api/admin/files/'.length)), 'private');
      if (!f) throw new ApiError(404, 'File tidak ditemukan.');
      return new Response(f.data, { headers: { ...SECURITY, 'Content-Type': f.type, 'Cache-Control': 'private, max-age=3600' } });
    }
    return null;
  }

  /* ---------------- business routes ---------------- */
  async function runCore(req, url, p, admin) {
    const { body, files } = await readBody(req);
    const saved = new Map(); // file object -> url, so a retried request doesn't store twice
    for (let attempt = 0; attempt < 5; attempt++) {
      const base = await loadSnapshot();
      const { store, writes } = requestStore(base);
      const removed = [];
      const core = createCore({
        store, randomBytes, timezone: env.GO_TIMEZONE || 'Asia/Jakarta',
        saveFile: async (vis, file, label) => { if (!saved.has(file)) saved.set(file, await storeFile(vis, file, label)); return saved.get(file); },
        removeFile: (u) => { removed.push(u); },
        trackShipment: async (args) => {
          const k = `${args.courier}|${args.resi}`; const c = trackCache.get(k);
          if (c && c.at > Date.now() - 5 * 60e3) return c.data;
          const data = await trackShipment(env, args); trackCache.set(k, { at: Date.now(), data }); return data;
        }
      });
      let result; let error = null;
      try { result = await core.handle({ method: req.method, path: p.slice(4), query: Object.fromEntries(url.searchParams), body, files, admin: !!admin }); }
      catch (e) { error = e; }
      try { await commit(base, writes()); }
      catch (e) { if (e === CONFLICT) { snap = null; continue; } throw e; }
      // Only now are removals final (a retry might still have needed the file).
      const kept = new Set(saved.values());
      for (const u of removed) if (!kept.has(u)) await deleteFile(u);
      if (error) {
        // Files stored for a request that ended up failing are not referenced anywhere.
        for (const u of saved.values()) if (u) await deleteFile(u);
        throw error;
      }
      return result;
    }
    throw new ApiError(503, 'Server sedang sibuk. Silakan coba lagi.');
  }

  async function handle(req, pathOverride) {
    const url = new URL(req.url);
    const p = pathOverride || url.pathname;
    const secure = url.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
    try {
      if (!env.DATABASE_URL && !db.local) throw new ApiError(503, 'Database belum tersambung. Di Vercel buka Storage → Create Database → Neon, sambungkan ke proyek ini, lalu Redeploy.');
      await init();
      if (p.startsWith('/files/public/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const f = await readFile(decodeURIComponent(p.slice('/files/public/'.length)), 'public');
        if (!f) return new Response('Not found', { status: 404, headers: { ...SECURITY, 'Content-Type': 'text/plain' } });
        return new Response(req.method === 'HEAD' ? null : f.data, { headers: { ...SECURITY, 'Content-Type': f.type, 'Cache-Control': 'public, max-age=31536000, immutable' } });
      }
      if (!p.startsWith('/api/')) return new Response('Not found', { status: 404, headers: { ...SECURITY, 'Content-Type': 'text/plain' } });
      const auth = await authRoute(req, p, secure);
      if (auth) return auth;
      const isAdminRoute = p.startsWith('/api/admin/');
      const admin = isAdminRoute ? await currentAdmin(req) : null;
      if (isAdminRoute) {
        if (!admin) throw new ApiError(401, 'Silakan login sebagai admin.');
        if (req.method !== 'GET' && req.headers.get('x-requested-with') !== 'go-manager') throw new ApiError(403, 'Permintaan ditolak.');
      } else if (req.method !== 'GET') {
        const lim = ['/api/public/check', '/api/public/track', '/api/public/voucher'].includes(p) ? checkLimit : publicWriteLimit;
        if (!lim(clientIp(req))) throw new ApiError(429, 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.');
      }
      return json(200, await runCore(req, url, p, admin));
    } catch (err) {
      if (err instanceof ApiError || (err && err.status && err.message)) return json(err.status, { error: err.message, fields: err.fields || null });
      console.error(err);
      return json(500, { error: 'Terjadi kesalahan di server. Silakan coba lagi.' });
    }
  }

  /** Optional: fill an empty database with demo data (used by the local test runner). */
  async function seedDemo(buildDemo) {
    await init();
    const base = await loadSnapshot();
    if (base.docs.products.size) return false;
    const { store, writes } = requestStore(base);
    const core = createCore({ store, randomBytes });
    await buildDemo(core, store);
    await commit(base, writes());
    return true;
  }

  return { handle, seedDemo };
}
