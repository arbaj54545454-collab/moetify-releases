/* ══════════════════════════════════════════════════════════════════════
   MOETIFY v2.8.3 · v283.js — small interaction polish loaded last
   · Home song card press ripple (instant visual feedback on tap)
   · Social video resilience: retry play on tap, recover from stale element
   · Chrome brand dot sync when unread count changes
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── 1 · Home card tap: ripple + pressed scale, fires before player work ─ */
  let lastTapEl = null, lastTapAt = 0;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('.card[data-ctx]') : null;
    if (!el) return;
    el.classList.add('pressed');
  }, { passive: true, capture: true });
  document.addEventListener('pointerup', () => {
    document.querySelectorAll('.card.pressed').forEach((el) => el.classList.remove('pressed'));
  }, { passive: true, capture: true });
  document.addEventListener('pointercancel', () => {
    document.querySelectorAll('.card.pressed').forEach((el) => el.classList.remove('pressed'));
  }, { passive: true, capture: true });
  document.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('.card[data-ctx]') : null;
    if (!el) return;
    const now = Date.now();
    if (el === lastTapEl && now - lastTapAt < 380) return;   // one ripple per tap burst
    lastTapEl = el; lastTapAt = now;
    if (el._tapT) clearTimeout(el._tapT);
    el.classList.remove('tap-fire');
    /* v3.1.10: restart the ripple without a synchronous forced reflow
       (reading offsetWidth mid-tap blocked the main thread on every card tap). */
    requestAnimationFrame(() => { try { el.classList.add('tap-fire'); } catch (er) {} });
    el._tapT = setTimeout(() => { try { el.classList.remove('tap-fire'); } catch (er) {} }, 380);
  }, true);

  /* ── 2 · Social videos: tap-to-play fallback when autoplay / controls fail ─ */
  function armVideo(v) {
    if (!v || v._v283) return;
    v._v283 = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.addEventListener('error', () => {
      v.classList.add('s2-vid-err');
      if (!v.getAttribute('controls')) v.setAttribute('controls', '');
    });
  }
  function scanVideos(scope) {
    try {
      (scope || document).querySelectorAll('video').forEach((v) => {
        if (v.closest('#social-root') || v.classList.contains('hero-video')) armVideo(v);
      });
    } catch (e) {}
  }
  /* viewer video: if autoplay is blocked, a tap anywhere on the video plays it */
  document.addEventListener('click', (e) => {
    const v = e.target && e.target.closest ? e.target.closest('.s2-viewer-in video, .s2-postmedia video') : null;
    if (!v) return;
    if (v.paused && v.readyState >= 2) {
      try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (er) {}
    }
  }, true);
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes || []) {
        if (!n || n.nodeType !== 1) continue;
        if (n.tagName === 'VIDEO') armVideo(n);
        else if (n.querySelectorAll) scanVideos(n);
      }
    }
  });
  function boot() {
    scanVideos(document);
    /* v3.1.10: observe ONLY Social's root, not the whole app body. Watching
       document.body meant every menu mount walked the new subtree with
       querySelectorAll('video') - pure overhead on every tab switch. */
    const sr = document.getElementById('social-root');
    if (sr) { try { mo.observe(sr, { childList: true, subtree: true }); } catch (e) {} }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* ── 3 · keep brand unread dot class in sync with the badge element ────── */
  const dotWatch = new MutationObserver(() => {
    document.querySelectorAll('.brand.brand-social').forEach((brand) => {
      const dot = brand.querySelector('[data-social-brand-dot]');
      if (!dot) return;
      brand.classList.toggle('has-unread', !dot.hidden);
    });
  });
  function watchBrand() {
    const dot = document.querySelector('[data-social-brand-dot]');
    if (dot) { dotWatch.observe(dot, { attributes: true, attributeFilter: ['hidden'] }); }
    document.querySelectorAll('.brand.brand-social').forEach((brand) => {
      const d = brand.querySelector('[data-social-brand-dot]');
      if (d) brand.classList.toggle('has-unread', !d.hidden);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(watchBrand, 500));
  else setTimeout(watchBrand, 500);
})();
