/* ══════════════════════════════════════════════════════════════════════
   MOETIFY v2.8.4 · v284.js — interaction polish loaded last
   · instant press feedback on song rows and Social chat rows (paint only,
     zero layout reads inside the pointer handler)
   · recompute visible candidates lazily while the import sheet scrolls
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function rowOf(e) {
    if (!e.target || !e.target.closest) return null;
    return e.target.closest('.row[data-ctx], .s2-chatrow, .s2-fcard, .sp-cand');
  }
  let pressed = null;
  function clearPressed() {
    if (pressed) { try { pressed.classList.remove('pressed'); } catch (e) {} pressed = null; }
  }
  document.addEventListener('pointerdown', (e) => {
    const el = rowOf(e);
    if (!el) return;
    clearPressed();
    el.classList.add('pressed');
    pressed = el;
  }, { passive: true, capture: true });
  document.addEventListener('pointerup', clearPressed, { passive: true, capture: true });
  document.addEventListener('pointercancel', clearPressed, { passive: true, capture: true });
  window.addEventListener('scroll', clearPressed, { passive: true, capture: true });
})();
