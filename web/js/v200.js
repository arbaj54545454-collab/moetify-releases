/* MOETIFY v2.0 - v200.js: final glue layer.
   - stale-while-revalidate cache on API.request (Discover/World/Search/Home fast)
   - offline detection -> "Go to Library" card click + delegated handlers
   - Chat tab unread dot hookup
   - idle prefetch of feed endpoints
   - version stamp */
(function () {
  'use strict';

  const VERSION = '3.3.3';
  try { window.MOETIFY_VERSION = VERSION; } catch (e) {}

  /* ---------- 1 - feed cache (localStorage + memory) ---------- */
  const LS_KEY = 'moetify.v2.feedcache';
  const MAX_ENTRIES = 80;
  const FIVE_H = 5 * 3600 * 1000;
  let memCache = {};
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) memCache = JSON.parse(raw) || {};
  } catch (e) { memCache = {}; }
  let persistT = 0;
  function persist() {
    clearTimeout(persistT);
    persistT = setTimeout(() => {
      try {
        /* v2.8.13: persist only the hottest slice - 80 entries could reach
           ~0.5 MB and every feed fetch re-serialized + rewrote all of it to
           synchronous localStorage, stalling the UI thread on Android. */
        const keys = Object.keys(memCache)
          .sort((a, b) => (memCache[b].at || 0) - (memCache[a].at || 0))
          .slice(0, 24);
        const out = {};
        for (const k of keys) {
          const e = memCache[k]; if (!e) continue;
          const s = JSON.stringify(e);
          if (s.length > 64000) continue;
          out[k] = e;
        }
        localStorage.setItem(LS_KEY, JSON.stringify(out));
      } catch (e) {}
    }, 400);
  }

  /* endpoint -> [freshMs, hardMs] ;
     hardMs = how old a copy may be before we refuse to show it. */
  const RULES = [
    [/^\/api\/home\b/, 10 * 60 * 1000, 48 * 3600 * 1000],
    [/^\/api\/moods\b/, 6 * 3600 * 1000, 48 * 3600 * 1000],
    [/^\/api\/mood-playlists\b/, 6 * 3600 * 1000, 48 * 3600 * 1000],
    [/^\/api\/charts\b/, 6 * 3600 * 1000, 48 * 3600 * 1000],
    [/^\/api\/explore\b/, 5 * 3600 * 1000, 48 * 3600 * 1000],
    [/^\/api\/world\b/, 12 * 3600 * 1000, 72 * 3600 * 1000],
    [/^\/api\/viral\b/, 5 * 3600 * 1000, 24 * 3600 * 1000],
    [/^\/api\/trending\b/, 5 * 3600 * 1000, 24 * 3600 * 1000],
    [/^\/api\/search\b/, 8 * 60 * 1000, 72 * 3600 * 1000],
  ];
  function ruleFor(path) {
    const p = String(path || '').split('?')[0];
    for (const r of RULES) if (r[0].test(p)) return r;
    return null;
  }
  function cacheKey(path, params) {
    const p = String(path || '');
    const q = params ? JSON.stringify(params, Object.keys(params).sort()) : '';
    if (/^\/api\/viral\b/.test(p) || /^\/api\/trending\b/.test(p)) {
      return p + '|' + Math.floor(Date.now() / FIVE_H) + '|' + q;
    }
    return p + '|' + q;
  }
  function badShape(data) {
    if (!data || typeof data !== 'object') return true;
    if (data.error) return true;
    for (const k in data) {
      const v = data[k];
      if (Array.isArray(v) && v.length) return false;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const kk in v) { const vv = v[kk]; if (Array.isArray(vv) && vv.length) return false; }
      }
    }
    return false;
  }
  function validCached(data, path) {
    if (!data || typeof data !== 'object' || data.error) return false;
    if (/^\/api\/search\b/.test(path)) {
      return (Array.isArray(data.tracks) && data.tracks.length > 0) ||
             (Array.isArray(data.albums) && data.albums.length > 0) ||
             (Array.isArray(data.artists) && data.artists.length > 0);
    }
    if (/^\/api\/mood-playlists\b/.test(path)) return Array.isArray(data.collections) && data.collections.length > 0;
    if (/^\/api\/moods\b/.test(path)) return Array.isArray(data.sections) && data.sections.length > 0;
    if (/^\/api\/charts\b/.test(path)) return Array.isArray(data.collections) && data.collections.length > 0;
    if (/^\/api\/explore\b/.test(path)) return Array.isArray(data.albums) || Array.isArray(data.trending) || Array.isArray(data.videos);
    if (/^\/api\/world\b/.test(path)) return Array.isArray(data.regions) && data.regions.length > 0;
    if (/^\/api\/home\b/.test(path)) return Array.isArray(data.shelves) || Array.isArray(data.quick) || Array.isArray(data.sections) || Array.isArray(data.tracks);
    if (/^\/api\/viral\b/.test(path)) return (Array.isArray(data.bollywood) && data.bollywood.length > 0) || (Array.isArray(data.hollywood) && data.hollywood.length > 0);
    if (/^\/api\/trending\b/.test(path)) return Array.isArray(data.tracks) && data.tracks.length > 0;
    return true;
  }

  let installed = false;
  function installCache() {
    if (installed || !window.API || typeof API.request !== 'function') return;
    installed = true;
    const orig = API.request.bind(API);
    const inflight = {};
    const bgPending = {};
    API.request = async function (path, params, opts) {
      const o = opts || {};
      const rule = (o.method || 'GET').toUpperCase() === 'GET' ? ruleFor(path) : null;
      if (!rule) {
        /* non-feed calls: success proves the network is alive; a single
           failure (slow lookup, one timed-out stream) never proves it is dead.
           Only the reachability heartbeat or the OS signal flips offline. */
        try {
          const d = await orig(path, params, opts);
          if (d && typeof d === 'object' && !d.error && !o.track && path !== '/api/health' && path !== '/api/ping') { try { API.online = true; } catch (e0) {} }
          return d;
        } catch (err) {
          throw err;
        }
      }
      const key = cacheKey(path, params);
      const now = Date.now();
      const hit = memCache[key];
      const age = hit ? now - hit.at : Infinity;

      /* fresh copy: return without a network call */
      if (hit && age < rule[1] && validCached(hit.data, path)) return hit.data;

      /* expired but within hard grace (or offline): serve stale, revalidate behind */
      if (hit && age < rule[2] && validCached(hit.data, path)) {
        if (!bgPending[key] && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          bgPending[key] = true;
          orig(path, params, opts).then((d) => {
            if (d && !badShape(d)) { try { API.online = true; } catch (e0) {} }
            if (d && !badShape(d) && validCached(d, path)) {
              memCache[key] = { at: Date.now(), data: d };
              persist();
            }
          }).catch(() => {}).finally(() => { bgPending[key] = false; });
        }
        return hit.data;
      }

      /* no usable copy: single-flight network, fall back to cached on failure */
      if (inflight[key]) return inflight[key].then((d) => {
        if (d) return d;
        if (hit && validCached(hit.data, path)) return hit.data;
        throw new Error('Catalogue request failed');
      });
      inflight[key] = (async () => {
        try {
          const d = await orig(path, params, opts);
          if (d && !badShape(d)) { try { API.online = true; } catch (e0) {} }
          if (d && !badShape(d) && validCached(d, path)) {
            memCache[key] = { at: Date.now(), data: d };
            persist();
          }
          return d;
        } catch (err) {
          /* v2.5.2: do NOT flip the offline flag from a feed failure. The
             catalogue endpoint can be slow or rate-limited while the phone is
             perfectly online; the heartbeat decides offline. */
          if (hit && validCached(hit.data, path) && age < rule[2]) return hit.data;
          throw err;
        }
      })();
      try {
        return await inflight[key];
      } finally {
        delete inflight[key];
      }
    };
  }

  /* ---------- 2 - offline CTA: delegated click + MutationObserver fallback ---------- */
  function goLibrary() {
    try {
      if (window.App && typeof App.goto === 'function') { App.goto('library'); return; }
      const t = document.querySelector('#tabbar [data-tab="library"]');
      if (t) t.click();
    } catch (e) {}
  }
  const OFFLINE_TITLES = /^(Could not load music|No music found|Catalogue unreachable|Nothing to discover yet|World Explorer offline|Search failed|Could not load album|Could not load artist|Could not load playlist|Could not load mood|Trending unavailable|Lyric search failed|No trending songs right now)$/;
  function looksOffline() {
    try {
      /* v2.7.2: browser onLine alone never triggers offline — pair it with a failed API probe. */
      if (typeof navigator !== 'undefined' && navigator.onLine === false && window.API && API.online === false) return true;
      /* v2.5.2: only trust the offline flag when a real reachability probe
         wrote it recently — stale flags must never fake "You're offline". */
      if (window.API && API.online === false) {
        const age = Date.now() - (Number(API.lastPing) || 0);
        return age >= 0 && age < 120000;
      }
    } catch (e) {}
    return false;
  }
  function upgradeEmptyCard(card) {
    if (!card || card.classList.contains('v2-offline-card')) return;
    /* v2.4: offline upgrade only matters while offline — bail before any DOM reads */
    if (!looksOffline()) return;
    const h = card.querySelector('h4');
    if (!h || !OFFLINE_TITLES.test((h.textContent || '').trim())) return;
    card.classList.add('v2-offline-card');
    card.setAttribute('data-v2-offline', '');
    const icoBox = card.querySelector('.orb-ico');
    if (icoBox) { icoBox.classList.add('v2-oc-ico'); icoBox.innerHTML = (window.U && U.ico) ? U.ico('wifi', 28) : ''; }
    h.textContent = "You're offline";
    const p = card.querySelector('p');
    if (p) p.textContent = 'No internet detected right now. Your downloads, liked songs and history still play - Library works without a connection.';
    let btns = card.querySelector('.v2-oc-btns');
    if (!btns) {
      btns = document.createElement('div');
      btns.className = 'v2-oc-btns';
      card.appendChild(btns);
    }
    card.querySelectorAll('.btn').forEach((b) => { if (!b.hasAttribute('data-v200-goto-library')) b.remove(); });
    if (!btns.querySelector('[data-v200-goto-library]')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'v2-oc-go';
      btn.setAttribute('data-v200-goto-library', '');
      btn.innerHTML = ((window.U && U.ico) ? U.ico('music', 17) : '') + '<span>Go to Library</span>';
      btns.appendChild(btn);
    }
  }
  function scanEmpties() {
    try {
      if (!looksOffline()) return;
      document.querySelectorAll('.empty:not(.v2-offline-card)').forEach(upgradeEmptyCard);
    } catch (e) {}
  }

  /* ---------- 3 - chat tab dot + social bridge ---------- */
  function wireSocialDot() {
    try {
      const dot = document.querySelector('.tab-chat [data-social-dot]');
      if (dot && !dot.hasAttribute('data-social-badge')) dot.setAttribute('data-social-badge', '');
      if (window.Social && typeof Social.updateBadgeDom === 'function') {
        try { Social.updateBadgeDom(); } catch (e) {}
      }
      if (window.Social && typeof Social.on === 'function' && !wireSocialDot.__bound) {
        wireSocialDot.__bound = true;
        /* Social.on(fn) takes one callback (no event name) */
        Social.on(() => { try { Social.updateBadgeDom(); } catch (e) {} });
      }
    } catch (e) {}
  }

  /* ---------- 4 - idle prefetch of slow feeds ---------- */
  function prefetchFeeds() {
    if (!window.API || API.online === false) return;
    const jobs = [
      ['/api/world', null],
      ['/api/moods', null],
      ['/api/charts', null],
      ['/api/explore', null],
      ['/api/home', null],
    ];
    let i = 0;
    const next = () => {
      if (i >= jobs.length || (window.API && API.online === false)) return;
      const [p, q] = jobs[i++];
      API.get(p, q, { timeout: 15000 }).catch(() => {}).then(() => setTimeout(next, 350));
    };
    const kick = () => {
      if ('requestIdleCallback' in window) requestIdleCallback(() => next(), { timeout: 2500 });
      else setTimeout(next, 900);
    };
    if (document.readyState === 'complete') setTimeout(kick, 1400);
    else window.addEventListener('load', () => setTimeout(kick, 1400), { once: true });
  }

  /* ---------- 5 - boot ---------- */
  function boot() {
    installCache();
    try {
      window.addEventListener('click', (e) => {
        const b = e.target && e.target.closest && e.target.closest('[data-v200-goto-library]');
        if (b) { e.preventDefault(); goLibrary(); }
      }, true);
      window.addEventListener('online', () => {
        try { if (window.API) { API.online = true; API.lastPing = Date.now(); } } catch (e) {}
        try { Views.updateOfflineSlots && Views.updateOfflineSlots(); } catch (e) {}
        if (document.querySelector('.v2-offline-card')) {
          try { if (window.App && App.refreshCurrentTab) App.refreshCurrentTab(); } catch (e) {}
        }
      });
      window.addEventListener('offline', () => {
        try { if (window.API) { API.online = false; API.lastPing = Date.now(); } } catch (e) {}
        try { Views.updateOfflineSlots && Views.updateOfflineSlots(); } catch (e) {}
        setTimeout(() => { try { scanEmpties(); } catch (e) {} }, 0);
      });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) scanEmpties(); });
    } catch (e) {}

    /* v2.4: only wake the scanner for relevant mutations (offline cards), not
       every message/emoji/timeline insert. */
    let emptyPending = false;
    const obs = new MutationObserver((muts) => {
      if (emptyPending || !looksOffline()) return;
      let hit = false;
      for (const m of muts) {
        if (m.target && m.target.closest && m.target.closest('.empty')) { hit = true; break; }
        if (m.addedNodes && m.addedNodes.length) {
          for (const n of m.addedNodes) {
            if (n.nodeType === 1 && (n.classList && (n.classList.contains('empty') || n.querySelector && n.querySelector('.empty')))) { hit = true; break; }
          }
        }
        if (hit) break;
      }
      if (!hit) return;
      emptyPending = true;
      setTimeout(() => { emptyPending = false; scanEmpties(); }, 320);
    });
    try { obs.observe(document.body, { childList: true, subtree: true }); } catch (e) {}

    wireSocialDot();
    scanEmpties();
    prefetchFeeds();
    setInterval(() => {
      if (document.hidden) return;
      try { scanEmpties(); } catch (e) {}
      /* v2.5.2: when the app believes it is offline, verify with a real
         reachability probe every 10s and self-heal the moment it answers. */
      if (window.API && API.online === false && typeof API.probeNet === 'function') {
        API.probeNet(4500).then((ok) => {
          if (!ok) return;
          try { Views.updateOfflineSlots(); } catch (e) {}
          try { if (window.App && App.refreshCurrentTab) App.refreshCurrentTab(); } catch (e) {}
        }).catch(() => {});
      }
    }, 10000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else setTimeout(boot, 0);

  /* public surface for probes / other layers */
  window.V200 = {
    version: VERSION,
    cache: memCache,
    clearCache() { memCache = {}; try { localStorage.removeItem(LS_KEY); } catch (e) {} },
    prefetchFeeds,
    scanEmpties,
    goLibrary,
    ruleFor,
    _looksOffline: looksOffline,
  };
})();
