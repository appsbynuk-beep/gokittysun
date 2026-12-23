'use strict';
/**
 * End-to-end API test. Start a fresh server first, e.g.
 *   DATA_DIR=/tmp/go-test ADMIN_PASSWORD=testpass123 PORT=3700 npm start
 *   BASE=http://localhost:3700 ADMIN_PASSWORD=testpass123 npm test
 */
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://localhost:3000';
const PASS = process.env.ADMIN_PASSWORD || 'testpass123';
let cookie = '';
let passed = 0;

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function call(method, path, body, { form = false, admin = true, expect = 200 } = {}) {
  const headers = { 'X-Requested-With': 'go-manager' };
  if (admin && cookie) headers.Cookie = cookie;
  let payload;
  if (form) {
    payload = new FormData();
    for (const [k, v] of Object.entries(body)) {
      if (v instanceof Blob) payload.append(k, v, k + '.png'); else payload.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
  } else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  const set = res.headers.get('set-cookie');
  if (set && set.startsWith('gom_session=')) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (res.status !== expect) throw new Error(`${method} ${path} → ${res.status} (expected ${expect}): ${JSON.stringify(data)}`);
  return data;
}
const ok = (name) => { passed++; console.log('  ✓', name); };

(async () => {
  // access control
  await call('GET', '/api/admin/dashboard', undefined, { admin: false, expect: 401 }); ok('admin API blocked without login');
  await call('POST', '/api/admin/login', { username: 'admin', password: 'wrong' }, { expect: 401 }); ok('wrong password rejected');
  await call('POST', '/api/admin/login', { username: 'admin', password: PASS }); ok('admin login');
  const noCsrf = await fetch(BASE + '/api/admin/expenses', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(noCsrf.status, 403); ok('CSRF header required for admin writes');

  // products
  const img = new Blob([PNG], { type: 'image/png' });
  const { product: p1 } = await call('POST', '/api/admin/products', { name: 'Photocard Set', price: 50000, costPrice: 30000, quota: 10, variants: [{ name: 'Ver A' }, { name: 'Ver B', price: 55000 }], deadline: '2099-12-31', status: 'open', image: img }, { form: true });
  assert.ok(p1.image.startsWith('/files/public/')); ok('create product with image + variants');
  const { product: p2 } = await call('POST', '/api/admin/products', { name: 'Keychain', price: 20000, costPrice: 8000, status: 'open' });
  await call('POST', '/api/admin/products', { name: 'Old item', price: 10000, deadline: '2000-01-01', status: 'open' });
  await call('POST', '/api/admin/products', { name: '', price: 1 }, { expect: 422 }); ok('product validation');
  const pub = await call('GET', '/api/public/go', undefined, { admin: false });
  assert.equal(pub.products.find((x) => x.name === 'Old item').status, 'closed'); ok('deadline auto-closes product');
  assert.equal(pub.products[0].costPrice, undefined); ok('public page hides cost price');

  // public order
  const bad = await call('POST', '/api/public/orders', { name: 'A', username: 'x y', contact: '123', items: [] }, { admin: false, expect: 422 });
  assert.ok(bad.fields.name && bad.fields.username && bad.fields.contact); ok('order form validation');
  await call('POST', '/api/public/orders', { name: 'Nadia', username: 'nadia', contact: '081234561111', items: [{ productId: p1.id, qty: 1 }] }, { admin: false, expect: 422 }); ok('variant required');
  await call('POST', '/api/public/orders', { name: 'Nadia', username: 'nadia', contact: '081234561111', items: [{ productId: p1.id, variant: 'Ver A', qty: 11 }] }, { admin: false, expect: 422 }); ok('quota enforced');
  const { order: o1 } = await call('POST', '/api/public/orders', {
    name: 'Nadia', username: '@Nadia', contact: '+62 812-3456-1111',
    items: [{ productId: p1.id, variant: 'Ver A', qty: 2 }, { productId: p1.id, variant: 'Ver B', qty: 1 }, { productId: p2.id, qty: 1 }],
    orderLink: 'https://example.com/form', orderProof: img
  }, { form: true, admin: false });
  assert.equal(o1.total, 50000 * 2 + 55000 + 20000); assert.equal(o1.paymentStatus, 'Unpaid'); assert.equal(o1.items[0].cost, undefined);
  assert.match(o1.id, /^GO-\d{6}-[A-Z2-9]{4}$/); ok(`public order created ${o1.id}, total ${o1.total}`);
  const { order: o2 } = await call('POST', '/api/public/orders', { name: 'Mochi', username: 'mochi', contact: '085700002222', items: [{ productId: p2.id, qty: 3 }] }, { admin: false });

  // notifications
  const notes = await call('GET', '/api/admin/notifications');
  assert.equal(notes.unread, 2); ok('new order notifications');

  // member check & payment
  await call('POST', '/api/public/check', { orderId: o1.id, last4: '0000' }, { admin: false, expect: 404 }); ok('check needs right phone digits');
  const chk = await call('POST', '/api/public/check', { orderId: o1.id.toLowerCase(), last4: '1111' }, { admin: false });
  assert.equal(chk.order.remaining, 175000); ok('member can check order');
  await call('POST', '/api/public/payments', { orderId: o1.id, last4: '1111', amount: 999999, type: 'DP', proof: img }, { form: true, admin: false, expect: 422 }); ok('member cannot overpay');
  await call('POST', '/api/public/payments', { orderId: o1.id, last4: '1111', amount: 100000, type: 'DP' }, { form: true, admin: false, expect: 422 }); ok('member payment needs proof');
  await call('POST', '/api/public/payments', { orderId: o1.id, last4: '1111', amount: 100000, type: 'DP', date: '2026-12-10', proof: img }, { form: true, admin: false });
  const pays = await call('GET', '/api/admin/payments?status=pending');
  assert.equal(pays.rows.length, 1); ok('member payment waits for confirmation');
  let { order: after } = await call('PATCH', `/api/admin/payments/${pays.rows[0].id}/status`, { status: 'confirmed' });
  assert.equal(after.paid, 100000); assert.equal(after.remaining, 75000); assert.equal(after.paymentStatus, 'Partial'); ok('confirm DP → Partial, remaining 75.000');
  await call('POST', '/api/admin/payments', { orderId: o1.id, amount: 80000, type: 'Pelunasan' }, { expect: 422 }); ok('admin cannot overpay');
  ({ order: after } = await call('POST', '/api/admin/payments', { orderId: o1.id, amount: 75000, type: 'Pelunasan', date: '2026-12-15', method: 'BCA' }));
  assert.equal(after.paymentStatus, 'Paid'); assert.equal(after.status, 'Paid'); ok('pelunasan → Paid + status auto Paid');

  // admin order + edit
  const { order: o3 } = await call('POST', '/api/admin/orders', { name: 'Rara', username: 'rara', contact: '087800003333', items: [{ productId: p2.id, qty: 2 }], shippingFee: 15000, extraFee: 5000, status: 'Confirmed' });
  assert.equal(o3.total, 60000); ok('admin order with ongkir + biaya tambahan');
  const { order: o3b } = await call('PUT', `/api/admin/orders/${o3.id}`, { items: [{ productId: p2.id, qty: 4 }], shippingFee: 10000 });
  assert.equal(o3b.total, 4 * 20000 + 10000 + 5000); ok('edit order recalculates total');
  await call('PUT', `/api/admin/orders/${o2.id}`, { status: 'Cancelled' });
  const { order: o3c } = await call('PATCH', `/api/admin/orders/${o3.id}/shipping`, { courier: 'JNE', resi: 'JNE123', status: 'Dikirim', eta: '2026-12-30' });
  assert.equal(o3c.status, 'Shipped'); assert.ok(o3c.history.some((h) => h.text.includes('JNE123'))); ok('shipping update → order Shipped + tracking history');

  // members
  const mem = await call('GET', '/api/admin/members?q=nadia');
  assert.equal(mem.rows.length, 1); assert.equal(mem.rows[0].totalPaid, 175000); assert.equal(mem.rows[0].totalRemaining, 0); ok('member auto-created with totals');
  await call('DELETE', `/api/admin/members/${mem.rows[0].id}`, undefined, { expect: 409 }); ok('member with orders protected from delete');
  await call('DELETE', `/api/admin/products/${p1.id}`, undefined, { expect: 409 }); ok('product with orders protected from delete');

  // expenses + recap
  await call('POST', '/api/admin/expenses', { date: '2026-12-12', category: 'Ongkir internasional', amount: 30000, productId: p1.id });
  await call('POST', '/api/admin/expenses', { date: '2026-12-12', category: 'Biaya tambahan', amount: 10000, note: 'Packing' });
  const rc = await call('GET', '/api/admin/recap');
  const s = rc.summary;
  // active orders: o1 (175000), o3 (95000); o2 cancelled
  assert.equal(s.orders, 2); assert.equal(s.cancelled, 1);
  assert.equal(s.transaksi, 175000 + 95000);
  assert.equal(s.pemasukan, 175000);
  assert.equal(s.belumLunas, 95000);
  const modal = 2 * 30000 + 30000 + 8000 + 4 * 8000; // cost snapshots
  assert.equal(s.modal, modal);
  assert.equal(s.totalPengeluaran, modal + 30000 + 10000);
  assert.equal(s.profitBersih, 175000 - (modal + 40000));
  assert.equal(s.estimasiProfit, 270000 - (modal + 40000));
  ok(`recap numbers correct (profit bersih ${s.profitBersih}, estimasi ${s.estimasiProfit})`);
  const pc = rc.byProduct.find((x) => x.productId === p1.id);
  assert.equal(pc.qty, 3); assert.equal(pc.value, 155000); assert.equal(pc.expenses, 30000); ok('recap per product');
  const rcP = await call('GET', `/api/admin/recap?productId=${p1.id}`);
  assert.equal(rcP.summary.transaksi, 155000); assert.equal(rcP.summary.pemasukan, Math.round(175000 * 155000 / 175000)); ok('recap filtered by product');
  const rcM = await call('GET', '/api/admin/recap?month=2026-11');
  assert.equal(rcM.summary.pemasukan, 0); ok('recap filtered by month');
  assert.ok(rc.monthly.length >= 1); ok('monthly summary');

  // dashboard & lists
  const d = await call('GET', '/api/admin/dashboard');
  assert.equal(d.totals.members, 3); assert.equal(d.totals.products, 3); assert.equal(d.totals.pemasukan, 175000); ok('dashboard totals');
  const list = await call('GET', '/api/admin/orders?payment=Unpaid');
  assert.equal(list.rows.length, 1); assert.equal(list.rows[0].id, o3.id); ok('order filter by payment status');
  const pg = await call('GET', '/api/admin/orders?pageSize=5&page=1');
  assert.equal(pg.total, 3); ok('pagination');

  // vouchers
  await call('POST', '/api/admin/vouchers', { code: 'x', type: 'amount', value: 1000 }, { expect: 422 }); ok('voucher code validation');
  await call('POST', '/api/admin/vouchers', { code: 'HEMAT10', type: 'percent', value: 10, maxDiscount: 15000, minOrder: 50000, quota: 2, oncePerMember: true });
  await call('POST', '/api/admin/vouchers', { code: 'POTONG5K', type: 'amount', value: 5000 });
  await call('POST', '/api/admin/vouchers', { code: 'LAMA', type: 'amount', value: 5000, endDate: '2000-01-01' });
  const vchk = await call('POST', '/api/public/voucher', { code: 'hemat10', items: [{ productId: p2.id, qty: 3 }], username: 'vee' }, { admin: false });
  assert.equal(vchk.voucher.discount, 6000); ok('percent voucher = 10% of 60.000');
  await call('POST', '/api/public/voucher', { code: 'HEMAT10', items: [{ productId: p2.id, qty: 1 }] }, { admin: false, expect: 422 }); ok('voucher min order enforced');
  await call('POST', '/api/public/voucher', { code: 'LAMA', items: [{ productId: p2.id, qty: 1 }] }, { admin: false, expect: 422 }); ok('expired voucher rejected');
  const { order: ov } = await call('POST', '/api/public/orders', { name: 'Vee', username: 'vee', contact: '081255556666', voucherCode: 'HEMAT10', items: [{ productId: p1.id, variant: 'Ver A', qty: 4 }] }, { admin: false });
  assert.equal(ov.discount, 15000); assert.equal(ov.total, 200000 - 15000); ok('voucher applied with max discount cap (total 185.000)');
  await call('POST', '/api/public/orders', { name: 'Vee', username: 'vee', contact: '081255556666', voucherCode: 'HEMAT10', items: [{ productId: p2.id, qty: 3 }] }, { admin: false, expect: 422 }); ok('once-per-member voucher enforced');
  const { order: ov2 } = await call('PUT', `/api/admin/orders/${ov.id}`, { items: [{ productId: p1.id, variant: 'Ver A', qty: 2 }] });
  assert.equal(ov2.discount, 10000); assert.equal(ov2.total, 90000); ok('editing order recalculates voucher');
  await call('PUT', `/api/admin/orders/${ov.id}`, { voucherCode: '' });
  const { order: ov3 } = await call('GET', `/api/admin/orders/${ov.id}`);
  assert.equal(ov3.total, 100000); ok('voucher can be removed');
  await call('PUT', `/api/admin/orders/${ov.id}`, { voucherCode: 'POTONG5K' });
  const vl = await call('GET', '/api/admin/vouchers');
  assert.equal(vl.vouchers.find((v) => v.code === 'POTONG5K').used, 1); assert.equal(vl.vouchers.find((v) => v.code === 'LAMA').state, 'berakhir'); ok('voucher usage & state tracked');
  await call('DELETE', `/api/admin/vouchers/${vl.vouchers.find((v) => v.code === 'POTONG5K').id}`, undefined, { expect: 409 }); ok('used voucher protected from delete');
  const rcV = await call('GET', '/api/admin/recap');
  assert.equal(rcV.summary.diskon, 5000); ok('recap shows voucher discount');

  // testimonials
  await call('POST', '/api/public/testimonials', { orderId: ov.id, last4: '6666', rating: 5, text: 'Barangnya lucu banget!' }, { form: true, admin: false, expect: 422 }); ok('testimonial only after arrival');
  await call('PUT', `/api/admin/orders/${ov.id}`, { status: 'Completed' });
  const chkR = await call('POST', '/api/public/check', { orderId: ov.id, last4: '6666' }, { admin: false });
  assert.equal(chkR.order.canReview, true); ok('member can review completed order');
  await call('POST', '/api/public/testimonials', { orderId: ov.id, last4: '6666', rating: 5, text: 'Barangnya lucu banget, adminnya ramah!', photo: img }, { form: true, admin: false });
  await call('POST', '/api/public/testimonials', { orderId: ov.id, last4: '6666', rating: 4, text: 'Kirim lagi ah testimoninya' }, { form: true, admin: false, expect: 409 }); ok('one testimonial per order');
  let pubT = await call('GET', '/api/public/go', undefined, { admin: false });
  assert.equal(pubT.testimonials.length, 0); ok('testimonial hidden until approved');
  const tl = await call('GET', '/api/admin/testimonials');
  await call('PATCH', `/api/admin/testimonials/${tl.testimonials[0].id}`, { status: 'approved' });
  pubT = await call('GET', '/api/public/go', undefined, { admin: false });
  assert.equal(pubT.testimonials.length, 1); assert.equal(pubT.testimonials[0].name, 'Vee'); assert.equal(pubT.testimonials[0].username, undefined); ok('approved testimonial shown (first name only)');
  assert.equal(pubT.reviewSummary.count, 1); assert.equal(pubT.reviewSummary.avg, 5); ok('review summary on GO page');
  const tPage = await call('GET', '/api/public/testimonials?stars=5', undefined, { admin: false });
  assert.equal(tPage.rows.length, 1); assert.equal(tPage.summary.dist[0].count, 1);
  assert.equal((await call('GET', '/api/public/testimonials?stars=3', undefined, { admin: false })).rows.length, 0); ok('testimonial page with star filter');
  const ratedP = pubT.products.find((x) => x.id === pubT.testimonials[0].productIds[0]);
  assert.deepEqual(ratedP.rating, { avg: 5, count: 1 }); ok('product rating from testimonials');

  // reminders, announcement & faq
  const rem = await call('GET', '/api/admin/reminders');
  assert.ok(rem.orders.length >= 1 && rem.template.includes('{sisa}')); ok(`reminder list (${rem.orders.length} unpaid orders)`);
  await call('POST', `/api/admin/orders/${rem.orders[0].id}/reminded`);
  const rem2 = await call('GET', '/api/admin/reminders', undefined);
  assert.ok(rem2.orders.find((o) => o.id === rem.orders[0].id).lastReminderAt); ok('mark order as reminded');
  await call('PUT', '/api/admin/settings', { announcement: { enabled: true, title: 'Halo', text: 'Info', countdownTo: '2099-01-01T10:00' }, faq: [{ q: 'Tanya?', a: 'Jawab.' }, { q: '', a: 'x' }] });
  const pubA = await call('GET', '/api/public/go', undefined, { admin: false });
  assert.equal(pubA.announcement.title, 'Halo'); assert.equal(pubA.announcement.countdownTo, '2099-01-01T10:00'); assert.equal(pubA.faq.length, 1); ok('announcement, countdown & FAQ saved');

  // Shopee checkout (link per order from admin), PO days & weight
  const { product: ps } = await call('POST', '/api/admin/products', { name: 'Album Pack', price: 100000, status: 'open', poDays: 21, weight: 400,
    variants: [{ name: 'Pack A', weight: 450, shopeeVariant: 'Pack Album A' }, { name: 'Pack B' }] }, { form: true });
  const pubS = await call('GET', '/api/public/go', undefined, { admin: false });
  const psPub = pubS.products.find((x) => x.id === ps.id);
  assert.equal(psPub.poDays, 21); assert.equal(psPub.weight, 400); assert.equal(psPub.variants[0].shopeeVariant, undefined); ok('public product shows PO days & weight');
  const { order: os } = await call('POST', '/api/public/orders', { name: 'Sasa Shopee', username: 'sasa', contact: '081299998888', items: [{ productId: ps.id, variant: 'Pack A', qty: 2 }, { productId: ps.id, variant: 'Pack B', qty: 1 }] }, { form: true, admin: false });
  let ck = await call('POST', '/api/public/check', { orderId: os.id, last4: '8888' }, { admin: false });
  assert.equal(ck.order.weight, 450 * 2 + 400); ok('order weight uses variant weight, else product weight');
  assert.equal(ck.order.shopee, null); ok('no Shopee box before admin sends a link');
  await call('POST', '/api/public/shopee', { orderId: os.id, last4: '8888' }, { admin: false, expect: 422 }); ok('member cannot confirm CO without a link');
  const { order: paidO } = await call('POST', '/api/admin/payments', { orderId: os.id, amount: 300000, type: 'Pelunasan', date: '2026-01-05', status: 'confirmed' }, { form: true });
  assert.equal(paidO.shopee.state, 'waiting'); assert.ok(paidO.shopee.suggestedNote.includes('Pack Album A ×2') && paidO.shopee.suggestedNote.includes('Album Pack Pack B ×1')); ok('after payment: waiting for link, note suggested with Shopee variation names');
  let w = await call('GET', '/api/admin/orders?shopee=waiting'); assert.ok(w.rows.some((x) => x.id === os.id)); ok('admin filter: belum dikirim link');
  await call('PATCH', `/api/admin/orders/${os.id}/shopee`, { link: 'shopee.co.id/x' }, { expect: 422 }); ok('Shopee link must be https');
  await call('PATCH', `/api/admin/orders/${os.id}/shopee`, { link: 'https://shopee.co.id/co/sasa', note: 'CO dengan variasi Pack Album A ya' });
  ck = await call('POST', '/api/public/check', { orderId: os.id, last4: '8888' }, { admin: false });
  assert.equal(ck.order.shopee.link, 'https://shopee.co.id/co/sasa'); assert.equal(ck.order.shopee.note, 'CO dengan variasi Pack Album A ya');
  assert.ok(ck.order.history.some((h) => h.text.includes('Link checkout Shopee') && h.text.includes('Pack Album A'))); ok('link + note shown in member tracking & history');
  w = await call('GET', '/api/admin/orders?shopee=sent'); assert.ok(w.rows.some((x) => x.id === os.id)); ok('admin filter: link terkirim, belum CO');
  await call('POST', '/api/public/shopee', { orderId: os.id, last4: '8888', orderNo: '2512SHOP123' }, { admin: false });
  const done = await call('GET', '/api/admin/orders?shopee=done');
  assert.ok(done.rows.some((x) => x.id === os.id)); ok('member confirms CO (no. pesanan saved)');
  const { order: osA } = await call('PATCH', `/api/admin/orders/${os.id}/shopee`, { done: false });
  assert.equal(osA.shopee.done, false); assert.equal(osA.shopee.link, 'https://shopee.co.id/co/sasa'); ok('admin can reopen CO status, link kept');
  await call('PUT', '/api/admin/settings', { shopeeNoteDefault: 'Pilih {variasi}', shopeeTemplate: 'Halo {nama} {linkshopee}' });
  const setS = await call('GET', '/api/admin/settings');
  assert.equal(setS.settings.shopeeNoteDefault, 'Pilih {variasi}'); ok('Shopee templates saved');
  const rcS = await call('GET', `/api/admin/recap?productId=${ps.id}`);
  const vA = rcS.byVariant.find((v) => v.variant === 'Pack A');
  assert.equal(vA.qty, 2); assert.equal(vA.weight, 900); assert.equal(rcS.summary.totalWeight, 1300); assert.equal(rcS.shopee.length, 1); assert.equal(rcS.shopee[0].state, 'Link terkirim, belum CO'); assert.equal(rcS.shipping[0].weight, 1300); ok('recap: per variasi, berat, CO Shopee, pengiriman');
  const mxRow = rcS.matrix.rows.find((x) => x.username === 'sasa');
  const kA = rcS.matrix.cols.find((c) => c.variant === 'Pack A').key;
  assert.equal(mxRow.cells[kA], 2); assert.equal(rcS.matrix.totals[kA], 2); assert.equal(mxRow.payLabel, 'Lunas'); ok('recap: list order member × variasi');
  const dayIn = rcS.daily.find((x) => x.date === '2026-01-05'); assert.equal(dayIn.masuk, 300000); ok('recap: harian (uang masuk per tanggal)');
  const rcAll = await call('GET', '/api/admin/recap');
  assert.ok(Array.isArray(rcAll.vouchersUsed) && Array.isArray(rcAll.ongkir) && typeof rcAll.summary.ongkirMember === 'number'); ok('recap: voucher & ongkir');

  {
  // GO rules: category, batch, min/max per person, payment deadline, participants
  const { product: pgx } = await call('POST', '/api/admin/products', { name: 'Lightstick', price: 50000, status: 'open', quota: 3, category: 'Merch', batch: 'GO Batch 2', minQty: 1, maxQty: 2, payDeadline: '2026-01-10' }, { form: true });
  await call('POST', '/api/admin/products', { name: 'Bad mm', price: 1, minQty: 3, maxQty: 2 }, { form: true, expect: 422 }); ok('max must be ≥ min');
  const pgPub = (await call('GET', '/api/public/go', undefined, { admin: false })).products.find((x) => x.id === pgx.id);
  assert.equal(pgPub.category, 'Merch'); assert.equal(pgPub.batch, 'GO Batch 2'); assert.equal(pgPub.maxQty, 2); assert.equal(pgPub.payDeadline, '2026-01-10'); ok('product: kategori, batch, min/max, deadline bayar');
  await call('POST', '/api/public/orders', { name: 'Lia', username: 'lia', contact: '081211112222', items: [{ productId: pgx.id, qty: 3 }] }, { form: true, admin: false, expect: 422 }); ok('max per person enforced');
  const { order: lo } = await call('POST', '/api/public/orders', { name: 'Lia', username: 'lia', contact: '081211112222', items: [{ productId: pgx.id, qty: 2 }] }, { form: true, admin: false });
  await call('POST', '/api/public/orders', { name: 'Lia', username: 'lia', contact: '081211112222', items: [{ productId: pgx.id, qty: 1 }] }, { form: true, admin: false, expect: 422 }); ok('max per person counts earlier orders');
  const ckL = await call('POST', '/api/public/check', { orderId: lo.id, last4: '2222' }, { admin: false });
  assert.equal(ckL.order.payDeadline, '2026-01-10'); ok('order shows payment deadline');
  const ov = await call('GET', '/api/admin/orders?payment=overdue'); assert.ok(ov.rows.some((x) => x.id === lo.id)); ok('filter: lewat batas bayar');
  const { order: lo2 } = await call('POST', '/api/public/orders', { name: 'Mia', username: 'mia', contact: '081233334444', items: [{ productId: pgx.id, qty: 1 }] }, { form: true, admin: false });
  assert.equal((await call('GET', '/api/admin/products')).products.find((x) => x.id === pgx.id).participants, 2); ok('total peserta per produk');

  // waiting list
  await call('POST', '/api/public/waitlist', { productId: ps.id, name: 'Nia', username: 'nia', contact: '081255556666' }, { admin: false, expect: 422 }); ok('waitlist only when product not open');
  const wl = await call('POST', '/api/public/waitlist', { productId: pgx.id, name: 'Nia', username: 'nia', contact: '081255556666', qty: 1 }, { admin: false });
  assert.equal(wl.position, 1);
  await call('POST', '/api/public/waitlist', { productId: pgx.id, name: 'Nia', username: 'nia', contact: '081255556666', qty: 1 }, { admin: false, expect: 409 }); ok('join waiting list (no duplicates)');
  const wlist = await call('GET', `/api/admin/waitlist?productId=${pgx.id}`); const wid = wlist.waitlist[0].id;
  await call('POST', `/api/admin/waitlist/${wid}/convert`, {}, { expect: 422 }); ok('convert blocked while quota full');
  await call('PUT', `/api/admin/products/${pgx.id}`, { name: 'Lightstick', price: 50000, status: 'open', quota: 4, category: 'Merch', batch: 'GO Batch 2', minQty: 1, maxQty: 2 }, { form: true });
  const conv = await call('POST', `/api/admin/waitlist/${wid}/convert`, {});
  assert.ok(conv.order.id); assert.equal((await call('GET', '/api/admin/waitlist')).waitlist.find((w) => w.id === wid).status, 'converted'); ok('waiting list → order');

  // overpayment & refund
  await call('POST', '/api/admin/payments', { orderId: lo2.id, amount: 70000, type: 'Lunas', date: '2026-01-06', status: 'confirmed' }, { form: true, expect: 422 }); ok('overpayment needs explicit OK');
  const { order: op } = await call('POST', '/api/admin/payments', { orderId: lo2.id, amount: 70000, type: 'Lunas', date: '2026-01-06', status: 'confirmed', allowOverpay: '1' }, { form: true });
  assert.equal(op.overpaid, 20000); assert.equal(op.paymentStatus, 'Paid'); ok('overpayment recorded (lebih bayar 20.000)');
  assert.ok((await call('GET', '/api/admin/orders?payment=overpaid')).rows.some((x) => x.id === lo2.id)); ok('filter: lebih bayar');
  await call('POST', '/api/admin/payments', { orderId: lo2.id, amount: 90000, type: 'Refund', date: '2026-01-07' }, { form: true, expect: 422 }); ok('refund cannot exceed money received');
  const { order: rf } = await call('POST', '/api/admin/payments', { orderId: lo2.id, amount: 20000, type: 'Refund', date: '2026-01-07', method: 'Transfer BCA' }, { form: true });
  assert.equal(rf.paid, 50000); assert.equal(rf.overpaid, 0); assert.ok(rf.history.some((h) => h.text.startsWith('Refund'))); ok('refund reduces paid & is logged');
  await call('POST', '/api/public/payments', { orderId: lo2.id, last4: '4444', amount: 1, type: 'Refund' }, { form: true, admin: false, expect: 422 }); ok('member cannot submit refunds');

  // suppliers & purchases
  const { supplier: sp } = await call('POST', '/api/admin/suppliers', { name: 'Seoul Merch Co', contact: 'wa.me/8210000' });
  await call('POST', '/api/admin/purchases', { supplierId: sp.id, date: '2026-01-08', qty: 4, unitCost: 30000 }, { expect: 422 }); ok('purchase needs product or description');
  const { purchase: pu } = await call('POST', '/api/admin/purchases', { supplierId: sp.id, productId: pgx.id, date: '2026-01-08', qty: 4, unitCost: 30000, paid: 50000 });
  assert.equal(pu.total, 120000); assert.equal(pu.payStatus, 'Sebagian'); assert.equal(pu.remaining, 70000); ok('purchase total & supplier payment status');
  const sups = await call('GET', '/api/admin/suppliers'); const spv = sups.suppliers.find((x) => x.id === sp.id);
  assert.equal(spv.total, 120000); assert.equal(spv.remaining, 70000); assert.deepEqual(spv.products, ['Lightstick']); ok('supplier totals & products');
  await call('DELETE', `/api/admin/suppliers/${sp.id}`, undefined, { expect: 409 }); ok('cannot delete supplier with purchases');
  const rcP = await call('GET', `/api/admin/recap?productId=${pgx.id}`);
  assert.equal(rcP.byProduct[0].cost, 120000); assert.equal(rcP.summary.pembelianSupplier, 120000); assert.equal(rcP.summary.utangSupplier, 70000); ok('recap uses supplier purchases as product cost');
  assert.equal(rcP.summary.refund, 20000); ok('recap: refund total');
  const rcAll2 = await call('GET', '/api/admin/recap');
  assert.ok(rcAll2.ledger.some((l) => l.kind === 'Pembelian supplier' && l.keluar === 120000)); assert.ok(rcAll2.ledger.some((l) => l.kind === 'Refund ke member' && l.keluar === 20000));
  assert.ok(rcAll2.weekly.length >= 1 && 'masuk' in rcAll2.weekly[0]); ok('recap: buku kas & mingguan');
  await call('POST', '/api/admin/expenses', { date: '2026-01-08', category: 'Biaya admin', amount: 6500 });
  assert.equal((await call('GET', '/api/admin/recap')).summary.biayaAdmin, 6500); ok('expense category: biaya admin');

  // shipping recipient
  const { order: shp } = await call('PATCH', `/api/admin/orders/${lo.id}/shipping`, { recipientName: 'Lia (kakak)', recipientPhone: '0812999', address: 'Jl. Mawar 1, Bandung', fee: 15000 });
  assert.equal(shp.shipping.recipientName, 'Lia (kakak)'); assert.equal(shp.shippingFee, 15000); assert.equal(shp.total, 100000 + 15000); ok('shipping: penerima, alamat, ongkir');

  // settings: currency, theme, profile
  await call('PUT', '/api/admin/settings', { themeColor: 'red' }, { expect: 422 }); ok('theme color validated');
  await call('PUT', '/api/admin/settings', { currency: 'MYR', themeColor: '#2a6f97', themeFont: 'Quicksand', profile: { displayName: 'Kak Nuk', email: 'nuk@example.com' } });
  const pubSet = (await call('GET', '/api/public/go', undefined, { admin: false })).go;
  assert.equal(pubSet.currencySymbol, 'RM'); assert.equal(pubSet.theme.color, '#2A6F97'); assert.equal(pubSet.theme.font, 'Quicksand');
  assert.equal((await call('GET', '/api/admin/settings')).settings.adminProfile.displayName, 'Kak Nuk'); ok('settings: mata uang, warna, font, profil admin');
  await call('POST', '/api/admin/payments', { orderId: lo.id, amount: 999999, type: 'Lunas', status: 'confirmed' }, { form: true, expect: 422 }).catch((e) => { throw e; });
  const errCur = await fetch(BASE + '/api/admin/payments', { method: 'POST', headers: { 'X-Requested-With': 'go-manager', Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: lo.id, amount: 999999, type: 'Lunas' }) }).then((r2) => r2.json());
  assert.ok(errCur.error.includes('RM ')); ok('messages use chosen currency');
  await call('PUT', '/api/admin/settings', { currency: 'IDR' });

  // dashboard
  const dsh = await call('GET', '/api/admin/dashboard');
  assert.equal(dsh.chart.days.length, 30); assert.ok('modal' in dsh.totals && 'completed' in dsh.totals && 'waitlist' in dsh.totals); ok('dashboard: grafik 30 hari & total baru');

  // backup & restore
  const bk = await call('GET', '/api/admin/backup');
  assert.equal(bk.app, 'go-manager'); assert.ok(bk.data.orders.length > 0 && bk.data.purchases.length === 1); assert.equal(bk.data.settings[0].trackingKey, undefined); ok('backup contains all data (no API key)');
  await call('DELETE', `/api/admin/purchases/${pu.id}`);
  await call('POST', '/api/admin/restore', { backup: '{"nope":1}' }, { form: true, expect: 422 }); ok('restore rejects foreign files');
  const rs = await call('POST', '/api/admin/restore', { backup: new Blob([JSON.stringify(bk)], { type: 'application/json' }) }, { form: true });
  assert.equal(rs.counts.purchases, 1); assert.equal((await call('GET', '/api/admin/purchases')).purchases.length, 1); ok('restore brings data back');

  }
  // delete
  await call('DELETE', `/api/admin/orders/${o2.id}`); ok('delete order');
  await call('POST', '/api/admin/logout');
  await call('GET', '/api/admin/dashboard', undefined, { expect: 401 }); ok('logout ends session');

  console.log(`\n  All ${passed} checks passed ♡`);
})().catch((e) => { console.error('\n  ✗', e.message); process.exit(1); });
