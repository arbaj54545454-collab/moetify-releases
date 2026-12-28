/* ═══════════════════════════════════════════════════════════════════
   MOETIFY v1.6 · v160.js — the cross-cutting layer:
   performance modes (Smooth / Extreme Bhikhari phone), first-run
   device check, theme + prefs re-apply, refresh button backend,
   audio→video picker, all-moods library, queue bridge, search-mode
   tab-bar hiding, opening shine, ratings + backup codes, username.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { esc, ico, artUrl, fmtAgo } = U;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));

  function pref(k, v) { return L.pref(k, v); }
  function toast(msg, icon) { try { UI.toast(msg, icon || 'sparkle'); } catch (e) {} }
  function haptic(n) { try { UI.haptic(n || 6); } catch (e) {} }

  /* ── 1 · preferences → DOM ─────────────────────────────────────── */
  function ultraOn() { try { return !!L.pref('ultraPro'); } catch (e) { return false; } }
  function effectiveShine() {
    return !!(ultraOn() || (L.pref('shine') && L.pref('motion')));
  }
  function applyAll() {
    const html = document.documentElement;
    const theme = String(L.pref('theme') || 'mono');
    html.dataset.theme = theme;
    try { if (U && U.applyThemeVars) U.applyThemeVars(theme); } catch (e) {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const TC = { mono: '#050508', rose: '#070406', crimson: '#050203', violet: '#05030a', emerald: '#030706', rainbow: '#fbf6ff', sapphire: '#03060f', aurora: '#020b0c', gold: '#080601', neon: '#0a020d', titanium: '#06080a' };
      const tm = (U.THEMES || []).find((x) => x.key === theme);
      meta.setAttribute('content', (tm && tm.p && tm.p.bg) || TC[theme] || '#050508');
    }
    const ultra = ultraOn();
    /* v3.3.3: Ultra Pro Max Graphics overrides every quiet mode — full glow,
       all motion, shine and haptics stay live while it is switched on. */
    const g = ultra ? 'full' : String(L.pref('glow') || 'soft');
    const smooth = ultra ? false : !!L.pref('smooth');
    const extreme = ultra ? false : !!L.pref('extreme');
    html.classList.toggle('ultra-max', ultra);
    html.classList.toggle('glow-soft', g === 'soft' && !extreme);
    html.classList.toggle('glow-off', g === 'off' || extreme);
    html.classList.toggle('motion-off', ultra ? false : (!L.pref('motion') || extreme));
    html.classList.toggle('shine-on', effectiveShine());
    html.classList.toggle('touchfx-off', L.pref('touchFx') === false || extreme);
    html.classList.toggle('saver-on', ultra ? false : !!L.pref('dataSaver'));
    html.classList.toggle('haptics-off', ultra ? false : L.pref('haptics') === false);
    html.classList.toggle('perf-smooth', smooth);
    html.classList.toggle('perf-extreme', extreme);
    if (document.body) {
      document.body.classList.toggle('ultra-max', ultra);
      document.body.classList.toggle('saver-on', ultra ? false : !!L.pref('dataSaver'));
      document.body.classList.toggle('perf-smooth', smooth);
      document.body.classList.toggle('perf-extreme', extreme);
    }
  }

  /* ── 2 · performance modes ─────────────────────────────────────── */
  function setPerfMode(key, val, opts) {
    if (key !== 'smooth' && key !== 'extreme' && key !== 'ultraPro') return false;
    const on = !!val;
    const quiet = !!(opts && opts.silent);
    if (key === 'ultraPro') {
      if (on) {
        try {
          L.pref('ultraRestore', {
            smooth: !!L.pref('smooth'), extreme: !!L.pref('extreme'),
            motion: L.pref('motion') !== false, glow: String(L.pref('glow') || 'soft'),
            shine: !!L.pref('shine'), haptics: L.pref('haptics') !== false,
            alwaysVideo: !!L.pref('alwaysVideo'), dataSaver: !!L.pref('dataSaver'),
          });
        } catch (e) {}
        L.pref('ultraPro', true);
        L.pref('smooth', false); L.pref('extreme', false);
        L.pref('motion', true); L.pref('glow', 'full'); L.pref('shine', true); L.pref('haptics', true);
        L.pref('alwaysVideo', true); L.pref('dataSaver', false);
      } else {
        L.pref('ultraPro', false);
        try {
          const ur = L.pref('ultraRestore');
          if (ur && typeof ur === 'object') {
            L.pref('smooth', !!ur.smooth); L.pref('extreme', !!ur.extreme);
            L.pref('motion', ur.motion !== false); L.pref('glow', ur.glow || 'soft');
            L.pref('shine', !!ur.shine); L.pref('haptics', ur.haptics !== false);
            L.pref('alwaysVideo', !!ur.alwaysVideo); L.pref('dataSaver', !!ur.dataSaver);
            L.pref('ultraRestore', null);
          } else { L.pref('motion', true); L.pref('glow', 'full'); L.pref('shine', true); L.pref('haptics', true); }
        } catch (e) {}
      }
      applyAll();
      try { if (window.App && App.applyPrefs) App.applyPrefs(); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent('moetify:perf', { detail: { smooth: !!L.pref('smooth'), extreme: !!L.pref('extreme'), ultraPro: !!L.pref('ultraPro') } })); } catch (e) {}
      setTimeout(() => { try { if (window.V160 && V160.refreshVideoQuality) V160.refreshVideoQuality(); } catch (e) {} }, 140);
      if (!quiet) toast(on ? 'Ultra Pro Max Graphics on — every effect unlocked, 1080p video' : 'Ultra Pro Max Graphics off', on ? 'sparkle' : 'check');
      return on;
    }
    if (on) {
      /* switching another perf mode on leaves Ultra Pro Max */
      if (L.pref('ultraPro')) { L.pref('ultraPro', false); L.pref('ultraRestore', null); }
      if (key === 'smooth') { L.pref('smooth', true); L.pref('extreme', false); }
      else { L.pref('extreme', true); L.pref('smooth', false); }
      /* v2.7.5: Smooth no longer turns shine / touch effects off ? every
         animation and effect keeps running in every mode. Only Extreme
         (opt-in bare-minimum) drops motion. */
      if (key === 'extreme') {
        /* v3.1.3: remember the user's real motion/glow prefs so switching
           Extreme off restores the app's normal animated behaviour. */
        try {
          if (!L.pref('extreme')) L.pref('extremeRestore', {
            motion: L.pref('motion') !== false,
            glow: String(L.pref('glow') || 'soft'),
            haptics: L.pref('haptics') !== false,
          });
        } catch (e) {}
        L.pref('glow', 'off'); L.pref('haptics', false); L.pref('motion', false); L.pref('shine', false);
      }
      /* v2.8.6: Smooth keeps motion on but scroll shine off */
      else { L.pref('motion', true); L.pref('shine', false); }
      L.pref('touchFx', false); /* v2.8.2: touch effect removed permanently */
    } else {
      L.pref(key, false);
      if (key === 'extreme') {
        try {
          const rr = L.pref('extremeRestore');
          if (rr && typeof rr === 'object') {
            L.pref('motion', rr.motion !== false);
            L.pref('glow', rr.glow || 'soft');
            L.pref('haptics', rr.haptics !== false);
            L.pref('extremeRestore', null);
          } else {
            L.pref('motion', true); L.pref('glow', 'soft'); L.pref('haptics', true);
          }
        } catch (e) {}
      }
    }
    applyAll();
    try { if (window.App && App.applyPrefs) App.applyPrefs(); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('moetify:perf', { detail: { smooth: !!L.pref('smooth'), extreme: !!L.pref('extreme') } })); } catch (e) {}
    if (!quiet) {
      if (on) toast(key === 'extreme' ? 'Extreme Bhikhari phone on — bare-minimum load' : 'Smooth mode on — full animations, lighter glass', key === 'extreme' ? 'bolt' : 'sparkle');
      else toast(key === 'extreme' ? 'Extreme mode off' : 'Smooth mode off', 'check');
    }
    return on;
  }

  /* refresh button beside the sheet X: re-apply everything and reload the
     visible tab from a clean slate */
  function refreshNow() {
    applyAll();
    try { if (window.Player && Player.resetPalette) Player.resetPalette(); } catch (e) {}
    try { if (window.Player && Player.current && Player.refreshPalette) Player.refreshPalette(); } catch (e) {}
    try {
      const tab = window.App && App.tab;
      if (tab === 'home' && window.Views) {
        if (Views.renderLibraryBody && App.tab === 'library') Views.renderLibraryBody();
        Views.loadHome(true);
      } else if (window.App && App.refreshCurrentTab) {
        App.refreshCurrentTab();
      }
    } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('moetify:refresh')); } catch (e) {}
  }

  function refreshVideoQuality() {
    applyAll();
    const cur = window.Player && Player.current;
    if (!cur || !window.Features) return;
    const active = !!(Features.videoModeActive && Features.videoModeActive());
    const npOpen = !!(window.PlayerUI && PlayerUI.npOpen);
    if (!active && !npOpen) return;
    restartVideo(cur, active || (Features.alwaysVideoOn && Features.alwaysVideoOn()));
  }
  function restartVideo(track, forceStart) {
    if (!track || !window.Features) return;
    try { Features.stopVideoMode(); } catch (e) {}
    const go = () => {
      if (!window.Player || !Player.current || Player.current.video_id !== track.video_id) return;
      const alt = L.altVideo ? L.altVideo(track.video_id) : null;
      const want = forceStart || !!alt || !!(window.Features && Features.alwaysVideoOn && Features.alwaysVideoOn());
      if (!want) return;
      try {
        const p = Features.startVideoMode();
        if (p && p.catch) p.catch(() => {});
      } catch (e) {}
    };
    /* short tick so the sheet's close animation hands the stage back first */
    setTimeout(go, 90);
  }

  /* ── 3 · first-run optimising prompt ───────────────────────────── */
  function perfClass() {
    try {
      const n = window.MoetifyNative;
      if (n && typeof n.getPerformanceClass === 'function') {
        const c = String(n.getPerformanceClass() || '').toLowerCase();
        if (c === 'low' || c === 'extreme') return 'low';
        if (c === 'weak' || c === 'mid') return 'weak';
        if (c === 'good' || c === 'high') return 'good';
      }
    } catch (e) {}
    let cores = 4, mem = 4;
    try { cores = Number(navigator.hardwareConcurrency) || 4; } catch (e) {}
    try { mem = Number(navigator.deviceMemory) || 4; } catch (e) {}
    let save = false;
    try { save = !!(navigator.connection && navigator.connection.saveData); } catch (e) {}
    if (cores <= 4 && mem <= 2) return 'low';
    if (cores <= 4 || mem <= 3 || save) return 'weak';
    return 'good';
  }

  let optEl = null;
  function closeOptPrompt() {
    if (!optEl) return;
    const el = optEl; optEl = null;
    el.classList.add('out');
    setTimeout(() => { try { el.remove(); } catch (e) {} }, 320);
  }
  function showOptPrompt() {
    if (optEl || !document.body) return;
    const cls = perfClass();
    const rec = cls === 'low' ? 'extreme' : (cls === 'weak' ? 'smooth' : '');
    const on = !!(L.pref('smooth') || L.pref('extreme'));
    const label = cls === 'low' ? 'Extreme Bhikhari phone' : (cls === 'weak' ? 'Smooth mode' : 'Full effects');
    const sub = cls === 'low'
      ? 'Weak phone detected — bare-minimum load, 480p video, no glow.'
      : cls === 'weak' ? 'Modest phone detected — lighter glass, calmer motion, shine off.'
      : 'Phone looks fast — every animation stays on.';
    const el = document.createElement('div');
    el.className = 'v16-opt glass' + (on ? ' on' : '');
    el.id = 'v16-opt';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Optimise MOETIFY for this phone');
    el.innerHTML = `<span class="vo-ico">${ico(cls === 'good' ? 'sparkle' : 'bolt', 18)}</span>
      <div class="vo-tx"><b>Optimise for this phone?</b><span data-vo-sub>${esc(sub)}</span><small data-vo-mode>${esc(on ? label + ' is on' : 'Optimising is off')}</small></div>
      <button class="switch ${on ? 'on' : ''}" data-vo-toggle aria-label="Toggle optimising"></button>
      <button class="vo-done" data-vo-done aria-label="Done">${ico('check', 16)}</button>`;
    document.body.appendChild(el);
    optEl = el;
    const sw = el.querySelector('[data-vo-toggle]');
    const subEl = el.querySelector('[data-vo-sub]');
    const modeEl = el.querySelector('[data-vo-mode]');
    sw.addEventListener('click', () => {
      const isOn = sw.classList.toggle('on');
      el.classList.toggle('on', isOn);
      if (isOn) {
        const k = rec || 'smooth';
        setPerfMode(k, true);
        modeEl.textContent = (k === 'extreme' ? 'Extreme Bhikhari phone' : 'Smooth mode') + ' is on';
        subEl.textContent = k === 'extreme' ? 'Bare-minimum load, 480p video, no glow.' : 'Lighter glass, calmer motion, shine off.';
      } else {
        L.pref('smooth', false); L.pref('extreme', false);
        applyAll();
        modeEl.textContent = 'Optimising is off';
        subEl.textContent = 'Full effects stay on.';
        toast('Optimising off — full effects', 'sparkle');
      }
      haptic(8);
    });
    el.querySelector('[data-vo-done]').addEventListener('click', () => {
      L.pref('perfPrompted', true);
      closeOptPrompt();
      haptic(6);
    });
  }
  /* v1.6.1: completely silent. Auto-detect the device tier once and turn on
     Smooth / Extreme Bhikhari on weak/low phones — never ask, never popup. */
  function scheduleFirstRun() {
    /* v2.4: performance modes are manual-only. First run never flips Smooth or
       Extreme on behind the listener's back; the device check only remembers
       that it ran so nothing pops a prompt. */
    if (L.pref('perfPrompted')) return;
    L.pref('perfPrompted', true);
  }
  /* legacy export kept as a no-op so older callers can never surface a popup */
  function showOptPrompt() { try { const old = document.getElementById('v16-opt'); if (old) old.remove(); } catch (e) {} }

  /* ── 4 · opening shine sweep (skipped in Smooth / Extreme) ─────── */
  let openShineDone = false;
  function playOpenShine() {
    if (openShineDone || !document.body) return;
    /* v2.8.1: the opening shout plays in Smooth too — only Extreme / motion-off skip it */
    if (L.pref('extreme') || L.pref('motion') === false) return;
    openShineDone = true;
    const d = document.createElement('div');
    d.className = 'v16-shine';
    d.setAttribute('aria-hidden', 'true');
    document.body.appendChild(d);
    setTimeout(() => { try { d.remove(); } catch (e) {} }, 1900);
  }
  function watchOpening() {
    const html = document.documentElement;
    let armed = false;
    const fire = () => {
      if (armed) return;
      if (html.classList.contains('revealed')) {
        armed = true;
        const after = () => setTimeout(playOpenShine, 120);
        if (window.LaunchFilm && LaunchFilm.isOpen && LaunchFilm.isOpen()) {
          const h = (ev) => {
            if (ev && ev.detail && ev.detail.kind && ev.detail.kind !== 'close') return;
            window.removeEventListener('moetify:launchfilm', h);
            after();
          };
          window.addEventListener('moetify:launchfilm', h);
        } else {
          after();
        }
      }
    };
    try {
      const mo = new MutationObserver(() => { if (html.classList.contains('revealed')) { mo.disconnect(); fire(); } });
      mo.observe(html, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
    setTimeout(fire, 1600);
  }

  /* ── 5 · username (auto-detect from the device where possible) ─── */
  function detectUsername() {
    let cur = String(L.pref('username') || '').trim();
    if (cur) return cur;
    try {
      const n = window.MoetifyNative;
      if (n) {
        const cand = (typeof n.getAccountName === 'function' && n.getAccountName()) ||
                     (typeof n.getUsername === 'function' && n.getUsername()) || '';
        const name = String(cand || '').split(/[@\s]/)[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24);
        if (name && name.length >= 2) { L.pref('username', name); return name; }
      }
    } catch (e) {}
    return cur;
  }
  function username() { return detectUsername() || ''; }
  function displayName() { return username() || 'there'; }
  function setUsername(name) {
    const clean = String(name || '').trim().replace(/[<>]/g, '').slice(0, 24);
    L.pref('username', clean);
    try { document.querySelectorAll('[data-username]').forEach((el) => { el.textContent = clean || 'there'; }); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('moetify:username', { detail: { username: clean } })); } catch (e) {}
    return clean;
  }

  /* ── 6 · audio → video picker ──────────────────────────────────── */
  function openVideoPicker(track) {
    const t = track || (window.Player && Player.current);
    if (!t || !t.video_id) { toast('Play a song first', 'music'); return; }
    const curAlt = (L.altVideo && L.altVideo(t.video_id)) || null;
    const html = `<div class="vp-wrap">
      <div class="vp-now"><span class="vp-nowart">${t.thumbnail ? `<img src="${esc(artUrl(t.thumbnail, 96))}" alt="" onerror="this.style.opacity='0'">` : ''}</span>
        <div class="vp-nowtx"><b class="ellip">${esc(t.title || 'Song')}</b><span class="ellip">${esc(t.artist || '')}</span></div></div>
      <label class="field vp-field">${ico('search', 17)}<input id="vp-q" placeholder="Search a song, artist or video…" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>
      <div class="vp-auto" data-vp-auto>
        <button class="vp-row ${curAlt ? '' : 'on'}" data-vp-pick="auto">
          <span class="vp-art vp-autoart">${ico('sparkle', 20)}</span>
          <span class="vp-tx"><b>Auto · best official video</b><small>MOETIFY picks the matching video, falls back to artwork</small></span>
          <span class="vp-on">${ico('check', 16)}</span>
        </button>
      </div>
      <div class="vp-list" id="vp-list"><div class="vp-loading"><i></i><i></i><i></i></div></div>
    </div>`;
    let seq = 0, chosenId = curAlt ? curAlt.id : '';
    const s = UI.sheet({
      title: 'Audio → Video', sub: 'Pick the video that plays for this song',
      html, className: 'vp-sheet',
      onMount(sheet) {
        const inp = sheet.body.querySelector('#vp-q');
        const list = sheet.body.querySelector('#vp-list');
        const autoRow = sheet.body.querySelector('[data-vp-pick="auto"]');
        autoRow.classList.toggle('on', !chosenId);
        const select = (pick) => {
          if (!pick) {
            L.setAltVideo(t.video_id, null);
            chosenId = '';
            toast('Video set to Auto', 'video');
          } else {
            L.setAltVideo(t.video_id, pick);
            chosenId = pick.id;
            toast(`Video set · ${pick.title || 'chosen video'}`, 'video');
          }
          haptic(8);
          sheet.close();
          /* v1.6.1: sync Home now-playing + Now Playing artwork immediately
             when a song's music video is switched, then restart the video. */
          try { if (window.PlayerUI && PlayerUI.npOpen && PlayerUI.updateNpNow) PlayerUI.updateNpNow(true); } catch (e) {}
          try { if (window.Views && Views.refreshHomeResume) Views.refreshHomeResume(); } catch (e) {}
          try { window.dispatchEvent(new CustomEvent('moetify:altvideo', { detail: { track: t, alt: pick || null } })); } catch (e) {}
          restartVideo(t, !!pick || !!(window.Features && Features.alwaysVideoOn && Features.alwaysVideoOn()));
        };
        autoRow.addEventListener('click', () => select(null));
        const paint = (rows) => {
          if (!rows.length) { list.innerHTML = `<div class="vp-empty">No videos came back for that search — try another song or artist.</div>`; return; }
          list.innerHTML = rows.map((r) => `<button class="vp-row ${String(r.video_id) === String(chosenId) ? 'on' : ''}" data-vp-pick="${esc(r.video_id)}" data-vp-title="${esc(r.title || '')}" data-vp-author="${esc(r.channel || r.artist || r.author || '')}" data-vp-thumb="${esc(r.thumbnail || '')}">
            <span class="vp-art">${r.thumbnail ? `<img src="${esc(artUrl(r.thumbnail, 160))}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">` : ico('video', 18)}</span>
            <span class="vp-tx"><b class="clamp2">${esc(r.title || 'Video')}</b><small class="ellip">${esc(r.channel || r.artist || r.author || '')}</small></span>
            <span class="vp-on">${ico('check', 16)}</span>
          </button>`).join('');
          list.querySelectorAll('[data-vp-pick]').forEach((b) => b.addEventListener('click', () => select({
            id: b.dataset.vpPick, title: b.dataset.vpTitle || '', author: b.dataset.vpAuthor || '', thumb: b.dataset.vpThumb || '',
          })));
        };
        const run = async () => {
          const q = (inp.value || '').trim() || `${t.title || ''} ${t.artist || ''}`.trim();
          const my = ++seq;
          list.innerHTML = `<div class="vp-loading"><i></i><i></i><i></i></div>`;
          try {
            const d = await API.get('/api/search', { q, scope: 'videos', limit: 14 }, { timeout: 20000 });
            if (my !== seq) return;
            let rows = (d && d.tracks) || [];
            if (!rows.length && q !== `${t.title || ''} ${t.artist || ''}`.trim()) {
              try { const d2 = await API.get('/api/search', { q: `${t.title || ''} ${t.artist || ''}`, scope: 'videos', limit: 12 }, { timeout: 20000 }); if (my === seq) rows = (d2 && d2.tracks) || []; } catch (e) {}
            }
            if (my === seq) paint(rows);
          } catch (e) {
            if (my === seq) list.innerHTML = `<div class="vp-empty">Could not search videos right now. Check the connection and try again.</div>`;
          }
        };
        let deb = 0;
        inp.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(run, 320); });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(deb); run(); } });
        inp.value = `${t.title || ''} ${t.artist || ''}`.trim();
        run();
      },
    });
    return s;
  }

  /* ── 7 · all moods library ─────────────────────────────────────── */
  let moodsCache = { at: 0, data: null };
  function flattenMoods(moods) {
    const out = [];
    const seen = new Set();
    ((moods && moods.sections) || []).forEach((sec) => {
      (sec.items || []).forEach((it) => {
        if (!it || !it.params) return;
        const key = String(it.params) + '|' + String(it.title || '');
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ params: it.params, title: it.title || '', thumb: it.thumbnail || '', group: sec.title || 'Moods' });
      });
    });
    return out;
  }
  async function openAllMoods() {
    const disc = window.Views && Views.state && Views.state.discover;
    let data = (disc && disc.moods) || (moodsCache.data && Date.now() - moodsCache.at < 10 * 60 * 1000 ? moodsCache.data : null);
    if (!data) {
      try {
        data = await API.get('/api/moods', null, { timeout: 20000 });
        moodsCache = { at: Date.now(), data };
      } catch (e) { data = null; }
    }
    const items = flattenMoods(data);
    const groups = [];
    items.forEach((it) => { if (groups.indexOf(it.group) < 0) groups.push(it.group); });
    const html = `<div class="am-wrap">
      <label class="field am-field">${ico('search', 17)}<input id="am-q" placeholder="Search all ${items.length} moods &amp; genres…" autocomplete="off" spellcheck="false"></label>
      <div class="am-groups" id="am-groups">${groups.map((g) => `<button class="chip am-chip" data-am-group="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      <div class="am-count" id="am-count">${items.length} moods across ${groups.length} groups</div>
      <div class="mood-grid am-grid" id="am-grid"></div>
    </div>`;
    const s = UI.sheet({
      title: 'All moods', sub: 'Every mood & genre in one place', html, className: 'am-sheet', flush: false,
      onMount(sheet) {
        const inp = sheet.body.querySelector('#am-q');
        const grid = sheet.body.querySelector('#am-grid');
        const count = sheet.body.querySelector('#am-count');
        let group = '';
        const paint = () => {
          const term = (inp.value || '').trim().toLowerCase();
          let list = items.filter((it) => (!group || it.group === group) && (!term || (it.title + ' ' + it.group).toLowerCase().indexOf(term) >= 0));
          count.textContent = list.length ? `${list.length} mood${list.length === 1 ? '' : 's'}${group ? ' · ' + group : ''}` : 'No moods match that search';
          grid.innerHTML = list.map((it) => {
            const th = it.thumb ? artUrl(it.thumb, 180) : '';
            return `<button class="mood-tile tap" data-am-params="${esc(it.params)}" data-am-title="${esc(it.title)}" data-am-thumb="${esc(it.thumb)}">
              <span class="mt-art">${th ? `<img src="${esc(th)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">` : `<span class="mt-ph">${ico('music', 18)}</span>`}</span>
              <span class="mt-name ellip">${esc(it.title)}</span>
              <span class="mt-play">${ico('play', 11)}</span>
            </button>`;
          }).join('');
        };
        grid.addEventListener('click', (e) => {
          const b = e.target.closest('[data-am-params]');
          if (!b) return;
          haptic(6);
          const params = b.dataset.amParams, title = b.dataset.amTitle || 'Mood', thumb = b.dataset.amThumb || '';
          sheet.close();
          setTimeout(() => { try { Views.openMood(params, title, thumb); } catch (err) {} }, 160);
        });
        sheet.body.querySelectorAll('[data-am-group]').forEach((c) => c.addEventListener('click', () => {
          const g = c.dataset.amGroup;
          group = group === g ? '' : g;
          sheet.body.querySelectorAll('[data-am-group]').forEach((x) => x.classList.toggle('on', x.dataset.amGroup === group));
          paint();
        }));
        inp.addEventListener('input', U.rafThrottle(paint));
        paint();
      },
    });
    return s;
  }
  function openMoodByTitle(title) {
    const disc = window.Views && Views.state && Views.state.discover;
    const data = (disc && disc.moods) || moodsCache.data;
    const items = flattenMoods(data);
    const term = String(title || '').toLowerCase().trim();
    const hit = items.find((it) => it.title.toLowerCase() === term) || items.find((it) => it.title.toLowerCase().indexOf(term) >= 0);
    if (hit && window.Views && Views.openMood) { Views.openMood(hit.params, hit.title, hit.thumb); return true; }
    return false;
  }

  /* ── 8 · ratings + backup codes ────────────────────────────────── */
  function starsHtml(n, cls) {
    let out = '';
    for (let i = 1; i <= 5; i++) out += `<span class="rt-star ${i <= n ? 'on' : ''}">${ico('star', 15)}</span>`;
    return `<span class="rt-stars ${cls || ''}" aria-label="${n} out of 5 stars">${out}</span>`;
  }
  function ratingHtml() {
    const r = L.ratings ? L.ratings() : { mine: 0, inbox: [] };
    const count = r.inbox.length;
    const avg = count ? (r.inbox.reduce((a, x) => a + (Number(x.stars) || 0), 0) / count) : 0;
    const mine = Number(L.pref('rated') || 0);
    return `<div class="set-sec" id="v16-rating-sec">
      <div class="set-sec-title">Rate MOETIFY</div>
      <div class="rt-box glass ${mine ? 'rated' : ''}" data-rt-box>
        <div class="rt-main">
          <div class="rt-lbl"><b data-rt-title>${mine ? 'Thank you for rating!' : 'How is MOETIFY treating you?'}</b><span data-rt-sub>${mine ? 'Your ' + mine + '-star rating is saved on this device.' : 'Tap a star — it only takes a second.'}</span></div>
          <div class="rt-pick" data-rt-pick role="radiogroup" aria-label="Rate MOETIFY from 1 to 5 stars">
            ${[1, 2, 3, 4, 5].map((i) => `<button class="rt-btn" data-rt-star="${i}" aria-label="${i} star${i === 1 ? '' : 's'}">${ico('star', 22)}</button>`).join('')}
          </div>
        </div>
        <div class="rt-thanks" data-rt-thanks aria-hidden="true"><span class="rt-thanks-ico">${ico('heartFill', 26)}</span><b>${mine ? mine + ' / 5 — thank you!' : ''}</b></div>
      </div>
      <button class="act-row rt-inbox-row" data-open="ratings">
        <span class="act-ico">${ico('heartFill', 18)}</span>
        <span class="act-txt"><b>Ratings inbox <span class="rt-badge" data-rt-count>${count}</span></b><span>${count ? 'Average ' + avg.toFixed(1) + ' / 5 from ' + count + ' rating' + (count === 1 ? '' : 's') + ' — see who rated' : 'Ratings you and other users share show up here'}</span></span>
        <span class="chev">${ico('chev', 17)}</span>
      </button>
    </div>`;
  }
  function bindRating(root) {
    const b = (root || document).querySelector('#v16-rating-sec');
    if (!b) return;
    const box = b.querySelector('[data-rt-box]');
    const pick = b.querySelector('[data-rt-pick]');
    const title = b.querySelector('[data-rt-title]');
    const sub = b.querySelector('[data-rt-sub]');
    const thanks = b.querySelector('[data-rt-thanks]');
    if (!pick) return;
    const paintPick = (n) => pick.querySelectorAll('[data-rt-star]').forEach((el) => el.classList.toggle('hot', Number(el.dataset.rtStar) <= n));
    pick.querySelectorAll('[data-rt-star]').forEach((el) => {
      el.addEventListener('pointerenter', () => { if (!box.classList.contains('rated')) paintPick(Number(el.dataset.rtStar)); });
      el.addEventListener('click', () => {
        if (box.classList.contains('rated')) return;
        const n = Number(el.dataset.rtStar) || 0;
        if (!n) return;
        try { L.rate(n); } catch (e) {}
        paintPick(n);
        haptic(12);
        title.textContent = 'Thank you for rating!';
        sub.textContent = `Your ${n}-star rating is saved on this device.`;
        thanks.querySelector('b').textContent = `${n} / 5 — thank you!`;
        box.classList.add('rated', 'pop');
        box.classList.remove('pop');
        void box.offsetWidth;
        box.classList.add('pop');
        setTimeout(() => {
          box.classList.add('fold');
        }, 1250);
        refreshInboxRow(b);
        try { window.dispatchEvent(new CustomEvent('moetify:rated', { detail: { stars: n } })); } catch (e) {}
      });
    });
    pick.addEventListener('pointerleave', () => { if (!box.classList.contains('rated')) paintPick(0); });
    if (box.classList.contains('rated')) {
      paintPick(Number(L.pref('rated') || 0));
      const th = thanks.querySelector('b');
      if (th && !th.textContent) th.textContent = `${Number(L.pref('rated') || 0)} / 5 — thank you!`;
    }
    const row = b.querySelector('[data-open="ratings"]');
    if (row) row.addEventListener('click', () => { try { ratingsSheet(); } catch (e) {} });
  }
  function refreshInboxRow(scope) {
    const root = scope || document;
    const r = L.ratings();
    root.querySelectorAll('[data-rt-count]').forEach((el) => { el.textContent = String(r.inbox.length); });
    root.querySelectorAll('.rt-inbox-row .act-txt > span:last-child').forEach((el) => {
      const n = r.inbox.length;
      const avg = n ? (r.inbox.reduce((a, x) => a + (Number(x.stars) || 0), 0) / n) : 0;
      el.textContent = n ? `Average ${avg.toFixed(1)} / 5 from ${n} rating${n === 1 ? '' : 's'} — see who rated` : 'Ratings you and other users share show up here';
    });
  }
  function ratingsSheet() {
    const paint = () => {
      const body = sheet.body;
      const r = L.ratings();
      const n = r.inbox.length;
      const avg = n ? (r.inbox.reduce((a, x) => a + (Number(x.stars) || 0), 0) / n) : 0;
      const top = `<div class="rti-hero glass"><div class="rti-avg"><b>${n ? avg.toFixed(1) : '—'}</b><span>out of 5</span></div><div class="rti-meta"><b>${n} rating${n === 1 ? '' : 's'}</b><span>Who rated MOETIFY — every entry carries the name, stars and time.</span></div></div>`;
      const rows = r.inbox.slice(0, 100).map((x) => `<div class="rti-row glass">
          <span class="rti-av">${esc(String(x.from || 'L').slice(0, 1).toUpperCase())}</span>
          <div class="rti-tx"><b class="ellip">${esc(x.from || 'Listener')}</b><small>${esc(x.at ? fmtAgo(x.at) : '')}${x.note ? ' · ' + esc(x.note) : ''}</small></div>
          ${starsHtml(Number(x.stars) || 0)}
        </div>`).join('');
      body.innerHTML = `${top}
        ${rows || '<div class="q-hint" style="padding:18px 6px">No ratings yet. Rate MOETIFY from Settings and your entry lands here.</div>'}
        <div class="rti-actions">
          <button class="btn btn-glass btn-sm" data-rti-export>${ico('share', 15)} Copy ratings code</button>
          <button class="btn btn-glass btn-sm" data-rti-import>${ico('down2', 15)} Import ratings code</button>
        </div>`;
      const ex = body.querySelector('[data-rti-export]');
      if (ex) ex.addEventListener('click', async () => {
        const code = ratingsCode();
        let ok = false;
        try { await navigator.clipboard.writeText(code); ok = true; } catch (e) {}
        if (!ok) { try { const ta = document.createElement('textarea'); ta.value = code; ta.style.position = 'fixed'; ta.style.left = '-9999px'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); ok = true; } catch (e) {} }
        toast(ok ? 'Ratings code copied' : 'Could not copy — code is in the console', 'check');
        if (!ok) console.log(code);
      });
      const im = body.querySelector('[data-rti-import]');
      if (im) im.addEventListener('click', async () => {
        const code = await UI.prompt({ title: 'Import ratings code', message: 'Paste a ratings code from another MOETIFY device.', multiline: true, placeholder: 'MOETIFYR1:…', confirm: 'Import' });
        if (!code) return;
        try {
          const added = importRatingsCode(code);
          toast(added ? `Added ${added} rating${added === 1 ? '' : 's'}` : 'No new ratings in that code', added ? 'check' : 'sad');
          refreshInboxRow(document);
          paint();
        } catch (e) { toast('That ratings code is not valid', 'sad'); }
      });
    };
    const sheet = UI.sheet({
      title: 'Ratings inbox', sub: 'Who rated MOETIFY', html: `<div class="rti-wrap"></div>`,
      onMount(s) { s.body.innerHTML = `<div class="rti-wrap"></div>`; paint(); },
    });
    return sheet;
  }
  function b64e(s) { try { return btoa(unescape(encodeURIComponent(String(s)))); } catch (e) { return ''; } }
  function b64d(s) { try { return decodeURIComponent(escape(atob(String(s).trim()))); } catch (e) { return ''; } }
  function exportCode() {
    try { return 'MOETIFY1:' + b64e(L.exportData()); } catch (e) { return ''; }
  }
  function importCode(code) {
    let raw = String(code || '').trim();
    if (!raw) throw new Error('empty');
    if (/^MOETIFY1:/i.test(raw)) raw = b64d(raw.replace(/^MOETIFY1:/i, ''));
    if (!raw) throw new Error('bad code');
    return L.importData(raw);
  }
  function ratingsCode() {
    try { return 'MOETIFYR1:' + b64e(JSON.stringify({ app: 'moetify-ratings', at: Date.now(), ratings: L.ratings() })); } catch (e) { return ''; }
  }
  function importRatingsCode(code) {
    let raw = String(code || '').trim();
    if (/^MOETIFYR1:/i.test(raw)) raw = b64d(raw.replace(/^MOETIFYR1:/i, ''));
    const data = JSON.parse(raw);
    if (!data || data.app !== 'moetify-ratings') throw new Error('bad ratings code');
    const list = (data.ratings && data.ratings.inbox) || [];
    return L.importRatings(list);
  }
  function parseBackup(code) {
    let raw = String(code || '').trim();
    if (/^MOETIFY1:/i.test(raw)) raw = b64d(raw.replace(/^MOETIFY1:/i, ''));
    const data = JSON.parse(raw);
    if (!data || data.app !== 'moetify') throw new Error('not a moetify backup');
    return data;
  }

  /* ── 9 · settings control surface (AI + quick actions) ─────────── */
  const THEME_WORDS = [
    [/sapphire|midnight blue|ocean blue|blue/, 'sapphire'], [/aurora|teal|cyan/, 'aurora'], [/gold|royal|golden|amber/, 'gold'],
    [/neon|magenta|hot pink/, 'neon'], [/titanium|chrome|silver|steel/, 'titanium'],
    [/pink|rose|baby/, 'rose'], [/crimson|dark red|blood|red/, 'crimson'], [/violet|purple|premium violet/, 'violet'],
    [/emerald|green/, 'emerald'], [/rainbow|colourful|colorful/, 'rainbow'], [/mono|graphite|grey|gray|black|default/, 'mono'],
  ];
  function control(key, value) {
    const k = String(key || '').toLowerCase();
    if (k === 'theme') {
      let v = String(value || '').toLowerCase();
      if (!U.THEMES.some((t) => t.key === v)) {
        for (const [re, t] of THEME_WORDS) if (re.test(v)) { v = t; break; }
      }
      if (!U.THEMES.some((t) => t.key === v)) return false;
      L.pref('theme', v);
      applyAll();
      try { if (window.Sheets && Sheets.settings && document.querySelector('.sheet.open')) {/* opened sheet repainted on next open */ } } catch (e) {}
      return (U.THEMES.find((t) => t.key === v) || {}).name || v;
    }
    if (k === 'quality') {
      const n = String(value == null ? '' : value).replace(/[^0-9]/g, '');
      const map = { 2160: '2160', 4: '2160', 1080: '1080', 720: '720', 480: '480', 360: '360' };
      const v = map[n] || map[String(n).slice(0, 2)] || '';
      if (!v) return false;
      L.pref('quality', v);
      refreshVideoQuality();
      return v === '2160' ? '4K (capped 1080p)' : v + 'p';
    }
    if (k === 'smooth' || k === 'extreme') return setPerfMode(k, value !== false && value !== 'off' && value !== 0);
    if (['glow', 'shine', 'motion', 'haptics', 'touchFx', 'dataSaver', 'alwaysVideo', 'normalize', 'autoPauseHeadset', 'autoResumeHeadset', 'swipeGestures', 'batterySaver', 'hiRes', 'radioOn', 'paletteFx'].indexOf(k) >= 0) {
      let v = value;
      if (v === 'on' || v === 'true') v = true;
      if (v === 'off' || v === 'false') v = false;
      if (k === 'glow') { const g = String(v).toLowerCase(); if (g !== 'full' && g !== 'soft' && g !== 'off') return false; L.pref('glow', g); applyAll(); return g; }
      L.pref(k, !!v);
      if (k === 'smooth' || k === 'extreme') { /* handled above */ }
      if (k === 'radioOn' && window.Player && Player.S) Player.S.radioOn = !!v;
      if (k === 'alwaysVideo' && v && window.Features && Player.current && window.PlayerUI && PlayerUI.npOpen && !L.pref('dataSaver')) {
        try { Promise.resolve(Features.startVideoMode()).then(() => { try { PlayerUI.paintVideoBtn(); } catch (e) {} }).catch(() => {}); } catch (e) {}
      }
      if (k === 'dataSaver' && v) { try { if (window.Features && Features.stopVideoMode) Features.stopVideoMode(); } catch (e) {} }
      if (k === 'batterySaver' && window.Extras && Extras.applyBatterySaver) { try { Extras.applyBatterySaver(); } catch (e) {} }
      applyAll();
      if (k === 'motion' || k === 'shine' || k === 'touchFx') { try { if (window.App && App.applyPrefs) App.applyPrefs(); } catch (e) {} }
      return !!v;
    }
    return false;
  }

  /* ── 10 · search-mode tab bar hiding ───────────────────────────── */
  /* v1.6.1: the bottom tab bar always stays visible, searching or not. */
  function syncSearching() {
    document.documentElement.classList.remove('v16-searching');
    if (document.body) document.body.classList.remove('v16-searching');
  }
  let gotoPatched = false;
  function patchGoto() {
    if (gotoPatched || !window.App || typeof App.goto !== 'function') return;
    gotoPatched = true;
    const orig = App.goto;
    App.goto = function (tab, opts) {
      const r = orig.apply(this, arguments);
      setTimeout(syncSearching, 0);
      return r;
    };
  }

  /* ── 11 · global click bridge (data-v16 + all moods) ───────────── */
  function installBridge() {
    document.addEventListener('click', (e) => {
      const v = e.target.closest('[data-v16]');
      if (v) {
        const act = v.dataset.v16;
        if (act === 'queue-play') {
          e.preventDefault(); e.stopPropagation();
          const i = Number(v.dataset.i);
          if (window.Player && isFinite(i) && Player.current) { try { Player.S.radioOn = true; Player.goTo(i); } catch (err) {} }
          haptic(6);
          return;
        }
        if (act === 'queue-open') {
          e.preventDefault(); e.stopPropagation();
          haptic(6);
          try { Sheets.queue(); } catch (err) {}
          return;
        }
      }
      const am = e.target.closest('[data-act="open-all-moods"]');
      if (am) {
        e.preventDefault(); e.stopPropagation();
        haptic(6);
        openAllMoods();
      }
    }, true);
    document.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'q') syncSearching();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.target && e.target.id === 'q') setTimeout(syncSearching, 0);
    }, true);
    window.addEventListener('popstate', () => setTimeout(syncSearching, 0));
    try {
      const tabView = document.getElementById('tab-view');
      if (tabView && window.MutationObserver) {
        const mo = new MutationObserver(() => { setTimeout(syncSearching, 0); });
        mo.observe(tabView, { childList: true, subtree: true });
      }
    } catch (e) {}
  }

  /* ── 12 · init ─────────────────────────────────────────────────── */
  let inited = false;
  function init() {
    if (inited) return;
    inited = true;
    applyAll();
    detectUsername();
    patchGoto();
    installBridge();
    watchOpening();
    try { window.Player && Player.on && Player.on('queue', () => { if (window.Views && Views.syncHomeQueue) Views.syncHomeQueue(); }); } catch (e) {}
    setTimeout(scheduleFirstRun, 1700);
    /* keep the perf prompt honest when prefs change elsewhere */
    try {
      L.on('pref', (d) => {
        if (d && (d.key === 'smooth' || d.key === 'extreme')) applyAll();
        if (d && d.key === 'rated') refreshInboxRow(document);
      });
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  window.addEventListener('load', () => { patchGoto(); syncSearching(); });

  window.V160 = {
    init, applyAll, setPerfMode, refreshNow, refreshVideoQuality, restartVideo,
    perfClass, showOptPrompt, username, displayName, detectUsername, setUsername,
    openVideoPicker, openAllMoods, openMoodByTitle, flattenMoods,
    ratingHtml, bindRating, ratingsSheet, refreshInboxRow,
    exportCode, importCode, exportData: exportCode, importData: importCode,
    ratingsCode, importRatingsCode, parseBackup, control,
    syncSearching, playOpenShine, effectiveShine,
    version: '3.3.3',
  };
})();
