/* GO Manager — shared UI helpers (public page + admin). */
(function () {
  'use strict';

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let CUR = 'Rp';
  const rp = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? `−${CUR} ` : `${CUR} `) + Math.abs(v).toLocaleString('id-ID'); };
  const setCurrency = (sym) => { if (sym) CUR = sym; };
  const curSymbol = () => CUR;

  /* Theme: one main colour (shades are derived) + a heading font from Google Fonts. */
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => '#' + a.map((x, i) => Math.round(x + (b[i] - x) * t).toString(16).padStart(2, '0')).join('');
  function applyTheme(t) {
    if (!t) return;
    const r = document.documentElement.style;
    if (/^#[0-9a-f]{6}$/i.test(t.color || '')) {
      const c = hex(t.color); const k = [0, 0, 0]; const w = [255, 255, 255];
      r.setProperty('--burgundy', t.color);
      r.setProperty('--burgundy-dark', mix(c, k, 0.32));
      r.setProperty('--burgundy-2', mix(c, w, 0.16));
      r.setProperty('--burgundy-soft', mix(c, w, 0.86));
      r.setProperty('--paper', mix(c, w, 0.93));
      r.setProperty('--grid', `rgba(${c.join(',')}, .07)`);
      r.setProperty('--ink', mix(c, k, 0.55));
      r.setProperty('--ink-2', mix(c, [90, 90, 90], 0.45));
      r.setProperty('--muted', mix(c, [150, 150, 150], 0.6));
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.color);
    }
    if (t.font) {
      const id = 'theme-font';
      const href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(t.font).replace(/%20/g, '+')}:wght@500;600;700&display=swap`;
      let l = document.getElementById(id);
      if (t.font === 'Fredoka') { l?.remove(); r.removeProperty('--display'); return; }
      if (!l) { l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; document.head.appendChild(l); }
      if (l.href !== href) l.href = href;
      r.setProperty('--display', `'${t.font}', 'Fredoka', 'Nunito', system-ui, sans-serif`);
    }
  }
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const MONTHS_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function fmtDate(d) {
    if (!d) return '—';
    const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
    return y ? `${day} ${MONTHS[m - 1]} ${y}` : '—';
  }
  const fmtMonth = (m) => { const [y, mo] = String(m).split('-').map(Number); return y ? `${MONTHS_LONG[mo - 1]} ${y}` : m; };
  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function localToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function daysUntil(date) {
    if (!date) return null;
    const t = new Date(localToday() + 'T00:00:00'); const d = new Date(String(date).slice(0, 10) + 'T00:00:00');
    return Math.round((d - t) / 86400000);
  }
  function timeAgo(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'baru saja';
    if (s < 3600) return `${Math.floor(s / 60)} menit lalu`;
    if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
    if (s < 86400 * 7) return `${Math.floor(s / 86400)} hari lalu`;
    return fmtDate(new Date(iso).toISOString());
  }

  class ApiError extends Error { constructor(msg, status, fields) { super(msg); this.status = status; this.fields = fields; } }
  async function api(path, { method = 'GET', body, form, query } = {}) {
    let url = path;
    if (query) {
      const q = new URLSearchParams();
      Object.entries(query).forEach(([k, v]) => { if (v !== '' && v != null) q.set(k, v); });
      const s = q.toString(); if (s) url += '?' + s;
    }
    const opts = { method, headers: { 'X-Requested-With': 'go-manager' }, credentials: 'same-origin' };
    if (form) opts.body = form;
    else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
    let res;
    try { res = await fetch(url, opts); } catch { throw new ApiError('Koneksi bermasalah. Periksa internet kamu lalu coba lagi.', 0); }
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) throw new ApiError(data.error || 'Terjadi kesalahan.', res.status, data.fields);
    return data;
  }

  function toast(msg, type = '') {
    let wrap = document.querySelector('.toast-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; wrap.setAttribute('role', 'status'); document.body.appendChild(wrap); }
    const t = document.createElement('div');
    t.className = 'toast ' + type; t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; }, 2800);
    setTimeout(() => t.remove(), 3200);
  }

  /** In-page confirm/prompt. Resolves true/false, or text/null when input:true. */
  function dialog({ title, message = '', ok = 'OK', cancel = 'Batal', danger = false, input = false, placeholder = '', value = '' }) {
    return new Promise((resolve) => {
      const ov = document.createElement('div'); ov.className = 'overlay dialog-overlay';
      const d = document.createElement('div'); d.className = 'dialog'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-modal', 'true');
      d.innerHTML = `<h3>${esc(title)}</h3>${message ? `<p class="muted" style="white-space:pre-line;margin:0">${esc(message)}</p>` : ''}
        ${input ? `<input class="input" id="dlgIn" style="margin-top:14px" placeholder="${esc(placeholder)}" value="${esc(value)}">` : ''}
        <div class="actions"><button class="btn btn-ghost btn-sm" data-r="0">${esc(cancel)}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'} btn-sm" data-r="1">${esc(ok)}</button></div>`;
      const done = (v) => { ov.remove(); d.remove(); document.removeEventListener('keydown', key, true); resolve(input ? (v ? d.querySelector('#dlgIn').value : null) : v); };
      const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } if (e.key === 'Enter' && input) { e.preventDefault(); done(true); } };
      d.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); });
      ov.addEventListener('click', () => done(false));
      document.addEventListener('keydown', key, true);
      document.body.append(ov, d);
      (input ? d.querySelector('#dlgIn') : d.querySelector('[data-r="1"]')).focus();
    });
  }

  /* Side sheet: only one at a time. */
  let sheetEl = null; let sheetOv = null; let sheetKey = null;
  function openSheet({ title, body = '', foot = '', wide = false, onClose }) {
    closeSheet(true);
    sheetOv = document.createElement('div'); sheetOv.className = 'overlay';
    sheetEl = document.createElement('aside'); sheetEl.className = 'sheet' + (wide ? ' wide' : '');
    sheetEl.setAttribute('role', 'dialog'); sheetEl.setAttribute('aria-modal', 'true'); sheetEl.setAttribute('aria-label', title);
    sheetEl.innerHTML = `<div class="sheet-head"><h2>${esc(title)}</h2><button class="btn btn-plain btn-icon" data-close aria-label="Tutup">${icons.x}</button></div>
      <div class="sheet-body">${body}</div>${foot ? `<div class="sheet-foot">${foot}</div>` : ''}`;
    sheetEl._onClose = onClose;
    sheetOv.addEventListener('click', () => closeSheet());
    sheetEl.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });
    sheetKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.dialog')) closeSheet(); };
    document.addEventListener('keydown', sheetKey);
    document.body.append(sheetOv, sheetEl);
    document.body.style.overflow = 'hidden';
    return sheetEl;
  }
  function closeSheet(silent) {
    if (!sheetEl) return;
    const cb = sheetEl._onClose;
    sheetEl.remove(); sheetOv.remove(); document.removeEventListener('keydown', sheetKey);
    sheetEl = null; sheetOv = null; document.body.style.overflow = '';
    if (!silent && cb) cb();
  }
  const sheetBody = () => sheetEl && sheetEl.querySelector('.sheet-body');
  const setSheetTitle = (t) => { if (sheetEl) sheetEl.querySelector('.sheet-head h2').textContent = t; };

  function setErrors(root, fields) {
    root.querySelectorAll('.field.err').forEach((f) => { f.classList.remove('err'); f.querySelector('.err-text')?.remove(); });
    if (!fields) return;
    let first = null;
    for (const [k, msg] of Object.entries(fields)) {
      const f = root.querySelector(`[data-f="${k}"]`);
      if (!f) continue;
      f.classList.add('err');
      const s = document.createElement('span'); s.className = 'err-text'; s.textContent = msg; f.appendChild(s);
      first = first || f;
    }
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* */ } ta.remove(); return ok;
    }
  }
  const waNum = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('0') ? '62' + d.slice(1) : d; };
  const waLink = (p, text) => `https://wa.me/${waNum(p)}${text ? '?text=' + encodeURIComponent(text) : ''}`;
  const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  const BADGE = {
    Pending: 'b-warn', Confirmed: 'b-info', Paid: 'b-ok', Ordered: 'b-lilac', Shipped: 'b-info', Arrived: 'b-teal', Completed: 'b-ok', Cancelled: 'b-gray',
    Partial: 'b-warn', Unpaid: 'b-bad', open: 'b-ok', closed: 'b-gray', soldout: 'b-bad',
    confirmed: 'b-ok', pending: 'b-warn', rejected: 'b-bad',
    'Belum dikirim': 'b-gray', Dikemas: 'b-warn', Dikirim: 'b-info', 'Dalam perjalanan': 'b-lilac', Diterima: 'b-ok'
  };
  const LABEL = { Paid: 'Lunas', Partial: 'Sebagian', Unpaid: 'Belum bayar', open: 'Open', closed: 'Closed', soldout: 'Sold out', confirmed: 'Terkonfirmasi', pending: 'Menunggu', rejected: 'Ditolak' };
  const LOWER_LABELS = ['open', 'closed', 'soldout', 'confirmed', 'pending', 'rejected'];
  const badge = (s) => `<span class="badge ${BADGE[s] || 'b-gray'}">${esc(LOWER_LABELS.includes(s) ? LABEL[s] : s)}</span>`;
  const payBadge = (s) => `<span class="badge ${BADGE[s] || 'b-gray'}">${esc(LABEL[s] || s)}</span>`;

  const loader = () => '<div class="loader"><div class="spin"></div></div>';
  const EMPTY_ART = `<svg viewBox="0 0 160 120" aria-hidden="true"><ellipse cx="80" cy="104" rx="56" ry="8" fill="#FAD9E3"/>
    <path d="M40 46 L80 30 L120 46 L120 92 L80 108 L40 92Z" fill="#D6E8FA" stroke="#D2507A" stroke-width="2" stroke-linejoin="round"/>
    <path d="M40 46 L80 62 L120 46 M80 62 V108" fill="none" stroke="#D2507A" stroke-width="2" stroke-linejoin="round"/>
    <path d="M58 38 L98 54" stroke="#FFEDB3" stroke-width="6" stroke-linecap="round"/>
    <path d="M128 22c1 6 3 8 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-1 8-3 9-9z" fill="#F6A9C0"/><circle cx="30" cy="30" r="3" fill="#FBDC85"/></svg>`;
  const empty = (title, text = '', action = '') => `<div class="empty fade-in"><img class="mascot" src="img/mascot-bunny.png" alt=""><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;

  function pager(p, onGo) {
    if (!p || p.pages <= 1) return p && p.total ? `<div class="pager"><span class="small muted">${p.total} data</span></div>` : '';
    const nums = [];
    for (let i = 1; i <= p.pages; i++) if (i === 1 || i === p.pages || Math.abs(i - p.page) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
    const id = 'pg' + Math.random().toString(36).slice(2, 7);
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b && !b.disabled) onGo(Number(b.dataset.p)); });
    });
    return `<div class="pager" id="${id}"><span class="small muted">${(p.page - 1) * p.pageSize + 1}–${Math.min(p.total, p.page * p.pageSize)} dari ${p.total}</span>
      <div class="pages"><button data-p="${p.page - 1}" ${p.page <= 1 ? 'disabled' : ''} aria-label="Sebelumnya">‹</button>
      ${nums.map((n) => (n === '…' ? '<button disabled>…</button>' : `<button data-p="${n}" class="${n === p.page ? 'on' : ''}">${n}</button>`)).join('')}
      <button data-p="${p.page + 1}" ${p.page >= p.pages ? 'disabled' : ''} aria-label="Berikutnya">›</button></div></div>`;
  }

  /** Bind an image file input to a preview element; validates type & size. */
  /* Big phone photos are resized in the browser before upload (max 2000 px, JPEG),
     so uploads stay small and fast and fit every hosting limit. Logos/QRIS keep their format. */
  const MAX_SEND = 4 * 1024 * 1024;
  async function shrinkImage(f) {
    if (f.size <= 1.5 * 1024 * 1024) return f;
    try {
      const bmp = await createImageBitmap(f);
      const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      for (const q of [0.86, 0.75, 0.6]) {
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
        if (blob && blob.size <= MAX_SEND) return new File([blob], f.name.replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg', { type: 'image/jpeg' });
      }
    } catch { /* fall through: send the original */ }
    return f;
  }
  function bindUpload(input, preview, { onFile } = {}) {
    input.addEventListener('change', async () => {
      let f = input.files[0];
      if (!f) return;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type) || !/\.(jpe?g|png|webp)$/i.test(f.name)) { toast('File harus JPG, JPEG, PNG, atau WEBP.', 'bad'); input.value = ''; return; }
      if (f.size > 25 * 1024 * 1024) { toast('Ukuran file terlalu besar (maks 25 MB).', 'bad'); input.value = ''; return; }
      if (!['logoWide', 'qris'].includes(input.name)) f = await shrinkImage(f);
      if (f.size > MAX_SEND) { toast('Ukuran gambar maksimal 4 MB. Coba kecilkan dulu.', 'bad'); input.value = ''; return; }
      const url = URL.createObjectURL(f);
      if (preview && preview.isConnected) preview.outerHTML = `<img class="thumb" src="${url}" alt="Pratinjau">`;
      else if (preview) { const t = input.closest('.upload')?.querySelector('.thumb'); if (t) t.outerHTML = `<img class="thumb" src="${url}" alt="Pratinjau">`; }
      const label = input.closest('.upload')?.querySelector('b');
      if (label) label.textContent = f.name;
      onFile && onFile(f, url);
    });
  }
  const uploadBox = (name, label, hint = 'JPG, PNG, atau WEBP · foto besar otomatis dikecilkan', current = '') => `
    <label class="upload">${current ? `<img class="thumb" src="${esc(current)}" alt="">` : `<span class="thumb">${icons.image}</span>`}
      <span><b>${esc(label)}</b><span class="hint">${esc(hint)}</span></span>
      <input type="file" name="${name}" accept="image/jpeg,image/png,image/webp"></label>`;

  /* Download helper (CSV / XLSX). Falls back to a copy dialog where downloads are blocked. */
  function download(filename, blob, fallbackText) {
    if (window.GO_PREVIEW) { return showCopy(filename, fallbackText); }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function showCopy(filename, text) {
    if (text == null) { toast('Di mode preview, download tidak tersedia. Gunakan Export CSV untuk menyalin data.', 'bad'); return; }
    const ok = await dialog({ title: `Salin ${filename}`, message: 'Mode preview tidak bisa mengunduh file. Salin isi CSV, lalu tempel ke Excel / Google Sheets.', ok: 'Salin CSV' });
    if (ok) toast((await copyText(text)) ? 'CSV disalin' : 'Gagal menyalin', 'ok');
  }
  function toCSV(cols, rows) {
    const cell = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [cols.map((c) => cell(c.label)).join(','), ...rows.map((r) => cols.map((c) => cell(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','))].join('\r\n');
  }

  const P = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
  const icons = {
    home: `<svg viewBox="0 0 24 24" ${P}><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/></svg>`,
    bag: `<svg viewBox="0 0 24 24" ${P}><path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>`,
    card: `<svg viewBox="0 0 24 24" ${P}><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/></svg>`,
    users: `<svg viewBox="0 0 24 24" ${P}><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.6-1.6-4.8-4-5.6"/></svg>`,
    box: `<svg viewBox="0 0 24 24" ${P}><path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/></svg>`,
    truck: `<svg viewBox="0 0 24 24" ${P}><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/></svg>`,
    chart: `<svg viewBox="0 0 24 24" ${P}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`,
    gear: `<svg viewBox="0 0 24 24" ${P}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`,
    bell: `<svg viewBox="0 0 24 24" ${P}><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" ${P}><path d="M12 5v14M5 12h14"/></svg>`,
    x: `<svg viewBox="0 0 24 24" ${P}><path d="M6 6l12 12M18 6L6 18"/></svg>`,
    menu: `<svg viewBox="0 0 24 24" ${P}><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
    search: `<svg viewBox="0 0 24 24" ${P}><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" ${P}><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>`,
    edit: `<svg viewBox="0 0 24 24" ${P}><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" ${P}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`,
    check: `<svg viewBox="0 0 24 24" ${P}><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
    image: `<svg viewBox="0 0 24 24" ${P}><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>`,
    wa: `<svg viewBox="0 0 24 24" ${P}><path d="M4 20l1.3-4A8 8 0 1 1 8 18.8z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1c-1 0-2.5-1.5-2.5-2.5l1-1-1-2z"/></svg>`,
    ext: `<svg viewBox="0 0 24 24" ${P}><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>`,
    logout: `<svg viewBox="0 0 24 24" ${P}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4"/></svg>`,
    download: `<svg viewBox="0 0 24 24" ${P}><path d="M12 4v11M7 10l5 5 5-5M4 20h16"/></svg>`,
    clock: `<svg viewBox="0 0 24 24" ${P}><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`,
    wallet: `<svg viewBox="0 0 24 24" ${P}><path d="M4 7a2 2 0 0 1 2-2h11v4"/><rect x="4" y="7" width="16" height="12" rx="2.5"/><path d="M16 13h2"/></svg>`,
    trend: `<svg viewBox="0 0 24 24" ${P}><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>`,
    receipt: `<svg viewBox="0 0 24 24" ${P}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>`,
    arrow: `<svg viewBox="0 0 24 24" ${P}><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
    back: `<svg viewBox="0 0 24 24" ${P}><path d="M15 18l-6-6 6-6"/></svg>`,
    gift: `<svg viewBox="0 0 24 24" ${P}><rect x="4" y="9" width="16" height="11" rx="2"/><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1.5S10 9 12 9zm0 0c2-4 6-4 6-1.5S14 9 12 9z"/></svg>`,
    star: `<svg viewBox="0 0 24 24" ${P}><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>`,
    send: `<svg viewBox="0 0 24 24" ${P}><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg>`,
    store: `<svg viewBox="0 0 24 24" ${P}><path d="M3 9l1.5-5h15L21 9M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0V9zM5 13v7h14v-7M9 20v-5h6v5"/></svg>`,
    hourglass: `<svg viewBox="0 0 24 24" ${P}><path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9"/></svg>`,
    printer: `<svg viewBox="0 0 24 24" ${P}><path d="M7 9V3h10v6M7 17H5a2 2 0 01-2-2v-4a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2h-2M7 14h10v7H7z"/></svg>`,
    upload: `<svg viewBox="0 0 24 24" ${P}><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>`
  };

  /** Printable invoice / nota for one order (member or admin view). */
  function showInvoice(o, go) {
    document.querySelector('.invoice-wrap')?.remove();
    const w = document.createElement('div');
    w.className = 'invoice-wrap';
    const paid = o.paid || 0;
    const pays = (o.payments || []).filter((p) => p.status === 'confirmed');
    const status = o.total > 0 && paid >= o.total ? 'LUNAS' : paid > 0 ? 'SEBAGIAN' : 'BELUM BAYAR';
    w.innerHTML = `<div class="invoice" role="dialog" aria-label="Nota ${esc(o.id)}">
      <div class="inv-head">${go.logoWide ? `<img src="${esc(go.logoWide)}" alt="${esc(go.goName)}">` : `<b>${esc(go.goName)}</b>`}
        <div class="inv-title"><span>NOTA PESANAN</span><b class="mono">${esc(o.id)}</b><small>${fmtDateTime(o.createdAt)}</small></div></div>
      <div class="inv-meta"><div><small>Untuk</small><b>${esc(o.memberName)}</b><span>@${esc(o.username)}${o.contact ? ` · ${esc(o.contact)}` : ''}</span></div>
        <div class="inv-stamp s-${status === 'LUNAS' ? 'ok' : status === 'SEBAGIAN' ? 'part' : 'no'}">${status}</div></div>
      <table class="inv-tbl"><thead><tr><th>Produk</th><th class="num">Harga</th><th class="num">Qty</th><th class="num">Subtotal</th></tr></thead>
        <tbody>${o.items.map((i) => `<tr><td>${esc(i.name)}${i.variant ? `<small>${esc(i.variant)}</small>` : ''}</td><td class="num">${rp(i.price)}</td><td class="num">${i.qty}</td><td class="num">${rp(i.subtotal)}</td></tr>`).join('')}</tbody></table>
      <dl class="inv-sum"><dt>Subtotal</dt><dd>${rp(o.itemsTotal)}</dd>
        ${o.discount ? `<dt>Voucher ${esc(o.voucherCode)}</dt><dd>−${rp(o.discount)}</dd>` : ''}
        ${o.shippingFee ? `<dt>Ongkir</dt><dd>${rp(o.shippingFee)}</dd>` : ''}${o.extraFee ? `<dt>Biaya tambahan</dt><dd>${rp(o.extraFee)}</dd>` : ''}
        <dt class="t">Total</dt><dd class="t">${rp(o.total)}</dd><dt>Sudah dibayar</dt><dd>${rp(paid)}</dd><dt class="t">Sisa tagihan</dt><dd class="t">${rp(Math.max(0, o.total - paid))}</dd></dl>
      ${pays.length ? `<div class="inv-pays"><small>Riwayat pembayaran</small>${pays.map((p) => `<div><span>${fmtDate(p.date)} · ${esc(p.type)}</span><b>${rp(p.amount)}</b></div>`).join('')}</div>` : ''}
      <p class="inv-foot">Terima kasih sudah order di ${esc(go.goName)} ♡${go.contact ? `<br>WhatsApp admin: ${esc(go.contact)}` : ''}</p>
      <div class="invoice-actions">${window.GO_PREVIEW ? '<span class="xs muted">Mode preview: screenshot nota ini untuk menyimpan.</span>' : '<button class="btn btn-primary btn-sm" data-print>Cetak / Simpan PDF</button>'}<button class="btn btn-ghost btn-sm" data-x>Tutup</button></div>
    </div>`;
    w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-x]')) w.remove(); if (e.target.closest('[data-print]')) window.print(); });
    document.body.appendChild(w);
  }

  /** 1250 → "1,25 kg", 350 → "350 g". */
  const fmtWeight = (g) => { g = Number(g) || 0; return g >= 1000 ? `${(g / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg` : `${g.toLocaleString('id-ID')} g`; };

  window.UI = { setCurrency, curSymbol, applyTheme, fmtWeight, showInvoice, esc, rp, fmtDate, fmtMonth, fmtDateTime, localToday, daysUntil, timeAgo, api, ApiError, toast, dialog, openSheet, closeSheet, sheetBody, setSheetTitle, setErrors, copyText, waLink, debounce, badge, payBadge, loader, empty, pager, bindUpload, uploadBox, download, toCSV, icons, LABEL };
})();
