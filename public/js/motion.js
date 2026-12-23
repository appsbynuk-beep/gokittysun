/* Motion helpers: reveal-on-scroll, number count-up, confetti, bell ring.
   Works on content rendered later by the app (watches the DOM). Does nothing
   for people who prefer reduced motion. */
(function () {
  'use strict';
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const api = { confetti() {} };
  window.MOTION = api;
  if (reduce || !('IntersectionObserver' in window)) return;

  const REVEAL = '.prod, .stat, .card, .pcard, .terms, .row-card, .timeline li, .tbl tbody tr, .legend button, .kv, .qris';
  const SKIP = '.sheet, .dialog, .notif, .summary, .login';
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target; el.classList.add('in'); io.unobserve(el);
      // hand the element back to its normal hover transitions once revealed
      setTimeout(() => { el.classList.remove('rv', 'in'); el.style.removeProperty('--rv-d'); }, 1300);
    });
  }, { threshold: 0.06, rootMargin: '0px 0px -20px 0px' });

  function reveal(root) {
    const list = [];
    if (root.matches && root.matches(REVEAL)) list.push(root);
    if (root.querySelectorAll) list.push(...root.querySelectorAll(REVEAL));
    let i = 0;
    for (const el of list) {
      if (el.dataset.rv || el.closest(SKIP)) continue;
      el.dataset.rv = '1';
      el.style.setProperty('--rv-d', `${Math.min(i++, 10) * 55}ms`);
      el.classList.add('rv');
      io.observe(el);
    }
  }

  /* Count numbers up: "Rp 1.333.000", "−Rp 346.000" or "12" */
  const NUM = '.stat .v, .fin-grid .v, .sum-total b';
  function countUp(root) {
    const list = [];
    if (root.matches && root.matches(NUM)) list.push(root);
    if (root.querySelectorAll) list.push(...root.querySelectorAll(NUM));
    for (const el of list) {
      if (el.dataset.counted) continue;
      const m = /^(−?Rp\s)?([\d.]+)$/.exec(el.textContent.trim());
      if (!m) continue;
      el.dataset.counted = '1';
      const prefix = m[1] || '';
      const target = Number(m[2].replace(/\./g, ''));
      if (!target || target < 3) continue;
      const fmt = (n) => (prefix ? prefix + Math.round(n).toLocaleString('id-ID') : String(Math.round(n)));
      const start = performance.now(); const dur = 900;
      const tick = (t) => {
        const p = Math.min(1, (t - start) / dur);
        el.textContent = fmt(target * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(tick); else el.textContent = fmt(target);
      };
      requestAnimationFrame(tick);
    }
  }

  api.confetti = function () {
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    const shapes = ['♡', '✦', '✿', '★', '♥', '✧', '●'];
    const colors = ['#F2A9BF', '#A9CBEB', '#F1CE6B', '#7A2E45', '#D9708F', '#FAD1DD'];
    let html = '';
    for (let i = 0; i < 46; i++) {
      const left = Math.random() * 100;
      const size = 12 + Math.random() * 18;
      html += `<i style="left:${left}%;font-size:${size}px;color:${colors[i % colors.length]};--dx:${(Math.random() * 160 - 80).toFixed(0)}px;--rot:${(Math.random() * 720 - 360).toFixed(0)}deg;--dur:${(2.4 + Math.random() * 1.8).toFixed(2)}s;--delay:${(Math.random() * 0.7).toFixed(2)}s">${shapes[i % shapes.length]}</i>`;
    }
    box.innerHTML = html;
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 5000);
  };

  function scan(node) {
    if (node.nodeType !== 1) return;
    reveal(node);
    countUp(node);
    if ((node.matches && node.matches('.success-mascot')) || (node.querySelector && node.querySelector('.success-mascot'))) setTimeout(api.confetti, 250);
  }
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) scan(n);
      // bell rings when the unread counter changes
      if (m.target && m.target.id === 'bellDot' || (m.target.parentElement && m.target.parentElement.id === 'bellDot')) {
        const dot = document.getElementById('bellDot');
        const n = dot && !dot.hidden ? parseInt(dot.textContent, 10) || 0 : 0;
        if (n > (api._lastBell || 0)) { const b = document.getElementById('bell'); if (b) { b.classList.remove('ring'); void b.offsetWidth; b.classList.add('ring'); } }
        api._lastBell = n;
      }
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  scan(document.body);
})();
