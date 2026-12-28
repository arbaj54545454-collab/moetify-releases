/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · launchfilm.js — v1.6 first-run launch film
   Autoplays immediately, muted (no sound, no tap needed), fullscreen
   edge-to-edge 9:16 with no border and one small Skip button top-right.
   Finishing or skipping marks it seen; replayable from Settings.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const SRC = 'assets/video/launch-film.mp4';
  const SEEN_KEY = 'moetify.launchFilmSeen';
  const FAILSAFE_MS = 12000;

  let root = null;
  let video = null;
  let state = null;

  function seen() {
    try {
      const v = localStorage.getItem(SEEN_KEY);
      return v === '1' || v === 'true' || v === '"1"';
    } catch (e) { return false; }
  }
  function markSeen() {
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) {}
  }
  function isOpen() { return !!root && !!state && !state.closing; }

  /* Auto-plays once for a new listener. ?film=1 forces a run, ?film=0
     mutes it, and ?device=1 / ?local=1 previews never auto-play. */
  function shouldAutoShow() {
    try {
      const q = new URLSearchParams(location.search);
      if (q.get('film') === '1') return true;
      if (q.get('film') === '0') return false;
      if (q.get('device') === '1' || q.get('local') === '1') return false;
      return !seen();
    } catch (e) { return !seen(); }
  }

  const ICON_SKIP = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 6l6 6-6 6M13 6l6 6-6 6"/></svg>';

  function build() {
    const wasPlaying = !!(window.Player && Player.playing);
    if (wasPlaying) { try { Player.pause(); } catch (e) {} }
    state = { wasPlaying, closing: false, failed: false, ended: false, hasPlayed: false, loadTimer: 0, endTimer: 0, frameTimer: 0, inTimer: 0 };

    const el = document.createElement('div');
    el.className = 'lf';
    el.id = 'launchFilm';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'MOETIFY Introduction video');
    el.innerHTML = `
      <div class="lf-reel" data-lf-reel>
        <video class="lf-video" data-lf-video playsinline webkit-playsinline="true" x5-playsinline="true" preload="auto" disablepictureinpicture disableremoteplayback aria-label="MOETIFY Introduction video"></video>
        <div class="lf-boot" aria-hidden="true">
          <div class="lf-boot-inner">
            <div class="lf-boot-logo">${(window.U && U.logo) ? U.logo(86) : ''}</div>
            <div class="lf-boot-word">MOETIFY</div>
            <div class="lf-boot-bar"><i></i></div>
          </div>
        </div>
        <div class="lf-fallback" role="status">
          <div class="lf-fb-logo">${(window.U && U.logo) ? U.logo(92) : ''}</div>
          <b>MOETIFY</b>
          <span>The Introduction video could not play on this device — tap Skip to continue.</span>
        </div>
        <div class="lf-progress" aria-hidden="true"><i data-lf-progress></i></div>
      </div>
      <div class="lf-2x-hint" aria-hidden="true">2× speed</div>
      <button class="lf-skip" type="button" data-lf-skip aria-label="Skip Introduction video">Skip${ICON_SKIP}</button>`;

    document.body.appendChild(el);
    root = el;
    video = el.querySelector('[data-lf-video]');
    const progressEl = el.querySelector('[data-lf-progress]');
    const skipBtn = el.querySelector('[data-lf-skip]');
    const reelEl = el.querySelector('[data-lf-reel]');

    /* v2.0: hold anywhere on the film = 2× speed, release = normal speed.
       The only playback control on the launch film besides the small Skip. */
    let holdId = null;
    const speedOn = () => {
      if (!state || state.closing) return;
      try { video.playbackRate = 2; } catch (e) {}
      el.classList.add('lf-holding');
      if (reelEl) reelEl.classList.add('lf-2x');
    };
    const speedOff = () => {
      holdId = null;
      try { if (video) video.playbackRate = 1; } catch (e) {}
      el.classList.remove('lf-holding');
      if (reelEl) reelEl.classList.remove('lf-2x');
    };
    const holdStart = (e) => {
      if (!state || state.closing) return;
      if (e.target && e.target.closest && e.target.closest('[data-lf-skip]')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      holdId = e.pointerId;
      try { if (reelEl && reelEl.setPointerCapture) reelEl.setPointerCapture(e.pointerId); } catch (e1) {}
      speedOn();
    };
    const holdEnd = (e) => {
      if (holdId === null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== holdId) return;
      speedOff();
    };
    const holdReel = reelEl || el;
    holdReel.addEventListener('pointerdown', holdStart);
    holdReel.addEventListener('pointerup', holdEnd);
    holdReel.addEventListener('pointercancel', holdEnd);
    holdReel.addEventListener('lostpointercapture', holdEnd);
    reelEl && reelEl.addEventListener('contextmenu', (e) => e.preventDefault());
    el._lfResetSpeed = speedOff;

    const setProgress = (frac) => {
      if (!progressEl) return;
      const f = Math.max(0, Math.min(1, Number(frac) || 0));
      progressEl.style.transform = 'scaleX(' + f.toFixed(4) + ')';
    };

    skipBtn.addEventListener('click', (e) => { e.stopPropagation(); close('skip'); });

    video.addEventListener('playing', onPlaying);
    video.addEventListener('timeupdate', () => {
      if (!root || !state || state.closing || state.ended) return;
      const d = Number(video.duration) || 0;
      if (d > 0) setProgress(video.currentTime / d);
    });
    video.addEventListener('ended', () => {
      if (!root || !state || state.closing) return;
      if (el._lfResetSpeed) el._lfResetSpeed();
      state.ended = true;
      root.classList.remove('lf-playing');
      root.classList.add('lf-paused', 'lf-ended');
      setProgress(1);
      clearTimeout(state.endTimer);
      state.endTimer = setTimeout(() => close('ended'), 420);
    });
    video.addEventListener('error', () => {
      if (!root || !state || state.closing) return;
      if (!video.getAttribute('src')) return;
      failFilm();
    });
    document.addEventListener('keydown', onKey, true);

    markSeen();
    el.classList.add('lf-open');
    clearTimeout(state.inTimer);
    state.inTimer = setTimeout(() => { if (root && state && !state.closing) root.classList.add('lf-in'); }, 30);

    try {
      video.preload = 'auto';
      video.playsInline = true;
      /* v1.6.1: the launch film plays WITH sound. No mute button, no forced
         mute — the Android WebView allows unmuted autoplay. */
      video.muted = false;
      video.defaultMuted = false;
      video.removeAttribute('muted');
      video.volume = 1;
      video.src = SRC;
    } catch (e) { failFilm(); return; }
    state.loadTimer = setTimeout(() => {
      if (root && state && !state.closing && !root.classList.contains('lf-hasframe')) failFilm();
    }, FAILSAFE_MS);
    armSoundGesture();
    tryPlay();
    emit('open', { auto: true });
  }

  /* First gesture anywhere on the film guarantees sound even if a browser
     blocked unmuted autoplay; also kicks playback when autoplay stalled. */
  function armSoundGesture() {
    if (!root || root._lfSoundArmed) return;
    root._lfSoundArmed = true;
    const unlock = () => {
      if (!video || !state || state.closing) return;
      try { video.muted = false; video.volume = 1; } catch (e) {}
      try { if (video.paused && !state.ended) { const p = video.play(); if (p && p.catch) p.catch(() => {}); } } catch (e) {}
    };
    root.addEventListener('pointerdown', unlock, { passive: true });
    root.addEventListener('touchstart', unlock, { passive: true });
  }

  function tryPlay() {
    if (!video || !state || state.closing || state.failed) return;
    try { video.muted = false; video.volume = 1; } catch (e) {}
    let p = null;
    try { p = video.play(); } catch (e) { onPlayReject(e); return; }
    if (p && typeof p.then === 'function') p.catch(onPlayReject);
  }
  function onPlayReject(e) {
    if (!root || !state || state.closing) return;
    const name = (e && e.name) || '';
    if (name === 'AbortError') return;
    /* Autoplay-with-sound blocked (desktop browser policy): fall back to muted
       playback so the film still runs, and unmute on the first tap. */
    if (name === 'NotAllowedError' && video && !state.mutedFallback) {
      state.mutedFallback = true;
      try { video.muted = true; const p = video.play(); if (p && p.catch) p.catch(() => {}); } catch (e1) {}
      return;
    }
    if (!root.classList.contains('lf-hasframe')) failFilm();
  }

  function onPlaying() {
    if (!root || !state || state.closing) return;
    clearTimeout(state.loadTimer);
    clearTimeout(state.endTimer);
    state.hasPlayed = true;
    state.failed = false;
    const first = !root.classList.contains('lf-hasframe');
    root.classList.remove('lf-paused', 'lf-ended');
    root.classList.add('lf-hasframe', 'lf-playing');
    if (first) {
      emit('playing');
      let shown = false;
      const reveal = () => {
        if (shown || !root || !state || state.closing) return;
        shown = true;
        clearTimeout(state.frameTimer);
        root.classList.add('lf-frame');
      };
      try {
        if (typeof video.requestVideoFrameCallback === 'function') {
          video.requestVideoFrameCallback(reveal);
          state.frameTimer = setTimeout(reveal, 600);
        } else {
          requestAnimationFrame(() => requestAnimationFrame(reveal));
        }
      } catch (e) { requestAnimationFrame(reveal); }
    }
  }

  function failFilm() {
    if (!root || !state || state.closing) return;
    clearTimeout(state.loadTimer);
    state.failed = true;
    root.classList.remove('lf-playing', 'lf-paused', 'lf-frame');
    root.classList.add('lf-failed', 'lf-in');
    markSeen();
    emit('failed');
  }

  function onKey(e) {
    if (!root || !state || state.closing) return;
    if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); e.stopPropagation(); close('escape'); }
  }

  function replay() {
    if (!video || !state) return;
    clearTimeout(state.endTimer);
    state.ended = false;
    state.failed = false;
    root.classList.remove('lf-ended', 'lf-failed', 'lf-paused');
    root.classList.add('lf-in');
    state.mutedFallback = false;
    try { video.currentTime = 0; video.playbackRate = 1; } catch (e) {}
    if (root && root._lfResetSpeed) root._lfResetSpeed();
    if (!video.getAttribute('src')) { try { video.src = SRC; } catch (e) {} }
    tryPlay();
  }

  function close(reason) {
    if (!root || !state || state.closing) return;
    state.closing = true;
    const el = root, v = video, st = state;
    clearTimeout(st.loadTimer); clearTimeout(st.endTimer); clearTimeout(st.frameTimer); clearTimeout(st.inTimer);
    try { if (el._lfResetSpeed) el._lfResetSpeed(); } catch (e) {}
    markSeen();
    document.removeEventListener('keydown', onKey, true);
    el.classList.remove('lf-open', 'lf-in', 'lf-playing');
    el.classList.add('lf-closing');
    const finish = () => {
      try { if (v) { v.pause(); v.removeAttribute('src'); v.load(); } } catch (e) {}
      try { el.remove(); } catch (e) {}
      if (root === el) { root = null; video = null; state = null; }
      if (st.wasPlaying) { try { if (window.Player && Player.play && !Player.playing) Player.play(); } catch (e) {} }
      emit('close', { reason: reason || 'skip' });
    };
    setTimeout(finish, 300);
  }

  let onDoneCb = null, doneFired = false;
  function fireDone() {
    if (doneFired) return;
    doneFired = true;
    const cb = onDoneCb; onDoneCb = null;
    if (typeof cb === 'function') { try { cb(); } catch (e) { console.error('[film] onDone', e); } }
  }
  function emit(kind, extra) {
    try { window.dispatchEvent(new CustomEvent('moetify:launchfilm', { detail: Object.assign({ kind }, extra || {}) })); } catch (e) {}
    if (kind === 'close') fireDone();
  }

  function show(opts) {
    if (root) return;
    onDoneCb = (opts && typeof opts.onDone === 'function') ? opts.onDone : null;
    doneFired = false;
    try { build(); } catch (e) {
      try { if (root) root.remove(); } catch (e1) {}
      root = null; video = null; state = null;
      fireDone();
    }
  }

  window.LaunchFilm = {
    show,
    open(opts) { show(Object.assign({ replay: true }, opts || {})); },
    skip(reason) { close(reason || 'skip'); },
    close, replay, isOpen, shouldAutoShow, isSeen: seen, markSeen,
    element() { return root; },
    videoEl() { return video; },
  };
})();
