'use strict';
/**
 * GO Manager — HTTP server. Zero dependencies (Node.js >= 22.5).
 *   Public GO page:   /            (members, no login)
 *   Admin dashboard:  /admin       (login required)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { createCore, ApiError } = require('../core/logic');
const { createSqliteStore } = require('./store-sqlite');
const { parseMultipart } = require('./multipart');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const CORE_FILE = path.join(ROOT, 'core', 'logic.js');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const FILES = { public: path.join(DATA_DIR, 'files', 'public'), private: path.join(DATA_DIR, 'files', 'private') };
Object.values(FILES).forEach((d) => fs.mkdirSync(d, { recursive: true }));
const PORT = Number(process.env.PORT) || 3000;
const SESSION_HOURS = 12;
const MAX_UPLOAD = 5 * 1024 * 1024;

const store = createSqliteStore(DATA_DIR);
const db = store.db;

/* ---------------- passwords & first admin ---------------- */
const hashPassword = (pw, salt = crypto.randomBytes(16).toString('hex')) => ({ hash: crypto.scryptSync(pw, salt, 64).toString('hex'), salt });
function verifyPassword(pw, salt, hex) {
  const a = crypto.scryptSync(String(pw), salt, 64);
  const b = Buffer.from(hex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
(function ensureAdmin() {
  if (db.prepare('SELECT COUNT(*) AS n FROM admins').get().n > 0) return;
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const { hash, salt } = hashPassword(password);
  db.prepare('INSERT INTO admins (username, pass_hash, salt) VALUES (?, ?, ?)').run(username, hash, salt);
  console.log(`\n  Admin account created → username: ${username}`);
  console.log(process.env.ADMIN_PASSWORD ? '  password: (from ADMIN_PASSWORD)\n' : `  password: ${password}\n  Save it now, then change it in Admin → Pengaturan.\n`);
})();

/* ---------------- file storage ---------------- */
function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}
async function saveFile(visibility, file, label) {
  if (!file || !file.data || !file.data.length) return null;
  if (file.data.length > MAX_UPLOAD) throw new ApiError(422, `${label} maksimal 5 MB.`);
  if (!/\.(jpe?g|png|webp)$/i.test(file.filename || '')) throw new ApiError(422, `${label} harus berupa JPG, JPEG, PNG, atau WEBP.`);
  const ext = sniffImage(file.data);
  if (!ext) throw new ApiError(422, `${label} bukan file gambar yang valid.`);
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(10).toString('hex')}.${ext}`;
  await fs.promises.writeFile(path.join(FILES[visibility], name), file.data);
  return visibility === 'public' ? `/files/public/${name}` : `/api/admin/files/${name}`;
}
function removeFile(url) {
  const m = /^\/(?:files\/public|api\/admin\/files)\/([\w.-]+)$/.exec(url || '');
  if (!m) return;
  const dir = url.startsWith('/files/public') ? FILES.public : FILES.private;
  fs.unlink(path.join(dir, path.basename(m[1])), () => {});
}

/* ---------------- live courier tracking (RajaOngkir / Komerce) ---------------- */
async function trackShipment({ courier, resi, apiKey, phoneLast5 }) {
  const base = process.env.TRACKING_API_URL || 'https://rajaongkir.komerce.id/api/v1/track/waybill';
  const url = `${base}?awb=${encodeURIComponent(resi)}&courier=${encodeURIComponent(courier)}`;
  const form = new URLSearchParams({ awb: resi, courier });
  if (phoneLast5) form.set('last_phone_number', phoneLast5);
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { key: apiKey, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form, signal: AbortSignal.timeout(12000) });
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

const core = createCore({ store, saveFile, removeFile, trackShipment, randomBytes: (n) => crypto.randomBytes(n), timezone: process.env.GO_TIMEZONE || 'Asia/Jakarta' });

/* ---------------- http helpers ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
};
function sendJson(res, status, data, extra = {}) {
  res.writeHead(status, { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(data));
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] || 0) > limit) return reject(new ApiError(413, 'Ukuran upload terlalu besar (maks 5 MB).'));
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new ApiError(413, 'Ukuran upload terlalu besar (maks 5 MB).')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return { body: {}, files: {} };
  const type = req.headers['content-type'] || '';
  if (type.startsWith('multipart/form-data')) {
    const { fields, files } = parseMultipart(await readRaw(req, 6 * 1024 * 1024), type);
    return { body: fields, files };
  }
  const buf = await readRaw(req, 300 * 1024);
  if (!buf.length) return { body: {}, files: {} };
  try { return { body: JSON.parse(buf.toString('utf8')), files: {} }; } catch { throw new ApiError(400, 'Format data tidak valid.'); }
}
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((p) => p.trim().split('=')).filter((p) => p.length === 2).map(([k, v]) => [k, decodeURIComponent(v)]));
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
const secure = (req) => process.env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https';

function limiter(max, ms) {
  const hits = new Map();
  return (key) => {
    const now = Date.now(); const e = hits.get(key);
    if (!e || e.reset < now) { hits.set(key, { n: 1, reset: now + ms }); if (hits.size > 5000) hits.clear(); return true; }
    return ++e.n <= max;
  };
}
const loginLimit = limiter(10, 15 * 60e3);
const publicWriteLimit = limiter(30, 15 * 60e3);
const checkLimit = limiter(40, 15 * 60e3);

function currentAdmin(req) {
  const t = cookies(req).gom_session;
  if (!t || !/^[a-f0-9]{64}$/.test(t)) return null;
  const row = db.prepare('SELECT s.token, s.expires_at, a.id, a.username FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token = ?').get(t);
  if (!row) return null;
  if (row.expires_at < Date.now()) { db.prepare('DELETE FROM sessions WHERE token = ?').run(t); return null; }
  return { id: row.id, username: row.username, token: t };
}

/* ---------------- auth endpoints (server-only) ---------------- */
async function authRoute(req, res, p) {
  if (p === '/api/admin/login' && req.method === 'POST') {
    if (!loginLimit(clientIp(req))) throw new ApiError(429, 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.');
    const { body } = await readBody(req);
    const a = db.prepare('SELECT * FROM admins WHERE username = ?').get(String(body.username || '').trim());
    if (!a || !verifyPassword(body.password || '', a.salt, a.pass_hash)) throw new ApiError(401, 'Username atau password salah.');
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token, admin_id, expires_at) VALUES (?, ?, ?)').run(token, a.id, Date.now() + SESSION_HOURS * 3600e3);
    sendJson(res, 200, { admin: { username: a.username } }, { 'Set-Cookie': `gom_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${secure(req) ? '; Secure' : ''}` });
    return true;
  }
  if (p === '/api/admin/logout' && req.method === 'POST') {
    const a = currentAdmin(req);
    if (a) db.prepare('DELETE FROM sessions WHERE token = ?').run(a.token);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'gom_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' });
    return true;
  }
  if (p === '/api/admin/me' && req.method === 'GET') {
    const a = currentAdmin(req);
    if (!a) throw new ApiError(401, 'Belum login.');
    sendJson(res, 200, { admin: { username: a.username } });
    return true;
  }
  if (p === '/api/admin/password' && req.method === 'POST') {
    const a = currentAdmin(req);
    if (!a) throw new ApiError(401, 'Silakan login sebagai admin.');
    const { body } = await readBody(req);
    const row = db.prepare('SELECT * FROM admins WHERE id = ?').get(a.id);
    if (!verifyPassword(body.currentPassword || '', row.salt, row.pass_hash)) throw new ApiError(422, 'Password lama salah.', { currentPassword: 'Password salah' });
    const next = String(body.newPassword || '');
    if (next.length < 8) throw new ApiError(422, 'Password baru minimal 8 karakter.', { newPassword: 'Minimal 8 karakter' });
    const username = String(body.username || row.username).trim();
    if (!/^[A-Za-z0-9_.-]{3,40}$/.test(username)) throw new ApiError(422, 'Username hanya boleh huruf, angka, titik, strip, dan underscore.');
    const { hash, salt } = hashPassword(next);
    db.prepare('UPDATE admins SET username = ?, pass_hash = ?, salt = ? WHERE id = ?').run(username, hash, salt, a.id);
    db.prepare('DELETE FROM sessions WHERE admin_id = ? AND token != ?').run(a.id, a.token);
    sendJson(res, 200, { ok: true, username });
    return true;
  }
  if (p.startsWith('/api/admin/files/') && req.method === 'GET') {
    if (!currentAdmin(req)) throw new ApiError(401, 'Silakan login sebagai admin.');
    const file = path.join(FILES.private, path.basename(decodeURIComponent(p.slice('/api/admin/files/'.length))));
    if (!fs.existsSync(file)) throw new ApiError(404, 'File tidak ditemukan.');
    res.writeHead(200, { ...SECURITY, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' });
    fs.createReadStream(file).pipe(res);
    return true;
  }
  return false;
}

/* ---------------- static ---------------- */
function serveFile(res, file, cache = 'no-cache') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { ...SECURITY, 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, { ...SECURITY, 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
  });
}
function serveStatic(res, p) {
  if (p === '/admin' || p === '/admin/') { res.writeHead(302, { Location: '/admin.html' }); res.end(); return; }
  if (p.startsWith('/files/public/')) return serveFile(res, path.join(FILES.public, path.basename(p)), 'public, max-age=86400');
  if (p === '/js/logic.js') return serveFile(res, CORE_FILE);
  if (path.basename(p).startsWith('_')) return serveFile(res, '/nope');
  const target = path.normalize(path.join(PUBLIC_DIR, p));
  if (!target.startsWith(PUBLIC_DIR)) return serveFile(res, '/nope');
  if (p !== '/' && fs.existsSync(target) && fs.statSync(target).isFile()) return serveFile(res, target);
  return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
}

/* ---------------- server ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p.startsWith('/api/')) {
      if (await authRoute(req, res, p)) return;
      const isAdminRoute = p.startsWith('/api/admin/');
      const admin = isAdminRoute ? currentAdmin(req) : null;
      if (isAdminRoute) {
        if (!admin) throw new ApiError(401, 'Silakan login sebagai admin.');
        // CSRF guard: writes must come from our own scripts (custom header + SameSite cookie)
        if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'go-manager') throw new ApiError(403, 'Permintaan ditolak.');
      } else if (req.method !== 'GET') {
        const lim = ['/api/public/check', '/api/public/track', '/api/public/voucher'].includes(p) ? checkLimit : publicWriteLimit;
        if (!lim(clientIp(req))) throw new ApiError(429, 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.');
      }
      const { body, files } = await readBody(req);
      const data = await core.handle({ method: req.method, path: p.slice(4), query: Object.fromEntries(url.searchParams), body, files, admin: !!admin });
      return sendJson(res, 200, data);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new ApiError(405, 'Method not allowed');
    return serveStatic(res, decodeURIComponent(p));
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof ApiError || (err && err.status && err.message)) return sendJson(res, err.status, { error: err.message, fields: err.fields || null });
    console.error(err);
    return sendJson(res, 500, { error: 'Terjadi kesalahan di server. Silakan coba lagi.' });
  }
});

server.listen(PORT, () => {
  console.log(`  GO Manager running → http://localhost:${PORT}`);
  console.log(`  Admin dashboard    → http://localhost:${PORT}/admin`);
  console.log(`  Data folder        → ${DATA_DIR}`);
});
