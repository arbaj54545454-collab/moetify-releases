/* ══════════════════════════════════════════════════════════════════════════
   MOETIFY · admin-cloud.js — data layer for the hidden Admin Panel
   ──────────────────────────────────────────────────────────────────────────
   Everything the admin panel reads and writes that has to be shared across
   devices goes through the same Firebase Realtime Database the app already
   uses (window.MOETIFY_FIREBASE.databaseURL), via the plain REST endpoints.
   No SDK needed, no extra config.

   Layout under /admin in the database:
     admin/settings      maintenance mode, feature flags, featured banner
     admin/users         per-user admin overrides (badges, custom follower
                         count, mute/ban state, profile edits)
     admin/popups        every popup/broadcast that was ever sent
     admin/inbox         responses collected from Rate / Bug Report / Poll
     admin/audit         append-only log of admin actions (latest 300 kept)
     admin/stats         play counters, signup ledger
     admin/listening     who is listening to what right now (heartbeat)
     admin/presence      lightweight heartbeat for "online now"

   Also reads the real app data that firebase-cloud.js keeps in the same DB:
     users, posts, follows, usernames, presence

   BEGINNER NOTE
   -------------
   The admin passcode ("coolright") is checked in admin.js in the browser.
   That is fine while you are testing solo. Before a public release, move
   that check to a real server (or Firebase Rules that only let a signed-in
   owner UID write to /admin) so nobody can read the code out of the bundle.
   Every remote call below already centralises the URL in one place, so
   switching to an authenticated backend later is a small change.
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const CFG = window.MOETIFY_FIREBASE || {};
  const BASE = String(CFG.databaseURL || '').replace(/\/+$/, '');
  const OFFLINE = !BASE;

  /* ── tiny helpers ──────────────────────────────────────────────────── */
  function low(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function seg(k) { return encodeURIComponent(String(k == null ? '' : k)); }
  /* RTDB keys for emails use encodeURIComponent + %2E for dots (matches firebase-cloud.js ekey). */
  function ekey(email) { return encodeURIComponent(low(email)).replace(/\./g, '%2E'); }
  function dkey(k) { try { return low(decodeURIComponent(String(k || ''))); } catch (e) { return low(k); } }
  function now() { return Date.now(); }
  function rand(n) { let s = ''; const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; for (let i = 0; i < (n || 6); i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
  function obj(v) { return (v && typeof v === 'object') ? v : {}; }
  function arr(v) { return Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.keys(v).map((k) => Object.assign({ _k: k }, v[k])) : []); }
  function url(path) { return BASE + '/' + String(path || '').replace(/^\/+/, '').replace(/\.json$/, '') + '.json'; }
  function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJSON(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function safeDecode(v) { try { return decodeURIComponent(v); } catch (e) { return v; } }

  /* ── v2.8.6: permanent delete tombstones ───────────────────────────────
     Every admin delete writes a tombstone here (and mirrors it to
     /admin/tombstones in RTDB). The sync engine and the admin snapshot both
     drop anything tombstoned, so a deleted user / post / comment / chat /
     playlist can never be re-uploaded by another device or re-seeded. */
  const K_TOMBS = 'moetify.admin.tombstones.v1';
  const TOMB_KINDS = ['users', 'posts', 'comments', 'threads', 'playlists', 'popups', 'inbox'];
  /* v2.8.9: tombstones are read on every feed/comment filter, so the parsed
     set is cached against the raw localStorage string. JSON.parse of the tomb
     blob used to run hundreds of times per paint (Home load lag). */
  let tombRaw = null, tombVal = null;
  function tombstones() {
    let raw = null;
    try { raw = localStorage.getItem(K_TOMBS); } catch (e) {}
    if (raw === tombRaw && tombVal) return tombVal;
    tombRaw = raw;
    let t = null;
    try { t = raw ? JSON.parse(raw) : null; } catch (e) { t = null; }
    const out = {};
    TOMB_KINDS.forEach((k) => { out[k] = obj(t && t[k]); });
    tombVal = out;
    return out;
  }
  function saveTombs(t) {
    writeJSON(K_TOMBS, t);
    tombRaw = null; tombVal = null;
  }
  function tombKey(kind, id) { return kind === 'comments' ? String(id || '') : low(id); }
  function isTombed(kind, id) {
    if (!kind || id == null) return false;
    const t = tombstones();
    return !!(t[kind] && t[kind][tombKey(kind, id)]);
  }
  function addTomb(kind, id) {
    if (TOMB_KINDS.indexOf(kind) < 0 || id == null || id === '') return 0;
    const t = tombstones();
    const k = tombKey(kind, id);
    const at = now();
    t[kind][k] = at;
    saveTombs(t);
    /* RTDB PATCH only accepts a JSON object (a bare number returns HTTP 400) */
    if (!OFFLINE) { patch('admin/tombstones/' + kind + '/' + seg(k), { at }).catch(() => {}); }
    return at;
  }
  function removeTomb(kind, id) {
    if (TOMB_KINDS.indexOf(kind) < 0 || id == null) return;
    const t = tombstones();
    const k = tombKey(kind, id);
    if (t[kind] && t[kind][k] != null) { delete t[kind][k]; saveTombs(t); }
    if (!OFFLINE) { del('admin/tombstones/' + kind + '/' + seg(k)).catch(() => {}); }
  }
  function mergeRemoteTombs(val) {
    if (!val || typeof val !== 'object') return;
    const t = tombstones();
    let dirty = false;
    TOMB_KINDS.forEach((kind) => {
      const row = obj(val[kind]);
      Object.keys(row).forEach((k) => {
        const v = row[k];
        const at = Number(v && typeof v === 'object' ? v.at : v) || 0;
        if (at && !(t[kind][k] >= at)) { t[kind][k] = at; dirty = true; }
      });
    });
    if (dirty) saveTombs(t);
  }
  function creatorEmail() { return low(window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com'); }

  async function req(method, path, body, timeout) {
    if (OFFLINE) throw new Error('No database URL configured');
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), timeout || 15000);
    try {
      const o = { method, signal: ctl.signal, headers: {} };
      if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
      const r = await fetch(url(path), o);
      const txt = await r.text();
      if (!r.ok) throw new Error(txt || ('HTTP ' + r.status));
      return txt ? JSON.parse(txt) : null;
    } finally { clearTimeout(tm); }
  }
  const get = (p, t) => req('GET', p, undefined, t);
  const put = (p, v) => req('PUT', p, v);
  const patch = (p, v) => req('PATCH', p, v);
  const del = (p) => req('DELETE', p);

  /* ── shared state ──────────────────────────────────────────────────── */
  const remote = { users: {}, posts: {}, follows: {}, usernames: {}, presence: {}, adminPresence: {}, playlists: {}, userPlaylists: {}, threads: {} };
  const admin = { settings: {}, users: {}, popups: {}, popupSeen: {}, inbox: {}, audit: {}, stats: {}, listening: {} };
  const subs = new Set();
  const state = { loaded: false, live: false, loading: false, lastLoad: 0, lastLive: 0, error: '', offline: OFFLINE };
  let timer = null;

  /* ── local audit fallback (when offline) ───────────────────────────── */
  const K_AUDIT_LOCAL = 'moetify.admin.audit.local';

  function emit() { subs.forEach((fn) => { try { fn(state); } catch (e) {} }); }
  function on(fn) { if (typeof fn === 'function') { subs.add(fn); return () => subs.delete(fn); } return () => {}; }

  /* ── admin tree (settings / popups / users overrides) — light poll ─── */
  async function refreshLive() {
    if (OFFLINE) { state.loaded = true; return; }
    try {
      const [settings, users, popups, popupSeen, presence, apres, listening, stats, inbox, playlists, userPlaylists, threads, tombs] = await Promise.all([
        get('admin/settings', 8000).catch(() => null),
        get('admin/users', 8000).catch(() => null),
        get('admin/popups', 8000).catch(() => null),
        get('admin/popupSeen', 8000).catch(() => null),
        get('presence', 8000).catch(() => null),
        get('admin/presence', 8000).catch(() => null),
        get('admin/listening', 8000).catch(() => null),
        get('admin/stats', 10000).catch(() => null),
        get('admin/inbox', 8000).catch(() => null),
        get('playlists', 10000).catch(() => null),
        get('userPlaylists', 12000).catch(() => null),
        get('threads', 10000).catch(() => null),
        get('admin/tombstones', 8000).catch(() => null),
      ]);
      admin.settings = obj(settings);
      admin.users = obj(users);
      admin.popups = obj(popups);
      admin.popupSeen = obj(popupSeen);
      admin.listening = obj(listening);
      admin.stats = obj(stats);
      /* keep the last known inbox/playlists when one request fails — a failed
         read must never blank what the panel is already showing */
      if (inbox && typeof inbox === 'object') admin.inbox = obj(inbox);
      if (playlists && typeof playlists === 'object') remote.playlists = obj(playlists);
      if (userPlaylists && typeof userPlaylists === 'object') remote.userPlaylists = obj(userPlaylists);
      if (threads && typeof threads === 'object') remote.threads = obj(threads);
      mergeRemoteTombs(tombs);
      remote.presence = obj(presence);
      remote.adminPresence = obj(apres);
      state.live = true; state.loaded = true; state.lastLive = now(); state.error = '';
    } catch (e) { state.error = String(e && e.message || e); }
    emit();
  }

  /* ── full admin snapshot — called when the Admin panel is open ─────── */
  async function refreshAll() {
    if (OFFLINE) { state.loaded = true; return; }
    state.loading = true; emit();
    try {
      const [users, posts, follows, usernames, presence, playlists, userPlaylists, settings, overrides, popups, popupSeen, inbox, audit, stats, listening, apres, threads, tombs] = await Promise.all([
        get('users', 15000).catch(() => null),
        get('posts', 15000).catch(() => null),
        get('follows', 15000).catch(() => null),
        get('usernames', 10000).catch(() => null),
        get('presence', 8000).catch(() => null),
        get('playlists', 15000).catch(() => null),
        get('userPlaylists', 15000).catch(() => null),
        get('admin/settings', 8000).catch(() => null),
        get('admin/users', 8000).catch(() => null),
        get('admin/popups', 10000).catch(() => null),
        get('admin/popupSeen', 8000).catch(() => null),
        get('admin/inbox', 12000).catch(() => null),
        get('admin/audit', 12000).catch(() => null),
        get('admin/stats', 10000).catch(() => null),
        get('admin/listening', 10000).catch(() => null),
        get('admin/presence', 8000).catch(() => null),
        get('threads', 15000).catch(() => null),
        get('admin/tombstones', 8000).catch(() => null),
      ]);
      remote.users = obj(users);
      sweepOtherOwners(remote.users);
      remote.posts = obj(posts); remote.follows = obj(follows);
      remote.usernames = obj(usernames); remote.presence = obj(presence); remote.adminPresence = obj(apres);
      if (playlists && typeof playlists === 'object') remote.playlists = obj(playlists);
      if (userPlaylists && typeof userPlaylists === 'object') remote.userPlaylists = obj(userPlaylists);
      if (threads && typeof threads === 'object') remote.threads = obj(threads);
      mergeRemoteTombs(tombs);
      admin.settings = obj(settings); admin.users = obj(overrides); admin.popups = obj(popups); admin.popupSeen = obj(popupSeen);
      admin.inbox = obj(inbox); admin.audit = obj(audit); admin.stats = obj(stats); admin.listening = obj(listening);
      state.loaded = true; state.live = true; state.lastLoad = now(); state.error = '';
    } catch (e) { state.error = String(e && e.message || e); }
    state.loading = false; emit();
  }

  function startPolling(ms) {
    stopPolling();
    const every = ms || 20000;
    refreshLive();
    timer = setInterval(() => { if (document.visibilityState !== 'hidden') refreshLive(); }, every);
    document.addEventListener('visibilitychange', onVis);
  }
  function onVis() { if (document.visibilityState === 'visible') refreshLive(); }
  function stopPolling() { if (timer) clearInterval(timer); timer = null; document.removeEventListener('visibilitychange', onVis); }

  /* ── settings (maintenance / flags / featured) ─────────────────────── */
  const DEFAULT_SETTINGS = {
    maintenanceOn: false,
    maintenanceMsg: 'Moetify is getting a tune-up. We will be back in a few minutes.',
    flags: { signups: true, comments: true, posting: true, ai: true, social: true, chat: true },
    featured: { type: 'none', title: '', sub: '', image: '', videoId: '', playlistId: '', link: '', updatedAt: 0 },
    pinned: {},
    postTags: {},
  };
  function settings() {
    const s = obj(admin.settings);
    return {
      maintenanceOn: !!s.maintenanceOn,
      maintenanceMsg: s.maintenanceMsg || DEFAULT_SETTINGS.maintenanceMsg,
      flags: Object.assign({}, DEFAULT_SETTINGS.flags, obj(s.flags)),
      featured: Object.assign({}, DEFAULT_SETTINGS.featured, obj(s.featured)),
      pinned: obj(s.pinned),
      postTags: obj(s.postTags),
      updatedAt: s.updatedAt || 0,
    };
  }
  async function saveSettings(patchObj) {
    const cur = settings();
    const next = Object.assign({}, cur, patchObj || {}, { updatedAt: now() });
    next.flags = Object.assign({}, cur.flags, obj(patchObj && patchObj.flags));
    next.featured = Object.assign({}, cur.featured, obj(patchObj && patchObj.featured));
    next.pinned = Object.assign({}, cur.pinned, obj(patchObj && patchObj.pinned));
    if (patchObj && patchObj.pinned && Object.keys(patchObj.pinned).length) {
      /* a pinned value of 0 removes the pin locally; dropping happens inside RTDB via null */
    }
    admin.settings = next;
    if (!OFFLINE) await patch('admin/settings', {
      maintenanceOn: next.maintenanceOn, maintenanceMsg: next.maintenanceMsg,
      flags: next.flags, featured: next.featured, pinned: next.pinned, updatedAt: next.updatedAt,
    });
    emit();
    return next;
  }
  /* "edited" tag flag for a post (kept in admin/settings.postTags so the
     normal post sync never overwrites it) */
  async function setPostTag(postId, info) {
    const cur = settings().postTags || {};
    const next = Object.assign({}, cur);
    if (info) next[postId] = info; else delete next[postId];
    admin.settings = Object.assign({}, obj(admin.settings), { postTags: next, updatedAt: now() });
    if (!OFFLINE) {
      await patch('admin/settings/postTags/' + seg(postId), info || null);
      await patch('admin/settings', { updatedAt: now() });
    }
    emit();
    return next;
  }
  function overrideKey(email) { return ekey(email); }
  function userOverride(email) {
    const k = overrideKey(email);
    /* admin.users keys are stored encoded (same as ekey) — be forgiving for raw keys too */
    return obj(admin.users[k] || admin.users[low(email)] || admin.users[safeDecode(k)]);
  }
  /* v2.8.6: single-owner rule. Owner is locked to the creator account; any
     stale owner flag on another account is revoked in both /admin/users and
     /users so exactly one Owner can ever exist. */
  async function revokeOtherOwners(keepEmail) {
    const keep = low(keepEmail);
    const keepK = ekey(keep);
    const rows = Object.keys(admin.users || {});
    for (const ok of rows) {
      if (ok === keepK || dkey(ok) === keep) continue;
      const row = obj(admin.users[ok]);
      if (row.badges && row.badges.owner) {
        const nb = Object.assign({}, row.badges, { owner: false });
        const at = now();
        admin.users[ok] = Object.assign({}, row, { badges: nb, updatedAt: at });
        if (!OFFLINE) { try { await patch('admin/users/' + seg(ok), { badges: nb, updatedAt: at }); } catch (e) {} }
      }
    }
    const users = obj(remote.users);
    for (const uk of Object.keys(users)) {
      const u = users[uk];
      if (!u || typeof u !== 'object') continue;
      const em = low(u.email || dkey(uk));
      if (!em || em === keep) continue;
      if (u.owner) {
        users[uk] = Object.assign({}, u, { owner: false });
        if (!OFFLINE) { try { await patch('users/' + seg(uk), { owner: false }); } catch (e) {} }
      }
    }
    remote.users = users;
  }
  /* v2.8.6 self-heal: an older app build can still echo a stale owner flag back
     into /users; every admin refresh quietly clears any non-creator owner row. */
  async function sweepOtherOwners(raw) {
    const keep = creatorEmail();
    const users = obj(raw);
    for (const uk of Object.keys(users)) {
      const u = users[uk];
      if (!u || typeof u !== 'object') continue;
      const em = low(u.email || dkey(uk));
      if (!em || em === keep || !u.owner) continue;
      u.owner = false;
      if (!OFFLINE) { try { await patch('users/' + seg(uk), { owner: false }); } catch (e) {} }
    }
    return users;
  }

  async function saveUserOverride(email, patchObj) {
    const k = overrideKey(email);
    const prev = overrideKey ? obj(admin.users[k]) : {};
    const clean = {};
    Object.keys(patchObj || {}).forEach((f) => { clean[f] = patchObj[f] === undefined ? null : patchObj[f]; });
    const em = low(email);
    const isCreator = em === creatorEmail();
    if (clean.badges && typeof clean.badges === 'object') {
      const b = Object.assign({}, clean.badges);
      if (b.owner && !isCreator) b.owner = false;
      clean.badges = b;
    }
    if (clean.owner === true && !isCreator) clean.owner = false;
    const next = Object.assign({}, prev, clean);
    const merged = {};
    Object.keys(next).forEach((f) => { if (next[f] !== null && next[f] !== undefined) merged[f] = next[f]; });
    merged.updatedAt = now();
    admin.users[k] = merged;
    if (!OFFLINE) await patch('admin/users/' + seg(k), clean);
    if (isCreator && clean.badges && clean.badges.owner) await revokeOtherOwners(em);
    emit();
    return merged;
  }
  async function clearUserOverride(email) {
    const k = overrideKey(email);
    delete admin.users[k];
    if (!OFFLINE) await del('admin/users/' + seg(k));
    emit();
  }

  /* ── popups & broadcasts ───────────────────────────────────────────── */
  async function sendPopup(popup) {
    const id = 'pop_' + now().toString(36) + rand(5);
    const rec = Object.assign({ id, createdAt: now() }, popup || {});
    admin.popups[id] = rec;
    if (!OFFLINE) await put('admin/popups/' + seg(id), rec);
    emit();
    return rec;
  }
  async function deletePopup(id) {
    delete admin.popups[id];
    addTomb('popups', id);
    if (!OFFLINE) await del('admin/popups/' + seg(id));
    emit();
  }
  function popupList() {
    return Object.keys(admin.popups || {}).map((k) => Object.assign({ id: k }, admin.popups[k]))
      .filter((p) => !isTombed('popups', p.id))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  /* ── feedback inbox ────────────────────────────────────────────────── */
  async function submitInbox(entry) {
    const id = 'fb_' + now().toString(36) + rand(5);
    const rec = Object.assign({ id, at: now(), status: 'new' }, entry || {});
    admin.inbox[id] = rec;
    if (!OFFLINE) await put('admin/inbox/' + seg(id), rec);
    emit();
    return rec;
  }
  async function updateInbox(id, p) {
    const cur = obj(admin.inbox[id]);
    const next = Object.assign({}, cur, p || {});
    admin.inbox[id] = next;
    if (!OFFLINE) await patch('admin/inbox/' + seg(id), p || {});
    emit();
    return next;
  }
  async function deleteInbox(id) {
    delete admin.inbox[id];
    addTomb('inbox', id);
    if (!OFFLINE) await del('admin/inbox/' + seg(id));
    emit();
  }
  function inboxList() {
    return Object.keys(admin.inbox || {}).map((k) => Object.assign({ id: k }, admin.inbox[k]))
      .filter((x) => !isTombed('inbox', x.id))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
  }

  /* ── audit log ─────────────────────────────────────────────────────── */
  function localAudit() { return readJSON(K_AUDIT_LOCAL, []); }
  async function addAudit(action, detail) {
    const me = (window.Admin && Admin.myLabel && Admin.myLabel()) || 'admin';
    const rec = { at: now(), actor: me, action: String(action || 'action'), detail: String(detail || '') };
    const id = 'a_' + now().toString(36) + rand(4);
    admin.audit[id] = rec;
    if (!OFFLINE) {
      try { await put('admin/audit/' + seg(id), rec); } catch (e) { /* keep local copy below */ }
    }
    const loc = localAudit(); loc.unshift(rec); writeJSON(K_AUDIT_LOCAL, loc.slice(0, 300));
    emit();
    return rec;
  }
  function auditList() {
    const seen = {}; const out = [];
    Object.keys(admin.audit || {}).forEach((k) => {
      const r = admin.audit[k]; if (!r || !r.at) return;
      seen[(r.actor || '') + '|' + r.at + '|' + (r.action || '')] = 1;
      out.push(Object.assign({ id: k }, r));
    });
    localAudit().forEach((r) => {
      const sig = (r.actor || '') + '|' + r.at + '|' + (r.action || '');
      if (!seen[sig]) { seen[sig] = 1; out.push(Object.assign({ id: 'local_' + r.at }, r)); }
    });
    return out.sort((a, b) => (b.at || 0) - (a.at || 0));
  }
  async function clearAudit() {
    admin.audit = {};
    writeJSON(K_AUDIT_LOCAL, []);
    if (!OFFLINE) { try { await del('admin/audit'); } catch (e) {} }
    emit();
  }

  /* ── stats & live listening heartbeats ─────────────────────────────── */
  function dayKey(ts) {
    const d = new Date(ts || now());
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  let lastPlayStamp = 0;
  async function bumpPlay(track) {
    const t = now();
    if (t - lastPlayStamp < 4000) return;           // debounce track skips
    lastPlayStamp = t;
    const day = dayKey(t);
    const vid = String((track && (track.video_id || track.videoId || track.id)) || '');
    const safeVid = vid ? vid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) : 'unknown';
    try {
      const cur = obj(await get('admin/stats/plays', 6000));
      const d = obj(cur.byDay && cur.byDay[day]);
      const nextDay = now();
      /* per-song leaderboard: songs/<key> = { title, artist, count, at } */
      const songs = obj(cur.songs);
      const title = String((track && track.title) || '').slice(0, 120);
      const artist = String((track && track.artist) || '').slice(0, 120);
      if (title) {
        const sk = (safeVid && safeVid !== 'unknown') ? safeVid : ('t_' + title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40));
        const prev = obj(songs[sk]);
        songs[sk] = { title, artist, count: Number(prev.count || 0) + 1, at: nextDay };
        const keys = Object.keys(songs);
        if (keys.length > 80) {
          keys.sort((a, b) => Number(songs[a].at || 0) - Number(songs[b].at || 0));
          for (const k of keys.slice(0, keys.length - 80)) delete songs[k];
        }
      }
      await patch('admin/stats/plays', {
        total: Number(cur.total) + 1,
        byDay: Object.assign({}, obj(cur.byDay), { [day]: Object.assign({}, d, { count: Number(d.count) + 1, updatedAt: nextDay }) }),
        songs,
        updatedAt: nextDay,
      });
      /* last 40 songs played (for the dashboard ticker) */
      await put('admin/stats/recent/' + String(Math.round(t / 1000)) + '_' + rand(3), {
        at: t, title: String((track && track.title) || '').slice(0, 120),
        artist: String((track && track.artist) || '').slice(0, 120), vid: safeVid,
      });
    } catch (e) {}
  }

  async function heartbeat(track, playing) {
    const email = (window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session() || {}).email || '';
    const u = (window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user()) || {};
    const id = email ? ekey(email) : 'guest_' + deviceId();
    let appVersion = '';
    try { appVersion = String((window.Features && Features.currentVersion && Features.currentVersion()) || '').slice(0, 24); } catch (e) {}
    const body = {
      at: now(), online: true,
      appVersion: appVersion || '3.0.0', appVersionAt: now(),
      platform: (navigator.userAgent || '').indexOf('Android') >= 0 ? 'Android' : 'Web',
      email: low(email), name: String(u.name || u.username || (email ? email.split('@')[0] : 'Guest')).slice(0, 80),
      username: String(u.username || '').slice(0, 40),
      /* only compact remote URLs go in the heartbeat — base64 data-URI avatars are hundreds of KB each */
      avatar: /^https?:\/\//i.test(String(u.avatar || '')) ? String(u.avatar).slice(0, 400) : '',
      avatarPreset: Number.isInteger(u.avatarPreset) ? u.avatarPreset : -1,
      playing: !!playing,
      song: track ? String(track.title || '').slice(0, 120) : '',
      artist: track ? String(track.artist || '').slice(0, 120) : '',
      thumb: track ? String(track.thumbnail || track.artworkUrl || '').slice(0, 400) : '',
      dur: track ? Number(track.duration_sec || 0) : 0,
      pos: (window.Player && window.Player.S && Number(window.Player.S.pos)) || 0,
      recent: recentTracks(6),
    };
    try { await Promise.all([put('admin/presence/' + seg(id), body), put('admin/listening/' + seg(id), body)]); } catch (e) {}
    if (email) markActive(email).catch(() => {});
  }
  /* records that this account opened the app today (feeds the DAU chart) */
  async function markActive(email) {
    if (OFFLINE || !email) return;
    const day = dayKey();
    const key = encodeURIComponent(low(email)).replace(/\./g, '%2E');
    await put('admin/stats/active/' + seg(day) + '/' + seg(key), now());
  }
  /* pin / unpin a post: pinned map lives inside admin/settings */
  async function setPinned(postId, on) {
    const cur = settings().pinned || {};
    const next = Object.assign({}, cur);
    if (on) next[postId] = now(); else delete next[postId];
    admin.settings = Object.assign({}, obj(admin.settings), { pinned: next, updatedAt: now() });
    if (!OFFLINE) {
      await patch('admin/settings/pinned', { [postId]: on ? now() : null });
      await patch('admin/settings', { updatedAt: now() });
    }
    emit();
    return next;
  }
  function recentTracks(n) {
    try {
      const h = (window.L && L.hist && L.hist()) || [];
      return (Array.isArray(h) ? h : []).slice(0, n || 6).map((e) => {
        const t = (e && (e.track || e.t)) || e || {};
        return { title: String(t.title || t.name || '').slice(0, 120), artist: String(t.artist || '').slice(0, 120), at: Number(e.at || e.playedAt || 0), video_id: String(t.video_id || t.videoId || '') };
      }).filter((r) => r.title);
    } catch (e) { return []; }
  }
  function deviceId() {
    let d = localStorage.getItem('moetify.deviceId');
    if (!d) { d = 'd' + now().toString(36) + rand(6); try { localStorage.setItem('moetify.deviceId', d); } catch (e) {} }
    return d;
  }
  async function clearPresence() {
    const email = (window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session() || {}).email || '';
    const id = email ? ekey(email) : 'guest_' + deviceId();
    const body = { at: now(), online: false, playing: false, punchingOut: true };
    try { await Promise.all([patch('admin/presence/' + seg(id), body), patch('admin/listening/' + seg(id), body)]); } catch (e) {}
  }

  /* ── remote record mutations (moderation / users) ──────────────────── */
  async function remoteUpdateUser(email, patchObj) {
    if (OFFLINE) return;
    const em = low(email);
    const body = Object.assign({}, patchObj || {});
    const isCreator = em === creatorEmail();
    if (body.owner === true && !isCreator) body.owner = false;
    if (body.owner === true && isCreator) await revokeOtherOwners(em);
    await patch('users/' + seg(ekey(em)), body);
  }
  async function remoteDeleteUser(email) {
    const em = low(email);
    /* v3.0.0: tombstone first - even offline - so the local snapshot, sync
       merge and admin list drop the account immediately. */
    addTomb('users', em);
    if (OFFLINE) return;
    try { await del('users/' + seg(ekey(em))); } catch (e) {}
    /* permanent: wipe every trace of this account across the database */
    try {
      const names = obj(remote.usernames);
      for (const un of Object.keys(names)) if (low(names[un]) === em) await del('usernames/' + seg(un));
    } catch (e) {}
    try { await del('admin/users/' + seg(ekey(em))); } catch (e) {}
    try { await del('presence/' + seg(ekey(em))); } catch (e) {}
    try { await del('admin/presence/' + seg(ekey(em))); } catch (e) {}
    try { await del('admin/listening/' + seg(ekey(em))); } catch (e) {}
    try { await del('playlists/' + seg(ekey(em))); } catch (e) {}
    try { await del('userPlaylists/' + seg(ekey(em))); } catch (e) {}
    try { await del('notifications/' + seg(ekey(em))); } catch (e) {}
    try { await del('status/' + seg(ekey(em))); } catch (e) {}
    try {
      const posts = obj(remote.posts);
      for (const pid of Object.keys(posts)) {
        const p = posts[pid];
        if (p && low(p.author) === em) { addTomb('posts', pid); await del('posts/' + seg(pid)); }
      }
    } catch (e) {}
    try {
      const threads = obj(remote.threads);
      for (const tid of Object.keys(threads)) {
        const t = threads[tid];
        if (t && (low(t.a) === em || low(t.b) === em)) { addTomb('threads', tid); await del('threads/' + seg(tid)); }
      }
    } catch (e) {}
    try {
      const fm = obj(remote.follows);
      for (const ak of Object.keys(fm)) {
        const row = obj(fm[ak]);
        if (dkey(ak) === em) { await del('follows/' + seg(ak)); continue; }
        for (const tk of Object.keys(row)) if (dkey(tk) === em) await del('follows/' + seg(ak) + '/' + seg(tk));
      }
    } catch (e) {}
    try {
      const pls = obj(remote.playlists);
      for (const uk of Object.keys(pls)) {
        const row = obj(pls[uk]);
        for (const pk of Object.keys(row)) {
          const pl = row[pk];
          if (pl && low(pl.owner || pl.ownerEmail || dkey(uk)) === em) { addTomb('playlists', em + '::' + (pl.id || pk)); await del('playlists/' + seg(uk) + '/' + seg(pk)); }
        }
      }
    } catch (e) {}
  }
  async function remoteUpdatePost(id, patchObj) {
    if (OFFLINE) return;
    await patch('posts/' + seg(id), patchObj);
  }
  async function remoteDeletePost(id) {
    if (OFFLINE) return;
    addTomb('posts', id);
    await del('posts/' + seg(id));
  }
  async function remoteUpdateComment(postId, commentId, patchObj) {
    if (OFFLINE) return;
    await patch('posts/' + seg(postId) + '/comments/' + seg(commentId), patchObj);
  }
  async function remoteDeleteComment(postId, commentId) {
    if (OFFLINE) return;
    addTomb('comments', String(postId) + '/' + String(commentId));
    await del('posts/' + seg(postId) + '/comments/' + seg(commentId));
  }
  async function remoteDeleteThread(threadId) {
    if (OFFLINE) return;
    addTomb('threads', threadId);
    await del('threads/' + seg(threadId));
  }
  async function remoteSetFollow(actorEmail, targetEmail, on) {
    if (OFFLINE) return;
    const p = 'follows/' + seg(ekey(actorEmail)) + '/' + seg(ekey(targetEmail));
    if (on) await put(p, now()); else await del(p);
  }
  async function remoteClaimUsername(un, email) {
    if (OFFLINE) return;
    const k = String(un || '').toLowerCase().replace(/[^a-z0-9._]/g, '');
    if (!k) return;
    await put('usernames/' + seg(k), low(email));
    remote.usernames[k] = low(email);
  }
  /* cloud playlists live at /playlists/<ekey(owner)>/<sanitized id> */
  function plPath(owner, id) {
    return 'playlists/' + ekey(owner) + '/' + String(id).replace(/[.$#[\]/]/g, '_');
  }
  function plBackupPath(owner, id) {
    return 'userPlaylists/' + ekey(owner) + '/' + String(id).replace(/[.$#[\]/]/g, '_').slice(0, 80);
  }
  async function remoteDeletePlaylist(owner, id) {
    if (!owner || !id) throw new Error('owner and id required');
    addTomb('playlists', low(owner) + '::' + String(id));
    await del(plPath(owner, id));
    /* v2.8.6: write a delete tombstone into the owner's backup too, so the
       owner's device drops its local copy instead of re-uploading it */
    try { await patch(plBackupPath(owner, id), { id: String(id), deleted: true, updated: now() }); } catch (e) {}
    try {
      const uk = ekey(owner), row = remote.playlists && remote.playlists[uk];
      if (row && typeof row === 'object') {
        for (const k of Object.keys(row)) if (String((row[k] && row[k].id) || k) === String(id) || k === String(id).replace(/[.$#[\]/]/g, '_')) delete row[k];
      }
    } catch (e) {}
  }
  async function remoteRemovePlaylistTrack(owner, id, videoId) {
    if (!owner || !id) throw new Error('owner and id required');
    const p = plPath(owner, id);
    const cur = await get(p, 8000).catch(() => null);
    if (!cur || typeof cur !== 'object') throw new Error('Playlist not found in cloud');
    const tracks = (Array.isArray(cur.tracks) ? cur.tracks : []).filter((t) => String((t && (t.video_id || t.videoId)) || '') !== String(videoId));
    const at = now();
    await patch(p, { tracks, updatedAt: at });
    /* mirror the edit into the owner's backup so their device merges it */
    try { await patch(plBackupPath(owner, id), { tracks, updated: at }); } catch (e) {}
    cur.tracks = tracks;
  }

  async function remoteReleaseUsername(un) {
    if (OFFLINE) return;
    await del('usernames/' + seg(un));
    delete remote.usernames[un];
  }

  /* ── read-side convenience ─────────────────────────────────────────── */
  function remoteUsers() { return Object.keys(remote.users || {}).map((k) => Object.assign({ _key: k }, remote.users[k])); }
  function remotePostsRaw() { return remote.posts || {}; }
  function remotePlaylistsRaw() { return remote.playlists || {}; }
  function remoteUserPlaylistsRaw() { return remote.userPlaylists || {}; }
  function remoteThreadsRaw() { return remote.threads || {}; }
  /* v2.8.6: one-time popups — per-account delivery ledger at /admin/popupSeen */
  function popupSeenFor(id, email) {
    const row = (admin.popupSeen || {})[id];
    if (!row || typeof row !== 'object') return false;
    const v = row[ekey(email)] || row[low(email)];
    if (!v) return false;
    return Number(v && typeof v === 'object' ? v.at : v) > 0;
  }
  async function markPopupSeen(id, email) {
    if (!id || !email) return;
    const em = low(email), k = ekey(em);
    const at = now();
    admin.popupSeen[id] = Object.assign({}, admin.popupSeen[id], { [k]: { at } });
    if (!OFFLINE) { try { await patch('admin/popupSeen/' + seg(id) + '/' + seg(k), { at }); } catch (e) {} }
  }
  function followsMap() { return remote.follows || {}; }
  function presenceMap() { return remote.presence || {}; }
  function listeningMap() { return admin.listening || {}; }
  function adminPresenceMap() { return remote.adminPresence || {}; }

  /* lastSeen helper: RTDB presence updated by firebase-cloud only while connected */
  function lastSeenOf(email, remoteKey) {
    const key = remoteKey || ekey(email);
    const p = (remote.presence && remote.presence[key])
      || (remote.adminPresence && remote.adminPresence[key])
      || (admin.listening && admin.listening[key]);
    return p ? Number(p.at || 0) : 0;
  }

  window.AdminCloud = {
    online: !OFFLINE, base: BASE,
    state, remote, admin, DEFAULT_SETTINGS,
    on, refreshLive, refreshAll, startPolling, stopPolling,
    settings, saveSettings,
    userOverride, saveUserOverride, clearUserOverride, overrideKey,
    sendPopup, deletePopup, popupList,
    submitInbox, updateInbox, deleteInbox, inboxList,
    addAudit, auditList, clearAudit,
    bumpPlay, heartbeat, markActive, clearPresence, dayKey, setPinned, setPostTag,
    remoteUpdateUser, remoteDeleteUser, remoteUpdatePost, remoteDeletePost,
    remoteUpdateComment, remoteDeleteComment, remoteDeleteThread, remoteSetFollow, remoteClaimUsername, remoteReleaseUsername,
    remoteDeletePlaylist, remoteRemovePlaylistTrack,
    remoteUsers, remotePostsRaw, remotePlaylistsRaw, remoteUserPlaylistsRaw, remoteThreadsRaw, followsMap, presenceMap, listeningMap, adminPresenceMap, lastSeenOf,
    popupSeenFor, markPopupSeen,
    tombstones, addTomb, removeTomb, isTombed, mergeRemoteTombs, creatorEmail, revokeOtherOwners,
    _helpers: { low, ekey, dkey, seg, obj, now, readJSON, writeJSON },
  };
})();
