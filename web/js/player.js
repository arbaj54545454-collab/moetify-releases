/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · player.js — the playback core
   queue · shuffle/repeat · radio autoplay · self-healing streams ·
   crossfade · sleep timer · history · media session
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const el = () => AudioEngine.el;
  const subs = {};
  function on(evt, fn) { (subs[evt] = subs[evt] || []).push(fn); return () => { const a = subs[evt] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }; }
  function emit(evt, data) { (subs[evt] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); }

  const S = {
    queue: [],
    idx: -1,
    current: null,
    loading: false,
    playing: false,
    buffering: false,
    pos: 0,
    dur: 0,
    repeat: L.pref('repeat') || 'off',
    shuffle: !!L.pref('shuffle'),
    order: [],        // shuffle play order (queue indices)
    opos: -1,
    crossfade: Number(L.pref('crossfade')) || 0,
    sleepAt: 0,
    sleepEnd: !!L.pref('sleepEnd'),
    volume: typeof L.pref('volume') === 'number' ? L.pref('volume') : 1,
    radioOn: true,
    radioBusy: false,
    _loadSeq: 0,
    _fresh: 0,
    _healed: 0,
    _failing: 0,
    _histEntry: null,
    _histLogged: false,
    _fadeOutAt: 0,
    _stallTimer: null,
    _endHandled: false,
    _retryTimer: null,
    _lastSave: 0,
    streamMeta: {},   // video_id → {url, at, loudness}
  };

  /* ── helpers ────────────────────────────────────────────────── */
  function isLocal(t) { return !!(t && (t.kind === 'local' || t.video_id.startsWith('local-') || t.kind === 'podcast' || String(t.video_id).startsWith('podcast-'))); }
  /* Downloaded songs live on the device: play the saved file first so they
     work with no internet at all. */
  function offlineFile(t) {
    if (!t || !t.video_id || isLocal(t)) return '';
    try {
      if (!L.isDownloaded || !L.isDownloaded(t.video_id)) return '';
      const d = L.downloaded(t.video_id) || {};
      return String(d.file || d.name || '');
    } catch (e) { return ''; }
  }
  function effDur() {
    const t = S.current;
    return Number(t && t.duration_sec) || Number(el().duration) || 0;
  }
  function hasNext() {
    if (S.repeat === 'all' && S.queue.length) return true;
    if (S.shuffle && S.order.length) return S.opos < S.order.length - 1 || S.radioOn;
    return S.idx < S.queue.length - 1 || S.radioOn;
  }
  function setQueueState() { saveSession(); emit('queue'); }

  function rebuildOrder() {
    const n = S.queue.length;
    const idxs = Array.from({ length: n }, (_, i) => i);
    if (!S.shuffle) { S.order = idxs; S.opos = S.idx; return; }
    // Fisher–Yates, then ensure current sits at its own position
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idxs[i], idxs[j]] = [idxs[j], idxs[i]]; }
    if (S.idx >= 0) {
      const cur = idxs.indexOf(S.idx);
      if (cur >= 0) { idxs.splice(cur, 1); idxs.unshift(S.idx); }
      S.opos = 0;
    } else S.opos = -1;
    S.order = idxs;
  }

  /* v3.0.0: nothing 10 minutes or longer is ever chosen automatically.
     A manual tap / manual Next still plays it - the rule only governs
     automatic advances (song end, auto-radio, retry after error). */
  const LONG_AUTO_SEC = 600;
  function isLongAuto(t) {
    const d = Number(t && (t.duration_sec != null ? t.duration_sec : (t.duration != null ? t.duration : 0))) || 0;
    return d >= LONG_AUTO_SEC;
  }
  function step(dir, opts) {
    const o = opts || {};
    if (!S.queue.length) return -1;
    const n = S.queue.length;
    const skipLong = (i) => !!o.auto && dir > 0 && isLongAuto(S.queue[i]);
    if (S.shuffle) {
      let p = S.opos;
      if (p < 0 || S.order[p] !== S.idx) p = S.order.indexOf(S.idx);
      let np = p;
      for (let guard = 0; guard < n; guard++) {
        np += dir;
        if (np >= S.order.length) {
          if (dir > 0 && (S.repeat === 'all' || o.allowRadio)) { return 'radio'; }
          if (dir > 0) return -1;
          np = 0;
        }
        if (np < 0) np = S.repeat === 'all' || !o.auto ? S.order.length - 1 : 0;
        const cand = S.order[np];
        if (cand == null || cand === S.idx) break;
        if (!skipLong(cand)) return cand;
        if (np === p) break;
      }
      return 'radio';
    }
    let ni = S.idx + dir;
    for (let guard = 0; guard < n; guard++) {
      if (ni >= n) {
        if (dir > 0 && o.allowRadio) return 'radio';
        if (S.repeat === 'all' || !o.auto) ni = 0; else return -1;
      }
      if (ni < 0) ni = S.repeat === 'all' || !o.auto ? n - 1 : 0;
      if (ni === S.idx) break;
      if (!skipLong(ni)) return ni;
      ni += dir;
    }
    return 'radio';
  }

  /* ── palette / colour adoption ──────────────────────────────── */
  let paletteToken = 0;
  /* v1.5.6: the silver frame is fixed graphite/silver light. Artwork-sampled
     RGB hues are no longer requested or painted around the cover, so the
     cover border can never pick up a red/green tint from the thumbnail. */
  function paletteFor(track) {
    paletteToken++;
    setNeutralArtColors();
    resetPalette();
  }
  /* The player's animated cover frame always draws its ring from the
     artwork's own edge hues, independent of the ambient colour pref. */
  function setNeutralArtColors() {
    const root = document.documentElement;
    root.classList.remove('art-tinted');
    root.style.setProperty('--art1', '#f4f4f5');
    root.style.setProperty('--art2', '#a1a1aa');
    root.style.setProperty('--art3', '#52525b');
    root.style.setProperty('--art1-rgb', '244,244,245');
    root.style.setProperty('--art2-rgb', '161,161,170');
    root.style.setProperty('--art3-rgb', '82,82,91');
  }
  function applyArtColors(cols) {
    const root = document.documentElement;
    const list = (cols || []).map((x) => String(x || '').toLowerCase()).filter((x) => /^#[0-9a-f]{6}$/.test(x) && chroma(x) >= 0.2);
    if (!list.length) { setNeutralArtColors(); return; }
    const c1 = list[0];
    const c2 = list[1] || U.mix(c1, '#ffffff', 0.3);
    const c3 = list[2] || U.mix(c2, c1, 0.5);
    root.style.setProperty('--art1', c1);
    root.style.setProperty('--art2', c2);
    root.style.setProperty('--art3', c3);
    root.style.setProperty('--art1-rgb', U.hexRgb(c1).join(','));
    root.style.setProperty('--art2-rgb', U.hexRgb(c2).join(','));
    root.style.setProperty('--art3-rgb', U.hexRgb(c3).join(','));
    root.classList.add('art-tinted');
  }
  function chroma(hex) {
    const c = U.hexRgb(hex);
    const mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    return mx <= 0 ? 0 : (mx - mn) / mx;
  }
  function resetArtColors() { setNeutralArtColors(); }
  function applyPalette(cols) {
    const root = document.documentElement;
    const a1 = cols[0], a2 = cols[1] || cols[0], a3 = cols[2] || cols[1] || cols[0];
    root.style.setProperty('--a1', a1); root.style.setProperty('--a1-rgb', U.hexRgb(a1).join(','));
    root.style.setProperty('--a2', a2); root.style.setProperty('--a2-rgb', U.hexRgb(a2).join(','));
    root.style.setProperty('--a3', a3); root.style.setProperty('--a3-rgb', U.hexRgb(a3).join(','));
    root.classList.add('palette-live');
    emit('palette', cols);
  }
  function resetPalette() {
    const root = document.documentElement;
    ['--a1', '--a1-rgb', '--a2', '--a2-rgb', '--a3', '--a3-rgb'].forEach((k) => root.style.removeProperty(k));
    root.classList.remove('palette-live');
    /* v3.0.1: re-stamp the active palette theme after clearing song-art tinting */
    try { if (window.U && U.applyThemeVars) U.applyThemeVars(root.dataset.theme); } catch (e) {}
    emit('palette', null);
  }
  function refreshPalette() { if (S.current) paletteFor(S.current); }

  /* ── media session ──────────────────────────────────────────── */
  function updateSession() {
    try {
      if (!('mediaSession' in navigator)) return;
      const t = S.current;
      if (!t) { navigator.mediaSession.metadata = null; return; }
      const art = U.artUrl(t.thumbnail, 512);
      if (window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: t.title || 'Unknown', artist: t.artist || '', album: t.album || 'MOETIFY',
          artwork: art ? [{ src: art, sizes: '512x512', type: 'image/jpeg' }] : [],
        });
      }
      navigator.mediaSession.playbackState = S.playing ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => play());
      navigator.mediaSession.setActionHandler('pause', () => pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
      navigator.mediaSession.setActionHandler('seekto', (d) => { if (d && d.seekTime != null) seek(d.seekTime); });
    } catch (e) { /* noop */ }
  }
  function updatePositionState() {
    try {
      if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && S.dur > 0 && S.current && !isLocal(S.current)) {
        navigator.mediaSession.setPositionState({ duration: S.dur, playbackRate: el().playbackRate || 1, position: Math.min(S.dur, Math.max(0, S.pos)) });
      }
    } catch (e) {}
  }

  /* ── session persistence ────────────────────────────────────── */
  const saveSession = U.debounce(() => {
    try {
      localStorage.setItem('moetify.session', JSON.stringify({
        queue: S.queue.slice(0, 150), idx: S.idx, pos: S.pos, at: Date.now(),
      }));
    } catch (e) {}
  }, 500);

  function restoreSession() {
    try {
      const raw = localStorage.getItem('moetify.session');
      if (!raw) return false;
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.queue) || !d.queue.length || d.idx < 0 || d.idx >= d.queue.length) return false;
      S.queue = d.queue; S.idx = d.idx; S.current = d.queue[d.idx];
      S.pos = Number(d.pos) || 0; S.dur = Number(S.current.duration_sec) || 0;
      rebuildOrder();
      emit('track', { track: S.current, restored: true, pos: S.pos });
      emit('queue');
      emit('state');
      return true;
    } catch (e) { return false; }
  }

  /* ── history ────────────────────────────────────────────────── */
  function logHistory() {
    if (S._histLogged || !S.current) return;
    S._histLogged = true;
    const t = S.current;
    if (t.kind === 'local' && !t.title) return;
    let region = '';
    try { region = (window.Extras && Extras.regionForTrack && Extras.regionForTrack(t)) || ''; } catch (e) {}
    S._histEntry = { t, at: Date.now(), dur: effDur(), played: 0 };
    if (region) S._histEntry.region = region;
    L.addHistory(t, { dur: effDur(), played: 0, region });
    // keep our own entry in sync with the one stored (store unshifts a new object)
    try {
      const h = L.hist();
      if (h[0] && h[0].t.video_id === t.video_id) S._histEntry = h[0];
    } catch (e) {}
  }
  let lastHistFlush = 0;
  function flushHistory(force) {
    if (!S._histEntry) return;
    const now = Date.now();
    if (!force && now - lastHistFlush < 8000) return;
    lastHistFlush = now;
    L.updateHistory(S._histEntry);
  }

  /* ── loading & playing ──────────────────────────────────────── */
  function setState(patch) {
    Object.assign(S, patch);
    emit('state');
  }

  async function _resolve(track, fresh) {
    // /api/stream validates playability + returns loudness; actual bytes come
    // from the same-origin relay so WebAudio (EQ/analyser) can touch them.
    const r = await API.get('/api/stream', { id: track.video_id, fresh: fresh ? 1 : 0, saver: L.pref('dataSaver') ? 1 : 0, hiRes: L.pref('hiRes') ? 1 : 0 }, { timeout: 35000 });
    if (!r || !r.url) throw new Error('No stream');
    return { url: API.url('/api/audio', { id: track.video_id, r: fresh ? Date.now() : '' }), loudness: r.loudness };
  }

  async function _load(track, autoplay, opts) {
    const o = opts || {};
    /* v3.1.3: listening memory — record plays and early skips for Music Taste AI. */
    try {
      if (window.MusicTasteProfile) {
        if (S.current && S.current.video_id !== (track && track.video_id) && S.dur > 60 && S.pos > 2 && S.pos / S.dur < 0.3) MusicTasteProfile.markSkip(S.current);
        if (track && track.video_id) MusicTasteProfile.recordPlay(track);
      }
    } catch (e) {}
    const seq = ++S._loadSeq;
    S._lastLoadSeq = seq;
    if (!o.xfade) stopXfade(false);
    clearTimeout(S._retryTimer);
    S._retryTimer = null;
    S.loading = true; S.buffering = false;
    S._wantPause = false;
    S.pos = o.startAt || 0;
    S.dur = Number(track.duration_sec) || 0;
    S._fadeOutAt = 0;
    if (!o.xfade) { stopXfade(false); AudioEngine.setFade(1, 40); }
    else { AudioEngine.setFade(0.0001, 20); }
    // per-song volume fader (saved per track id)
    try { if (AudioEngine.setTrackVol) AudioEngine.setTrackVol(L.trackVol(track.video_id)); } catch (e) {}
    emit('state');
    emit('track', { track });
    paletteFor(track);

    let url = '';
    let loudness = null;
    S._usingOffline = false;
    let usingOffline = false;
    let resolvedFresh = !!o.fresh;
    try {
      const savedFile = o.skipOffline ? '' : offlineFile(track);
      if (isLocal(track) && track.url) {
        url = API.url('/api/audio', { url: track.url });
      } else if (savedFile) {
        url = API.url('/api/audio', { local: savedFile });
        S._usingOffline = true;
        usingOffline = true;
      } else {
        let r;
        try { r = await _resolve(track, resolvedFresh); }
        catch (e0) {
          if (seq !== S._loadSeq) return;
          if (resolvedFresh) throw e0;
          /* stale signed URL or a cached stream that stopped answering:
             resolve one fresh URL before surfacing a failure */
          resolvedFresh = true;
          r = await _resolve(track, true);
        }
        if (seq !== S._loadSeq) return;
        url = r.url; loudness = r.loudness;
        S.streamMeta[track.video_id] = { url, at: Date.now(), loudness };
      }
    } catch (e) {
      if (seq !== S._loadSeq) return;
      S.loading = false; S.playing = false;
      /* drop the previous track's source so a later tap on play() cannot
         silently play the wrong song — it reloads this track fresh instead */
      try { const a0 = el(); a0.pause(); a0.removeAttribute('src'); a0.load(); } catch (e1) {}
      emit('state');
      emit('error', { track, message: (e && e.message) || 'Engine unreachable' });
      handleLoadFailure(track, (e && e.message) || 'Engine unreachable');
      return;
    }
    if (seq !== S._loadSeq) return;

    // loudness normalisation
    if (!isLocal(track) && !S._usingOffline && L.pref('normalize') && loudness != null) AudioEngine.setTrackGain(AudioEngine.normalizeFactor(loudness));
    else AudioEngine.setTrackGain(1);

    const a = el();
    a.src = url;
    a.load();
    try { a.currentTime = o.startAt || 0; } catch (err) {}
    S._healed = 0;
    S._fresh = 0;
    S._endHandled = false;
    S._histLogged = false;
    S._lastListenPos = null;
    /* v2.8.6: the listener tapped pause while this stream was resolving —
       keep the source loaded so the next play() starts instantly. */
    if (S._wantPause) {
      S.loading = false; S.buffering = false; S.playing = false;
      emit('state'); updateSession(); saveSession();
      return;
    }
    try {
      if (autoplay !== false) {
        await a.play();
        if (seq !== S._loadSeq) return;
        S.playing = true;
        if (o.xfade) {
          /* new lead vocal is live: fade it in while the outgoing deck is
             already silent, then release the secondary element */
          AudioEngine.setFade(1, 260);
          releaseXfade(o.xfade);
        }
      } else {
        S.playing = false;
        releaseXfade(o.xfade);
      }
    } catch (err) {
      if (seq !== S._loadSeq) return;
      // AbortError happens when a new load interrupts; ignore it
      if (err && err.name === 'AbortError') return;
      // Autoplay policy or stream error: try once via user-style resume
      if (err && err.name === 'NotAllowedError') {
        S.playing = false;
      } else if (usingOffline && !isLocal(track)) {
        /* the saved file is missing/corrupt: fall back to streaming the song */
        S._usingOffline = false; S.playing = false;
        _load(track, autoplay, { startAt: o.startAt || 0, skipOffline: true });
        return;
      } else if (!resolvedFresh && !isLocal(track) && !S._usingOffline) {
        /* the relayed stream did not start (expired URL / dropped socket):
           re-resolve a fresh URL once at the current position */
        S.loading = true;
        S._fresh = 1;
        _load(track, autoplay, Object.assign({}, o, { fresh: true, startAt: (Number(S.pos) || 0) }));
        return;
      } else {
        S.loading = false; S.playing = false;
        emit('state');
        emit('error', { track, message: 'Stream failed to start' });
        handleLoadFailure(track, 'Stream failed to start');
        return;
      }
    }
    S.loading = false; S.buffering = false;
    emit('state');
    updateSession();
    saveSession();
    schedulePrefetch();
  }

  /* v2.8.2: warm the next two queue songs' stream URLs while the current one
     plays. Switching then hits the warm player/stream cache instead of paying
     a cold YouTube resolve (3-4s) on every tap. Audio only — never touches
     the video elements or playback state. */
  function schedulePrefetch() {
    clearTimeout(S._prefetchT);
    S._prefetchT = setTimeout(() => {
      try {
        if (!S.playing || S.loading || isLocal(S.current)) return;
        const targets = [];
        for (let k = 1; k <= 2 && S.queue.length; k++) {
          const t = S.queue[S.idx + k];
          if (t && t.video_id && !isLocal(t) && targets.indexOf(t) < 0) targets.push(t);
        }
        const saver = L.pref('dataSaver') ? 1 : 0, hiRes = L.pref('hiRes') ? 1 : 0;
        targets.forEach((t) => {
          const meta = S.streamMeta[t.video_id];
          if (meta && Date.now() - meta.at < 6 * 60 * 1000) return;
          API.get('/api/stream', { id: t.video_id, fresh: 0, saver, hiRes }, { timeout: 30000 }).catch(() => {});
        });
        /* video URL for the immediate next song, only when the player has
           video engaged — keeps music-only sessions light on data */
        if (targets[0] && window.Features && typeof Features.warmVideo === 'function' && Features.videoModeActive && Features.videoModeActive()) {
          Features.warmVideo(targets[0]);
        }
      } catch (e) {}
    }, 900);
  }

  function handleLoadFailure(track, message) {
    stopXfade(true);
    S._failing = (S._failing || 0) + 1;
    if (S._failing <= 3 && S.queue.length > 1) {
      // try the next track automatically after a beat
      S._retryTimer = setTimeout(() => { advance(1, { auto: true, fromError: true }); }, 700);
    } else {
      S._failing = 0;
      S.playing = false; emit('state');
    }
  }

  function handleEnded() {
    if (S._endHandled) return;
    /* the next song is already audible on the crossfade deck */
    if (xf && xf.started && !xf.handoff) { handoffXfade(); return; }
    const a = el();
    const t = S.current;
    const d = effDur();
    // early truncation → self-heal once by re-resolving a fresh URL
    if (t && !isLocal(t) && d > 40 && a.currentTime < d - 8 && S._healed < 2) {
      S._healed++;
      healStream();
      return;
    }
    _finishTrack();
  }

  function _finishTrack() {
    S._endHandled = true;
    stopXfade(true);
    flushHistory(true);
    S._histEntry = null; S._histLogged = false;
    S._failing = 0;
    if (S.sleepEnd) {
      S.sleepEnd = false; L.pref('sleepEnd', false);
      S.playing = false; S.pos = 0; emit('state'); emit('sleepEnd');
      try { el().pause(); } catch (e) {}
      return;
    }
    advance(1, { auto: true });
  }

  async function healStream() {
    const t = S.current;
    if (!t || isLocal(t)) return;
    const pos = el().currentTime || 0;
    const seq = ++S._loadSeq;
    S.loading = true; S.buffering = true; emit('state');
    try {
      const r = await _resolve(t, true);
      if (seq !== S._loadSeq) return;
      S.streamMeta[t.video_id] = { url: r.url, at: Date.now(), loudness: r.loudness };
      const a = el();
      a.src = r.url; a.load();
      a.currentTime = Math.max(0, pos + 0.15);
      try { await a.play(); } catch (err) { /* play() rejection is handled by state events */ }
      if (seq !== S._loadSeq) return;
      S.loading = false; S.buffering = false; S.playing = true; S._endHandled = false;
      emit('state');
    } catch (e) {
      if (seq !== S._loadSeq) return;
      S.loading = false; S.buffering = false;
      handleLoadFailure(t, 'Stream lost');
    }
  }

  /* ── core controls ──────────────────────────────────────────── */
  function attachGraph() { AudioEngine.ensureGraph(); AudioEngine.setVolume(S.volume); AudioEngine.setPreamp(L.pref('preamp')); AudioEngine.setFade(1, 30); }

  function play() {
    attachGraph();
    const a = el();
    if (!S.current) return;
    S._wantPause = false;
    /* a missing or unreadable source (e.g. a stale saved file after an update)
       must reload instead of silently rejecting every tap */
    if (!a.src || a.error) {
      _load(S.current, true, { startAt: S.pos, skipOffline: !!a.error, fresh: true });
      return;
    }
    if (a.ended) { a.currentTime = 0; }
    /* v2.8.0: flip the UI on the same tap instead of waiting for the audio
       element's play() promise (50-300 ms on Android WebView). Reverted below
       only if the browser actually refuses playback. */
    if (!S.playing) { S.playing = true; emit('state'); }
    let pr;
    try { pr = a.play(); } catch (e) { pr = null; }
    Promise.resolve(pr).then(() => { S.playing = true; S.loading = false; emit('state'); updateSession(); }).catch((e) => {
      if (e && e.name === 'NotAllowedError') { S.playing = false; emit('state'); return; }
      /* the element was left in an error state (expired relay URL, decoder hiccup):
         re-resolve a fresh stream instead of silently doing nothing */
      if (S.current && !S.loading && !isLocal(S.current)) {
        const t = S.current, pos = Number(S.pos) || 0;
        S._healed = 0;
        _load(t, true, { startAt: pos, fresh: true });
      }
    });
  }
  function pause() {
    stopXfade(false);
    if (xf) { releaseXfade(xf); xf = null; }
    try { el().pause(); } catch (e) {}
    S.playing = false;
    /* v2.8.6: history write is a synchronous localStorage hit — defer it so
       the pause tap paints on the same frame. */
    setTimeout(() => { try { flushHistory(true); } catch (e) {} }, 0);
    emit('state'); updateSession();
  }
  function toggle() {
    if (!S.current) return;
    if (S.loading) {
      /* v2.8.6: a tap while the stream resolves is a pause request — stop the
         pending autoplay and keep the source ready for an instant resume. */
      S._wantPause = true;
      S.loading = false; S.playing = false;
      emit('state');
      return;
    }
    if (S.playing && xf) {
      /* pausing before handoff settles the incoming deck as the new song at
         the same offset, so the mini player and resume always agree */
      xf.pauseAfter = true;
      handoffXfade(true);
      return;
    }
    if (S.playing) pause(); else play();
  }

  function seek(sec, opts) {
    if (xf) stopXfade(true);
    const d = effDur() || el().duration || 0;
    const target = Math.max(0, Math.min(d || 1e9, Number(sec) || 0));
    if (!S.current) return;
    if (!el().src) { S.pos = target; emit('time'); return; }
    try { el().currentTime = target; } catch (e) {}
    S.pos = target;
    emit('seek', { pos: target });
    if (!(opts && opts.silent)) emit('time');
    S._lastListenPos = target;
  }
  function seekBy(delta) { seek((el().currentTime || S.pos) + delta); }

  async function advance(dir, opts) {
    const o = opts || {};
    stopXfade(false);
    if (o.auto) AudioEngine.setFade(1, 50);
    flushHistory(true);
    // repeat-one for automatic advances
    if (o.auto && S.repeat === 'one' && S.current) {
      S._histLogged = false; S._histEntry = null; S._healed = 0; S._endHandled = false;
      try { el().currentTime = 0; } catch (e) {}
      try { await el().play(); } catch (e) {}
      S.playing = true; emit('state'); return;
    }
    const ni = step(dir, { auto: !!o.auto, allowRadio: !!o.auto && S.radioOn });
    if (ni === 'radio' || (ni === -1 && o.auto && S.radioOn)) {
      if (await refillRadio()) { return advance(dir, { auto: true }); }
      S.playing = false; S.pos = 0; emit('state'); return;
    }
    if (ni === -1 || ni == null) {
      S.playing = false; S.pos = 0; emit('state'); return;
    }
    goTo(ni, { auto: !!o.auto });
  }

  function goTo(index, opts) {
    if (index < 0 || index >= S.queue.length) return;
    stopXfade(false);
    S.idx = index; S.current = S.queue[index];
    if (S.shuffle) { const p = S.order.indexOf(index); if (p >= 0) S.opos = p; }
    attachGraph();
    saveSession(); emit('queue');
    _load(S.current, true);
  }

  /* v2.0 · same-title copies/variants (official video, lyric video, sped up,
     re-upload, live cut) never chain back-to-back or come back from radio. */
  function titleKey(t) {
    let s = String((t && (t.title || t.name)) || '').toLowerCase();
    s = s.replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ');
    s = s.replace(/\b(?:official|video|audio|lyric|lyrics|full|song|music|hd|4k|8k|visuali[sz]er|remaster(?:ed)?|slowed|reverb|sped\s*up|speed\s*up|nightcore|mashup|edit|live|performance|movie|film|ost|soundtrack|feat\.?|ft\.?)\b/g, ' ');
    s = s.replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
    return s || String((t && (t.title || t.video_id)) || '').toLowerCase();
  }
  function artistKey(t) {
    let a = String((t && t.artist) || '').toLowerCase().split(/,|&|\bfeat\b|\bft\b|\bx\b/)[0];
    return a.replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
  }

  /* v3.0.0: strict lane check for auto-refilled candidates. */
  function radioLaneOk(t, seedTrack) {
    try {
      const M = window.MoetifyMix;
      if (!M || !M.laneOf) return true;
      const prof = M.profile ? M.profile() : null;
      let sg = M.laneOf(seedTrack);
      if (!sg) sg = (window.MoetifyMix && typeof MoetifyMix.classify === 'function') ? MoetifyMix.classify(seedTrack) : '';
      if (!sg && prof && prof.topGenre) sg = prof.topGenre;
      if (!sg) return true;
      const g = M.laneOf(t);
      if (g) return g === sg;
      if (sg !== 'hollywood') return false;
      return !/[\u0400-\u04FF\u0530-\u058F\u0590-\u06FF\u0900-\u0DFF\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(String(t.title || '') + ' ' + String(t.artist || ''));
    } catch (e) { return true; }
  }

  async function refillRadio() {
    if (S.radioBusy) return false;
    const seedTrack = S.current;
    const seed = seedTrack && seedTrack.video_id;
    if (!seed || isLocal(seedTrack)) return false;
    S.radioBusy = true;
    try {
      /* v2.7.2: autoplay follows the song's language / genre lane (and the
         listener's own history when the seed is neutral) instead of a random
         radio shuffle. YouTube's radio is still used as a top-up when the
         lane search comes back short. */
      let tracks = [];
      try {
        if (window.MoetifyMix && typeof MoetifyMix.related === 'function') {
          tracks = await MoetifyMix.related(seedTrack, 25);
        }
      } catch (e) { tracks = []; }
      if (!tracks || tracks.length < 6) {
        try {
          const r = await API.get('/api/radio', { seed, limit: 25 }, { timeout: 30000 });
          tracks = (tracks || []).concat(r.tracks || []);
        } catch (e) {}
      }
      const have = new Set(S.queue.map((t) => t.video_id));
      const seedKey = titleKey(seedTrack);
      const keySet = new Set(S.queue.map((t) => titleKey(t) + '|' + artistKey(t)));
      const seenTitles = new Set();
      const add = [];
      for (const t of (tracks || [])) {
        if (!t || !t.video_id || have.has(t.video_id)) continue;
        /* v3.0.0: automatic refills never pick 10+ minute songs and never
           leave the seed's culture/language lane (YouTube radio top-up is
           filtered the same way as MoetifyMix suggestions). */
        if (isLongAuto(t)) continue;
        if (!radioLaneOk(t, seedTrack)) continue;
        const tk = titleKey(t);
        if (tk && tk === seedKey) continue;                 // never replay the searched song
        if (tk && seenTitles.has(tk)) continue;            // one copy per title in the refill
        if (keySet.has(tk + '|' + artistKey(t))) continue; // already queued
        if (tk) seenTitles.add(tk);
        have.add(t.video_id);
        try { t._mixAuto = true; } catch (e) {}
        add.push(t);
      }
      if (!add.length) return false;
      S.queue.push(...add);
      rebuildOrder();
      setQueueState();
      return true;
    } catch (e) { return false; }
    finally { S.radioBusy = false; }
  }

  function next() {
    if (!S.current) return;
    attachGraph();
    advance(1, { auto: false });
  }
  function prev() {
    if (!S.current) return;
    attachGraph();
    const a = el();
    if ((a.currentTime || 0) > 4 && !isLocal(S.current)) { seek(0); return; }
    advance(-1, { auto: false });
  }

  /* ── queue API ──────────────────────────────────────────────── */
  function playList(tracks, index, opts) {
    let list = (tracks || []).filter((t) => t && (t.video_id || t.url));
    if (!list.length) return;
    stopXfade(false);
    attachGraph();
    const o = opts || {};
    if (o.shuffle) { S.shuffle = true; L.pref('shuffle', true); }
    /* v2.0: collapse same-title copies inside one list (search results are full
       of official/lyric/sped-up duplicates) — the picked track always survives
       and every other copy of that title is dropped from the queue. */
    let pick = Math.max(0, Math.min(list.length - 1, Number(index) || 0));
    if (list.length > 1) {
      const picked = list[pick];
      const seen = new Set([titleKey(picked)]);
      const out = [picked];
      for (const t of list) {
        if (t === picked) continue;
        const k = titleKey(t);
        if (k && seen.has(k)) continue;
        seen.add(k);
        out.push(t);
      }
      if (out.length !== list.length) {
        /* keep the picked track at its relative spot so up-next order reads right */
        const before = list.slice(0, pick).filter((t) => out.includes(t)).length;
        const ordered = [];
        for (const t of list) if (t === picked || out.includes(t)) ordered.push(t);
        list = ordered;
        pick = Math.max(0, Math.min(list.length - 1, before));
      }
    }
    S.queue = list.slice();
    S.idx = pick;
    S.current = S.queue[S.idx];
    rebuildOrder();
    S._failing = 0;
    saveSession(); emit('queue'); emit('shuffle');
    _load(S.current, true);
  }
  function playTrack(track) { if (!track) return; playList([track], 0); }

  function addToQueue(track, opts) {
    if (!track || !track.video_id) return false;
    const allowDup = !!(opts && opts.allowDup);
    if (!allowDup && S.queue.some((t) => t.video_id === track.video_id)) return false;
    if (!S.current) { playTrack(track); return true; }
    /* clone the wrapper so a deliberately repeated song never aliases an entry */
    S.queue.push(allowDup ? JSON.parse(JSON.stringify(track)) : track);
    rebuildOrder(); setQueueState(); return true;
  }
  /* Batch append used by the smart mixer: one order rebuild, one session
     save, one queue event for a whole related/viral refill. */
  function appendQueue(list, opts) {
    if (!Array.isArray(list) || !list.length) return 0;
    const o = opts || {};
    const cap = Math.max(1, Number(o.max) || 60);
    if (!S.current || S.queue.length >= cap) return 0;
    const seen = new Set(S.queue.map((t) => t && t.video_id).filter(Boolean));
    let added = 0;
    for (const t of list) {
      if (!t || !t.video_id || seen.has(t.video_id)) continue;
      if (S.queue.length >= cap) break;
      S.queue.push(t); seen.add(t.video_id); added++;
    }
    if (added) { rebuildOrder(); setQueueState(); }
    return added;
  }
  function playNext(track) {
    if (!track) return;
    if (!S.current) { playTrack(track); return; }
    S.queue = S.queue.filter((t) => t.video_id !== track.video_id || t === S.current);
    const curIdx = S.queue.indexOf(S.current);
    S.queue.splice(curIdx + 1, 0, track);
    if (S.idx > curIdx) S.idx++;
    rebuildOrder(); setQueueState();
  }
  function reshapeQueue(ordered, keepCurrent) {
    /* Live mood/vibe reshape: reorder the live queue without interrupting the
       current song. Current stays at S.idx and playback continues untouched. */
    const cur = S.current;
    const seen = {}, list = [];
    if (cur) { list.push(cur); seen[cur.video_id] = 1; }
    for (const t of ordered || []) {
      if (!t || !t.video_id || seen[t.video_id]) continue;
      seen[t.video_id] = 1; list.push(t);
    }
    if (!cur) { if (list.length) playList(list, 0, { shuffle: false }); return list.length; }
    if (keepCurrent === false) return 0;
    stopXfade(true);
    S.queue = list; S.idx = 0; S.current = cur;
    rebuildOrder(); setQueueState();
    emit('queue');
    return list.length;
  }
  function removeAt(index) {
    if (index < 0 || index >= S.queue.length) return;
    stopXfade(true);
    if (index === S.idx) {
      // remove the currently playing item; if it was the last → stop
      S.queue.splice(index, 1);
      if (!S.queue.length) { stop(); return; }
      const ni = Math.min(index, S.queue.length - 1);
      S.idx = -1; S.current = null;
      rebuildOrder();
      goTo(ni);
      return;
    }
    S.queue.splice(index, 1);
    if (index < S.idx) S.idx--;
    rebuildOrder(); setQueueState();
  }
  function moveItem(from, to) {
    if (from < 0 || from >= S.queue.length || to < 0 || to >= S.queue.length || from === to) return;
    const cur = S.current;
    const [item] = S.queue.splice(from, 1);
    S.queue.splice(to, 0, item);
    S.idx = S.queue.indexOf(cur);
    rebuildOrder(); setQueueState();
  }
  function clearQueue(keepCurrent) {
    if (keepCurrent && S.current) { S.queue = [S.current]; S.idx = 0; rebuildOrder(); setQueueState(); }
    else stop();
  }
  function shuffleRest() {
    if (!S.current) return;
    stopXfade(true);
    const rest = S.queue.filter((_, i) => i !== S.idx);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    S.queue = [S.current, ...rest]; S.idx = 0;
    if (!S.shuffle) { S.shuffle = true; L.pref('shuffle', true); emit('shuffle'); }
    rebuildOrder(); setQueueState();
    emit('shuffled');
  }
  function stop() {
    stopXfade(false);
    S._loadSeq++;
    S.queue = []; S.idx = -1; S.current = null; S.playing = false; S.loading = false; S.pos = 0; S.dur = 0;
    S._histEntry = null; S._histLogged = false;
    try { el().pause(); el().removeAttribute('src'); el().load(); } catch (e) {}
    resetPalette();
    try { localStorage.removeItem('moetify.session'); } catch (e) {}
    emit('track', { track: null });
    emit('queue'); emit('state'); updateSession();
  }

  function setRepeat(mode) {
    S.repeat = ['off', 'all', 'one'].includes(mode) ? mode : 'off';
    L.pref('repeat', S.repeat); emit('repeat');
  }
  function toggleShuffle() {
    S.shuffle = !S.shuffle; L.pref('shuffle', S.shuffle);
    rebuildOrder();
    emit('shuffle'); emit('queue');
  }
  function setVolume(v) {
    S.volume = Math.max(0, Math.min(1, Number(v) || 0));
    L.pref('volume', S.volume);
    AudioEngine.setVolume(S.volume);
    emit('volume');
  }
  function setCrossfade(sec) { S.crossfade = Math.max(0, Math.min(12, Number(sec) || 0)); L.pref('crossfade', S.crossfade); emit('crossfade'); }
  /* per-song volume 0..1 (persisted per track; 1 removes the override) */
  function trackVolume(vid) { return L.trackVol(vid); }
  function setTrackVolume(vid, v) {
    const saved = L.setTrackVol(vid, v);
    if (S.current && S.current.video_id === vid && AudioEngine.setTrackVol) AudioEngine.setTrackVol(saved);
    emit('trackvol', { id: vid, v: saved });
    return saved;
  }
  function setSleep(minutes) {
    if (!minutes) { S.sleepAt = 0; clearTimeout(S._sleepT); AudioEngine.setFade(1, 300); emit('sleep'); return; }
    S.sleepAt = Date.now() + minutes * 60000;
    emit('sleep');
  }
  function setSleepEnd(v) { S.sleepEnd = !!v; L.pref('sleepEnd', S.sleepEnd); emit('sleep'); }
  function sleepRemaining() { return S.sleepAt ? Math.max(0, Math.round((S.sleepAt - Date.now()) / 1000)) : 0; }

  /* ── audio element events ───────────────────────────────────── */
  function bind() {
    const a = el();
    a.addEventListener('playing', () => {
      S.playing = true; S.loading = false; S.buffering = false;
      S._failing = 0;
      logHistory();
      S._lastListenPos = a.currentTime || 0;
      emit('playing');
      emit('state');
      updateSession();
    });
    a.addEventListener('pause', () => {
      if (!S.loading && S.playing) { S.playing = false; flushHistory(true); emit('state'); updateSession(); }
    });
    a.addEventListener('waiting', () => {
      if (!S.loading) { S.buffering = true; emit('state'); startStallWatch(); }
    });
    a.addEventListener('canplay', () => {
      S.buffering = false; clearTimeout(S._stallTimer); emit('state');
    });
    a.addEventListener('stalled', () => { startStallWatch(); });
    a.addEventListener('loadedmetadata', () => {
      const d = Number(a.duration);
      if (isFinite(d) && d > 0) { S.dur = d; }
      emit('time');
      updatePositionState();
    });
    a.addEventListener('durationchange', () => {
      const d = Number(a.duration);
      if (isFinite(d) && d > 0 && d !== S.dur) { S.dur = d; emit('time'); }
    });
    a.addEventListener('timeupdate', () => {
      const ct = a.currentTime || 0;
      /* count only the seconds actually listened to (1x speed, no seeks) */
      if (S.playing && S._histLogged && S._histEntry) {
        const lp = S._lastListenPos;
        const dt = lp == null ? 0 : (ct - lp);
        const rate = Number(a.playbackRate) || 1;
        if (dt > 0 && dt <= 1.5 * Math.max(1, rate) + 0.2) {
          const add = dt / Math.max(0.25, rate);
          const prev = Number(S._histEntry.played) || 0;
          const cap = Number(S._histEntry.dur) || S.dur || 0;
          S._histEntry.played = cap > 0 ? Math.min(cap, prev + add) : prev + add;
        }
      }
      S._lastListenPos = ct;
      S.pos = ct;
      if (S.dur && S.pos > S.dur) S.dur = S.pos;
      emit('time');
      saveSession();
      flushHistory(false);
      crossfadeCheck();
    });
    a.addEventListener('ended', handleEnded);
    a.addEventListener('error', () => {
      if (!S.current || !a.src) return;
      /* v3.2.7: a 403/expired URL can fail WHILE the initial load is still in
         flight (S.loading === true). That used to be swallowed and the song sat
         silent. Heal with a fresh resolve once, even during loading. */
      if (S.loading) {
        if (!isLocal(S.current) && !S._usingOffline && S._healed < 2) { S._healed++; S._healing = true; healStream(); }
        return;
      }
      // a saved download that cannot be decoded falls back to the live stream
      if (S._usingOffline && !isLocal(S.current)) {
        const t = S.current, pos = Number(S.pos) || 0;
        S._usingOffline = false; S._healed = 0;
        _load(t, true, { startAt: pos, skipOffline: true });
        return;
      }
      // media error (403 expired URL, decode issue…) → heal with a fresh URL once
      if (!isLocal(S.current) && S._healed < 2) { S._healed++; S._failing = 0; healStream(); return; }
      handleLoadFailure(S.current, 'Playback error');
    });
  }

  function startStallWatch() {
    clearTimeout(S._stallTimer);
    S._stallTimer = setTimeout(() => {
      try {
        const a = el();
        /* v1.6.1: while the screen is locked WebView throttles JS timers, so
           a healthy audio element can look "buffering". Never heal/reload a
           track that is actually still playing in the background. */
        if (document.hidden && a && !a.paused && a.readyState >= 2) {
          S.buffering = false; emit('state'); return;
        }
      } catch (e) {}
      if (S.buffering && S.playing && S.current && !isLocal(S.current)) {
        S.buffering = false; S._healed++; healStream();
      }
    }, 9000);
  }

  /* ── true overlapping crossfade (dual-deck handoff) ───────────
     The outgoing track fades down on the main WebAudio element while a
     lightweight secondary <audio> deck fades the next track in, already
     at the incoming song's chosen trim. At zero the decks swap: the new
     song's WebAudio graph picks up at the exact offset the secondary
     deck reached. No dead air, no restart, works for downloads too. */
  let xf = null, xfSeq = 0, xfTimer = 0;
  function releaseXfade(x) {
    if (!x) return;
    try { const e = x.el; e.pause(); e.removeAttribute('src'); e.load(); } catch (e2) {}
    if (xf === x) {
      xf = null;
      if (xfTimer) { clearInterval(xfTimer); xfTimer = 0; }
    }
  }
  function stopXfade(resetFade) {
    const x = xf;
    xf = null; xfSeq++;
    if (xfTimer) { clearInterval(xfTimer); xfTimer = 0; }
    if (x) { try { const e = x.el; e.pause(); e.removeAttribute('src'); e.load(); } catch (e) {} }
    if (resetFade) {
      try { AudioEngine.setFade(1, 160); } catch (e) {}
      S._fadeOutAt = 0;
    }
  }
  // legacy saved records without file/name fall back to the stream
  async function resolveMediaUrl(track) {
    const savedFile = offlineFile(track);
    if (isLocal(track) && track.url) return API.url('/api/audio', { url: track.url });
    if (savedFile) return API.url('/api/audio', { local: savedFile });
    const r = await _resolve(track, false);
    return r.url;
  }
  async function beginXfade(nextIdx, remainSec) {
    const track = S.queue[nextIdx];
    if (!track) { S._fadeOutAt = 0; return; }
    const token = ++xfSeq;
    const d = Math.max(0.6, remainSec);
    let url = '';
    try { url = await resolveMediaUrl(track); } catch (e) { url = ''; }
    if (token !== xfSeq || !S.playing || S._loadSeq !== S._lastLoadSeq || !S.current) { return; }
    if (!url) { stopXfade(true); return; }
    const x = {
      idx: nextIdx, track, el: new Audio(), remain: d, started: false, handoff: false,
      token, volume: S.volume, discard: false,
    };
    try {
      x.el.preload = 'auto'; x.el.crossOrigin = 'anonymous'; x.el.setAttribute('playsinline', '');
      x.el.muted = false; x.el.volume = 0; x.el.src = url;
    } catch (e) { stopXfade(true); return; }
    xf = x; S._fadeOutAt = Date.now();
    const a = el();
    const a0 = a.currentTime || 0;
    const total = Math.max(0.6, effDur() - a0);
    const startAt = performance.now();
    const paint = () => {
      if (xf !== x) return;
      const el2 = x.el;
      const pos = el2.readyState >= 2 && el2.currentTime > 0 ? el2.currentTime : Math.max(0, (performance.now() - startAt) / 1000);
      const playedFrac = Math.max(0, Math.min(1, pos / d));
      const left = Math.max(0.03, 1 - playedFrac);
      try { AudioEngine.setFade(left, 70); } catch (e) {}
      if (x.started) {
        const tv = (typeof L.trackVol === 'function' ? L.trackVol(track.video_id) : 1);
        try { el2.volume = Math.max(0, Math.min(1, (S.volume != null ? S.volume : 1) * (tv || 1) * Math.min(1, playedFrac))); } catch (e) {}
      }
      if (el2.currentTime >= d - 0.12) handoffXfade();
    };
    x.el.addEventListener('playing', () => { if (xf === x) x.started = true; });
    x.el.addEventListener('ended', () => { if (xf === x) handoffXfade(); });
    x.el.addEventListener('error', () => { if (xf === x) stopXfade(true); });
    try { await x.el.play(); } catch (e) {
      if (xf === x) { UI.toast && null; stopXfade(true); }
      return;
    }
    if (xf !== x) return;
    if (xfTimer) clearInterval(xfTimer);
    xfTimer = setInterval(paint, 40);
    /* handleEnded safety: usually the timer hands off at the overlap end */
  }
  function handoffXfade(pauseAfter) {
    const x = xf;
    if (!x || x.handoff || !S.current) return;
    x.handoff = true;
    if (xfTimer) { clearInterval(xfTimer); xfTimer = 0; }
    const idx = x.idx, next = x.track;
    const startAt = Math.max(0, Number(x.el.currentTime) || 0);
    flushHistory(true);
    if (pauseAfter) try { x.el.pause(); } catch (e) {}
    try { el().pause(); } catch (e) {}
    S.idx = idx; S.current = next;
    if (S.shuffle) { const p = S.order.indexOf(idx); if (p >= 0) S.opos = p; }
    S._endHandled = false; S._histLogged = false; S._histEntry = null;
    S._fadeOutAt = 0; S._healed = 0; S._failing = 0;
    S.loading = true;
    if (pauseAfter) { S.playing = false; flushHistory(true); }
    saveSession(); emit('queue');
    try { AudioEngine.ensureGraph(); AudioEngine.setFade(pauseAfter ? 1 : 0.0001, 16); } catch (e) {}
    _load(next, !pauseAfter, { startAt, xfade: x }).catch(() => {});
  }

  function crossfadeCheck() {
    if (!S.crossfade || !S.playing || S.repeat === 'one' || !S.current || S._fadeOutAt || xf || S.loading) return;
    const d = effDur(), p = el().currentTime || 0;
    if (d > 20 && d - p <= S.crossfade && d - p > 0.45) {
      const nextIdx = step(1, { auto: true, allowRadio: false });
      if (nextIdx === 'radio' || nextIdx === -1 || nextIdx == null) return;
      beginXfade(nextIdx, d - p);
    }
  }

  /* ── housekeeping timer (sleep timer, midnight resets) ──────── */
  setInterval(() => {
    if (S.sleepAt) {
      const left = S.sleepAt - Date.now();
      if (left <= 0) {
        S.sleepAt = 0;
        if (S.playing) pause();
        AudioEngine.setFade(1, 400);
        emit('sleep'); emit('sleepDone');
        if (window.UI) UI.toast('Sleep timer ended — good night', 'moon');
      } else if (left <= 20000 && S.playing) {
        AudioEngine.setFade(Math.max(0.02, left / 20000), 250);
      }
    }
  }, 1000);

  /* ── v1.6.1: screen-lock / background resilience ───────────────
     Android can suspend WebAudio's context or leave the element paused
     when the screen blanks. Keep the graph awake and, if a track was
     meant to be playing, hand it back to the audio element. */
  function keepAlive() {
    try { if (AudioEngine && AudioEngine.resume) AudioEngine.resume(); } catch (e) {}
    try {
      if (!S.playing || !S.current || S.loading || S._fadeOutAt) return;
      const a = el();
      if (a && a.paused && a.src && !a.ended && a.readyState >= 2) {
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', keepAlive);
  window.addEventListener('focus', keepAlive);
  window.addEventListener('pageshow', keepAlive);
  setInterval(() => { if (document.hidden && S.playing) keepAlive(); }, 4000);

  /* ── public API ─────────────────────────────────────────────── */
  window.Player = {
    S, on, attachGraph, bind, restoreSession,
    play, pause, toggle, seek, seekBy, next, prev, advance, goTo,
    playList, playTrack, addToQueue, appendQueue, playNext, reshapeQueue, removeAt, moveItem, clearQueue, shuffleRest, stop, refillRadio,
    setRepeat, toggleShuffle, setVolume, setCrossfade, setSleep, setSleepEnd, sleepRemaining,
    trackVolume, setTrackVolume,
    healStream, isLocal, effDur, hasNext, rebuildOrder, resetPalette, applyPalette, refreshPalette,
    get queue() { return S.queue; },
    get current() { return S.current; },
    get playing() { return S.playing; },
    get loading() { return S.loading; },
    get buffering() { return S.buffering; },
    get pos() { return S.pos; },
    get dur() { return S.dur || effDur(); },
    get repeat() { return S.repeat; },
    get shuffle() { return S.shuffle; },
    get volume() { return S.volume; },
    get sleepAt() { return S.sleepAt; },
    get sleepEnd() { return S.sleepEnd; },
    get crossfade() { return S.crossfade; },
  };
})();
