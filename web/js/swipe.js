/* ==========================================================================
   MOETIFY v3.0.1 - swipe.js
   Full-screen left / right swipe between the five dock sections:
     Home <-> World <-> Search <-> Library <-> Social
   and between Social's top-level roots (Feed, Explore, Chats, Profile).

   v3.0.1 rules
   - A gesture that starts inside a horizontal scroller (rails, chip rows,
     note strips, theme strips...) NEVER navigates — reaching the end of a
     rail does not hand the gesture over to the tab switcher.
   - Vertical scrolls never arm a horizontal swipe: the axis is locked once
     and only an unambiguous horizontal drag claims the gesture.
   - The shell follows the finger with a single translate3d; opacity is not
     animated while dragging (no offscreen compositing of the whole app).
   - Snap-back and cancel always restore the exact element that was dragged.
   - Tap-through: only a real horizontal drag suppresses the synthetic click,
     and never for the dock (dock taps are driven by pointerup in app.js).
   ========================================================================== */
(function () {
  'use strict';

  const ORDER = ['home', 'world', 'search', 'library', 'social'];
  const LABEL = { home: 'Home', world: 'World', search: 'Search', library: 'Library', social: 'Social' };
  const ICON = { home: 'home', world: 'globe', search: 'search', library: 'library', social: 'chat' };
  const S2_ORDER = ['feed', 'discover', 'inbox', 'profile'];
  const S2_LABEL = { feed: 'Home', discover: 'Explore', inbox: 'Chats', profile: 'Profile', library: 'Library' };
  const S2_ICON = { feed: 'home', discover: 'compass', inbox: 'chat', profile: 'user', library: 'library' };
  const HARD_SKIP = '#mini-player, .np, .np.on, .sheet, .sheet-back, .sheet-back.on, .s2-sheetwrap.on, .s2-viewerwrap.on, .med-ed, .adm-overlay, .adm-sheet, .connect-screen, .launchfilm, #launchfilm, #splash, #closing, .s2-picker, .s2-msgpop, .s2-onb, .lf-skip, .swipe-peek, #dock, #tabbar';
  const SOFT_SKIP = 'input, textarea, select, [contenteditable="true"], .s2-mrow, .s2-comp, .s2-mcomposer, .s2-mcol, .s2-emoji-row';
  const LOCK_PX = 12;
  const FOLLOW = 0.8;

  let active = false, sx = 0, sy = 0, st = 0, axis = '', mode = '', dir = 0, src = '';
  let w = 390, target = '', curIdx = -1, dragEl = null;
  let raf = 0, pendingX = 0, suppressClickUntil = 0, peekKey = '', peekOn = false;
  let peekEl = null, peekCard = null;
  let samples = [];
  let dragging = false;

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function haptic(ms) { try { if (window.UI && UI.haptic) UI.haptic(ms); else if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
  function root() { return document.documentElement; }
  function socialState() { try { return (window.Social && Social._ui) || null; } catch (e) { return null; } }
  function socialOpen() { try { const s = socialState(); return !!(s && s.open); } catch (e) { return false; } }
  function socialRoot() { return document.getElementById('social-root'); }
  function appIndex() {
    try {
      const t = window.App && App.tab;
      if (t === 'discover') return 1;
      const i = ORDER.indexOf(t);
      return i >= 0 ? i : 0;
    } catch (e) { return 0; }
  }
  function visible(el) {
    try {
      if (!el || !el.isConnected) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
      return el.getClientRects().length > 0;
    } catch (e) { return false; }
  }
  /* only overlays that are actually open block a swipe - always-present nodes
     like the dock's #mini-player or a dismissed launch film must not. */
  function overlayOpen() {
    try {
      const dv = document.getElementById('detail-view');
      if (dv && dv.classList.contains('open') && visible(dv)) return true;
      const list = document.querySelectorAll('.np.on, .np.open, .sheet.on, .sheet-back.on, .s2-sheetwrap.on, .s2-viewerwrap.on, .med-ed, .connect-screen, .s2-picker, .s2-msgpop');
      for (const el of list) { if (el.id === 's2-msgpop' || visible(el)) return true; }
      const lf = document.querySelector('.launchfilm, #launchfilm, .lf, .launch-film, [data-launchfilm]');
      if (lf && visible(lf)) return true;
    } catch (e) {}
    return false;
  }
  function socialTopState() {
    const s = socialState();
    if (!s || !s.open || s.closing) return null;
    const route = s.route;
    if (S2_ORDER.indexOf(route) < 0) return null;
    if (s.navLayers && s.navLayers.length) return null;
    if (s.sheet) return null;
    if (s.picker && s.picker.open) return null;
    if (s.editMsg || s.reply) return null;
    if (route === 'profile') {
      let myEmail = '';
      try { myEmail = String((MoetifyAuth.session() || {}).email || '').toLowerCase(); } catch (e) {}
      if (String((s.params && s.params.userId) || '').toLowerCase() !== myEmail) return null;
    }
    return s;
  }

  /* ---- lightweight peek panel (one node reused) -------------------------- */
  function ensurePeek() {
    if (peekEl && peekEl.isConnected) return peekEl;
    peekEl = document.createElement('div');
    peekEl.className = 'swipe-peek';
    peekEl.setAttribute('aria-hidden', 'true');
    peekEl.innerHTML = '<div class="swipe-peek-in"><span class="swipe-peek-ic"></span><b></b><em></em></div>';
    document.body.appendChild(peekEl);
    peekCard = peekEl.querySelector('.swipe-peek-in');
    peekOn = false;
    return peekEl;
  }
  function setPeek(key, lab, ic) {
    const p = ensurePeek();
    if (peekKey === key) return p;
    peekKey = key;
    const icEl = p.querySelector('.swipe-peek-ic'), b = p.querySelector('b'), em = p.querySelector('em');
    if (icEl) icEl.innerHTML = (window.U && U.ico ? U.ico(ic || 'home', 30) : '');
    if (b) b.textContent = lab || key;
    if (em) em.textContent = 'Swipe to open';
    return p;
  }
  function hidePeek() {
    peekKey = '';
    if (!peekEl) return;
    if (peekOn) { peekOn = false; try { peekEl.classList.remove('on'); } catch (e) {} }
    try { peekEl.style.opacity = ''; } catch (e) {}
    if (peekCard) { try { peekCard.style.transform = ''; } catch (e) {} }
  }

  /* Any horizontal scroller between the touch target and the shell owns the
     gesture forever — rails never hand over to tab switching. */
  function findHScroller(el) {
    let n = el;
    while (n && n !== document.body && n !== root()) {
      try {
        const cs = getComputedStyle(n);
        if (cs && (cs.overflowX === 'auto' || cs.overflowX === 'scroll')) {
          if (n.scrollWidth > n.clientWidth + 4) return n;
        }
        if (n.classList && (n.classList.contains('rail') || n.classList.contains('chips') || n.hasAttribute('data-hswipe'))) return n;
      } catch (e) {}
      if (n.id === 'viewport' || n.id === 'social-root') break;
      n = n.parentElement;
    }
    return null;
  }

  function computeDir(dx) {
    const d = dx < 0 ? 1 : -1;
    if (mode === 'app') {
      const ni = curIdx + d;
      if (ni < 0 || ni >= ORDER.length) return 0;
      return d;
    }
    const ni = curIdx + d;
    /* right swipe from Feed exits Social to Library */
    if (ni < 0) return d === -1 ? -1 : 0;
    if (ni >= S2_ORDER.length) return 0;
    return d;
  }
  function targetKeyFor(d) {
    if (mode === 'app') return ORDER[curIdx + d] || '';
    const ni = curIdx + d;
    if (ni < 0) return 'library';
    return S2_ORDER[ni] || '';
  }
  function labelFor(k) { return mode === 'social' ? (S2_LABEL[k] || LABEL[k] || k) : (LABEL[k] || k); }
  function iconFor(k) { return mode === 'social' ? (S2_ICON[k] || ICON[k] || 'home') : (ICON[k] || 'home'); }

  function clearInline(el) {
    if (!el) return;
    try { el.style.transition = ''; el.style.transform = ''; el.style.willChange = ''; } catch (e) {}
  }

  /* v3.1.2: the shell never follows the finger. Translating #app / #social-root
     on every pointermove forced a full-page composite per frame and then the
     tab switch rebuilt the page with a second animation. Drag now only drives
     the tiny peek pill; the actual switch uses the exact same transition as a
     dock tap (App.goto / Social.nav). One switch, one animation. */
  function progress(dx) {
    if (!target) return;
    const max = Math.min(w * 0.72, 280);
    const p = Math.max(0, Math.min(1, Math.abs(dx) / max));
    if (p > 0.02) {
      const pEl = setPeek(target, labelFor(target), iconFor(target));
      if (!peekOn) { peekOn = true; try { pEl.classList.add('on'); } catch (e) {} }
      if (peekCard) {
        const pe = 1 - Math.pow(1 - p, 1.6);
        const off = (dir > 0 ? (1 - pe) * 44 : -(1 - pe) * 44);
        const sc = 0.94 + 0.06 * pe;
        peekCard.style.transform = 'translate3d(' + off.toFixed(1) + 'px,0,0) scale(' + sc.toFixed(3) + ')';
        pEl.style.opacity = String(Math.min(1, p * 2.8));
      }
    }
  }

  function resetGesture() {
    active = false; axis = ''; mode = ''; dir = 0; target = ''; curIdx = -1; dragEl = null; src = '';
    samples = []; dragging = false;
  }

  function snapBack(el) {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    hidePeek();
    try { root().classList.remove('swiping', 'swipe-live'); } catch (e) {}
    if (el) {
      try {
        el.style.transition = 'transform .22s cubic-bezier(.22,.9,.3,1)';
        el.style.transform = 'translate3d(0,0,0)';
      } catch (e) {}
      setTimeout(() => clearInline(el), 250);
    }
  }

  function velocity() {
    if (samples.length < 2) return 0;
    const k = samples[samples.length - 1];
    let s = samples[0];
    for (let i = samples.length - 2; i >= 0; i--) {
      if (k.t - samples[i].t > 110) break;
      s = samples[i];
    }
    const dt = Math.max(1, k.t - s.t);
    return (k.x - s.x) / dt;
  }

  function commit(el) {
    const d = dir, t = target, m = mode, winW = w;
    resetGesture();
    hidePeek();
    try { root().classList.remove('swiping', 'swipe-live'); } catch (e) {}
    if (!t) { clearInline(el); return; }
    try {
      if (m === 'app') {
        if (t === 'social') {
          clearInline(el);
          try { if (window.Social && Social.open) Social.open({ tab: 'feed' }); } catch (e) {}
        } else {
          clearInline(el);
          /* dock-tap path: same fwd/back page transition, no swipe variant */
          try { if (window.App && App.goto) App.goto(t, { replaceHistory: true }); } catch (e) {}
        }
      } else {
        const sroot = el;
        if (t === 'library') {
          clearInline(sroot);
          try { if (window.Social && Social.close) Social.close(); } catch (e) {}
          try { if (window.App && App.goto) App.goto('library', { replaceHistory: true }); } catch (e) {}
        } else {
          clearInline(sroot);
          try { if (window.Social && Social.nav) Social.nav(t); } catch (e) {}
        }
      }
    } catch (e) {}
  }

  /* ---- shared gesture core ----------------------------------------------- */
  function begin(x, y, tgt, source) {
    if (active) return false;
    if (!tgt || !tgt.closest) return false;
    if (tgt.closest(HARD_SKIP) || tgt.closest(SOFT_SKIP)) return false;
    /* Horizontal scrollers own their gesture — no navigation, ever. */
    if (findHScroller(tgt)) return false;
    const W = window.innerWidth || 390;
    if (socialOpen()) {
      const sroot = socialRoot();
      if (!sroot || !sroot.contains(tgt)) return false;
      if (!sroot.classList.contains('on')) return false;
      const st2 = socialTopState();
      if (!st2) return false;
      const idx = S2_ORDER.indexOf(st2.route);
      if (idx < 0) return false;
      sx = x; sy = y; st = now(); axis = ''; mode = 'social'; dir = 0; w = W;
      curIdx = idx; target = ''; pendingX = x; dragEl = sroot; src = source;
      samples = [{ x, t: st }];
      active = true;
      return true;
    }
    if (overlayOpen()) return false;
    const vp = document.getElementById('viewport');
    if (!vp || !vp.contains(tgt)) return false;
    sx = x; sy = y; st = now(); axis = ''; mode = 'app'; dir = 0; w = W;
    curIdx = appIndex(); target = ''; pendingX = x; dragEl = document.getElementById('app'); src = source;
    samples = [{ x, t: st }];
    active = true;
    return true;
  }

  /* returns 'claim' when the gesture became a horizontal swipe (caller may
     preventDefault), 'scroll' when a scroll owns it, '' while undecided. */
  function move(x, y) {
    if (!active) return '';
    const dx = x - sx, dy = y - sy;
    if (!axis) {
      if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return '';
      /* vertical (or diagonal) always wins — a scroll never arms navigation */
      if (Math.abs(dy) >= Math.abs(dx) * 0.85) { active = false; resetGesture(); return 'scroll'; }
      dir = computeDir(dx);
      if (!dir || !dragEl) { active = false; resetGesture(); return 'scroll'; }
      target = targetKeyFor(dir);
      if (!target) { active = false; resetGesture(); return 'scroll'; }
      axis = 'x';
      dragging = true;
      /* no root class, no will-change, no vibration — the peek pill is the
         only thing that moves until the switch is committed */
    }
    const t = now();
    samples.push({ x, t });
    if (samples.length > 8) samples.shift();
    /* rubber band when the finger reverses against the intended direction */
    pendingX = ((dir > 0 && dx > 0) || (dir < 0 && dx < 0)) ? dx * 0.2 : dx;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (active || dragging) progress(pendingX); });
    return 'claim';
  }

  function finish(x) {
    if (!active) return false;
    if (axis !== 'x') { resetGesture(); return false; }
    const el = dragEl;
    const dx = x - sx;
    const v = velocity();
    const dist = Math.min(92, w * 0.22);
    const along = ((dir > 0 && dx < 0) || (dir < 0 && dx > 0));
    const fast = v * (dir > 0 ? -1 : 1) > 0.45 && Math.abs(dx) > 30;
    const ok = !!target && along && (Math.abs(dx) > dist || fast);
    if (ok) commit(el);
    else { resetGesture(); snapBack(el); }
    return true;
  }
  function cancel() {
    if (!active && !dragging) return;
    const el = dragEl;
    resetGesture();
    snapBack(el);
  }

  /* ---- touch channel ----------------------------------------------------- */
  function onTouchStart(e) {
    if (!e.touches || e.touches.length !== 1) { if (active) cancel(); return; }
    const t = e.touches[0];
    begin(t.clientX, t.clientY, e.target, 'touch');
  }
  function onTouchMove(e) {
    if (!active || src !== 'touch') return;
    if (e.touches.length !== 1) { cancel(); return; }
    const t = e.touches[0];
    const r = move(t.clientX, t.clientY);
    if (r === 'claim' && e.cancelable) { try { e.preventDefault(); } catch (er) {} }
  }
  function onTouchEnd(e) {
    if (src !== 'touch') return;
    if (!active) { src = ''; return; }
    if (e.touches && e.touches.length) return;
    const t = (e.changedTouches && e.changedTouches[0]) || { clientX: pendingX + sx, clientY: sy };
    finish(t.clientX);
  }

  /* ---- mouse fallback (desktop browsers) --------------------------------- */
  let mouseDown = false;
  function onMouseDown(e) {
    if (e.button !== 0) return;
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
    if (now() < suppressClickUntil) return;
    if (begin(e.clientX, e.clientY, e.target, 'mouse')) mouseDown = true;
  }
  function onMouseMove(e) {
    if (!mouseDown || !active || src !== 'mouse') return;
    const r = move(e.clientX, e.clientY);
    if (r === 'claim' && e.cancelable) { try { e.preventDefault(); } catch (er) {} }
  }
  function onMouseUp(e) {
    if (!mouseDown) return;
    mouseDown = false;
    if (active && src === 'mouse') finish(e.clientX);
    else src = '';
  }

  function install() {
    /* v3.1.7: horizontal swipe-to-switch between menus is disabled.
       Taps on the dock still drive the animated page transitions; touch
       drags no longer hijack scrolls, capture the pointer, or switch tabs.
       No gesture listeners are attached at all (zero per-touch overhead). */
    return;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();

  window.MoetifySwipe = {
    active: () => active,
    _peek: () => peekEl,
    _order: ORDER,
    _s2: S2_ORDER,
    _suppress: () => suppressClickUntil - now(),
    _state: () => ({ active, axis, dir, target, mode, curIdx, src, dragging, peekOn }),
  };
})();
