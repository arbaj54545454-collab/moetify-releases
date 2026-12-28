/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY v2.1 · social-auth.js — whole-app Google login gate
   No server URL, project id, or client id is ever shown or asked for.
   · Android APK: window.MoetifyNative.googleSignIn(id) lists the device's
     Google accounts via the system account picker (system "add account"
     chooser if none). Works fully offline, no OAuth client id needed.
   · Browser preview: Google Identity Services one-tap when a public client
     id is baked into window.MOETIFY_GOOGLE_CLIENT_ID, else a local preview
     sign-in (stored on this device only).
   · Session, users and posts live on this device (localStorage) — the app
     is usable signed-in without any server.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const K_SESSION = 'moetify.auth.session.v1';
  const K_USERS = 'moetify.auth.users.v1';
  const K_PROFILE = 'moetify.auth.profile.';
  const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const AVATAR_BG = ['ffd5dc', 'b6e3f4', 'ffdfbf', 'c0aede', 'd1d4f9', 'b5ead7', 'ffd5dc', 'b6e3f4'];
  const AVATAR_NAMES = [
    'Milo', 'Nova', 'Kai', 'Rae', 'Theo', 'Juno', 'Ezra', 'Ivy',
    'Leo', 'Mika', 'Noel', 'Sage', 'Remy', 'Lux', 'Ari', 'Bex',
  ];
  const listeners = new Set();
  let busy = false;
  let error = '';
  let root = null;
  let mounted = false;
  let gateReady = false;            // stays under the boot splash until it clears
  let gateHold = false;             // held while the first-run film screens
  let permStep = false;             // first-run permissions screen before Google
  let permBusy = false;
  const K_PERM = 'moetify.auth.perms.v1';
  const K_GUEST = 'moetify.guest.v1'; // v2.7: skip-login listeners — name only, no account
  let scope = null;                 // pending sign-in scope: 'app' | 'social'
  let guestStep = '';               // '' | 'name' — the "what's your name?" screen
  let guestVal = '';
  let guestErr = '';
  let gateForced = false;           // v2.7: chat gate for guests (sign in to use Chat)
  let gateReturn = null;            // { scope, cb } resumed after sign-in
  let gateDismiss = null;           // optional callback when guest cancels the forced gate
  let pendingResolve = null;
  let seq = 0;
  let emailMode = 'signin';         // 'signin' | 'signup'
  let emailBusy = false;
  let emailErr = '';
  let emailNote = '';
  let emailVal = '';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* v2.8.2: parsed-JSON cache. session() / user() / users() are called hundreds
     of times per Social repaint — re-parsing localStorage on every call was the
     hidden cost behind slow opens and tab switches. Cache is validated against
     the raw string, so any external write still refreshes it. */
  const _jsonCache = new Map();
  /* v2.8.9: users() is hit thousands of times per Social paint (userOf ->
     hiddenAuthor -> postsBy). Even a cached JSON.parse still paid a
     localStorage.getItem + compare of the whole ~40KB blob on every call.
     Keep the live object in memory and update it on every write. */
  let _usersMem = null;
  /* v2.9.2: size of the serialized users store; lets saveUsers() defer its
     localStorage commit when the store holds real profile photos. */
  let _usersRawLen = -1, _usersFlushT = 0;
  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) { _jsonCache.delete(key); if (key === K_USERS) _usersRawLen = 0; return fallback; }
      if (key === K_USERS) _usersRawLen = raw.length;
      const hit = _jsonCache.get(key);
      if (hit && hit.raw === raw) return hit.val;
      const v = JSON.parse(raw);
      if (v == null) { _jsonCache.delete(key); return fallback; }
      _jsonCache.set(key, { raw, val: v });
      return v;
    } catch (e) { return fallback; }
  }
  /* v2.9.4: IndexedDB-backed profile media vault. Large inline data-URL
     avatars / covers used to live inside K_USERS, backups and cloud pushes -
     every real photo pushed the store toward the 5 MB localStorage quota and
     the old quota-strip wiped peers' photos (then your own). Bytes now live
     in IndexedDB; the user record only keeps "moetify-media:<email>:<field>". */
  const MEDIA_PREFIX = 'moetify-media:';
  const MEDIA_RX = /^moetify-media:([^:]+):(avatar|coverImg|coverVideo)$/;
  const _mediaUrls = new Map();
  const _mediaPending = new Map();
  let _mediaDbP = null;
  function mediaId(email, field) { return normalizeEmailKey(email).replace(/[^a-z0-9]/g, '_') + '_' + field; }
  function mediaRef(email, field) { return MEDIA_PREFIX + normalizeEmailKey(email) + ':' + field; }
  function isMediaRef(v) { return typeof v === 'string' && v.indexOf(MEDIA_PREFIX) === 0; }
  function mediaParseRef(ref) { const m = MEDIA_RX.exec(String(ref || '')); return m ? { email: m[1], field: m[2] } : null; }
  function mediaOpen() {
    if (_mediaDbP) return _mediaDbP;
    const pr = new Promise((resolve, reject) => {
      try {
        const idb = window.indexedDB; if (!idb) { reject(new Error('no indexedDB')); return; }
        const rq = idb.open('moetify_media', 1);
        rq.onupgradeneeded = () => { const db = rq.result; if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' }); };
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => reject(rq.error || new Error('idb open failed'));
      } catch (e) { reject(e); }
    });
    _mediaDbP = pr;
    pr.catch(() => { if (_mediaDbP === pr) _mediaDbP = null; });
    return pr;
  }
  function mediaPut(id, val) {
    return mediaOpen().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('media', 'readwrite');
      tx.objectStore('media').put({ id, val, at: Date.now() });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    }));
  }
  function mediaRemove(id) {
    return mediaOpen().then((db) => new Promise((resolve) => {
      try {
        const tx = db.transaction('media', 'readwrite');
        tx.objectStore('media').delete(id);
        tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); tx.onabort = () => resolve();
      } catch (e) { resolve(); }
    })).catch(() => {});
  }
  function mediaGetEntry(id) {
    return mediaOpen().then((db) => new Promise((resolve) => {
      try {
        const tx = db.transaction('media', 'readonly');
        const rq = tx.objectStore('media').get(id);
        rq.onsuccess = () => resolve(rq.result || null);
        rq.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    })).catch(() => null);
  }
  /* Resolve a stored value (data URL, https URL or media ref) to something an
     <img> can use right now. For a ref whose bytes are still loading from
     IndexedDB it returns '' and kicks the async load; 'moetify:media' fires
     when the bytes arrive so open views can repaint. */
  function mediaResolve(v) {
    const s = String(v == null ? '' : v);
    if (!isMediaRef(s)) return s;
    const p = mediaParseRef(s); if (!p) return '';
    const id = mediaId(p.email, p.field);
    const have = _mediaUrls.get(id);
    if (have) return have;
    if (!_mediaPending.has(id)) {
      const pr = mediaGetEntry(id).then((e) => {
        _mediaPending.delete(id);
        const val = e && e.val ? String(e.val) : '';
        if (val) {
          _mediaUrls.set(id, val);
          try { window.dispatchEvent(new CustomEvent('moetify:media', { detail: { id } })); } catch (er) {}
        }
        return val;
      });
      _mediaPending.set(id, pr);
    }
    return '';
  }
  /* v3.1.4: social media vault — chat/post photos + videos. The social DB
     keeps only a compact 'moetify-soc:<id>' ref; bytes live in IndexedDB so
     localStorage (5 MB) never fills up with base64 media again. */
  const SOC_PREFIX = 'moetify-soc:';
  const _socData = new Map();
  const _socPending = new Map();
  let _socLoading = 0;
  function isSocRef(v) { return typeof v === 'string' && v.indexOf(SOC_PREFIX) === 0; }
  function socIdOf(ref) { return String(ref || '').slice(SOC_PREFIX.length).replace(/[^a-z0-9_]/gi, ''); }
  function socRef(v) {
    const s = String(v == null ? '' : v);
    if (!/^data:/i.test(s) || s.length <= 2048 || !window.indexedDB) return s;
    const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    _socData.set(id, s);
    mediaPut('soc_' + id, s).catch(() => {});
    return SOC_PREFIX + id;
  }
  function socResolve(v) {
    const s = String(v == null ? '' : v);
    if (!isSocRef(s)) return s;
    const id = socIdOf(s);
    if (!id) return '';
    const have = _socData.get(id);
    if (have) return have;
    if (!_socPending.has(id) && window.indexedDB) {
      _socLoading++;
      const pr = mediaGetEntry('soc_' + id).then((e) => {
        _socPending.delete(id);
        _socLoading = Math.max(0, _socLoading - 1);
        const val = e && e.val ? String(e.val) : '';
        if (val) {
          _socData.set(id, val);
          try { window.dispatchEvent(new CustomEvent('moetify:media', { detail: { soc: s } })); } catch (er) {}
        }
        return val;
      }).catch(() => { _socPending.delete(id); _socLoading = Math.max(0, _socLoading - 1); return ''; });
      _socPending.set(id, pr);
    }
    return '';
  }
  function socLoading() { return _socLoading; }
  /* Called when a profile field changes: stores new data-URL bytes into the
     vault and swaps them for a compact ref; drops bytes for a removed photo. */
  function mediaClaim(email, field, prev, next) {
    const em = normalizeEmailKey(email), id = mediaId(em, field), ref = mediaRef(em, field);
    const nxt = String(next == null ? '' : next);
    const prv = String(prev == null ? '' : prev);
    if (/^data:/i.test(nxt)) {
      /* v3.0.0: every account - signed-in one included - keeps photo bytes in
         the IndexedDB vault and only a tiny ref in localStorage. Inline data
         URLs in K_USERS hit the 5 MB quota and got stripped (the missing
         profile picture bug). No IndexedDB -> keep the inline value. */
      if (nxt.length <= 1024 || !window.indexedDB) return nxt;
      if (prv === nxt && _mediaUrls.get(id) === nxt) return ref;
      _mediaUrls.set(id, nxt);
      mediaPut(id, nxt).catch(() => {});
      return ref;
    }
    if (nxt === ref) return ref;
    if (!nxt) {
      if (prv === ref || /^data:/i.test(prv)) { _mediaUrls.delete(id); mediaRemove(id); }
      return '';
    }
    if (prv === ref || (/^data:/i.test(prv) && prv !== nxt)) { _mediaUrls.delete(id); mediaRemove(id); }
    return nxt;
  }
  function mediaMigrateUsers() {
    try {
      const db = _usersMem || readJSON(K_USERS, {}) || {};
      let dirty = false;
      for (const k of Object.keys(db)) {
        const u = db[k]; if (!u || typeof u !== 'object') continue;
        const em = normalizeEmailKey(u.email || k);
        for (const f of ['avatar', 'coverImg', 'coverVideo']) {
          const v = String(u[f] || '');
          if (/^data:/i.test(v) && v.length > 1024) { u[f] = mediaClaim(em, f, v, v); dirty = true; }
          else if (isMediaRef(v)) mediaResolve(v);
        }
      }
      if (dirty) saveUsers(db);
    } catch (e) {}
  }
  function writeJSON(key, value) {
    try {
      if (key === K_USERS) _usersMem = value && typeof value === 'object' ? value : null;
      if (value == null) { _jsonCache.delete(key); try { localStorage.removeItem(key); } catch (e) {} if (key === K_USERS) _usersRawLen = 0; return; }
      let raw;
      try { raw = JSON.stringify(value); } catch (e) { return; }
      try { localStorage.setItem(key, raw); }
      catch (eQuota) {
        /* v2.9.4: never strip avatars / covers on quota again. Old backup
           snapshots are rebuildable - clear them and retry once. */
        try {
          const doomed = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.indexOf('moetify.auth.profilebackup.v1.') === 0) doomed.push(k);
          }
          doomed.forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} });
          if (doomed.length) localStorage.setItem(key, raw);
        } catch (e2) {}
        /* last resort for non-users keys only: keep the write in the cache */
      }
      _jsonCache.set(key, { raw, val: value });
      if (key === K_USERS) _usersRawLen = raw.length;
    } catch (e) {}
  }
  function flushUsersWrite() {
    /* only commit when a deferred write is actually pending - an idle flush
       on pagehide would clobber anything written to storage externally */
    if (!_usersFlushT) return;
    clearTimeout(_usersFlushT); _usersFlushT = 0;
    if (_usersMem) writeJSON(K_USERS, _usersMem);
  }
  try {
    window.addEventListener('pagehide', () => { try { flushUsersWrite(); } catch (e) {} });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { try { flushUsersWrite(); } catch (e) {} } });
  } catch (e) {}

  function native() {
    try { return window.MoetifyNative && typeof window.MoetifyNative.googleSignIn === 'function' ? window.MoetifyNative : null; } catch (e) { return null; }
  }
  function isNativeApp() {
    try {
      if (window.MoetifyNative && typeof window.MoetifyNative.getVersion === 'function') return true;
      if (/; wv\)|\bwv\b/.test(navigator.userAgent || '') && /Android/i.test(navigator.userAgent || '')) return true;
    } catch (e) {}
    return false;
  }

  function session() {
    const s = readJSON(K_SESSION, null);
    if (!s || !s.email || !EMAIL_RX.test(s.email)) return null;
    return s;
  }
  function isSignedIn() { return !!session(); }
  function guest() {
    const g = readJSON(K_GUEST, null);
    if (!g || typeof g !== 'object') return null;
    return { name: String(g.name == null ? '' : g.name).trim().slice(0, 60), at: Number(g.at) || Date.now() };
  }
  function guestName() { const g = guest(); return g ? g.name : ''; }
  function saveGuest(name) {
    const nm = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const g = { name: nm, at: Date.now() };
    writeJSON(K_GUEST, g);
    return g;
  }
  function clearGuest() { try { localStorage.removeItem(K_GUEST); } catch (e) {} }
  function displayName() {
    if (isSignedIn()) {
      const s = session(); const u = userForEmail(s.email);
      if (u && u.onboarded !== false && String(u.name || '').trim()) return String(u.name).trim();
    }
    return guestName() || (window.V160 && V160.displayName ? V160.displayName() : '') || 'there';
  }

  /* v2.8.12: the one Owner account - creator email, handle @mohit. */
  function isCreatorEmail(email) {
    try {
      return normalizeEmailKey(email) === String(window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com').trim().toLowerCase();
    } catch (e) { return false; }
  }
  function defaultUser(email) {
    const creator = isCreatorEmail(email);
    const handle = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'listener';
    const local = String(email || '').split('@')[0] || '';
    /* v3.0.0: no auto-filled display name - onboarding step 2 requires typing it */
    const name = '';
    const out = {
      id: String(email || '').toLowerCase(),
      email: String(email || '').toLowerCase(),
      name: name,
      username: handle.length >= 3 ? handle : handle + '_' + Math.abs(hash(email || '')).toString(36).slice(0, 4),
      bio: '',
      avatar: '',          // initials by default; photo can be picked in Edit profile
      avatarPreset: -1,
      provider: 'google',
      premiumTheme: '',
      createdAt: Date.now(),
      onboarded: false,    // v2.3: first sign-in asks for username then display name
      nameManual: creator, // v3.0.0: onboarding display name is typed by the user, never auto-filled
    };
    if (creator) {
      out.name = 'Mohit';
      out.username = 'mohit';
      out.owner = true;
      out.verified = true;
    }
    return out;
  }
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h | 0;
  }
  function users() {
    if (_usersMem) return _usersMem;
    const u = readJSON(K_USERS, {}) || {};
    _usersMem = u;
    try { mediaMigrateUsers(); } catch (e) {}
    return u;
  }
  /* v2.9.2: with real photos inside, K_USERS is 1-3 MB - serializing and
     storing it synchronously on every follow / profile tap blocked the
     frame. The in-memory store is updated immediately (every reader uses
     _usersMem); the disk commit is coalesced and flushed on pagehide. */
  function saveUsers(u) {
    _usersMem = u || {};
    if (_usersFlushT) { clearTimeout(_usersFlushT); _usersFlushT = 0; }
    if (_usersRawLen > 180 * 1024) {
      _usersFlushT = setTimeout(() => { _usersFlushT = 0; writeJSON(K_USERS, _usersMem); }, 90);
      return;
    }
    writeJSON(K_USERS, _usersMem);
  }
  /* v2.8.3: per-account profile backup — a completed profile is snapshotted
     the moment it is saved so a re-sign-in or a cloud merge can never leave
     the account on generated defaults. */
  function backupKey(email) { return 'moetify.auth.profilebackup.v1.' + normalizeEmailKey(email); }
  function backupProfile(email, u) {
    if (!email || !u) return;
    if (u.onboarded !== true && !String(u.bio || u.avatar || u.location || u.link || u.pronouns || '').trim()) return;
    writeJSON(backupKey(email), {
      email: normalizeEmailKey(email), name: u.name || '', username: u.username || '', bio: u.bio || '',
      location: u.location || '', link: u.link || '', pronouns: u.pronouns || '', avatar: isMediaRef(u.avatar) ? '' : (u.avatar || ''),
      avatarPreset: u.avatarPreset, cover: u.cover || '', coverImg: isMediaRef(u.coverImg) ? '' : (u.coverImg || ''),
      coverVideo: isMediaRef(u.coverVideo) ? '' : (u.coverVideo || ''), bannerTheme: String(u.bannerTheme || ''),
      premiumBanner: String(u.premiumBanner || ''), premiumTheme: String(u.premiumTheme || ''), vip: !!u.vip,
      /* a backup is only written for a saved/filled profile, so restoring it
         means onboarding is done — no surprise gate on re-sign-in */
      onboarded: true,
      privateAccount: !!u.privateAccount, hideStatus: !!u.hideStatus, showPlaylists: u.showPlaylists !== false,
      /* v2.8.5: badge and privacy flags are part of the saved profile so a
         re-sign-in or a cloud merge never strips the verified tick */
      verified: !!u.verified, owner: !!u.owner, developer: !!u.developer,
      updatedAt: u.updatedAt || Date.now(),
    });
  }
  let backupProfileT = 0, backupProfilePending = null;
  function scheduleBackupProfile(email, u) {
    backupProfilePending = { email, u };
    if (backupProfileT) return;
    backupProfileT = setTimeout(() => {
      backupProfileT = 0;
      const p = backupProfilePending; backupProfilePending = null;
      if (!p) return;
      try { backupProfile(p.email, p.u); } catch (e) {}
    }, 180);
  }
  function readBackup(email) {
    const b = readJSON(backupKey(email), null);
    if (!b || normalizeEmailKey(b.email) !== normalizeEmailKey(email)) return null;
    return b;
  }
  function profileFilled(u) {
    if (!u) return false;
    return !!(String(u.name || '').trim() && String(u.username || '').trim());
  }
  function applyBackup(cur, bak) {
    if (!cur || !bak) return cur;
    const def = defaultUser(normalizeEmailKey(bak.email));
    let touched = false;
    for (const f of ['name', 'username', 'bio', 'location', 'link', 'pronouns', 'avatar', 'coverImg']) {
      const has = String(cur[f] || '').trim();
      const isDef = !has || cur[f] === def[f];
      if (isDef && bak[f] && bak[f] !== def[f]) { cur[f] = bak[f]; touched = true; }
    }
    if (cur.avatarPreset === -1 || cur.avatarPreset == null) {
      if (bak.avatarPreset != null && bak.avatarPreset >= 0 && cur.avatarPreset !== bak.avatarPreset) { cur.avatarPreset = bak.avatarPreset; touched = true; }
    }
    if (!cur.cover && bak.cover) { cur.cover = bak.cover; touched = true; }
    /* v2.9.0: restore the Owner's premium effect only when the profile lost it */
    if (bak.premiumBanner && !cur.premiumBanner) { cur.premiumBanner = String(bak.premiumBanner); touched = true; }
    if (bak.premiumTheme && !cur.premiumTheme) { cur.premiumTheme = String(bak.premiumTheme); touched = true; }
    if (bak.bannerTheme && !cur.bannerTheme) { cur.bannerTheme = String(bak.bannerTheme); touched = true; }
    if (bak.vip && !cur.vip) { cur.vip = true; touched = true; }
    if (bak.onboarded === true && cur.onboarded !== true) { cur.onboarded = true; touched = true; }
    /* v2.8.5: badges only ever upgrade from the backup, privacy follows it */
    for (const f of ['verified', 'owner', 'developer']) {
      if (!cur[f] && bak[f]) { cur[f] = true; touched = true; }
    }
    if (bak.privateAccount === true && cur.privateAccount !== true) { cur.privateAccount = true; touched = true; }
    if (bak.hideStatus === true && cur.hideStatus !== true) { cur.hideStatus = true; touched = true; }
    if (touched) cur.updatedAt = Date.now();
    return cur;
  }

  /* v2.3 account continuity: canonical lowercase email key, reuse any
     existing record that matches the same email / id / handle so signing
     back in with the same Gmail never forks into a second account. */
  function normalizeEmailKey(email) { return String(email || '').trim().toLowerCase(); }
  function findExisting(db, key) {
    if (db[key]) return db[key];
    for (const k of Object.keys(db)) {
      const u = db[k]; if (!u) continue;
      if (normalizeEmailKey(u.email) === key || normalizeEmailKey(u.id) === key) return u;
    }
    return null;
  }
  function upsertUser(email) {
    const key = normalizeEmailKey(email);
    const db = users();
    let u = findExisting(db, key);
    if (!u) {
      const bak = readBackup(key);
      u = defaultUser(key);
      if (bak) { u = applyBackup(u, bak) || u; u.id = key; u.email = key; }
      db[key] = u;
      saveUsers(db);
      if (bak) backupProfile(key, u);
    } else {
      let dirty = false;
      if (normalizeEmailKey(u.email) !== key) { u.email = key; dirty = true; }
      if (!u.id) { u.id = key; dirty = true; }
      const bak = readBackup(key);
      const before = JSON.stringify(u);
      if (bak) applyBackup(u, bak);
      if (JSON.stringify(u) !== before) dirty = true;
      if (!db[key] || db[key] !== u) { db[key] = u; dirty = true; }
      if (dirty) saveUsers(db);
    }
    /* v2.8.12: the creator account always carries the single Owner badge
       and the reserved @mohit handle. */
    if (isCreatorEmail(u.email || key) && (!u.owner || !u.verified || u.username !== 'mohit')) {
      u.owner = true; u.verified = true; u.username = 'mohit'; saveUsers(db);
    }
    return u;
  }
  function needsOnboarding() {
    const s = session();
    if (!s) return false;
    const u = userForEmail(s.email);
    if (!u) return false;
    /* v2.7.2: existing accounts that already have a handle/name are onboarded —
       a returning sign-in never re-asks username + name. */
    if (String(u.username || '').trim() && String(u.name || '').trim()) {
      if (u.onboarded !== true) { u.onboarded = true; try { saveUsers(users()); } catch (e) {} }
      return false;
    }
    return u.onboarded === false;
  }
  function usernameTaken(username, forEmail) {
    const h = String(username || '').replace(/^@/, '').toLowerCase();
    if (!h) return true;
    /* v2.8.12: @mohit belongs to the Owner account only. */
    if (h === 'mohit' && !isCreatorEmail(forEmail)) return true;
    const db = users();
    for (const k of Object.keys(db)) {
      const u = db[k]; if (!u) continue;
      if (normalizeEmailKey(u.email) === normalizeEmailKey(forEmail)) continue;
      if (String(u.username || '').toLowerCase() === h) return true;
    }
    try {
      if (window.MoetifyCloud && MoetifyCloud.usernameOwner) {
        const owner = MoetifyCloud.usernameOwner(h);
        if (owner && normalizeEmailKey(owner) !== normalizeEmailKey(forEmail)) return true;
      }
    } catch (e) {}
    return false;
  }

  /* v2.9.0: shallow field compare - records are flat primitives, so this
     replaces the O(record) JSON.stringify pair that ran for every cloud user
     on every sync (and again for the local user on every profile save). */
  function shallowEq(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) {
      const k = ka[i];
      if (a[k] !== b[k]) return false;
    }
    return true;
  }
  /* v2.5: cloud users mirrored into the local user store so profiles resolve everywhere */
  function tombstoned(em) {
    try { return !!(window.AdminCloud && typeof AdminCloud.isTombed === 'function' && AdminCloud.isTombed('users', normalizeEmailKey(em))); } catch (e) { return false; }
  }
  /* v3.0.0: hard-purge one account from every auth cache. deleteUserFlow
     used to edit localStorage behind _usersMem's back, so the next saveUsers
     resurrected the deleted account. */
  function purgeUser(email) {
    const em = normalizeEmailKey(email);
    if (!em) return;
    try {
      const db = users();
      let dirty = false;
      for (const k of Object.keys(db)) {
        const u = db[k];
        if (normalizeEmailKey((u && (u.email || u.id)) || k) === em || normalizeEmailKey(k) === em) { delete db[k]; dirty = true; }
      }
      if (dirty) {
        _usersMem = db;
        if (_usersFlushT) { clearTimeout(_usersFlushT); _usersFlushT = 0; }
        writeJSON(K_USERS, db);
      }
      _jsonCache.delete(K_USERS);
    } catch (e) {}
    try { localStorage.removeItem(backupKey(em)); } catch (e) {}
    try {
      for (const f of ['avatar', 'coverImg', 'coverVideo']) {
        const id = mediaId(em, f);
        _mediaUrls.delete(id); _mediaPending.delete(id);
        try { mediaRemove(id); } catch (e) {}
      }
    } catch (e) {}
  }
  function purgeTombstonedUsers(db) {
    let dirty = false;
    for (const k of Object.keys(db || {})) {
      const u = db[k]; const em = normalizeEmailKey((u && (u.email || u.id)) || k);
      if (em && tombstoned(em)) { delete db[k]; dirty = true; }
    }
    return dirty;
  }
  function mergeCloudUsers(list, removed, me) {
    const keyMe = normalizeEmailKey(me);
    const db = users();
    let dirty = false;
    /* v2.9.4: a deleted account never resurrects from local storage / stale cache */
    if (purgeTombstonedUsers(db)) { try { saveUsers(db); } catch (e) {} }
    for (const inc of (list || [])) {
      if (!inc || !inc.email) continue;
      const key = normalizeEmailKey(inc.email);
      const cur = findExisting(db, key);
      if (key === keyMe) {
        const def = defaultUser(key);
        if (!cur) {
          let freshRec = Object.assign(def, inc, { email: key, provider: 'google' });
          const bak = readBackup(key);
          if (bak) applyBackup(freshRec, bak);
          db[key] = freshRec; dirty = true;
          backupProfile(key, freshRec);
          continue;
        }
        let touched = false;
        const bakMe = readBackup(key);
        if (bakMe) { const beforeMe = Object.assign({}, cur); applyBackup(cur, bakMe); if (!shallowEq(cur, beforeMe)) touched = true; }
        for (const f of ['name', 'username', 'bio', 'location', 'link', 'pronouns', 'cover', 'bannerTheme', 'premiumBanner', 'premiumTheme', 'vip']) {
          /* a fresh device only has the generated defaults - the cloud profile fills them in */
          if ((!cur[f] || cur[f] === def[f]) && inc[f] && inc[f] !== def[f]) { cur[f] = inc[f]; touched = true; }
        }
        /* v3.0.0: photos live in the IndexedDB vault. Keep local bytes when they
           resolve; otherwise copy the cloud bytes into the vault so this device
           shows the picture too. */
        for (const f of ['avatar', 'coverImg', 'coverVideo']) {
          const rv = String(inc[f] || '');
          if (!rv) continue;
          const lv = String(cur[f] || '');
          const haveLocal = !!lv && (!isMediaRef(lv) || !!mediaResolve(lv));
          if (haveLocal) continue;
          if (rv === lv) { if (isMediaRef(rv)) mediaResolve(rv); continue; }
          const nv = (/^data:/i.test(rv) && rv.length > 1024) ? mediaClaim(key, f, lv, rv) : rv;
          if (isMediaRef(nv)) mediaResolve(nv);
          if (nv && nv !== lv) { cur[f] = nv; touched = true; }
        }
        /* v2.5.2: badge flags (verified / owner / developer) follow the account */
        for (const f of ['verified', 'owner', 'developer']) {
          if (!cur[f] && inc[f]) { cur[f] = true; touched = true; }
        }
        /* v2.7: privacy switches follow the cloud profile too (private account,
           activity visibility, playlist visibility) so a fresh device matches */
        for (const f of ['privateAccount', 'hideStatus', 'showPlaylists']) {
          if (Object.prototype.hasOwnProperty.call(inc, f) && cur[f] !== !!inc[f]) { cur[f] = !!inc[f]; touched = true; }
        }
        /* v2.9.0: the Owner's premium profile effect follows the cloud record */
        if (Object.prototype.hasOwnProperty.call(inc, 'premiumBanner') && String(cur.premiumBanner || '') !== String(inc.premiumBanner || '')) {
          cur.premiumBanner = String(inc.premiumBanner || ''); touched = true;
        }
        /* v3.1.4: banner theme, profile theme and VIP status picked on another
           device reach this one too (only when the cloud record carries them, so
           an in-flight local edit is never wiped by a stale empty row). */
        for (const f of ['bannerTheme', 'premiumTheme']) {
          if (inc[f] && String(cur[f] || '') !== String(inc[f])) { cur[f] = String(inc[f]); touched = true; }
        }
        if (Object.prototype.hasOwnProperty.call(inc, 'vip') && !!cur.vip !== !!inc.vip) { cur.vip = !!inc.vip; touched = true; }
        if (cur.onboarded !== true && inc.onboarded === true) { cur.onboarded = true; touched = true; }
        if (touched) { cur.updatedAt = Date.now(); dirty = true; backupProfile(key, cur); }
        else if (!bakMe) backupProfile(key, cur);
        continue;
      }
      if (!cur) {
        const fresh = Object.assign({
          id: key, email: key, name: '', username: '', bio: '', location: '', link: '', pronouns: '',
          avatar: '', avatarPreset: 0, cover: '', coverImg: '', provider: 'google', createdAt: Date.now(), onboarded: true,
        }, inc, { email: key, id: key, seed: false, provider: 'google' });
        for (const f of ['avatar', 'coverImg', 'coverVideo']) {
          const rv = String(fresh[f] || '');
          if (/^data:/i.test(rv) && rv.length > 1024) fresh[f] = mediaClaim(key, f, '', rv);
          if (isMediaRef(fresh[f])) mediaResolve(fresh[f]);
        }
        db[key] = fresh;
        dirty = true;
      } else {
        const next = Object.assign({}, cur, inc, { email: key, provider: cur.provider || 'google' });
        /* v2.9.4: a blank remote field or a stripped legacy photo must never wipe
           a real local avatar / cover - keep whichever side actually has bytes. */
        for (const f of ['avatar', 'coverImg', 'coverVideo']) {
          const lv = String(cur[f] || ''), rv = String(inc[f] || '');
          const lReal = !!lv && lv !== 'moetify-media:'; const rReal = !!rv;
          if (!rReal && lReal && inc.onboarded === true) next[f] = lv;
          else if (rReal && /^data:/i.test(rv) && rv.length > 1024) next[f] = mediaClaim(key, f, lv, rv);
          else if (rReal && isMediaRef(rv) && !mediaResolve(rv) && lReal && !isMediaRef(lv)) next[f] = lv;
          else if (rReal && isMediaRef(rv) && lReal && isMediaRef(lv) && lv !== rv) next[f] = lv;
          if (isMediaRef(next[f])) mediaResolve(next[f]);
        }
        if (!shallowEq(next, cur)) { db[key] = next; dirty = true; }
      }
    }
    for (const em of (removed || [])) {
      const k = normalizeEmailKey(em); if (!k || k === keyMe) continue;
      const u = findExisting(db, k);
      if (u) {
        let hit = null; for (const kk of Object.keys(db)) if (db[kk] === u) hit = kk;
        if (hit) { delete db[hit]; dirty = true; }
      }
    }
    /* v2.8.6: single Owner — enforce in the local store as well. Only the
       creator email may hold owner:true; every other account is cleared. */
    const creator = String(window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com').trim().toLowerCase();
    for (const kk of Object.keys(db)) {
      const u = db[kk]; if (!u || typeof u !== 'object') continue;
      const em = normalizeEmailKey(u.email || kk);
      if (em === creator) {
        if (!u.owner || !u.verified || u.username !== 'mohit') {
          u.owner = true; u.verified = true; u.username = 'mohit'; dirty = true;
        }
      } else if (u.owner) { u.owner = false; dirty = true; }
    }
    if (dirty) saveUsers(db);
    return dirty;
  }
  function completeOnboarding(email, data) {
    const key = normalizeEmailKey(email || ((session() || {}).email));
    const db = users();
    const cur = findExisting(db, key) || upsertUser(key);
    const d = data || {};
    const handle = String(d.username || '').replace(/^@/, '').trim().toLowerCase().slice(0, 20);
    if (handle) cur.username = handle;
    if (d.name) { cur.name = String(d.name).trim().slice(0, 40); cur.nameManual = true; }
    cur.onboarded = true;
    cur.updatedAt = Date.now();
    db[key] = cur;
    saveUsers(db);
    backupProfile(key, cur);
    const s = session();
    if (s && normalizeEmailKey(s.email) === key) { s.name = cur.name; writeJSON(K_SESSION, s); }
    try { if (window.MoetifyCloud && MoetifyCloud.onLocalChange) MoetifyCloud.onLocalChange('user'); } catch (e) {}
    emit({ type: 'user' });
    return cur;
  }
  function userForEmail(email) {
    const db = users();
    const key = String(email || '').toLowerCase();
    let u = db[key] || null;
    /* v2.9.2: only touch the backup snapshot when the live record is missing
       or incomplete. user() is called on every message bubble during paint,
       and reading the backup key pulled a multi-hundred-KB JSON string out
       of localStorage each time (the Save profile / chat-open freeze). */
    const bak = (!u || !profileFilled(u) || u.onboarded !== true) ? readBackup(key) : null;
    if (bak && (!u || !profileFilled(u) || u.onboarded !== true)) {
      if (!u) u = defaultUser(key);
      const before = JSON.stringify(u);
      applyBackup(u, bak);
      if (JSON.stringify(u) !== before) {
        u.id = u.id || key; u.email = key; u.updatedAt = Date.now();
        db[key] = u; saveUsers(db);
        try { if (window.MoetifyCloud && MoetifyCloud.onLocalChange) MoetifyCloud.onLocalChange('user'); } catch (e) {}
        const s = session();
        if (s && normalizeEmailKey(s.email) === key) { s.name = u.name; writeJSON(K_SESSION, s); }
      }
    }
    return u;
  }
  function userByHandle(handle) {
    const h = String(handle || '').replace(/^@/, '').toLowerCase();
    if (!h) return null;
    const db = users();
    for (const k of Object.keys(db)) {
      if (String(db[k].username || '').toLowerCase() === h) return db[k];
    }
    return null;
  }
  function userById(id) {
    const db = users();
    for (const k of Object.keys(db)) {
      if (db[k] && (db[k].id === id || db[k].email === id)) return db[k];
    }
    return null;
  }
  /** Persist a full user object (profile edits). Returns merged copy. */
  function saveUser(patch) {
    const s = session();
    if (!s) return null;
    const db = users();
    const key = normalizeEmailKey(s.email);
    const cur = findExisting(db, key) || defaultUser(key);
    const next = Object.assign({}, cur, patch || {}, { email: key });
    if (!next.id) next.id = key;
    /* v2.9.4: photos move to the IndexedDB vault - only a tiny ref stays in the store */
    try {
      for (const f of ['avatar', 'coverImg', 'coverVideo']) {
        if (patch && Object.prototype.hasOwnProperty.call(patch, f)) next[f] = mediaClaim(key, f, cur[f], patch[f]);
        else if (isMediaRef(next[f])) { /* keep ref */ }
        else if (/^data:/i.test(String(next[f] || ''))) next[f] = mediaClaim(key, f, cur[f], next[f]);
      }
    } catch (e) {}
    /* v2.9.0: a Save with no actual change skips the 1.7MB store write, the
       backup write and the cloud push entirely. */
    let changed = false;
    for (const k of Object.keys(next)) { if (next[k] !== cur[k]) { changed = true; break; } }
    if (!changed) return cur;
    db[key] = next;
    saveUsers(db);
    /* v2.8.13: the backup snapshot duplicates the whole profile (avatar/cover
       data URLs included). Writing it in the same tap as K_USERS doubled the
       synchronous localStorage stall on Save profile - defer it to its own
       turn, coalesced per save. */
    scheduleBackupProfile(key, next);
    if (patch && patch.hideStatus !== undefined) writeJSON(K_PROFILE + s.email, Object.assign({}, readJSON(K_PROFILE + s.email, {}), { hideStatus: !!patch.hideStatus }));
    try { if (window.MoetifyCloud && MoetifyCloud.onLocalChange) MoetifyCloud.onLocalChange('user'); } catch (e) {}
    emit({ type: 'user' });
    return next;
  }
  function profilePrefs() {
    const s = session();
    return s ? readJSON(K_PROFILE + s.email, {}) : {};
  }
  function setProfilePref(key, value, quiet) {
    const s = session();
    if (!s) return;
    const p = Object.assign({}, readJSON(K_PROFILE + s.email, {}));
    if (p[key] === value) return;
    p[key] = value;
    writeJSON(K_PROFILE + s.email, p);
    if (quiet === true) return;
    emit({ type: 'user' });
  }

  function setSession(email, remember) {
    const u = upsertUser(email);
    const s = { email: String(email).toLowerCase(), name: u.name, provider: 'google', at: Date.now(), remember: remember !== false };
    writeJSON(K_SESSION, s);
    return s;
  }
  function emit(ev) {
    const e = ev || { type: 'auth' };
    listeners.forEach((fn) => { try { fn(e); } catch (err) { console.error('[auth] listener', err); } });
    render();
    paintBrand();
  }
  function onChange(fn) { if (typeof fn === 'function') { listeners.add(fn); return () => listeners.delete(fn); } return () => {}; }

  function avUrl(u) {
    const raw = u && u.avatar;
    if (!raw) return '';
    if (isMediaRef(raw)) return mediaResolve(raw) || '';
    return raw;
  }
  function presetUrl(i) {
    const seed = AVATAR_NAMES[((i % AVATAR_NAMES.length) + AVATAR_NAMES.length) % AVATAR_NAMES.length];
    return 'https://api.dicebear.com/9.x/thumbs/svg?seed=' + encodeURIComponent('moetify-' + seed) + '&backgroundColor=' + AVATAR_BG[((i % AVATAR_BG.length) + AVATAR_BG.length) % AVATAR_BG.length];
  }
  function initials(u) {
    const src = String((u && (u.name || u.username || u.email)) || 'M').trim();
    return src.slice(0, 1).toUpperCase() || 'M';
  }

  /* ── Google G logo (official colours) ───────────────────────────────── */
  const G_SVG = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">'
    + '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>'
    + '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>'
    + '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z"/>'
    + '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>'
    + '</svg>';

  /* ── sign-in flow ───────────────────────────────────────────────────── */
  function finishSignIn(email, scopeKind) {
    try {
      let blocked = window.Admin ? (Admin.signInBlocked ? Admin.signInBlocked(email) : '') : '';
      if (!blocked && window.Admin && !Admin.isUnlocked() && !Admin.flag('signups')) {
        const exists = !!(userForEmail(email) || (window.MoetifyCloud && MoetifyCloud.knownUser && MoetifyCloud.knownUser(email)));
        if (!exists) blocked = 'New signups are paused right now.';
      }
      if (blocked) {
        error = blocked; busy = false; render();
        try { if (window.UI && UI.toast) UI.toast(blocked, 'lock'); } catch (e) {}
        return;
      }
    } catch (e) {}
    const wasLocked = locked();
    const ret = gateReturn;
    const s = setSession(email);
    /* v2.7: a real account replaces any guest profile */
    clearGuest();
    error = ''; busy = false; gateForced = false; guestStep = ''; gateReturn = null;
    if (ret && ret.scope) scope = ret.scope;
    render();
    paintBrand();
    emit({ type: 'signin', email: s.email, wasLocked, scope: scopeKind || 'app' });
    if (ret && typeof ret.cb === 'function') {
      setTimeout(() => { try { ret.cb(s.email); } catch (e) {} }, 80);
    } else {
      /* v2.8.2: after every sign-in (new or returning, any scope) land on Home
         of MOETIFY — never push straight into Social. */
      setTimeout(() => {
        try {
          if (window.Social && Social.S && Social.S.open) { try { Social.close(true); } catch (e) {} }
          if (window.App && App.goto) App.goto('home', { replaceHistory: true, force: true });
        } catch (e) {}
      }, 60);
    }
  }

  /* v2.7: request a real account from inside the app (Chat gate for guests).
     The caller's callback runs once sign-in completes; cancelling calls onCancel. */
  function requireSignIn(scopeKind, onDone, onCancel) {
    if (isSignedIn()) { if (typeof onDone === 'function') onDone(session().email); return true; }
    gateForced = true; gateReturn = { scope: scopeKind || 'app', cb: onDone || null };
    gateDismiss = typeof onCancel === 'function' ? onCancel : null;
    guestStep = ''; permStep = false; error = ''; emailErr = ''; emailNote = '';
    render();
    return false;
  }
  function dismissGate() {
    if (!gateForced) return;
    gateForced = false; const d = gateDismiss; gateReturn = null; gateDismiss = null; error = ''; emailErr = '';
    render();
    if (d) { try { d(); } catch (e) {} }
  }

  async function signInWithGoogle(scopeKind) {
    if (busy) return;
    scope = scopeKind || scope || 'app';
    error = '';
    const C = window.MoetifyCloud;
    if (C && C.useCloud && C.useCloud() && C.authenticateGoogle) {
      busy = true; emailErr = ''; emailNote = ''; render();
      let res = null;
      try { res = await C.authenticateGoogle(); } catch (e) { res = { error: 'Google sign-in did not complete. Try again.' }; }
      if (res && res.ok && res.email) {
        busy = false;
        /* native chooser only returns a Gmail address — no Firebase ID token.
           Remember it as the cloud account so RTDB sync starts right away. */
        if (res.native) {
          try { localStorage.setItem('moetify.cloud.account.v1', JSON.stringify({ uid: String(res.email).toLowerCase(), email: String(res.email).toLowerCase(), provider: 'google-native', at: Date.now() })); } catch (e) {}
        }
        cloudFinish(res.email, scope);
        return;
      }
      busy = false;
      if (res && res.pending) { error = ''; render(); return; }
      if (res && res.cancelled) { error = ''; render(); return; }
      error = (res && res.error) || 'Google sign-in did not complete. Try again.';
      render();
      return;
    }
    const N = native();
    if (N) {
      busy = true; render();
      const id = 'g' + Date.now().toString(36) + (++seq);
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        try { delete window.__moetifyGoogle[id]; } catch (e) {}
        busy = false; error = 'Google sign-in timed out. Try again.'; render();
      }, 120000);
      window.__moetifyGoogle = window.__moetifyGoogle || {};
      window.__moetifyGoogle[id] = (email, err) => {
        if (done) return;
        done = true; clearTimeout(timer);
        try { delete window.__moetifyGoogle[id]; } catch (e) {}
        if (err || !EMAIL_RX.test(String(email || ''))) {
          busy = false;
          error = err === 'cancelled' ? '' : err === 'permission' ? 'Allow account access to use Google sign-in.' : err === 'unavailable' ? 'No Google account found on this device.' : 'Google sign-in did not complete. Try again.';
          render();
          return;
        }
        cloudFinish(email, scope);
      };
      try { N.googleSignIn(id); } catch (e) {
        done = true; clearTimeout(timer); busy = false; error = 'Google sign-in is not available.'; render();
      }
      return;
    }

    /* browser preview: real GIS only if a public web client id is baked in */
    const cid = String(window.MOETIFY_GOOGLE_CLIENT_ID || '').trim();
    if (cid && window.google && window.google.accounts && window.google.accounts.id) {
      busy = true; render();
      try {
        window.google.accounts.id.initialize({
          client_id: cid,
          callback: (res) => {
            try {
              const payload = JSON.parse(decodeURIComponent(escape(atob(String(res.credential || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))));
              if (payload && payload.email && EMAIL_RX.test(payload.email)) { cloudFinish(payload.email, scope); return; }
            } catch (e) {}
            busy = false; error = 'Google sign-in returned no email.'; render();
          },
        });
        window.google.accounts.id.prompt((n) => {
          if (n && (n.isNotDisplayed && n.isNotDisplayed() || n.isSkippedMoment && n.isSkippedMoment())) {
            if (busy) { busy = false; error = 'Google sign-in was closed. Try again.'; render(); }
          }
        });
      } catch (e) { busy = false; error = 'Google sign-in is not available.'; render(); }
      return;
    }

    /* local preview fallback (no backend, no client id configured) */
    busy = true; render();
    setTimeout(() => {
      const email = 'preview.listener@moetify.app';
      cloudFinish(email, scope);
    }, 420);
  }

  function signOut() {
    try { writeJSON(K_SESSION, null); } catch (e) {}
    busy = false; error = ''; emailErr = ''; emailNote = '';
    try { if (window.MoetifyCloud && MoetifyCloud.clearSession) MoetifyCloud.clearSession(); } catch (e) {}
    render(); paintBrand();
    emit({ type: 'signout' });
  }

  /* v2.8.9: relogin restore gate. A full-screen loading window holds the app
     while the saved profile is pulled from the cloud and merged with the
     on-device record, so Home never paints half-restored data and the first
     local write can't overwrite the saved name/avatar/bio with defaults. */
  function showRestoreGate() {
    try {
      let el = document.getElementById('moetify-restore');
      if (!el) {
        el = document.createElement('div');
        el.id = 'moetify-restore';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.innerHTML = '<div class="mr-card"><div class="mr-logo">' + U.logo(56) + '</div>'
          + '<div class="mr-ring" aria-hidden="true"></div>'
          + '<b>Bringing everything back</b>'
          + '<span>Loading your profile, playlists and chats…</span></div>';
        (document.body || document.documentElement).appendChild(el);
      }
      el.classList.add('on');
      return el;
    } catch (e) { return null; }
  }
  function hideRestoreGate() {
    try {
      const el = document.getElementById('moetify-restore');
      if (!el) return;
      el.classList.remove('on');
      setTimeout(() => { try { if (el && !el.classList.contains('on')) el.remove(); } catch (e) {} }, 260);
    } catch (e) {}
  }

  /* v2.5: a completed Firebase sign-in (popup, redirect or native) lands here */
  let finishing = false;
  async function cloudFinish(email, scopeKind) {
    const key = normalizeEmailKey(email);
    if (!EMAIL_RX.test(key)) return;
    if (finishing) return;
    finishing = true;
    busy = true;
    error = '';
    try { render(); } catch (e) {}
    showRestoreGate();
    try {
      const C = window.MoetifyCloud;
      if (C && C.useCloud && C.useCloud() && typeof C.pullOwnProfile === 'function') {
        try { await C.pullOwnProfile(key); } catch (e) {}
      } else {
        await new Promise((r) => setTimeout(r, 320));
      }
      upsertUser(key);
      finishSignIn(key, scopeKind || 'app');
      await new Promise((r) => {
        const done = () => setTimeout(r, 180);
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(done));
        else setTimeout(r, 200);
      });
    } finally {
      finishing = false;
      hideRestoreGate();
    }
  }

  function readEmailVal() { return String(emailVal || '').trim(); }
  function focusEmail() { setTimeout(() => { try { const i = root && root.querySelector('#authx-email'); if (i) i.focus(); } catch (e) {} }, 40); }
  async function submitEmail() {
    if (emailBusy || busy) return;
    const em = readEmailVal();
    const pwEl = root && root.querySelector('#authx-pass');
    const pw = pwEl ? pwEl.value : '';
    emailErr = ''; emailNote = '';
    if (!EMAIL_RX.test(em)) { emailErr = 'Enter a valid email address.'; render(); focusEmail(); return; }
    if (!pw) { emailErr = 'Enter your password.'; render(); return; }
    const C = window.MoetifyCloud;
    if (C && C.useCloud && C.useCloud()) {
      emailBusy = true; render();
      let r = null;
      try { r = emailMode === 'signup' ? await C.emailSignUp(em, pw) : await C.emailSignIn(em, pw); }
      catch (e) { r = { error: 'Network error. Check your connection and try again.' }; }
      emailBusy = false;
      if (r && r.ok && r.email) { cloudFinish(r.email, 'app'); return; }
      emailErr = (r && r.error) || 'Sign-in failed. Try again.';
      render();
      return;
    }
    /* preview build without cloud access: local sign-in on this device */
    if (emailMode === 'signup' && pw.length < 6) { emailErr = 'Password must be at least 6 characters.'; render(); return; }
    cloudFinish(em, 'app');
  }
  async function resetEmail() {
    const em = readEmailVal();
    emailErr = ''; emailNote = '';
    if (!EMAIL_RX.test(em)) { emailErr = 'Enter your email address first.'; render(); focusEmail(); return; }
    const C = window.MoetifyCloud;
    if (C && C.useCloud && C.useCloud() && C.emailReset) {
      const r = await C.emailReset(em);
      if (r && r.notice) { emailNote = r.notice; render(); return; }
      emailErr = (r && r.error) || 'Could not send the reset email.'; render(); return;
    }
    emailNote = 'Password reset is available when cloud sync is on.'; render();
  }

  function locked() { return !isSignedIn() && !guest(); }
  function mustSignIn() { return gateForced && !isSignedIn(); }

  /* ── gate render ────────────────────────────────────────────────────── */
  function render() {
    if (!root) return;
    const lock = locked();
    const forced = mustSignIn();
    const show = (lock && gateReady && !gateHold) || forced;
    root.classList.toggle('on', show);
    root.classList.toggle('forced', forced);
    root.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (!show) return;
    if (guestStep === 'name' && lock) {
      root.innerHTML = `<div class="authx-card authx-name" role="dialog" aria-modal="true" aria-label="Start listening">
        <div class="authx-glow" aria-hidden="true"></div>
        <p class="authx-tag authx-name-q">What should we call you?</p>
        <form class="authx-mail" id="authx-guest-form" novalidate>
          <label class="authx-field"><span>Your name (optional)</span>
            <input id="authx-guest-name" name="guestname" type="text" maxlength="60" autocomplete="nickname" autocapitalize="words" placeholder="Enter your name" value="${esc(guestVal)}">
          </label>
          ${guestErr ? `<div class="authx-err" role="alert">${esc(guestErr)}</div>` : ''}
          <button class="gbtn authx-submit" type="submit"><span>Start listening</span></button>
        </form>
        <button class="authx-skip" type="button" data-auth="guest-back">Back to sign in</button>
        <p class="authx-fine">Name is optional — saved on this device. You can sign in any time for Chat.</p>
      </div>`;
      /* v2.7.1: don't auto-focus the name field — the keyboard only opens when
         the listener taps the box (same rule as every other name field). */
      return;
    }
    if (forced) {
      /* v2.7: Chat gate - guests get the same sign-in page before Chat.
         `forced` already implies not signed in; a guest has lock=false, so
         the old `forced && lock` check dropped this branch for guests. */
      const anyB0 = busy || emailBusy;
      root.innerHTML = `<div class="authx-card authx-forced" role="dialog" aria-modal="true" aria-label="Sign in to use Chat">
        <button class="authx-x" type="button" data-auth="gate-close" aria-label="Close">${U.ico('close', 18)}</button>
        <div class="authx-glow" aria-hidden="true"></div>
        <div class="authx-logo">${U.logo(64)}</div>
        <div class="authx-word">MOETIFY</div>
        <p class="authx-tag">Sign in to open Chat, send songs and see who's listening with you.</p>
        <button class="gbtn" type="button" data-auth="google" ${anyB0 ? 'disabled' : ''}>${busy ? '<span class="gspin" aria-hidden="true"></span>' : G_SVG}<span>${busy ? 'Opening Google…' : 'Continue with Google'}</span></button>
        ${error ? `<div class="authx-err" role="alert">${esc(error)}</div>` : ''}
        <div class="authx-or"><span>or use email</span></div>
        <form class="authx-mail" id="authx-mail" novalidate autocomplete="on">
          <label class="authx-field"><span>Email</span><input id="authx-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="you@example.com" value="${esc(emailVal)}" ${anyB0 ? 'disabled' : ''}></label>
          <label class="authx-field"><span>Password</span><input id="authx-pass" name="password" type="password" autocomplete="current-password" placeholder="At least 6 characters" ${anyB0 ? 'disabled' : ''}></label>
          ${emailErr ? `<div class="authx-err" role="alert">${esc(emailErr)}</div>` : ''}
          ${emailNote ? `<div class="authx-ok" role="status">${esc(emailNote)}</div>` : ''}
          <button class="gbtn authx-submit" type="submit" ${anyB0 ? 'disabled' : ''}>${emailBusy ? '<span class="gspin" aria-hidden="true"></span>' : ''}<span>${emailBusy ? 'Please wait…' : 'Sign in with email'}</span></button>
        </form>
        <div class="authx-links"><button class="authx-swap" type="button" data-auth="mail-toggle" ${anyB0 ? 'disabled' : ''}>New here? Create an account</button></div>
        <button class="authx-skip" type="button" data-auth="gate-close">Not now — keep listening</button>
        <p class="authx-fine">Your chats, songs and followers stay in one account.</p>
      </div>`;
      return;
    }
    if (permStep) {
      const isNativeFlow = !!native();
      const micLine = isNativeFlow ? 'Microphone (search a tune by humming, voice notes)' : 'Microphone (hum to search, voice features)';
      root.innerHTML = `<div class="authx-card authx-perm" role="dialog" aria-modal="true" aria-label="Allow MOETIFY permissions">
        <div class="authx-glow" aria-hidden="true"></div>
        <div class="authx-logo">${U.logo(72)}</div>
        <div class="authx-word">MOETIFY</div>
        <p class="authx-tag">One quick setup before your music starts.</p>
        <div class="perm-list">
          <div class="perm-row"><span class="perm-ic">${U.ico('bell', 18)}</span><span><b>Notifications</b><em>Now playing controls, unread chats and new drops.</em></span></div>
          <div class="perm-row"><span class="perm-ic">${U.ico('mic', 18)}</span><span><b>${esc(micLine)}</b><em>Only used while you are using the feature.</em></span></div>
        </div>
        <button class="gbtn" type="button" data-auth="perm-allow" ${permBusy ? 'disabled' : ''}>${permBusy ? '<span class="gspin" aria-hidden="true"></span>' : U.ico('check', 18)}<span>${permBusy ? 'Waiting for permission…' : 'Allow & continue'}</span></button>
        <button class="authx-skip" type="button" data-auth="perm-skip">Not now — continue to sign in</button>
        <p class="authx-fine">You can change these any time in phone settings.</p>
      </div>`;
      return;
    }
    const C = window.MoetifyCloud;
    const cloudOn = !!(C && C.useCloud && C.useCloud());
    const btnLabel = busy ? 'Opening Google…' : 'Continue with Google';
    const previewNote = cloudOn
      ? 'Secured by Firebase · your account and chats sync across devices.'
      : 'Preview build — signs in locally on this device.';
    const anyBusy = busy || emailBusy;
    const emailAutocomplete = emailMode === 'signup' ? 'new-password' : 'current-password';
    root.innerHTML = `<div class="authx-card" role="dialog" aria-modal="true" aria-label="Sign in to MOETIFY">
      <div class="authx-glow" aria-hidden="true"></div>
      <div class="authx-logo">${U.logo(72)}</div>
      <div class="authx-word">MOETIFY</div>
      <p class="authx-tag">Your music. Your people. One account.</p>
      <button class="gbtn" type="button" data-auth="google" ${anyBusy ? 'disabled' : ''}>
        ${busy ? '<span class="gspin" aria-hidden="true"></span>' : G_SVG}<span>${btnLabel}</span>
      </button>
      ${error ? `<div class="authx-err" role="alert">${esc(error)}</div>` : ''}
      <div class="authx-or"><span>or use email</span></div>
      <form class="authx-mail" id="authx-mail" novalidate autocomplete="on">
        <label class="authx-field"><span>Email</span>
          <input id="authx-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="you@example.com" value="${esc(emailVal)}" ${anyBusy ? 'disabled' : ''}>
        </label>
        <label class="authx-field"><span>Password</span>
          <input id="authx-pass" name="password" type="password" autocomplete="${emailAutocomplete}" placeholder="At least 6 characters" ${anyBusy ? 'disabled' : ''}>
        </label>
        ${emailErr ? `<div class="authx-err" role="alert">${esc(emailErr)}</div>` : ''}
        ${emailNote ? `<div class="authx-ok" role="status">${esc(emailNote)}</div>` : ''}
        <button class="gbtn authx-submit" type="submit" ${anyBusy ? 'disabled' : ''}>
          ${emailBusy ? '<span class="gspin" aria-hidden="true"></span>' : ''}<span>${emailBusy ? 'Please wait…' : (emailMode === 'signup' ? 'Create account' : 'Sign in with email')}</span>
        </button>
      </form>
      <div class="authx-links">
        <button class="authx-swap" type="button" data-auth="mail-toggle" ${anyBusy ? 'disabled' : ''}>${emailMode === 'signup' ? 'Already have an account? Sign in' : 'New here? Create an account'}</button>
        <button class="authx-forgot" type="button" data-auth="mail-reset" ${anyBusy ? 'disabled' : ''}>Forgot password?</button>
      </div>
      <button class="authx-skip authx-guest-skip" type="button" data-auth="guest-skip" ${anyBusy ? 'disabled' : ''}>Skip for now — just listen</button>
      <p class="authx-fine">${esc(previewNote)}</p>
      <p class="authx-terms">By continuing you agree to be kind in chats and respectful to other listeners.</p>
    </div>`;
  }

  function holdGate(v) { gateHold = !!v; render(); }
  /* v3.1.5: no startup permission screen. Notifications are asked when Chat
     is opened; microphone when the hum search button is tapped. */
  function showPermissions() {
    permStep = false;
    try { localStorage.setItem(K_PERM, '1'); } catch (e) {}
    render();
  }
  /* v3.1.6: contextual mic ask on the hum button (native asks mic, plus
     notifications if not asked yet). Never called at startup. */
  function askMicOnce() {
    try {
      const N = native();
      if (N && typeof N.requestStartupPermissions === 'function' && localStorage.getItem('moetify.perm.micAsked') !== '1') {
        try { localStorage.setItem('moetify.perm.micAsked', '1'); } catch (e) {}
        const id = 'm' + Date.now().toString(36) + (++seq);
        window.__moetifyPerms = window.__moetifyPerms || {};
        window.__moetifyPerms[id] = function () { try { delete window.__moetifyPerms[id]; } catch (e) {} };
        try { N.requestStartupPermissions(id); } catch (e) {}
        return;
      }
      if (N && typeof N.requestStartupPermissions === 'function') return;
    } catch (e) {}
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && !/HeadlessChrome/i.test(navigator.userAgent)) {
        navigator.mediaDevices.getUserMedia({ audio: true }).then((st) => { try { st.getTracks().forEach((t) => t.stop()); } catch (e) {} }).catch(() => {});
      }
    } catch (e) {}
  }
  function askNotifOnce() {
    try { if (localStorage.getItem('moetify.perm.notifAsked') === '1') return false; } catch (e) {}
    let asked = false;
    try {
      const N = native();
      if (N && typeof N.requestNotificationPermission === 'function') { N.requestNotificationPermission(); asked = true; }
    } catch (e) {}
    try {
      if (!asked && 'Notification' in window && Notification.permission === 'default') { Notification.requestPermission().catch(() => {}); asked = true; }
    } catch (e) {}
    if (asked) { try { localStorage.setItem('moetify.perm.notifAsked', '1'); } catch (e) {} }
    return asked;
  }
  function finishPermissions() {
    permStep = false; permBusy = false;
    try { localStorage.setItem(K_PERM, '1'); } catch (e) {}
    render();
  }
  function askPermissions() {
    if (permBusy) return;
    const done = () => { finishPermissions(); };
    const N = native();
    const nativeReq = N && typeof N.requestStartupPermissions === 'function' ? N : null;
    if (nativeReq) {
      permBusy = true; render();
      const id = 'p' + Date.now().toString(36) + (++seq);
      let settled = false;
      const finish = () => { if (settled) return; settled = true; try { delete window.__moetifyPerms[id]; } catch (e) {} done(); };
      window.__moetifyPerms = window.__moetifyPerms || {};
      window.__moetifyPerms[id] = finish;
      try { nativeReq.requestStartupPermissions(id); } catch (e) { finish(); }
      setTimeout(() => { if (!settled) finish(); }, 90000);
      return;
    }
    permBusy = true; render();
    let pending = [];
    try { if (window.Notification && Notification.permission === 'default' && Notification.requestPermission) pending.push(Notification.requestPermission().catch(() => null)); } catch (e) {}
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && !/HeadlessChrome/i.test(navigator.userAgent)) {
        pending.push(navigator.mediaDevices.getUserMedia({ audio: true }).then((st) => { try { st.getTracks().forEach((t) => t.stop()); } catch (e) {} }).catch(() => null));
      }
    } catch (e) {}
    Promise.all(pending).then(done, done);
    setTimeout(() => { if (permStep) finishPermissions(); }, 8000);
  }

  function mount() {
    if (mounted) return;
    mounted = true;
    root = document.createElement('div');
    root.id = 'auth-gate';
    root.className = 'authx';
    root.setAttribute('aria-hidden', 'true');
    document.body.appendChild(root);
    root.addEventListener('click', (e) => {
      const gClose = e.target.closest('[data-auth="gate-close"]');
      if (gClose) { dismissGate(); return; }
      const gSkip = e.target.closest('[data-auth="guest-skip"]');
      if (gSkip) {
        if (busy || emailBusy) return;
        gateForced = false; gateReturn = null; gateDismiss = null;
        guestStep = 'name'; guestVal = ''; guestErr = ''; error = ''; emailErr = '';
        render(); return;
      }
      const gBack = e.target.closest('[data-auth="guest-back"]');
      if (gBack) { guestStep = ''; guestErr = ''; render(); return; }
      const pSkip = e.target.closest('[data-auth="perm-skip"]');
      if (pSkip) { finishPermissions(); return; }
      const pAllow = e.target.closest('[data-auth="perm-allow"]');
      if (pAllow) { askPermissions(); return; }
      const mToggle = e.target.closest('[data-auth="mail-toggle"]');
      if (mToggle) {
        if (emailBusy || busy) return;
        emailMode = emailMode === 'signup' ? 'signin' : 'signup'; emailErr = ''; emailNote = '';
        render(); focusEmail(); return;
      }
      const mReset = e.target.closest('[data-auth="mail-reset"]');
      if (mReset) { if (!emailBusy && !busy) resetEmail(); return; }
      const b = e.target.closest('[data-auth="google"]');
      if (!b) return;
      try { UI.haptic && UI.haptic(8); } catch (err) {}
      signInWithGoogle('app');
    });
    root.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'authx-email') emailVal = e.target.value || '';
      if (e.target && e.target.id === 'authx-guest-name') { guestVal = e.target.value || ''; guestErr = ''; }
    });
    root.addEventListener('submit', (e) => {
      if (e.target && e.target.id === 'authx-mail') { e.preventDefault(); submitEmail(); return; }
      if (e.target && e.target.id === 'authx-guest-form') {
        e.preventDefault();
        const nm = String(guestVal || '').trim().replace(/\s+/g, ' ').slice(0, 60);
        saveGuest(nm);
        guestStep = ''; guestErr = ''; guestVal = '';
        try { if (nm && window.V160 && V160.setUsername) V160.setUsername(nm); } catch (er) {}
        render(); paintBrand();
        emit({ type: 'guest', name: nm });
        setTimeout(() => { try { if (window.Social && Social.S && Social.S.open) Social.close(true); } catch (er) {} }, 30);
        setTimeout(() => { try { if (window.Onboarding && Onboarding.start) Onboarding.start({ genres: [], langs: [], artists: [] }); } catch (er) {} }, 90);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && locked() && !busy && (!document.activeElement || !document.activeElement.closest('.soc, .authx-mail input'))) {
        const b = root && root.querySelector('[data-auth="google"]');
        if (b) { e.preventDefault(); b.click(); }
      }
    });
    window.__moetifyAuthBoot = (err) => { busy = false; if (err) error = String(err); render(); };
    /* v3.2.0: on a fresh install the launch film screens FIRST. Hold the sign-in
       gate from the very first paint until the film finishes or is skipped,
       so the login prompt can never flash over / before the film. */
    try { if (window.LaunchFilm && LaunchFilm.shouldAutoShow && LaunchFilm.shouldAutoShow()) gateHold = true; } catch (e) {}
    render();
    setTimeout(() => {
      gateReady = true;
      permStep = false;
      render();
    }, 760);
  }

  /* ── Home top-left brand avatar + unread dot ────────────────────────── */
  function paintBrand() {
    try {
      const u = isSignedIn() ? (userForEmail(session().email) || {}) : null;
      document.querySelectorAll('[data-social-brand-av]').forEach((el) => {
        if (!el.dataset.logo) el.dataset.logo = U.logo(32);
        const avNow = u ? avUrl(u) : '';
        if (u && (avNow || u.avatarPreset >= 0)) {
          el.dataset.brandKey = '';
          el.innerHTML = `<img alt="" src="${esc(avNow || presetUrl(u.avatarPreset))}" onerror="this.remove()">`;
        } else if (u) {
          el.dataset.brandKey = '';
          el.innerHTML = `<span class="b-av-init">${esc(initials(u))}</span>`;
        } else {
          el.innerHTML = el.dataset.logo;
        }
      });
      const total = (window.Social && Social.S && Social.S.unread && Social.S.unread.total) || 0;
      document.querySelectorAll('[data-social-brand-dot]').forEach((el) => { el.hidden = total <= 0; });
      const nm = u && u.onboarded !== false && String(u.name || '').trim();
      const shown = nm || guestName();
      if (shown) document.querySelectorAll('[data-username]').forEach((el) => { if (el.textContent !== shown) el.textContent = shown; });
    } catch (e) {}
  }

  window.MoetifyAuth = {
    isNativeApp, isSignedIn, locked, mustSignIn, requireSignIn, dismissGate, guest, guestName, saveGuest, clearGuest, displayName, session, user: () => { const s = session(); const u = s ? (userForEmail(s.email) || null) : null; try { return u && window.Admin && Admin.decorate ? Admin.decorate(u) : u; } catch (e) { return u; } },
    signInWithGoogle, signOut, onChange,
    users, userForEmail, userById, userByHandle, saveUser,
    needsOnboarding, completeOnboarding, usernameTaken,
    profilePrefs, setProfilePrefs: setProfilePref, setProfilePref,
    /* v2.9.4: IndexedDB media vault */
    mediaResolve, isMediaRef, mediaRef, mediaPut, mediaGet: async (ref) => { const p = mediaParseRef(ref); return p ? mediaGetEntry(mediaId(p.email, p.field)) : null; },
    /* v3.1.4: social media vault (chat/post bytes live in IndexedDB) */
    socRef, socResolve, isSocRef, socLoading,
    isCreatorEmail: (em) => { try { return isCreatorEmail(em); } catch (e) { return false; } },
    presetUrl, avatarUrl: avUrl, initials,
    AVATAR_PRESETS: Array.from({ length: 8 }, (_, i) => presetUrl(i)),
    EMAIL_RX,
    holdGate, showPermissions, askNotifOnce, askMicOnce, askContextPerms() { askNotifOnce(); askMicOnce(); }, permissionsDone: () => { try { return localStorage.getItem(K_PERM) === '1'; } catch (e) { return false; } },
    requestPermissions: askPermissions,
    mergeCloudUsers, purgeUser, purgeTombstonedUsers: () => { try { const db = users(); if (purgeTombstonedUsers(db)) saveUsers(db); } catch (e) {} }, _cloudFinish: cloudFinish,
    _render: render, _paintBrand: paintBrand,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else setTimeout(mount, 0);
})();
