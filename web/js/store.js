/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · store.js — local library, playlists, history, preferences
   Everything lives on-device in localStorage. No accounts, no cloud.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const LS = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem('moetify.' + key);
        if (raw == null) return fallback;
        return JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set(key, val) {
      try { localStorage.setItem('moetify.' + key, JSON.stringify(val)); return true; } catch (e) { return false; /* quota */ }
    },
  };

  /* ── tiny event bus ─────────────────────────────────────────── */
  const subs = {};
  function on(evt, fn) { (subs[evt] = subs[evt] || []).push(fn); return () => off(evt, fn); }
  function off(evt, fn) { const a = subs[evt] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }
  function emit(evt, data) { (subs[evt] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); }

  /* ── preferences ────────────────────────────────────────────── */
  const DEFAULTS = {
    theme: 'mono',         // graphite glass is default; more themes in v1.6
    glow: 'soft',          // v2.7.2: Soft glow is the default preset
    motion: true,          // PS5-style motion & animations ("Motion & shine")
    shine: false,          // v2.8.6: scroll shine off in the default preset
    trail: false,          // touch light trail (off: costs frames)
    haptics: false,        // v2.7.2: haptic ticks off in the preset
    crossfade: 3,          // v2.7.2: 3-second crossfade in the preset
    gap: false,            // gapless-ish preload
    normalize: true,
    preamp: 0,             // dB -6..+6
    sound: 'flat',         // sound profile key
    localUrl: '',          // legacy key (unused)
    speed: 1,
    sleepEnd: false,
    ambient: { fire: 0, rain: 0 },
    repeat: 'off',         // off | all | one
    shuffle: false,
    volume: 1,
    paletteFx: false,      // artwork colour adoption
    lyricsAuto: true,
    radioOn: true,
    dataSaver: false,      // stream the smallest audio track
    touchFx: false,        // v2.8.2: touch effect removed permanently
    bass: 0,               // extra bass boost in dB (0..12)
    /* v1.5.0 */
    autoPauseHeadset: true,  // pause when headphones / Bluetooth disconnect
    autoResumeHeadset: true, // resume when they come back
    batterySaver: false,     // dim animations, glow, artwork previews, background work
    hiRes: false,            // lossless / USB DAC passthrough mode (native)
    gestureModeHinted: false,
    /* v1.5.6 */
    alwaysVideo: false,      // v2.7.2: always-on video mode off in the preset
    /* v1.6 */
    quality: '720',          // video quality ceiling: 360 | 480 | 720 | 1080 | 2160
    smooth: true,            // v2.7.2: smooth performance is the default for every phone
    extreme: false,          // Extreme Bhikhari phone mode: minimal resources
    perfPrompted: false,     // first-run optimising prompt already shown
    username: '',            // auto-detected friendly name
    rated: 0,                // 0 = not rated yet, else 1..10 (v2.8 10-star scale)
    ratingsInbox: [],        // ratings received from imported user backups
    altVideo: {},            // per-song selected video id { songId: { id, title, author, thumb } }
    owner: false,            // v1.6.1 owner code unlocked private dashboard
    phonkViz: true,          // v1.6.1 phonk flag (v2.0: same calm wave band for every song)
    /* v1.5.7 - social (Agora) public client settings; no secrets live here */
    socialApiBase: '',       // e.g. https://social.example.com
    socialProjectId: '',     // Agora project UUID
    socialGoogleClientId: '',// public Google OAuth client id (optional browser sign-in)
    socialStatusOn: true,    // share my now playing / last played status
  };
  const P = Object.assign({}, DEFAULTS, LS.get('pref', {}));
  P.ambient = Object.assign({ fire: 0, rain: 0 }, P.ambient || {});
  /* v2.8.2: settings persistence across every future update.
     Earlier builds ran one-time "presets" here that overwrote glow / shine /
     motion / haptics / smooth / quality after an app update. That is gone for
     good: on load we only fill keys that are still undefined, so every value
     the user picked (theme, glow, shine, motion, haptics, smooth, extreme,
     data saver, quality, crossfade, ...) survives every update untouched. */
  try {
    const K_KEEP = 'moetify.pref.v282Keep';
    let keepDone = true;
    try { keepDone = localStorage.getItem(K_KEEP) === '1'; } catch (e) {}
    if (!keepDone) {
      try { localStorage.setItem(K_KEEP, '1'); } catch (e) {}
    }
    /* fill missing keys only — never overwrite an existing user choice */
    for (const k of Object.keys(DEFAULTS)) {
      if (P[k] === undefined) P[k] = DEFAULTS[k];
    }
    /* v2.8.6: one-time recommended preset for every existing user.
       Glow soft, scroll shine off, motion & shine on, haptics off,
       data saver off, always-on video off, 720p ceiling, smooth mode on.
       Runs once per install; after that the user's own picks are kept. */
    const K_PRESET = 'moetify.pref.v286Preset';
    let presetDone = false;
    try { presetDone = localStorage.getItem(K_PRESET) === '1'; } catch (e) {}
    if (!presetDone) {
      P.glow = 'soft';
      P.shine = false;
      P.motion = true;
      P.haptics = false;
      P.dataSaver = false;
      P.alwaysVideo = false;
      P.quality = '720';
      P.smooth = true;
      P.extreme = false;
      P.touchFx = false;
      P.swipeGestures = false;
      try { localStorage.setItem(K_PRESET, '1'); } catch (e) {}
    }
    /* v2.8.2: 720p stays the video ceiling for any legacy saved value */
    if (Number(P.quality) > 720) P.quality = '720';
    /* v2.8.2: touch effect is removed permanently — force it off on every install */
    if (P.touchFx !== false) P.touchFx = false;
    /* v2.8.2: swipe gestures are removed permanently */
    if (P.swipeGestures !== false) P.swipeGestures = false;
    try { LS.set('pref', P); } catch (e) {}
  } catch (e) {}
  /* snapshot the clean defaults (NOT the user's saved prefs) for Reset defaults */
  const P_USER_KEYS = Object.keys(DEFAULTS);
  function pref(key, val) {
    if (arguments.length === 1) return P[key];
    P[key] = val;
    LS.set('pref', P);
    emit('pref', { key, val });
    return val;
  }

  /* ── tracks helpers ─────────────────────────────────────────── */
  function slimTrack(t) {
    if (!t) return null;
    return {
      video_id: String(t.video_id || t.id || ''),
      title: String(t.title || 'Unknown'),
      artist: String(t.artist || 'Unknown artist'),
      duration: t.duration || '',
      duration_sec: Number(t.duration_sec || 0) || (U && U.parseClock ? U.parseClock(t.duration) : 0),
      thumbnail: t.thumbnail || '',
      album: t.album || '',
      album_id: t.album_id || '',
      artist_id: t.artist_id || '',
      kind: t.kind || 'song',
      source: t.source || '',
      url: t.url || '',
    };
  }

  /* ── when a song entered the library (used by Added This Month) ── */
  let libAdded = LS.get('libAdded', {});
  if (!libAdded || typeof libAdded !== 'object') libAdded = {};
  function markAdded(id, at) {
    const k = String(id || ''); if (!k) return;
    if (libAdded[k]) return;
    libAdded[k] = Number(at) || Date.now();
    LS.set('libAdded', libAdded);
  }
  function addedAt(id) { return Number(libAdded[String(id || '')]) || 0; }

  /* ── favorites ──────────────────────────────────────────────── */
  let favorites = LS.get('favs', []);
  function favIds() { return favorites.map((t) => t.video_id); }
  function isFav(id) { return favorites.some((t) => t.video_id === id); }
  function favs() { return favorites.slice(); }
  function toggleFav(track) {
    const t = slimTrack(track);
    if (!t || !t.video_id) return false;
    const i = favorites.findIndex((x) => x.video_id === t.video_id);
    let added;
    if (i >= 0) { favorites.splice(i, 1); added = false; }
    else { favorites.unshift(t); added = true; markAdded(t.video_id); }
    LS.set('favs', favorites);
    emit('favs', { added, track: t });
    return added;
  }
  function removeFav(id) {
    const i = favorites.findIndex((x) => x.video_id === id);
    if (i < 0) return;
    favorites.splice(i, 1);
    LS.set('favs', favorites);
    emit('favs', { added: false, id });
  }

  /* ── history (play log) ─────────────────────────────────────── */
  let history = LS.get('history', []);
  function addHistory(track, meta) {
    const t = slimTrack(track);
    if (!t || !t.video_id) return;
    const entry = { t, at: Date.now(), dur: Number((meta && meta.dur) || t.duration_sec || 0), played: Number((meta && meta.played) || 0) };
    if (meta && meta.region) entry.region = String(meta.region);
    history.unshift(entry);
    if (history.length > 800) history.length = 800;
    LS.set('history', history);
    emit('history', entry);
  }
  function updateHistory(entry) {
    // entry from addHistory (same object reference not kept after reload; match by at)
    const i = history.indexOf(entry);
    if (i >= 0) { LS.set('history', history); emit('history', { progress: true, entry }); }
  }
  function hist() { return history.slice(); }
  function historyByDay() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const t0 = today.getTime();
    const groups = { Today: [], Yesterday: [], 'This week': [], Earlier: [] };
    const seen = {};
    for (const e of history) {
      if (e.at >= t0) { groups.Today.push(e); }
      else if (e.at >= t0 - 86400000) { groups.Yesterday.push(e); }
      else if (e.at >= t0 - 7 * 86400000) { groups['This week'].push(e); }
      else {
        const key = U.fmtDate(e.at);
        (groups[key] = groups[key] || []).push(e);
      }
    }
    // Each day group lists a song once — how many times you replayed it
    // is kept as `plays` so Library/History never shows the same song twice.
    const out = [];
    Object.keys(groups).forEach((k) => {
      const list = groups[k];
      if (!list || !list.length) return;
      const seen = {}, uniq = [];
      for (const e of list) {
        const id = e && e.t && e.t.video_id;
        if (!id) continue;
        if (seen[id]) { seen[id].plays = (seen[id].plays || 1) + 1; continue; }
        const row = Object.assign({}, e, { plays: 1 });
        seen[id] = row;
        uniq.push(row);
      }
      if (uniq.length) out.push({ label: k, entries: uniq });
    });
    return out;
  }
  function recentTracks(limit) {
    const seen = {}, out = [];
    for (const e of history) {
      if (seen[e.t.video_id]) continue;
      seen[e.t.video_id] = 1; out.push(e.t);
      if (out.length >= (limit || 20)) break;
    }
    return out;
  }
  function topTracks(limit, sinceMs) {
    const tally = {};
    for (const e of history) {
      if (sinceMs && e.at < Date.now() - sinceMs) continue;
      const id = e.t.video_id;
      if (!tally[id]) tally[id] = { track: e.t, plays: 0, last: 0 };
      tally[id].plays += 1;
      tally[id].last = Math.max(tally[id].last, e.at);
    }
    return Object.values(tally).sort((a, b) => b.plays - a.plays || b.last - a.last).slice(0, limit || 10);
  }
  function topArtists(limit, sinceMs) {
    const tally = {};
    for (const e of history) {
      if (sinceMs && e.at < Date.now() - sinceMs) continue;
      const a = (e.t.artist || 'Unknown artist').split(/[,&]/)[0].trim() || 'Unknown artist';
      if (!tally[a]) tally[a] = { artist: a, plays: 0, track: e.t, tracks: {} };
      tally[a].plays += 1;
      tally[a].track = e.t;
      tally[a].tracks[e.t.video_id] = 1;
    }
    return Object.values(tally).sort((a, b) => b.plays - a.plays).slice(0, limit || 8);
  }
  function stats() {
    const now = Date.now(), t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const weekStart = t0.getTime() - 6 * 86400000;
    const total = history.length;
    let secs = 0, week = 0, today = 0, totalSecs = 0, weekSecs = 0, weekPlays = 0;
    const artists = {}, days = {};
    for (let i = 0; i < 7; i++) days[i] = 0;
    for (const e of history) {
      const dur = Number(e.dur || e.t.duration_sec || 0);
      // Actual listening only: `played` is seconds really heard, never the
      // full song length. Old/imported entries without `played` count 0.
      let d = Number(e.played || 0);
      if (!(d > 0)) d = 0;
      if (dur > 0) d = Math.min(d, dur);
      secs += d;
      totalSecs += d;
      if (e.at >= weekStart) { weekSecs += d; week++; weekPlays++; if (e.at >= t0.getTime()) today++; }
      const a = (e.t.artist || '').split(/[,&]/)[0].trim();
      if (a) artists[a] = 1;
      const day = new Date(e.at); day.setHours(0, 0, 0, 0);
      const diff = Math.round((t0.getTime() - day.getTime()) / 86400000);
      if (diff >= 0 && diff < 7) days[6 - diff] += 1;
    }
    const labels = [];
    for (let i = 6; i >= 0; i--) { const d = new Date(t0.getTime() - i * 86400000); labels.push(['S', 'M', 'T', 'W', 'T', 'F', 'S'][d.getDay()]); }
    return {
      total, week, today, totalSecs, weekSecs, weekPlays, now,
      artists: Object.keys(artists).length,
      days: labels.map((l, i) => ({ label: l, count: days[i], today: i === 6 })),
    };
  }

  /* ── v1.6: per-song chosen video (audio→video picker) ─────────── */
  function altVideo(id) { const m = P.altVideo; return (m && m[id]) || null; }
  function setAltVideo(id, info) {
    if (!id) return null;
    P.altVideo = P.altVideo || {};
    if (!info) delete P.altVideo[id];
    else P.altVideo[id] = { id: String(info.id || info.video_id || ''), title: String(info.title || ''), author: String(info.author || info.artist || ''), thumb: String(info.thumb || info.thumbnail || '') };
    LS.set('pref', P);
    emit('pref', { key: 'altVideo' });
    return P.altVideo[id] || null;
  }

  /* ── v1.6: ratings (device-local + importable owner inbox) ────── */
  function ratings() { const p = P; return { mine: Number(p.rated || 0), inbox: Array.isArray(p.ratingsInbox) ? p.ratingsInbox.slice() : [] }; }
  function rate(stars, note) {
    const n = Math.max(1, Math.min(10, Math.round(Number(stars) || 0)));
    P.rated = n;
    P.ratingsInbox = Array.isArray(P.ratingsInbox) ? P.ratingsInbox : [];
    P.ratingsInbox.unshift({
      from: String((function () {
        try {
          const a = window.MoetifyAuth;
          if (a && a.displayName) { const n = String(a.displayName() || '').trim(); if (n && n !== 'there') return n; }
        } catch (e) {}
        return (window.V160 && V160.username && V160.username()) || P.username || 'MOETIFY user';
      })()), stars: n, note: String(note || ''), at: Date.now(),
      version: String((window.V161 && V161.version) || '3.3.3'),
      device: String((function () { try { return localStorage.getItem('moetify.deviceId') || ''; } catch (e) { return ''; } })()),
    });
    if (P.ratingsInbox.length > 500) P.ratingsInbox.length = 500;
    LS.set('pref', P);
    emit('pref', { key: 'rated' });
    return n;
  }
  function importRatings(list) {
    P.ratingsInbox = Array.isArray(P.ratingsInbox) ? P.ratingsInbox : [];
    let added = 0;
    (list || []).forEach((r) => {
      if (!r || !r.stars) return;
      const key = String(r.from || '') + '|' + String(r.at || '') + '|' + r.stars + '|' + String(r.device || '');
      if (P.ratingsInbox.some((x) => (String(x.from || '') + '|' + String(x.at || '') + '|' + x.stars + '|' + String(x.device || '')) === key)) return;
      P.ratingsInbox.unshift({
        from: String(r.from || 'MOETIFY user'), stars: Math.max(1, Math.min(10, Number(r.stars) || 1)),
        note: String(r.note || ''), at: Number(r.at) || Date.now(), version: String(r.version || ''),
        device: String(r.device || ''),
      });
      added++;
    });
    P.ratingsInbox.sort((a, b) => (b.at || 0) - (a.at || 0));
    if (P.ratingsInbox.length > 1000) P.ratingsInbox.length = 1000;
    LS.set('pref', P);
    emit('pref', { key: 'ratingsInbox' });
    return added;
  }

  /* ── searches ───────────────────────────────────────────────── */
  /* v2.4: no search history — nothing typed in search is stored on device. */
  try { localStorage.removeItem('searches'); } catch (e) {}
  let searches = [];
  function addSearch(q) { /* intentionally not saved */ }
  function recentSearches() { return []; }
  function removeSearch(q) { /* no history */ }
  function clearSearches() { searches = []; try { localStorage.removeItem('searches'); } catch (e) {} emit('searches'); }

  /* ── playlists ──────────────────────────────────────────────── */
  /* v2.8.1: playlists belong to the signed-in account. Each account keeps its
     own device list (survives logout / re-login on this device) and the cloud
     backup in v281.js restores it on a fresh install. */
  function acctEmail() {
    try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? String(s.email).toLowerCase() : ''; } catch (e) { return ''; }
  }
  function acctKey(email) { return 'playlists.acct.' + encodeURIComponent(String(email || '').toLowerCase()); }
  /* v2.8.12: playlist covers live in a content-addressed vault (one LS key per
     unique picture). Playlist records persist only a tiny "cv:<hash>" token,
     so a big base64 cover can never blow the localStorage quota and silently
     drop the whole playlist write - which is what made an uploaded picture
     vanish after relogin and made deleted playlists come back. */
  const COV_LS = 'moetify.playlists.cover.';
  const covMem = {};
  function coverHash(s) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 + c, 2654435761) >>> 0;
    }
    return h1.toString(36) + h2.toString(36) + '_' + s.length.toString(36);
  }
  function coverRefsOnDisk() {
    const keep = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf('moetify.playlists') !== 0 || k.indexOf('cover.') > 0) continue;
        let list = null;
        try { list = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { list = null; }
        if (Array.isArray(list)) for (const p of list) {
          if (p && typeof p.cover === 'string' && p.cover.indexOf('cv:') === 0) keep[p.cover.slice(3)] = 1;
        }
      }
    } catch (e) {}
    for (const p of playlists) {
      if (p && typeof p.cover === 'string' && p.cover.indexOf('cv:') === 0) keep[p.cover.slice(3)] = 1;
    }
    return keep;
  }
  function gcCovers(keepHash) {
    try {
      const keep = coverRefsOnDisk();
      if (keepHash) keep[keepHash] = 1;
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(COV_LS) === 0 && !keep[k.slice(COV_LS.length)]) drop.push(k);
      }
      for (const k of drop) { try { localStorage.removeItem(k); } catch (e) {} }
    } catch (e) {}
  }
  function coverStore(data) {
    const s = String(data || '');
    if (!s) return '';
    if (!/^data:image\//i.test(s)) return s;
    const h = coverHash(s);
    if (covMem[h]) return 'cv:' + h;
    covMem[h] = s;
    let ok = false;
    try { localStorage.setItem(COV_LS + h, s); ok = true; } catch (e) { ok = false; }
    if (!ok) {
      gcCovers(h);
      try { localStorage.setItem(COV_LS + h, s); } catch (e) {}
    }
    return 'cv:' + h;
  }
  function coverResolve(v) {
    const s = String(v || '');
    if (s.indexOf('cv:') !== 0) return s;
    const h = s.slice(3);
    if (covMem[h]) return covMem[h];
    try {
      const raw = localStorage.getItem(COV_LS + h);
      if (raw) { covMem[h] = raw; return raw; }
    } catch (e) {}
    return '';
  }
  function slimPlaylistRec(p) {
    const rec = Object.assign({}, p);
    if (typeof rec.cover === 'string' && /^data:image\//i.test(rec.cover)) rec.cover = coverStore(rec.cover);
    return rec;
  }
  function normPlaylistRec(p) {
    if (!p || typeof p !== 'object') return null;
    const rec = Object.assign({}, p);
    rec.id = String(rec.id || ('pl_' + U.uid()));
    rec.name = String(rec.name || 'New playlist').trim() || 'New playlist';
    rec.desc = String(rec.desc || '');
    rec.cover = coverResolve(rec.cover);
    rec.tracks = Array.isArray(rec.tracks) ? rec.tracks.filter((t) => t && (t.video_id || t.videoId)) : [];
    rec.visibility = rec.visibility === 'private' ? 'private' : 'public';
    rec.created = Number(rec.created) || Date.now();
    rec.updated = Number(rec.updated) || rec.created;
    rec.coverUpdated = Number(rec.coverUpdated) || (rec.cover ? rec.updated : 0);
    return rec;
  }
  function rawAcctList(owner) {
    try { return JSON.parse(localStorage.getItem('moetify.' + acctKey(owner)) || '[]'); } catch (e) { return []; }
  }
  function loadPlaylistsFor(owner) {
    if (owner) {
      const has = (function () { try { return localStorage.getItem('moetify.' + acctKey(owner)) != null; } catch (e) { return false; } })();
      if (has) return (rawAcctList(owner) || []).map(normPlaylistRec).filter(Boolean);
      /* first sign-in on this device: adopt the pre-account playlists once */
      const legacy = LS.get('playlists', []);
      let bound = '';
      try { bound = localStorage.getItem('moetify.playlists.bound') || ''; } catch (e) {}
      if (!bound && Array.isArray(legacy) && legacy.length) {
        const adopted = legacy.map(normPlaylistRec).filter(Boolean);
        /* v2.8.12: persist the adopted list under the account immediately and
           move big covers into the vault, then free the legacy blob. */
        try {
          const slim = adopted.map(slimPlaylistRec);
          let ok = LS.set(acctKey(owner), slim);
          if (!ok) { gcCovers(); ok = LS.set(acctKey(owner), slim); }
          if (ok) {
            localStorage.setItem('moetify.playlists.bound', owner);
            localStorage.removeItem('moetify.playlists');
          }
        } catch (e) {}
        return adopted;
      }
      return [];
    }
    const legacy = LS.get('playlists', []);
    return (Array.isArray(legacy) ? legacy : []).map(normPlaylistRec).filter(Boolean);
  }
  let playlistOwner = acctEmail();
  let playlists = loadPlaylistsFor(playlistOwner);
  let plTomb = LS.get('playlists.tomb', {}) || {};
  function tombKey(owner, id) { return String(owner || '').toLowerCase() + '|' + String(id || ''); }
  function saveTombs() { LS.set('playlists.tomb', plTomb); }
  function clearTombs(owner, ids) {
    let changed = false;
    for (const id of ids || []) { const k = tombKey(owner, id); if (plTomb[k]) { delete plTomb[k]; changed = true; } }
    if (changed) saveTombs();
  }
  function savePlaylists(noEmit) {
    const owner = acctEmail();
    playlistOwner = owner;
    /* v2.8.12: a deleted playlist id can never be written back to disk - a
       stale copy (old backup, quota-failed write) must not resurrect it. */
    if (owner) {
      const pre = owner + '|';
      const before = playlists.length;
      playlists = playlists.filter((p) => !!(p && !plTomb[pre + p.id]));
      if (playlists.length !== before) { /* dropped stale deleted entries */ }
    }
    const slim = playlists.map(slimPlaylistRec);
    let ok = LS.set(owner ? acctKey(owner) : 'playlists', slim);
    if (!ok) {
      /* quota: reclaim orphaned cover vault entries and retry once */
      gcCovers();
      ok = LS.set(owner ? acctKey(owner) : 'playlists', slim);
    }
    if (owner && ok) {
      try { localStorage.setItem('moetify.playlists.bound', owner); } catch (e) {}
      clearTombs(owner, playlists.map((p) => p.id));
    }
    if (!noEmit) emit('playlists');
    return ok;
  }
  function playlistsAll() { return playlists.slice(); }
  function switchPlaylistsAccount(email) {
    const next = String(email || '').toLowerCase();
    if (next === playlistOwner) return playlists.slice();
    if (playlistOwner) LS.set(acctKey(playlistOwner), playlists.map(slimPlaylistRec));
    playlistOwner = next;
    playlists = loadPlaylistsFor(next);
    emit('playlists');
    return playlists.slice();
  }
  function tombstonesFor(owner) {
    const pre = String(owner || '').toLowerCase() + '|';
    const out = {};
    Object.keys(plTomb).forEach((k) => { if (k.indexOf(pre) === 0) out[k.slice(pre.length)] = Number(plTomb[k]) || 0; });
    return out;
  }
  /* merge the account's cloud backup into the local list (newest update wins;
     deleted markers remove local copies that are not newer) */
  function mergeCloudPlaylists(owner, remote) {
    const em = String(owner || '').toLowerCase();
    if (!em || em !== acctEmail() || !remote || typeof remote !== 'object') return false;
    const local = new Map(playlists.map((p) => [p.id, p]));
    const pre = em + '|';
    let changed = false;
    Object.keys(remote).forEach((id) => {
      const r = remote[id]; if (!r || typeof r !== 'object') return;
      const ru = Number(r.updated) || 0;
      if (r.deleted) {
        /* v2.8.12: a delete is final for that playlist id - a newer edit from
           a device that missed the delete does not resurrect it. */
        const cur = local.get(id);
        if (cur) { local.delete(id); changed = true; }
        if (ru > (Number(plTomb[pre + id]) || 0)) { plTomb[pre + id] = ru; saveTombs(); }
        return;
      }
      const rec = normPlaylistRec(Object.assign({}, r, { id }));
      if (!rec) return;
      rec.visibility = r.visibility === 'private' ? 'private' : 'public';
      const cur = local.get(id);
      if (!cur) {
        /* any tombstone keeps this id gone, regardless of a newer stale copy */
        if (plTomb[pre + id]) return;
        local.set(id, rec); changed = true;
      } else if (rec.updated > (Number(cur.updated) || 0)) {
        /* v2.8.12: the picture is resolved by its own stamp. Keep the local
           cover whenever it is newer than the incoming one, or when the
           incoming record carries no picture at all. */
        const curCovAt = Number(cur.coverUpdated) || (cur.cover ? (Number(cur.updated) || 0) : 0);
        const recCovAt = Number(rec.coverUpdated) || (rec.cover ? (Number(rec.updated) || 0) : 0);
        if (cur.cover && (!rec.cover || curCovAt > recCovAt)) {
          rec.cover = cur.cover; rec.coverUpdated = curCovAt;
        }
        rec.coverUpdated = rec.cover ? (Number(rec.coverUpdated) || recCovAt || rec.updated) : 0;
        local.set(id, rec); changed = true;
      } else if (cur.cover && !rec.cover) {
        /* cloud behind on nothing - local stays authoritative */
      }
    });
    if (!changed) return false;
    const order = playlists.map((p) => p.id).filter((id) => local.has(id));
    local.forEach((p, id) => { if (order.indexOf(id) < 0) order.unshift(id); });
    playlists = order.map((id) => local.get(id)).filter(Boolean);
    savePlaylists();
    return true;
  }
  /* v1.5.0 migration: give songs that were already in the library an
     "added" stamp so Added This Month works on first launch. */
  (function migrateAdded() {
    let changed = false;
    for (const t of favorites) {
      if (t && t.video_id && !libAdded[t.video_id]) { libAdded[t.video_id] = Date.now(); changed = true; }
    }
    for (const p of playlists) {
      const at = Number(p.updated || p.created) || Date.now();
      (p.tracks || []).forEach((t, i) => {
        if (t && t.video_id && !libAdded[t.video_id]) { libAdded[t.video_id] = at - i * 1000; changed = true; }
      });
    }
    if (changed) LS.set('libAdded', libAdded);
  })();
  function getPlaylist(id) { return playlists.find((p) => p.id === id) || null; }
  function createPlaylist(name, tracks, opts) {
    const o = opts || {};
    const p = {
      id: 'pl_' + U.uid(), name: String(name || 'New playlist').trim() || 'New playlist',
      desc: String(o.desc || ''), cover: String(o.cover || ''),
      visibility: (o.visibility === 'private' || o.private === true) ? 'private' : 'public',
      tracks: (tracks || []).map(slimTrack).filter((t) => t && t.video_id),
      created: Date.now(), updated: Date.now(),
    };
    if (p.cover) p.coverUpdated = p.updated;
    playlists.unshift(p);
    savePlaylists();
    return p;
  }
  function updatePlaylist(id, patch) {
    const p = getPlaylist(id); if (!p || !patch) return null;
    if (patch.name != null) p.name = String(patch.name || '').trim() || p.name;
    if (patch.desc != null) p.desc = String(patch.desc || '');
    let coverTouched = false;
    if (patch.cover != null) {
      const nextCover = String(patch.cover || '');
      if (nextCover !== String(p.cover || '')) { p.cover = nextCover; coverTouched = true; }
    }
    if (patch.visibility != null) p.visibility = patch.visibility === 'private' ? 'private' : 'public';
    if (patch.private != null) p.visibility = patch.private ? 'private' : 'public';
    p.updated = Date.now();
    /* v2.8.12: a cover upload gets its own stamp so a newer text edit from an
       older device copy can never roll the picture back. */
    if (coverTouched) p.coverUpdated = p.updated;
    savePlaylists();
    return p;
  }
  function playlistPublic(p) { return !!p && p.visibility !== 'private'; }
  function setPlaylistVisibility(id, isPublic) { return updatePlaylist(id, { visibility: isPublic ? 'public' : 'private' }); }
  function movePlaylist(id, dir) {
    const i = playlists.findIndex((p) => p.id === id);
    if (i < 0) return false;
    const j = i + (dir < 0 ? -1 : 1);
    if (j < 0 || j >= playlists.length) return false;
    const item = playlists.splice(i, 1)[0];
    playlists.splice(j, 0, item);
    savePlaylists();
    return true;
  }
  function movePlaylistTrack(id, index, dir) {
    const p = getPlaylist(id);
    if (!p || !p.tracks) return false;
    const i = Number(index);
    const j = i + (dir < 0 ? -1 : 1);
    if (!isFinite(i) || i < 0 || i >= p.tracks.length || j < 0 || j >= p.tracks.length) return false;
    const item = p.tracks.splice(i, 1)[0];
    p.tracks.splice(j, 0, item);
    p.updated = Date.now();
    savePlaylists();
    return true;
  }
  function setPlaylistCover(id, cover) { return updatePlaylist(id, { cover: String(cover || '') }); }
  function removePlaylistCover(id) { return updatePlaylist(id, { cover: '' }); }
  function deletePlaylist(id) {
    /* v2.8.1: leave an account-scoped tombstone so the cloud backup drops it
       on every other device too */
    const owner = acctEmail();
    playlists = playlists.filter((p) => p.id !== id);
    if (owner) { plTomb[tombKey(owner, id)] = Date.now(); saveTombs(); }
    savePlaylists();
  }
  function renamePlaylist(id, name) {
    const p = getPlaylist(id); if (!p) return;
    p.name = String(name || '').trim() || p.name; p.updated = Date.now(); savePlaylists();
  }
  function addToPlaylist(id, track) {
    const p = getPlaylist(id); const t = slimTrack(track);
    if (!p || !t || !t.video_id) return false;
    if (p.tracks.some((x) => x.video_id === t.video_id)) return false;
    p.tracks.unshift(t); p.updated = Date.now(); markAdded(t.video_id, p.updated); savePlaylists();
    return true;
  }
  function removeFromPlaylist(id, videoId) {
    const p = getPlaylist(id); if (!p) return;
    p.tracks = p.tracks.filter((t) => t.video_id !== videoId); p.updated = Date.now(); savePlaylists();
  }
  function inPlaylist(id, videoId) { const p = getPlaylist(id); return !!(p && p.tracks.some((t) => t.video_id === videoId)); }
  /* v3.1.3: total playlist time counts every track — seconds field first,
     clock string ("4:03") as fallback, so a single missing duration_sec no
     longer shortens the playlist total. */
  function playlistDuration(p) {
    return ((p && p.tracks) || []).reduce((s, t) => {
      if (!t) return s;
      /* v3.3.3: one duration truth (own seconds, clock string, cached lookup) */
      const sec = U && U.durSecOf ? U.durSecOf(t) : (Number(t.duration_sec) || 0);
      return s + (sec > 0 ? sec : 0);
    }, 0);
  }
  /* v3.3.3: write a resolved duration back into saved playlists/favourites so
     totals survive a reload even if the cache is cleared. Silent save (no
     emit) so a duration backfill never triggers a re-render storm. */
  function noteDuration(videoId, sec) {
    sec = Math.round(Number(sec) || 0);
    if (!videoId || sec <= 0) return 0;
    const vid = String(videoId);
    let n = 0;
    const fix = (list) => {
      for (const t of (list || [])) {
        if (!t || String(t.video_id) !== vid) continue;
        if ((Number(t.duration_sec) || 0) > 0) continue;
        t.duration_sec = sec;
        if (!t.duration || t.duration === '0:00') t.duration = (U && U.fmtTime) ? U.fmtTime(sec) : '';
        n++;
      }
    };
    for (const p of (playlists || [])) fix(p.tracks);
    const fN = n;
    try { fix(favorites); } catch (e) {}
    if (n > fN) { try { LS.set('favs', favorites); } catch (e) {} }
    if (n > 0) { try { savePlaylists(true); } catch (e) {} }
    return n;
  }

  /* ── downloads (on-device saved songs) ───────────────────────── */
  /* ── saved to library: albums / artists / YouTube playlists ── */
  let saved = LS.get('saved', {});
  if (!saved || typeof saved !== 'object') saved = {};
  function saveList(kind) {
    if (!Array.isArray(saved[kind])) saved[kind] = [];
    return saved[kind];
  }
  function savedAll(kind) { return saveList(kind).slice(); }
  function isSaved(kind, id) {
    if (!id) return false;
    return saveList(kind).some((x) => String(x.id) === String(id));
  }
  function addSaved(kind, item) {
    if (!item || !item.id) return false;
    const list = saveList(kind);
    if (list.some((x) => String(x.id) === String(item.id))) return false;
    list.unshift(Object.assign({}, item, { id: String(item.id), savedAt: Date.now() }));
    LS.set('saved', saved);
    emit('saved', { kind, id: String(item.id), added: true });
    return true;
  }
  function removeSaved(kind, id) {
    const list = saveList(kind);
    const i = list.findIndex((x) => String(x.id) === String(id));
    if (i < 0) return false;
    list.splice(i, 1);
    LS.set('saved', saved);
    emit('saved', { kind, id: String(id), added: false });
    return true;
  }
  function toggleSaved(kind, item) {
    if (!item || !item.id) return false;
    if (isSaved(kind, item.id)) { removeSaved(kind, item.id); return false; }
    addSaved(kind, item);
    return true;
  }

  let downloads = LS.get('downloads', {});
  if (!downloads || typeof downloads !== 'object') downloads = {};
  function isDownloaded(vid) { return !!(vid && downloads[String(vid)]); }
  function downloaded(vid) { return downloads[String(vid || '')] || null; }
  function markDownloaded(vid, info) {
    vid = String(vid || ''); if (!vid) return;
    downloads[vid] = Object.assign({ at: Date.now() }, info || {});
    LS.set('downloads', downloads);
    emit('downloads', { id: vid, info: downloads[vid] });
  }
  function unmarkDownloaded(vid) {
    vid = String(vid || ''); if (!downloads[vid]) return;
    delete downloads[vid]; LS.set('downloads', downloads);
    emit('downloads', { id: vid, removed: true });
  }
  function downloadsAll() { return downloads; }

  /* ── per-song volume (0..1, absent = 1) ──────────────────────── */
  let trackVols = LS.get('tvols', {});
  if (!trackVols || typeof trackVols !== 'object') trackVols = {};
  /* v1.4.0: the Now Playing slider is now the global app volume. Older
     builds wrote it into per-song overrides, so adopt the last value as
     the global volume once and clear the old overrides. */
  if ((Number(LS.get('volVer', 0)) || 0) < 2) {
    const legacy = Object.keys(trackVols).map((k) => trackVols[k]).filter((v) => typeof v === 'number' && v >= 0 && v < 0.995);
    if (legacy.length && !(Number(P.volume) >= 0 && Number(P.volume) < 0.995)) {
      P.volume = Math.min(1, Math.max(0, Math.round(legacy[legacy.length - 1] * 100) / 100));
      LS.set('pref', P);
    }
    trackVols = {};
    LS.set('tvols', {});
    LS.set('volVer', 2);
  }
  function trackVol(vid) {
    const v = trackVols[String(vid || '')];
    return (typeof v === 'number' && v >= 0) ? Math.min(1, v) : 1;
  }
  function setTrackVol(vid, v) {
    vid = String(vid || ''); if (!vid) return 1;
    v = Math.max(0, Math.min(1, Number(v)));
    if (!(v >= 0)) v = 1;
    if (v >= 0.995) delete trackVols[vid]; else trackVols[vid] = Math.round(v * 100) / 100;
    LS.set('tvols', trackVols);
    emit('tvol', { id: vid, v: v });
    return v;
  }
  function resetTrackVol(vid) { return setTrackVol(vid, 1); }

  /* ── export / import ────────────────────────────────────────── */
  /* -- song stories (mini personal notes) --------------------- */
  let stories = LS.get('stories', {});
  if (!stories || typeof stories !== 'object') stories = {};
  function story(vid) { return (vid && stories[String(vid)]) || null; }
  function setStory(vid, note, title) {
    vid = String(vid || ''); if (!vid) return null;
    const text = String(note == null ? '' : note).trim().slice(0, 280);
    if (!text) { delete stories[vid]; LS.set('stories', stories); emit('stories', { id: vid, story: null }); return null; }
    /* softly add/refresh the library-added stamp when a story is written on play */
    if (!libAdded[vid]) markAdded(vid);
    const entry = { note: text, title: String(title || '').slice(0, 120), at: Date.now() };
    stories[vid] = entry;
    LS.set('stories', stories);
    emit('stories', { id: vid, story: entry });
    return entry;
  }
  function storiesAll() { return stories; }

  /* -- ringtone clips made in-app ----------------------------- */
  let ringtones = LS.get('ringtones', []);
  if (!Array.isArray(ringtones)) ringtones = [];
  function ringtoneSaved(entry) {
    if (!entry || !entry.name) return false;
    ringtones.unshift(Object.assign({ at: Date.now() }, entry));
    if (ringtones.length > 12) ringtones.length = 12;
    LS.set('ringtones', ringtones);
    emit('ringtones', entry);
    return true;
  }
  function ringtonesAll() { return ringtones.slice(); }

  /* -- recap: your year / monthly listening story ------------- */
  function recap(nowMs) {
    const now = new Date(nowMs || Date.now());
    const year = now.getFullYear(), month = now.getMonth();
    const out = {
      year, month, minutes: 0, yearMinutes: 0, plays: 0, yearPlays: 0,
      monthLabel: now.toLocaleString('en-US', { month: 'long' }),
      artists: [], tracks: [], stations: [], months: new Array(12).fill(0),
      activeDays: 0, topMonth: '', topDay: '',
    };
    const aSec = {}, tSec = {}, rSec = {}, tMeta = {}, days = {};
    for (const e of history) {
      if (!e || !e.t || !e.at) continue;
      const d = new Date(e.at);
      const dur = Math.max(0, Number(e.played) || 0);
      if (d.getFullYear() === year) {
        out.yearMinutes += dur; out.yearPlays += 1;
        out.months[d.getMonth()] += dur;
        const dayKey = d.toISOString().slice(0, 10);
        days[dayKey] = (days[dayKey] || 0) + dur;
        if (e.region) rSec[e.region] = (rSec[e.region] || 0) + dur;
        if (d.getMonth() === month) {
          out.minutes += dur; out.plays += 1;
          const artist = String(e.t.artist || 'Unknown artist');
          aSec[artist] = (aSec[artist] || 0) + dur;
          const id = String(e.t.video_id);
          tSec[id] = (tSec[id] || 0) + dur;
          tMeta[id] = tMeta[id] || e.t;
        }
      }
    }
    const top = (obj, n) => Object.keys(obj).sort((a, b) => obj[b] - obj[a]).slice(0, n);
    out.minutes = Math.round(out.minutes / 60);
    out.yearMinutes = Math.round(out.yearMinutes / 60);
    out.artists = top(aSec, 6).map((name) => ({ name, minutes: Math.round(aSec[name] / 60) || 1 }));
    out.tracks = top(tSec, 5).map((id) => ({ track: tMeta[id], minutes: Math.round(tSec[id] / 60) || 1 }));
    out.stations = top(rSec, 3).map((name) => ({ name, minutes: Math.round(rSec[name] / 60) || 1 }));
    out.months = out.months.map((s) => Math.round(s / 60));
    out.activeDays = Object.keys(days).length;
    const tm = top(days, 1)[0];
    if (tm) out.topDay = new Date(tm + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const mi = out.months.indexOf(Math.max.apply(null, out.months));
    if (out.months[mi] > 0) out.topMonth = new Date(year, mi, 1).toLocaleString('en-US', { month: 'long' });
    return out;
  }

  /* -- export / import ----------------------------------------- */
  function exportData() {
    return JSON.stringify({ app: 'moetify', version: 2, exported: Date.now(), pref: P, favorites, playlists, history: history.slice(0, 400), searches: LS.get('searches', []), saved, stories, ringtones, libAdded, aiChats: LS.get('aiChats', []) }, null, 1);
  }
  function importData(text) {
    const data = JSON.parse(text);
    if (!data || data.app !== 'moetify') throw new Error('Not a MOETIFY backup');
    if (Array.isArray(data.favorites)) { favorites = data.favorites.filter((t) => t && t.video_id); LS.set('favs', favorites); }
    if (Array.isArray(data.playlists)) { playlists = data.playlists.filter((p) => p && p.id && Array.isArray(p.tracks)); LS.set('playlists', playlists); }
    if (Array.isArray(data.history)) { history = data.history.filter((e) => e && e.t && e.t.video_id); LS.set('history', history); }
    if (Array.isArray(data.searches)) { searches = data.searches.slice(0, 12); LS.set('searches', searches); }
    if (data.pref) { Object.assign(P, DEFAULTS, data.pref); P.ambient = Object.assign({ fire: 0, rain: 0 }, data.pref.ambient || {}); LS.set('pref', P); }
    if (data.saved && typeof data.saved === 'object') { saved = data.saved; LS.set('saved', saved); }
    if (data.stories && typeof data.stories === 'object') { stories = data.stories; LS.set('stories', stories); }
    if (Array.isArray(data.ringtones)) { ringtones = data.ringtones; LS.set('ringtones', ringtones); }
    if (data.libAdded && typeof data.libAdded === 'object') { libAdded = data.libAdded; LS.set('libAdded', libAdded); }
    emit('favs', {}); emit('playlists'); emit('history', {}); emit('saved', {}); emit('stories', {}); emit('pref', { key: '*' }); emit('import');
    return true;
  }
  function resetData() {
    favorites = []; playlists = []; history = []; searches = []; saved = {}; stories = {};
    LS.set('favs', []); LS.set('playlists', []); LS.set('history', []); LS.set('searches', []); LS.set('saved', {}); LS.set('stories', {});
    emit('favs', {}); emit('playlists'); emit('history', {}); emit('searches'); emit('saved', {}); emit('stories', {});
  }
  function resetHistory() {
    history = [];
    LS.set('history', []);
    emit('history', {});
  }
  function resetPrefs() {
    Object.keys(P).forEach((k) => { delete P[k]; });
    Object.assign(P, DEFAULTS);
    P.ambient = Object.assign({ fire: 0, rain: 0 }, DEFAULTS.ambient);
    LS.set('pref', P);
    emit('pref', { key: '*' });
  }

  window.L = {
    on, off, emit, pref, DEFAULTS,
    isFav, favs, favIds, toggleFav, removeFav,
    addHistory, updateHistory, hist, historyByDay, recentTracks, topTracks, topArtists, stats,
    addSearch, recentSearches, removeSearch, clearSearches,
    playlistsAll, getPlaylist, createPlaylist, updatePlaylist, setPlaylistCover, removePlaylistCover,
    deletePlaylist, renamePlaylist, movePlaylist, movePlaylistTrack,
    playlistPublic, setPlaylistVisibility, switchPlaylistsAccount, mergeCloudPlaylists, tombstonesFor,
    addToPlaylist, removeFromPlaylist, inPlaylist, playlistDuration, noteDuration,
    savedAll, isSaved, addSaved, removeSaved, toggleSaved,
    isDownloaded, downloaded, markDownloaded, unmarkDownloaded, downloadsAll,
    trackVol, setTrackVol, resetTrackVol,
    story, setStory, storiesAll, ringtoneSaved, ringtonesAll, recap, addedAt, markAdded,
    exportData, importData, resetData, resetHistory, resetPrefs,
    altVideo, setAltVideo, ratings, rate, importRatings,
  };
})();
