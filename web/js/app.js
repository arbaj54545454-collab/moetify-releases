/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · app.js — boot ceremony, tab bar, actions, global delegates
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { $, $$, esc, ico, artUrl } = U;

  const TABS = [
    { key: 'home', label: 'Home', icon: 'home' },
    { key: 'world', label: 'World', icon: 'globe' },
    { key: 'search', label: 'Search', icon: 'search' },
    { key: 'library', label: 'Library', icon: 'library' },
  ];
  /* v2.7: Discover lives inside World as a card — reachable page, not a bottom tab */
  const EXTRA_TABS = ['discover'];

  const isServed = location.protocol === 'http:' || location.protocol === 'https:';
  const App = { tab: 'home', closing: false };
  let exitArmedAt = 0;

  /* ═══════════════════════ preference appliers ═══════════════════════ */
  function applyPrefs() {
    /* v1.6: theme pref drives the palette; V160.applyAll centralises the
       theme + glow + motion + smooth/extreme + shine gating. */
    if (window.V160 && typeof V160.applyAll === 'function') { try { V160.applyAll(); return; } catch (e) {} }
    document.documentElement.dataset.theme = String(L.pref('theme') || 'mono');
    const g = L.pref('glow');
    document.documentElement.classList.toggle('glow-soft', g === 'soft');
    document.documentElement.classList.toggle('glow-off', g === 'off');
    document.documentElement.classList.toggle('motion-off', !L.pref('motion'));
    document.documentElement.classList.toggle('shine-on', !!L.pref('shine') && !!L.pref('motion'));
    document.documentElement.classList.toggle('touchfx-off', L.pref('touchFx') === false || !!L.pref('extreme'));
    document.documentElement.classList.toggle('saver-on', !!L.pref('dataSaver'));
    document.documentElement.classList.toggle('perf-smooth', !!L.pref('smooth'));
    document.documentElement.classList.toggle('perf-extreme', !!L.pref('extreme'));
    document.body && document.body.classList.toggle('saver-on', !!L.pref('dataSaver'));
  }

  /* ═══════════════════════ tab bar ═══════════════════════ */
  /* v2.8.12: the same dock morphs into Social's five tabs while Social is
     open - icons and labels animate in place, border/glass stay untouched. */
  const S2_TABS = [
    { key: 'feed', label: 'Home', icon: 'home' },
    { key: 'discover', label: 'Explore', icon: 'compass' },
    { key: 'plus', label: 'Create', icon: 'plus' },
    { key: 'inbox', label: 'Chats', icon: 'chat' },
    { key: 'profile', label: 'Profile', icon: 'user' },
  ];
  let tabBarMode = 'app', tabBarActive = '';
  let tabMorphT = 0;
  function tabbarMarkup(mode) {
    if (mode === 'social') {
      return S2_TABS.map((t) => `<button class="tab${t.key === 'plus' ? ' tab-plus' : ''}" data-s2tab="${t.key}" aria-label="${t.label}">
        <span class="tico">${ico(t.icon, t.key === 'plus' ? 28 : 21)}${t.key === 'inbox' ? '<span class="tab-dot" data-s2badge="inbox" hidden></span>' : ''}</span><span class="tlbl">${t.label}</span>
      </button>`).join('');
    }
    return TABS.map((t) => `<button class="tab" data-tab="${t.key}" aria-label="${t.label}">
      <span class="tico">${ico(t.icon, 21)}</span><span class="tlbl">${t.label}</span>
    </button>`).join('') + `<button class="tab tab-chat" data-social-open aria-label="Social &amp; profile">
      <span class="tico">${ico('chat', 21)}<span class="tab-dot" data-social-dot hidden></span></span><span class="tlbl">Social</span>
    </button>`;
  }
  function paintBrandDot() {
    if (window.Social && typeof Social.updateBadgeDom === 'function') {
      try { Social.updateBadgeDom(); } catch (e) {}
    }
  }
  function paintTabbarDom(mode, active, animate) {
    const bar = $('#tabbar');
    if (!bar) return;
    /* v2.9.2: cold start leaves #tabbar empty (index.html ships it empty) and
       the initial mode already equals tabBarMode, so the first paint skipped
       innerHTML and the dock stayed blank until Social toggled modes. Also
       repaint whenever the nav has no children. */
    const changed = mode !== tabBarMode || !bar.firstElementChild;
    bar.classList.toggle('social-bar', mode === 'social');
    if (changed) {
      bar.innerHTML = tabbarMarkup(mode);
      tabBarMode = mode;
      if (animate) {
        $$('#tabbar .tab').forEach((b) => b.classList.add('tab-morph'));
        clearTimeout(tabMorphT);
        tabMorphT = setTimeout(() => { $$('#tabbar .tab').forEach((b) => b.classList.remove('tab-morph')); }, 520);
      } else {
        $$('#tabbar .tab').forEach((b) => b.classList.remove('tab-morph'));
      }
      try { paintBrandDot(); } catch (e) {}
    }
    tabBarActive = String(active || '');
    $$('#tabbar .tab').forEach((b) => {
      const k = mode === 'social' ? b.dataset.s2tab : (b.dataset.socialOpen !== undefined ? 'social' : b.dataset.tab);
      b.classList.toggle('on', k === tabBarActive);
    });
  }
  function buildTabbar() {
    const bar = $('#tabbar');
    paintTabbarDom('app', App.tab === 'discover' ? 'world' : App.tab, false);
    let lastFire = 0;
    const fireDock = (target) => {
      if (!target || !target.closest) return;
      const curMode = bar.classList.contains('social-bar') ? 'social' : 'app';
      if (curMode === 'social') {
        const st = target.closest('[data-s2tab]');
        if (!st) return;
        UI.haptic(6);
        try {
          if (st.dataset.s2tab === 'plus') { if (window.Social && Social.openPlus) Social.openPlus(); }
          else if (window.Social && Social.nav) Social.nav(st.dataset.s2tab);
        } catch (err) { console.error(err); }
        return;
      }
      const sb = target.closest('[data-social-open]');
      if (sb) {
        UI.haptic(8);
        if (window.Admin && !Admin.isUnlocked() && !Admin.flag('social')) { UI.toast('Social is paused right now', 'lock'); return; }
        try { const _dv = document.getElementById('detail-view'); if (_dv && _dv.classList.contains('open') && window.Views && Views.closeDetail) Views.closeDetail(); } catch (e) {}
        try { if (window.Social && Social.open) ensureChatOpen({ tab: 'profile' }); else UI.toast('Social is still loading', 'chat'); } catch (err) { console.error(err); }
        return;
      }
      const b = target.closest('[data-tab]');
      if (!b) return;
      UI.haptic(6);
      /* v2.7: bottom tabs are peers - switch in place instead of stacking
         history entries, so Back from any tab returns Home once, never replays tabs. */
      App.goto(b.dataset.tab, { replaceHistory: true });
    };
    /* v3.0.1: touch taps fire on pointerup. While a scroll fling is still
       settling under the finger the browser drops the synthetic click, which
       used to eat the dock tap right after an upward scroll. Click stays as
       the fallback (deduped) for keyboard + mouse + assistive tech. */
    bar.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const t = e.target && e.target.closest ? e.target.closest('[data-tab], [data-social-open], [data-s2tab]') : null;
      if (!t) return;
      const r = t.getBoundingClientRect();
      if (e.clientX < r.left - 2 || e.clientX > r.right + 2 || e.clientY < r.top - 2 || e.clientY > r.bottom + 2) return;
      lastFire = performance.now();
      fireDock(t);
    });
    bar.addEventListener('click', (e) => {
      if (performance.now() - lastFire < 550) return;
      fireDock(e.target);
    });
    updateTabbar();
  }
  function updateTabbar() {
    const bar = $('#tabbar');
    if (bar && bar.classList.contains('social-bar')) return;
    const lit = App.tab === 'discover' ? 'world' : App.tab;
    tabBarActive = lit;
    $$('#tabbar .tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === lit));
  }
  /* called by Social on every paint / sheet paint */
  function syncSocialTabbar(st) {
    const bar = $('#tabbar');
    if (!bar) return;
    let state = st;
    if (!state && window.Social && typeof Social._ui === 'function') { try { state = Social._ui(); } catch (e) {} }
    const open = !!(state && state.open);
    const route = open ? String(state.route || '') : '';
    const inThread = open && route === 'thread';
    const onb = document.documentElement.classList.contains('s2-onb-open');
    const wantSocial = open && !inThread && !onb;
    /* v2.8.12: #app is its own stacking context (z-index 2) under the Social
       root, so the dock hops to <body> while Social is open to sit above the
       panel. Listeners live on #tabbar and survive the move. */
    const dock = $('#dock');
    if (dock) {
      if (open && !inThread && dock.parentElement !== document.body) {
        try { document.body.appendChild(dock); } catch (e) {}
      } else if (!open && dock.parentElement === document.body) {
        const appRoot = $('#app');
        if (appRoot) { try { appRoot.appendChild(dock); } catch (e) {} }
      }
    }
    if (!wantSocial) {
      const lit = App.tab === 'discover' ? 'world' : App.tab;
      paintTabbarDom('app', lit, tabBarMode === 'social');
      return;
    }
    let active = '';
    if (state.sheet === 'plus') active = 'plus';
    else if (route === 'feed') active = 'feed';
    else if (route === 'discover') active = 'discover';
    else if (route === 'inbox') active = 'inbox';
    else if (route === 'profile') {
      try {
        const me = window.MoetifyAuth && MoetifyAuth.user ? MoetifyAuth.user() : null;
        const uid = (state.params && state.params.userId) || (me && me.id) || '';
        if (!uid || !me || uid === me.id || uid === me.email) active = 'profile';
      } catch (e) { active = 'profile'; }
    } else if (route === 'activity' || route === 'connections') active = 'profile';
    paintTabbarDom('social', active, true);
  }
  App.syncSocialTabbar = syncSocialTabbar;
  App.tabbarMarkup = tabbarMarkup;
  function goto(tab, opts) {
    const o = opts || {};
    const isAdminTab = tab === 'admin';
    if (isAdminTab && !(window.Admin && Admin.isUnlocked && Admin.isUnlocked())) return;
    if (!isAdminTab && !TABS.some((t) => t.key === tab) && EXTRA_TABS.indexOf(tab) < 0) return;
    exitArmedAt = 0;
    /* v3.1.10: a playlist/album/artist page is a layer above the tabs; the dock
       must always win. Close any open detail view so the tapped menu is
       actually visible and reachable from playlists. */
    try {
      const _dv = document.getElementById('detail-view');
      if (_dv && _dv.classList.contains('open') && window.Views && Views.closeDetail) Views.closeDetail();
    } catch (e) {}
    const tv = $('#tab-view');
    if (tab === App.tab && !o.force) {
      if (o.replaceHistory) { try { history.replaceState({ moetify: 0, tab }, ''); } catch (e) {} }
      const vp = document.getElementById('viewport');
      if (vp && vp.scrollTop > 1) vp.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const rankOf = (k) => {
      const i = TABS.findIndex((t) => t.key === k);
      if (i >= 0) return i;
      return k === 'discover' ? TABS.findIndex((t) => t.key === 'world') + 0.5 : 0;
    };
    const prevIdx = rankOf(App.tab);
    const newIdx = rankOf(tab);
    App.tab = tab;
    Views.mountTab(tab, tv);
    tv.classList.remove('fwd', 'back', 'slide-fwd', 'slide-back', 'dock-in', 'swipe-in-fwd', 'swipe-in-back');
    const fwdMove = typeof o.swipeDir === 'number' ? o.swipeDir > 0 : newIdx >= prevIdx;
    clearTimeout(goto._st);
    if (o.fromSwipe) {
      /* v3.0.1: settle the page the finger already dragged in (transform only,
         no forced reflow, no opacity flash). */
      tv.classList.add(fwdMove ? 'swipe-in-fwd' : 'swipe-in-back');
      goto._st = setTimeout(() => { try { tv.classList.remove('swipe-in-fwd', 'swipe-in-back'); } catch (e) {} }, 300);
    } else {
      tv.classList.add('dock-in');
      goto._st = setTimeout(() => { try { tv.classList.remove('dock-in'); } catch (e) {} }, 250);
    }
    updateTabbar();
    UI.haptic(6);
    if (o.replaceHistory) { try { history.replaceState({ moetify: 0, tab }, ''); } catch (e) {} }
    else if (!o.noHistory) { try { history.pushState({ moetify: 0, tab }, ''); } catch (e) {} }
  }
  App.goto = goto;

  App.refreshCurrentTab = function () {
    if (App.tab === 'home') Views.loadHome(true);
    else if (App.tab === 'discover') Views.loadDiscover(true);
    else if (App.tab === 'world') Views.loadWorld(true);
    else if (App.tab === 'library') Views.renderLibraryBody();
  };

  /* ═══════════════════════ Actions ═══════════════════════ */
  const Actions = {
    playCtx(ctx, i) {
      const list = UI.listOf(ctx);
      if (!list.length) return;
      AudioEngine.ensureGraph();
      App._ctx = ctx || '';
      App._ctxLabel = (UI.listLabel && UI.listLabel(ctx)) || '';
      Player.S.radioOn = true;
      Player.playList(list, i || 0);
    },
    shuffleCtx(ctx) {
      const list = UI.listOf(ctx);
      if (!list.length) return;
      AudioEngine.ensureGraph();
      const copy = list.slice();
      const i = Math.floor(Math.random() * copy.length);
      App._ctx = ctx || '';
      App._ctxLabel = (UI.listLabel && UI.listLabel(ctx)) || '';
      Player.S.radioOn = true;
      Player.S.shuffle = true; L.pref('shuffle', true);
      Player.playList(copy, i);
      try { Player.rebuildOrder(); } catch (e) {}
      window.dispatchEvent(new CustomEvent('moetify:shuffle'));
      UI.toast('Shuffling ' + list.length + ' tracks', 'shuffle');
    },
    playTrackNow(track) {
      if (!track) return;
      AudioEngine.ensureGraph();
      App._ctx = 'single';
      App._ctxLabel = '';
      Player.S.radioOn = true;
      Player.playList([track], 0);
    },
    openAlbum(id, title, artist, thumb) { if (id) Views.openAlbum(id, { title, artist, thumb }); },
    openArtist(id, name, thumb) { Views.openArtist(id || '', { name: name || 'Artist', thumb: thumb || '' }); },
    openPlaylist(id, title, subtitle, thumb, chart) { if (id) Views.openPlaylist(id, { title, subtitle, thumb, chart: !!chart }); },
    openShelf(si) {
      const d = Views.state.home;
      const list = Views.state._homeShelves;
      /* playing a song can clear state.home for a fresh feed while the mounted
         shelves are still on screen — the cached shelf list stays tappable */
      const s = list ? list[si] : (d && d.shelves[si]);
      if (!s) return;
      const tracks = (s.tracks || []).filter((t) => t.video_id);
      if (!tracks.length) { UI.toast('This shelf is empty', 'sad'); return; }
      const title = (s.title || s.query || 'For you').replace(/\b\w/g, (m) => m.toUpperCase());
      const ctx = UI.registerList(tracks, 'shelf-d', title);
      Views.openDetail({
        title, html: `${Views.detailTop(title)}
          ${Views.listHeroHtml({ kind: 'QUICK PICK', title, sub: `${tracks.length} songs<span class="dot">•</span>${U.fmtTotal(tracks.reduce((a, t) => a + (Number(t.duration_sec) || 0), 0))}`, art: tracks[0].thumbnail, actions: Views.actionsBtns() })}
          <div class="dsection">${UI.tracksHtml(tracks, { ctx, numbered: true })}</div><div style="height:24px"></div>`,
        onMount(inner, api) {
          api.tracks = tracks;
          inner.querySelector('[data-d-play]').addEventListener('click', () => Actions.playCtx(ctx, 0));
          inner.querySelector('[data-d-shuffle]').addEventListener('click', () => Actions.shuffleCtx(ctx));
          inner.querySelector('[data-detail-more]').addEventListener('click', () => Actions.listMore(api, { kind: 'shelf', title }));
        },
      });
    },
    listMore(api, o) {
      const tracks = api.tracks || [];
      const ctxOf = () => {
        if (api._ctx) return api._ctx;
        const tr = api.el && api.el.querySelector('.tracks');
        return tr ? tr.dataset.list : '';
      };
      const rows = [];
      if (tracks.length) {
        rows.push(['Play all', 'play', () => { const c = ctxOf(); if (c) Actions.playCtx(c, 0); }]);
        rows.push(['Shuffle', 'shuffle', () => { const c = ctxOf(); if (c) Actions.shuffleCtx(c); }]);
      }
      if (o.kind === 'local-playlist' && o.plId) {
        if (tracks.length) rows.push(['Download playlist', 'download', () => {
          const p = L.getPlaylist(o.plId); if (p && p.tracks.length) Features.downloadPlaylist(p.tracks, p.name);
        }]);
        rows.push(['Rename playlist', 'sparkle', async () => {
          const p = L.getPlaylist(o.plId); if (!p) return;
          const name = await UI.prompt({ title: 'Rename playlist', value: p.name, confirm: 'Save' });
          if (name) { L.renamePlaylist(o.plId, name); api.setTitle && api.setTitle(name.trim() || p.name); UI.toast('Playlist renamed', 'check'); if (Views.refreshLocalDetail) Views.refreshLocalDetail(); }
        }]);
        rows.push(['Delete playlist', 'trash', async () => {
          const ok = await UI.confirm({ title: 'Delete this playlist?', message: 'The songs stay in your library — only the playlist is removed.', confirm: 'Delete', danger: true });
          if (ok) { L.deletePlaylist(o.plId); Views.closeDetail(); UI.toast('Playlist deleted', 'trash'); }
        }, true]);
      }
      const tiles = rows.map(([l, i, fn, danger], idx) => `<button class="act-row ${danger ? 'danger' : ''}" data-lm="${idx}"><span class="act-ico ${danger ? 'danger' : ''}">${ico(i, 17)}</span><span class="act-txt"><b>${esc(l)}</b></span><span class="chev">${ico('chev', 16)}</span></button>`).join('');
      const s = UI.sheet({
        title: o.title || 'Options', sub: tracks.length ? `${tracks.length} songs` : '', html: `<div style="padding:2px 0">${tiles || '<div class="q-hint">No options</div>'}</div>`,
        onMount(sh) {
          sh.body.querySelectorAll('[data-lm]').forEach((el) => el.addEventListener('click', () => {
            const fn = rows[Number(el.dataset.lm)][2]; sh.close(); setTimeout(fn, 140);
          }));
        },
      });
    },
    localPlaylistMenu(plId, ctx) {
      const p = L.getPlaylist(plId);
      if (!p) return;
      const api = {
        tracks: p.tracks || [], _ctx: ctx, el: null,
        setTitle(t) { const el = document.querySelector('#detail-view .dtitle'); if (el) el.textContent = t || ''; },
      };
      Actions.listMore(api, { kind: 'local-playlist', plId, title: p.name });
    },
    focusSearch() {
      if (App.tab !== 'search') goto('search');
      Views.state.searchLyric = false;
      setTimeout(() => {
        const q = $('#q'); if (!q) return;
        try { q.focus(); } catch (e) {}
      }, 380);
    },
    async playLyricHit(hit) {
      UI.toast('Finding that song…', 'search');
      try {
        const d = await API.get('/api/search', { q: `${hit.title} ${hit.artist}`, scope: 'songs', limit: 5 }, { timeout: 30000 });
        const t = (d.tracks || [])[0];
        if (!t) { UI.toast('Could not find that song', 'sad'); return; }
        Actions.playTrackNow(t);
      } catch (e) { UI.toast('Search failed', 'sad'); }
    },
    setSpeed(v) {
      const a = AudioEngine.el; if (!a) return;
      a.playbackRate = v; a.preservesPitch = true; (a).mozPreservesPitch = true; (a).webkitPreservesPitch = true;
      L.pref('speed', v); UI.toast(v === 1 ? 'Speed: normal' : `Speed: ${v}×`, 'speed');
    },
    setVolume(v) {
      let n = Math.max(0, Math.min(1, Number(v)));
      if (!isFinite(n)) n = 1;
      if (typeof Player !== 'undefined' && Player.setVolume) Player.setVolume(n);
      UI.setGlobalVolume(n);
    },
    /* v1.5 feature entry points (also used by menu rows) */
    openRecap() { if (window.Extras && Extras.openRecap) { Extras.openRecap(); return true; } return false; },
    openSmart(kind) { if (window.Extras && Extras.openSmart) { Extras.openSmart(kind || 'most-played'); return true; } return false; },
    openRingtone(t) { if (t && window.Extras && Extras.ringtoneSheet) { Extras.ringtoneSheet(t); return true; } return false; },
    openAmbient() { if (window.Extras && Extras.screenOff) { Extras.screenOff(); return true; } return false; },
    openHum() { if (window.Extras && Extras.humSheet) { Extras.humSheet(); return true; } return false; },
  };
  window.Actions = Actions;

  /* ═══════════════════════ toast shortcuts ═══════════════════════ */
  function openSearchFromRecent(q) {
    Views.state.searchLyric = false;
    if (App.tab !== 'search') App.goto('search');
    setTimeout(() => {
      const inp = $('#q'); if (!inp) return;
      inp.value = q; inp.dispatchEvent(new Event('input', { bubbles: true }));
      const clr = $('#q-clear'); if (clr) clr.hidden = false;
      // bypass debounce: trigger enter-like search for saved searches
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }, 260);
  }

  /* ═══════════════════════ global click delegation ═══════════════════════ */
  function handleAct(act, el, e) {
    switch (act) {
      case 'focus-search': Actions.focusSearch(); break;
      case 'open-settings': Sheets.settings(); break;
      case 'open-social': {
        UI.haptic(6);
        if (window.Admin && !Admin.isUnlocked() && !Admin.flag('social')) { UI.toast('Social is paused right now', 'lock'); break; }
        try {
          if (window.Social && Social.open) ensureChatOpen({ tab: 'profile' });
          else UI.toast('Social is still loading', 'chat');
        } catch (err) { console.error(err); }
        break;
      }
      case 'home-profile': {
        UI.haptic(6);
        if (window.Admin && !Admin.isUnlocked() && !Admin.flag('social')) { UI.toast('Social is paused right now', 'lock'); break; }
        try {
          if (window.Social && Social.open) Social.open({ tab: 'profile' });
          else UI.toast('Social is still loading', 'chat');
        } catch (err) { console.error(err); }
        break;
      }
      case 'home-top': {
        UI.haptic(4);
        if (App.tab !== 'home') goto('home');
        else { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (err) { window.scrollTo(0, 0); } }
        break;
      }
      case 'open-ai': if (window.Admin && !Admin.isUnlocked() && !Admin.flag('ai')) { UI.toast('MOETIFY AI is paused right now', 'lock'); break; } if (window.MoetifyAI) MoetifyAI.open(); break;
      case 'open-discover': goto('discover'); break;
      case 'disc-more-releases': Views.moreDiscover('release'); break;
      case 'disc-more-viral': Views.moreDiscover('viral'); break;
      case 'open-updates': Sheets.updates(); break;
      case 'open-spotify': Sheets.importSpotify(); break;
      case 'open-np': {
        if (!Player.current) break;
        const hero = !!(el && el.dataset.video === '1');
        PlayerUI.openNp({ from: hero ? 'hero' : 'near' });
        /* the Home "Continue listening" hero opens straight in video mode —
           if the song was resting, waking it keeps the tap a real play */
        if (hero) {
          try { UI.haptic(6); } catch (e) {}
          try {
            if (!Player.playing && !Player.loading && Player.play) {
              const p = Player.play();
              if (p && p.catch) p.catch(() => {});
            }
          } catch (e) {}
        }
        break;
      }
      case 'open-hum': { if (window.Extras && Extras.humSheet) Extras.humSheet(); break; }
      case 'open-home-charts': Views.openHomeOption('charts'); break;
      case 'open-home-releases': Views.openHomeOption('releases'); break;
      case 'open-home-viral': Views.openHomeOption('viral'); break;
case 'open-home-artists': Views.openHomeOption('artists'); break;
      case 'open-glow-mix': Views.openGlowMix(); break;
      case 'open-ai-search': {
        if (window.Admin && !Admin.isUnlocked() && !Admin.flag('ai')) { UI.toast('MOETIFY AI is paused right now', 'lock'); break; }
        if (window.MoetifyAI && MoetifyAI.open) {
          MoetifyAI.open();
          setTimeout(() => {
            try {
              const inp = document.querySelector('#ai-input');
              if (inp) { inp.placeholder = 'Search with Moetify AI — songs, artists, moods…'; inp.focus(); }
            } catch (e) {}
          }, 120);
        }
        break;
      }
      case 'open-post-compose': {
        try {
          if (window.Social && Social.openPostComposer) Social.openPostComposer();
          else UI.toast('Social is still loading', 'chat');
        } catch (e) { console.error(e); }
        break;
      }
      case 'open-recap': { if (window.Extras && Extras.openRecap) Extras.openRecap(); break; }
      case 'open-launch-film': { if (window.LaunchFilm) LaunchFilm.open({ source: 'home' }); break; }
      case 'open-ringtones': { if (window.Extras && Extras.ringtonesSheet) Extras.ringtonesSheet(); break; }
      case 'open-gesture': { if (window.Extras && Extras.screenOff) Extras.screenOff(); break; }
      case 'open-smart': { if (window.Extras && Extras.openSmart) Extras.openSmart(el.dataset.kind || 'most-played'); break; }
      case 'home-reload': Views.loadHome(true); break;
      case 'discover-reload': Views.loadDiscover(true); break;
      case 'world-reload': Views.loadWorld(true); break;
      case 'open-shelf': Actions.openShelf(Number(el.dataset.si)); break;
      case 'goto-lib-history': Views.state.libTab = 'history'; goto('library', { force: true }); break;
      case 'goto-lib-playlists': Views.state.libTab = 'playlists'; goto('library', { force: true }); break;
      case 'toggle-lib-view': {
        L.pref('libView', L.pref('libView') === 'list' ? 'grid' : 'list');
        Views.renderLibraryBody();
        break;
      }
      case 'toggle-lib-arrange': {
        const on = Views.state.libArrange;
        Views.state.libArrange = !on;
        Views.renderLibraryBody();
        UI.haptic(6);
        if (!on) UI.toast('Arrange mode - use arrows to reorder', 'sort');
        break;
      }
      case 'move-playlist': {
        const dir = Number(el.dataset.dir) < 0 ? -1 : 1;
        if (L.movePlaylist(el.dataset.id, dir)) { UI.haptic(6); Views.renderLibraryBody(); }
        break;
      }
      case 'goto-home': goto('home'); break;
      case 'open-world-cta': goto('world'); break;
      case 'world-surprise': {
        const genres = [];
        if (window.__worldData) { /* not exposed */ }
        // fallback: click a random station via /api/world data
        API.get('/api/world', null, { timeout: 10000 }).then((d) => {
          const all = []; (d.regions || []).forEach((r) => r.genres.forEach((g) => all.push(g.key)));
          if (all.length) Views.openStation(all[Math.floor(Math.random() * all.length)], { autoplay: false });
        }).catch(() => UI.toast('World Explorer unavailable', 'sad'));
        break;
      }
      case 'open-mood': Views.openMood(el.dataset.params, el.dataset.title, el.dataset.thumb); break;
      case 'open-album': Actions.openAlbum(el.dataset.id, el.dataset.title, el.dataset.artist, el.dataset.thumb); break;
      case 'open-artist': Actions.openArtist(el.dataset.id, el.dataset.name, el.dataset.thumb); break;
      case 'open-artist-name': Actions.openArtist('', el.dataset.name, ''); break;
      case 'open-playlist': Actions.openPlaylist(el.dataset.id, el.dataset.title, el.dataset.subtitle, el.dataset.thumb, el.dataset.chart === '1'); break;
      case 'open-local-playlist': {
        if (Views.isLibArranging && Views.isLibArranging()) { UI.haptic(4); UI.toast('Arrange mode is on - tap Done to open playlists', 'sort'); break; }
        Views.openLocalPlaylist(el.dataset.id);
        break;
      }
      case 'play-local-playlist': {
        const p = L.getPlaylist(el.dataset.id);
        if (p && p.tracks.length) Actions.playCtx((el.closest('.d-inner') || document).querySelector('.tracks') ? el.closest('.d-inner').querySelector('.tracks').dataset.list : '', 0);
        break;
      }
      case 'download-list': {
        /* v3.1.3: dedicated download button beside the queue button on every
           playlist hero — local playlists read their own tracks, everything
           else reads the mounted track list. */
        const inner = el.closest('.d-inner') || document;
        let tracks = [], name = '';
        const pid = el.dataset.id;
        if (pid) { const p = L.getPlaylist(pid); if (p) { tracks = (p.tracks || []).slice(); name = p.name || ''; } }
        if (!tracks.length) {
          const tr = inner.querySelector('.tracks');
          const ctx = tr && tr.dataset.list;
          if (ctx && UI.listOf) tracks = (UI.listOf(ctx) || []).slice();
        }
        if (!tracks.length) { UI.toast('Playlist is still loading', 'clock'); break; }
        const h1 = inner.querySelector('.dhero h1');
        name = name || (h1 && h1.textContent) || 'playlist';
        if (window.Features && Features.downloadPlaylist) Features.downloadPlaylist(tracks, name);
        else UI.toast('Downloads are available in the Android app', 'sad');
        break;
      }
      case 'new-playlist': {
        if (window.Sheets && Sheets.playlistEdit) Sheets.playlistEdit(null, {});
        break;
      }
      case 'edit-playlist': {
        if (el.dataset.id && window.Sheets && Sheets.playlistEdit) Sheets.playlistEdit(el.dataset.id);
        break;
      }
      case 'toggle-pl-vis': {
        const pid = el.dataset.id;
        const cur = pid && L.getPlaylist(pid);
        if (cur) {
          const next = cur.visibility === 'private' ? 'public' : 'private';
          L.setPlaylistVisibility(pid, next === 'public');
          UI.haptic(10);
          UI.toast(next === 'public' ? 'Playlist is public — visible on your Social profile' : 'Playlist is private — only you can see it', next === 'public' ? 'check' : 'lock');
          if (window.Views && Views.renderLocalPlaylist) Views.renderLocalPlaylist(pid);
        }
        break;
      }
      case 'open-builtin-playlist': {
        Views.openBuiltinPlaylist(el.dataset.kind || 'liked');
        break;
      }
      case 'open-viral': {
        Views.openViral(el.dataset.v || 'bolly');
        break;
      }
      case 'open-trending': {
        Views.openTrending();
        break;
      }
      case 'search-idle-retry': {
        if (Views.retryViralIdle) Views.retryViralIdle();
        break;
      }
      case 'clear-history': {
        UI.confirm({ title: 'Clear listening history?', message: 'Your plays and stats will be forgotten. Likes and playlists stay.', confirm: 'Clear history', danger: true }).then((ok) => {
          if (ok) { L.resetHistory(); UI.toast('History cleared', 'check'); Views.renderLibraryBody(); }
        });
        break;
      }
      case 'clear-searches': L.clearSearches(); Views.renderLibraryBody && null; if (App.tab === 'search') { const b = $('#search-body'); const inp = $('#q'); if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); } } break;
      case 'open-station': Views.openStation(el.dataset.key); break;
      case 'open-podcasts': Sheets.podcasts(); break;
      case 'open-admin': goto('admin'); break;
      default: break;
    }
  }

  function installDelegates() {
    /* long-press / three-dot menu: pass playlist context when inside a local playlist */
    function trackMenuFor(el, t) {
      if (!t) return;
      const o = {};
      const dv = el && el.closest ? el.closest('#detail-view') : null;
      if (dv && dv.dataset && dv.dataset.localPl) o.playlistId = dv.dataset.localPl;
      Sheets.trackMenu(t, o);
    }
    document.addEventListener('click', (e) => {
      if (e.target.closest('.sheet, .sheet-back, .np, .connect-screen')) return;
      /* a completed swipe gesture must not also fire the row / card click */
      if (window.Extras && Extras.swipeConsumed && Extras.swipeConsumed()) { e.preventDefault(); e.stopPropagation(); return; }

      // remove-search chip "x"
      const rx = e.target.closest('[data-recent-x]');
      if (rx) { e.stopPropagation(); L.removeSearch(rx.dataset.recentX); Views.renderLibraryBody && null; const body = $('#search-body'); if (body && App.tab === 'search') { const q = $('#q'); if (q && !q.value.trim()) q.dispatchEvent(new Event('input', { bubbles: true })); } return; }

      const actEl = e.target.closest('[data-act]');
      if (actEl) {
        if (actEl.dataset.longpress === '1') { delete actEl.dataset.longpress; e.preventDefault(); e.stopPropagation(); return; }
        UI.shine(actEl); handleAct(actEl.dataset.act, actEl, e); return;
      }

      const moreEl = e.target.closest('[data-more]');
      if (moreEl) {
        e.stopPropagation();
        const row = moreEl.closest('[data-ctx]');
        if (row) { const t = UI.trackAt(row.dataset.ctx, row.dataset.i); if (t) { UI.haptic(6); trackMenuFor(row, t); } }
        return;
      }

      const playBtn = e.target.closest('[data-play-ctx]');
      if (playBtn) { UI.shine(playBtn); Actions.playCtx(playBtn.dataset.ctx, Number(playBtn.dataset.i) || 0); return; }
      const shufBtn = e.target.closest('[data-shuffle-ctx]');
      if (shufBtn) { Actions.shuffleCtx(shufBtn.dataset.shuffleCtx); return; }

      const rec = e.target.closest('[data-recent]');
      if (rec) { openSearchFromRecent(rec.dataset.recent); return; }

      const mini = e.target.closest('.mini-rank[data-ctx]');
      if (mini) { Actions.playCtx(mini.dataset.ctx, Number(mini.dataset.i)); return; }

      const row = e.target.closest('.trow[data-ctx]');
      if (row) { Actions.playCtx(row.dataset.ctx, Number(row.dataset.i)); return; }

      const card = e.target.closest('.card[data-ctx]');
      if (card) { UI.haptic(5); Actions.playCtx(card.dataset.ctx, Number(card.dataset.i)); return; }
    });

    /* long-press (context menu) on track rows & cards */
    let pressTimer = null, pressEl = null, startX = 0, startY = 0;
    document.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.sheet, .sheet-back, .np, input, .connect-screen, .pl-move')) return;
      const plEl = e.target.closest('.pl-card[data-id], .pl-row-main[data-id]');
      if (plEl) {
        pressEl = plEl; startX = e.clientX; startY = e.clientY;
        pressTimer = setTimeout(() => {
          pressTimer = null; UI.haptic(14); plEl.dataset.longpress = '1';
          if (window.Sheets && Sheets.playlistEdit) Sheets.playlistEdit(plEl.dataset.id);
        }, 480);
        return;
      }
      const el = e.target.closest('.trow[data-ctx], .card[data-ctx], .mini-rank[data-ctx]');
      if (!el) return;
      pressEl = el; startX = e.clientX; startY = e.clientY;
      pressTimer = setTimeout(() => {
        pressTimer = null;
        const t = UI.trackAt(el.dataset.ctx, el.dataset.i);
        if (t) { UI.haptic(14); if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} } el.dataset.longpress = '1'; trackMenuFor(el, t); }
      }, 480);
    }, { passive: true });
    const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
    document.addEventListener('pointermove', (e) => {
      if (pressTimer && (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10)) cancelPress();
    }, { passive: true });
    document.addEventListener('pointerup', () => cancelPress(), { passive: true });
    document.addEventListener('pointercancel', () => cancelPress(), { passive: true });
    document.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.sheet, .sheet-back, .np, input')) return;
      const el = e.target.closest('.trow[data-ctx], .card[data-ctx], .mini-rank[data-ctx]');
      if (el) { e.preventDefault(); const t = UI.trackAt(el.dataset.ctx, el.dataset.i); if (t) trackMenuFor(el, t); }
    });

    /* long-press on artwork inside now playing → quick add to playlist */
    /* keyboard shortcuts for desktop dev */
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input, textarea')) return;
      if (e.code === 'Space') { e.preventDefault(); if (Player.current) Player.toggle(); }
      else if (e.code === 'ArrowRight' && e.shiftKey) Player.next();
      else if (e.code === 'ArrowLeft' && e.shiftKey) Player.prev();
      else if (e.key === 'Escape') { if (UI.hasLayers()) UI.popTop(); }
    });
  }

  /* ═══════════════════════ connect screen ═══════════════════════ */
  function showConnect(prefillMsg) {
    // The Android app is fully standalone — there is nothing to connect to.
    if (API.native) return;
    const box = $('#connect');
    if (!box) return;
    box.hidden = false;
    const guess = API.base;
    box.innerHTML = `
      <div class="connect-card glass-strong">
        <div class="connect-logo">${U.logo(98)}</div>
        <h2>Connect MOETIFY</h2>
        <p>MOETIFY streams through a tiny music engine running on your PC or laptop — the same Wi-Fi is all it takes.</p>
        <label class="field" style="width:100%">${ico('wifi', 18)}<input id="c-url" value="${esc(guess)}" placeholder="http://192.168.1.20:8765" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"></label>
        <button class="btn btn-primary shine" id="c-go" style="width:100%">${ico('sparkle', 17)} Connect</button>
        <div class="connect-status" id="c-status">${esc(prefillMsg || '')}</div>
        <button class="connect-later" id="c-how">How do I start the engine? ${ico('chev', 12)}</button>
        <div class="connect-steps" id="c-steps">
          <b>On your PC</b> (same Wi-Fi as this phone):<br>
          <b>1.</b> Open the <code>moetify</code> folder and double-click <code>start-engine.bat</code>.<br>
          <b>2.</b> A terminal window opens and prints an address like <code>http://192.168.1.20:8765</code>.<br>
          <b>3.</b> Type that address above and tap <b>Connect</b>.<br><br>
          <b>Android emulator?</b> Use <code>http://10.0.2.2:8765</code>.<br>
          <b>USB cable?</b> Run <code>adb reverse tcp:8765 tcp:8765</code>, then use <code>http://127.0.0.1:8765</code>.
        </div>
        <button class="connect-later" id="c-later">Skip for now — browse without music</button>
      </div>`;
    const inp = $('#c-url'), go = $('#c-go'), st = $('#c-status');
    $('#c-how').addEventListener('click', () => { $('#c-steps').classList.toggle('open'); });
    const finish = () => { box.hidden = true; applyPrefs(); App.refreshCurrentTab(); Views.updateOfflineSlots(); };
    $('#c-later').addEventListener('click', finish);
    const attempt = async () => {
      st.className = 'connect-status'; st.textContent = 'Knocking on the engine door…';
      API.setBase(inp.value);
      const h = await API.ping(6000);
      if (h && h.ok) {
        st.className = 'connect-status ok'; st.textContent = 'Connected ✓  MOETIFY engine ' + (h.version || '');
        UI.toast('Engine connected', 'check');
        Views.state.home = null; Views.state.discover = null;
        setTimeout(finish, 420);
      } else {
        st.className = 'connect-status err'; st.textContent = 'No answer at that address. Is the engine running, and are you on the same Wi-Fi?';
      }
    };
    go.addEventListener('click', attempt);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); attempt(); } });
  }

  /* ═══════════════════════ closing ceremony ═══════════════════════ */
  let backArm = 0;
  App.closing = function () {
    if (App.closingActive) return;
    App.closingActive = true;
    const c = $('#closing');
    c.classList.add('on');
    try { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'; } catch (e) {}
    setTimeout(() => c.classList.add('dim'), 760);
    setTimeout(() => {
      // Android shell: finish the activity so the app closes for real
      try { if (window.MoetifyNative && window.MoetifyNative.finish) { window.MoetifyNative.finish(); return; } } catch (e) {}
      try { window.close(); } catch (e) {}
      // if the WebView did not close (normal browser tab), power back up gracefully
      setTimeout(() => {
        c.classList.remove('on', 'dim');
        App.closingActive = false;
        if (App.tab !== 'home') goto('home', { noHistory: true });
      }, 700);
    }, 1500);
  };

  let lastTab = 'home';
  window.moetifyBack = function () {
    if (App.closingActive) return true;
    /* v2.1: whole-app Google login gate is the topmost surface */
    if (window.MoetifyAuth && MoetifyAuth.locked && MoetifyAuth.locked()) return true;
    /* v2.7.2: Back from the forced Chat sign-in popup closes it and lands on Home */
    if (window.MoetifyAuth && MoetifyAuth.mustSignIn && MoetifyAuth.mustSignIn()) {
      exitArmedAt = 0;
      try { MoetifyAuth.dismissGate(); } catch (e) {}
      try { if (window.Social && Social.S && Social.S.open && Social.close) Social.close(true); } catch (e) {}
      if (App.tab !== 'home') goto('home', { replaceHistory: true });
      return true;
    }
    /* the launch film is the topmost surface: Back skips it */
    if (window.LaunchFilm && LaunchFilm.isOpen && LaunchFilm.isOpen()) {
      exitArmedAt = 0;
      try { LaunchFilm.skip('back'); } catch (e) {}
      return true;
    }
    /* A swipe-up queue sheet sits on top of Now Playing: close it first. */
    if (window.PlayerUI && PlayerUI.closeUpNext && PlayerUI.closeUpNext()) {
      exitArmedAt = 0;
      return true;
    }
    /* v2.3: Social owns Back while it is open: top inner sheet closes,
       any deep route jumps straight Home (feed); at feed, Back exits. */
    if (window.Social && Social.S && Social.S.open && typeof Social.onBack === 'function') {
      try { if (Social.onBack()) { exitArmedAt = 0; return true; } } catch (e) {}
    }
    // 1. close the top overlay: sheet, now playing, or a detail page
    if (UI.hasLayers()) { exitArmedAt = 0; UI.popTop(); return true; }
    // 2. a detail page could exist without a layer entry (defensive)
    const dv = $('#detail-view');
    if (dv && dv.classList.contains('open')) { exitArmedAt = 0; Views.closeDetail(); return true; }
    // 3. v2.7: from any root tab Back lands on Home (replacing, not stacking);
    //    at Home the double-press exit flow below runs.
    if (App.tab !== 'home') {
      exitArmedAt = 0;
      goto(App.tab === 'discover' ? 'world' : 'home', { replaceHistory: true });
      return true;
    }
    /* v1.6.1: at the Home root with music loaded, Back NEVER exits or kills
       the song. First press arms + hints, second press within 2s hides the
       app to the background so playback + lockscreen controls stay alive. */
    const now = (window.performance && performance.now) ? performance.now() : Date.now();
    const armed = !!(exitArmedAt && now - exitArmedAt <= 2300);
    const hasMusic = !!(window.Player && Player.current);
    const N = window.MoetifyNative;
    if (hasMusic) {
      if (armed) {
        exitArmedAt = 0;
        try { if (typeof N.background === 'function') N.background(); else { try { history.back(); } catch (e) {} } } catch (e) {}
        try { UI.toast('Still playing in the background', 'music', { ms: 1800 }); } catch (e) {}
        return true;
      }
      exitArmedAt = now;
      try { UI.haptic(5); } catch (e) {}
      UI.toast('Press Back again to hide \u2014 music keeps playing', 'back', { ms: 2100 });
      return true;
    }
    // 5. no music at the Home root: first press asks, second press within 2s
    //    closes the app for real (closing ceremony -> native finish).
    if (armed) {
      exitArmedAt = 0;
      try {
        if (App.closing) { App.closing(); return true; }
      } catch (e) {}
      try {
        if (N && typeof N.finish === 'function') { N.finish(); return true; }
        if (N && typeof N.background === 'function') { N.background(); return true; }
      } catch (e) {}
      try { history.back(); } catch (e) {}
      return true;
    }
    exitArmedAt = now;
    try { UI.haptic(5); } catch (e) {}
    UI.toast('Press Back again to exit', 'back', { ms: 2000 });
    return true;
  };
  /* One hardware Back = one JS decision. Delayed WebView callbacks from a
     fast double-tap are dropped so the prompt can never queue up forever. */
  window.armBackIntegration = function () {
    if (window.__backNativeHooked) return 1;
    exitArmedAt = 0;
    window.__backNativeHooked = true;
    window.MoetifyNative = window.MoetifyNative || {};
    window.MoetifyNative.onBack = function () {
      try { return !!window.moetifyBack(); } catch (e) { return false; }
    };
    window.dispatchEvent(new Event('moetify:ready'));
    return 2;
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) exitArmedAt = 0; });
  window.addEventListener('popstate', (e) => {
    // A history step that belonged to an overlay layer (Now Playing, a detail
    // page, a sheet) is owned by ui.js. Never fall through to "go Home" after
    // it - that is what used to throw the user back to Home after closing NP.
    if (UI.consumePop && UI.consumePop()) return;
    if (UI.hasLayers()) return;
    const dv = $('#detail-view');
    if (dv && dv.classList.contains('open')) { Views.dismissDetail(); return; }
    const st = e && e.state;
    if (st && st.tab) {
      if (st.tab !== App.tab) goto(st.tab, { noHistory: true, force: true });
      return;
    }
    // Root history entry with no tab info: keep the current tab; only fall
    // back to Home if the current screen cannot be identified.
    if (App.tab) { try { history.replaceState({ moetify: 0, tab: App.tab }, ''); } catch (err) {} return; }
    goto('home', { noHistory: true });
  });

  /* ═══════════════════════ splash ceremony ═══════════════════════ */
  function setupSplash() {
    if (!document.getElementById('m-defs')) document.body.insertAdjacentHTML('afterbegin', U.logoDefs());
    /* v2.7.2: splash badge + wordmark are inlined in index.html so they paint
       on the first frame; only fill them here if an older shell left them empty. */
    const sLogo = $('#splashLogo'); if (sLogo && !sLogo.firstElementChild) sLogo.innerHTML = U.logo(188);
    const cLogo = $('#closingLogo'); if (cLogo && !cLogo.firstElementChild) cLogo.innerHTML = U.logo(104);
    const word = $('#splashWord');
    if (word && !word.firstElementChild) word.innerHTML = 'MOETIFY'.split('').map((ch, i) => `<span class="ltr" style="--i:${i}">${ch}</span>`).join('');
    const splash = $('#splash');
    let dismissed = false;
    const dismiss = (instant) => {
      if (dismissed) return;
      dismissed = true;
      if (instant) { splash.remove(); document.documentElement.classList.add('revealed'); return; }
      // 1) app wakes up underneath (blur → sharp)
      document.documentElement.classList.add('revealed');
      // 2) v1.5.3 iris out from the badge → reveals the app
      setTimeout(() => { try { splash.classList.add('exit'); } catch (e) {} }, 340);
      setTimeout(() => { try { splash.remove(); } catch (e) {} }, 340 + 980);
    };
    splash.addEventListener('click', () => dismiss(false), { once: true });
    return { dismiss };
  }

  /* ═══════════════════════ boot ═══════════════════════ */
  async function boot() {
    applyPrefs();
    L.on('pref', applyPrefs);
    buildTabbar();
    installDelegates();
    UI.installFx();

    AudioEngine.init();
    Player.bind();
    Player.setVolume(typeof L.pref('volume') === 'number' ? L.pref('volume') : 1);
    Player.setCrossfade(L.pref('crossfade'));
    Player.S.repeat = L.pref('repeat') || 'off';
    Player.S.shuffle = !!L.pref('shuffle');
    if (L.pref('radioOn') === false) Player.S.radioOn = false;
    if (L.pref('speed') && Number(L.pref('speed')) !== 1) setTimeout(() => Actions.setSpeed(Number(L.pref('speed'))), 3000);

    Views.init();
    PlayerUI.init();
    try {
      const initTab = TABS.some((t) => t.key === App.tab) ? App.tab : 'home';
      history.replaceState({ moetify: 0, tab: initTab }, '');
    } catch (e) {}

    const splash = setupSplash();

    /* Android shell: mirror playback into the foreground-service notification */
    let lastNative = '';
    let lastLyric = '';
    let mediaArmed = false; // foreground notification only starts once playback really begins
    function pushNative() {
      const N = window.MoetifyNative;
      if (!N || typeof N.setPlaying !== 'function') return;
      try {
        if (typeof N.setLyric === 'function') {
          let lyr = '';
          const nowLine = document.querySelector('.np .lyr-line.lyr-now');
          if (nowLine) lyr = String(nowLine.textContent || '').trim();
          if (!lyr) {
            const hero = document.querySelector('#hero-lyr .hlr-tx');
            if (hero) lyr = String(hero.textContent || '').trim();
          }
          if (lyr.length > 90) lyr = lyr.slice(0, 90);
          if (lyr !== lastLyric) {
            lastLyric = lyr;
            N.setLyric(lyr);
          }
        }
      } catch (e) {}
      const t = Player.current;
      const on = !!(t && Player.playing && !Player.loading);
      if (on) mediaArmed = true;
      // Once playback has started, keep the control notification around while
      // paused so the shade can resume it. Do not start a foreground service
      // merely because a restored session exists on cold launch.
      const active = !!t && (on || mediaArmed);
      const q = Player.queue || [];
      const canPrev = q.length > 1 || (Player.pos || 0) > 3;
      let canNext = q.length > 1;
      try { canNext = !!(Player.hasNext && Player.hasNext()) || q.length > 1; } catch (e) {}
      const art = t ? U.artUrl(t.thumbnail, 512) : '';
      const durSec = Math.max(0, Number(Player.dur) || Number(t && t.duration_sec) || 0);
      const posSec = Math.max(0, Math.min(durSec || Infinity, Number(Player.pos) || (window.AudioEngine && AudioEngine.el && AudioEngine.el.currentTime) || 0));
      const durMs = Math.round(durSec * 1000);
      const posMs = Math.round(posSec * 1000);
      const key = t ? [t.video_id, t.title || '', t.artist || '', art, on ? 1 : 0, canPrev ? 1 : 0, canNext ? 1 : 0, durMs, Math.floor(posMs / 1000)].join('|') : 'none|' + on;
      if (key === lastNative) return;
      lastNative = key;
      try {
        N.setPlaying(t ? (t.title || '') : '', t ? (t.artist || '') : '', active, on, canPrev, canNext,
          art, durMs, posMs, t ? (t.album || '') : '', t ? (t.video_id || '') : '');
      } catch (e) {}
    }
    window.moetifyMedia = function (cmd, arg) {
      try {
        try { if (window.AudioEngine && AudioEngine.resume) AudioEngine.resume(); } catch (e0) {}
        if (cmd === 'toggle') Player.toggle();
        else if (cmd === 'prev') Player.prev();
        else if (cmd === 'next') Player.next();
        else if (cmd === 'play') Player.play();
        else if (cmd === 'pause') Player.pause();
        else if (cmd === 'seek') {
          const d = Number(arg);
          if (isFinite(d) && Player.current) {
            const dur = Player.dur || Number(Player.current.duration_sec) || 0;
            Player.seek(Math.max(0, Math.min(dur > 0 ? dur : d, d)));
          }
        } else if (cmd === 'seekBy') {
          const delta = Number(arg) || 0;
          if (Player.current) {
            const dur = Player.dur || Number(Player.current.duration_sec) || 0;
            const base = Number(Player.pos) || 0;
            Player.seek(Math.max(0, Math.min(dur > 0 ? dur : base + delta, base + delta)));
          }
        }
      } catch (e) {}
    };
    let syncRaf = 0, syncKey = '';
    function syncPlayingRows() {
      const cur = Player.current && Player.current.video_id;
      const on = !!(Player.playing && !Player.loading);
      const key = (cur || '') + '|' + (on ? 1 : 0);
      if (key === syncKey) return;
      syncKey = key;
      if (syncRaf) return;
      syncRaf = requestAnimationFrame(() => {
        syncRaf = 0;
        const curNow = Player.current && Player.current.video_id;
        const onNow = !!(Player.playing && !Player.loading);
        const rows = document.querySelectorAll('.trow[data-vid], .mini-rank[data-vid], .card[data-vid]');
        for (let i = 0; i < rows.length; i++) {
          const el = rows[i];
          if (curNow && el.dataset.vid === curNow) {
            el.classList.add('on');
            el.classList.toggle('playing', onNow);
          } else if (el.classList.contains('on') || el.classList.contains('playing')) {
            el.classList.remove('on', 'playing');
          }
        }
      });
    }
    Player.on('track', pushNative);
    Player.on('state', pushNative);
    Player.on('playing', pushNative);
    Player.on('time', pushNative);
    Player.on('track', syncPlayingRows);
    Player.on('state', syncPlayingRows);
    Player.on('playing', syncPlayingRows);
    Player.on('track', () => { try { Views.refreshHomeResume(); } catch (e) {} });
    pushNative();

    // mount the first tab immediately (network loads resolve behind the splash)
    Views.mountTab('home', $('#tab-view'));

    // hidden Admin Panel: heartbeat, cloud polling, maintenance + popups
    try {
      if (window.AdminCloud && window.Admin) {
        AdminCloud.on((st) => {
          try { if (window.Admin && Admin.onCloudState) Admin.onCloudState(); } catch (e) {}
          try { if (window.AdminUI && AdminUI.onCloudChange) AdminUI.onCloudChange(); } catch (e) {}
          try { if (window.AdminPopups && AdminPopups.pump) AdminPopups.pump(); } catch (e) {}
        });
        Admin.installHeartbeat();
        Admin.onCloudState();
        AdminCloud.startPolling(20000);
        if (window.AdminPopups && AdminPopups.pump) {
          setTimeout(() => { try { AdminPopups.pump(); } catch (e) {} }, 2600);
          setInterval(() => { try { if (document.visibilityState !== 'hidden') AdminPopups.pump(); } catch (e) {} }, 15000);
        }
        document.addEventListener('click', () => { try { if (window.AdminPopups && AdminPopups.pump) AdminPopups.pump(); } catch (e) {} }, true);
      }
    } catch (e) { console.warn('[admin] boot', e); }

    // custom ?engine= override for quick setup
    try {
      const u = new URLSearchParams(location.search).get('engine');
      if (u) API.setBase(u);
    } catch (e) {}

    // restore session (does NOT auto-play)
    const restored = Player.restoreSession();
    Views.refreshHomeResume();

    // engine handshake — v2.7.2: exact v1.5.3 opening ceremony (~3.15s)
    const t0 = performance.now();
    const health = await API.ping(4000);
    /* v2.7.2: Smooth no longer truncates the opening ceremony — only Extreme does. */
    const perfFast = !!(window.L && L.pref('extreme'));
    const hold = perfFast ? 260 : 1850;
    const wait = Math.max(0, hold - (performance.now() - t0));
    await U.sleep(wait);

    splash.dismiss(false);

    /* v2.4 first-run order: launch film → permissions → Google login →
       Social onboarding (username → display name). Signed-out devices hold the
       auth gate until the film has had its screening. */
    try {
      const M = window.MoetifyAuth;
      const filmFirst = !!(window.LaunchFilm && LaunchFilm.shouldAutoShow && LaunchFilm.shouldAutoShow());
      if (filmFirst && M) {
        if (M.holdGate) M.holdGate(true);
        const done = () => {
          try { M.holdGate(false); } catch (e) {}
          try { if (M.locked && M.locked()) M.showPermissions ? M.showPermissions() : M.render(); } catch (e) {}
        };
        try { LaunchFilm.show({ source: 'first-run', onDone: done }); } catch (e) { done(); }
      } else if (window.LaunchFilm && LaunchFilm.shouldAutoShow && LaunchFilm.shouldAutoShow()) {
        try { LaunchFilm.show({ source: 'first-run' }); } catch (e) {}
      }
    } catch (e) {}

    if (!health || !health.ok) {
      // Native app: the on-device engine is always there; if the network is
      // down the shelves simply show their offline state. Never a connect screen.
      if (!API.native) {
        // optional desktop engine preview: offer the setup screen only when not served by it
        const explicit = !!localStorage.getItem('moetify.engine');
        if (isServed && location.port === String(8765)) {
          const again = await API.ping(3000);
          if (!again) showConnect('The engine did not answer yet.');
        } else if (!explicit) {
          showConnect();
        } else {
          Views.updateOfflineSlots();
        }
      }
    }
    Views.updateOfflineSlots();
    /* v2.5.2: background reachability probe so the offline card appears only
       when the network is genuinely unreachable (never from one slow feed). */
    if (API.native && typeof API.probeNet === 'function') {
      setTimeout(() => {
        Promise.resolve(API.probeNet(4500)).then(() => {
          try { Views.updateOfflineSlots(); } catch (e) {}
          try { if (window.V200 && V200.scanEmpties) V200.scanEmpties(); } catch (e) {}
        }).catch(() => {});
      }, 1200);
    }
    /* After the splash settles, look for a newer published build. The prompt
       itself decides what to show and stays silent on any network error. */
    /* v3.0.1: idle prewarm of Social's Feed tree (see Social.prewarm) */
    try {
      const runPrewarm = () => { try { if (window.Social && Social.prewarm) Social.prewarm(); } catch (e) {} };
      setTimeout(runPrewarm, 450);
      setTimeout(runPrewarm, 1200);
      setTimeout(runPrewarm, 4500);
    } catch (e) {}
    if (window.Features && typeof Features.checkStartupUpdate === 'function') {
      const askForUpdates = () => { try { Features.checkStartupUpdate(); } catch (e) {} };
      setTimeout(() => {
        /* never stack the update prompt on top of the launch film: wait
           until the film closes, then check once the app is on screen */
        if (window.LaunchFilm && LaunchFilm.isOpen && LaunchFilm.isOpen()) {
          const h = (ev) => {
            if (ev && ev.detail && ev.detail.kind && ev.detail.kind !== 'close') return;
            window.removeEventListener('moetify:launchfilm', h);
            setTimeout(askForUpdates, 640);
          };
          window.addEventListener('moetify:launchfilm', h);
          return;
        }
        askForUpdates();
      }, 520);
    }
  }

  /* ═══════════════════════ lifecycle ═══════════════════════ */
  let wasHidden = false;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { wasHidden = true; return; }
    if (!wasHidden) return;
    wasHidden = false;
    const wasOnline = API.online;
    let online = false;
    try {
      if (typeof API.probeNet === 'function') online = await API.probeNet(4500);
      else { const h = await API.ping(3500); online = !!(h && h.ok); }
    } catch (e) { online = false; }
    Views.updateOfflineSlots();
    if (online && !wasOnline) App.refreshCurrentTab();
    /* v3.0.1: every time the app comes back to the foreground, re-offer a
       newer published build — not only after an offline → online flip. */
    if (window.Features && typeof Features.checkStartupUpdate === 'function') {
      const now = Date.now();
      if (now - (window.__lastUpdForce || 0) > 12000) {
        window.__lastUpdForce = now;
        try { Features.checkStartupUpdate({ force: true }); } catch (e) {}
      }
    }
  });

  /* v2.7: Chat needs a real account. Guests who skip sign-in can play freely,
     but opening Social / Chat shows the same login page and resumes after. */
  function ensureChatOpen(opts) {
    const o = opts || {};
    const A = window.MoetifyAuth;
    const go = () => { try { if (window.Social && Social.open) Social.open(o); } catch (e) {} };
    if (!A || (A.isSignedIn && A.isSignedIn())) { go(); return; }
    if (A && typeof A.requireSignIn === 'function') {
      A.requireSignIn('app', () => { go(); }, () => {});
      return;
    }
    if (A && A.locked && A.locked()) return;
    go();
  }
  window.MoetifyOpenChat = ensureChatOpen;
  window.addEventListener('load', () => {
    try {
      if (window.Social && typeof Social.open === 'function' && !Social.open.__v270) {
        const rawOpen = Social.open;
        const wrapped = function (opts) {
          const A = window.MoetifyAuth;
          if (A && !(A.isSignedIn && A.isSignedIn()) && !(A.guest && A.guest())) {
            /* the first-run auth gate owns the screen; never open Social underneath it */
            if (A.requireSignIn) A.requireSignIn('app', () => { try { rawOpen.call(Social, opts || {}); } catch (e) {} }, () => {});
            return;
          }
          return rawOpen.call(this, opts);
        };
        wrapped.__v270 = true; wrapped.__raw = rawOpen;
        Social.open = wrapped;
      }
    } catch (e) {}
    try {
      if (window.MoetifyAuth && MoetifyAuth.onChange) {
        MoetifyAuth.onChange((ev) => {
          if (ev && ev.type === 'guest') {
            /* fresh display name above the player + Home greeting */
            try { if (window.V160 && V160.setUsername) V160.setUsername(ev.name); } catch (e) {}
            try {
              if (Social && Social.S && Social.S.open) Social.close(true);
            } catch (e) {}
            try { if (window.V200 && V200.refreshHome) V200.refreshHome(); } catch (e) {}
            try { const h = document.querySelector('.hello h1 [data-username]'); if (h) h.textContent = ev.name; } catch (e) {}
          }
        });
      }
    } catch (e) {}
    boot().catch((e) => { console.error('boot failed', e); });
  });
  window.App = App;
})();
