/* ══════════════════════════════════════════════════════════════════════
   MOETIFY v2.8.5 · v285.js — "Couldn't play" card dismissal lifecycle
   The card is visible only while it carries .on (v285.css). Besides the
   Search / Retry buttons it now also disappears when a track actually
   starts playing, when the user taps anywhere else, or when the app
   navigates to another tab.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function hidePf() {
    const el = document.getElementById('pf-card');
    if (el) el.classList.remove('on');
  }

  /* any deliberate tap dismisses the card — outside it, on its body, or on
     Search / Retry (those have their own handler that fires once, then hides) */
  document.addEventListener('click', (e) => {
    const el = document.getElementById('pf-card');
    if (!el || !el.classList.contains('on')) return;
    const btn = e.target && e.target.closest ? e.target.closest('[data-pf]') : null;
    if (btn) return;
    el.classList.remove('on');
  }, false);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Backspace') hidePf();
  }, false);

  const t = setInterval(() => {
    if (window.Player && typeof Player.on === 'function') {
      clearInterval(t);
      try {
        Player.on('track', hidePf);
        Player.on('state', () => { try { if (Player.playing) hidePf(); } catch (e) {} });
        Player.on('playing', hidePf);
      } catch (e) {}
    }
  }, 250);

  /* belt and braces: if a stale card somehow survived a route change */
  window.addEventListener('moetify:tab', hidePf);
  window.addEventListener('hashchange', hidePf);
})();
