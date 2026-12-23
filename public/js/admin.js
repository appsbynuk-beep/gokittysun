/* GO Manager — admin dashboard. */
(function () {
  'use strict';
  const U = window.UI;
  const { esc, rp, fmtDate, fmtMonth, fmtDateTime, localToday, timeAgo, api, toast, dialog, openSheet, closeSheet, setErrors, copyText, waLink, debounce, badge, payBadge, loader, empty, pager, bindUpload, uploadBox, download, toCSV, icons } = U;
  const root = document.getElementById('root');

  const ORDER_STATUSES = ['Pending', 'Confirmed', 'Paid', 'Ordered', 'Shipped', 'Arrived', 'Completed', 'Cancelled'];
  const STATUS_INFO = { Pending: 'Order masuk, belum dicek', Confirmed: 'Order dicek & disetujui', Paid: 'Pembayaran lunas', Ordered: 'Sudah dipesan ke seller', Shipped: 'Dalam pengiriman', Arrived: 'Barang sampai', Completed: 'Selesai', Cancelled: 'Dibatalkan' };
  const STATUS_COLOR = { Pending: '#D9A85B', Confirmed: '#7E9DBF', Paid: '#7FAF8C', Ordered: '#A493C1', Shipped: '#6F95BC', Arrived: '#6EA7A8', Completed: '#4F8461', Cancelled: '#C9C1BB' };
  const SHIP_STATUSES = ['Belum dikirim', 'Dikemas', 'Dikirim', 'Dalam perjalanan', 'Diterima'];
  const PAY_TYPES = ['DP', 'Pelunasan', 'Lunas', 'Lainnya'];
  const EXPENSE_CATS = ['Modal produk', 'Ongkir internasional', 'Ongkir domestik', 'Biaya tambahan', 'Biaya admin', 'Lainnya'];
  let COURIERS = ['JNE', 'J&T Express', 'SiCepat', 'AnterAja', 'POS Indonesia', 'Ninja Xpress', 'Lion Parcel', 'TIKI', 'ID Express', 'SAP Express', 'Wahana', 'REX', 'Sentral Cargo'];
  const NAV = [
    { id: 'dashboard', label: 'Dashboard', icon: 'home' },
    { id: 'orders', label: 'Order', icon: 'bag' },
    { id: 'payments', label: 'Pembayaran', icon: 'card' },
    { id: 'members', label: 'Member', icon: 'users' },
    { id: 'products', label: 'Produk', icon: 'box' },
    { id: 'waitlist', label: 'Waiting list', icon: 'hourglass' },
    { id: 'suppliers', label: 'Supplier', icon: 'store' },
    { id: 'shipping', label: 'Pengiriman', icon: 'truck' },
    { id: 'finance', label: 'Rekap & Keuangan', icon: 'chart' },
    { id: 'konten', label: 'Promo & Konten', icon: 'gift' },
    { id: 'settings', label: 'Pengaturan', icon: 'gear' }
  ];
  const A = { admin: null, settings: null, products: [], notif: { unread: 0, latest: null, items: [] }, pendingPay: 0, preset: null, st: {}, timer: null };
  const CUR_SYMBOLS = { IDR: 'Rp', MYR: 'RM', SGD: 'S$', USD: '$', PHP: '₱', THB: '฿' };
  const THEME_FONTS = ['Fredoka', 'Nunito', 'Quicksand', 'Poppins', 'Baloo 2', 'Comfortaa', 'Playfair Display'];
  const THEME_PRESETS = [['Burgundy', '#6E2139'], ['Pink', '#C2416B'], ['Ungu', '#6B3FA0'], ['Biru', '#2A6F97'], ['Hijau', '#2F7A5B'], ['Cokelat', '#7A4E2D'], ['Hitam', '#2B2B2B']];
  function applyLook() { U.setCurrency(CUR_SYMBOLS[A.settings.currency || 'IDR']); U.applyTheme(A.settings.theme); }
  const ico = (n, s = 18) => icons[n].replace('<svg', `<svg width="${s}" height="${s}"`);
  const money = (v) => Number(String(v ?? '').replace(/[^\d]/g, '')) || 0;
  const fmtInput = (el) => el.addEventListener('input', () => { const v = el.value.replace(/\D/g, ''); el.value = v ? Number(v).toLocaleString('id-ID') : ''; });
  const err = (e) => { if (e && e.status === 401) { toast('Sesi berakhir, silakan login lagi.', 'bad'); renderLogin(); return; } toast(e.message || 'Terjadi kesalahan', 'bad'); };
  const td = (label, html, cls = '') => `<td data-l="${esc(label)}" class="${cls}">${html}</td>`;

  /* ============================================================ */
  /* Auth                                                          */
  /* ============================================================ */
  async function boot() {
    root.innerHTML = loader();
    try { A.admin = (await api('/api/admin/me')).admin; await shell(); } catch { renderLogin(); }
  }
  function renderLogin() {
    clearInterval(A.timer);
    closeSheet(true);
    root.innerHTML = `<div class="login"><div class="card fade-in">
      <img class="mascot" src="img/logo-wide.png" alt="">
      <h1>Masuk admin</h1><p class="muted small">Kelola group order, pembayaran, dan rekap.</p>
      <form id="lf" novalidate style="margin-top:18px">
        <div id="lerr"></div>
        <div class="field"><label for="u">Username</label><input class="input" id="u" name="username" autocomplete="username" required></div>
        <div class="field"><label for="p">Password</label><input class="input" id="p" name="password" type="password" autocomplete="current-password" required></div>
        <button class="btn btn-primary btn-block" type="submit">Masuk</button>
      </form>
      <p class="small center" style="margin:18px 0 0"><a href="index.html">← Lihat halaman GO</a></p></div></div>`;
    const f = document.getElementById('lf');
    f.username.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = f.querySelector('button'); b.disabled = true;
      try { A.admin = (await api('/api/admin/login', { method: 'POST', body: { username: f.username.value.trim(), password: f.password.value } })).admin; if (!location.hash) location.hash = 'dashboard'; await shell(); }
      catch (x) { document.getElementById('lerr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; b.disabled = false; }
    };
  }

  /* ============================================================ */
  /* Shell, navigation, notifications                              */
  /* ============================================================ */
  async function shell() {
    try { const r = await api('/api/admin/settings'); A.settings = r.settings; COURIERS = r.couriers.map((c) => c.name); A.trackingSupported = r.trackingSupported; applyLook(); } catch (e) { return err(e); }
    root.innerHTML = `<div class="shell">
      <aside class="side" id="side">
        <div class="brand">${A.settings.logoWide ? `<img class="side-logo" src="${esc(A.settings.logoWide)}" alt="${esc(A.settings.goName)}"><span class="sr-only" id="sideName">${esc(A.settings.goName)}</span>` : `<img src="img/mascot-fox.png" alt=""><div><b id="sideName">${esc(A.settings.goName)}</b><span>Admin</span></div>`}</div>
        ${NAV.map((n) => `<a class="nav-a" href="#${n.id}" data-nav="${n.id}">${icons[n.icon]}<span>${n.label}</span>${n.id === 'payments' ? '<span class="n" id="navPay" hidden></span>' : ''}${n.id === 'waitlist' ? '<span class="n" id="navWait" hidden></span>' : ''}</a>`).join('')}
        <div class="foot">
          <a class="side-me" href="#settings"><span class="av">${esc((A.settings.adminProfile?.displayName || A.admin.username || 'A').trim().charAt(0).toUpperCase())}</span><span><b>${esc(A.settings.adminProfile?.displayName || A.admin.username)}</b><small>@${esc(A.admin.username)}</small></span></a>
          <a class="nav-a" href="index.html" target="_blank" rel="noopener">${icons.ext}<span>Lihat halaman GO</span></a>
          <button class="nav-a" id="logout">${icons.logout}<span>Keluar</span></button>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="btn btn-plain btn-icon menu-btn" id="menuBtn" aria-label="Menu">${icons.menu}</button>
          <h1 id="pageTitle"></h1>
          <button class="btn btn-primary btn-sm hide-sm" id="topNew">${ico('plus', 16)} Order baru</button>
          <button class="btn btn-plain btn-icon bell" id="bell" aria-label="Notifikasi">${icons.bell}<span class="dot" id="bellDot" hidden></span></button>
        </header>
        <div class="content" id="content"></div>
      </div>
    </div>`;
    const side = document.getElementById('side');
    const closeSide = () => { side.classList.remove('open'); document.getElementById('sideOv')?.remove(); };
    document.getElementById('menuBtn').onclick = () => { side.classList.add('open'); const o = document.createElement('div'); o.className = 'overlay'; o.id = 'sideOv'; o.style.zIndex = 110; o.onclick = closeSide; document.body.appendChild(o); };
    side.addEventListener('click', (e) => { if (e.target.closest('a')) closeSide(); });
    document.getElementById('logout').onclick = async () => { try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* */ } A.admin = null; renderLogin(); };
    document.getElementById('topNew').onclick = () => orderEditor(null);
    document.getElementById('bell').onclick = toggleNotif;
    window.onhashchange = route;
    route();
    pollNotif(true);
    clearInterval(A.timer);
    A.timer = setInterval(() => pollNotif(false), 20000);
  }
  function go(page, preset) { A.preset = preset || null; if (location.hash === '#' + page) route(); else location.hash = page; }
  function route() {
    if (!A.admin) return;
    const id = location.hash.replace('#', '') || 'dashboard';
    const nav = NAV.find((n) => n.id === id) || NAV[0];
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === nav.id));
    document.getElementById('pageTitle').textContent = nav.label;
    document.getElementById('notifPanel')?.remove();
    A.page = nav.id;
    render();
  }
  async function render() {
    const c = document.getElementById('content'); if (!c) return;
    const fresh = c.cloneNode(false); c.replaceWith(fresh);
    if (!fresh.innerHTML) fresh.innerHTML = loader();
    try { await PAGES[A.page](fresh); } catch (e) { if (e.status === 401) return err(e); fresh.innerHTML = `<div class="alert alert-bad">${esc(e.message)}</div>`; }
  }
  const refresh = () => render();

  async function pollNotif(first) {
    try {
      const [n, p] = await Promise.all([api('/api/admin/notifications'), api('/api/admin/payments', { query: { status: 'pending', pageSize: 5 } })]);
      if (!first && n.latest && A.notif.latest && n.latest > A.notif.latest) {
        const fresh = n.items.filter((x) => x.createdAt > A.notif.latest);
        fresh.slice(0, 2).forEach((x) => toast(x.text));
        if (['dashboard', 'orders', 'payments'].includes(A.page) && !document.querySelector('.sheet')) refresh();
      }
      A.notif = n; A.pendingPay = p.total;
      const nw = document.getElementById('navWait'); if (nw) { nw.hidden = !n.waitlist; nw.textContent = n.waitlist; }
      const dot = document.getElementById('bellDot');
      if (dot) { dot.hidden = !n.unread; dot.textContent = n.unread > 9 ? '9+' : n.unread; }
      const np = document.getElementById('navPay');
      if (np) { np.hidden = !p.total; np.textContent = p.total; }
    } catch (e) { if (e.status === 401) renderLogin(); }
  }
  async function toggleNotif() {
    const ex = document.getElementById('notifPanel');
    if (ex) { ex.remove(); return; }
    await pollNotif(true);
    const el = document.createElement('div'); el.className = 'notif'; el.id = 'notifPanel';
    const items = A.notif.items || [];
    el.innerHTML = `<div class="notif-head"><b>Notifikasi</b><span class="spacer"></span>${A.notif.unread ? '<button class="btn btn-plain btn-sm" id="readAll">Tandai dibaca</button>' : ''}</div>
      ${items.length ? items.map((n) => `<div class="notif-item ${n.read ? '' : 'unread'}" data-id="${esc(n.id)}" data-ref="${esc(n.refId)}"><div>${esc(n.text)}<time>${timeAgo(n.createdAt)}</time></div></div>`).join('') : `<div style="padding:10px">${empty('Belum ada notifikasi', 'Order dan pembayaran baru dari member akan muncul di sini.')}</div>`}`;
    document.querySelector('.topbar').appendChild(el);
    el.querySelector('#readAll')?.addEventListener('click', async () => { await api('/api/admin/notifications/read', { method: 'POST', body: {} }); el.remove(); pollNotif(true); });
    el.addEventListener('click', async (e) => {
      const it = e.target.closest('.notif-item'); if (!it) return;
      el.remove();
      api('/api/admin/notifications/read', { method: 'POST', body: { id: it.dataset.id } }).then(() => pollNotif(true)).catch(() => {});
      orderSheet(it.dataset.ref);
    });
    setTimeout(() => document.addEventListener('click', function off(e) { if (!el.contains(e.target) && !e.target.closest('#bell')) { el.remove(); document.removeEventListener('click', off); } }));
  }

  async function loadProducts() { A.products = (await api('/api/admin/products')).products; return A.products; }
  const productOptions = (sel = '', all = 'Semua produk') => `<option value="">${all}</option>` + A.products.map((p) => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

  function lightbox(src) {
    const ov = document.createElement('div'); ov.className = 'overlay dialog-overlay'; ov.style.display = 'grid'; ov.style.placeItems = 'center'; ov.style.padding = '20px'; ov.style.cursor = 'zoom-out';
    ov.innerHTML = `<img src="${esc(src)}" alt="Bukti" style="max-width:100%;max-height:90vh;border-radius:14px;box-shadow:var(--sh-lg);background:#fff">`;
    ov.onclick = () => ov.remove();
    document.body.appendChild(ov);
  }
  document.addEventListener('click', (e) => { const t = e.target.closest('[data-zoom]'); if (t) { e.preventDefault(); lightbox(t.dataset.zoom); } });

  /* ============================================================ */
  /* Dashboard                                                     */
  /* ============================================================ */
  async function pageDashboard(c) {
    const d = await api('/api/admin/dashboard');
    const t = d.totals;
    const totalStatus = Object.values(d.statusCount).reduce((a, b) => a + b, 0);
    const stat = (k, v, icon, s, page, hl, preset) => `<div class="card stat ${hl ? 'hl' : ''} click" data-go="${page}" ${preset ? `data-preset='${esc(JSON.stringify(preset))}'` : ''}><div class="k"><i>${icons[icon]}</i>${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
    const hour = new Date().getHours();
    c.innerHTML = `<div class="fade-in">
      <div class="row"><div class="greet-wrap"><img src="img/mascot-fox.png" alt=""><div><p class="greet">${hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 19 ? 'Selamat sore' : 'Selamat malam'}, ${esc(A.admin.username)}</p>
      <p class="muted" style="margin:2px 0 0">${new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div></div>
      <span class="spacer"></span>
      <div class="quick"><button class="btn btn-primary btn-sm" data-act="order">${ico('plus', 16)} Order</button><button class="btn btn-ghost btn-sm" data-act="pay">${ico('card', 16)} Catat bayar</button><button class="btn btn-ghost btn-sm" data-act="remind">${ico('send', 16)} Pengingat</button><button class="btn btn-ghost btn-sm" data-act="product">${ico('box', 16)} Produk</button></div></div>
      <div class="stats">
        ${stat('Total omzet', rp(t.transaksi), 'receipt', 'Nilai semua order aktif', 'finance')}
        ${stat('Pemasukan', rp(t.pemasukan), 'wallet', 'Pembayaran terkonfirmasi', 'payments')}
        ${stat('Total modal', rp(t.modal), 'box', `Total pengeluaran ${rp(t.pengeluaran)}`, 'finance')}
        ${stat('Keuntungan bersih', rp(t.profit), 'trend', `Estimasi jika lunas: ${rp(t.estimasiProfit)}`, 'finance', true)}
      </div>
      <div class="stats mini">
        ${stat('Total order', t.orders, 'bag', t.cancelled ? `${t.cancelled} dibatalkan` : 'Order aktif', 'orders')}
        ${stat('Total customer', t.members, 'users', 'Terdaftar', 'members')}
        ${stat('Total produk', t.products, 'box', 'Semua produk', 'products')}
        ${stat('GO aktif', t.openProducts, 'gift', 'Produk sedang open', 'products')}
        ${stat('Pending payment', t.pending, 'card', 'Bukti menunggu dicek', 'payments', false, null)}
        ${stat('Order selesai', t.completed, 'check', 'Status Completed', 'orders', false, { status: 'Completed' })}
        ${stat('Belum lunas', rp(t.belumLunas), 'clock', 'Sisa tagihan member', 'orders', false, { payment: 'unpaid-all' })}
        ${stat('Lewat batas bayar', t.overdue, 'clock', 'Belum lunas & lewat deadline', 'orders', false, { payment: 'overdue' })}
        ${stat('Waiting list', t.waitlist, 'users', 'Menunggu slot', 'waitlist')}
      </div>
      <section class="card card-pad chart-card"><div class="card-title"><h2>Penjualan 30 hari terakhir</h2>
        <div class="chart-legend"><span><i class="lg-bar"></i>Omzet (order masuk)</span><span><i class="lg-line"></i>Uang masuk</span></div></div>
        ${salesChart(d.chart)}
        <div class="chart-sum"><span>Omzet <b>${rp(d.chart.omzet.reduce((a, b) => a + b, 0))}</b></span><span>Uang masuk <b>${rp(d.chart.masuk.reduce((a, b) => a + b, 0))}</b></span><span>Order <b>${d.chart.orders.reduce((a, b) => a + b, 0)}</b></span></div>
      </section>
      <div class="dash-grid">
        <div class="stack">
          ${d.pendingPayments.length ? `<section class="card card-pad"><div class="card-title"><h2>Perlu dikonfirmasi</h2><a href="#payments" class="small">Lihat semua</a></div>
            <div class="tbl-wrap"><table class="tbl stack"><tbody>${d.pendingPayments.map((p) => `<tr>
              ${td('Member', `<div class="cell-main">${esc(p.memberName)}</div><div class="cell-sub mono">${esc(p.orderId)}</div>`, 'first')}
              ${td('Nominal', `<b>${rp(p.amount)}</b><div class="cell-sub">${esc(p.type)} · ${fmtDate(p.date)}</div>`)}
              ${td('Bukti', p.proof ? `<a href="#" data-zoom="${esc(p.proof)}" class="small">Lihat bukti</a>` : '—')}
              ${td('', `<div class="row" style="justify-content:flex-end;gap:6px"><button class="btn btn-ok btn-sm" data-confirm="${esc(p.id)}">${ico('check', 15)} Konfirmasi</button><button class="btn btn-danger btn-sm" data-reject="${esc(p.id)}">Tolak</button></div>`, 'right')}
            </tr>`).join('')}</tbody></table></div></section>` : ''}
          <section class="card card-pad"><div class="card-title"><h2>Order terbaru</h2><a href="#orders" class="small">Lihat semua</a></div>
            ${d.recentOrders.length ? ordersTable(d.recentOrders, { compact: true }) : empty('Belum ada order', 'Bagikan halaman GO kamu supaya member bisa mulai order.', '<a class="btn btn-ghost btn-sm" href="index.html" target="_blank">Buka halaman GO</a>')}
          </section>
        </div>
        <div class="stack">
          <section class="card card-pad"><div class="card-title"><h2>Status order</h2><span class="small muted">${totalStatus} order</span></div>
            <div class="sbar">${ORDER_STATUSES.map((s) => (d.statusCount[s] ? `<i style="width:${(d.statusCount[s] / totalStatus) * 100}%;background:${STATUS_COLOR[s]}" title="${s}"></i>` : '')).join('')}</div>
            <div class="legend">${ORDER_STATUSES.map((s) => `<button data-status="${s}" title="${esc(STATUS_INFO[s])}"><i style="background:${STATUS_COLOR[s]}"></i>${s}<b>${d.statusCount[s]}</b></button>`).join('')}</div>
          </section>
          <section class="card card-pad"><div class="card-title"><h2>Status pembayaran</h2></div>
            <dl class="kv">${['Paid', 'Partial', 'Unpaid'].map((s) => `<dt>${payBadge(s)} <span class="small">${d.payStatus[s].count} order</span></dt><dd>${rp(s === 'Paid' ? d.payStatus[s].total : d.payStatus[s].remaining)}${s !== 'Paid' ? '<div class="xs muted" style="font-weight:500">sisa tagihan</div>' : ''}</dd>`).join('')}</dl>
          </section>
          ${d.topProducts.length ? `<section class="card card-pad"><div class="card-title"><h2>Produk terlaris</h2></div>
            ${d.topProducts.map((p, i) => `<div class="top-row"><span class="rank">${i + 1}</span><div style="flex:1;min-width:0"><div class="cell-main">${esc(p.name)}</div><div class="bar"><i style="width:${(p.value / d.topProducts[0].value) * 100}%"></i></div></div><div class="num small"><b>${p.qty} pcs</b><div class="muted">${rp(p.value)}</div></div></div>`).join('')}</section>` : ''}
          <section class="card card-pad"><div class="card-title"><h2>Deadline terdekat</h2></div>
            ${d.deadlines.length ? d.deadlines.map((p) => { const dl = U.daysUntil(p.deadline); return `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)"><div style="min-width:0;flex:1"><div class="cell-main">${esc(p.name)}</div><div class="cell-sub">${p.sold}${p.quota != null ? ` / ${p.quota}` : ''} terjual</div></div><span class="badge ${dl <= 3 ? 'b-bad' : 'b-gray'}">${dl === 0 ? 'Hari ini' : `${dl} hari lagi`}</span></div>`; }).join('') : '<p class="muted small" style="margin:0">Tidak ada produk open dengan deadline.</p>'}
          </section>
        </div>
      </div></div>`;
    c.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => go(el.dataset.go, el.dataset.preset ? JSON.parse(el.dataset.preset) : null)));
    c.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => go('orders', { status: b.dataset.status })));
    c.querySelector('[data-act="order"]').onclick = () => orderEditor(null);
    c.querySelector('[data-act="pay"]').onclick = () => paymentEditor(null);
    c.querySelector('[data-act="product"]').onclick = () => productEditor(null);
    c.querySelector('[data-act="remind"]').onclick = () => reminderSheet();
    bindOrderRows(c);
    bindPaymentActions(c);
  }

  /** 30-day sales chart: bars = order value per day, line = money in per day. Plain SVG. */
  function salesChart(ch) {
    const W = 720; const H = 200; const P = { l: 8, r: 8, t: 12, b: 26 };
    const max = Math.max(1, ...ch.omzet, ...ch.masuk);
    const n = ch.days.length; const bw = (W - P.l - P.r) / n;
    const y = (v) => P.t + (H - P.t - P.b) * (1 - v / max);
    const bars = ch.days.map((d, i) => `<rect class="cb" x="${(P.l + i * bw + bw * 0.18).toFixed(1)}" y="${y(ch.omzet[i]).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${(H - P.b - y(ch.omzet[i])).toFixed(1)}" rx="3"><title>${fmtDate(d)}: omzet ${rp(ch.omzet[i])} · ${ch.orders[i]} order · uang masuk ${rp(ch.masuk[i])}</title></rect>`).join('');
    const pts = ch.masuk.map((v, i) => `${(P.l + i * bw + bw / 2).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const labels = ch.days.map((d, i) => (i % 5 === 0 || i === n - 1 ? `<text x="${(P.l + i * bw + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${Number(d.slice(8))}/${Number(d.slice(5, 7))}</text>` : '')).join('');
    return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik penjualan 30 hari"><line x1="${P.l}" x2="${W - P.r}" y1="${H - P.b}" y2="${H - P.b}" class="ax"/>${bars}<polyline points="${pts}" class="cl"/>${ch.masuk.map((v, i) => (v ? `<circle cx="${(P.l + i * bw + bw / 2).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3" class="cd"><title>${fmtDate(ch.days[i])}: uang masuk ${rp(v)}</title></circle>` : '')).join('')}${labels}</svg></div>`;
  }
  function ordersTable(rows, { compact = false } = {}) {
    return `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Order</th><th>Member</th>${compact ? '' : '<th>Produk</th>'}<th class="num">Total</th>${compact ? '' : '<th class="num">Sisa</th>'}<th>Bayar</th><th>Status</th></tr></thead><tbody>
      ${rows.map((o) => `<tr class="click" data-order="${esc(o.id)}" tabindex="0">
        ${td('Order', `<div class="cell-main mono">${esc(o.id)}</div><div class="cell-sub">${fmtDateTime(o.createdAt)}</div>`, 'first')}
        ${td('Member', `<div class="cell-main">${esc(o.memberName)}</div><div class="cell-sub">@${esc(o.username)}</div>`)}
        ${compact ? '' : td('Produk', `<div class="small">${esc(o.items.map((i) => `${i.name}${i.variant ? ` (${i.variant})` : ''} ×${i.qty}`).join(', '))}</div>`)}
        ${td('Total', rp(o.total), 'num')}
        ${compact ? '' : td('Sisa', o.status === 'Cancelled' ? '—' : (o.remaining ? `<span style="color:var(--bad)">${rp(o.remaining)}</span>` : '<span style="color:var(--ok)">Lunas</span>'), 'num')}
        ${td('Bayar', `${payBadge(o.paymentStatus)}${o.pendingPayments ? ' <span class="badge b-warn">cek bukti</span>' : ''}`)}
        ${td('Status', badge(o.status))}
      </tr>`).join('')}</tbody></table></div>`;
  }
  function bindOrderRows(c) {
    c.addEventListener('click', (e) => {
      const r = e.target.closest('[data-order]');
      if (!r || e.target.closest('[data-zoom],[data-confirm],[data-reject],[data-ship],[data-trk],[data-pedit],[data-pdel],[data-exedit],[data-exdel]')) return;
      orderSheet(r.dataset.order);
    });
    c.addEventListener('keydown', (e) => { const r = e.target.closest('[data-order]'); if (r && e.key === 'Enter') orderSheet(r.dataset.order); });
  }
  function bindPaymentActions(c, after) {
    c.addEventListener('click', async (e) => {
      const cf = e.target.closest('[data-confirm]'); const rj = e.target.closest('[data-reject]');
      if (!cf && !rj) return;
      e.stopImmediatePropagation();
      try {
        if (cf) {
          const send = (over) => api(`/api/admin/payments/${cf.dataset.confirm}/status`, { method: 'PATCH', body: { status: 'confirmed', allowOverpay: !!over } });
          const r = await send(false).catch((x) => withOverpay(x, send)); toast(r.order && r.order.overpaid ? `Dikonfirmasi · lebih bayar ${rp(r.order.overpaid)}` : 'Pembayaran dikonfirmasi', 'ok');
          if (r.order && r.order.shopee && r.order.shopee.state === 'waiting') { pollNotif(true); shopeeSheet(r.order, { afterConfirm: true, onClose: after || refresh }); return; }
        }
        else {
          const reason = await dialog({ title: 'Tolak pembayaran?', message: 'Tulis alasan agar member tahu (opsional).', input: true, placeholder: 'Contoh: nominal tidak sesuai', ok: 'Tolak', danger: true });
          if (reason === null) return;
          await api(`/api/admin/payments/${rj.dataset.reject}/status`, { method: 'PATCH', body: { status: 'rejected', reason } }); toast('Pembayaran ditolak');
        }
        pollNotif(true);
        after ? after() : refresh();
      } catch (x) { if (!x.cancelled) err(x); }
    });
  }

  /* ============================================================ */
  /* Orders                                                        */
  /* ============================================================ */
  async function pageOrders(c) {
    await loadProducts();
    const st = A.st.orders || (A.st.orders = { q: '', status: '', payment: '', productId: '', shopee: '', from: '', to: '', page: 1 });
    if (A.preset) { Object.assign(st, { q: '', status: '', payment: '', productId: '', shopee: '', from: '', to: '', page: 1 }, A.preset); A.preset = null; }
    c.innerHTML = `<div class="fade-in">
      <div class="toolbar">
        <input class="input grow" id="oq" type="search" placeholder="Cari Order ID, nama, @username, resi…" value="${esc(st.q)}" aria-label="Cari order">
        <select class="select" id="ost" aria-label="Status order"><option value="">Semua status</option><option value="active" ${st.status === 'active' ? 'selected' : ''}>Aktif (belum selesai)</option>${ORDER_STATUSES.map((s) => `<option ${st.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <select class="select" id="opay" aria-label="Status bayar"><option value="">Semua pembayaran</option>
          <option value="Unpaid" ${st.payment === 'Unpaid' ? 'selected' : ''}>Belum bayar</option><option value="Partial" ${st.payment === 'Partial' ? 'selected' : ''}>Sebagian (DP)</option>
          <option value="unpaid-all" ${st.payment === 'unpaid-all' ? 'selected' : ''}>Belum lunas (semua)</option>
          <option value="Paid" ${st.payment === 'Paid' ? 'selected' : ''}>Lunas</option><option value="pending" ${st.payment === 'pending' ? 'selected' : ''}>Bukti perlu dicek</option>
          <option value="overdue" ${st.payment === 'overdue' ? 'selected' : ''}>Lewat batas bayar</option><option value="overpaid" ${st.payment === 'overpaid' ? 'selected' : ''}>Lebih bayar</option><option value="refund" ${st.payment === 'refund' ? 'selected' : ''}>Ada refund</option></select>
        <select class="select" id="oprod" aria-label="Produk">${productOptions(st.productId)}</select>
        <select class="select" id="osho" aria-label="Checkout Shopee"><option value="">CO Shopee: semua</option><option value="waiting" ${st.shopee === 'waiting' ? 'selected' : ''}>Perlu kirim link Shopee</option><option value="sent" ${st.shopee === 'sent' ? 'selected' : ''}>Link terkirim, belum CO</option><option value="done" ${st.shopee === 'done' ? 'selected' : ''}>Sudah CO Shopee</option></select>
        <input class="input" type="date" id="ofrom" value="${esc(st.from)}" aria-label="Dari tanggal"><input class="input" type="date" id="oto" value="${esc(st.to)}" aria-label="Sampai tanggal">
        <button class="btn btn-plain btn-sm" id="oreset">Reset</button>
        <span class="spacer"></span>
        <button class="btn btn-primary" id="onew">${ico('plus', 16)} Order baru</button>
      </div>
      <div class="sumline" id="osum"></div>
      <div class="card" style="padding:4px 16px 12px" id="olist">${loader()}</div></div>`;
    const load = async () => {
      const box = document.getElementById('olist');
      let d;
      try { d = await api('/api/admin/orders', { query: { ...st, pageSize: 15 } }); } catch (e) { return err(e); }
      const rows = d.rows;
      if (!document.getElementById('osum')) return;
      document.getElementById('osum').innerHTML = `<span><b>${d.total}</b> order</span><span>Total <b>${rp(d.sumTotal)}</b></span><span>Sisa tagihan <b style="color:var(--bad)">${rp(d.sumRemaining)}</b></span>`;
      box.innerHTML = rows.length ? ordersTable(rows) + pager(d, (p) => { st.page = p; load(); })
        : empty(Object.values({ ...st, page: '' }).some(Boolean) ? 'Tidak ada order yang cocok' : 'Belum ada order', Object.values({ ...st, page: '' }).some(Boolean) ? 'Coba ubah kata kunci atau filter.' : 'Order dari member atau yang kamu buat akan muncul di sini.', '<button class="btn btn-ghost btn-sm" data-new>Buat order</button>');
      box.querySelector('[data-new]')?.addEventListener('click', () => orderEditor(null));
    };
    const set = (k, v) => { st[k] = v; st.page = 1; load(); };
    document.getElementById('oq').addEventListener('input', debounce((e) => set('q', e.target.value.trim())));
    document.getElementById('ost').onchange = (e) => set('status', e.target.value);
    document.getElementById('opay').onchange = (e) => set('payment', e.target.value);
    document.getElementById('oprod').onchange = (e) => set('productId', e.target.value);
    document.getElementById('osho').onchange = (e) => set('shopee', e.target.value);
    document.getElementById('ofrom').onchange = (e) => set('from', e.target.value);
    document.getElementById('oto').onchange = (e) => set('to', e.target.value);
    document.getElementById('oreset').onclick = () => { A.preset = {}; refresh(); };
    document.getElementById('onew').onclick = () => orderEditor(null);
    bindOrderRows(document.getElementById('olist'));
    A.reloadList = load;
    load();
  }

  /* ---------- Order detail ---------- */
  async function orderSheet(id) {
    let o;
    try { o = (await api(`/api/admin/orders/${encodeURIComponent(id)}`)).order; } catch (e) { return err(e); }
    const el = openSheet({ title: `Order ${o.id}`, wide: true, onClose: refresh, body: orderDetailHtml(o),
      foot: `<button class="btn btn-danger left" id="odel">${ico('trash', 16)} Hapus</button><button class="btn btn-ghost" data-close>Tutup</button><button class="btn btn-primary" id="oedit">${ico('edit', 16)} Edit order</button>` });
    const b = el.querySelector('.sheet-body');
    b.querySelector('#ocopy').onclick = async () => toast((await copyText(o.id)) ? 'Order ID disalin' : 'Gagal menyalin', 'ok');
    b.querySelector('#onota').onclick = () => U.showInvoice(o, A.settings);
    b.querySelector('#ostatusSave').onclick = async () => {
      const s = b.querySelector('#ostatus').value;
      if (s === o.status) return toast('Status tidak berubah');
      if (s === 'Cancelled' && !(await dialog({ title: 'Batalkan order ini?', message: 'Kuota produk akan dikembalikan dan order tidak dihitung di rekap.', ok: 'Ya, batalkan', danger: true }))) return;
      try { await api(`/api/admin/orders/${encodeURIComponent(o.id)}`, { method: 'PUT', body: { status: s, statusNote: b.querySelector('#ostatusNote').value } }); toast(`Status: ${s}`, 'ok'); orderSheet(o.id); } catch (e) { err(e); }
    };
    b.querySelector('#oaddPay')?.addEventListener('click', () => paymentEditor(o));
    b.querySelector('#orefund')?.addEventListener('click', () => paymentEditor(o, null, { refund: true }));
    b.querySelector('#oship').onclick = () => shippingEditor(o);
    b.querySelector('#oshEdit')?.addEventListener('click', () => shopeeSheet(o, { onClose: () => orderSheet(o.id) }));
    b.querySelector('#oshDone')?.addEventListener('click', async () => {
      try { await api(`/api/admin/orders/${encodeURIComponent(o.id)}/shopee`, { method: 'PATCH', body: { done: !o.shopee.done, orderNo: b.querySelector('#oshNo').value } }); toast(o.shopee.done ? 'Status CO dibuka lagi' : 'Ditandai sudah CO Shopee ♡', 'ok'); orderSheet(o.id); } catch (e) { err(e); }
    });
    b.querySelector('#otrackBtn')?.addEventListener('click', () => runTrack(o, b.querySelector('#otrack')));
    b.querySelector('#omember')?.addEventListener('click', (e) => { e.preventDefault(); memberSheet(o.memberId); });
    b.addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-pedit]'); const dl = e.target.closest('[data-pdel]');
      if (ed) paymentEditor(o, o.payments.find((p) => p.id === ed.dataset.pedit));
      if (dl) {
        const p = o.payments.find((x) => x.id === dl.dataset.pdel);
        if (!(await dialog({ title: 'Hapus catatan pembayaran?', message: `${p.type} ${rp(p.amount)} (${fmtDate(p.date)}) akan dihapus permanen dan sisa tagihan dihitung ulang.`, ok: 'Hapus', danger: true }))) return;
        try { await api(`/api/admin/payments/${p.id}`, { method: 'DELETE' }); toast('Pembayaran dihapus'); orderSheet(o.id); } catch (x) { err(x); }
      }
    });
    bindPaymentActions(b, () => orderSheet(o.id));
    el.querySelector('#oedit').onclick = () => orderEditor(o);
    el.querySelector('#odel').onclick = async () => {
      if (!(await dialog({ title: `Hapus order ${o.id}?`, message: `Order beserta ${o.payments.length} catatan pembayarannya akan dihapus permanen. Jika hanya ingin membatalkan, ubah status menjadi Cancelled.`, ok: 'Hapus permanen', danger: true }))) return;
      try { await api(`/api/admin/orders/${encodeURIComponent(o.id)}`, { method: 'DELETE' }); toast('Order dihapus'); closeSheet(); } catch (x) { err(x); }
    };
  }
  const SHOPEE_BADGE = { none: '<span class="badge b-gray">Belum ada link</span>', waiting: '<span class="badge b-warn">Perlu kirim link</span>', sent: '<span class="badge b-info">Link terkirim · belum CO</span>', done: '<span class="badge b-ok">Sudah CO</span>' };
  function fillShopee(o) {
    const link = new URL('index.html#cek', location.href).href;
    const map = { nama: o.memberName, go: A.settings.goName, order: o.id, linkshopee: o.shopee.link, keterangan: o.shopee.note || '', link };
    return String(A.settings.shopeeTemplate || '').replace(/\{(\w+)\}/g, (m, k) => map[k] ?? m);
  }
  /** Send / edit the Shopee checkout link for one order. It shows up in the member's Cek Pesanan. */
  function shopeeSheet(o, { afterConfirm = false, onClose = refresh } = {}) {
    const sh = o.shopee;
    const el = openSheet({ title: `Link checkout Shopee · ${o.id}`, onClose,
      body: `${afterConfirm ? '<div class="alert alert-ok" style="margin-bottom:14px">Pembayaran sudah dikonfirmasi ♡ Kirim link checkout Shopee untuk member ini.</div>' : ''}
        <div class="box small" style="margin-bottom:14px"><b>${esc(o.memberName)}</b> · @${esc(o.username)}<div class="muted">${o.items.map((i) => `${esc(i.name)}${i.variant ? ` (${esc(i.variant)})` : ''} ×${i.qty}`).join(', ')}</div></div>
        <form id="shf" novalidate>
          <div class="field" data-f="link"><label class="req" for="sh-l">Link checkout Shopee</label><input class="input" id="sh-l" name="link" inputmode="url" maxlength="500" value="${esc(sh.link)}" placeholder="https://shopee.co.id/..."></div>
          <div class="field"><label for="sh-n">Keterangan untuk member</label><textarea class="textarea" id="sh-n" name="note" maxlength="800" style="min-height:90px">${esc(sh.note || sh.suggestedNote || '')}</textarea>
            <span class="hint">Sudah terisi otomatis dari variasi pesanan, boleh diubah. Teks default-nya bisa diatur di Promo & Konten.</span></div>
          <div id="sherr"></div></form>
        <p class="small muted" style="margin:0">Setelah disimpan, link & keterangan langsung muncul di <b>Cek Pesanan</b> member dan tercatat di riwayat ordernya.</p>`,
      foot: `${sh.link ? '<button class="btn btn-danger left" id="shDel">Tarik link</button>' : ''}<button class="btn btn-ghost" data-close>${afterConfirm ? 'Nanti saja' : 'Batal'}</button><button class="btn btn-primary" id="shSave">Simpan & tampilkan</button>` });
    const f = el.querySelector('#shf');
    const done = (order) => {
      const b = el.querySelector('.sheet-body');
      b.innerHTML = `<div class="alert alert-ok">Link checkout sudah tampil di Cek Pesanan ${esc(order.memberName)} ♡</div>
        <p class="small">Mau kabari member lewat WhatsApp juga?</p>
        <div class="row"><a class="btn btn-wa" target="_blank" rel="noopener" href="${waLink(order.contact, fillShopee(order))}">${ico('wa', 16)} Kirim via WA</a><button class="btn btn-ghost" id="shCopy">${ico('copy', 16)} Salin pesan</button></div>`;
      b.querySelector('#shCopy').onclick = async () => toast((await copyText(fillShopee(order))) ? 'Pesan disalin' : 'Gagal menyalin', 'ok');
      el.querySelector('.sheet-foot').innerHTML = '<button class="btn btn-primary" data-close>Selesai</button>';
    };
    el.querySelector('#shSave').onclick = async () => {
      if (!/^https:\/\/\S+$/i.test(f.link.value.trim())) return setErrors(f, { link: 'Tempel link Shopee yang diawali https://' });
      try { const r = await api(`/api/admin/orders/${encodeURIComponent(o.id)}/shopee`, { method: 'PATCH', body: { link: f.link.value.trim(), note: f.note.value.trim() } }); toast('Link checkout tersimpan ♡', 'ok'); done(r.order); }
      catch (x) { if (x.status === 401) return err(x); setErrors(f, x.fields); el.querySelector('#sherr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
    el.querySelector('#shDel')?.addEventListener('click', async () => {
      if (!(await dialog({ title: 'Tarik link checkout?', message: 'Link & keterangan akan hilang dari Cek Pesanan member.', ok: 'Tarik link', danger: true }))) return;
      try { await api(`/api/admin/orders/${encodeURIComponent(o.id)}/shopee`, { method: 'PATCH', body: { link: '', note: '' } }); toast('Link ditarik'); closeSheet(); } catch (x) { err(x); }
    });
  }
  function orderDetailHtml(o) {
    const sh = o.shipping || {};
    return `
      <div class="row" style="margin-bottom:14px"><span class="mono" style="font-weight:700;font-size:1.05rem">${esc(o.id)}</span><button class="btn btn-plain btn-sm" id="ocopy">${ico('copy', 15)} Copy</button><button class="btn btn-plain btn-sm" id="onota">${ico('receipt', 15)} Nota</button><span class="spacer"></span>${payBadge(o.paymentStatus)}${badge(o.status)}</div>
      <div class="box"><div class="grid-2" style="align-items:end">
        <div class="field" style="margin:0"><label for="ostatus">Status order</label><select class="select" id="ostatus">${ORDER_STATUSES.map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${s} — ${STATUS_INFO[s]}</option>`).join('')}</select></div>
        <div class="row" style="flex-wrap:nowrap"><input class="input" id="ostatusNote" placeholder="Catatan (opsional)" style="min-height:44px"><button class="btn btn-primary" id="ostatusSave">Simpan</button></div>
      </div></div>
      <div class="box"><div class="row"><div style="flex:1;min-width:0"><div class="cell-main">${esc(o.memberName)}</div><div class="cell-sub">@${esc(o.username)} · ${esc(o.contact)} · ${fmtDateTime(o.createdAt)}</div></div>
        <a class="btn btn-ghost btn-sm" href="#" id="omember">Profil</a><a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(o.contact, `Halo ${o.memberName}! Ini admin ${A.settings.goName} terkait order ${o.id}.\nTotal: ${rp(o.total)}\nSudah dibayar: ${rp(o.paid)}\nSisa: ${rp(o.remaining)}\nStatus: ${o.status}`)}">${ico('wa', 15)} WA</a></div></div>
      <div class="section-label">Produk</div>
      <div class="box"><table class="tbl"><tbody>${o.items.map((i) => `<tr><td>${esc(i.name)}${i.variant ? `<div class="cell-sub">${esc(i.variant)}</div>` : ''}</td><td class="num">${rp(i.price)} × ${i.qty}</td><td class="num"><b>${rp(i.subtotal)}</b></td></tr>`).join('')}</tbody></table>
        <dl class="kv" style="margin-top:10px"><dt>Subtotal produk</dt><dd>${rp(o.itemsTotal)}</dd>${o.discount ? `<dt>Voucher <span class="badge b-accent">${esc(o.voucherCode)}</span></dt><dd>−${rp(o.discount)}</dd>` : ''}${o.shippingFee ? `<dt>Ongkir</dt><dd>${rp(o.shippingFee)}</dd>` : ''}${o.extraFee ? `<dt>Biaya tambahan</dt><dd>${rp(o.extraFee)}</dd>` : ''}
        <dt class="total">Total</dt><dd class="total">${rp(o.total)}</dd>${o.weight ? `<dt>Total berat</dt><dd>${U.fmtWeight(o.weight)}</dd>` : ''}<dt>Sudah dibayar</dt><dd style="color:var(--ok)">${rp(o.paid)}</dd><dt>Sisa tagihan</dt><dd style="color:${o.remaining ? 'var(--bad)' : 'var(--ok)'}">${rp(o.remaining)}</dd>${o.overpaid ? `<dt><span class="badge b-warn">Lebih bayar</span></dt><dd style="color:var(--warn,#B07A12)">${rp(o.overpaid)}</dd>` : ''}${o.payDeadline ? `<dt>Batas pembayaran</dt><dd${o.overdue ? ' style="color:var(--bad)"' : ''}>${fmtDate(o.payDeadline)}${o.overdue ? ' · lewat' : ''}</dd>` : ''}</dl></div>
      <div class="section-label row"><span>Pembayaran</span><span class="spacer"></span>${o.paid > 0 ? `<button class="btn btn-ghost btn-sm" id="orefund">${ico('back', 15)} Refund${o.overpaid ? ' kelebihan' : ''}</button>` : ''}${o.status !== 'Cancelled' && o.remaining > 0 ? `<button class="btn btn-soft btn-sm" id="oaddPay">${ico('plus', 15)} Catat pembayaran</button>` : ''}</div>
      <div class="box">${o.payments.length ? `<table class="tbl stack"><tbody>${o.payments.map((p) => `<tr>
        ${td('Tanggal', `<div class="cell-main"${p.type === 'Refund' ? ' style="color:var(--bad)"' : ''}>${esc(p.type)} · ${p.type === 'Refund' ? '−' : ''}${rp(p.amount)}</div><div class="cell-sub">${fmtDate(p.date)}${p.method ? ` · ${esc(p.method)}` : ''}${p.source === 'member' ? ' · dari member' : ''}</div>${p.rejectReason ? `<div class="cell-sub" style="color:var(--bad)">${esc(p.rejectReason)}</div>` : ''}`, 'first')}
        ${td('Bukti', p.proof ? `<a href="#" data-zoom="${esc(p.proof)}"><img class="mini-thumb" src="${esc(p.proof)}" alt="Bukti"></a>` : '<span class="small muted">—</span>')}
        ${td('Status', badge(p.status))}
        ${td('', `<div class="row" style="justify-content:flex-end;gap:4px">${p.status === 'pending' ? `<button class="btn btn-ok btn-sm" data-confirm="${p.id}">Konfirmasi</button><button class="btn btn-danger btn-sm" data-reject="${p.id}">Tolak</button>` : ''}<button class="btn btn-plain btn-sm" data-pedit="${p.id}" aria-label="Edit">${ico('edit', 15)}</button><button class="btn btn-plain btn-sm" data-pdel="${p.id}" aria-label="Hapus">${ico('trash', 15)}</button></div>`, 'right')}
      </tr>`).join('')}</tbody></table>` : '<p class="muted small" style="margin:0">Belum ada pembayaran.</p>'}</div>
      ${o.status !== 'Cancelled' || o.shopee.link ? `<div class="section-label row"><span>Checkout Shopee</span><span class="spacer"></span><button class="btn btn-soft btn-sm" id="oshEdit">${ico(o.shopee.link ? 'edit' : 'send', 15)} ${o.shopee.link ? 'Ubah link' : 'Kirim link checkout'}</button></div>
      <div class="box">
        <div class="row" style="margin-bottom:${o.shopee.link ? '8px' : '0'}">${SHOPEE_BADGE[o.shopee.state]}<span class="small muted">${o.shopee.state === 'none' ? 'Kirim link setelah pembayaran dikonfirmasi' : o.shopee.state === 'waiting' ? 'Pembayaran sudah masuk, link belum dikirim' : o.shopee.done ? `${o.shopee.doneBy === 'member' ? 'Dikonfirmasi member' : 'Ditandai admin'}${o.shopee.doneAt ? ` · ${fmtDateTime(o.shopee.doneAt)}` : ''}` : `Link dikirim ${o.shopee.sentAt ? fmtDateTime(o.shopee.sentAt) : ''}`}</span></div>
        ${o.shopee.link ? `<p class="small" style="margin:0 0 4px;word-break:break-all"><a href="${esc(o.shopee.link)}" target="_blank" rel="noopener noreferrer">${esc(o.shopee.link)}</a></p>${o.shopee.note ? `<p class="small muted pre" style="margin:0">${esc(o.shopee.note)}</p>` : ''}
        <div class="row" style="margin-top:10px"><input class="input" id="oshNo" placeholder="No. pesanan Shopee (opsional)" value="${esc(o.shopee.orderNo)}" style="flex:1;min-width:160px">
          <button class="btn ${o.shopee.done ? 'btn-ghost' : 'btn-ok'} btn-sm" id="oshDone">${o.shopee.done ? 'Buka lagi' : 'Tandai sudah CO'}</button>
          ${!o.shopee.done ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(o.contact, fillShopee(o))}">${ico('wa', 15)} Kirim via WA</a>` : ''}</div>` : ''}
      </div>` : ''}
      <div class="section-label row"><span>Pengiriman</span><span class="spacer"></span><button class="btn btn-soft btn-sm" id="oship">${ico('truck', 15)} Update pengiriman</button></div>
      <div class="box"><dl class="kv"><dt>Penerima</dt><dd>${esc(sh.recipientName || o.memberName)}${sh.recipientPhone ? ` · ${esc(sh.recipientPhone)}` : ''}</dd><dt>Alamat</dt><dd class="pre">${esc(sh.address || o.memberAddress || '—')}</dd><dt>Ongkir</dt><dd>${rp(o.shippingFee || 0)}</dd><dt>Status</dt><dd>${badge(sh.status || 'Belum dikirim')}</dd><dt>Kurir</dt><dd>${esc(sh.courier || '—')}</dd><dt>No. resi</dt><dd class="mono">${esc(sh.resi || '—')}</dd><dt>Estimasi tiba</dt><dd>${sh.eta ? fmtDate(sh.eta) : '—'}</dd></dl>
        ${sh.resi ? `<button class="btn btn-ghost btn-sm" style="margin-top:12px" id="otrackBtn">${ico('search', 15)} Lacak resi</button><div id="otrack"></div>` : ''}</div>
      ${o.orderLink || o.orderProof || o.note || o.adminNote ? `<div class="section-label">Info tambahan</div><div class="box small">
        ${o.orderLink ? `<p>Link order: <a href="${esc(o.orderLink)}" target="_blank" rel="noopener noreferrer">${esc(o.orderLink)}</a></p>` : ''}
        ${o.orderProof ? `<p>Bukti order:</p><a href="#" data-zoom="${esc(o.orderProof)}"><img src="${esc(o.orderProof)}" alt="Bukti order" style="max-height:140px;border-radius:10px"></a>` : ''}
        ${o.note ? `<p class="pre">Catatan member: ${esc(o.note)}</p>` : ''}${o.adminNote ? `<p class="pre" style="margin:0">Catatan admin: ${esc(o.adminNote)}</p>` : ''}</div>` : ''}
      <div class="section-label">Riwayat & tracking</div>
      <div class="box"><ul class="timeline">${[...(o.history || [])].reverse().map((h) => `<li>${esc(h.text)}<time>${fmtDateTime(h.at)}</time></li>`).join('')}</ul></div>`;
  }

  /* ---------- Order editor ---------- */
  async function orderEditor(o, preset = {}) {
    await loadProducts();
    let members = [];
    try { members = (await api('/api/admin/members', { query: { all: '1' } })).members; } catch (e) { return err(e); }
    const isEdit = !!o;
    const items = isEdit ? o.items.map((i) => ({ productId: i.productId, variant: i.variant, qty: i.qty, price: i.price })) : [{ productId: '', variant: '', qty: 1 }];
    const m = isEdit ? { name: o.memberName, username: o.username, contact: o.contact } : (preset.member || { name: '', username: '', contact: '' });
    const el = openSheet({
      title: isEdit ? `Edit ${o.id}` : 'Order baru', wide: true, onClose: isEdit ? () => orderSheet(o.id) : refresh,
      body: `<form id="oef" novalidate>
        <div class="section-label">Member</div>
        <div class="box">
          <div class="field" data-f="username"><label class="req" for="e-user">Username</label><div class="prefix"><span>@</span><input class="input" id="e-user" name="username" list="memList" autocomplete="off" value="${esc(m.username)}" placeholder="ketik untuk cari member"></div>
            <datalist id="memList">${members.map((x) => `<option value="${esc(x.username)}">${esc(x.name)} · ${esc(x.contact)}</option>`).join('')}</datalist><span class="hint" id="memHint">Member lama terisi otomatis. Username baru = member baru.</span></div>
          <div class="grid-2"><div class="field" data-f="name"><label class="req" for="e-name">Nama</label><input class="input" id="e-name" name="name" value="${esc(m.name)}"></div>
          <div class="field" data-f="contact" style="margin:0"><label class="req" for="e-wa">WhatsApp</label><input class="input" id="e-wa" name="contact" type="tel" value="${esc(m.contact)}" placeholder="08xxxxxxxxxx"></div></div>
        </div>
        <div class="section-label">Produk</div>
        <div id="erows" data-f="items"></div>
        <button type="button" class="btn btn-soft btn-sm" id="eadd">${ico('plus', 15)} Tambah produk</button>
        <div class="section-label">Biaya & status</div>
        <div class="box"><div class="grid-3">
          <div class="field"><label for="e-ship">Ongkir ke member</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="e-ship" name="shippingFee" inputmode="numeric" value="${isEdit && o.shippingFee ? o.shippingFee.toLocaleString('id-ID') : ''}" placeholder="0"></div></div>
          <div class="field"><label for="e-extra">Biaya tambahan</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="e-extra" name="extraFee" inputmode="numeric" value="${isEdit && o.extraFee ? o.extraFee.toLocaleString('id-ID') : ''}" placeholder="0"></div></div>
          <div class="field"><label for="e-status">Status</label><select class="select" id="e-status" name="status">${ORDER_STATUSES.map((s) => `<option ${s === (isEdit ? o.status : 'Confirmed') ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        </div><p class="hint" style="margin:-6px 0 12px">Ongkir & biaya tambahan ditagihkan ke member dan masuk ke total order.</p>
          <div class="field" data-f="voucherCode" style="max-width:280px;margin:0"><label for="e-vc">Kode voucher</label><input class="input mono" id="e-vc" name="voucherCode" value="${esc(isEdit ? o.voucherCode || '' : '')}" placeholder="Kosongkan jika tidak ada" autocapitalize="characters"><span class="hint">Potongan dihitung otomatis saat disimpan.</span></div></div>
        <div class="section-label">Catatan</div>
        <div class="box">
          <div class="field" data-f="orderLink"><label for="e-link">Link order / bukti</label><input class="input" id="e-link" name="orderLink" type="url" value="${esc(isEdit ? o.orderLink : '')}" placeholder="https://…"></div>
          ${!isEdit ? `<div class="field"><span class="label">Bukti order (opsional)</span>${uploadBox('orderProof', 'Upload screenshot')}</div>` : ''}
          <div class="grid-2"><div class="field"><label for="e-note">Catatan member</label><textarea class="textarea" id="e-note" name="note">${esc(isEdit ? o.note : '')}</textarea></div>
          <div class="field" style="margin:0"><label for="e-anote">Catatan admin (privat)</label><textarea class="textarea" id="e-anote" name="adminNote">${esc(isEdit ? o.adminNote : '')}</textarea></div></div>
        </div>
        <div class="box" style="position:sticky;bottom:-20px;margin-top:14px;box-shadow:var(--sh)"><dl class="kv" id="etotal"></dl></div>
        <div id="eerr" style="margin-top:12px"></div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="esave">${isEdit ? 'Simpan perubahan' : 'Buat order'}</button>`
    });
    const f = el.querySelector('#oef');
    const rows = el.querySelector('#erows');
    const prod = (id) => A.products.find((p) => p.id === id);
    const priceOf = (it) => { if (it.price != null && isEdit && o.items.some((x) => x.productId === it.productId && x.variant === it.variant)) return o.items.find((x) => x.productId === it.productId && x.variant === it.variant).price; const p = prod(it.productId); if (!p) return 0; const v = p.variants.find((x) => x.name === it.variant); return v && v.price != null ? v.price : p.price; };
    const drawRows = () => {
      rows.innerHTML = items.map((it, i) => { const p = prod(it.productId); return `<div class="item-row" data-i="${i}">
        <div class="field"><label>Produk</label><select class="select" data-k="productId"><option value="">Pilih produk…</option>${A.products.map((x) => `<option value="${esc(x.id)}" ${x.id === it.productId ? 'selected' : ''}>${esc(x.name)}${x.status !== 'open' ? ` (${U.LABEL[x.status]})` : ''}${x.remaining != null ? ` · sisa ${x.remaining}` : ''}</option>`).join('')}</select></div>
        <div class="field"><label>Variasi</label>${p && p.variants.length ? `<select class="select" data-k="variant"><option value="">Pilih…</option>${p.variants.map((v) => `<option ${v.name === it.variant ? 'selected' : ''} value="${esc(v.name)}">${esc(v.name)} · ${rp(v.price != null ? v.price : p.price)}</option>`).join('')}</select>` : '<input class="input" disabled value="—">'}</div>
        <div class="field"><span class="label">Qty</span><div class="qty"><button type="button" data-q="-1" aria-label="Kurangi">−</button><input type="number" min="1" data-k="qty" value="${it.qty}" aria-label="Jumlah"><button type="button" data-q="1" aria-label="Tambah">+</button></div></div>
        <div class="sub">${it.productId ? rp(priceOf(it) * it.qty) : ''}</div>
        ${items.length > 1 ? `<button type="button" class="icon-x" data-rm aria-label="Hapus">${icons.x}</button>` : ''}</div>`; }).join('');
      rows.querySelectorAll('.item-row').forEach((r) => { r.style.gridTemplateColumns = window.innerWidth > 640 ? 'minmax(0,2fr) minmax(0,1.3fr) auto auto auto' : ''; });
      drawTotal();
    };
    const drawTotal = () => {
      const sub = items.filter((i) => i.productId).reduce((a, i) => a + priceOf(i) * i.qty, 0);
      const ship = money(f.shippingFee.value); const extra = money(f.extraFee.value);
      el.querySelector('#etotal').innerHTML = `<dt>Subtotal produk</dt><dd>${rp(sub)}</dd>${ship ? `<dt>Ongkir</dt><dd>${rp(ship)}</dd>` : ''}${extra ? `<dt>Biaya tambahan</dt><dd>${rp(extra)}</dd>` : ''}${isEdit && o.discount && f.voucherCode.value.trim().toUpperCase() === o.voucherCode ? `<dt>Voucher ${esc(o.voucherCode)}</dt><dd>−${rp(o.discount)}</dd>` : ''}<dt class="total">Total order</dt><dd class="total">${rp(sub + ship + extra - (isEdit && o.discount && f.voucherCode.value.trim().toUpperCase() === o.voucherCode ? o.discount : 0))}</dd>${isEdit ? `<dt>Sudah dibayar</dt><dd>${rp(o.paid)}</dd>` : ''}`;
    };
    rows.addEventListener('change', (e) => {
      const r = e.target.closest('[data-i]'); if (!r) return; const it = items[r.dataset.i]; const k = e.target.dataset.k;
      if (k === 'productId') { it.productId = e.target.value; const p = prod(it.productId); it.variant = p && p.variants.length === 1 ? p.variants[0].name : ''; it.price = null; drawRows(); }
      if (k === 'variant') { it.variant = e.target.value; it.price = null; drawRows(); }
      if (k === 'qty') { it.qty = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1)); drawRows(); }
    });
    rows.addEventListener('click', (e) => {
      const r = e.target.closest('[data-i]'); if (!r) return; const it = items[r.dataset.i];
      const q = e.target.closest('[data-q]'); if (q) { it.qty = Math.max(1, Math.min(999, it.qty + Number(q.dataset.q))); drawRows(); }
      if (e.target.closest('[data-rm]')) { items.splice(Number(r.dataset.i), 1); drawRows(); }
    });
    el.querySelector('#eadd').onclick = () => { items.push({ productId: '', variant: '', qty: 1 }); drawRows(); };
    [f.shippingFee, f.extraFee].forEach((i) => { fmtInput(i); i.addEventListener('input', drawTotal); });
    f.username.addEventListener('input', () => {
      const u = f.username.value.trim().replace(/^@/, '').toLowerCase();
      const mm = members.find((x) => x.username.toLowerCase() === u);
      el.querySelector('#memHint').textContent = mm ? `Member lama: ${mm.name} (${mm.orderCount} order)` : (u ? 'Member baru akan dibuat otomatis.' : 'Member lama terisi otomatis. Username baru = member baru.');
      if (mm) { f.name.value = mm.name; f.contact.value = mm.contact; }
    });
    let proofFile = null;
    const pin = f.querySelector('input[name=orderProof]');
    if (pin) bindUpload(pin, f.querySelector('.upload .thumb'), { onFile: (file) => { proofFile = file; } });
    drawRows();
    el.querySelector('#esave').onclick = async () => {
      const chosen = items.filter((i) => i.productId);
      const fe = {};
      if (!chosen.length) fe.items = 'Pilih minimal satu produk';
      chosen.forEach((i) => { const p = prod(i.productId); if (p.variants.length && !i.variant) fe.items = `Pilih variasi untuk ${p.name}`; });
      if (Object.keys(fe).length) { setErrors(f, fe); return; }
      const body = { name: f.name.value.trim(), username: f.username.value.trim(), contact: f.contact.value.trim(), items: chosen.map(({ productId, variant, qty }) => ({ productId, variant, qty })), shippingFee: money(f.shippingFee.value), extraFee: money(f.extraFee.value), status: f.status.value, orderLink: f.orderLink.value.trim(), note: f.note.value.trim(), adminNote: f.adminNote.value.trim(), voucherCode: f.voucherCode.value.trim() };
      const btn = el.querySelector('#esave'); btn.disabled = true;
      try {
        let res;
        if (isEdit) res = await api(`/api/admin/orders/${encodeURIComponent(o.id)}`, { method: 'PUT', body });
        else {
          const fd = new FormData();
          Object.entries(body).forEach(([k, v]) => fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v)));
          if (proofFile) fd.append('orderProof', proofFile, proofFile.name);
          res = await api('/api/admin/orders', { method: 'POST', form: fd });
        }
        toast(isEdit ? 'Order diperbarui' : `Order ${res.order.id} dibuat${res.newMember ? ' · member baru ditambahkan' : ''}`, 'ok');
        orderSheet(res.order.id);
      } catch (x) {
        if (x.status === 401) return err(x);
        setErrors(f, x.fields); el.querySelector('#eerr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; btn.disabled = false;
      }
    };
  }

  /* ---------- Live tracking ---------- */
  function trackResultHtml(L, o) {
    if (!L.available) return `<div class="alert alert-info" style="margin:12px 0 0">${esc(L.reason)} ${/belum diaktifkan/.test(L.reason) ? 'Isi API key RajaOngkir di <b>Pengaturan</b> untuk mengaktifkan.' : ''}<br><span class="xs">Cek manual: salin resi <b class="mono">${esc(o.shipping.resi)}</b> lalu buka <a href="https://cekresi.com" target="_blank" rel="noopener">cekresi.com</a>.</span></div>`;
    if (L.error) return `<div class="alert alert-warn" style="margin:12px 0 0">${esc(L.error)}</div>`;
    return `<div class="track-live"><div class="head"><span class="big">${esc(L.delivered ? 'Paket diterima' : (L.manifest[0] ? L.manifest[0].desc : L.status))}</span>${L.sample ? '<span class="badge b-warn">contoh preview</span>' : ''}</div>
      <p class="small muted" style="margin:-6px 0 12px">${esc([L.courierName, L.service, L.origin && L.destination ? `${L.origin} → ${L.destination}` : '', L.receiver ? `Diterima: ${L.receiver}` : ''].filter(Boolean).join(' · '))}</p>
      <ul class="timeline">${L.manifest.map((m) => `<li>${esc(m.desc)}${m.city ? ` <span class="muted">· ${esc(m.city)}</span>` : ''}<time>${esc(fmtDate(m.date))}${m.time ? `, ${esc(m.time.slice(0, 5))}` : ''}</time></li>`).join('')}</ul>
      <span class="track-note">Diperbarui ${esc(fmtDateTime(L.checkedAt))}</span></div>`;
  }
  async function runTrack(o, box, refresh) {
    box.innerHTML = loader();
    try {
      const { live } = await api(`/api/admin/orders/${encodeURIComponent(o.id)}/track`, { query: { refresh: refresh ? '1' : '' } });
      box.innerHTML = trackResultHtml(live, o);
      if (live.available && !live.error && live.delivered && (o.shipping || {}).status !== 'Diterima') {
        box.insertAdjacentHTML('beforeend', '<button class="btn btn-soft btn-sm" style="margin-top:10px" id="markDelivered">Tandai pengiriman: Diterima</button>');
        box.querySelector('#markDelivered').onclick = async () => { try { await api(`/api/admin/orders/${encodeURIComponent(o.id)}/shipping`, { method: 'PATCH', body: { status: 'Diterima' } }); toast('Pengiriman ditandai diterima', 'ok'); A.page === 'shipping' ? (closeSheet(true), refresh()) : orderSheet(o.id); } catch (e) { err(e); } };
      }
    } catch (e) { if (e.status === 401) return err(e); box.innerHTML = `<div class="alert alert-bad">${esc(e.message)}</div>`; }
  }
  function trackSheet(o) {
    const el = openSheet({ title: `Lacak ${o.shipping.resi}`, onClose: refresh,
      body: `<div class="box"><div class="cell-main">${esc(o.memberName)} · <span class="mono">${esc(o.id)}</span></div><div class="cell-sub">${esc(o.shipping.courier || 'Kurir belum diisi')} · ${esc(o.shipping.resi)}</div><div id="tbox"></div></div>`,
      foot: `<button class="btn btn-ghost" data-close>Tutup</button><button class="btn btn-primary" id="trefresh">Perbarui</button>` });
    runTrack(o, el.querySelector('#tbox'));
    el.querySelector('#trefresh').onclick = () => runTrack(o, el.querySelector('#tbox'), true);
  }

  /* ---------- Shipping editor ---------- */
  function shippingEditor(o) {
    const sh = o.shipping || {};
    const el = openSheet({
      title: `Pengiriman ${o.id}`, onClose: () => orderSheet(o.id),
      body: `<form id="sf" novalidate>
        <div class="box" style="margin-bottom:16px"><div class="cell-main">${esc(o.memberName)} · @${esc(o.username)}</div><div class="cell-sub">${esc(o.items.map((i) => `${i.name}${i.variant ? ` (${i.variant})` : ''} ×${i.qty}`).join(', '))}</div></div>
        <div class="grid-2"><div class="field"><label for="s-rn">Nama penerima</label><input class="input" id="s-rn" name="recipientName" maxlength="80" value="${esc(sh.recipientName || o.memberName)}"></div>
          <div class="field"><label for="s-rp">No. HP penerima</label><input class="input" id="s-rp" name="recipientPhone" maxlength="30" inputmode="tel" value="${esc(sh.recipientPhone || o.contact)}"></div></div>
        <div class="field"><label for="s-ad">Alamat pengiriman</label><textarea class="textarea" id="s-ad" name="address" maxlength="500" style="min-height:70px">${esc(sh.address || o.memberAddress || '')}</textarea></div>
        <div class="field"><label for="s-fee">Ongkir (ditagihkan ke member)</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="s-fee" name="fee" inputmode="numeric" value="${o.shippingFee ? o.shippingFee.toLocaleString('id-ID') : ''}" placeholder="0"></div><span class="hint">Mengubah ongkir ikut mengubah total & sisa tagihan order.</span></div>
        <div class="field"><label for="s-st">Status pengiriman</label><select class="select" id="s-st" name="status">${SHIP_STATUSES.map((s) => `<option ${s === (sh.status || 'Belum dikirim') ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <span class="hint">“Dikirim” otomatis mengubah order menjadi Shipped, “Diterima” menjadi Arrived.</span></div>
        <div class="grid-2"><div class="field"><label for="s-c">Kurir</label><select class="select" id="s-c" name="courier"><option value="">Pilih kurir…</option>${[...new Set([...COURIERS, ...(sh.courier && !COURIERS.includes(sh.courier) ? [sh.courier] : [])])].map((c) => `<option ${c === sh.courier ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="Lainnya">Lainnya (tanpa lacak otomatis)</option></select></div>
        <div class="field"><label for="s-r">Nomor resi</label><input class="input mono" id="s-r" name="resi" value="${esc(sh.resi || '')}" placeholder="Nomor resi"></div></div>
        <div class="field" data-f="eta"><label for="s-e">Estimasi tiba</label><input class="input" id="s-e" type="date" name="eta" value="${esc(sh.eta || '')}"></div>
        <div class="field"><label for="s-n">Catatan update (opsional)</label><input class="input" id="s-n" name="note" placeholder="Contoh: barang sudah sampai di gudang Jakarta"><span class="hint">Catatan ini tampil di riwayat yang bisa dilihat member.</span></div>
        <div id="serr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="ssave">Simpan</button>'
    });
    fmtInput(el.querySelector('#s-fee'));
    el.querySelector('#ssave').onclick = async () => {
      const f = el.querySelector('#sf');
      try {
        await api(`/api/admin/orders/${encodeURIComponent(o.id)}/shipping`, { method: 'PATCH', body: { status: f.status.value, courier: f.courier.value.trim(), resi: f.resi.value.trim(), eta: f.eta.value, note: f.note.value.trim(), recipientName: f.recipientName.value.trim(), recipientPhone: f.recipientPhone.value.trim(), address: f.address.value.trim(), fee: money(f.fee.value) } });
        toast('Pengiriman diperbarui', 'ok');
        if (A.page === 'shipping') { closeSheet(true); refresh(); } else orderSheet(o.id);
      } catch (x) { if (x.status === 401) return err(x); el.querySelector('#serr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
  }

  /* ============================================================ */
  /* Payments                                                      */
  /* ============================================================ */
  async function pagePayments(c) {
    const st = A.st.pay || (A.st.pay = { status: A.pendingPay ? 'pending' : '', q: '', type: '', from: '', to: '', page: 1 });
    c.innerHTML = `<div class="fade-in">
      <div class="toolbar"><div class="seg" id="pseg">${[['', 'Semua'], ['pending', 'Menunggu konfirmasi'], ['confirmed', 'Terkonfirmasi'], ['rejected', 'Ditolak']].map(([v, l]) => `<button data-v="${v}" class="${st.status === v ? 'on' : ''}">${l}${v === 'pending' && A.pendingPay ? `<span class="count">${A.pendingPay}</span>` : ''}</button>`).join('')}</div>
        <span class="spacer"></span><button class="btn btn-ghost" id="premind">${ico('send', 16)} Pengingat tagihan</button><button class="btn btn-primary" id="pnew">${ico('plus', 16)} Catat pembayaran</button></div>
      <div class="toolbar">
        <input class="input grow" type="search" id="pq" placeholder="Cari Order ID atau nama…" value="${esc(st.q)}" aria-label="Cari">
        <select class="select" id="ptype" aria-label="Jenis"><option value="">Semua jenis</option>${[...PAY_TYPES, 'Refund'].map((t) => `<option ${st.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <input class="input" type="date" id="pfrom" value="${esc(st.from)}" aria-label="Dari tanggal"><input class="input" type="date" id="pto" value="${esc(st.to)}" aria-label="Sampai tanggal">
      </div>
      <div class="sumline" id="psum"></div>
      <div class="card" style="padding:4px 16px 12px" id="plist">${loader()}</div></div>`;
    const load = async () => {
      let d; try { d = await api('/api/admin/payments', { query: { ...st, pageSize: 15 } }); } catch (e) { return err(e); }
      if (!document.getElementById('psum')) return; // user already left this page
      document.getElementById('psum').innerHTML = `<span><b>${d.total}</b> pembayaran</span><span>Terkonfirmasi <b style="color:var(--ok)">${rp(d.sumConfirmed)}</b></span>${d.pendingCount ? `<span><b style="color:var(--warn)">${d.pendingCount}</b> menunggu</span>` : ''}`;
      const box = document.getElementById('plist');
      box.innerHTML = d.rows.length ? `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Tanggal</th><th>Order / member</th><th>Jenis</th><th class="num">Nominal</th><th>Bukti</th><th>Status</th><th></th></tr></thead><tbody>
        ${d.rows.map((p) => `<tr class="click" data-order="${esc(p.orderId)}">
          ${td('Tanggal', `<div class="cell-main">${fmtDate(p.date)}</div><div class="cell-sub">${p.source === 'member' ? 'dari member' : 'dicatat admin'}</div>`, 'first')}
          ${td('Order', `<div class="cell-main mono">${esc(p.orderId)}</div><div class="cell-sub">${esc(p.memberName)}</div>`)}
          ${td('Jenis', `${esc(p.type)}${p.method ? `<div class="cell-sub">${esc(p.method)}</div>` : ''}`)}
          ${td('Nominal', p.type === 'Refund' ? `<b style="color:var(--bad)">−${rp(p.amount)}</b><div class="cell-sub">refund</div>` : `<b>${rp(p.amount)}</b>`, 'num')}
          ${td('Bukti', p.proof ? `<a href="#" data-zoom="${esc(p.proof)}"><img class="mini-thumb" src="${esc(p.proof)}" alt="Bukti"></a>` : '<span class="muted small">—</span>')}
          ${td('Status', badge(p.status))}
          ${td('', p.status === 'pending' ? `<div class="row" style="justify-content:flex-end;gap:6px;flex-wrap:nowrap"><button class="btn btn-ok btn-sm" data-confirm="${p.id}">Konfirmasi</button><button class="btn btn-danger btn-sm" data-reject="${p.id}">Tolak</button></div>` : '<span class="small muted">Buka order →</span>', 'right')}
        </tr>`).join('')}</tbody></table></div>` + pager(d, (pg) => { st.page = pg; load(); })
        : empty(st.status === 'pending' ? 'Tidak ada yang perlu dikonfirmasi' : 'Belum ada pembayaran', st.status === 'pending' ? 'Semua bukti pembayaran dari member sudah dicek.' : 'Catat DP atau pelunasan member di sini.', '<button class="btn btn-ghost btn-sm" data-new>Catat pembayaran</button>');
      box.querySelector('[data-new]')?.addEventListener('click', () => paymentEditor(null));
    };
    const set = (k, v) => { st[k] = v; st.page = 1; load(); };
    document.getElementById('pseg').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; document.querySelectorAll('#pseg button').forEach((x) => x.classList.toggle('on', x === b)); set('status', b.dataset.v); };
    document.getElementById('pq').addEventListener('input', debounce((e) => set('q', e.target.value.trim())));
    document.getElementById('ptype').onchange = (e) => set('type', e.target.value);
    document.getElementById('pfrom').onchange = (e) => set('from', e.target.value);
    document.getElementById('pto').onchange = (e) => set('to', e.target.value);
    document.getElementById('pnew').onclick = () => paymentEditor(null);
    document.getElementById('premind').onclick = () => reminderSheet();
    const list = document.getElementById('plist');
    bindPaymentActions(list, load);
    bindOrderRows(list);
    load();
  }

  /** Ask before recording more than the bill; resends with allowOverpay when the admin agrees. */
  async function withOverpay(x, send) {
    if (!(x && x.fields && x.fields.overpay)) throw x;
    const ok = await dialog({ title: 'Nominal melebihi tagihan', message: `Nominal ini lebih ${rp(Number(x.fields.overpay))} dari sisa tagihan. Catat sebagai lebih bayar? Kelebihannya bisa di-refund nanti dari detail order.`, ok: 'Ya, catat lebih bayar' });
    if (!ok) throw Object.assign(new Error('Dibatalkan'), { cancelled: true });
    return send(true);
  }
  async function paymentEditor(order, payment, { refund = false } = {}) {
    const isEdit = !!payment;
    refund = refund || (isEdit && payment.type === 'Refund');
    let orders = [];
    if (!order) {
      try {
        const d = await api('/api/admin/orders', { query: { status: 'active', sort: 'remaining', pageSize: 100 } });
        orders = d.rows.filter((o) => o.remaining > 0);
      } catch (e) { return err(e); }
    }
    const back = () => (order ? orderSheet(order.id) : refresh());
    const el = openSheet({
      title: refund ? (isEdit ? 'Edit refund' : 'Catat refund ke member') : isEdit ? 'Edit pembayaran' : 'Catat pembayaran', onClose: back,
      body: `<form id="pyf" novalidate>
        ${order ? `<input type="hidden" name="orderId" value="${esc(order.id)}">` : `<div class="field" data-f="orderId"><label class="req" for="py-o">Order</label>
          ${orders.length ? `<select class="select" id="py-o" name="orderId"><option value="">Pilih order yang belum lunas…</option>${orders.map((o) => `<option value="${esc(o.id)}">${esc(o.id)} · ${esc(o.memberName)} · sisa ${rp(o.remaining)}</option>`).join('')}</select>` : '<div class="alert alert-info" style="margin:0">Semua order aktif sudah lunas. 🎉</div>'}</div>`}
        <div class="box" id="pyInfo" style="margin-bottom:16px"></div>
        ${refund ? '<div class="alert alert-warn" style="margin-bottom:14px">Refund = uang yang kamu kembalikan ke member (misalnya kelebihan bayar atau order dibatalkan). Nominalnya mengurangi “sudah dibayar” dan tercatat di buku kas.</div>' : `<div class="field"><span class="label">Jenis</span><div class="seg" id="pyType">${PAY_TYPES.map((t) => `<button type="button" data-t="${t}" class="${(isEdit ? payment.type : 'DP') === t ? 'on' : ''}">${t}</button>`).join('')}</div></div>`}
        <div class="field" data-f="amount"><label class="req" for="py-a">Nominal</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="py-a" name="amount" inputmode="numeric" value="${isEdit ? payment.amount.toLocaleString('id-ID') : ''}" placeholder="0"></div><div class="row" id="pyQuick" style="gap:6px"></div></div>
        <div class="grid-2"><div class="field" data-f="date"><label for="py-d">Tanggal bayar</label><input class="input" id="py-d" type="date" name="date" value="${esc(isEdit ? payment.date : localToday())}"></div>
        <div class="field"><label for="py-m">Metode</label><input class="input" id="py-m" name="method" list="methods" value="${esc(isEdit ? payment.method : '')}" placeholder="BCA, DANA, …"><datalist id="methods"><option value="BCA"><option value="BRI"><option value="Mandiri"><option value="BNI"><option value="DANA"><option value="GoPay"><option value="OVO"><option value="ShopeePay"><option value="Cash"></datalist></div></div>
        ${!isEdit && !refund ? '<div class="field"><span class="label">Status</span><div class="seg" id="pySt"><button type="button" data-s="confirmed" class="on">Terkonfirmasi</button><button type="button" data-s="pending">Perlu dicek</button></div></div>' : ''}
        <div class="field"><span class="label">Bukti pembayaran ${isEdit ? '' : '(opsional)'}</span>${uploadBox('proof', isEdit && payment.proof ? 'Ganti bukti' : 'Upload bukti', 'JPG, PNG, atau WEBP · foto besar otomatis dikecilkan', isEdit ? payment.proof : '')}</div>
        <div class="field"><label for="py-n">Catatan</label><input class="input" id="py-n" name="note" value="${esc(isEdit ? payment.note : '')}"></div>
        <div id="pyerr"></div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="pysave" ${!order && !orders.length ? 'disabled' : ''}>${isEdit ? 'Simpan' : 'Simpan pembayaran'}</button>`
    });
    const f = el.querySelector('#pyf');
    let type = refund ? 'Refund' : isEdit ? payment.type : 'DP'; let status = 'confirmed'; let file = null; let cur = order;
    const amt = f.amount; fmtInput(amt);
    const info = () => {
      const o = cur || orders.find((x) => x.id === (f.orderId && f.orderId.value));
      cur = o || null;
      const box = el.querySelector('#pyInfo'); const quick = el.querySelector('#pyQuick');
      if (!o) { box.hidden = true; quick.innerHTML = ''; return; }
      const remaining = o.remaining + (isEdit && payment.status === 'confirmed' ? payment.amount : 0);
      box.hidden = false;
      if (refund) {
        box.innerHTML = `<dl class="kv"><dt>Member</dt><dd>${esc(o.memberName)}</dd><dt>Total order</dt><dd>${rp(o.total)}</dd><dt>Uang diterima</dt><dd>${rp(o.paid)}</dd>${o.overpaid ? `<dt class="total">Lebih bayar</dt><dd class="total">${rp(o.overpaid)}</dd>` : ''}</dl>`;
        quick.innerHTML = `${o.overpaid ? `<button type="button" class="btn btn-plain btn-sm" data-a="${o.overpaid}">Kelebihan · ${rp(o.overpaid)}</button>` : ''}<button type="button" class="btn btn-plain btn-sm" data-a="${o.paid}">Semua · ${rp(o.paid)}</button>`;
        return;
      }
      box.innerHTML = `<dl class="kv"><dt>Member</dt><dd>${esc(o.memberName)}</dd><dt>Total order</dt><dd>${rp(o.total)}</dd><dt>Sudah dibayar</dt><dd>${rp(o.paid)}</dd><dt class="total">Sisa tagihan</dt><dd class="total">${rp(o.remaining)}</dd></dl>`;
      quick.innerHTML = `<button type="button" class="btn btn-plain btn-sm" data-a="${Math.ceil(remaining / 2)}">50% · ${rp(Math.ceil(remaining / 2))}</button><button type="button" class="btn btn-plain btn-sm" data-a="${remaining}">Sisa · ${rp(remaining)}</button>`;
    };
    f.orderId && f.orderId.tagName === 'SELECT' && f.orderId.addEventListener('change', () => { cur = null; info(); });
    el.querySelector('#pyQuick').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (!b) return; amt.value = Number(b.dataset.a).toLocaleString('id-ID'); if (!refund && cur && Number(b.dataset.a) >= cur.remaining) { type = cur.paid > 0 ? 'Pelunasan' : 'Lunas'; el.querySelectorAll('#pyType button').forEach((x) => x.classList.toggle('on', x.dataset.t === type)); } });
    el.querySelector('#pyType') && (el.querySelector('#pyType').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; type = b.dataset.t; el.querySelectorAll('#pyType button').forEach((x) => x.classList.toggle('on', x === b)); });
    el.querySelector('#pySt')?.addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; status = b.dataset.s; el.querySelectorAll('#pySt button').forEach((x) => x.classList.toggle('on', x === b)); });
    bindUpload(f.querySelector('input[name=proof]'), f.querySelector('.upload .thumb'), { onFile: (x) => { file = x; } });
    info();
    el.querySelector('#pysave').onclick = async () => {
      const oid = f.orderId ? f.orderId.value : '';
      const fe = {};
      if (!oid) fe.orderId = 'Pilih order';
      if (!money(amt.value)) fe.amount = 'Isi nominal';
      setErrors(f, Object.keys(fe).length ? fe : null);
      if (Object.keys(fe).length) return;
      const fd = new FormData();
      fd.append('orderId', oid); fd.append('amount', String(money(amt.value))); fd.append('type', type); fd.append('date', f.date.value); fd.append('method', f.method.value.trim()); fd.append('note', f.note.value.trim()); fd.append('status', status);
      if (file) fd.append('proof', file, file.name);
      const btn = el.querySelector('#pysave'); btn.disabled = true;
      const send = (over) => { if (over) fd.set('allowOverpay', '1'); return isEdit ? api(`/api/admin/payments/${payment.id}`, { method: 'PUT', form: fd }) : api('/api/admin/payments', { method: 'POST', form: fd }); };
      try {
        const r = await send(false).catch((x) => withOverpay(x, send));
        toast(refund ? `Refund ${rp(money(amt.value))} tercatat` : r.order.overpaid ? `Pembayaran tersimpan · lebih bayar ${rp(r.order.overpaid)}` : r.order.paymentStatus === 'Paid' ? 'Pembayaran tersimpan · order sudah lunas' : `Pembayaran tersimpan · sisa ${rp(r.order.remaining)}`, 'ok');
        pollNotif(true);
        if (order) orderSheet(order.id); else { closeSheet(true); refresh(); }
      } catch (x) { if (x.cancelled) { btn.disabled = false; return; } if (x.status === 401) return err(x); setErrors(f, x.fields); el.querySelector('#pyerr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; btn.disabled = false; }
    };
  }

  /* ============================================================ */
  /* Members                                                       */
  /* ============================================================ */
  async function pageMembers(c) {
    const st = A.st.mem || (A.st.mem = { q: '', filter: '', sort: 'name', page: 1 });
    c.innerHTML = `<div class="fade-in"><div class="toolbar">
        <input class="input grow" type="search" id="mq" placeholder="Cari nama, @username, nomor…" value="${esc(st.q)}" aria-label="Cari member">
        <select class="select" id="mf" aria-label="Filter"><option value="">Semua member</option><option value="unpaid" ${st.filter === 'unpaid' ? 'selected' : ''}>Punya sisa tagihan</option></select>
        <select class="select" id="ms" aria-label="Urutkan"><option value="name">Urut nama</option><option value="transaction" ${st.sort === 'transaction' ? 'selected' : ''}>Transaksi terbesar</option><option value="remaining" ${st.sort === 'remaining' ? 'selected' : ''}>Tagihan terbesar</option><option value="newest" ${st.sort === 'newest' ? 'selected' : ''}>Terbaru</option></select>
        <span class="spacer"></span><button class="btn btn-primary" id="mnew">${ico('plus', 16)} Member</button></div>
      <div class="card" style="padding:4px 16px 12px" id="mlist">${loader()}</div></div>`;
    const load = async () => {
      let d; try { d = await api('/api/admin/members', { query: { ...st, pageSize: 15 } }); } catch (e) { return err(e); }
      const box = document.getElementById('mlist');
      box.innerHTML = d.rows.length ? `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Member</th><th>Kontak</th><th class="num">Order</th><th class="num">Transaksi</th><th class="num">Dibayar</th><th class="num">Sisa</th></tr></thead><tbody>
        ${d.rows.map((m) => `<tr class="click" data-member="${esc(m.id)}" tabindex="0">
          ${td('Member', `<div class="cell-main">${esc(m.name)}</div><div class="cell-sub">@${esc(m.username)}</div>`, 'first')}
          ${td('Kontak', esc(m.contact))}${td('Order', m.orderCount, 'num')}${td('Transaksi', rp(m.totalTransaction), 'num')}
          ${td('Dibayar', rp(m.totalPaid), 'num')}${td('Sisa', m.totalRemaining ? `<span style="color:var(--bad)">${rp(m.totalRemaining)}</span>` : '<span class="muted">—</span>', 'num')}
        </tr>`).join('')}</tbody></table></div>` + pager(d, (p) => { st.page = p; load(); })
        : empty(st.q || st.filter ? 'Member tidak ditemukan' : 'Belum ada member', 'Member otomatis tersimpan setiap ada order baru, atau tambahkan manual.', '<button class="btn btn-ghost btn-sm" data-new>Tambah member</button>');
      box.querySelector('[data-new]')?.addEventListener('click', () => memberEditor(null));
    };
    const set = (k, v) => { st[k] = v; st.page = 1; load(); };
    document.getElementById('mq').addEventListener('input', debounce((e) => set('q', e.target.value.trim())));
    document.getElementById('mf').onchange = (e) => set('filter', e.target.value);
    document.getElementById('ms').onchange = (e) => set('sort', e.target.value);
    document.getElementById('mnew').onclick = () => memberEditor(null);
    const list = document.getElementById('mlist');
    list.addEventListener('click', (e) => { const r = e.target.closest('[data-member]'); if (r) memberSheet(r.dataset.member); });
    list.addEventListener('keydown', (e) => { const r = e.target.closest('[data-member]'); if (r && e.key === 'Enter') memberSheet(r.dataset.member); });
    load();
  }
  async function memberSheet(id) {
    let d; try { d = await api(`/api/admin/members/${encodeURIComponent(id)}`); } catch (e) { return err(e); }
    const m = d.member;
    const el = openSheet({
      title: m.name, wide: true, onClose: refresh,
      body: `<div class="box"><div class="row"><div style="flex:1;min-width:0"><div class="cell-main" style="font-size:1.05rem">${esc(m.name)}</div><div class="cell-sub">@${esc(m.username)} · ${esc(m.contact)} · member sejak ${fmtDate(m.createdAt)}</div></div>
        <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(m.contact)}">${ico('wa', 15)} WA</a></div>
        ${m.address ? `<p class="small pre" style="margin:10px 0 0">${esc(m.address)}</p>` : ''}${m.note ? `<p class="small muted pre" style="margin:6px 0 0">${esc(m.note)}</p>` : ''}</div>
        <div class="fin-grid" style="margin-top:14px;grid-template-columns:repeat(4,minmax(0,1fr))">
          ${[['Order', m.orderCount], ['Transaksi', rp(m.totalTransaction)], ['Dibayar', rp(m.totalPaid)], ['Sisa tagihan', rp(m.totalRemaining)]].map(([k, v]) => `<div class="card stat" style="padding:12px"><div class="k">${k}</div><div class="v" style="font-size:1.05rem">${v}</div></div>`).join('')}</div>
        <div class="section-label row"><span>Riwayat pembelian</span><span class="spacer"></span><button class="btn btn-soft btn-sm" id="mOrder">${ico('plus', 15)} Order untuk member ini</button></div>
        <div class="box" style="padding:4px 12px">${d.orders.length ? ordersTable(d.orders) : '<p class="muted small" style="margin:10px 0">Belum ada order.</p>'}</div>
        <div class="section-label">Riwayat pembayaran</div>
        <div class="box">${d.payments.length ? `<table class="tbl stack"><tbody>${d.payments.map((p) => `<tr>${td('Tanggal', `<div class="cell-main">${fmtDate(p.date)}</div><div class="cell-sub mono">${esc(p.orderId)}</div>`, 'first')}${td('Jenis', esc(p.type))}${td('Nominal', rp(p.amount), 'num')}${td('Status', badge(p.status))}</tr>`).join('')}</tbody></table>` : '<p class="muted small" style="margin:0">Belum ada pembayaran.</p>'}</div>`,
      foot: `<button class="btn btn-danger left" id="mdel">${ico('trash', 16)} Hapus</button><button class="btn btn-ghost" data-close>Tutup</button><button class="btn btn-primary" id="medit">${ico('edit', 16)} Edit</button>`
    });
    bindOrderRows(el.querySelector('.sheet-body'));
    el.querySelector('#mOrder').onclick = () => orderEditor(null, { member: { name: m.name, username: m.username, contact: m.contact } });
    el.querySelector('#medit').onclick = () => memberEditor(m);
    el.querySelector('#mdel').onclick = async () => {
      if (!(await dialog({ title: `Hapus member ${m.name}?`, message: 'Data member akan dihapus permanen.', ok: 'Hapus', danger: true }))) return;
      try { await api(`/api/admin/members/${m.id}`, { method: 'DELETE' }); toast('Member dihapus'); closeSheet(); } catch (x) { err(x); }
    };
  }
  function memberEditor(m) {
    const isEdit = !!m;
    const el = openSheet({
      title: isEdit ? 'Edit member' : 'Tambah member', onClose: isEdit ? () => memberSheet(m.id) : refresh,
      body: `<form id="mef" novalidate>
        <div class="field" data-f="name"><label class="req" for="m-n">Nama</label><input class="input" id="m-n" name="name" value="${esc(isEdit ? m.name : '')}"></div>
        <div class="grid-2"><div class="field" data-f="username"><label class="req" for="m-u">Username</label><div class="prefix"><span>@</span><input class="input" id="m-u" name="username" value="${esc(isEdit ? m.username : '')}" autocapitalize="off"></div></div>
        <div class="field" data-f="contact"><label class="req" for="m-c">WhatsApp</label><input class="input" id="m-c" name="contact" type="tel" value="${esc(isEdit ? m.contact : '')}" placeholder="08xxxxxxxxxx"></div></div>
        <div class="field"><label for="m-a">Alamat pengiriman</label><textarea class="textarea" id="m-a" name="address">${esc(isEdit ? m.address : '')}</textarea></div>
        <div class="field"><label for="m-no">Catatan</label><textarea class="textarea" id="m-no" name="note" style="min-height:70px">${esc(isEdit ? m.note : '')}</textarea></div>
        ${isEdit ? '<p class="hint">Perubahan nama, username, dan kontak ikut diperbarui di semua order member ini.</p>' : ''}
        <div id="meerr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="msave">Simpan</button>'
    });
    el.querySelector('#msave').onclick = async () => {
      const f = el.querySelector('#mef');
      const body = Object.fromEntries(new FormData(f).entries());
      try {
        const r = isEdit ? await api(`/api/admin/members/${m.id}`, { method: 'PUT', body }) : await api('/api/admin/members', { method: 'POST', body });
        toast('Member tersimpan', 'ok'); memberSheet(r.member.id);
      } catch (x) { if (x.status === 401) return err(x); setErrors(f, x.fields); el.querySelector('#meerr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
  }

  /* ============================================================ */
  /* Products                                                      */
  /* ============================================================ */
  async function pageProducts(c) {
    await loadProducts();
    const st = A.st.prod || (A.st.prod = { q: '', status: '', cat: '', batch: '' });
    const cats = [...new Set(A.products.map((x) => x.category).filter(Boolean))].sort();
    const batches = [...new Set(A.products.map((x) => x.batch).filter(Boolean))].sort();
    c.innerHTML = `<div class="fade-in"><div class="toolbar">
      <input class="input grow" type="search" id="prq" placeholder="Cari produk…" value="${esc(st.q)}" aria-label="Cari produk">
      <div class="seg" id="prs">${[['', 'Semua'], ['open', 'Open'], ['closed', 'Closed'], ['soldout', 'Sold out']].map(([v, l]) => `<button data-v="${v}" class="${st.status === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${cats.length ? `<select class="select" id="prcat" aria-label="Kategori"><option value="">Semua kategori</option>${cats.map((x) => `<option ${st.cat === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` : ''}
      ${batches.length ? `<select class="select" id="prbt" aria-label="Nama GO"><option value="">Semua GO / batch</option>${batches.map((x) => `<option ${st.batch === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` : ''}
      <span class="spacer"></span><button class="btn btn-ghost" id="prwait">${ico('users', 16)} Waiting list</button><button class="btn btn-primary" id="prnew">${ico('plus', 16)} Tambah produk</button></div><div id="prlist"></div></div>`;
    const draw = () => {
      const q = st.q.toLowerCase();
      const rows = A.products.filter((p) => (!q || p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q) || (p.batch || '').toLowerCase().includes(q)) && (!st.status || p.status === st.status) && (!st.cat || p.category === st.cat) && (!st.batch || p.batch === st.batch));
      const box = document.getElementById('prlist');
      if (!A.products.length) { box.innerHTML = `<div class="card">${empty('Belum ada produk', 'Tambahkan produk pertama untuk membuka group order.', '<button class="btn btn-primary btn-sm" data-new>Tambah produk</button>')}</div>`; box.querySelector('[data-new]').onclick = () => productEditor(null); return; }
      box.innerHTML = rows.length ? `<div class="pcards">${rows.map((p) => {
        const prices = [p.price, ...p.variants.map((v) => (v.price != null ? v.price : p.price))];
        const pr = Math.min(...prices) === Math.max(...prices) ? rp(p.price) : `${rp(Math.min(...prices))} – ${rp(Math.max(...prices))}`;
        return `<article class="card pcard"><div class="img">${p.image ? `<img src="${esc(p.image)}" alt="">` : `<div class="ph-img" style="display:grid;place-items:center;height:100%;color:var(--line-strong)">${ico('box', 40)}</div>`}${badge(p.status)}</div>
        <div class="body">${p.category || p.batch ? `<div class="row" style="gap:6px">${p.batch ? `<span class="badge b-accent">${esc(p.batch)}</span>` : ''}${p.category ? `<span class="badge b-gray">${esc(p.category)}</span>` : ''}</div>` : ''}<h3>${esc(p.name)}</h3>
          <div class="row" style="gap:6px 14px"><b>${pr}</b><span class="small muted">Modal ${rp(p.costPrice)}</span></div>
          ${p.variants.length ? `<div class="small muted">${p.variants.length} variasi: ${esc(p.variants.map((v) => v.name).join(', '))}</div>` : ''}
          <div><div class="row small" style="justify-content:space-between"><span>${p.sold} terjual · ${p.participants} peserta</span><span class="muted">${p.quota != null ? `sisa ${p.remaining} dari ${p.quota}` : 'tanpa kuota'}</span></div>${p.quota ? `<div class="progress"><i style="width:${Math.min(100, (p.sold / p.quota) * 100)}%"></i></div>` : ''}</div>
          ${p.minQty != null || p.maxQty != null || p.payDeadline ? `<div class="small muted">${[p.minQty != null ? `min ${p.minQty}` : '', p.maxQty != null ? `maks ${p.maxQty}/orang` : '', p.payDeadline ? `bayar s/d ${fmtDate(p.payDeadline)}` : ''].filter(Boolean).join(' · ')}</div>` : ''}
          <div class="small muted">${p.deadline ? `Deadline ${fmtDate(p.deadline)}` : 'Tanpa deadline'}${p.eta ? ` · ETA ${esc(p.eta)}` : ''}${p.poDays != null ? ` · PO ${p.poDays} hari` : ''}${p.weight ? ` · ${U.fmtWeight(p.weight)}` : ''}${p.statusReason ? ` · ${esc(p.statusReason)}` : ''}</div>
          <div class="acts"><select class="select" data-st="${esc(p.id)}" aria-label="Status">${['open', 'closed', 'soldout'].map((s) => `<option value="${s}" ${p.manualStatus === s ? 'selected' : ''}>${U.LABEL[s]}</option>`).join('')}</select>
            <button class="btn btn-ghost btn-sm" data-edit="${esc(p.id)}">${ico('edit', 15)} Edit</button><button class="btn btn-plain btn-icon" data-del="${esc(p.id)}" aria-label="Hapus">${ico('trash', 16)}</button></div>
        </div></article>`; }).join('')}</div>` : `<div class="card">${empty('Tidak ada produk yang cocok', 'Coba ubah kata kunci atau filter status.')}</div>`;
    };
    document.getElementById('prq').addEventListener('input', (e) => { st.q = e.target.value.trim(); draw(); });
    document.getElementById('prs').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.status = b.dataset.v; document.querySelectorAll('#prs button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    document.getElementById('prnew').onclick = () => productEditor(null);
    document.getElementById('prwait').onclick = () => go('waitlist');
    document.getElementById('prcat')?.addEventListener('change', (e) => { st.cat = e.target.value; draw(); });
    document.getElementById('prbt')?.addEventListener('change', (e) => { st.batch = e.target.value; draw(); });
    const list = document.getElementById('prlist');
    list.addEventListener('change', async (e) => {
      const s = e.target.closest('[data-st]'); if (!s) return;
      try { await api(`/api/admin/products/${s.dataset.st}/status`, { method: 'PATCH', body: { status: s.value } }); toast(`Status diubah ke ${U.LABEL[s.value]}`, 'ok'); await loadProducts(); draw(); } catch (x) { err(x); }
    });
    list.addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-edit]'); const dl = e.target.closest('[data-del]');
      if (ed) productEditor(A.products.find((p) => p.id === ed.dataset.edit));
      if (dl) {
        const p = A.products.find((x) => x.id === dl.dataset.del);
        if (!(await dialog({ title: `Hapus ${p.name}?`, message: 'Produk akan dihapus permanen. Produk yang sudah ada di order tidak bisa dihapus — ubah statusnya menjadi Closed.', ok: 'Hapus', danger: true }))) return;
        try { await api(`/api/admin/products/${p.id}`, { method: 'DELETE' }); toast('Produk dihapus'); await loadProducts(); draw(); } catch (x) { err(x); }
      }
    });
    draw();
  }
  function productEditor(p) {
    const isEdit = !!p;
    const variants = isEdit ? p.variants.map((v) => ({ ...v })) : [];
    const el = openSheet({
      title: isEdit ? 'Edit produk' : 'Tambah produk', onClose: refresh,
      body: `<form id="pef" novalidate>
        <div class="field"><span class="label">Foto produk</span>${uploadBox('image', isEdit && p.image ? 'Ganti foto' : 'Upload foto', 'JPG, PNG, atau WEBP · foto besar otomatis dikecilkan · rasio persegi paling bagus', isEdit ? p.image : '')}
          ${isEdit && p.image ? '<label class="check small"><input type="checkbox" name="removeImage" value="1"> Hapus foto</label>' : ''}</div>
        <div class="field" data-f="name"><label class="req" for="pe-n">Nama produk</label><input class="input" id="pe-n" name="name" maxlength="120" value="${esc(isEdit ? p.name : '')}"></div>
        <div class="grid-2">
          <div class="field"><label for="pe-cat">Kategori</label><input class="input" id="pe-cat" name="category" maxlength="60" list="dl-cat" value="${esc(isEdit ? p.category : '')}" placeholder="Contoh: Album, Merch, Photocard"></div>
          <div class="field"><label for="pe-bt">Nama GO / batch</label><input class="input" id="pe-bt" name="batch" maxlength="80" list="dl-batch" value="${esc(isEdit ? p.batch : '')}" placeholder="Contoh: GO Batch 2 Desember"></div>
        </div>
        <datalist id="dl-cat">${[...new Set(A.products.map((x) => x.category).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <datalist id="dl-batch">${[...new Set(A.products.map((x) => x.batch).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="grid-2">
          <div class="field" data-f="price"><label class="req" for="pe-p">Harga jual</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="pe-p" name="price" inputmode="numeric" value="${isEdit ? p.price.toLocaleString('id-ID') : ''}"></div></div>
          <div class="field"><label for="pe-c">Modal per item</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="pe-c" name="costPrice" inputmode="numeric" value="${isEdit && p.costPrice ? p.costPrice.toLocaleString('id-ID') : ''}" placeholder="0"></div><span class="hint">Dipakai menghitung modal & profit otomatis. Tidak tampil ke member.</span></div>
        </div>
        <div class="field"><span class="label">Variasi / pilihan item</span><div id="vrows"></div><button type="button" class="btn btn-soft btn-sm" id="vadd">${ico('plus', 15)} Tambah variasi</button><span class="hint">Contoh: Ver A, Ver B, Size M. Kosongkan harga/berat variasi jika sama dengan produk. "Nama variasi di Shopee" dipakai untuk mengisi otomatis keterangan checkout.</span></div>
        <div class="grid-3">
          <div class="field"><label for="pe-q">Kuota / stok</label><input class="input" id="pe-q" name="quota" type="number" min="0" value="${isEdit && p.quota != null ? p.quota : ''}" placeholder="Tanpa batas"></div>
          <div class="field"><label for="pe-d">Deadline order</label><input class="input" id="pe-d" name="deadline" type="date" value="${esc(isEdit ? p.deadline || '' : '')}"></div>
          <div class="field"><label for="pe-s">Status</label><select class="select" id="pe-s" name="status">${['open', 'closed', 'soldout'].map((s) => `<option value="${s}" ${(isEdit ? p.manualStatus : 'open') === s ? 'selected' : ''}>${U.LABEL[s]}</option>`).join('')}</select></div>
        </div>
        <p class="hint" style="margin-top:-8px">Produk Open otomatis tampil Closed setelah deadline lewat, dan Sold out saat kuota habis (member bisa masuk waiting list).</p>
        <div class="grid-3">
          <div class="field" data-f="minQty"><label for="pe-min">Minimum order</label><div class="suffix"><input class="input" id="pe-min" name="minQty" type="number" min="1" value="${isEdit && p.minQty != null ? p.minQty : ''}" placeholder="—"><span>pcs</span></div></div>
          <div class="field" data-f="maxQty"><label for="pe-max">Maksimum per orang</label><div class="suffix"><input class="input" id="pe-max" name="maxQty" type="number" min="1" value="${isEdit && p.maxQty != null ? p.maxQty : ''}" placeholder="—"><span>pcs</span></div></div>
          <div class="field" data-f="payDeadline"><label for="pe-pd">Deadline pembayaran</label><input class="input" id="pe-pd" name="payDeadline" type="date" value="${esc(isEdit ? p.payDeadline || '' : '')}"></div>
        </div>
        <div class="grid-2">
          <div class="field" data-f="poDays"><label for="pe-po">Lama PO</label><div class="suffix"><input class="input" id="pe-po" name="poDays" type="number" min="0" max="365" value="${isEdit && p.poDays != null ? p.poDays : ''}" placeholder="Contoh: 21"><span>hari</span></div></div>
          <div class="field" data-f="weight"><label for="pe-w">Berat per item</label><div class="suffix"><input class="input" id="pe-w" name="weight" inputmode="numeric" value="${isEdit && p.weight != null ? p.weight : ''}" placeholder="Contoh: 350"><span>gram</span></div></div>
        </div>
        <div class="field"><label for="pe-eta">Estimasi tiba</label><input class="input" id="pe-eta" name="eta" maxlength="80" value="${esc(isEdit ? p.eta : '')}" placeholder="Contoh: Akhir Februari 2027"></div>
        <div class="field"><label for="pe-desc">Deskripsi</label><textarea class="textarea" id="pe-desc" name="description">${esc(isEdit ? p.description : '')}</textarea></div>
        <div class="field"><label for="pe-notes">Catatan produk</label><textarea class="textarea" id="pe-notes" name="notes" style="min-height:70px" placeholder="Info penting untuk member">${esc(isEdit ? p.notes : '')}</textarea></div>
        <div class="field" style="max-width:180px"><label for="pe-o">Urutan tampil</label><input class="input" id="pe-o" name="sortOrder" type="number" value="${isEdit ? p.sortOrder : 0}"></div>
        <div id="peerr"></div></form>`,
      foot: `<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="pesave">${isEdit ? 'Simpan' : 'Tambah produk'}</button>`
    });
    const f = el.querySelector('#pef');
    fmtInput(f.price); fmtInput(f.costPrice);
    const vrows = el.querySelector('#vrows');
    const drawV = () => {
      vrows.innerHTML = variants.map((v, i) => `<div class="var-row" data-i="${i}"><input class="input" data-k="name" placeholder="Nama variasi" value="${esc(v.name)}" aria-label="Nama variasi"><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" data-k="price" inputmode="numeric" placeholder="Harga sama" value="${v.price != null ? Number(v.price).toLocaleString('id-ID') : ''}" aria-label="Harga variasi"></div><button type="button" class="icon-x" data-rm aria-label="Hapus variasi">${icons.x}</button>
        <div class="var-extra"><div class="suffix"><input class="input" data-k="weight" inputmode="numeric" placeholder="Berat sama" value="${v.weight != null ? v.weight : ''}" aria-label="Berat variasi (gram)"><span>g</span></div><input class="input" data-k="shopeeVariant" placeholder="Nama variasi di Shopee (opsional)" value="${esc(v.shopeeVariant || '')}" aria-label="Nama variasi di Shopee"></div></div>`).join('');
      vrows.querySelectorAll('[data-k=price]').forEach(fmtInput);
    };
    vrows.addEventListener('input', (e) => {
      const r = e.target.closest('[data-i]'); if (!r) return; const v = variants[r.dataset.i]; const k = e.target.dataset.k;
      if (k === 'name' || k === 'shopeeVariant') v[k] = e.target.value;
      else if (k === 'weight') v.weight = e.target.value.trim() === '' ? null : Number(e.target.value.replace(/\D/g, '')) || 0;
      else v.price = e.target.value.trim() === '' ? null : money(e.target.value);
    });
    vrows.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { variants.splice(Number(e.target.closest('[data-i]').dataset.i), 1); drawV(); } });
    el.querySelector('#vadd').onclick = () => { variants.push({ name: '', price: null, weight: null, shopeeVariant: '' }); drawV(); vrows.lastElementChild.querySelector('input').focus(); };
    let file = null;
    bindUpload(f.querySelector('input[name=image]'), f.querySelector('.upload .thumb'), { onFile: (x) => { file = x; } });
    drawV();
    el.querySelector('#pesave').onclick = async () => {
      const fe = {};
      if (!f.name.value.trim()) fe.name = 'Nama produk wajib diisi';
      if (!money(f.price.value) && f.price.value.trim() !== '0') fe.price = 'Isi harga jual';
      if (Object.keys(fe).length) { setErrors(f, fe); return; }
      const fd = new FormData();
      ['name', 'quota', 'deadline', 'status', 'eta', 'description', 'notes', 'sortOrder', 'poDays', 'weight', 'category', 'batch', 'minQty', 'maxQty', 'payDeadline'].forEach((k) => fd.append(k, f[k].value.trim()));
      fd.append('price', String(money(f.price.value))); fd.append('costPrice', String(money(f.costPrice.value)));
      fd.append('variants', JSON.stringify(variants.filter((v) => v.name.trim())));
      if (f.removeImage && f.removeImage.checked) fd.append('removeImage', '1');
      if (file) fd.append('image', file, file.name);
      const btn = el.querySelector('#pesave'); btn.disabled = true;
      try {
        await api(isEdit ? `/api/admin/products/${p.id}` : '/api/admin/products', { method: isEdit ? 'PUT' : 'POST', form: fd });
        toast(isEdit ? 'Produk diperbarui' : 'Produk ditambahkan', 'ok'); closeSheet();
      } catch (x) { if (x.status === 401) return err(x); setErrors(f, x.fields); el.querySelector('#peerr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; btn.disabled = false; }
    };
  }

  /* ============================================================ */
  /* Shipping                                                      */
  /* ============================================================ */
  async function pageShipping(c) {
    const st = A.st.ship || (A.st.ship = { shipping: '', q: '', page: 1 });
    c.innerHTML = `<div class="fade-in"><div class="toolbar"><div class="seg" id="shs">${[['', 'Semua'], ...SHIP_STATUSES.map((s) => [s, s])].map(([v, l]) => `<button data-v="${esc(v)}" class="${st.shipping === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div></div>
      <div class="toolbar"><input class="input grow" type="search" id="shq" placeholder="Cari Order ID, nama, atau nomor resi…" value="${esc(st.q)}" aria-label="Cari"></div>
      <div class="card" style="padding:4px 16px 12px" id="shlist">${loader()}</div></div>`;
    const load = async () => {
      let d; try { d = await api('/api/admin/orders', { query: { status: 'active', shipping: st.shipping, q: st.q, page: st.page, pageSize: 15 } }); } catch (e) { return err(e); }
      const box = document.getElementById('shlist');
      box.innerHTML = d.rows.length ? `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Order</th><th>Produk</th><th>Status order</th><th>Pengiriman</th><th>Resi</th><th>Estimasi tiba</th><th></th></tr></thead><tbody>
        ${d.rows.map((o) => { const sh = o.shipping || {}; return `<tr>
          ${td('Order', `<div class="cell-main mono">${esc(o.id)}</div><div class="cell-sub">${esc(o.memberName)} · @${esc(o.username)}</div>`, 'first')}
          ${td('Produk', `<div class="small">${esc(o.items.map((i) => `${i.name}${i.variant ? ` (${i.variant})` : ''} ×${i.qty}`).join(', '))}</div>`)}
          ${td('Status', badge(o.status))}${td('Pengiriman', badge(sh.status || 'Belum dikirim'))}
          ${td('Resi', sh.resi ? `<span class="mono">${esc(sh.resi)}</span><div class="cell-sub">${esc(sh.courier)}</div>` : '<span class="muted small">—</span>')}
          ${td('ETA', sh.eta ? fmtDate(sh.eta) : '<span class="muted small">—</span>')}
          ${td('', `<div class="row" style="justify-content:flex-end;gap:6px;flex-wrap:nowrap"><button class="btn btn-soft btn-sm" data-ship="${esc(o.id)}">${ico('truck', 15)} Update</button>${sh.resi ? `<button class="btn btn-ghost btn-sm" data-trk="${esc(o.id)}">Lacak</button>` : ''}<button class="btn btn-plain btn-sm" data-order="${esc(o.id)}">Detail</button></div>`, 'right')}
        </tr>`; }).join('')}</tbody></table></div>` + pager(d, (p) => { st.page = p; load(); })
        : empty('Tidak ada order di sini', 'Order aktif dengan status pengiriman ini akan muncul di sini.');
      A.shipRows = d.rows;
    };
    document.getElementById('shs').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.shipping = b.dataset.v; st.page = 1; document.querySelectorAll('#shs button').forEach((x) => x.classList.toggle('on', x === b)); load(); };
    document.getElementById('shq').addEventListener('input', debounce((e) => { st.q = e.target.value.trim(); st.page = 1; load(); }));
    const list = document.getElementById('shlist');
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ship]'); if (b) shippingEditor(A.shipRows.find((o) => o.id === b.dataset.ship));
      const t = e.target.closest('[data-trk]'); if (t) trackSheet(A.shipRows.find((o) => o.id === t.dataset.trk));
    });
    bindOrderRows(list);
    load();
  }

  /* ============================================================ */
  /* Finance / recap                                               */
  /* ============================================================ */
  const FIN_TABS = [['bulanan', 'Ringkasan bulanan'], ['list', 'List order (member × variasi)'], ['harian', 'Harian'], ['mingguan', 'Mingguan'], ['kas', 'Buku kas'], ['order', 'Semua order'], ['produk', 'Per produk'], ['variasi', 'Per variasi (pesan supplier)'], ['member', 'Per member'], ['bayar', 'Pembayaran'], ['lunas', 'Lunas & belum'], ['shopee', 'CO Shopee'], ['kirim', 'Pengiriman & berat'], ['status', 'Status order'], ['voucher', 'Voucher'], ['ongkir', 'Ongkir'], ['keluar', 'Pengeluaran']];
  async function pageFinance(c) {
    await loadProducts();
    const st = A.st.fin || (A.st.fin = { mode: 'all', month: localToday().slice(0, 7), from: '', to: '', productId: '', tab: 'bulanan' });
    c.innerHTML = `<div class="fade-in">
      <div class="card card-pad" style="margin-bottom:16px"><div class="toolbar" style="margin:0">
        <div class="seg" id="fmode">${[['all', 'Semua waktu'], ['month', 'Per bulan'], ['range', 'Rentang tanggal']].map(([v, l]) => `<button data-v="${v}" class="${st.mode === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <input class="input" type="month" id="fmonth" value="${esc(st.month)}" ${st.mode !== 'month' ? 'hidden' : ''} aria-label="Bulan">
        <input class="input" type="date" id="ffrom" value="${esc(st.from)}" ${st.mode !== 'range' ? 'hidden' : ''} aria-label="Dari"><input class="input" type="date" id="fto" value="${esc(st.to)}" ${st.mode !== 'range' ? 'hidden' : ''} aria-label="Sampai">
        <select class="select" id="fprod" aria-label="Produk">${productOptions(st.productId)}</select>
        <span class="spacer"></span>
        <button class="btn btn-ghost btn-sm" id="fprint">${ico('printer', 15)} Print</button><button class="btn btn-ghost btn-sm" id="fcsv">${ico('download', 15)} CSV</button><button class="btn btn-primary btn-sm" id="fxlsx">${ico('download', 15)} Export Excel</button>
      </div></div>
      <div id="fbody">${loader()}</div></div>`;
    let data = null;
    const query = () => ({ month: st.mode === 'month' ? st.month : '', from: st.mode === 'range' ? st.from : '', to: st.mode === 'range' ? st.to : '', productId: st.productId });
    const periodLabel = () => (st.mode === 'month' ? fmtMonth(st.month) : st.mode === 'range' ? `${st.from ? fmtDate(st.from) : 'awal'} – ${st.to ? fmtDate(st.to) : 'sekarang'}` : 'Semua waktu') + (st.productId ? ` · ${A.products.find((p) => p.id === st.productId)?.name || ''}` : '');
    const load = async () => {
      document.getElementById('fbody').innerHTML = loader();
      try { data = await api('/api/admin/recap', { query: query() }); } catch (e) { return err(e); }
      drawFinance(document.getElementById('fbody'), data, st, periodLabel(), load);
    };
    document.getElementById('fmode').onclick = (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return; st.mode = b.dataset.v;
      document.querySelectorAll('#fmode button').forEach((x) => x.classList.toggle('on', x === b));
      document.getElementById('fmonth').hidden = st.mode !== 'month';
      document.getElementById('ffrom').hidden = document.getElementById('fto').hidden = st.mode !== 'range';
      load();
    };
    document.getElementById('fmonth').onchange = (e) => { st.month = e.target.value; load(); };
    document.getElementById('ffrom').onchange = (e) => { st.from = e.target.value; load(); };
    document.getElementById('fto').onchange = (e) => { st.to = e.target.value; load(); };
    document.getElementById('fprod').onchange = (e) => { st.productId = e.target.value; load(); };
    document.getElementById('fcsv').onclick = () => { if (!data) return; const t = finTable(st.tab, data); const csv = '\uFEFF' + toCSV(t.cols, t.rows); download(`rekap-${st.tab}-${localToday()}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8' }), csv); };
    document.getElementById('fprint').onclick = () => {
      if (!data) return;
      document.querySelector('.print-report')?.remove();
      const t = finTable(st.tab, data); const s = data.summary;
      const tabName = FIN_TABS.find(([k]) => k === st.tab)[1];
      const cell = (c, r) => { const v = typeof c.get === 'function' ? c.get(r) : r[c.key]; return c.money ? rp(v) : esc(v ?? ''); };
      const w = document.createElement('div'); w.className = 'print-report';
      w.innerHTML = `<h1>${esc(A.settings.goName)} — Laporan ${esc(tabName)}</h1><p>Periode: ${esc(document.getElementById('fper')?.textContent || 'Semua waktu')} · dicetak ${new Date().toLocaleString('id-ID')}</p>
        <table class="pr-sum"><tr><td>Total transaksi</td><td>${rp(s.transaksi)}</td><td>Pemasukan</td><td>${rp(s.pemasukan)}</td></tr><tr><td>Total pengeluaran</td><td>${rp(s.totalPengeluaran)}</td><td>Profit bersih</td><td>${rp(s.profitBersih)}</td></tr><tr><td>Belum lunas</td><td>${rp(s.belumLunas)}</td><td>Refund</td><td>${rp(s.refund || 0)}</td></tr></table>
        <table class="pr-tbl"><thead><tr>${t.cols.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${t.cols.map((c) => `<td>${cell(c, r)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      document.body.appendChild(w); document.body.classList.add('printing');
      const done = () => { document.body.classList.remove('printing'); w.remove(); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      if (window.GO_PREVIEW) toast('Mode preview: pakai menu Print/Share di browser untuk menyimpan PDF', 'ok');
      setTimeout(() => window.print(), 50);
      setTimeout(done, 60000);
    };
    document.getElementById('fxlsx').onclick = () => {
      if (!data) return;
      const s = data.summary;
      const sheets = [{ name: 'Ringkasan', cols: [{ label: 'Keterangan', width: 34 }, { label: 'Nilai', money: true, width: 18 }], rows: [
        ['Periode', periodLabel()], ['Jumlah order aktif', s.orders], ['Order dibatalkan', s.cancelled], ['Jumlah item', s.items], ['Jumlah member', s.members],
        ['Total transaksi', s.transaksi], ['Diskon voucher (sudah dipotong)', s.diskon || 0], ['Pemasukan (terkonfirmasi)', s.pemasukan], ['Belum lunas', s.belumLunas],
        ['Modal produk', s.modal], ['Ongkir internasional', s.ongkirInternasional], ['Ongkir domestik', s.ongkirDomestik], ['Biaya tambahan', s.biayaTambahan], ['Pengeluaran lainnya', s.lainnya],
        ['Total pengeluaran', s.totalPengeluaran], ['Profit bersih', s.profitBersih], ['Estimasi profit jika semua lunas', s.estimasiProfit],
        ['Total berat (gram)', s.totalWeight || 0], ['Ongkir dibayar member', s.ongkirMember || 0], ['Ongkir domestik (pengeluaran)', s.ongkirKeluar || 0], ['Total diskon voucher', s.diskonVoucher || 0], ['Sudah CO Shopee', s.shopeeDone || 0], ['Link Shopee terkirim, belum CO', s.shopeeSent || 0], ['Perlu kirim link Shopee', s.shopeeWaiting || 0], ['Order sudah dikirim', s.shipped || 0]] }];
      FIN_TABS.forEach(([k, l]) => {
        const t = finTable(k, data);
        const rows = t.rows.map((r) => t.cols.map((c2) => (typeof c2.get === 'function' ? c2.get(r) : r[c2.key])));
        if (rows.length && t.cols.some((c2) => c2.money || c2.total)) rows.push(t.cols.map((c2, i) => (i === 0 ? 'TOTAL' : (c2.money || c2.total) && !c2.noTotal ? rows.reduce((a, r) => a + (Number(r[i]) || 0), 0) : '')));
        sheets.push({ name: l, cols: t.cols.map((c2) => ({ label: c2.label, money: c2.money })), rows });
      });
      const bytes = window.XLSX_LITE.build(sheets);
      const t = finTable(st.tab, data);
      download(`rekap-go-${localToday()}.xlsx`, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), '\uFEFF' + toCSV(t.cols, t.rows));
    };
    load();
  }

  function finTable(tab, d) {
    const M = true;
    switch (tab) {
      case 'bulanan': return { cols: [{ label: 'Bulan', get: (r) => fmtMonth(r.month) }, { label: 'Order', key: 'orders' }, { label: 'Transaksi', key: 'transaksi', money: M }, { label: 'Pemasukan', key: 'pemasukan', money: M }, { label: 'Modal', key: 'modal', money: M }, { label: 'Pengeluaran lain', key: 'pengeluaran', money: M }, { label: 'Profit bersih', key: 'profit', money: M }], rows: d.monthly };
      case 'order': return { cols: [{ label: 'Order ID', key: 'id' }, { label: 'Tanggal', key: 'date' }, { label: 'Member', key: 'memberName' }, { label: 'Username', key: 'username' }, { label: 'WhatsApp', key: 'contact' }, { label: 'Produk', key: 'items' }, { label: 'Voucher', key: 'voucher' }, { label: 'Diskon', key: 'discount', money: M }, { label: 'Total', key: 'total', money: M }, { label: 'Dibayar', key: 'paid', money: M }, { label: 'Sisa', key: 'remaining', money: M }, { label: 'Pembayaran', get: (r) => U.LABEL[r.paymentStatus] }, { label: 'Status', key: 'status' }, { label: 'Berat (g)', key: 'weight' }, { label: 'CO Shopee', key: 'shopee' }, { label: 'Pengiriman', key: 'shippingStatus' }, { label: 'Resi', key: 'resi' }], rows: d.orders };
      case 'produk': return { cols: [{ label: 'Produk', key: 'name' }, { label: 'Lama PO', get: (r) => (r.poDays != null ? `${r.poDays} hari` : '') }, { label: 'Qty', key: 'qty' }, { label: 'Order', key: 'orders' }, { label: 'Variasi', get: (r) => r.variants.map((v) => `${v.name}: ${v.qty}`).join(', ') }, { label: 'Berat (g)', key: 'weight' }, { label: 'Penjualan', key: 'value', money: M }, { label: 'Modal', key: 'cost', money: M }, { label: 'Biaya lain', key: 'expenses', money: M }, { label: 'Profit', key: 'profit', money: M }], rows: d.byProduct };
      case 'list': {
        const mx = d.matrix || { cols: [], rows: [], totals: {} };
        const cols = [{ label: 'Member', key: 'memberName' }, { label: 'Username', key: 'username' }, { label: 'WhatsApp', key: 'contact' },
          ...mx.cols.map((c) => ({ label: c.variant === '—' ? c.product : `${c.product} · ${c.variant}`, get: (r) => r.cells[c.key] || '', total: true })),
          { label: 'Total item', key: 'qty', total: true }, { label: 'Berat (g)', key: 'weight', total: true }, { label: 'Total belanja', key: 'total', money: M }, { label: 'Dibayar', key: 'paid', money: M }, { label: 'Sisa', key: 'remaining', money: M }, { label: 'Status bayar', key: 'payLabel' }, { label: 'Order ID', key: 'orderIds' }];
        return { cols, rows: mx.rows };
      }
      case 'harian': return { cols: [{ label: 'Tanggal', get: (r) => fmtDate(r.date) }, { label: 'Order masuk', key: 'orders', total: true }, { label: 'Item', key: 'qty', total: true }, { label: 'Nilai order', key: 'transaksi', money: M }, { label: 'Uang masuk', key: 'masuk', money: M }, { label: 'Pengeluaran', key: 'keluar', money: M }, { label: 'Bersih', key: 'bersih', money: M }], rows: d.daily || [] };
      case 'mingguan': return { cols: [{ label: 'Minggu', get: (r) => `${fmtDate(r.week)} – ${fmtDate(r.until)}` }, { label: 'Order masuk', key: 'orders', total: true }, { label: 'Item', key: 'qty', total: true }, { label: 'Nilai order', key: 'transaksi', money: M }, { label: 'Uang masuk', key: 'masuk', money: M }, { label: 'Pengeluaran', key: 'keluar', money: M }, { label: 'Bersih', key: 'bersih', money: M }], rows: d.weekly || [] };
      case 'kas': return { cols: [{ label: 'Tanggal', get: (r) => fmtDate(r.date) }, { label: 'Jenis', key: 'kind' }, { label: 'Order / barang', key: 'ref' }, { label: 'Nama', key: 'who' }, { label: 'Keterangan', key: 'note' }, { label: 'Masuk', key: 'masuk', money: M }, { label: 'Keluar', key: 'keluar', money: M }, { label: 'Saldo', key: 'saldo', money: M, noTotal: true }], rows: d.ledger || [] };
      case 'voucher': return { cols: [{ label: 'Kode voucher', key: 'code' }, { label: 'Dipakai', key: 'uses', total: true }, { label: 'Member', key: 'members' }, { label: 'Total diskon', key: 'discount', money: M }, { label: 'Nilai order', key: 'transaksi', money: M }], rows: d.vouchersUsed || [] };
      case 'ongkir': return { cols: [{ label: 'Order ID', key: 'id' }, { label: 'Member', key: 'memberName' }, { label: 'WhatsApp', key: 'contact' }, { label: 'Berat (g)', key: 'weight', total: true }, { label: 'Ongkir dari member', key: 'ongkir', money: M }, { label: 'Kurir', key: 'courier' }, { label: 'Resi', key: 'resi' }, { label: 'Pengiriman', key: 'shippingStatus' }, { label: 'Pembayaran', get: (r) => U.LABEL[r.paymentStatus] }], rows: d.ongkir || [] };
      case 'variasi': return { cols: [{ label: 'Produk', key: 'product' }, { label: 'Variasi', key: 'variant' }, { label: 'Qty dipesan', key: 'qty' }, { label: 'Order', key: 'orders' }, { label: 'Member', key: 'members' }, { label: 'Berat (g)', key: 'weight' }, { label: 'Nilai', key: 'value', money: M }], rows: d.byVariant || [] };
      case 'shopee': return { cols: [{ label: 'Order ID', key: 'id' }, { label: 'Member', key: 'memberName' }, { label: 'Username', key: 'username' }, { label: 'WhatsApp', key: 'contact' }, { label: 'Produk', key: 'items' }, { label: 'Pembayaran', get: (r) => U.LABEL[r.paymentStatus] }, { label: 'Status CO', key: 'state' }, { label: 'Link Shopee', key: 'link' }, { label: 'Keterangan', key: 'note' }, { label: 'Link dikirim', key: 'sentAt' }, { label: 'No. pesanan Shopee', key: 'orderNo' }, { label: 'Tanggal CO', key: 'doneAt' }], rows: d.shopee || [] };
      case 'kirim': return { cols: [{ label: 'Order ID', key: 'id' }, { label: 'Member', key: 'memberName' }, { label: 'WhatsApp', key: 'contact' }, { label: 'Alamat', key: 'address' }, { label: 'Produk', key: 'items' }, { label: 'Berat (g)', key: 'weight' }, { label: 'Pembayaran', get: (r) => U.LABEL[r.paymentStatus] }, { label: 'Status order', key: 'status' }, { label: 'Pengiriman', key: 'shippingStatus' }, { label: 'Kurir', key: 'courier' }, { label: 'Resi', key: 'resi' }], rows: d.shipping || [] };
      case 'status': return { cols: [{ label: 'Status order', key: 'k' }, { label: 'Keterangan', key: 'info' }, { label: 'Jumlah order', key: 'n' }], rows: Object.entries(d.statusCount).map(([k, n]) => ({ k, n, info: STATUS_INFO[k] || '' })) };
      case 'member': return { cols: [{ label: 'Member', key: 'name' }, { label: 'Username', key: 'username' }, { label: 'WhatsApp', key: 'contact' }, { label: 'Order', key: 'orders' }, { label: 'Item', key: 'qty' }, { label: 'Berat (g)', key: 'weight' }, { label: 'CO Shopee', key: 'shopee' }, { label: 'Transaksi', key: 'value', money: M }, { label: 'Dibayar', key: 'paid', money: M }, { label: 'Sisa', key: 'remaining', money: M }], rows: d.byMember };
      case 'bayar': return { cols: [{ label: 'Tanggal', key: 'date' }, { label: 'Order ID', key: 'orderId' }, { label: 'Member', key: 'memberName' }, { label: 'Jenis', key: 'type' }, { label: 'Metode', key: 'method' }, { label: 'Nominal', key: 'amount', money: M }, { label: 'Status', get: (r) => U.LABEL[r.status] }], rows: d.payments };
      case 'lunas': return { cols: [{ label: 'Status', get: (r) => U.LABEL[r.k] }, { label: 'Jumlah order', key: 'count' }, { label: 'Nilai order', key: 'total', money: M }, { label: 'Sudah dibayar', key: 'paid', money: M }, { label: 'Sisa tagihan', key: 'remaining', money: M }], rows: ['Paid', 'Partial', 'Unpaid'].map((k) => ({ k, ...d.payStatus[k] })) };
      default: return { cols: [{ label: 'Tanggal', key: 'date' }, { label: 'Kategori', key: 'category' }, { label: 'Produk', key: 'productName' }, { label: 'Catatan', key: 'note' }, { label: 'Nominal', key: 'amount', money: M }], rows: d.expenses };
    }
  }

  function drawFinance(box, d, st, period, reload) {
    const s = d.summary;
    const big = (k, v, sub, hl) => `<div class="card stat ${hl ? 'hl' : ''}"><div class="k">${k}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
    const flowMax = Math.max(s.pemasukan, s.totalPengeluaran, s.transaksi, 1);
    const fr = (label, v, color) => `<div class="fr"><span>${label}</span><div class="bar"><i style="width:${(v / flowMax) * 100}%;background:${color}"></i></div><b>${rp(v)}</b></div>`;
    box.innerHTML = `<p class="small muted" style="margin:-4px 0 12px">Periode: <b style="color:var(--ink)" id="fper">${esc(period)}</b></p>
      <div class="fin-grid">
        ${big('Total transaksi', rp(s.transaksi), `${s.orders} order · ${s.items} item · ${s.members} member`)}
        ${big('Pemasukan', rp(s.pemasukan), 'Pembayaran terkonfirmasi')}
        ${big('Belum lunas', rp(s.belumLunas), `${d.payStatus.Unpaid.count + d.payStatus.Partial.count} order belum lunas`)}
        ${big('Profit bersih', rp(s.profitBersih), `Estimasi jika lunas: ${rp(s.estimasiProfit)}`, true)}
      </div>
      <div class="fin-grid mini">
        ${big('Total berat', U.fmtWeight(s.totalWeight || 0), 'Dari berat produk/variasi')}
        ${big('Sudah CO Shopee', `${s.shopeeDone || 0} / ${(s.shopeeDone || 0) + (s.shopeeSent || 0) + (s.shopeeWaiting || 0)}`, `${s.shopeeSent || 0} link terkirim belum CO · ${s.shopeeWaiting || 0} perlu kirim link`)}
        ${big('Sudah dikirim', `${s.shipped || 0} / ${s.orders}`, 'Order aktif yang sudah jalan')}
        ${big('Bukti perlu dicek', String(s.pendingPayments || 0), 'Pembayaran menunggu konfirmasi')}
      </div>
      <div class="dash-grid" style="margin-bottom:18px">
        <section class="card card-pad"><div class="card-title"><h2>Arus keuangan</h2></div>
          <div class="flow">${fr('Total transaksi', s.transaksi, '#D9C9BD')}${fr('Pemasukan', s.pemasukan, '#7FAF8C')}${fr('Belum lunas', s.belumLunas, '#E3B7A8')}${fr('Total pengeluaran', s.totalPengeluaran, '#C98B95')}</div>
          <div class="explain"><b>Cara hitung:</b> Profit bersih = Pemasukan − Total pengeluaran (uang yang benar-benar masuk dikurangi semua biaya). Estimasi profit = Total transaksi − Total pengeluaran (jika semua member sudah lunas). Order Cancelled tidak dihitung.</div>
        </section>
        <section class="card card-pad"><div class="card-title"><h2>Rincian pengeluaran</h2></div>
          <dl class="kv"><dt>Modal produk${s.modalOtomatis ? `<div class="xs muted">${rp(s.modalOtomatis)} otomatis dari modal per item</div>` : ''}${s.pembelianSupplier ? `<div class="xs muted">${rp(s.pembelianSupplier)} dari pembelian supplier</div>` : ''}</dt><dd>${rp(s.modal)}</dd>
          <dt>Ongkir internasional</dt><dd>${rp(s.ongkirInternasional)}</dd><dt>Ongkir domestik</dt><dd>${rp(s.ongkirDomestik)}</dd>
          <dt>Biaya tambahan</dt><dd>${rp(s.biayaTambahan)}</dd><dt>Biaya admin</dt><dd>${rp(s.biayaAdmin || 0)}</dd><dt>Lainnya</dt><dd>${rp(s.lainnya)}</dd>
          <dt class="total">Total pengeluaran</dt><dd class="total">${rp(s.totalPengeluaran)}</dd></dl>
          <dl class="kv" style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--line)">
            <dt>Refund ke member<div class="xs muted">Sudah mengurangi pemasukan</div></dt><dd>${rp(s.refund || 0)}</dd>
            <dt>Lebih bayar belum di-refund<div class="xs muted">${s.lebihBayarOrders || 0} order</div></dt><dd>${rp(s.lebihBayar || 0)}</dd>
            <dt>Utang ke supplier</dt><dd${s.utangSupplier ? ' style="color:var(--bad)"' : ''}>${rp(s.utangSupplier || 0)}</dd></dl>
          ${s.diskon ? `<p class="xs muted" style="margin:10px 0 0">Diskon voucher ${rp(s.diskon)} sudah mengurangi total transaksi.</p>` : ''}
          ${s.ongkirDibayarMember ? `<p class="xs muted" style="margin:10px 0 0">Termasuk di total transaksi: ongkir & biaya tambahan yang ditagihkan ke member ${rp(s.ongkirDibayarMember)}.</p>` : ''}
        </section>
      </div>
      <div class="card card-pad"><div class="tabs" id="ftabs">${FIN_TABS.map(([k, l]) => `<button data-t="${k}" class="${st.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="ftab"></div></div>`;
    const drawTab = () => {
      const t = finTable(st.tab, d);
      const el = document.getElementById('ftab');
      const head = st.tab === 'keluar' ? `<div class="row" style="margin-bottom:10px"><span class="small muted">Catat modal (jika tidak memakai modal per item), ongkir internasional & domestik, dan biaya lainnya.</span><span class="spacer"></span><button class="btn btn-primary btn-sm" id="exNew">${ico('plus', 15)} Pengeluaran</button></div>` : '';
      if (!t.rows.length) { el.innerHTML = head + empty('Belum ada data', 'Data untuk periode & filter ini masih kosong.'); el.querySelector('#exNew')?.addEventListener('click', () => expenseEditor(null, reload)); return; }
      const totals = t.cols.map((c) => ((c.money || c.total) && !c.noTotal ? t.rows.reduce((a, r) => a + (Number(typeof c.get === 'function' ? c.get(r) : r[c.key]) || 0), 0) : null));
      el.innerHTML = head + `<div class="tbl-wrap"><table class="tbl stack"><thead><tr>${t.cols.map((c) => `<th class="${c.money || c.total ? 'num' : ''}">${esc(c.label)}</th>`).join('')}${st.tab === 'keluar' ? '<th></th>' : ''}</tr></thead><tbody>
        ${t.rows.map((r) => `<tr ${st.tab === 'order' ? `class="click" data-order="${esc(r.id)}"` : st.tab === 'bayar' ? `class="click" data-order="${esc(r.orderId)}"` : ''}>${t.cols.map((c, i) => { const v = typeof c.get === 'function' ? c.get(r) : r[c.key]; return td(c.label, c.money ? rp(v) : (c.key === 'status' ? badge(v) : esc(v ?? '')), (c.money || c.total ? 'num' : '') + (i === 0 ? ' first' : '') + (v === '' || v == null ? ' blank' : '')); }).join('')}
        ${st.tab === 'keluar' ? td('', `<div class="row" style="justify-content:flex-end;gap:4px;flex-wrap:nowrap"><button class="btn btn-plain btn-sm" data-exedit="${esc(r.id)}" aria-label="Edit">${ico('edit', 15)}</button><button class="btn btn-plain btn-sm" data-exdel="${esc(r.id)}" aria-label="Hapus">${ico('trash', 15)}</button></div>`, 'right') : ''}</tr>`).join('')}</tbody>
        ${totals.some((x) => x != null) ? `<tfoot><tr>${t.cols.map((c, i) => `<td class="${c.money ? 'num' : ''}" data-l="${esc(c.label)}">${i === 0 ? 'Total' : totals[i] != null ? (c.money ? rp(totals[i]) : totals[i].toLocaleString('id-ID')) : ''}</td>`).join('')}${st.tab === 'keluar' ? '<td></td>' : ''}</tr></tfoot>` : ''}</table></div>`;
      el.querySelector('#exNew')?.addEventListener('click', () => expenseEditor(null, reload));
      el.onclick = async (e) => {
        const ed = e.target.closest('[data-exedit]'); const dl = e.target.closest('[data-exdel]');
        if (ed) expenseEditor(d.expenses.find((x) => x.id === ed.dataset.exedit), reload);
        if (dl) {
          const x = d.expenses.find((y) => y.id === dl.dataset.exdel);
          if (!(await dialog({ title: 'Hapus pengeluaran?', message: `${x.category} ${rp(x.amount)} (${fmtDate(x.date)}) akan dihapus permanen.`, ok: 'Hapus', danger: true }))) return;
          try { await api(`/api/admin/expenses/${x.id}`, { method: 'DELETE' }); toast('Pengeluaran dihapus'); reload(); } catch (y) { err(y); }
        }
      };
    };
    document.getElementById('ftabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; st.tab = b.dataset.t; document.querySelectorAll('#ftabs button').forEach((x) => x.classList.toggle('on', x === b)); drawTab(); };
    bindOrderRows(box);
    drawTab();
  }
  function expenseEditor(x, reload) {
    const isEdit = !!x;
    const el = openSheet({
      title: isEdit ? 'Edit pengeluaran' : 'Catat pengeluaran',
      body: `<form id="xf" novalidate>
        <div class="field" data-f="category"><label class="req" for="x-c">Kategori</label><select class="select" id="x-c" name="category"><option value="">Pilih kategori…</option>${EXPENSE_CATS.map((c) => `<option ${isEdit && x.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <span class="hint">“Modal produk” untuk pembayaran ke seller jika tidak mengisi modal per item di produk (agar tidak terhitung dua kali).</span></div>
        <div class="grid-2"><div class="field" data-f="amount"><label class="req" for="x-a">Nominal</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="x-a" name="amount" inputmode="numeric" value="${isEdit ? x.amount.toLocaleString('id-ID') : ''}"></div></div>
        <div class="field" data-f="date"><label for="x-d">Tanggal</label><input class="input" id="x-d" type="date" name="date" value="${esc(isEdit ? x.date : localToday())}"></div></div>
        <div class="field"><label for="x-p">Terkait produk (opsional)</label><select class="select" id="x-p" name="productId">${productOptions(isEdit ? x.productId || '' : '', 'Umum / semua produk')}</select></div>
        <div class="field"><label for="x-n">Catatan</label><input class="input" id="x-n" name="note" value="${esc(isEdit ? x.note : '')}" placeholder="Contoh: Ongkir batch 1 dari Korea"></div>
        <div id="xerr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="xsave">Simpan</button>'
    });
    const f = el.querySelector('#xf'); fmtInput(f.amount);
    el.querySelector('#xsave').onclick = async () => {
      const body = { category: f.category.value, amount: money(f.amount.value), date: f.date.value, productId: f.productId.value, note: f.note.value.trim() };
      try { await api(isEdit ? `/api/admin/expenses/${x.id}` : '/api/admin/expenses', { method: isEdit ? 'PUT' : 'POST', body }); toast('Pengeluaran tersimpan', 'ok'); closeSheet(); reload(); }
      catch (y) { if (y.status === 401) return err(y); setErrors(f, y.fields); el.querySelector('#xerr').innerHTML = `<div class="alert alert-bad">${esc(y.message)}</div>`; }
    };
  }

  /* ============================================================ */
  /* Settings                                                      */
  /* ============================================================ */
  async function pageSettings(c) {
    const s = (A.settings = (await api('/api/admin/settings')).settings);
    const link = new URL('index.html', location.href).href;
    c.innerHTML = `<div class="fade-in dash-grid">
      <form class="card card-pad" id="setf" novalidate>
        <div class="card-title"><h2>Halaman GO</h2><a class="btn btn-ghost btn-sm" href="index.html" target="_blank" rel="noopener">${ico('ext', 15)} Lihat</a></div>
        <div class="field"><span class="label">Link untuk dibagikan</span><div class="row" style="flex-wrap:nowrap"><input class="input" readonly value="${esc(link)}" aria-label="Link halaman GO"><button type="button" class="btn btn-ghost" id="cpLink">${ico('copy', 16)}</button></div></div>
        <div class="field" data-f="goName"><label class="req" for="s-n">Nama GO</label><input class="input" id="s-n" name="goName" value="${esc(s.goName)}"></div>
        <div class="field"><label for="s-t">Tagline</label><input class="input" id="s-t" name="tagline" value="${esc(s.tagline)}"></div>
        <div class="field"><label for="s-d">Deskripsi GO</label><textarea class="textarea" id="s-d" name="description">${esc(s.description)}</textarea></div>
        <div class="field"><span class="label">Logo</span>${uploadBox('logoWide', s.logoWide ? 'Ganti logo' : 'Upload logo', 'Logo memanjang, PNG transparan · tampil di header, hero & login', s.logoWide || '')}${s.logoWide ? '<label class="check small"><input type="checkbox" name="removeLogoWide" value="1"> Hapus logo</label>' : ''}</div>
        <div class="field"><span class="label">QRIS pembayaran</span>${uploadBox('qris', s.qris ? 'Ganti QRIS' : 'Upload QRIS', 'Tampil ke member saat bayar', s.qris || '')}${s.qris ? '<label class="check small"><input type="checkbox" name="removeQris" value="1"> Hapus QRIS</label>' : ''}</div>
        <div class="field"><span class="label">Banner / cover</span>${uploadBox('banner', s.banner ? 'Ganti banner' : 'Upload banner', 'Rasio 4:3 atau 16:9 · foto besar otomatis dikecilkan', s.banner || '')}${s.banner ? '<label class="check small"><input type="checkbox" name="removeBanner" value="1"> Hapus banner</label>' : ''}</div>
        <div class="grid-2"><div class="field" data-f="contact"><label class="req" for="s-c">WhatsApp admin</label><input class="input" id="s-c" name="contact" type="tel" value="${esc(s.contact)}"></div>
        <div class="field"><label for="s-i">Instagram</label><div class="prefix"><span>@</span><input class="input" id="s-i" name="instagram" value="${esc(s.instagram)}"></div></div></div>
        <div class="field"><label for="s-p">Info pembayaran</label><textarea class="textarea" id="s-p" name="paymentInfo" placeholder="BCA 1234567890 a.n. …">${esc(s.paymentInfo)}</textarea><span class="hint">Ditampilkan ke member setelah order & saat upload bukti bayar.</span></div>
        <div class="field"><label for="s-tm">Syarat & ketentuan</label><textarea class="textarea" id="s-tm" name="terms">${esc(s.terms)}</textarea><span class="hint">Satu poin per baris.</span></div>
        <div class="field"><label for="s-k">API key pelacakan resi (RajaOngkir) <span class="muted small">opsional</span></label>
          <input class="input mono" id="s-k" name="trackingKey" type="password" autocomplete="off" placeholder="${s.trackingKeySet ? `Tersimpan ${esc(s.trackingKeyHint)} — isi untuk mengganti` : 'Tempel API key di sini'}">
          ${s.trackingKeySet ? '<label class="check small"><input type="checkbox" name="removeTrackingKey" value="1"> Matikan pelacakan otomatis</label>' : ''}
          <span class="hint">Aktifkan supaya member & admin bisa melihat riwayat paket langsung dari kurir (JNE, J&T, SiCepat, AnterAja, POS, dll). Daftar akun gratis di rajaongkir.com lalu salin API key “Shipping Cost”. Key ini tidak pernah ditampilkan ke member.</span></div>
        <div class="field" data-f="orderPrefix" style="max-width:220px"><label for="s-x">Prefix Order ID</label><input class="input mono" id="s-x" name="orderPrefix" maxlength="6" value="${esc(s.orderPrefix)}"><span class="hint">Contoh: GO → GO-261219-AB12</span></div>
        <div class="section-label">Tampilan & mata uang</div>
        <div class="field"><span class="label">Warna utama website</span>
          <div class="swatches" id="swatches">${THEME_PRESETS.map(([n, col]) => `<button type="button" data-c="${col}" title="${n}" style="--c:${col}" class="${(s.theme?.color || '').toUpperCase() === col ? 'on' : ''}"><i></i>${n}</button>`).join('')}</div>
          <div class="row" style="margin-top:8px"><input type="color" id="s-col" name="themeColor" value="${esc((s.theme && s.theme.color) || '#6E2139')}" aria-label="Pilih warna sendiri"><span class="small muted">atau pilih warna sendiri · warna pastel pink/biru/kuning tetap jadi aksen</span></div></div>
        <div class="grid-2"><div class="field"><label for="s-font">Font judul</label><select class="select" id="s-font" name="themeFont">${THEME_FONTS.map((x) => `<option ${(s.theme?.font || 'Fredoka') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div class="field"><label for="s-cur">Mata uang</label><select class="select" id="s-cur" name="currency">${Object.entries(CUR_SYMBOLS).map(([k, v]) => `<option value="${k}" ${(s.currency || 'IDR') === k ? 'selected' : ''}>${k} (${v})</option>`).join('')}</select><span class="hint">Hanya mengubah simbol yang ditampilkan, tidak mengonversi nominal.</span></div></div>
        <p class="hint" style="margin-top:-6px">Warna & font langsung dicoba di layar ini. Tekan Simpan supaya berlaku juga di halaman GO.</p>
        <div id="seterr"></div><button class="btn btn-primary" type="submit">Simpan pengaturan</button>
      </form>
      <div class="stack">
      <form class="card card-pad" id="prf" novalidate>
        <div class="card-title"><h2>Profil admin</h2></div>
        <div class="field"><label for="pr-n">Nama tampilan</label><input class="input" id="pr-n" name="displayName" maxlength="60" value="${esc(s.adminProfile?.displayName || '')}"></div>
        <div class="grid-2"><div class="field"><label for="pr-c">Kontak</label><input class="input" id="pr-c" name="contact" maxlength="30" value="${esc(s.adminProfile?.contact || '')}"></div>
          <div class="field" data-f="email"><label for="pr-e">Email</label><input class="input" id="pr-e" name="email" type="email" maxlength="120" value="${esc(s.adminProfile?.email || '')}"></div></div>
        <div id="prmsg"></div><button class="btn btn-ghost" type="submit">Simpan profil</button>
      </form>
      <form class="card card-pad" id="pwf" novalidate autocomplete="off">
        <div class="card-title"><h2>Akun admin</h2></div>
        <div class="field"><label for="pw-u">Username</label><input class="input" id="pw-u" name="username" value="${esc(A.admin.username)}" autocomplete="username"></div>
        <div class="field" data-f="currentPassword"><label for="pw-c">Password lama</label><input class="input" id="pw-c" name="currentPassword" type="password" autocomplete="current-password"></div>
        <div class="field" data-f="newPassword"><label for="pw-n">Password baru</label><input class="input" id="pw-n" name="newPassword" type="password" autocomplete="new-password"><span class="hint">Minimal 8 karakter.</span></div>
        <div class="field" data-f="repeat"><label for="pw-r">Ulangi password baru</label><input class="input" id="pw-r" name="repeat" type="password" autocomplete="new-password"></div>
        <div id="pwmsg"></div><button class="btn btn-ghost" type="submit">Perbarui akun</button>
      </form>
      <section class="card card-pad">
        <div class="card-title"><h2>Backup data</h2></div>
        <p class="small muted" style="margin-top:0">Simpan semua data (produk, order, member, pembayaran, pengeluaran, supplier, voucher, testimoni, pengaturan) ke satu file. Simpan file-nya di Google Drive/HP. Foto tidak ikut di dalam file (tetap tersimpan di server).</p>
        <div class="row"><button type="button" class="btn btn-primary btn-sm" id="bkDown">${ico('download', 15)} Download backup</button>
          <label class="btn btn-ghost btn-sm" style="cursor:pointer">${ico('upload', 15)} Restore dari file<input type="file" id="bkUp" accept=".json,application/json" hidden></label></div>
        <p class="xs muted" style="margin:8px 0 0">Restore akan <b>mengganti</b> semua data sekarang dengan isi file backup. Akun admin & API key tidak ikut berubah.</p>
      </section>
      </div></div>`;
    const sw = document.getElementById('swatches'); const colIn = document.getElementById('s-col'); const fontIn = document.getElementById('s-font');
    const preview = () => U.applyTheme({ color: colIn.value, font: fontIn.value });
    sw.onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; colIn.value = b.dataset.c; sw.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); preview(); };
    colIn.addEventListener('input', () => { sw.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.c === colIn.value.toUpperCase())); preview(); });
    fontIn.addEventListener('change', preview);
    const prf = document.getElementById('prf');
    prf.onsubmit = async (e) => {
      e.preventDefault();
      try { A.settings = (await api('/api/admin/settings', { method: 'PUT', body: { profile: { displayName: prf.displayName.value.trim(), contact: prf.contact.value.trim(), email: prf.email.value.trim() } } })).settings; setErrors(prf, null); document.getElementById('prmsg').innerHTML = '<div class="alert alert-ok">Profil tersimpan ♡</div>'; shell(); }
      catch (x) { if (x.status === 401) return err(x); setErrors(prf, x.fields); document.getElementById('prmsg').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
    document.getElementById('bkDown').onclick = async () => {
      try {
        const b = await api('/api/admin/backup');
        const txt = JSON.stringify(b, null, 1); download(`backup-${(A.settings.goName || 'go').replace(/[^\w]+/g, '-').toLowerCase()}-${localToday()}.json`, new Blob([txt], { type: 'application/json' }), txt);
        toast('Backup diunduh ♡', 'ok');
      } catch (x) { err(x); }
    };
    document.getElementById('bkUp').onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      if (!(await dialog({ title: 'Restore data dari backup?', message: `Semua data sekarang akan DIGANTI dengan isi "${file.name}". Tindakan ini tidak bisa dibatalkan. Sebaiknya download backup data sekarang dulu.`, ok: 'Ganti dengan backup', danger: true }))) return;
      const fd = new FormData(); fd.append('backup', file, file.name);
      try { const r = await api('/api/admin/restore', { method: 'POST', form: fd }); toast(`Data dipulihkan: ${r.counts.orders || 0} order, ${r.counts.products || 0} produk`, 'ok'); A.products = []; pageSettings(c); }
      catch (x) { err(x); }
    };
    const f = document.getElementById('setf');
    let banner = null; const imgs = {};
    f.querySelectorAll('input[type=file]').forEach((inp) => bindUpload(inp, inp.closest('.upload').querySelector('.thumb'), { onFile: (x) => { if (inp.name === 'banner') banner = x; else imgs[inp.name] = x; } }));
    document.getElementById('cpLink').onclick = async () => toast((await copyText(link)) ? 'Link disalin' : 'Gagal menyalin', 'ok');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData();
      ['goName', 'tagline', 'description', 'contact', 'instagram', 'paymentInfo', 'terms', 'orderPrefix', 'currency', 'themeColor', 'themeFont'].forEach((k) => fd.append(k, f[k].value));
      if (f.removeBanner && f.removeBanner.checked) fd.append('removeBanner', '1');
      if (f.trackingKey.value.trim()) fd.append('trackingKey', f.trackingKey.value.trim());
      if (f.removeTrackingKey && f.removeTrackingKey.checked) fd.append('removeTrackingKey', '1');
      if (banner) fd.append('banner', banner, banner.name);
      Object.entries(imgs).forEach(([k, x]) => fd.append(k, x, x.name));
      ['removeLogoWide', 'removeQris'].forEach((k) => { if (f[k] && f[k].checked) fd.append(k, '1'); });
      try { A.settings = (await api('/api/admin/settings', { method: 'PUT', form: fd })).settings; applyLook(); toast('Pengaturan tersimpan', 'ok'); shell(); }
      catch (x) { if (x.status === 401) return err(x); setErrors(f, x.fields); document.getElementById('seterr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
    const pf = document.getElementById('pwf');
    pf.onsubmit = async (e) => {
      e.preventDefault();
      const msg = document.getElementById('pwmsg');
      if (pf.newPassword.value.length < 8) return setErrors(pf, { newPassword: 'Minimal 8 karakter' });
      if (pf.newPassword.value !== pf.repeat.value) return setErrors(pf, { repeat: 'Password tidak sama' });
      try {
        const r = await api('/api/admin/password', { method: 'POST', body: { username: pf.username.value.trim(), currentPassword: pf.currentPassword.value, newPassword: pf.newPassword.value } });
        A.admin.username = r.username; setErrors(pf, null);
        msg.innerHTML = '<div class="alert alert-ok">Akun diperbarui. Sesi di perangkat lain otomatis keluar.</div>';
        pf.currentPassword.value = pf.newPassword.value = pf.repeat.value = '';
      } catch (x) { if (x.status === 401) return err(x); setErrors(pf, x.fields); msg.innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
  }

  /* ============================================================ */
  /* Payment reminders                                             */
  /* ============================================================ */
  async function reminderSheet() {
    await loadProducts();
    const st = { productId: '', only: '' };
    const el = openSheet({ title: 'Pengingat tagihan', wide: true, onClose: refresh,
      body: `<p class="small muted" style="margin-top:0">Kirim pengingat ke member yang belum lunas lewat WhatsApp. Tombol <b>Kirim</b> membuka WhatsApp dengan pesan yang sudah terisi, lalu otomatis ditandai sudah diingatkan. Template pesan bisa diubah di <b>Promo & Konten → FAQ & pesan</b>.</p>
        <div class="toolbar"><select class="select" id="rmP" aria-label="Produk">${productOptions('')}</select>
          <div class="seg" id="rmS"><button data-v="" class="on">Semua</button><button data-v="notReminded">Belum diingatkan</button></div></div>
        <div id="rmList">${loader()}</div>` });
    const body = el.querySelector('.sheet-body');
    const link = new URL('index.html#cek', location.href).href;
    const fill = (t, o, go) => t.replace(/\{(\w+)\}/g, (m, k) => ({ nama: o.memberName, go, order: o.id, total: rp(o.total), dibayar: rp(o.paid), sisa: rp(o.remaining), link }[k] ?? m));
    let data = null;
    const draw = async () => {
      try { data = await api('/api/admin/reminders', { query: st }); } catch (e) { return err(e); }
      const list = body.querySelector('#rmList'); if (!list || !body.isConnected) return;
      list.innerHTML = data.orders.length ? `<p class="sumline"><span><b>${data.orders.length}</b> order belum lunas</span><span>Total sisa <b style="color:var(--bad)">${rp(data.totalRemaining)}</b></span></p>
        <div class="tbl-wrap"><table class="tbl stack"><tbody>${data.orders.map((o) => `<tr data-rid="${esc(o.id)}">
          ${td('Member', `<div class="cell-main">${esc(o.memberName)}</div><div class="cell-sub mono">${esc(o.id)}</div>`, 'first')}
          ${td('Sisa', `<b style="color:var(--bad)">${rp(o.remaining)}</b><div class="cell-sub">dari ${rp(o.total)}</div>`, 'num')}
          ${td('Terakhir', o.lastReminderAt ? `<span class="badge b-ok">${esc(timeAgo(o.lastReminderAt))}</span>` : '<span class="badge b-gray">Belum</span>')}
          ${td('', `<div class="row" style="justify-content:flex-end;gap:6px;flex-wrap:nowrap"><a class="btn btn-wa btn-sm" data-send="${esc(o.id)}" target="_blank" rel="noopener" href="${waLink(o.contact, fill(data.template, o, data.goName))}">${ico('wa', 15)} Kirim</a><button class="btn btn-plain btn-sm" data-copy="${esc(o.id)}">${ico('copy', 15)}</button></div>`, 'right')}
        </tr>`).join('')}</tbody></table></div>` : empty('Semua sudah lunas ✿', 'Tidak ada order yang perlu diingatkan.');
    };
    body.querySelector('#rmP').onchange = (e) => { st.productId = e.target.value; draw(); };
    body.querySelector('#rmS').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.only = b.dataset.v; body.querySelectorAll('#rmS button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    body.addEventListener('click', async (e) => {
      const s2 = e.target.closest('[data-send]'); const cp = e.target.closest('[data-copy]');
      if (s2) { try { await api(`/api/admin/orders/${encodeURIComponent(s2.dataset.send)}/reminded`, { method: 'POST' }); setTimeout(draw, 400); } catch (x) { err(x); } }
      if (cp) { const o = data.orders.find((x) => x.id === cp.dataset.copy); toast((await copyText(fill(data.template, o, data.goName))) ? 'Pesan disalin' : 'Gagal menyalin', 'ok'); }
    });
    draw();
  }

  /* ============================================================ */
  /* Promo & content: vouchers, testimonials, announcement, FAQ    */
  /* ============================================================ */
  const VSTATE = { aktif: 'b-ok', terjadwal: 'b-info', berakhir: 'b-gray', habis: 'b-warn', nonaktif: 'b-gray' };
  async function pageKonten(c) {
    const st = A.st.konten || (A.st.konten = { tab: 'voucher', tstatus: 'pending' });
    c.innerHTML = `<div class="fade-in card card-pad"><div class="tabs" id="ktabs">${[['voucher', 'Voucher'], ['testimoni', 'Testimoni'], ['pengumuman', 'Pengumuman'], ['faq', 'FAQ, pesan & Shopee']].map(([k, l]) => `<button data-t="${k}" class="${st.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="kbody">${loader()}</div></div>`;
    const box = c.querySelector('#kbody');
    const show = async () => {
      box.innerHTML = loader();
      try { await ({ voucher: tabVoucher, testimoni: tabTesti, pengumuman: tabAnnounce, faq: tabFaq })[st.tab](box, st); } catch (e) { err(e); }
    };
    c.querySelector('#ktabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; st.tab = b.dataset.t; c.querySelectorAll('#ktabs button').forEach((x) => x.classList.toggle('on', x === b)); show(); };
    A.reloadKonten = show;
    show();
  }
  async function tabVoucher(box) {
    const { vouchers } = await api('/api/admin/vouchers');
    box.innerHTML = `<div class="row" style="margin-bottom:12px"><span class="small muted">Member memasukkan kode voucher di form order. Potongan otomatis masuk ke total & rekap.</span><span class="spacer"></span><button class="btn btn-primary btn-sm" id="vnew">${ico('plus', 15)} Voucher</button></div>
      ${vouchers.length ? `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Kode</th><th>Potongan</th><th>Syarat</th><th>Dipakai</th><th>Status</th><th></th></tr></thead><tbody>${vouchers.map((v) => `<tr>
        ${td('Kode', `<span class="mono cell-main">${esc(v.code)}</span>${v.note ? `<div class="cell-sub">${esc(v.note)}</div>` : ''}`, 'first')}
        ${td('Potongan', `${v.type === 'percent' ? `${v.value}%${v.maxDiscount ? `<div class="cell-sub">maks ${rp(v.maxDiscount)}</div>` : ''}` : rp(v.value)}`)}
        ${td('Syarat', `<div class="small">${v.minOrder ? `Min. ${rp(v.minOrder)}` : 'Tanpa minimal'}${v.oncePerMember ? ' · 1x per member' : ''}</div><div class="cell-sub">${v.startDate || v.endDate ? `${v.startDate ? fmtDate(v.startDate) : '…'} – ${v.endDate ? fmtDate(v.endDate) : '…'}` : 'Tanpa batas waktu'}</div>`)}
        ${td('Dipakai', `${v.used}${v.quota != null ? ` / ${v.quota}` : ''}${v.totalDiscount ? `<div class="cell-sub">hemat ${rp(v.totalDiscount)}</div>` : ''}`)}
        ${td('Status', `<span class="badge ${VSTATE[v.state]}">${esc(v.state)}</span>`)}
        ${td('', `<div class="row" style="justify-content:flex-end;gap:4px;flex-wrap:nowrap"><button class="btn btn-plain btn-sm" data-vtoggle="${esc(v.id)}">${v.active ? 'Nonaktifkan' : 'Aktifkan'}</button><button class="btn btn-plain btn-sm" data-vedit="${esc(v.id)}" aria-label="Edit">${ico('edit', 15)}</button><button class="btn btn-plain btn-sm" data-vdel="${esc(v.id)}" aria-label="Hapus">${ico('trash', 15)}</button></div>`, 'right')}
      </tr>`).join('')}</tbody></table></div>` : empty('Belum ada voucher', 'Buat kode promo, misalnya HEMAT10 untuk diskon 10%.')}`;
    box.querySelector('#vnew').onclick = () => voucherEditor(null);
    box.onclick = async (e) => {
      const t = e.target.closest('[data-vtoggle]'); const ed = e.target.closest('[data-vedit]'); const dl = e.target.closest('[data-vdel]');
      const v = vouchers.find((x) => x.id === (t || ed || dl || {}).dataset?.[t ? 'vtoggle' : ed ? 'vedit' : 'vdel']);
      if (!v) return;
      try {
        if (t) { await api(`/api/admin/vouchers/${v.id}`, { method: 'PUT', body: { ...v, active: !v.active } }); toast(v.active ? 'Voucher dinonaktifkan' : 'Voucher diaktifkan', 'ok'); A.reloadKonten(); }
        if (ed) voucherEditor(v);
        if (dl) { if (!(await dialog({ title: `Hapus voucher ${v.code}?`, message: 'Voucher akan dihapus permanen.', ok: 'Hapus', danger: true }))) return; await api(`/api/admin/vouchers/${v.id}`, { method: 'DELETE' }); toast('Voucher dihapus'); A.reloadKonten(); }
      } catch (x) { err(x); }
    };
  }
  function voucherEditor(v) {
    const isEdit = !!v;
    const el = openSheet({ title: isEdit ? `Edit ${v.code}` : 'Voucher baru', onClose: () => A.reloadKonten && A.reloadKonten(),
      body: `<form id="vf" novalidate>
        <div class="field" data-f="code"><label class="req" for="v-c">Kode voucher</label><input class="input mono" id="v-c" name="code" value="${esc(isEdit ? v.code : '')}" placeholder="HEMAT10" autocapitalize="characters" maxlength="20"></div>
        <div class="field"><span class="label">Jenis potongan</span><div class="seg" id="vtype"><button type="button" data-t="percent" class="${!isEdit || v.type === 'percent' ? 'on' : ''}">Persen (%)</button><button type="button" data-t="amount" class="${isEdit && v.type === 'amount' ? 'on' : ''}">Nominal (Rp)</button></div></div>
        <div class="grid-2"><div class="field" data-f="value"><label class="req" for="v-v">Nilai potongan</label><input class="input" id="v-v" name="value" inputmode="numeric" value="${isEdit ? v.value.toLocaleString('id-ID') : ''}" placeholder="10"></div>
          <div class="field" id="vmaxF"><label for="v-m">Maksimal potongan (Rp)</label><input class="input" id="v-m" name="maxDiscount" inputmode="numeric" value="${isEdit && v.maxDiscount ? v.maxDiscount.toLocaleString('id-ID') : ''}" placeholder="Tanpa batas"></div></div>
        <div class="grid-2"><div class="field"><label for="v-min">Minimal belanja (Rp)</label><input class="input" id="v-min" name="minOrder" inputmode="numeric" value="${isEdit && v.minOrder ? v.minOrder.toLocaleString('id-ID') : ''}" placeholder="0"></div>
          <div class="field"><label for="v-q">Kuota pemakaian</label><input class="input" id="v-q" name="quota" type="number" min="1" value="${isEdit && v.quota != null ? v.quota : ''}" placeholder="Tanpa batas"></div></div>
        <div class="grid-2"><div class="field"><label for="v-s">Mulai berlaku</label><input class="input" id="v-s" name="startDate" type="date" value="${esc(isEdit ? v.startDate || '' : '')}"></div>
          <div class="field"><label for="v-e">Berakhir</label><input class="input" id="v-e" name="endDate" type="date" value="${esc(isEdit ? v.endDate || '' : '')}"></div></div>
        <label class="check" style="margin-bottom:10px"><input type="checkbox" name="oncePerMember" ${isEdit && v.oncePerMember ? 'checked' : ''}> Hanya bisa dipakai 1x per member</label>
        <label class="check" style="margin-bottom:16px"><input type="checkbox" name="active" ${!isEdit || v.active ? 'checked' : ''}> Aktif</label>
        <div class="field"><label for="v-n">Catatan (opsional)</label><input class="input" id="v-n" name="note" value="${esc(isEdit ? v.note : '')}" placeholder="Contoh: promo ulang tahun GO"></div>
        <div id="verr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="vsave">Simpan</button>' });
    const f = el.querySelector('#vf'); let type = isEdit ? v.type : 'percent';
    ['value', 'maxDiscount', 'minOrder'].forEach((k) => fmtInput(f[k]));
    const syncType = () => { el.querySelector('#vmaxF').hidden = type !== 'percent'; };
    el.querySelector('#vtype').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; type = b.dataset.t; el.querySelectorAll('#vtype button').forEach((x) => x.classList.toggle('on', x === b)); syncType(); };
    syncType();
    el.querySelector('#vsave').onclick = async () => {
      const body = { code: f.code.value, type, value: money(f.value.value), maxDiscount: type === 'percent' ? money(f.maxDiscount.value) : '', minOrder: money(f.minOrder.value), quota: f.quota.value, startDate: f.startDate.value, endDate: f.endDate.value, oncePerMember: f.oncePerMember.checked, active: f.active.checked, note: f.note.value };
      try { await api(isEdit ? `/api/admin/vouchers/${v.id}` : '/api/admin/vouchers', { method: isEdit ? 'PUT' : 'POST', body }); toast('Voucher tersimpan', 'ok'); closeSheet(); }
      catch (x) { if (x.status === 401) return err(x); setErrors(f, x.fields); el.querySelector('#verr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
  }
  async function tabTesti(box, st) {
    const { testimonials } = await api('/api/admin/testimonials');
    const counts = { pending: 0, approved: 0, hidden: 0 }; testimonials.forEach((t) => { counts[t.status]++; });
    const rows = testimonials.filter((t) => !st.tstatus || t.status === st.tstatus);
    box.innerHTML = `<div class="toolbar"><div class="seg" id="tseg">${[['pending', 'Menunggu'], ['approved', 'Tampil'], ['hidden', 'Disembunyikan'], ['', 'Semua']].map(([v, l]) => `<button data-v="${v}" class="${st.tstatus === v ? 'on' : ''}">${l}${v && counts[v] ? `<span class="count">${counts[v]}</span>` : ''}</button>`).join('')}</div></div>
      <p class="small muted">Testimoni hanya bisa dikirim member yang pesanannya sudah <b>Arrived/Completed</b>, lewat menu Cek Pesanan. Yang kamu setujui akan tampil di halaman GO.</p>
      ${rows.length ? `<div class="testi-admin">${rows.map((t) => `<div class="box testi-row">
        ${t.photo ? `<a href="#" data-zoom="${esc(t.photo)}"><img class="mini-thumb" src="${esc(t.photo)}" alt="Foto"></a>` : ''}
        <div style="flex:1;min-width:0"><div class="stars">${'★'.repeat(t.rating)}<span>${'★'.repeat(5 - t.rating)}</span></div><p style="margin:4px 0 6px">${esc(t.text)}</p>
          <div class="cell-sub">${esc(t.memberName)} · @${esc(t.username)} · <a href="#" data-order-open="${esc(t.orderId)}" class="mono">${esc(t.orderId)}</a> · ${esc(timeAgo(t.createdAt))}</div></div>
        <div class="row" style="gap:6px;justify-content:flex-end">${t.status !== 'approved' ? `<button class="btn btn-ok btn-sm" data-ts="approved" data-id="${esc(t.id)}">Tampilkan</button>` : ''}${t.status !== 'hidden' ? `<button class="btn btn-ghost btn-sm" data-ts="hidden" data-id="${esc(t.id)}">Sembunyikan</button>` : ''}<button class="btn btn-plain btn-sm" data-tdel="${esc(t.id)}" aria-label="Hapus">${ico('trash', 15)}</button></div>
      </div>`).join('')}</div>` : empty(st.tstatus === 'pending' ? 'Tidak ada testimoni baru' : 'Belum ada testimoni', 'Testimoni dari member akan muncul di sini untuk kamu setujui.')}`;
    box.querySelector('#tseg').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.tstatus = b.dataset.v; A.reloadKonten(); };
    box.onclick = async (e) => {
      const s2 = e.target.closest('[data-ts]'); const d = e.target.closest('[data-tdel]'); const oo = e.target.closest('[data-order-open]');
      try {
        if (s2) { await api(`/api/admin/testimonials/${s2.dataset.id}`, { method: 'PATCH', body: { status: s2.dataset.ts } }); toast(s2.dataset.ts === 'approved' ? 'Testimoni ditampilkan ♡' : 'Testimoni disembunyikan', 'ok'); A.reloadKonten(); }
        if (d) { if (!(await dialog({ title: 'Hapus testimoni?', message: 'Testimoni dan fotonya akan dihapus permanen.', ok: 'Hapus', danger: true }))) return; await api(`/api/admin/testimonials/${d.dataset.tdel}`, { method: 'DELETE' }); toast('Testimoni dihapus'); A.reloadKonten(); }
        if (oo) { e.preventDefault(); orderSheet(oo.dataset.orderOpen); }
      } catch (x) { err(x); }
    };
  }
  async function tabAnnounce(box) {
    const { settings: s } = await api('/api/admin/settings');
    const a = s.announcement || {};
    box.innerHTML = `<div class="settings-2"><form id="af" novalidate>
      <label class="check" style="margin-bottom:16px"><input type="checkbox" name="enabled" ${a.enabled ? 'checked' : ''}> Tampilkan pengumuman di halaman GO</label>
      <div class="field"><label for="a-t">Judul</label><input class="input" id="a-t" name="title" maxlength="120" value="${esc(a.title)}" placeholder="PO batch 2 dibuka!"></div>
      <div class="field"><label for="a-x">Isi pengumuman</label><textarea class="textarea" id="a-x" name="text" maxlength="600">${esc(a.text)}</textarea></div>
      <div class="grid-2"><div class="field"><label for="a-cd">Hitung mundur sampai</label><input class="input" id="a-cd" name="countdownTo" type="datetime-local" value="${esc(a.countdownTo || '')}"><span class="hint">Kosongkan = otomatis ke deadline produk terdekat.</span></div>
        <div class="field"><label for="a-cl">Label hitung mundur</label><input class="input" id="a-cl" name="countdownLabel" maxlength="60" value="${esc(a.countdownLabel || '')}" placeholder="PO ditutup dalam"></div></div>
      <button class="btn btn-primary" type="submit">Simpan pengumuman</button></form></div>`;
    box.querySelector('#af').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      try { await api('/api/admin/settings', { method: 'PUT', body: { announcement: { enabled: f.enabled.checked, title: f.title.value, text: f.text.value, countdownTo: f.countdownTo.value, countdownLabel: f.countdownLabel.value } } }); toast('Pengumuman tersimpan ♡', 'ok'); }
      catch (x) { err(x); }
    };
  }
  async function tabFaq(box) {
    const { settings: s } = await api('/api/admin/settings');
    const faq = (s.faq || []).map((x) => ({ ...x }));
    box.innerHTML = `<div class="section-label" style="margin-top:0">FAQ di halaman GO</div><div id="fqRows"></div>
      <button type="button" class="btn btn-soft btn-sm" id="fqAdd">${ico('plus', 15)} Tambah pertanyaan</button>
      <div class="section-label">Template pesan pengingat tagihan</div>
      <textarea class="textarea" id="fqTpl" style="min-height:180px">${esc(s.reminderTemplate || '')}</textarea>
      <p class="hint">Kata kunci otomatis: <code>{nama}</code> <code>{go}</code> <code>{order}</code> <code>{total}</code> <code>{dibayar}</code> <code>{sisa}</code> <code>{link}</code></p>
      <div class="section-label">Checkout Shopee</div>
      <p class="small muted" style="margin-top:0">Link checkout dikirim per order dari detail order (atau langsung setelah kamu mengonfirmasi pembayaran), lalu tampil di Cek Pesanan member.</p>
      <div class="field"><label for="fqNote">Keterangan checkout default</label><textarea class="textarea" id="fqNote" style="min-height:70px" maxlength="500">${esc(s.shopeeNoteDefault || '')}</textarea>
        <span class="hint">Mengisi otomatis kolom keterangan saat kamu mengirim link (tetap bisa diubah per order). Kata otomatis: <code>{variasi}</code> (variasi pesanan member) <code>{nama}</code> <code>{order}</code></span></div>
      <div class="field"><label for="fqShopTpl">Pesan WA "Kirim link CO"</label><textarea class="textarea" id="fqShopTpl" style="min-height:150px" maxlength="1500">${esc(s.shopeeTemplate || '')}</textarea>
        <span class="hint">Kata otomatis: <code>{nama}</code> <code>{go}</code> <code>{order}</code> <code>{linkshopee}</code> <code>{keterangan}</code> <code>{link}</code> (link Cek Pesanan)</span></div>
      <button class="btn btn-primary" id="fqSave">Simpan FAQ & template</button>`;

    const rowsEl = box.querySelector('#fqRows');
    const draw = () => {
      rowsEl.innerHTML = faq.length ? faq.map((f, i) => `<div class="box faq-row" data-i="${i}">
        <div class="field"><label>Pertanyaan ${i + 1}</label><input class="input" data-k="q" value="${esc(f.q)}" maxlength="200"></div>
        <div class="field" style="margin:0"><label>Jawaban</label><textarea class="textarea" data-k="a" style="min-height:70px" maxlength="1500">${esc(f.a)}</textarea></div>
        <div class="row" style="justify-content:flex-end;gap:4px;margin-top:8px"><button class="btn btn-plain btn-sm" data-mv="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn btn-plain btn-sm" data-mv="1" ${i === faq.length - 1 ? 'disabled' : ''}>↓</button><button class="btn btn-plain btn-sm" data-rm aria-label="Hapus">${ico('trash', 15)}</button></div></div>`).join('') : '<p class="muted small">Belum ada FAQ.</p>';
    };
    rowsEl.addEventListener('input', (e) => { const r = e.target.closest('[data-i]'); if (r) faq[r.dataset.i][e.target.dataset.k] = e.target.value; });
    rowsEl.addEventListener('click', (e) => {
      const r = e.target.closest('[data-i]'); if (!r) return; const i = Number(r.dataset.i);
      const mv = e.target.closest('[data-mv]'); if (mv) { const j = i + Number(mv.dataset.mv); [faq[i], faq[j]] = [faq[j], faq[i]]; draw(); }
      if (e.target.closest('[data-rm]')) { faq.splice(i, 1); draw(); }
    });
    box.querySelector('#fqAdd').onclick = () => { faq.push({ q: '', a: '' }); draw(); rowsEl.lastElementChild.querySelector('input').focus(); };
    box.querySelector('#fqSave').onclick = async () => {
      try {
        A.settings = (await api('/api/admin/settings', { method: 'PUT', body: { faq: faq.filter((f) => f.q.trim() && f.a.trim()), reminderTemplate: box.querySelector('#fqTpl').value,
          shopeeNoteDefault: box.querySelector('#fqNote').value, shopeeTemplate: box.querySelector('#fqShopTpl').value } })).settings;
        toast('FAQ & template tersimpan ♡', 'ok');
      }
      catch (x) { err(x); }
    };
    draw();
  }

  /* ============================================================ */
  /* Waiting list                                                  */
  /* ============================================================ */
  const WAIT_LABEL = { waiting: ['Menunggu', 'b-warn'], contacted: ['Sudah dihubungi', 'b-info'], converted: ['Jadi order', 'b-ok'], cancelled: ['Batal', 'b-gray'] };
  async function pageWaitlist(c) {
    await loadProducts();
    const st = A.st.wait || (A.st.wait = { productId: '', status: 'waiting' });
    c.innerHTML = `<div class="fade-in"><div class="toolbar">
      <select class="select" id="wlp" aria-label="Produk">${productOptions(st.productId)}</select>
      <div class="seg" id="wls">${[['waiting', 'Menunggu'], ['contacted', 'Dihubungi'], ['converted', 'Jadi order'], ['cancelled', 'Batal'], ['', 'Semua']].map(([v, l]) => `<button data-v="${v}" class="${st.status === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <p class="small muted" style="margin-top:0">Saat produk sold out atau ditutup, member bisa masuk waiting list dari halaman GO. Kalau ada slot (misalnya kuota ditambah atau ada yang batal), tap <b>Jadikan order</b> lalu kabari member lewat WA.</p>
      <div id="wlbox">${loader()}</div></div>`;
    const draw = async () => {
      let d; try { d = await api('/api/admin/waitlist', { query: st }); } catch (e) { return err(e); }
      const box = document.getElementById('wlbox'); if (!box) return;
      box.innerHTML = d.waitlist.length ? `<div class="card"><div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>#</th><th>Member</th><th>Produk</th><th>Status</th><th></th></tr></thead><tbody>${d.waitlist.map((w, i) => `<tr>
        ${td('#', `<b>${i + 1}</b><div class="cell-sub">${fmtDateTime(w.createdAt)}</div>`, 'first')}
        ${td('Member', `<div class="cell-main">${esc(w.name)}</div><div class="cell-sub">@${esc(w.username)} · ${esc(w.contact)}</div>${w.note ? `<div class="cell-sub">“${esc(w.note)}”</div>` : ''}`)}
        ${td('Produk', `${esc(w.productName)}${w.variant ? ` <span class="muted">(${esc(w.variant)})</span>` : ''} ×${w.qty}`)}
        ${td('Status', `<span class="badge ${WAIT_LABEL[w.status][1]}">${WAIT_LABEL[w.status][0]}</span>${w.orderId ? `<div class="cell-sub"><a href="#" data-order="${esc(w.orderId)}" class="mono">${esc(w.orderId)}</a></div>` : ''}`)}
        ${td('', `<div class="row" style="justify-content:flex-end;gap:4px">${w.status !== 'converted' ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" data-wcontact="${esc(w.id)}" href="${waLink(w.contact, `Halo ${w.name}! ♡ Slot ${w.productName}${w.variant ? ` (${w.variant})` : ''} di ${A.settings.goName} sekarang tersedia untukmu. Mau lanjut order ${w.qty} pcs?`)}">${ico('wa', 15)}</a><button class="btn btn-ok btn-sm" data-wconv="${esc(w.id)}">Jadikan order</button>` : ''}${w.status === 'waiting' || w.status === 'contacted' ? `<button class="btn btn-plain btn-sm" data-wcancel="${esc(w.id)}">Batal</button>` : ''}<button class="btn btn-plain btn-sm" data-wdel="${esc(w.id)}" aria-label="Hapus">${ico('trash', 15)}</button></div>`, 'right')}
      </tr>`).join('')}</tbody></table></div></div>` : `<div class="card">${empty('Waiting list kosong', 'Belum ada member yang menunggu slot.')}</div>`;
    };
    document.getElementById('wlp').onchange = (e) => { st.productId = e.target.value; draw(); };
    document.getElementById('wls').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.status = b.dataset.v; c.querySelectorAll('#wls button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    c.addEventListener('click', async (e) => {
      const cv = e.target.closest('[data-wconv]'); const cn = e.target.closest('[data-wcancel]'); const dl = e.target.closest('[data-wdel]'); const ct = e.target.closest('[data-wcontact]');
      try {
        if (ct) { api(`/api/admin/waitlist/${ct.dataset.wcontact}`, { method: 'PATCH', body: { status: 'contacted' } }).then(() => setTimeout(draw, 300)).catch(() => {}); }
        if (cv) { if (!(await dialog({ title: 'Jadikan order?', message: 'Order baru dibuat untuk member ini dengan status Pending. Kuota produk harus masih tersedia.', ok: 'Buat order' }))) return; const r = await api(`/api/admin/waitlist/${cv.dataset.wconv}/convert`, { method: 'POST' }); toast(`Order ${r.order.id} dibuat ♡`, 'ok'); draw(); }
        if (cn) { await api(`/api/admin/waitlist/${cn.dataset.wcancel}`, { method: 'PATCH', body: { status: 'cancelled' } }); draw(); }
        if (dl) { if (!(await dialog({ title: 'Hapus dari waiting list?', message: 'Data ini akan dihapus permanen.', ok: 'Hapus', danger: true }))) return; await api(`/api/admin/waitlist/${dl.dataset.wdel}`, { method: 'DELETE' }); toast('Dihapus'); draw(); }
      } catch (x) { err(x); }
    });
    bindOrderRows(c);
    draw();
  }

  /* ============================================================ */
  /* Suppliers                                                     */
  /* ============================================================ */
  async function pageSuppliers(c) {
    await loadProducts();
    const st = A.st.sup || (A.st.sup = { tab: 'beli', supplierId: '', payStatus: '' });
    c.innerHTML = `<div class="fade-in"><div class="card card-pad"><div class="row"><div class="tabs" id="sptabs"><button data-t="beli" class="${st.tab === 'beli' ? 'on' : ''}">Pembelian</button><button data-t="list" class="${st.tab === 'list' ? 'on' : ''}">Daftar supplier</button></div><span class="spacer"></span>
      <button class="btn btn-ghost btn-sm" id="spnew">${ico('plus', 15)} Supplier</button><button class="btn btn-primary btn-sm" id="punew">${ico('plus', 15)} Catat pembelian</button></div><div id="spbox">${loader()}</div></div></div>`;
    let sups = [];
    const draw = async () => {
      const box = document.getElementById('spbox'); if (!box) return;
      try { sups = (await api('/api/admin/suppliers')).suppliers; } catch (e) { return err(e); }
      if (st.tab === 'list') {
        box.innerHTML = sups.length ? `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Supplier</th><th>Produk</th><th class="num">Pembelian</th><th class="num">Total</th><th class="num">Belum dibayar</th><th></th></tr></thead><tbody>${sups.map((x) => `<tr>
          ${td('Supplier', `<div class="cell-main">${esc(x.name)}</div><div class="cell-sub">${esc(x.contact || '—')}</div>${x.note ? `<div class="cell-sub">${esc(x.note)}</div>` : ''}`, 'first')}
          ${td('Produk', `<span class="small">${esc(x.products.join(', ') || '—')}</span>`)}
          ${td('Pembelian', `${x.purchases}×${x.qty ? ` · ${x.qty} pcs` : ''}`, 'num')}
          ${td('Total', rp(x.total), 'num')}
          ${td('Belum dibayar', x.remaining ? `<b style="color:var(--bad)">${rp(x.remaining)}</b>` : '<span style="color:var(--ok)">Lunas</span>', 'num')}
          ${td('', `<div class="row" style="justify-content:flex-end;gap:4px;flex-wrap:nowrap"><button class="btn btn-plain btn-sm" data-sedit="${esc(x.id)}" aria-label="Edit">${ico('edit', 15)}</button><button class="btn btn-plain btn-sm" data-sdel="${esc(x.id)}" aria-label="Hapus">${ico('trash', 15)}</button></div>`, 'right')}
        </tr>`).join('')}</tbody></table></div>` : empty('Belum ada supplier', 'Tambahkan supplier tempat kamu membeli barang GO.');
        return;
      }
      let d; try { d = await api('/api/admin/purchases', { query: { supplierId: st.supplierId, payStatus: st.payStatus } }); } catch (e) { return err(e); }
      box.innerHTML = `<div class="toolbar" style="margin-top:12px"><select class="select" id="pusup" aria-label="Supplier"><option value="">Semua supplier</option>${sups.map((x) => `<option value="${esc(x.id)}" ${st.supplierId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <div class="seg" id="pustat">${[['', 'Semua'], ['Belum bayar', 'Belum bayar'], ['Sebagian', 'Sebagian'], ['Lunas', 'Lunas']].map(([v, l]) => `<button data-v="${v}" class="${st.payStatus === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <p class="sumline"><span>Total pembelian <b>${rp(d.total)}</b></span><span>Sudah dibayar <b>${rp(d.paid)}</b></span><span>Utang ke supplier <b style="color:var(--bad)">${rp(d.remaining)}</b></span></p>
        <p class="small muted">Pembelian yang dihubungkan ke produk otomatis dipakai sebagai <b>modal produk itu</b> di rekap (menggantikan modal per item), jadi tidak terhitung dua kali.</p>
        ${d.purchases.length ? `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Tanggal</th><th>Supplier</th><th>Barang</th><th class="num">Jumlah</th><th class="num">Total</th><th class="num">Dibayar</th><th>Status</th><th></th></tr></thead><tbody>${d.purchases.map((x) => `<tr>
          ${td('Tanggal', fmtDate(x.date), 'first')}
          ${td('Supplier', esc(x.supplierName))}
          ${td('Barang', `${esc(x.productName || x.description)}${x.productName && x.description ? `<div class="cell-sub">${esc(x.description)}</div>` : ''}${x.note ? `<div class="cell-sub">${esc(x.note)}</div>` : ''}`)}
          ${td('Jumlah', x.qty ? `${x.qty} × ${rp(x.unitCost)}` : '—', 'num')}
          ${td('Total', rp(x.total), 'num')}
          ${td('Dibayar', rp(x.paid), 'num')}
          ${td('Status', `<span class="badge ${x.payStatus === 'Lunas' ? 'b-ok' : x.payStatus === 'Sebagian' ? 'b-warn' : 'b-bad'}">${x.payStatus}</span>`)}
          ${td('', `<div class="row" style="justify-content:flex-end;gap:4px;flex-wrap:nowrap"><button class="btn btn-plain btn-sm" data-pued="${esc(x.id)}" aria-label="Edit">${ico('edit', 15)}</button><button class="btn btn-plain btn-sm" data-pudel="${esc(x.id)}" aria-label="Hapus">${ico('trash', 15)}</button></div>`, 'right')}
        </tr>`).join('')}</tbody></table></div>` : empty('Belum ada pembelian', 'Catat pembelian barang ke supplier untuk melacak modal & utang.')}`;
      box.querySelector('#pusup').onchange = (e) => { st.supplierId = e.target.value; draw(); };
      box.querySelector('#pustat').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.payStatus = b.dataset.v; draw(); };
      box._purchases = d.purchases;
    };
    c.querySelector('#sptabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; st.tab = b.dataset.t; c.querySelectorAll('#sptabs button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    c.querySelector('#spnew').onclick = () => supplierEditor(null, draw);
    c.querySelector('#punew').onclick = () => { if (!sups.length) { toast('Tambahkan supplier dulu ya', 'bad'); return supplierEditor(null, draw); } purchaseEditor(null, sups, draw); };
    c.addEventListener('click', async (e) => {
      const se = e.target.closest('[data-sedit]'); const sd = e.target.closest('[data-sdel]'); const pe = e.target.closest('[data-pued]'); const pd = e.target.closest('[data-pudel]');
      try {
        if (se) supplierEditor(sups.find((x) => x.id === se.dataset.sedit), draw);
        if (sd) { const x = sups.find((y) => y.id === sd.dataset.sdel); if (!(await dialog({ title: `Hapus ${x.name}?`, message: 'Supplier akan dihapus permanen.', ok: 'Hapus', danger: true }))) return; await api(`/api/admin/suppliers/${x.id}`, { method: 'DELETE' }); toast('Supplier dihapus'); draw(); }
        if (pe) purchaseEditor(document.getElementById('spbox')._purchases.find((x) => x.id === pe.dataset.pued), sups, draw);
        if (pd) { if (!(await dialog({ title: 'Hapus pembelian?', message: 'Catatan pembelian ini akan dihapus permanen dan rekap modal ikut berubah.', ok: 'Hapus', danger: true }))) return; await api(`/api/admin/purchases/${pd.dataset.pudel}`, { method: 'DELETE' }); toast('Pembelian dihapus'); draw(); }
      } catch (x) { err(x); }
    });
    draw();
  }
  function supplierEditor(x, after) {
    const isEdit = !!x;
    const el = openSheet({ title: isEdit ? 'Edit supplier' : 'Supplier baru', onClose: after,
      body: `<form id="spf" novalidate><div class="field" data-f="name"><label class="req" for="sp-n">Nama supplier</label><input class="input" id="sp-n" name="name" maxlength="80" value="${esc(isEdit ? x.name : '')}"></div>
        <div class="field"><label for="sp-c">Kontak</label><input class="input" id="sp-c" name="contact" maxlength="120" value="${esc(isEdit ? x.contact : '')}" placeholder="WA / Instagram / email"></div>
        <div class="field"><label for="sp-no">Catatan</label><textarea class="textarea" id="sp-no" name="note" maxlength="1000">${esc(isEdit ? x.note : '')}</textarea></div><div id="sperr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="spsave">Simpan</button>' });
    const f = el.querySelector('#spf');
    el.querySelector('#spsave').onclick = async () => {
      try { await api(isEdit ? `/api/admin/suppliers/${x.id}` : '/api/admin/suppliers', { method: isEdit ? 'PUT' : 'POST', body: { name: f.name.value, contact: f.contact.value, note: f.note.value } }); toast('Supplier tersimpan', 'ok'); closeSheet(); }
      catch (y) { if (y.status === 401) return err(y); setErrors(f, y.fields); el.querySelector('#sperr').innerHTML = `<div class="alert alert-bad">${esc(y.message)}</div>`; }
    };
  }
  function purchaseEditor(x, sups, after) {
    const isEdit = !!x;
    const el = openSheet({ title: isEdit ? 'Edit pembelian' : 'Catat pembelian ke supplier', onClose: after,
      body: `<form id="puf" novalidate>
        <div class="grid-2"><div class="field" data-f="supplierId"><label class="req" for="pu-s">Supplier</label><select class="select" id="pu-s" name="supplierId">${sups.map((y) => `<option value="${esc(y.id)}" ${isEdit && x.supplierId === y.id ? 'selected' : ''}>${esc(y.name)}</option>`).join('')}</select></div>
          <div class="field" data-f="date"><label for="pu-d">Tanggal</label><input class="input" id="pu-d" name="date" type="date" value="${esc(isEdit ? x.date : U.localToday())}"></div></div>
        <div class="field"><label for="pu-p">Produk GO</label><select class="select" id="pu-p" name="productId"><option value="">— Bukan produk GO (isi keterangan) —</option>${A.products.map((p) => `<option value="${esc(p.id)}" ${isEdit && x.productId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <div class="field" data-f="description"><label for="pu-ds">Keterangan barang</label><input class="input" id="pu-ds" name="description" maxlength="200" value="${esc(isEdit ? x.description : '')}" placeholder="Contoh: Album ver A + B"></div>
        <div class="grid-2"><div class="field" data-f="qty"><label for="pu-q">Jumlah</label><input class="input" id="pu-q" name="qty" type="number" min="0" value="${isEdit && x.qty ? x.qty : ''}"></div>
          <div class="field"><label for="pu-u">Harga modal per item</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="pu-u" name="unitCost" inputmode="numeric" value="${isEdit && x.unitCost ? x.unitCost.toLocaleString('id-ID') : ''}"></div></div></div>
        <div class="grid-2"><div class="field" data-f="total"><label for="pu-t">Total pembelian</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="pu-t" name="total" inputmode="numeric" value="${isEdit ? x.total.toLocaleString('id-ID') : ''}" placeholder="Otomatis jumlah × harga"></div><span class="hint">Isi manual jika ada ongkir/biaya dari supplier.</span></div>
          <div class="field" data-f="paid"><label for="pu-pd">Sudah dibayar ke supplier</label><div class="prefix"><span>${esc(U.curSymbol())}</span><input class="input" id="pu-pd" name="paid" inputmode="numeric" value="${isEdit && x.paid ? x.paid.toLocaleString('id-ID') : ''}" placeholder="0"></div></div></div>
        <div class="field"><label for="pu-n">Catatan</label><input class="input" id="pu-n" name="note" maxlength="500" value="${esc(isEdit ? x.note : '')}"></div>
        <div id="puerr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="pusave">Simpan</button>' });
    const f = el.querySelector('#puf');
    ['unitCost', 'total', 'paid'].forEach((k) => fmtInput(f[k]));
    const auto = () => { if (!f.total.dataset.touched && f.qty.value && f.unitCost.value) f.total.value = (Number(f.qty.value) * money(f.unitCost.value)).toLocaleString('id-ID'); };
    f.total.addEventListener('input', () => { f.total.dataset.touched = '1'; });
    f.qty.addEventListener('input', auto); f.unitCost.addEventListener('input', auto);
    el.querySelector('#pusave').onclick = async () => {
      const body = { supplierId: f.supplierId.value, date: f.date.value, productId: f.productId.value, description: f.description.value, qty: f.qty.value, unitCost: money(f.unitCost.value), total: f.total.value ? money(f.total.value) : '', paid: money(f.paid.value), note: f.note.value };
      try { await api(isEdit ? `/api/admin/purchases/${x.id}` : '/api/admin/purchases', { method: isEdit ? 'PUT' : 'POST', body }); toast('Pembelian tersimpan', 'ok'); closeSheet(); }
      catch (y) { if (y.status === 401) return err(y); setErrors(f, y.fields); el.querySelector('#puerr').innerHTML = `<div class="alert alert-bad">${esc(y.message)}</div>`; }
    };
  }

  const PAGES = { dashboard: pageDashboard, orders: pageOrders, payments: pagePayments, members: pageMembers, products: pageProducts, shipping: pageShipping, finance: pageFinance, konten: pageKonten, settings: pageSettings, waitlist: pageWaitlist, suppliers: pageSuppliers };
  boot();
})();
