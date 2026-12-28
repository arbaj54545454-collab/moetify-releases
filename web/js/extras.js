/* ───────────────────────────────────────────────────────────────
   MOETIFY v1.5.6 · extras.js - the feature pack
   1  Headphone disconnect auto-pause + auto-resume on reconnect
   2  Hum / voice to search       3  Swipe gestures (mini + rows)
   4  Battery saver mode          5  Set as ringtone / trim clip
   7  Hi-Res / external DAC mode
   8  Smart playlists             9  Your Year / monthly recap
   10 Crossfade (player.js)       11 Synced lyrics (playerui.js)
   12 Song stories                13  Instant mood / vibe mixer
   14 Sort by length/size + clean 15 Ambient screen-off gestures
   Local-first; every native call degrades gracefully in a browser.
   ─────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  const { esc, ico, artUrl, fmtTime, fmtTotal, clamp } = U;
  function N() { try { return window.MoetifyNative || null; } catch (e) { return null; } }
  function hasNative(fn) { const n = N(); return !!(n && typeof n[fn] === 'function'); }
  function toast(msg, icon, opts) { try { UI.toast(msg, icon || 'sparkle', opts); } catch (e) {} }
  function haptic(ms) { try { U.haptic(ms == null ? 6 : ms); } catch (e) {} }
  function LSget(k, fb) { try { const r = JSON.parse(localStorage.getItem('moetify.' + k)); return r == null ? fb : r; } catch (e) { return fb; } }
  function LSet(k, v) { try { localStorage.setItem('moetify.' + k, JSON.stringify(v)); } catch (e) {} }
  const VERSION = '3.3.3';
  function nowSec() { return Date.now() / 1000; }

  const Extras = { version: VERSION };

  /* ═══════════════ world region matching (for recap) ═══════════════ */
  let regionIndex = null;
  const STOPWORDS = new Set(['songs', 'song', 'hits', 'hit', 'top', 'best', 'latest', 'new', 'music', 'playlist', 'playlists', 'the', 'and', 'for', 'with', 'from', 'indian', 'classic', 'classics', '2026', '2025', '2024', '2023', '2022', '2020', '2010', '2000', '90s', '80s', '70s', 'mashup', 'mixes', 'mix', 'viral', 'trending', 'radio', 'hindi', 'english', 'songs', 'video', 'videos', 'remix', 'lofi', 'love', 'romantic', 'party', 'dance', 'sad', 'old', 'new', 'golden', 'era', 'today', 'tonight', 'best', 'ever', 'all', 'time', 'nonstop', 'jukebox', 'audio', 'full', 'movie', 'film']);
  function buildRegionIndex() {
    if (regionIndex) return regionIndex;
    regionIndex = [];
    const wd = window.WORLD_DATA;
    if (!wd || !Array.isArray(wd.regions)) return regionIndex;
    for (const r of wd.regions) {
      const name = String(r.name || '');
      if (!name) continue;
      const tokens = {};
      const add = (txt, w) => {
        String(txt || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(/\s+/).forEach((w2) => {
          if (w2.length < 4 || STOPWORDS.has(w2)) return;
          tokens[w2] = Math.max(tokens[w2] || 0, w);
        });
      };
      add(name, 6);
      for (const g of (r.genres || [])) {
        add(g.label, 3);
        (g.queries || []).forEach((q) => add(q, 1));
      }
      regionIndex.push({ name, tokens });
    }
    return regionIndex;
  }
  /* Best-effort mapping of a track to a station region from its own words. */
  Extras.regionForTrack = function (t) {
    if (!t) return '';
    try {
      const hay = (String(t.title || '') + ' ' + String(t.artist || '') + ' ' + String(t.album || '')).toLowerCase();
      const words = hay.replace(/[^a-z0-9]+/g, ' ').split(/\s+/);
      const idx = buildRegionIndex();
      let best = '', bestScore = 0;
      for (const r of idx) {
        let sc = 0;
        for (const w of new Set(words)) {
          if (w.length < 4) continue;
          const wt = r.tokens[w];
          if (wt) sc += wt;
        }
        if (sc > bestScore) { bestScore = sc; best = r.name; }
      }
      if (bestScore >= 6) return best;
      const art = String(t.artist || '').toLowerCase();
      if (/arijit|shreya|sonu|neha|kishore|rafi|lata|honey singh|badshah|diljit|guru randhawa|jubin|darshan|armaan|atif|rahat/.test(art)) return 'India';
      if (/taylor swift|ed sheeran|justin bieber|ariana|billie|weeknd|drake|bruno|adele|eminem|rihanna|beyonce|coldplay|maroon|post malone|dua lipa|harry styles/.test(art)) return 'Global';
      return '';
    } catch (e) { return ''; }
  };

  /* ═══════════════ 1) HEADPHONES: pause / resume ═══════════════ */
  const hs = { last: '', at: 0, autoPaused: false, route: null };
  function hKey(kind) {
    const k = String(kind || '').toLowerCase();
    if (/noisy|unplug|disconnect|removed|off|false|^0$/.test(k)) return 'd';
    if (/connect|plug|on|true|^1$|available/.test(k)) return 'c';
    return '';
  }
  function explainRoute(r) {
    if (!r) return '';
    const outs = Array.isArray(r.outputs) ? r.outputs : [];
    const usb = outs.some((o) => o && o.type === 'usb');
    const wired = outs.some((o) => o && o.type === 'wired');
    const bt = outs.some((o) => o && o.type === 'bluetooth');
    const label = usb ? 'USB DAC' : bt ? 'Bluetooth audio' : wired ? 'Wired headphones' : outs.length ? 'Phone speaker' : '';
    if (!label) return '';
    const sr = Number(r.sampleRate) || 0;
    return label + (usb && sr ? ' · ' + (sr / 1000).toFixed(sr % 1000 ? 1 : 0) + ' kHz' : '');
  }
  Extras.onHeadphones = function (kind, info) {
    const k = hKey(kind);
    if (!k) return false;
    const now = Date.now();
    if (hs.last === k && now - hs.at < 700) return false;
    hs.last = k; hs.at = now;
    if (k === 'd') {
      if (L.pref('autoPauseHeadset') !== false && Player.playing && !Player.loading) {
        try { Player.pause(); hs.autoPaused = true; } catch (e) {}
        hs.route = Object.assign({}, hs.route || {}, { outputs: [], label: 'disconnected' });
        toast('Paused — audio output disconnected', 'headphones', { ms: 2600 });
        return true;
      }
      hs.autoPaused = false;
    } else {
      if (hs.autoPaused && L.pref('autoResumeHeadset') !== false && !Player.playing && Player.current) {
        hs.autoPaused = false;
        try { const p = Player.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
        toast('Headphones back — resuming', 'headphones', { ms: 2200 });
        return true;
      }
      hs.autoPaused = false;
    }
    return false;
  };
  Extras.onAudioRoute = function (route) {
    let r = route;
    if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { r = null; } }
    if (!r) return;
    hs.route = r;
    const prev = hs.prevCat || '';
    const cat = routeCategory(r);
    hs.prevCat = cat;
    try { window.dispatchEvent(new CustomEvent('moetify:route', { detail: r })); } catch (e) {}
    if (!prev || prev === cat) return;
    /* an output device was attached or removed between classes */
    if (cat === 'speaker' || cat === 'earpiece') {
      Extras.onHeadphones('disconnected', r);
    } else if (cat === 'wired' || cat === 'usb' || cat === 'bluetooth') {
      Extras.onHeadphones('connected', r);
      if (hs.autoPaused) return;
    }
  };
  function routeCategory(r) {
    const outs = (r && Array.isArray(r.outputs)) ? r.outputs : [];
    const has = (t) => outs.some((o) => o && o.type === t);
    if (has('usb')) return 'usb';
    if (has('wired')) return 'wired';
    if (has('bluetooth')) return 'bluetooth';
    if (has('speaker')) return 'speaker';
    if (has('earpiece')) return 'earpiece';
    return '';
  }
  let hpWired = false;
  function initHeadphones() {
    /* Native audio callbacks land here through evaluateJavascript. */
    if (window.__moetifyExtrasHooked) return;
    window.__moetifyExtrasHooked = true;
    if (hasNative('audioRoute')) {
      try { const r = N().audioRoute(); if (r) Extras.onAudioRoute(r); } catch (e) {}
    }
    try { Player.on('playing', () => { if (Player.playing) hs.autoPaused = false; }); } catch (e) {}
    /* Browser fallback: watch the default audio output device id/label. */
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const probe = async () => {
          try {
            const devs = await navigator.mediaDevices.enumerateDevices();
            const outs = devs.filter((d) => d.kind === 'audiooutput');
            if (!outs.length) return;
            const def = outs.find((d) => d.deviceId === 'default') || outs[0];
            const label = String(def.label || '').toLowerCase();
            const ext = /headphone|headset|earphone|airpods|buds|bluetooth|usb|dac|external/.test(label) ||
              outs.some((o) => o !== def && /headphone|headset|airpods|buds|bluetooth|usb/.test(String(o.label || '').toLowerCase()));
            if (hpWired !== ext) {
              hpWired = ext;
              Extras.onHeadphones(ext ? 'connected' : 'disconnected');
            }
            Extras.onAudioRoute({ outputs: outs.map((o) => ({ type: /bluetooth/.test(String(o.label || '').toLowerCase()) ? 'bluetooth' : /usb/.test(String(o.label || '').toLowerCase()) ? 'usb' : ext ? 'wired' : 'speaker' })), sampleRate: 48000, hiRes: !!L.pref('hiRes'), source: 'browser' });
          } catch (e) {}
        };
        const md = navigator.mediaDevices;
        if (typeof md.addEventListener === 'function') md.addEventListener('devicechange', probe);
        probe();
      }
    } catch (e) {}
    try { if (window.MediaSession && 'setActionHandler' in window.MediaSession) {} } catch (e) {}
  }
  Extras.headphoneStatus = function () {
    return { autoPaused: hs.autoPaused, autoPause: L.pref('autoPauseHeadset') !== false, autoResume: L.pref('autoResumeHeadset') !== false, route: explainRoute(hs.route) };
  };

  /* ═══════════════ 4) BATTERY SAVER ═══════════════ */
  Extras.applyBatterySaver = function () {
    const on = !!L.pref('batterySaver');
    try { document.documentElement.classList.toggle('battery-saver', on); } catch (e) {}
    try { document.body.classList.toggle('battery-saver', on); } catch (e) {}
    /* v2.0: battery saver no longer stops videos — only Data Saver does. */
    if (!on) {
      try { if (PlayerUI && PlayerUI.refreshViz) PlayerUI.refreshViz(); } catch (e) {}
    }
    return on;
  };
  Extras.setBatterySaver = function (on) {
    const v = !!on;
    L.pref('batterySaver', v);
    Extras.applyBatterySaver();
    toast(v ? 'Battery saver on — glow, video and motion dimmed' : 'Battery saver off', v ? 'battery' : 'bolt');
    return v;
  };

  /* ═══════════════ 7) HI-RES / EXTERNAL DAC ═══════════════ */
  Extras.hiResStatus = function () {
    let r = hs.route;
    if (!r && hasNative('audioRoute')) { try { r = JSON.parse(N().audioRoute() || '{}'); } catch (e) {} }
    const usb = !!(r && Array.isArray(r.outputs) && r.outputs.some((o) => o && o.type === 'usb'));
    const wired = !!(r && Array.isArray(r.outputs) && r.outputs.some((o) => o && o.type === 'wired'));
    const sr = Number(r && r.sampleRate) || 48000;
    return {
      on: !!L.pref('hiRes'), usb, wired,
      label: explainRoute(r) || 'Phone speaker',
      rate: (sr / 1000).toFixed(sr % 1000 ? 1 : 0).replace(/\.0$/, '') + ' kHz',
      lossless: 'FLAC / WAV / PCM preferred, EQ + normalisation bypassed',
    };
  };
  Extras.setHiRes = function (on) {
    const v = !!on;
    /* pref() emits to hookPrefs, which talks to the native bridge, re-resolves
       the live stream with hiRes=1 and repaints the status line. */
    L.pref('hiRes', v);
    if (!prefHooked) {
      if (hasNative('setHiRes')) { try { const r = N().setHiRes(v); if (r) Extras.onAudioRoute(r); } catch (e) {} }
      try {
        const t = Player.current;
        if (v && t && !Player.isLocal(t) && !L.pref('dataSaver') && Player.playing && Player.healStream) Player.healStream();
      } catch (e) {}
      Extras.paintHiResStatus(document);
    }
    toast(v ? 'Hi-Res output on — lossless FLAC/WAV when the track has it' : 'Hi-Res output off', v ? 'gauge' : 'bolt');
    return v;
  };
  Extras.paintHiResStatus = function (root) {
    const box = (root || document).querySelector('[data-hires-info]');
    if (!box) return;
    const s = Extras.hiResStatus();
    box.textContent = s.label + ' · ' + s.rate + (s.usb ? ' · USB DAC detected' : s.wired ? ' · wired output' : ' · connect a DAC for lossless') + (s.on ? ' · Hi-Res on' : '');
  };

  /* ═══════════════ 3) SWIPE GESTURES ═══════════════ */
  let swipeAt = 0, swiping = false, sw = null, swipeInstalled = false;
  Extras.swipeConsumed = function () { return performance.now() - swipeAt < 420; };
  Extras.swipeFeedback = function (kind, text) {
    const el = document.getElementById('swipe-toast');
    if (!el) return;
    el.className = 'swipe-toast on ' + (kind || '');
    const msg = text || (kind === 'stop' ? 'Stopped' : kind === 'queue' ? 'Added to queue' : kind === 'like' ? 'Liked' : '');
    el.innerHTML = kind === 'stop' ? `<span class="sw-stop-ic">${ico('x', 15)}</span><span>${esc(msg)}</span>` : kind === 'queue' ? `${ico('queue', 16)}<span>${esc(msg)}</span>` : kind === 'like' ? `${ico('heartFill', 16)}<span>${esc(msg)}</span>` : `${ico('check', 16)}<span>${esc(msg)}</span>`;
    clearTimeout(Extras._swToast);
    Extras._swToast = setTimeout(() => { el.classList.remove('on'); }, 900);
  };
  function swipeLike(t) {
    const already = L.isFav(t.video_id);
    if (!already) L.toggleFav(t);
    const msg = already ? 'Already in Liked songs' : 'Added to Liked songs';
    toast(msg, already ? 'heartFill' : 'heart');
    Extras.swipeFeedback('like', already ? 'Already liked' : 'Liked');
  }
  function swipeRowAct() { /* v2.5: horizontal row swipes retired */ }
  let swipeStopBusy = 0;
  function swipeStopPlayback() {
    swipeAt = performance.now(); swiping = true;
    const now = performance.now();
    if (now - swipeStopBusy < 260) return;
    swipeStopBusy = now;
    try { if (window.Player && Player.current) Player.stop(); } catch (e) {}
    try { if (window.Features && Features.stopVideoMode) Features.stopVideoMode(); } catch (e) {}
    try { if (window.PlayerUI && PlayerUI.closeNp) PlayerUI.closeNp(); } catch (e) {}
    try {
      const m = document.getElementById('mini-player');
      if (m) { m.classList.add('hidden'); m.style.transform = ''; m.style.opacity = ''; m.classList.remove('sw-l', 'sw-r'); }
      document.querySelectorAll('.s2-mini').forEach((x) => { x.hidden = true; x.style.transform = ''; x.style.opacity = ''; x.classList.remove('sw-l', 'sw-r'); });
    } catch (e) {}
    Extras.swipeFeedback('stop', 'Stopped');
    haptic(10);
  }
  Extras.stopPlayback = swipeStopPlayback;
  Extras.installSwipes = function () {
    /* v2.8.5: horizontal swipe on the mini players is back by request —
       swipe left/right to stop playback and dismiss the mini player,
       swipe up to open Now Playing. Song rows stay non-swipeable. */
    swipeInstalled = true;
    function down(e) {
      sw = null;
      if (!e.isPrimary) return;
      const tgt = e.target;
      if (tgt.closest('.sheet, .sheet-back, input, textarea, [data-mini-seek], [data-mini], .np-vid-pill, .slider, [data-np-scrub]')) return;
      const smini = tgt.closest('.s2-mini');
      if (smini) { sw = { kind: 'mini', el: smini, id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), axis: '' }; return; }
      const mini = tgt.closest('#mini-player');
      if (mini) { sw = { kind: 'mini', el: mini, id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), axis: '' }; return; }
      /* rows no longer swipe-like or queue; only the mini players take gestures */
    }
    function move(e) {
      if (!sw || e.pointerId !== sw.id) return;
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
      if (!sw.axis) {
        if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
        sw.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y';
        if (sw.axis === 'x') sw.el.classList.add(dx < 0 ? 'sw-l' : 'sw-r');
      }
      if (sw.axis === 'x') {
        const lim = 90;
        const tx = Math.max(-lim, Math.min(lim, dx));
        sw.el.style.transform = 'translate3d(' + tx + 'px,0,0)';
        sw.el.style.opacity = String(1 - Math.min(0.4, Math.abs(tx) / 340));
      } else if (sw.kind === 'mini' && dy < 0) {
        const ty = Math.max(-58, dy * 0.55);
        sw.el.style.transform = 'translate3d(0,' + ty + 'px,0)';
      }
    }
    function up(e) {
      if (!sw || e.pointerId !== sw.id) return;
      const g = sw; sw = null;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      g.el.style.transform = ''; g.el.style.opacity = '';
      g.el.classList.remove('sw-l', 'sw-r');
      if (g.axis === 'x' && Math.abs(dx) >= 46 && Math.abs(dx) > Math.abs(dy) * 1.05) {
        /* horizontal swipe on a mini player: stop audio + video, remove the mini player */
        swipeStopPlayback();
        swiping = true;
      } else if (g.kind === 'mini' && dy <= -42 && Math.abs(dx) < Math.abs(dy) * 0.9) {
        swipeAt = performance.now(); swiping = true;
        haptic(8);
        if (typeof PlayerUI !== 'undefined' && PlayerUI.openNp) PlayerUI.openNp({ from: 'mini' });
      } else { swiping = false; }
    }
    document.addEventListener('pointerdown', down, { passive: true });
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerup', up, { passive: true });
    document.addEventListener('pointercancel', () => {
      if (!sw) return;
      sw.el.style.transform = ''; sw.el.style.opacity = '';
      sw.el.classList.remove('sw-l', 'sw-r');
      sw = null;
    }, { passive: true });
    if (!document.getElementById('swipe-toast')) {
      const d = document.createElement('div');
      d.id = 'swipe-toast';
      d.className = 'swipe-toast';
      document.body.appendChild(d);
    }
  };

  /* ═══════════════ 15) SCREEN-OFF GESTURE MODE ═══════════════ */
  let gm = null, gmUnsub = [], gmWake = null, gmPeekT = 0, gmTapT = 0, gmLastTap = null, gmClockT = 0;
  Extras.gestureModeActive = function () { return !!gm; };
  function gmPeekUpdate() {
    if (!gm) return;
    const t = Player.current;
    const pe = gm.querySelector('.gm-peek');
    if (!pe) return;
    if (!t) { pe.innerHTML = '<div class="gm-none">Nothing playing</div>'; return; }
    const pos = Number(Player.pos) || 0, dur = Number(Player.dur) || Number(t.duration_sec) || 0;
    const clock = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    pe.innerHTML = `<div class="gm-time">${esc(clock)}</div>
      <div class="gm-title ellip">${esc(t.title || 'Unknown')}</div>
      <div class="gm-artist ellip">${esc(t.artist || '')}</div>
      <div class="gm-state"><span class="gm-dot ${Player.playing ? 'on' : ''}"></span>${Player.playing ? 'Playing' : 'Paused'} <span class="gm-pos">${fmtTime(pos)} / ${fmtTime(dur)}</span></div>`;
  }
  function gmPeek(show) {
    if (!gm) return;
    const pe = gm.querySelector('.gm-peek');
    const hint = gm.querySelector('.gm-hint');
    clearTimeout(gmPeekT);
    if (show) {
      gmPeekUpdate();
      pe.classList.add('on');
      hint.classList.remove('on');
      gmPeekT = setTimeout(() => { if (gm && !gm.querySelector('.gm-peek').classList.contains('sticky')) pe.classList.remove('on'); }, 3200);
    } else pe.classList.remove('on');
  }
  Extras.screenOff = function () {
    if (gm) return;
    /* close transient overlays, keep Now Playing state untouched */
    let guard = 0;
    while (UI.hasLayers() && guard++ < 6) { try { UI.dropLayer(); } catch (e) { break; } }
    gm = document.createElement('div');
    gm.id = 'gesture-mode';
    gm.setAttribute('role', 'dialog');
    gm.setAttribute('aria-label', 'Gesture mode');
    gm.innerHTML = `<div class="gm-veil"></div>
      <div class="gm-hint">Swipe ← → to skip · Double-tap to pause · Long-press to exit</div>
      <div class="gm-peek"></div>
      <div class="gm-exit" role="button" aria-label="Exit gesture mode">${ico('chev', 16)}<span>Hold to exit</span></div>`;
    document.body.appendChild(gm);
    document.body.classList.add('gesture-mode-on');
    requestAnimationFrame(() => { if (gm) gm.classList.add('on'); });
    setTimeout(() => { const h = gm && gm.querySelector('.gm-hint'); if (h) h.classList.add('on'); }, 120);
    setTimeout(() => { const h = gm && gm.querySelector('.gm-hint'); if (h) h.classList.remove('on'); }, 3400);
    gmPeekUpdate();

    const layer = { close() { Extras.closeGestureMode(); } };
    UI.pushLayer(layer);
    gm._layer = layer;

    let g = null, lpTimer = 0;
    const onDown = (e) => {
      if (e.target.closest('.gm-exit')) { /* handled below */ }
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        if (g && !g.moved) { g.long = true; haptic(14); Extras.closeGestureMode(); }
      }, 680);
    };
    const onMove = (e) => { if (g && e.pointerId === g.id && (Math.abs(e.clientX - g.x) > 10 || Math.abs(e.clientY - g.y) > 10)) { g.moved = true; clearTimeout(lpTimer); } };
    const onUp = (e) => {
      clearTimeout(lpTimer);
      if (!g || e.pointerId !== g.id) return;
      const s = g; g = null;
      if (s.long) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.abs(dx) >= 46 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        haptic(10);
        if (dx < 0) { try { Player.next(); } catch (e2) {} } else { try { Player.prev(); } catch (e2) {} }
        gmPeek(true);
        return;
      }
      if (s.moved) return;
      const now = performance.now();
      if (gmLastTap && now - gmLastTap.t < 320 && Math.abs(e.clientX - gmLastTap.x) < 46 && Math.abs(e.clientY - gmLastTap.y) < 46) {
        clearTimeout(gmTapT); gmTapT = 0; gmLastTap = null;
        haptic(12);
        try { if (Player.current) Player.toggle(); } catch (e2) {}
        gmPeek(true);
        return;
      }
      gmLastTap = { t: now, x: e.clientX, y: e.clientY };
      clearTimeout(gmTapT);
      gmTapT = setTimeout(() => { if (gm) { gmLastTap = null; gmPeek(true); } }, 310);
    };
    gm.addEventListener('pointerdown', onDown);
    gm.addEventListener('pointermove', onMove, { passive: true });
    gm.addEventListener('pointerup', onUp);
    gm.addEventListener('pointercancel', () => { clearTimeout(lpTimer); g = null; });
    gm._cleanup = () => { clearTimeout(lpTimer); clearTimeout(gmTapT); };
    gm.addEventListener('click', (e) => {
      if (e.target.closest('.gm-exit')) { e.stopPropagation(); }
    });

    gmUnsub = [];
    try {
      gmUnsub.push(Player.on('track', () => { gmPeekUpdate(); gmPeek(true); }));
      gmUnsub.push(Player.on('state', () => { if (gm && gm.querySelector('.gm-peek').classList.contains('on')) gmPeekUpdate(); }));
      gmUnsub.push(Player.on('time', () => { if (gm && gm.querySelector('.gm-peek').classList.contains('on')) gmPeekUpdate(); }));
    } catch (e) {}
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then((w) => { gmWake = w; }).catch(() => {});
    } catch (e) {}
    try { if (window.MoetifyNative && MoetifyNative.setGestureMode) MoetifyNative.setGestureMode(true); } catch (e) {}
    haptic(10);
  };
  Extras.closeGestureMode = function () {
    if (!gm) return;
    const el = gm;
    gm = null;
    gmUnsub.forEach((fn) => { try { fn(); } catch (e) {} });
    gmUnsub = [];
    clearTimeout(gmPeekT); clearTimeout(gmTapT);
    try { el._cleanup(); } catch (e) {}
    el.classList.remove('on');
    document.body.classList.remove('gesture-mode-on');
    setTimeout(() => { try { el.remove(); } catch (e) {} }, 280);
    try { if (gmWake && gmWake.release) gmWake.release(); } catch (e) {}
    gmWake = null;
    try { if (window.MoetifyNative && MoetifyNative.setGestureMode) MoetifyNative.setGestureMode(false); } catch (e) {}
    if (el._layer) { try { UI.closeLayer(el._layer); } catch (e) {} }
  };

  /* ═══════════════ 2) HUM / VOICE → SEARCH ═══════════════ */
  Extras.searchFor = function (q) {
    q = String(q || '').trim();
    if (!q) return;
    try {
      Views.state.searchLyric = false;
      Views.state.searchScope = 'songs';
      if (App.tab !== 'search') App.goto('search');
    } catch (e) {}
    let tries = 0;
    const go = () => {
      const inp = document.getElementById('q');
      if (!inp) { if (++tries < 12) setTimeout(go, 60); return; }
      inp.value = q;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => {
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      }, 40);
    };
    setTimeout(go, App && App.tab === 'search' ? 30 : 160);
  };
  let humRec = null, humSheetRef = null;
  Extras.humSheet = function () {
    try { if (window.MoetifyAuth && MoetifyAuth.askContextPerms) MoetifyAuth.askContextPerms(); } catch (e) {}
    const html = `
      <div class="hum-sheet" data-hum>
        <div class="hum-orb" aria-hidden="true"><span class="hum-ring"></span><span class="hum-ring r2"></span><span class="hum-mic">${ico('mic', 34)}</span>
          <div class="hum-bars">${Array.from({ length: 9 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
        </div>
        <div class="hum-status" data-hum-status>Tap the mic and hum, sing or say the tune you can't get out of your head.</div>
        <button class="btn btn-primary shine hum-go" data-hum-go>${ico('mic', 18)} Start listening</button>
        <div class="hum-or"><span>or type a tune, artist or lyric</span></div>
        <div class="hum-type">
          <input class="hum-input" data-hum-input type="text" placeholder="e.g. Kesariya, AR Rahman, tum hi ho…" autocomplete="off" enterkeyhint="search" aria-label="Type what you are humming">
          <button class="btn btn-glass btn-sm" data-hum-search>${ico('search', 16)} Search</button>
        </div>
        <div class="hum-note">${ico('sparkle', 12)} Recognition runs locally when available: voice → song search. No recordings are stored or uploaded.</div>
      </div>`;
    UI.sheet({
      title: 'Hum to Search', sub: 'Hear it once, hum it back', html,
      onMount(s) {
        humSheetRef = s;
        const st = s.body.querySelector('[data-hum-status]');
        const btn = s.body.querySelector('[data-hum-go]');
        const inp = s.body.querySelector('[data-hum-input]');
        const orb = s.body.querySelector('.hum-orb');
        const setSt = (t, cls) => { st.textContent = t; st.className = 'hum-status' + (cls ? ' ' + cls : ''); };
        const stop = () => {
          try { if (humRec && humRec.abort) humRec.abort(); } catch (e) {}
          humRec = null; orb.classList.remove('listening');
          try { if (window.MoetifyNative && MoetifyNative.stopSpeech) MoetifyNative.stopSpeech(); } catch (e) {}
        };
        const useText = (text) => {
          text = String(text || '').trim();
          if (!text) return;
          stop();
          setSt('“' + text + '” — finding it…', 'ok');
          try { s.close(); } catch (e) {}
          setTimeout(() => Extras.searchFor(text), 140);
        };
        btn.addEventListener('click', () => {
          if (orb.classList.contains('listening')) { stop(); setSt('Stopped. Tap the mic to try again.'); btn.innerHTML = `${ico('mic', 18)} Start listening`; return; }
          U.haptic(8);
          if (hasNative('listenSpeech')) {
            orb.classList.add('listening');
            btn.innerHTML = `${ico('x', 18)} Stop`;
            setSt('Listening — hum, sing or name the tune…', 'live');
            const id = 'hm' + Date.now().toString(36);
            window.__moetifySpeech = window.__moetifySpeech || {};
            window.__moetifySpeech[id] = (text, err) => {
              if (text) return useText(text);
              if (err && err !== 'cancelled' && err !== 'no-match') setSt('Didn’t catch that — try again or type it below.', 'err');
              else setSt('Tap the mic and hum, sing or say the tune.', '');
              orb.classList.remove('listening');
              btn.innerHTML = `${ico('mic', 18)} Start listening`;
            };
            try { N().listenSpeech(id, 0); } catch (e) { orb.classList.remove('listening'); setSt('Microphone unavailable — type it below.', 'err'); }
            return;
          }
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (SR) {
            try {
              const r = new SR();
              humRec = r;
              r.lang = 'en-IN'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 3;
              let finalText = '';
              r.onresult = (ev) => {
                let live = '';
                for (let i = ev.resultIndex; i < ev.results.length; i++) {
                  const res = ev.results[i]; live += res[0].transcript;
                  if (res.isFinal) finalText = res[0].transcript;
                }
                setSt('“' + live.trim() + '”', finalText ? 'ok' : 'live');
                if (finalText) useText(finalText);
              };
              r.onerror = (ev) => {
                orb.classList.remove('listening'); humRec = null;
                btn.innerHTML = `${ico('mic', 18)} Start listening`;
                if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') setSt('Microphone permission is blocked. Type the tune below instead.', 'err');
                else if (ev.error === 'no-speech') setSt('Didn’t hear anything. Give it another go.', 'err');
                else setSt('Voice recognition is not available here. Type the tune below.', 'err');
              };
              r.onend = () => { orb.classList.remove('listening'); humRec = null; btn.innerHTML = `${ico('mic', 18)} Start listening`; };
              r.start();
              orb.classList.add('listening');
              btn.innerHTML = `${ico('x', 18)} Stop`;
              setSt('Listening — hum, sing or name the tune…', 'live');
            } catch (e) {
              orb.classList.remove('listening');
              setSt('Microphone unavailable here — type the tune below.', 'err');
              try { inp.focus(); } catch (e2) {}
            }
          } else {
            setSt('Voice capture needs the Android app or Chrome. Type the tune below and we’ll find it.', '');
            try { inp.focus(); } catch (e2) {}
          }
        });
        const doSearch = () => { const v = inp.value.trim(); if (v) useText(v); else { try { inp.focus(); } catch (e) {} } };
        s.body.querySelector('[data-hum-search]').addEventListener('click', doSearch);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
      },
      onClose() { try { if (humRec && humRec.abort) humRec.abort(); } catch (e) {} humRec = null; humSheetRef = null; },
    });
  };

  /* ═══════════════ 5) SET AS RINGTONE / TRIM CLIP ═══════════════ */
  function wavBlobFromBuffer(buf, ch) {
    const sr = buf.sampleRate, n = buf.length;
    const data = buf.getChannelData(ch || 0);
    const out = new ArrayBuffer(44 + n * 2), dv = new DataView(out);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    w(36, 'data'); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, data[i] || 0)); dv.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([out], { type: 'audio/wav' });
  }
  async function browserClipWav(url, startSec, endSec) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Audio download failed');
    const ab = await res.arrayBuffer();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('Audio decoder unavailable');
    const ctx = new AC();
    let decoded;
    try { decoded = await ctx.decodeAudioData(ab); } catch (e) { try { ctx.close(); } catch (e2) {} throw new Error('Could not decode this track'); }
    try { ctx.close(); } catch (e2) {}
    const sr = decoded.sampleRate, ch = decoded.numberOfChannels;
    const s0 = Math.max(0, Math.floor(startSec * sr));
    const s1 = Math.max(s0 + 1, Math.min(decoded.length, Math.floor(endSec * sr)));
    const n = s1 - s0;
    const clip = new ArrayBuffer(44 + n * 2 * ch), dv = new DataView(clip);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + n * 2 * ch, true); w(8, 'WAVEfmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2 * ch, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    w(36, 'data'); dv.setUint32(40, n * 2 * ch, true);
    let o = 44;
    const chans = [];
    for (let c = 0; c < ch; c++) chans.push(decoded.getChannelData(c));
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][s0 + i] || 0));
      dv.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
    }
    return new Blob([clip], { type: 'audio/wav' });
  }
  Extras.ringtoneSheet = async function (t) {
    if (!t || !t.video_id) return;
    const dur = Math.max(5, Math.round(Number(t.duration_sec) || 0));
    const durRaw = Math.round(Number(t.duration_sec) || 0);
    const maxEnd = durRaw >= 5 ? durRaw : 300;
    const clipLen = Math.min(30, maxEnd);
    let url = '';
    let urlWaiters = [];
    if (Player.isLocal && Player.isLocal(t) && t.url) url = API.url('/api/audio', { url: t.url });
    else {
      /* Resolve in the background: the trim UI opens instantly even if the
         stream handshake is slow or the song has never been played. */
      (async () => {
        try {
          const r = await API.get('/api/stream', { id: t.video_id, fresh: 0, saver: 0, hiRes: 0 }, { timeout: 35000 });
          if (!r || r.error || !r.url || url) return;
          url = API.url('/api/audio', { id: t.video_id, r: Date.now() });
          const ws = urlWaiters; urlWaiters = [];
          ws.forEach((fn) => { try { fn(url); } catch (e) {} });
        } catch (e) {
          const ws = urlWaiters; urlWaiters = [];
          ws.forEach((fn) => { try { fn(''); } catch (e2) {} });
        }
      })();
    }
    const waitUrl = (ms) => {
      if (url) return Promise.resolve(url);
      return new Promise((resolve) => {
        let done = false;
        const finish = (u) => { if (done) return; done = true; clearTimeout(tmr); resolve(u || ''); };
        const tmr = setTimeout(() => finish(url), ms == null ? 12000 : ms);
        urlWaiters.push(finish);
      });
    };
    const startVal = 0, endVal = clipLen;
    const html = `
      <div class="rt-sheet" data-rt data-vid="${esc(t.video_id)}">
        <div class="rt-track">
          <div class="rt-art">${artUrl(t.thumbnail, 200) ? `<img src="${esc(artUrl(t.thumbnail, 200))}" alt="" onerror="this.style.opacity='0'">` : ico('music', 22)}</div>
          <div class="rt-meta"><div class="rt-title ellip">${esc(t.title || 'Unknown')}</div><div class="rt-artist ellip">${esc(t.artist || '')}</div></div>
          <div class="rt-len">${dur ? fmtTime(dur) : '--:--'}</div>
        </div>
        <div class="rt-sec-title">TRIM YOUR RINGTONE CLIP</div>
        <div class="rt-wave" data-rt-wave>${Array.from({ length: 46 }, (_, i) => { const h = 18 + Math.round(52 * Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.21))); return `<i style="height:${h}%"></i>`; }).join('')}</div>
        <div class="rt-range">
          <label class="rt-lab"><span>Start</span><b data-rt-startl>0:00</b>
            <input type="range" class="slider rt-sl" data-rt-start min="0" max="${Math.max(1, maxEnd - 5)}" step="1" value="${startVal}" style="--val:0%" aria-label="Clip start"></label>
          <label class="rt-lab"><span>End</span><b data-rt-endl>${fmtTime(endVal)}</b>
            <input type="range" class="slider rt-sl" data-rt-end min="5" max="${maxEnd}" step="1" value="${endVal}" style="--val:${Math.round(endVal / maxEnd * 100)}%" aria-label="Clip end"></label>
        </div>
        <div class="rt-chips">
          <button class="chip" data-rt-len="15">15s</button>
          <button class="chip accent-on" data-rt-len="30">30s</button>
          <button class="chip" data-rt-len="20">20s</button>
          <span class="rt-clip-info">Clip <b data-rt-cliplen>0:30</b> · fades out softly</span>
        </div>
        <div class="rt-preview-row">
          <button class="btn btn-glass btn-sm" data-rt-prev>${ico('play', 15)} Preview clip</button>
          <span class="rt-status" data-rt-status></span>
        </div>
        <button class="btn btn-primary shine rt-set" data-rt-set>${ico('bell', 18)} Set as ringtone</button>
        <div class="rt-note">${ico('scissors', 12)} Saves a ${clipLen >= 30 ? '30' : clipLen}-second audio clip to this phone and asks Android to make it your default ringtone. You can change it back in Settings › Sound at any time.</div>
      </div>`;
    let audioEl = null, previewing = false, busy = false, lastCheck = null, stopPreviewAll = null;
    UI.sheet({
      title: 'Set as ringtone', sub: 'Trim the part you love', html, className: 'rt-sheet-wrap',
      onClose() { try { if (stopPreviewAll) stopPreviewAll(); if (audioEl) { try { audioEl.pause(); audioEl.removeAttribute('src'); audioEl = null; } catch (e) {} } } catch (e) {} },
      onMount(s) {
        const b = s.body;
        const $r = (q) => b.querySelector(q);
        const slS = $r('[data-rt-start]'), slE = $r('[data-rt-end]');
        const lS = $r('[data-rt-startl]'), lE = $r('[data-rt-endl]'), lL = $r('[data-rt-cliplen]');
        const status = $r('[data-rt-status]'), setBtn = $r('[data-rt-set]'), prevBtn = $r('[data-rt-prev]');
        const wave = $r('[data-rt-wave]');
        const setCell = (el, v, max) => { el.style.setProperty('--val', Math.round(v / max * 100) + '%'); };
        const clampRange = (moved) => {
          let a = Number(slS.value), z = Number(slE.value);
          if (z - a < 5) { if (moved === 's') { a = Math.max(0, z - 5); slS.value = String(a); } else { z = Math.min(maxEnd, a + 5); slE.value = String(z); } }
          if (z - a > 30) { if (moved === 's') { z = Math.min(maxEnd, a + 30); slE.value = String(z); } else { a = Math.max(0, z - 30); slS.value = String(a); } }
          setCell(slS, a, maxEnd); setCell(slE, z, maxEnd);
          lS.textContent = fmtTime(a); lE.textContent = fmtTime(z); lL.textContent = fmtTime(z - a);
          b.querySelectorAll('[data-rt-len]').forEach((c) => c.classList.toggle('accent-on', Math.round(z - a) === Number(c.dataset.rtLen)));
          paintWave(a, z);
        };
        const paintWave = (a, z) => {
          const bars = wave.querySelectorAll('i'); const n = bars.length;
          const f0 = Math.floor(a / maxEnd * n), f1 = Math.ceil(z / maxEnd * n);
          bars.forEach((el, i) => el.classList.toggle('sel', i >= f0 && i < f1));
        };
        slS.addEventListener('input', () => clampRange('s'));
        slE.addEventListener('input', () => clampRange('e'));
        b.querySelectorAll('[data-rt-len]').forEach((c) => c.addEventListener('click', () => {
          const len = Number(c.dataset.rtLen), a = Math.max(0, Math.min(Number(slS.value), maxEnd - len));
          slS.value = String(a); slE.value = String(Math.min(maxEnd, a + len)); clampRange('e'); U.haptic(6);
        }));
        clampRange('e');
        /* v3.0.0: ringtone preview takes over the speaker — the background
           song pauses while the clip plays and resumes once it stops. */
        let resumeBg = false;
        const pauseBg = () => {
          try {
            if (window.Player && Player.playing) {
              resumeBg = true;
              try { Player.pause(); } catch (e) {}
            }
          } catch (e) {}
        };
        const resumeBgNow = () => {
          if (!resumeBg) return;
          resumeBg = false;
          try { if (window.Player && Player.play) Promise.resolve(Player.play()).catch(() => {}); } catch (e) {}
        };
        const stopPrev = () => {
          if (audioEl) { try { audioEl.pause(); } catch (e) {} }
          previewing = false;
          prevBtn.innerHTML = `${ico('play', 15)} Preview clip`;
          if (wave) wave.classList.remove('playing');
          resumeBgNow();
        };
        stopPreviewAll = () => { try { stopPrev(); } catch (e) {} resumeBg = false; };
        const startPrev = async () => {
          if (previewing) { stopPrev(); return; }
          if (!audioEl) {
            if (!url) { status.className = 'rt-status'; status.textContent = 'Fetching audio…'; }
            const u = url || await waitUrl(15000);
            if (!u) { status.textContent = 'Still fetching the audio - try again in a moment.'; status.className = 'rt-status err'; return; }
            audioEl = new Audio(u);
            audioEl.preload = 'auto';
            audioEl.addEventListener('timeupdate', () => {
              const a = Number(slS.value), z = Number(slE.value);
              if (audioEl.currentTime >= z) { stopPrev(); return; }
              if (a > 0 && audioEl.currentTime < a) audioEl.currentTime = a;
            });
            audioEl.addEventListener('ended', stopPrev);
            audioEl.addEventListener('error', () => { status.textContent = 'Preview failed - the clip can still be saved.'; status.className = 'rt-status err'; stopPrev(); });
          }
          try {
            pauseBg();
            const aStart = Number(slS.value) || 0;
            if (audioEl.readyState >= 1) audioEl.currentTime = aStart;
            else audioEl.addEventListener('loadedmetadata', () => { try { if (aStart > 0) audioEl.currentTime = aStart; } catch (e) {} }, { once: true });
            await audioEl.play();
            previewing = true; prevBtn.innerHTML = `${ico('pause', 15)} Stop preview`; wave.classList.add('playing');
            status.textContent = ''; status.className = 'rt-status';
          } catch (e) { status.textContent = 'Could not start the preview.'; status.className = 'rt-status err'; }
        };
        prevBtn.addEventListener('click', startPrev);
        b.querySelectorAll('input[type=range]').forEach((inp) => inp.addEventListener('input', stopPrev));

        setBtn.addEventListener('click', async () => {
          if (busy) return;
          const a = Number(slS.value), z = Number(slE.value);
          if (!(z - a >= 5)) { status.textContent = 'Make the clip at least 5 seconds long.'; status.className = 'rt-status err'; return; }
          stopPrev();
          status.className = 'rt-status'; status.textContent = url ? 'Preparing clip…' : 'Fetching audio…';
          U.haptic(8);
          const name = 'MOETIFY - ' + String(t.title || 'Ringtone').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 46) + ' (' + fmtTime(a) + '-' + fmtTime(z) + ')';
          const clipUrl = url || await waitUrl(18000);
          if (!clipUrl) { status.textContent = 'The audio is not ready yet - wait for the track to resolve, then tap again.'; status.className = 'rt-status err'; return; }
          /* Built-in browser path: decode + trim into a WAV download (no Android APIs). */
          if (!hasNative('setRingtone')) {
            busy = true; setBtn.disabled = true;
            try {
              const blob = await browserClipWav(clipUrl, a, z);
              const href = URL.createObjectURL(blob);
              const dl = document.createElement('a');
              dl.href = href; dl.download = name.replace(/[^\w\s.()-]+/g, '').trim() + '.wav';
              document.body.appendChild(dl); dl.click(); dl.remove();
              setTimeout(() => { try { URL.revokeObjectURL(href); } catch (e) {} }, 4000);
              L.ringtoneSaved({ name: dl.download, title: t.title || '', artist: t.artist || '', start: a, end: z, vid: t.video_id, preview: true });
              status.textContent = 'Clip saved as WAV. In the Android app it is set as your ringtone in one tap.';
              status.className = 'rt-status ok ok';
              toast('Ringtone clip saved', 'bell');
            } catch (e) {
              status.textContent = (e && e.message) || 'Could not build the clip — try again.';
              status.className = 'rt-status err';
            }
            busy = false; setBtn.disabled = false;
            return;
          }
          busy = true; setBtn.disabled = true;
          const id = 'rt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          let done = false;
          const finish = (phase, message, extra) => {
            if (done) return; done = true;
            window.__moetifyRing = window.__moetifyRing || {};
            delete window.__moetifyRing[id];
            busy = false; setBtn.disabled = false;
            if (phase === 'done') {
              status.textContent = message || 'Ringtone set. Enjoy that entrance!';
              status.className = 'rt-status ok';
              L.ringtoneSaved({ name: (extra && extra.name) || name, title: t.title || '', artist: t.artist || '', start: a, end: z, vid: t.video_id, native: true });
              toast('Ringtone set', 'bell');
              setBtn.innerHTML = `${ico('check', 18)} Ringtone set`;
              U.haptic(12);
            } else if (phase === 'permission') {
              status.innerHTML = 'Android needs permission to change your ringtone. <b>Allow “Modify system settings”</b> in the screen that just opened, come back and tap Set as ringtone again.';
              status.className = 'rt-status warn';
            } else {
              status.textContent = message || 'Could not set the ringtone — try again.';
              status.className = 'rt-status err';
              setBtn.disabled = false;
            }
          };
          window.__moetifyRing = window.__moetifyRing || {};
          window.__moetifyRing[id] = finish;
          try {
            N().setRingtone(id, String(t.video_id), String(clipUrl), Math.round(a * 1000), Math.round(z * 1000), name);
          } catch (e) { finish('error', 'Native ringtone helper unavailable'); }
        });
      },
      onClose() { try { if (stopPreviewAll) stopPreviewAll(); } catch (e) {} },
    });
  };

  /* ═══════════════ 8) SMART PLAYLISTS ═══════════════ */
  function libTracks() {
    const seen = {}, out = [];
    const add = (t) => { if (t && t.video_id && !seen[t.video_id]) { seen[t.video_id] = 1; out.push(t); } };
    L.favs().forEach(add);
    for (const p of L.playlistsAll()) (p.tracks || []).forEach(add);
    const dl = L.downloadsAll();
    for (const id of Object.keys(dl)) {
      const d = dl[id] || {};
      add(d.track || { video_id: id, title: (d.name || 'Track').replace(/\.[a-z0-9]+$/i, ''), artist: 'Downloaded', duration: '', duration_sec: Number(d.dur) || 0, thumbnail: '', kind: 'song' });
    }
    return out;
  }
  const BOLLY_RE = /[\u0900-\u097F\u0A00-\u0A7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]|arijit|shreya|lata mangeshkar|kishore kumar|mohammed rafi|mukesh|sonu nigam|neha kakkar|pritam|badshah|diljit|guru randhawa|armaan malik|jubin|darshan raval|atif aslam|a\.? ?r\.? ?rahman|ilaiyaraaja|anirudh|vijay yesudas|sid sriram|kumar sanu|udit narayan|alka yagnik|shaantanu|sunidhi chauhan|honey singh|yo yo|divine|karan aujla|ap dhillon|ammy virk|b praak|tulsi kumar|palak muchhal|neeti mohan|mohit chauhan|papón|javed ali|kavita krishnamurthy|sadhana sargam|anuradha paudwal|asha bhosle|t-series|zee music|sony music india|saregama|tips official|eros now|yrf|red chillies|excel movies|maddock|shemaroo|rajshri|speed records|desi music factory|white hill music|tipsy music/i;
  function isBollywoodTrack(t) {
    const hay = String((t && t.title) || '') + ' ' + String((t && t.artist) || '') + ' ' + String((t && t.channel) || '') + ' ' + String((t && t.album) || '');
    return BOLLY_RE.test(hay) || /[\u0900-\u097F\u0A00-\u0A7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/.test(String((t && t.title) || '') + String((t && t.artist) || ''));
  }
  const SMART = {
    'made-for-you': { title: 'Made for you 😋', icon: 'heartFill', desc: 'made for you 😋', empty: 'Play a few songs and your own mix builds itself here.' },
    'most-played': { title: 'Most Played', icon: 'flame', empty: 'Play some songs and your heavy-rotation favourites build up here automatically.' },
    'never-played': { title: 'Never Played', icon: 'moon', empty: 'You have played everything in your library — nothing left untouched.' },
    'added-month': { title: 'Added This Month', icon: 'bolt', empty: 'Nothing new in the library this month yet. Save a song or playlist and it shows up here.' },
    'downloaded-only': { title: 'Downloaded Only', icon: 'download', empty: 'Nothing downloaded yet — grab songs from any menu to listen offline.' },
    'bollywood-smart': { title: 'Bollywood Smart Playlist', icon: 'star', desc: 'Bollywood only — never mixed with Hollywood', empty: 'Save or play Bollywood songs and they collect here on their own.' },
    'hollywood-smart': { title: 'Hollywood Smart Playlist', icon: 'sparkle', desc: 'Hollywood only — never mixed with Bollywood', empty: 'Save or play English / Hollywood songs and they collect here on their own.' },
  };
  Extras.smartKinds = Object.keys(SMART);
  Extras.isBollywoodTrack = isBollywoodTrack;
  Extras.smartTracks = function (kind) {
    if (kind === 'made-for-you') {
      const top = L.topTracks(60).map((x) => x.track).filter((t) => t && t.video_id);
      const seen = {};
      const out = [];
      const add = (t) => { if (t && t.video_id && !seen[t.video_id]) { seen[t.video_id] = 1; out.push(t); } };
      top.forEach(add);
      libTracks().forEach(add);
      return out.slice(0, 120);
    }
    if (kind === 'most-played') return L.topTracks(60).map((x) => x.track).filter((t) => t && t.video_id);
    if (kind === 'never-played') {
      const played = {};
      L.hist().forEach((e) => { if (e && e.t && e.t.video_id) played[e.t.video_id] = 1; });
      return libTracks().filter((t) => !played[t.video_id]);
    }
    if (kind === 'added-month') {
      const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0);
      const t0 = d.getTime();
      return libTracks().filter((t) => { const at = L.addedAt ? L.addedAt(t.video_id) : 0; return at >= t0; });
    }
    if (kind === 'downloaded-only') {
      const dl = L.downloadsAll();
      return Object.keys(dl).map((id) => { const d = dl[id] || {}; return d.track || { video_id: id, title: (d.name || 'Track').replace(/\.[a-z0-9]+$/i, ''), artist: 'Downloaded', duration: '', duration_sec: Number(d.dur) || 0, thumbnail: '', kind: 'song' }; }).filter((t) => t && t.video_id);
    }
    if (kind === 'bollywood-smart') return libTracks().filter(isBollywoodTrack);
    if (kind === 'hollywood-smart') return libTracks().filter((t) => !isBollywoodTrack(t) && /[A-Za-z]/.test(String(t.title || '')));
    return [];
  };
  Extras.smartCount = function (kind) { try { return Extras.smartTracks(kind).length; } catch (e) { return 0; } };
  Extras.smartInfo = function (kind) { return SMART[kind] || null; };
  Extras.openSmart = function (kind) {
    const info = SMART[kind];
    if (!info) { toast('Smart playlist unavailable', 'sad'); return; }
    const raw = Extras.smartTracks(kind);
    const tracks = Extras.applyListSort(raw);
    const ctx = UI.registerList(tracks, 'smart-' + kind);
    const firstArt = (tracks.find((t) => t && t.thumbnail) || {}).thumbnail || '';
    const sub = `${tracks.length} songs<span class="dot"> </span>${fmtTotal(tracks.reduce((a, t) => a + (Number(t.duration_sec) || 0), 0))}`;
    const html = `${Views.detailTop(info.title)}
      ${Views.listHeroHtml({ kind: 'SMART PLAYLIST · AUTO-UPDATES', title: info.title, sub, art: firstArt, icon: info.icon, actions: tracks.length ? Views.actionsBtns() : '' })}
      ${Extras.listToolsHtml()}
      <div class="dsection">${tracks.length ? UI.tracksHtml(tracks, { ctx, numbered: true }) : Views.emptyState(info.icon, 'Nothing here yet', info.empty)}</div><div style="height:24px"></div>`;
    Views.openDetail({
      title: info.title, html,
      onMount(inner, api) {
        api.tracks = tracks;
        const p = inner.querySelector('[data-d-play]'); if (p) p.addEventListener('click', () => { if (tracks.length) Actions.playCtx(ctx, 0); });
        const sh = inner.querySelector('[data-d-shuffle]'); if (sh) sh.addEventListener('click', () => { if (tracks.length) Actions.shuffleCtx(ctx); });
        const more = inner.querySelector('[data-detail-more]'); if (more) more.addEventListener('click', () => Actions.listMore({ kind: 'smart', title: info.title }, { kind: 'smart', saveTracks: raw, saveName: info.title }));
        Extras.bindListTools(inner, () => Extras.openSmart(kind));
      },
    });
  };

  /* ═══════════════ 14) SORT BY LENGTH / SIZE + CLEAN VIEW ═══════════════ */
  const SORT_OPTS = [['', 'Default'], ['length', 'Length ↓'], ['size', 'Size ↓'], ['added', 'Newest']];
  Extras.trackBytes = function (t) {
    if (!t) return 0;
    const sec = Number(t.duration_sec) || 0;
    const dl = L.downloaded(t.video_id);
    const rate = dl ? 24000 : (L.pref('hiRes') ? 110000 : (L.pref('dataSaver') ? 8000 : 16000));
    return Math.round(sec * rate);
  };
  Extras.trackSizeLabel = function (t) {
    const mb = Extras.trackBytes(t) / (1024 * 1024);
    return mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(mb * 1024)) + ' KB';
  };
  Extras.applyListSort = function (tracks) {
    const arr = (tracks || []).slice();
    const s = L.pref('libSort') || '';
    if (s === 'length') arr.sort((a, b) => (Number(b.duration_sec) || 0) - (Number(a.duration_sec) || 0));
    else if (s === 'size') arr.sort((a, b) => Extras.trackBytes(b) - Extras.trackBytes(a));
    else if (s === 'added') arr.sort((a, b) => (L.addedAt ? L.addedAt(b.video_id) : 0) - (L.addedAt ? L.addedAt(a.video_id) : 0));
    return arr;
  };
  Extras.listToolsHtml = function () {
    /* v3.1.3: "Clean view" option removed — sort chips only. */
    const s = L.pref('libSort') || '';
    return `<div class="lt-tools" data-lt-tools>
      <span class="lt-k">SORT</span>
      ${SORT_OPTS.map(([k, l]) => `<button class="chip ${s === k ? 'accent-on' : ''}" data-lt-sort="${k}">${esc(l)}</button>`).join('')}
    </div>`;
  };
  /* v3.1.3: clean view is gone; always force the class off. */
  Extras.applyCleanView = function () {
    const dv = document.getElementById('detail-view');
    if (dv) dv.classList.remove('clean-view');
    const lb = document.getElementById('lib-body');
    if (lb) lb.classList.remove('clean-view');
    return false;
  };
  Extras.bindListTools = function (root, rerender) {
    Extras.applyCleanView();
    if (!root || root._ltBound) return;
    root._ltBound = true;
    root.addEventListener('click', (e) => {
      const so = e.target.closest('[data-lt-sort]');
      if (so) {
        L.pref('libSort', so.dataset.ltSort || '');
        U.haptic(7);
        toast(so.dataset.ltSort ? 'Sorted by ' + (SORT_OPTS.find((x) => x[0] === so.dataset.ltSort) || ['', ''])[1].replace(' ↓', '').toLowerCase() : 'Default order', 'sort');
        if (rerender) rerender();
        return;
      }
    });
  };

  /* ═══════════════ 9) YOUR YEAR / MONTHLY RECAP ═══════════════ */
  Extras.recapStory = function (r) {
    r = r || L.recap();
    const bits = [];
    if (r.minutes > 0) bits.push(`${r.minutes} minute${r.minutes === 1 ? '' : 's'} of music in ${r.monthLabel}`);
    if (r.topMonth) bits.push(`${r.topMonth} was your loudest month so far`);
    if (r.artists && r.artists[0]) bits.push(`${r.artists[0].name} led your rotation`);
    if (r.stations && r.stations[0]) bits.push(`most of your station time went to ${r.stations[0].name}`);
    if (r.activeDays) bits.push(`you showed up on ${r.activeDays} day${r.activeDays === 1 ? '' : 's'} this year`);
    if (!bits.length) bits.push('Play a few songs and your listening story starts writing itself here');
    return bits.map((s, i) => {
      let out = s.charAt(0).toUpperCase() + s.slice(1);
      if (i === 0 && /^\d/.test(out)) out = 'You clocked ' + out;
      return out;
    }).join('. ') + '.';
  };
  Extras.openRecap = function () {
    const r = L.recap();
    const maxM = Math.max(1, ...r.months);
    const yLabel = r.monthLabel + ' ' + r.year;
    const stat = (v, l, ic, cls) => `<div class="stat-card glass ${cls || ''}"><span class="ic">${ico(ic, 19)}</span><div class="v accent-text">${esc(v)}</div><div class="l">${esc(l)}</div></div>`;
    const artistBars = (r.artists || []).length ? r.artists.map((a, i) => {
      const w = Math.max(6, Math.round(a.minutes / Math.max(1, r.artists[0].minutes) * 100));
      return `<div class="rc-bar-row"><span class="rc-rank ${i === 0 ? 'top' : ''}">${i + 1}</span><span class="rc-name ellip">${esc(a.name)}</span><span class="rc-track"><i style="width:${w}%"></i></span><span class="rc-val">${a.minutes}m</span></div>`;
    }).join('') : `<div class="rc-none">Your top artists will collect here as you listen.</div>`;
    const stationRows = (r.stations || []).length ? r.stations.map((s) => `<span class="rc-station chip">${ico('globe', 12)} ${esc(s.name)} · ${s.minutes}m</span>`).join('') : `<span class="rc-none">Tune into a World station to map your listening here.</span>`;
    const topTracks = (r.tracks || []).map((x) => x.track).filter((t) => t && t.video_id);
    const ctx = topTracks.length ? UI.registerList(topTracks, 'recap') : '';
    const topBlock = topTracks.length ? `<div class="sec"><div class="sec-head"><div><span class="kick">ON REPEAT THIS MONTH</span><h2>Top tracks</h2></div>${topTracks.length ? `<button class="btn btn-primary btn-sm" data-ctx="${esc(ctx)}" data-i="0" data-play-ctx>${ico('play', 14)} Play</button>` : ''}</div>${UI.tracksHtml(topTracks, { ctx })}</div>` : '';
    const monthsHtml = r.months.map((m, i) => `<div class="rc-m ${m === r.months[Math.max(0, new Date().getMonth())] ? '' : ''}" title="${new Date(r.year, i, 1).toLocaleString('en-US', { month: 'long' })}: ${m} min"><i style="height:${Math.max(4, Math.round(m / maxM * 64))}px"></i><em>${'JFMAMJJASOND'[i]}</em></div>`).join('');
    const html = `${Views.detailTop('Your Year')}
      <div class="rc-hero glass">
        <div class="rc-kick">${ico('sparkle', 12)} YOUR LISTENING YEAR</div>
        <h1 class="rc-h1">${esc(yLabel)}</h1>
        <p class="rc-story">${esc(Extras.recapStory(r))}</p>
        <div class="rc-ring" aria-hidden="true"><span><b>${r.yearMinutes}</b><small>min in ${r.year}</small></span></div>
      </div>
      <div class="stat-grid rc-stats">
        ${stat(r.minutes + ' min', 'This month', 'clock')}
        ${stat(r.plays, 'Songs this month', 'wave')}
        ${stat(r.yearMinutes + ' min', 'This year', 'chart')}
        ${stat(r.activeDays, 'Active days', 'heartPulse')}
      </div>
      <div class="dsection rc-sec">
        <div class="rc-title">${ico('chart', 15)} Month by month · ${r.year}</div>
        <div class="rc-months">${monthsHtml}</div>
        ${r.topDay ? `<div class="rc-fact">${ico('sparkle', 12)} Biggest day: <b>${esc(r.topDay)}</b>${r.topMonth ? ` · Loudest month: <b>${esc(r.topMonth)}</b>` : ''}</div>` : ''}
      </div>
      <div class="dsection rc-sec">
        <div class="rc-title">${ico('artist', 15)} Top artists · ${esc(r.monthLabel)}</div>
        <div class="rc-bars">${artistBars}</div>
      </div>
      <div class="dsection rc-sec">
        <div class="rc-title">${ico('globe', 15)} Regional stations you tuned into</div>
        <div class="rc-stations">${stationRows}</div>
      </div>
      ${topBlock}
      <div style="height:26px"></div>`;
    Views.openDetail({ title: 'Your Year', html });
  };

  /* ═══════════════ 5b) RINGTONE HISTORY SHEET ═══════════════ */
  Extras.ringtonesSheet = function () {
    const list = L.ringtonesAll();
    const rows = list.map((e) => `<div class="rt-hist-row"><span class="rt-hist-ic">${ico('bell', 16)}</span><div class="rt-hist-txt"><b class="ellip">${esc(e.title || e.name || 'Ringtone clip')}</b><span class="ellip">${esc(e.artist || '')}${e.start != null ? ` · ${fmtTime(e.start)}–${fmtTime(e.end)}` : ''} · ${new Date(e.at || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span></div>${e.preview ? '<em>WAV</em>' : '<em>Phone</em>'}</div>`).join('');
    const html = `<div class="rt-hist">
      ${list.length ? rows : `<div class="rc-none" style="padding:14px 4px">No ringtone clips yet. Open any song’s ⋯ menu → <b>Set as ringtone</b> to trim a 15–30 second clip.</div>`}
      <button class="btn btn-glass btn-sm" data-rt-hist-search style="margin-top:10px">${ico('search', 15)} Find a song to trim</button>
      <div class="rt-note">${ico('scissors', 12)} Android sets the saved clip as your default ringtone; originals are never modified.</div>
    </div>`;
    UI.sheet({
      title: 'Ringtone clips', sub: 'Your trimmed ringtones', html,
      onMount(s) {
        const b = s.body.querySelector('[data-rt-hist-search]');
        if (b) b.addEventListener('click', () => { s.close(); setTimeout(() => { try { Actions.focusSearch(); } catch (e) {} }, 180); });
      },
    });
  };

  /* ═══════════════ 12) SONG STORIES — editor ═══════════════ */
  Extras.storyEditor = function (t) {
    if (!t || !t.video_id) return;
    const cur = L.story(t.video_id) || {};
    const note = cur.note || '';
    const html = `
      <div class="story-edit">
        <div class="rt-track">
          <div class="rt-art">${artUrl(t.thumbnail, 200) ? `<img src="${esc(artUrl(t.thumbnail, 200))}" alt="" onerror="this.style.opacity='0'">` : ico('music', 22)}</div>
          <div class="rt-meta"><div class="rt-title ellip">${esc(t.title || 'Unknown')}</div><div class="rt-artist ellip">${esc(t.artist || '')}</div></div>
        </div>
        <label class="se-label">YOUR MINI NOTE
          <textarea class="se-input" data-se-note maxlength="280" rows="4" placeholder="Why does this song matter? A memory, a line, a place…">${esc(note)}</textarea>
        </label>
        <div class="se-row"><div class="se-hint">${ico('note', 12)} Shown softly on Now Playing when the song starts. Only you can see it.</div><span class="se-count"><b data-se-count>${note.length}</b>/280</span></div>
        <div class="se-btns">
          <button class="btn btn-primary shine" data-se-save>${ico('check', 17)} Save story</button>
          ${cur.note ? `<button class="btn btn-glass" data-se-clear>${ico('trash', 16)} Remove</button>` : ''}
        </div>
      </div>`;
    UI.sheet({
      title: 'Song story', sub: 'A mini note for this song', html,
      onMount(s) {
        const b = s.body;
        const ta = b.querySelector('[data-se-note]'), cnt = b.querySelector('[data-se-count]');
        ta.addEventListener('input', () => { cnt.textContent = String(ta.value.length); });
        b.querySelector('[data-se-save]').addEventListener('click', () => {
          const txt = ta.value.trim();
          if (!txt) { L.setStory(t.video_id, '', t.title); UI.toast('Story removed', 'check'); s.close(); return; }
          L.setStory(t.video_id, txt, t.title);
          U.haptic(8);
          UI.toast('Story saved for “' + String(t.title || 'this song').slice(0, 28) + '”', 'story');
          s.close();
          if (Player.current && Player.current.video_id === t.video_id) Extras.paintStory(Player.current, true);
        });
        const cl = b.querySelector('[data-se-clear]');
        if (cl) cl.addEventListener('click', () => { L.setStory(t.video_id, '', t.title); UI.toast('Story removed', 'check'); s.close(); if (Player.current && Player.current.video_id === t.video_id) Extras.paintStory(Player.current, true); });
        /* v2.7.2: no auto-focus — the keyboard only opens when the note is tapped */
      },
    });
  };
  /* Paint the soft story note in Now Playing (called from playerui). */
  Extras.paintStory = function (t, force) {
    try {
      const el = document.querySelector('.np [data-np-story]');
      if (!el) return;
      const s = t && t.video_id ? L.story(t.video_id) : null;
      if (!s || !s.note) { el.classList.remove('on'); el.innerHTML = ''; return; }
      if (!force && el.dataset.vid === t.video_id) return;
      el.dataset.vid = t.video_id;
      el.innerHTML = `<span class="nps-ic">${ico('note', 13)}</span><span class="nps-tx"><b>Song story</b>${esc(s.note)}</span>`;
      el.classList.remove('on');
      /* next frame so the CSS fade always replays for a new song */
      requestAnimationFrame(() => requestAnimationFrame(() => { el.classList.add('on'); }));
      clearTimeout(Extras._storyT);
      Extras._storyT = setTimeout(() => { try { el.classList.remove('on'); } catch (e) {} }, 7200);
    } catch (e) {}
  };

  /* ═══════════════ 13) INSTANT MOOD / VIBE MIXER ═══════════════ */
  const VIBE = {
    hype: /\b(remix|bass|party|dance|club|edm|trap|banger|gym|workout|fast|beat|drum|rock|metal|hard|power|pump|hype|energ\w*|fire|lit|rave|electro|techno|dubstep|dnb|hip.?hop|rap|punk|anthem|celebration|bhangra|dhol|kuthu|nagin|item|dj|drop|running|sprint|kick|punch)\b/,
    chill: /\b(chill|lofi|lo-?fi|acoustic|piano|soft|calm|sleep|rain|ambient|ballad|unplugged|dream|moon|river|ocean|wave|breeze|peace|quiet|cozy|study|focus|relax\w*|gentle|tender|soul|jazz|slow|reverb|lullaby|meditat\w*)\b/,
    happy: /\b(happy|sunshine|smile|joy|fun|party|dance|disco|funk|love|romantic|valentine|birthday|wedding|celebration|holiday|summer|sunny|cheer\w*|bright|good|best|nacho|masti|maza|dosti|friends)\b/,
    sad: /\b(sad|cry|tears?|heartbreak|broken|breakup|alone|lonely|miss\w*|pain|dard|tanha|judai|gham|blues|regret|sorry|goodbye|farewell|memories|yaadein|emotional|moody|hurt|wound|khamoshi|bewafa|intezaar|raatan|lonely)\b/,
    slow: /\b(slow|acoustic|piano|ballad|unplugged|soft|peace|calm|lullaby|sleep|ambient|dream|moon|river|soul|jazz|reverb|classic|old|melody|sukoon|dhun|aarti|bhajan)\b/,
    fast: /\b(fast|rapid|run(ning)?|sprint|dance|party|beat|drum|dhol|remix|club|edm|dnb|dubstep|punk|rock|metal|trap|bhangra|kuthu|item|dj|banger|hype|energ\w*)\b/,
  };
  function h01(s) { let h = 2166136261 >>> 0; s = String(s || ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 1000) / 1000; }
  Extras.trackVibe = function (t) {
    const hay = (String(t && t.title || '') + ' ' + String(t && t.artist || '') + ' ' + String(t && t.album || '')).toLowerCase();
    const id = String((t && (t.video_id || t.title)) || '');
    const j = (k) => (h01(id + ':' + k) - 0.5) * 26;
    let hype = 42 + j('h'), slow = 44 + j('t'), sad = 38 + j('s');
    if (VIBE.hype.test(hay)) hype += 44;
    if (VIBE.chill.test(hay)) hype -= 42;
    if (VIBE.fast.test(hay)) { slow -= 36; hype += 16; }
    if (VIBE.slow.test(hay)) slow += 38;
    if (VIBE.happy.test(hay)) sad -= 38;
    if (VIBE.sad.test(hay)) sad += 42;
    const dur = Number(t && t.duration_sec) || 0;
    if (dur && dur < 170) hype += 6; else if (dur > 320) { slow += 8; hype -= 6; }
    return { hype: clamp(Math.round(hype), 2, 98), tempo: clamp(Math.round(100 - slow), 2, 98), sad: clamp(Math.round(sad), 2, 98) };
  };
  Extras.moodMixer = function () {
    if (!Player.current) { toast('Play something first, then reshape the queue', 'sad'); return; }
    const q = (Player.queue || []).slice();
    const drag = { hype: 50, tempo: 50, sad: 50 };
    const AXES = [
      { k: 'hype', l: 'Energy', a: 'Chill', b: 'Hype', ic: 'flame' },
      { k: 'tempo', l: 'Tempo', a: 'Slow', b: 'Fast', ic: 'bolt' },
      { k: 'sad', l: 'Mood', a: 'Happy', b: 'Sad', ic: 'heartPulse' },
    ];
    const PRESETS = [
      ['Gym', { hype: 88, tempo: 86, sad: 24 }, 'bolt'],
      ['Chill', { hype: 20, tempo: 28, sad: 46 }, 'moon'],
      ['Rainy', { hype: 22, tempo: 24, sad: 82 }, 'note'],
      ['Party', { hype: 86, tempo: 82, sad: 16 }, 'sparkle'],
      ['Late Drive', { hype: 56, tempo: 54, sad: 52 }, 'wave'],
    ];
    const axisHtml = (ax) => `<div class="mm-axis">
        <div class="mm-head"><span class="mm-ico">${ico(ax.ic, 16)}</span><b>${ax.l}</b><span class="mm-val" data-mm-val="${ax.k}">50</span></div>
        <div class="mm-track">
          <span class="mm-pole">${ax.a}</span>
          <input type="range" class="mm-range" data-mm="${ax.k}" min="0" max="100" step="5" value="50" aria-label="${ax.l}: ${ax.a} to ${ax.b}" style="--val:50%">
          <span class="mm-pole r">${ax.b}</span>
        </div>
      </div>`;
    const html = `<div class="mm-wrap" data-mm-wrap>
        <div class="mm-top">
          <div class="mm-now"><span class="mm-live"></span>Reshapes the ${q.length} song${q.length === 1 ? '' : 's'} in your queue <b>live</b> — the song playing right now is never interrupted.</div>
          <div class="mm-presets">${PRESETS.map(([n, v, ic]) => `<button class="chip mm-preset" data-mm-preset="${n}">${ico(ic, 12)} ${n}</button>`).join('')}</div>
        </div>
        ${AXES.map(axisHtml).join('')}
        <div class="mm-preview" data-mm-preview></div>
        <div class="mm-actions">
          <button class="btn btn-primary shine mm-apply" data-mm-apply>${ico('mixer', 18)} Reshape my queue</button>
          <button class="btn btn-glass" data-mm-revert>${ico('x', 16)} Keep current order</button>
        </div>
        <div class="mm-note">${ico('mixer', 12)} Mood is estimated from title, artist and album words — try a preset first, then nudge.</div>
      </div>`;
    let savedOrder = null;
    const previewNames = () => {
      const scored = sortByVibe(q, drag);
      const rest = scored.filter((t) => t.video_id !== (Player.current && Player.current.video_id)).slice(0, 4);
      const pv = document.querySelector('[data-mm-preview]');
      if (pv) pv.innerHTML = `<span class="mm-pv-k">UP NEXT</span>${rest.map((t, i) => `<span class="mm-pv-i"><em>${i + 1}</em>${esc(t.title || 'Unknown')}</span>`).join('')}`;
    };
    const sortByVibe = (tracks, target) => {
      const cur = Player.current && Player.current.video_id;
      return tracks.slice().filter((t) => t && t.video_id !== cur).map((t) => {
        const v = Extras.trackVibe(t);
        const d = Math.pow(v.hype - target.hype, 2) + Math.pow(v.tempo - target.tempo, 2) + 1.15 * Math.pow(v.sad - target.sad, 2);
        return { t, d };
      }).sort((a, b) => a.d - b.d).map((x) => x.t);
    };
    UI.sheet({
      title: 'Mood mixer', sub: 'Steer the vibe of what plays next', html, className: 'mm-sheet',
      onMount(s) {
        const b = s.body;
        const syncSlider = (el) => {
          const k = el.dataset.mm;
          drag[k] = Number(el.value);
          el.style.setProperty('--val', drag[k] + '%');
          const vv = b.querySelector('[data-mm-val="' + k + '"]'); if (vv) vv.textContent = String(drag[k]);
          b.querySelectorAll('[data-mm-preset]').forEach((c) => c.classList.remove('accent-on'));
          previewNames();
        };
        b.querySelectorAll('[data-mm]').forEach((el) => el.addEventListener('input', () => syncSlider(el)));
        b.querySelectorAll('[data-mm-preset]').forEach((c) => c.addEventListener('click', () => {
          const p = PRESETS.find((x) => x[0] === c.dataset.mmPreset); if (!p) return;
          Object.assign(drag, p[1]);
          b.querySelectorAll('[data-mm]').forEach((el) => { el.value = String(drag[el.dataset.mm]); syncSlider(el); });
          b.querySelectorAll('[data-mm-preset]').forEach((x) => x.classList.toggle('accent-on', x === c));
          U.haptic(7);
        }));
        const apply = (closeAfter) => {
          const cur = Player.current; if (!cur) return 0;
          const live = (Player.queue || []).slice();
          const curId = cur.video_id;
          const ordered = [live.find((t) => t.video_id === curId) || cur].concat(sortByVibe(live, drag));
          if (Player.shuffle) { try { Player.toggleShuffle(); } catch (e) {} }
          const n = Player.reshapeQueue(ordered, true);
          try { syncedQueueHint(); } catch (e) {}
          if (closeAfter) {
            const label = drag.hype >= 56 ? 'Hype' : drag.hype <= 44 ? 'Chill' : drag.tempo >= 56 ? 'Fast' : drag.tempo <= 44 ? 'Slow' : drag.sad >= 56 ? 'Moody' : 'Feel-good';
            UI.toast('Queue reshaped · ' + label + ' mode', 'mixer');
            s.close();
          }
          return n;
        };
        const syncedQueueHint = () => {};
        b.querySelector('[data-mm-apply]').addEventListener('click', () => { savedOrder = (Player.queue || []).slice(); U.haptic(9); apply(true); });
        b.querySelector('[data-mm-revert]').addEventListener('click', () => {
          if (savedOrder && savedOrder.length) { Player.reshapeQueue(savedOrder, true); UI.toast('Kept your original order', 'check'); }
          s.close();
        });
        previewNames();
        setTimeout(() => { previewNames(); }, 40);
      },
    });
  };

  /* ═══════════════ NP ⇄ mini continuity helpers (called by playerui) ═══════════════ */
  /* Keep transitions smooth: no bounce/sink classes and no forced reflow. */
  Extras.transitionSource = function () {};
  Extras.returnToMini = function () {};

  /* ═══════════════ SETTINGS section (injected into Sheets.settings) ═══════════════ */
  Extras.settingsHtml = function () {
    const sw = (key, label, sub) => `<div class="set-row"><div class="lbl"><b>${label}</b><span>${sub}</span></div><button class="switch ${L.pref(key) ? 'on' : ''}" data-toggle="${key}" aria-label="${label}"></button></div>`;
    const row = (xact, icon, title, sub) => `<button class="act-row" data-xact="${xact}"><span class="act-ico">${ico(icon, 18)}</span><span class="act-txt"><b>${title}</b><span>${sub}</span></span><span class="chev">${ico('chev', 17)}</span></button>`;
    return `
      <div class="set-sec set-extras" data-extras-settings>
        <div class="set-sec-title">v1.5 Listening extras</div>
        ${sw('autoPauseHeadset', 'Pause when headphones disconnect', 'Unplugging wired buds, Bluetooth or a DAC pauses the song instantly')}
        ${sw('autoResumeHeadset', 'Resume when they reconnect', 'Picks the song back up from the same second when audio output returns')}
        ${sw('batterySaver', 'Battery saver mode', 'Dims glow and motion, stops video previews and lowers background work')}
        ${sw('hiRes', 'Hi-Res / External DAC output', 'Prefers FLAC, WAV and lossless PCM; bypasses EQ and normalisation')}
        <div class="set-hintline" data-hires-info></div>
        ${row('recap', 'chart', 'Your Year · listening recap', 'Top artists, minutes, monthly story and regional stations')}
      </div>`;
  };
  Extras.bindSettings = function (sheetBody) {
    if (!sheetBody) return;
    const b = sheetBody;
    Extras.paintHiResStatus(b);
    b.querySelectorAll('[data-xact]').forEach((el) => el.addEventListener('click', () => {
      const k = el.dataset.xact;
      U.haptic(7);
      if (k === 'hum') Extras.humSheet();
      else if (k === 'ringtones') Extras.ringtonesSheet();
      else if (k === 'recap') {
        try { UI.closeAll ? UI.closeAll() : null; } catch (e) {}
        const act = document.querySelector('.sheet-back.open'); if (act) act.click();
        setTimeout(() => Extras.openRecap(), 220);
      } else if (k === 'gesture') {
        const bk = document.querySelector('.sheet-back.open'); if (bk) bk.click();
        setTimeout(() => Extras.screenOff(), 260);
      } else if (k === 'smart') {
        const bk = document.querySelector('.sheet-back.open'); if (bk) bk.click();
        setTimeout(() => Extras.openSmart('most-played'), 220);
      }
    }));
    /* switches handled generically by sheets.js; observe pref changes for ours */
    const sw = b.querySelector('[data-toggle="batterySaver"]');
    if (sw) sw.addEventListener('click', () => setTimeout(() => { Extras.applyBatterySaver(); }, 0));
  };

  /* ═══════════════ reactions to preference / native changes ═══════════════ */
  let prefHooked = false;
  function hookPrefs() {
    if (prefHooked) return;
    prefHooked = true;
    L.on('pref', (d) => {
      const k = d && d.key;
      if (k === 'batterySaver' || k === '*') {
        Extras.applyBatterySaver();
        try { if (hasNative('setBatterySaver')) N().setBatterySaver(!!L.pref('batterySaver')); } catch (e) {}
      }
      if (k === 'hiRes' || k === '*') {
        const on = !!L.pref('hiRes');
        if (hasNative('setHiRes')) { try { const r = N().setHiRes(on); if (r) Extras.onAudioRoute(r); } catch (e) {} }
        try { if (on && Player.playing && Player.healStream && Player.current && !Player.isLocal(Player.current)) Player.healStream(); } catch (e) {}
        document.querySelectorAll('[data-toggle="hiRes"]').forEach((el) => el.classList.toggle('on', on));
        Extras.paintHiResStatus(document);
      }
      if (k === 'cleanView' || k === '*') Extras.applyCleanView();
      if (k === 'libView') { /* library grid/list unchanged */ }
      if (k === 'haptics' && d && typeof d.val === 'boolean') { try { if (hasNative('vibrate') && d.val) N().vibrate(8); } catch (e) {} }
    });
    L.on('ringtones', () => {});
    L.on('stories', () => {});
    L.on('history', () => {});
  }

  function init() {
    hookPrefs();
    initHeadphones();
    Extras.applyBatterySaver();
    Extras.applyCleanView();
    Extras.installSwipes();
    try { if (hasNative('getRoute')) { const r = JSON.parse(N().getRoute() || 'null'); if (r) Extras.onAudioRoute(r); } } catch (e) {}
    try { if (hasNative('setBatterySaver')) N().setBatterySaver(!!L.pref('batterySaver')); } catch (e) {}
  }

  Extras.init = init;
  Extras.VERSION = VERSION;
  window.Extras = Extras;
  try {
    if (document.readyState === 'complete') setTimeout(init, 50);
    else window.addEventListener('load', () => setTimeout(init, 50));
  } catch (e) {}
})();
