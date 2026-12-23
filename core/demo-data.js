/* Sample data used by `npm run demo` and by the in-browser preview. Runs through the real core logic. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GODemo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  async function buildDemo(core, store, images = {}) {
    const call = (method, path, body = {}) => core.handle({ method, path, body, query: {}, files: {}, admin: true });
    const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
    const P = async (b) => (await call('POST', '/admin/products', b)).product;
    const pc = await P({ name: 'Photocard Set Winter', price: 45000, costPrice: 28000, quota: 40, deadline: day(10), eta: 'Akhir Februari', status: 'open', poDays: 21, weight: 60, category: 'Photocard', batch: 'GO Batch Winter', maxQty: 5, payDeadline: day(20), variants: [{ name: 'Ver A' }, { name: 'Ver B' }, { name: 'Ver Lucky', price: 60000, weight: 80 }], description: 'Set 6 photocard glossy dengan sudut rounded.', notes: 'Random member per set. Ver Lucky berisi 1 kartu hologram.' });
    const plush = await P({ name: 'Mini Plush Keyring', price: 120000, costPrice: 82000, quota: 20, deadline: day(5), eta: 'Pertengahan Maret', status: 'open', poDays: 30, weight: 150, category: 'Merch', batch: 'GO Batch Winter', variants: [{ name: 'Bear', shopeeVariant: 'Plush Bear' }, { name: 'Bunny', shopeeVariant: 'Plush Bunny' }], description: 'Plush 10 cm dengan ring gantungan.' });
    const album = await P({ name: 'Album Spring Edition', price: 285000, costPrice: 210000, quota: null, deadline: day(14), eta: 'Awal Maret', status: 'open', poDays: 14, weight: 650, category: 'Album', batch: 'GO Batch Spring', minQty: 1, maxQty: 2, description: 'Album full set + POB random.' });
    const tote = await P({ name: 'Canvas Tote Bag', price: 95000, costPrice: 55000, quota: 15, deadline: day(-3), status: 'open', category: 'Merch', batch: 'GO Batch Winter', description: 'Tote bag kanvas tebal ukuran A3.' });
    for (const [p, key] of [[pc, 'cards'], [plush, 'plush'], [album, 'album'], [tote, 'tote']]) if (images[key]) { const x = store.get('products', p.id); store.put('products', { ...x, image: images[key] }); }

    const O = async (b, daysAgo) => {
      const { order } = await call('POST', '/admin/orders', b);
      const o = store.get('orders', order.id);
      const at = new Date(Date.now() - daysAgo * 86400000).toISOString();
      store.put('orders', { ...o, createdAt: at, history: o.history.map((h) => ({ ...h, at })) });
      return order;
    };
    const pay = (orderId, amount, type, daysAgo, method = 'BCA') => call('POST', '/admin/payments', { orderId, amount, type, date: day(-daysAgo), method });
    const o1 = await O({ name: 'Nadia Putri', username: 'nadiapuff', contact: '081234561111', items: [{ productId: pc.id, variant: 'Ver A', qty: 2 }, { productId: plush.id, variant: 'Bunny', qty: 1 }], status: 'Confirmed' }, 38);
    await pay(o1.id, 105000, 'DP', 37); await pay(o1.id, 105000, 'Pelunasan', 20);
    await call('PUT', `/admin/orders/${o1.id}`, { status: 'Ordered' });
    await call('PATCH', `/admin/orders/${o1.id}/shipping`, { courier: 'JNE', resi: 'JNE0123456789', status: 'Dikirim', eta: day(3) });
    const o2 = await O({ name: 'Mochi Lee', username: 'mochimochi', contact: '085700002222', items: [{ productId: album.id, qty: 1 }], shippingFee: 18000, status: 'Confirmed' }, 30);
    await pay(o2.id, 150000, 'DP', 29, 'DANA');
    const o3 = await O({ name: 'Rara Ayu', username: 'rarabun', contact: '087800003333', items: [{ productId: tote.id, qty: 2 }], status: 'Confirmed' }, 25);
    await pay(o3.id, 190000, 'Lunas', 24);
    await call('PUT', `/admin/orders/${o3.id}`, { status: 'Completed' });
    const o4 = await O({ name: 'Kezia', username: 'kezzz', contact: '081377774444', items: [{ productId: pc.id, variant: 'Ver Lucky', qty: 1 }, { productId: pc.id, variant: 'Ver B', qty: 1 }], status: 'Pending' }, 6);
    const o5 = await O({ name: 'Tasya', username: 'tasyaaa', contact: '089911115555', items: [{ productId: plush.id, variant: 'Bear', qty: 2 }], status: 'Confirmed' }, 4);
    await pay(o5.id, 120000, 'DP', 3, 'GoPay');
    const o6 = await O({ name: 'Nadia Putri', username: 'nadiapuff', contact: '081234561111', items: [{ productId: album.id, qty: 1 }], status: 'Pending' }, 2);
    await O({ name: 'Bella', username: 'bellaa', contact: '082266667777', items: [{ productId: tote.id, qty: 1 }], status: 'Cancelled' }, 20);

    // a member-submitted payment waiting for confirmation + notifications
    store.put('payments', { id: 'p_demo_pending', orderId: o4.id, memberId: store.get('orders', o4.id).memberId, amount: 50000, date: day(-1), type: 'DP', method: 'BCA', note: '', proof: images.receipt || null, status: 'pending', source: 'member', createdAt: new Date(Date.now() - 3600e3).toISOString(), updatedAt: new Date().toISOString() });
    await call('POST', '/admin/vouchers', { code: 'KITTY10', type: 'percent', value: 10, maxDiscount: 25000, minOrder: 100000, oncePerMember: true, note: 'Contoh voucher demo' });
    store.put('notifications', { id: 'n_demo_1', type: 'payment', text: `Pembayaran DP Rp 50.000 untuk ${o4.id} menunggu konfirmasi`, refId: o4.id, read: false, createdAt: new Date(Date.now() - 3600e3).toISOString() });
    store.put('notifications', { id: 'n_demo_2', type: 'order', text: `Order baru ${o6.id} dari Nadia Putri (@nadiapuff)`, refId: o6.id, read: false, createdAt: new Date(Date.now() - 2 * 86400e3).toISOString() });

    const E = (b) => call('POST', '/admin/expenses', b);
    await E({ date: day(-15), category: 'Ongkir internasional', amount: 85000, note: 'Ongkir batch 1 (Korea → Jakarta)' });
    await E({ date: day(-14), category: 'Biaya tambahan', amount: 25000, note: 'Bubble wrap & box' });
    await E({ date: day(-10), category: 'Ongkir domestik', amount: 18000, productId: album.id, note: 'Kirim ke Mochi' });
    await E({ date: day(-9), category: 'Biaya admin', amount: 6500, note: 'Biaya transfer antar bank' });
    const { supplier } = await call('POST', '/admin/suppliers', { name: 'Seoul Merch Supply (contoh)', contact: '@seoulmerch', note: 'Supplier photocard & plush' });
    await call('POST', '/admin/purchases', { supplierId: supplier.id, productId: plush.id, date: day(-12), qty: 5, unitCost: 82000, paid: 250000, note: 'Batch 1' });
    return true;
  }
  return { buildDemo };
});
