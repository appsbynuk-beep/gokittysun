/* GO Manager — public GO page for members (no login). */
(function () {
  'use strict';
  const { esc, rp, fmtDate, fmtDateTime, daysUntil, api, toast, dialog, openSheet, closeSheet, setErrors, copyText, waLink, badge, payBadge, loader, empty, bindUpload, uploadBox, icons, localToday } = window.UI;
  const app = document.getElementById('app');
  const S = { go: null, products: [], cart: null, lastOrder: null, check: null };
  const FLOW = ['Pending', 'Confirmed', 'Paid', 'Ordered', 'Shipped', 'Arrived', 'Completed'];
  const FLOW_LABEL = { Pending: 'Diterima', Confirmed: 'Dikonfirmasi', Paid: 'Lunas', Ordered: 'Dipesan', Shipped: 'Dikirim', Arrived: 'Tiba', Completed: 'Selesai' };

  async function load() {
    const d = await api('/api/public/go');
    S.go = { ...d.go, announcement: d.announcement, faq: d.faq, testimonials: d.testimonials, hasVouchers: d.hasVouchers }; S.products = d.products;
    window.UI.setCurrency(d.go.currencySymbol); window.UI.applyTheme(d.go.theme);
    document.title = `${S.go.goName} — Group Order`;
    const bn = document.getElementById('brandName'); if (bn) bn.textContent = S.go.goName;
    if (S.go.logoWide) document.querySelector('.pub-brand').innerHTML = `<img class="brand-logo" src="${esc(S.go.logoWide)}" alt="${esc(S.go.goName)}"><img class="brand-mini" src="img/mascot-fox.png" alt="">`;
    document.getElementById('footName').textContent = S.go.goName;
    document.getElementById('footContact').innerHTML = `<a href="${waLink(S.go.contact)}" target="_blank" rel="noopener">WhatsApp admin: ${esc(S.go.contact)}</a>`;
  }
  const prod = (id) => S.products.find((p) => p.id === id);
  const priceOf = (p, variant) => { const v = (p.variants || []).find((x) => x.name === variant); return v && v.price != null ? v.price : p.price; };
  function priceLabel(p) {
    const prices = [p.price, ...(p.variants || []).map((v) => (v.price != null ? v.price : p.price))];
    const min = Math.min(...prices); const max = Math.max(...prices);
    return min === max ? rp(min) : `${rp(min)} – ${rp(max)}`;
  }
  function deadlineText(p) {
    if (!p.deadline) return '';
    const d = daysUntil(p.deadline);
    if (p.status !== 'open') return `Ditutup ${fmtDate(p.deadline)}`;
    if (d === 0) return 'Tutup hari ini';
    if (d === 1) return 'Tutup besok';
    return `Tutup ${fmtDate(p.deadline)} · ${d} hari lagi`;
  }
  const imgHtml = (p) => (p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">` : `<div class="ph-img">${icons.box}</div>`);
  const statusText = (p) => (p.status === 'open' ? 'Open' : p.status === 'soldout' ? 'Sold out' : 'Closed');

  /* ------------------------------------------------------------ */
  /* Products page                                                 */
  /* ------------------------------------------------------------ */
  function pageProducts() {
    const g = S.go;
    const openCount = S.products.filter((p) => p.status === 'open').length;
    const steps = ['Pilih produk', 'Isi form order', 'Bayar & lacak pesanan'];
    const A = g.announcement || {};
    const showCd = A.countdownTo && new Date(A.countdownTo) > new Date();
    app.innerHTML = `<div class="wrap page fade-in">
      ${A.enabled || showCd ? `<section class="announce ${A.enabled ? '' : 'cd-only'}" aria-label="Pengumuman">
        ${A.enabled ? `<div class="ann-text"><span class="ann-tag">✦ Info terbaru</span>${A.title ? `<h2>${esc(A.title)}</h2>` : ''}${A.text ? `<p class="pre">${esc(A.text)}</p>` : ''}</div>` : ''}
        ${showCd ? `<div class="countdown" data-to="${esc(A.countdownTo)}"><span class="cd-label">${esc(A.countdownLabel)}</span>
          <div class="cd-boxes"><span><b data-u="d">0</b>hari</span><span><b data-u="h">00</b>jam</span><span><b data-u="m">00</b>menit</span><span><b data-u="s">00</b>detik</span></div></div>` : ''}
      </section>` : ''}
      <section class="hero">
        <div>
          <span class="status ${openCount ? '' : 'off'}">${openCount ? `${openCount} produk sedang open` : 'Belum ada produk open'}</span>
          <h1 class="${g.logoWide ? 'hero-logo' : ''}">${g.logoWide ? `<img src="${esc(g.logoWide)}" alt="${esc(g.goName)}">` : `<span class="marker">${esc(g.goName)}</span>`}</h1>
          ${g.tagline ? `<p class="tag">${esc(g.tagline)}</p>` : ''}
          ${g.description ? `<p class="desc">${esc(g.description)}</p>` : ''}
          <div class="actions">
            <a class="btn btn-primary" href="#order">Order sekarang ${icons.arrow}</a>
            <a class="btn btn-ghost" href="#cek">Cek pesanan</a>
          </div>
          <div class="steps-line">${steps.map((t, i) => `<span><b>0${i + 1}</b>${t}</span>`).join('')}</div>
        </div>
        <div class="hero-cover">
          <div class="pic ${g.banner ? '' : 'mascot duo'}">${g.banner ? `<img src="${esc(g.banner)}" alt="Banner ${esc(g.goName)}">` : '<img class="m-fox" src="img/mascot-fox.png" alt="Maskot fox"><img class="m-bunny" src="img/mascot-bunny.png" alt="Maskot bunny">'}</div>
          <span class="caption">${openCount ? '✿ open PO! ✿' : '✿ see you soon ✿'}</span>
          ${g.banner ? '<img class="peek" src="img/mascot-fox.png" alt=""><img class="peek2" src="img/mascot-bunny.png" alt="">' : ''}
        </div>
        <span class="doodle d1" aria-hidden="true">✦</span><span class="doodle d2" aria-hidden="true">♡</span><span class="doodle d3" aria-hidden="true">✧</span>
      </section>
      <section>
        <div class="sec-head"><h2>Produk</h2><span class="muted small">${S.products.length} produk</span></div>
        ${(() => { const cats = [...new Set(S.products.map((p) => p.category).filter(Boolean))]; return cats.length > 1 ? `<div class="cat-chips" id="catChips"><button data-cat="" class="${!S.cat ? 'on' : ''}">Semua</button>${cats.map((c) => `<button data-cat="${esc(c)}" class="${S.cat === c ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>` : ''; })()}
        ${S.products.length ? `<div class="prod-grid">${S.products.filter((p) => !S.cat || p.category === S.cat).map(card).join('')}</div>` : `<div class="card">${empty('Belum ada produk', 'Produk group order akan muncul di sini. Pantau terus ya!')}</div>`}
      </section>
      <section class="testi-sec">
        <div class="sec-head"><h2>Testimoni</h2><a class="small" href="#testimoni">${g.reviewSummary && g.reviewSummary.count ? `${starRow(g.reviewSummary.avg)} ${String(g.reviewSummary.avg).replace('.', ',')} dari ${g.reviewSummary.count} ulasan · lihat semua →` : 'Tulis testimoni →'}</a></div>
        ${(g.testimonials || []).length ? `<div class="testi-grid">${g.testimonials.slice(0, 6).map(testiCard).join('')}</div>` : `<div class="card card-pad testi-empty"><img src="img/mascot-bunny.png" alt=""><div><b>Belum ada testimoni</b><p class="small muted" style="margin:2px 0 8px">Sudah terima pesananmu? Ceritakan pengalamanmu ya ♡</p><a class="btn btn-primary btn-sm" href="#testimoni">Tulis testimoni</a></div></div>`}
      </section>
      ${(g.faq || []).length ? `<section class="faq-sec" id="faq">
        <div class="sec-head"><h2>FAQ</h2><span class="muted small">Pertanyaan yang sering ditanyakan</span></div>
        <div class="faq">${g.faq.map((f, i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(f.q)}</summary><p class="pre">${esc(f.a)}</p></details>`).join('')}</div>
      </section>` : ''}
      ${g.terms ? `<section class="terms"><h3>Syarat & ketentuan</h3><ol>${g.terms.split('\n').filter((t) => t.trim()).map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>` : ''}
    </div>`;
    startCountdown();
    app.querySelectorAll('[data-pid]').forEach((el) => el.addEventListener('click', (e) => {
      if (e.target.closest('[data-order]')) return;
      productSheet(prod(el.dataset.pid));
    }));
    app.querySelectorAll('[data-order]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); startOrder(b.dataset.order); }));
    app.querySelectorAll('[data-wait]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); waitSheet(prod(b.dataset.wait)); }));
    document.getElementById('catChips')?.addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; S.cat = b.dataset.cat; render(); });
  }
  /** Join the waiting list for a sold-out / closed product. */
  function waitSheet(p) {
    const el = openSheet({ title: 'Gabung waiting list',
      body: `<p class="small" style="margin-top:0"><b>${esc(p.name)}</b> sedang ${p.status === 'soldout' ? 'sold out' : 'ditutup'}. Tinggalkan datamu, admin akan menghubungi lewat WhatsApp kalau ada slot ♡</p>
        <form id="wf" novalidate>
          <div class="field" data-f="name"><label class="req" for="w-n">Nama</label><input class="input" id="w-n" name="name" maxlength="80" value="${esc(S.cart?.name || '')}"></div>
          <div class="grid-2"><div class="field" data-f="username"><label class="req" for="w-u">Username</label><input class="input" id="w-u" name="username" maxlength="40" value="${esc(S.cart?.username || '')}" placeholder="username IG/Twitter"></div>
            <div class="field" data-f="contact"><label class="req" for="w-c">WhatsApp</label><input class="input" id="w-c" name="contact" type="tel" value="${esc(S.cart?.contact || '')}" placeholder="08…"></div></div>
          <div class="grid-2">${p.variants.length ? `<div class="field" data-f="variant"><label class="req" for="w-v">Variasi</label><select class="select" id="w-v" name="variant"><option value="">Pilih…</option>${p.variants.map((v) => `<option>${esc(v.name)}</option>`).join('')}</select></div>` : ''}
            <div class="field" data-f="qty"><label for="w-q">Jumlah</label><input class="input" id="w-q" name="qty" type="number" min="1" max="99" value="1"></div></div>
          <div class="field"><label for="w-no">Catatan (opsional)</label><input class="input" id="w-no" name="note" maxlength="300"></div>
          <div id="werr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="wsend">Masuk waiting list</button>' });
    const f = el.querySelector('#wf');
    el.querySelector('#wsend').onclick = async () => {
      try {
        const r = await api('/api/public/waitlist', { method: 'POST', body: { productId: p.id, name: f.name.value.trim(), username: f.username.value.trim(), contact: f.contact.value.trim(), variant: f.variant ? f.variant.value : '', qty: f.qty.value, note: f.note.value.trim() } });
        el.querySelector('.sheet-body').innerHTML = `<div class="empty"><img src="img/mascot-bunny.png" alt="" style="width:110px"><h3>Kamu masuk waiting list ♡</h3><p>Antrian ke-<b>${r.position}</b> untuk ${esc(p.name)}. Admin akan menghubungi lewat WhatsApp kalau ada slot.</p></div>`;
        el.querySelector('.sheet-foot').innerHTML = '<button class="btn btn-primary btn-block" data-close>Oke</button>';
        window.MOTION && window.MOTION.confetti();
      } catch (x) { setErrors(f, x.fields); el.querySelector('#werr').innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
  }
  function card(p) {
    const urgent = p.status === 'open' && p.deadline && daysUntil(p.deadline) <= 3;
    const meta = [deadlineText(p), p.remaining != null && p.status === 'open' ? `sisa ${p.remaining}` : '', p.poDays != null ? `PO ${p.poDays} hari` : '', p.participants ? `${p.participants} peserta` : ''].filter(Boolean).join(' · ');
    return `<article class="prod ${p.status !== 'open' ? 'off' : ''}" data-pid="${esc(p.id)}" tabindex="0" aria-label="${esc(p.name)}">
      <div class="img">${imgHtml(p)}${badge(p.status)}</div>
      <div class="body">
        ${p.batch || p.category ? `<div class="prod-tags">${p.batch ? `<span>${esc(p.batch)}</span>` : ''}${p.category ? `<span class="c">${esc(p.category)}</span>` : ''}</div>` : ''}
        <h3>${esc(p.name)}</h3>
        <div class="price">${priceLabel(p)}</div>
        ${p.rating ? `<div class="p-rate">${starRow(p.rating.avg)} <b>${String(p.rating.avg).replace('.', ',')}</b> <span>(${p.rating.count})</span></div>` : ''}
        ${meta ? `<div class="meta ${urgent ? 'urgent' : ''}">${esc(meta)}</div>` : ''}
        ${p.status === 'open' ? `<button class="btn btn-primary btn-sm order-btn" data-order="${esc(p.id)}">Order Now</button>` : `<button class="btn btn-ghost btn-sm order-btn" data-wait="${esc(p.id)}">Gabung waiting list</button>`}
      </div></article>`;
  }
  function productSheet(p) {
    const el = openSheet({
      title: p.name,
      body: `<div class="prod-sheet-img">${imgHtml(p)}</div>
        <div class="row" style="margin-bottom:8px">${badge(p.status)}${p.statusReason ? `<span class="small muted">${esc(p.statusReason)}</span>` : ''}</div>
        <h2 style="font-size:1.4rem;margin-bottom:4px">${esc(p.name)}</h2>
        <p style="font-size:1.15rem;font-weight:700">${priceLabel(p)}</p>
        ${p.description ? `<p class="pre">${esc(p.description)}</p>` : ''}
        ${p.variants.length ? `<div class="section-label">Variasi & harga</div><table class="vtable">${p.variants.map((v) => `<tr><td>${esc(v.name)}</td><td>${rp(v.price != null ? v.price : p.price)}</td></tr>`).join('')}</table>` : ''}
        <div class="section-label">Info</div>
        <dl class="kv">
          <dt>Deadline order</dt><dd>${p.deadline ? fmtDate(p.deadline) : 'Sampai kuota habis'}</dd>
          ${p.quota != null ? `<dt>Sisa kuota</dt><dd>${p.remaining} dari ${p.quota}</dd>` : ''}
          ${p.participants ? `<dt>Peserta</dt><dd>${p.participants} orang</dd>` : ''}
          ${p.minQty != null || p.maxQty != null ? `<dt>Jumlah order</dt><dd>${[p.minQty != null ? `minimal ${p.minQty}` : '', p.maxQty != null ? `maksimal ${p.maxQty} per orang` : ''].filter(Boolean).join(', ')}</dd>` : ''}
          ${p.payDeadline ? `<dt>Deadline pembayaran</dt><dd>${fmtDate(p.payDeadline)}</dd>` : ''}
          ${p.batch ? `<dt>GO</dt><dd>${esc(p.batch)}</dd>` : ''}${p.category ? `<dt>Kategori</dt><dd>${esc(p.category)}</dd>` : ''}
          ${p.poDays != null ? `<dt>Lama PO</dt><dd>${p.poDays} hari</dd>` : ''}
          ${p.eta ? `<dt>Estimasi tiba</dt><dd>${esc(p.eta)}</dd>` : ''}
          ${p.weight || p.variants.some((v) => v.weight) ? `<dt>Berat</dt><dd>${p.variants.some((v) => v.weight != null) ? p.variants.map((v) => `${esc(v.name)}: ${window.UI.fmtWeight(v.weight ?? p.weight ?? 0)}`).join(' · ') : window.UI.fmtWeight(p.weight)}</dd>` : ''}
        </dl>
        ${p.notes ? `<div class="alert alert-info pre" style="margin-top:16px">${esc(p.notes)}</div>` : ''}
        ${(() => { const rv = (S.go.testimonials || []).filter((t) => t.productIds.includes(p.id)).slice(0, 3); return p.rating ? `<div class="section-label">Ulasan ${starRow(p.rating.avg)} ${String(p.rating.avg).replace('.', ',')} · ${p.rating.count} ulasan</div>${rv.map((t) => `<div class="mini-review"><div class="stars">${'★'.repeat(t.rating)}<span>${'★'.repeat(5 - t.rating)}</span></div><p>${esc(t.text)}</p><small>${esc(t.name)}</small></div>`).join('')}<a href="#testimoni" class="small" data-close>Lihat semua testimoni →</a>` : ''; })()}`,
      foot: p.status === 'open' ? `<button class="btn btn-primary btn-block" id="sheetOrder">${icons.bag} Order Now</button>` : `<button class="btn btn-ghost btn-block" id="sheetWait">${statusText(p)} · Gabung waiting list</button>`
    });
    el.querySelector('#sheetOrder')?.addEventListener('click', () => { closeSheet(); startOrder(p.id); });
    el.querySelector('#sheetWait')?.addEventListener('click', () => waitSheet(p));
  }
  function startOrder(pid) {
    const p = prod(pid);
    if (!S.cart) S.cart = newCart();
    const blank = S.cart.items.length === 1 && !S.cart.items[0].productId;
    if (blank) S.cart.items = [];
    if (!S.cart.items.some((i) => i.productId === pid)) S.cart.items.push({ productId: pid, variant: p.variants.length === 1 ? p.variants[0].name : '', qty: 1 });
    if (location.hash === '#order') render(); else location.hash = 'order';
  }
  const newCart = () => ({ name: '', username: '', contact: '', orderLink: '', note: '', file: null, fileUrl: '', voucher: null, voucherInput: '', items: [{ productId: '', variant: '', qty: 1 }] });
  const cartSig = (c) => JSON.stringify(c.items.filter((i) => i.productId).map((i) => [i.productId, i.variant, i.qty]));
  const cartItems = (c) => c.items.filter((i) => i.productId).map((i) => ({ productId: i.productId, variant: i.variant, qty: i.qty }));

  /* ------------------------------------------------------------ */
  /* Order form                                                    */
  /* ------------------------------------------------------------ */
  function pageOrder() {
    const open = S.products.filter((p) => p.status === 'open');
    if (!open.length) { app.innerHTML = `<div class="wrap page">${empty('Belum ada produk yang open', 'Saat ini belum ada group order yang dibuka. Cek lagi nanti ya!', '<a class="btn btn-ghost" href="#produk">Lihat produk</a>')}</div>`; return; }
    const c = S.cart || (S.cart = newCart());
    c.items = c.items.filter((i) => !i.productId || open.some((p) => p.id === i.productId));
    if (!c.items.length) c.items.push({ productId: '', variant: '', qty: 1 });
    app.innerHTML = `<div class="wrap page fade-in">
      <div style="margin:18px 0 28px"><h1 class="title-xl">Form order</h1>
      <p class="lead" style="margin:0">Isi data di bawah. Kolom bertanda <span style="color:var(--rose)">*</span> wajib diisi.</p></div>
      <form id="of" class="order-grid" novalidate>
        <div class="stack">
          <div class="card card-pad">
            <div class="step-title"><b>1</b> Data kamu</div>
            <div class="field" data-f="name"><label class="req" for="f-name">Nama</label><input class="input" id="f-name" name="name" autocomplete="name" maxlength="80" value="${esc(c.name)}" placeholder="Nama lengkap / panggilan"></div>
            <div class="grid-2">
              <div class="field" data-f="username"><label class="req" for="f-user">Username</label><div class="prefix"><span>@</span><input class="input" id="f-user" name="username" maxlength="30" autocapitalize="off" autocomplete="off" value="${esc(c.username)}" placeholder="username X / IG"></div></div>
              <div class="field" data-f="contact"><label class="req" for="f-wa">WhatsApp</label><input class="input" id="f-wa" name="contact" type="tel" inputmode="tel" maxlength="20" autocomplete="tel" value="${esc(c.contact)}" placeholder="08xxxxxxxxxx"><span class="hint">4 digit terakhir dipakai untuk cek pesanan.</span></div>
            </div>
          </div>
          <div class="card card-pad">
            <div class="step-title"><b>2</b> Produk yang dipesan</div>
            <div id="rows" data-f="items"></div>
            <button type="button" class="btn btn-soft btn-sm" id="addRow">${icons.plus} Tambah produk lain</button>
          </div>
          <div class="card card-pad">
            <div class="step-title"><b>3</b> Info tambahan <span class="muted small" style="font-weight:500">(opsional)</span></div>
            <div class="field" data-f="orderLink"><label for="f-link">Link order / referensi</label><input class="input" id="f-link" name="orderLink" type="url" inputmode="url" value="${esc(c.orderLink)}" placeholder="https://…"></div>
            <div class="field" data-f="orderProof"><span class="label">Bukti order (screenshot)</span><div id="proofBox"></div></div>
            <div class="field" style="margin:0"><label for="f-note">Catatan untuk admin</label><textarea class="textarea" id="f-note" name="note" maxlength="1000" placeholder="Contoh: mau bias member A kalau ada pilihan">${esc(c.note)}</textarea></div>
          </div>
        </div>
        <aside class="card card-pad summary" aria-live="polite">
          <h3>Ringkasan</h3>
          <div id="sum"></div>
          ${S.go.hasVouchers ? `<div class="voucher-box" data-f="voucherCode"><label for="f-vc" class="label">Punya kode voucher?</label>
            <div class="row" style="flex-wrap:nowrap;gap:8px"><input class="input mono" id="f-vc" placeholder="KODEVOUCHER" autocapitalize="characters" autocomplete="off" value="${esc(c.voucherInput || (c.voucher ? c.voucher.code : ''))}"><button type="button" class="btn btn-ghost btn-sm" id="vcApply">Pakai</button></div>
            <div id="vcMsg" class="xs" style="margin-top:6px"></div></div>` : ''}
          <div id="formErr"></div>
          <button class="btn btn-primary btn-block" type="submit" style="margin-top:16px">Periksa & kirim order</button>
          <p class="xs muted center" style="margin:10px 0 0">Pembayaran dilakukan setelah order terkirim.</p>
        </aside>
      </form></div>`;

    const form = document.getElementById('of');
    const rowsEl = document.getElementById('rows');
    const drawRows = () => {
      rowsEl.innerHTML = c.items.map((it, i) => {
        const p = prod(it.productId);
        return `<div class="item-row" data-i="${i}">
          <div class="field"><label for="p${i}">Produk</label><select class="select" id="p${i}" data-k="productId"><option value="">Pilih produk…</option>${open.map((x) => `<option value="${esc(x.id)}" ${x.id === it.productId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
          <div class="field"><label for="v${i}">Variasi</label>${p && p.variants.length ? `<select class="select" id="v${i}" data-k="variant"><option value="">Pilih…</option>${p.variants.map((v) => `<option ${v.name === it.variant ? 'selected' : ''} value="${esc(v.name)}">${esc(v.name)}${v.price != null && v.price !== p.price ? ` · ${rp(v.price)}` : ''}</option>`).join('')}</select>` : '<input class="input" disabled value="—">'}</div>
          <div class="field"><span class="label">Jumlah</span><div class="qty"><button type="button" data-q="-1" aria-label="Kurangi">−</button><input type="number" min="1" data-k="qty" value="${it.qty}" aria-label="Jumlah"><button type="button" data-q="1" aria-label="Tambah">+</button></div></div>
          ${c.items.length > 1 ? `<button type="button" class="icon-x" data-rm aria-label="Hapus baris">${icons.x}</button>` : '<span></span>'}
        </div>`;
      }).join('');
    };
    const drawSum = () => {
      let total = 0;
      const lines = c.items.filter((i) => i.productId).map((i) => {
        const p = prod(i.productId); const price = priceOf(p, i.variant); const sub = price * (Number(i.qty) || 0); total += sub;
        return `<div class="sum-line"><span>${esc(p.name)}${i.variant ? ` · ${esc(i.variant)}` : ''} <span class="muted">×${i.qty}</span></span><b class="nowrap">${rp(sub)}</b></div>`;
      });
      if (c.voucher && c.voucher.sig !== cartSig(c)) revalidateVoucher();
      const disc = c.voucher && c.voucher.sig === cartSig(c) ? c.voucher.discount : 0;
      document.getElementById('sum').innerHTML = lines.length ? lines.join('') + (disc ? `<div class="sum-line voucher-line"><span>Voucher ${esc(c.voucher.code)}</span><b>−${rp(disc)}</b></div>` : '') + `<div class="sum-total"><span class="muted">Total</span><b>${rp(total - disc)}</b></div><p class="xs muted" style="margin:6px 0 0">Ongkir domestik (jika ada) diinformasikan admin.</p>` : '<p class="muted small">Pilih produk untuk melihat total.</p>';
    };
    const vcMsg = (html, bad) => { const m = document.getElementById('vcMsg'); if (m) { m.innerHTML = html; m.className = 'xs ' + (bad ? 'vc-bad' : 'vc-ok'); } };
    const applyVoucher = async (code) => {
      code = String(code || '').trim();
      if (!code) { c.voucher = null; c.voucherInput = ''; vcMsg(''); drawSum(); return; }
      if (!cartItems(c).length) { vcMsg('Pilih produk dulu ya.', true); return; }
      try {
        const { voucher } = await api('/api/public/voucher', { method: 'POST', body: { code, items: cartItems(c), username: c.username } });
        c.voucher = { ...voucher, sig: cartSig(c) }; c.voucherInput = voucher.code;
        vcMsg(`✓ Voucher ${esc(voucher.code)} dipakai: hemat ${rp(voucher.discount)}`);
      } catch (e) { c.voucher = null; vcMsg(esc(e.message), true); }
      drawSum();
    };
    let vcTimer;
    const revalidateVoucher = () => { clearTimeout(vcTimer); const code = c.voucher.code; vcTimer = setTimeout(() => applyVoucher(code), 350); };
    const vcIn = document.getElementById('f-vc');
    if (vcIn) {
      document.getElementById('vcApply').onclick = () => applyVoucher(vcIn.value);
      vcIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyVoucher(vcIn.value); } });
      vcIn.addEventListener('input', () => { c.voucherInput = vcIn.value; });
    }
    const proofBox = () => {
      const box = document.getElementById('proofBox');
      box.innerHTML = c.file ? `<div class="upload" style="cursor:default"><img class="thumb" src="${c.fileUrl}" alt=""><span><b>${esc(c.file.name)}</b><span class="hint">${Math.round(c.file.size / 1024)} KB</span></span><span class="spacer"></span><button type="button" class="btn btn-plain btn-sm" id="rmProof">Hapus</button></div>`
        : uploadBox('orderProof', 'Upload screenshot (opsional)');
      if (c.file) document.getElementById('rmProof').onclick = () => { c.file = null; c.fileUrl = ''; proofBox(); };
      else bindUpload(box.querySelector('input'), null, { onFile: (f, url) => { c.file = f; c.fileUrl = url; proofBox(); } });
    };

    rowsEl.addEventListener('change', (e) => {
      const row = e.target.closest('[data-i]'); if (!row) return;
      const it = c.items[row.dataset.i]; const k = e.target.dataset.k;
      if (k === 'productId') { it.productId = e.target.value; const p = prod(it.productId); it.variant = p && p.variants.length === 1 ? p.variants[0].name : ''; drawRows(); }
      if (k === 'variant') it.variant = e.target.value;
      if (k === 'qty') { it.qty = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1)); e.target.value = it.qty; }
      setErrors(form, null); drawSum();
    });
    rowsEl.addEventListener('click', (e) => {
      const row = e.target.closest('[data-i]'); if (!row) return;
      const it = c.items[row.dataset.i];
      const q = e.target.closest('[data-q]');
      if (q) { it.qty = Math.max(1, Math.min(999, (Number(it.qty) || 1) + Number(q.dataset.q))); row.querySelector('[data-k="qty"]').value = it.qty; drawSum(); }
      if (e.target.closest('[data-rm]')) { c.items.splice(Number(row.dataset.i), 1); drawRows(); drawSum(); }
    });
    document.getElementById('addRow').onclick = () => { c.items.push({ productId: '', variant: '', qty: 1 }); drawRows(); rowsEl.lastElementChild.querySelector('select').focus(); };
    form.addEventListener('input', (e) => { const n = e.target.name; if (n && n in c && e.target.type !== 'file') c[n] = e.target.value; });
    form.addEventListener('submit', (e) => { e.preventDefault(); review(); });
    drawRows(); drawSum(); proofBox();
  }

  function validateCart(c) {
    const f = {};
    if (c.name.trim().length < 2) f.name = 'Nama wajib diisi';
    if (!/^@?[A-Za-z0-9_.]{1,30}$/.test(c.username.trim())) f.username = 'Username hanya huruf, angka, _ atau .';
    if (!/^0\d{8,14}$/.test(c.contact.replace(/\D/g, '').replace(/^62/, '0'))) f.contact = 'Nomor WhatsApp tidak valid, contoh 081234567890';
    const rows = c.items.filter((i) => i.productId);
    if (!rows.length) f.items = 'Pilih minimal satu produk';
    else for (const i of rows) { const p = prod(i.productId); if (p.variants.length && !i.variant) { f.items = `Pilih variasi untuk ${p.name}`; break; } }
    if (c.orderLink.trim() && !/^https?:\/\//i.test(c.orderLink.trim())) f.orderLink = 'Link harus diawali http:// atau https://';
    return f;
  }

  async function review() {
    const c = S.cart; const form = document.getElementById('of');
    const f = validateCart(c);
    if (Object.keys(f).length) { setErrors(form, f); toast('Lengkapi data yang ditandai ya', 'bad'); return; }
    const rows = c.items.filter((i) => i.productId);
    const total = rows.reduce((a, i) => a + priceOf(prod(i.productId), i.variant) * i.qty, 0);
    const disc = c.voucher && c.voucher.sig === cartSig(c) ? c.voucher.discount : 0;
    const el = openSheet({
      title: 'Periksa order kamu',
      body: `<div class="box"><dl class="kv"><dt>Nama</dt><dd>${esc(c.name.trim())}</dd><dt>Username</dt><dd>@${esc(c.username.trim().replace(/^@/, ''))}</dd><dt>WhatsApp</dt><dd>${esc(c.contact.trim())}</dd></dl></div>
        <div class="box">${rows.map((i) => { const p = prod(i.productId); return `<div class="sum-line"><span>${esc(p.name)}${i.variant ? ` · ${esc(i.variant)}` : ''} ×${i.qty}</span><b>${rp(priceOf(p, i.variant) * i.qty)}</b></div>`; }).join('')}
        ${disc ? `<div class="sum-line"><span>Voucher ${esc(c.voucher.code)}</span><b>−${rp(disc)}</b></div>` : ''}
        <div class="sum-total"><span class="muted">Total</span><b>${rp(total - disc)}</b></div></div>
        ${c.orderLink || c.note || c.file ? `<div class="box small">${c.orderLink ? `<p>Link: ${esc(c.orderLink)}</p>` : ''}${c.note ? `<p class="pre">Catatan: ${esc(c.note)}</p>` : ''}${c.file ? `<img src="${c.fileUrl}" alt="Bukti order" style="max-height:160px;border-radius:10px">` : ''}</div>` : ''}
        <div id="revErr" style="margin-top:12px"></div>`,
      foot: '<button class="btn btn-ghost" data-close>Ubah</button><button class="btn btn-primary" id="send">Kirim order</button>'
    });
    const btn = el.querySelector('#send');
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = 'Mengirim…';
      const fd = new FormData();
      fd.append('name', c.name.trim()); fd.append('username', c.username.trim()); fd.append('contact', c.contact.trim());
      fd.append('items', JSON.stringify(rows.map((i) => ({ productId: i.productId, variant: i.variant, qty: i.qty }))));
      fd.append('orderLink', c.orderLink.trim()); fd.append('note', c.note.trim());
      if (disc) fd.append('voucherCode', c.voucher.code);
      if (c.file) fd.append('orderProof', c.file, c.file.name);
      try {
        const { order } = await api('/api/public/orders', { method: 'POST', form: fd });
        S.lastOrder = { ...order, contact: c.contact.trim() };
        try { sessionStorage.setItem('gom_last', JSON.stringify(S.lastOrder)); } catch { /* */ }
        S.cart = null;
        closeSheet();
        await load();
        location.hash = 'berhasil';
      } catch (err) {
        el.querySelector('#revErr').innerHTML = `<div class="alert alert-bad">${esc(err.message)}${err.fields ? '<br>' + esc(Object.values(err.fields).join(' · ')) : ''}</div>`;
        btn.disabled = false; btn.textContent = 'Kirim order';
        if (err.status === 422) await load();
      }
    };
  }

  function pageSuccess() {
    let o = S.lastOrder;
    if (!o) { try { o = JSON.parse(sessionStorage.getItem('gom_last') || 'null'); } catch { o = null; } }
    if (!o) { location.replace('#produk'); return; }
    const msg = `Halo admin ${S.go.goName}! Aku sudah order.\n\nOrder ID: ${o.id}\nNama: ${o.memberName} (@${o.username})\n${o.items.map((i) => `- ${i.name}${i.variant ? ` (${i.variant})` : ''} x${i.qty}`).join('\n')}\nTotal: ${rp(o.total)}\n\nTerima kasih!`;
    app.innerHTML = `<div class="wrap page fade-in"><div class="narrow">
      <div class="center" style="margin-bottom:8px"><img class="success-mascot" src="${esc(S.go.logoWide || 'img/mascot-bunny.png')}" alt="">
      <h1 class="title-xl">Order terkirim</h1>
      <p class="muted">Terima kasih, ${esc(o.memberName)}. Simpan Order ID kamu ya.</p></div>
      <div class="card card-pad tape blue" style="margin-top:22px">
        <div class="idbox"><div><div class="k">Order ID</div><div class="v">${esc(o.id)}</div></div><button class="btn btn-ghost btn-sm" id="cp">${icons.copy} Copy Order ID</button></div>
        ${o.items.map((i) => `<div class="sum-line"><span>${esc(i.name)}${i.variant ? ` · ${esc(i.variant)}` : ''} ×${i.qty}</span><b>${rp(i.subtotal)}</b></div>`).join('')}
        ${o.discount ? `<div class="sum-line"><span>Voucher ${esc(o.voucherCode)}</span><b>−${rp(o.discount)}</b></div>` : ''}
        <div class="sum-total"><span class="muted">Total tagihan</span><b>${rp(o.total)}</b></div>
        <div class="section-label">Cara pembayaran</div>
        ${payInfoHtml()}
        <div class="row" style="margin-top:20px">
          <button class="btn btn-primary" id="payNow">${icons.card} Upload bukti pembayaran</button>
          <a class="btn btn-wa" href="${waLink(S.go.contact, msg)}" target="_blank" rel="noopener">${icons.wa} Kabari admin</a>
          <button class="btn btn-ghost" id="nota">${icons.receipt} Lihat nota</button>
        </div>
      </div>
      <p class="center small" style="margin-top:16px"><a href="#produk">← Kembali ke produk</a></p>
    </div></div>`;
    document.getElementById('cp').onclick = async () => toast((await copyText(o.id)) ? 'Order ID disalin' : 'Gagal menyalin', 'ok');
    document.getElementById('nota').onclick = () => window.UI.showInvoice({ ...o, paid: 0, remaining: o.total, payments: [] }, S.go);
    document.getElementById('payNow').onclick = () => { S.check = { orderId: o.id, last4: String(o.contact).replace(/\D/g, '').slice(-4), auto: true, pay: true }; location.hash = 'cek'; };
  }

  /* ------------------------------------------------------------ */
  /* Check order & pay                                             */
  /* ------------------------------------------------------------ */
  function pageCheck() {
    const pre = S.check || {};
    app.innerHTML = `<div class="wrap page fade-in"><div class="narrow">
      <h1 class="title-xl" style="margin-top:18px">Cek pesanan</h1>
      <p class="lead">Masukkan Order ID dan 4 digit terakhir nomor WhatsApp yang kamu pakai saat order.</p>
      <form class="card card-pad" id="cf" novalidate>
        <div class="grid-2">
          <div class="field"><label for="c-id">Order ID</label><input class="input mono" id="c-id" name="orderId" placeholder="GO-261219-ABCD" autocapitalize="characters" autocomplete="off" value="${esc(pre.orderId || '')}"></div>
          <div class="field"><label for="c-4">4 digit terakhir WhatsApp</label><input class="input" id="c-4" name="last4" inputmode="numeric" maxlength="4" placeholder="1234" autocomplete="off" value="${esc(pre.last4 || '')}"></div>
        </div>
        <button class="btn btn-primary btn-block" type="submit">${icons.search} Cek status</button>
      </form>
      <div id="res" style="margin-top:18px" aria-live="polite"></div>
    </div></div>`;
    const form = document.getElementById('cf');
    form.addEventListener('submit', (e) => { e.preventDefault(); doCheck(form.orderId.value.trim(), form.last4.value.trim()); });
    if (pre.auto) { doCheck(pre.orderId, pre.last4, pre.pay); S.check = null; }
  }
  async function doCheck(orderId, last4, openPay) {
    const res = document.getElementById('res');
    if (!orderId || !/^\d{4}$/.test(last4)) { res.innerHTML = '<div class="alert alert-bad">Isi Order ID dan tepat 4 digit angka.</div>'; return; }
    res.innerHTML = loader();
    try {
      const { order: o } = await api('/api/public/check', { method: 'POST', body: { orderId, last4 } });
      renderCheck(o, last4, openPay);
    } catch (err) { res.innerHTML = `<div class="alert alert-bad">${esc(err.message)}</div>`; }
  }
  function shopeeHtml(o) {
    const sh = o.shopee;
    if (!sh || !sh.link) return '';
    return `<div class="section-label">Checkout Shopee</div><div class="shopee-box">
      ${sh.done ? `<div class="alert alert-ok" style="margin-bottom:10px">✓ Kamu sudah checkout${sh.orderNo ? ` · No. pesanan <b class="mono">${esc(sh.orderNo)}</b>` : ''}. Terima kasih ♡</div>` : '<p class="small" style="margin:0 0 8px">Pembayaranmu sudah dikonfirmasi ♡ Admin sudah mengirim link checkout Shopee untukmu:</p>'}
      ${sh.note ? `<p class="pre" style="margin:0 0 10px;font-weight:600">${esc(sh.note)}</p>` : ''}
      <a class="btn btn-shopee" href="${esc(sh.link)}" target="_blank" rel="noopener noreferrer">${icons.bag} Buka link checkout Shopee</a>
      ${sh.done ? '' : `<div class="shopee-confirm"><label class="label" for="shNo">Sudah checkout? Konfirmasi di sini</label>
        <div class="row" style="flex-wrap:nowrap"><input class="input" id="shNo" maxlength="40" placeholder="No. pesanan Shopee (opsional)"><button class="btn btn-primary btn-sm" id="shDone">Sudah checkout</button></div></div>`}
    </div>`;
  }
  function renderCheck(o, last4, openPay) {
    const res = document.getElementById('res');
    const idx = FLOW.indexOf(o.status);
    const pendingPay = o.payments.filter((p) => p.status === 'pending');
    res.innerHTML = `<div class="card card-pad fade-in tape" style="margin-top:12px">
      <div class="row" style="margin-bottom:6px"><span class="mono" style="font-weight:700">${esc(o.id)}</span><span class="spacer"></span>${badge(o.status)}</div>
      <p class="small muted" style="margin:0 0 10px">${esc(o.memberName)} · @${esc(o.username)} · ${fmtDateTime(o.createdAt)}</p>
      ${o.status === 'Cancelled' ? '<div class="alert alert-bad">Order ini dibatalkan. Hubungi admin jika ada pertanyaan.</div>'
        : `<div class="stepper">${FLOW.map((s, i) => `<div class="st ${i <= idx ? 'done' : ''}"><div class="bar"></div><span>${FLOW_LABEL[s]}</span></div>`).join('')}</div>`}
      <div class="section-label">Pesanan</div>
      ${o.items.map((i) => `<div class="sum-line"><span>${esc(i.name)}${i.variant ? ` · ${esc(i.variant)}` : ''} ×${i.qty}</span><b>${rp(i.subtotal)}</b></div>`).join('')}
      ${o.discount ? `<div class="sum-line"><span>Voucher ${esc(o.voucherCode)}</span><b>−${rp(o.discount)}</b></div>` : ''}
      ${o.shippingFee ? `<div class="sum-line"><span>Ongkir</span><b>${rp(o.shippingFee)}</b></div>` : ''}
      ${o.extraFee ? `<div class="sum-line"><span>Biaya tambahan</span><b>${rp(o.extraFee)}</b></div>` : ''}
      <div class="section-label">Pembayaran</div>
      <dl class="kv"><dt>Total tagihan</dt><dd>${rp(o.total)}</dd><dt>Sudah dibayar</dt><dd style="color:var(--ok)">${rp(o.paid)}</dd><dt class="total">Sisa tagihan</dt><dd class="total">${rp(o.remaining)}</dd>${o.overpaid ? `<dt>Lebih bayar</dt><dd>${rp(o.overpaid)}</dd>` : ''}${o.payDeadline && o.remaining > 0 ? `<dt>Batas pembayaran</dt><dd${o.overdue ? ' style="color:var(--bad)"' : ''}>${fmtDate(o.payDeadline)}${o.overdue ? ' · sudah lewat' : ''}</dd>` : ''}</dl>
      ${o.overdue ? '<div class="alert alert-bad" style="margin-top:8px">Batas pembayaran sudah lewat. Segera lunasi atau hubungi admin ya.</div>' : ''}${o.overpaid ? `<div class="alert alert-info" style="margin-top:8px">Pembayaranmu lebih ${rp(o.overpaid)}. Admin akan mengembalikan kelebihannya.</div>` : ''}
      <div class="row" style="margin-top:8px">${payBadge(o.paymentStatus)}${pendingPay.length ? `<span class="badge b-warn">${pendingPay.length} menunggu konfirmasi</span>` : ''}</div>
      ${o.payments.length ? `<table class="tbl" style="margin-top:10px"><tbody>${o.payments.map((p) => `<tr><td>${fmtDate(p.date)}</td><td>${esc(p.type)}</td><td class="num"${p.type === 'Refund' ? ' style="color:var(--bad)"' : ''}>${p.type === 'Refund' ? '−' : ''}${rp(p.amount)}</td><td class="right">${badge(p.status)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${shopeeHtml(o)}
      ${o.shipping && (o.shipping.resi || o.shipping.eta || o.shipping.status !== 'Belum dikirim') ? `<div class="section-label">Pengiriman</div>
        <dl class="kv"><dt>Status</dt><dd>${esc(o.shipping.status)}</dd>${o.shipping.courier ? `<dt>Kurir</dt><dd>${esc(o.shipping.courier)}</dd>` : ''}${o.shipping.resi ? `<dt>No. resi</dt><dd class="mono">${esc(o.shipping.resi)}</dd>` : ''}${o.shipping.eta ? `<dt>Estimasi tiba</dt><dd>${fmtDate(o.shipping.eta)}</dd>` : ''}</dl>${o.shipping.resi ? `<button class="btn btn-ghost btn-sm" style="margin-top:10px" data-track="${esc(o.shipping.resi)}">${icons.truck} Lacak paket</button>` : ''}` : ''}
      <div class="section-label">Riwayat</div>
      <ul class="timeline">${[...o.history].reverse().map((h) => `<li>${esc(h.text)}<time>${fmtDateTime(h.at)}</time></li>`).join('')}</ul>
      <div class="row" style="margin-top:8px">
        ${o.remaining > 0 && o.status !== 'Cancelled' ? `<button class="btn btn-primary" id="pay">${icons.card} Upload bukti pembayaran</button>` : ''}
        <button class="btn btn-ghost" id="ckNota">${icons.receipt} Lihat nota</button>
        <a class="btn btn-ghost" href="${waLink(S.go.contact, `Halo admin! Aku mau tanya order ${o.id}.`)}" target="_blank" rel="noopener">${icons.wa} Tanya admin</a>
      </div>
      ${o.canReview ? `<div class="review-cta"><div><b>Pesananmu sudah sampai? ♡</b><span class="small">Ceritakan pengalamanmu supaya member lain makin yakin.</span></div><button class="btn btn-primary btn-sm" id="ckReview">★ Tulis testimoni</button></div>` : ''}
      ${o.hasReview ? '<p class="small muted center" style="margin:14px 0 0">Terima kasih sudah mengirim testimoni ♡</p>' : ''}
      <div>
      </div>
    </div>`;
    document.getElementById('ckNota').onclick = () => window.UI.showInvoice(o, S.go);
    document.getElementById('shDone')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        const r = await api('/api/public/shopee', { method: 'POST', body: { orderId: o.id, last4, orderNo: document.getElementById('shNo').value.trim() } });
        toast('Terima kasih! Checkout Shopee kamu sudah tercatat ♡', 'ok'); window.MOTION && window.MOTION.confetti(); renderCheck(r.order, last4);
      } catch (x) { toast(x.message, 'bad'); btn.disabled = false; }
    });
    document.getElementById('ckReview')?.addEventListener('click', () => reviewSheet(o, last4));
    res.querySelector('[data-track]')?.addEventListener('click', (e) => { S.resi = { resi: e.currentTarget.dataset.track, auto: true }; location.hash = 'resi'; });
    const payBtn = document.getElementById('pay');
    if (payBtn) payBtn.onclick = () => paySheet(o, last4);
    if (openPay && payBtn) paySheet(o, last4);
  }
  function paySheet(o, last4) {
    const el = openSheet({
      title: 'Upload bukti pembayaran',
      body: `<form id="pf" novalidate>
        <dl class="kv box" style="margin-bottom:16px"><dt>Order</dt><dd class="mono">${esc(o.id)}</dd><dt>Total</dt><dd>${rp(o.total)}</dd><dt>Sudah dibayar</dt><dd>${rp(o.paid)}</dd><dt class="total">Sisa tagihan</dt><dd class="total">${rp(o.remaining)}</dd></dl>
        ${payInfoHtml()}
        <div class="field"><span class="label">Jenis pembayaran</span><div class="seg" id="ptype">
          <button type="button" data-t="DP" class="${o.paid === 0 ? 'on' : ''}">DP</button><button type="button" data-t="${o.paid === 0 ? 'Lunas' : 'Pelunasan'}" class="${o.paid > 0 ? 'on' : ''}">${o.paid === 0 ? 'Bayar lunas' : 'Pelunasan'}</button></div></div>
        <div class="field" data-f="amount"><label class="req" for="p-amt">Nominal transfer</label><div class="prefix"><span>${esc(window.UI.curSymbol())}</span><input class="input" id="p-amt" name="amount" inputmode="numeric" placeholder="0" value="${o.paid > 0 ? o.remaining : ''}"></div>
          <div class="row" style="gap:6px"><button type="button" class="btn btn-plain btn-sm" data-amt="${Math.ceil(o.remaining / 2)}">50% (${rp(Math.ceil(o.remaining / 2))})</button><button type="button" class="btn btn-plain btn-sm" data-amt="${o.remaining}">Semua sisa (${rp(o.remaining)})</button></div></div>
        <div class="field" data-f="date"><label for="p-date">Tanggal transfer</label><input class="input" id="p-date" name="date" type="date" value="${localToday()}" max="${localToday()}"></div>
        <div class="field" data-f="proof"><span class="label req">Bukti transfer</span>${uploadBox('proof', 'Pilih screenshot bukti transfer')}</div>
        <div id="pErr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="pSend">Kirim bukti</button>'
    });
    let type = o.paid === 0 ? 'DP' : 'Pelunasan'; let file = null;
    const amt = el.querySelector('#p-amt');
    el.querySelector('#ptype').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; type = b.dataset.t; el.querySelectorAll('#ptype button').forEach((x) => x.classList.toggle('on', x === b)); if (type !== 'DP') amt.value = o.remaining; });
    el.querySelectorAll('[data-amt]').forEach((b) => b.addEventListener('click', () => { amt.value = b.dataset.amt; if (Number(b.dataset.amt) === o.remaining) { type = o.paid === 0 ? 'Lunas' : 'Pelunasan'; el.querySelectorAll('#ptype button').forEach((x) => x.classList.toggle('on', x.dataset.t === type)); } }));
    amt.addEventListener('input', () => { const v = amt.value.replace(/\D/g, ''); amt.value = v ? Number(v).toLocaleString('id-ID') : ''; });
    bindUpload(el.querySelector('input[name=proof]'), el.querySelector('.upload .thumb'), { onFile: (f) => { file = f; } });
    el.querySelector('#pSend').onclick = async () => {
      const form = el.querySelector('#pf');
      const amount = Number(amt.value.replace(/\D/g, ''));
      const errs = {};
      if (!amount) errs.amount = 'Isi nominal transfer'; else if (amount > o.remaining) errs.amount = `Maksimal ${rp(o.remaining)}`;
      if (!file) errs.proof = 'Upload bukti transfer';
      setErrors(form, Object.keys(errs).length ? errs : null);
      if (Object.keys(errs).length) return;
      const btn = el.querySelector('#pSend'); btn.disabled = true; btn.textContent = 'Mengirim…';
      const fd = new FormData();
      fd.append('orderId', o.id); fd.append('last4', last4); fd.append('amount', String(amount)); fd.append('type', type);
      fd.append('date', form.date.value); fd.append('proof', file, file.name);
      try {
        const { order } = await api('/api/public/payments', { method: 'POST', form: fd });
        closeSheet();
        toast('Bukti pembayaran terkirim. Admin akan mengonfirmasi.', 'ok');
        renderCheck(order, last4);
      } catch (err) {
        el.querySelector('#pErr').innerHTML = `<div class="alert alert-bad">${esc(err.message)}</div>`;
        setErrors(form, err.fields); btn.disabled = false; btn.textContent = 'Kirim bukti';
      }
    };
  }

  /* ------------------------------------------------------------ */
  /* Cek resi                                                      */
  /* ------------------------------------------------------------ */
  function pageResi() {
    const pre = S.resi || {};
    app.innerHTML = `<div class="wrap page fade-in"><div class="narrow">
      <h1 class="title-xl" style="margin-top:18px">Cek resi</h1>
      <p class="lead">Masukkan nomor resi dari admin untuk melihat posisi paketmu.</p>
      <form class="resi-form" id="rf" novalidate>
        <label class="sr-only" for="r-no">Nomor resi</label>
        <input class="input mono" id="r-no" name="resi" placeholder="Nomor resi" autocapitalize="characters" autocomplete="off" value="${esc(pre.resi || '')}">
        <button class="btn btn-primary" type="submit">${icons.search} Lacak</button>
      </form>
      <p class="xs muted" style="margin:12px 4px 0">Lupa nomor resi? Buka <a href="#cek">Cek Pesanan</a> pakai Order ID kamu.</p>
      <div id="rres" aria-live="polite"></div>
    </div></div>`;
    const f = document.getElementById('rf');
    f.addEventListener('submit', (e) => { e.preventDefault(); doTrack(f.resi.value); });
    if (pre.auto) { doTrack(pre.resi); S.resi = null; } else f.resi.focus();
  }
  async function doTrack(resi, refresh) {
    const out = document.getElementById('rres');
    resi = String(resi || '').trim();
    if (resi.length < 5) { out.innerHTML = '<div class="alert alert-bad" style="margin-top:18px">Masukkan nomor resi yang valid.</div>'; return; }
    out.innerHTML = loader();
    try {
      const t = await api('/api/public/track', { method: 'POST', body: { resi, refresh: !!refresh } });
      out.innerHTML = trackHtml(t);
      out.querySelector('#rcopy')?.addEventListener('click', async () => toast((await copyText(t.resi)) ? 'Nomor resi disalin' : 'Gagal menyalin', 'ok'));
      out.querySelector('#rrefresh')?.addEventListener('click', () => doTrack(t.resi, true));
    } catch (err) { out.innerHTML = `<div class="alert alert-bad" style="margin-top:18px">${esc(err.message)}</div>`; }
  }
  function trackHtml(t) {
    const L = t.live || {};
    const hasLive = L.available && !L.error && L.manifest;
    const headline = hasLive ? (L.delivered ? 'Paket sudah diterima' : (L.manifest[0] ? L.manifest[0].desc : (L.status || t.shippingStatus))) : t.shippingStatus;
    return `<div class="card card-pad resi-card fade-in tape blue">
      <div class="resi-top"><div><div class="xs muted">${esc(t.courier || 'Kurir')}</div><div class="resi-num">${esc(t.resi)}</div></div>
        <button class="btn btn-ghost btn-sm" id="rcopy">${icons.copy} Salin</button></div>
      <div class="resi-status">${esc(headline)}</div>
      <div class="resi-meta"><span>Untuk <b>${esc(t.name)}</b></span><span>${t.itemCount} item</span>${t.eta ? `<span>Estimasi tiba <b>${fmtDate(t.eta)}</b></span>` : ''}${hasLive && L.destination ? `<span>Tujuan <b>${esc(L.destination)}</b></span>` : ''}</div>
      ${hasLive ? `<div class="track-live"><div class="section-label">Riwayat dari ${esc(L.courierName || t.courier)}${L.sample ? ' <span class="badge b-warn">contoh preview</span>' : ''}</div>
        <ul class="timeline">${L.manifest.map((m) => `<li>${esc(m.desc)}${m.city ? ` <span class="muted">· ${esc(m.city)}</span>` : ''}<time>${esc(fmtDate(m.date))}${m.time ? `, ${esc(m.time.slice(0, 5))}` : ''}</time></li>`).join('')}</ul>
        <div class="row"><span class="track-note">Diperbarui ${esc(fmtDateTime(L.checkedAt))}</span><span class="spacer"></span><button class="btn btn-plain btn-sm" id="rrefresh">Perbarui</button></div></div>`
        : `${L.error ? `<div class="alert alert-warn" style="margin-top:16px">${esc(L.error)}</div>` : ''}
        <div class="section-label">Update dari admin</div>
        <ul class="timeline">${t.history.map((h) => `<li>${esc(h.text)}<time>${fmtDateTime(h.at)}</time></li>`).join('')}</ul>
        <div class="alert alert-info" style="margin:6px 0 0">Mau lihat posisi paket langsung dari kurir? Salin nomor resi lalu cek di <a href="https://cekresi.com" target="_blank" rel="noopener">cekresi.com</a> atau aplikasi ${esc(t.courier || 'kurir')}.</div>`}
    </div>`;
  }

  const starRow = (avg) => `<span class="stars" aria-label="${avg} dari 5 bintang">${[1, 2, 3, 4, 5].map((n) => (avg >= n - 0.25 ? '★' : `<span>★</span>`)).join('')}</span>`;
  function testiCard(t) {
    return `<figure class="testi">
      ${t.photo ? `<button type="button" class="testi-photo" data-qris="${esc(t.photo)}" aria-label="Perbesar foto"><img src="${esc(t.photo)}" alt="Foto dari ${esc(t.name)}" loading="lazy"></button>` : ''}
      <div class="stars" aria-label="${t.rating} dari 5 bintang">${'★'.repeat(t.rating)}<span>${'★'.repeat(5 - t.rating)}</span></div>
      <blockquote>${esc(t.text)}</blockquote>
      <figcaption><b>${esc(t.name)}</b>${t.products.length ? ` · ${esc(t.products.slice(0, 2).join(', '))}` : ''}<br><small>${fmtDate(t.createdAt.slice(0, 10))}</small></figcaption></figure>`;
  }
  /** Testimonials page: rating summary, write form (verified by Order ID + 4 digit WA) and all reviews. */
  async function pageTesti() {
    const st = { productId: '', stars: '', photo: '', page: 1, rows: [] };
    app.innerHTML = `<div class="wrap page fade-in">
      <div class="sec-head"><h1 style="margin:0">Testimoni</h1><span class="muted small">Ulasan asli dari member yang pesanannya sudah sampai</span></div>
      <div class="testi-top">
        <section class="card card-pad" id="tsum">${loader()}</section>
        <section class="card card-pad">
          <h2 style="margin-top:0;font-size:1.2rem">Tulis testimoni</h2>
          <p class="small muted" style="margin-top:0">Masukkan Order ID dan 4 digit terakhir nomor WhatsApp kamu. Testimoni bisa ditulis setelah pesanan berstatus <b>Arrived</b> atau <b>Completed</b>.</p>
          <form id="twf" novalidate><div class="grid-2"><div class="field" data-f="orderId"><label class="req" for="tw-id">Order ID</label><input class="input mono" id="tw-id" name="orderId" placeholder="GO-…" autocapitalize="characters"></div>
            <div class="field" data-f="last4"><label class="req" for="tw-4">4 digit terakhir WA</label><input class="input" id="tw-4" name="last4" inputmode="numeric" maxlength="4" placeholder="1234"></div></div>
            <div id="twmsg"></div><button class="btn btn-primary" type="submit">${icons.heart || '♡'} Tulis testimoni</button></form>
        </section>
      </div>
      <div class="toolbar" style="margin-top:18px">
        <select class="select" id="tfp" aria-label="Produk"><option value="">Semua produk</option>${S.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>
        <div class="seg" id="tfs">${[['', 'Semua'], ['5', '5★'], ['4', '4★'], ['3', '3★'], ['2', '2★'], ['1', '1★']].map(([v, l]) => `<button data-v="${v}" class="${v === '' ? 'on' : ''}">${l}</button>`).join('')}</div>
        <label class="check"><input type="checkbox" id="tfph"> Dengan foto</label>
      </div>
      <div id="tlist">${loader()}</div>
    </div>`;
    const load = async (more) => {
      if (!more) { st.page = 1; st.rows = []; }
      let d; try { d = await api('/api/public/testimonials', { query: { productId: st.productId, stars: st.stars, photo: st.photo, page: st.page, pageSize: 12 } }); } catch (e) { document.getElementById('tlist').innerHTML = `<div class="alert alert-bad">${esc(e.message)}</div>`; return; }
      st.rows = st.rows.concat(d.rows);
      const sm = d.filtered;
      document.getElementById('tsum').innerHTML = sm.count ? `<div class="rate-big"><b>${String(sm.avg).replace('.', ',')}</b><div>${starRow(sm.avg)}<div class="small muted">${sm.count} ulasan${st.productId ? ' untuk produk ini' : ''}</div></div></div>
        <div class="rate-dist">${sm.dist.map((x) => `<div><span>${x.stars}★</span><i><em style="width:${sm.count ? (x.count / sm.count) * 100 : 0}%"></em></i><span>${x.count}</span></div>`).join('')}</div>`
        : `<div class="testi-empty" style="box-shadow:none;padding:0"><img src="img/mascot-bunny.png" alt=""><div><b>Belum ada ulasan${st.productId ? ' untuk produk ini' : ''}</b><p class="small muted" style="margin:2px 0 0">Jadilah yang pertama menulis testimoni ♡</p></div></div>`;
      document.getElementById('tlist').innerHTML = st.rows.length ? `<div class="testi-grid">${st.rows.map(testiCard).join('')}</div>${d.page < d.pages ? '<div style="text-align:center;margin-top:18px"><button class="btn btn-ghost" id="tmore">Muat lebih banyak</button></div>' : ''}` : (sm.count ? `<div class="card">${empty('Tidak ada ulasan yang cocok', 'Coba ubah filter bintang atau foto.')}</div>` : '');
      document.getElementById('tmore')?.addEventListener('click', () => { st.page++; load(true); });
    };
    document.getElementById('tfp').onchange = (e) => { st.productId = e.target.value; load(); };
    document.getElementById('tfs').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.stars = b.dataset.v; app.querySelectorAll('#tfs button').forEach((x) => x.classList.toggle('on', x === b)); load(); };
    document.getElementById('tfph').onchange = (e) => { st.photo = e.target.checked ? '1' : ''; load(); };
    const f = document.getElementById('twf');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const id = f.orderId.value.trim().toUpperCase(); const last4 = f.last4.value.trim(); const msg = document.getElementById('twmsg');
      const errs = {}; if (!id) errs.orderId = 'Wajib diisi'; if (!/^\d{4}$/.test(last4)) errs.last4 = '4 digit angka';
      if (Object.keys(errs).length) return setErrors(f, errs);
      setErrors(f, null); msg.innerHTML = '';
      try {
        const { order } = await api('/api/public/check', { method: 'POST', body: { orderId: id, last4 } });
        if (order.hasReview) { msg.innerHTML = '<div class="alert alert-ok">Kamu sudah mengirim testimoni untuk order ini. Terima kasih ♡</div>'; return; }
        if (!order.canReview) { msg.innerHTML = `<div class="alert alert-info">Pesanan <b class="mono">${esc(order.id)}</b> masih berstatus <b>${esc(order.status)}</b>. Testimoni bisa ditulis setelah pesanan sampai ya ♡</div>`; return; }
        reviewSheet(order, last4, () => { f.reset(); msg.innerHTML = '<div class="alert alert-ok">Terima kasih! Testimonimu sedang dicek admin dan akan tampil setelah disetujui ♡</div>'; });
      } catch (x) { msg.innerHTML = `<div class="alert alert-bad">${esc(x.message)}</div>`; }
    };
    load();
  }
  function reviewSheet(o, last4, onDone) {
    let rating = 5; let photo = null;
    const el = openSheet({
      title: 'Tulis testimoni',
      body: `<form id="rvf" novalidate>
        <p class="muted small" style="margin-top:0">Untuk order <b class="mono">${esc(o.id)}</b>. Testimoni akan tampil di halaman GO setelah dicek admin.</p>
        <div class="field" data-f="rating"><span class="label req">Rating</span><div class="star-pick" id="stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" class="on" aria-label="${n} bintang">★</button>`).join('')}</div></div>
        <div class="field" data-f="text"><label class="req" for="rv-t">Ceritakan pengalamanmu</label><textarea class="textarea" id="rv-t" name="text" maxlength="600" placeholder="Barangnya gimana? Adminnya gimana? ♡"></textarea><span class="hint"><span id="rvc">0</span>/600 karakter</span></div>
        <div class="field"><span class="label">Foto barang (opsional)</span>${uploadBox('photo', 'Upload foto unboxing')}</div>
        <div id="rvErr"></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary" id="rvSend">Kirim testimoni</button>'
    });
    const stars = el.querySelector('#stars');
    stars.onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; rating = Number(b.dataset.n); stars.querySelectorAll('button').forEach((x) => x.classList.toggle('on', Number(x.dataset.n) <= rating)); };
    const ta = el.querySelector('#rv-t'); ta.oninput = () => { el.querySelector('#rvc').textContent = ta.value.length; };
    bindUpload(el.querySelector('input[name=photo]'), el.querySelector('.upload .thumb'), { onFile: (f) => { photo = f; } });
    el.querySelector('#rvSend').onclick = async () => {
      const form = el.querySelector('#rvf');
      if (ta.value.trim().length < 10) { setErrors(form, { text: 'Minimal 10 karakter ya' }); return; }
      const btn = el.querySelector('#rvSend'); btn.disabled = true; btn.textContent = 'Mengirim…';
      const fd = new FormData();
      fd.append('orderId', o.id); fd.append('last4', last4); fd.append('rating', String(rating)); fd.append('text', ta.value.trim());
      if (photo) fd.append('photo', photo, photo.name);
      try {
        await api('/api/public/testimonials', { method: 'POST', form: fd });
        closeSheet(); toast('Terima kasih! Testimonimu sedang dicek admin ♡', 'ok');
        window.MOTION && window.MOTION.confetti();
        if (onDone) onDone(); else doCheck(o.id, last4);
      } catch (err) { el.querySelector('#rvErr').innerHTML = `<div class="alert alert-bad">${esc(err.message)}</div>`; btn.disabled = false; btn.textContent = 'Kirim testimoni'; }
    };
  }

  let cdTimer = null;
  function startCountdown() {
    clearInterval(cdTimer);
    const el = app.querySelector('.countdown'); if (!el) return;
    const to = new Date(el.dataset.to).getTime();
    const tick = () => {
      if (!document.body.contains(el)) { clearInterval(cdTimer); return; }
      let ms = Math.max(0, to - Date.now());
      const d = Math.floor(ms / 864e5); ms -= d * 864e5;
      const h = Math.floor(ms / 36e5); ms -= h * 36e5;
      const m = Math.floor(ms / 6e4); ms -= m * 6e4;
      const sec = Math.floor(ms / 1e3);
      const set = (u, v) => { const b = el.querySelector(`[data-u="${u}"]`); const t = u === 'd' ? String(v) : String(v).padStart(2, '0'); if (b.textContent !== t) { b.textContent = t; b.classList.remove('flip'); void b.offsetWidth; b.classList.add('flip'); } };
      set('d', d); set('h', h); set('m', m); set('s', sec);
      if (to - Date.now() <= 0) { clearInterval(cdTimer); el.querySelector('.cd-label').textContent = 'Sudah ditutup'; }
    };
    tick(); cdTimer = setInterval(tick, 1000);
  }

  function payInfoHtml() {
    const g = S.go;
    return `${g.qris ? `<div class="qris"><button type="button" class="qris-img" data-qris="${esc(g.qris)}" aria-label="Perbesar QRIS"><img src="${esc(g.qris)}" alt="QRIS ${esc(g.goName)}"></button>
        <div class="qris-side"><b>Bayar pakai QRIS</b><span class="small muted">Scan dari m-banking atau e-wallet apa saja. Ketuk gambar untuk memperbesar.</span>
        ${window.GO_PREVIEW ? '' : `<a class="btn btn-ghost btn-sm" href="${esc(g.qris)}" download="QRIS-${esc(g.goName.replace(/[^\w-]+/g, '-'))}.jpg">Simpan QRIS</a>`}</div></div>` : ''}
      ${g.paymentInfo ? `<div class="alert alert-info pre" style="margin:12px 0 0">${esc(g.paymentInfo)}</div>` : ''}`;
  }
  document.addEventListener('click', (e) => {
    const q = e.target.closest('[data-qris]'); if (!q) return;
    const ov = document.createElement('div'); ov.className = 'overlay dialog-overlay'; ov.style.cssText = 'display:grid;place-items:center;padding:18px;cursor:zoom-out;z-index:160';
    ov.innerHTML = `<img src="${esc(q.dataset.qris)}" alt="QRIS" style="max-width:min(460px,100%);max-height:92vh;border-radius:14px;background:#fff;box-shadow:var(--sh-lg)">`;
    ov.onclick = () => ov.remove(); document.body.appendChild(ov);
  });

  function coverArt() {
    return `<svg viewBox="0 0 400 300" aria-hidden="true"><circle cx="300" cy="80" r="60" fill="#FFEDB3"/><circle cx="90" cy="230" r="44" fill="#FAD9E3"/>
      <path d="M130 120h140l-12 120a10 10 0 0 1-10 9H152a10 10 0 0 1-10-9z" fill="#fff" stroke="#D2507A" stroke-width="5" stroke-linejoin="round"/>
      <path d="M165 120v-14a35 35 0 0 1 70 0v14" fill="none" stroke="#D2507A" stroke-width="5" stroke-linecap="round"/>
      <path d="M200 205c-3-4-26-17-26-33a14 14 0 0 1 26-7 14 14 0 0 1 26 7c0 16-23 29-26 33z" fill="#F6A9C0"/></svg>`;
  }

  /* ------------------------------------------------------------ */
  async function render() {
    const key = location.hash.replace('#', '') || 'produk';
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === key || (key === 'berhasil' && a.dataset.nav === 'order')));
    document.querySelector('.pub-links a.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    if (!S.go || key === 'produk' || key === 'order') {
      if (!S.go) app.innerHTML = loader();
      try { await load(); } catch (e) { app.innerHTML = `<div class="wrap page"><div class="alert alert-bad">${esc(e.message)}</div></div>`; return; }
    }
    window.scrollTo(0, 0);
    if (key === 'order') return pageOrder();
    if (key === 'berhasil') return pageSuccess();
    if (key === 'cek') return pageCheck();
    if (key === 'resi') return pageResi();
    if (key === 'testimoni') return pageTesti();
    if (key === 'faq') { pageProducts(); setTimeout(() => document.getElementById('faq')?.scrollIntoView({ behavior: 'smooth' }), 80); return; }
    return pageProducts();
  }
  document.getElementById('year').textContent = new Date().getFullYear();
  window.addEventListener('hashchange', render);
  render();
})();
