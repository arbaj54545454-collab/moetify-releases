/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · views.js — tabs (Home, Discover, World, Search, Library)
   + pushed detail pages (album, artist, playlist, station, …)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { esc, ico, fmtTime, fmtTotal, fmtCount, fmtAgo, artUrl, pick } = U;

  const state = {
    tab: 'home',
    scopes: {},           // tab memory
    libTab: 'playlists',
    libArrange: false,
    searchScope: 'songs',
    searchLyric: false,
    home: null,           // cached home data
    discover: null,
    homeReady: false,
    discoverReady: false,
  };
  const scrollMem = {};

  /* ═══════════════════ shared markup helpers ═══════════════════ */
  function titleCase(q) {
    const stop = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'at', 'by', 'with']);
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return words.map((w, i) => (i === 0 || i === words.length - 1 || !stop.has(w)) ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(' ');
  }
  function offlineBar() {
    if (!isOfflineNow()) return '';
    return `<div class="offline-bar">${ico('wifi', 16)}<span>You're offline — check your connection. MOETIFY retries by itself.</span></div>`;
  }
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return 'Hey';
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    if (h < 22) return 'Good evening';
    return 'Welcome back';
  }
  function listenerName() {
    try {
      const a = window.MoetifyAuth;
      if (a && typeof a.displayName === 'function') { const n = String(a.displayName() || '').trim(); if (n && n !== 'there') return n; }
      const u = a && a.user && a.user();
      if (u && u.name) return u.name;
    } catch (e) {}
    try { if (window.V160 && V160.displayName) return V160.displayName(); } catch (e) {}
    return 'there';
  }
  function dateLine() {
    try { return new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }); } catch (e) { return ''; }
  }
  function skeletonCards(n, cls) {
    let s = '';
    for (let i = 0; i < (n || 4); i++) s += `<div class="card ${cls || ''}" style="pointer-events:none"><div class="skel art"></div><div class="skel" style="height:12px;margin-top:10px;width:78%;border-radius:6px"></div><div class="skel" style="height:10px;margin-top:7px;width:48%;border-radius:6px"></div></div>`;
    return `<div class="rail">${s}</div>`;
  }
  function skeletonRows(n) {
    let s = '';
    for (let i = 0; i < (n || 6); i++) s += `<div class="search-loading" style="padding:0;margin-bottom:2px"><div class="srow"><div class="skel a"></div><div style="flex:1"><div class="skel b"></div><div class="skel c" style="margin-top:8px"></div></div></div></div>`;
    return `<div style="padding:8px 8px 0">${s}</div>`;
  }
  function secHead(kick, title, moreText, moreAttr) {
    return `<div class="sec-head"><div>${kick ? `<span class="kick">${esc(kick)}</span>` : ''}<h2>${esc(title)}</h2></div>${moreText ? `<button class="more" ${moreAttr || ''}>${esc(moreText)}${ico('chev', 13)}</button>` : ''}</div>`;
  }
  function artBox(track, cls) {
    return `<div class="art"><img src="${esc(artUrl(track.thumbnail, 400))}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">${cls || ''}</div>`;
  }
  function trackCard(t, ctx, i, playingId) {
    return `<div class="card" role="button" tabindex="0" data-ctx="${esc(ctx)}" data-i="${i}" data-vid="${esc(t.video_id)}">
      ${artBox(t, `<span class="card-play">${ico('play', 17)}</span>`)}
      <div class="t clamp2">${esc(t.title)}</div><div class="s ellip">${esc(t.artist)}</div>
    </div>`;
  }
  function albumCard(a, act, extra) {
    return `<div class="card ${extra || ''}" role="button" tabindex="0" data-act="${act}" data-id="${esc(a.browse_id || a.playlist_id || '')}" data-title="${esc(a.title || '')}" data-artist="${esc(a.artist || a.subtitle || '')}" data-thumb="${esc(a.thumbnail || '')}">
      ${artBox(a)}
      <div class="t clamp2">${esc(a.title)}</div><div class="s ellip">${esc(a.artist || a.subtitle || '')}</div>
    </div>`;
  }
  function releaseAlbumCard(a) {
    /* v3.1.3: same card anatomy as every other card — title + one muted
       subtitle line. No separate year row / dot under the album name. */
    return `<div class="card gcard" role="button" tabindex="0" data-act="open-album" data-id="${esc(a.browse_id || a.playlist_id || '')}" data-title="${esc(a.title || '')}" data-artist="${esc(a.artist || a.subtitle || '')}" data-thumb="${esc(a.thumbnail || '')}">
      ${artBox(a)}
      <div class="t clamp2">${esc(a.title)}</div><div class="s ellip">${esc(a.artist || a.subtitle || 'Album')}</div>
    </div>`;
  }
  /* v3.1.3: Home rail release card — fixed 148px square like a track card so
     New Releases lines up with every other rail on Home. */
  function railReleaseCard(a) {
    return `<div class="card rel-card" role="button" tabindex="0" data-act="open-album" data-id="${esc(a.browse_id || a.playlist_id || '')}" data-title="${esc(a.title || '')}" data-artist="${esc(a.artist || a.subtitle || '')}" data-thumb="${esc(a.thumbnail || '')}">
      ${artBox(a, `<span class="card-play">${ico('play', 17)}</span>`)}
      <div class="t clamp2">${esc(a.title)}</div><div class="s ellip">${esc(a.artist || a.subtitle || 'Album')}</div>
    </div>`;
  }
  function playlistCard(c, extra) {
    return `<div class="card ${extra || ''}" role="button" tabindex="0" data-act="open-playlist" data-id="${esc(c.playlist_id || '')}" data-title="${esc(c.title || '')}" data-subtitle="${esc(c.subtitle || '')}" data-thumb="${esc(c.thumbnail || '')}">
      ${artBox(c, `<span class="card-play">${ico('play', 17)}</span>`)}
      <div class="t clamp2">${esc(c.title || 'Playlist')}</div><div class="s ellip">${esc(c.subtitle || 'Playlist')}</div>
    </div>`;
  }
  function artistCard(a, i) {
    /* v3.1.3: always paints a face — real picture when the catalogue has one,
       otherwise a centered monogram disc that still reads as the artist. */
    const thumb = artUrl(a.thumbnail || a.thumb || '', 300);
    const nm = String(a.name || 'Artist');
    const mono = nm.trim().slice(0, 1).toUpperCase() || 'A';
    return `<div class="card acard" role="button" tabindex="0" data-act="open-artist" data-id="${esc(a.channel_id || '')}" data-name="${esc(nm)}" data-thumb="${esc(a.thumbnail || '')}">
      <div class="art ac-art"><span class="ac-fb" aria-hidden="true">${esc(mono)}</span>${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}<span class="card-play">${ico('play', 15)}</span></div>
      <div class="t ellip">${esc(nm)}</div><div class="s ellip ac-sub">${esc(a.subscribers ? fmtCount(a.subscribers) + ' listeners' : (a.subtitle || 'Artist'))}</div>
    </div>`;
  }
  /* v2.0: when the app knows there is no internet, every failed feed offers
     "Go to Library" (downloads + liked songs keep working offline) instead of
     a dead "No music found" card. */
  const OFFLINE_TITLES = /^(Could not load music|No music found|Catalogue unreachable|Nothing to discover yet|World Explorer offline|Search failed|Could not load album|Could not load artist|Could not load playlist|Could not load mood|Trending unavailable|Lyric search failed|No trending songs right now)$/;
  function isOfflineNow() {
    try {
      /* v2.7.2: navigator.onLine alone is unreliable on phones (it lies during
         cell hand-offs) — offline only after the API probe has also failed. */
      if (typeof navigator !== 'undefined' && navigator.onLine === false && window.API && API.online === false) return true;
      /* v2.5.2: only trust the offline flag when the reachability probe wrote
         it recently — a slow catalogue lookup never turns into "You're offline". */
      if (window.API && API.online === false) {
        const age = Date.now() - (Number(API.lastPing) || 0);
        return age >= 0 && age < 120000;
      }
    } catch (e) {}
    return false;
  }
  function offlineCard() {
    return `<div class="empty v2-offline-card" data-v2-offline>
      <div class="v2-oc-ico">${ico('wifi', 28)}</div>
      <h4>You're offline</h4>
      <p>No internet detected right now. Your downloads, liked songs and history still play — Library works without a connection.</p>
      <div class="v2-oc-btns"><button class="v2-oc-go" type="button" data-v200-goto-library>${ico('music', 17)}<span>Go to Library</span></button></div>
    </div>`;
  }
  function emptyState(icon, title, text, btnLabel, btnAttr) {
    if (OFFLINE_TITLES.test(String(title || '')) && isOfflineNow()) return offlineCard();
    return `<div class="empty"><div class="orb-ico">${ico(icon, 30)}</div><h4>${esc(title)}</h4><p>${esc(text)}</p>${btnLabel ? `<button class="btn btn-primary btn-sm shine" ${btnAttr || ''}>${esc(btnLabel)}</button>` : ''}</div>`;
  }
  function resolveCardCtx(root) {
    // fills playing state classes in any freshly rendered subtree
    root.querySelectorAll('[data-vid]').forEach((el) => markPlaying(el));
  }
  function markPlaying(el) {
    const cur = Player.current && Player.current.video_id;
    const on = !!(cur && el.dataset.vid === cur);
    el.classList.toggle('on', on);
    el.classList.toggle('playing', on && Player.playing);
  }

  /* ═══════════════════════════════════════════════════════════════
     HOME
     ═══════════════════════════════════════════════════════════════ */
  function homeSkeleton() {
    return `
      <div class="sec"><div class="skel" style="height:176px;border-radius:30px"></div></div>
      <div class="sec">${secHead('', 'Quick picks')}${skeletonCards(4)}</div>
      <div class="sec">${secHead('', 'More for you')}${skeletonCards(4)}</div>`;
  }

  /* v3.1.3: shared static MOETIFY brand banner — same geometry and calm
     silver wordmark on Home, World, Discover, Search and Library. */
  function topbarHtml() {
    return `<div class="topbar">
        <div class="brand brand-social">
          <button class="brand-av-btn tap" type="button" data-act="home-profile" aria-label="Your profile">
            <span class="b-logo" data-social-brand-av>${window.Social && Social.topbarAv ? Social.topbarAv() : U.logo(32)}</span>
            <span class="b-ig-dot" data-social-brand-dot hidden></span>
          </button>
          <button class="brand-word-btn tap" type="button" data-act="home-top" aria-label="MOETIFY home">
            <span class="b-moet" data-social-word data-text="MOETIFY" aria-label="MOETIFY">MOETIFY</span>
          </button>
        </div>
        <div class="top-actions">
          <button class="icon-btn tap ai-btn" data-act="open-ai" aria-label="MOETIFY AI" title="MOETIFY AI">${ico('ai', 20)}</button>
          <button class="icon-btn tap" data-act="open-settings" aria-label="Settings">${ico('settings', 19)}</button>
        </div>
      </div>`;
  }

  function renderHomeShell(c) {
    c.innerHTML = `<div class="page home-page">
      ${topbarHtml()}
      <div id="adm-feat-slot"></div>
      <div id="offline-slot">${offlineBar()}</div>
      <div class="hello">
        <div class="eyebrow">${esc(dateLine())}</div>
        <h1>${esc(greeting())}${(() => { const n = listenerName(); return n && n !== 'there' ? `, <span class="accent-text" data-username>${esc(n)}</span>` : ''; })()}</h1>
        <div class="sub" id="hello-sub">${(() => { const h = new Date().getHours(); return h < 5 ? 'Your night, tuned to a glow.' : h < 12 ? 'Your morning, tuned to a glow.' : h < 17 ? 'Your afternoon, tuned to a glow.' : h < 22 ? 'Your evening, tuned to a glow.' : 'Your night, tuned to a glow.'; })()}</div>
        <button class="search-pill glass shine tap" data-act="focus-search">
          ${ico('search', 19)}<span class="sp-txt">Search songs, artists, albums…</span>
          <span class="spark">${ico('sparkle', 18)}</span>
        </button>
      </div>
      <div id="home-resume"></div>
      <div id="home-body">${homeSkeleton()}</div>
    </div>`;
    renderResume();
  }
  /* ── Home resume hero: official music video / artwork ─────────
     One persistent muted <video> preview follows the audio engine on Home.
     It is parked (paused, element kept) while a sheet, detail page or Now
     Playing covers it, so returning never reloads or restarts the stream. */
  let heroVid = null, heroMedia = null, heroBox = null;
  let heroHooked = false, heroPlayPending = false, heroTrack = '', heroSeekUntil = 0;
  let heroSheetOpen = false, heroDetailOpen = false;
  let heroLyricLines = null, heroLyricVid = '', heroLyricTok = 0;
  const heroLyricCache = {};
  const heroLyricActive = { i: -1 };

  function heroLyricLine(pos) {
    const ls = heroLyricLines || [];
    let lo = 0, hi = ls.length - 1, ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((ls[mid].time_ms || 0) / 1000 <= pos + 0.15) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }
  /* v1.6.1: hero lyrics rendered once as three persistent slots and diffed
     line-by-line — the current line slides over, no innerHTML churn, no pop. */
  function heroLyrText(lines, n) {
    const l = lines[n];
    if (!l || !l.text) return '';
    const raw = String(l.text);
    try { return (window.V161 && V161.maybeHinglish) ? V161.maybeHinglish(raw) : raw; } catch (e) { return raw; }
  }
  function bindHeroLyrTap() {
    const hl = document.getElementById('hero-lyr');
    if (!hl || hl._v161Tap) return;
    hl._v161Tap = true;
    hl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      try {
        if (!window.PlayerUI) return;
        if (!PlayerUI.npOpen) PlayerUI.openNp('hero');
        setTimeout(() => {
          const np = document.querySelector('.np');
          if (np && !np.classList.contains('lyrics-mode') && PlayerUI.toggleLyrics) PlayerUI.toggleLyrics();
        }, 60);
        if (window.UI && UI.haptic) UI.haptic(6);
      } catch (e) {}
    }, true);
  }
  function syncHeroLyrics(force) {
    const el = document.getElementById('hero-lyr');
    if (!el || el.hidden) return;
    bindHeroLyrTap();
    const ls = heroLyricLines || [];
    if (!ls.length) return;
    const pos = Math.max(0, Number(Player.pos) || 0);
    const idx = heroLyricLine(pos);
    const lineChanged = idx !== heroLyricActive.i || force;
    heroLyricActive.i = idx;
    let lines = el.querySelector('.hlr-lines');
    if (!lines || !lines.querySelector('.hlr-s-cur')) {
      /* v3.1.3: conveyor slots — each row rises from the row below while the
         previous current rises into the previous slot and fades out. */
      el.innerHTML = `<span class="hlr-spark">${ico('sparkle', 11)}</span><span class="hlr-lines hlr-roll">
        <span class="hlr-slot hlr-s-prev"><span class="hlr-line hlr-prev"></span></span>
        <span class="hlr-slot hlr-s-cur"><span class="hlr-line hlr-cur"><span class="hlr-tx"></span></span></span>
        <span class="hlr-slot hlr-s-next"><span class="hlr-line hlr-next"></span></span>
        <span class="hlr-ghost" aria-hidden="true"></span>
      </span>`;
      lines = el.querySelector('.hlr-lines');
    }
    const prevEl = lines.querySelector('.hlr-prev');
    const curWrap = lines.querySelector('.hlr-cur');
    const curEl = lines.querySelector('.hlr-tx');
    const nextEl = lines.querySelector('.hlr-next');
    const ghostEl = lines.querySelector('.hlr-ghost');
    if (!prevEl || !curWrap || !curEl || !nextEl) return;
    /* v3.0.1: karaoke sweep - the current line fills word-by-word in time with
       the singer. Progress is updated on every playback tick, even when the
       line itself did not change. */
    let pct = 0;
    try {
      const t0 = (Number(ls[idx] && ls[idx].time_ms) || 0) / 1000;
      const t1 = idx + 1 < ls.length && ls[idx + 1] ? (Number(ls[idx + 1].time_ms) || 0) / 1000 : 0;
      const span = t1 > t0 ? Math.min(14, t1 - t0) : 6;
      pct = Math.max(0, Math.min(1, (pos - t0) / span));
    } catch (e) { pct = 0; }
    curWrap.style.setProperty('--hlr-p', (pct * 100).toFixed(1) + '%');
    el.classList.toggle('hlr-playing', !!(window.Player && (Player.playing || (Player.S && Player.S.playing))));
    if (!lineChanged) return;
    const prev = idx > 0 ? heroLyrText(ls, idx - 1) : '';
    const cur = heroLyrText(ls, idx);
    const next = idx + 1 < ls.length ? heroLyrText(ls, idx + 1) : (idx === 0 && cur ? '' : heroLyrText(ls, 0));
    const pTxt = prev || '';
    if (prevEl.textContent !== pTxt) prevEl.textContent = pTxt;
    prevEl.style.visibility = prev ? '' : 'hidden';
    nextEl.style.visibility = next ? '' : 'hidden';
    if (nextEl.textContent !== (next || '')) nextEl.textContent = next || '';
    if (curEl.textContent !== cur) {
      if (ghostEl && curWrap.textContent.trim()) {
        ghostEl.textContent = curWrap.textContent;
        ghostEl.classList.remove('hlr-ghost-run'); void ghostEl.offsetWidth; ghostEl.classList.add('hlr-ghost-run');
      }
      curEl.textContent = cur;
      curWrap.classList.remove('hlr-slide');
      lines.classList.remove('hlr-roll-run');
      void lines.offsetWidth;
      curWrap.classList.add('hlr-slide');
      lines.classList.add('hlr-roll-run');
      el.classList.remove('hlr-swap-in'); void el.offsetWidth; el.classList.add('hlr-swap-in');
    }
  }
  function clearHeroLyrics() {
    heroLyricTok++;
    heroLyricLines = null; heroLyricVid = ''; heroLyricActive.i = -1;
    const el = document.getElementById('hero-lyr');
    if (el) { el.hidden = true; el.innerHTML = ''; }
  }
  function loadHeroLyrics(cur) {
    if (!cur || !cur.video_id) return;
    const vid = String(cur.video_id);
    const tok = ++heroLyricTok;
    heroLyricLines = null; heroLyricVid = vid; heroLyricActive.i = -1;
    const el = document.getElementById('hero-lyr');
    if (!el) return;
    el.hidden = true; el.innerHTML = '';
    const apply = (d) => {
      if (tok !== heroLyricTok || !Player.current || String(Player.current.video_id) !== vid) return;
      let lines = ((d && d.lines) || []).filter((l) => l && typeof l.time_ms === 'number' && Number.isFinite(l.time_ms) && l.text)
        .slice().sort((a, b) => a.time_ms - b.time_ms);
      /* v2.8.2: plain-only lyrics (no timestamps) still show under the Home
         hero — spread evenly across the track length so the 3-line strip
         advances with playback instead of staying blank. */
      if (!lines.length && d && d.plain) {
        const raw = String(d.plain).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        const durMs = Math.max(30000, Math.round((Number(cur.duration_sec) || Number(Player.dur) || 180) * 1000));
        const step = raw.length > 1 ? (durMs - 1200) / raw.length : durMs;
        lines = raw.map((text, i) => ({ time_ms: Math.round(600 + i * step), text }));
      }
      if (!lines.length) return;
      try {
        if (window.V161 && V161.maybeHinglish) lines = lines.map((l) => Object.assign({}, l, { text: V161.maybeHinglish(l.text) }));
      } catch (e) {}
      heroLyricCache[vid] = lines;
      heroLyricLines = lines;
      const now = document.getElementById('hero-lyr');
      if (!now) return;
      now.hidden = false;
      syncHeroLyrics(true);
    };
    if (heroLyricCache[vid]) { apply({ lines: heroLyricCache[vid] }); return; }
    API.get('/api/lyrics', {
      video_id: cur.video_id, artist: cur.artist || '', title: cur.title || '',
      duration: Math.round(cur.duration_sec || 0),
    }, { timeout: 12000 }).then(apply).catch(() => {});
  }

  function heroDispose() {
    const v = heroVid, m = heroMedia;
    heroVid = null; heroMedia = null; heroBox = null;
    heroPlayPending = false; heroTrack = '';
    clearHeroLyrics();
    if (!v) return;
    try { v.pause(); } catch (e) {}
    try { v.removeAttribute('src'); v.load(); } catch (e) {}
    try { if (m) m.classList.remove('playing'); } catch (e) {}
  }
  function heroBlocked() {
    if (state.tab !== 'home') return true;
    if (document.hidden) return true;
    if (heroSheetOpen || heroDetailOpen) return true;
    try { if (L.pref('batterySaver') || L.pref('dataSaver') || L.pref('extreme')) return true; } catch (e) {}
    try { if (window.PlayerUI && PlayerUI.npOpen) return true; } catch (e) {}
    /* v2.7.2: Social covering Home pauses the banner decoder so the return is
       a clean resume instead of two decoders fighting on the same frame. */
    try { if (window.Social && Social.S && Social.S.open) return true; } catch (e) {}
    return false;
  }
  function syncHero(force) {
    const v = heroVid;
    if (!v || !v.isConnected) return;
    if (heroBlocked()) {
      heroPlayPending = false;
      if (!v.paused) { try { v.pause(); } catch (e) {} }
      return;
    }
    try {
      const a = window.AudioEngine && AudioEngine.el;
      const rate = (a && Number(a.playbackRate)) || 1;
      if (v.playbackRate !== rate) v.playbackRate = rate;
    } catch (e) {}
    const pos = Math.max(0, Number(Player.pos) || 0);
    const ready = v.readyState >= 2;
    if (ready && !v.seeking && Date.now() > heroSeekUntil) {
      const cur = Number(v.currentTime) || 0;
      const drift = Math.abs(cur - pos);
      if (drift > (force ? 0.45 : 0.95)) {
        const vd = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        try { v.currentTime = vd ? Math.max(0, Math.min(pos, vd - 0.15)) : pos; } catch (e) {}
      }
    }
    const wantPlay = !!(Player.playing && !Player.loading && !Player.buffering);
    if (wantPlay) {
      if (v.paused && !heroPlayPending && v.readyState >= 1) {
        heroPlayPending = true;
        try {
          const p = v.play();
          if (p && p.then) p.then(() => { heroPlayPending = false; }, () => { heroPlayPending = false; });
          else heroPlayPending = false;
        } catch (e) { heroPlayPending = false; }
      }
    } else {
      heroPlayPending = false;
      if (!v.paused) { try { v.pause(); } catch (e) {} }
    }
  }
  function setupHeroSync() {
    if (heroHooked) return;
    heroHooked = true;
    /* tapping the lyric strip opens Now Playing straight into lyrics mode */
    Player.on('time', () => { syncHero(false); syncHeroLyrics(false); });
    Player.on('state', () => syncHero(false));
    Player.on('playing', () => syncHero(false));
    Player.on('seek', (ev) => {
      heroSeekUntil = Date.now() + 1300;
      const to = Math.max(0, Number(ev && ev.pos != null ? ev.pos : Player.pos) || 0);
      const v = heroVid;
      if (v && v.readyState >= 1) {
        const vd = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        try { v.currentTime = vd ? Math.max(0, Math.min(to, vd - 0.12)) : to; } catch (e) {}
      }
    });
    L.on('pref', (d) => {
      if (!d || d.key === '*' || d.key === 'dataSaver' || d.key === 'batterySaver') {
        if (state.tab === 'home') renderResume();
      }
    });
    document.addEventListener('visibilitychange', () => syncHero(false));
    try {
      new MutationObserver(() => {
        const s = document.body.classList.contains('sheet-open');
        if (s !== heroSheetOpen) { heroSheetOpen = s; syncHero(false); }
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      const dv = document.getElementById('detail-view');
      if (dv) new MutationObserver(() => {
        const o = dv.classList.contains('open');
        if (o !== heroDetailOpen) { heroDetailOpen = o; syncHero(false); }
      }).observe(dv, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
  }

  /* ── v1.6 Home compact "Up Next / Queue" card under hero lyrics ── */
  function homeUpNext() {
    const S = (Player && Player.S) || {};
    const q = Player.queue || S.queue || [];
    if (!q.length) return [];
    const st = Object.assign({}, S, { queue: q });
    if (window.PlayerUI && PlayerUI.upcomingFromState) return PlayerUI.upcomingFromState(st, 40);
    const idx = Number(st.idx);
    let idxs;
    if (st.shuffle && st.order && st.order.length === q.length) {
      let p = Number(st.opos);
      if (p < 0 || st.order[p] !== idx) p = st.order.indexOf(idx);
      if (p < 0) return [];
      idxs = st.order.slice(p + 1);
      if (st.repeat === 'all') idxs = idxs.concat(st.order.slice(0, p));
    } else {
      const at = (idx >= 0 && idx < q.length) ? idx : 0;
      idxs = q.slice(at + 1).map((_, k) => at + 1 + k);
      if (st.repeat === 'all') for (let k = 0; k < at; k++) idxs.push(k);
    }
    const cur = st.current && st.current.video_id, out = [], seen = {};
    for (const i of idxs) {
      const t = q[i];
      if (!t || !t.video_id || t.video_id === cur || seen[t.video_id]) continue;
      seen[t.video_id] = 1; out.push({ t, i });
      if (out.length >= 40) break;
    }
    return out;
  }
  function syncHomeQueue() {
    const el = document.getElementById('hero-q');
    if (!el) return;
    const cur = Player.current;
    const items = cur ? homeUpNext() : [];
    if (!cur || !items.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const rows = items.slice(0, 2).map(({ t, i }) => {
      const art = artUrl(t.thumbnail, 120);
      const durSec = U.durSecOf ? U.durSecOf(t) : (Number(t.duration_sec) || 0);
      const dur = durSec ? U.fmtTime(durSec) : (t.duration && t.duration !== '0:00' ? t.duration : '');
      return `<button class="hq-row" data-v16="queue-play" data-i="${i}" aria-label="Play ${esc(t.title || 'song')}">
        <span class="hq-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" onerror="this.style.opacity='0'">` : ico('music', 15)}</span>
        <span class="hq-tx"><b class="ellip">${esc(t.title || 'Unknown')}</b><small class="ellip">${esc(t.artist || '')}</small></span>
        ${dur ? `<span class="hq-dur">${esc(dur)}</span>` : ''}
      </button>`;
    }).join('');
    el.innerHTML = `<div class="hq-head">
        <span class="hq-ic">${ico('queue', 13)}</span>
        <b>Queue</b><span class="hq-next">Up Next</span>
        <span class="hq-count">${items.length} song${items.length === 1 ? '' : 's'}</span>
        <button class="hq-open" data-v16="queue-open" aria-label="Open full queue">Expand ${ico('chev', 13)}</button>
      </div>
      <div class="hq-rows">${rows}</div>`;
  }

  function renderResume() {
    const slot = document.getElementById('home-resume');
    if (!slot) return;
    const cur = Player.current;
    if (!cur) { heroDispose(); slot.innerHTML = ''; return; }
    heroDispose();
    /* v1.6.1: if the song has a chosen music video, Home shows that video's
       artwork/thumbnail straight away instead of the song cover. */
    let alt = null;
    try { alt = (window.L && L.altVideo) ? L.altVideo(cur.video_id) : null; } catch (e) {}
    const heroSrc = alt && (alt.thumb || alt.thumbnail) ? (alt.thumb || alt.thumbnail) : cur.thumbnail;
    const art = U.artUrl(heroSrc, 720);
    const canVid = !!(window.Features && Features.isStreamable && Features.isStreamable(cur) && Features.videoForSong && !L.pref('dataSaver'));
    slot.innerHTML = `<div class="hero hero-resume" data-act="open-np" data-video="0" data-vid="${esc(cur.video_id || '')}" role="button" tabindex="0">
      <div class="hero-media" aria-hidden="true">
        ${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">` : `<span class="hero-media-logo">${U.logo(112)}</span>`}
        ${canVid ? `<video class="hero-video" muted playsinline webkit-playsinline x5-playsinline preload="auto" disablepictureinpicture disableremoteplayback tabindex="-1" aria-hidden="true"></video>` : ''}
      </div>
      <div class="hero-body">
        <span class="hero-eyebrow">${ico(Player.playing ? 'wave' : 'clock', 10)} ${Player.playing ? 'NOW PLAYING' : 'CONTINUE LISTENING'}</span>
        <h3 class="ellip">${esc(cur.title || 'Unknown')}</h3>
        <div class="hero-sub ellip">${esc(cur.artist || 'Unknown artist')}</div>
      </div>
      <span class="hero-open" aria-hidden="true">${ico(canVid ? 'video' : 'chev', 15)}</span>
    </div>
    <div class="hero-lyr" id="hero-lyr" hidden></div>
    <div class="hero-q" id="hero-q" hidden></div>`;
    loadHeroLyrics(cur);
    syncHomeQueue();
    const src = slot.querySelector('.hero-video');
    heroVid = src || null;
    heroMedia = src ? src.parentNode : null;
    heroBox = slot.querySelector('.hero-resume');
    heroTrack = cur.video_id || '';
    setupHeroSync();
    syncHero(true);
    if (!canVid || !src) return;

    const hero = heroBox;
    const my = cur.video_id;
    let mp4Tried = false, autoTried = false, disposed = false;
    const current = () => !disposed && heroVid === src;
    src.muted = true; src.defaultMuted = true;

    const useInfo = (info) => {
      if (!info || !info.url || !current() || !src.isConnected) return false;
      if (!Player.current || Player.current.video_id !== my) return false;
      if (String(src.dataset.src || '') === String(info.url)) return false;
      src.dataset.src = String(info.url);
      src.classList.remove('playing');
      if (heroMedia) heroMedia.classList.remove('playing');
      if (hero) hero.dataset.video = '1';
      src.src = info.url;
      try { src.load(); } catch (e) {}
      return true;
    };
    const askVideo = () => {
      if (!current()) return;
      let pr;
      if (Features.retryVideoMp4) pr = Features.retryVideoMp4(cur);
      else pr = Features.videoForSong(cur, true);
      Promise.resolve(pr).then((ni) => { if (useInfo(ni)) syncHero(true); }).catch(() => {});
    };
    const armMp4Fallback = () => {
      setTimeout(() => {
        if (autoTried || !current() || !src.isConnected) return;
        if (!Player.current || Player.current.video_id !== my) return;
        if (src.classList.contains('playing') || !Player.playing) return;
        autoTried = true;
        if (!mp4Tried) { mp4Tried = true; askVideo(); }
      }, 9000);
    };
    src.addEventListener('loadedmetadata', () => {
      if (!current()) return;
      try {
        const pos = Number(Player.pos) || 0;
        const vd = isFinite(src.duration) && src.duration > 0 ? src.duration : 0;
        if (pos > 0.35) src.currentTime = vd ? Math.max(0, Math.min(pos, vd - 0.15)) : pos;
      } catch (e) {}
      syncHero(true);
    });
    src.addEventListener('loadeddata', () => { if (current()) syncHero(true); });
    src.addEventListener('canplay', () => { if (current()) syncHero(true); });
    src.addEventListener('ended', () => {
      /* v2.4: video finished — drop back to the song artwork, audio carries on */
      if (!current()) return;
      try { src.pause(); } catch (e) {}
      src.classList.remove('playing');
      if (heroMedia) heroMedia.classList.remove('playing');
      if (hero) hero.dataset.video = '0';
      try { src.removeAttribute('src'); src.load(); } catch (e) {}
    });
    src.addEventListener('playing', () => {
      if (!current()) return;
      src.classList.add('playing');
      if (heroMedia) heroMedia.classList.add('playing');
      if (hero) hero.dataset.video = '1';
    });
    src.addEventListener('error', () => {
      if (!current()) return;
      try {
        src.classList.remove('playing');
        if (heroMedia) heroMedia.classList.remove('playing');
        if (hero) hero.dataset.video = '0';
      } catch (e) {}
      src.dataset.src = '';
      if (!mp4Tried) { mp4Tried = true; askVideo(); }
    });
    Features.videoForSong(cur).then((info) => {
      if (!current()) return;
      if (!info || !info.url) {
        /* a transient resolver miss never gets another chance on a resting
           Home tab: retry once while the song is still playing */
        if (!info) setTimeout(() => {
          if (autoTried || !current() || !src.isConnected) return;
          if (!Player.playing || !Player.current || Player.current.video_id !== my) return;
          autoTried = true;
          askVideo();
        }, 1600);
        return;
      }
      if (useInfo(info)) syncHero(true);
      if (info && info.hls) armMp4Fallback();
    }).catch(() => {});
  }

  /* v2.8.2: Home "Your playlists" rail — the playlists made or saved in
     Library, sitting right under the queue card and above Trending in India.
     "See all" opens Library → Playlists. */
  function homePlaylistsHtml() {
    let pls = [];
    try { pls = L.playlistsAll() || []; } catch (e) { pls = []; }
    /* v3.1.3: the Spotify "Add playlists" promo card is gone from Home — the
       rail only ever shows the listener's real playlists. Empty library means
       no rail at all (the importer still lives in Library). */
    if (!pls.length) return '';
    const items = pls.slice(0, 6).map((p) => `<div class="home-pl-item">
        <button class="pl-card" type="button" data-act="open-local-playlist" data-id="${esc(p.id)}" aria-label="Open playlist ${esc(p.name)}">
          ${mosaicCover(p)}
          <div class="pl-body"><div class="pl-name ellip">${esc(p.name)}</div><div class="pl-meta ellip">${U.plural(p.tracks.length, 'track')}</div></div>
        </button>
      </div>`).join('');
    return `<div class="sec" id="home-pl-sec">${secHead('YOUR LIBRARY', 'Your playlists', 'See all', 'data-act="goto-lib-playlists"')}
      <div class="home-pl-grid">${items}</div></div>`;
  }
  function syncHomePlaylists() {
    if (state.tab !== 'home') return;
    const cur = document.getElementById('home-pl-sec');
    if (!cur) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = homePlaylistsHtml();
    const next = tmp.firstElementChild;
    if (next && cur.outerHTML !== next.outerHTML) cur.replaceWith(next);
  }

  /* v3.0.0: shelf labels come from the shelf's real language/culture
     metadata, never from its position in the list. The old positional map
     printed BOLLYWOOD over the Hollywood shelf. */
  function homeKicker(s, si) {
    if (!s) return 'FOR YOU';
    if (s.kicker) return String(s.kicker).toUpperCase();
    if (s.personal) return 'MADE FOR YOU';
    const c = String(s.culture || '').toLowerCase();
    if (c === 'bollywood') return 'BOLLYWOOD';
    if (c === 'hollywood') return 'HOLLYWOOD';
    const t = String(s.title || s.query || '').toLowerCase();
    if (/bollywood|hindi/.test(t)) return 'BOLLYWOOD';
    if (/hollywood|english|western/.test(t)) return 'HOLLYWOOD';
    if (si === 0) return 'TOP PICK';
    return 'SHELF ' + si;
  }
  /* v3.0.0: unofficial compilations / challenge playlists never reach Home. */
  const HOME_JUNK_RE = /\b(tiktok|tik\s*tok|dance\s*challenge|challenge\s*20\d\d|shorts|reels?|compilation|jukebox|non[-\s]?stop|mix\s*20\d\d|mashup|slowed|reverb|sped\s*up|nightcore|8d|karaoke|instrumental|ringtone|teaser|snippet|preview|full\s*album|all\s*songs|best\s*of\s*20\d\d|top\s*100\s*songs\s*20\d\d|top\s*hits\s*20\d\d|top\s*\d+\s*(songs|hits)|new\s*popular\s*songs|trending\s*music\s*20\d\d|playlist\s*20\d\d|hours?\s*(of|long)|loop)\b/i;
  function isJunkTitle(title) { return HOME_JUNK_RE.test(String(title || '')); }
  function cleanShelfTracks(list) { return (list || []).filter((t) => t && t.video_id && !isJunkTitle(t.title)); }
  /* v3.1.3: the Hollywood shelf is strictly English/Western chart music —
     never Bollywood / Punjabi / Tamil / K-pop / Latin tracks. Same rules as
     device.js isWesternTrack() and engine _is_west(). */
  const NON_LATIN_RE = /[\u0400-\u04FF\u0530-\u058F\u0590-\u06FF\u0900-\u0DFF\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;
  const WEST_BLOCK_RE = /(?:^|[^a-z])(?:bollywood|hindi|punjabi|tamil|telugu|malayalam|kannada|marathi|bhojpuri|gujarati|bengali|odia|assamese|indian|india|desi|bhangra|filmi|filmy|ghazal|qawwali|coke studio|pakistani|pakistan|urdu|nepali|nepal|bangladeshi|bangladesh|sri lanka|sinhala|lollywood|tollywood|kollywood|sandalwood|mollywood|t-series|saregama|zee music|tips official|sony music india|yrf|speed records|white hill|desi junction|apna punjab|geo entertainment|ary digital|arijit|shreya ghoshal|neha kakkar|karan aujla|diljit|sidhu moosewala|ap dhillon|guru randhawa|badshah|honey singh|jubin|armaan malik|sonu nigam|udit narayan|kumar sanu|alka yagnik|sunidhi chauhan|pritam|amit trivedi|mithoon|tanishk|himesh|mika singh|atif aslam|rahat fateh|a\.r\. rahman|ar rahman|anirudh|sid sriram|jakes bejoy|sai abhyankkar|devi sri prasad|yuvan shankar|harris jayaraj|g\.v\. prakash|shankar mahadevan|vishal and sheykhar|vishal-sheykhar|vishal sheykhar|shashwat sachdev|madhubanti|faheem abdullah|rito riba|siddhant kaushal|jasmine sandlas|gajendra verma|anuv jain|paal dabba|mofusion|javed ali|sonu kakkar|dhvani bhanushali|asees kaur|b praak|tulsi kumar|palak muchhal|shilpa rao|antra mitra|raftaar|ikka|ammy virk|satinder sartaaj|nusrat fateh|momina mustehsan|darshan raval|stebin ben|santhosh narayanan|shekhar ravjiani|mohit chauhan|harshdeep kaur|nucleya|divine|shubh|prem dhillon|gurinder gill|jass manak|jassie gill|akhil|amrit maan|navaan sandhu|parmish verma|babbu maan|gurdas maan|daler mehndi|malkit singh|jasleen royal|talwiinder|bambii|baini|arjan dhillon|jatt|haryanvi|rajasthani|marwadi|bad bunny|karol g|j balvin|ozuna|maluma|rauw alejandro|peso pluma|feid|anuel|daddy yankee|becky g|manuel turizo|sebastian yatra|jhayco|myke towers|farruko|natti natasha|shakira|kali uchis|bts|blackpink|stray kids|twice|newjeans|aespa|le sserafim|itzy|enhypen|seventeen|tomorrow x together|nct|exo|red velvet|gidle|\(g\)i-dle|babymonster|k-pop|j-pop|c-pop|mandopop|radwimps|yoasobi|kenshi yonezu|fujii kaze|tulus|aditya rikhari|bismil|sachin-jigar|emiway bantai|emiway|saabi bhinder|jennie|eypio|jatuh suka|saath chale|sahiba|maanu|annural khalid|bintu pabra|shiva choudhary|sihag muzik|jordan sandhu|sultaan|kaptaan|avvy sra|sherine|btmanna ansak|bayaan|sherazam|sheheryar|zoha waseem|hearts2hearts|madhurxo|aya nakamura|jhol|kabze|aarzu|majboor|safar)(?:[^a-z]|$)/i;
  const WEST_FROM_RE = /\((?:from|music from|featured in|original)\b[^)]*["\u201c]/i;
  function isWesternTrack(t) {
    if (!t || !t.video_id) return false;
    const all = String(t.title || '') + ' ' + String(t.artist || '');
    if (NON_LATIN_RE.test(all) || WEST_BLOCK_RE.test(all) || WEST_FROM_RE.test(String(t.title || ''))) return false;
    return true;
  }
  function renderHomeBody() {
    const body = document.getElementById('home-body');
    if (!body) return;
    const d = state.home;
    if (!d || !d.shelves) {
      /* v2.8.9: while the auto-retry loop is still warming the engine, keep the
         skeleton on screen instead of flashing a "Could not load music" card. */
      if (state._homeLoading) { body.innerHTML = homeSkeleton(); return; }
      body.innerHTML = emptyState('wifi', 'Could not load music', 'Tap Retry - reconnecting automatically.', 'Retry', 'data-act="home-reload"');
      return;
    }
    const shelves = d.shelves.map((s) => {
      const isHolly = /hollywood/i.test(String(s.title || '') + ' ' + String(s.query || ''));
      let tracks = cleanShelfTracks(s.tracks);
      if (isHolly) tracks = tracks.filter(isWesternTrack);
      return Object.assign({}, s, { tracks });
    }).filter((s) => s.tracks && s.tracks.length);
    state._homeShelves = shelves;
    if (!shelves.length) { body.innerHTML = emptyState('sad', 'No music found', 'The catalogue returned nothing. Pull to refresh or try again in a moment.', 'Retry', 'data-act="home-reload"'); return; }

    // flattened "Glow Mix": interleave shelf picks for variety
    const mix = [];
    const maxLen = Math.max(...shelves.map((s) => s.tracks.length));
    for (let i = 0; i < maxLen && mix.length < 40; i++) for (const s of shelves) { if (s.tracks[i]) mix.push(s.tracks[i]); }
    state._homeMix = mix;
    const mixCtx = UI.registerList(mix, 'mix', 'Glow Mix');

    /* v3.1.1: Home leads with Your playlists → chart rails (Daily Top, Global
       Top 100) → New Releases → Trending in India and the rest of the shelves.
       The 2x2 option tile grid is gone; these are real shelves now. */
    /* v3.2.7: New Releases rail removed from Home. playlists -> personal -> charts -> shelves */
    let html = `<div id="home-pl-slot">${homePlaylistsHtml()}</div>`;
    html += `<div id="home-personal-slot" class="home-personal-slot"></div>`;
    html += `<div id="home-charts-rails" class="home-rails"></div>`;

    shelves.forEach((s, si) => {
      const tracks = s.tracks;
      const title = titleCase(s.title || s.query || 'For you');
      const ctx = UI.registerList(tracks, 'shelf' + si, title);
      const kick = homeKicker(s, si);
      html += `<div class="sec">${secHead(kick, title, 'See all', `data-act="open-shelf" data-si="${si}"`)}
        <div class="rail">${s.tracks.slice(0, 12).map((t, i) => trackCard(t, ctx, i)).join('')}</div></div>`;
    });

    /* v1.6 — Made for your taste 😋 : the songs you and other MOETIFY listeners
       play most, seeded by your own top artists, then recently played moved
       down here just above the shine-and-sound strip. */
    html += `<div class="sec taste-sec" id="home-taste-sec">
      <div class="taste-head">
        <div><span class="kick">FOR YOU</span><h2>Made for your taste</h2></div>
        <span class="taste-sub" id="home-taste-sub">Tuned to your recent plays</span>
      </div>
      <div class="rail" id="home-taste"></div>
    </div>`;
    const recent = L.recentTracks(12);
    if (recent.length) {
      const rctx = UI.registerList(recent, 'recent', 'Recently played');
      html += `<div class="sec">${secHead('JUMP BACK IN', 'Recently played', 'History', 'data-act="goto-lib-history"')}
        <div class="rail">${recent.map((t, i) => trackCard(t, rctx, i)).join('')}</div></div>`;
    }

    html += `<div class="sec feat-strip">
      <div class="feat-head"><span class="kick">V1.6 - SHINE &amp; SOUND</span><span class="feat-note">New on this device</span></div>
      <div class="feat-tiles">
        <button class="feat-tile glass tap" data-act="open-launch-film"><span class="ft-ic">${ico('play', 19)}</span><b>Introduction video</b><small>1:06 | with sound</small></button>
        <button class="feat-tile glass tap" data-act="open-ai-search"><span class="ft-ic">${ico('ai', 19)}</span><b>Search with Moetify AI</b><small>Songs, artists, moods</small></button>
        <button class="feat-tile glass tap" data-act="open-recap"><span class="ft-ic">${ico('chart', 19)}</span><b>Your Year</b><small>Listening recap</small></button>
        <button class="feat-tile glass tap" data-act="open-post-compose"><span class="ft-ic">${ico('edit', 19)}</span><b>Post</b><small>Share on your profile</small></button>
      </div>
    </div>`;
    /* World Explorer CTA: colourful mosaic pulled from real station artwork */
    const wRegions = (window.WORLD_DATA && window.WORLD_DATA.regions) || [];
    const wPick = [];
    for (let ri = 0; ri < wRegions.length && wPick.length < 4; ri++) {
      const g0 = (wRegions[ri].genres || [])[0];
      if (g0) wPick.push(Object.assign({ region: wRegions[ri].name }, g0));
    }
    const wArts = wPick.map((g) => stationArt(g)).filter(Boolean).slice(0, 4);
    const wTotal = (window.WORLD_DATA && window.WORLD_DATA.total) || 72;
    const wRegionsN = (window.WORLD_DATA && window.WORLD_DATA.regions && window.WORLD_DATA.regions.length) || 12;
    const wUrls = wArts.map((u) => artUrl(u, 300));
    html += `<div class="sec"><button class="world-card" id="home-world-card" data-act="open-world-cta" data-pal-art data-pal-url="${esc(wArts[0] || '')}">
        <span class="wc-mosaic" aria-hidden="true">${wUrls.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">`).join('')}</span>
        <span class="act-ico">${ico('globe', 20)}</span>
        <span class="act-txt"><b>Explore the World Explorer</b><span>${wTotal} stations across ${wRegionsN} regions | Bollywood, Hollywood, viral, country &amp; more</span></span>
        <span class="wc-thumbs" aria-hidden="true">${wUrls.slice(0, 3).map((u) => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">`).join('')}</span>
        <span class="chev">${ico('chev', 18)}</span>
      </button></div>`;

    // Glow Mix sits at the very bottom of Home: artwork mosaic + song thumbnails
    const gmSeen = new Set();
    const gmTracks = [];
    for (let i = 0; i < mix.length && gmTracks.length < 5; i++) {
      const t = mix[i];
      if (!t || !t.thumbnail || gmSeen.has(t.thumbnail)) continue;
      gmSeen.add(t.thumbnail); gmTracks.push(t);
    }
    const gmUrls = gmTracks.map((t) => artUrl(t.thumbnail, 360));
    const gmChips = gmTracks.slice(0, 3).map((t) => `<span class="gm-chip"><img src="${esc(artUrl(t.thumbnail, 96))}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'"><em>${esc(t.title || 'Track')}</em></span>`).join('');
    html += `<div class="sec glowmix-sec">
      <div class="glowmix-card" id="home-glowmix-card" role="button" tabindex="0" data-act="open-glow-mix" data-pal-art data-pal-url="${esc((gmTracks[0] && gmTracks[0].thumbnail) || '')}">
        <span class="gm-mosaic" aria-hidden="true">${gmUrls.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">`).join('')}</span>
        <div class="hero-body">
          <span class="hero-eyebrow">${ico('sparkle', 11)} MADE FOR YOU</span>
          <h3>Glow Mix</h3>
          <div class="hero-sub">${shelves.length} vibes | ${mix.length} tracks | refreshed every open</div>
        </div>
        <div class="gm-strip">${gmChips}</div>
        <div class="hero-actions">
          <button class="btn btn-white btn-sm shine" data-ctx="${esc(mixCtx)}" data-i="0" data-play-ctx>${ico('play', 15)} Play mix</button>
          <button class="btn btn-dark-glass btn-sm" data-shuffle-ctx="${esc(mixCtx)}">${ico('shuffle', 15)} Shuffle</button>
        </div>
      </div>
    </div>
    ${homeArtistBannerHtml()}
    <div style="height:16px"></div>`;

    state._mixCtx = mixCtx;
    body.innerHTML = html;
    resolveCardCtx(body);
    paintHomeCards(body);
    /* v3.3.3: home shelves/mix/recent may include rows without a length — fill
       the real seconds into the cache + shared track objects (no layout shift) */
    try {
      const all = [].concat(mix, recent || []);
      shelves.forEach((sh) => { for (const t of (sh.tracks || [])) all.push(t); });
      U.backfillDurations(all).catch(() => {});
    } catch (e) {}
    try { loadHomeTaste(); } catch (e) {}
    try { loadHomeRails(); } catch (e) {}
    try { if (window.Onboarding && Onboarding.mountHome) Onboarding.mountHome(body, mix); } catch (e) {}
  }

  /* v3.1.1 — Home chart rails + New Releases shelf. The two global chart
     playlists from /api/charts are hydrated with their tracks from
     /api/playlist and painted above Trending in India; New Releases is a
     real shelf on Home (albums from /api/explore) instead of a flat page.
     Cached in localStorage for 30 min so Home paints instantly on open. */
  const HOME_RAILS_KEY = 'm.home.rails.v327';
  const HOME_RAILS_TTL = 30 * 60 * 1000;
  let homeRailsSeq = 0;
  let homeRailsData = null;
  function chartShelfTitle(c) {
    const t = String((c && c.title) || '');
    if (/daily/i.test(t)) return 'Daily Top Music Videos \u2013 Global';
    if (/100/.test(t)) return 'Global Top 100 Music Videos';
    return t || 'Chart';
  }
  function readHomeRails() {
    try {
      const j = JSON.parse(localStorage.getItem(HOME_RAILS_KEY) || 'null');
      if (j && Array.isArray(j.charts)) return j;
    } catch (e) {}
    return null;
  }
  function paintHomeRails(data) {
    if (!data) return;
    const slot = document.getElementById('home-charts-rails');
    if (slot) {
      slot.innerHTML = (data.charts || []).map((c, ci) => {
        const tracks = (c.tracks || []).filter((t) => t && t.video_id);
        if (!tracks.length) return '';
        const ctx = UI.registerList(tracks, 'chart' + ci, c.title);
        return `<div class="sec home-rail-sec home-chart-rail" data-chart-id="${esc(c.id)}">
          ${secHead('CHARTS', c.title, 'See all', `data-act="open-playlist" data-id="${esc(c.id)}" data-title="${esc(c.title)}" data-subtitle="Chart" data-thumb="${esc(c.thumb || '')}" data-chart="1"`)}
          <div class="rail">${tracks.slice(0, 12).map((t, i) => trackCard(t, ctx, i)).join('')}</div></div>`;
      }).join('');
    }
    const body = document.getElementById('home-body');
    if (body) { try { resolveCardCtx(body); paintHomeCards(body); } catch (e) {} }
    try { const all = []; (data.charts || []).forEach((c) => { for (const t of (c.tracks || [])) all.push(t); }); U.backfillDurations(all).catch(() => {}); } catch (e) {}
  }
  async function loadHomeRails(force) {
    if (!document.getElementById('home-charts-rails')) return;
    const cached = readHomeRails();
    if (cached) { homeRailsData = cached; paintHomeRails(cached); if (!force && Date.now() - (cached.at || 0) < HOME_RAILS_TTL) return; }
    else if (homeRailsData) paintHomeRails(homeRailsData);
    const seq = ++homeRailsSeq;
    try {
      /* v3.2.7: charts only - no explore/new-releases fetch on Home */
      const chR = await API.get('/api/charts', null, { timeout: 16000 }).catch(() => null);
      if (seq !== homeRailsSeq) return;
      const cols = ((chR && chR.collections) || []).filter((c) => c && c.playlist_id && !isJunkTitle(c.title)).slice(0, 3);
      const pls = await Promise.all(cols.map((c) => API.get('/api/playlist', { id: c.playlist_id }, { timeout: 20000 }).catch(() => null)));
      if (seq !== homeRailsSeq) return;
      const charts = cols.map((c, i) => {
        const p = pls[i] || {};
        const tracks = (p.tracks || []).filter((t) => t && t.video_id).slice(0, 16);
        return { id: c.playlist_id, title: chartShelfTitle(c), thumb: p.thumbnail || c.thumbnail || '', tracks };
      }).filter((c) => c.tracks.length);
      const prev = homeRailsData || cached || { charts: [] };
      const data = { at: Date.now(), charts: charts.length ? charts : (prev.charts || []) };
      if (!data.charts.length) return;
      homeRailsData = data;
      try { localStorage.setItem(HOME_RAILS_KEY, JSON.stringify(data)); } catch (e) {}
      if (state.tab === 'home') paintHomeRails(data);
    } catch (e) {}
  }
  function homeViralCardHtml() {
    /* v3.1.3: real artwork mosaic pulled from the viral cache (or the shelves
       already on screen) + the exact card anatomy of a track card. */
    const arts = [];
    const addArt = (t) => {
      const th = t && (t.thumbnail || t.thumb || '');
      if (!th) return;
      const u = artUrl(th, 300);
      if (u && arts.indexOf(u) < 0 && arts.length < 4) arts.push(u);
    };
    try {
      const vc = JSON.parse(sessionStorage.getItem('moetify.viral.cache.v1') || 'null');
      if (vc) [(vc.bollywood || []), (vc.hollywood || [])].forEach((l) => (l || []).forEach(addArt));
    } catch (e) {}
    if (arts.length < 4) { try { for (const s of (state._homeShelves || [])) for (const t of (s.tracks || []).slice(0, 4)) addArt(t); } catch (e) {} }
    const tiles = arts.slice(0, 4).map((u, i) => `<img class="hv-img hv-i${i}" src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`).join('');
    return `<div class="card home-viral-card" role="button" tabindex="0" data-act="open-home-viral" aria-label="Open Viral Playlists">
      <div class="art hv-mosaic">${tiles}<span class="hv-flame" aria-hidden="true">${ico('flame', 15)}</span><span class="card-play">${ico('play', 15)}</span></div>
      <div class="t clamp2">Viral Playlists</div><div class="s ellip">Going off right now</div>
    </div>`;
  }
  /* v3.1.6: favourite artists = onboarding picks + subscribed/saved + most played */
  function favoriteArtists() {
    const map = new Map();
    const add = (name, thumb, w) => {
      let n = String(name || '').trim();
      if (!n || /^unknown/i.test(n)) return;
      n = n.replace(/\s*[-–—]\s*(topic|official|vevo).*$/i, '').split(',')[0].trim();
      if (!n || n.length > 60) return;
      const k = n.toLowerCase();
      const cur = map.get(k) || { name: n, thumb: '', n: 0 };
      cur.n += (w || 1);
      /* v3.1.7: a cached channel photo always beats a track thumbnail, which
         is often a movie poster or a fan upload. */
      if (!cur.thumb) cur.thumb = cachedArtistThumb(n) || thumb || '';
      map.set(k, cur);
    };
    try { (L.pref('favoriteArtists') || []).forEach((a) => { add(a, cachedArtistThumb(a), 20); }); } catch (e) {}
    const readCached = (a) => {
      if (!a) return '';
      const nm = typeof a === 'string' ? a : (a.name || a.artist || '');
      const th = typeof a === 'object' ? (a.thumb || a.thumbnail || '') : '';
      return cachedArtistThumb(nm) || th;
    };
    try { (L.savedAll('artists') || []).forEach((a) => add(a.name || a.artist, readCached(a), 15)); } catch (e) {}
    try { (L.savedAll('subs') || []).forEach((a) => add(a.name || a.artist, readCached(a), 15)); } catch (e) {}
    try { (L.topArtists(10) || []).forEach((a) => add(a.artist, (a.track && a.track.thumbnail) || '', 5 + (a.plays || 0))); } catch (e) {}
    try { (state._homeShelves || []).forEach((s) => (s.tracks || []).slice(0, 8).forEach((t) => add(splitArtist(t.artist), t.thumbnail, 1))); } catch (e) {}
    return Array.from(map.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }
  function cachedArtistThumb(name) {
    try { return localStorage.getItem('moetify.ob.art.' + String(name || '').toLowerCase()) || ''; } catch (e) { return ''; }
  }
  function splitArtist(raw) { return String(raw || '').split(',')[0].trim(); }
  function homeArtistBannerHtml() {
    let picks = [];
    try { picks = favoriteArtists().slice(0, 28); } catch (e) { picks = []; }
    const count = picks.length;
    const circles = [0, 1, 2].map((i) => {
      const a = picks[i];
      const th = a && a.thumb ? artUrl(a.thumb, 160) : '';
      return `<i class="hab-c${i}" data-art-name="${esc(a ? a.name : '')}">${th ? `<img src="${esc(th)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : (a ? esc(String(a.name || '?').slice(0, 1).toUpperCase()) : ico('user', 16))}</i>`;
    }).join('');
    if (picks.slice(0, 3).some((a) => a && !a.thumb)) {
      setTimeout(() => {
        picks.slice(0, 3).forEach((a, i) => {
          if (!a || a.thumb) return;
          try {
            if (!window.Onboarding || !Onboarding.fetchArtistThumb) return;
            Onboarding.fetchArtistThumb(a.name).then((u) => {
              if (!u) return;
              try { localStorage.setItem('moetify.ob.art.' + a.name.toLowerCase(), u); } catch (e) {}
              const el = document.querySelector('.home-artist-banner .hab-art .hab-c' + i);
              if (el) el.innerHTML = `<img src="${esc(artUrl(u, 160))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`;
            }).catch(() => {});
          } catch (e) {}
        });
      }, 60);
    }
    return `<div class="sec home-artist-sec">
      <button class="home-artist-banner tap" type="button" data-act="open-home-artists" aria-label="Open Artists">
        <span class="hab-art" aria-hidden="true">${circles}</span>
        <span class="hab-tx"><span class="hab-kick">EVERY VOICE</span><b>Artists</b><em>${count ? count + ' artists picked for you' : 'Your favourite voices'}</em></span>
        <span class="hab-go">${ico('chev', 18)}</span>
      </button></div>`;
  }

  /* v1.6 — "Made for your taste 😋": seeded from what you personally play.
     Top artists + recent artists feed the engine's taste shelf, which mixes
     their most-loved tracks so the rail reflects your taste (and not a
     generic chart). Cached briefly so Home re-renders stay instant. */
  let tasteCache = { key: '', tracks: [], at: 0, loading: false };
  function tasteSeeds() {
    const out = [];
    const add = (raw) => {
      const a = String(raw || '').split(/[,&]/)[0].trim();
      if (!a || a.length < 2 || /^unknown/i.test(a)) return;
      if (!out.some((x) => x.toLowerCase() === a.toLowerCase())) out.push(a);
    };
    try { (L.topArtists(4) || []).forEach((a) => add(a.artist)); } catch (e) {}
    try { (L.recentTracks(10) || []).forEach((t) => add(t.artist)); } catch (e) {}
    try { (L.favs() || []).forEach((t) => add(t.artist)); } catch (e) {}
    return out.slice(0, 5);
  }
  const TASTE_KEY = 'm.taste.cache.v213';
  function readTasteCache(key) {
    try {
      const c = JSON.parse(localStorage.getItem(TASTE_KEY) || 'null');
      if (c && c.key === key && Array.isArray(c.tracks) && c.tracks.length) return c;
    } catch (e) {}
    return null;
  }
  async function loadHomeTaste(force) {
    const rail = document.getElementById('home-taste');
    const sub = document.getElementById('home-taste-sub');
    if (!rail) return;
    const seeds = tasteSeeds();
    const key = seeds.join('|');
    /* v2.8.13: survive a cold start - the last "Made for you" rail paints
       immediately from localStorage, the network only refreshes it when stale */
    if (!tasteCache.tracks.length || (tasteCache.key !== key && !tasteCache.loading)) {
      const lc = readTasteCache(key);
      if (lc) tasteCache = { key, tracks: lc.tracks, at: Number(lc.at) || 0, loading: !!tasteCache.loading };
    }
    const fresh = tasteCache.key === key && tasteCache.tracks.length && Date.now() - tasteCache.at < 10 * 60 * 1000;
    const paint = () => {
      const rail2 = document.getElementById('home-taste');
      const sub2 = document.getElementById('home-taste-sub');
      if (!rail2) return;
      const list = tasteCache.tracks || [];
      if (!list.length) { rail2.innerHTML = homeViralCardHtml() + `<div class="taste-empty">Play a few songs and this rail learns your taste — like a friend who remembers what you love.</div>`; return; }
      const ctx = UI.registerList(list, 'taste', 'Made for you');
      rail2.innerHTML = homeViralCardHtml() + list.map((t, i) => trackCard(t, ctx, i)).join('');
      resolveCardCtx(rail2);
      if (sub2) sub2.textContent = seeds.length ? `Because you play ${seeds.slice(0, 2).join(', ')}` : 'Tuned to your recent plays';
    };
    if (fresh && !force) { paint(); return; }
    if (tasteCache.loading) return;
    if (tasteCache.tracks.length) paint();
    tasteCache.loading = true;
    try {
      const qs = { seeds: seeds.join(','), limit: '18', taste: '1' };
      const r = await API.get('/api/taste', qs, { timeout: 22000 });
      const tracks = ((r && (r.tracks || r.items)) || []).filter((t) => t && t.video_id);
      if (tracks.length) {
        const at = Date.now();
        tasteCache = { key, tracks, at, loading: false };
        try { localStorage.setItem(TASTE_KEY, JSON.stringify({ key, at, tracks })); } catch (e) {}
        paint();
      } else if (!tasteCache.tracks.length) {
        if (sub) sub.textContent = 'Play a few songs to tune this rail';
        paint();
      }
    } catch (e) {
      if (!tasteCache.tracks.length) {
        if (sub) sub.textContent = 'Could not refresh your taste right now';
        paint();
      }
    } finally {
      tasteCache.loading = false;
    }
  }

  /* v3.0.0: "Reset feed" wipes the cached taste rail + artwork palettes so the
     next Home load re-learns shelves and colours from scratch. */
  function resetTasteCache() {
    try { tasteCache = { key: '', tracks: [], at: 0, loading: false }; } catch (e) {}
    try { localStorage.removeItem(TASTE_KEY); } catch (e) {}
    try { localStorage.removeItem(HOME_PAL_KEY); } catch (e) {}
    try { for (const k of Object.keys(homePalCache)) delete homePalCache[k]; } catch (e) {}
    try { homePalStore = null; } catch (e) {}
  }

  /* artwork palette sampler for the Home cards (cached 30 min in memory,
     7 days in localStorage; fetched only once the page is idle) */
  const homePalCache = {};
  const HOME_PAL_KEY = 'm.pal.cache.v213';
  let homePalStore = null;
  function palStore() {
    if (homePalStore) return homePalStore;
    try { homePalStore = JSON.parse(localStorage.getItem(HOME_PAL_KEY) || '{}') || {}; } catch (e) { homePalStore = {}; }
    return homePalStore;
  }
  function lsPalExists() {
    try { return !!localStorage.getItem(HOME_PAL_KEY); } catch (e) { return false; }
  }
  function savePalStore() {
    try {
      const st = palStore();
      const ks = Object.keys(st);
      if (ks.length > 120) ks.sort((a, b) => (st[a].at || 0) - (st[b].at || 0)).slice(0, ks.length - 120).forEach((k) => { delete st[k]; });
      localStorage.setItem(HOME_PAL_KEY, JSON.stringify(st));
    } catch (e) {}
  }
  function sampleArtColors(url) {
    if (!url) return Promise.resolve(null);
    const hit = homePalCache[url];
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return Promise.resolve(hit.colors);
    const ls = palStore()[url];
    if (ls && Array.isArray(ls.colors) && ls.colors.length && Date.now() - (ls.at || 0) < 7 * 24 * 3600 * 1000) {
      homePalCache[url] = { at: Date.now(), colors: ls.colors };
      return Promise.resolve(ls.colors);
    }
    return API.get('/api/palette', { url }, { timeout: 9000 }).then((d) => {
      const cols = ((d && d.colors) || []).map(String).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 3);
      if (!cols.length) return null;
      const now = Date.now();
      homePalCache[url] = { at: now, colors: cols };
      palStore()[url] = { at: now, colors: cols };
      savePalStore();
      return cols;
    }).catch(() => null);
  }
  function applyHomeCardPal(card, cols) {
    if (!cols || !card.isConnected) return;
    card.style.setProperty('--pc1', cols[0]);
    card.style.setProperty('--pc2', cols[1] || cols[0]);
    card.style.setProperty('--pc3', cols[2] || cols[0]);
    card.classList.add('pal-ready');
  }
  function paintHomeCards(root) {
    if (!root) return;
    const cards = root.querySelectorAll('[data-pal-art]:not(.pal-ready)');
    if (!cards.length) return;
    /* cached palettes apply on the next frame; fresh ones wait for idle so
       they never compete with the Home feed for bandwidth or main thread */
    const cachedOnly = [], needFetch = [];
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const url = card.getAttribute('data-pal-url');
      const hit = url && (homePalCache[url] || palStore()[url]);
      if (hit && Array.isArray(hit.colors) && hit.colors.length) cachedOnly.push([card, hit.colors, url]);
      else if (url) needFetch.push([card, url]);
    }
    const raf = window.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
    if (cachedOnly.length) raf(() => {
      const st = palStore();
      let dirty = false;
      for (const [card, cols, url] of cachedOnly) {
        applyHomeCardPal(card, cols);
        /* memory can outlive a cleared localStorage (privacy wipe, cold cache
           test): re-persist so the next real cold start still paints instantly */
        if (url && !st[url]) { st[url] = { at: Date.now(), colors: cols }; dirty = true; }
      }
      /* only rewrite when the persisted copy is actually missing */
      if (dirty || !lsPalExists()) savePalStore();
    });
    if (!needFetch.length) return;
    const run = () => {
      for (const [card, url] of needFetch) sampleArtColors(url).then((cols) => applyHomeCardPal(card, cols));
    };
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1400 });
    else setTimeout(run, 420);
  }

  /* personalised home: seeds come from what this listener actually plays */
  function homeSeeds() {
    const out = [];
    const push = (raw) => {
      const s = String(raw || '').split(/[,&]/)[0].trim();
      if (!s || s.length < 2 || /^unknown/i.test(s) || /^various/i.test(s)) return;
      if (out.some((x) => x.toLowerCase() === s.toLowerCase())) return;
      out.push(s);
    };
    /* v3.1.5: onboarding taste first — Home reflects the listener's picks */
    try { (L.pref('favoriteArtists') || []).forEach((a) => push(a)); } catch (e) {}
    try { (L.pref('preferredGenres') || []).forEach((g) => push(g)); } catch (e) {}
    try { (L.topArtists(6) || []).forEach((a) => push(a.artist)); } catch (e) {}
    try { (L.recentTracks(8) || []).forEach((t) => push(t.artist)); } catch (e) {}
    try { (L.favs() || []).forEach((t) => push(t.artist)); } catch (e) {}
    return out.slice(0, 2).join('|');
  }

  const HOME_KEY = 'm.home.v25';
  const HOME_KEY_LS = 'm.home.cache.v214';
  const HOME_TTL_MS = 10 * 60 * 1000;
  const fiveHourBucket = () => Math.floor(Date.now() / (5 * 3600 * 1000));
  /* v2.8.13: Home paints from the last shelf cache instantly on every launch
     (localStorage survives a cold app start, sessionStorage stays the hot
     copy) and then refreshes quietly in the background once the cache is
     older than 10 minutes. */
  /* v3.0.0: the Home feed is SAVED. The first build of the feed is written
     to localStorage under its own key and every later open (including after
     a sign-out / sign-in) shows that exact same feed — shelf order, songs
     and all. No bucket rotation, no silent rebuild. Settings → Reset feed
     clears it, so the next open builds a fresh one and saves that. */
  const FEED_KEY = 'moetify.home.feed.v3';
  /* v3.1.12: saved feed lasts one day. Next calendar day it rebuilds with
     newly rotated songs so every Home shelf changes daily. */
  const feedDayKey = () => { const n = new Date(); return n.getFullYear() + '-' + (n.getMonth() + 1) + '-' + n.getDate(); };
  function readSavedFeed(seeds) {
    try {
      const c = JSON.parse(localStorage.getItem(FEED_KEY) || 'null');
      if (c && c.key === seeds && c.day === feedDayKey() && c.data && c.data.shelves && c.data.shelves.length) return c;
    } catch (e) {}
    return null;
  }
  function saveFeed(seeds, d) {
    try {
      const rec = { key: seeds, at: Date.now(), day: feedDayKey(), data: d };
      localStorage.setItem(FEED_KEY, JSON.stringify(rec));
      sessionStorage.setItem(HOME_KEY, JSON.stringify({ key: seeds, bucket: fiveHourBucket(), at: rec.at, data: d }));
      return true;
    } catch (e) { return false; }
  }
  function homeCacheOk(c, seeds) {
    return !!(c && c.key === seeds && c.data && c.data.shelves && c.data.shelves.length);
  }
  function readHomeCache(seeds) {
    const saved = readSavedFeed(seeds);
    if (saved) {
      try { sessionStorage.setItem(HOME_KEY, JSON.stringify({ key: seeds, bucket: fiveHourBucket(), at: saved.at, data: saved.data })); } catch (e) {}
      return saved.data;
    }
    try {
      const c = JSON.parse(sessionStorage.getItem(HOME_KEY) || 'null');
      if (homeCacheOk(c, seeds)) return c.data;
    } catch (e) {}
    try {
      const c = JSON.parse(localStorage.getItem(HOME_KEY_LS) || 'null');
      if (homeCacheOk(c, seeds)) {
        try { sessionStorage.setItem(HOME_KEY, JSON.stringify(c)); } catch (e2) {}
        return c.data;
      }
    } catch (e) {}
    return null;
  }
  function homeCacheFresh(seeds) {
    /* a saved feed is always fresh: it must not refresh behind the user's back */
    if (readSavedFeed(seeds)) return true;
    try {
      let c = JSON.parse(sessionStorage.getItem(HOME_KEY) || 'null');
      if (!homeCacheOk(c, seeds)) c = JSON.parse(localStorage.getItem(HOME_KEY_LS) || 'null');
      return !!(homeCacheOk(c, seeds) && c.at && Date.now() - c.at < HOME_TTL_MS);
    } catch (e) { return false; }
  }
  function writeHomeCache(seeds, d) {
    /* once the feed is saved, network refreshes never overwrite it — only
       Reset feed clears the saved copy */
    if (readSavedFeed(seeds)) return;
    saveFeed(seeds, d);
  }
  function resetHomeFeed() {
    try { localStorage.removeItem(FEED_KEY); } catch (e) {}
    try { localStorage.removeItem(HOME_KEY_LS); } catch (e) {}
    try { sessionStorage.removeItem(HOME_KEY); } catch (e) {}
    state.home = null; state.homeKey = '';
    return true;
  }
  function haveHomeCache(seeds) { return !!readHomeCache(seeds); }
  function buildHomeShelves(homeD, trendD, viralD) {
    const qp = ((homeD && homeD.shelves) || []).map((s) => {
      if (!s) return null;
      const holly = /hollywood/i.test(String(s.title || '') + ' ' + String(s.query || ''));
      let tracks = cleanShelfTracks(s.tracks);
      if (holly) tracks = tracks.filter(isWesternTrack);
      return { title: s.title, query: s.query, personal: s.personal, culture: holly ? 'hollywood' : 'bollywood', tracks };
    }).filter((s) => s && s.tracks && s.tracks.length);
    const trend = (trendD && (trendD.tracks || (Array.isArray(trendD) ? trendD : []))) || [];
    const bolly = (viralD && viralD.bollywood) || [];
    const holly = (viralD && viralD.hollywood) || [];
    /* per-shelf dedupe: viral tracks also live inside the trending pool, so a
       shared seen-set would wipe Bollywood / Hollywood / Heat out. */
    const dedupe = (arr) => { const seen = new Set(); const out = []; for (const t of arr || []) { const id = t && (t.video_id || t.videoId); if (!id || seen.has(id)) continue; seen.add(id); out.push(t); } return out; };
    const shelves = [];
    const sTrend = dedupe(trend).slice(0, 40);
    if (sTrend.length) shelves.push({ title: 'Trending in India', query: 'trending india songs', personal: false, culture: 'bollywood', tracks: cleanShelfTracks(sTrend) });
    const sBolly = dedupe(bolly).slice(0, 40).filter((t) => !/hollywood|english|western|billboard/i.test(String(t.title || '') + ' ' + String(t.artist || '')));
    if (sBolly.length) shelves.push({ title: 'Bollywood', query: 'bollywood hits', personal: false, culture: 'bollywood', tracks: cleanShelfTracks(sBolly) });
    const sHolly = cleanShelfTracks(dedupe(holly).filter(isWesternTrack).concat(dedupe(trend).filter(isWesternTrack))).slice(0, 40);
    if (sHolly.length) shelves.push({ title: 'Hollywood', query: 'hollywood top hits', personal: false, culture: 'hollywood', tracks: sHolly });
    /* Made for you — the quick-pick catalogue (today's hits, lofi, drive) woven together */
    const made = [];
    const lists = qp.map((s) => s.tracks || []);
    const maxL = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < maxL && made.length < 40; i++) for (const l of lists) { if (l[i]) made.push(l[i]); }
    const sMade = dedupe(made).slice(0, 40);
    if (sMade.length) shelves.push({ title: 'Made for you', query: 'picked for you', personal: true, culture: 'mixed', tracks: cleanShelfTracks(sMade) });
    /* India Bollywood Heat — second window of viral Bollywood + trending Hindi picks */
    const heat = dedupe([].concat(bolly.slice(12), trend.slice(8, 40))).slice(0, 40);
    if (heat.length) shelves.push({ title: 'India Bollywood Heat', query: 'bollywood heat', personal: false, culture: 'bollywood', tracks: cleanShelfTracks(heat) });
    if (shelves.length) return shelves;
    return qp.map((s) => {
      const holly = /hollywood|english|pop/i.test(String(s.title || '') + ' ' + String(s.query || ''));
      let tracks = cleanShelfTracks(s.tracks);
      if (holly) tracks = tracks.filter(isWesternTrack);
      return { title: titleCase(s.title || s.query || 'For you'), query: s.query || '', personal: !!s.personal, culture: holly ? 'hollywood' : 'bollywood', tracks };
    }).filter((s) => s.tracks && s.tracks.length);
  }
  let homeLoadSeq = 0;
  async function loadHome(force) {
    const body = document.getElementById('home-body');
    if (!body) return;
    const seeds = homeSeeds();
    const cached = readHomeCache(seeds);
    if (cached) {
      /* instant paint, then a quiet background refresh only when stale */
      state.homeKey = seeds; state.home = cached;
      renderHomeBody(); updateOfflineSlots();
      loadHomeTaste(false);
      warmTabs();
      if (!force && homeCacheFresh(seeds)) return;
    } else if (state.home && state.homeKey === seeds && !force) {
      renderHomeBody(); loadHomeTaste(false); return;
    } else {
      /* v3.1.6: paint the onboarding picks immediately while /api/home warms up */
      let pre = null;
      try { pre = JSON.parse(sessionStorage.getItem('moetify.ob.home.v1') || 'null'); } catch (e) {}
      if (pre && pre.mix && pre.mix.length) {
        const ps = [];
        if (pre.mix.length) ps.push({ title: pre.mixTitle || 'Made for you', query: 'picked for you', personal: true, culture: 'mixed', tracks: cleanShelfTracks(pre.mix) });
        if (pre.byArtist && pre.byArtist.length) ps.push({ title: pre.artistTitle || 'Because you picked your artist', query: 'artist', personal: true, culture: 'mixed', tracks: cleanShelfTracks(pre.byArtist) });
        if (pre.topGenreTracks && pre.topGenreTracks.length) ps.push({ title: pre.topTitle || 'Top picks', query: 'genre', personal: true, culture: 'mixed', tracks: cleanShelfTracks(pre.topGenreTracks) });
        if (ps.length) { state.homeKey = seeds; state.home = { shelves: ps }; renderHomeBody(); }
        else body.innerHTML = homeSkeleton();
      } else body.innerHTML = homeSkeleton();
    }
    state.homeKey = seeds;
    const seq = ++homeLoadSeq;
    const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    /* v2.8.9: cold start retry. First open after install / relogin can race the
       on-device engine or a still-waking radio - a single failed /api/home
       used to paint "Could not load music" permanently. Retry automatically
       with backoff while the skeleton (or cache) stays on screen. */
    const delays = [0, 650, 1600, 3200];
    let shelves = [];
    state._homeLoading = true;
    try {
      for (let attempt = 0; attempt < delays.length; attempt++) {
        if (seq !== homeLoadSeq) return;
        if (delays[attempt]) await sleep(delays[attempt]);
        if (seq !== homeLoadSeq) return;
        let h, tr, v;
        try {
          [h, tr, v] = await Promise.allSettled([
            withTimeout(API.get('/api/home', { for: seeds }, { timeout: 9000 }), 10000),
            withTimeout(API.get('/api/trending', null, { timeout: 9000 }), 10000),
            withTimeout(API.get('/api/viral', null, { timeout: 9000 }), 10000),
          ]);
        } catch (e) { continue; }
        const homeD = h.status === 'fulfilled' ? h.value : null;
        const trendD = tr.status === 'fulfilled' ? tr.value : null;
        let viralD = v.status === 'fulfilled' ? v.value : null;
        /* v3.0.1: keep the last good viral payload so the Viral Playlists page
           still fills when /api/viral is slow or rate-limited. */
        try {
          if (viralD && (((viralD.bollywood || []).length) || ((viralD.hollywood || []).length))) {
            sessionStorage.setItem('moetify.viral.cache.v1', JSON.stringify(viralD));
          } else {
            const vc = JSON.parse(sessionStorage.getItem('moetify.viral.cache.v1') || 'null');
            if (vc) viralD = vc;
          }
        } catch (e) {}
        shelves = buildHomeShelves(homeD, trendD, viralD);
        if (shelves.length) break;
        /* cache still valid means we can stop early after the first miss */
        if (cached) break;
      }
      if (seq !== homeLoadSeq) return;
      if (!shelves.length) {
        if (!cached && !(state.home && state.home.shelves && state.home.shelves.length)) {
          state._homeLoading = false;
          state.home = null; renderHomeBody(); updateOfflineSlots();
        }
        return;
      }
      const d = { shelves };
      state.homeKey = seeds;
      state.home = d;
      writeHomeCache(seeds, d);
      state._homeLoading = false;
      if (state.tab === 'home') { renderHomeBody(); updateOfflineSlots(); }
      loadHomeTaste(false);
      warmTabs();
    } finally {
      if (seq === homeLoadSeq) state._homeLoading = false;
    }
  }

  function updateOfflineSlots() {
    const slot = document.getElementById('offline-slot');
    if (slot) slot.innerHTML = offlineBar();
  }

  /* ═══════════════════════════════════════════════════════════════
     DISCOVER
     ═══════════════════════════════════════════════════════════════ */
  function renderDiscoverShell(c) {
    c.innerHTML = `<div class="page">
      ${topbarHtml()}
      <div class="phead">
        <div class="kick">EXPLORE THE SOUND</div>
        <h1>Discover</h1>
        <p>Charts, moods and fresh releases — zero typing needed.</p>
      </div>
      <div id="offline-slot">${offlineBar()}</div>
      <div id="disc-body">${discoverSkeleton()}</div>
      <style>.skeleton-chips{display:flex;gap:8px;overflow:hidden;padding-bottom:8px}</style>
    </div>`;
  }

  function discoverSkeleton() {
    return `${secHead('', 'Moods & genres')}<div class="skeleton-chips">${'<div class="skel" style="height:40px;width:118px;border-radius:999px"></div>'.repeat(6)}</div>
      <div class="sec">${secHead('', 'Charts')}${skeletonCards(3)}</div>
      <div class="sec">${secHead('', 'New releases')}${skeletonCards(2)}</div>`;
  }

  /* Discover feed helpers — artwork always wins: playlists, moods and releases
     only enter the feed when a real picture exists, and mood/genre pages
     borrow the first collection's cover when the chip itself carries none. */
  function famousMoodParams(moods, max) {
    const all = [];
    ((moods && moods.sections) || []).forEach((s) => (s.items || []).forEach((it) => { if (it && it.params) all.push(it); }));
    const wants = ['Party', 'Dance', 'Workout', 'Energize', 'Chill', 'Romance', 'Love', 'Pop', 'Hip-Hop', 'Rock', 'Indie', 'Commute', 'Feel good', 'Gaming', 'Focus', 'Bollywood', 'Punjabi', 'Sleep', 'Sad'];
    const out = [], seen = new Set();
    const take = (it) => { if (!it || !it.params || seen.has(it.params) || out.length >= (max || 6)) return; seen.add(it.params); out.push(it); };
    for (const w of wants) for (const it of all) {
      const t = String(it.title || '').trim().toLowerCase();
      if (t === w.toLowerCase() || t.startsWith(w.toLowerCase() + ' ')) { take(it); break; }
    }
    for (const it of all) take(it);
    return out;
  }
  function mixedViralTracks(d) {
    const v = (d && d.viral) || {};
    const a = v.bollywood || [], b = v.hollywood || [];
    const out = [], seen = new Set();
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max && out.length < 36; i++) {
      for (const arr of [a, b]) {
        const t = arr[i];
        if (t && t.video_id && !seen.has(t.video_id)) { seen.add(t.video_id); out.push(t); }
      }
    }
    return out;
  }
  /* v3.1.12: no Bhojpuri releases on Home / Discover. */
  const BHOJPURI_RX = /bhojpuri|bhojpuriya|pawan singh|khesari lal|nirahua|dinesh lal yadav|tapu mishra|kumar lulu|akshara singh|ankush raja|shilpi raj|neelkamal singh|ritesh pandey|kalpana patowary|manoj tiwari|raja hasan|shubham ka aashiq|chhotu singh|arvind akela kallu/i;
  function isBhojpuriRelease(a) {
    const hay = [a && a.title, a && a.artist, a && a.subtitle, a && a.description].join(' ');
    return BHOJPURI_RX.test(String(hay || ''));
  }
  function releaseAlbums(d) {
    const out = [], seen = new Set();
    const push = (a) => {
      const id = a && (a.browse_id || a.playlist_id);
      if (!id || !a.thumbnail || !String(a.title || '').trim() || seen.has(id)) return;
      if (isBhojpuriRelease(a)) return;
      seen.add(id); out.push(a);
    };
    (d.extraAlbums || []).forEach(push);
    ((d.explore && d.explore.albums) || []).forEach(push);
    return out;
  }
  function releasesHtml(d) {
    const albums = releaseAlbums(d);
    if (!albums.length) return '';
    const lim = Math.min(albums.length, state.discReleaseLimit || 8);
    return `${secHead('FRESH THIS WEEK', 'New releases')}
      <div class="grid2 release-grid">${albums.slice(0, lim).map(releaseAlbumCard).join('')}</div>
      ${albums.length > lim ? `<div class="discover-more"><button class="btn btn-glass btn-sm" data-act="disc-more-releases">Show more releases (${albums.length - lim})</button></div>` : ''}`;
  }
  function viralPlaylistsHtml(list) {
    if (!list) return `${secHead('FAMOUS & GOING OFF', 'Viral playlists')}${skeletonCards(4, 'gcard')}`;
    if (!list.length) return '';
    const lim = Math.min(list.length, state.discViralLimit || 12);
    return `${secHead('FAMOUS & GOING OFF', 'Viral playlists')}
      <div class="grid2 release-grid">${list.slice(0, lim).map((c) => playlistCard(c, 'gcard')).join('')}</div>
      ${list.length > lim ? `<div class="discover-more"><button class="btn btn-glass btn-sm" data-act="disc-more-viral">Show more playlists (${list.length - lim})</button></div>` : ''}`;
  }
  function patchDiscoverSection(id, html) {
    const sec = document.getElementById(id);
    if (!sec) return;
    if (!html) { sec.remove(); return; }
    sec.innerHTML = html;
    resolveCardCtx(sec);
  }
  async function hydrateDiscoverFeeds(d) {
    if (!d || state.discover !== d) return;
    const params = famousMoodParams(d.moods, 6);
    if (params.length) {
      Promise.all(params.map((p) => API.get('/api/mood-playlists', { params: p.params }, { timeout: 30000 })
        .then((r) => (r && r.collections) || []).catch(() => [])))
        .then((lists) => {
          if (state.discover !== d) return;
          const out = [], seen = new Set();
          const max = Math.max(0, ...lists.map((l) => l.length));
          for (let i = 0; i < max && out.length < 96; i++) {
            for (const l of lists) {
              const c = l[i];
              if (!c || !c.playlist_id || !c.thumbnail || seen.has(c.playlist_id)) continue;
              seen.add(c.playlist_id); out.push(c);
            }
          }
          d.viralPlaylists = out;
          patchDiscoverSection('disc-viral-sec', viralPlaylistsHtml(out));
        }).catch(() => { if (state.discover === d) { d.viralPlaylists = []; patchDiscoverSection('disc-viral-sec', ''); } });
    } else {
      d.viralPlaylists = [];
      patchDiscoverSection('disc-viral-sec', '');
    }

    let artists = [];
    try { artists = (L.topArtists ? L.topArtists(3) : []).map((a) => a.artist).filter((n) => n && !/^unknown/i.test(n)); } catch (e) {}
    if (!artists.length) {
      const s = new Set();
      try { (L.recentTracks ? L.recentTracks(6) : []).forEach((x) => { const a = String(x.artist || '').split(/[,&]/)[0].trim(); if (a && !/^unknown/i.test(a) && !s.has(a) && artists.length < 3) { s.add(a); artists.push(a); } }); } catch (e) {}
    }
    if (!artists.length) return;
    Promise.all(artists.map((name) => API.get('/api/search', { q: name, scope: 'albums', limit: 8 }, { timeout: 30000 })
      .then((r) => (r && r.albums) || []).catch(() => [])))
      .then((lists) => {
        if (state.discover !== d) return;
        const out = [], seen = new Set();
        const max = Math.max(0, ...lists.map((l) => l.length));
        for (let i = 0; i < max && out.length < 24; i++) {
          for (const l of lists) {
            const a = l[i];
            const id = a && (a.browse_id || a.playlist_id);
            if (!a || !id || !a.thumbnail || seen.has(id)) continue;
            seen.add(id); out.push(a);
          }
        }
        if (!out.length) return;
        d.extraAlbums = out;
        patchDiscoverSection('disc-release-sec', releasesHtml(d));
      }).catch(() => {});
  }
  function renderDiscoverBody() {
    const body = document.getElementById('disc-body');
    if (!body) return;
    const d = state.discover;
    if (!d) { body.innerHTML = emptyState('wifi', 'Catalogue unreachable', 'Discover pulls moods, charts and releases live. Check your connection and retry.', 'Retry', 'data-act="discover-reload"'); return; }
    let html = '';

    /* moods & genres — v1.6 premium aligned tiles, with a new "All moods"
       card up front that opens the complete, searchable mood library. */
    const sections = (d.moods && d.moods.sections) || [];
    if (sections.length) {
      const allItems = [];
      const seenM = new Set();
      sections.forEach((sec) => (sec.items || []).forEach((it) => {
        const key = String(it.params || '') + '|' + String(it.title || '');
        if (!it || !it.params || seenM.has(key)) return;
        seenM.add(key); allItems.push(it);
      }));
      html += `<div class="sec mood-sec">
        ${secHead('EXPLORE BY FEELING', 'Moods & genres', 'All moods', 'data-act="open-all-moods"')}
        <button class="mood-all-tile tap" data-act="open-all-moods" aria-label="Open all moods">
          <span class="mat-ico">${ico('sparkle', 20)}</span>
          <span class="mat-tx"><b>All moods</b><small>Every mood &amp; genre in one place · ${allItems.length} collections</small></span>
          <span class="mat-go">${ico('chev', 17)}</span>
        </button>
        <div class="mood-grid">`;
      /* one aligned grid across all groups: headings become small inline tags */
      sections.forEach((sec) => {
        const items = (sec.items || []).slice(0, 14);
        if (!items.length) return;
        html += `<div class="mood-group-tag"><span>${esc(sec.title || 'Moods')}</span></div>`;
        html += items.map((it) => {
          const th = it.thumbnail ? artUrl(it.thumbnail, 180) : '';
          const nm = String(it.title || '');
          let hs = 0;
          for (let k = 0; k < nm.length; k++) hs = (hs * 31 + nm.charCodeAt(k)) >>> 0;
          const hue = hs % 360;
          return `<button class="mood-tile tap" style="--mh:${hue}" data-act="open-mood" data-params="${esc(it.params || '')}" data-title="${esc(it.title || '')}" data-thumb="${esc(it.thumbnail || '')}">
            <span class="mt-art">${th ? `<img src="${esc(th)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">` : `<span class="mt-ph" aria-hidden="true">${ico('music', 22)}</span><span class="mt-glow" aria-hidden="true"></span><span class="mt-glyph" aria-hidden="true">${esc(nm.slice(0, 1).toUpperCase())}</span>`}</span>
            <span class="mt-name ellip">${esc(nm)}</span>
            <span class="mt-play">${ico('play', 11)}</span>
          </button>`;
        }).join('');
      });
      html += '</div></div>';
    }

    /* charts */
    const charts = (d.charts && d.charts.collections) || [];
    if (charts.length) {
      html += `<div class="sec">${secHead('WHAT THE WORLD PLAYS', 'Charts')}<div class="rail">${charts.map((c) => playlistCard(Object.assign({ subtitle: 'Chart' }, c))).join('')}</div></div>`;
    }

    /* new releases — explore albums first, personalised artist releases blend in */
    if (releaseAlbums(d).length) {
      html += `<div class="sec" id="disc-release-sec">${releasesHtml(d)}</div>`;
    } else {
      html += `<div class="sec" id="disc-release-sec" hidden></div>`;
    }

    /* viral playlists — famous mood collections loaded with full song lists */
    html += `<div class="sec" id="disc-viral-sec">${viralPlaylistsHtml(d.viralPlaylists === undefined ? null : d.viralPlaylists)}</div>`;

    /* trending */
    const trending = (d.trending && d.trending.tracks && d.trending.tracks.length)
      ? d.trending.tracks
      : ((d.explore && d.explore.trending) || []);
    if (trending.length) {
      const tctx = UI.registerList(trending, 'trending', 'Trending songs');
      html += `<div class="sec">${secHead('RISING NOW', 'Trending songs', 'See all', 'data-act="open-trending"')}<div class="rail">${trending.slice(0, 14).map((t, i) => trackCard(t, tctx, i)).join('')}</div></div>`;
    }

    /* viral hits */
    const viralTracks = mixedViralTracks(d);
    if (viralTracks.length) {
      const vctx = UI.registerList(viralTracks, 'viralhits', 'Viral hits 2026');
      html += `<div class="sec">${secHead('GOING OFF RIGHT NOW', 'Viral hits 2026')}<div class="rail">${viralTracks.slice(0, 16).map((t, i) => trackCard(t, vctx, i)).join('')}</div></div>`;
    }

    /* videos */
    const videos = (d.explore && d.explore.videos) || [];
    if (videos.length) {
      const vctx = UI.registerList(videos, 'videos', 'Music videos');
      html += `<div class="sec">${secHead('WATCH THE SOUND', 'Music videos')}<div class="rail">${videos.slice(0, 10).map((t, i) => `
        <div class="card vcard" role="button" tabindex="0" data-ctx="${esc(vctx)}" data-i="${i}" data-vid="${esc(t.video_id)}" style="width:236px">
          <div class="art" style="width:236px;height:133px;border-radius:21px"><img src="${esc(artUrl(t.thumbnail, 480))}" alt="" loading="lazy" onerror="this.style.opacity='0'"><span class="card-play">${ico('play', 17)}</span></div>
          <div class="t clamp2">${esc(t.title)}</div><div class="s ellip">${esc(t.artist)}</div>
        </div>`).join('')}</div></div>`;
    }

    if (!html) html = emptyState('sad', 'Nothing to discover yet', 'The catalogue gave an empty page. Try reloading.', 'Retry', 'data-act="discover-reload"');
    body.innerHTML = html;
    resolveCardCtx(body);
  }

  function moreDiscover(kind) {
    const d = state.discover;
    if (!d) return;
    if (kind === 'release') {
      state.discReleaseLimit = Math.min(releaseAlbums(d).length, (state.discReleaseLimit || 8) + 8);
      patchDiscoverSection('disc-release-sec', releasesHtml(d));
    } else {
      state.discViralLimit = Math.min((d.viralPlaylists || []).length, (state.discViralLimit || 12) + 12);
      patchDiscoverSection('disc-viral-sec', viralPlaylistsHtml(d.viralPlaylists || []));
    }
  }

  async function loadDiscover(force, prefetch) {
    const body = document.getElementById('disc-body');
    if (!body && !prefetch) return;
    if (state.discover && !force && Date.now() - (state.discoverAt || 0) < 10 * 60 * 1000) { if (body) renderDiscoverBody(); return; }
    if (body) body.innerHTML = discoverSkeleton();
    try {
      const [moods, charts, explore] = await Promise.all([
        API.get('/api/moods', null, { timeout: 30000 }).catch(() => null),
        API.get('/api/charts', null, { timeout: 30000 }).catch(() => null),
        API.get('/api/explore', null, { timeout: 30000 }).catch(() => null),
      ]);
      if (!moods && !charts && !explore) throw new Error('offline');
      const d = { moods, charts, explore, viral: null, trending: null, viralPlaylists: null, extraAlbums: [] };
      state.discover = d;
      state.discoverAt = Date.now();
      state.discReleaseLimit = 8;
      state.discViralLimit = 12;
      /* v2.8.13: a prefetch may run before Discover is mounted - data + feeds
         are warmed in memory and the tab then paints in one frame */
      if (body) { renderDiscoverBody(); updateOfflineSlots(); }
      if (!d._feedsAt) { d._feedsAt = Date.now(); hydrateDiscoverFeeds(d); }
      /* viral + trending fill in after the page is already painted */
      Promise.all([
        API.get('/api/viral', null, { timeout: 16000 }).catch(() => null),
        API.get('/api/trending', null, { timeout: 16000 }).catch(() => null),
      ]).then(([viral, trending]) => {
        if (state.discover !== d || (!viral && !trending)) return;
        d.viral = viral; d.trending = trending;
        if (state.tab === 'discover') renderDiscoverBody();
        else { try { delete pageCache.discover; } catch (e) {} }
      });
    } catch (e) {
      state.discover = null;
      if (body) { renderDiscoverBody(); updateOfflineSlots(); }
    }
  }

  /* ── WORLD ─────────────────────────────────────────────────────── */
  /* v2.8.13: once Home is on screen and the main thread is idle, warm the
     other tabs' data in memory (World + Discover). Opening them then paints
     instantly instead of showing a skeleton. Silent on failure. */
  let warmTabsT = 0, warmTabsDone = false;
  function warmTabs() {
    if (warmTabsDone || warmTabsT) return;
    const run = () => {
      warmTabsT = 0; warmTabsDone = true;
      try {
        if (!worldData) {
          API.get('/api/world', null, { timeout: 15000 }).then((d) => {
            if (!d || !d.regions || worldData) return;
            try { d.total = d.regions.reduce((s, r) => s + r.genres.length, 0); } catch (e) {}
            worldData = d;
          }).catch(() => {});
        }
      } catch (e) {}
      try {
        const stale = !state.discover || Date.now() - (state.discoverAt || 0) > 10 * 60 * 1000;
        if (stale) loadDiscover(false, true);
      } catch (e) {}
    };
    warmTabsT = setTimeout(() => {
      if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 2000 });
      else run();
    }, 1500);
  }

  const TINTS = [
    ['244,244,245', '161,161,170'], ['212,212,216', '113,113,122'], ['186,186,194', '92,92,101'],
    ['228,228,231', '140,140,148'], ['204,204,210', '108,108,116'], ['236,236,240', '124,124,132'],
    ['176,176,184', '96,96,104'], ['218,218,224', '132,132,140'], ['196,196,202', '112,112,120'],
  ];
  let worldData = null;

  function renderWorldShell(c) {
    c.innerHTML = `<div class="page">
      ${topbarHtml()}
      <div class="phead">
        <div class="kick">WORLDWIDE · VIRAL · COUNTRY &amp; REGIONS</div>
        <h1>World Explorer</h1>
        <p id="world-sub">Stations tuned to Bollywood, Hollywood, viral hits, country and sounds from every corner of the world.</p>
      </div>
      <div id="offline-slot">${offlineBar()}</div>
      <button class="world-discover glass shine tap" type="button" data-act="open-discover" aria-label="Open Discover">
        <span class="wd-ic">${ico('compass', 26)}</span>
        <span class="wd-tx"><span class="kick">FRESH PICKS · CHARTS · MOODS</span><b>Discover</b><small>New releases, trending songs and viral playlists chosen for you.</small></span>
        <span class="wd-go">${ico('chev', 18)}</span>
      </button>
      <div style="display:flex;align-items:center;gap:8px;margin:12px 0 14px">
        <label class="field" style="flex:1;height:48px">${ico('search', 18)}<input id="world-filter" placeholder="Filter regions, genres, vibes…" autocomplete="off"></label>
        <button class="icon-btn accent tap" data-act="world-surprise" aria-label="Surprise me" style="width:48px;height:48px">${ico('shuffle', 20)}</button>
      </div>
      <div id="world-body">${skeletonCards(4, 'gcard')}</div>
    </div>`;
    const inp = document.getElementById('world-filter');
    inp.addEventListener('input', U.rafThrottle(() => renderWorldGrid(inp.value)));
  }

  function renderWorldGrid(filter) {
    const body = document.getElementById('world-body');
    if (!body) return;
    if (!worldData) { body.innerHTML = emptyState('wifi', 'World Explorer offline', 'The station list loads live. Check your connection and retry.', 'Retry', 'data-act="world-reload"'); return; }
    const q = (filter || '').trim().toLowerCase();
    let n = 0, html = '';
    worldData.regions.forEach((reg) => {
      const hitReg = !q || reg.name.toLowerCase().includes(q);
      const genres = reg.genres.filter((g) => !q || hitReg || g.label.toLowerCase().includes(q) || g.blurb.toLowerCase().includes(q) || (g.queries || []).some((x) => x.toLowerCase().includes(q)));
      if (!genres.length) return;
      n += genres.length;
      html += `<div class="sec" style="margin-top:18px">${secHead(reg.name, `${genres.length} station${genres.length === 1 ? '' : 's'}`)}<div class="world-grid">${genres.map((g, i) => {
        const tint = TINTS[(i + reg.name.length) % TINTS.length];
        return `<button class="genre" style="--tint-rgb:${tint[0]};--tint2-rgb:${tint[1]}" data-act="open-station" data-key="${esc(g.key)}">
          <div class="g-art"><img src="${esc(artUrl(stationArt(g), 240))}" alt="" loading="lazy" onerror="this.style.opacity='0'"><span class="g-art-ic">${ico('radio', 22)}</span></div>
          <div class="g-body"><div class="gn">${esc(g.label)}</div><div class="gb clamp2">${esc(g.blurb)}</div><div class="gt" style="margin-top:8px">${ico('radio', 10)} TAP TO TUNE IN</div></div>
        </button>`;
      }).join('')}</div></div>`;
    });
    if (!n) html = emptyState('search', 'No station matches', `Nothing found for "${filter}". Try a region, a genre or a vibe.`);
    body.innerHTML = html;
    const sub = document.getElementById('world-sub');
    if (sub) sub.textContent = q ? `${n} station${n === 1 ? '' : 's'} matching "${filter}"` : `${worldData.total} stations across ${worldData.regions.length} regions — tap any card to tune in.`;
  }

  async function loadWorld(force) {
    if (worldData && !force) { renderWorldGrid(''); return; }
    try {
      const d = await API.get('/api/world', null, { timeout: 15000 });
      d.total = d.regions.reduce((s, r) => s + r.genres.length, 0);
      worldData = d;
      /* v2.8.6: Home's World card reads the same live count as this page so
         the two screens never disagree (static fallback only before load). */
      try {
        const hc = document.querySelector('#home-world-card .act-txt span');
        if (hc) hc.textContent = `${d.total} stations across ${d.regions.length} regions | Bollywood, Hollywood, viral, country & more`;
      } catch (e) {}
    } catch (e) { worldData = null; }
    renderWorldGrid('');
    if (document.getElementById('disc-body')) updateOfflineSlots();
  }
  function worldGenre(key) {
    if (!worldData) return null;
    for (const r of worldData.regions) for (const g of r.genres) if (g.key === key) return Object.assign({ region: r.name }, g);
    return null;
  }

  /* ═══════════════════════════════════════════════════════════════
     SEARCH
     ═══════════════════════════════════════════════════════════════ */
  let searchSeq = 0;
  let searchDebounce = null;
  let lastQuery = '';

  function renderSearchShell(c) {
    c.innerHTML = `<div class="page">
      ${topbarHtml()}
      <div class="phead" style="padding-bottom:12px">
        <div class="kick">FIND YOUR NEXT OBSESSION</div>
        <h1>Search</h1>
      </div>
      <div id="offline-slot">${offlineBar()}</div>
      <div class="searchbar" style="margin-top:10px">
        <span class="s-ico">${ico('search', 20)}</span>
        <input id="q" type="search" placeholder="Search songs, artists, albums" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
        <button class="s-clear" id="q-clear" hidden aria-label="Clear">${ico('x', 15)}</button>
      </div>
      <div class="search-tools">
        <div class="seg" id="scope-seg">
          <button data-scope="songs" class="on">Songs</button>
          <button data-scope="videos">Videos</button>
          <button data-scope="albums">Albums</button>
          <button data-scope="artists">Artists</button>
        </div>
        <button class="lyric-toggle tap" id="lyric-toggle" aria-label="Search by lyrics">${ico('lyrics', 20)}</button>
        <button class="lyric-toggle hum-toggle tap" id="hum-toggle" aria-label="Hum to search" title="Hum, sing or say a tune">${ico('mic', 20)}</button>
      </div>
      <div id="search-body"></div>
    </div>`;

    const inp = document.getElementById('q');
    const clearBtn = document.getElementById('q-clear');
    const body = document.getElementById('search-body');
    const seg = document.getElementById('scope-seg');
    const lyrBtn = document.getElementById('lyric-toggle');
    const humBtn = document.getElementById('hum-toggle');
    if (humBtn) humBtn.addEventListener('click', (e) => {
      e.preventDefault();
      try { if (window.MoetifyAuth && MoetifyAuth.askContextPerms) MoetifyAuth.askContextPerms(); } catch (er) {}
      if (window.Extras && Extras.humSheet) Extras.humSheet();
    });

    seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      state.searchScope = b.dataset.scope;
      if (lyrBtn.classList.contains('on')) { lyrBtn.classList.remove('on'); state.searchLyric = false; inp.placeholder = 'Search songs, artists, albums'; }
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('accent-on', false));
      if (inp.value.trim()) runSearch(inp.value.trim()); else renderSearchIdle();
    }));

    lyrBtn.addEventListener('click', () => {
      state.searchLyric = !state.searchLyric;
      lyrBtn.classList.toggle('on', state.searchLyric);
      if (state.searchLyric) {
        inp.placeholder = 'Type a lyric you remember…';
      } else {
        inp.placeholder = 'Search songs, artists, albums';
      }
      if (inp.value.trim()) runSearch(inp.value.trim()); else renderSearchIdle();
      try { inp.focus(); } catch (e) {}
    });

    clearBtn.addEventListener('click', () => { inp.value = ''; clearBtn.hidden = true; renderSearchIdle(); inp.focus(); });
    inp.addEventListener('input', () => {
      clearBtn.hidden = !inp.value;
      clearTimeout(searchDebounce);
      const v = inp.value.trim();
      if (!v) { searchSeq++; renderSearchIdle(); return; }
      searchDebounce = setTimeout(() => { if (inp.value.trim() === v) runSearch(v); }, 420);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(searchDebounce);
        const v = inp.value.trim();
        if (!v) return;
        inp.blur();
        runSearch(v);
      }
    });
    renderSearchIdle();
  }

  function renderSearchIdle() {
    const body = document.getElementById('search-body');
    if (!body) return;
    let html = '';
    if (!state.searchLyric) {
      /* v2.4: no recent searches are shown or stored — idle goes straight to live charts */
      html += '<div class="search-idle">';
      html += `<div id="idle-viral" class="idle-viral"><div class="viral-skel">${[0,1,2].map(() => `<div class="vs-row"><div class="skel vs-art"></div><div class="vs-lines"><div class="skel" style="height:11px;width:62%;border-radius:5px"></div><div class="skel" style="height:9px;width:38%;border-radius:5px;margin-top:8px"></div></div></div>`).join('')}</div></div>`;
      const bolly = ['Kesariya', 'Tum Hi Ho', 'Chaleya', 'Apna Bana Le', 'Satranga', 'O Maahi', 'Heeriye', 'Gehra Hua', 'Arijit Singh', 'Shreya Ghoshal'];
      const holly = ['Blinding Lights', 'Flowers', 'Anti-Hero', 'Shape of You', 'As It Was', 'Die With A Smile', 'Espresso', 'Birds of a Feather', 'Taylor Swift', 'The Weeknd'];
      html += `<div class="group-label" style="margin-top:16px">Most searched &middot; Bollywood</div><div class="chips wrap search-sugs">${bolly.map((x) => `<button class="chip" data-recent="${esc(x)}">${ico('search', 13)} ${esc(x)}</button>`).join('')}</div>`;
      html += `<div class="group-label" style="margin-top:14px">Most searched &middot; Hollywood</div><div class="chips wrap search-sugs">${holly.map((x) => `<button class="chip" data-recent="${esc(x)}">${ico('search', 13)} ${esc(x)}</button>`).join('')}</div>`;
      html += `<div class="search-hint" style="margin-top:14px">${ico('link', 12)} Tip: paste any YouTube or YouTube Music link and it plays straight away - even obscure videos.</div>`;
      html += '</div>';
    } else {
      html += `<div class="result-head"><h3>Search by lyrics</h3></div><div class="search-hint" style="padding-top:0">Type a line or two you remember - we'll find the song that sings them.</div>`;
    }
    body.innerHTML = html;
    if (!state.searchLyric) loadViralIdle();
  }

  let viralIdleSeq = 0;
  let viralIdleData = null;
  const VIRAL_KEY = 'm.viral.v24';
  const viralBucket = () => Math.floor(Date.now() / (5 * 3600 * 1000));
  function readViralCache() {
    try {
      const c = JSON.parse(sessionStorage.getItem(VIRAL_KEY) || 'null');
      if (c && c.bucket === viralBucket() && c.data) return c.data;
    } catch (e) {}
    return null;
  }
  async function loadViralIdle() {
    const box = document.getElementById('idle-viral');
    if (!box) return;
    const seq = ++viralIdleSeq;
    const cached = readViralCache();
    if (cached) { viralIdleData = Object.assign({ at: Date.now() }, cached); paintViralIdle(viralIdleData); return; }
    if (viralIdleData && Date.now() - viralIdleData.at < 3 * 60 * 1000) { paintViralIdle(viralIdleData); return; }
    const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
    try {
      const [v, tr] = await Promise.allSettled([
        withTimeout(API.get('/api/viral', null, { timeout: 20000 }), 21000),
        withTimeout(API.get('/api/trending', null, { timeout: 20000 }), 21000),
      ]);
      if (seq !== viralIdleSeq) return;
      const vd = v.status === 'fulfilled' ? (v.value || {}) : {};
      const td = tr.status === 'fulfilled' ? (tr.value || {}) : {};
      let trending = td.tracks || (Array.isArray(td) ? td : []);
      /* v3.1.7: one endpoint failing must never blank the whole menu.
         Fall back to whichever side answered, then to tracks already on Home. */
      if (!trending.length) {
        try {
          const t2 = await withTimeout(API.get('/api/trending', null, { timeout: 12000 }), 13000);
          trending = (t2 && t2.tracks) || (Array.isArray(t2) ? t2 : []);
        } catch (e2) { trending = []; }
      }
      if (seq !== viralIdleSeq) return;
      const bollyList = (vd.bollywood || []).length ? vd.bollywood : [];
      const hollyList = (vd.hollywood || []).length ? vd.hollywood : [];
      if (!trending.length) trending = [].concat(bollyList, hollyList).slice(0, 40);
      if (!bollyList.length && !hollyList.length && trending.length) {
        /* viral failed but trending came back: split half/half so every block shows */
        const mid = Math.ceil(trending.length / 2);
        bollyList.push.apply(bollyList, trending.slice(0, mid));
        hollyList.push.apply(hollyList, trending.slice(mid));
      }
      const data = { bollywood: bollyList, hollywood: hollyList, trending };
      if (!data.bollywood.length && !data.hollywood.length && !data.trending.length) {
        try { const shelves = [].concat(...(state._homeShelves || []).map((s) => (s && s.tracks) || [])).slice(0, 30); if (shelves.length) data.trending = shelves; } catch (e3) {}
      }
      if (!data.bollywood.length && !data.hollywood.length && !data.trending.length) {
        const el = document.getElementById('idle-viral');
        if (el) el.innerHTML = '<div class="search-hint">Could not load trending songs right now. <button class="more" data-act="search-idle-retry">Retry</button></div>';
        return;
      }
      viralIdleData = Object.assign({ at: Date.now() }, data);
      try { sessionStorage.setItem(VIRAL_KEY, JSON.stringify({ bucket: viralBucket(), data })); } catch (e) {}
      paintViralIdle(viralIdleData);
    } catch (e) {
      if (seq !== viralIdleSeq) return;
      const el = document.getElementById('idle-viral');
      if (el) el.innerHTML = '<div class="search-hint">Could not load trending songs right now. <button class="more" data-act="search-idle-retry">Retry</button></div>';
    }
  }
  function retryViralIdle() {
    viralIdleData = null;
    try { sessionStorage.removeItem(VIRAL_KEY); } catch (e) {}
    const el = document.getElementById('idle-viral');
    if (el) el.innerHTML = '<div class="viral-skel">' + [0,1,2].map(() => '<div class="vs-row"><div class="skel vs-art"></div><div class="vs-lines"><div class="skel" style="height:11px;width:62%;border-radius:5px"></div><div class="skel" style="height:9px;width:38%;border-radius:5px;margin-top:8px"></div></div></div>').join('') + '</div>';
    loadViralIdle();
  }
  function paintViralIdle(d) {
    const el = document.getElementById('idle-viral');
    if (!el || !d) return;
    const block = (title, kick, tracks, key) => {
      if (!tracks || !tracks.length) return '';
      const ctx = UI.registerList(tracks.slice(0, 30), 'viral-' + key, title);
      return `<div class="viral-block">
          <div class="viral-head"><div><span class="kick">${kick}</span><b>${title}</b></div>
            <button class="more" data-act="open-viral" data-v="${key}">See all${ico('chev', 13)}</button></div>
          <div class="tracks${key === 'trend' ? ' builtin-liked' : ''}" data-list="${esc(ctx)}">${tracks.slice(0, 5).map((t, i) => UI.trackRow(t, { ctx, i })).join('')}</div>
        </div>`;
    };
    const html = block('Trending now', 'HOT RIGHT NOW', d.trending || [], 'trend')
      + block('Viral Bollywood', 'LATEST HINDI HITS', d.bollywood, 'bolly')
      + block('Viral Hollywood', 'GLOBAL CHART-TOPPERS', d.hollywood, 'holly');
    el.innerHTML = html || '<div class="search-hint">Could not load trending songs right now.</div>';
  }

  async function openViral(kind) {
    const key = kind === 'trend' ? 'trending' : (kind === 'holly' ? 'hollywood' : 'bollywood');
    const title = key === 'trending' ? 'Trending now' : (key === 'bollywood' ? 'Viral Bollywood' : 'Viral Hollywood');
    let list = viralIdleData ? viralIdleData[key] : null;
    if (!list || !list.length) {
      try {
        if (key === 'trending') { const d = await API.get('/api/trending', null, { timeout: 20000 }); list = (d && d.tracks) || []; }
        else { const d = await API.get('/api/viral', null, { timeout: 20000 }); viralIdleData = Object.assign({ at: Date.now() }, viralIdleData || {}, { bollywood: d.bollywood || [], hollywood: d.hollywood || [] }); list = viralIdleData[key]; }
      } catch (e) { list = []; }
    }
    list = list || [];
    if (!list.length) { UI.toast('Could not load trending songs', 'sad'); return; }
    const ctx = UI.registerList(list, 'viral-full', title);
    const html = `${detailTop(title)}
      ${listHeroHtml({ kind: 'VIRAL NOW', title, sub: `${list.length} songs<span class="dot"> </span>${fmtTotal(list.reduce((a, t) => a + (U.durSecOf ? U.durSecOf(t) : (Number(t.duration_sec) || 0)), 0))}`, art: list[0].thumbnail, actions: actionsBtns() })}
      <div class="dsection"><div class="tracks" data-list="${esc(ctx)}">${list.map((t, i) => UI.trackRow(t, { ctx, i, num: i + 1 })).join('')}</div>
      <div class="dnote" style="padding-top:12px">Latest viral songs, refreshed every 5 hours — a fresh mix each window</div></div><div style="height:24px"></div>`;
    const vApi = openDetail({ title, html, onMount(inner) {
      inner.querySelector('[data-d-play]').addEventListener('click', () => Actions.playCtx(ctx, 0));
      inner.querySelector('[data-d-shuffle]').addEventListener('click', () => Actions.shuffleCtx(ctx));
    } });
    wireDurFix(vApi, list);
  }

  /* v3.1.3: recent searches stay in memory for the session — re-typing a query
     paints instantly while a quiet refresh runs; failures retry on their own. */
  const searchMem = new Map();
  function searchKey(q, scope) { return scope + '|' + String(q || '').trim().toLowerCase(); }
  function searchFetch(q, scope, ms) {
    return API.get('/api/search', { q, scope, limit: 25 }, { timeout: ms || 16000 });
  }
  async function runSearch(q) {
    const body = document.getElementById('search-body');
    if (!body) return;
    const seq = ++searchSeq;
    lastQuery = q;
    if (state.searchLyric) return runLyricSearch(q, seq);
    const scope = state.searchScope;
    const mkey = searchKey(q, scope);
    const hit = searchMem.get(mkey);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) {
      paintSearchResults(q, scope, hit.data, body);
      try {
        const fresh = await searchFetch(q, scope, 9000);
        if (seq === searchSeq && fresh) { searchMem.set(mkey, { at: Date.now(), data: fresh }); paintSearchResults(q, scope, fresh, body); }
      } catch (e) {}
      return;
    }
    body.innerHTML = skeletonRows(6);
    try {
      let d = null, lastErr = null;
      for (let attempt = 0; attempt < 2 && !d; attempt++) {
        try { d = await searchFetch(q, scope, attempt === 0 ? 14000 : 20000); }
        catch (e) { lastErr = e; if (attempt === 0) await new Promise((r) => setTimeout(r, 450)); }
      }
      if (!d) throw lastErr || new Error('Search failed');
      if (seq !== searchSeq) return;
      searchMem.set(mkey, { at: Date.now(), data: d });
      if (searchMem.size > 40) searchMem.delete(searchMem.keys().next().value);
      paintSearchResults(q, scope, d, body);
    } catch (e) {
      if (seq !== searchSeq) return;
      body.innerHTML = emptyState('wifi', 'Search failed', (e && e.message) || 'The network did not answer.', 'Retry', '');
      const btn = body.querySelector('.empty .btn');
      if (btn) btn.addEventListener('click', () => runSearch(q));
      updateOfflineSlots();
    }
  }
  function paintSearchResults(q, scope, d, body) {
    body = body || document.getElementById('search-body');
    if (!body) return;
    {
      let html = '';
      if (scope === 'songs' || scope === 'videos') {
        /* v2.8.6: search results arrive with the same upload repeated under
           different ids (official + topic + auto-generated) — keep the first
           copy of each video id and each normalised title+artist pair. */
        const rawTracks = d.tracks || [];
        const seenIds = new Set(), seenKeys = new Set(), tracks = [];
        const normKey = (s) => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ').trim();
        for (const t of rawTracks) {
          const id = String((t && (t.video_id || t.videoId)) || '');
          const key = normKey(t && t.title) + '|' + normKey(t && String(t.artist || '').split(',')[0]);
          if (id && seenIds.has(id)) continue;
          if (key !== '|' && seenKeys.has(key)) continue;
          if (id) seenIds.add(id);
          if (key !== '|') seenKeys.add(key);
          tracks.push(t);
        }
        if (!tracks.length) {
          html = emptyState('search', 'No results', `Nothing matched "${q}". Try a different spelling, or paste a YouTube link.`);
        } else {
          const ctx = UI.registerList(tracks, 'search', `Search · ${q}`);
          html = `<div class="result-head"><h3>${scope === 'videos' ? 'Videos' : 'Top results'}</h3><span>${tracks.length} tracks</span></div>
            <div style="display:flex;gap:8px;margin:2px 0 8px"><button class="btn btn-primary btn-sm" data-ctx="${esc(ctx)}" data-i="0" data-play-ctx>${ico('play', 15)} Play all</button><button class="btn btn-glass btn-sm" data-shuffle-ctx="${esc(ctx)}">${ico('shuffle', 15)} Shuffle</button></div>
            ${UI.tracksHtml(tracks, { ctx })}`;
        }
      } else if (scope === 'albums') {
        const albums = d.albums || [];
        html = albums.length
          ? `<div class="result-head"><h3>Albums</h3><span>${albums.length} results</span></div><div class="grid2">${albums.map((a) => albumCard(a, 'open-album', 'gcard')).join('')}</div>`
          : emptyState('search', 'No albums', `No albums matched "${q}".`);
      } else {
        const artists = d.artists || [];
        html = artists.length
          ? `<div class="result-head"><h3>Artists</h3><span>${artists.length} results</span></div><div class="rail" style="margin-left:-6px">${artists.map((a, i) => artistCard(a, i)).join('')}</div>`
          : emptyState('search', 'No artists', `No artists matched "${q}".`);
      }
      body.innerHTML = html;
      resolveCardCtx(body);
    }
  }

  async function runLyricSearch(q, seq) {
    const body = document.getElementById('search-body');
    body.innerHTML = skeletonRows(5);
    try {
      const d = await API.get('/api/lyricsearch', { q }, { timeout: 25000 });
      if (seq !== searchSeq) return;
      const hits = d.hits || [];
      if (!hits.length) { body.innerHTML = emptyState('lyrics', 'No lyric match', `We couldn't find lyrics like "${q}". Try a more distinctive line.`); return; }
      body.innerHTML = `<div class="result-head"><h3>Lyric matches</h3><span>${hits.length} found</span></div>
        <div style="display:flex;flex-direction:column;gap:2px;margin:0 -8px">${hits.map((h, i) => `<div class="lyr-hit" role="button" tabindex="0" data-lyric-hit="${i}"><span class="lh-line clamp2">“${esc(h.line)}”</span><span class="lh-src"><b>${esc(h.title)}</b> — ${esc(h.artist)}</span></div>`).join('')}</div>`;
      body.querySelectorAll('[data-lyric-hit]').forEach((el) => el.addEventListener('click', () => {
        const h = hits[Number(el.dataset.lyricHit)];
        if (h) Actions.playLyricHit(h);
      }));
    } catch (e) {
      if (seq !== searchSeq) return;
      body.innerHTML = emptyState('wifi', 'Lyric search failed', (e && e.message) || 'Network did not answer.');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     LIBRARY
     ═══════════════════════════════════════════════════════════════ */
  function statTime(sec) {
    sec = Math.max(0, Number(sec) || 0);
    if (sec <= 0) return '0 min';
    if (sec < 60) return Math.max(1, Math.round(sec)) + ' sec';
    return fmtTotal(sec);
  }

  function renderLibraryShell(c) {
    c.innerHTML = `<div class="page lib-page">
      ${topbarHtml()}
      <div class="lib-head">
        <div class="lib-title"><h1>Your Library</h1></div>
        <div class="lib-actions">
          <button class="lib-add-sp tap" type="button" data-act="open-spotify" aria-label="Add playlists from Spotify" title="Add playlists from Spotify">${ico('spotify', 17)}<span>Add playlists</span></button>
        </div>
      </div>
      <div id="offline-slot">${offlineBar()}</div>
      <div class="lib-tabs"><div class="seg" id="lib-seg">
        <button data-lt="playlists">Playlists</button>
        <button data-lt="liked">Liked</button>
        <button data-lt="history">History</button>
        <button data-lt="stats">Stats</button>
      </div></div>
      <div id="lib-body" style="margin-top:14px"></div>
    </div>`;
    const seg = document.getElementById('lib-seg');
    seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      state.libTab = b.dataset.lt;
      state.libArrange = false;
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      renderLibraryBody();
      U.haptic(5);
    }));
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.lt === state.libTab));
    renderLibraryBody();
  }

  function mosaicCover(p) {
    if (p && p.cover) return `<div class="pl-art one pl-has-cover"><img src="${esc(p.cover)}" alt="" loading="lazy" onerror="this.style.opacity='0'"></div>`;
    const arts = (p.tracks || []).map((t) => artUrl(t.thumbnail, 200)).filter(Boolean).slice(0, 4);
    if (!arts.length) return `<div class="pl-art"><div class="pl-cover-empty">${ico('music', 34)}</div></div>`;
    if (arts.length < 4) return `<div class="pl-art one">${arts.map((a) => `<img src="${esc(a)}" alt="" loading="lazy" onerror="this.style.opacity='0'">`).join('')}</div>`;
    return `<div class="pl-art">${arts.map((a) => `<img src="${esc(a)}" alt="" loading="lazy" onerror="this.style.opacity='0'">`).join('')}</div>`;
  }

  function renderLibraryBody() {
    const body = document.getElementById('lib-body');
    if (!body) return;
    const tab = state.libTab;
    let html = '';

    if (tab === 'playlists') {
      const pls = L.playlistsAll();
      const favs = L.favs();
      const dlMap = L.downloadsAll();
      const dlIds = Object.keys(dlMap);
      const dlTracks = dlIds.map((id) => {
        const d = dlMap[id] || {};
        return d.track || { video_id: id, title: (d.name || 'Track').replace(/\.[a-z0-9]+$/i, ''), artist: 'Downloaded', duration: '', duration_sec: Number(d.dur) || 0, thumbnail: '', kind: 'song' };
      }).filter((t) => t && t.video_id);

      const view = L.pref('libView') === 'list' ? 'list' : 'grid';
      const arrange = !!state.libArrange && pls.length > 1;
      const special = (kind, title, meta, count, icon, cls) => {
        return `<button class="lib-special ${cls}" data-act="open-builtin-playlist" data-kind="${kind}" aria-label="${esc(title)}">
          <span class="lib-special-art">${ico(icon, 21)}</span>
          <span class="lib-special-txt"><b class="ellip">${esc(title)}</b><small class="ellip">${meta}</small></span>
          <span class="lib-special-count">${count}</span>
          <span class="lib-special-go">${ico('chev', 15)}</span>
        </button>`;
      };
      html += `<div class="lib-sec-head lib-pl-head">
          <div><span class="kick">YOUR COLLECTION</span><h2>Your playlists</h2></div>
          <div class="lib-pl-tools">
            ${pls.length > 1 ? `<button class="lib-tool tap ${arrange ? 'on' : ''}" data-act="toggle-lib-arrange" aria-label="${arrange ? 'Done arranging' : 'Arrange playlists'}" aria-pressed="${arrange ? 'true' : 'false'}" title="${arrange ? 'Done' : 'Arrange'}">${ico(arrange ? 'check' : 'sort', 17)}<span>${arrange ? 'Done' : 'Arrange'}</span></button>` : ''}
            <button class="lib-tool tap icon-only" data-act="toggle-lib-view" aria-label="${view === 'grid' ? 'Show as list' : 'Show as grid'}" title="${view === 'grid' ? 'List view' : 'Grid view'}">${ico(view === 'grid' ? 'list' : 'grid', 18)}</button>
            <button class="lib-plus tap" data-act="new-playlist" aria-label="New playlist" title="New playlist">${ico('plus', 21)}</button>
          </div>
        </div>`;

      if (!pls.length) {
        html += `<div class="lib-empty-pl"><div class="ic">${ico('music', 30)}</div><b>No playlists yet</b><span>Tap <b>+</b> to create one with a name, cover, and description.</span></div>`;
      } else if (view === 'list') {
        html += `<div class="pl-list ${arrange ? 'arranging' : ''}">` + pls.map((p, idx) => `
          <div class="pl-row ${arrange ? 'arranging' : ''}" data-plid="${esc(p.id)}" style="--i:${idx}">
            ${arrange ? `<button class="pl-move" data-act="move-playlist" data-id="${esc(p.id)}" data-dir="-1" aria-label="Move up" ${idx === 0 ? 'disabled' : ''}>${ico('up', 15)}</button>` : ''}
            <button class="pl-row-main" data-act="open-local-playlist" data-id="${esc(p.id)}">
              ${mosaicCover(p)}
              <span class="pl-row-body"><span class="pl-name ellip">${esc(p.name)}</span><span class="pl-meta ellip" data-dur-pl="${esc(p.id)}">${U.plural(p.tracks.length, 'track')} &middot; ${fmtTotal(L.playlistDuration(p))}</span>${p.desc ? `<span class="pl-desc ellip">${esc(p.desc)}</span>` : ''}</span>
              ${arrange ? '' : `<span class="pl-row-go">${ico('chev', 16)}</span>`}
            </button>
            ${arrange ? `<button class="pl-move" data-act="move-playlist" data-id="${esc(p.id)}" data-dir="1" aria-label="Move down" ${idx === pls.length - 1 ? 'disabled' : ''}>${ico('down2', 15)}</button>` : ''}
          </div>`).join('') + `</div>`;
      } else {
        html += `<div class="grid2 lib-pl-grid ${arrange ? 'arranging' : ''}">` + pls.map((p, idx) => `
          <div class="pl-item ${arrange ? 'arranging' : ''}" data-plid="${esc(p.id)}" style="--i:${idx}">
            ${arrange ? `<button class="pl-move pl-move-up" data-act="move-playlist" data-id="${esc(p.id)}" data-dir="-1" aria-label="Move up" ${idx === 0 ? 'disabled' : ''}>${ico('up', 15)}</button>` : ''}
            <button class="pl-card" data-act="open-local-playlist" data-id="${esc(p.id)}">
              ${mosaicCover(p)}
              <div class="pl-body"><div class="pl-name ellip">${esc(p.name)}</div><div class="pl-meta ellip" data-dur-pl="${esc(p.id)}">${U.plural(p.tracks.length, 'track')} &middot; ${fmtTotal(L.playlistDuration(p))}</div>${p.desc ? `<div class="pl-desc ellip">${esc(p.desc)}</div>` : ''}</div>
            </button>
            ${arrange ? `<button class="pl-move pl-move-down" data-act="move-playlist" data-id="${esc(p.id)}" data-dir="1" aria-label="Move down" ${idx === pls.length - 1 ? 'disabled' : ''}>${ico('down2', 15)}</button>` : ''}
          </div>`).join('') + `</div>`;
      }
      html += `<div class="search-hint lib-tip">${arrange ? 'Tap the arrows to reorder your playlists. Tap Done when finished.' : pls.length ? 'Long-press a playlist to edit its name, cover or description. Use the list button to switch layout.' : ''}</div>
      <div class="lib-highlight">
        <div class="lib-hl-head"><span class="kick">ON THIS DEVICE</span><span class="lib-hl-note">Always with you, even offline</span></div>
        <div class="lib-specials">
          ${special('liked', 'Liked Songs', 'Your favourites', favs.length, 'heartFill', 'is-liked')}
          ${special('downloads', 'Downloaded Songs', 'Plays offline', dlTracks.length, 'download', 'is-downloads')}
        </div>
      </div>
      ${window.Extras && Extras.smartCount ? `<div class="lib-smart" data-smart-strip>
        <div class="lib-hl-head"><span class="kick">SMART PLAYLISTS</span><span class="lib-hl-note">Updates itself as you listen</span></div>
        <div class="smart-row">
          ${[['most-played', 'flame', 'Most Played'], ['never-played', 'moon', 'Never Played'], ['added-month', 'bolt', 'New This Month']].map(([k, ic, lb]) => `<button class="smart-pill glass tap" data-act="open-smart" data-kind="${k}"><span class="sp-ic">${ico(ic, 16)}</span><span class="sp-tx"><b class="ellip">${esc(lb)}</b><small>${Extras.smartCount(k)} songs</small></span><span class="sp-go">${ico('chev', 13)}</span></button>`).join('')}
        </div>
      </div>` : ''}`;

      const sAlb = L.savedAll('albums'), sArt = L.savedAll('artists');
      if (sAlb.length) {
        html += `<div class="sec"><div class="lib-sec-head" style="margin-top:16px"><div><span class="kick">SAVED</span><h2 style="font-size:17px">Albums</h2></div></div>
          <div class="rail">${sAlb.map((a) => `<div class="card" role="button" tabindex="0" data-act="open-album" data-id="${esc(a.id)}" data-title="${esc(a.title || '')}" data-artist="${esc(a.artist || '')}" data-thumb="${esc(a.thumb || '')}">${artBox({ thumbnail: a.thumb }, `<span class="card-play">${ico('play', 17)}</span>`)}<div class="t clamp2">${esc(a.title || 'Album')}</div><div class="s ellip">${esc(a.artist || 'Album')}</div></div>`).join('')}</div></div>`;
      }
      if (sArt.length) {
        html += `<div class="sec"><div class="lib-sec-head" style="margin-top:14px"><div><span class="kick">SAVED</span><h2 style="font-size:17px">Artists</h2></div></div>
          <div class="rail">${sArt.map((a) => `<div class="card artist-card" role="button" tabindex="0" data-act="open-artist" data-id="${esc(a.id || '')}" data-name="${esc(a.name || 'Artist')}" data-thumb="${esc(a.thumb || '')}">${artBox({ thumbnail: a.thumb }, '')}<div class="t clamp2" style="text-align:center">${esc(a.name || 'Artist')}</div><div class="s ellip" style="text-align:center">Artist</div></div>`).join('')}</div></div>`;
      }
    }
    else if (tab === 'liked') {
      const rawFavs = L.favs();
      if (!rawFavs.length) {
        html = emptyState('heart', 'No liked songs yet', 'Tap the heart in the player or a song\'s ⋯ menu and your favourites will gather here.', 'Find something to love', 'data-act="focus-search"');
      } else {
        const favs = window.Extras && Extras.applyListSort ? Extras.applyListSort(rawFavs) : rawFavs;
        const ctx = UI.registerList(favs, 'favs', 'Liked Songs');
        html = `${window.Extras && Extras.listToolsHtml ? Extras.listToolsHtml() : ''}<div style="display:flex;gap:8px;margin:2px 0 12px">
            <button class="btn btn-primary btn-sm" data-ctx="${esc(ctx)}" data-i="0" data-play-ctx>${ico('play', 15)} Play all</button>
            <button class="btn btn-glass btn-sm" data-shuffle-ctx="${esc(ctx)}">${ico('shuffle', 15)} Shuffle</button>
            <span style="flex:1"></span>
            <span class="val" style="font-size:12px;color:var(--faint);align-self:center">${favs.length} songs${(L.pref && L.pref('libSort')) ? ' · ' + fmtTotal(favs.reduce((a, t) => a + (U.durSecOf ? U.durSecOf(t) : 0), 0)) : ''}</span>
          </div>${UI.tracksHtml(favs, { ctx })}`;
      }
    }

    else if (tab === 'history') {
      const hist = L.hist();
      if (!hist.length) {
        html = emptyState('clock', 'Nothing played yet', 'Every song you play gets logged here — a private, on-device listening diary.', 'Start listening', 'data-act="goto-home"');
      } else {
        const recent = L.recentTracks(60);
        const rctx = UI.registerList(recent, 'histrecent', 'Recently played');
        html = `<div style="display:flex;gap:8px;margin:2px 0 4px">
            <button class="btn btn-primary btn-sm" data-ctx="${esc(rctx)}" data-i="0" data-play-ctx>${ico('play', 15)} Play recent</button>
            <button class="btn btn-glass btn-sm" data-shuffle-ctx="${esc(rctx)}">${ico('shuffle', 15)} Shuffle</button>
            <span style="flex:1"></span>
            <button class="btn btn-glass btn-sm" data-act="clear-history">Clear</button>
          </div>`;
        L.historyByDay().forEach((g) => {
          const tracks = g.entries.map((e) => e.t);
          const plays = g.entries.map((e) => Number(e.plays) || 1);
          const ctx = UI.registerList(tracks, 'hist', g.label);
          const sub = (t, i) => (plays[i] > 1 ? ' · played ' + plays[i] + '×' : '');
          html += `<div class="group-label">${esc(g.label)} <span style="opacity:.6;letter-spacing:.06em"> · ${g.entries.length}</span></div>${UI.tracksHtml(tracks, { ctx, sub })}`;
        });
      }
    }

    else if (tab === 'stats') {
      const s = L.stats();
      const maxD = Math.max(1, ...s.days.map((d) => d.count));
      const rc = L.recap ? L.recap() : null;
      if (rc) html += `<div class="sec"><button class="act-row yr-banner" data-act="open-recap">
          <span class="act-ico">${ico('chart', 20)}</span>
          <span class="act-txt"><b>Your Year · ${esc(rc.monthLabel)} ${rc.year}</b><span>${rc.minutes} min this month &middot; ${rc.yearMinutes} min this year${(rc.artists && rc.artists[0]) ? ' &middot; top artist ' + esc(rc.artists[0].name) : ''}</span></span>
          <span class="chev">${ico('chev', 17)}</span>
        </button></div>`;
      html += `<div class="stat-grid">
        <div class="stat-card glass"><span class="ic">${ico('clock', 20)}</span><div class="v accent-text" data-stat="secs">${statTime(s.totalSecs)}</div><div class="l">Listening time</div></div>
        <div class="stat-card glass"><span class="ic">${ico('wave', 20)}</span><div class="v">${fmtCount(s.total)}</div><div class="l">Songs played</div></div>
        <div class="stat-card glass"><span class="ic">${ico('artist', 20)}</span><div class="v">${s.artists}</div><div class="l">Artists explored</div></div>
        <div class="stat-card glass"><span class="ic">${ico('fire', 20)}</span><div class="v">${s.today}</div><div class="l">Played today</div></div>
      </div>`;
      html += `<div class="sec"><div class="glass" style="border-radius:24px;padding:14px 14px 8px">
          <div class="sec-head" style="padding:0 4px 4px"><div><span class="kick">LAST 7 DAYS</span><h2 style="font-size:16px">Your listening week</h2></div><span style="font-size:11.5px;color:var(--faint)">${s.week} plays</span></div>
          <div class="bars">${s.days.map((d, i) => `<div class="b ${d.today ? 'today' : ''}"><i style="height:${Math.max(5, Math.round((d.count / maxD) * 76))}px;animation-delay:${i * 55}ms"></i><em>${d.label}</em></div>`).join('')}</div>
        </div></div>`;
      const top = L.topTracks(10);
      if (top.length) {
        const tracks = top.map((x) => x.track);
        const ctx = UI.registerList(tracks, 'top', 'Top tracks');
        html += `<div class="sec">${secHead('ON REPEAT', 'Top tracks')}<div class="tracks">${top.map((x, i) => `<button class="mini-rank" data-ctx="${esc(ctx)}" data-i="${i}" data-vid="${esc(x.track.video_id)}">
            <span class="rk ${i < 3 ? 'top' : ''}">${i + 1}</span>
            <span class="mr-art"><img src="${esc(artUrl(x.track.thumbnail, 150))}" alt="" loading="lazy" onerror="this.style.opacity='0'"></span>
            <span class="mr-meta"><span class="mr-t ellip">${esc(x.track.title)}</span><span class="mr-s ellip">${esc(x.track.artist)}</span></span>
            <span class="mr-n">${x.plays}×</span>
          </button>`).join('')}</div></div>`;
      }
      const artists = L.topArtists(10);
      if (artists.length) {
        html += `<div class="sec">${secHead('MOST PLAYED', 'Top artists')}<div class="rail">${artists.map((a) => `
          <div class="card acard" role="button" tabindex="0" data-act="open-artist-name" data-name="${esc(a.artist)}">
            ${artBox(a.track, `<span class="card-play">${ico('play', 15)}</span>`)}
            <div class="t ellip">${esc(a.artist)}</div><div class="s">${a.plays} play${a.plays === 1 ? '' : 's'}</div>
          </div>`).join('')}</div></div>`;
      }
      if (!s.total) html += `<div class="search-hint" style="text-align:center;padding-top:8px">Play something and your listening story starts here. Stats never leave this device.</div>`;
    }

    body.innerHTML = html;
    resolveCardCtx(body);
    if (tab === 'playlists') {
      try {
        const els = Array.from(body.querySelectorAll('[data-dur-pl]'));
        const seenP = {};
        for (const el of els) {
          const p = L.getPlaylist(el.dataset.durPl);
          if (!p || seenP[p.id]) continue; seenP[p.id] = 1;
          U.backfillDurations(p.tracks, () => {
            body.querySelectorAll('[data-dur-pl="' + (p.id || '').replace(/"/g, '') + '"]').forEach((x) => {
              x.textContent = U.plural(p.tracks.length, 'track') + ' · ' + fmtTotal(L.playlistDuration(p));
              if (window.CSS && CSS.escape) {} 
            });
          }).catch(() => {});
        }
      } catch (e) {}
    }
    if (window.Extras && Extras.bindListTools) {
      try { Extras.bindListTools(body, () => { try { renderLibraryBody(); } catch (e) {} }); } catch (e) {}
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     DETAIL VIEW (pushed pages)
     ═══════════════════════════════════════════════════════════════ */
  let detailLayer = null;
  let detailScrollHandler = null;
  let detailCleanup = [];

  function detailTop(title) {
    return `<div class="dtop">
      <button class="icon-btn" data-detail-back aria-label="Back">${ico('back', 20)}</button>
      <div class="dtitle ellip">${esc(title || '')}</div>
      <button class="icon-btn" data-detail-more aria-label="More">${ico('dots', 20)}</button>
    </div>`;
  }

  function openDetail(opts) {
    const dv = document.getElementById('detail-view');
    if (!dv) return null;
    // swapping from another detail page keeps the same history entry
    const replacing = !!detailLayer;
    if (detailLayer) {
      const old = detailLayer;
      detailLayer = null;
      old.close(true);
    }

    const o = Object.assign({ title: '', html: '', onMount: null, onClose: null }, opts || {});
    dv.innerHTML = `<div class="d-bg"><i></i><i></i></div><div class="d-inner">${o.html}</div>`;
    dv.scrollTop = 0;
    dv.classList.remove('stuck');
    /* v3.1.11: artist/playlist pages opened from Social must sit ABOVE Social's root. */
    if (window.__s2ArtistOpen) { dv.classList.add('over-social'); window.__s2ArtistOpen = false; }
    else dv.classList.remove('over-social');
    dv.classList.add('open');
    dv.setAttribute('aria-hidden', 'false');
    const inner = dv.querySelector('.d-inner');
    const titleEl = dv.querySelector('.dtitle');

    const onScroll = U.rafThrottle(() => {
      const top = dv.scrollTop;
      dv.classList.toggle('stuck', top > 210);
    });
    dv.addEventListener('scroll', onScroll, { passive: true });
    detailScrollHandler = () => dv.removeEventListener('scroll', onScroll);

    const api = {
      el: dv, inner,
      setTitle(t) { if (titleEl) titleEl.textContent = t || ''; },
      setTracks(tracks) { api.tracks = tracks; },
      tracks: [],
    };

    let closed = false;
    const layer = {
      close(fromPop) {
        if (closed) return;
        closed = true;
        dv.classList.remove('open');
        dv.classList.remove('over-social');
        dv.setAttribute('aria-hidden', 'true');
        if (detailScrollHandler) { detailScrollHandler(); detailScrollHandler = null; }
        detailCleanup.forEach((fn) => { try { fn(); } catch (e) {} });
        detailCleanup = [];
        if (detailLayer === layer) detailLayer = null;
        delete dv.dataset.localPl;
        if (o.onClose) { try { o.onClose(); } catch (e) {} }
        setTimeout(() => { if (!dv.classList.contains('open')) dv.innerHTML = ''; }, 600);
      },
    };
    detailLayer = layer;
    if (replacing) UI.replaceTop(layer); else UI.pushLayer(layer);
    if (o.onMount) { try { o.onMount(inner, api); } catch (e) { console.error(e); } }
    return api;
  }

  function closeDetail() { if (detailLayer) UI.closeLayer(detailLayer); }
  function dismissDetail() {
    const layer = detailLayer;
    if (!layer) return false;
    detailLayer = null;
    UI.dropLayer(layer);
    return true;
  }

  function detailBackHandler(e) {
    const dv = e.currentTarget;
    const back = e.target.closest('[data-detail-back]');
    if (back) { e.stopPropagation(); closeDetail(); }
  }

  /* generic track-list detail page (shelf, chart, playlist, station, local playlist…) */
  function listHeroHtml(o) {
    const art = o.art
      ? `<div class="dcover ${o.round ? 'round' : ''} ${o.small ? 'sm' : ''}">${o.artFallback ? `<div class="art-fallback"></div>` : ''}<img src="${esc(artUrl(o.art, 640))}" alt="" onerror="this.style.opacity='0'"></div>`
      : `<div class="dcover ${o.round ? 'round' : ''}">${o.icon ? `<div class="art-fallback" style="display:grid;place-items:center;color:#fff">${ico(o.icon, 64)}</div>` : ''}</div>`;
    return `<div class="dhero">
      ${art}
      ${o.kind ? `<div class="dkind">${esc(o.kind)}</div>` : ''}
      <h1>${esc(o.title || '')}</h1>
      <div class="dsub">${o.sub || ''}</div>
      ${o.desc ? `<div class="ddesc" data-desc>${esc(o.desc)}</div>${o.desc.length > 110 ? `<button class="dmore" data-desc-toggle>Read more</button>` : ''}` : ''}
      <div class="dactions">${o.actions || ''}</div>
    </div>`;
  }

  /* v3.3.3: resolve missing track lengths for an open detail page and refresh
     the hero total in place as each real duration lands. */
  function wireDurFix(api, tracks) {
    if (!window.U || !U.backfillDurations || !api || !api.inner || !Array.isArray(tracks) || !tracks.length) return;
    const inner = api.inner;
    const sumSec = () => tracks.reduce((a, t) => a + (U.durSecOf ? U.durSecOf(t) : (Number(t.duration_sec) || 0)), 0);
    const oldStr = fmtTotal(sumSec());
    let base = oldStr, changed = false;
    if (tracks.some((t) => t && t.video_id && !U.durSecOf(t))) {
      let hit = false;
      for (const t of tracks) {
        if (!t || U.durSecOf(t) > 0) continue;
        const c = U.durCached && U.durCached(t.video_id);
        if (c > 0) { t.duration_sec = c; if (!t.duration || t.duration === '0:00') t.duration = U.fmtTime(c); hit = true; }
      }
      if (hit) {
        const pre = fmtTotal(sumSec());
        if (pre !== oldStr) { inner.querySelectorAll('.dsub').forEach((el) => { if (el.innerHTML.indexOf(oldStr) >= 0) el.innerHTML = el.innerHTML.split(oldStr).join(pre); }); base = pre; }
      }
    }
    U.backfillDurations(tracks, () => {
      const now = fmtTotal(sumSec());
      if (now === base && !changed) return;
      changed = true;
      inner.querySelectorAll('.dsub').forEach((el) => {
        if (el.innerHTML.indexOf(base) >= 0) el.innerHTML = el.innerHTML.split(base).join(now);
        else if (el.innerHTML.indexOf(oldStr) >= 0) el.innerHTML = el.innerHTML.split(oldStr).join(now);
      });
    }).catch(() => {});
  }

  /* v2.8.3: in-playlist song search — filters the already-rendered rows, so
     playback indices (data-i) never shift and no network/file work happens. */
  const plSearchQ = new Map();
  function plSearchHtml() {
    return `<div class="plsearch" role="search">
      <span class="plsearch-ic">${ico('search', 17)}</span>
      <input class="plsearch-inp" type="search" maxlength="60" placeholder="Search songs in this playlist" aria-label="Search songs in this playlist" autocomplete="off" spellcheck="false" enterkeyhint="search">
      <button class="plsearch-x" type="button" aria-label="Clear search" hidden>${ico('x', 14)}</button>
      <span class="plsearch-count" aria-live="polite"></span>
    </div>
    <div class="plsearch-empty" hidden></div>`;
  }
  function plSearchReset(key) { if (key) plSearchQ.delete(key); }
  function bindPlSearch(scope, key) {
    const box = scope && scope.querySelector ? scope.querySelector('.plsearch') : null;
    if (!box) return;
    const inp = box.querySelector('.plsearch-inp');
    const xb = box.querySelector('.plsearch-x');
    const cnt = box.querySelector('.plsearch-count');
    const empty = scope.querySelector('.plsearch-empty');
    const body = box.parentElement;
    const rows = body ? Array.from(body.querySelectorAll('.trow')) : [];
    const apply = () => {
      const raw = String(inp.value || '');
      if (key) { if (raw) plSearchQ.set(key, raw); else plSearchQ.delete(key); }
      const q = raw.trim().toLowerCase();
      const toks = q ? q.split(/\s+/) : [];
      let shown = 0;
      for (const r of rows) {
        let ok = true;
        if (toks.length) {
          const txt = ((r.querySelector('.tt') || {}).textContent || '') + ' ' + ((r.querySelector('.ts') || {}).textContent || '');
          const low = txt.toLowerCase();
          for (const w of toks) { if (low.indexOf(w) < 0) { ok = false; break; } }
        }
        if (r.hidden === ok) r.hidden = !ok;
        if (ok) shown++;
      }
      if (xb) xb.hidden = !q;
      box.classList.toggle('has-q', !!q);
      if (cnt) cnt.textContent = q ? (shown + ' of ' + rows.length) : '';
      if (empty) {
        empty.hidden = !(q && shown === 0);
        if (q && shown === 0) empty.textContent = 'No songs in this playlist match "' + raw.trim() + '"';
      }
    };
    if (key && plSearchQ.get(key)) inp.value = plSearchQ.get(key);
    let raf = 0;
    inp.addEventListener('input', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; try { apply(); } catch (e) {} });
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); inp.value = ''; apply(); inp.blur(); }
      if (e.key === 'Enter') { e.preventDefault(); try { inp.blur(); } catch (er) {} }
    });
    if (xb) xb.addEventListener('click', () => { inp.value = ''; apply(); try { inp.focus(); } catch (e) {} });
    apply();
  }

  function listPageHtml(o, tracks) {
    const ctx = tracks && tracks.length ? UI.registerList(tracks, 'detail', o.title || 'Album') : '';
    const note = o.note ? `<div class="dnote">${esc(o.note)}</div>` : '';
    const body = tracks && tracks.length
      ? UI.tracksHtml(tracks, { ctx, numbered: o.numbered !== false })
      : emptyState(o.emptyIcon || 'music', o.emptyTitle || 'Nothing here yet', o.emptyText || 'Songs added to this collection will show up here.');
    return `${detailTop(o.title)}
      ${listHeroHtml(o)}
      <div class="dsection">${note}${body}</div>
      <div style="height:24px"></div>`;
  }

  function wireListDetail(inner, api, o) {
    const ctx = inner.querySelector('.tracks') ? inner.querySelector('.tracks').dataset.list : '';
    const tracks = ctx ? UI.listOf(ctx) : [];
    api.tracks = tracks;
    const play = inner.querySelector('[data-d-play]');
    if (play) play.addEventListener('click', () => { if (tracks.length) Actions.playCtx(ctx, 0); });
    const shuf = inner.querySelector('[data-d-shuffle]');
    if (shuf) shuf.addEventListener('click', () => { if (tracks.length) Actions.shuffleCtx(ctx); });
    const more = inner.querySelector('[data-detail-more]');
    if (more) more.addEventListener('click', () => o.onMore ? o.onMore(inner, api) : Actions.listMore(api, o));
    const desc = inner.querySelector('[data-desc]');
    const dt = inner.querySelector('[data-desc-toggle]');
    if (dt && desc) dt.addEventListener('click', () => { desc.classList.toggle('open'); dt.textContent = desc.classList.contains('open') ? 'Show less' : 'Read more'; });
    api.setTitle(o.title);
  }

  const dlListBtn = (attrs) => `<button class="btn btn-glass pl-ico-btn" type="button" data-act="download-list" ${attrs || ''} aria-label="Download playlist" title="Download playlist">${ico('download', 17)}</button>`;
  const actionsBtns = (opts) => {
    const o = opts || {};
    return `<button class="btn btn-primary shine" data-d-play>${ico('play', 17)} ${o.playLabel || 'Play'}</button>
      <button class="btn btn-glass" data-d-shuffle>${ico('shuffle', 17)} ${o.shuffleLabel || 'Shuffle'}</button>${o.dl === false ? '' : dlListBtn('')}`;
  };

  /* ── album ──────────────────────────────────────────────────── */
  async function openTrending() {
    const title = 'Trending songs';
    const html = `${detailTop(title)}
      ${listHeroHtml({ kind: 'TRENDING NOW', title, sub: 'Loading the charts...', icon: 'wave', actions: actionsBtns() })}
      <div class="dsection" id="d-body">${skeletonRows(10)}</div>
      <div style="height:24px"></div>`;
    const api = openDetail({
      title, html,
      onMount(inner, a) {
        const p = inner.querySelector('[data-d-play]'); if (p) p.addEventListener('click', () => { const t = inner.querySelector('.tracks'); if (t) Actions.playCtx(t.dataset.list, 0); });
        const sh = inner.querySelector('[data-d-shuffle]'); if (sh) sh.addEventListener('click', () => { const t = inner.querySelector('.tracks'); if (t) Actions.shuffleCtx(t.dataset.list); });
      },
    });
    try {
      const d = await API.get('/api/trending', null, { timeout: 16000 });
      const tracks = (d && d.tracks ? d.tracks : []).filter((t) => t && t.video_id);
      api.tracks = tracks;
      const body = api.inner.querySelector('#d-body');
      if (!body) return;
      if (!tracks.length) { body.innerHTML = emptyState('sad', 'No trending songs right now', 'The charts did not answer. Try again in a moment.', 'Retry', ''); const rb = body.querySelector('.empty .btn'); if (rb) rb.addEventListener('click', () => openTrending()); return; }
      const ctx = UI.registerList(tracks, 'trending-all', 'Trending songs');
      const hero = api.inner.querySelector('.dhero');
      if (hero) {
        const sub = hero.querySelector('.dsub');
        if (sub) sub.innerHTML = `${tracks.length} songs<span class="dot"> </span>${fmtTotal(tracks.reduce((a, t) => a + (U.durSecOf ? U.durSecOf(t) : 0), 0))}`;
        const cov = hero.querySelector('.dcover');
        if (cov && tracks[0].thumbnail) cov.innerHTML = `<img src="${esc(artUrl(tracks[0].thumbnail, 640))}" alt="" onerror="this.style.opacity='0'">`;
      }
      body.innerHTML = `<div class="tracks" data-list="${esc(ctx)}">${tracks.map((t, i) => UI.trackRow(t, { ctx, i, num: i + 1 })).join('')}</div><div class="dnote" style="padding-top:12px">Latest viral Bollywood + Hollywood + global charts, refreshed every 30 minutes</div>`;
      resolveCardCtx(api.inner);
      wireDurFix(api, tracks);
    } catch (e) {
      const body = api.inner && api.inner.querySelector('#d-body');
      if (body) {
        body.innerHTML = emptyState('wifi', 'Trending unavailable', (e && e.message) || 'Check your connection and try again.', 'Retry', '');
        const rb = body.querySelector('.empty .btn');
        if (rb) rb.addEventListener('click', () => { try { api.close && api.close(); } catch (er) {} openTrending(); });
      }
    }
  }

  /* ── built-in playlists: Liked Songs / Downloaded Songs ───── */
  function openBuiltinPlaylist(kind) {
    if (/^(most-played|never-played|added-month|downloaded-only)$/.test(kind) && window.Extras && Extras.openSmart) { Extras.openSmart(kind); return; }
    let tracks = [], title = 'Liked Songs', icon = 'heartFill', emptyT = 'No liked songs yet', emptyX = 'Tap the heart on any song - or use Like song from its menu - and it lands here.';
    if (kind === 'downloads') {
      title = 'Downloaded Songs'; icon = 'download'; emptyT = 'Nothing downloaded yet'; emptyX = 'Download songs from the menu to listen to them offline, with no internet.';
      const dl = L.downloadsAll();
      tracks = Object.keys(dl).map((id) => {
        const d = dl[id] || {};
        return d.track || { video_id: id, title: (d.name || 'Track').replace(/\.[a-z0-9]+$/i, ''), artist: 'Downloaded', duration: '', duration_sec: 0, thumbnail: '', kind: 'song' };
      }).filter((t) => t && t.video_id);
    } else {
      tracks = L.favs();
    }
    const rawTracks = tracks;
    if (window.Extras && Extras.applyListSort) tracks = Extras.applyListSort(tracks);
    const ctx = UI.registerList(tracks, 'builtin-' + kind, title);
    const firstArt = (tracks.find((t) => t && t.thumbnail) || {}).thumbnail || '';
    const html = `${detailTop(title)}
      ${listHeroHtml({ kind: kind === 'downloads' ? 'OFFLINE PLAYLIST' : 'PLAYLIST · ON THIS DEVICE', title, sub: `${tracks.length} songs<span class="dot"> </span>${fmtTotal(tracks.reduce((a, t) => a + (U.durSecOf ? U.durSecOf(t) : 0), 0))}`, art: firstArt, icon, actions: tracks.length ? actionsBtns() : '' })}
      ${window.Extras && Extras.listToolsHtml ? Extras.listToolsHtml() : ''}
      <div class="dsection">${tracks.length ? UI.tracksHtml(tracks, { ctx, numbered: true }) : emptyState(icon, emptyT, emptyX)}</div><div style="height:24px"></div>`;
    openDetail({
      title, html,
      onMount(inner, api) {
        api.tracks = tracks;
        wireDurFix(api, tracks);
        const p = inner.querySelector('[data-d-play]'); if (p) p.addEventListener('click', () => { if (tracks.length) Actions.playCtx(ctx, 0); });
        const sh = inner.querySelector('[data-d-shuffle]'); if (sh) sh.addEventListener('click', () => { if (tracks.length) Actions.shuffleCtx(ctx); });
        const more = inner.querySelector('[data-detail-more]'); if (more) more.addEventListener('click', () => Actions.listMore({ kind: 'builtin', title }, { kind: 'builtin', saveTracks: rawTracks, saveName: title }));
        if (window.Extras && Extras.bindListTools) Extras.bindListTools(inner, () => openBuiltinPlaylist(kind));
        resolveCardCtx(inner);
      },
    });
  }

  async function openAlbum(browseId, meta) {
    const m = meta || {};
    const html = `${detailTop(m.title || 'Album')}
      ${listHeroHtml({ kind: 'ALBUM', title: m.title || 'Album', sub: esc(m.artist || ''), art: m.thumb, actions: `${actionsBtns()}<button class="btn btn-glass" data-save-album aria-label="Add album to library">${ico('plus', 17)} Library</button><button class="btn btn-glass" data-add-pl-album aria-label="Add album to playlist">${ico('plus', 17)} Playlist</button>` })}
      <div class="dsection" id="d-body">${skeletonRows(7)}</div>`;
    const api = openDetail({
      title: m.title || 'Album', html,
      onMount(inner, a) {
        inner.querySelector('[data-detail-more]').addEventListener('click', () => Actions.listMore(a, { kind: 'album' }));
        const sb = inner.querySelector('[data-save-album]');
        if (sb) {
          const paint = () => { const on = L.isSaved('albums', browseId); sb.innerHTML = `${ico(on ? 'check' : 'plus', 17)} ${on ? 'In Library' : 'Library'}`; sb.classList.toggle('accent-on', on); };
          paint();
          sb.addEventListener('click', () => {
            const on = L.isSaved('albums', browseId);
            if (on) L.removeSaved('albums', browseId); else L.addSaved('albums', { id: browseId, title: m.title || 'Album', artist: m.artist || '', thumb: m.thumb || (a._thumb || '') });
            paint(); UI.toast(on ? 'Removed from library' : 'Album added to library', on ? 'trash' : 'check');
          });
        }
        const apl = inner.querySelector('[data-add-pl-album]');
        if (apl) apl.addEventListener('click', () => { if (a.tracks && a.tracks.length) Sheets.addTracksToPlaylist(a.tracks, m.title || 'Album'); else UI.toast('Album is still loading', 'clock'); });
      },
    });
    try {
      const d = await API.get('/api/album', { id: browseId }, { timeout: 30000 });
      if (!detailLayer || !document.body.contains(api.el) || !api.el.classList.contains('open')) {/* noop */}
      const body = api.inner.querySelector('#d-body');
      if (!body) return;
      if (d.error || !d.tracks) { body.innerHTML = emptyState('sad', 'Album unavailable', 'The catalogue did not return this album.'); return; }
      const alb = d.album || {};
      const tracks = d.tracks;
      const athumb = alb.thumbnail || m.thumb || (tracks[0] && tracks[0].thumbnail) || '';
      for (const t of tracks) if (t && !t.thumbnail) t.thumbnail = athumb;
      const ctx = UI.registerList(tracks, 'album', alb.title || m.title || 'Album');
      api.tracks = tracks;
      const hero = api.inner.querySelector('.dhero');
      if (hero) {
        hero.querySelector('h1').textContent = alb.title || m.title || 'Album';
        const sub = hero.querySelector('.dsub');
        if (sub) sub.innerHTML = `<b>${esc(alb.artist || m.artist || '')}</b>${alb.year ? `<span class="dot">•</span>${esc(alb.year)}` : ''}<span class="dot">•</span>${tracks.length} songs<span class="dot">•</span>${fmtTotal(tracks.reduce((s, t) => s + (U.durSecOf ? U.durSecOf(t) : 0), 0))}`;
        api.setTitle(alb.title || m.title || 'Album');
        const p = hero.querySelector('[data-d-play]'); if (p) p.addEventListener('click', () => Actions.playCtx(ctx, 0));
        const s = hero.querySelector('[data-d-shuffle]'); if (s) s.addEventListener('click', () => Actions.shuffleCtx(ctx));
        if (athumb) {
          const cover = hero.querySelector('.dcover');
          if (cover) {
            let img = cover.querySelector('img');
            if (!img) { img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.opacity = '0'; }); cover.appendChild(img); }
            img.src = artUrl(athumb, 640);
          }
          const sb2 = hero.querySelector('[data-save-album]'); if (sb2) sb2.dataset.thumb = artUrl(athumb, 640);
          api._thumb = athumb;
        }
      }
      body.innerHTML = `<div class="tracks" data-list="${esc(ctx)}">${tracks.map((t, i) => UI.trackRow(t, { ctx, i, num: i + 1, sub: '' })).join('')}</div><div class="dnote" style="padding-top:12px">Released ${alb.year ? esc(alb.year) + ' · ' : ''}streamed from YouTube Music</div>`;
      resolveCardCtx(api.inner);
    } catch (e) {
      const body = api.inner && api.inner.querySelector('#d-body');
      if (body) body.innerHTML = emptyState('wifi', 'Could not load album', (e && e.message) || '', 'Retry', '');
    }
  }

  /* ── artist ─────────────────────────────────────────────────── */
  async function openArtist(channelId, meta) {
    const m = meta || {};
    if (!m.thumb && m.name) m.thumb = cachedArtistThumb(m.name);
    const html = `${detailTop(m.name || 'Artist')}
      ${listHeroHtml({ kind: 'ARTIST', title: m.name || 'Artist', sub: '', art: m.thumb, round: true, actions: `<button class="btn btn-primary shine" data-d-play>${ico('play', 17)} Play top songs</button><button class="btn btn-glass" data-d-shuffle>${ico('shuffle', 17)} Shuffle</button><button class="btn btn-glass sub-btn" type="button" data-sub-artist aria-pressed="false" aria-label="Subscribe to this artist"><i class="sub-btn-ic">${ico('bell', 17)}</i><span data-sub-label>Subscribe</span></button><button class="btn btn-glass" data-save-artist aria-label="Add artist to library">${ico('plus', 17)} Library</button><button class="btn btn-glass" data-add-pl-artist aria-label="Add artist to playlist">${ico('plus', 17)} Playlist</button>` })}
      <div id="d-body">${skeletonRows(6)}</div>`;
    const api = openDetail({
      title: m.name || 'Artist', html,
      onMount(inner, a) {
        inner.querySelector('[data-detail-more]').addEventListener('click', () => Actions.listMore(a, { kind: 'artist' }));
        const ab = inner.querySelector('[data-save-artist]');
        if (ab) {
          const sid = () => String(a._artistId || channelId || m.name || '');
          const paint = () => { const on = L.isSaved('artists', sid()); ab.innerHTML = `${ico(on ? 'check' : 'plus', 17)} ${on ? 'In Library' : 'Library'}`; ab.classList.toggle('accent-on', on); };
          paint();
          ab.addEventListener('click', () => {
            const id = sid(); if (!id) return;
            const on = L.isSaved('artists', id);
            if (on) L.removeSaved('artists', id); else L.addSaved('artists', { id, name: a._artistName || m.name || 'Artist', thumb: a._thumb || m.thumb || '' });
            paint(); UI.toast(on ? 'Removed from library' : 'Artist added to library', on ? 'trash' : 'check');
          });
        }
        const apl = inner.querySelector('[data-add-pl-artist]');
        if (apl) apl.addEventListener('click', () => { if (a.tracks && a.tracks.length) Sheets.addTracksToPlaylist(a.tracks, a._artistName || m.name || 'Artist'); else UI.toast('Artist is still loading', 'clock'); });
        /* v2.7.1: Subscribe button on the artist page — bordered, gently
           animated, stored with the saved-artist list (kind 'subs'). */
        const subBtn = inner.querySelector('[data-sub-artist]');
        if (subBtn) {
          const subId = () => String(a._artistId || channelId || m.name || '');
          const subName = () => String(a._artistName || m.name || 'Artist');
          /* v3.1.9: Follow/Subscribe state mirrors Social's followed artists. */
          const subIsOn = () => L.isSaved('subs', subId()) || !!(window.Social && Social.isFollowingArtist && Social.isFollowingArtist(subName()));
          const paintSub = (forced) => {
            const on = typeof forced === 'boolean' ? forced : subIsOn();
            subBtn.classList.toggle('on', on);
            subBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
            const lb = subBtn.querySelector('[data-sub-label]');
            if (lb) lb.textContent = on ? 'Subscribed' : 'Subscribe';
          };
          paintSub();
          subBtn.addEventListener('click', () => {
            const id = subId(); if (!id) return;
            const on = subIsOn();
            const name = subName(), thumb = a._thumb || m.thumb || '';
            if (on) L.removeSaved('subs', id); else L.addSaved('subs', { id, name, thumb });
            try { if (window.Social && Social.setArtistFollow) Social.setArtistFollow(name, thumb, id, !on); } catch (e) {}
            paintSub(!on);
            const fBtnNow = inner.querySelector('[data-art-follow]');
            if (fBtnNow) { fBtnNow.setAttribute('aria-pressed', !on ? 'true' : 'false'); fBtnNow.classList.toggle('on', !on); fBtnNow.classList.toggle('btn-glass', on); fBtnNow.classList.toggle('btn-primary', !on); fBtnNow.innerHTML = `${ico(!on ? 'check' : 'plus', 15)} <span data-art-follow-l>${!on ? 'Following' : 'Follow'}</span>`; }
            try { UI.haptic(on ? 6 : 9); } catch (e) {}
            UI.toast(on ? 'Unsubscribed from ' + name : 'Subscribed to ' + name + ' — new releases will be easy to find', on ? 'bell' : 'check');
          });
        }
      },
    });
    try {
      const d = await API.get('/api/artist', { id: channelId || '', name: m.name || '' }, { timeout: 30000 });
      if (d.error) { const b = api.inner.querySelector('#d-body'); if (b) b.innerHTML = emptyState('sad', 'Artist unavailable', 'The catalogue did not return this artist.'); return; }
      const top = d.top_tracks || [];
      api.tracks = top;
      api._artistId = d.channel_id || channelId || d.name || m.name || '';
      api._artistName = d.name || m.name || 'Artist';
      api._thumb = d.thumbnail || m.thumb || '';
      const ctx = UI.registerList(top, 'artist', d.name || m.name || 'Artist');
      const hero = api.inner.querySelector('.dhero');
      /* subscriber/follower counts arrive either as numbers or as "128M" strings */
      const rawFollowers = d.subscribers != null ? d.subscribers : (d.followers != null ? d.followers : 0);
      let followerCount = 0;
      if (typeof rawFollowers === 'number') followerCount = Math.max(0, Math.round(rawFollowers));
      else {
        const fm = /^\s*([\d.]+)\s*([KMB])?/i.exec(String(rawFollowers || ''));
        const mul = fm && fm[2] ? ({ K: 1e3, M: 1e6, B: 1e9 }[fm[2].toUpperCase()] || 1) : 1;
        followerCount = fm ? Math.max(0, Math.round(parseFloat(fm[1]) * mul)) : 0;
      }
      api._followers = followerCount;
      if (hero) {
        hero.querySelector('h1').textContent = d.name || m.name || 'Artist';
        api.setTitle(d.name || m.name || 'Artist');
        const sub = hero.querySelector('.dsub');
        const subs = followerCount ? fmtCount(followerCount) : '';
        if (sub) sub.innerHTML = `${subs ? `<b data-art-followers>${esc(subs)}</b> followers<span class="dot">•</span>` : ''}${(d.albums || []).length + (d.singles || []).length} releases`;
        /* v3.1.6: always upgrade the hero to the real artist channel photo */
        const heroThumb = d.thumbnail || m.thumb || (top[0] && top[0].thumbnail) || '';
        if (heroThumb) { const cov = hero.querySelector('.dcover'); if (cov) { cov.innerHTML = `<img src="${esc(artUrl(heroThumb, 480))}" alt="" onerror="this.style.opacity='0'">`; const rnd = cov.classList.contains('round'); cov.classList.toggle('round', rnd || true); } }
        if (d.description) {
          const descEl = document.createElement('div'); descEl.className = 'ddesc'; descEl.textContent = d.description.slice(0, 180);
          hero.insertBefore(descEl, hero.querySelector('.dactions'));
        }
        const p = hero.querySelector('[data-d-play]'); if (p) p.addEventListener('click', () => { if (top.length) Actions.playCtx(ctx, 0); });
        const s = hero.querySelector('[data-d-shuffle]'); if (s) s.addEventListener('click', () => { if (top.length) Actions.shuffleCtx(ctx); });
      }
      let bodyHtml = '';
      /* v3.0.0: About / info block + followers on every artist page */
      {
        const desc = String(d.description || '').trim();
        const rel = (d.albums || []).length + (d.singles || []).length;
        const relNames = [].concat(d.albums || [], d.singles || []).map((a) => a && a.title).filter(Boolean).slice(0, 4);
        const artUrlSmall = d.thumbnail ? artUrl(d.thumbnail, 300) : (m.thumb ? artUrl(m.thumb, 300) : '');
        bodyHtml += `<div class="dsec-title">About</div>
          <div class="art-about" data-art-about>
            <div class="art-about-head">
              <div class="art-about-pic">${artUrlSmall ? `<img src="${esc(artUrlSmall)}" alt="" loading="lazy" onerror="this.remove()">` : ico('artist', 24)}</div>
              <div class="art-about-id">
                <b>${esc(d.name || m.name || 'Artist')}</b>
                <span>${d.channel_id || api._artistId ? 'Artist on MOETIFY' : 'Artist'}${d.verified ? ' · Verified' : ''}</span>
                <div class="art-about-chips">
                  <span class="art-chip">${ico('user', 11)} <b data-art-followers2>${followerCount ? fmtCount(followerCount) : '0'}</b> followers</span>
                  <span class="art-chip">${ico('note', 11)} <b>${fmtCount(top.length)}</b> top songs</span>
                  <span class="art-chip">${ico('album', 11)} <b>${fmtCount(rel)}</b> releases</span>
                </div>
              </div>
            </div>
            <p class="art-about-desc">${esc(desc || `${d.name || m.name || 'This artist'} is on MOETIFY — play top songs, follow new releases and add tracks to your playlists.`)}${desc.length > 260 ? `<button class="art-about-more" type="button" data-art-more>Read more</button>` : ''}</p>
            ${relNames.length ? `<div class="art-about-rel"><span>Latest</span>${relNames.map((x) => `<em>${esc(x)}</em>`).join('')}</div>` : ''}
            <div class="art-about-follow"><button class="btn btn-glass btn-sm art-follow-btn" type="button" data-art-follow aria-pressed="${L.isSaved('subs', String(api._artistId || channelId || m.name || '')) ? 'true' : 'false'}">${ico(L.isSaved('subs', String(api._artistId || channelId || m.name || '')) ? 'check' : 'plus', 15)} <span data-art-follow-l>${L.isSaved('subs', String(api._artistId || channelId || m.name || '')) ? 'Following' : 'Follow'}</span></button><span class="art-about-fnote">Followers see new songs and releases first</span></div>
          </div>`;
      }
      if (top.length) bodyHtml += `<div class="dsec-title">Top songs</div><div class="tracks" data-list="${esc(ctx)}">${top.slice(0, 10).map((t, i) => UI.trackRow(t, { ctx, i, num: i + 1 })).join('')}</div>`;
      const albums = d.albums || [], singles = d.singles || [];
      if (albums.length) bodyHtml += `<div class="dsec-title">Albums</div><div class="rail" style="margin-left:-18px;margin-right:-18px">${albums.map((a) => albumCard(a, 'open-album')).join('')}</div>`;
      if (singles.length) bodyHtml += `<div class="dsec-title">Singles & EPs</div><div class="rail" style="margin-left:-18px;margin-right:-18px">${singles.map((a) => albumCard(a, 'open-album')).join('')}</div>`;
      const related = d.related || [];
      if (related.length) bodyHtml += `<div class="dsec-title">Fans also like</div><div class="rail" style="margin-left:-18px;margin-right:-18px">${related.map((a, i) => artistCard(a, i)).join('')}</div>`;
      const body = api.inner.querySelector('#d-body');
      if (body) { body.innerHTML = bodyHtml || emptyState('music', 'No songs found', 'This artist has no playable songs in the catalogue.'); resolveCardCtx(api.inner); }
      /* About block wiring: Read more, Follow / Following synced with hero Subscribe */
      try {
        const ab = api.inner.querySelector('[data-art-about]');
        if (ab) {
          const moreBtn = ab.querySelector('[data-art-more]');
          if (moreBtn) moreBtn.addEventListener('click', () => {
            const p = ab.querySelector('.art-about-desc');
            const full = String(d.description || '');
            p.textContent = p.classList.toggle('open') ? full : full.slice(0, 260) + '…';
            moreBtn.textContent = p.classList.contains('open') ? 'Show less' : 'Read more';
          });
          const fBtn = ab.querySelector('[data-art-follow]');
          const subBtn2 = api.inner.querySelector('[data-sub-artist]');
          const followName = () => String(api._artistName || d.name || m.name || 'Artist');
          const followOn = (sid) => L.isSaved('subs', sid) || !!(window.Social && Social.isFollowingArtist && Social.isFollowingArtist(followName()));
          const paintFollow = (forced) => {
            const sid = String(api._artistId || channelId || d.name || m.name || '');
            const on = typeof forced === 'boolean' ? forced : followOn(sid);
            fBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
            fBtn.classList.toggle('on', on);
            fBtn.innerHTML = `${ico(on ? 'check' : 'plus', 15)} <span data-art-follow-l>${on ? 'Following' : 'Follow'}</span>`;
            fBtn.classList.toggle('btn-glass', !on); fBtn.classList.toggle('btn-primary', on);
          };
          paintFollow();
          fBtn.addEventListener('click', () => {
            const sid = String(api._artistId || channelId || d.name || m.name || '');
            const on = followOn(sid);
            const name = followName(), thumb = api._thumb || m.thumb || '';
            if (on) L.removeSaved('subs', sid); else L.addSaved('subs', { id: sid, name, thumb });
            /* v3.1.9: the artist page Follow button now also follows/unfollows in
               Social, so the artist shows up under Social > Followed artists. */
            try { if (window.Social && Social.setArtistFollow) Social.setArtistFollow(name, thumb, sid, !on); } catch (e) {}
            try { UI.haptic(on ? 6 : 9); } catch (e) {}
            paintFollow(!on);
            /* keep the hero Subscribe pill in sync without re-toggling the save */
            if (subBtn2) {
              subBtn2.classList.toggle('on', !on);
              subBtn2.setAttribute('aria-pressed', !on ? 'true' : 'false');
              const sl = subBtn2.querySelector('[data-sub-label]'); if (sl) sl.textContent = !on ? 'Subscribed' : 'Subscribe';
            }
            UI.toast(on ? 'Unfollowed ' + (api._artistName || 'artist') : 'Following ' + (api._artistName || 'artist'), on ? 'bell' : 'check');
          });
        }
      } catch (e) {}
    } catch (e) {
      const body = api.inner && api.inner.querySelector('#d-body');
      if (body) body.innerHTML = emptyState('wifi', 'Could not load artist', (e && e.message) || '');
    }
  }

  /* ── playlist / chart (YouTube Music) ───────────────────────── */
  async function openPlaylist(playlistId, meta) {
    const m = meta || {};
    const isChart = !!m.chart;
    plSearchReset('yt:' + playlistId);
    const html = `${detailTop(m.title || 'Playlist')}
      ${listHeroHtml({ kind: isChart ? 'CHART' : 'PLAYLIST', title: m.title || 'Playlist', sub: esc(m.subtitle || ''), art: m.thumb, actions: actionsBtns(), desc: '' })}
      <div class="dsection" id="d-body">${skeletonRows(7)}</div>`;
    const api = openDetail({
      title: m.title || 'Playlist', html,
      onMount(inner, a) {
        const more = inner.querySelector('[data-detail-more]');
        if (more) more.addEventListener('click', () => {
          if (!(a.tracks || []).length) { UI.toast('Playlist is still loading', 'clock'); return; }
          Actions.listMore(a, { kind: 'playlist', id: playlistId, title: a._title || m.title || 'Playlist' });
        });
      },
    });
    try {
      const d = await API.get('/api/playlist', { id: playlistId }, { timeout: 16000 });
      const body = api.inner.querySelector('#d-body');
      if (!body) return;
      if (d.error || !d.tracks) { body.innerHTML = emptyState('sad', 'Playlist unavailable', 'YouTube Music did not return this playlist.'); return; }
      const tracks = d.tracks.filter((t) => t && t.video_id);
      const title = d.title || m.title || 'Playlist';
      const ctx = UI.registerList(tracks, 'playlist', title);
      api.tracks = tracks;
      const hero = api.inner.querySelector('.dhero');
      api._title = title;
      const pthumb = d.thumbnail || m.thumb || (tracks[0] && tracks[0].thumbnail) || '';
      api._thumb = pthumb;
      for (const t of tracks) if (!t.thumbnail) t.thumbnail = pthumb;
      if (hero) {
        hero.querySelector('h1').textContent = title;
        api.setTitle(title);
        if (pthumb) {
          const cover = hero.querySelector('.dcover');
          if (cover) {
            let img = cover.querySelector('img');
            if (!img) { img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.opacity = '0'; }); cover.appendChild(img); }
            img.src = artUrl(pthumb, 640);
          }
        }
        const sub = hero.querySelector('.dsub');
        if (sub) sub.innerHTML = `${tracks.length} songs<span class="dot">•</span>${fmtTotal(tracks.reduce((s, t) => s + (U.durSecOf ? U.durSecOf(t) : 0), 0))}`;
        if (d.description) {
          const descEl = document.createElement('div'); descEl.className = 'ddesc'; descEl.textContent = d.description;
          hero.insertBefore(descEl, hero.querySelector('.dactions'));
          if (d.description.length > 110) { const b = document.createElement('button'); b.className = 'dmore'; b.textContent = 'Read more'; b.addEventListener('click', () => { descEl.classList.toggle('open'); b.textContent = descEl.classList.contains('open') ? 'Show less' : 'Read more'; }); hero.insertBefore(b, hero.querySelector('.dactions')); }
        }
        const p = hero.querySelector('[data-d-play]'); if (p) p.addEventListener('click', () => Actions.playCtx(ctx, 0));
        const s = hero.querySelector('[data-d-shuffle]'); if (s) s.addEventListener('click', () => Actions.shuffleCtx(ctx));
      }
      if (!tracks.length) { body.innerHTML = emptyState('music', 'Empty playlist', 'This playlist has no playable songs.'); return; }
      body.innerHTML = `${plSearchHtml()}<div class="tracks" data-list="${esc(ctx)}">${tracks.map((t, i) => UI.trackRow(t, { ctx, i, num: i + 1 })).join('')}</div><div class="dnote" style="padding-top:12px">Streamed from YouTube Music</div>`;
      bindPlSearch(body, 'yt:' + playlistId);
      resolveCardCtx(api.inner);
      wireDurFix(api, tracks);
    } catch (e) {
      const body = api.inner && api.inner.querySelector('#d-body');
      if (body) body.innerHTML = emptyState('wifi', 'Could not load playlist', (e && e.message) || '');
    }
  }

  /* ── mood → collections grid ────────────────────────────────── */
  async function openMood(params, title, thumb) {
    const html = `${detailTop(title || 'Mood')}
      ${listHeroHtml({ kind: 'MOOD', title: title || 'Mood', sub: 'Pick a playlist to set the tone', art: thumb, small: true })}
      <div class="dsection" id="d-body">${skeletonRows(6)}</div>`;
    const api = openDetail({ title: title || 'Mood', html });
    try {
      const d = await API.get('/api/mood-playlists', { params }, { timeout: 30000 });
      const body = api.inner.querySelector('#d-body');
      if (!body) return;
      const cols = d.collections || [];
      if (!cols.length) { body.innerHTML = emptyState('music', 'No playlists', 'Nothing came back for this mood.'); return; }
      /* the mood cover is the first playlist's real artwork when the chip had none */
      const mthumb = thumb || (cols[0] && cols[0].thumbnail) || '';
      const hero = api.inner.querySelector('.dhero');
      if (mthumb && hero) {
        const cover = hero.querySelector('.dcover');
        if (cover) {
          let img = cover.querySelector('img');
          if (!img) { img = document.createElement('img'); img.alt = ''; img.addEventListener('error', () => { img.style.opacity = '0'; }); cover.appendChild(img); }
          img.src = artUrl(mthumb, 640);
        }
      }
      const keep = cols.filter((c) => c && c.playlist_id);
      const withArt = keep.filter((c) => c.thumbnail);
      const list = withArt.length ? withArt : keep;
      body.innerHTML = `<div class="grid2" style="gap:14px">${list.map((c) => `<div class="card gcard" role="button" tabindex="0" data-act="open-playlist" data-id="${esc(c.playlist_id)}" data-title="${esc(c.title)}" data-subtitle="${esc(c.subtitle || '')}" data-thumb="${esc(c.thumbnail || mthumb || '')}">
          ${artBox(Object.assign({}, c, { thumbnail: c.thumbnail || mthumb }), `<span class="card-play">${ico('play', 17)}</span>`)}
          <div class="t clamp2">${esc(c.title)}</div><div class="s ellip">${esc(c.subtitle || 'Playlist')}</div>
        </div>`).join('')}</div>`;
      resolveCardCtx(api.inner);
    } catch (e) {
      const body = api.inner && api.inner.querySelector('#d-body');
      if (body) body.innerHTML = emptyState('wifi', 'Could not load mood', (e && e.message) || '');
    }
  }

  /* ── local playlists ────────────────────────────────────────── */
  function openLocalPlaylist(plId) {
    const p = L.getPlaylist(plId);
    if (!p) { UI.toast('Playlist not found', 'sad'); return; }
    plSearchReset('local:' + plId);
    renderLocalPlaylist(plId);
  }
  function renderLocalPlaylist(plId) {
    const p = L.getPlaylist(plId);
    if (!p) { closeDetail(); return; }
    let tracks = p.tracks || [];
    if (window.Extras && Extras.applyListSort) tracks = Extras.applyListSort(tracks);
    const secs = L.playlistDuration(p);
    // reuse existing detail if it is this playlist — refresh in place
    const dv = document.getElementById('detail-view');
    const sameOpen = dv && dv.classList.contains('open') && dv.dataset.localPl === plId;
    const html = `${detailTop(p.name)}
      ${listHeroHtml({
        kind: (p.visibility === 'private' ? 'PLAYLIST · PRIVATE' : 'PLAYLIST · PUBLIC'), title: p.name,
        sub: `${tracks.length} songs<span class="dot"> </span>${fmtTotal(secs)}`,
        desc: p.desc || '',
        art: p.cover ? p.cover : (tracks[0] && tracks[0].thumbnail ? tracks[0].thumbnail : ''), icon: 'music',
        actions: `${actionsBtns()}<button class="btn btn-glass pl-vis-btn${p.visibility === 'private' ? ' is-private' : ''}" data-act="toggle-pl-vis" data-id="${esc(plId)}" aria-pressed="${p.visibility === 'private' ? 'false' : 'true'}" aria-label="Toggle playlist visibility">${ico(p.visibility === 'private' ? 'lock' : 'playlist', 17)} ${p.visibility === 'private' ? 'Private' : 'Public'}</button><button class="btn btn-glass" data-act="edit-playlist" data-id="${esc(plId)}" aria-label="Edit playlist">${ico('image', 17)} Edit</button>`,
      })}
      ${window.Extras && Extras.listToolsHtml ? Extras.listToolsHtml() : ''}
      <div class="dsection" id="d-body">${tracks.length ? `${plSearchHtml()}${UI.tracksHtml(tracks, { ctx: UI.registerList(tracks, 'localpl', p.name), numbered: true })}` : ''}</div>
      <div style="height:24px"></div>`;

    if (sameOpen) {
      // live refresh without pushing a second history entry
      const scroll = dv.scrollTop;
      const inner = dv.querySelector('.d-inner');
      inner.innerHTML = html;
      dv.dataset.localPl = plId;
      const api = { el: dv, inner, tracks, setTitle() {} };
      wireLocalPl(dv, inner, api, plId);
      wireDurFix(api, tracks);
      dv.scrollTop = scroll;
      return;
    }
    const api = openDetail({
      title: p.name, html,
      onMount(inner, a) { wireLocalPl(dv, inner, a, plId); },
      onClose() { if (dv.dataset.localPl === plId) delete dv.dataset.localPl; },
    });
    if (api) { dv.dataset.localPl = plId; wireDurFix(api, tracks); }
  }
  function wireLocalPl(dv, inner, api, plId) {
    const tracks = (L.getPlaylist(plId) || {}).tracks || [];
    api.tracks = tracks;
    const ctx = inner.querySelector('.tracks') ? inner.querySelector('.tracks').dataset.list : '';
    const play = inner.querySelector('[data-d-play]'); if (play) play.addEventListener('click', () => { if (tracks.length) Actions.playCtx(ctx, 0); });
    const shuf = inner.querySelector('[data-d-shuffle]'); if (shuf) shuf.addEventListener('click', () => { if (tracks.length) Actions.shuffleCtx(ctx); });
    const more = inner.querySelector('[data-detail-more]'); if (more) more.addEventListener('click', () => Actions.localPlaylistMenu(plId, ctx));
    if (window.Extras && Extras.bindListTools) Extras.bindListTools(inner, () => renderLocalPlaylist(plId));
    bindPlSearch(inner, 'local:' + plId);
    if (!tracks.length) {
      const body = inner.querySelector('#d-body');
      if (body) body.innerHTML = emptyState('music', 'Empty playlist', 'Add songs from any ⋯ menu → Add to playlist.', 'Find songs', 'data-act="focus-search"');
    }
    resolveCardCtx(inner);
  }

  /* ── world station ──────────────────────────────────────────── */
  /* v3.0.0: Home option pages — Charts, New Releases, Viral Playlists. */
  async function openHomeOption(kind) {
    const K = kind || 'charts';
    const title = K === 'charts' ? 'Charts' : K === 'releases' ? 'New Releases' : K === 'artists' ? 'All Artists' : 'Viral Playlists';
    const kick = K === 'charts' ? 'CLIMBING NOW' : K === 'releases' ? 'FRESH THIS WEEK' : K === 'artists' ? 'EVERY VOICE' : 'GOING OFF RIGHT NOW';
    let innerHtml = '';
    let heroArt = '';
    if (K === 'charts') {
      let cols = [];
      try { const d = await API.get('/api/charts', null, { timeout: 20000 }); cols = (d && d.collections) || []; } catch (e) {}
      cols = (cols || []).filter((c) => c && c.playlist_id && !isJunkTitle(c.title));
      if (cols.length) heroArt = cols[0].thumbnail || cols[0].thumb || '';
      innerHtml = cols.length
        ? `<div class="dsection"><div class="grid2 release-grid">${cols.map((c) => playlistCard(c, 'gcard')).join('')}</div></div>`
        : emptyState('sad', 'No charts yet', 'The catalogue did not return any charts. Try again in a moment.');
    } else if (K === 'artists') {
      try { const fav = favoriteArtists(); const withArt = fav.find((a) => a && a.thumb); if (withArt) heroArt = withArt.thumb; } catch (e) {}
      innerHtml = allArtistsHtml();
    } else if (K === 'releases') {
      let albums = [];
      try { const d = await API.get('/api/explore', null, { timeout: 20000 }); albums = (d && d.albums) || []; } catch (e) {}
      albums = (albums || []).filter((a) => a && a.browse_id && !isJunkTitle(a.title));
      if (albums.length) heroArt = albums[0].thumbnail || albums[0].thumb || '';
      innerHtml = albums.length
        ? `<div class="dsection"><div class="grid2 release-grid">${albums.map((a) => albumCard(a, 'open-album', 'gcard')).join('')}</div></div>`
        : emptyState('sad', 'No releases yet', 'The catalogue did not return any new releases.');
    } else {
      let d = null;
      const readViral = (x) => [].concat((x && x.bollywood) || [], (x && x.hollywood) || []).filter((t) => t && !isJunkTitle(t.title));
      try { d = await API.get('/api/viral', null, { timeout: 20000 }); } catch (e) { d = null; }
      if (!readViral(d).length) {
        /* one retry, then the session cache, then tracks already on Home */
        try { d = await API.get('/api/viral', null, { timeout: 12000 }); } catch (e2) { d = null; }
      }
      if (!readViral(d).length) {
        try { d = JSON.parse(sessionStorage.getItem('moetify.viral.cache.v1') || 'null'); } catch (e3) {}
      }
      let list = dedupeList(readViral(d));
      if (!list.length) {
        try { list = dedupeList([].concat(...(state._homeShelves || []).map((s) => (s && s.tracks) || [])).slice(0, 40)); } catch (e4) {}
      }
      if (list.length) {
        heroArt = list[0].thumbnail || list[0].thumb || '';
        const ctx = UI.registerList(list, 'viral-all', title);
        innerHtml = `<div class="dsection">${UI.tracksHtml(list, { ctx, numbered: true })}</div>`;
      } else innerHtml = emptyState('sad', 'Nothing viral yet', 'The viral playlists did not load. Try again in a moment.');
    }
    /* v3.1.1: Viral Playlists opens straight into its track list — the stray
       oversized cover card that looked like a second playlist is gone. */
    const art = heroArt || ((innerHtml.match(/src="([^"]+)"/) || [])[1] || '');
    openDetail({
      title,
      html: `${detailTop(title)}
        ${listHeroHtml({ kind: kick, title, sub: 'Updated for you', art: art ? (() => { try { return decodeURIComponent(art); } catch (e) { return art; } })() : '', actions: '' })}
        <div id="d-body">${innerHtml}</div>`,
      onMount() {},
    });
  }
  /* v3.0.1: All Artists — every artist on the loaded Home shelves plus the
     listener's most played, ranked by how many tracks they own here. */
  /* v3.1.7: All Artists directory — curated real artists only (onboarding's
     verified roster + the listener's picks), a live search box, and official
     channel photos hydrated lazily per visible card. */
  function realArtistsList() {
    const map = new Map();
    const add = (raw, thumb, fav) => {
      let n = String(raw || '').trim();
      if (!n || /^unknown/i.test(n)) return;
      n = n.replace(/\s*[-(]\s*(topic|official|vevo).*$/i, '').split(',')[0].trim();
      if (!n || n.length > 60) return;
      const k = n.toLowerCase();
      const cur = map.get(k) || { name: n, thumb: '', fav: 0 };
      if (fav) cur.fav += fav;
      const cached = cachedArtistThumb(n);
      if (cached) cur.thumb = cached;
      else if (!cur.thumb && thumb) cur.thumb = thumb;
      map.set(k, cur);
    };
    try {
      const seed = (window.Onboarding && Onboarding.seedArtistsData) || {};
      Object.keys(seed).forEach((g) => (seed[g] || []).forEach((n) => add(n, '', 0)));
    } catch (e) {}
    try { (L.pref('favoriteArtists') || []).forEach((n) => add(n, '', 4)); } catch (e) {}
    try { (L.savedAll('artists') || []).forEach((a) => add(a && (a.name || a.artist), '', 2)); } catch (e) {}
    try { (L.savedAll('subs') || []).forEach((a) => add(a && (a.name || a.artist), '', 2)); } catch (e) {}
    return Array.from(map.values()).sort((a, b) => (b.fav - a.fav) || a.name.localeCompare(b.name));
  }
  function allArtistsHtml() {
    let list = [];
    try { list = realArtistsList(); } catch (e) { list = []; }
    if (!list.length) return emptyState('user', 'No artists yet', 'Browse a shelf or play a song and artists show up here.');
    const html = `<div class="artdir-wrap">
      <label class="artdir-search" for="artdir-q">${ico('search', 18)}<input id="artdir-q" type="search" placeholder="Search artists" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="search"><button type="button" class="artdir-clear" aria-label="Clear search" hidden>${ico('x', 14)}</button></label>
      <div class="dsection"><div class="allart-grid" id="allart-grid">${list.map((a) => `<button class="allart" type="button" data-act="open-artist" data-id="${esc(a.id || '')}" data-name="${esc(a.name)}" data-thumb="${esc(a.thumb || '')}">
      <span class="allart-av">${a.thumb ? `<img src="${esc(artUrl(a.thumb, 240))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}<i>${a.thumb ? '' : ico('user', 22)}</i></span>
      <b class="ellip">${esc(a.name)}</b><small>Artist</small>
    </button>`).join('')}</div><div class="artdir-empty" hidden>No artists match that name.</div></div>
    </div>`;
    setTimeout(() => {
      const grid = document.getElementById('allart-grid');
      if (!grid) return;
      const input = document.getElementById('artdir-q');
      const clear = document.querySelector('.artdir-clear');
      const empty = document.querySelector('.artdir-empty');
      const cards = () => Array.from(grid.querySelectorAll('.allart'));
      const applyFilter = () => {
        const q = String((input && input.value) || '').trim().toLowerCase();
        let shown = 0;
        cards().forEach((el) => {
          const hit = !q || (el.dataset.name || '').toLowerCase().includes(q);
          el.hidden = !hit;
          if (hit) shown++;
        });
        if (clear) clear.hidden = !q;
        if (empty) empty.hidden = shown > 0;
      };
      if (input) {
        input.addEventListener('input', applyFilter);
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); } });
      }
      if (clear) clear.addEventListener('click', () => { if (input) { input.value = ''; applyFilter(); input.focus(); } });

      const writeThumb = (name, u) => {
        try { localStorage.setItem('moetify.ob.art.' + String(name || '').toLowerCase(), u); } catch (e) {}
        cards().forEach((el) => {
          if ((el.dataset.name || '') !== name) return;
          el.dataset.thumb = u;
          const av = el.querySelector('.allart-av');
          if (av) av.innerHTML = `<img src="${esc(artUrl(u, 240))}" alt="" loading="lazy" decoding="async" onerror="this.remove()"><i></i>`;
        });
      };
      const want = [];
      let active = 0;
      const pump = () => {
        while (active < 3 && want.length) {
          const el = want.shift();
          if (!el || !el.isConnected || el.dataset.thumb) continue;
          const name = el.dataset.name || '';
          if (!name) continue;
          active++;
          try {
            Promise.resolve(window.Onboarding && Onboarding.fetchArtistThumb ? Onboarding.fetchArtistThumb(name) : '').then((u) => {
              active--;
              if (u) writeThumb(name, u);
              pump();
            }).catch(() => { active--; pump(); });
          } catch (e) { active--; }
        }
      };
      const hydrate = (el) => { if (el && !el.dataset.thumb) { want.push(el); pump(); } };
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          entries.forEach((en) => { if (!en.isIntersecting) return; io.unobserve(en.target); hydrate(en.target); });
        }, { rootMargin: '360px 0px' });
        cards().forEach((el) => { if (!el.dataset.thumb) io.observe(el); });
      } else cards().forEach((el) => hydrate(el));
    }, 0);
    return html;
  }
  function dedupeList(arr) { const seen = new Set(); const out = []; for (const t of arr || []) { const id = t && (t.video_id || t.videoId); if (!id || seen.has(id)) continue; seen.add(id); out.push(t); } return out; }

  /* v3.0.0: tapping the Glow Mix card opens the Glow Mix playlist page. */
  function openGlowMix() {
    const list = (state._homeMix || []).slice();
    if (!list.length) { UI.toast('Play something first to build your Glow Mix', 'sad'); return; }
    const ctx = UI.registerList(list, 'mix', 'Glow Mix');
    openDetail({
      title: 'Glow Mix',
      html: `${detailTop('Glow Mix')}
        ${listHeroHtml({ kind: 'MADE FOR YOU', title: 'Glow Mix', sub: `${list.length} tracks<span class="dot">•</span>picked from every shelf for you`, art: list[0].thumbnail || '', actions: `<button class="btn btn-primary shine" data-play-ctx="${esc(ctx)}" data-i="0">${ico('play', 17)} Play Glow Mix</button><button class="btn btn-glass" data-shuffle-ctx="${esc(ctx)}">${ico('shuffle', 17)} Shuffle</button>${dlListBtn('')}` })}
        <div class="dsection">${UI.tracksHtml(list, { ctx, numbered: true })}</div>`,
    });
  }

  /* original World station art restored in 3.0.1 (picsum seeded covers) */
  function stationArt(g) {
    if (!g) return '';
    if (g.art || g.thumbnail) return g.art || g.thumbnail;
    const seed = encodeURIComponent(String(g.key || g.label || 'station').toLowerCase());
    return 'https://picsum.photos/seed/moetify-' + seed + '/480/480';
  }
  function stationSiblings() {
    const out = [];
    if (!worldData) return out;
    for (const r of worldData.regions) for (const g of r.genres) out.push(Object.assign({ region: r.name }, g));
    return out;
  }
  function swipeStations(container, currentKey) {
    if (!container) return;
    container.dataset.swipeKey = currentKey || '';
    if (container.dataset.swipeArmed) return;
    container.dataset.swipeArmed = '1';
    let sx = 0, sy = 0, tracking = false, done = false;
    container.addEventListener('touchstart', (e) => {
      const cur = container.dataset.swipeKey || '';
      if (!cur) return;
      const t = e.touches && e.touches[0]; if (!t) return;
      if (e.target.closest('input, textarea, .tracks, button.chip, .chips [data-spin]')) { tracking = false; return; }
      sx = t.clientX; sy = t.clientY; tracking = true; done = false;
    }, { passive: true });
    container.addEventListener('touchmove', (e) => {
      if (!tracking || done) return;
      const t = e.touches && e.touches[0]; if (!t) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dy) > 56 && Math.abs(dy) > Math.abs(dx)) { tracking = false; return; }
      if (Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        done = true; tracking = false;
        const all = stationSiblings();
        const idx = all.findIndex((g) => g.key === (container.dataset.swipeKey || ''));
        if (idx < 0) return;
        const next = dx < 0 ? all[idx + 1] : all[idx - 1];
        if (!next) { UI.toast(dx < 0 ? 'Last station' : 'First station', 'radio'); return; }
        U.haptic(8);
        closeDetail();
        setTimeout(() => openStation(next.key), 190);
      }
    }, { passive: true });
    container.addEventListener('touchend', () => { tracking = false; }, { passive: true });
  }
  async function openStation(genreKey, opts) {
    const o = opts || {};
    const g = worldGenre(genreKey);
    if (!g) { UI.toast('Station not found', 'sad'); return; }
    const queries = g.queries || [g.label];
    const spin = o.spin != null ? o.spin : Math.floor(Math.random() * queries.length);
    const seed = queries[spin % queries.length];
    const sArt = stationArt(g);
    const html = `${detailTop(g.label)}
      <div class="dhero station-hero">
        <div class="dcover station-cover">
          <img src="${esc(artUrl(sArt, 640))}" alt="" onerror="this.style.opacity='0'">
          <div class="station-cover-fallback">${ico('radio', 56)}</div>
        </div>
        <div class="dkind">WORLD STATION · ${esc(g.region || '')}</div>
        <h1>${esc(g.label)}</h1>
        <div class="dsub station-blurb">${esc(g.blurb)}</div>
        <div class="chips station-seeds" data-spins>${queries.map((q, i) => `<button class="chip ${i === spin % queries.length ? 'accent-on' : ''}" data-spin="${i}">${ico('sparkle', 12)} ${esc(q)}</button>`).join('')}</div>
        <div class="station-actions"></div>
        <div class="station-swipe-hint">${ico('chev', 12)} Swipe left or right for the next station</div>
      </div>
      <div class="dsection" id="d-body">${skeletonRows(7)}</div>`;
    const api = openDetail({
      title: g.label, html,
      onMount(inner, a) {
        inner.querySelector('[data-detail-more]').addEventListener('click', () => Actions.listMore(a, { kind: 'station', title: g.label }));
        const dv = document.getElementById('detail-view');
      },
    });
    const dvStation = document.getElementById('detail-view');
    swipeStations(dvStation, genreKey);

    async function load(seedText, autoplay) {
      const body = api.inner.querySelector('#d-body');
      if (!body) return;
      body.innerHTML = `${skeletonRows(7)}`;
      try {
        const d = await API.get('/api/world/tune', { seed: seedText, limit: 40 }, { timeout: 16000 });
        const tracks = (d.tracks || []).filter((t) => t && t.video_id);
        api.tracks = tracks;
        const ctx = UI.registerList(tracks, 'station');
        const act = api.inner.querySelector('.station-actions');
        if (act && !act.dataset.armed) {
          act.dataset.armed = '1';
          act.innerHTML = `${actionsBtns({ playLabel: 'Play station' })}`;
          act.querySelector('[data-d-play]').addEventListener('click', () => { const c = api.inner.querySelector('.tracks'); if (c) Actions.playCtx(c.dataset.list, 0); });
          act.querySelector('[data-d-shuffle]').addEventListener('click', () => { const c = api.inner.querySelector('.tracks'); if (c) Actions.shuffleCtx(c.dataset.list); });
        }
        if (!tracks.length) { body.innerHTML = emptyState('sad', 'Silence on this frequency', 'The station returned no tracks. Spin another seed.'); return; }
        body.innerHTML = `<div class="tracks" data-list="${esc(ctx)}">${tracks.map((t, i) => UI.trackRow(t, { ctx, i, num: i + 1 })).join('')}</div><div class="dnote" style="padding-top:12px">Seed: "${esc(seedText)}" · auto-continues with radio when the station runs out</div>`;
        resolveCardCtx(api.inner);
        if (autoplay && tracks.length) { Player.S.radioOn = true; Actions.playCtx(ctx, 0); }
      } catch (e) {
        body.innerHTML = emptyState('wifi', 'Station off air', (e && e.message) || 'Try another seed.');
      }
    }

    api.inner.querySelectorAll('[data-spin]').forEach((b) => b.addEventListener('click', () => {
      api.inner.querySelectorAll('[data-spin]').forEach((x) => x.classList.toggle('accent-on', x === b));
      load(queries[Number(b.dataset.spin)], false);
      U.haptic(6);
    }));
    await load(seed, !!o.autoplay);
  }

  let mountedTab = null;
  const pageCache = {};

  /* Cached tab pages stay detached while hidden, so switching back is one
     appendChild with zero HTML parsing and zero layout of new cards. */
  function mountTab(tab, container) {
    const tv = document.getElementById('tab-view') || container;
    const vp = document.getElementById('viewport');
    if (mountedTab && mountedTab !== tab && vp) scrollMem[mountedTab] = vp.scrollTop;
    mountedTab = tab;
    state.tab = tab;
    detailCleanup = detailCleanup || [];
    if (tab !== 'home') { try { syncHero(true); } catch (e) {} }
    if (!tv) return;

    const prev = tv.firstElementChild;
    let page = pageCache[tab];
    if (page && prev && prev !== page) prev.remove();
    if (page) {
      if (page.parentNode !== tv) tv.appendChild(page);
      if (tab === 'home') {
        const cur = Player.current;
        /* v2.8.2: the Home hero (video/picture/name/artist/lyrics) always
           reflects Player.current — never the song that played before. */
        if (!cur) renderResume();
        else if (heroVid && heroBox && heroBox.isConnected && heroTrack === String(cur.video_id || '')
                 && String(heroBox.dataset.vid || '') === String(cur.video_id || '')
                 && (heroBox.querySelector('.hero-body h3') || {}).textContent === (cur.title || 'Unknown')) syncHero(true);
        else renderResume();
        syncHomePlaylists();
        if (!state.home) loadHome(false);
        try { if (window.Admin) { Admin.renderFeatured(); Admin.refreshNav(); } } catch (e) {}
      }
      if (tab === 'admin') { try { if (window.AdminUI && AdminUI.onCloudChange) AdminUI.onCloudChange(); } catch (e) {} }
    } else {
      if (prev) prev.remove();
      const host = document.createElement('div');
      tv.appendChild(host);
      if (tab === 'home') { renderHomeShell(host); try { if (window.Social && Social.paintBrand) Social.paintBrand(); } catch (e) {} loadHome(false); try { if (window.Admin) { Admin.renderFeatured(); Admin.refreshNav(); } } catch (e) {} }
      else if (tab === 'discover') { renderDiscoverShell(host); loadDiscover(false); }
      else if (tab === 'world') { renderWorldShell(host); loadWorld(false); }
      else if (tab === 'search') { renderSearchShell(host); }
      else if (tab === 'library') { renderLibraryShell(host); }
      else if (tab === 'admin') { try { if (window.AdminUI) AdminUI.mount(host); } catch (e) { console.error('[admin] mount', e); } }
      page = host.firstElementChild || host;
      if (page !== host) { tv.appendChild(page); host.remove(); }
      pageCache[tab] = page;
    }
    /* v3.1.9: topbar avatar/unread dot refreshed here instead of a whole-app
       MutationObserver that fired on every DOM change. */
    try { if (window.Social && Social.paintBrand) Social.paintBrand(); } catch (e) {}
    if (vp) vp.scrollTop = scrollMem[tab] || 0;
    else if (container) container.scrollTop = scrollMem[tab] || 0;
  }

  function refreshLibrary() {
    if (state.tab !== 'library') { delete pageCache.library; return; }
    renderLibraryBody();
  }
  function refreshHomeResume() { if (state.tab === 'home') renderResume(); }
  function invalidateLibrary() { delete pageCache.library; }

  function init() {
    const dv = document.getElementById('detail-view');
    if (dv) dv.addEventListener('click', detailBackHandler);
    L.on('favs', refreshLibrary);
    L.on('playlists', () => { refreshLibrary(); invalidateLibrary(); refreshLocalDetail(); try { syncHomePlaylists(); } catch (e) {} });
    L.on('history', (d) => {
      /* v1.6 smoothness: during playback the played-seconds progress event
         fires every few seconds; never re-render Library on it. Only update
         the live Stats number in place, and drop Home's cached feed when the
         taste seeds changed (not on every tick). */
      if (d && d.progress) {
        if (state.tab === 'library' && state.libTab === 'stats') {
          const el = document.querySelector('[data-stat="secs"]');
          if (el) { try { const s = L.stats(); el.textContent = statTime(s.totalSecs); } catch (e) {} }
        }
        return;
      }
      if (state.tab === 'library') refreshLibrary(); else invalidateLibrary();
      try { if (state.home && state.homeKey !== homeSeeds()) state.home = null; } catch (e) {}
    });
    try {
      Player.on('queue', () => { if (state.tab === 'home') syncHomeQueue(); });
      Player.on('track', () => {
        if (state.tab === 'home') syncHomeQueue();
        else if (heroBox && String((Player.current && Player.current.video_id) || '') !== String(heroTrack || '')) heroTrack = '';
      });
    } catch (e) {}
    L.on('downloads', () => {
      if (state.tab === 'library' && state.libTab === 'playlists') renderLibraryBody();
      else if (state.tab !== 'library') invalidateLibrary();
    });
    L.on('import', () => {
      state.home = null; state.discover = null; state.homeReady = false;
      delete pageCache.home; delete pageCache.discover; invalidateLibrary();
    });
    /* v3.1.3: Extreme Bhikhari mode never plays video — hero preview pauses
       immediately and stays parked until the mode is turned off. */
    try {
      window.addEventListener('moetify:perf', (ev) => {
        const d = (ev && ev.detail) || {};
        if (d.extreme) { if (heroVid) { try { heroVid.pause(); } catch (e) {} } }
        else syncHero(true);
      });
    } catch (e) {}
  }
  function refreshLocalDetail() {
    const dv = document.getElementById('detail-view');
    if (dv && dv.dataset.localPl && dv.classList.contains('open')) renderLocalPlaylist(dv.dataset.localPl);
    if (state.tab === 'library' && state.libTab === 'history') renderLibraryBody();
  }

  window.Views = {
    state, mountTab, refreshLibrary, refreshHomeResume, syncHero, syncHomeQueue, loadHomeTaste, init,
    updateOfflineSlots,
    renderWorldGrid,
    openDetail, closeDetail, dismissDetail, openAlbum, openArtist, openPlaylist, openMood,
    openLocalPlaylist, renderLocalPlaylist, openStation, openBuiltinPlaylist, openViral, openTrending, retryViralIdle,
    stationArt,
    loadHome, loadDiscover, loadWorld, refreshLocalDetail, moreDiscover,
    renderHomeBody, renderDiscoverBody, renderLibraryBody, renderResume,
    resetHomeFeed, saveFeed, openHomeOption, openGlowMix, homeKicker, isJunkTitle, resetTasteCache, allArtistsHtml, homePlaylistsHtml, openArtist,
    worldGenre, listHeroHtml, detailTop, actionsBtns, emptyState, secHead,
    gotoLibHistory() { state.libTab = 'history'; },
    isLibArranging() { return !!state.libArrange; },
  };
})();
