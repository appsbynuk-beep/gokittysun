/*
 * GO Manager — core business logic.
 * Pure JavaScript, no dependencies. Used by the Node server (with SQLite storage)
 * and can run in a browser (with browser storage) because it only talks to a `store`.
 *
 * store interface:
 *   list(collection) -> array        get(collection, id) -> object | null
 *   put(collection, obj)             remove(collection, id)
 *   batch(fn)  -> runs fn atomically (all writes or none)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GOCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ORDER_STATUSES = ['Pending', 'Confirmed', 'Paid', 'Ordered', 'Shipped', 'Arrived', 'Completed', 'Cancelled'];
  const SHIP_STATUSES = ['Belum dikirim', 'Dikemas', 'Dikirim', 'Dalam perjalanan', 'Diterima'];
  const PAY_TYPES = ['DP', 'Pelunasan', 'Lunas', 'Lainnya', 'Refund'];
  const PAY_STATUSES = ['confirmed', 'pending', 'rejected'];
  const EXPENSE_CATS = ['Modal produk', 'Ongkir internasional', 'Ongkir domestik', 'Biaya tambahan', 'Biaya admin', 'Lainnya'];
  const PRODUCT_STATUSES = ['open', 'closed', 'soldout'];
  // Courier codes follow the RajaOngkir (Komerce) tracking API.
  const COURIERS = [
    { code: 'jne', name: 'JNE' }, { code: 'jnt', name: 'J&T Express' }, { code: 'sicepat', name: 'SiCepat' },
    { code: 'anteraja', name: 'AnterAja' }, { code: 'pos', name: 'POS Indonesia' }, { code: 'ninja', name: 'Ninja Xpress' },
    { code: 'lion', name: 'Lion Parcel' }, { code: 'tiki', name: 'TIKI' }, { code: 'ide', name: 'ID Express' },
    { code: 'sap', name: 'SAP Express' }, { code: 'wahana', name: 'Wahana' }, { code: 'rex', name: 'REX' }, { code: 'sentral', name: 'Sentral Cargo' }
  ];
  function courierCode(name) {
    const n = String(name || '').trim().toLowerCase().replace(/[^a-z0-9&]/g, '');
    if (!n) return null;
    const hit = COURIERS.find((c) => c.code === n || c.name.toLowerCase().replace(/[^a-z0-9&]/g, '') === n);
    if (hit) return hit.code;
    if (n.startsWith('j&t') || n.startsWith('jnt')) return 'jnt';
    const pre = COURIERS.find((c) => n.startsWith(c.code));
    return pre ? pre.code : null;
  }
  const normResi = (v) => String(v || '').toUpperCase().replace(/\s+/g, '');

  class ApiError extends Error {
    constructor(status, message, fields) { super(message); this.status = status; this.fields = fields || null; }
  }

  const DEFAULT_SETTINGS = {
    goName: 'Kittysun GO',
    tagline: 'Group order yang rapi, mudah, dan transparan.',
    description: 'Pilih produk yang kamu mau, isi form order, lalu lakukan pembayaran. Status pesanan bisa kamu cek kapan saja dengan Order ID.',
    banner: null,
    contact: '0895391002339',
    instagram: 'kittysungo',
    paymentInfo: 'Scan QRIS di atas pakai m-banking atau e-wallet apa saja (GoPay, OVO, DANA, ShopeePay, dll).\nPastikan nominal sesuai tagihan, lalu upload bukti bayarnya ya.',
    logo: 'img/logo-wide.png',
    logoWide: 'img/logo-wide.png',
    qris: 'img/qris.jpg',
    terms: 'Pembayaran DP minimal 50% untuk mengamankan slot.\nPelunasan dilakukan saat barang tiba di Indonesia.\nOrder yang sudah dibayar tidak dapat dibatalkan.\nOngkir domestik ditanggung member.',
    orderPrefix: 'GO',
    announcement: { enabled: true, title: 'PO batch baru sudah dibuka! ♡', text: 'Yuk amankan slot kamu sebelum deadline. Pembayaran bisa DP dulu, sisanya dilunasi saat barang tiba.', countdownTo: '', countdownLabel: '' },
    faq: [
      { q: 'Apa itu Group Order (GO)?', a: 'Kami mengumpulkan pesanan dari banyak member, lalu memesan sekaligus ke seller supaya harga dan ongkir lebih hemat. Setelah barang tiba, kami kirim ke alamat kamu.' },
      { q: 'Bagaimana cara order?', a: 'Pilih produk, klik Order Now, isi form, lalu kirim. Kamu akan langsung mendapat Order ID.' },
      { q: 'Bisa bayar DP dulu?', a: 'Bisa. Upload bukti DP lewat menu Cek Pesanan, lalu lunasi sisanya sesuai info dari admin.' },
      { q: 'Bagaimana cara cek status pesanan & resi?', a: 'Buka menu Cek Pesanan dan masukkan Order ID + 4 digit terakhir nomor WhatsApp kamu. Nomor resi bisa dilacak di menu Cek Resi.' },
      { q: 'Kapan barang sampai?', a: 'Estimasi tiba tertulis di setiap produk. Kami akan update status pesananmu setiap ada perkembangan.' }
    ],
    currency: 'IDR',
    theme: { color: '#6E2139', font: 'Fredoka' },
    adminProfile: { displayName: 'Admin', contact: '', email: '' },
    shopeeNoteDefault: 'Silakan checkout lewat link Shopee ini dengan variasi: {variasi} ya ♡',
    shopeeTemplate: 'Halo {nama}! ♡\nPembayaran order {order} sudah kami konfirmasi, terima kasih!\n\nLink checkout Shopee kamu:\n{linkshopee}\n\n{keterangan}\n\nSetelah checkout, konfirmasi lewat menu Cek Pesanan ya: {link}',
    reminderTemplate: 'Halo {nama}! ♡\nIni pengingat dari {go} untuk order {order}.\n\nTotal: {total}\nSudah dibayar: {dibayar}\nSisa tagihan: {sisa}\n\nPembayaran & upload bukti bisa lewat menu Cek Pesanan: {link}\nTerima kasih!'
  };

  const CURRENCIES = { IDR: 'Rp', MYR: 'RM', SGD: 'S$', USD: '$', PHP: '₱', THB: '฿' };
  const THEME_FONTS = ['Fredoka', 'Nunito', 'Quicksand', 'Poppins', 'Baloo 2', 'Comfortaa', 'Playfair Display'];
  function createCore(opts) {
    const store = opts.store;
    const cur = (n) => `${CURRENCIES[(settings().currency || 'IDR')] || 'Rp'} ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
    const TZ = opts.timezone || 'Asia/Jakarta';
    const saveFile = opts.saveFile || (async () => { throw new ApiError(400, 'Upload tidak tersedia.'); });
    const removeFile = opts.removeFile || (() => {});
    const trackShipment = opts.trackShipment || null;
    const trackCache = new Map();
    const randomBytes = opts.randomBytes || ((n) => { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256); return a; });

    /* ------------------------------------------------------------ */
    /* Small helpers                                                 */
    /* ------------------------------------------------------------ */
    const localDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const today = () => localDate();
    const nowIso = () => new Date().toISOString();
    const dateOfIso = (iso) => localDate(new Date(iso));
    const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const rand = (n) => Array.from(randomBytes(n), (b) => ALPHA[b % ALPHA.length]).join('');
    const uid = (p) => `${p}_${Date.now().toString(36)}${rand(4).toLowerCase()}`;
    const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
    const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
    const sum = (arr, f) => arr.reduce((a, x) => a + (f ? f(x) : x), 0);

    function money(v, label, { required = false, min = 0 } = {}) {
      const s = String(v ?? '').replace(/[^\d-]/g, '');
      if (s === '') { if (required) throw new ApiError(422, `${label} wajib diisi.`, { [label]: 'Wajib diisi' }); return 0; }
      const n = Number(s);
      if (!Number.isSafeInteger(n) || n < min) throw new ApiError(422, `${label} tidak valid.`);
      return n;
    }
    function intOrNull(v, label) {
      if (v === undefined || v === null || String(v).trim() === '') return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 1e6) throw new ApiError(422, `${label} harus berupa angka bulat.`);
      return n;
    }
    function normPhone(v) {
      let d = String(v || '').replace(/\D/g, '');
      if (d.startsWith('62')) d = '0' + d.slice(2);
      return /^0\d{8,14}$/.test(d) ? d : null;
    }
    function normUsername(v) {
      const u = String(v || '').trim().replace(/^@+/, '');
      return /^[A-Za-z0-9_.]{1,30}$/.test(u) ? u : null;
    }
    function parseJsonField(v, fallback) {
      if (v == null || v === '') return fallback;
      if (typeof v !== 'string') return v;
      try { return JSON.parse(v); } catch { throw new ApiError(400, 'Format data tidak valid.'); }
    }
    function paginate(rows, q) {
      const size = Math.min(100, Math.max(5, Number(q.pageSize) || 15));
      const pages = Math.max(1, Math.ceil(rows.length / size));
      const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
      return { rows: rows.slice((page - 1) * size, page * size), page, pages, total: rows.length, pageSize: size };
    }
    const byNewest = (a, b) => String(b.createdAt).localeCompare(String(a.createdAt));

    /* ------------------------------------------------------------ */
    /* Settings                                                      */
    /* ------------------------------------------------------------ */
    function settings() { return { trackingKey: '', ...DEFAULT_SETTINGS, ...(store.get('settings', 'main') || {}) }; }
    function adminSettings() {
      const s = settings(); const k = s.trackingKey || '';
      delete s.trackingKey;
      return { ...s, trackingKeySet: !!k, trackingKeyHint: k ? '••••' + k.slice(-4) : '' };
    }

    /* ------------------------------------------------------------ */
    /* Shipment tracking (live data from courier via optional hook)  */
    /* ------------------------------------------------------------ */
    async function liveTrack(o, { force = false } = {}) {
      const sh = o.shipping || {};
      const s = settings();
      if (!sh.resi) return { available: false, reason: 'Nomor resi belum diisi.' };
      if (!trackShipment || !s.trackingKey) return { available: false, reason: 'Pelacakan otomatis belum diaktifkan admin.' };
      const code = courierCode(sh.courier);
      if (!code) return { available: false, reason: `Kurir "${sh.courier || '-'}" belum didukung pelacakan otomatis.` };
      const key = `${code}:${normResi(sh.resi)}`;
      const hit = trackCache.get(key);
      if (!force && hit && Date.now() - hit.at < 20 * 60 * 1000) return hit.data;
      let data;
      try {
        const res = await trackShipment({ courier: code, resi: normResi(sh.resi), apiKey: s.trackingKey, phoneLast5: String(o.contact || '').replace(/\D/g, '').slice(-5) });
        data = { available: true, checkedAt: nowIso(), ...res };
      } catch (e) {
        data = { available: true, checkedAt: nowIso(), error: e.message || 'Gagal mengambil data dari kurir.' };
      }
      trackCache.set(key, { at: Date.now(), data });
      if (trackCache.size > 500) trackCache.delete(trackCache.keys().next().value);
      return data;
    }
    const maskName = (n) => String(n || '').split(/\s+/).filter(Boolean).map((w) => w[0] + '*'.repeat(Math.min(4, Math.max(1, w.length - 1)))).join(' ');

    /* ------------------------------------------------------------ */
    /* Products                                                      */
    /* ------------------------------------------------------------ */
    const activeOrders = () => store.list('orders').filter((o) => o.status !== 'Cancelled');
    function soldQty(productId, excludeOrderId) {
      let n = 0;
      for (const o of activeOrders()) {
        if (o.id === excludeOrderId) continue;
        for (const it of o.items) if (it.productId === productId) n += it.qty;
      }
      return n;
    }
    function grams(v, label) {
      if (v === '' || v == null) return null;
      const n = Number(String(v).replace(/[^\d.]/g, ''));
      if (!Number.isFinite(n) || n < 0 || n > 1000000) throw new ApiError(422, `${label} harus angka dalam gram.`);
      return Math.round(n);
    }
    /** Weight (grams) of one order line, from the product's current data. */
    function lineWeight(i) {
      const p = store.get('products', i.productId);
      const v = p && (p.variants || []).find((x) => x.name === i.variant);
      const w = (v && v.weight != null ? v.weight : null) ?? (p ? p.weight : null) ?? i.weight ?? 0;
      return (Number(w) || 0) * i.qty;
    }
    const orderWeight = (o) => sum(o.items, lineWeight);
    function fillTpl(t, map) { return String(t || '').replace(/\{(\w+)\}/g, (m, k) => (map[k] ?? m)); }
    /** "Plush Bear ×2, Photocard Ver A ×1" — uses the Shopee variation name when set. */
    function shopeeVariations(o) {
      return o.items.map((i) => {
        const p = store.get('products', i.productId);
        const vr = p && (p.variants || []).find((x) => x.name === i.variant);
        return `${(vr && vr.shopeeVariant) || (i.variant ? `${i.name} ${i.variant}` : i.name)} ×${i.qty}`;
      }).join(', ');
    }
    /**
     * Shopee checkout for one order. The admin sends a checkout link (+ note) per order after
     * confirming the payment; the member then checks out and confirms it in Cek Pesanan.
     * Returns null for orders where it doesn't apply yet (nothing paid and no link sent).
     */
    function shopeeInfo(o, v) {
      const sh = o.shopee || {};
      if (o.status === 'Cancelled' && !sh.link) return null;
      if (!sh.link && !(v.paid > 0)) return null;
      const state = sh.done ? 'done' : sh.link ? 'sent' : 'waiting';
      return {
        state, link: sh.link || '', note: sh.note || '', sentAt: sh.sentAt || null,
        done: !!sh.done, orderNo: sh.orderNo || '', doneAt: sh.at || null, doneBy: sh.by || '',
        suggestedNote: fillTpl(settings().shopeeNoteDefault, { variasi: shopeeVariations(o), nama: firstName(o.memberName), order: o.id })
      };
    }
    const SHOPEE_LABEL = { done: 'Sudah CO', sent: 'Link terkirim, belum CO', waiting: 'Belum dikirim link' };
    function productView(p, admin) {
      const sold = soldQty(p.id);
      const remaining = p.quota == null ? null : Math.max(0, p.quota - sold);
      let status = p.status; let reason = '';
      if (status === 'open') {
        if (p.deadline && today() > p.deadline) { status = 'closed'; reason = 'Deadline sudah lewat'; }
        else if (remaining === 0) { status = 'soldout'; reason = 'Kuota habis'; }
      }
      const out = {
        id: p.id, name: p.name, image: p.image || null, description: p.description || '', notes: p.notes || '',
        price: p.price, variants: p.variants || [], quota: p.quota, remaining, sold, deadline: p.deadline || null,
        eta: p.eta || '', status, statusReason: reason, sortOrder: p.sortOrder || 0,
        poDays: p.poDays ?? null, weight: p.weight ?? null,
        category: p.category || '', batch: p.batch || '', minQty: p.minQty ?? null, maxQty: p.maxQty ?? null, payDeadline: p.payDeadline || null,
        participants: participantsOf(p.id)
      };
      if (!admin) out.variants = out.variants.map((v) => ({ name: v.name, price: v.price, weight: v.weight ?? null }));
      if (admin) Object.assign(out, { costPrice: p.costPrice || 0, manualStatus: p.status, createdAt: p.createdAt, updatedAt: p.updatedAt });
      return out;
    }
    function participantsOf(pid) {
      return new Set(store.list('orders').filter((o) => o.status !== 'Cancelled' && o.items.some((i) => i.productId === pid)).map((o) => o.memberId)).size;
    }
    const RANK = { open: 0, soldout: 1, closed: 2 };
    function listProducts(admin) {
      const rows = store.list('products').map((p) => productView(p, admin));
      rows.sort((a, b) => (admin ? 0 : RANK[a.status] - RANK[b.status]) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      return rows;
    }
    function productInput(b, existing) {
      const name = str(b.name, 120);
      if (!name) throw new ApiError(422, 'Nama produk wajib diisi.', { name: 'Wajib diisi' });
      const price = money(b.price, 'Harga', { required: true });
      const costPrice = money(b.costPrice, 'Modal per item');
      const quota = intOrNull(b.quota, 'Kuota');
      const deadline = str(b.deadline, 10) || null;
      if (deadline && !isDate(deadline)) throw new ApiError(422, 'Format deadline tidak valid.');
      const status = str(b.status, 10) || 'open';
      if (!PRODUCT_STATUSES.includes(status)) throw new ApiError(422, 'Status produk tidak valid.');
      const rawVariants = parseJsonField(b.variants, []);
      if (!Array.isArray(rawVariants)) throw new ApiError(422, 'Variasi tidak valid.');
      const seen = new Set();
      const variants = [];
      for (const v of rawVariants) {
        const vn = str(v && v.name, 60);
        if (!vn) continue;
        if (seen.has(vn.toLowerCase())) throw new ApiError(422, `Variasi "${vn}" ditulis dua kali.`);
        seen.add(vn.toLowerCase());
        const vp = v.price === '' || v.price == null ? null : money(v.price, `Harga variasi ${vn}`);
        const vw = grams(v.weight, `Berat variasi ${vn}`);
        variants.push({ name: vn, price: vp, weight: vw, shopeeVariant: str(v.shopeeVariant, 80) });
      }
      const minQty = intOrNull(b.minQty, 'Minimum order');
      const maxQty = intOrNull(b.maxQty, 'Maksimum order');
      if (minQty != null && minQty < 1) throw new ApiError(422, 'Minimum order minimal 1.', { minQty: 'Minimal 1' });
      if (maxQty != null && maxQty < 1) throw new ApiError(422, 'Maksimum order minimal 1.', { maxQty: 'Minimal 1' });
      if (minQty != null && maxQty != null && maxQty < minQty) throw new ApiError(422, 'Maksimum order tidak boleh lebih kecil dari minimum.', { maxQty: 'Lebih kecil dari minimum' });
      const payDeadline = str(b.payDeadline, 10) || null;
      if (payDeadline && !isDate(payDeadline)) throw new ApiError(422, 'Format deadline pembayaran tidak valid.', { payDeadline: 'Tanggal tidak valid' });
      const poDays = b.poDays === '' || b.poDays == null ? null : Number(b.poDays);
      if (poDays != null && (!Number.isInteger(poDays) || poDays < 0 || poDays > 365)) throw new ApiError(422, 'Lama PO harus angka 0–365 hari.', { poDays: 'Angka 0–365' });
      return {
        name, price, costPrice, quota, deadline, status, variants, poDays, weight: grams(b.weight, 'Berat produk'),
        category: str(b.category, 60), batch: str(b.batch, 80), minQty, maxQty, payDeadline,
        description: str(b.description, 4000), notes: str(b.notes, 2000), eta: str(b.eta, 80),
        sortOrder: Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : (existing ? existing.sortOrder : 0)
      };
    }

    /* ------------------------------------------------------------ */
    /* Members                                                       */
    /* ------------------------------------------------------------ */
    const memberByUsername = (u) => store.list('members').find((m) => m.username.toLowerCase() === String(u).toLowerCase());
    function memberStats(m) {
      const orders = store.list('orders').filter((o) => o.memberId === m.id);
      const act = orders.filter((o) => o.status !== 'Cancelled').map(orderMoney);
      return {
        orderCount: orders.length,
        activeOrders: act.length,
        totalTransaction: sum(act, (x) => x.total),
        totalPaid: sum(act, (x) => x.paid),
        totalRemaining: sum(act, (x) => x.remaining)
      };
    }
    function memberView(m) { return { ...m, ...memberStats(m) }; }
    function upsertMember({ name, username, contact }, { create = true } = {}) {
      let m = memberByUsername(username);
      if (m) {
        const upd = { ...m, name: name || m.name, contact: contact || m.contact, updatedAt: nowIso() };
        return { member: upd, isNew: false };
      }
      if (!create) return { member: null };
      return { member: { id: uid('m'), name, username, contact, address: '', note: '', createdAt: nowIso(), updatedAt: nowIso() }, isNew: true };
    }

    /* ------------------------------------------------------------ */
    /* Vouchers                                                      */
    /* ------------------------------------------------------------ */
    const normCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');
    function voucherUses(code, excludeOrderId) {
      return activeOrders().filter((o) => o.voucherCode === code && o.id !== excludeOrderId);
    }
    function voucherView(v) {
      const used = voucherUses(v.code).length;
      const t = today();
      let state = 'aktif';
      if (!v.active) state = 'nonaktif';
      else if (v.endDate && t > v.endDate) state = 'berakhir';
      else if (v.startDate && t < v.startDate) state = 'terjadwal';
      else if (v.quota != null && used >= v.quota) state = 'habis';
      return { ...v, used, state, totalDiscount: sum(voucherUses(v.code), (o) => o.discount || 0) };
    }
    /** Returns { code, discount } or throws a friendly error. lenient = re-check of a code already on this order. */
    function evalVoucher(rawCode, itemsTotal, { username = '', excludeOrderId = null, lenient = false } = {}) {
      const code = normCode(rawCode);
      const v = store.list('vouchers').find((x) => x.code === code);
      const bad = (msg) => { throw new ApiError(422, msg, { voucherCode: msg }); };
      if (!v) bad('Kode voucher tidak ditemukan.');
      if (!lenient) {
        const t = today();
        if (!v.active) bad('Voucher ini sedang tidak aktif.');
        if (v.startDate && t < v.startDate) bad(`Voucher baru berlaku mulai ${v.startDate}.`);
        if (v.endDate && t > v.endDate) bad('Voucher ini sudah berakhir.');
        const uses = voucherUses(code, excludeOrderId);
        if (v.quota != null && uses.length >= v.quota) bad('Kuota voucher sudah habis.');
        if (v.oncePerMember && username && uses.some((o) => o.username.toLowerCase() === String(username).replace(/^@/, '').toLowerCase())) bad('Voucher ini sudah pernah kamu pakai.');
      }
      if (v.minOrder && itemsTotal < v.minOrder) bad(`Minimal belanja ${cur(v.minOrder)} untuk voucher ini.`);
      let discount = v.type === 'percent' ? Math.floor((itemsTotal * v.value) / 100) : v.value;
      if (v.maxDiscount) discount = Math.min(discount, v.maxDiscount);
      discount = Math.max(0, Math.min(discount, itemsTotal));
      return { code, discount, label: v.type === 'percent' ? `${v.value}%` : `${cur(v.value)}` };
    }
    function voucherInput(b, existingId) {
      const code = normCode(b.code);
      if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw new ApiError(422, 'Kode voucher 3–20 karakter (huruf, angka, - atau _).', { code: 'Kode tidak valid' });
      const clash = store.list('vouchers').find((x) => x.code === code && x.id !== existingId);
      if (clash) throw new ApiError(409, 'Kode voucher ini sudah ada.', { code: 'Sudah dipakai' });
      const type = b.type === 'percent' ? 'percent' : 'amount';
      const value = money(b.value, 'Nilai diskon', { required: true, min: 1 });
      if (type === 'percent' && value > 100) throw new ApiError(422, 'Diskon persen maksimal 100%.', { value: 'Maksimal 100' });
      const startDate = str(b.startDate, 10) || null; const endDate = str(b.endDate, 10) || null;
      if ((startDate && !isDate(startDate)) || (endDate && !isDate(endDate))) throw new ApiError(422, 'Tanggal voucher tidak valid.');
      if (startDate && endDate && endDate < startDate) throw new ApiError(422, 'Tanggal berakhir harus setelah tanggal mulai.');
      return {
        code, type, value, maxDiscount: type === 'percent' ? money(b.maxDiscount, 'Maks. diskon') || null : null,
        minOrder: money(b.minOrder, 'Minimal belanja') || 0, quota: intOrNull(b.quota, 'Kuota'),
        oncePerMember: b.oncePerMember === true || b.oncePerMember === '1' || b.oncePerMember === 'true',
        startDate, endDate, active: !(b.active === false || b.active === '0' || b.active === 'false'), note: str(b.note, 200)
      };
    }

    /* ------------------------------------------------------------ */
    /* Testimonials                                                  */
    /* ------------------------------------------------------------ */
    const REVIEWABLE = ['Arrived', 'Completed'];
    const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'Member';
    function testimonialPublic(t) {
      const o = store.get('orders', t.orderId);
      return { id: t.id, name: firstName(t.memberName), rating: t.rating, text: t.text, photo: t.photo || null, products: o ? [...new Set(o.items.map((i) => i.name))] : [], productIds: o ? [...new Set(o.items.map((i) => i.productId))] : [], createdAt: t.createdAt };
    }
    const approvedTestimonials = () => store.list('testimonials').filter((t) => t.status === 'approved').sort(byNewest).map(testimonialPublic);
    function ratingSummary(list) {
      const dist = [5, 4, 3, 2, 1].map((n) => ({ stars: n, count: list.filter((t) => t.rating === n).length }));
      return { count: list.length, avg: list.length ? Math.round((sum(list, (t) => t.rating) / list.length) * 10) / 10 : 0, dist };
    }
    /** Rating of one product from approved testimonials whose order contained it. */
    const productRating = (pid, all) => { const l = all.filter((t) => t.productIds.includes(pid)); return l.length ? { avg: Math.round((sum(l, (t) => t.rating) / l.length) * 10) / 10, count: l.length } : null; };

    /* ------------------------------------------------------------ */
    /* Orders & payments                                             */
    /* ------------------------------------------------------------ */
    const paymentsOf = (orderId) => store.list('payments').filter((p) => p.orderId === orderId);
    function orderMoney(o) {
      const pays = paymentsOf(o.id);
      const paid = sum(pays.filter((p) => p.status === 'confirmed'), netAmt);
      const remaining = Math.max(0, o.total - paid);
      const paymentStatus = o.total > 0 && paid >= o.total ? 'Paid' : paid > 0 ? 'Partial' : (o.total === 0 ? 'Paid' : 'Unpaid');
      return { ...o, paid, remaining, overpaid: Math.max(0, paid - o.total), paymentStatus, pendingPayments: pays.filter((p) => p.status === 'pending').length };
    }
    const netAmt = (p) => (p.type === 'Refund' ? -p.amount : p.amount);
    function paymentView(p, withOrder = true) {
      const o = withOrder ? store.get('orders', p.orderId) : null;
      return { ...p, memberName: o ? o.memberName : p.memberName || '', username: o ? o.username : '' };
    }
    /** Earliest payment deadline among the order's products, and whether it has passed while unpaid. */
    function payDeadlineOf(o, v) {
      const ds = o.items.map((i) => store.get('products', i.productId)?.payDeadline).filter(Boolean).sort();
      const d = ds[0] || null;
      return { payDeadline: d, overdue: !!d && v.remaining > 0 && o.status !== 'Cancelled' && today() > d };
    }
    function orderView(o, { admin = true } = {}) {
      const v = orderMoney(o);
      Object.assign(v, payDeadlineOf(o, v));
      const pays = paymentsOf(o.id).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt).localeCompare(String(b.createdAt)));
      const shopee = shopeeInfo(o, v);
      if (admin) return { ...v, payments: pays, weight: orderWeight(o), memberAddress: store.get('members', o.memberId)?.address || '',
        shopee: shopee || { state: 'none', link: '', note: '', sentAt: null, done: false, orderNo: '', doneAt: null, doneBy: '', suggestedNote: fillTpl(settings().shopeeNoteDefault, { variasi: shopeeVariations(o), nama: firstName(o.memberName), order: o.id }) } };
      return {
        id: v.id, memberName: v.memberName, username: v.username, items: v.items.map(({ cost, ...it }) => it),
        itemsTotal: v.itemsTotal, discount: v.discount || 0, voucherCode: v.voucherCode || '', shippingFee: v.shippingFee, extraFee: v.extraFee, total: v.total,
        canReview: REVIEWABLE.includes(v.status) && !store.list('testimonials').some((t) => t.orderId === v.id),
        hasReview: store.list('testimonials').some((t) => t.orderId === v.id),
        paid: v.paid, remaining: v.remaining, paymentStatus: v.paymentStatus, status: v.status, weight: orderWeight(o), payDeadline: v.payDeadline, overdue: v.overdue, overpaid: v.overpaid,
        shopee: shopee && shopee.link ? { link: shopee.link, note: shopee.note, sentAt: shopee.sentAt, done: shopee.done, orderNo: shopee.orderNo, doneAt: shopee.doneAt } : null,
        shipping: v.shipping, history: v.history, createdAt: v.createdAt, updatedAt: v.updatedAt,
        payments: pays.map((p) => ({ amount: p.amount, date: p.date, type: p.type, status: p.status }))
      };
    }
    function makeOrderId() {
      const prefix = (settings().orderPrefix || 'GO').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'GO';
      let id;
      do { id = `${prefix}-${today().replace(/-/g, '').slice(2)}-${rand(4)}`; } while (store.get('orders', id));
      return id;
    }

    /** Validate item rows; prices come from the product, never from the client. */
    function buildItems(raw, { excludeOrderId = null, publicOrder = false, keepPricesFrom = null, username = '' } = {}) {
      const rows = parseJsonField(raw, []);
      if (!Array.isArray(rows) || !rows.length) throw new ApiError(422, 'Pilih minimal satu produk.', { items: 'Pilih minimal satu produk' });
      if (rows.length > 30) throw new ApiError(422, 'Maksimal 30 item per order.');
      const items = [];
      const qtyByProduct = {};
      rows.forEach((r, i) => {
        const p = store.get('products', String(r.productId || ''));
        if (!p) throw new ApiError(422, `Produk pada baris ${i + 1} belum dipilih atau sudah dihapus.`, { items: 'Produk tidak ditemukan' });
        const view = productView(p, true);
        const qty = Number(r.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw new ApiError(422, `Jumlah untuk ${p.name} harus minimal 1.`, { items: 'Jumlah tidak valid' });
        let variant = str(r.variant, 60);
        let price = p.price;
        if (p.variants && p.variants.length) {
          const v = p.variants.find((x) => x.name === variant);
          if (!v) throw new ApiError(422, `Pilih variasi untuk ${p.name}.`, { items: 'Variasi belum dipilih' });
          if (v.price != null) price = v.price;
        } else variant = '';
        // When an admin edits an existing order, keep the original price for unchanged lines.
        const prev = keepPricesFrom && keepPricesFrom.find((x) => x.productId === p.id && x.variant === variant);
        if (prev) price = prev.price;
        if (publicOrder && view.status !== 'open') {
          throw new ApiError(422, `${p.name} sedang ${view.status === 'soldout' ? 'sold out' : 'ditutup'}.`, { items: `${p.name} tidak bisa dipesan` });
        }
        qtyByProduct[p.id] = (qtyByProduct[p.id] || 0) + qty;
        items.push({ productId: p.id, name: p.name, variant, price, cost: prev ? prev.cost : (p.costPrice || 0), qty, subtotal: price * qty });
      });
      for (const [pid, qty] of Object.entries(qtyByProduct)) {
        const p = store.get('products', pid);
        if (publicOrder && p.minQty != null && qty < p.minQty) throw new ApiError(422, `Minimum order ${p.name} adalah ${p.minQty} pcs.`, { items: `Minimal ${p.minQty} pcs` });
        if (publicOrder && p.maxQty != null) {
          const mine = username ? sum(store.list('orders').filter((o) => o.status !== 'Cancelled' && o.id !== excludeOrderId && o.username.toLowerCase() === username.toLowerCase()), (o) => sum(o.items.filter((i) => i.productId === pid), (i) => i.qty)) : 0;
          if (qty + mine > p.maxQty) throw new ApiError(422, `Maksimum ${p.name} adalah ${p.maxQty} pcs per orang${mine ? ` (kamu sudah memesan ${mine})` : ''}.`, { items: `Maksimal ${p.maxQty} pcs per orang` });
        }
        if (p.quota != null) {
          const left = p.quota - soldQty(pid, excludeOrderId);
          if (qty > left) throw new ApiError(422, `Kuota ${p.name} tinggal ${Math.max(0, left)}.`, { items: `Sisa kuota ${p.name}: ${Math.max(0, left)}` });
        }
      }
      return items;
    }
    function pushHistory(o, text) { o.history = [...(o.history || []), { at: nowIso(), text }]; }
    function notify(type, text, refId) {
      store.put('notifications', { id: uid('n'), type, text, refId, read: false, createdAt: nowIso() });
    }
    function autoPaid(o) {
      const v = orderMoney(o);
      if (v.paymentStatus === 'Paid' && (o.status === 'Pending' || o.status === 'Confirmed')) {
        o.status = 'Paid';
        pushHistory(o, 'Status otomatis menjadi Paid (pembayaran lunas)');
        return true;
      }
      return false;
    }
    function memberFields(b) {
      const errors = {};
      const name = str(b.name, 80);
      if (name.length < 2) errors.name = 'Nama wajib diisi';
      const username = normUsername(b.username);
      if (!username) errors.username = 'Username tidak valid (huruf, angka, _ atau .)';
      const contact = normPhone(b.contact);
      if (!contact) errors.contact = 'Nomor WhatsApp tidak valid, contoh 081234567890';
      return { name, username, contact, errors };
    }

    async function createOrder(b, files, { admin }) {
      const { name, username, contact, errors } = memberFields(b);
      let link = str(b.orderLink, 500);
      if (link && !/^https?:\/\//i.test(link)) errors.orderLink = 'Link harus diawali http:// atau https://';
      if (Object.keys(errors).length) throw new ApiError(422, 'Periksa kembali data yang ditandai.', errors);
      const pre = buildItems(b.items, { publicOrder: !admin, username }); // validate before saving any file
      if (str(b.voucherCode, 30)) evalVoucher(b.voucherCode, sum(pre, (x) => x.subtotal), { username });
      const proof = files && files.orderProof ? await saveFile('private', files.orderProof, 'Bukti order') : null;
      try {
        return store.batch(() => {
          const items = buildItems(b.items, { publicOrder: !admin, username }); // re-check quota after upload
          const shippingFee = admin ? money(b.shippingFee, 'Ongkir') : 0;
          const extraFee = admin ? money(b.extraFee, 'Biaya tambahan') : 0;
          const status = admin && ORDER_STATUSES.includes(b.status) ? b.status : 'Pending';
          const { member, isNew } = upsertMember({ name, username, contact });
          store.put('members', member);
          const itemsTotal = sum(items, (x) => x.subtotal);
          const vc = str(b.voucherCode, 30) ? evalVoucher(b.voucherCode, itemsTotal, { username }) : null;
          const discount = vc ? vc.discount : 0;
          const o = {
            id: makeOrderId(), memberId: member.id, memberName: name, username, contact,
            items, itemsTotal, voucherCode: vc ? vc.code : '', discount, shippingFee, extraFee, total: itemsTotal - discount + shippingFee + extraFee,
            orderLink: link, orderProof: proof, note: str(b.note, 1000), adminNote: admin ? str(b.adminNote, 1000) : '',
            status, shipping: { courier: '', resi: '', status: 'Belum dikirim', eta: '' },
            history: [], createdAt: nowIso(), updatedAt: nowIso(), source: admin ? 'admin' : 'member'
          };
          pushHistory(o, admin ? 'Order dibuat oleh admin' : 'Order dikirim oleh member');
          if (vc) pushHistory(o, `Voucher ${vc.code} dipakai (potongan ${cur(discount)})`);
          store.put('orders', o);
          if (!admin) notify('order', `Order baru ${o.id} dari ${name} (@${username})`, o.id);
          return { order: orderView(o, { admin }), newMember: isNew };
        });
      } catch (e) { if (proof) removeFile(proof); throw e; }
    }

    function updateOrder(o, b) {
      const upd = { ...o };
      if (b.items !== undefined) {
        upd.items = buildItems(b.items, { excludeOrderId: o.id, keepPricesFrom: o.items });
        upd.itemsTotal = sum(upd.items, (x) => x.subtotal);
      }
      if (b.shippingFee !== undefined) upd.shippingFee = money(b.shippingFee, 'Ongkir');
      if (b.extraFee !== undefined) upd.extraFee = money(b.extraFee, 'Biaya tambahan');
      const newCode = b.voucherCode !== undefined ? normCode(b.voucherCode) : (o.voucherCode || '');
      if (!newCode) { upd.voucherCode = ''; upd.discount = 0; }
      else {
        const vc = evalVoucher(newCode, upd.itemsTotal, { username: o.username, excludeOrderId: o.id, lenient: newCode === o.voucherCode });
        upd.voucherCode = vc.code; upd.discount = vc.discount;
      }
      if ((upd.voucherCode || '') !== (o.voucherCode || '')) pushHistory(upd, upd.voucherCode ? `Voucher ${upd.voucherCode} dipakai` : `Voucher ${o.voucherCode} dilepas`);
      upd.total = upd.itemsTotal - (upd.discount || 0) + upd.shippingFee + upd.extraFee;
      if (b.name !== undefined || b.username !== undefined || b.contact !== undefined) {
        const f = memberFields({ name: b.name ?? o.memberName, username: b.username ?? o.username, contact: b.contact ?? o.contact });
        if (Object.keys(f.errors).length) throw new ApiError(422, 'Periksa kembali data member.', f.errors);
        if (f.username.toLowerCase() !== o.username.toLowerCase()) {
          const { member } = upsertMember(f);
          store.put('members', member);
          upd.memberId = member.id;
        } else {
          const m = store.get('members', o.memberId);
          if (m) store.put('members', { ...m, name: f.name, contact: f.contact, updatedAt: nowIso() });
        }
        Object.assign(upd, { memberName: f.name, username: f.username, contact: f.contact });
      }
      if (b.orderLink !== undefined) {
        const link = str(b.orderLink, 500);
        if (link && !/^https?:\/\//i.test(link)) throw new ApiError(422, 'Link harus diawali http:// atau https://', { orderLink: 'Link tidak valid' });
        upd.orderLink = link;
      }
      if (b.note !== undefined) upd.note = str(b.note, 1000);
      if (b.adminNote !== undefined) upd.adminNote = str(b.adminNote, 1000);
      if (b.status !== undefined && b.status !== o.status) {
        if (!ORDER_STATUSES.includes(b.status)) throw new ApiError(422, 'Status order tidak valid.');
        upd.status = b.status;
        pushHistory(upd, `Status diubah: ${o.status} → ${b.status}${b.statusNote ? ` (${str(b.statusNote, 200)})` : ''}`);
      }
      if (b.items !== undefined && upd.total !== o.total) pushHistory(upd, `Order diperbarui, total menjadi ${cur(upd.total)}`);
      upd.updatedAt = nowIso();
      return upd;
    }

    function updateShipping(o, b) {
      const sh = { ...(o.shipping || {}) };
      const upd = { ...o, shipping: sh };
      const changes = [];
      if (b.courier !== undefined) sh.courier = str(b.courier, 60);
      if (b.recipientName !== undefined) sh.recipientName = str(b.recipientName, 80);
      if (b.recipientPhone !== undefined) sh.recipientPhone = str(b.recipientPhone, 30);
      if (b.address !== undefined) sh.address = str(b.address, 500);
      if (b.fee !== undefined) { upd.shippingFee = money(b.fee, 'Ongkir'); upd.total = upd.itemsTotal - (upd.discount || 0) + upd.shippingFee + (upd.extraFee || 0); }
      if (b.resi !== undefined) {
        const r = str(b.resi, 80);
        if (r !== (o.shipping?.resi || '') && r) changes.push(`Nomor resi: ${r}${sh.courier ? ` (${sh.courier})` : ''}`);
        sh.resi = r;
      }
      if (b.eta !== undefined) {
        const e = str(b.eta, 10);
        if (e && !isDate(e)) throw new ApiError(422, 'Format estimasi tiba tidak valid.');
        if (e && e !== (o.shipping?.eta || '')) changes.push(`Estimasi tiba: ${e}`);
        sh.eta = e;
      }
      if (b.status !== undefined && b.status !== o.shipping?.status) {
        if (!SHIP_STATUSES.includes(b.status)) throw new ApiError(422, 'Status pengiriman tidak valid.');
        sh.status = b.status;
        changes.push(`Pengiriman: ${b.status}`);
        const prev = upd.status;
        if ((b.status === 'Dikirim' || b.status === 'Dalam perjalanan') && ORDER_STATUSES.indexOf(prev) < ORDER_STATUSES.indexOf('Shipped') && prev !== 'Cancelled') upd.status = 'Shipped';
        if (b.status === 'Diterima' && ORDER_STATUSES.indexOf(prev) < ORDER_STATUSES.indexOf('Arrived') && prev !== 'Cancelled') upd.status = 'Arrived';
        if (upd.status !== prev) changes.push(`Status order otomatis: ${prev} → ${upd.status}`);
      }
      if (b.note) changes.push(str(b.note, 200));
      changes.forEach((c) => pushHistory(upd, c));
      upd.updatedAt = nowIso();
      return upd;
    }

    function paymentInput(b, order, { existing = null } = {}) {
      const amount = money(b.amount, 'Nominal', { required: true, min: 1 });
      const date = str(b.date, 10) || today();
      if (!isDate(date)) throw new ApiError(422, 'Tanggal pembayaran tidak valid.', { date: 'Tanggal tidak valid' });
      const type = PAY_TYPES.includes(b.type) ? b.type : 'Lainnya';
      return { amount, date, type, method: str(b.method, 60), note: str(b.note, 500) };
    }
    /** Payments over the bill are allowed only when the admin explicitly records an overpayment. */
    function checkNotOverpay(order, amount, excludePaymentId, { allow = false, type = '' } = {}) {
      const paidOther = sum(paymentsOf(order.id).filter((p) => p.status === 'confirmed' && p.id !== excludePaymentId), netAmt);
      if (type === 'Refund') {
        if (amount > paidOther) throw new ApiError(422, `Refund melebihi uang yang sudah diterima (${cur(Math.max(0, paidOther))}).`, { amount: 'Melebihi uang diterima' });
        return;
      }
      const left = order.total - paidOther;
      if (amount > left && !allow) throw new ApiError(422, `Nominal melebihi sisa tagihan (${cur(Math.max(0, left))}).`, { amount: 'Melebihi sisa tagihan', overpay: String(amount - Math.max(0, left)) });
    }
    const yes = (v) => v === true || v === 'true' || v === '1' || v === 1;

    /* ------------------------------------------------------------ */
    /* Recap (all financial numbers are computed here)               */
    /* ------------------------------------------------------------ */
    function monthRange(m) {
      if (!/^\d{4}-\d{2}$/.test(m || '')) return null;
      const [y, mo] = m.split('-').map(Number);
      const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` };
    }
    function recap(q = {}) {
      let from = isDate(q.from) ? q.from : null;
      let to = isDate(q.to) ? q.to : null;
      const mr = monthRange(q.month);
      if (mr) { from = mr.from; to = mr.to; }
      const productId = q.productId || null;
      const inRange = (d) => (!from || d >= from) && (!to || d <= to);

      const allOrders = store.list('orders').map(orderMoney);
      const scoped = allOrders.filter((o) => inRange(dateOfIso(o.createdAt)) && (!productId || o.items.some((i) => i.productId === productId)));
      const active = scoped.filter((o) => o.status !== 'Cancelled');
      // share of an order that belongs to the selected product (for payments & remaining)
      const share = (o) => {
        if (!productId) return 1;
        const v = sum(o.items.filter((i) => i.productId === productId), (i) => i.subtotal);
        return o.total > 0 ? v / o.total : 0;
      };
      const lines = (o) => (productId ? o.items.filter((i) => i.productId === productId) : o.items);
      const orderValue = (o) => (productId ? sum(lines(o), (i) => i.subtotal) : o.total);

      const ordersById = Object.fromEntries(allOrders.map((o) => [o.id, o]));
      const payments = store.list('payments')
        .filter((p) => inRange(p.date) && ordersById[p.orderId] && (!productId || ordersById[p.orderId].items.some((i) => i.productId === productId)));
      const confirmedPays = payments.filter((p) => p.status === 'confirmed' && ordersById[p.orderId].status !== 'Cancelled');
      const income = Math.round(sum(confirmedPays, (p) => netAmt(p) * share(ordersById[p.orderId])));
      const refunds = payments.filter((p) => p.status === 'confirmed' && p.type === 'Refund');
      const refundTotal = Math.round(sum(refunds, (p) => p.amount * share(ordersById[p.orderId])));
      // purchases from suppliers (in range): replace per-item cost for the products they cover
      const purchases = store.list('purchases').filter((x) => inRange(x.date) && (!productId || x.productId === productId));
      const purchasedProducts = new Set(purchases.filter((x) => x.productId).map((x) => x.productId));
      const purchaseTotal = sum(purchases, (x) => x.total);
      const supplierDebt = sum(purchases, (x) => Math.max(0, x.total - (x.paid || 0)));

      const expenses = store.list('expenses').filter((e) => inRange(e.date) && (!productId || e.productId === productId));
      const expByCat = Object.fromEntries(EXPENSE_CATS.map((c) => [c, 0]));
      expenses.forEach((e) => { expByCat[e.category] = (expByCat[e.category] || 0) + e.amount; });
      const autoCost = sum(active, (o) => sum(lines(o).filter((i) => !purchasedProducts.has(i.productId)), (i) => (i.cost || 0) * i.qty));

      const transaksi = sum(active, orderValue);
      const unpaid = Math.round(sum(active, (o) => o.remaining * share(o)));
      const modal = autoCost + purchaseTotal + expByCat['Modal produk'];
      const totalExpense = modal + sum(EXPENSE_CATS.filter((c) => c !== 'Modal produk'), (c) => expByCat[c] || 0);

      const payStatus = { Paid: { count: 0, total: 0, paid: 0, remaining: 0 }, Partial: { count: 0, total: 0, paid: 0, remaining: 0 }, Unpaid: { count: 0, total: 0, paid: 0, remaining: 0 } };
      active.forEach((o) => { const s = payStatus[o.paymentStatus]; s.count++; s.total += orderValue(o); s.paid += Math.round(o.paid * share(o)); s.remaining += Math.round(o.remaining * share(o)); });

      const statusCount = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
      scoped.forEach((o) => { statusCount[o.status]++; });

      // per product
      const prodMap = {};
      active.forEach((o) => lines(o).forEach((i) => {
        const r = prodMap[i.productId] || (prodMap[i.productId] = { productId: i.productId, name: i.name, qty: 0, orders: new Set(), value: 0, cost: 0, variants: {} });
        r.qty += i.qty; r.orders.add(o.id); r.value += i.subtotal; r.cost += (i.cost || 0) * i.qty; r.weight = (r.weight || 0) + lineWeight(i);
        const vk = i.variant || '—'; r.variants[vk] = (r.variants[vk] || 0) + i.qty;
      }));
      const prodExpense = {};
      store.list('expenses').filter((e) => inRange(e.date) && e.productId).forEach((e) => { prodExpense[e.productId] = (prodExpense[e.productId] || 0) + e.amount; });
      const byProduct = Object.values(prodMap).map((r) => {
        const p = store.get('products', r.productId);
        const extra = prodExpense[r.productId] || 0;
        const cost = purchasedProducts.has(r.productId) ? sum(purchases.filter((x) => x.productId === r.productId), (x) => x.total) : r.cost;
        return { productId: r.productId, name: p ? p.name : r.name, category: p ? p.category || '' : '', batch: p ? p.batch || '' : '', poDays: p ? p.poDays ?? null : null, weight: r.weight || 0, qty: r.qty, orders: r.orders.size, participants: participantsOf(r.productId), value: r.value, cost, expenses: extra, profit: r.value - cost - extra, variants: Object.entries(r.variants).map(([name, qty]) => ({ name, qty })) };
      }).sort((a, b) => b.value - a.value);

      // per member
      const memMap = {};
      active.forEach((o) => {
        const r = memMap[o.memberId] || (memMap[o.memberId] = { memberId: o.memberId, name: o.memberName, username: o.username, orders: 0, qty: 0, value: 0, paid: 0, remaining: 0 });
        r.orders++; r.qty += sum(lines(o), (i) => i.qty); r.value += orderValue(o); r.paid += Math.round(o.paid * share(o)); r.remaining += Math.round(o.remaining * share(o));
      });
      // per variation (what to order from the supplier)
      const varMap = {};
      active.forEach((o) => lines(o).forEach((i) => {
        const k = `${i.productId}\u0000${i.variant || ''}`;
        const r = varMap[k] || (varMap[k] = { productId: i.productId, product: store.get('products', i.productId)?.name || i.name, variant: i.variant || '—', qty: 0, orders: new Set(), members: new Set(), value: 0, weight: 0 });
        r.qty += i.qty; r.orders.add(o.id); r.members.add(o.memberId); r.value += i.subtotal; r.weight += lineWeight(i);
      }));
      const byVariant = Object.values(varMap).map((r) => ({ ...r, orders: r.orders.size, members: r.members.size }))
        .sort((a, b) => a.product.localeCompare(b.product) || a.variant.localeCompare(b.variant));
      const shopeeOf = (o) => shopeeInfo(o, o);
      Object.values(memMap).forEach((r) => {
        const os = active.filter((o) => o.memberId === r.memberId);
        r.weight = sum(os, (o) => sum(lines(o), lineWeight));
        const sh = os.map(shopeeOf).filter(Boolean);
        r.shopee = sh.length ? `${sh.filter((x) => x.done).length}/${sh.length} sudah CO` : '—';
        r.contact = os[0] ? os[0].contact : '';
      });
      const byMember = Object.values(memMap).sort((a, b) => b.value - a.value);
      const shopeeRows = active.map((o) => ({ o, i: shopeeOf(o) })).filter((x) => x.i).map(({ o, i }) => ({
        id: o.id, memberName: o.memberName, username: o.username, contact: o.contact,
        items: lines(o).map((x) => `${x.name}${x.variant ? ` (${x.variant})` : ''} ×${x.qty}`).join(', '),
        paymentStatus: o.paymentStatus, state: SHOPEE_LABEL[i.state], link: i.link, note: i.note, sentAt: i.sentAt ? dateOfIso(i.sentAt) : '', orderNo: i.orderNo, doneAt: i.doneAt ? dateOfIso(i.doneAt) : ''
      }));
      // list order: members × variations (the classic GO recap sheet)
      const matrixCols = byVariant.map((v) => ({ key: `${v.productId}\u0000${v.variant}`, product: v.product, variant: v.variant }));
      const mxMap = {};
      active.forEach((o) => {
        const r = mxMap[o.memberId] || (mxMap[o.memberId] = { memberId: o.memberId, memberName: o.memberName, username: o.username, contact: o.contact, orderIds: [], cells: {}, qty: 0, total: 0, paid: 0, remaining: 0, weight: 0 });
        r.orderIds.push(o.id); r.total += orderValue(o); r.paid += Math.round(o.paid * share(o)); r.remaining += Math.round(o.remaining * share(o));
        lines(o).forEach((i) => { const k = `${i.productId}\u0000${i.variant || '—'}`; r.cells[k] = (r.cells[k] || 0) + i.qty; r.qty += i.qty; r.weight += lineWeight(i); });
      });
      const matrixRows = Object.values(mxMap).map((r) => ({ ...r, orderIds: r.orderIds.join(', '), payLabel: r.remaining <= 0 && r.total > 0 ? 'Lunas' : r.paid > 0 ? 'Sebagian' : 'Belum bayar' }))
        .sort((a, b) => a.memberName.localeCompare(b.memberName));
      const matrixTotals = Object.fromEntries(matrixCols.map((c) => [c.key, sum(matrixRows, (r) => r.cells[c.key] || 0)]));

      // per day: orders in, money in, money out
      const dayMap = {};
      const day = (d) => dayMap[d] || (dayMap[d] = { date: d, orders: 0, qty: 0, transaksi: 0, masuk: 0, keluar: 0 });
      active.forEach((o) => { const d = day(dateOfIso(o.createdAt)); d.orders++; d.qty += sum(lines(o), (i) => i.qty); d.transaksi += orderValue(o); });
      confirmedPays.forEach((p) => { day(p.date).masuk += Math.round(netAmt(p) * share(ordersById[p.orderId])); });
      expenses.forEach((e) => { day(e.date).keluar += e.amount; });
      purchases.forEach((x) => { day(x.date).keluar += x.total; });
      const daily = Object.values(dayMap).map((d) => ({ ...d, bersih: d.masuk - d.keluar })).sort((a, b) => b.date.localeCompare(a.date));
      // weekly (Monday–Sunday)
      const weekStart = (d) => { const t = new Date(`${d}T00:00:00Z`); const wd = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - wd); return t.toISOString().slice(0, 10); };
      const weekMap = {};
      daily.forEach((d) => {
        const k = weekStart(d.date);
        const w = weekMap[k] || (weekMap[k] = { week: k, until: '', orders: 0, qty: 0, transaksi: 0, masuk: 0, keluar: 0 });
        const e = new Date(`${k}T00:00:00Z`); e.setUTCDate(e.getUTCDate() + 6); w.until = e.toISOString().slice(0, 10);
        w.orders += d.orders; w.qty += d.qty; w.transaksi += d.transaksi; w.masuk += d.masuk; w.keluar += d.keluar;
      });
      const weekly = Object.values(weekMap).map((w) => ({ ...w, bersih: w.masuk - w.keluar })).sort((a, b) => b.week.localeCompare(a.week));
      // cash book: every rupiah in and out, oldest first with a running balance
      const ledger = [];
      confirmedPays.forEach((p) => ledger.push({ date: p.date, kind: p.type === 'Refund' ? 'Refund ke member' : `Pembayaran ${p.type}`, ref: p.orderId, who: ordersById[p.orderId].memberName, note: p.method || '', masuk: p.type === 'Refund' ? 0 : Math.round(p.amount * share(ordersById[p.orderId])), keluar: p.type === 'Refund' ? Math.round(p.amount * share(ordersById[p.orderId])) : 0 }));
      expenses.forEach((e) => ledger.push({ date: e.date, kind: e.category, ref: e.productId ? (store.get('products', e.productId)?.name || '') : '', who: '', note: e.note || '', masuk: 0, keluar: e.amount }));
      purchases.forEach((x) => ledger.push({ date: x.date, kind: 'Pembelian supplier', ref: x.productId ? (store.get('products', x.productId)?.name || '') : x.description, who: store.get('suppliers', x.supplierId)?.name || '', note: x.note || '', masuk: 0, keluar: x.total }));
      ledger.sort((a, b) => a.date.localeCompare(b.date));
      let bal = 0; ledger.forEach((l) => { bal += l.masuk - l.keluar; l.saldo = bal; });
      ledger.reverse();

      // vouchers used in scope
      const vMap = {};
      active.filter((o) => o.voucherCode).forEach((o) => {
        const v = vMap[o.voucherCode] || (vMap[o.voucherCode] = { code: o.voucherCode, uses: 0, members: new Set(), discount: 0, transaksi: 0 });
        v.uses++; v.members.add(o.memberId); v.discount += o.discount || 0; v.transaksi += o.total;
      });
      const vouchersUsed = Object.values(vMap).map((v) => ({ ...v, members: v.members.size })).sort((a, b) => b.uses - a.uses);

      // shipping fees charged to members vs domestic shipping expenses
      const ongkirRows = active.filter((o) => o.shippingFee > 0 || o.shipping?.resi).map((o) => ({
        id: o.id, memberName: o.memberName, contact: o.contact, weight: sum(lines(o), lineWeight), ongkir: o.shippingFee || 0,
        courier: o.shipping?.courier || '', resi: o.shipping?.resi || '', shippingStatus: o.shipping?.status || 'Belum dikirim', paymentStatus: o.paymentStatus
      }));

      const shipRows = active.map((o) => ({
        id: o.id, memberName: o.memberName, username: o.username, contact: o.contact,
        items: lines(o).map((x) => `${x.name}${x.variant ? ` (${x.variant})` : ''} ×${x.qty}`).join(', '),
        weight: sum(lines(o), lineWeight), address: store.get('members', o.memberId)?.address || '', status: o.status, shippingStatus: o.shipping?.status || 'Belum dikirim', courier: o.shipping?.courier || '', resi: o.shipping?.resi || '', paymentStatus: o.paymentStatus
      }));

      // monthly
      const months = {};
      const mrow = (m) => months[m] || (months[m] = { month: m, orders: 0, transaksi: 0, pemasukan: 0, modal: 0, pengeluaran: 0, profit: 0 });
      active.forEach((o) => { const r = mrow(dateOfIso(o.createdAt).slice(0, 7)); r.orders++; r.transaksi += orderValue(o); r.modal += sum(lines(o).filter((i) => !purchasedProducts.has(i.productId)), (i) => (i.cost || 0) * i.qty); });
      confirmedPays.forEach((p) => { mrow(p.date.slice(0, 7)).pemasukan += Math.round(netAmt(p) * share(ordersById[p.orderId])); });
      expenses.forEach((e) => { const r = mrow(e.date.slice(0, 7)); if (e.category === 'Modal produk') r.modal += e.amount; else r.pengeluaran += e.amount; });
      purchases.forEach((x) => { mrow(x.date.slice(0, 7)).modal += x.total; });
      const monthly = Object.values(months).map((r) => ({ ...r, totalPengeluaran: r.modal + r.pengeluaran, profit: r.pemasukan - r.modal - r.pengeluaran })).sort((a, b) => b.month.localeCompare(a.month));

      return {
        filter: { from, to, month: mr ? q.month : '', productId },
        summary: {
          orders: active.length, cancelled: scoped.length - active.length,
          items: sum(active, (o) => sum(lines(o), (i) => i.qty)),
          members: new Set(active.map((o) => o.memberId)).size,
          transaksi, pemasukan: income, belumLunas: unpaid,
          modalOtomatis: autoCost, modal, ongkirInternasional: expByCat['Ongkir internasional'], ongkirDomestik: expByCat['Ongkir domestik'],
          biayaTambahan: expByCat['Biaya tambahan'], biayaAdmin: expByCat['Biaya admin'] || 0, lainnya: expByCat['Lainnya'],
          pembelianSupplier: purchaseTotal, utangSupplier: supplierDebt, refund: refundTotal,
          lebihBayar: sum(active, (o) => o.overpaid || 0), lebihBayarOrders: active.filter((o) => o.overpaid > 0).length,
          ongkirDibayarMember: productId ? 0 : sum(active, (o) => o.shippingFee + o.extraFee),
          diskon: productId ? 0 : sum(active, (o) => o.discount || 0),
          totalPengeluaran: totalExpense,
          profitBersih: income - totalExpense,
          estimasiProfit: transaksi - totalExpense,
          pendingPayments: payments.filter((p) => p.status === 'pending').length,
          totalWeight: sum(active, (o) => sum(lines(o), lineWeight)),
          shopeeDone: shopeeRows.filter((x) => x.state === SHOPEE_LABEL.done).length,
          shopeeSent: shopeeRows.filter((x) => x.state === SHOPEE_LABEL.sent).length,
          shopeeWaiting: shopeeRows.filter((x) => x.state === SHOPEE_LABEL.waiting).length,
          ongkirMember: sum(active, (o) => o.shippingFee || 0),
          ongkirKeluar: expByCat['Ongkir domestik'] || 0,
          diskonVoucher: sum(active, (o) => o.discount || 0),
          shipped: shipRows.filter((x) => ['Dikirim', 'Dalam perjalanan', 'Diterima'].includes(x.shippingStatus) || ['Shipped', 'Arrived', 'Completed'].includes(x.status)).length
        },
        payStatus, statusCount, byProduct, byMember, byVariant, shopee: shopeeRows, shipping: shipRows, monthly,
        matrix: { cols: matrixCols, rows: matrixRows, totals: matrixTotals }, daily, weekly, ledger, vouchersUsed, ongkir: ongkirRows,
        orders: scoped.sort(byNewest).map((o) => ({
          id: o.id, date: dateOfIso(o.createdAt), memberName: o.memberName, username: o.username,
          items: lines(o).map((i) => `${i.name}${i.variant ? ` (${i.variant})` : ''} ×${i.qty}`).join(', '),
          total: orderValue(o), paid: Math.round(o.paid * share(o)), remaining: Math.round(o.remaining * share(o)), paymentStatus: o.paymentStatus, status: o.status,
          contact: o.contact, voucher: o.voucherCode || '', discount: productId ? 0 : (o.discount || 0), weight: sum(lines(o), lineWeight),
          shippingStatus: o.shipping?.status || 'Belum dikirim', resi: o.shipping?.resi || '', shopee: (() => { const i = shopeeOf(o); return i ? SHOPEE_LABEL[i.state] : '—'; })()
        })),
        payments: payments.sort((a, b) => b.date.localeCompare(a.date)).map((p) => ({ id: p.id, date: p.date, orderId: p.orderId, memberName: ordersById[p.orderId].memberName, type: p.type, method: p.method, amount: netAmt(p), status: p.status })),
        expenses: expenses.sort((a, b) => b.date.localeCompare(a.date)).map((e) => ({ ...e, productName: e.productId ? (store.get('products', e.productId)?.name || '(produk dihapus)') : '' }))
      };
    }

    /* ------------------------------------------------------------ */
    /* Routes                                                        */
    /* ------------------------------------------------------------ */
    const routes = [];
    const route = (method, pattern, fn, access = 'admin') => {
      const keys = [];
      const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
      routes.push({ method, re, keys, fn, access });
    };
    const need = (col, id, label) => { const x = store.get(col, decodeURIComponent(id)); if (!x) throw new ApiError(404, `${label} tidak ditemukan.`); return x; };

    /* ---------- Public ---------- */
    route('GET', '/public/go', () => {
      const s = settings();
      const allT = approvedTestimonials();
      return {
        go: { goName: s.goName, tagline: s.tagline, description: s.description, banner: s.banner, contact: s.contact, instagram: s.instagram, paymentInfo: s.paymentInfo, terms: s.terms, logo: s.logo, logoWide: s.logoWide, qris: s.qris, liveTracking: !!(s.trackingKey && trackShipment), currency: s.currency || 'IDR', currencySymbol: CURRENCIES[s.currency || 'IDR'] || 'Rp', theme: s.theme || DEFAULT_SETTINGS.theme },
        products: listProducts(false).map((p) => ({ ...p, rating: productRating(p.id, allT) })),
        announcement: (() => {
          const a = s.announcement || {};
          let countdownTo = a.countdownTo || ''; let countdownLabel = a.countdownLabel || '';
          if (!countdownTo) {
            const next = listProducts(false).filter((p) => p.status === 'open' && p.deadline).sort((x, y) => x.deadline.localeCompare(y.deadline))[0];
            if (next) { countdownTo = `${next.deadline}T23:59`; countdownLabel = `PO ${next.name} tutup dalam`; }
          }
          return { enabled: !!a.enabled, title: a.title || '', text: a.text || '', countdownTo, countdownLabel: countdownLabel || 'Berakhir dalam' };
        })(),
        faq: (s.faq || []).filter((f) => f.q && f.a),
        testimonials: allT.slice(0, 12),
        reviewSummary: ratingSummary(allT),
        hasVouchers: store.list('vouchers').some((v) => v.active)
      };
    }, 'public');

    route('POST', '/public/voucher', (r) => {
      const items = buildItems(r.body.items, { publicOrder: true });
      return { voucher: evalVoucher(r.body.code, sum(items, (x) => x.subtotal), { username: r.body.username }) };
    }, 'public');

    route('GET', '/public/testimonials', (r) => {
      let list = approvedTestimonials();
      const summary = ratingSummary(list);
      if (r.query.productId) list = list.filter((t) => t.productIds.includes(r.query.productId));
      if (/^[1-5]$/.test(r.query.stars || '')) list = list.filter((t) => t.rating === Number(r.query.stars));
      if (r.query.photo === '1') list = list.filter((t) => t.photo);
      const page = paginate(list, { page: r.query.page, pageSize: Math.min(Number(r.query.pageSize) || 12, 50) });
      return { ...page, summary, filtered: ratingSummary(r.query.productId ? approvedTestimonials().filter((t) => t.productIds.includes(r.query.productId)) : approvedTestimonials()) };
    }, 'public');
    route('POST', '/public/testimonials', async (r) => {
      const o = findMemberOrder(r.body);
      if (!REVIEWABLE.includes(o.status)) throw new ApiError(422, 'Testimoni bisa dikirim setelah pesanan kamu tiba.');
      if (store.list('testimonials').some((t) => t.orderId === o.id)) throw new ApiError(409, 'Kamu sudah mengirim testimoni untuk order ini. Terima kasih! ♡');
      const rating = Number(r.body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new ApiError(422, 'Pilih rating 1–5 bintang.', { rating: 'Pilih rating' });
      const text = str(r.body.text, 600);
      if (text.length < 10) throw new ApiError(422, 'Tulis testimoni minimal 10 karakter ya.', { text: 'Minimal 10 karakter' });
      const photo = r.files && r.files.photo ? await saveFile('public', r.files.photo, 'Foto testimoni') : null;
      return store.batch(() => {
        const t = { id: uid('t'), orderId: o.id, memberId: o.memberId, memberName: o.memberName, username: o.username, rating, text, photo, status: 'pending', createdAt: nowIso() };
        store.put('testimonials', t);
        notify('testimonial', `Testimoni baru ${'★'.repeat(rating)} dari ${o.memberName} menunggu persetujuan`, o.id);
        return { ok: true };
      });
    }, 'public');

    route('POST', '/public/orders', (r) => createOrder(r.body, r.files, { admin: false }), 'public');

    function findMemberOrder(b) {
      const id = str(b.orderId, 40).toUpperCase();
      const last4 = str(b.last4, 4);
      if (!id || !/^\d{4}$/.test(last4)) throw new ApiError(400, 'Masukkan Order ID dan 4 digit terakhir nomor WhatsApp.');
      const o = store.get('orders', id);
      if (!o || !String(o.contact).endsWith(last4)) throw new ApiError(404, 'Order tidak ditemukan. Periksa kembali Order ID dan 4 digit nomor WhatsApp kamu.');
      return o;
    }
    route('POST', '/public/check', (r) => ({ order: orderView(findMemberOrder(r.body), { admin: false }) }), 'public');
    route('POST', '/public/shopee', (r) => {
      const o = findMemberOrder(r.body);
      if (!(o.shopee && o.shopee.link)) throw new ApiError(422, 'Link checkout Shopee belum dikirim admin. Tunggu sebentar ya ♡');
      const orderNo = str(r.body.orderNo, 40);
      return store.batch(() => {
        const upd = { ...o, shopee: { ...o.shopee, done: true, orderNo, at: nowIso(), by: 'member' }, updatedAt: nowIso() };
        pushHistory(upd, `Member konfirmasi sudah checkout Shopee${orderNo ? ` (no. pesanan ${orderNo})` : ''}`);
        store.put('orders', upd);
        notify('shopee', `${o.memberName} sudah checkout Shopee untuk ${o.id}${orderNo ? ` · ${orderNo}` : ''}`, o.id);
        return { order: orderView(upd, { admin: false }) };
      });
    }, 'public');

    // Cek resi: only resi numbers that belong to an order of this GO (no personal data exposed).
    route('POST', '/public/track', async (r) => {
      const resi = normResi(r.body.resi);
      if (resi.length < 5) throw new ApiError(422, 'Masukkan nomor resi yang valid.', { resi: 'Nomor resi tidak valid' });
      const o = store.list('orders').filter((x) => x.status !== 'Cancelled' && normResi(x.shipping && x.shipping.resi) === resi).sort(byNewest)[0];
      if (!o) throw new ApiError(404, 'Nomor resi ini belum terdaftar di GO kami. Pastikan nomor resi sudah benar, atau tanyakan ke admin.');
      return {
        resi, courier: o.shipping.courier || '', shippingStatus: o.shipping.status, eta: o.shipping.eta || '', orderStatus: o.status,
        name: maskName(o.memberName), itemCount: sum(o.items, (i) => i.qty),
        history: (o.history || []).filter((h) => !/pembayaran|nominal/i.test(h.text)).slice().reverse(),
        live: await liveTrack(o, { force: r.body.refresh === true || r.body.refresh === '1' })
      };
    }, 'public');

    route('POST', '/public/payments', async (r) => {
      const o = findMemberOrder(r.body);
      if (o.status === 'Cancelled') throw new ApiError(422, 'Order ini sudah dibatalkan.');
      const d = paymentInput(r.body, o);
      if (d.type === 'Refund') d.type = 'Lainnya';
      const v = orderMoney(o);
      if (d.amount > v.remaining) throw new ApiError(422, `Nominal melebihi sisa tagihan (${cur(v.remaining)}).`, { amount: 'Melebihi sisa tagihan' });
      if (!r.files || !r.files.proof) throw new ApiError(422, 'Upload bukti pembayaran.', { proof: 'Bukti pembayaran wajib diupload' });
      const proof = await saveFile('private', r.files.proof, 'Bukti pembayaran');
      return store.batch(() => {
        const p = { id: uid('p'), orderId: o.id, memberId: o.memberId, ...d, proof, status: 'pending', source: 'member', createdAt: nowIso(), updatedAt: nowIso() };
        store.put('payments', p);
        notify('payment', `Pembayaran ${d.type} ${cur(d.amount)} untuk ${o.id} menunggu konfirmasi`, o.id);
        return { payment: { amount: p.amount, date: p.date, type: p.type, status: p.status }, order: orderView(store.get('orders', o.id), { admin: false }) };
      });
    }, 'public');

    /* ---------- Dashboard ---------- */
    route('GET', '/admin/dashboard', () => {
      const rc = recap({});
      const orders = store.list('orders').map(orderMoney).sort(byNewest);
      return {
        totals: {
          orders: rc.summary.orders, cancelled: rc.summary.cancelled, members: store.list('members').length, products: store.list('products').length,
          openProducts: listProducts(true).filter((p) => p.status === 'open').length,
          pemasukan: rc.summary.pemasukan, belumLunas: rc.summary.belumLunas, pengeluaran: rc.summary.totalPengeluaran,
          profit: rc.summary.profitBersih, estimasiProfit: rc.summary.estimasiProfit, transaksi: rc.summary.transaksi,
          modal: rc.summary.modal, completed: rc.statusCount.Completed || 0, pending: rc.summary.pendingPayments, refund: rc.summary.refund, lebihBayar: rc.summary.lebihBayar,
          waitlist: store.list('waitlist').filter((w) => w.status === 'waiting').length, overdue: store.list('orders').map(orderMoney).filter((o) => payDeadlineOf(o, o).overdue).length
        },
        chart: (() => {
          // last 30 days: order value by order date & money in by payment date
          const days = []; const base = new Date(`${today()}T00:00:00Z`);
          for (let i = 29; i >= 0; i--) { const d = new Date(base); d.setUTCDate(d.getUTCDate() - i); days.push(d.toISOString().slice(0, 10)); }
          const idx = Object.fromEntries(days.map((d, i) => [d, i]));
          const omzet = days.map(() => 0); const masuk = days.map(() => 0); const orderCount = days.map(() => 0);
          store.list('orders').map(orderMoney).filter((o) => o.status !== 'Cancelled').forEach((o) => { const i = idx[dateOfIso(o.createdAt)]; if (i != null) { omzet[i] += o.total; orderCount[i]++; } });
          store.list('payments').filter((p) => p.status === 'confirmed').forEach((p) => { const i = idx[p.date]; if (i != null) masuk[i] += netAmt(p); });
          return { days, omzet, masuk, orders: orderCount };
        })(),
        topProducts: rc.byProduct.slice(0, 5).map((p) => ({ name: p.name, qty: p.qty, value: p.value })),
        statusCount: rc.statusCount,
        payStatus: rc.payStatus,
        recentOrders: orders.slice(0, 6),
        pendingPayments: store.list('payments').filter((p) => p.status === 'pending').sort(byNewest).slice(0, 6).map((p) => paymentView(p)),
        deadlines: listProducts(true).filter((p) => p.status === 'open' && p.deadline).sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 5)
      };
    });

    /* ---------- Products ---------- */
    route('GET', '/admin/products', () => ({ products: listProducts(true) }));
    route('POST', '/admin/products', async (r) => {
      const d = productInput(r.body);
      const image = r.files && r.files.image ? await saveFile('public', r.files.image, 'Foto produk') : null;
      const p = { id: uid('pr'), ...d, image, createdAt: nowIso(), updatedAt: nowIso() };
      store.batch(() => store.put('products', p));
      return { product: productView(p, true) };
    });
    route('PUT', '/admin/products/:id', async (r, prm) => {
      const old = need('products', prm.id, 'Produk');
      const d = productInput(r.body, old);
      for (const v of old.variants || []) {
        const used = activeOrders().some((o) => o.items.some((i) => i.productId === old.id && i.variant === v.name));
        if (used && !d.variants.some((x) => x.name === v.name)) throw new ApiError(422, `Variasi "${v.name}" sudah dipesan member, jadi tidak bisa dihapus. Ubah status produk saja.`);
      }
      let image = old.image;
      if (r.files && r.files.image) { image = await saveFile('public', r.files.image, 'Foto produk'); if (old.image) removeFile(old.image); }
      else if (r.body.removeImage === '1' || r.body.removeImage === true) { if (old.image) removeFile(old.image); image = null; }
      const p = { ...old, ...d, image, updatedAt: nowIso() };
      store.batch(() => store.put('products', p));
      return { product: productView(p, true) };
    });
    route('PATCH', '/admin/products/:id/status', (r, prm) => {
      const old = need('products', prm.id, 'Produk');
      if (!PRODUCT_STATUSES.includes(r.body.status)) throw new ApiError(422, 'Status tidak valid.');
      const p = { ...old, status: r.body.status, updatedAt: nowIso() };
      store.batch(() => store.put('products', p));
      return { product: productView(p, true) };
    });
    route('DELETE', '/admin/products/:id', (r, prm) => {
      const p = need('products', prm.id, 'Produk');
      const used = store.list('orders').filter((o) => o.items.some((i) => i.productId === p.id)).length;
      if (used) throw new ApiError(409, `Produk ini ada di ${used} order. Ubah statusnya menjadi Closed agar data rekap tetap utuh.`);
      store.batch(() => {
        store.remove('products', p.id);
        store.list('expenses').filter((e) => e.productId === p.id).forEach((e) => store.put('expenses', { ...e, productId: null }));
      });
      if (p.image) removeFile(p.image);
      return { ok: true };
    });

    /* ---------- Members ---------- */
    route('GET', '/admin/members', (r) => {
      const q = str(r.query.q, 60).toLowerCase().replace(/^@/, '');
      let rows = store.list('members').map(memberView);
      if (q) rows = rows.filter((m) => m.name.toLowerCase().includes(q) || m.username.toLowerCase().includes(q) || String(m.contact).includes(q));
      if (r.query.filter === 'unpaid') rows = rows.filter((m) => m.totalRemaining > 0);
      const sort = r.query.sort || 'name';
      rows.sort(sort === 'transaction' ? (a, b) => b.totalTransaction - a.totalTransaction : sort === 'remaining' ? (a, b) => b.totalRemaining - a.totalRemaining : sort === 'newest' ? byNewest : (a, b) => a.name.localeCompare(b.name));
      if (r.query.all === '1') return { members: rows };
      return paginate(rows, r.query);
    });
    route('GET', '/admin/members/:id', (r, prm) => {
      const m = need('members', prm.id, 'Member');
      const orders = store.list('orders').filter((o) => o.memberId === m.id).map(orderMoney).sort(byNewest);
      const ids = new Set(orders.map((o) => o.id));
      const payments = store.list('payments').filter((p) => ids.has(p.orderId)).sort((a, b) => b.date.localeCompare(a.date));
      return { member: memberView(m), orders, payments };
    });
    function memberBody(b, existingId) {
      const f = memberFields(b);
      if (Object.keys(f.errors).length) throw new ApiError(422, 'Periksa kembali data member.', f.errors);
      const clash = memberByUsername(f.username);
      if (clash && clash.id !== existingId) throw new ApiError(409, `Username @${f.username} sudah dipakai member lain.`, { username: 'Sudah dipakai' });
      return { name: f.name, username: f.username, contact: f.contact, address: str(b.address, 500), note: str(b.note, 1000) };
    }
    route('POST', '/admin/members', (r) => {
      const m = { id: uid('m'), ...memberBody(r.body), createdAt: nowIso(), updatedAt: nowIso() };
      store.batch(() => store.put('members', m));
      return { member: memberView(m) };
    });
    route('PUT', '/admin/members/:id', (r, prm) => {
      const old = need('members', prm.id, 'Member');
      const m = { ...old, ...memberBody(r.body, old.id), updatedAt: nowIso() };
      store.batch(() => {
        store.put('members', m);
        // keep order snapshots in sync with the member's current details
        store.list('orders').filter((o) => o.memberId === m.id).forEach((o) => store.put('orders', { ...o, memberName: m.name, username: m.username, contact: m.contact }));
      });
      return { member: memberView(m) };
    });
    route('DELETE', '/admin/members/:id', (r, prm) => {
      const m = need('members', prm.id, 'Member');
      const n = store.list('orders').filter((o) => o.memberId === m.id).length;
      if (n) throw new ApiError(409, `Member ini punya ${n} order. Hapus atau pindahkan ordernya terlebih dahulu.`);
      store.batch(() => store.remove('members', m.id));
      return { ok: true };
    });

    /* ---------- Orders ---------- */
    route('GET', '/admin/orders', (r) => {
      const q = r.query;
      const term = str(q.q, 80).toLowerCase().replace(/^@/, '');
      let rows = store.list('orders').map(orderMoney);
      if (term) rows = rows.filter((o) => o.id.toLowerCase().includes(term) || o.memberName.toLowerCase().includes(term) || o.username.toLowerCase().includes(term) || String(o.contact).includes(term) || (o.shipping?.resi || '').toLowerCase().includes(term));
      if (ORDER_STATUSES.includes(q.status)) rows = rows.filter((o) => o.status === q.status);
      if (q.status === 'active') rows = rows.filter((o) => o.status !== 'Cancelled' && o.status !== 'Completed');
      if (['Paid', 'Partial', 'Unpaid'].includes(q.payment)) rows = rows.filter((o) => o.paymentStatus === q.payment && o.status !== 'Cancelled');
      if (q.payment === 'pending') rows = rows.filter((o) => o.pendingPayments > 0);
      if (q.payment === 'unpaid-all') rows = rows.filter((o) => o.status !== 'Cancelled' && o.remaining > 0);
      if (q.payment === 'overpaid') rows = rows.filter((o) => o.overpaid > 0);
      if (q.payment === 'overdue') rows = rows.filter((o) => payDeadlineOf(o, o).overdue);
      if (q.payment === 'refund') rows = rows.filter((o) => paymentsOf(o.id).some((p) => p.type === 'Refund'));
      if (q.batch) rows = rows.filter((o) => o.items.some((i) => (store.get('products', i.productId)?.batch || '') === q.batch));
      if (q.productId) rows = rows.filter((o) => o.items.some((i) => i.productId === q.productId));
      if (q.memberId) rows = rows.filter((o) => o.memberId === q.memberId);
      if (SHIP_STATUSES.includes(q.shipping)) rows = rows.filter((o) => (o.shipping?.status || 'Belum dikirim') === q.shipping);
      if (['waiting', 'sent', 'done'].includes(q.shopee)) rows = rows.filter((o) => o.status !== 'Cancelled' && shopeeInfo(o, o)?.state === q.shopee);
      if (isDate(q.from)) rows = rows.filter((o) => dateOfIso(o.createdAt) >= q.from);
      if (isDate(q.to)) rows = rows.filter((o) => dateOfIso(o.createdAt) <= q.to);
      rows.sort(q.sort === 'oldest' ? (a, b) => -byNewest(a, b) : q.sort === 'remaining' ? (a, b) => b.remaining - a.remaining : byNewest);
      const page = paginate(rows, q);
      page.sumTotal = sum(rows.filter((o) => o.status !== 'Cancelled'), (o) => o.total);
      page.sumRemaining = sum(rows.filter((o) => o.status !== 'Cancelled'), (o) => o.remaining);
      return page;
    });
    route('GET', '/admin/orders/:id', (r, prm) => ({ order: orderView(need('orders', prm.id, 'Order')) }));
    route('GET', '/admin/orders/:id/track', async (r, prm) => ({ live: await liveTrack(need('orders', prm.id, 'Order'), { force: r.query.refresh === '1' }) }));
    route('POST', '/admin/orders', (r) => createOrder(r.body, r.files, { admin: true }));
    route('PUT', '/admin/orders/:id', (r, prm) => {
      const o = need('orders', prm.id, 'Order');
      return store.batch(() => {
        const upd = updateOrder(o, r.body);
        autoPaid(upd);
        store.put('orders', upd);
        return { order: orderView(upd) };
      });
    });
    route('PATCH', '/admin/orders/:id/shopee', (r, prm) => {
      const o = need('orders', prm.id, 'Order');
      const b = r.body; const cur = o.shopee || {};
      const sh = { ...cur };
      if (b.link !== undefined) {
        const link = str(b.link, 500);
        if (link && !/^https:\/\/\S+$/i.test(link)) throw new ApiError(422, 'Link Shopee harus diawali https://', { link: 'Link tidak valid' });
        sh.link = link;
      }
      if (b.note !== undefined) sh.note = str(b.note, 800);
      if (b.orderNo !== undefined) sh.orderNo = str(b.orderNo, 40);
      if (b.done !== undefined) {
        const done = b.done === true || b.done === '1' || b.done === 'true';
        if (done && !sh.link) throw new ApiError(422, 'Isi link checkout Shopee dulu.');
        sh.done = done; sh.at = done ? (cur.done && cur.at) || nowIso() : null; sh.by = done ? (cur.done && cur.by) || 'admin' : '';
      }
      if (!sh.link) { sh.done = false; sh.at = null; sh.by = ''; }
      return store.batch(() => {
        const upd = { ...o, shopee: sh, updatedAt: nowIso() };
        const linkChanged = (sh.link || '') !== (cur.link || '');
        if (sh.link && (linkChanged || (sh.note || '') !== (cur.note || ''))) {
          sh.sentAt = nowIso();
          pushHistory(upd, `${cur.link ? 'Link checkout Shopee diperbarui admin' : 'Link checkout Shopee dari admin sudah tersedia'}${sh.note ? `: ${sh.note}` : ''}`);
        }
        if (!sh.link && cur.link) { sh.sentAt = null; pushHistory(upd, 'Link checkout Shopee ditarik admin'); }
        if (b.done !== undefined && !!cur.done !== !!sh.done) pushHistory(upd, sh.done ? 'Checkout Shopee ditandai selesai oleh admin' : 'Status checkout Shopee dibuka kembali');
        store.put('orders', upd);
        return { order: orderView(upd) };
      });
    });
    route('PATCH', '/admin/orders/:id/shipping', (r, prm) => {
      const o = need('orders', prm.id, 'Order');
      return store.batch(() => { const upd = updateShipping(o, r.body); store.put('orders', upd); return { order: orderView(upd) }; });
    });
    route('DELETE', '/admin/orders/:id', (r, prm) => {
      const o = need('orders', prm.id, 'Order');
      const pays = paymentsOf(o.id);
      store.batch(() => {
        pays.forEach((p) => store.remove('payments', p.id));
        store.remove('orders', o.id);
        store.list('notifications').filter((n) => n.refId === o.id).forEach((n) => store.remove('notifications', n.id));
      });
      pays.forEach((p) => p.proof && removeFile(p.proof));
      if (o.orderProof) removeFile(o.orderProof);
      return { ok: true };
    });

    /* ---------- Payments ---------- */
    route('GET', '/admin/payments', (r) => {
      const q = r.query;
      const term = str(q.q, 80).toLowerCase().replace(/^@/, '');
      let rows = store.list('payments').map((p) => paymentView(p));
      if (term) rows = rows.filter((p) => p.orderId.toLowerCase().includes(term) || p.memberName.toLowerCase().includes(term) || p.username.toLowerCase().includes(term));
      if (PAY_STATUSES.includes(q.status)) rows = rows.filter((p) => p.status === q.status);
      if (PAY_TYPES.includes(q.type)) rows = rows.filter((p) => p.type === q.type);
      if (isDate(q.from)) rows = rows.filter((p) => p.date >= q.from);
      if (isDate(q.to)) rows = rows.filter((p) => p.date <= q.to);
      rows.sort((a, b) => ((b.status === 'pending') - (a.status === 'pending')) || b.date.localeCompare(a.date) || byNewest(a, b));
      const page = paginate(rows, q);
      page.sumConfirmed = sum(rows.filter((p) => p.status === 'confirmed'), netAmt);
      page.pendingCount = rows.filter((p) => p.status === 'pending').length;
      return page;
    });
    route('POST', '/admin/payments', async (r) => {
      const o = need('orders', String(r.body.orderId || '').toUpperCase(), 'Order');
      if (o.status === 'Cancelled') throw new ApiError(422, 'Order ini sudah dibatalkan.');
      const d = paymentInput(r.body, o);
      const status = d.type === 'Refund' || r.body.status !== 'pending' ? 'confirmed' : 'pending';
      const opt = { allow: yes(r.body.allowOverpay), type: d.type };
      if (status === 'confirmed') checkNotOverpay(o, d.amount, null, opt);
      const proof = r.files && r.files.proof ? await saveFile('private', r.files.proof, d.type === 'Refund' ? 'Bukti refund' : 'Bukti pembayaran') : null;
      return store.batch(() => {
        if (status === 'confirmed') checkNotOverpay(o, d.amount, null, opt);
        const p = { id: uid('p'), orderId: o.id, memberId: o.memberId, ...d, proof, status, source: 'admin', createdAt: nowIso(), updatedAt: nowIso() };
        store.put('payments', p);
        const upd = { ...o };
        pushHistory(upd, d.type === 'Refund' ? `Refund ${cur(d.amount)} dikembalikan ke member${d.method ? ` (${d.method})` : ''}${d.note ? `: ${d.note}` : ''}` : `Pembayaran ${d.type} ${cur(d.amount)} dicatat${orderMoney({ ...o }).paid + d.amount > o.total ? ' (lebih bayar)' : ''}`);
        autoPaid(upd);
        upd.updatedAt = nowIso();
        store.put('orders', upd);
        return { payment: paymentView(p), order: orderView(upd) };
      });
    });
    route('PUT', '/admin/payments/:id', async (r, prm) => {
      const old = need('payments', prm.id, 'Pembayaran');
      const o = need('orders', old.orderId, 'Order');
      const d = paymentInput(r.body, o, { existing: old });
      if ((old.type === 'Refund') !== (d.type === 'Refund')) throw new ApiError(422, 'Jenis refund tidak bisa diubah menjadi pembayaran (atau sebaliknya). Hapus lalu catat ulang.');
      if (old.status === 'confirmed') checkNotOverpay(o, d.amount, old.id, { allow: yes(r.body.allowOverpay), type: d.type });
      let proof = old.proof;
      if (r.files && r.files.proof) { proof = await saveFile('private', r.files.proof, 'Bukti pembayaran'); if (old.proof) removeFile(old.proof); }
      return store.batch(() => {
        const p = { ...old, ...d, proof, updatedAt: nowIso() };
        store.put('payments', p);
        const upd = { ...o };
        if (p.amount !== old.amount) pushHistory(upd, `Nominal pembayaran diubah menjadi ${cur(p.amount)}`);
        autoPaid(upd);
        store.put('orders', upd);
        return { payment: paymentView(p), order: orderView(upd) };
      });
    });
    route('PATCH', '/admin/payments/:id/status', (r, prm) => {
      const old = need('payments', prm.id, 'Pembayaran');
      const o = need('orders', old.orderId, 'Order');
      const status = r.body.status;
      if (!PAY_STATUSES.includes(status)) throw new ApiError(422, 'Status pembayaran tidak valid.');
      if (old.type === 'Refund' && status !== 'confirmed') throw new ApiError(422, 'Refund selalu tercatat sebagai terkonfirmasi. Hapus catatannya jika salah.');
      if (status === 'confirmed' && old.status !== 'confirmed') checkNotOverpay(o, old.amount, old.id, { allow: yes(r.body.allowOverpay), type: old.type });
      return store.batch(() => {
        const p = { ...old, status, rejectReason: status === 'rejected' ? str(r.body.reason, 300) : '', updatedAt: nowIso() };
        store.put('payments', p);
        const upd = { ...o };
        if (status !== old.status) {
          pushHistory(upd, status === 'confirmed' ? `Pembayaran ${p.type} ${cur(p.amount)} dikonfirmasi`
            : status === 'rejected' ? `Pembayaran ${cur(p.amount)} ditolak${p.rejectReason ? `: ${p.rejectReason}` : ''}` : 'Pembayaran dikembalikan ke status menunggu');
        }
        autoPaid(upd);
        upd.updatedAt = nowIso();
        store.put('orders', upd);
        store.list('notifications').filter((n) => n.type === 'payment' && n.refId === o.id && !n.read).forEach((n) => store.put('notifications', { ...n, read: true }));
        return { payment: paymentView(p), order: orderView(upd) };
      });
    });
    route('DELETE', '/admin/payments/:id', (r, prm) => {
      const p = need('payments', prm.id, 'Pembayaran');
      const o = store.get('orders', p.orderId);
      store.batch(() => {
        store.remove('payments', p.id);
        if (o) { const upd = { ...o }; pushHistory(upd, `Catatan pembayaran ${cur(p.amount)} dihapus`); store.put('orders', upd); }
      });
      if (p.proof) removeFile(p.proof);
      return { ok: true };
    });

    /* ---------- Expenses ---------- */
    function expenseInput(b) {
      const date = str(b.date, 10) || today();
      if (!isDate(date)) throw new ApiError(422, 'Tanggal tidak valid.', { date: 'Tanggal tidak valid' });
      const category = EXPENSE_CATS.includes(b.category) ? b.category : null;
      if (!category) throw new ApiError(422, 'Pilih kategori pengeluaran.', { category: 'Pilih kategori' });
      const amount = money(b.amount, 'Nominal', { required: true, min: 1 });
      const productId = b.productId && store.get('products', b.productId) ? b.productId : null;
      return { date, category, amount, productId, note: str(b.note, 500) };
    }
    route('GET', '/admin/expenses', () => ({ expenses: store.list('expenses').sort((a, b) => b.date.localeCompare(a.date)) }));
    route('POST', '/admin/expenses', (r) => { const e = { id: uid('e'), ...expenseInput(r.body), createdAt: nowIso() }; store.batch(() => store.put('expenses', e)); return { expense: e }; });
    route('PUT', '/admin/expenses/:id', (r, prm) => { const old = need('expenses', prm.id, 'Pengeluaran'); const e = { ...old, ...expenseInput(r.body) }; store.batch(() => store.put('expenses', e)); return { expense: e }; });
    route('DELETE', '/admin/expenses/:id', (r, prm) => { need('expenses', prm.id, 'Pengeluaran'); store.batch(() => store.remove('expenses', decodeURIComponent(prm.id))); return { ok: true }; });

    /* ---------- Vouchers ---------- */
    route('GET', '/admin/vouchers', () => ({ vouchers: store.list('vouchers').map(voucherView).sort(byNewest) }));
    route('POST', '/admin/vouchers', (r) => { const v = { id: uid('v'), ...voucherInput(r.body), createdAt: nowIso() }; store.batch(() => store.put('vouchers', v)); return { voucher: voucherView(v) }; });
    route('PUT', '/admin/vouchers/:id', (r, prm) => {
      const old = need('vouchers', prm.id, 'Voucher');
      const d = voucherInput(r.body, old.id);
      if (d.code !== old.code && voucherUses(old.code).length) throw new ApiError(409, 'Kode voucher yang sudah dipakai tidak bisa diganti. Buat voucher baru saja.');
      const v = { ...old, ...d }; store.batch(() => store.put('vouchers', v)); return { voucher: voucherView(v) };
    });
    route('DELETE', '/admin/vouchers/:id', (r, prm) => {
      const v = need('vouchers', prm.id, 'Voucher');
      if (voucherUses(v.code).length) throw new ApiError(409, 'Voucher ini sudah dipakai di order. Nonaktifkan saja supaya rekap tetap rapi.');
      store.batch(() => store.remove('vouchers', v.id)); return { ok: true };
    });

    /* ---------- Testimonials ---------- */
    route('GET', '/admin/testimonials', () => ({
      testimonials: store.list('testimonials').sort(byNewest).map((t) => ({ ...t, products: testimonialPublic(t).products }))
    }));
    route('PATCH', '/admin/testimonials/:id', (r, prm) => {
      const t = need('testimonials', prm.id, 'Testimoni');
      if (!['approved', 'hidden', 'pending'].includes(r.body.status)) throw new ApiError(422, 'Status tidak valid.');
      const u = { ...t, status: r.body.status }; store.batch(() => store.put('testimonials', u)); return { testimonial: u };
    });
    route('DELETE', '/admin/testimonials/:id', (r, prm) => {
      const t = need('testimonials', prm.id, 'Testimoni');
      store.batch(() => store.remove('testimonials', t.id)); if (t.photo) removeFile(t.photo); return { ok: true };
    });

    /* ---------- Payment reminders ---------- */
    route('GET', '/admin/reminders', (r) => {
      let rows = store.list('orders').map(orderMoney).filter((o) => o.status !== 'Cancelled' && o.remaining > 0);
      if (r.query.productId) rows = rows.filter((o) => o.items.some((i) => i.productId === r.query.productId));
      if (r.query.only === 'notReminded') rows = rows.filter((o) => !o.lastReminderAt);
      rows.sort((a, b) => String(a.lastReminderAt || '').localeCompare(String(b.lastReminderAt || '')) || b.remaining - a.remaining);
      return { orders: rows, template: settings().reminderTemplate, goName: settings().goName, totalRemaining: sum(rows, (o) => o.remaining) };
    });
    route('POST', '/admin/orders/:id/reminded', (r, prm) => {
      const o = need('orders', prm.id, 'Order');
      const u = { ...o, lastReminderAt: nowIso() }; pushHistory(u, 'Pengingat tagihan dikirim via WhatsApp');
      store.batch(() => store.put('orders', u)); return { ok: true, lastReminderAt: u.lastReminderAt };
    });

    /* ---------- Waiting list ---------- */
    const WAIT_STATUSES = ['waiting', 'contacted', 'converted', 'cancelled'];
    route('POST', '/public/waitlist', (r) => {
      const b = r.body;
      const f = memberFields(b);
      if (Object.keys(f.errors).length) throw new ApiError(422, 'Periksa kembali data yang ditandai.', f.errors);
      const p = need('products', str(b.productId, 60), 'Produk');
      const view = productView(p, true);
      if (view.status === 'open') throw new ApiError(422, `${p.name} masih bisa dipesan langsung lewat form order.`);
      let variant = str(b.variant, 60);
      if (p.variants && p.variants.length) { if (!p.variants.some((v) => v.name === variant)) throw new ApiError(422, 'Pilih variasi.', { variant: 'Pilih variasi' }); } else variant = '';
      const qty = Number(b.qty || 1);
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new ApiError(422, 'Jumlah tidak valid.', { qty: 'Jumlah 1–99' });
      const dup = store.list('waitlist').find((w) => w.productId === p.id && w.variant === variant && w.username.toLowerCase() === f.username.toLowerCase() && w.status === 'waiting');
      if (dup) throw new ApiError(409, 'Kamu sudah ada di waiting list produk ini ♡');
      const w = { id: uid('w'), productId: p.id, productName: p.name, variant, qty, name: f.name, username: f.username, contact: f.contact, note: str(b.note, 300), status: 'waiting', orderId: '', createdAt: nowIso() };
      store.batch(() => { store.put('waitlist', w); notify('waitlist', `${f.name} masuk waiting list ${p.name}${variant ? ` (${variant})` : ''} ×${qty}`, w.id); });
      const position = store.list('waitlist').filter((x) => x.productId === p.id && x.status === 'waiting' && x.createdAt <= w.createdAt).length;
      return { ok: true, position };
    }, 'public');
    route('GET', '/admin/waitlist', (r) => {
      let rows = store.list('waitlist');
      if (r.query.productId) rows = rows.filter((w) => w.productId === r.query.productId);
      if (WAIT_STATUSES.includes(r.query.status)) rows = rows.filter((w) => w.status === r.query.status);
      rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return { waitlist: rows.map((w) => ({ ...w, productName: store.get('products', w.productId)?.name || w.productName })), waiting: store.list('waitlist').filter((w) => w.status === 'waiting').length };
    });
    route('PATCH', '/admin/waitlist/:id', (r, prm) => {
      const w = need('waitlist', prm.id, 'Waiting list');
      if (!WAIT_STATUSES.includes(r.body.status)) throw new ApiError(422, 'Status tidak valid.');
      const u = { ...w, status: r.body.status }; store.batch(() => store.put('waitlist', u)); return { entry: u };
    });
    route('DELETE', '/admin/waitlist/:id', (r, prm) => { const w = need('waitlist', prm.id, 'Waiting list'); store.batch(() => store.remove('waitlist', w.id)); return { ok: true }; });
    route('POST', '/admin/waitlist/:id/convert', async (r, prm) => {
      const w = need('waitlist', prm.id, 'Waiting list');
      if (w.status === 'converted') throw new ApiError(409, `Sudah dijadikan order ${w.orderId}.`);
      const res = await createOrder({ name: w.name, username: w.username, contact: w.contact, items: [{ productId: w.productId, variant: w.variant, qty: w.qty }], note: w.note, adminNote: 'Dari waiting list' }, null, { admin: true });
      store.batch(() => store.put('waitlist', { ...w, status: 'converted', orderId: res.order.id }));
      return res;
    });

    /* ---------- Suppliers & purchases ---------- */
    function supplierInput(b) {
      const name = str(b.name, 80);
      if (!name) throw new ApiError(422, 'Nama supplier wajib diisi.', { name: 'Wajib diisi' });
      return { name, contact: str(b.contact, 120), note: str(b.note, 1000) };
    }
    function purchaseView(x) {
      const remaining = Math.max(0, x.total - (x.paid || 0));
      return { ...x, remaining, payStatus: remaining <= 0 ? 'Lunas' : x.paid > 0 ? 'Sebagian' : 'Belum bayar',
        supplierName: store.get('suppliers', x.supplierId)?.name || '(supplier dihapus)', productName: x.productId ? (store.get('products', x.productId)?.name || '(produk dihapus)') : '' };
    }
    function purchaseInput(b) {
      const supplierId = str(b.supplierId, 60);
      if (!store.get('suppliers', supplierId)) throw new ApiError(422, 'Pilih supplier.', { supplierId: 'Pilih supplier' });
      const date = str(b.date, 10) || today();
      if (!isDate(date)) throw new ApiError(422, 'Tanggal tidak valid.', { date: 'Tanggal tidak valid' });
      const productId = b.productId && store.get('products', b.productId) ? b.productId : null;
      const description = str(b.description, 200);
      if (!productId && !description) throw new ApiError(422, 'Pilih produk atau tulis keterangan barang.', { description: 'Wajib diisi jika tanpa produk' });
      const qty = intOrNull(b.qty, 'Jumlah') || 0;
      const unitCost = money(b.unitCost, 'Harga modal per item');
      const total = b.total !== undefined && String(b.total).trim() !== '' ? money(b.total, 'Total') : qty * unitCost;
      if (total <= 0) throw new ApiError(422, 'Isi jumlah & harga modal, atau total pembelian.', { total: 'Wajib diisi' });
      const paid = money(b.paid, 'Sudah dibayar');
      if (paid > total) throw new ApiError(422, 'Pembayaran ke supplier melebihi total.', { paid: 'Melebihi total' });
      return { supplierId, productId, description, date, qty, unitCost, total, paid, note: str(b.note, 500) };
    }
    route('GET', '/admin/suppliers', () => ({
      suppliers: store.list('suppliers').map((sp) => {
        const ps = store.list('purchases').filter((x) => x.supplierId === sp.id);
        const products = [...new Set(ps.filter((x) => x.productId).map((x) => store.get('products', x.productId)?.name).filter(Boolean))];
        return { ...sp, purchases: ps.length, qty: sum(ps, (x) => x.qty || 0), total: sum(ps, (x) => x.total), paid: sum(ps, (x) => x.paid || 0), remaining: sum(ps, (x) => Math.max(0, x.total - (x.paid || 0))), products };
      }).sort((a, b) => a.name.localeCompare(b.name))
    }));
    route('POST', '/admin/suppliers', (r) => { const sp = { id: uid('s'), ...supplierInput(r.body), createdAt: nowIso() }; store.batch(() => store.put('suppliers', sp)); return { supplier: sp }; });
    route('PUT', '/admin/suppliers/:id', (r, prm) => { const old = need('suppliers', prm.id, 'Supplier'); const sp = { ...old, ...supplierInput(r.body) }; store.batch(() => store.put('suppliers', sp)); return { supplier: sp }; });
    route('DELETE', '/admin/suppliers/:id', (r, prm) => {
      const sp = need('suppliers', prm.id, 'Supplier');
      if (store.list('purchases').some((x) => x.supplierId === sp.id)) throw new ApiError(409, 'Supplier ini masih punya catatan pembelian. Hapus pembeliannya dulu.');
      store.batch(() => store.remove('suppliers', sp.id)); return { ok: true };
    });
    route('GET', '/admin/purchases', (r) => {
      let rows = store.list('purchases').map(purchaseView);
      if (r.query.supplierId) rows = rows.filter((x) => x.supplierId === r.query.supplierId);
      if (r.query.productId) rows = rows.filter((x) => x.productId === r.query.productId);
      if (['Lunas', 'Sebagian', 'Belum bayar'].includes(r.query.payStatus)) rows = rows.filter((x) => x.payStatus === r.query.payStatus);
      rows.sort((a, b) => b.date.localeCompare(a.date) || byNewest(a, b));
      return { purchases: rows, total: sum(rows, (x) => x.total), paid: sum(rows, (x) => x.paid), remaining: sum(rows, (x) => x.remaining) };
    });
    route('POST', '/admin/purchases', (r) => { const x = { id: uid('pu'), ...purchaseInput(r.body), createdAt: nowIso() }; store.batch(() => store.put('purchases', x)); return { purchase: purchaseView(x) }; });
    route('PUT', '/admin/purchases/:id', (r, prm) => { const old = need('purchases', prm.id, 'Pembelian'); const x = { ...old, ...purchaseInput(r.body) }; store.batch(() => store.put('purchases', x)); return { purchase: purchaseView(x) }; });
    route('DELETE', '/admin/purchases/:id', (r, prm) => { need('purchases', prm.id, 'Pembelian'); store.batch(() => store.remove('purchases', decodeURIComponent(prm.id))); return { ok: true }; });

    /* ---------- Backup & restore ---------- */
    const BACKUP_COLLECTIONS = ['settings', 'products', 'members', 'orders', 'payments', 'expenses', 'notifications', 'vouchers', 'testimonials', 'waitlist', 'suppliers', 'purchases'];
    route('GET', '/admin/backup', () => ({
      app: 'go-manager', version: 1, exportedAt: nowIso(),
      data: Object.fromEntries(BACKUP_COLLECTIONS.map((c) => [c, store.list(c).map((d) => (c === 'settings' ? (({ trackingKey, ...rest }) => rest)(d) : d))]))
    }));
    route('POST', '/admin/restore', (r) => {
      let raw = r.body.backup;
      if (r.files && r.files.backup) raw = new TextDecoder().decode(r.files.backup.data);
      let bk;
      try { bk = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw new ApiError(422, 'File backup tidak bisa dibaca (bukan JSON).'); }
      if (!bk || bk.app !== 'go-manager' || !bk.data || typeof bk.data !== 'object') throw new ApiError(422, 'Ini bukan file backup GO Manager.');
      for (const c of BACKUP_COLLECTIONS) if (bk.data[c] !== undefined && !Array.isArray(bk.data[c])) throw new ApiError(422, `Bagian "${c}" di file backup rusak.`);
      if (!Array.isArray(bk.data.orders) || !Array.isArray(bk.data.products)) throw new ApiError(422, 'File backup tidak lengkap (orders/products tidak ada).');
      const keepKey = settings().trackingKey || '';
      const counts = {};
      store.batch(() => {
        for (const c of BACKUP_COLLECTIONS) {
          if (bk.data[c] === undefined) continue;
          store.list(c).forEach((d) => store.remove(c, d.id));
          bk.data[c].filter((d) => d && d.id).forEach((d) => store.put(c, c === 'settings' ? { ...d, trackingKey: keepKey } : d));
          counts[c] = bk.data[c].length;
        }
      });
      return { ok: true, counts };
    });

    /* ---------- Recap ---------- */
    route('GET', '/admin/recap', (r) => recap(r.query));

    /* ---------- Notifications ---------- */
    route('GET', '/admin/notifications', () => {
      const all = store.list('notifications').sort(byNewest);
      return { unread: all.filter((n) => !n.read).length, items: all.slice(0, 20), latest: all[0] ? all[0].createdAt : null, waitlist: store.list('waitlist').filter((w) => w.status === 'waiting').length };
    });
    route('POST', '/admin/notifications/read', (r) => {
      store.batch(() => store.list('notifications').filter((n) => !n.read && (!r.body.id || n.id === r.body.id)).forEach((n) => store.put('notifications', { ...n, read: true })));
      return { ok: true };
    });

    /* ---------- Settings ---------- */
    route('GET', '/admin/settings', () => ({ settings: adminSettings(), couriers: COURIERS, trackingSupported: !!trackShipment }));
    route('PUT', '/admin/settings', async (r) => {
      const b = r.body;
      const cur = settings();
      const goName = str(b.goName ?? cur.goName, 80);
      if (!goName) throw new ApiError(422, 'Nama GO wajib diisi.', { goName: 'Wajib diisi' });
      const contact = normPhone(b.contact ?? cur.contact);
      if (!contact) throw new ApiError(422, 'Nomor WhatsApp admin tidak valid.', { contact: 'Nomor tidak valid' });
      const prefix = str(b.orderPrefix ?? cur.orderPrefix, 6).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (!prefix) throw new ApiError(422, 'Prefix Order ID wajib diisi (huruf/angka).', { orderPrefix: 'Wajib diisi' });
      const imgField = async (key, label) => {
        const cap = key[0].toUpperCase() + key.slice(1);
        if (r.files && r.files[key]) { const url = await saveFile('public', r.files[key], label); if (cur[key]) removeFile(cur[key]); return url; }
        if (b['remove' + cap] === '1') { if (cur[key]) removeFile(cur[key]); return null; }
        return cur[key] ?? null;
      };
      const logo = await imgField('logo', 'Logo');
      const logoWide = await imgField('logoWide', 'Logo panjang');
      const qris = await imgField('qris', 'Gambar QRIS');
      let banner = cur.banner;
      if (r.files && r.files.banner) { banner = await saveFile('public', r.files.banner, 'Banner'); if (cur.banner) removeFile(cur.banner); }
      else if (b.removeBanner === '1') { if (cur.banner) removeFile(cur.banner); banner = null; }
      const next = {
        id: 'main', goName, contact, orderPrefix: prefix, banner, logo, logoWide, qris,
        tagline: str(b.tagline ?? cur.tagline, 160), description: str(b.description ?? cur.description, 3000),
        instagram: str(b.instagram ?? cur.instagram, 40).replace(/^@+/, ''),
        paymentInfo: str(b.paymentInfo ?? cur.paymentInfo, 2000), terms: str(b.terms ?? cur.terms, 3000),
        trackingKey: b.removeTrackingKey === '1' ? '' : (str(b.trackingKey, 200) || cur.trackingKey || ''),
        announcement: (() => {
          if (b.announcement === undefined) return cur.announcement;
          const a = parseJsonField(b.announcement, {});
          const cd = str(a.countdownTo, 16);
          if (cd && Number.isNaN(Date.parse(cd))) throw new ApiError(422, 'Tanggal hitung mundur tidak valid.');
          return { enabled: !!a.enabled, title: str(a.title, 120), text: str(a.text, 600), countdownTo: cd, countdownLabel: str(a.countdownLabel, 60) };
        })(),
        faq: (() => {
          if (b.faq === undefined) return cur.faq;
          const list = parseJsonField(b.faq, []);
          if (!Array.isArray(list)) throw new ApiError(422, 'FAQ tidak valid.');
          return list.slice(0, 40).map((f) => ({ q: str(f && f.q, 200), a: str(f && f.a, 1500) })).filter((f) => f.q && f.a);
        })(),
        reminderTemplate: b.reminderTemplate !== undefined ? (str(b.reminderTemplate, 1500) || DEFAULT_SETTINGS.reminderTemplate) : cur.reminderTemplate,
        shopeeNoteDefault: b.shopeeNoteDefault !== undefined ? (str(b.shopeeNoteDefault, 500) || DEFAULT_SETTINGS.shopeeNoteDefault) : (cur.shopeeNoteDefault || DEFAULT_SETTINGS.shopeeNoteDefault),
        shopeeTemplate: b.shopeeTemplate !== undefined ? (str(b.shopeeTemplate, 1500) || DEFAULT_SETTINGS.shopeeTemplate) : (cur.shopeeTemplate || DEFAULT_SETTINGS.shopeeTemplate),
        currency: b.currency !== undefined ? (CURRENCIES[b.currency] ? b.currency : (() => { throw new ApiError(422, 'Mata uang tidak dikenal.'); })()) : (cur.currency || 'IDR'),
        theme: (() => {
          const t0 = cur.theme || DEFAULT_SETTINGS.theme;
          if (b.themeColor === undefined && b.themeFont === undefined) return t0;
          const color = b.themeColor !== undefined ? str(b.themeColor, 7) : t0.color;
          if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new ApiError(422, 'Warna harus format hex, contoh #6E2139.', { themeColor: 'Format #RRGGBB' });
          const font = b.themeFont !== undefined ? str(b.themeFont, 40) : t0.font;
          if (!THEME_FONTS.includes(font)) throw new ApiError(422, 'Font tidak tersedia.');
          return { color: color.toUpperCase(), font };
        })(),
        adminProfile: (() => {
          const p0 = cur.adminProfile || DEFAULT_SETTINGS.adminProfile;
          if (b.profile === undefined) return p0;
          const pr = parseJsonField(b.profile, {});
          const email = str(pr.email, 120);
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(422, 'Format email tidak valid.', { email: 'Email tidak valid' });
          return { displayName: str(pr.displayName, 60) || 'Admin', contact: str(pr.contact, 30), email };
        })()
      };
      if (next.trackingKey !== cur.trackingKey) trackCache.clear();
      store.batch(() => store.put('settings', next));
      return { settings: adminSettings() };
    });

    /* ------------------------------------------------------------ */
    async function handle(req) {
      const r = routes.find((x) => x.method === req.method && x.re.test(req.path));
      if (!r) throw new ApiError(404, 'Halaman tidak ditemukan.');
      if (r.access === 'admin' && !req.admin) throw new ApiError(401, 'Silakan login sebagai admin.');
      const m = r.re.exec(req.path);
      const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
      return r.fn({ body: req.body || {}, files: req.files || {}, query: req.query || {} }, params);
    }

    return { handle, recap, settings };
  }

  return { createCore, ApiError, COURIERS, courierCode, ORDER_STATUSES, SHIP_STATUSES, PAY_TYPES, EXPENSE_CATS, PRODUCT_STATUSES, DEFAULT_SETTINGS };
});
