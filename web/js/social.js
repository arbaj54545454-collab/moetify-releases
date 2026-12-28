/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY v2.2 · social.js — Instagram-grade social + chat layer.
   Local-first on-device: feed, posts (photo / video / song), stories-style
   composer, full profiles with editable options + playlists, Explore with
   what people listen to and their MOETIFY playlists, and a full-window chat
   system (emoji picker w/ animated Noto assets, photo + video + music
   sharing, replies, reactions, editing, forwarding, deleting, read ticks,
   voice-free clean composer) — all backed by a History API route stack so
   Back always steps one screen inside the app.
   No server URL / project id / client id is ever asked for or stored.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const { esc, ico, fmtAgo, fmtTime, fmtDate } = U;
  const AUTH = () => window.MoetifyAuth;
  const K_DB = 'moetify.social.db.v2';
  const K_UI = 'moetify.social.ui.v3';
  const K_UI_OLD = 'moetify.social.ui.v2';
  const USERNAME_RX = /^[a-z0-9_]{3,24}$/;
  const URL_RX = /^https?:\/\/\S+$/i;
  const MAX_POST = 2000;
  const MAX_COMMENT = 1000;
  const MAX_PHOTO = 1500 * 1024;            // avatar data URLs (1400px JPEG q92 ≈ 150–450 KB)
  const MAX_CHAT_IMG = 1500 * 1024;        // browser preview cap for picked chat photos
  const MAX_CHAT_VID = 5 * 1024 * 1024;   // browser preview cap for picked chat video
  const MAX_POST_MEDIA = 5 * 1024 * 1024; // browser preview cap for post media
  const PHOTO_PREFIX = 'data:image/';
  const VIDEO_PREFIX = 'data:video/';
  const NOTO_BASE = 'https://fonts.gstatic.com/s/e/notoemoji/latest/'; // animated assets (Google Noto animated emoji repo, fonts.gstatic CDN)
  const num = (n) => { n = Number(n) || 0; return n >= 1000000 ? (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(n); };
  const trim = (s) => String(s == null ? '' : s).trim();
  const shortName = (s) => trim(s).split(/\s+/)[0] || 'Listener';
  const lowEmail = (s) => String(s == null ? '' : s).trim().toLowerCase();
  const isEmail = (s) => /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(s || ''));
  const ST = window.MoetifySeedTracks || {};
  let __dbRawLen = 0;
  function LSget(k, d) { try { const r = localStorage.getItem(k); if (!r) { if (k === K_DB) __dbRawLen = 0; return d; } if (k === K_DB) __dbRawLen = r.length; const v = JSON.parse(r); return v == null ? d : v; } catch (e) { return d; } }
  function LSset(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* v2.9.4: demo seed retired. No fake people, no fake chats, no auto posts.
     Existing installs are scrubbed by scrubDemo() the next time the DB is read. */
  const LEGACY_DEMO = 's_crush';
  const OLD_SEED_IDS = [LEGACY_DEMO, 's_maya', 's_theo', 's_june', 's_ravi', 's_lena'];
  const SEED_USERS = {};
  const SEED_FOLLOWS = [];
  function scrubDemo(db) {
    if (!db) return false;
    let dirty = false;
    const dead = (id) => OLD_SEED_IDS.indexOf(String(id || '')) >= 0;
    try {
      if (db.seedUsers) for (const k of OLD_SEED_IDS) if (db.seedUsers[k]) { delete db.seedUsers[k]; dirty = true; }
    } catch (e) {}
    const bp = (db.posts || []).length;
    db.posts = (db.posts || []).filter((x) => x && !dead(x.author) && !dead(x.uid) && !/^sp_crush_/.test(String(x.id || '')));
    if (db.posts.length !== bp) dirty = true;
    for (const post of db.posts) {
      if (!post) continue;
      if (Array.isArray(post.comments)) {
        const b = post.comments.length;
        post.comments = post.comments.filter((c) => c && !dead(c.author));
        if (post.comments.length !== b) dirty = true;
      }
      if (Array.isArray(post.likes)) {
        const b = post.likes.length;
        post.likes = post.likes.filter((l) => !dead(l));
        if (post.likes.length !== b) {
          dirty = true;
          try { if (post.likeAt) OLD_SEED_IDS.forEach((id) => { if (post.likeAt[id] != null) { delete post.likeAt[id]; dirty = true; } }); } catch (e) {}
        }
      }
    }
    const bpl = (db.playlists || []).length;
    db.playlists = (db.playlists || []).filter((x) => x && !dead(x.owner) && x.id !== 'pl_crush_1' && !/^pl_crush_/.test(String(x.id || '')));
    if (db.playlists.length !== bpl) dirty = true;
    const bt = (db.threads || []).length;
    db.threads = (db.threads || []).filter((t) => t && !dead(t.a) && !dead(t.b) && String(t.id || '').indexOf('st_' + LEGACY_DEMO) !== 0);
    if (db.threads.length !== bt) dirty = true;
    const bf = (db.follows || []).length;
    db.follows = (db.follows || []).filter((f) => f && !dead(f.actor) && !dead(f.target));
    if (db.follows.length !== bf) dirty = true;
    return dirty;
  }
  /* compact track helpers (track shape used in social DB: {videoId,title,artist,artworkUrl,duration}) */
  function fromSeedTrack(key) {
    const t = ST[key];
    if (!t) return null;
    return { videoId: t.video_id, title: t.title, artist: t.artist, artworkUrl: t.thumbnail || '', duration: Math.round(Number(t.duration_sec) || 0) };
  }
  function sanitizeTrack(t) {
    if (!t) return null;
    const vid = trim(t.videoId || t.video_id || (t.id || '')).slice(0, 80);
    const title = trim(t.title).slice(0, 160);
    if (!vid || !title) return null;
    return {
      videoId: vid,
      title,
      artist: trim(t.artist || t.channel).slice(0, 120) || 'Unknown artist',
      artworkUrl: trim(t.artworkUrl || t.thumbnail || '').slice(0, 900),
      duration: Math.round(Number(t.duration || t.duration_sec) || 0),
    };
  }
  function toPlayerTrack(t) {
    return { video_id: t.videoId, title: t.title, artist: t.artist, thumbnail: t.artworkUrl || '', duration_sec: t.duration || 0, kind: 'youtube' };
  }
  function seedPlaylists() { return []; }
  /* ═══════════════════════ feed seed ═══════════════════════ */
  function seedSeedPosts() { return []; }
  /* her chat — first run only, never overwrites real conversations */
  function seedThreads(email) { return []; }
  function seedDatabase(email) {
    const t = Date.now(), D = 86400000;
    const follows = SEED_FOLLOWS.map((p, i) => ({ actor: p[0], target: p[1], at: t - (i + 2) * D }));
    return {
      version: 5, seedUsers: SEED_USERS, posts: seedSeedPosts(), follows,
      threads: seedThreads(email || ''),
      playlists: seedPlaylists(),
      chattedFor: email ? [email] : [],
      seededAt: t,
    };
  }

  /* ═══════════════════════ DB + prefs ═══════════════════════ */
  function readDB() {
    let db = LSget(K_DB, null);
    let dirty = false;
    if (!db || !Array.isArray(db.posts) || !db.seedUsers) { db = seedDatabase(''); dirty = true; }
    /* v2.9.4: demo seed retired - scrub legacy demo people and old crowd data. */
    if (Number(db.version) < 5) {
      db.version = 5; dirty = true;
      if (scrubDemo(db)) dirty = true;
      db.chattedFor = []; db.demoFollowsFor = [];
    }
    if (db.version !== 5) { db.version = 5; dirty = true; }
    if (scrubDemo(db)) dirty = true;
    if (!Array.isArray(db.follows)) db.follows = [];
    if (!Array.isArray(db.threads)) db.threads = [];
    if (!Array.isArray(db.playlists)) db.playlists = [];
    if (!Array.isArray(db.posts)) db.posts = [];
    for (const p of db.posts) {
      if (!Array.isArray(p.likes)) p.likes = [];
      if (!Array.isArray(p.comments)) p.comments = [];
      if (!Array.isArray(p.savedBy)) p.savedBy = [];
      if (!p.likeAt) p.likeAt = {};
    }
    for (const t of db.threads) {
      if (!Array.isArray(t.msgs)) t.msgs = [];
      for (const m of t.msgs) settleReceipt(m, t);
    }
    return { db, dirty };
  }
  let DB = readDB().db;
  /* v2.9.2: a full JSON.stringify + localStorage.setItem of the whole social
     DB on every mutation was the main-thread stall once the DB held real
     photos (1-4 MB -> 40-120 ms per tap, worse on a phone). Small DBs still
     write synchronously. A large DB coalesces every write into one deferred
     commit and flushes on pagehide / background so nothing is ever lost. */
  const DB_SYNC_LIMIT = 180 * 1024;
  function persist(sync) {
    if (persist.t) clearTimeout(persist.t);
    const large = __dbRawLen > DB_SYNC_LIMIT;
    const write = () => { writeDB(); persist.t = 0; };
    if (sync && !large) write();
    else persist.t = setTimeout(write, large ? (sync ? 80 : 280) : 120);
  }
  function flushPersist() {
    if (persist.t) { clearTimeout(persist.t); persist.t = 0; writeDB(); }
  }
  let __storageToastAt = 0;
  function writeDB() {
    try {
      const raw = JSON.stringify(DB);
      __dbRawLen = raw.length;
      localStorage.setItem(K_DB, raw);
    } catch (e) {
      /* v3.1.4: media bytes belong in the IndexedDB vault, not localStorage.
         If a write still overflows, reclaim rebuildable profile backups and
         retry once instead of spamming the toast on every autosave. */
      let saved = false;
      try {
        const raw = JSON.stringify(DB);
        const doomed = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf('moetify.auth.profilebackup.v1.') === 0) doomed.push(k);
        }
        doomed.forEach((k) => { try { localStorage.removeItem(k); } catch (er) {} });
        localStorage.setItem(K_DB, raw);
        __dbRawLen = raw.length;
        saved = true;
      } catch (e2) {}
      if (!saved) {
        const now = Date.now();
        if (now - __storageToastAt > 10000) {
          __storageToastAt = now;
          try { toast('Device storage is full — free up some space and try again', 'alert'); } catch (e3) {}
        }
      }
    }
    try { if (window.MoetifyCloud && MoetifyCloud.onLocalChange) MoetifyCloud.onLocalChange(); } catch (e) {}
  }
  let __mediaVaulted = false;
  function vaultDBSocialMedia() {
    if (__mediaVaulted) return;
    __mediaVaulted = true;
    let dirty = false;
    try {
      for (const p of DB.posts || []) {
        if (!p) continue;
        if (/^data:/i.test(String(p.photo || ''))) { const r = vaultMedia(p.photo); if (r !== p.photo) { p.photo = r; dirty = true; } }
        if (/^data:/i.test(String(p.video || ''))) { const r = vaultMedia(p.video); if (r !== p.video) { p.video = r; dirty = true; } }
      }
      for (const t of DB.threads || []) for (const m of (t && t.msgs) || []) {
        if (!m || !m.media || !m.media.url) continue;
        if (/^data:/i.test(String(m.media.url))) { const r = vaultMedia(m.media.url); if (r !== m.media.url) { m.media.url = r; dirty = true; } }
      }
    } catch (e) {}
    if (dirty) { try { persist(false); } catch (e) {} }
  }
  try {
    window.addEventListener('pagehide', () => { try { flushPersist(); } catch (e) {} });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { try { flushPersist(); } catch (e) {} } });
  } catch (e) {}
  try { setTimeout(() => { try { vaultDBSocialMedia(); } catch (e) {} }, 0); } catch (e) {}
  /* read receipts survive reload: anything sent > 6s ago was delivered (and seen) */
  function settleReceipt(m, t) {
    if (!m || !m.from) return;
    const me = '';
    /* receipts are normalized lazily in armFromDB() because myEmail needs the session */
  }
  function normalizeReceipts() {
    /* v2.8.3: ticks reflect real delivery/read receipts only. The old
       age-based auto "seen" stamp (sent+2.6s) marked messages seen before the
       other person ever opened the chat; strip those fabricated stamps once. */
    const me = myEmail(); if (!me) return;
    for (const t of DB.threads) for (const m of t.msgs) {
      if (m.from !== me) continue;
      const at = m.at || 0;
      if (m.deliveredAt && at && m.deliveredAt - at === 800) { delete m.deliveredAt; }
      if (m.seenAt && at && (m.seenAt - at === 2600 || m.seenAt - at === 2600 + 40)) { delete m.seenAt; }
    }
  }

  const prefsDefault = () => ({ readAt: {}, seenAt: 0, recents: [], trackSearch: '', pickerCat: 'smileys', playlistView: 'compact', profPlaylistView: 'list', exploreView: { mutuals: 'grid', following: 'grid', sugg: 'grid' }, artView: 'grid', connView: 'grid', exploreViewV2: 1, blocks: [], muted: {}, nick: {}, pinned: {}, draftPreview: true });
  /* v2.7: per-chat mute flag + custom chat name (3-dot menu → Mute / Edit name) */
  function threadMuted(tid) { return !!(prefs.muted && prefs.muted[tid]); }
  function threadNick(tid) { return (prefs.nick && String(prefs.nick[tid] || '').trim()) || ''; }
  /* v2.8.2: pin a chat/user to the top of Chats — quick toggle in chat options */
  function threadPinned(tid) { return !!(prefs.pinned && prefs.pinned[tid]); }
  function setThreadPinned(tid, on) {
    if (!prefs.pinned || typeof prefs.pinned !== 'object') prefs.pinned = {};
    if (on) prefs.pinned[tid] = Date.now(); else delete prefs.pinned[tid];
    savePrefs();
  }
  function peerDisplayName(t, peer) { return threadNick(t && t.id) || (peer && peer.name) || 'Listener'; }
  let prefs = (() => {
    const cur = LSget(K_UI, null) || LSget(K_UI_OLD, null) || {};
    const p = Object.assign(prefsDefault(), cur || {});
    if (!Array.isArray(p.recents)) p.recents = [];
    if (!Array.isArray(p.blocks)) p.blocks = [];
    p.blocks = p.blocks.map(lowEmail).filter(Boolean);
    if (!p.readAt || typeof p.readAt !== 'object') p.readAt = {};
    if (!p.pinned || typeof p.pinned !== 'object' || Array.isArray(p.pinned)) p.pinned = {};
    /* v2.8.12: profile "Your playlists" defaults to list; grid is opt-in. */
    p.profPlaylistView = p.profPlaylistView === 'grid' ? 'grid' : 'list';
    /* v3.1.4: Explore sections + followed artists default to grid; list is the
       opt-in toggle. Older saved prefs migrate once to the new default. */
    if (p.exploreViewV2 !== 1) {
      /* one-time migration: anything saved before 3.1.4 carried the old list
         defaults — reset to grid so the new default actually shows up. */
      p.exploreView = { mutuals: 'grid', following: 'grid', sugg: 'grid' };
      p.artView = 'grid';
      p.connView = 'grid';
      p.exploreViewV2 = 1;
      try { LSset(K_UI, p); } catch (e) {}
    } else {
      const ev = p.exploreView && typeof p.exploreView === 'object' ? p.exploreView : {};
      p.exploreView = {
        mutuals: ev.mutuals === 'list' ? 'list' : 'grid',
        following: ev.following === 'list' ? 'list' : 'grid',
        sugg: ev.sugg === 'list' ? 'list' : 'grid',
      };
      p.artView = p.artView === 'list' ? 'list' : 'grid';
      /* v3.1.4: Followers + Following people lists default to grid; list opt-in */
      p.connView = p.connView === 'list' ? 'list' : 'grid';
    }
    return p;
  })();
  function savePrefs() { LSset(K_UI, prefs); }


  /* ═══════════════════════ identity helpers ═══════════════════════ */
  function session() { try { return AUTH().session(); } catch (e) { return null; } }
  function signedIn() { try { return AUTH().isSignedIn(); } catch (e) { return false; } }
  function myEmail() { const s = session(); return s && s.email ? lowEmail(s.email) : ''; }
  /* v3.1.6: notification seen-time survives re-login per account (device-local) */
  function seenStorageKey() { const e = myEmail(); return e ? 'moetify.social.seenAt.' + e : ''; }
  function savedSeenAt() { try { const k = seenStorageKey(); return k ? (Number(localStorage.getItem(k)) || 0) : 0; } catch (e) { return 0; } }
  function rememberSeenAt(ts) {
    const t = Number(ts) || Date.now();
    prefs.seenAt = Math.max(Number(prefs.seenAt) || 0, t);
    try { UI.seenAt = prefs.seenAt; } catch (e) {}
    try { savePrefs(); } catch (e) {}
    try { const k = seenStorageKey(); if (k) localStorage.setItem(k, String(prefs.seenAt)); } catch (e) {}
  }
  function myUser() { try { return AUTH().user() || null; } catch (e) { return null; } }
  function myId() { const u = myUser(); return u ? String(u.id || lowEmail(u.email)) : ''; }
  function myName() { const u = myUser(); return u ? (u.name || String(u.email || '').split('@')[0] || 'Listener') : 'Listener'; }
  function localUsers() { let o = {}; try { o = AUTH().users() || {}; } catch (e) {} return o; }
  /* v2.8.9: userOf() runs for every post/comment/message on every paint.
     Index the in-memory users store once per object identity instead of
     scanning every key each call (misses from in-place merges fall back). */
  let _uIndexSrc = null, _uIndex = null;
  function userIndex(users) {
    if (_uIndexSrc === users && _uIndex) return _uIndex;
    const m = {};
    for (const k of Object.keys(users || {})) {
      const u = users[k]; if (!u || typeof u !== 'object') continue;
      m[k.toLowerCase()] = k;
      if (u.id != null) m[String(u.id).toLowerCase()] = k;
      if (u.email) m[lowEmail(u.email)] = k;
    }
    _uIndexSrc = users; _uIndex = m;
    return m;
  }

  function userOf(id) {
    if (!id) return null;
    const key = String(id);
    let hit = null;
    if (DB.seedUsers[key]) hit = DB.seedUsers[key];
    else {
      const users = localUsers();
      const kl = key.toLowerCase();
      const idx = userIndex(users);
      const sk = users[key] ? key : idx[kl];
      if (sk && users[sk] && typeof users[sk] === 'object') {
        const u = users[sk];
        if (lowEmail(u.email) === kl || String(u.id).toLowerCase() === kl || sk.toLowerCase() === kl) hit = u;
      }
      if (!hit) {
        /* index can be stale after an in-place cloud merge delete/replace */
        _uIndexSrc = null; _uIndex = null;
        for (const k of Object.keys(users)) {
          const u = users[k];
          if (u && (lowEmail(u.email) === kl || String(u.id).toLowerCase() === kl)) { hit = u; break; }
        }
      }
    }
    if (hit && window.Admin && Admin.decorate) { try { return Admin.decorate(hit); } catch (e) {} }
    return hit;
  }
  /* v2.8.1: sender cards learned from incoming notifications/threads, used
     only when the full profile has not synced to this device yet */
  const PEER_HINT_KEY = 'moetify.social.peerhints.v1';
  let peerHintsCache = null;
  function peerHints() {
    if (peerHintsCache) return peerHintsCache;
    try { peerHintsCache = JSON.parse(localStorage.getItem(PEER_HINT_KEY) || '{}') || {}; } catch (e) { peerHintsCache = {}; }
    return peerHintsCache;
  }
  function rememberPeer(peer, name, avatar) {
    const pe = lowEmail(peer || '');
    const nm = String(name || '').trim().slice(0, 60);
    const av = String(avatar || '').trim();
    const okAv = /^https?:\/\//i.test(av) || (/^data:image\//i.test(av) && av.length <= 420000);
    if (!pe || pe.indexOf('@') < 0 || (!nm && !okAv)) return;
    const hints = peerHints();
    const cur = hints[pe] || {};
    const next = { name: nm || cur.name || '', avatar: okAv ? av : (cur.avatar || ''), at: Date.now() };
    if (cur.name === next.name && cur.avatar === next.avatar) return;
    hints[pe] = next;
    try {
      const keys = Object.keys(hints);
      if (keys.length > 120) keys.sort((a, b) => (hints[a].at || 0) - (hints[b].at || 0)).slice(0, keys.length - 120).forEach((k) => delete hints[k]);
      localStorage.setItem(PEER_HINT_KEY, JSON.stringify(hints));
    } catch (e) {}
  }
  function hintFor(id) {
    const hints = peerHints();
    const k = String(id || '').toLowerCase();
    return hints[k] || hints[lowEmail(k)] || null;
  }
  function displayUser(id) {
    const u = userOf(id);
    if (u) return u;
    const h = hintFor(id);
    const raw = String(id || '').split('@')[0] || 'Listener';
    return {
      id: String(id || ''), name: (h && h.name) || raw.replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      username: '', avatar: (h && h.avatar) || '', seed: false, fallback: true,
    };
  }

  /* ── v2.5.9: real block list + real private accounts ───────────────
     Blocked people vanish from feed, explore, search, comments and chats;
     blocking also drops follows both ways. A private account is hidden
     from everyone: not listed anywhere, its profile is locked and its
     posts/comments/playlists are not shown to other listeners. */
  function userKeys(id) {
    const u = userOf(id);
    const keys = [];
    const add = (v) => {
      v = String(v || '').toLowerCase().replace(/^@+/, '');
      if (v && keys.indexOf(v) < 0) keys.push(v);
    };
    add(id);
    if (u) { add(u.id); add(u.email); add(u.username); }
    return keys;
  }
  function blockKeyOf(id) {
    const u = userOf(id);
    const em = u && u.email ? lowEmail(u.email) : '';
    if (em) return em;
    const keys = userKeys(id);
    return keys.length ? keys[0] : '';
  }
  function isBlocked(id) {
    const keys = userKeys(id);
    if (!keys.length || !prefs.blocks.length) return false;
    for (let i = 0; i < keys.length; i++) if (prefs.blocks.indexOf(keys[i]) >= 0) return true;
    return false;
  }
  /* v2.8.12: the one Owner account - creator email + owner badge. Only this
     account can see private profiles (posts, playlists, last played,
     followers/following and chats). Developer/verified badges don't count. */
  function viewerIsOwner() {
    try {
      const em = myEmail();
      if (!em || em !== creatorEmail()) return false;
      const me = myUser() || {};
      const u = (window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user()) || {};
      const users = localUsers();
      const row = (users[em] || users[em.toLowerCase()] || {});
      return !!(me.owner || u.owner || row.owner);
    } catch (e) { return false; }
  }
  /* v2.8.12: a private account is invisible to everyone except its own
     account and the single Owner account. */
  function canSeePrivate(u) {
    if (!u || !u.privateAccount || u.seed) return true;
    if (isMe(u.id) || isMe(u.email || '') || lowEmail(u.email || '') === myEmail()) return true;
    return viewerIsOwner();
  }
  function privateHidden(u) {
    return !canSeePrivate(u);
  }
  /* v2.8.10: private accounts never leak into lists, search, chats, follow
     suggestions, followers lists or live listening/status rows. */
  function privateByKey(idOrEmail) {
    if (!idOrEmail) return false;
    if (isMe(idOrEmail)) return false;
    const u = userOf(idOrEmail);
    return !!(u && privateHidden(u));
  }
  function isPrivateOther(id) {
    if (isMe(id)) return false;
    const u = userOf(id);
    if (!u || !u.privateAccount || u.seed) return false;
    return !canSeePrivate(u);
  }
  function hiddenAuthor(author) {
    if (privateByKey(author)) return true;
    const u = userOf(author);
    if (isBlocked(author)) return true;
    if (privateHidden(u)) return true;
    return false;
  }

  /* ── v2.5.2: verified / owner / developer badges ───────────────────
     A secret code pasted in Social settings stamps these flags on the
     signed-in account. They sync through the cloud user record so other
     listeners see the badge next to the name and the status pills on the
     profile. */
  const SECRET_CODES = [
    { rx: /^(?:MOETIFY[-_ ]?)?OWNER[-_ ]?6767$/, flags: { owner: true, verified: true } },
    { rx: /^(?:MOETIFY[-_ ]?)?(?:DEV|DEVELOPER)[-_ ]?6767$/, flags: { developer: true, verified: true } },
    { rx: /^(?:MOETIFY[-_ ]?)?VERIFIED[-_ ]?6767$/, flags: { verified: true } },
    { rx: /^(?:MOETIFY[-_ ]?)?CREATOR[-_ ]?6767$/, flags: { owner: true, developer: true, verified: true } },
  ];
  function parseSecretCode(raw) {
    const c = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!c) return null;
    for (const s of SECRET_CODES) if (s.rx.test(c)) return Object.assign({}, s.flags);
    return null;
  }
  function creatorEmail() { try { return String(window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com').trim().toLowerCase(); } catch (e) { return 'mohit4625b@gmail.com'; } }
  function userBadges(u) {
    if (!u) return { verified: false, owner: false, developer: false };
    /* v2.8.6: single Owner — only the creator account can wear the crown */
    const em = lowEmail(u.email || (String(u.id || '').indexOf('@') > 0 ? u.id : ''));
    const isCreator = !!em && em === creatorEmail();
    const owner = isCreator && !!u.owner && !!u.verified;
    return { verified: !!u.verified || owner, owner, developer: !!u.developer && !!u.verified };
  }
  function hasAnyBadge(u) {
    const b = userBadges(u);
    if (b.verified || b.owner || b.developer) return true;
    try { return !!(window.Admin && Admin.decorate && (Admin.decorate(u).admBadges || []).length); } catch (e) { return false; }
  }
  const VERIFIED_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 1.6l2.6 1.9 3.2-.2 1 3.1 2.7 1.7-.9 3.1.9 3.1-2.7 1.7-1 3.1-3.2-.2L12 22.4l-2.6-1.9-3.2.2-1-3.1-2.7-1.7.9-3.1-.9-3.1 2.7-1.7 1-3.1 3.2.2L12 1.6z"/><path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#0b0b0f" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /* v2.8.2: "Pink Verified" is an optional admin-awarded badge stored in
     admin/users/<key>/badges/pink. It never replaces the blue verified tick. */
  function hasPinkBadge(u) {
    if (!u) return false;
    try {
      if (Array.isArray(u.admBadges)) return u.admBadges.indexOf('pink') >= 0;
      if (u.badges && u.badges.pink) return true;
      if (window.Admin && Admin.decorate) {
        const d = Admin.decorate(u);
        if (d && d.badges && d.badges.pink) return true;
        return !!(d && Array.isArray(d.admBadges) && d.admBadges.indexOf('pink') >= 0);
      }
    } catch (e) {}
    return false;
  }
  /* compact seal placed right after a display name */
  function badgeSeal(u, extraCls) {
    /* v2.8.2: blue verified tick; owner gold / developer indigo; the optional
       "Pink Verified" award adds a pink tick alongside (or on its own). */
    const b = userBadges(u);
    const pink = hasPinkBadge(u);
    const base = (b.verified || b.owner || b.developer);
    if (!base && !pink) return '';
    const cls = extraCls ? ' ' + extraCls : '';
    if (!base) return `<span class="s2-vbadge pink${cls}" title="Pink Verified" aria-label="Pink Verified" role="img">${VERIFIED_SVG}</span>`;
    const role = b.owner ? 'owner' : (b.developer ? 'developer' : 'verified');
    const title = b.owner ? 'Owner - verified' : (b.developer ? 'Developer - verified' : 'Verified');
    return `<span class="s2-vbadge ${role}${cls}" title="${title}" aria-label="${title}" role="img">${VERIFIED_SVG}</span>`
      + (pink ? `<span class="s2-vbadge pink${cls}" title="Pink Verified" aria-label="Pink Verified" role="img">${VERIFIED_SVG}</span>` : '');
  }
  /* role pills shown on profile headers and settings */
  function badgePills(u, extraCls) {
    const b = userBadges(u);
    const pink = hasPinkBadge(u);
    let extras = [];
    try {
      let d = u;
      if (window.Admin && Admin.decorate) d = Admin.decorate(u) || u;
      if (Array.isArray(d && d.admBadges)) extras = d.admBadges;
    } catch (e) {}
    if (!b.verified && !b.owner && !b.developer && !pink && !extras.length) return '';
    const pills = [];
    const CROWN = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M3 7.2l4.6 4L12 5l4.4 6.2 4.6-4L19 18.4H5z" fill="currentColor"/></svg>';
    const CODE = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/></svg>';
    if (b.verified) pills.push(`<span class="s2-bpill verified">${VERIFIED_SVG}<span>Verified</span></span>`);
    if (b.owner) pills.push(`<span class="s2-bpill owner">${CROWN}<span>Owner</span></span>`);
    if (b.developer) pills.push(`<span class="s2-bpill developer">${CODE}<span>Developer</span></span>`);
    if (pink) pills.push(`<span class="s2-bpill pink">${VERIFIED_SVG}<span>Pink Verified</span></span>`);
    const EXTRA_LB = { creator: 'Creator', vip: 'VIP', staff: 'Staff', founding: 'Founding Member', og: 'OG Listener' };
    extras.forEach((x) => {
      if (typeof x === 'string') {
        if (x === 'pink') return; /* pink has its own seal/pill */
        pills.push(`<span class="s2-bpill adm-adm-${esc(x)}">${esc(EXTRA_LB[x] || x)}</span>`);
      } else if (x && x.label) {
        const icon = x.icon ? esc(String(x.icon)) + ' ' : '';
        pills.push(`<span class="s2-bpill adm-custom" title="${esc(x.label)}">${icon}${esc(String(x.label))}</span>`);
      }
    });
    return `<span class="s2-bpills${extraCls ? ' ' + extraCls : ''}">${pills.join('')}</span>`;
  }
  function applySecretCode(raw) {
    const flags = parseSecretCode(raw);
    if (!flags) return null;
    if (flags.owner && lowEmail(myEmail()) !== creatorEmail()) {
      /* v2.8.6: owner code only works on the creator account */
      flags.owner = false;
      if (!flags.developer && !flags.verified) return flags;
    }
    const me = myUser() || {};
    try {
      AUTH().saveUser(Object.assign({}, flags));
    } catch (e) {}
    try { AUTH().setProfilePref && AUTH().setProfilePref('badges', Object.assign({}, userBadges(me), flags)); } catch (e) {}
    if (flags.owner && window.V161 && typeof V161.importOwnerCode === 'function') {
      try { V161.importOwnerCode('MOETIFY-OWNER-6767'); } catch (e) {}
    }
    return flags;
  }
  function isMe(idOrEmail) {
    if (!idOrEmail) return false;
    const k = String(idOrEmail).toLowerCase();
    if (k === lowEmail(myEmail()) || k === String(myId()).toLowerCase()) return true;
    const u = userOf(idOrEmail);
    return !!(u && !u.seed && lowEmail(u.email) === myEmail());
  }
  function userIdOf(idOrEmail) {
    const u = userOf(idOrEmail);
    if (u) return String(u.id || lowEmail(u.email));
    const k = String(idOrEmail || '');
    if (k.indexOf('@') >= 0) return lowEmail(k);
    return k;
  }
  function initialsOf(u) {
    const src = String((u && (u.name || u.username || u.email)) || 'M').trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length > 1) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return (src.slice(0, 2) || 'M').toUpperCase();
  }
  /* v2.9.4: profile photos live in the IndexedDB vault behind moetify-media: refs */
  function mediaRes(v) { try { const A = AUTH(); return A && A.mediaResolve ? A.mediaResolve(v) : v; } catch (e) { return v; } }
  function safeAvUrl(u) {
    const rawAv = u && u.avatar;
    const a = String(mediaRes(rawAv) || '').trim();
    if (!a) return '';
    if (/^data:image\//i.test(a)) return a;
    if (/^https?:\/\//i.test(a)) return a;
    if (/^file:\/\//i.test(a)) return a;
    /* v2.5.4: bundled local portraits (e.g. assets/crush.jpg) */
    if (/^assets\/[A-Za-z0-9._-]+$/i.test(a)) return a;
    return '';
  }
  const AVATAR_STYLES = 16;
  const COVER_STYLES = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9'];
  /* v3.0.1: full-profile animated banner themes every listener can pick in Edit profile */
  const BANNERS = [
    { key: 'aurora', name: 'Aurora' }, { key: 'neonwave', name: 'Neon Wave' }, { key: 'sunburst', name: 'Sunburst' },
    { key: 'galaxy', name: 'Galaxy' }, { key: 'embers', name: 'Embers' }, { key: 'ocean', name: 'Ocean' },
    { key: 'sakura', name: 'Sakura' }, { key: 'cyber', name: 'Cyber' }, { key: 'gold', name: 'Gold' },
    { key: 'prism', name: 'Prism' }, { key: 'storm', name: 'Storm' }, { key: 'hologram', name: 'Hologram' },
    { key: 'velour', name: 'Velour' }, { key: 'matrix', name: 'Matrix' }, { key: 'frost', name: 'Frost' },
    { key: 'lava', name: 'Lava' },
    /* v3.1.2: glossy black + classic silver shine banners */
    { key: 'blackshine', name: 'Black Shine' }, { key: 'classicshine', name: 'Classic Shine' },
  ];
  /* v3.1.2: shiny covers (cover section) — glossy sweep on top of each palette */
  const SHINE_COVERS = [
    { key: 'g10', name: 'Obsidian Shine' }, { key: 'g11', name: 'Gold Shine' },
    { key: 'g12', name: 'Chrome Shine' }, { key: 'g13', name: 'Rose Shine' },
  ];
  const COVER_RX = /^g(?:[1-9]|1[0-3])$/;
  const BANNER_KEYS = BANNERS.map((b) => b.key);
  function bannerOf(u) { const k = String((u && u.bannerTheme) || ''); return BANNER_KEYS.indexOf(k) >= 0 ? k : ''; }
  function presetCls(u) {
    const p = u && u.avatarPreset;
    return Number.isInteger(p) && p >= 0 && p < AVATAR_STYLES ? 'p' + p : 'p' + (Math.abs(hash32(String((u && (u.id || u.name)) || 'm'))) % AVATAR_STYLES);
  }
  function hash32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; }
  function avHtml(u, size, extraCls) {
    if (!u) u = { id: 'anon', name: 'Listener' };
    const url = safeAvUrl(u);
    const cls = 'u-av s2-av ' + (size || 'md') + (url ? ' has-img' : ' ' + presetCls(u)) + (extraCls ? ' ' + extraCls : '');
    return `<span class="${cls}"><span class="u-av-bg"></span>${url ? `<img src="${esc(srcFor(url))}" alt="" decoding="async" fetchpriority="high" onerror="this.remove()">` : ''}<b>${esc(initialsOf(u))}</b></span>`;
  }
  /* v2.3: the silver waveform ring is only drawn while the person is
     actually listening / playing right now — never as decoration. */
  function avLiveHtml(u, size, extraCls, forceLive) {
    if (!u) return avHtml(u, size, extraCls);
    const live = forceLive === true ? true : !!listeningFor(u.id);
    if (!live) return avHtml(u, size, extraCls);
    return `<span class="av-live">${avHtml(u, size, extraCls)}<span class="av-eq" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
  }
  function coverCls(u) {
    const c = u && COVER_RX.test(String(u.cover || '')) ? u.cover : '';
    if (c) return 'ms-cover ' + c;
    return 'ms-cover g' + (1 + (Math.abs(hash32(String((u && (u.id || u.username || u.name)) || 'c'))) % COVER_STYLES.length));
  }
  /* v3.1.4: chat/post media bytes live in the IndexedDB vault; DB keeps only
     a compact 'moetify-soc:<id>' ref. Empty string = bytes still loading from
     IDB — the 'moetify:media' event repaints open views when they arrive. */
  function socRes(u) { try { const A = AUTH(); return A && A.socResolve ? A.socResolve(u) : u; } catch (e) { return u; } }
  function vaultMedia(u) {
    const s = String(u || '');
    if (!/^data:/i.test(s) || s.length <= 2048) return s;
    try { const A = AUTH(); return A && A.socRef ? A.socRef(s) : s; } catch (e) { return s; }
  }
  function imageSrc(url) {
    let s = String(url || '').trim();
    if (s.indexOf('moetify-media:') === 0) s = String(mediaRes(s) || '').trim();
    else if (s.indexOf('moetify-soc:') === 0) s = String(socRes(s) || '').trim();
    if (!s) return '';
    if (/^assets\/[A-Za-z0-9._-]+$/i.test(s)) return s;
    if (/^(data:image\/|file:\/\/|blob:|https?:\/\/)/i.test(s)) {
      if (/^https?:\/\//i.test(s) && !/^(https?:)?\/\//i.test(s)) return U.artUrl(s, 500);
      return s;
    }
    return '';
  }
  /* v2.9.2: never write base64 data URLs straight into the DOM. A picked
     photo / avatar is 100-300 KB of text; putting that in every <img src>
     made each repaint re-parse megabytes of HTML and re-decode the image
     (the feed / chat / profile freeze with real media). Each data URL is
     decoded once into a Blob and rendered through a short blob: URL the
     browser can cache across innerHTML swaps. The stored value in DB is
     never touched - cloud, save-image and export still see the data URL. */
  const __srcBlobs = new Map();
  function srcFor(url) {
    const raw = String(url || '');
    const s = raw.indexOf('moetify-soc:') === 0 ? String(socRes(raw) || '') : raw;
    if (!/^data:image\//i.test(s)) return s;
    const k = s.length + '|' + s.slice(0, 48) + '|' + s.slice(-48);
    const hit = __srcBlobs.get(k);
    if (hit && hit.u === s) return hit.b;
    try {
      const comma = s.indexOf(',');
      if (comma < 0) return s;
      const head = s.slice(5, comma);
      const mime = (head.split(';')[0] || 'image/jpeg').trim() || 'image/jpeg';
      const body = s.slice(comma + 1);
      let bytes;
      if (/;base64/i.test(head)) {
        const bin = atob(body);
        bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      } else {
        bytes = new TextEncoder().encode(decodeURIComponent(body));
      }
      if (typeof URL === 'undefined' || !URL.createObjectURL) return s;
      const b = URL.createObjectURL(new Blob([bytes], { type: mime }));
      if (__srcBlobs.size > 240) { try { const first = __srcBlobs.keys().next().value; __srcBlobs.delete(first); } catch (e) {} }
      __srcBlobs.set(k, { u: s, b });
      return b;
    } catch (e) { return s; }
  }
  function rich(text) {
    return esc(String(text == null ? '' : text))
      .replace(/\n/g, '<br>')
      .replace(/(^|[\s(])(#[A-Za-z0-9_\u00C0-\u024F]+)/g, '$1<span class="ms-tag">$2</span>')
      .replace(/(^|[\s(])(@[A-Za-z0-9_]{2,24})/g, '$1<span class="ms-tag">$2</span>');
  }

  /* ═══════════════════════ mutations / queries ═══════════════════════ */
  /* Admin pins live in admin/settings.pinned; pinned posts float above the
     regular newest-first feed, ties broken by newest first. */
  function adminPins() { try { return (window.AdminCloud && AdminCloud.settings && AdminCloud.settings().pinned) || {}; } catch (e) { return {}; } }
  function isPinned(post) { const id = post && post.id != null ? String(post.id) : ''; return !!(id && adminPins()[id]); }
  function adminTag(postId) { try { const t = (window.AdminCloud && AdminCloud.settings && AdminCloud.settings().postTags) || {}; return t[String(postId)] || null; } catch (e) { return null; } }
  function allPosts() {
    const pins = adminPins();
    return DB.posts.filter((p) => p && !hiddenAuthor(p.author)).sort((a, b) => {
      const pa = pins[String(a.id)] ? 1 : 0, pb = pins[String(b.id)] ? 1 : 0;
      if (pa !== pb) return pb - pa;
      if (pa && pb) return (pins[String(b.id)] || 0) - (pins[String(a.id)] || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }
  function postById(id) { return DB.posts.find((p) => p.id === id) || null; }
  /* v2.8.9: filter DB.posts once for this author instead of sorting the whole
     feed on every profile / stats call (profile open used to sort twice). */
  function postsBy(uidv) {
    const k = String(uidv || '').toLowerCase();
    const u = userOf(uidv);
    const email = u && u.email ? lowEmail(u.email) : (String(uidv || '').indexOf('@') >= 0 ? k : '');
    const pins = adminPins();
    const out = [];
    for (const p of DB.posts || []) {
      if (!p || !p.author || hiddenAuthor(p.author)) continue;
      const a = String(p.author).toLowerCase();
      if (a === k || (email && a === email)) out.push(p);
    }
    return out.sort((a, b) => {
      const pa = pins[String(a.id)] || 0, pb = pins[String(b.id)] || 0;
      if (pa !== pb) return pb - pa;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }
  function commentsOf(postId) { const p = postById(postId); return p ? p.comments.filter((c) => c && !hiddenAuthor(c.author)).sort((a, b) => a.createdAt - b.createdAt) : []; }
  function likeCount(p) { return p && p.likes ? p.likes.length : 0; }
  /* v3.0.1: admin can pin a post's visible like / comment counts */
  function shownLikes(p) {
    const n = likeCount(p);
    return p && p.statLikes != null && isFinite(Number(p.statLikes)) ? Math.max(n, Number(p.statLikes)) : n;
  }
  function shownComments(p) {
    const n = (p && Array.isArray(p.comments)) ? p.comments.length : 0;
    return p && p.statComments != null && isFinite(Number(p.statComments)) ? Math.max(n, Number(p.statComments)) : n;
  }
  function likedByMe(p) { return !!(p && p.likes && myEmail() && p.likes.map(lowEmail).indexOf(myEmail()) >= 0); }
  function savedByMe(p) { return !!(p && p.savedBy && myEmail() && p.savedBy.map(lowEmail).indexOf(myEmail()) >= 0); }
  /* v2.8.5: follow edges are stored as emails, ids or handles depending on
     when/where they were created. Match every alias of an account so the
     "Follow / Follow back / Following" state and follower counts are exact. */
  function followKeysOf(id) {
    const keys = [];
    const add = (v) => {
      v = String(v || '').trim().toLowerCase().replace(/^@+/, '');
      if (v && keys.indexOf(v) < 0) keys.push(v);
    };
    add(id);
    const u = userOf(id);
    if (u) {
      add(u.id); add(u.email); add(u.username);
      if (u.email && String(u.email).indexOf('@') > 0) add(String(u.email).split('@')[0]);
    }
    if (String(id || '').indexOf('@') > 0) add(String(id).split('@')[0]);
    return keys;
  }
  function fkeyMatch(val, keys) { return keys.indexOf(String(val || '').trim().toLowerCase()) >= 0; }
  function isFollowing(targetId) {
    const me = myEmail(); if (!me) return false;
    const tks = followKeysOf(targetId);
    return DB.follows.some((f) => f && fkeyMatch(f.actor, [me]) && fkeyMatch(f.target, tks));
  }
  /* v3.0.1: followed artists live beside follows in the on-device DB.
     [{ name, thumb, id, at }] — keyed by lowercased artist name. */
  function followedArtistList() {
    if (!Array.isArray(DB.followedArtists)) DB.followedArtists = [];
    return DB.followedArtists;
  }
  function artistNameKey(name) { return String(name || '').trim().toLowerCase(); }
  function isFollowingArtist(name) {
    const k = artistNameKey(name);
    return !!k && followedArtistList().some((a) => a && artistNameKey(a.name) === k);
  }
  /* v3.1.9: deterministic setter shared with the artist page (Views.openArtist),
     so following from the artist info screen lands in Social's followed list
     too instead of living only in the Library 'subs' store. */
  function setArtistFollow(name, thumb, id, on) {
    const n = String(name || '').trim();
    if (!n) return false;
    const k = artistNameKey(n);
    const list = followedArtistList();
    const i = list.findIndex((a) => a && artistNameKey(a.name) === k);
    const want = on !== false;
    const cleanThumb = isRealArtistPic(thumb) ? String(thumb) : '';
    if (want && i < 0) list.push({ name: n, thumb: cleanThumb, id: String(id || ''), at: Date.now() });
    else if (!want && i >= 0) list.splice(i, 1);
    else if (want && i >= 0) {
      if (cleanThumb && !isRealArtistPic(list[i].thumb)) list[i].thumb = cleanThumb;
      if (id && !list[i].id) list[i].id = String(id);
      syncFollowedArtistsToProfile();
      return true;
    }
    persist(); changed();
    syncFollowedArtistsToProfile();
    return want;
  }
  /* v3.1.17: followed artists travel with the listener's profile so other
     people can see them on this user's Following page. */
  function syncFollowedArtistsToProfile() {
    try {
      const A = AUTH();
      if (!A || typeof A.saveUser !== 'function' || !signedIn()) return;
      const list = followedArtistList().slice().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 80).map((a) => ({
        name: String(a.name || '').slice(0, 70),
        thumb: isRealArtistPic(a.thumb) ? String(a.thumb) : '',
        id: String(a.id || '').slice(0, 60),
        at: Number(a.at) || 0,
      }));
      A.saveUser({ followedArtists: list });
    } catch (e) {}
  }
  /* boot: if the signed-in profile already carries followed artists that this
     device has not cached (fresh install / second device), merge them in. */
  function mergeProfileFollowedArtists() {
    try {
      const u = myUser(); if (!u || !Array.isArray(u.followedArtists) || !u.followedArtists.length) return;
      const list = followedArtistList(); let ch = false;
      u.followedArtists.forEach((a) => {
        if (!a || !a.name) return;
        const k = artistNameKey(a.name);
        if (list.some((x) => x && artistNameKey(x.name) === k)) return;
        list.push({ name: String(a.name), thumb: isRealArtistPic(a.thumb) ? String(a.thumb) : '', id: String(a.id || ''), at: Number(a.at) || Date.now() });
        ch = true;
      });
      if (ch) persist();
    } catch (e) {}
  }
  function toggleArtistFollow(name, thumb, id) {
    const n = String(name || '').trim();
    if (!n) return;
    const on = !isFollowingArtist(n);
    setArtistFollow(n, thumb, id, on);
    if (on) { toast('Following ' + n, 'check'); haptic(8); } else toast('Unfollowed ' + n, 'user');
  }
  /* v3.1.3: built-in global artist directory — every country gets seats at the
     table, not just whatever happened to show up in the last Home feed refresh.
     Country labels also feed the Followed artists country chips. */
  const ARTIST_SEEDS = [
    ['Taylor Swift', 'United States'], ['The Weeknd', 'Canada'], ['Drake', 'Canada'], ['Billie Eilish', 'United States'],
    ['Ariana Grande', 'United States'], ['Bruno Mars', 'United States'], ['Beyonce', 'United States'], ['Rihanna', 'Barbados'],
    ['Eminem', 'United States'], ['Post Malone', 'United States'], ['Kendrick Lamar', 'United States'], ['SZA', 'United States'],
    ['Doja Cat', 'United States'], ['Olivia Rodrigo', 'United States'], ['Lady Gaga', 'United States'], ['Katy Perry', 'United States'],
    ['Michael Jackson', 'United States'], ['Elvis Presley', 'United States'], ['Mariah Carey', 'United States'], ['Charlie Puth', 'United States'],
    ['Imagine Dragons', 'United States'], ['Maroon 5', 'United States'], ['Linkin Park', 'United States'], ['Metallica', 'United States'],
    ['OneRepublic', 'United States'], ['Selena Gomez', 'United States'], ['Miley Cyrus', 'United States'], ['Justin Timberlake', 'United States'],
    ['Alicia Keys', 'United States'], ['John Legend', 'United States'], ['Usher', 'United States'], ['Chris Brown', 'United States'],
    ['Lana Del Rey', 'United States'], ['Halsey', 'United States'], ['Kesha', 'United States'], ['Pitbull', 'United States'],
    ['Ed Sheeran', 'United Kingdom'], ['Adele', 'United Kingdom'], ['Dua Lipa', 'United Kingdom'], ['Coldplay', 'United Kingdom'],
    ['Queen', 'United Kingdom'], ['The Beatles', 'United Kingdom'], ['Harry Styles', 'United Kingdom'], ['Sam Smith', 'United Kingdom'],
    ['Zayn', 'United Kingdom'], ['Ellie Goulding', 'United Kingdom'], ['Lewis Capaldi', 'United Kingdom'], ['Calvin Harris', 'United Kingdom'],
    ['Mark Ronson', 'United Kingdom'], ['Amy Winehouse', 'United Kingdom'], ['David Bowie', 'United Kingdom'], ['Elton John', 'United Kingdom'],
    ['Justin Bieber', 'Canada'], ['Shawn Mendes', 'Canada'], ['Celine Dion', 'Canada'], ['Avril Lavigne', 'Canada'],
    ['The Weeknd', 'Canada'], ['Michael Buble', 'Canada'], ['Tate McRae', 'Canada'], ['AP Dhillon', 'Canada'],
    ['Karan Aujla', 'Canada'], ['Sia', 'Australia'], ['AC/DC', 'Australia'], ['Tame Impala', 'Australia'],
    ['Flume', 'Australia'], ['Troye Sivan', 'Australia'], ['Kylie Minogue', 'Australia'], ['Gotye', 'Australia'],
    ['Lorde', 'New Zealand'], ['Kimbra', 'New Zealand'], ['Arijit Singh', 'India'], ['Shreya Ghoshal', 'India'],
    ['Sonu Nigam', 'India'], ['Neha Kakkar', 'India'], ['Jubin Nautiyal', 'India'], ['Armaan Malik', 'India'],
    ['Pritam', 'India'], ['Amit Trivedi', 'India'], ['Mithoon', 'India'], ['Shankar Mahadevan', 'India'],
    ['Kishore Kumar', 'India'], ['Lata Mangeshkar', 'India'], ['Asha Bhosle', 'India'], ['Kumar Sanu', 'India'],
    ['Udit Narayan', 'India'], ['Alka Yagnik', 'India'], ['Sunidhi Chauhan', 'India'], ['Diljit Dosanjh', 'India'],
    ['Guru Randhawa', 'India'], ['Badshah', 'India'], ['Honey Singh', 'India'], ['Sidhu Moose Wala', 'India'],
    ['Divine', 'India'], ['Anirudh Ravichander', 'India'], ['A.R. Rahman', 'India'], ['Ilaiyaraaja', 'India'],
    ['Harris Jayaraj', 'India'], ['S. P. Balasubrahmanyam', 'India'], ['K. S. Chithra', 'India'], ['Darshan Raval', 'India'],
    ['Atif Aslam', 'Pakistan'], ['Rahat Fateh Ali Khan', 'Pakistan'], ['Nusrat Fateh Ali Khan', 'Pakistan'], ['Momina Mustehsan', 'Pakistan'],
    ['Ali Zafar', 'Pakistan'], ['Asim Azhar', 'Pakistan'], ['BTS', 'South Korea'], ['BLACKPINK', 'South Korea'],
    ['Jung Kook', 'South Korea'], ['Jimin', 'South Korea'], ['Stray Kids', 'South Korea'], ['TWICE', 'South Korea'],
    ['NewJeans', 'South Korea'], ['aespa', 'South Korea'], ['LE SSERAFIM', 'South Korea'], ['SEVENTEEN', 'South Korea'],
    ['ENHYPEN', 'South Korea'], ['IU', 'South Korea'], ['PSY', 'South Korea'], ['TXT', 'South Korea'],
    ['Yoasobi', 'Japan'], ['Kenshi Yonezu', 'Japan'], ['Fujii Kaze', 'Japan'], ['RADWIMPS', 'Japan'],
    ['Utada Hikaru', 'Japan'], ['Aimyon', 'Japan'], ['LiSA', 'Japan'], ['Ado', 'Japan'],
    ['Jay Chou', 'Taiwan'], ['G.E.M.', 'China'], ['JJ Lin', 'Singapore'], ['Stefanie Sun', 'Singapore'],
    ['Eason Chan', 'Hong Kong'], ['Teresa Teng', 'Taiwan'], ['Mayday', 'Taiwan'], ['Rich Brian', 'Indonesia'],
    ['NIKI', 'Indonesia'], ['Tulus', 'Indonesia'], ['Raisa', 'Indonesia'], ['Agnez Mo', 'Indonesia'],
    ['SB19', 'Philippines'], ['Moira Dela Torre', 'Philippines'], ['Ben&Ben', 'Philippines'], ['Lany', 'Philippines'],
    ['Bad Bunny', 'Puerto Rico'], ['Ozuna', 'Puerto Rico'], ['Rauw Alejandro', 'Puerto Rico'], ['Anuel AA', 'Puerto Rico'],
    ['Shakira', 'Colombia'], ['Maluma', 'Colombia'], ['Karol G', 'Colombia'], ['J Balvin', 'Colombia'],
    ['Feid', 'Colombia'], ['Peso Pluma', 'Mexico'], ['Los Angeles Azules', 'Mexico'], ['Julieta Venegas', 'Mexico'],
    ['Natalia Lafourcade', 'Mexico'], ['Luis Miguel', 'Mexico'], ['Thalia', 'Mexico'], ['Manuel Turizo', 'Colombia'],
    ['Sebastian Yatra', 'Colombia'], ['Becky G', 'United States'], ['Daddy Yankee', 'Puerto Rico'], ['Nicky Jam', 'United States'],
    ['Anitta', 'Brazil'], ['Ludmilla', 'Brazil'], ['Gilberto Gil', 'Brazil'], ['Djavan', 'Brazil'],
    ['Burna Boy', 'Nigeria'], ['Wizkid', 'Nigeria'], ['Davido', 'Nigeria'], ['Rema', 'Nigeria'],
    ['Asake', 'Nigeria'], ['Tems', 'Nigeria'], ['CKay', 'Nigeria'], ['Fireboy DML', 'Nigeria'],
    ['Tyla', 'South Africa'], ['Master KG', 'South Africa'], ['Black Coffee', 'South Africa'], ['Mafikizolo', 'South Africa'],
    ['Diamond Platnumz', 'Tanzania'], ['Sauti Sol', 'Kenya'], ['Eddy Kenzo', 'Uganda'], ['Amaarae', 'Ghana'],
    ['Anglique Kidjo', 'Benin'], ['Soolking', 'Algeria'], ['Saad Lamjarred', 'Morocco'], ['Amr Diab', 'Egypt'],
    ['Nancy Ajram', 'Lebanon'], ['Fairuz', 'Lebanon'], ['Elissa', 'Lebanon'], ['Tamer Hosny', 'Egypt'],
    ['Mohamed Ramadan', 'Egypt'], ['Tarkan', 'Turkey'], ['Sezen Aksu', 'Turkey'], ['Ece Seckin', 'Turkey'],
    ['Rotana', 'Saudi Arabia'], ['Ahlam', 'United Arab Emirates'], ['Hussain Al Jassmi', 'United Arab Emirates'], ['Balqees', 'United Arab Emirates'],
    ['Enrique Iglesias', 'Spain'], ['Rosalia', 'Spain'], ['Pablo Alboran', 'Spain'], ['Aitana', 'Spain'],
    ['Alejandro Sanz', 'Spain'], ['Bad Gyal', 'Spain'], ['Aya Nakamura', 'France'], ['Stromae', 'Belgium'],
    ['Angèle', 'Belgium'], ['Daft Punk', 'France'], ['David Guetta', 'France'], ['Mylène Farmer', 'France'],
    ['Indila', 'France'], ['Soolking', 'France'], ['Zaz', 'France'], ['Edith Piaf', 'France'],
    ['Tiziano Ferro', 'Italy'], ['Laura Pausini', 'Italy'], ['Eros Ramazzotti', 'Italy'], ['Andrea Bocelli', 'Italy'],
    ['Måneskin', 'Italy'], ['Sfera Ebbasta', 'Italy'], ['Mahmood', 'Italy'], ['Annalisa', 'Italy'],
    ['Rammstein', 'Germany'], ['Helene Fischer', 'Germany'], ['Zoe Wees', 'Germany'], ['Nena', 'Germany'],
    ['Robin Schulz', 'Germany'], ['Apache 207', 'Germany'], ['Nina Chuba', 'Germany'], ['Namika', 'Germany'],
    ['ABBA', 'Sweden'], ['Avicii', 'Sweden'], ['Zara Larsson', 'Sweden'], ['Loreen', 'Sweden'],
    ['Tove Lo', 'Sweden'], ['Roxette', 'Sweden'], ['Alan Walker', 'Norway'], ['Aurora', 'Norway'],
    ['Kygo', 'Norway'], ['Sigrid', 'Norway'], ['A-ha', 'Norway'], ['Susanne Sundfor', 'Norway'],
    ['MØ', 'Denmark'], ['Lukas Graham', 'Denmark'], ['Volbeat', 'Denmark'], ['Christopher', 'Denmark'],
    ['Tiësto', 'Netherlands'], ['Martin Garrix', 'Netherlands'], ['Armin van Buuren', 'Netherlands'], ['Anouk', 'Netherlands'],
    ['Duncan Laurence', 'Netherlands'], ['Niall Horan', 'Ireland'], ['Hozier', 'Ireland'], ['U2', 'Ireland'],
    ['The Cranberries', 'Ireland'], ['Dermot Kennedy', 'Ireland'], ['Nelly Furtado', 'Canada'], ['Michael Learns to Rock', 'Denmark'],
    ['Little Mix', 'United Kingdom'], ['Spice Girls', 'United Kingdom'], ['George Michael', 'United Kingdom'], ['Sting', 'United Kingdom'],
    ['The Police', 'United Kingdom'], ['Radiohead', 'United Kingdom'], ['Oasis', 'United Kingdom'], ['Gorillaz', 'United Kingdom'],
    ['Depeche Mode', 'United Kingdom'], ['Fleetwood Mac', 'United States'], ['Eagles', 'United States'], ['Nirvana', 'United States'],
    ['Green Day', 'United States'], ['Red Hot Chili Peppers', 'United States'], ['Bruno Mars', 'United States'], ['The Chainsmokers', 'United States'],
    ['Marshmello', 'United States'], ['Kygo', 'Norway'], ['XXXTENTACION', 'United States'], ['Juice WRLD', 'United States'],
    ['Lil Nas X', 'United States'], ['Jack Harlow', 'United States'], ['Lizzo', 'United States'], ['Megan Thee Stallion', 'United States'],
    ['Cardi B', 'United States'], ['Nicki Minaj', 'Trinidad and Tobago'], ['Travis Scott', 'United States'], ['Future', 'United States'],
    ['J. Cole', 'United States'], ['21 Savage', 'United States'], ['Doechii', 'United States'], ['Teddy Swims', 'United States'],
    ['Benson Boone', 'United States'], ['Sabrina Carpenter', 'United States'], ['Gracie Abrams', 'United States'], ['Chappell Roan', 'United States'],
    ['Noah Kahan', 'United States'], ['Hozier', 'Ireland'], ['Benson Boone', 'United States'], ['Myles Smith', 'United Kingdom'],
    ['Alex Warren', 'United States'], ['Rosa Linn', 'Armenia'], ['Rema', 'Nigeria'], ['Lola Young', 'United Kingdom'],
    ['Anirudh', 'India'], ['Sid Sriram', 'India'], ['Vishal Mishra', 'India'], ['Raghav Chaitanya', 'India'],
    ['Javed Ali', 'India'], ['Richa Sharma', 'India'], ['Rekha Bhardwaj', 'India'], ['Tochi Raina', 'India']
  ];
  const ARTIST_SEED_MAP = (() => { const m = {}; ARTIST_SEEDS.forEach(([n, c]) => { const k = artistNameKey(n); if (!m[k]) m[k] = c; }); return m; })();
  /* every artist on the loaded Home shelves / saved feed + most played + followed + the global seed directory */
  function artistDirectory() {
    const map = new Map();
    const add = (name, thumb, w, id) => {
      const raw = String(name || '').trim();
      if (!raw) return;
      const n = raw.replace(/\s*[-–—]\s*(topic|official|vevo).*$/i, '').trim();
      if (!n || n.length > 70 || /^(unknown artist|unknown|various artists?)$/i.test(n)) return;
      const k = n.toLowerCase();
      const cur = map.get(k) || { name: n, thumb: '', n: 0, id: '' };
      cur.n += (w || 1);
      if (!cur.thumb && isRealArtistPic(thumb)) cur.thumb = String(thumb);
      const cachedPic = cachedArtThumb(n); if (cachedPic) cur.thumb = cachedPic;
      if (!cur.id && id) cur.id = id;
      map.set(k, cur);
    };
    let shelves = [];
    try { if (window.Views && Views.state && Array.isArray(Views.state._homeShelves)) shelves = Views.state._homeShelves; } catch (e) {}
    if (!shelves.length) {
      try {
        const c = JSON.parse(localStorage.getItem('moetify.home.feed.v3') || 'null');
        shelves = (c && c.data && Array.isArray(c.data.shelves) && c.data.shelves) || [];
      } catch (e) {}
    }
    for (const sh of shelves) for (const t of ((sh && sh.tracks) || [])) {
      const parts = String((t && t.artist) || '').split(',');
      parts.forEach((p) => add(p, (t && (t.thumbnail || t.artworkUrl)) || '', 1, (t && t.artist_id) || ''));
    }
    try { for (const a of (window.L && L.topArtists ? L.topArtists(20) : [])) add(a.artist, a.track && a.track.thumbnail, 2 + (a.plays || 0), (a.track && a.track.artist_id) || ''); } catch (e) {}
    for (const a of followedArtistList()) add(a.name, a.thumb, 3, a.id);
    /* global seeds: the directory never looks empty or one-country, even on a
       fresh install before Home shelves have hydrated. */
    ARTIST_SEEDS.forEach(([n]) => { if (!map.has(artistNameKey(n))) { map.set(artistNameKey(n), { name: n, thumb: '', n: 1, id: '' }); } });
    return Array.from(map.values()).sort((a, b) => (isFollowingArtist(b.name) - isFollowingArtist(a.name)) || b.n - a.n || a.name.localeCompare(b.name)).slice(0, 400);
  }
  /* v3.2.0: real artist photos, verified identity.
     Old cache entries (v3.1.14/3.1.17) could hold a video/album cover under an
     artist's name, so the store moved to a new key and only exact channel
     matches from artist search are ever accepted. Album art is never shown as
     an artist photo; a letter avatar holds the spot until the real channel
     photo + channel id arrive. */
  const ART_THUMB_KEY = 'moetify.artist.thumbs.v3';
  let artThumbMap = null, artThumbSaveT = 0;
  function artThumbStore() {
    if (artThumbMap) return artThumbMap;
    try { artThumbMap = JSON.parse(localStorage.getItem(ART_THUMB_KEY) || '{}') || {}; } catch (e) { artThumbMap = {}; }
    return artThumbMap;
  }
  function saveArtThumbStore() {
    if (artThumbSaveT) return;
    artThumbSaveT = setTimeout(() => {
      artThumbSaveT = 0;
      try {
        const st = artThumbStore(); const keys = Object.keys(st);
        if (keys.length > 900) {
          const at = (k) => (st[k] && st[k].at) || 0;
          keys.sort((a, b) => at(a) - at(b));
          for (const k of keys.slice(0, keys.length - 900)) delete st[k];
        }
        localStorage.setItem(ART_THUMB_KEY, JSON.stringify(st));
      } catch (e) {}
    }, 400);
  }
  /* v3.2.0: ONLY a channel profile photo (yt3.googleusercontent.com) counts.
     YT Music artist results can carry the artist's header/album art on lh3 or
     yt3 too (Encore cover for Eminem, etc.) - those are never accepted. */
  function isRealArtistPic(u) { return /^https:\/\/yt3\.googleusercontent\.com\/(?:ytc\/)?[A-Za-z0-9_-]+=s\d+/i.test(String(u || '')); }
  function normArtistName(n) { return artistNameKey(String(n || '').replace(/\s*[-–—]\s*(topic|official|vevo|channel)\s*$/i, '')); }
  function cachedArtThumb(name) {
    const k = artistNameKey(name); if (!k) return '';
    const v = artThumbStore()[k];
    const u = typeof v === 'string' ? v : (v && v.u);
    return isRealArtistPic(u) ? String(u) : '';
  }
  function cachedArtId(name) {
    const k = artistNameKey(name); if (!k) return '';
    const v = artThumbStore()[k];
    return (v && typeof v === 'object' && v.id) ? String(v.id) : '';
  }
  function realArtistThumb(name) {
    /* only the verified channel photo from the v3 store; caller-supplied
       thumbnails (search covers, old profile cache) are never trusted. */
    return cachedArtThumb(name);
  }
  function athumbOf(name) { return realArtistThumb(name) || ''; }
  function artistIdOf(a) { return cachedArtId(a && a.name) || (a && a.id) || ''; }
  function artistAvHtml(cls, a) {
    const th = realArtistThumb(a.name);
    const letter = esc(String(a.name || '?').trim().charAt(0).toUpperCase());
    return `<span class="${cls}${th ? '' : ' noimg'}" data-athumb="${esc(a.name)}">${th ? `<img src="${esc(th)}" alt="" loading="lazy" decoding="async" onerror="var p=this.parentNode;this.remove();if(p)p.classList.add('noimg')">` : ''}<i aria-hidden="true">${letter}</i></span>`;
  }
  function applyArtistThumb(name, th, id) {
    const good = isRealArtistPic(th);
    if (!good && !id) return;
    const k = artistNameKey(name);
    const cur = artThumbStore()[k];
    const cid = String(id || (cur && cur.id) || '');
    const u = good ? String(th) : ((cur && cur.u) || '');
    artThumbStore()[k] = { u, id: cid, at: Date.now() };
    saveArtThumbStore();
    try {
      root.querySelectorAll('[data-athumb]').forEach((el) => {
        if (el.getAttribute('data-athumb') !== name) return;
        if (!good) return;
        el.classList.remove('noimg');
        let img = el.querySelector('img');
        if (!img) {
          img = document.createElement('img');
          img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
          img.onerror = function () { try { this.remove(); el.classList.add('noimg'); } catch (e) {} };
          el.insertBefore(img, el.firstChild);
        }
        if (img.getAttribute('src') !== th) img.src = th;
      });
      if (cid) {
        root.querySelectorAll('[data-sact="open-artist-s2"], [data-sact="follow-artist"]').forEach((b) => {
          if (b.getAttribute('data-name') === name && b.getAttribute('data-id') !== cid) b.setAttribute('data-id', cid);
        });
      }
    } catch (e) {}
    try {
      const fl = followedArtistList(); let ch = false;
      fl.forEach((a) => {
        if (!a || artistNameKey(a.name) !== k) return;
        if (good && a.thumb !== u) { a.thumb = u; ch = true; }
        else if (!good && a.thumb) { a.thumb = ''; ch = true; }
        if (cid && a.id !== cid) { a.id = cid; ch = true; }
      });
      if (ch) { persist(); try { syncFollowedArtistsToProfile(); } catch (e) {} }
    } catch (e) {}
  }
  const artThumbQ = [], artThumbSeen = new Set(), artThumbTries = {}, artThumbDone = new Set();
  let artThumbRunning = 0;
  const artThumbWait = {};
  /* hits: only exact channel-name matches (channel names can carry a
     "- Topic"/"Official" suffix). Never fall back to a different artist. */
  function pickArtistHit(list, name) {
    const want = normArtistName(name);
    if (!want) return null;
    for (const x of (list || [])) {
      if (!x) continue;
      const cid = String(x.channel_id || x.id || '');
      if (!/^UC[A-Za-z0-9_-]{20,}$/.test(cid)) continue;
      if (normArtistName(x.name) === want) return x;
    }
    return null;
  }
  /* exact-name channel id first, then the channel's real avatar endpoint. */
  async function lookupArtistChannel(name, onId) {
    let cid = '';
    for (const qn of [name, name + ' - Topic']) {
      try {
        const r = await API.get('/api/search', { q: qn, scope: 'artists', limit: 5 }, { timeout: 12000, share: false });
        const hit = pickArtistHit((r && r.artists) || [], name);
        if (hit) { cid = String(hit.channel_id || hit.id || ''); break; }
      } catch (e) {}
    }
    if (!cid) return null;
    /* the channel id is enough to open the artist page - hand it over before
       the avatar fetch so a tap never waits on the profile photo. */
    if (onId) { try { onId(cid); } catch (e) {} }
    let thumb = '';
    try {
      const av = await API.get('/api/artist_avatar', { id: cid }, { timeout: 14000, share: false });
      if (av && isRealArtistPic(av.avatar)) thumb = String(av.avatar);
    } catch (e) {}
    return { id: cid, thumb };
  }
  let artBatchRunning = 0, artBatchTimer = 0;
  function settleArtistWait(name, cid) {
    const ws = artThumbWait[name] || []; delete artThumbWait[name];
    ws.forEach((fn) => { try { fn(cid || ''); } catch (e) {} });
  }
  function wantArtistThumb(name) {
    if (!name || artThumbSeen.has(name) || artThumbDone.has(name)) return false;
    if (cachedArtThumb(name) && cachedArtId(name)) return false;
    artThumbSeen.add(name);
    return true;
  }
  /* v3.2.0 fast path: one request resolves up to 12 artists (exact channel +
     real profile photo) in parallel on the engine. Visible cards jump the
     queue so the grid fills top-to-bottom in a couple of round trips. */
  function pumpArtistThumbs() {
    if (artBatchTimer) return;
    artBatchTimer = setTimeout(runArtistBatch, 16);
  }
  function runArtistBatch() {
    artBatchTimer = 0;
    if (artBatchRunning >= 2 || !artThumbQ.length) return;
    const batch = [];
    while (artThumbQ.length && batch.length < 12) {
      const n = artThumbQ.shift();
      /* v3.2.4: names are marked seen when queued, so checking
         wantArtistThumb here rejected the whole queue and no batch ever ran. */
      if (n && !artThumbDone.has(n) && !(cachedArtThumb(n) && cachedArtId(n))) { artThumbSeen.add(n); batch.push(n); }
    }
    if (!batch.length) { if (artThumbQ.length) pumpArtistThumbs(); return; }
    artBatchRunning++;
    const hints = batch.map((n) => artIdHint[n] || '');
    (async () => {
      let map = null;
      try {
        /* v3.2.3: when the card already carries a channel id, the engine
           fetches the channel photo directly (no search round trip). */
        const r = await API.get('/api/artists_batch', { names: batch.join('|'), ids: hints.join('|') }, { timeout: 25000, share: false });
        map = (r && r.artists) || null;
      } catch (e) { map = null; }
      const rest = [];
      for (const name of batch) {
        const hit = map && map[name];
        if (hit && hit.id && hit.avatar) {
          applyArtistThumb(name, hit.avatar, hit.id);
          artThumbTries[name] = 0;
          settleArtistWait(name, hit.id);
          continue;
        }
        if (hit && hit.id && !hit.avatar) {
          /* channel id known but profile photo fetch failed: one retry */
          if ((artThumbTries[name] || 0) < 1) rest.push(name);
          else { applyArtistThumb(name, '', hit.id); artThumbDone.add(name); settleArtistWait(name, hit.id); }
          continue;
        }
        if ((artThumbTries[name] || 0) >= 1) { artThumbDone.add(name); settleArtistWait(name, ''); continue; }
        rest.push(name);
      }
      for (const name of rest) {
        artThumbTries[name] = (artThumbTries[name] || 0) + 1;
        setTimeout(() => { artThumbQ.push(name); pumpArtistThumbs(); }, 500 + Math.random() * 400);
      }
      artBatchRunning--;
      if (artThumbQ.length) pumpArtistThumbs();
    })();
  }
  /* background prefetch: warms the top of the artists directory as soon as
     the app opens (new install or re-login) so photos are already there when
     Explore is opened. Idle-scheduled, never blocks first paint. */
  let artPrefetched = false;
  function prefetchArtistPhotos() {
    if (artPrefetched) return;
    artPrefetched = true;
    const run = () => {
      try {
        const names = artistDirectory().slice(0, 60).map((a) => a.name).filter((n) => !artThumbDone.has(n) && !(cachedArtThumb(n) && cachedArtId(n)));
        for (let i = names.length - 1; i >= 0; i--) artThumbQ.unshift(names[i]);
        pumpArtistThumbs();
      } catch (e) {}
    };
    /* v3.2.3: plain timer instead of requestIdleCallback - idle callbacks
       can be starved indefinitely in Android WebView / background tabs,
       which is why no artist photo ever started loading. */
    setTimeout(run, 500);
  }
  /* resolves the channel id for a name; cached instantly, network on demand
     (used when a card without an id is tapped so the artist page always opens). */
  function ensureArtistIdentity(name) {
    const n = String(name || '').trim();
    if (!n) return Promise.resolve('');
    const id = cachedArtId(n);
    if (id) return Promise.resolve(id);
    return new Promise((res) => {
      const list = artThumbWait[n] || (artThumbWait[n] = []);
      let done = false;
      list.push((cid) => { if (!done) { done = true; res(cid || ''); } });
      artThumbSeen.add(n); artThumbQ.unshift(n); pumpArtistThumbs();
      setTimeout(() => { if (!done) { done = true; res(cachedArtId(n) || ''); } }, 12000);
    });
  }
  let artThumbIO = null;
  const artIdHint = {};
  function hydrateArtistThumbs(scope) {
    const nodes = (scope || root).querySelectorAll('[data-athumb]');
    if (!nodes.length) return;
    const want = (el) => {
      const n = el.getAttribute('data-athumb');
      const host = el.closest ? el.closest('[data-id]') : null;
      const hid = host && host.getAttribute('data-id');
      if (n && hid && /^UC[A-Za-z0-9_-]{20,}$/.test(hid)) artIdHint[n] = hid;
      if (!n || !wantArtistThumb(n)) return;
      artThumbQ.unshift(n); pumpArtistThumbs();
    };
    if (!('IntersectionObserver' in window)) { nodes.forEach(want); return; }
    if (!artThumbIO) {
      artThumbIO = new IntersectionObserver((ents) => {
        ents.forEach((e) => { if (!e.isIntersecting) return; artThumbIO.unobserve(e.target); want(e.target); });
      }, { rootMargin: '240px 0px' });
    }
    nodes.forEach((el) => { const n = el.getAttribute('data-athumb'); if (!(cachedArtThumb(n) && cachedArtId(n)) && !artThumbDone.has(n)) artThumbIO.observe(el); });
  }
  function artistFollowBtn(name, thumb, id) {
    const on = isFollowingArtist(name);
    return `<button class="s2-fbtn sm s2-art-fbtn${on ? ' on' : ''}" type="button" data-sact="follow-artist" data-name="${esc(name)}" data-thumb="${esc(thumb || '')}" data-id="${esc(id || '')}" aria-pressed="${on}">${on ? 'Following' : 'Follow'}</button>`;
  }
  /* v3.1.1: circular 3-per-row grid — same shape as the main app's Artists
     page. Avatar, name, compact Follow pill. */
  function artistSocialCard(a) {
    const on = isFollowingArtist(a.name);
    return `<article class="s2-cg${on ? ' on' : ''}" data-aname="${esc(a.name)}">
      <button class="s2-cg-open" type="button" data-sact="open-artist-s2" data-name="${esc(a.name)}" data-thumb="${esc(a.thumb || '')}" data-id="${esc(artistIdOf(a))}" aria-label="Open ${esc(a.name)}">
        ${artistAvHtml('s2-cg-av', a)}
        <b class="ellip">${esc(a.name)}</b>
      </button>
      <button class="s2-cg-f${on ? ' on' : ''}" type="button" data-sact="follow-artist" data-name="${esc(a.name)}" data-thumb="${esc(a.thumb || '')}" data-id="${esc(artistIdOf(a))}" aria-pressed="${on}">${on ? 'Following' : 'Follow'}</button>
    </article>`;
  }
  function followsYou(targetId) {
    const me = myEmail(); if (!me) return false;
    const aks = followKeysOf(targetId);
    return DB.follows.some((f) => f && fkeyMatch(f.actor, aks) && fkeyMatch(f.target, [me]));
  }
  function followerIds(userId) {
    const tks = followKeysOf(userId); const out = []; const seen = new Set();
    DB.follows.forEach((f) => {
      if (!f || !fkeyMatch(f.target, tks)) return;
      const k = String(f.actor || '').toLowerCase();
      if (!k || seen.has(k)) return; seen.add(k); out.push(f.actor);
    });
    return out;
  }
  function followingIds(userId) {
    const aks = followKeysOf(userId); const out = [];
    DB.follows.forEach((f) => { if (f && fkeyMatch(f.actor, aks) && out.indexOf(f.target) < 0) out.push(f.target); });
    return out;
  }
  function statsOf(userId) {
    let boost = 0;
    try { const u = userOf(userId); if (window.Admin && Admin.followerBoost) boost = Admin.followerBoost(u) || 0; } catch (e) {}
    return { posts: postsBy(userId).length, followers: Math.max(0, followerIds(userId).length + boost), following: followingIds(userId).length };
  }
  /* v3.1.4: placeholder "Listener" rows (blank or @listener handles, unresolved
     fallback accounts) are glitches, never real people - keep them out of
     every people list, connection grid and chat strip. */
  function isGhostUser(u) {
    if (!u) return true;
    if (u.fallback === true) return true;
    const un = String(u.username || '').trim().toLowerCase();
    const nm = String(u.name || '').trim().toLowerCase();
    if (!un && !nm) return true;
    if (un === 'listener') return true;
    if (String(u.email || '').trim().toLowerCase() === 'listener') return true;
    return false;
  }
  function allPeople() {
    const out = []; const seen = new Set();
    const users = localUsers();
    Object.keys(users).forEach((k) => {
      const u = users[k]; if (!u || !u.email) return;
      if (lowEmail(u.email) === myEmail()) return;
      if (seen.has(String(u.id)) || seen.has(lowEmail(u.email))) return;
      seen.add(String(u.id)); seen.add(lowEmail(u.email));
      out.push(u);
    });
    /* v2.8.8: every card list gets admin-decorated users so verified / owner
       (gold) / pink ticks keep their colour in People to follow too. */
    const dec = (u) => {
      if (u && window.Admin && Admin.decorate) { try { const d = Admin.decorate(u); if (d) return d; } catch (e) {} }
      return u;
    };
    /* v2.8.10: private accounts are removed from every public people list. */
    return out.map(dec).filter((u) => u && !isMe(u.id) && lowEmail(u.email || '') !== myEmail() && !isGhostUser(u) && !isBlocked(u.id || u.email) && !privateHidden(u));
  }
  function blockUser(id) {
    const key = blockKeyOf(id);
    if (!key || isMe(id)) return;
    if (prefs.blocks.indexOf(key) >= 0) return;
    prefs.blocks.push(key);
    savePrefs();
    const keys = userKeys(id);
    DB.follows = DB.follows.filter((f) => keys.indexOf(String(f.actor || '').toLowerCase()) < 0 && keys.indexOf(String(f.target || '').toLowerCase()) < 0);
    persist();
    changed();
    toast('Account blocked — hidden from your feed, explore and chats', 'lock');
  }
  function unblockUser(id) {
    const keys = userKeys(id);
    const before = prefs.blocks.length;
    prefs.blocks = prefs.blocks.filter((k) => keys.indexOf(k) < 0);
    if (prefs.blocks.length !== before) { savePrefs(); changed(); toast('Account unblocked', 'check'); }
  }
  /* v2.8.9: every listener that has actually posted something. People with
     zero posts are never suggested and never get a "No posts yet" page. */
  function postedAuthorKeys() {
    const keys = new Set();
    for (const p of DB.posts || []) {
      if (!p || !p.author || hiddenAuthor(p.author)) continue;
      const a = String(p.author).toLowerCase();
      keys.add(a);
      if (a.indexOf('@') > 0) keys.add(a.split('@')[0]);
    }
    return keys;
  }
  function hasPosted(u, keys) {
    if (!u) return false;
    const k = keys || postedAuthorKeys();
    return k.has(String(u.id || '').toLowerCase()) || k.has(lowEmail(u.email || '')) || k.has(String(u.username || '').toLowerCase());
  }
  function suggestions(limit) {
    /* v2.8.2: People to follow never includes my own profile - it is a
       suggestion list, not a "you" card.
       v2.8.9: listeners with no posts are hidden, and the follow graph is
       indexed once instead of scanning DB.follows per candidate (Home load). */
    const me = myEmail();
    const myKeys = me ? followKeysOf(me) : [];
    const following = new Set();
    const followsMe = new Set();
    const followerCount = new Map();
    for (const f of DB.follows || []) {
      if (!f) continue;
      const actor = String(f.actor || '').toLowerCase();
      const target = String(f.target || '').toLowerCase();
      if (myKeys.indexOf(actor) >= 0) following.add(target);
      if (myKeys.indexOf(target) >= 0) followsMe.add(actor);
      followerCount.set(target, (followerCount.get(target) || 0) + 1);
    }
    /* v2.8.10: every listener is discoverable - zero-post accounts included.
       Private accounts are excluded entirely until they switch back to public. */
    const notFollowed = allPeople().filter((u) => {
      if (isMe(u.id) || isBlocked(u.id) || isBlocked(u.email || '')) return false;
      if (privateHidden(u)) return false;
      const keys = followKeysOf(u.id);
      return !keys.some((k) => following.has(k));
    });
    const score = (u) => {
      const keys = followKeysOf(u.id);
      const back = keys.some((k) => followsMe.has(k)) ? 4 : 0;
      let fc = 0; for (const k of keys) fc = Math.max(fc, followerCount.get(k) || 0);
      return back + (u.seed ? 2 : 0) + fc * 0.01;
    };
    const sorted = notFollowed.map((u) => ({ u, s: score(u) })).sort((a, b) => b.s - a.s).map((x) => x.u);
    return limit ? sorted.slice(0, limit) : sorted;
  }
  function peopleMatching(q) {
    const raw = trim(String(q || '')).replace(/^@+/, '').toLowerCase();
    const all = allPeople();
    if (!raw) return all;
    return all.filter((u) => String(u.name || '').toLowerCase().includes(raw) || String(u.username || '').toLowerCase().includes(raw) || String(u.location || '').toLowerCase().includes(raw));
  }

  /* playlists: seed playlists live in DB, my playlists come from the Library store */
  function localPlaylists() {
    try {
      const list = (window.L && typeof L.playlistsAll === 'function') ? L.playlistsAll() : [];
      return list.map((p) => ({
        id: 'lp_' + p.id, owner: myId(), localId: p.id, name: p.name || 'Playlist', desc: p.desc || '', cover: p.cover || '',
        visibility: p.visibility === 'private' ? 'private' : 'public',
        createdAt: Number(p.created) || 0, updatedAt: Number(p.updated) || Number(p.created) || 0,
        tracks: (p.tracks || []).map((t) => sanitizeTrack({ videoId: t.video_id, title: t.title, artist: t.artist, thumbnail: t.thumbnail || t.artworkUrl || '', duration_sec: t.duration_sec || t.duration || 0 })).filter(Boolean),
      }));
    } catch (e) { return []; }
  }
  function cloudPlaylistsOf(owner) {
    try {
      if (!window.LiveCloud) return [];
      /* v2.8.12: never expose a private account's synced shelf to non-owners. */
      if (owner && isPrivateOther(owner)) return [];
      const em = lowEmail(userOf(owner) && userOf(owner).email || owner);
      /* v2.8.2: never fall back to myEmail() — that leaked the viewer's own
         published playlists under every followed person (duplicated 4× in
         Explore). Only the owner's own account email is looked up. */
      const want = [em, lowEmail(owner)].filter((w, i, a) => w && w.indexOf('@') > 0 && a.indexOf(w) === i);
      const hit = want.find((w) => LiveCloud.playlistsOf(w).length);
      if (!hit) return [];
      /* v2.8.1: only playlists the owner marked public are published/listed */
      return LiveCloud.playlistsOf(hit).filter((p) => p && p.visibility !== 'private').map((p) => ({
        id: p.id, owner: p.owner, ownerName: p.ownerName, name: p.name, desc: p.desc || '', cover: p.cover || '',
        visibility: 'public', createdAt: p.createdAt || 0, updatedAt: p.updatedAt || 0, cloud: true,
        tracks: (p.tracks || []).map((t) => sanitizeTrack(t)).filter(Boolean),
      }));
    } catch (e) { return []; }
  }
  let publishPlaylistsT = 0;
  function publishMyPlaylists() {
    try {
      if (!window.LiveCloud) return;
      if (publishPlaylistsT) clearTimeout(publishPlaylistsT);
      publishPlaylistsT = setTimeout(() => {
        publishPlaylistsT = 0;
        const u = myUser() || {};
        const me = myEmail(); if (!me) return;
        /* private playlists stay on the owner's account and are never written
           to the public channel; keep created/updated stamps for merging */
        const list = localPlaylists()
          .filter((p) => p.visibility !== 'private')
          .map((p) => Object.assign({}, p, {
            owner: me, ownerName: u.name || u.username || 'Listener', visibility: 'public',
            updatedAt: Number(p.updatedAt) || Date.now(), createdAt: Number(p.createdAt) || Date.now(),
          }));
        /* v2.8.12: a private account still publishes its shelf so the Owner
           can see it; every non-owner hides private accounts client-side.
           An explicit "hide playlists" preference still publishes []. */
        if (u.showPlaylists === false) LiveCloud.publishPlaylists(me, []);
        else LiveCloud.publishPlaylists(me, list);
      }, 250);
    } catch (e) {}
  }
  function playlistsOf(ownerId) {
    const owner = String(ownerId || '');
    const out = [];
    if (isBlocked(owner) || isPrivateOther(owner)) return out;
    const seen = new Set();
    const add = (p) => { if (!p || seen.has(p.id)) return; seen.add(p.id); out.push(p); };
    if (isMe(owner)) { localPlaylists().forEach(add); publishMyPlaylists(); }
    DB.playlists.forEach((p) => {
      if (p && p.visibility === 'private' && !isMe(owner)) return;
      if (String(p.owner) === owner || (isMe(owner) && String(p.owner) === myEmail())) add(p);
    });
    /* v2.7: every listener's own playlists sync to their public profile */
    cloudPlaylistsOf(owner).forEach(add);
    return out;
  }
  function playlistById(id, ownerHint) {
    let p = DB.playlists.find((x) => x.id === id) || null;
    if (p) return p;
    const locals = localPlaylists();
    p = locals.find((x) => x.id === id) || null;
    if (p) return p;
    try { if (window.LiveCloud && ownerHint) { const c = cloudPlaylistsOf(ownerHint).find((x) => x.id === id); if (c) return c; } } catch (e) {}
    if (ownerHint) return playlistsOf(ownerHint).find((x) => x.id === id) || null;
    return null;
  }
  function listeningFor(userId) {
    const k = String(userId || '');
    if (isMe(k)) {
      if (!statusOn()) return null;
      try {
        const c = window.Player && Player.current;
        const playing = !!(window.Player && (Player.playing || (Player.S && Player.S.playing)) && !(Player.S && Player.S.loading === true && !Player.playing));
        if (c && c.video_id && playing) return sanitizeTrack({ videoId: c.video_id, title: c.title, artist: c.artist, thumbnail: c.thumbnail, artworkUrl: c.artworkUrl, duration_sec: c.duration_sec });
      } catch (e) {}
      return null;
    }
    const u = userOf(k);
    if (!u) return null;
    if (!canSeePrivate(u)) return null;
    if (isBlocked(k) || isBlocked(u.email || '')) return null;
    if (u.hideStatus === true) return null;
    /* v2.7: live listening status from the realtime status channel */
    try {
      const em = lowEmail(u.email || k);
      if (window.LiveCloud) {
        const s = LiveCloud.statusOf(em);
        if (s && s.playing && s.track) {
          const tr = sanitizeTrack({ videoId: s.track.videoId, title: s.track.title, artist: s.track.artist, thumbnail: s.track.artworkUrl, artworkUrl: s.track.artworkUrl, duration_sec: s.track.duration || 0 });
          if (tr) return tr;
        }
      }
    } catch (e) {}
    return null;
  }
  /* ── live presence + typing (v2.7.4) ───────────────────────────────
     green dot = listener has a chat open (in chat) · amber = app open and
     active · red = offline. Typing comes from one tiny RTDB row per sender,
     so the indicator never waits on a full thread sync. */
  const PRES_LABEL = { chat: 'In chat', active: 'Active', offline: 'Offline' };
  function emailOfUser(id) {
    const k = String(id || '');
    if (!k) return '';
    try { if (isMe(k)) return myEmail(); } catch (e) {}
    const u = userOf(k);
    if (u && u.email) return lowEmail(u.email);
    if (k.indexOf('@') > 0) return lowEmail(k);
    return '';
  }
  function isLivePeer(id) {
    const k = String(id || '');
    if (!k) return false;
    if (DB.seedUsers[k]) return false;
    const em = emailOfUser(k);
    return !!em && em.indexOf('@') > 0 && !DB.seedUsers[em];
  }
  function presenceFor(id) {
    const em = emailOfUser(id);
    if (!em || !isLivePeer(id)) return 'offline';
    try {
      if (em === myEmail()) return (UI.open && UI.route === 'thread') ? 'chat' : 'active';
      if (privateByKey(id)) {
        /* v3.1.2: a private account stays hidden from the public feed, but the
           person in a 1:1 chat with them still sees "in chat" — that is what
           lights up their live typing ticks. Anyone else's view stays offline. */
        if (window.LiveCloud && LiveCloud.isInChatWith && LiveCloud.isInChatWith(em, myEmail())) return 'chat';
        return 'offline';
      }
      if (window.LiveCloud && LiveCloud.presenceState) {
        const st = LiveCloud.presenceState(em);
        /* green only when they are in a chat with *me*; a chat with someone
           else is just "active" from this thread's point of view */
        if (st === 'chat' && LiveCloud.isInChatWith && !LiveCloud.isInChatWith(em, myEmail())) return 'active';
        return st;
      }
    } catch (e) {}
    return 'offline';
  }
  function presHtml(id) {
    const st = presenceFor(id);
    const em = emailOfUser(id);
    return `<span class="s2-pres st-${st}" data-pres="${esc(em)}" aria-label="${PRES_LABEL[st]}"><i class="s2-pdot"></i><span class="s2-pres-t">${PRES_LABEL[st]}</span></span>`;
  }
  function presDotHtml(id) {
    const st = presenceFor(id);
    const em = emailOfUser(id);
    return `<i class="s2-adot st-${st}" data-adot="${esc(em)}" aria-label="${PRES_LABEL[st]}"></i>`;
  }
  function peerTypingRec(peerEmail) {
    try { if (peerEmail && window.LiveCloud && LiveCloud.typingOf) return LiveCloud.typingOf(peerEmail); } catch (e) {}
    return null;
  }
  function draftOn() { return prefs.draftPreview !== false; }
  function stopDraftPreview() {
    const pe = draftPeer; draftPeer = '';
    try { if (pe && window.LiveCloud && LiveCloud.setDraft) LiveCloud.setDraft(pe, '', '', false); } catch (e) {}
    try { hideDraftRow(); } catch (e) {}
  }
  function stopTypingDots() {
    if (typingStopT) { clearTimeout(typingStopT); typingStopT = 0; }
    if (!typingPeerKey) return;
    const pe = typingPeerKey; typingPeerKey = '';
    try { if (window.LiveCloud && LiveCloud.setTyping) LiveCloud.setTyping(pe, '', false); } catch (e) {}
  }
  function stopTyping() {
    stopTypingDots();
    stopDraftPreview();
  }
  /* v3.0.0: every composer keystroke feeds both the typing dot and the
     ephemeral live draft preview. The draft only leaves this device while
     this thread is open, the app is visible and the peer's presence says
     they are inside this exact same thread (checked inside LiveCloud). */
  function noteTyping(tid, text) {
    if (UI.editMsg) return;
    const t = threadById(tid); if (!t) return;
    const pid = peerOfThread(t);
    if (!isLivePeer(pid)) return;
    const pe = emailOfUser(pid); if (!pe || pe === myEmail()) return;
    typingPeerKey = pe;
    try { if (window.LiveCloud && LiveCloud.setTyping) LiveCloud.setTyping(pe, tid, true); } catch (e) {}
    if (typingStopT) clearTimeout(typingStopT);
    /* only the three dots expire on idle; the typed preview stays until the
       sender clears the composer, sends, leaves the thread or hides the app. */
    typingStopT = setTimeout(() => { typingStopT = 0; stopTypingDots(); }, 4200);
    draftPeer = pe;
    const ok = UI.open && UI.route === 'thread' && UI.params && UI.params.convId === tid && !document.hidden && draftOn();
    try { if (window.LiveCloud && LiveCloud.setDraft) LiveCloud.setDraft(pe, tid, ok ? String(text || '') : '', ok && !!trim(text)); } catch (e) {}
  }
  function syncDraftLive(on, peerEm, tid) {
    try {
      if (window.LiveCloud && LiveCloud.setDraftView) {
        if (on && draftOn()) LiveCloud.setDraftView(peerEm, tid);
        else LiveCloud.clearDraftView();
      }
    } catch (e) {}
    draftViewKey = on ? (lowEmail(peerEm) + '|' + tid + '|' + (draftOn() ? '1' : '0')) : '';
  }
  let typingStopT = 0, typingPeerKey = '', lastChatPresence = '', draftPeer = '', draftViewKey = '';
  function syncChatPresence() {
    let on = false, peerEm = '', tid = '';
    try {
      if (UI.open && UI.route === 'thread' && UI.params && UI.params.convId && !document.hidden) {
        const t = threadById(UI.params.convId);
        if (t) {
          const pid = peerOfThread(t);
          const pe = emailOfUser(pid);
          if (isLivePeer(pid) && pe) { on = true; peerEm = pe; tid = String(t.id); }
        }
      }
    } catch (e) {}
    const key = on ? ('chat|' + peerEm + '|' + tid) : 'active';
    if (key === lastChatPresence) return;
    lastChatPresence = key;
    try { if (window.LiveCloud && LiveCloud.setChatPresence) LiveCloud.setChatPresence(on, peerEm, tid); } catch (e) {}
    if (on) syncDraftLive(true, peerEm, tid);
    else { stopTyping(); syncDraftLive(false, '', ''); }
  }
  /* v2.8.13: a typing beat ends the moment the peer's next message lands in
     this thread, independent of device clock skew. The beat key is the typing
     record's server stamp; the first time a beat is seen we remember which
     incoming message was last, and when that changes the beat is retired until
     the peer starts a fresh one. */
  let typingBeatKey = '', typingBeatIn = '', typingBeatDead = '';
  function lastIncomingKey(t, low) {
    const ms = (t && t.msgs) || [];
    for (let i = ms.length - 1; i >= 0; i--) {
      const m = ms[i];
      if (lowEmail(m.from) === low) return String(m.id || '') + '@' + (m.at || 0);
    }
    return '';
  }
  function typingStale(t, pe, rec) {
    try {
      if (!t || !rec) return true;
      const low = lowEmail(pe);
      const key = low + '|' + Number(rec.at || 0);
      if (key === typingBeatDead) return true;
      const lastIn = lastIncomingKey(t, low);
      if (typingBeatKey !== key) { typingBeatKey = key; typingBeatIn = lastIn; return false; }
      if (lastIn !== typingBeatIn) { typingBeatDead = key; return true; }
      return false;
    } catch (e) { return false; }
  }
  function liveTypingPeer() {
    try {
      if (!UI.open || UI.route !== 'thread' || !UI.params) return '';
      const t = threadById(UI.params.convId); if (!t) return '';
      const pid = peerOfThread(t);
      if (!isLivePeer(pid)) return '';
      const pe = emailOfUser(pid);
      const rec = pe ? peerTypingRec(pe) : null;
      return (rec && !typingStale(t, pe, rec)) ? pe : '';
    } catch (e) { return ''; }
  }
  /* v2.8.13: the typing indicator is a real incoming row (avatar gutter + left
     bubble) parked at the end of #s2-messages, so it sits on the left side of
     the upcoming message at the exact x of every incoming bubble. It is shown
     and hidden in place - never re-inserted above the newest bubble, never
     centered - and collapses to zero height after the fade so it can not
     overlap a delivered message. */
  let typingFadeT = 0, typingAvKey = '', typingRowEl = null;
  function typingRowRef() {
    if (typingRowEl && typingRowEl.isConnected) return typingRowEl;
    if (!root) return null;
    /* the row lives in #s2-messages while a thread is open; when the body is
       rebuilt the old node detaches but stays referenced, and gets re-parked
       at the end of the new thread's message holder on the next typing beat */
    const inRoot = root.querySelector('#s2-typing');
    if (inRoot) { typingRowEl = inRoot; return typingRowEl; }
    if (!typingRowEl) {
      const tmp = document.createElement('div');
      tmp.innerHTML = '<div class="s2-typing-live" id="s2-typing" aria-live="polite" aria-label="Typing" hidden><span class="s2-mav sp s2-typing-av" id="s2-typing-av" aria-hidden="true"></span><div class="s2-mcol"><div class="s2-bubble s2-tb"><span class="s2-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span></div></div></div>';
      typingRowEl = tmp.firstElementChild;
    }
    return typingRowEl;
  }
  function paintTypingRow(typing) {
    const row = typingRowRef();
    if (!row) return;
    const th = root.querySelector('#s2-messages');
    if (typing) {
      if (!th) { if (!row.hidden) { row.classList.remove('on'); row.hidden = true; } return; }
      const wasOn = !row.hidden && row.classList.contains('on');
      const stick = !wasOn && bodyEl ? (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight) < 200 : false;
      /* park at the tail only when it is not already there — moving a node
         that already sits last still restarts its CSS animation */
      if (row.parentNode !== th) th.appendChild(row);
      else if (row.nextElementSibling) {
        const nx = row.nextElementSibling;
        if (nx.id !== 's2-draft' || nx.hidden) th.appendChild(row);
      }
      const av = row.querySelector('#s2-typing-av');
      const t = threadById(UI.params.convId);
      const peer = t ? displayUser(peerOfThread(t)) : null;
      if (av && peer) {
        const key = String(peer.id || '') + '|' + (safeAvUrl(peer) || '') + '|' + initialsOf(peer) + '|' + presetCls(peer);
        if (key !== typingAvKey) { typingAvKey = key; av.innerHTML = avHtml(peer, 'xs'); }
      }
      if (typingFadeT) { clearTimeout(typingFadeT); typingFadeT = 0; }
      if (row.hidden) row.hidden = false;
      if (!wasOn) {
        row.classList.add('on');
        if (stick && bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
      }
      return;
    }
    typingAvKey = '';
    /* v2.8.13: keep the parked row alive in every thread view, hidden, so the
       next thread opens with the same single indicator node already in place */
    if (!th) return;
    if (row.parentNode !== th || row.nextElementSibling) th.appendChild(row);
    if (row.hidden || !row.classList.contains('on')) return;
    row.classList.remove('on');
    if (typingFadeT) clearTimeout(typingFadeT);
    /* stay parked after the newest message while fading, then collapse fully;
       if the view already moved on, the fading row is detached and just hides */
    try {
      const par = row.parentNode;
      if (par && par.id === 's2-messages' && par.nextElementSibling) par.appendChild(row);
    } catch (e) {}
    typingFadeT = setTimeout(() => {
      typingFadeT = 0;
      try { if (!row.classList.contains('on')) row.hidden = true; } catch (e) {}
    }, 380);
  }
  /* v3.0.0: live typing preview bubble. Same incoming row geometry as the
     typing dots, distinct translucent + dashed bubble with a pulsing caret at
     the bottom of the active feed. Painted only in the open thread and only
     from the ephemeral RTDB draft record - never stored, never in the inbox. */
  let draftRowEl = null, draftFadeT = 0, draftFadeT2 = 0, draftAvKey = '', draftTxtCache = '';
  let draftSeenTid = '', draftSeenAt = 0, draftSeenMsg = '', draftSeenSeq = 0;
  function draftLiveRec() {
    try {
      if (!draftOn() || !UI.open || UI.route !== 'thread' || !UI.params || document.hidden) return null;
      const t = threadById(UI.params.convId); if (!t) return null;
      const pid = peerOfThread(t);
      if (!isLivePeer(pid)) return null;
      const pe = emailOfUser(pid);
      if (!pe || !window.LiveCloud || !LiveCloud.draftOf) return null;
      return LiveCloud.draftOf(pe, String(t.id)) || null;
    } catch (e) { return null; }
  }
  function draftRowRef() {
    if (draftRowEl && draftRowEl.isConnected) return draftRowEl;
    if (root) { const inRoot = root.querySelector('#s2-draft'); if (inRoot) { draftRowEl = inRoot; return draftRowEl; } }
    if (!draftRowEl) {
      const tmp = document.createElement('div');
      tmp.innerHTML = '<div class="s2-typing-live s2-draft-live" id="s2-draft" aria-live="polite" aria-label="Typing preview" hidden><span class="s2-mav sp s2-typing-av" id="s2-draft-av" aria-hidden="true"></span><div class="s2-mcol"><div class="s2-bubble s2-tb s2-draft-bubble"><span class="s2-draft-txt" id="s2-draft-txt"></span><i class="s2-draft-cur" aria-hidden="true"></i></div></div></div>';
      draftRowEl = tmp.firstElementChild;
    }
    return draftRowEl;
  }
  function hideDraftRow() {
    if (draftFadeT) { clearTimeout(draftFadeT); draftFadeT = 0; }
    if (draftFadeT2) { clearTimeout(draftFadeT2); draftFadeT2 = 0; }
    draftSeenTid = ''; draftSeenAt = 0; draftSeenMsg = ''; draftSeenSeq = 0; draftTxtCache = '';
    const row = draftRowEl || (root && root.querySelector('#s2-draft'));
    if (!row) return;
    row.classList.remove('on', 'fading');
    row.hidden = true;
    const tx = row.querySelector('#s2-draft-txt'); if (tx) tx.textContent = '';
  }
  function paintDraftRow() {
    const row = draftRowRef(); if (!row) return;
    const th = root ? root.querySelector('#s2-messages') : null;
    const rec = draftLiveRec();
    /* a delivered message from this peer retires an older preview at once */
    let stale = false;
    if (rec && th) {
      const t = threadById(UI.params.convId);
      const pe = t ? emailOfUser(peerOfThread(t)) : '';
      const inKey = t ? lastIncomingKey(t, lowEmail(pe)) : '';
      if (draftSeenTid !== rec.tid || draftSeenAt !== rec.at) {
        draftSeenTid = rec.tid; draftSeenAt = rec.at; draftSeenMsg = inKey; draftSeenSeq = rec.seq;
      } else if (inKey !== draftSeenMsg && rec.seq <= draftSeenSeq) {
        stale = true;
      }
    }
    if (!rec || stale || !th) { hideDraftRow(); return; }
    if (draftFadeT) { clearTimeout(draftFadeT); draftFadeT = 0; }
    if (draftFadeT2) { clearTimeout(draftFadeT2); draftFadeT2 = 0; }
    const wasOn = !row.hidden && row.classList.contains('on');
    const stick = !wasOn && bodyEl ? (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight) < 220 : false;
    if (row.parentNode !== th || row.nextElementSibling) th.appendChild(row);
    const t = threadById(UI.params.convId);
    const peer = t ? displayUser(peerOfThread(t)) : null;
    const av = row.querySelector('#s2-draft-av');
    if (av && peer) {
      const key = String(peer.id || '') + '|' + (safeAvUrl(peer) || '') + '|' + initialsOf(peer) + '|' + presetCls(peer);
      if (key !== draftAvKey || !av.firstElementChild) { draftAvKey = key; av.innerHTML = avHtml(peer, 'xs'); }
    }
    const tx = row.querySelector('#s2-draft-txt');
    if (tx && draftTxtCache !== rec.text) { draftTxtCache = rec.text; tx.textContent = rec.text; }
    if (row.hidden) row.hidden = false;
    row.classList.remove('fading');
    if (!wasOn) {
      row.classList.add('on');
      if (stick && bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
    }
    /* v3.0.1: no fade-out timer. The preview lives until the sender clears the
       composer (draft record removed) or this thread closes. */
  }
  /* DOM-only update for presence + typing — no body/head rebuild, so an
     incoming "typing…" never re-renders the thread or touches the composer. */
  function paintPresenceDom() {
    if (!root) return;
    try {
      root.querySelectorAll('[data-pres]').forEach((el) => {
        const st = presenceFor(el.dataset.pres || '');
        el.classList.remove('st-chat', 'st-active', 'st-offline');
        el.classList.add('st-' + st);
        el.setAttribute('aria-label', PRES_LABEL[st]);
        const t = el.querySelector('.s2-pres-t'); if (t && t.textContent !== PRES_LABEL[st]) t.textContent = PRES_LABEL[st];
      });
      root.querySelectorAll('[data-adot]').forEach((el) => {
        const st = presenceFor(el.dataset.adot || '');
        el.classList.remove('st-chat', 'st-active', 'st-offline');
        el.classList.add('st-' + st);
        el.setAttribute('aria-label', PRES_LABEL[st]);
      });
      root.querySelectorAll('[data-row-peer]').forEach((row) => {
        const st = presenceFor(row.dataset.rowPeer || '');
        const prev = row.querySelector('.s2-chatrow-prev');
        const pe = emailOfUser(row.dataset.rowPeer || '');
        const tRec = pe ? peerTypingRec(pe) : null;
        const tRow = tRec ? threadById(row.dataset.tid || '') : null;
        const typing = !!(tRec && !(tRow && typingStale(tRow, pe, tRec)));
        if (prev) {
          if (typing) {
            if (prev.dataset.typing !== '1') {
              if (!prev.dataset.base) prev.dataset.base = prev.innerHTML;
              prev.dataset.typing = '1';
              prev.innerHTML = '<span class="s2-typing-inline"><span class="s2-typing-dots"><i></i><i></i><i></i></span></span>';
            }
          } else if (prev.dataset.typing === '1') {
            prev.dataset.typing = '';
            if (prev.dataset.base != null) prev.innerHTML = prev.dataset.base;
          }
        }
        row.classList.toggle('peer-typing', typing);
        row.dataset.presence = st;
      });
    } catch (e) {}
    /* v2.8.13: one indicator, left lane of the open thread (#s2-typing).
       v3.1.2: only touch the two live rows when their state actually changed —
       typing/draft packets arrive several times a second and re-appending the
       same node on every packet moved it under the scroll and flickered. */
    try {
      const lp = liveTypingPeer();
      const dr = draftLiveRec();
      const sig = String(UI.params && UI.params.convId || '') + '|' + lp + '|' + (dr ? (dr.at + ':' + dr.seq + ':' + dr.text) : '');
      if (sig !== paintPresenceDom._liveSig) {
        paintPresenceDom._liveSig = sig;
        paintTypingRow(!!lp && !dr);
        paintDraftRow();
      }
    } catch (e) {}
  }
  function nearBottom() {
    try { return !!bodyEl && (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight < 140); } catch (e) { return true; }
  }
  function lastPlayedFor(userId) {
    const k = String(userId || '');
    if (privateByKey(k)) return null;
    const mapTr = (raw) => raw ? sanitizeTrack({ videoId: raw.videoId || raw.video_id, title: raw.title, artist: raw.artist, thumbnail: raw.thumbnail || raw.artworkUrl, artworkUrl: raw.artworkUrl || raw.thumbnail, duration_sec: raw.duration || raw.duration_sec || 0 }) : null;
    try {
      if (window.LiveCloud) {
        const u = isMe(k) ? { email: myEmail() } : userOf(k);
        const em = lowEmail((u && u.email) || k);
        const s = em ? (LiveCloud.lastStatusOf(em) || LiveCloud.statusOf(em)) : null;
        const t = s && (s.track || s.last);
        if (t) { const out = mapTr(t); if (out) return out; }
      }
    } catch (e) {}
    try {
      const hist = (window.L && typeof L.hist === 'function') ? L.hist() : [];
      if (isMe(k) && Array.isArray(hist) && hist.length) {
        const raw = hist[0] && (hist[0].t || hist[0]);
        const out = mapTr(raw);
        if (out) return out;
      }
    } catch (e) {   try {
      const cur = window.Player && Player.current;
      if (isMe(k) && cur && cur.video_id) return sanitizeTrack({ videoId: cur.video_id, title: cur.title, artist: cur.artist, thumbnail: cur.thumbnail, artworkUrl: cur.artworkUrl, duration_sec: cur.duration_sec || 0 });
    } catch (e2) {} }
    return null;
  }

  /* threads */
  function threads() {
    const me = myEmail(); if (!me) return [];
    /* v2.8.10: private accounts vanish from chat lists too; existing threads
       stay on disk but are hidden while the peer is private. */
    const list = DB.threads.filter((t) => {
      if (t.a !== me && t.b !== me) return false;
      const peer = peerOfThread(t);
      /* v3.1.2: a private account still gets its own 1:1 chat. Hiding the
         thread also hid the peer's typing ticks and live preview. */
      if (isBlocked(peer) || isBlocked(peer ? (userOf(peer) || {}).email || '' : '')) return false;
      return true;
    });
    return list.sort((x, y) => {
      const lx = x.msgs.length ? x.msgs[x.msgs.length - 1].at : (x.createdAt || 0);
      const ly = y.msgs.length ? y.msgs[y.msgs.length - 1].at : (y.createdAt || 0);
      return ly - lx;
    });
  }
  /* v3.1.4: the Chat list + notes strip only surface people you follow
     (plus conversations you started yourself). Followers you don't follow
     back stay out of the list until you follow them. */
  function inboxThreads() {
    const me = myEmail();
    return threads().filter((t) => {
      const peer = peerOfThread(t);
      if (peer && isFollowing(peer)) return true;
      const startedByMe = (t.msgs || []).some((m) => m && m.from === me);
      return startedByMe;
    });
  }
  function threadById(id) { return DB.threads.find((t) => t.id === id) || null; }
  function peerOfThread(t) { if (!t) return ''; const me = myEmail(); return t.a === me ? t.b : t.a; }
  function ensureThread(peerId) {
    const me = myEmail(); const peer = userIdOf(peerId);
    if (!me || !peer || isMe(peer) || !userOf(peer)) return null;
    if (isBlocked(peer) || isBlocked((userOf(peer) || {}).email || '')) return null;
    let t = DB.threads.find((x) => (x.a === me && x.b === peer) || (x.b === me && x.a === peer));
    if (!t) {
      t = { id: uid('t'), a: me, b: peer, msgs: [], readAt: Date.now(), createdAt: Date.now() };
      DB.threads.push(t);
      persist(true);
    }
    return t;
  }
  /* v2.8.1: notification tap / native notification tap lands here — open (or
     create) the 1:1 chat with the sender and jump straight into it. */
  function openChatWith(peer, threadId) {
    try {
      const me = myEmail(); if (!me) return false;
      const pe = lowEmail(peer || '');
      /* v3.1.2: an existing 1:1 chat with a private account stays reachable */
      let t = threadId ? threadById(threadId) : null;
      if (!t && pe) {
        const pid = userIdOf(pe) || pe;
        t = DB.threads.find((x) => (x.a === me && (x.b === pid || lowEmail(x.b) === pe)) || (x.b === me && (x.a === pid || lowEmail(x.a) === pe))) || null;
        if (!t) {
          const pu = userOf(pe) || userOf(pid) || { id: pid, email: pe, name: pe.split('@')[0] || 'Listener' };
          t = { id: threadId || uid('t'), a: me, b: String(pu.id || pid), msgs: [], readAt: Date.now(), createdAt: Date.now() };
          DB.threads.push(t);
          persist(true);
        }
      }
      if (!t) return false;
      if (!UI.open) open({ tab: 'inbox' });
      const tid = t.id;
      setTimeout(() => {
        try {
          if (!UI.open) return;
          if (UI.route === 'thread' && UI.params && UI.params.convId === tid) { changed(); return; }
          go('thread', { convId: tid });
        } catch (e) {}
      }, 50);
      return true;
    } catch (e) { return false; }
  }
  /* v2.8.1: make sure an incoming message notification has a chat row waiting
     in Chats immediately (the message body itself arrives with the thread sync) */
  function noteIncomingMessage(n) {
    try {
      const me = myEmail(); if (!me || !n || !n.from) return false;
      const pe = lowEmail(n.from);
      if (!pe || pe === me) return false;
      const pu = userOf(pe) || null;
      if (!pu && (n.fromName || n.fromAvatar)) rememberPeer(pe, n.fromName, n.fromAvatar);
      const pid = String((pu && pu.id) || userIdOf(pe) || pe);
      let t = (n.threadId && threadById(n.threadId)) || null;
      if (!t) t = DB.threads.find((x) => (x.a === me && (x.b === pid || lowEmail(x.b) === pe)) || (x.b === me && (x.a === pid || lowEmail(x.a) === pe))) || null;
      let created = false;
      if (!t) {
        t = { id: n.threadId || uid('t'), a: me, b: pid, msgs: [], readAt: 0, createdAt: Number(n.at) || Date.now() };
        DB.threads.push(t); persist(true); created = true;
      }
      if (isViewingThread(t.id)) {
        /* v2.8.8: never stamp lower than an existing read mark or the newest
           message — sender clock skew must not resurrect an unread dot */
        const lastAt = t.msgs && t.msgs.length ? (t.msgs[t.msgs.length - 1].at || 0) : 0;
        const stamp = Math.max(Date.now(), Number(t.readAt) || 0, Number(prefs.readAt[t.id]) || 0, lastAt);
        t.readAt = stamp; prefs.readAt[t.id] = stamp; savePrefs();
      }
      try { updateBadgeDom(); } catch (e) {}
      if (created && UI.open && UI.route === 'inbox' && !root.contains(document.activeElement)) { try { changed(); } catch (e) {} }
      return true;
    } catch (e) { return false; }
  }
  function unreadIn(t) {
    const me = myEmail(); if (!t || !me) return 0;
    /* v2.8.8: messages arriving while their chat is open are already read */
    if (isViewingThread(t.id)) return 0;
    const seen = Math.max(t.readAt || 0, prefs.readAt[t.id] || 0);
    let n = 0;
    for (const m of t.msgs) if (m.from !== me && (m.at || 0) > seen) n++;
    return n;
  }
  function unreadMessages() { return threads().reduce((n, t) => n + (threadMuted(t.id) ? 0 : unreadIn(t)), 0); }
  function markThreadRead(t) {
    if (!t) return;
    const lastAt = t.msgs && t.msgs.length ? (t.msgs[t.msgs.length - 1].at || 0) : 0;
    const stamp = Math.max(Date.now(), Number(t.readAt) || 0, Number(prefs.readAt[t.id]) || 0, lastAt);
    t.readAt = stamp;
    prefs.readAt[t.id] = stamp;
    savePrefs();
    persist();
  }
  function normalizeThreads() {
    const me = myEmail(); if (!me) return;
    if (!Array.isArray(DB.chattedFor)) DB.chattedFor = [];
    if (!DB.chattedFor.includes(me)) { DB.chattedFor.push(me); persist(true); }
    DB.threads.forEach((t) => { if (!t.readAt && prefs.readAt[t.id]) t.readAt = prefs.readAt[t.id]; });
    if (scrubDemo(DB)) persist(true);
  }

  /* v2.7: push a notification to another listener (messages, follows, likes, comments).
     LiveCloud writes the realtime row; V270 mirrors it into the notification centre + OS tray. */
  function notifyUser(to, rec) {
    try {
      const target = lowEmail(to);
      const me = myEmail();
      if (!target || !window.LiveCloud || typeof LiveCloud.notify !== 'function') return null;
      if (target === me || !target.includes('@')) return null;
      const u = userOf(target);
      if (u && u.seed) return null;
      const out = LiveCloud.notify(target, Object.assign({}, rec, { from: me }));
      try { if (window.V270 && V270.onLocalNotify) V270.onLocalNotify(target, out); } catch (e) {}
      return out;
    } catch (e) { return null; }
  }
  function actorLabel(id) {
    const u = userOf(id);
    return (u && (u.name || u.username)) || String(id || '').split('@')[0] || 'Listener';
  }

  /* activity: likes + comments on MY posts, new followers, and live notifications */
  function activity() {
    const me = myEmail(); if (!me) return [];
    const mine = DB.posts.filter((p) => String(p.author).toLowerCase() === me);
    const out = [];
    const seen = new Set();
    const push = (row) => { const k = row.type + '|' + row.userId + '|' + (row.postId || row.threadId || '') + '|' + (row.at || 0); if (!seen.has(k)) { seen.add(k); out.push(row); } };
    for (const p of mine) {
      for (const l of (p.likes || [])) {
        const le = lowEmail(l && l.email ? l.email : l);
        if (le === me) continue;
        if (isBlocked(le) || hiddenAuthor(le)) continue;
        if (DB.seedUsers[le] || userOf(le)) push({ type: 'like', userId: le, postId: p.id, at: (p.likeAt && p.likeAt[l]) || p.createdAt || 0 });
      }
      for (const c of (p.comments || [])) {
        const ae = lowEmail(c.author);
        if (ae === me) continue;
        if (hiddenAuthor(ae)) continue;
        push({ type: 'comment', userId: ae, postId: p.id, at: c.createdAt || 0, text: c.text || '' });
      }
    }
    for (const f of (DB.follows || [])) {
      const target = lowEmail(f.target);
      const actor = lowEmail(f.actor);
      if (target !== me || actor === me) continue;
      if (isBlocked(actor) || hiddenAuthor(actor)) continue;
      push({ type: 'follow', userId: actor, at: Number(f.at) || 0 });
    }
    try {
      const live = window.LiveCloud && LiveCloud.notificationsFor ? LiveCloud.notificationsFor(me) : [];
      for (const n of live) {
        if (!n || n.from === me) continue;
        if (isBlocked(n.from) || hiddenAuthor(n.from)) continue;
        const type = n.type === 'follow' ? 'follow' : n.type === 'like' ? 'like' : n.type === 'comment' ? 'comment' : '';
        /* v2.8.1: messages live in Chats only — never in the activity center */
        if (!type) continue;
        push({ type, userId: n.from, postId: n.postId || '', threadId: n.threadId || '', text: n.text || '', at: Number(n.at) || 0, nid: n.id || '' });
      }
    } catch (e) {}
    return out.sort((a, b) => b.at - a.at);
  }
  function newActivityCount() {
    const seen = Math.max(Number(prefs.seenAt) || 0, savedSeenAt());
    if (seen > (Number(prefs.seenAt) || 0)) { prefs.seenAt = seen; try { UI.seenAt = seen; } catch (e) {} }
    if (!seen) return 0; /* first login: existing history is the baseline, not unread spam */
    return activity().filter((a) => a.at > seen).length;
  }
  function badgeTotal() { return newActivityCount() + unreadMessages(); }
  function statusOn() { try { return AUTH().profilePrefs().hideStatus !== true; } catch (e) { return true; } }
  function showPlaylistsOn() { try { return AUTH().profilePrefs().showPlaylists !== false; } catch (e) { return true; } }

  /* ── v2.7 live bridge: listening status + notifications + playlists ── */
  function currentStatusSnapshot() {
    if (!statusOn()) return { playing: false, track: null, pos: 0 };
    try {
      const c = window.Player && Player.current;
      const S = window.Player && Player.S;
      const playing = !!(c && c.video_id && S && S.playing && !S.loading);
      const tr = c && c.video_id ? sanitizeTrack({ videoId: c.video_id, title: c.title, artist: c.artist, thumbnail: c.thumbnail, artworkUrl: c.artworkUrl, duration_sec: c.duration_sec }) : null;
      return { playing: !!(tr && playing), track: tr, pos: Number(S && S.pos) || 0 };
    } catch (e) { return { playing: false, track: null, pos: 0 }; }
  }
  let lastStatusPush = 0;
  function pushLiveStatus(force) {
    try {
      if (!window.LiveCloud || !myEmail()) return;
      const st = currentStatusSnapshot();
      const key = JSON.stringify([st.playing, st.track && st.track.videoId, Math.floor((st.pos || 0) / 6)]);
      const t = Date.now();
      if (!force && key === pushLiveStatus._k && t - lastStatusPush < 10000) return;
      pushLiveStatus._k = key; lastStatusPush = t;
      LiveCloud.publishStatus(st);
    } catch (e) {}
  }
  let livePaintT = 0;
  let lastUserScroll = 0;
  function liveRemoteChanged(kind) {
    /* v3.1.2: high-frequency signals (draft / typing / presence / status) do
       not change badges or the mini player. Running updateBadgeDom + syncMini
       on every one of them was the real lag + flicker behind live typing. */
    const light = (kind === 'draft' || kind === 'typing' || kind === 'presence' || kind === 'status');
    if (!light) {
      try { updateBadgeDom(); } catch (e) {}
      if (UI.open) { try { syncMini(); } catch (e) {} }
    }
    if (kind === 'draft') {
      if (UI.open && UI.route === 'thread') { try { paintPresenceDom(); } catch (e) {} }
      return;
    }
    if (UI.open && UI.route === 'thread' && kind !== 'status') { try { paintPresenceDom(); } catch (e) {} }
    /* v2.7.2: status heartbeats must not repaint the open chat/thread. Only
       routes that show "listening now" rows refresh, at most every 1.2s. */
    if (kind === 'status') {
      /* v2.8.2: status heartbeats only patch the "listening now" bits — a
         full view repaint every 1.2s was rebuilding the feed mid-scroll. */
      if (!UI.open || UI.route === 'thread' || UI.route === 'editprofile') return;
      if (Date.now() - (liveRemoteChanged._st || 0) < 1500) return;
      if (Date.now() - lastUserScroll < 350) return;
      liveRemoteChanged._st = Date.now();
      try { paintPresenceDom(); } catch (e) {}
      return;
    }
    if (kind === 'typing') {
      if (UI.open) { try { paintPresenceDom(); } catch (e) {} }
      return;
    }
    if (kind === 'presence') {
      if (!UI.open) return;
      /* v2.8.0: presence only touches dots — patch them in place, never rebuild the view */
      if (UI.route === 'thread' || UI.route === 'editprofile') { try { paintPresenceDom(); } catch (e) {} return; }
      const since = Date.now() - (liveRemoteChanged._pr || 0);
      if (since < 700) {
        if (!liveRemoteChanged._prT) {
          liveRemoteChanged._prT = setTimeout(() => {
            liveRemoteChanged._prT = 0; liveRemoteChanged._pr = Date.now();
            try { if (UI.open) paintPresenceDom(); } catch (e) {}
          }, 720);
        }
        return;
      }
      liveRemoteChanged._pr = Date.now();
      try { paintPresenceDom(); } catch (e) {}
      return;
    }
    if (livePaintT) return;
    livePaintT = setTimeout(() => {
      livePaintT = 0;
      if (!UI.open) return;
      const ae = document.activeElement;
      if (ae && root && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) return;
      /* v2.8.2: never rebuild the view under a moving finger — wait for the
         scroll to settle, then paint once. */
      if (Date.now() - lastUserScroll < 220) {
        livePaintT = setTimeout(() => {
          livePaintT = 0;
          if (!UI.open) return;
          const ae2 = document.activeElement;
          if (ae2 && root && root.contains(ae2) && /^(INPUT|TEXTAREA)$/.test(ae2.tagName)) return;
          if (UI.route === 'thread') { try { syncMini(); } catch (e) {} return; }
          try { syncMini(); paint(); } catch (e) {}
        }, 260);
        return;
      }
      if (UI.route === 'thread') { try { syncMini(); } catch (e) {} return; }
      try { syncMini(); paint(); } catch (e) {}
    }, 160);
  }
  function startLive() {
    try {
      if (!window.LiveCloud) return;
      const em = myEmail();
      if (!em) return;
      LiveCloud.start(em);
      LiveCloud.startStatusHeartbeat(currentStatusSnapshot);
      pushLiveStatus(true);
      publishMyPlaylists();
    } catch (e) {}
  }
  try {
    if (window.LiveCloud && LiveCloud.on) LiveCloud.on(liveRemoteChanged);
  } catch (e) {}
  try {
    document.addEventListener('visibilitychange', () => {
      try {
        if (document.hidden) { stopTyping(); syncChatPresence(); hideDraftRow(); return; }
        syncChatPresence();
        try { if (window.LiveCloud && LiveCloud.publishPresence) LiveCloud.publishPresence(true); } catch (e) {}
        if (UI.open) paintPresenceDom();
      } catch (e) {}
    });
    window.addEventListener('pagehide', () => {
      try { stopTyping(); syncChatPresence(); if (window.LiveCloud && LiveCloud.clearDraftView) LiveCloud.clearDraftView(); if (window.LiveCloud && LiveCloud.setChatPresence) LiveCloud.setChatPresence(false, ''); } catch (e) {}
    });
  } catch (e) {}

  /* ═══════════════════════ emoji catalogue ═══════════════════════ */
  const EMO = (() => {
    const raw = window.MoetifyEmoji || { items: [], cats: [] };
    const items = (raw.items || []).map((r) => ({ g: r[0], n: r[1], code: r[2] || '', tag: r[3] || '', norm: String(r[0] || '').replace(/\uFE0F/g, '') }));
    const byNorm = new Map();
    const animMap = new Map();
    for (const it of items) {
      if (!byNorm.has(it.norm)) byNorm.set(it.norm, it);
      if (it.code && !animMap.has(it.norm)) animMap.set(it.norm, it.code);
    }
    const cats = [];
    let off = 0;
    const rawCats = raw.cats || [];
    /* new data has len; fall back to older counts if ever missing */
    for (let i = 0; i < rawCats.length; i++) {
      const c = rawCats[i]; const len = Number(c.len || c.count || 0); if (!len) continue;
      cats.push({ k: c.k, n: c.n, from: off, to: off + len }); off += len;
    }
    if (!cats.length) cats.push({ k: 'all', n: 'All', from: 0, to: items.length });
    return { items, byNorm, animMap, cats };
  })();
  function emojiItem(glyph) { return EMO.byNorm.get(String(glyph || '').replace(/\uFE0F/g, '')) || null; }
  function emojiAnimated(glyph) { const n = String(glyph || '').replace(/\uFE0F/g, ''); const code = EMO.animMap.get(n); if (!code) return ''; return NOTO_BASE + code + '/512.webp'; }
  function emojiStill(glyph) { const n = String(glyph || '').replace(/\uFE0F/g, ''); const code = EMO.animMap.get(n); if (!code) return ''; return NOTO_BASE + code + '/512.png'; }
  function recentEmojiDefs() {
    const out = [];
    for (const g of prefs.recents || []) { const it = emojiItem(g); if (it) out.push(it); }
    return out;
  }
  function recordRecentEmoji(glyph) {
    const it = emojiItem(glyph); if (!it) return;
    const g = it.g;
    prefs.recents = [g].concat((prefs.recents || []).filter((x) => x !== g)).slice(0, 28);
    savePrefs();
  }
  /* split a message into text + animated emoji images */
  function segmentGraphemes(text) {
    const s = String(text == null ? '' : text);
    try {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        const seg = new Intl.Segmenter('en', { granularity: 'grapheme' });
        return Array.from(seg.segment(s), (x) => x.segment);
      }
    } catch (e) {}
    return Array.from(s);
  }
  function chatTextHtml(text, popEmoji) {
    const raw = String(text == null ? '' : text);
    const pieces = segmentGraphemes(raw);
    /* scan first: inline emoji stay on the 25 KB still PNG; only 1-2 emoji sticker messages animate */
    let emojiCount = 0, otherCount = 0;
    for (const p of pieces) {
      if (p === '\n') continue;
      const it = emojiItem(p);
      if (it) { emojiCount++; continue; }
      if (p.trim()) otherCount++;
    }
    const onlyEmoji = emojiCount > 0 && otherCount === 0;
    /* v3.1.4: history rows stay 25 KB still PNG (no idle decode). A sticker
       that was just sent / just arrived plays the animated Noto webp for
       exactly TWO loops (every emoji in the sticker), then settles back to
       the still PNG (settleEmojiAnims) - never a third loop. */
    const pop = !!popEmoji && onlyEmoji && emojiCount <= 3;
    let animUsed = 0;
    let out = '';
    for (const p of pieces) {
      if (p === '\n') { out += '<br>'; continue; }
      const it = emojiItem(p);
      if (it && emojiAnimated(it.g)) {
        const anim = emojiAnimated(it.g);
        const still = emojiStill(it.g) || anim;
        if (pop && anim) {
          animUsed++;
          out += `<img class="s2-emoji s2-emoji-pop" src="${esc(anim)}" data-still="${esc(still)}" alt="${esc(it.g)}" title="${esc(it.n)}" loading="eager" decoding="async" onerror="if(this.dataset.still){this.src=this.dataset.still;this.classList.remove('s2-emoji-pop')}else{this.replaceWith(document.createTextNode(this.alt||''))}">`;
        } else {
          out += `<img class="s2-emoji" src="${esc(still)}" alt="${esc(it.g)}" title="${esc(it.n)}" loading="lazy" decoding="async" onerror="this.replaceWith(document.createTextNode(this.alt || ''))">`;
        }
        continue;
      }
      const e = esc(p);
      if (p === ' ') out += ' ';
      else if (it) out += `<span class="s2-emoji-glyph">${e}</span>`;
      else out += e;
    }
    return { html: out, onlyEmoji, count: emojiCount };
  }

  /* ═══════════════════════ UI state ═══════════════════════ */
  const UI = {
    open: false, route: 'feed', params: {}, history: [], lastRouteKey: '',
    layer: null, navLayers: [], sheet: '', delArmed: {}, comments: {}, edit: null,
    shown: 8, compText: '', compTrack: null, compPhoto: '', compVideo: '', compBusy: false, compErr: '', compKind: 'post',
    discQuery: '', inboxQuery: '', connQuery: '', profileTab: 'posts', msgDrafts: {}, focusComp: false,
    picker: { open: false, cat: prefs.pickerCat || 'smileys', q: '', limit: 140 },
    reply: null, editMsg: null, msgMenu: null, forwardFrom: null, cmtReply: null,
    viewer: null, scrollBottom: false, seenAt: prefs.seenAt || 0,
    trackSearch: { q: '', busy: false, results: [], seq: 0 },
    plView: prefs.playlistView === 'grid' ? 'grid' : 'compact',
    profPlView: prefs.profPlaylistView === 'grid' ? 'grid' : 'list',
    suggOpen: false, suggView: prefs.suggView === 'list' ? 'list' : 'grid',
    eView: Object.assign({ mutuals: 'grid', following: 'grid', sugg: 'grid' }, prefs.exploreView || {}),
    artView: prefs.artView === 'list' ? 'list' : 'grid', connView: prefs.connView === 'list' ? 'list' : 'grid', exploreTrack: null,
    shareTrack: null, sharePick: null,
    pendingSendAnim: '', draftFocusAt: 0, keepFocus: false,
    msgWin: { convId: '', start: 0 }, forceThreadBody: null,
    onb: { open: false, step: 1, username: '', name: '', error: '', busy: false }, onbDone: false,
    miniKey: '',
  };
  const listeners = [];
  function on(fn) { if (typeof fn === 'function') listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
  function emit() { listeners.forEach((fn) => { try { fn(); } catch (e) {} }); }
  let paintRaf = 0;
  function changed() {
    /* v2.8.2: paint() already refreshes the brand, badges and mini-player while
       Social is open — running them again here tripled badge/brand work on
       every tap. Closed state still needs the chrome refresh (Home avatar, tab dot). */
    emit();
    if (!UI.open) updateBadgeDom();
    /* v2.8.6: coalesce every mutation in a frame into one paint. A single tap
       (like, follow, react, menu toggle) used to trigger 2-3 synchronous full
       repaints back to back; now the DOM builds once, on the next frame. */
    if (paintRaf) return;
    if (typeof requestAnimationFrame !== 'function') { paint(); return; }
    paintRaf = requestAnimationFrame(() => { paintRaf = 0; try { paint(); } catch (e) {} });
  }

  function uid(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function toast(msg, icon) { try { UI.toast ? UI.toast(msg, icon) : window.UI && window.UI.toast(msg, icon); } catch (e) {} }
  function haptic(ms) { try { if (U.haptic) U.haptic(ms == null ? 6 : ms); } catch (e) {} }

  /* ═══════════════════════ posts / follows / saves ═══════════════════════ */
  function toggleLike(id) {
    const p = postById(id); const me = myEmail(); if (!p || !me) return;
    if (!Array.isArray(p.likes)) p.likes = [];
    const l = p.likes.map(lowEmail);
    const i = l.indexOf(me);
    if (i >= 0) { p.likes.splice(i, 1); if (p.likeAt) delete p.likeAt[me]; }
    else {
      p.likes.push(me); if (!p.likeAt) p.likeAt = {}; p.likeAt[me] = Date.now();
      notifyUser(p.author, { type: 'like', postId: p.id, text: 'liked your post' });
    }
    persist(); haptic(6); changed();
  }
  function toggleSave(id) {
    const p = postById(id); const me = myEmail(); if (!p || !me) return;
    if (!Array.isArray(p.savedBy)) p.savedBy = [];
    const l = p.savedBy.map(lowEmail); const i = l.indexOf(me);
    if (i >= 0) { p.savedBy.splice(i, 1); toast('Removed from saved', 'bookmark'); }
    else { p.savedBy.push(me); toast('Saved', 'bookmark'); }
    persist(); changed();
  }
  function toggleFollow(id) {
    const me = myEmail(); const target = userIdOf(id);
    const tu = userOf(id) || userOf(target);
    if (!me || !target || isMe(target) || !tu) return;
    if (isBlocked(target) || isBlocked(tu.email || '')) { toast('You blocked this account', 'lock'); return; }
    if (privateHidden(tu)) { toast('This account is private', 'lock'); return; }
    const tks = followKeysOf(id).concat(followKeysOf(target));
    const i = DB.follows.findIndex((f) => f && fkeyMatch(f.actor, [me]) && fkeyMatch(f.target, tks));
    const hold = (t, on) => { try { if (window.MoetifyCloud && MoetifyCloud.noteFollow) MoetifyCloud.noteFollow(me, t, on); } catch (e) {} };
    if (i >= 0) {
      const gone = String(DB.follows[i].target || target).toLowerCase();
      DB.follows.splice(i, 1); hold(gone, false);
      tks.forEach((k) => { if (k !== gone) hold(k, false); });
      toast('Unfollowed', 'user');
    }
    else {
      const stored = String(tu.id || tu.email || target).toLowerCase();
      DB.follows.push({ actor: me, target: stored, at: Date.now() }); hold(stored, true);
      tks.forEach((k) => hold(k, true));
      toast('Following', 'check'); haptic(8);
      notifyUser(target, { type: 'follow', text: 'started following you' });
    }
    persist(); changed();
  }
  function addComment(postId, text, replyToId) {
    if (window.Admin && Admin.enforce && Admin.enforce('comments')) return { error: 'Comments are unavailable right now.' };
    const p = postById(postId); const me = myEmail();
    const clean = trim(text).slice(0, MAX_COMMENT);
    if (!p || !me) return { error: 'Post not found.' };
    if (!clean) return { error: 'Write a comment first.' };
    const rec = { id: uid('c'), author: me, text: clean, createdAt: Date.now() };
    let parent = null;
    if (replyToId) parent = (p.comments || []).find((c) => c && c.id === replyToId) || null;
    /* v3.0.0: comment replies — the parent's author and a snippet are stored
       on the child so the quote survives cloud sync, and the parent's author
       gets a dedicated "replied" alert. */
    if (parent) {
      const pu = displayUser(parent.author);
      rec.replyTo = { id: parent.id, author: lowEmail(parent.author), name: (pu && (pu.name || pu.username)) || 'Listener', text: String(parent.text || '').slice(0, 120) };
    }
    p.comments.push(rec);
    if (parent && lowEmail(parent.author) !== me) {
      notifyUser(parent.author, { type: 'reply', postId: p.id, commentId: rec.id, text: clean.slice(0, 90) });
    } else if (!parent || lowEmail(parent.author) !== lowEmail(p.author)) {
      notifyUser(p.author, { type: 'comment', postId: p.id, text: clean.slice(0, 90) });
    }
    persist(); changed();
    return { ok: true };
  }
  function deleteComment(postId, commentId) {
    const p = postById(postId); if (!p) return;
    const i = p.comments.findIndex((c) => c.id === commentId);
    if (i < 0 || lowEmail(p.comments[i].author) !== myEmail()) return;
    p.comments.splice(i, 1); persist(); changed();
  }
  function deletePost(id) {
    const p = postById(id); if (!p || !isMe(p.author)) return false;
    DB.posts = DB.posts.filter((x) => x.id !== id);
    if (UI.route === 'post' && UI.params.postId === id) back();
    else { persist(true); changed(); }
    return true;
  }
  function createPost() {
    if (UI.compBusy) return;
    if (window.Admin && Admin.enforce && Admin.enforce('posting')) return;
    const me = myEmail(); const u = myUser();
    if (!me || !u) return;
    const text = trim(UI.compText).slice(0, MAX_POST);
    const track = sanitizeTrack(UI.compTrack);
    const photo = UI.compPhoto && /^(data:image\/|file:\/\/|https?:\/\/)/i.test(UI.compPhoto) ? UI.compPhoto : '';
    const video = UI.compVideo && /^(data:video\/|file:\/\/|https?:\/\/)/i.test(UI.compVideo) ? UI.compVideo : '';
    if (isLegacyLocalMedia(photo) || isLegacyLocalMedia(video)) {
      /* v2.5.7: file:// paths cannot be seen by other users — never post one */
      UI.compErr = 'That pick was saved as a local file. Choose the photo/video again so everyone can see it.'; paint(); return;
    }
    if (!text && !track && !photo && !video) { UI.compErr = 'Write something, attach a song, or add a photo or video.'; paint(); return; }
    if (photo && /^data:image\//.test(photo) && photo.length > MAX_PHOTO) { UI.compErr = 'That photo is too large — pick a smaller one.'; paint(); return; }
    if (video && /^data:video\//.test(video) && video.length > MAX_POST_MEDIA) { UI.compErr = 'That video is too large for preview — pick a smaller clip.'; paint(); return; }
    const post = { id: uid('p'), author: me, text, track, photo: vaultMedia(photo), video: vaultMedia(video || ''), createdAt: Date.now(), likes: [], likeAt: {}, comments: [], savedBy: [] };
    DB.posts.push(post);
    UI.compText = ''; UI.compTrack = null; UI.compPhoto = ''; UI.compVideo = ''; UI.compErr = ''; UI.compKind = 'post';
    persist(true); toast('Posted', 'check');
    changed();
  }
  function currentTrack() {
    try {
      const c = window.Player && Player.current;
      if (!c || !c.video_id) return null;
      return sanitizeTrack({ videoId: c.video_id, title: c.title, artist: c.artist, thumbnail: c.thumbnail, artworkUrl: c.artworkUrl, duration_sec: c.duration_sec || c.duration });
    } catch (e) { return null; }
  }
  function attachCurrent() {
    const t = currentTrack();
    if (t) { UI.compTrack = t; UI.compErr = ''; changed(); }
    else toast('Nothing is playing right now — start a song first', 'music');
  }
  function playSocialTrack(track, label) {
    const tr = sanitizeTrack(track);
    if (!tr) return;
    try {
      if (window.Player && typeof Player.playTrack === 'function') {
        Player.playTrack(toPlayerTrack(tr));
        if (label !== false) toast('Playing ' + tr.title, 'play');
      } else toast('Player is still loading', 'music');
    } catch (e) { toast('Could not play that track', 'alert'); }
  }
  function playTrackFromPost(id) { const p = postById(id); if (p && p.track) playSocialTrack(p.track); }
  function playPlaylist(id, idx, ownerHint) {
    const p = playlistById(id, ownerHint); if (!p) return;
    const list = (p.tracks || []).map(toPlayerTrack);
    if (!list.length) { toast('This playlist is empty', 'list'); return; }
    try {
      if (window.Player && typeof Player.playList === 'function') {
        Player.playList(list, Math.max(0, Math.min(list.length - 1, Number(idx) || 0)));
        toast('Playing ' + p.name, 'play');
      } else toast('Player is still loading', 'music');
    } catch (e) { toast('Could not play that playlist', 'alert'); }
  }
  function playListen(userId) { const tr = listeningFor(userId); if (tr) playSocialTrack(tr, false) || toast('Playing ' + tr.title, 'play'); }

  /* ═══════════════════════ media pickers ═══════════════════════ */
  function pickNativeMedia(kind, cb) {
    const N = window.MoetifyNative;
    if (N && typeof N.pickMedia === 'function') {
      const id = uid('pm');
      window.__moetifyMedia = window.__moetifyMedia || {};
      let done = false;
      const timer = setTimeout(() => { if (done) return; done = true; try { delete window.__moetifyMedia[id]; } catch (e) {} cb('', '', 'timeout'); }, 180000);
      window.__moetifyMedia[id] = (url, type, err) => {
        if (done) return; done = true; clearTimeout(timer);
        try { delete window.__moetifyMedia[id]; } catch (e) {}
        cb(String(url || ''), String(type || ''), String(err || ''));
      };
      try { N.pickMedia(id, kind); } catch (e) {
        done = true; clearTimeout(timer); try { delete window.__moetifyMedia[id]; } catch (e2) {}
        pickBrowserFile(kind, cb);
      }
      return;
    }
    pickBrowserFile(kind, cb);
  }
  function pickBrowserFile(kind, cb) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = kind === 'image' ? 'image/*' : kind === 'video' ? 'video/*' : 'image/*,video/*';
    inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0';
    document.body.appendChild(inp);
    let fired = false;
    const cleanup = () => { try { inp.remove(); } catch (e) {} };
    inp.addEventListener('change', () => {
      fired = true;
      const f = inp.files && inp.files[0];
      if (!f) { cleanup(); cb('', '', 'cancelled'); return; }
      const isVid = /^video\//.test(f.type || '');
      const isImg = /^image\//.test(f.type || '');
      if (!isVid && !isImg) { cleanup(); cb('', '', 'unavailable'); return; }
      const cap = isVid ? MAX_CHAT_VID : MAX_CHAT_IMG;
      const rawCap = isVid ? 72 * 1024 * 1024 : cap;
      if (f.size > rawCap) { cleanup(); cb('', '', isVid ? 'video-too-big' : 'too-big'); return; }
      const fr = new FileReader();
      fr.onerror = () => { cleanup(); cb('', '', 'unavailable'); };
      fr.onload = () => {
        const data = String(fr.result || '');
        if (isImg && /image\//.test(f.type) && f.type !== 'image/gif') {
          compressDataUrl(data, 1600, 0.9, (out) => { cleanup(); cb(out || data, 'image', ''); });
        } else if (isVid) {
          fitVideo(data, MAX_CHAT_VID, (out, er) => { cleanup(); cb(out, 'video', er); });
        } else { cleanup(); cb(data, 'image', ''); }
      };
      fr.readAsDataURL(f);
    });
    inp.addEventListener('cancel', () => { if (!fired) { cleanup(); cb('', '', 'cancelled'); } });
    setTimeout(() => { try { inp.click(); } catch (e) { cleanup(); cb('', '', 'unavailable'); } }, 0);
  }
  function compressDataUrl(dataUrl, maxDim, q, cb) {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) { cb(''); return; }
          if (w > maxDim || h > maxDim) { const s = maxDim / Math.max(w, h); w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s)); }
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          const ctx = c.getContext('2d'); if (!ctx) { cb(''); return; }
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          cb(c.toDataURL('image/jpeg', q || 0.9));
        } catch (e) { cb(''); }
      };
      img.onerror = () => cb('');
      img.src = dataUrl;
    } catch (e) { cb(''); }
  }

  /* v3.0.1: client-side video shrink. Picks above the post/chat cap are
     re-encoded on a 480p canvas through MediaRecorder to fit the cap, so a
     normal phone clip no longer dies with "too large". */
  function shrinkVideoDataUrl(src, targetLen, cb) {
    try {
      const v = document.createElement('video');
      v.preload = 'auto'; v.playsInline = true; v.setAttribute('playsinline', ''); v.muted = false;
      let finished = false;
      const finish = (out) => { if (finished) return; finished = true; try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} cb(out || ''); };
      v.onerror = () => finish('');
      v.onloadedmetadata = async () => {
        try {
          const rawDur = Number(v.duration);
          const dur = Math.max(1, Math.min(isFinite(rawDur) ? rawDur : 20, 90));
          const MR = window.MediaRecorder;
          let mime = '';
          if (MR) {
            for (const m of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4']) {
              try { if (!MR.isTypeSupported || MR.isTypeSupported(m)) { mime = m; break; } } catch (e) {}
            }
          }
          if (!MR || !mime) { finish(''); return; }
          const sw = v.videoWidth || 480, sh = v.videoHeight || 480;
          const scale = Math.min(1, 480 / Math.max(sw, sh));
          const W = Math.max(2, Math.round(sw * scale / 2) * 2), H = Math.max(2, Math.round(sh * scale / 2) * 2);
          const c = document.createElement('canvas'); c.width = W; c.height = H;
          const cx = c.getContext('2d');
          if (!cx || !c.captureStream) { finish(''); return; }
          const bps = Math.max(220000, Math.min(2400000, Math.floor((targetLen * 0.7 * 8) / dur)));
          const stream = c.captureStream(24);
          try {
            if (typeof v.captureStream === 'function') v.captureStream().getAudioTracks().forEach((t) => { try { stream.addTrack(t); } catch (e) {} });
          } catch (e) {}
          const rec = new MR(stream, { mimeType: mime, videoBitsPerSecond: bps });
          const chunks = [];
          rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
          const stopped = new Promise((res) => { rec.onstop = () => res(new Blob(chunks, { type: mime.split(';')[0] })); });
          let raf = 0;
          const paint = () => { try { cx.drawImage(v, 0, 0, W, H); } catch (e) {} raf = requestAnimationFrame(paint); };
          const guard = setTimeout(() => { try { rec.stop(); } catch (e) {} }, (dur + 1) * 1000);
          try { await new Promise((res) => { const t = setTimeout(res, 900); if (v.readyState >= 2) { clearTimeout(t); res(); } else v.addEventListener('loadeddata', () => { clearTimeout(t); res(); }, { once: true }); }); await v.play(); } catch (e) {}
          rec.start(250); raf = requestAnimationFrame(paint);
          const blob = await stopped;
          clearTimeout(guard); cancelAnimationFrame(raf);
          try { v.pause(); } catch (e) {}
          try { stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
          if (!blob || blob.size < 500) { finish(''); return; }
          const fr = new FileReader();
          fr.onload = () => finish(String(fr.result || ''));
          fr.onerror = () => finish('');
          fr.readAsDataURL(blob);
        } catch (e) { finish(''); }
      };
      v.src = src;
    } catch (e) { cb(''); }
  }
  function fitVideo(url, cap, cb) {
    if (!/^data:video\//i.test(url) || url.length <= cap) { cb(url, ''); return; }
    try { toast('Optimising video…', 'video'); } catch (e) {}
    shrinkVideoDataUrl(url, cap, (out) => {
      if (out && out.length <= cap) cb(out, '');
      else cb('', 'video-too-big');
    });
  }
  /* avatar photo: data URL (browser compresses to 1400px JPEG .9; native pickImage returns 1400px JPEG 92) */
  function pickAvatarData(cb) {
    const N = window.MoetifyNative;
    if (N && typeof N.pickImage === 'function') {
      const id = uid('av');
      window.__moetifyPicked = window.__moetifyPicked || {};
      let done = false;
      const timer = setTimeout(() => { if (done) return; done = true; try { delete window.__moetifyPicked[id]; } catch (e) {} cb('', 'timeout'); }, 180000);
      window.__moetifyPicked[id] = (url, err) => {
        if (done) return; done = true; clearTimeout(timer);
        try { delete window.__moetifyPicked[id]; } catch (e) {}
        cb(String(url || ''), String(err || ''));
      };
      try { N.pickImage(id); } catch (e) { done = true; clearTimeout(timer); pickBrowserFile('image', (u, ty, er) => cb(u, er)); }
      return;
    }
    pickBrowserFile('image', (url, type, err) => cb(url, err));
  }
  function pickComposerMedia(kind) {
    pickNativeMedia(kind, (url, type, err) => {
      if (err) {
        if (err === 'cancelled') return;
        toast(err === 'video-too-big' || err === 'too-big' ? 'That file is too large — pick a smaller one' : 'Could not load that file', 'alert');
        return;
      }
      if (!url) return;
      const isVid = type === 'video' || /^data:video\//.test(url) || /\.(mp4|mov|webm|3gp)(\?|$)/i.test(url);
      if (isVid) {
        fitVideo(url, MAX_POST_MEDIA, (vout, ver) => {
          if (!vout) { toast(ver === 'video-too-big' ? 'That video is too large even after squeezing — trim it shorter' : 'Could not load that video', 'alert'); return; }
          UI.compVideo = vout; UI.compPhoto = ''; UI.compErr = '';
          changed();
        });
        return;
      } else {
        if (/^data:image\//.test(url) && url.length > MAX_POST_MEDIA) { toast('That photo is too large — pick a smaller one', 'alert'); return; }
        UI.compPhoto = url; UI.compVideo = ''; UI.compErr = '';
      }
      changed();
    });
  }

  /* ═══════════════════════ chat actions ═══════════════════════ */
  function pushMsg(threadId, fields, opts) {
    const t = threadById(threadId); const me = myEmail(); if (!t || !me) return null;
    if (fields && fields.media && fields.media.url) {
      const vurl = vaultMedia(fields.media.url);
      if (vurl !== fields.media.url) fields = Object.assign({}, fields, { media: Object.assign({}, fields.media, { url: vurl }) });
    }
    const m = Object.assign({ id: uid('m'), from: me, text: '', at: Date.now() }, fields || {});
    t.msgs.push(m);
    UI.msgDrafts[t.id] = '';
    UI.pendingSendAnim = m.id;
    persist();
    if (!opts || opts.receipts !== false) armReceipt(threadId, m.id);
    return m;
  }
  let receiptSeq = 0;
  function armReceipt(threadId, msgId) {
    /* v2.8.3: delivery and read receipts come from the recipient's device only.
       The sender never auto-stamps them, so a fresh message stays on the
       single tick until the other person's phone actually receives / opens it. */
    return ++receiptSeq;
  }
  function isViewingThread(threadId) { return !!(UI.open && UI.route === 'thread' && UI.params && UI.params.convId === threadId && !document.hidden); }
  /* v2.8.8: true when the open chat is with this peer — used to suppress
     message notifications + unread while the conversation is on screen. */
  function isViewingChatFor(peer) {
    try {
      if (!UI.open || UI.route !== 'thread' || !UI.params || document.hidden) return false;
      const t = threadById(UI.params.convId); if (!t) return false;
      if (!peer) return true;
      const p = String(peer).toLowerCase();
      const pid = peerOfThread(t);
      const em = emailOfUser(pid);
      return p === String(pid).toLowerCase() || (!!em && p === em);
    } catch (e) { return false; }
  }
  function refreshTicks(threadId) {
    try {
      const t = threadById(threadId); if (!t) return;
      for (const m of t.msgs) {
        if (m.from !== myEmail()) continue;
        const el = bodyEl && bodyEl.querySelector('.s2-mrow[data-msg="' + String(m.id).replace(/"/g, '') + '"] .s2-mticks');
        if (el) el.innerHTML = ticksHtml(m);
      }
    } catch (e) {}
  }

  function sendMessage(threadId, text, opts) {
    const t = threadById(threadId); const me = myEmail(); if (!t || !me) return false;
    const o = opts || {};
    const clean = trim(text).slice(0, 4000);
    if (!clean && !o.track && !o.media) return false;
    const fields = {};
    if (clean) fields.text = clean;
    if (o.track) { const tr = sanitizeTrack(o.track); if (tr) fields.track = tr; }
    if (o.media && o.media.url) {
      fields.media = { type: o.media.type === 'video' ? 'video' : 'image', url: String(o.media.url) };
      /* v2.9.2: GIFs and stickers keep their kind so they render unbubbled */
      if (o.media.gif || /^data:image\/gif/i.test(String(o.media.url))) fields.media.gif = true;
      if (o.media.sticker) fields.media.sticker = true;
    }
    if (UI.reply && UI.reply.threadId === t.id) {
      const src = t.msgs.find((x) => x.id === UI.reply.msgId);
      if (src) fields.replyTo = { id: src.id, from: src.from, text: String(src.text || '').slice(0, 120), kind: src.track ? 'track' : src.media ? src.media.type : 'text' };
      UI.reply = null;
    }
    const m = pushMsg(t.id, fields);
    if (!m) return false;
    UI.scrollBottom = true;
    haptic(5);
    notifyUser(peerOfThread(t), { type: 'message', threadId: t.id, text: clean ? clean.slice(0, 90) : (fields.track ? 'sent you a song: ' + fields.track.title : 'sent you a photo') });
    changed();
    scrollBottomSoon();
    return true;
  }
  function sendMedia(kind) {
    const t = threadById(UI.params.convId); if (!t) return;
    pickNativeMedia(kind, (url, type, err) => {
      if (err) {
        if (err === 'cancelled' || err === 'timeout') return;
        toast(err === 'video-too-big' || err === 'too-big' ? 'That file is too large — pick a smaller one' : 'Could not pick that file', 'alert');
        return;
      }
      if (!url) return;
      const isVid = type === 'video' || /^data:video\//.test(url) || /\.(mp4|mov|webm|3gp)(\?|$)/i.test(url);
      const cap = isVid ? MAX_CHAT_VID : MAX_CHAT_IMG;
      const gif = !isVid && /^data:image\/gif/i.test(url);
      if (isVid) {
        fitVideo(url, cap, (vout, ver) => {
          if (!vout) { toast(ver === 'video-too-big' ? 'That video is too large even after squeezing — trim it shorter' : 'Could not load that video', 'alert'); return; }
          sendMessage(t.id, '', { media: { type: 'video', url: vout } });
        });
        return;
      }
      if (/^data:/.test(url) && url.length > cap) { toast('That file is too large for preview - pick a smaller one', 'alert'); return; }
      sendMessage(t.id, '', { media: { type: 'image', url, gif } });
    });
  }
  /* v2.9.2: stickers / GIFs arriving from the keyboard (Gboard commitContent
     via MainActivity -> Social.onKeyboardMedia) or a paste. They are sent
     as image messages flagged gif/sticker so the bubble renders them clean. */
  function sendStickerData(url, mime, err) {
    if (err === 'too-big') { toast('That sticker is too large - pick a smaller one', 'alert'); return false; }
    if (!url) { toast('Could not load that sticker', 'alert'); return false; }
    const s = String(url);
    if (!/^data:image\//i.test(s)) { toast('That file is not an image', 'alert'); return false; }
    if (s.length > MAX_CHAT_IMG + 220 * 1024) { toast('That sticker is too large - pick a smaller one', 'alert'); return false; }
    if (!UI.open || UI.route !== 'thread') { toast('Open a chat to send stickers', 'link'); return false; }
    const t = threadById(UI.params.convId);
    if (!t) return false;
    const gif = /^data:image\/gif/i.test(s) || /gif/i.test(String(mime || ''));
    sendMessage(t.id, '', { media: { type: 'image', url: s, gif, sticker: !gif } });
    return true;
  }
  function onKeyboardMedia() {
    const N = window.MoetifyNative;
    if (!N || typeof N.takeKbMedia !== 'function') return false;
    let raw = '';
    try { raw = String(N.takeKbMedia() || ''); } catch (e) { return false; }
    if (!raw) return false;
    let d = null;
    try { d = JSON.parse(raw); } catch (e) { return false; }
    return sendStickerData(d && d.url, d && d.mime, d && d.err);
  }
  function onPasteMedia(e) {
    if (!UI.open || UI.route !== 'thread') return;
    try {
      const cd = e.clipboardData;
      if (!cd) return;
      let file = null;
      if (cd.files && cd.files.length) {
        for (const f of cd.files) { if (f && /^image\/(gif|png|webp|jpeg|jpg)$/i.test(f.type || '')) { file = f; break; } }
      }
      if (!file && cd.items) {
        for (const it of cd.items) { if (it && it.kind === 'file' && /^image\//i.test(it.type || '')) { file = it.getAsFile(); if (file) break; } }
      }
      if (!file) return;
      e.preventDefault();
      if (file.size > MAX_CHAT_IMG) { toast('That image is too large - pick a smaller one', 'alert'); return; }
      const fr = new FileReader();
      fr.onload = () => { const data = String(fr.result || ''); if (/^data:image\/gif/i.test(data) || file.type === 'image/gif') sendStickerData(data, file.type, ''); else compressDataUrl(data, 1280, 0.9, (out) => sendStickerData(out || data, file.type, '')); };
      fr.readAsDataURL(file);
    } catch (er) {}
  }
  function editMessage(threadId, msgId, text) {
    const t = threadById(threadId); if (!t) return;
    const m = t.msgs.find((x) => x.id === msgId); if (!m || m.from !== myEmail()) return;
    const clean = trim(text).slice(0, 4000);
    if (!clean) { toast('Message cannot be empty', 'alert'); return; }
    m.text = clean; m.editedAt = Date.now();
    UI.editMsg = null;
    persist(); UI.scrollBottom = false; changed(); toast('Message edited', 'check');
  }
  function deleteMessage(threadId, msgId) {
    const t = threadById(threadId); if (!t) return;
    t.msgs = t.msgs.filter((m) => m.id !== msgId);
    if (UI.reply && UI.reply.msgId === msgId) UI.reply = null;
    persist(); changed();
  }
  function deleteThread(threadId) {
    const t = threadById(threadId); if (!t) return;
    DB.threads = DB.threads.filter((x) => x.id !== threadId);
    delete prefs.readAt[threadId];
    savePrefs(); persist(true);
    toast('Chat deleted', 'trash');
    if (UI.route === 'thread' && UI.params.convId === threadId) back();
    else changed();
  }

  function clearThread(threadId) {
    const t = threadById(threadId); if (!t) return;
    t.msgs = []; t.readAt = Date.now();

    persist(); changed(); toast('Chat cleared', 'check');
  }
  function toggleReaction(threadId, msgId, glyph) {
    const t = threadById(threadId); const me = myEmail(); if (!t || !me) return;
    const m = t.msgs.find((x) => x.id === msgId); if (!m) return;
    const g = emojiItem(glyph) ? emojiItem(glyph).g : glyph;
    if (!m.react || typeof m.react !== 'object') m.react = {};
    const arr = (Array.isArray(m.react[g]) ? m.react[g] : []).map(lowEmail).filter(Boolean);
    const i = arr.indexOf(me);
    if (i >= 0) { arr.splice(i, 1); if (!arr.length) delete m.react[g]; else m.react[g] = arr; }
    else { arr.push(me); m.react[g] = Array.from(new Set(arr)).sort(); }
    /* v2.8.9: persist(true) notifies the cloud bridge immediately, and the
       updated react map is pushed to the thread right away so the other
       listener sees the chip without waiting for another message. */
    persist(true);
    if (isViewingThread(threadId)) { UI.scrollBottom = false; paint(); }
    else changed();
    try { if (window.MoetifyCloud && MoetifyCloud.onLocalChange) MoetifyCloud.syncSoon ? MoetifyCloud.syncSoon() : null; } catch (e) {}
    haptic(6);
  }
  function forwardMessage(srcThreadId, msgId, peerId) {
    const t = threadById(srcThreadId); const me = myEmail(); if (!t || !me) return;
    const src = t.msgs.find((x) => x.id === msgId); if (!src) return;
    const target = ensureThread(peerId); if (!target) { toast('Could not forward there', 'alert'); return; }
    const fields = {};
    if (src.text) fields.text = src.text;
    if (src.track) fields.track = Object.assign({}, src.track);
    if (src.media) fields.media = Object.assign({}, src.media);
    fields.forwarded = true;
    pushMsg(target.id, fields);
    UI.sheet = ''; UI.forwardFrom = null; UI.msgMenu = null;
    paintSheet(); paint(); updateBadgeDom();
    toast('Forwarded to ' + displayUser(peerOfThread(target)).name, 'send');
  }
  function copyText(text) {
    const s = String(text || '');
    if (!s) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(s).then(() => toast('Copied', 'link')).catch(() => toast('Could not copy', 'alert')); return; }
    } catch (e) {}
    toast('Could not copy', 'alert');
  }

  /* ═══════════════════════ routing (History-backed) ═══════════════════════ */
  function initialRoute(tab) {
    if (tab === 'inbox' || tab === 'chat' || tab === 'chats') return 'inbox';
    if (tab === 'profile') return 'profile';
    if (tab === 'discover' || tab === 'explore' || tab === 'find') return 'discover';
    if (tab === 'activity') return 'activity';
    if (tab === 'saved') return 'feed';
    return 'feed';
  }
  function navParams(route, params) {
    const p = Object.assign({}, params || {});
    if (route === 'profile' && !p.userId) p.userId = myId();
    if (route === 'editprofile' && !p.userId) p.userId = myId();
    return p;
  }
  function entryKey(route, params) {
    const p = params || {};
    return route + '|' + (p.convId || p.postId || p.userId || p.id || '') + '|' + (p.kind || '') + '|' + (p.uid || '');
  }
  function onEnter() {
    const r = UI.route, p = UI.params || {};
    if (r !== 'thread') stopTyping();
    /* presence: 'chat' only while this thread is actually on screen */
    try { syncChatPresence(); } catch (e) {}
    if (r === 'thread') {
      const t = threadById(p.convId);
      if (t) { markThreadRead(t); UI.scrollBottom = true; }
      UI.reply = null; UI.editMsg = null;
      /* chat time: audio only, park any playing video so nothing distracts */
      try { if (window.Features && Features.stopVideoMode) Features.stopVideoMode({ keep: true }); } catch (e) {}
    }
    if (r === 'activity') { rememberSeenAt(Date.now()); }
    if (r !== 'connections') { UI.connQuery = ''; UI.connCountry = 'All'; }
    if (r !== 'feed') UI.focusComp = false;
    UI.lastRouteKey = '';
  }
  function onLayerClosed(layer) {
    const idx = UI.navLayers.indexOf(layer);
    if (idx >= 0) UI.navLayers.splice(idx, 1);
    if (UI.closing) return;
    if (UI.history.length > 1) UI.history.pop();
    const top = UI.history[UI.history.length - 1] || { route: 'feed', params: {} };
    UI.route = top.route; UI.params = top.params || {};
    onEnter();
    changed();
  }
  function layerForEntry() {
    const layer = { __socialNav: true, close() { onLayerClosed(layer); } };
    return layer;
  }
  function adminChatPaused() {
    try {
      return !!(window.Admin && !Admin.isUnlocked() && !Admin.flag('chat'));
    } catch (e) { return false; }
  }
  function push(route, params) {
    if ((route === 'inbox' || route === 'thread') && adminChatPaused()) { try { UI.toast('Chat is paused right now', 'lock'); } catch (e) {} return; }
    dropAllInners();
    const entry = { route, params: navParams(route, params), layer: layerForEntry() };
    UI.history.push(entry);
    UI.navLayers.push(entry.layer);
    UI.route = entry.route; UI.params = entry.params; UI.lastRouteKey = ''; UI.navDir = 'in';
    onEnter();
    try { if (window.UI && window.UI.pushLayer) window.UI.pushLayer(entry.layer); } catch (e) {}
    changed();
  }
  function go(route, params) {
    if (route === 'profile' && !(params && params.userId)) params = { userId: myId() };
    const key = entryKey(route, navParams(route, params));
    if (key === entryKey(UI.route, UI.params)) { UI.lastRouteKey = ''; UI.navDir = 'none'; changed(); return; }
    push(route, params);
  }
  /* v2.7: root tabs are peers. Switching replaces the Social root in place —
     no pushed layers, no history entries — so Back never replays tabs. */
  function switchRoot(target) {
    const route = target || 'feed';
    const params = route === 'profile' ? { userId: myId() } : {};
    UI.navDir = 'in';
    try {
      const ROOTS = ['feed', 'discover', 'inbox', 'profile'];
      const fi = ROOTS.indexOf(UI.route), ti = ROOTS.indexOf(route);
      UI.rootSettle = UI.swipeDir ? (UI.swipeDir > 0 ? 1 : -1) : (fi >= 0 && ti >= 0 && ti !== fi ? (ti > fi ? 1 : -1) : 0);
      UI.swipeDir = 0;
    } catch (e) { UI.rootSettle = 0; }
    if (!UI.open) { open({ tab: route === 'feed' ? 'feed' : route }); return true; }
    if (route === 'feed' && UI.route === 'feed' && !UI.navLayers.length && !UI.picker.open && !UI.sheet && !UI.closing) {
      UI.params = {}; UI.scrollBottom = false; changed(); return true;
    }
    dropAllInners();
    const steps = Math.max(0, ((window.UI && typeof window.UI.depth === 'function') ? window.UI.depth() : 0) - 1);
    try { if (window.UI && typeof window.UI.dropAllLayersExcept === 'function') window.UI.dropAllLayersExcept(UI.layer); } catch (e) {}
    UI.navLayers = [];
    UI.closing = false;
    UI.history = [{ route: route, params: params, layer: UI.layer }];
    UI.route = route; UI.params = params; UI.lastRouteKey = ''; UI.scrollBottom = false;
    UI.picker.open = false; UI.reply = null; UI.editMsg = null; UI.sheet = ''; UI.sheetCtx = null;
    if (steps > 0) {
      try {
        if (window.UI && typeof window.UI.goBackSteps === 'function') window.UI.goBackSteps(steps, 750);
        else { if (window.UI && window.UI.muteBack) window.UI.muteBack(750); history.go(-steps); }
      } catch (e) {}
    }
    onEnter(); changed();
    return true;
  }
  /* legacy jump-to-feed kept for explicit "go Home" actions (not Back) */
  function jumpFeedHome() { return switchRoot('feed'); }
  /* v2.4: leaving a chat thread lands on the Chat list (inbox), one step. */
  function jumpInbox() { return switchRoot('inbox'); }
  /* ═══ v2.5.2 Back rule: one route per step ═══════════════════════════
     A pushed Social route (post, profile, edit profile, settings, playlist,
     connections, a chat thread…) returns to the exact route it came from via
     the UI layer stack. Chat threads therefore land on whichever route
     opened them (normally the Chat list). Only at the root feed does Back
     leave Social. */
  function backOne() { UI.navDir = 'out';
    if (!UI.open) return false;
    dropAllInners();
    if (UI.navLayers.length) {
      const top = UI.navLayers[UI.navLayers.length - 1];
      try {
        const stackTop = window.UI && window.UI.topLayer ? window.UI.topLayer() : null;
        if (window.UI && typeof window.UI.popTop === 'function' && stackTop === top) window.UI.popTop();
        else if (window.UI && typeof window.UI.closeLayer === 'function') window.UI.closeLayer(top);
        else top.close();
      } catch (e) { try { top.close(); } catch (er) {} }
      return true;
    }
    if (UI.route !== 'feed' || UI.picker.open) {
      /* defensively settle a stray route that has no pushed layer */
      UI.closing = true;
      UI.route = 'feed'; UI.params = {}; UI.lastRouteKey = ''; UI.scrollBottom = false;
      UI.picker.open = false; UI.reply = null; UI.editMsg = null;
      UI.sheet = ''; UI.sheetCtx = null;
      UI.closing = false;
      try {
        if (window.UI && window.UI.hasLayers && window.UI.hasLayers()
          && window.UI.topLayer && window.UI.topLayer() === UI.layer) window.UI.popTop();
      } catch (e) {}
      onEnter(); changed();
      return true;
    }
    return false;
  }
  function back() {
    if (!UI.open) return false;
    if (backOne()) return true;
    if (UI.route === 'feed' && !UI.navLayers.length) { close(); return true; }
    return true;
  }
  function isForeignTop() {
    try {
      const top = window.UI && window.UI.topLayer ? window.UI.topLayer() : null;
      return !!(top && top !== UI.layer && !top.__socialNav && !top.__s2inner);
    } catch (e) { return false; }
  }
  function handleBack() {
    if (!UI.open) return false;
    if (isForeignTop()) return false;
    if (hasInner()) {
      const ks = Object.keys(innerMap);
      closeInner(ks[ks.length - 1]);
      return true;
    }
    if (UI.route === 'feed' && !UI.navLayers.length && !UI.picker.open && !UI.sheet) { close(); return true; }
    if (backOne()) return true;
    return false;
  }
  function setRouteTab(tab) {
    const r = initialRoute(tab);
    switchRoot(r);
  }
  /* v3.0.1: build the Feed DOM while the app is idle so the first tap on
     Social only fades in a ready tree instead of parsing the whole feed on
     the open frame (that first paint was the 300 ms hitch). */
  let prewarmed = false;
  function prewarm() {
    try {
      if (prewarmed || !mounted || !root || UI.open || !signedIn()) return;
      prewarmed = true;
      /* v3.1.7: the dock opens Social on the profile root, so prewarm THAT
         tree (previously the feed was built and thrown away on first tap). */
      const pr = 'profile';
      UI.route = pr; UI.params = navParams(pr, { userId: myId() }); UI.history = [{ route: pr, params: UI.params, layer: null }]; UI.lastRouteKey = '';
      const h = headHtml(), b = bodyHtml(), f = footHtml();
      panelEl.className = 's2-panel is-profile';
      if (h !== lastHead) { headEl.innerHTML = h; lastHead = h; }
      if (b !== lastBody) { bodyEl.innerHTML = b; lastBody = b; }
      lastBodyRoute = pr;
      lastThreadId = ''; lastThreadCount = 0;
      if (f !== lastFoot) { footEl.innerHTML = f; lastFoot = f; }
      footEl.hidden = !f;
      try { hydratePicker(); } catch (e) {}
    } catch (e) {}
  }
  function open(opts) {
    const o = opts || {};
    try {
      if (window.Admin && !Admin.isUnlocked() && !Admin.flag('social')) { UI.toast('Social is paused right now', 'lock'); return; }
    } catch (e) {}
    if (!signedIn()) return;
    try { const ss = Math.max(Number(prefs.seenAt) || 0, savedSeenAt()); if (ss > (Number(prefs.seenAt) || 0)) prefs.seenAt = ss; if (!ss && UI.route !== 'activity') rememberSeenAt(Date.now()); } catch (e) {}
    if (o.tab === 'inbox' || o.tab === 'thread') { try { if (window.MoetifyAuth && MoetifyAuth.askNotifOnce) MoetifyAuth.askNotifOnce(); } catch (e) {} }
    normalizeThreads(); normalizeReceipts();
    try { migrateLegacyMedia(); } catch (e) {}
    if (UI.open) {
      if (o.tab) {
        const r = initialRoute(o.tab);
        const target = r === 'profile' ? { userId: myId() } : {};
        dropAllInners();
        if (entryKey(r, target) !== entryKey(UI.route, UI.params)) push(r, target); else changed();
      } else { dropAllInners(); changed(); }
      return;
    }
    if (o.track) { const tr = sanitizeTrack(o.track); if (tr) { UI.compTrack = tr; UI.compErr = ''; } }
    if (o.userId) UI.params = { userId: String(o.userId) };
    UI.closing = false;
    UI.history = [];
    const r = o.tab ? initialRoute(o.tab) : 'feed';
    UI.history.push({ route: r, params: navParams(r, {}), layer: null });
    UI.route = r; UI.params = UI.history[0].params; UI.lastRouteKey = '';
    UI.navLayers = [];
    UI.open = true;
    UI.layer = { __socialRoot: true, close() { hardClose(); } };
    try { if (window.UI && typeof window.UI.pushLayer === 'function') window.UI.pushLayer(UI.layer); } catch (e) {}
    try { if (root) root.style.display = ''; } catch (e) {}
    UI.justOpened = true;
    onEnter();
    paintBrand();
    paint();
    scrollBottomSoon();
    emit();
  }
  function close() {
    if (!UI.open) return;
    /* v2.5.4: unwind every history entry this stack still owns (pushed
       routes + inner layers, including entries orphaned when a sheet was
       replaced). depth lives in ui.js so it matches what was actually pushed. */
    const count = (window.UI && typeof window.UI.depth === 'function')
      ? window.UI.depth()
      : (UI.history.length + Object.keys(innerMap).length);
    UI.closing = true;
    dropAllInners();
    UI.navLayers.slice().forEach((l) => { try { window.UI.dropLayer(l); } catch (e) {} });
    UI.navLayers = [];
    if (UI.layer) { try { window.UI.dropLayer(UI.layer); } catch (e) {} }
    UI.layer = null;
    UI.closing = false;
    hardClose();
    if (count > 0) {
      try {
        if (window.UI && typeof window.UI.goBackSteps === 'function') window.UI.goBackSteps(count, 650);
        else { if (window.UI && window.UI.muteBack) window.UI.muteBack(650); history.go(-count); }
      } catch (e) {}
    }
  }
  function hardClose() {
    try { unbindSocialKb(); } catch (e) {}
    UI.open = false; UI.layer = null; UI.navLayers = [];
    UI.sheet = ''; UI.msgMenu = null; UI.forwardFrom = null; UI.viewer = null;
    UI.picker.open = false; UI.reply = null; UI.editMsg = null;
    if (UI.edit && UI.route === 'editprofile') UI.edit = null;
    try { stopTyping(); syncChatPresence(); } catch (e) {}
    try { paintSheet(); } catch (e) {}
    paintBrand();
    paint();
    try { emit(); } catch (e) {}
    prewarmed = false;
    try { setTimeout(() => { try { prewarm(); } catch (e) {} }, 900); } catch (e) {}
  }

  /* keep chrome (brand avatar on Home, tab dot) fresh */

  /* v3.1.6: synchronous avatar markup for freshly rendered topbars (no flash) */
  function topbarAv() {
    try {
      const signed = signedIn();
      return signed ? avHtml(myUser(), 'brand') : U.logo(32);
    } catch (e) { return U.logo(32); }
  }
  /* new topbar nodes (tab switches, Home remounts) get the avatar immediately */
  (function watchBrand() {
    /* v3.1.9: disabled. The app-wide subtree MutationObserver ran a DOM query
       on every single mutation (every menu mount, every card paint). Tab
       mounts and Social's own open/changed paths call paintBrand directly. */
    return;
    try {
      let queued = false;
      const obs = new MutationObserver(() => {
        if (queued) return;
        /* only repaint when a freshly mounted topbar avatar still lacks its key */
        const pending = document.querySelector('[data-social-brand-av]:not([data-brand-key])');
        if (!pending) return;
        queued = true;
        setTimeout(() => { queued = false; try { paintBrand(); } catch (e) {} }, 30);
      });
      const start = () => { const root = document.getElementById('app') || document.body; if (root) obs.observe(root, { childList: true, subtree: true }); };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
    } catch (e) {}
  })();

  function paintBrand() {
    try {
      const signed = signedIn();
      const u = signed ? myUser() : null;
      /* v2.9.2: never put the avatar data URL itself in the cache key - a
         picked photo is a ~1.7MB base64 string, and writing it into
         data-brand-key froze the UI on Save profile and on every paint. */
      const key = signed ? [u && u.id, u && u.name, u && u.username, String(mediaRes(u && u.avatar) || '').length, u && u.avatarPreset, String((u && u.cover) || '').length].join('|') : 'out';
      /* v2.5.2: paint per element, not per global key. Home's shell can be
         rebuilt (fresh launch, tab remount, launch film, login) while the
         account did not change — the new node must still get the avatar. */
      document.querySelectorAll('[data-social-brand-av]').forEach((el) => {
        if (el.dataset.brandKey === key && el.firstElementChild) return;
        el.dataset.brandKey = key;
        el.innerHTML = signed ? avHtml(u, 'brand') : U.logo(32);
      });
      const dot = badgeTotal() > 0;
      document.querySelectorAll('[data-social-brand-dot]').forEach((el) => { el.hidden = !dot; });
      document.querySelectorAll('[data-act="open-social"]').forEach((el) => {
        el.classList.toggle('has-unread', dot);
        el.setAttribute('aria-label', dot ? 'MOETIFY Social — ' + badgeTotal() + ' new' : 'MOETIFY Social — feed, profile, chat');
      });
    } catch (e) {}
  }
  function updateBadgeDom() {
    try {
      const msgs = Math.max(unreadMessages(), badgeTotal());
      const txt = msgs > 99 ? '99+' : (msgs > 0 ? String(msgs) : '');
      document.querySelectorAll('[data-social-badge], .tab-chat [data-social-dot], .tab-social [data-social-dot]').forEach((el) => {
        if (!el.hasAttribute('data-social-badge')) el.setAttribute('data-social-badge', '');
        if (el.dataset.badgeVal === txt) return;
        el.dataset.badgeVal = txt;
        el.textContent = txt;
        el.classList.toggle('on', msgs > 0);
        el.hidden = msgs <= 0;
      });
      const unreadN = unreadMessages();
      document.querySelectorAll('[data-s2badge="inbox"]').forEach((el) => {
        const txt2 = unreadN > 99 ? '99+' : (unreadN > 0 ? String(unreadN) : '');
        if (el.dataset.badgeVal === txt2) return;
        el.dataset.badgeVal = txt2;
        el.textContent = txt2;
        el.classList.toggle('on', unreadN > 0);
        el.hidden = unreadN <= 0;
      });
      const tab = document.querySelector('.tab-chat, .tab-social');
      if (tab) {
        const on = msgs > 0 ? '1' : '0';
        if (tab.dataset.badgeOn !== on) { tab.dataset.badgeOn = on; tab.classList.toggle('has-unread', msgs > 0); }
      }
      paintBrand();
    } catch (e) {}
  }

  /* ═══════════════════════ inner layers (sheet / picker / viewer) ═══════════ */
  const innerMap = {};
  function hasInner() { return Object.keys(innerMap).length > 0; }
  function dropAllInners() {
    Object.keys(innerMap).forEach((k) => {
      const l = innerMap[k];
      delete innerMap[k];
      try { window.UI && window.UI.dropLayer ? window.UI.dropLayer(l) : l.close(); }
      catch (e) { try { l.close(); } catch (e2) {} }
    });
  }
  function openInner(kind, teardown) {
    try { if (msgPop) closeMsgPop(); } catch (e) {}
    dropAllInners();
    const layer = {
      __s2inner: kind,
      close() {
        if (innerMap[kind] === layer) delete innerMap[kind];
        try { teardown(); } catch (e) { console.error('[social] inner close', e); }
      },
    };
    innerMap[kind] = layer;
    try { if (window.UI && window.UI.pushLayer) window.UI.pushLayer(layer); } catch (e) {}
    return layer;
  }
  function closeInner(kind) {
    const l = innerMap[kind];
    if (!l) return;
    try { if (window.UI && window.UI.closeLayer) window.UI.closeLayer(l); else l.close(); } catch (e) { l.close(); }
  }

  /* ═══════════════════════ small view helpers ═══════════════════════ */
  function ic(name, size) { return ico(name, size); }
  function sp() { return '<span class="s2-sp"></span>'; }
  function closeBtn() { return `<button class="s2-ib" type="button" data-sact="close" aria-label="Close Social">${ic('x', 20)}</button>`; }
  function backBtn(label) { return `<button class="s2-ib" type="button" data-sact="back" aria-label="${esc(label || 'Back')}">${ic('back', 21)}</button>`; }
  function topRow(left, center, right) {
    return `<div class="s2-top"><div class="s2-top-l">${left || sp()}</div><div class="s2-top-c">${center || ''}</div><div class="s2-top-r">${right || sp()}</div></div>`;
  }
  function emptyBox(icon, title, sub, btn) {
    return `<div class="s2-empty"><span class="s2-empty-ic">${ic(icon, 30)}</span><b>${esc(title)}</b><em>${esc(sub || '')}</em>${btn || ''}</div>`;
  }
  function followBtn(uid, small) {
    /* v2.8.10: private accounts cannot be followed - they are invisible. */
    if (!uid || isMe(uid) || isBlocked(uid) || privateByKey(uid)) return '';
    const on = isFollowing(uid);
    const back = !on && followsYou(uid);
    return `<button class="s2-fbtn${small ? ' sm' : ''}${on ? ' on' : ''}${back ? ' back' : ''}" type="button" data-sact="follow" data-id="${esc(uid)}" aria-pressed="${on}">${on ? 'Following' : (back ? 'Follow back' : 'Follow')}</button>`;
  }
  function msgBtn(uid) {
    if (!uid || isMe(uid) || isBlocked(uid) || privateByKey(uid)) return '';
    return `<button class="s2-msgbtn" type="button" data-sact="chat-with" data-uid="${esc(uid)}" aria-label="Message ${esc(displayUser(uid).name)}">${ic('chat', 17)}</button>`;
  }
  function playMini(track) {
    if (!track) return '';
    return `<span class="s2-listen"><i>${ic('wave', 13)}</i><span><b>${esc(track.title)}</b> · ${esc(track.artist || '')}</span></span>`;
  }

  function trackCard(track, opts) {
    if (!track || !track.title) return '';
    const ds = opts && opts.postId ? ` data-post="${esc(opts.postId)}" data-sact="play-track"` : (opts && opts.attrs) || '';
    const art = imageSrc(track.artworkUrl || '');
    const meta = [track.artist, track.duration ? fmtTime(track.duration) : ''].filter(Boolean).join(' · ');
    const playing = isPlayingTrack(track);
    const vid = String(track.videoId || track.video_id || '');
    return `<button class="s2-track${playing ? ' playing' : ''}" type="button" data-vid="${esc(vid)}" ${ds} aria-label="Play ${esc(track.title)}">
      <span class="s2-track-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}<i>${ic('music', 19)}</i></span>
      <span class="s2-track-txt"><b>${esc(track.title)}</b><span>${esc(meta)}</span></span>
      <span class="s2-track-play"><i class="tp-play">${ic('play', 15)}</i><i class="tp-pause">${ic('pause', 15)}</i></span>
    </button>`;
  }
  function isPlayingTrack(track) {
    try {
      const c = window.Player && Player.current;
      if (!c || !track) return false;
      const on = !!(window.Player && Player.playing);
      return on && String(c.video_id) === String(track.videoId || track.video_id);
    } catch (e) { return false; }
  }

  /* ── v2.5.2: length / seek control on a song sent in chat ─────────── */
  let pendingMsgSeek = null;
  let seekDrag = null;
  let msgSeekRows = null;
  function msgTrackTotal(tr) { const d = Number(tr && (tr.duration || tr.duration_sec)) || 0; return d > 0 ? d : 0; }
  function msgTrackHtml(t, m) {
    const tr = sanitizeTrack(m.track);
    if (!tr) return '';
    const dur = msgTrackTotal(tr) || Number(m.track.duration) || 0;
    const card = trackCard(m.track, { attrs: `data-sact="play-msg-track" data-tid="${esc(t.id)}" data-mid="${esc(m.id)}"` });
    return `<div class="s2-mtrack" data-tid="${esc(t.id)}" data-mid="${esc(m.id)}">${card}
      <div class="s2-mseek" data-sact="seek-msg-track" data-tid="${esc(t.id)}" data-mid="${esc(m.id)}" role="slider" tabindex="0" aria-label="Seek song" aria-valuemin="0" aria-valuemax="${Math.round(dur)}" aria-valuenow="0">
        <span class="s2-mseek-rail"><i class="s2-mseek-fill"></i><b class="s2-mseek-knob"></b></span>
        <span class="s2-mseek-t">0:00 / ${fmtTime(dur)}</span>
      </div></div>`;
  }
  function seekRowFor(tid, mid) {
    if (!root) return null;
    try {
      const q = (s) => String(s || '').replace(/["\\]/g, '\\$&');
      return root.querySelector('.s2-mtrack[data-tid="' + q(tid) + '"][data-mid="' + q(mid) + '"]');
    } catch (e) { return null; }
  }
  function seekRatioFromX(el, x) {
    if (!el) return 0;
    const rail = el.querySelector('.s2-mseek-rail') || el;
    const r = rail.getBoundingClientRect();
    return r.width > 0 ? Math.max(0, Math.min(1, (x - r.left) / r.width)) : 0;
  }
  function paintSeekDom(row, ratio, label) {
    if (!row) return;
    const bar = row.querySelector('.s2-mseek'); if (!bar) return;
    const r = Math.max(0, Math.min(1, Number(ratio) || 0));
    const pct = (r * 100).toFixed(2) + '%';
    const fill = bar.querySelector('.s2-mseek-fill');
    const knob = bar.querySelector('.s2-mseek-knob');
    const tm = bar.querySelector('.s2-mseek-t');
    if (fill) fill.style.width = pct;
    if (knob) knob.style.left = pct;
    if (tm && label != null) tm.textContent = label;
    bar.setAttribute('aria-valuenow', String(Math.round(r * (Number(bar.getAttribute('aria-valuemax')) || 0))));
  }
  function syncMsgSeek() {
    if (!mounted || !root || !UI.open || UI.route !== 'thread') return;
    /* v2.5.4: cached row lookup; bail before touching Player when the open
       thread has no song cards (most threads) */
    let rows = msgSeekRows;
    if (!rows || !rows.length || !root.contains(rows[0])) {
      rows = msgSeekRows = Array.prototype.slice.call(root.querySelectorAll('.s2-mtrack'));
    }
    if (!rows.length) return;
    let cur = null, dur = 0, pos = 0, playing = false;
    try { cur = window.Player && Player.current; dur = Number(window.Player && Player.dur) || 0; pos = Number(window.Player && Player.pos) || 0; playing = !!(window.Player && Player.playing); } catch (e) {}
    const vid = cur ? String(cur.video_id || '') : '';
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row.isConnected || row.classList.contains('seek-drag')) continue;
      const t = threadById(row.dataset.tid); if (!t) continue;
      const m = (t.msgs || []).find((x) => x.id === row.dataset.mid); if (!m || !m.track) continue;
      const tr = sanitizeTrack(m.track); if (!tr) continue;
      const on = !!vid && String(tr.videoId || tr.video_id) === vid;
      const total = (on && dur > 0) ? dur : (msgTrackTotal(tr) || Number(m.track.duration) || 0);
      const p = on ? Math.min(Math.max(0, pos), total || pos) : 0;
      if (row.classList.contains('on') !== on) row.classList.toggle('on', on);
      if (row.classList.contains('playing') !== (on && playing)) row.classList.toggle('playing', on && playing);
      const bar = row.querySelector('.s2-mseek');
      if (bar) {
        const max = String(Math.round(total || 0));
        if (bar.getAttribute('aria-valuemax') !== max) bar.setAttribute('aria-valuemax', max);
      }
      paintSeekDom(row, total > 0 ? p / total : 0, fmtTime(p) + ' / ' + fmtTime(total || 0));
    }
  }
  function seekMsgTrack(tid, mid, ratio) {
    const t = threadById(tid); if (!t) return;
    const m = (t.msgs || []).find((x) => x.id === mid); if (!m || !m.track) return;
    const tr = sanitizeTrack(m.track); if (!tr) return;
    const r = Math.max(0, Math.min(1, Number(ratio) || 0));
    let cur = null;
    try { cur = window.Player && Player.current; } catch (e) {}
    const vid = String(tr.videoId || tr.video_id);
    const same = !!(cur && String(cur.video_id || '') === vid);
    const durHint = msgTrackTotal(tr) || Number(m.track.duration) || 0;
    if (!same) {
      playSocialTrack(tr, false);
      /* apply the scrubbed position as soon as the stream reports a duration */
      pendingMsgSeek = { vid, ratio: r, until: Date.now() + 20000 };
    } else {
      let real = 0;
      try { real = Number(Player.dur) || 0; } catch (e) {}
      try { Player.seek(r * (real || durHint)); } catch (e) {}
      pendingMsgSeek = null;
    }
    const row = seekRowFor(tid, mid);
    if (row) { row.classList.add('on'); paintSeekDom(row, r, fmtTime(r * durHint) + ' / ' + fmtTime(durHint)); }
    try { haptic(5); } catch (e) {}
  }
  function applyPendingMsgSeek() {
    if (!pendingMsgSeek) return;
    if (Date.now() > pendingMsgSeek.until) { pendingMsgSeek = null; return; }
    let cur = null, dur = 0, loading = false;
    try {
      cur = window.Player && Player.current;
      dur = Number(Player.dur) || 0;
      loading = !!(Player.S && Player.S.loading === true && !Player.playing);
    } catch (e) {}
    if (!cur || String(cur.video_id || '') !== pendingMsgSeek.vid || !(dur > 0) || loading) return;
    const target = pendingMsgSeek.ratio * dur;
    pendingMsgSeek = null;
    try { Player.seek(target); } catch (e) {}
  }
  function paintSeekDrag(ratio) {
    if (!seekDrag) return;
    const sd = seekDrag; const t = threadById(sd.tid);
    const m = t && (t.msgs || []).find((x) => x.id === sd.mid);
    if (!m || !m.track) return;
    const tr = sanitizeTrack(m.track);
    let total = msgTrackTotal(tr) || Number(m.track.duration) || 0;
    try {
      const cur = window.Player && Player.current; const dur = Number(window.Player && Player.dur) || 0;
      if (cur && dur > 0 && String(cur.video_id || '') === String(tr.videoId || tr.video_id)) total = dur;
    } catch (e) {}
    paintSeekDom(sd.wrap, ratio, fmtTime(ratio * total) + ' / ' + fmtTime(total));
  }

  /* ═══════════════════════ header ═══════════════════════ */
  /* v2.8.9: shared brand pill — avatar (opens my profile) + glowing MOETIFY
     wordmark. Rendered in every Social root header so it never disappears. */
  function socialBrandHtml(variant) {
    let u = null;
    try { if (signedIn()) u = myUser(); } catch (e) {}
    const av = u ? avHtml(u, 'nav') : U.logo(28);
    return `<div class="s2-brand${variant === 'compact' ? ' compact' : ''}">
      <button class="s2-brand-av" type="button" data-sact="go" data-route="profile" aria-label="Your profile">${av}</button>
      <button class="s2-brand-word" type="button" data-sact="go" data-route="feed" aria-label="MOETIFY Home"><span class="s2-brand-moet">MOETIFY</span><em>Social</em></button>
    </div>`;
  }
  function headHtml() {
    const r = UI.route, p = UI.params || {};
    if (r === 'feed') {
      const acts = newActivityCount();
      return `<div class="s2-top s2-top-feed">
        <div class="s2-top-l">${socialBrandHtml()}</div>
        <div class="s2-top-r">
          <button class="s2-ib s2-bell${acts ? ' has-dot' : ''}" type="button" data-sact="go" data-route="activity" aria-label="Notifications${acts ? ' - ' + acts + ' new' : ''}">${ic('bell', 21)}${acts ? `<i class="s2-dot-n">${acts > 9 ? '9+' : acts}</i>` : ''}</button>
        </div>
      </div>`;
    }
    if (r === 'post') {
      const post = postById(p.postId);
      const own = post && isMe(post.author);
      return topRow(backBtn(), `<div class="s2-title">Post</div>`, own ? `<button class="s2-ib" type="button" data-sact="delete-post" data-id="${esc(post.id)}" aria-label="Delete post">${ic('trash', 19)}</button>` : sp());
    }
    if (r === 'discover') {
      return `<div class="s2-top s2-top-discover">
        <div class="s2-top-l">${socialBrandHtml()}</div>
        <div class="s2-top-c"><div class="s2-htitle center"><b>Explore</b><em>people, playlists, what's playing</em></div></div>
        <div class="s2-top-r"><button class="s2-ib" type="button" data-sact="new-chat" aria-label="New message">${ic('edit', 20)}</button></div>
      </div>`;
    }
    if (r === 'profile') {
      const own = isMe(p.userId || myId());
      const u = displayUser(p.userId || myId());
      /* v2.8.9: the profile + glowing MOETIFY brand is permanent — it shows on
         my profile, Explore, Home and Chats headers, never only on one tab. */
      if (own) {
        return `<div class="s2-top s2-top-profile">
          <div class="s2-top-l">${socialBrandHtml()}</div>
          <div class="s2-top-r"><button class="s2-ib" type="button" data-sact="open-settings" aria-label="Profile settings">${ic('settings', 20)}</button></div>
        </div>`;
      }
      return `<div class="s2-top s2-top-profile">
        <div class="s2-top-l">${backBtn()}${socialBrandHtml('compact')}</div>
        <div class="s2-top-r">${msgBtn(u.id)}</div>
      </div>`;
    }
    if (r === 'editprofile') return topRow(backBtn(), `<div class="s2-title">Edit profile</div>`, sp());
    if (r === 'connections') {
      const kind = p.kind === 'following' ? 'following' : 'followers';
      return topRow(backBtn(), `<div class="s2-title">${kind === 'following' ? 'Following' : 'Followers'}</div>`, sp());
    }
    if (r === 'artists') return topRow(backBtn(), `<div class="s2-title">Artists</div>`, sp());
    if (r === 'activity') return topRow(backBtn(), `<div class="s2-title">Activity</div>`, sp());
    if (r === 'inbox') {
      const un = unreadMessages();
      const me = myUser();
      return `<div class="s2-top s2-top-inbox">
        <div class="s2-top-l">${socialBrandHtml()}</div>
        <div class="s2-top-c"><div class="s2-htitle center"><b>Chats</b><em>${un ? un + ' unread' : 'MOETIFY messages'}</em></div></div>
        <div class="s2-top-r"><button class="s2-ib" type="button" data-sact="new-chat" aria-label="New message">${ic('edit', 20)}</button></div>
      </div>`;
    }
    if (r === 'thread') {
      const t = threadById(p.convId);
      const peer = t ? displayUser(peerOfThread(t)) : null;
      if (!peer) return topRow(backBtn(), `<div class="s2-title">Chat</div>`, sp());
      const tr = listeningFor(peer.id);
      /* v2.8.9: back, avatar, name + @username in one aligned cluster. The
         header background/border never changes with composer focus. */
      return `<div class="s2-top s2-top-thread">
        <div class="s2-top-l">${backBtn()}</div>
        <button class="s2-top-c s2-th-meta" type="button" data-sact="open-profile" data-id="${esc(peer.id)}">
          <span class="s2-th-who">${avLiveHtml(peer, 'nav')}</span>
          <span class="s2-th-txt">
            <b><span class="s2-th-nm">${esc(peerDisplayName(t, peer))}</span>${badgeSeal(peer)}${isLivePeer(peer.id) ? presDotHtml(peer.id) : ''}</b>
            <em><span class="s2-th-brand" aria-label="MOETIFY">MOETIFY</span><span class="s2-th-user">@${esc(peer.username || 'listener')}</span>${tr ? `<span class="s2-th-live"><i class="s2-live-dot"></i>${esc(tr.title)}</span>` : ''}</em>
          </span>
        </button>
        <div class="s2-top-r"><button class="s2-ib s2-draft-toggle${draftOn() ? ' on' : ''}" type="button" data-sact="toggle-draft" aria-label="Live typing preview" aria-pressed="${draftOn() ? 'true' : 'false'}" title="Live typing preview">${ic('eye', 19)}</button><button class="s2-ib" type="button" data-sact="chat-opts" data-id="${esc(t.id)}" aria-label="Chat options">${ic('dots', 20)}</button></div>
      </div>`;
    }
    if (r === 'playlist') {
      return topRow(backBtn(), `<div class="s2-title">Playlist</div>`, sp());
    }
    return topRow(sp(), `<div class="s2-title">MOETIFY</div>`, closeBtn());
  }

  /* ═══════════════════════ onboarding (first login) ═══════════════════════ */
  function onbState() {
    const u = (window.MoetifyAuth && typeof MoetifyAuth.userForEmail === 'function' && MoetifyAuth.userForEmail(myEmail())) || {};
    if (!UI.onb.username && u.username) UI.onb.username = u.username;
    return u;
  }
  function onboardingNeeded() {
    try { return !!(window.MoetifyAuth && typeof MoetifyAuth.needsOnboarding === 'function' && MoetifyAuth.needsOnboarding()); } catch (e) { return false; }
  }
  function onboardingHtml() {
    const st = UI.onb;
    const u = onbState();
    const email = myEmail();
    const fake = { id: myId(), name: (st.step === 2 ? (st.name || '') : (u.name || 'Listener')) || 'Listener', avatarPreset: u.avatarPreset, avatar: u.avatar };
    const preview = avHtml(fake, 'xl');
    if (st.step === 1) {
      return `<div class="s2-onb-card" role="dialog" aria-modal="true" aria-label="Choose your username">
        <div class="s2-onb-steps"><i class="on"></i><i></i></div>
        <div class="s2-onb-kicker">Step 1 of 2</div>
        <h2>Pick your username</h2>
        <p>This is how people find and tag you on MOETIFY. Lowercase letters, numbers or underscore — 3 to 24 characters.</p>
        <label class="s2-onb-lab" for="s2-onb-username">Username</label>
        <div class="s2-at-wrap s2-onb-at"><span>@</span><input class="s2-onb-inp" id="s2-onb-username" data-s2inp="onb-username" maxlength="24" placeholder="username" value="${esc(st.username || '')}" autocapitalize="off" autocomplete="off" spellcheck="false"></div>
        <div class="s2-onb-err" role="alert">${esc(st.error || '')}</div>
        <button class="s2-onb-btn" type="button" data-sact="onb-next">${st.busy ? 'Checking…' : 'Continue'}</button>
        <div class="s2-onb-email">${ic('user', 13)}<span>${esc(email || '')}</span></div>
      </div>`;
    }
    return `<div class="s2-onb-card" role="dialog" aria-modal="true" aria-label="Choose your display name">
      <div class="s2-onb-steps"><i class="on"></i><i class="on"></i></div>
      <div class="s2-onb-toprow"><div class="s2-onb-kicker">Step 2 of 2</div><button class="s2-onb-skipbtn" type="button" data-sact="onb-skip-name">Skip</button></div>
      <h2>What should we call you?</h2>
      <p>Your display name is shown on your profile, posts and chats. You can change it anytime in Edit profile.</p>
      <div class="s2-onb-av"><span class="s2-onb-avprev">${preview}</span><span class="s2-onb-avinfo"><b>@${esc(st.username || '')}</b><span>${esc(email || '')}</span></span></div>
      <label class="s2-onb-lab" for="s2-onb-name">Display name</label>
      <input class="s2-onb-inp" id="s2-onb-name" data-s2inp="onb-name" maxlength="60" placeholder="Your name" value="${esc(st.name || '')}" autocapitalize="words" autocomplete="off" data-lpignore="true">
      <div class="s2-onb-err" role="alert">${esc(st.error || '')}</div>
      <button class="s2-onb-btn" type="button" data-sact="onb-next">${st.busy ? 'Saving…' : 'Start listening'}</button>
      <button class="s2-onb-skip" type="button" data-sact="onb-back">Back</button>
    </div>`;
  }
  function drawOnboarding() {
    if (!onbEl) return;
    const show = !!(UI.open && signedIn() && onboardingNeeded());
    try { document.documentElement.classList.toggle('s2-onb-open', show); } catch (e) {}
    if (window.App && App.syncSocialTabbar) { try { App.syncSocialTabbar(UI); } catch (e) {} }
    if (!show) { onbEl.hidden = true; if (onbEl.innerHTML) onbEl.innerHTML = ''; return; }
    if (!UI.onb.step || UI.onb.step < 1 || UI.onb.step > 2) UI.onb.step = 1;
    onbEl.hidden = false;
    onbEl.innerHTML = onboardingHtml();
  }
  function onbNext() {
    if (UI.onb.busy) return;
    UI.onb.error = '';
    const email = myEmail();
    if (UI.onb.step === 1) {
      const uname = trim(UI.onb.username || '').replace(/^@+/, '').toLowerCase();
      UI.onb.username = uname;
      if (!USERNAME_RX.test(uname)) { UI.onb.error = 'Username must be 3–24 lowercase letters, numbers or underscore.'; drawOnboarding(); return; }
      let taken = false;
      try { taken = !!(window.MoetifyAuth && MoetifyAuth.usernameTaken && MoetifyAuth.usernameTaken(uname, email)); } catch (e) {}
      if (taken) { UI.onb.error = 'That username is taken — try another.'; drawOnboarding(); return; }
      UI.onb.step = 2;
      drawOnboarding();
      const inp = onbEl && onbEl.querySelector('#s2-onb-name');
      if (inp) setTimeout(() => { try { inp.focus({ preventScroll: true }); } catch (e) {} }, 60);
      return;
    }
    const nm = trim(UI.onb.name || '').slice(0, 60);
    if (!nm) { UI.onb.error = 'Add a display name so people know who you are.'; drawOnboarding(); return; }
    UI.onb.busy = true; drawOnboarding();
    const finish = () => {
      try {
        if (window.MoetifyAuth && typeof MoetifyAuth.completeOnboarding === 'function') {
          MoetifyAuth.completeOnboarding(email, { username: UI.onb.username, name: nm });
        }
        UI.onb.open = false; UI.onbDone = true; UI.onb.error = '';
        drawOnboarding();
        toast('Welcome to MOETIFY, ' + shortName(nm), 'sparkle');
        UI.lastRouteKey = '';
        changed();
      } catch (e) {
        UI.onb.busy = false; UI.onb.error = (e && e.message) || 'Could not save your profile.'; drawOnboarding();
      }
    };
    const C = window.MoetifyCloud;
    const acct = (function () { try { const raw = JSON.parse(localStorage.getItem('moetify.cloud.account.v1') || 'null'); return raw && raw.email; } catch (e) { return ''; } })();
    if (C && C.claimUsername && acct && lowEmail(acct) === lowEmail(email)) {
      C.claimUsername(UI.onb.username).then((r) => {
        if (r && r.ok === false) { UI.onb.busy = false; UI.onb.error = r.error || 'That username is taken — try another.'; drawOnboarding(); return; }
        finish();
      }).catch(() => finish());
    } else finish();
  }

  /* v3.2.6: Skip on the display-name step keeps the existing default name
     handling (username fallback) - never writes an empty or invalid name. */
  function onbSkipName() {
    if (UI.onb.busy) return;
    UI.onb.error = '';
    const email = myEmail();
    const uname = trim(UI.onb.username || '').replace(/^@+/, '').toLowerCase();
    if (!USERNAME_RX.test(uname)) { UI.onb.step = 1; drawOnboarding(); return; }
    UI.onb.busy = true; drawOnboarding();
    const finish = () => {
      try {
        if (window.MoetifyAuth && typeof MoetifyAuth.completeOnboarding === 'function') {
          /* keep a valid display name: existing non-empty name, else the chosen handle */
          let existing = '';
          try { const u = MoetifyAuth.userForEmail ? MoetifyAuth.userForEmail(email) : null; existing = (u && u.name) || ''; } catch (er) {}
          MoetifyAuth.completeOnboarding(email, existing.trim() ? { username: uname } : { username: uname, name: uname });
        }
        UI.onb.open = false; UI.onbDone = true; UI.onb.error = '';
        drawOnboarding();
        changed();
      } catch (e) {
        UI.onb.busy = false; UI.onb.error = (e && e.message) || 'Could not save your profile.'; drawOnboarding();
      }
    };
    const C = window.MoetifyCloud;
    const acct = (function () { try { const raw = JSON.parse(localStorage.getItem('moetify.cloud.account.v1') || 'null'); return raw && raw.email; } catch (e) { return ''; } })();
    if (C && C.claimUsername && acct && lowEmail(acct) === lowEmail(email)) {
      C.claimUsername(uname).then((r) => {
        if (r && r.ok === false) { UI.onb.busy = false; UI.onb.error = r.error || 'That username is taken — try another.'; drawOnboarding(); return; }
        finish();
      }).catch(() => finish());
    } else finish();
  }

  /* ═══════════════════════ footer / nav / composers ═══════════════════════ */
  function socialNav(r) {
    const me = myUser();
    const un = unreadMessages();
    const own = r === 'profile' && isMe((UI.params && UI.params.userId) || myId());
    return `<nav class="s2-nav" aria-label="Social navigation">
      <button class="s2-nav-b${r === 'feed' ? ' on' : ''}" type="button" data-sact="nav" data-nav="feed" aria-label="Feed">${ic('home', 22)}<span>Home</span></button>
      <button class="s2-nav-b${r === 'discover' ? ' on' : ''}" type="button" data-sact="nav" data-nav="discover" aria-label="Explore">${ic('compass', 22)}<span>Explore</span></button>
      <button class="s2-nav-plus" type="button" data-sact="plus-menu" aria-label="Create">${ic('plus', 24)}</button>
      <button class="s2-nav-b${r === 'inbox' ? ' on' : ''}" type="button" data-sact="nav" data-nav="inbox" aria-label="Chats">${ic('chat', 22)}${un ? `<i class="s2-nav-badge">${un > 99 ? '99+' : un}</i>` : ''}<span>Chats</span></button>
      <button class="s2-nav-b${own || r === 'activity' || r === 'connections' ? ' on' : ''}" type="button" data-sact="nav" data-nav="profile" aria-label="Profile"><span class="s2-nav-av">${avHtml(me, 'nav')}</span><span>Profile</span></button>
    </nav>`;
  }

  function msgInputValue(tid) { return UI.msgDrafts[tid] || ''; }

  /* v2.8.10: one strip builder shared by the composer markup and the live
     swipe-reply update so both render identically. */
  function replyStripHtml(m) {
    const nm = displayUser(m.from).name;
    return `<div class="s2-strip"><span class="s2-strip-ic">${ic('back', 14)}</span><span class="s2-strip-txt"><b>Replying to ${esc(nm)}</b><em>${esc(msgPreview(m).slice(0, 80))}</em></span><button class="s2-strip-x" type="button" data-sact="cancel-reply" aria-label="Cancel reply">${ic('x', 16)}</button></div>`;
  }
  function composerHtml(t) {
    const tid = t.id;
    const draft = msgInputValue(tid);
    const replying = UI.reply && UI.reply.threadId === tid ? findMsg(tid, UI.reply.msgId) : null;
    const editing = UI.editMsg && UI.editMsg.threadId === tid ? findMsg(tid, UI.editMsg.msgId) : null;
    const strip = editing
      ? `<div class="s2-strip"><span class="s2-strip-ic">${ic('edit', 14)}</span><span class="s2-strip-txt"><b>Editing message</b><em>${esc((editing.text || 'Message').slice(0, 80))}</em></span><button class="s2-strip-x" type="button" data-sact="cancel-edit" aria-label="Cancel edit">${ic('x', 16)}</button></div>`
      : replying ? replyStripHtml(replying) : '';
    return `<div class="s2-comp-wrap">
      ${strip}
      <div class="s2-comp">
        <textarea id="s2-msg-input" class="s2-msg-inp" data-s2inp="msg" rows="1" maxlength="4000" placeholder="${editing ? 'Edit message…' : 'Message…'}" autocomplete="off" autocapitalize="sentences" spellcheck="true"></textarea>
        <div class="s2-comp-tools">
          <button class="s2-tool" type="button" data-sact="send-photo" aria-label="Send photo">${ic('image', 20)}</button>
          <button class="s2-tool" type="button" data-sact="send-video" aria-label="Send video">${ic('video', 20)}</button>
          <button class="s2-tool" type="button" data-sact="open-music" aria-label="Share music">${ic('music', 20)}</button>
          <button class="s2-send" type="button" data-sact="send-msg" aria-label="Send">${ic('send', 18)}</button>
        </div>
      </div>
    </div>`;
  }

  function commentBarHtml() {
    const pid = UI.params.postId || '';
    const rp = UI.cmtReply && UI.cmtReply.post === pid ? UI.cmtReply : null;
    const rpU = rp ? displayUser(rp.author) : null;
    const strip = rp ? `<div class="s2-cmt-replying"><span>${ic('reply', 12)} Replying to <b>${esc((rpU && (rpU.name || rpU.username)) || 'comment')}</b></span><button type="button" data-sact="cancel-reply" aria-label="Cancel reply">${ic('x', 13)}</button></div>` : '';
    return `<div class="s2-cmtbar-wrap">${strip}<div class="s2-cmtbar"><span class="s2-cmtbar-av">${avHtml(myUser(), 'xs')}</span>
      <input class="s2-cmtbar-inp" data-s2inp="cmt" data-post="${esc(pid)}" type="text" maxlength="${MAX_COMMENT}" placeholder="${rp ? 'Write a reply…' : 'Add a comment…'}" autocomplete="off">
      <button class="s2-cmtbar-send" type="button" data-sact="send-comment" data-post="${esc(pid)}" aria-label="Post comment">${ic('send', 17)}</button></div></div>`;
  }

  function footBarHtml() {
    if (!signedIn()) return '';
    const r = UI.route;
    if (r === 'thread') {
      const t = threadById(UI.params.convId);
      return t ? composerHtml(t) : '';
    }
    if (r === 'post') return commentBarHtml();
    if (r === 'feed' || r === 'discover' || r === 'inbox' || (r === 'profile' && isMe(UI.params.userId || myId()))) return socialNav(r);
    return '';
  }

  /* ═══════════════════════ posts ═══════════════════════ */
  /* v2.5.7: posts/messages made before data-URL sharing carry file:// paths
     from the author's own phone — nobody else can load them. Render an
     honest placeholder instead of a broken image / black video. */
  function isLegacyLocalMedia(u) { return /^file:/i.test(String(u || '').trim()); }
  function legacyMediaHtml(label, cls) {
    return `<div class="${cls || 's2-postmedia'} s2-medlegacy" role="img" aria-label="${esc(label)}">${ic('image', 20)}<span>${esc(label)}</span></div>`;
  }
  function mediaHtml(p) {
    if (p.video) {
      if (isLegacyLocalMedia(p.video)) return legacyMediaHtml('Video shared before 2.5.7 - only visible on the original device');
      const vsrc = socRes(p.video);
      if (!vsrc) return '';
      return `<div class="s2-postmedia"><video src="${esc(vsrc)}" controls playsinline preload="metadata"></video></div>`;
    }
    if (p.photo) {
      if (isLegacyLocalMedia(p.photo)) return legacyMediaHtml('Photo shared before 2.5.7 - only visible on the original device');
      const psrc = srcFor(p.photo);
      if (!psrc) return '';
      return `<button class="s2-postmedia s2-postimg" type="button" data-sact="view-media" data-post="${esc(p.id)}" aria-label="Open photo"><img src="${esc(psrc)}" alt="" loading="lazy"></button>`;
    }
    return '';
  }
  function commentRow(c, postId) {
    const cu = displayUser(c.author);
    const mine = lowEmail(c.author) === myEmail();
    const rt = c.replyTo && typeof c.replyTo === 'object' ? c.replyTo : null;
    const quote = rt ? `<div class="s2-cmt-quote"><b>${esc(rt.name || 'Listener')}</b>${ic('reply', 11)}<span>${esc(String(rt.text || '').slice(0, 90))}</span></div>` : '';
    return `<div class="s2-cmt${rt ? ' is-reply' : ''}" data-cid="${esc(c.id)}">
      <button class="s2-cmt-av" type="button" data-sact="open-profile" data-id="${esc(cu.id || c.author)}" aria-label="${esc(cu.name)}">${avHtml(cu, 'xs')}</button>
      <div class="s2-cmt-b">
        ${quote}
        <div class="s2-cmt-line"><b>${esc(cu.name)}${badgeSeal(cu)}</b> <span class="s2-cmt-txt">${rich(c.text)}</span></div>
        <div class="s2-cmt-foot"><em>${fmtAgo(c.createdAt)}</em><button class="s2-cmt-reply" type="button" data-sact="reply-comment" data-post="${esc(postId)}" data-cid="${esc(c.id)}">${ic('reply', 12)} Reply</button></div>
      </div>
      ${mine ? `<button class="s2-cmt-del" type="button" data-sact="del-comment" data-post="${esc(postId)}" data-cid="${esc(c.id)}" aria-label="Delete comment">${ic('x', 14)}</button>` : ''}
    </div>`;
  }
  function likedNames(p) {
    const list = (p.likes || []).map(lowEmail).filter(Boolean);
    if (!list.length) return '';
    if (likedByMe(p)) return list.length === 1 ? 'Liked by you' : 'Liked by you and ' + num(list.length - 1) + (list.length === 2 ? ' other' : ' others');
    const names = list.slice(0, 2).map((x) => shortName(displayUser(x).name));
    const more = list.length > 2 ? ' and ' + (list.length - 2) + ' ' + (list.length === 3 ? 'other' : 'others') : '';
    return 'Liked by ' + names.join(', ') + more;
  }
  function postCard(p, detail) {
    const u = displayUser(p.author);
    const own = isMe(p.author);
    const liked = likedByMe(p), saved = savedByMe(p), likes = shownLikes(p);
    const cmts = commentsOf(p.id);
    let shown = cmts;
    if (!detail && cmts.length > 2) shown = cmts.slice(-2);
    const more = !detail && cmts.length > 2 ? `<button class="s2-viewcmts" type="button" data-sact="open-post" data-id="${esc(p.id)}">View all ${cmts.length} comments</button>` : '';
    const cmtHtml = shown.length ? `<div class="s2-cmts">${more}${shown.map((c) => commentRow(c, p.id)).join('')}</div>` : more;
    /* replies render indented under the thread via CSS (is-reply) */
    const likedTxt = likedNames(p);
    const t = sanitizeTrack(p.track);
    return `<article class="s2-post" data-post="${esc(p.id)}">
      <header class="s2-post-head">
        <button class="s2-post-who" type="button" data-sact="open-profile" data-id="${esc(u.id || p.author)}" aria-label="${esc(u.name)}">${avLiveHtml(u, 'md')}</button>
        <button class="s2-post-names" type="button" data-sact="open-profile" data-id="${esc(u.id || p.author)}"><b>${esc(u.name)}${badgeSeal(u)}</b><span>@${esc(u.username || 'listener')} · ${fmtAgo(p.createdAt)}${(isPinned(p) || (adminTag(p.id) && adminTag(p.id).edited)) ? `<i class="adm-post-tag">${isPinned(p) ? 'pinned' : 'edited'}</i>` : ''}</span></button>
        ${own ? `<button class="s2-ib s2-pdel" type="button" data-sact="delete-post" data-id="${esc(p.id)}" aria-label="Delete post">${ic('trash', 17)}</button>` : ''}
      </header>
      ${p.text ? `<div class="s2-text">${rich(p.text)}</div>` : ''}
      ${mediaHtml(p)}
      ${t ? `<div class="s2-ptrack">${trackCard(t, { postId: p.id })}</div>` : ''}
      <div class="s2-acts">
        <button class="s2-act${liked ? ' liked' : ''}" type="button" data-sact="like" data-id="${esc(p.id)}" aria-pressed="${liked}" aria-label="Like">${ic(liked ? 'heartFill' : 'heart', 22)}<span>${likes || ''}</span></button>
        <button class="s2-act" type="button" data-sact="open-post" data-id="${esc(p.id)}" aria-label="Comments">${ic('chat', 21)}<span>${shownComments(p) || ''}</span></button>
        <span class="s2-sp"></span>
        ${own ? '' : `<button class="s2-act-end" type="button" data-sact="msg-post-author" data-id="${esc(p.id)}" aria-label="Message ${esc(u.name || 'author')}" title="Message author">${ic('send', 18)}</button>`}
        <button class="s2-act-end" type="button" data-sact="share-post" data-id="${esc(p.id)}" aria-label="Share post">${ic('share', 19)}</button>
        <button class="s2-act-end${saved ? ' saved' : ''}" type="button" data-sact="save" data-id="${esc(p.id)}" aria-pressed="${saved}" aria-label="Save post">${ic(saved ? 'bookmarkFill' : 'bookmark', 20)}</button>
      </div>
      ${likedTxt ? `<div class="s2-likedby">${esc(likedTxt)}</div>` : ''}
      ${cmtHtml}
      ${!detail && !cmts.length ? `<button class="s2-viewcmts dim" type="button" data-sact="open-post" data-id="${esc(p.id)}">Add a comment…</button>` : ''}
    </article>`;
  }
  function tileHtml(p) {
    const rawSrc = p.photo || '';
    const rawVid = p.video || '';
    const src = isLegacyLocalMedia(rawSrc) ? '' : srcFor(rawSrc);
    const vid = isLegacyLocalMedia(rawVid) ? '' : socRes(rawVid);
    const snippet = p.text || (p.track ? p.track.title : (p.photo || p.video ? '' : 'Post'));
    let inner;
    if (vid) inner = `<video class="s2-tile-vid" src="${esc(vid)}" muted playsinline preload="metadata"></video><span class="s2-tile-badge">${ic('video', 14)}</span>`;
    else if (src) inner = `<img src="${esc(srcFor(src))}" alt="" loading="lazy" onerror="this.remove()">`;
    else if (p.track && sanitizeTrack(p.track)) {
      const art = imageSrc(sanitizeTrack(p.track).artworkUrl || '');
      inner = `${art ? `<img src="${esc(srcFor(art))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="s2-tile-fb">${ic('music', 22)}<em>${esc(p.track.title)}</em></span>`;
    } else inner = `<span class="s2-tile-fb"><em>${esc(snippet.slice(0, 80))}</em></span>`;
    return `<button class="s2-tile" type="button" data-sact="open-post" data-id="${esc(p.id)}" aria-label="Open post">${inner}
      <span class="s2-tile-meta">${ic('heart', 12)} ${num(shownLikes(p))} · ${ic('chat', 12)} ${num(shownComments(p))}</span>
    </button>`;
  }

  function bodyFeed() {
    const me = myUser() || {};
    const tr = UI.compTrack;
    const compKind = UI.compKind || 'post';
    const compPh = compKind === 'thought' ? "What's on your mind?" : (compKind === 'song' ? 'Say something about this song…' : 'Share a song, a thought, a photo…');
    const attached = tr ? `<div class="s2-attached"><span class="s2-attached-ic">${ic('music', 15)}</span>
        <span class="s2-attached-txt"><b>${esc(tr.title)}</b><span>${esc(tr.artist)}</span></span>
        <button class="s2-ib sm" type="button" data-sact="comp-clear-track" aria-label="Remove song">${ic('x', 15)}</button></div>` : '';
    let mediaPrev = '';
    if (UI.compVideo) {
      mediaPrev = `<div class="s2-comp-media"><video src="${esc(UI.compVideo)}" controls playsinline preload="metadata"></video><button class="s2-comp-media-x" type="button" data-sact="comp-clear-media" aria-label="Remove video">${ic('x', 15)}</button></div>`;
    } else if (UI.compPhoto) {
      mediaPrev = `<div class="s2-comp-media"><img src="${esc(srcFor(UI.compPhoto))}" alt="Selected photo"><button class="s2-comp-media-x" type="button" data-sact="comp-clear-media" aria-label="Remove photo">${ic('x', 15)}</button></div>`;
    }
    const act = newActivityCount();
    const all = allPosts();
    const list = all.slice(0, UI.shown);
    const posts = list.map((p) => postCard(p, false)).join('');
    const more = all.length > list.length ? `<button class="s2-btn ghost s2-more" type="button" data-sact="more-posts">Show more posts</button>` : '';
    /* v2.8.9: People to follow — only listeners with posts, compact square
       grid on Home (3 per row), no separate "View more" (See all lives in
       Explore). Grid/list toggle kept. */
    const suggAll = suggestions(0);
    /* v2.9.0: one row only on Home - three compact cards. The second row
       (3 more) pushed the feed down and the owner asked for it gone. */
    const sugg = suggAll.slice(0, 3);
    const suggGrid = UI.suggView !== 'list';
    const suggStrip = suggAll.length ? `<section class="s2-sugg${suggGrid ? ' is-grid' : ' is-list'}" data-sugg-view="${suggGrid ? 'grid' : 'list'}">
      <div class="s2-sech"><b>People to follow</b><span class="s2-sugg-tools">
        <button class="s2-sugg-vt${suggGrid ? ' on' : ''}" type="button" data-sact="sugg-view" data-v="grid" aria-label="Grid view" aria-pressed="${suggGrid}" title="Grid view">${ic('grid', 15)}</button>
        <button class="s2-sugg-vt${!suggGrid ? ' on' : ''}" type="button" data-sact="sugg-view" data-v="list" aria-label="List view" aria-pressed="${!suggGrid}" title="List view">${ic('list', 15)}</button>
        <button class="s2-link" type="button" data-sact="go" data-route="discover">See all</button>
      </span></div>
      <div class="s2-sugg-row">${sugg.map((u) => `<div class="s2-sugg-card">
        <button class="s2-sugg-tap" type="button" data-sact="open-profile" data-id="${esc(u.id)}">${avLiveHtml(u, 'md')}<b>${esc(shortName(u.name))}${badgeSeal(u)}</b><span>${followsYou(u.id) ? (isFollowing(u.id) ? 'Follows you back' : 'Follows you') : '@' + esc(u.username)}</span></button>
        ${followBtn(u.id, true)}
      </div>`).join('')}</div>
    </section>` : '';
    const feedList = list.length ? posts : emptyBox('sparkle', 'Your feed is quiet', 'Follow people in Explore or share the first song.', `<button class="s2-btn primary" type="button" data-sact="go" data-route="discover">Find people</button>`);
    /* v2.8.7: the feed is split into top / posts / more so paint() can patch
       a single changed post card in place instead of rebuilding the whole feed. */
    const top = `<div class="s2-feed">
      <section class="s2-composer kind-${esc(compKind)}" id="s2-composer">
        <div class="s2-comp-top"><span class="s2-comp-av">${avHtml(me, 'md')}</span>
          <textarea class="s2-comp-inp" data-s2inp="comp-text" rows="2" maxlength="${MAX_POST}" placeholder="${compPh}">${esc(UI.compText || '')}</textarea>
        </div>
        ${mediaPrev}${attached}
        ${UI.compErr ? `<div class="s2-err" role="alert">${esc(UI.compErr)}</div>` : ''}
        <div class="s2-comp-row">
          <button class="s2-tool${tr ? ' on' : ''}" type="button" data-sact="comp-song" aria-label="Attach now playing">${ic('music', 19)}</button>
          ${compKind === 'thought' ? '' : `<button class="s2-tool" type="button" data-sact="comp-photo" aria-label="Attach photo">${ic('image', 19)}</button>
          <button class="s2-tool" type="button" data-sact="comp-video" aria-label="Attach video">${ic('video', 19)}</button>`}
          <span class="s2-sp"></span>
          <button class="s2-btn primary sm" type="button" data-sact="create-post">Post</button>
        </div>
      </section>
      ${act ? `<button class="s2-activity-chip" type="button" data-sact="go" data-route="activity">${ic('heart', 15)} ${act} new in your activity</button>` : ''}
      ${suggStrip}`;
    lastFeedTop = top;
    lastFeedMore = more;
    lastFeedPosts = feedList;
    return `${top}
      <div class="s2-posts">${feedList}</div>
      ${more}
    </div>`;
  }

  function bodyPost() {
    const p = postById(UI.params.postId);
    if (!p || hiddenAuthor(p.author)) return `<div class="s2-pad">${emptyBox('chat', 'Post not found', 'It may have been deleted.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    return `<div class="s2-feed"><div class="s2-posts">${postCard(p, true)}</div></div>`;
  }

/*__PART2B__*/

  /* ═══════════════════════ explore / discover ═══════════════════════ */
  function canSharePl(p) { return !!(p && p.id && p.visibility !== 'private'); }
  function playlistCard(p) {
    if (!p) return '';
    const tracks = p.tracks || [];
    const first = tracks[0];
    /* v2.8.9: an uploaded playlist cover always wins over the first track art */
    const art = imageSrc(p.cover || '') || (first ? imageSrc(first.artworkUrl || '') : '');
    const names = tracks.slice(0, 2).map((t) => t.title).join(' · ');
    const priv = p.visibility === 'private';
    return `<button class="s2-plcard${priv ? ' is-private' : ''}" type="button" data-sact="open-playlist" data-id="${esc(p.id)}" data-uid="${esc(p.owner || '')}" aria-label="Open playlist ${esc(p.name)}">
      <span class="s2-pl-art">${art ? `<img src="${esc(srcFor(art))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('playlist', 26)}</i><em>${ic('play', 17)}</em></span>
      <b>${esc(p.name)}</b><span>${esc(names || 'Empty playlist')}</span><small>${priv ? 'Private · ' : ''}${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}</small>
    </button>`;
  }
  function personRow(u, actsHtml) {
    const tr = listeningFor(u.id);
    return `<div class="s2-prow" data-uid="${esc(u.id)}">
      <button class="s2-prow-tap" type="button" data-sact="open-profile" data-id="${esc(u.id)}">${avLiveHtml(u, 'md')}
        <span class="s2-prow-txt"><b>${esc(u.name)}${badgeSeal(u)}</b>${tr ? playMini(tr) : `<span>@${esc(u.username || 'listener')}${followsYou(u.id) ? ' · follows you' : ''}</span>`}</span>
      </button>
      ${actsHtml != null ? actsHtml : `<div class="s2-prow-acts">${followBtn(u.id, true)}${msgBtn(u.id)}</div>`}
    </div>`;
  }
  function friendCard(u) {
    const tr = listeningFor(u.id);
    const pls = playlistsOf(isMe(u.id) ? myId() : u.id).length;
    const now = tr
      ? `<button class="s2-fcard-now" type="button" data-sact="play-listen" data-uid="${esc(u.id)}" aria-label="Play what ${esc(u.name)} is listening to">${ic('play', 11)}<span>${esc(tr.title)}</span></button>`
      : `<span class="s2-fcard-now dim">${followsYou(u.id) ? 'Follows you back' : 'Not playing right now'}</span>`;
    return `<div class="s2-fcard" data-uid="${esc(u.id)}">
      <button class="s2-fcard-tap" type="button" data-sact="open-profile" data-id="${esc(u.id)}">
        <span class="s2-fcard-ring">${avLiveHtml(u, 'lg')}</span>
        <b>${esc(u.name)}${badgeSeal(u)}</b>
        <span>@${esc(u.username || 'listener')}${pls ? ` · ${pls} ${pls === 1 ? 'playlist' : 'playlists'}` : ''}</span>
      </button>
      ${now}
      <div class="s2-fcard-acts">${followBtn(u.id, true)}${msgBtn(u.id)}</div>
    </div>`;
  }
  function playlistCompact(p) {
    if (!p) return '';
    const tracks = p.tracks || [];
    const first = tracks[0];
    const art = imageSrc(p.cover || '') || (first ? imageSrc(first.artworkUrl || '') : '');
    const owner = displayUser(p.owner || '');
    const names = tracks.slice(0, 2).map((t) => t.title).join(' · ') || 'Empty playlist';
    const playing = !!(window.Player && Player.playing && tracks.some((t) => isPlayingTrack(t)));
    const priv = p.visibility === 'private';
    return `<button class="s2-plcomp${priv ? ' is-private' : ''}" type="button" data-sact="open-playlist" data-id="${esc(p.id)}" data-uid="${esc(p.owner || '')}" aria-label="Open playlist ${esc(p.name)}">
      <span class="s2-plcomp-art">${art ? `<img src="${esc(srcFor(art))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('playlist', 20)}</i><em>${ic(playing ? 'pause' : 'play', 11)}</em></span>
      <span class="s2-plcomp-txt"><b>${esc(p.name)}</b><span>${esc(names)}</span></span>
      <span class="s2-plcomp-meta">${priv ? '<small class="s2-pl-lock">Private</small>' : ''}<small>${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}</small>${owner && p.owner && !isMe(p.owner) ? `<small>${esc(owner.name)}</small>` : ''}</span>
    </button>`;
  }
  function plRowsHtml(pls, extraCls) {
    if (!pls || !pls.length) return '';
    const compact = UI.plView !== 'grid';
    if (compact) return `<div class="s2-plrow compact${extraCls ? ' ' + extraCls : ''}">${pls.map((p) => playlistCompact(p)).join('')}</div>`;
    return `<div class="s2-plrow${extraCls ? ' ' + extraCls : ''}">${pls.map((p) => playlistCard(p)).join('')}</div>`;
  }
  function plToggleHtml() {
    const compact = UI.plView !== 'grid';
    return `<button class="s2-pl-toggle" type="button" data-sact="pl-view" aria-label="Switch playlist view">${ic(compact ? 'grid' : 'list', 13)}${compact ? 'Grid' : 'Compact'}</button>`;
  }
  /* v3.1.4: Explore people + artist sections default to grid; list is opt-in. */
  function exploreView(sec) {
    const v = UI.eView && UI.eView[sec];
    return v === 'list' ? 'list' : 'grid';
  }
  function artViewMode() { return (UI.artView || prefs.artView) === 'list' ? 'list' : 'grid'; }
  function artToggleHtml() {
    const grid = artViewMode() === 'grid';
    return `<span class="s2-sugg-tools s2-xview">
      <button class="s2-sugg-vt${grid ? ' on' : ''}" type="button" data-sact="art-view" data-v="grid" aria-label="Grid view" aria-pressed="${grid}" title="Grid view">${ic('grid', 15)}</button>
      <button class="s2-sugg-vt${!grid ? ' on' : ''}" type="button" data-sact="art-view" data-v="list" aria-label="List view" aria-pressed="${!grid}" title="List view">${ic('list', 15)}</button>
    </span>`;
  }
  function exploreToggleHtml(sec) {
    const grid = exploreView(sec) === 'grid';
    return `<span class="s2-sugg-tools s2-xview">
      <button class="s2-sugg-vt${grid ? ' on' : ''}" type="button" data-sact="explore-view" data-sec="${sec}" data-v="grid" aria-label="Grid view" aria-pressed="${grid}" title="Grid view">${ic('grid', 15)}</button>
      <button class="s2-sugg-vt${!grid ? ' on' : ''}" type="button" data-sact="explore-view" data-sec="${sec}" data-v="list" aria-label="List view" aria-pressed="${!grid}" title="List view">${ic('list', 15)}</button>
    </span>`;
  }
  function exploreRow(u) {
    if (!u) return '';
    return `<div class="s2-xrow" data-uid="${esc(u.id)}">
      <button class="s2-xrow-tap" type="button" data-sact="open-profile" data-id="${esc(u.id)}">
        ${avLiveHtml(u, 'md')}
        <span class="s2-xrow-txt"><b>${esc(u.name || u.username || 'Listener')}${badgeSeal(u)}</b><em>@${esc(u.username || 'listener')}</em></span>
      </button>
      <span class="s2-xrow-acts">${followBtn(u.id, true)}${msgBtn(u.id)}</span>
    </div>`;
  }
  function explorePeopleHtml(list, sec) {
    if (!list || !list.length) return '';
    if (exploreView(sec) === 'grid') return `<div class="s2-pgrid">${list.map(friendCard).join('')}</div>`;
    return `<div class="s2-xlist">${list.map(exploreRow).join('')}</div>`;
  }
  function exploreSectionHtml(title, list, sec, meta) {
    if (!list || !list.length) return '';
    return `<section class="s2-sec"><div class="s2-sech"><b>${esc(title)}</b><span class="s2-xmeta">${meta != null ? meta : list.length}${exploreToggleHtml(sec)}</span></div>${explorePeopleHtml(list, sec)}</section>`;
  }

  function discoverResultsHtml() {
    const q = trim(UI.discQuery);
    if (q) {
      const low = q.replace(/^@+/, '').toLowerCase();
      const ppl = allPeople().filter((u) => String(u.name || '').toLowerCase().includes(low) || String(u.username || '').toLowerCase().includes(low));
      const allPls = [];
      const seenPl = new Set();
      allPeople().forEach((u) => playlistsOf(u.id).forEach((p) => {
        if (!p || seenPl.has(p.id)) return;
        if (String(p.name || '').toLowerCase().includes(low)) { seenPl.add(p.id); allPls.push(p); }
      }));
      const none = !ppl.length && !allPls.length;
      return `${ppl.length ? `<section class="s2-sec"><div class="s2-sech"><b>People</b><span>${ppl.length}</span></div><div class="s2-pgrid">${ppl.map((u) => friendCard(u)).join('')}</div></section>` : ''}
        ${allPls.length ? `<section class="s2-sec"><div class="s2-sech"><b>Playlists</b><span>${allPls.length}</span></div><div class="s2-plrow wrap">${allPls.map((p) => playlistCard(p)).join('')}</div></section>` : ''}
        ${none ? emptyBox('search', 'No results', 'Try another name, handle or playlist.', `<button class="s2-btn ghost" type="button" data-sact="disc-clear">Clear search</button>`) : ''}`;
    }
    const meId = myId();
    const following = followingIds(meId).map((id) => userOf(id)).filter((u) => u && !isGhostUser(u));
    const mutuals = following.filter((u) => followsYou(u.id));
    const rest = following.filter((u) => !followsYou(u.id));
    const circle = following.length
      ? (exploreSectionHtml('Follows you back', mutuals, 'mutuals', 'mutuals')
        + exploreSectionHtml('You follow', rest, 'following'))
      : `<section class="s2-sec"><div class="s2-quiet"><span>${ic('compass', 24)}</span><div><b>Follow listeners to fill this up</b><em>Their playlists and what they're playing right now show up here.</em></div></div></section>`;
    /* v2.8.2: dedupe playlists across followed people + never list my own
       playlists inside "from your people" (stops the 4× duplicate glitch). */
    const pls = [];
    const seenPl = new Set();
    const pushPl = (arr, p) => { if (!p || !p.id || seenPl.has(p.id)) return; seenPl.add(p.id); arr.push(p); };
    /* v3.1.4: only playlists of people who follow you back appear here. */
    following.filter((u) => followsYou(u.id)).forEach((u) => { if (!isMe(u.id)) playlistsOf(u.id).forEach((p) => pushPl(pls, p)); });
    const plSection = pls.length
      ? `<section class="s2-sec"><div class="s2-sech"><b>Playlists from your people</b><span>${pls.length}${plToggleHtml()}</span></div>${plRowsHtml(pls)}</section>`
      : '';
    const sugg = suggestions(0);
    const morePeople = exploreSectionHtml('People to follow', sugg, 'sugg', sugg.length + ' · all listeners');
    const artCount = artistDirectory().length;
    const followedArt = followedArtistList().length;
    const artDir = `<section class="s2-sec s2-artdir-tile-sec">
      <button class="s2-artdir-tile" type="button" data-sact="go" data-route="artists">
        <span class="s2-artdir-ico">${ic('mic', 22)}</span>
        <span class="s2-artdir-tx"><b>All Artists</b><em>${artCount} artist${artCount === 1 ? '' : 's'} · ${followedArt} following</em></span>
        <span class="s2-artdir-go">Browse${ic('chev', 14)}</span>
      </button>
    </section>`;
    /* v3.1.1: followed artists list/follow layout lives right here in Explore;
       the All Artists tile opens the clean circular directory. */
    const followedList = followedArt ? `<section class="s2-sec s2-expl-followed" id="s2-expl-followed">
      <div class="s2-sech"><b>Artists you follow</b><span class="s2-xmeta">${followedArt}${artToggleHtml()}</span></div>
      ${connArtistListHtml('', true)}
    </section>` : '';
    return `${artDir}${circle}${morePeople}${plSection}${followedList}`;
  }
  function bodyDiscover() {
    const q = trim(UI.discQuery);
    return `<div class="s2-disc">
      <div class="s2-search">
        <span class="s2-search-ic">${ic('search', 18)}</span>
        <input class="s2-search-inp" data-s2inp="disc" type="search" maxlength="60" placeholder="Search people, @handles or playlists" value="${esc(UI.discQuery || '')}" autocomplete="off" spellcheck="false">
        <button class="s2-search-x" type="button" data-sact="disc-clear" aria-label="Clear search" ${q ? '' : 'hidden'}>${ic('x', 15)}</button>
      </div>
      <div class="s2-dres" id="s2-dres">${discoverResultsHtml()}</div>
    </div>`;
  }

  /* ═══════════════════════ profile ═══════════════════════ */
  /* v2.9.0: Owner-only premium profile effects (banner + whole-profile ambience). */
  /* v3.0.1: 26 premium profile effects (4 original + 22 new) */
  const PREM_KEYS = ['snow', 'aurora', 'gold', 'neon', 'embers', 'sakura', 'rain', 'storm', 'bubbles', 'stars', 'galaxy', 'matrix', 'fireflies', 'confetti', 'hearts', 'petals', 'frost', 'lava', 'ocean', 'cyber', 'prism', 'halo', 'meteor', 'smoke', 'bokeh', 'eclipse'];
  const PREM_LABELS = { snow: 'Snowfall', aurora: 'Aurora', gold: 'Gold Shine', neon: 'Neon Pulse', embers: 'Embers', sakura: 'Sakura', rain: 'Rainfall', storm: 'Thunderstorm', bubbles: 'Bubbles', stars: 'Starlight', galaxy: 'Galaxy', matrix: 'Matrix', fireflies: 'Fireflies', confetti: 'Confetti', hearts: 'Hearts', petals: 'Rose Petals', frost: 'Frostbite', lava: 'Lava', ocean: 'Deep Ocean', cyber: 'Cyber Grid', prism: 'Prism', halo: 'Halo', meteor: 'Meteor Shower', smoke: 'Smoke', bokeh: 'Bokeh', eclipse: 'Eclipse' };
  /* particle family + palette per effect; every layer is transform/opacity only */
  const PREM_FAMILY = {
    snow: 'fall', aurora: 'ribbon', gold: 'spark', neon: 'spark', embers: 'rise', sakura: 'fall',
    rain: 'streak', storm: 'streak', bubbles: 'rise', stars: 'spark', galaxy: 'spark', matrix: 'streak',
    fireflies: 'spark', confetti: 'fall', hearts: 'rise', petals: 'fall', frost: 'spark', lava: 'rise',
    ocean: 'rise', cyber: 'spark', prism: 'spark', halo: 'spark', meteor: 'streak', smoke: 'rise',
    bokeh: 'spark', eclipse: 'spark'
  };
  function premSeed(str) { let h = 2166136261 >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return function () { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }; }
  function isPremiumUser(u) {
    if (!u) return false;
    if (u.email && window.MoetifyAuth && MoetifyAuth.isCreatorEmail && MoetifyAuth.isCreatorEmail(u.email)) return true;
    if (u.owner === true) return true;
    if (u.vip === true) return true;
    try { return !!(Array.isArray(u.admBadges) && u.admBadges.some((b) => b === 'vip' || (b && b.k === 'vip'))); } catch (e) { return false; }
  }
  /* v3.0.1: a themed profile themes the whole Social window while it is on
     screen (background, warm sweep, accent buttons, tabs, dock) - the same
     way app themes repaint all of Social. Cleared on every other route. */
  function syncProfileWindowTheme() {
    if (!root) return;
    let key = '';
    try {
      const nd = document.documentElement;
      const still = nd.classList.contains('motion-off') || nd.classList.contains('perf-extreme');
      if (UI.route === 'profile' && !still) {
        const uid = (UI.params && UI.params.userId) || myId();
        const u = displayUser(uid);
        /* v3.1.4: any saved profile theme is shown to every viewer as-is;
           eligibility is only enforced when someone picks a theme to save. */
        if (u && window.ProfileThemes && window.ProfileThemes.get(String(u.premiumTheme || ''))) key = String(u.premiumTheme);
      }
    } catch (e) { key = ''; }
    if (root.dataset.pthemeView === key) return;
    if (!key) {
      delete root.dataset.pthemeView;
      ['--pt-a1', '--pt-a2', '--pt-a3', '--pt-bg', '--pt-glow'].forEach((p) => root.style.removeProperty(p));
      root.classList.remove('has-wptheme');
      return;
    }
    let t = null;
    try { t = window.ProfileThemes.get(key); } catch (e) { t = null; }
    if (!t) return;
    root.dataset.pthemeView = key;
    root.classList.add('has-wptheme');
    root.style.setProperty('--pt-a1', t.a1);
    root.style.setProperty('--pt-a2', t.a2);
    root.style.setProperty('--pt-a3', t.a3);
    root.style.setProperty('--pt-bg', t.bg);
    root.style.setProperty('--pt-glow', t.glow);
  }
  function premOf(u) {
    /* v2.9.4: VIPs granted by admin also own the premium profile effects.
       v3.1.4: viewing is never gated — a saved effect key renders for every
       viewer on earth; only Owner/VIP can pick one in Edit profile. */
    const k = String((u && u.premiumBanner) || '');
    return PREM_KEYS.indexOf(k) >= 0 ? k : '';
  }
  function premLayers(key) {
    /* v3.1.4: restore the particle effects (snow, petals, aurora, gold, ...)
       on Owner + VIP profiles — every viewer sees them. Every layer is
       pointer-events:none so taps pass straight through to the profile. */
    if (!key || key === 'shine') return key ? '<i class="pr-shine" aria-hidden="true"></i>' : '';
    const out = [];
    out.push('<i class="pr-shine" aria-hidden="true"></i>');
    out.push('<i class="pr-amb" aria-hidden="true"><i></i><i></i><i></i></i>');
    out.push('<i class="pr-scan" aria-hidden="true"></i>');
    const fam = PREM_FAMILY[key] || 'spark';
    const rnd = premSeed(String(key || 'none'));
    const px = (n) => Math.round(n * 10) / 10;
    if (fam === 'ribbon') {
      out.push('<i class="pr-ribbon r1" aria-hidden="true"></i><i class="pr-ribbon r2" aria-hidden="true"></i><i class="pr-ribbon r3" aria-hidden="true"></i>');
      if (key === 'galaxy') for (let i = 0; i < 10; i++) out.push('<i class="pr-p pr-spark" aria-hidden="true" style="left:' + px(4 + rnd() * 92) + '%;top:' + px(4 + rnd() * 88) + '%;--sz:' + px(5 + rnd() * 8) + 'px;--d:' + px(2.4 + rnd() * 3) + 's;--dl:' + px(-rnd() * 4) + 's;--op:' + px(0.4 + rnd() * 0.5) + '"></i>');
    } else if (fam === 'fall') {
      const n = key === 'confetti' ? 18 : 14;
      for (let i = 0; i < n; i++) {
        out.push('<i class="pr-p pr-fall' + (key === 'sakura' || key === 'petals' ? ' pr-petal' : '') + (key === 'confetti' ? ' pr-confetti' : '') + (key === 'frost' ? ' pr-frost' : '') + '" aria-hidden="true" style="left:' + px(2 + rnd() * 96) + '%;top:' + px(-2 + rnd() * 96) + '%;--sz:' + px(4 + rnd() * 5) + 'px;--d:' + px(6.5 + rnd() * 6.5) + 's;--dl:' + px(-rnd() * 8) + 's;--dx:' + px(-46 + rnd() * 92) + 'px;--rot:' + Math.round(rnd() * 360) + 'deg;--c:' + Math.floor(rnd() * 4) + '"></i>');
      }
      if (key === 'sakura' || key === 'petals') for (let i = 0; i < 5; i++) out.push('<i class="pr-p pr-spark" aria-hidden="true" style="left:' + px(6 + rnd() * 88) + '%;top:' + px(6 + rnd() * 70) + '%;--sz:' + px(6 + rnd() * 5) + 'px;--d:' + px(2.8 + rnd() * 2) + 's;--dl:' + px(-rnd() * 3) + 's;--op:.7"></i>');
    } else if (fam === 'rise') {
      const n = 14;
      for (let i = 0; i < n; i++) {
        out.push('<i class="pr-p pr-rise' + (key === 'bubbles' ? ' pr-bubble' : '') + (key === 'smoke' ? ' pr-smoke' : '') + '" aria-hidden="true" style="left:' + px(3 + rnd() * 94) + '%;top:' + px(8 + rnd() * 88) + '%;--sz:' + px(4 + rnd() * 7) + 'px;--d:' + px(5 + rnd() * 6) + 's;--dl:' + px(-rnd() * 7) + 's;--dx:' + px(-34 + rnd() * 68) + 'px;--op:' + px(0.45 + rnd() * 0.5) + '"></i>');
      }
    } else if (fam === 'streak') {
      const n = key === 'storm' ? 18 : 14;
      for (let i = 0; i < n; i++) {
        out.push('<i class="pr-p pr-streak" aria-hidden="true" style="left:' + px(2 + rnd() * 96) + '%;top:' + px(-4 + rnd() * 94) + '%;--len:' + px(34 + rnd() * 52) + 'px;--d:' + px(1.5 + rnd() * 1.8) + 's;--dl:' + px(-rnd() * 3) + 's;--dx:' + px(-70 + rnd() * 40) + 'px;--op:' + px(0.35 + rnd() * 0.5) + '"></i>');
      }
      if (key === 'storm' || key === 'cyber' || key === 'matrix') for (let i = 0; i < 8; i++) out.push('<i class="pr-p pr-spark" aria-hidden="true" style="left:' + px(5 + rnd() * 90) + '%;top:' + px(4 + rnd() * 86) + '%;--sz:' + px(6 + rnd() * 7) + 'px;--d:' + px(1.6 + rnd() * 2.4) + 's;--dl:' + px(-rnd() * 2) + 's;--op:.8"></i>');
      if (key === 'meteor') for (let i = 0; i < 4; i++) out.push('<i class="pr-p pr-streak pr-meteor" aria-hidden="true" style="left:' + px(15 + rnd() * 75) + '%;top:' + px(2 + rnd() * 40) + '%;--len:' + px(90 + rnd() * 60) + 'px;--d:' + px(4.5 + rnd() * 4) + 's;--dl:' + px(-rnd() * 9) + 's;--dx:-220px;--op:.9"></i>');
    } else {
      const n = key === 'bokeh' ? 12 : 12;
      for (let i = 0; i < n; i++) {
        out.push('<i class="pr-p pr-spark' + (key === 'bokeh' ? ' pr-bokeh' : '') + (key === 'halo' ? ' pr-halo' : '') + '" aria-hidden="true" style="left:' + px(4 + rnd() * 92) + '%;top:' + px(4 + rnd() * 88) + '%;--sz:' + px(key === 'bokeh' ? 18 + rnd() * 26 : 6 + rnd() * 8) + 'px;--d:' + px(2 + rnd() * 3.4) + 's;--dl:' + px(-rnd() * 4) + 's;--op:' + px(0.4 + rnd() * 0.55) + ';--c:' + Math.floor(rnd() * 3) + '"></i>');
      }
    }
    return out.join('');
  }
  function profileTabsHtml(own, tab) {
    if (!own) return '';
    return `<div class="s2-ptabs" role="tablist">
      <button class="s2-ptab${tab !== 'saved' ? ' on' : ''}" type="button" data-sact="prof-tab" data-tab="posts" role="tab" aria-selected="${tab !== 'saved'}">${ic('grid', 15)} Posts</button>
      <button class="s2-ptab${tab === 'saved' ? ' on' : ''}" type="button" data-sact="prof-tab" data-tab="saved" role="tab" aria-selected="${tab === 'saved'}">${ic('bookmark', 15)} Saved</button>
    </div>`;
  }
  function bodyProfile() {
    const uidp = (UI.params && UI.params.userId) || myId();
    const u = userOf(uidp) || (isMe(uidp) ? myUser() : null);
    if (!u) return `<div class="s2-pad">${emptyBox('user', 'Profile not found', 'This listener is not on this device.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    if (isBlocked(u.id) || isBlocked(u.email || '')) return `<div class="s2-pad">${emptyBox('lock', 'Account blocked', 'Unblock this account to see its profile again.', `<button class="s2-btn primary" type="button" data-sact="unblock" data-id="${esc(u.id)}">Unblock</button>`)}</div>`;
    const uid = isMe(u.id) ? myId() : u.id;
    const own = isMe(u.id);
    /* v2.5.9: a private account is locked for everyone else — no posts,
       playlists, stats or message button, just a lock card. */
    if (privateHidden(u)) {
      /* v2.8.10: strict privacy - nothing about the account is rendered to
         other listeners: no name, handle, avatar, stats, follows or buttons. */
      return `<div class="s2-prof s2-prof-private" data-private="1">
        <div class="s2-pad">${emptyBox('lock', 'This account is private', 'Only the owner can see this profile, its posts, playlists and activity.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>
      </div>`;
    }
    const stt = statsOf(uid);
    const posts = postsBy(uid);
    const saved = own ? allPosts().filter((p) => savedByMe(p)) : [];
    const tab = own && UI.profileTab === 'saved' ? 'saved' : 'posts';
    const gridList = tab === 'saved' ? saved : posts;
    const grid = gridList.length
      ? `<div class="s2-grid">${gridList.map(tileHtml).join('')}</div>`
      : (tab === 'saved'
        ? `<div class="s2-empty sm"><span class="s2-empty-ic">${ic('bookmark', 26)}</span><b>Nothing saved yet</b><em>Tap the bookmark on a post to keep it here.</em></div>`
        : '');
    const metaBits = [];
    if (u.location) metaBits.push(`<span class="s2-meta-i">${ic('pin', 13)}${esc(u.location)}</span>`);
    if (u.pronouns) metaBits.push(`<span class="s2-meta-i">${esc(u.pronouns)}</span>`);
    if (u.link) metaBits.push(`<a class="s2-meta-i s2-link" href="${esc(u.link)}" target="_blank" rel="noopener">${ic('link', 13)}${esc(String(u.link).replace(/^https?:\/\//, '').slice(0, 36))}</a>`);
    const acts = own
      ? `<div class="s2-prof-acts">
          <button class="s2-btn primary s2-pbtn" type="button" data-sact="edit-profile">${ic('edit', 15)} Edit profile</button>
          <button class="s2-btn ghost s2-pbtn" type="button" data-sact="share-profile">${ic('share', 15)} Share</button>
          <button class="s2-btn ghost s2-pbtn s2-pbtn-ic" type="button" data-sact="open-settings" aria-label="Profile options">${ic('settings', 17)}</button>
        </div>`
      : `<div class="s2-prof-acts">
          <button class="s2-fbtn big${isFollowing(u.id) ? ' on' : ''}" type="button" data-sact="follow" data-id="${esc(u.id)}" aria-pressed="${isFollowing(u.id)}">${isFollowing(u.id) ? 'Following' : (followsYou(u.id) ? 'Follow back' : 'Follow')}</button>
          <button class="s2-btn ${isFollowing(u.id) ? 'primary' : 'ghost'} s2-pbtn" type="button" data-sact="chat-with" data-uid="${esc(u.id)}">${ic('chat', 15)} Message</button>
          <button class="s2-btn ghost s2-pbtn s2-pbtn-ic" type="button" data-sact="share-profile" aria-label="Share profile">${ic('share', 16)}</button>
          <button class="s2-btn ghost s2-pbtn s2-pbtn-ic s2-block-btn" type="button" data-sact="block-user" data-id="${esc(u.id)}" aria-label="Block ${esc(u.name || 'account')}" title="Block account">${ic('ban', 16)}</button>
        </div>`;
    const tr = listeningFor(uid);
    const last = !tr ? lastPlayedFor(uid) : null;
    /* v2.7.1: on your own profile the listening card opens a slide-up sheet
       (what's playing, who can see it, jump into the player) instead of
       silently toggling playback. Other listeners still tap to play. */
    const ownNowAct = own ? 'now-sheet' : 'play-listen';
    const ownLastAct = own ? 'now-sheet' : 'play-last';
    const now = tr ? `<button class="s2-now" type="button" data-sact="${ownNowAct}" data-uid="${esc(uid)}" aria-label="${own ? 'Listening now — open options' : 'Play what ' + esc(u.name) + ' is listening to'}">
        <span class="s2-now-art">${imageSrc(tr.artworkUrl) ? `<img src="${esc(srcFor(imageSrc(tr.artworkUrl)))}" alt="" loading="lazy">` : ''}<i>${ic('music', 18)}</i></span>
        <span class="s2-now-txt"><em>${own ? 'You are listening to' : 'Listening now'}</em><b>${esc(tr.title)}</b><span>${esc(tr.artist)}</span></span>
        <span class="s2-now-play">${ic(own ? 'chev' : 'play', 16)}</span>
      </button>` : (last ? `<button class="s2-now last" type="button" data-sact="${ownLastAct}" data-uid="${esc(uid)}" aria-label="${own ? 'Last played — open options' : 'Play last song'}">
        <span class="s2-now-art">${imageSrc(last.artworkUrl) ? `<img src="${esc(srcFor(imageSrc(last.artworkUrl)))}" alt="" loading="lazy">` : ''}<i>${ic('music', 18)}</i></span>
        <span class="s2-now-txt"><em>${own ? 'Last played' : 'Last played by ' + esc(shortName(u.name || 'Listener'))}</em><b>${esc(last.title)}</b><span>${esc(last.artist)}</span></span>
        <span class="s2-now-play">${ic(own ? 'chev' : 'play', 16)}</span>
      </button>` : (own && !statusOn() ? `<button class="s2-now off" type="button" data-sact="now-sheet" aria-label="Listening activity options"><span class="s2-now-txt"><em>Listening activity is off</em><span>Tap to turn it on and show what you're playing.</span></span><span class="s2-now-play">${ic('chev', 16)}</span></button>` : ''));
    /* v2.8.10: each account controls its own playlist visibility. */
    const plVisible = own ? showPlaylistsOn() : (u.showPlaylists !== false);
    const pls = plVisible ? playlistsOf(uid) : [];
    const profPlList = UI.profPlView === 'list';
    const profPlToggle = `<button class="s2-pl-toggle" type="button" data-sact="prof-pl-view" aria-label="Switch playlist view" title="${profPlList ? 'Grid view' : 'List view'}">${ic(profPlList ? 'grid' : 'list', 13)}${profPlList ? 'Grid' : 'List'}</button>`;
    const plHtml = !plVisible
      ? (own ? `<section class="s2-prof-sec"><div class="s2-sech"><b>Your playlists</b><span>hidden</span></div><div class="s2-quiet"><span>${ic('lock', 22)}</span><div><b>Playlists are hidden</b><em>Only you can see them. Turn "Show playlist to others" back on in Social settings.</em></div></div></section>` : '')
      : pls.length
      /* v2.8.10: profile playlists get a list/grid toggle - full cards in grid,
         full-width compact rows in list. Same toggle on own and every profile. */
      ? `<section class="s2-prof-sec"><div class="s2-sech"><b>${own ? 'Your playlists' : 'Playlists'}</b><span class="s2-sech-right"><span class="s2-plcount">${pls.length}</span>${profPlToggle}</span></div>${profPlList
          ? `<div class="s2-plrow compact prof-pl-list">${pls.map((p) => `<span class="s2-plwrap">${playlistCompact(p)}${own && canSharePl(p) ? `<button class="s2-plsharebtn" type="button" data-sact="share-playlist" data-id="${esc(p.id)}" data-uid="${esc(p.owner || '')}" aria-label="Share ${esc(p.name)} to chat">${ic('share', 12)}</button>` : ''}</span>`).join('')}</div>`
          : `<div class="s2-plrow wrap">${pls.map((p) => `<span class="s2-plwrap">${playlistCard(p)}${own && canSharePl(p) ? `<button class="s2-plsharebtn" type="button" data-sact="share-playlist" data-id="${esc(p.id)}" data-uid="${esc(p.owner || '')}" aria-label="Share ${esc(p.name)} to chat">${ic('share', 12)}</button>` : ''}</span>`).join('')}</div>`}</section>`
      : (own ? `<section class="s2-prof-sec"><div class="s2-sech"><b>Your playlists</b></div><div class="s2-quiet"><span>${ic('playlist', 22)}</span><div><b>No playlists yet</b><em>Create one in Library - it shows up here for your followers.</em></div></div></section>` : '');
    const covImg = imageSrc(u.coverImg || '');
    const covStyle = covImg ? ` style="background-image:linear-gradient(180deg, rgba(5,5,6,.08), rgba(5,5,6,.42)), url('${esc(srcFor(covImg))}'); background-size:cover; background-position:center"` : '';
    /* v2.9.4: profile-only theme set by VIP / Owner - plain viewers still see it.
       v3.1.4: render any valid saved theme for every viewer. */
    const ptheme = (window.ProfileThemes && window.ProfileThemes.get(String(u.premiumTheme || ''))) ? String(u.premiumTheme) : '';
    /* v3.1.4: resolve both vault namespaces (moetify-media: profile refs and
       moetify-soc: social refs) before handing the URL to the <video> tag. */
    const covVid = u.coverVideo ? imageSrc(u.coverVideo) : '';
    const covVidSrc = covVid;
    const stillMotion = (() => { try { const h = document.documentElement; return h.classList.contains('motion-off') || h.classList.contains('saver-on') || h.classList.contains('perf-extreme'); } catch (e) { return false; } })();
    /* v2.9.0: premium passport - Owner + VIP profiles carry the effects.
       v3.1.2: the shine layer is automatic for every premium profile; the
       chosen effect key is optional and only picks the palette. */
    const prem = premOf(u);
    /* v3.1.4: any saved effect key renders for every viewer; Owner/VIP with no
       chosen key still get the default shine. Never gated by viewer status. */
    const premOn = prem || (isPremiumUser(u) ? 'shine' : '');
    const bnr = bannerOf(u);
    const coverHtml = bnr
      ? `<div class="ms-cover s2-banner bn-${bnr}" data-banner="${bnr}"><i class="s2-bn-pl a"></i><i class="s2-bn-pl b"></i><i class="s2-bn-pl c"></i></div>`
      : (covVidSrc ? `<div class="ms-cover has-custom has-video"${covImg ? ` style="background-image:url('${esc(srcFor(covImg))}');background-size:cover;background-position:center"` : ''}><video class="s2-covvid" src="${esc(covVidSrc)}" poster="${covImg ? esc(srcFor(covImg)) : ''}" muted loop playsinline preload="metadata"${stillMotion ? '' : ' autoplay'}></video></div>` : `<div class="${covImg ? 'ms-cover has-custom' : coverCls(u)}"${covStyle}></div>`);
    return `<div class="s2-prof${premOn ? ' premium' + (prem ? ' pr-' + prem : ' pr-shine') : ''}${ptheme ? ' has-ptheme' : ''}${bnr ? ' has-banner' : ''}" data-uid="${esc(u.id)}"${premOn ? ` data-prem="${esc(prem || 'shine')}"` : ''}${ptheme ? ` data-ptheme="${esc(ptheme)}"` : ''}${bnr ? ` data-banner="${bnr}"` : ''}>
      ${premLayers(premOn)}
      ${coverHtml}
      <div class="s2-prof-id">
        <span class="s2-prof-avwrap">${avLiveHtml(u, 'xl')}</span>
        <div class="s2-prof-idtxt">
          <h2><span class="s2-pname">${esc(u.name || 'Listener')}</span>${badgeSeal(u, 'lg')}${!own && isLivePeer(u.id) ? presDotHtml(u.id) : ''}</h2>
          <div class="s2-handle"><span>@${esc(u.username || 'listener')}</span>
            ${u.privateAccount ? `<i class="s2-tagpill">${ic('lock', 11)} Private</i>` : ''}
            ${premOn ? `<i class="s2-tagpill pr-pill">${ic('sparkle', 11)} Premium${prem ? ' · ' + esc(PREM_LABELS[prem] || 'Shine') : ' Shine'}</i>` : ''}
            ${!own && followsYou(u.id) ? `<i class="s2-tagpill alt">Follows you</i>` : ''}
          </div>
          ${badgePills(u)}
        </div>
      </div>
      <div class="s2-stats">
        <span class="s2-stat"><b>${num(stt.posts)}</b><em>posts</em></span>
        ${followersLockedFor(uid, 'followers')
          ? `<span class="s2-stat s2-stat-lock" aria-label="Followers are private"><b>${num(stt.followers)}</b><em>followers ${ic('lock', 10)}</em></span>`
          : `<button class="s2-stat" type="button" data-sact="connections" data-id="${esc(uid)}" data-kind="followers"><b>${num(stt.followers)}</b><em>followers</em></button>`}
        <button class="s2-stat" type="button" data-sact="connections" data-id="${esc(uid)}" data-kind="following"><b>${num(stt.following)}</b><em>following</em></button>
      </div>
      ${u.bio ? `<p class="s2-bio">${rich(u.bio)}</p>` : ''}
      ${metaBits.length ? `<div class="s2-meta">${metaBits.join('')}</div>` : ''}
      ${now}
      ${acts}
      ${plHtml}
      ${profileTabsHtml(own, tab)}
      ${grid}
    </div>`;
  }

  /* ═══════════════════════ edit profile ═══════════════════════ */
  function startEdit() {
    const u = myUser(); if (!u) return;
    const curAv = mediaRes(u.avatar) || '';
    const curCov = mediaRes(u.coverImg) || '';
    UI.edit = {
      name: u.name || '', username: u.username || '', bio: u.bio || '', location: u.location || '',
      link: u.link || '', pronouns: u.pronouns || '',
      avatar: curAv, avatarPreset: Number.isInteger(u.avatarPreset) ? u.avatarPreset : -1,
      cover: COVER_RX.test(u.cover || '') ? u.cover : 'g1',
      coverImg: /^(data:image\/|https?:\/\/|file:\/\/)/i.test(String(curCov)) ? curCov : '',
      coverVideo: /^moetify-media:/.test(String(u.coverVideo || '')) ? String(u.coverVideo) : '',
      coverVideoDraft: '',
      premiumTheme: String(u.premiumTheme || ''),
      bannerTheme: bannerOf(u),
      /* v2.9.4: Owner + VIP premium banner choice ('' = off) */
      premiumBanner: premOf(u),
      showStatus: statusOn(), privateAccount: !!u.privateAccount,
      error: '', busy: false,
    };
    dropAllInners();
    push('editprofile', { userId: myId() });
  }
  function editPickPhoto() {
    const ed = UI.edit; if (!ed) return;
    pickAvatarData((url, err) => {
      if (!UI.edit) return;
      if (err || !url) { if (err !== 'cancelled' && err !== 'timeout') toast('Could not load that photo', 'alert'); return; }
      /* v2.9.4: crop / zoom editor for profile photos (square 512px export) */
      if (window.MediaEditor && /^data:image\//i.test(url)) {
        try {
          window.MediaEditor.open({
            kind: 'avatar', src: url,
            onDone: (r) => {
              if (!UI.edit) return;
              if (!r || !r.image) { UI.edit.error = 'That photo could not be processed.'; paint(); return; }
              UI.edit.avatar = r.image; UI.edit.avatarPreset = -1; UI.edit.error = '';
              paint();
            },
          });
          return;
        } catch (e) {}
      }
      const apply = (u) => {
        if (!UI.edit) return;
        if (/^data:image\//.test(u) && u.length > MAX_PHOTO) { UI.edit.error = 'That photo is too large - pick a smaller one.'; paint(); return; }
        UI.edit.avatar = u; UI.edit.avatarPreset = -1; UI.edit.error = '';
        paint();
      };
      if (/^data:image\//.test(url) && url.length > 180 * 1024) compressDataUrl(url, 768, 0.84, (out) => apply(out || url));
      else apply(url);
    });
  }
  function editPickCover() {
    const ed = UI.edit; if (!ed) return;
    pickAvatarData((url, err) => {
      if (!UI.edit) return;
      if (err || !url) { if (err !== 'cancelled' && err !== 'timeout') toast('Could not load that image', 'alert'); return; }
      /* v2.9.4: crop / zoom / ratio editor for cover photos (wide 1280px export) */
      if (window.MediaEditor && /^data:image\//i.test(url)) {
        try {
          window.MediaEditor.open({
            kind: 'cover', src: url,
            onDone: (r) => {
              if (!UI.edit) return;
              if (!r || !r.image) { UI.edit.error = 'That image could not be processed.'; paint(); return; }
              UI.edit.coverImg = r.image; UI.edit.coverVideo = ''; UI.edit.coverVideoDraft = ''; UI.edit.error = '';
              paint();
            },
          });
          return;
        } catch (e) {}
      }
      const apply = (u) => {
        if (!UI.edit) return;
        if (/^data:image\//.test(u) && u.length > MAX_PHOTO * 2) { UI.edit.error = 'That cover image is too large - pick a smaller one.'; paint(); return; }
        UI.edit.coverImg = u; UI.edit.coverVideo = ''; UI.edit.coverVideoDraft = ''; UI.edit.error = '';
        paint();
      };
      if (/^data:image\//.test(url) && url.length > 240 * 1024) compressDataUrl(url, 1280, 0.84, (out) => apply(out || url));
      else apply(url);
    });
  }
  /* v2.9.4: cover video - pick a clip, crop / zoom a frame with the editor,
     export a poster (coverImg) plus a short cropped WebM loop (coverVideo). */
  function pickVideoObjectUrl(cb) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'video/*';
    inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0';
    document.body.appendChild(inp);
    let fired = false;
    const cleanup = () => { try { inp.remove(); } catch (e) {} };
    inp.addEventListener('change', () => {
      fired = true;
      const f = inp.files && inp.files[0];
      if (!f) { cleanup(); cb('', 'cancelled'); return; }
      if (!/^video\//.test(f.type || '')) { cleanup(); cb('', 'unavailable'); return; }
      if (f.size > 120 * 1024 * 1024) { cleanup(); cb('', 'too-big'); return; }
      let u = '';
      try { u = URL.createObjectURL(f); } catch (e) { u = ''; }
      cleanup();
      if (u) cb(u, '');
      else {
        try {
          const fr = new FileReader();
          fr.onload = () => cb(String(fr.result || ''), '');
          fr.onerror = () => cb('', 'unavailable');
          fr.readAsDataURL(f);
        } catch (e) { cb('', 'unavailable'); }
      }
    });
    inp.addEventListener('cancel', () => { if (!fired) { cleanup(); cb('', 'cancelled'); } });
    setTimeout(() => { try { inp.click(); } catch (e) { cleanup(); cb('', 'unavailable'); } }, 0);
  }
  function editPickCoverVideo() {
    const ed = UI.edit; if (!ed) return;
    /* v3.1.1: Upload video now uses the same native picker as the composer
       (MoetifyNative.pickMedia → Android document picker, browser fallback).
       The old hidden <input> was ignored inside the WebView. */
    pickNativeMedia('video', (url, type, err) => {
      if (!UI.edit) return;
      if (err || !url) {
        if (err === 'video-too-big' || err === 'too-big') toast('That video is too large - pick a smaller clip', 'alert');
        else if (err && err !== 'cancelled') toast('Could not load that video', 'alert');
        return;
      }
      const isBlob = /^blob:/i.test(url);
      const revoke = () => { if (isBlob) { try { URL.revokeObjectURL(url); } catch (e) {} } };
      if (!window.MediaEditor) { revoke(); toast('Video editor is not ready', 'alert'); return; }
      try {
        window.MediaEditor.open({
          kind: 'cover', video: true, src: url,
          onCancel: revoke,
          onDone: (r) => {
            revoke();
            if (!UI.edit) return;
            if (!r || !r.image) { UI.edit.error = 'That video could not be processed.'; paint(); return; }
            UI.edit.coverImg = r.image; UI.edit.coverVideo = ''; UI.edit.coverVideoDraft = r.video || ''; UI.edit.error = '';
            paint();
            if (!r.video) toast('Saved the cover frame - this device cannot record cover clips', 'image');
          },
        });
      } catch (e) { revoke(); toast('Could not open the video editor', 'alert'); }
    });
  }
  function saveEdit() {
    const ed = UI.edit; if (!ed || ed.busy) return;
    const name = trim(ed.name).slice(0, 80);
    const username = trim(ed.username).toLowerCase();
    const bio = trim(ed.bio).slice(0, 160);
    const location = trim(ed.location).slice(0, 50);
    const link = trim(ed.link).slice(0, 200);
    const pronouns = trim(ed.pronouns).slice(0, 24);
    const avatar = trim(ed.avatar);
    const coverImg = trim(ed.coverImg || '');
    ed.error = '';
    if (!name) { ed.error = 'Display name cannot be empty.'; paint(); return; }
    if (name.length > 60) { ed.error = 'Display name is too long (60 max).'; paint(); return; }
    if (!USERNAME_RX.test(username)) { ed.error = 'Username must be 3–24 lowercase letters, numbers or underscore.'; paint(); return; }
    const myIdv = myId();
    const taken = Object.keys(DB.seedUsers).some((k) => DB.seedUsers[k].username === username && String(DB.seedUsers[k].id) !== String(myIdv))
      || allPeople().some((x) => String(x.id) !== String(myIdv) && String(x.username || '').toLowerCase() === username)
      || !!(window.MoetifyCloud && MoetifyCloud.usernameTaken && MoetifyCloud.usernameTaken(username) && String(username) !== String((myUser() || {}).username || '').toLowerCase());
    if (taken) { ed.error = 'That username is taken — try another.'; paint(); return; }
    if (link && !URL_RX.test(link)) { ed.error = 'Link must start with http:// or https://'; paint(); return; }
    if (avatar && !/^(data:image\/|file:\/\/|https?:\/\/)/i.test(avatar)) { ed.error = 'Photo must be picked from the device or start with http(s)://'; paint(); return; }
    if (/^data:image\//.test(avatar) && avatar.length > MAX_PHOTO) { ed.error = 'That photo is too large — pick a smaller one.'; paint(); return; }
    if (ed.busy) return;
    ed.busy = true;
    /* v2.9.0: no full form rebuild before the write. The old `paint()` here
       rebuilt every avatar/cover tile and re-decoded the photo before a single
       byte was saved - that was the "save profile" lag. Flip the button state
       in place, write, then let the single route paint swap the screen. */
    try {
      const sb = root && root.querySelector('form[data-s2form="edit"] button[type="submit"]');
      if (sb) { sb.disabled = true; sb.textContent = 'Saving…'; }
    } catch (e) {}
    try {
      const myCur = myUser() || {};
      const premNext = isPremiumUser(myCur) && PREM_KEYS.indexOf(String(ed.premiumBanner || '')) >= 0 ? String(ed.premiumBanner) : '';
      const themeNext = (window.ProfileThemes && window.ProfileThemes.validFor(String(ed.premiumTheme || ''), myCur)) ? String(ed.premiumTheme) : '';
      const covVidNext = ed.coverVideoDraft ? String(ed.coverVideoDraft) : (ed.coverVideo || '');
      AUTH().saveUser({
        name, username, bio, location, link, pronouns,
        avatar: avatar || '', avatarPreset: avatar ? -1 : (ed.avatarPreset >= 0 ? ed.avatarPreset : 0),
        cover: ed.cover, coverImg, coverVideo: covVidNext, privateAccount: !!ed.privateAccount, hideStatus: !ed.showStatus,
        premiumBanner: premNext, premiumTheme: themeNext,
        bannerTheme: BANNER_KEYS.indexOf(String(ed.bannerTheme || '')) >= 0 ? String(ed.bannerTheme) : '',
      });
      try { AUTH().setProfilePref('hideStatus', !ed.showStatus, true); } catch (e) {}
      try {
        if (window.MoetifyCloud && MoetifyCloud.claimUsername && MoetifyCloud.status && MoetifyCloud.status().state !== 'off') {
          const prevU = String((myUser() || {}).username || '').toLowerCase();
          if (username !== prevU) MoetifyCloud.claimUsername(username).catch(() => {});
        }
      } catch (e) {}
      UI.edit = null;
      toast('Profile updated', 'check');
      dropAllInners();
      if (UI.route === 'profile') { UI.lastRouteKey = ''; changed(); }
      else go('profile', { userId: myId() });
    } catch (e) {
      ed.busy = false; ed.error = (e && e.message) || 'Could not save profile.'; paint();
    }
  }
  function bodyEdit() {
    const ed = UI.edit;
    if (!ed) return `<div class="s2-pad">${emptyBox('edit', 'Edit profile', 'Open your profile to edit it.', `<button class="s2-btn ghost" type="button" data-sact="go" data-route="profile">Go to profile</button>`)}</div>`;
    const fake = { id: myId(), name: ed.name || 'Listener', avatarPreset: ed.avatarPreset >= 0 ? ed.avatarPreset : undefined };
    const avPrev = ed.avatar
      ? `<span class="u-av s2-av xl has-img"><span class="u-av-bg"></span><img src="${esc(srcFor(ed.avatar))}" alt="Profile photo"></span>`
      : avHtml(fake, 'xl');
    const covers = COVER_STYLES.map((g, gi) => `<button class="s2-cover-sw ${g}${!ed.coverImg && ed.cover === g ? ' on' : ''}" type="button" data-sact="ed-cover" data-k="${g}" aria-label="Cover style ${gi + 1}" aria-pressed="${!ed.coverImg && ed.cover === g}"></button>`).join('')
      + SHINE_COVERS.map((c, ci) => `<button class="s2-cover-sw shiny ${c.key}${!ed.coverImg && ed.cover === c.key ? ' on' : ''}" type="button" data-sact="ed-cover" data-k="${c.key}" aria-label="${esc(c.name)}" aria-pressed="${!ed.coverImg && ed.cover === c.key}"></button>`).join('');
    const coverImgSrc = imageSrc(ed.coverImg || '');
    const covVidDraft = ed.coverVideoDraft || '';
    const hasCovVideo = !!covVidDraft || /^moetify-media:/.test(String(ed.coverVideo || ''));
    const coverExtra = `<div class="s2-edit-cover-row"><button class="s2-cover-upload" type="button" data-sact="ed-cover-upload">${ic('image', 15)} Upload cover image</button><button class="s2-cover-upload s2-cover-vidbtn" type="button" data-sact="ed-cover-video">${ic('video', 15)} Upload video</button>${(coverImgSrc && !hasCovVideo) || hasCovVideo ? `<button class="s2-btn ghost sm" type="button" data-sact="ed-cover-clear">Remove</button>` : ''}</div>${hasCovVideo && covVidDraft ? `<div class="s2-cover-prev s2-cover-vidprev"><video src="${esc(srcFor(covVidDraft))}" muted loop autoplay playsinline></video><span>Cover video ready - 3s loop</span></div>` : (coverImgSrc ? `<div class="s2-cover-prev" style="background-image:url('${esc(srcFor(coverImgSrc))}')" role="img" aria-label="Cover image preview"></div>` : '')}`;
    /* v3.0.1: full-profile animated banners sit right under the cover */
    const bnCur = BANNER_KEYS.indexOf(String(ed.bannerTheme || '')) >= 0 ? String(ed.bannerTheme) : '';
    const bnName = (BANNERS.find((b) => b.key === bnCur) || {}).name || '';
    const bannerSec = `<div class="s2-bn-block">
        <div class="s2-edit-lbl">Full-profile banners <span>Animated cover themes · everyone can use</span></div>
        <div class="s2-bn-row" role="radiogroup" aria-label="Profile banner theme">
          <button class="s2-bn-opt s2-bn-classic${!bnCur ? ' on' : ''}" type="button" data-sact="ed-banner" data-k="" aria-pressed="${!bnCur}"><i></i><b>Classic</b></button>
          ${BANNERS.map((bn) => `<button class="s2-bn-opt bn-${bn.key}${bnCur === bn.key ? ' on' : ''}" type="button" data-sact="ed-banner" data-k="${bn.key}" aria-pressed="${bnCur === bn.key}"><i></i><b>${esc(bn.name)}</b></button>`).join('')}
        </div>
        ${bnCur ? `<div class="s2-bn-prevwrap"><div class="s2-bn-prev bn-${bnCur}"><i class="s2-bn-pl a"></i><i class="s2-bn-pl b"></i><span class="s2-bn-prev-tx"><em>Full profile cover</em><b>${esc(bnName)}</b></span></div><button class="s2-btn ghost sm" type="button" data-sact="ed-banner" data-k="">Use classic cover</button></div>` : '<p class="s2-prem-hint">Pick a banner to turn your whole profile header into an animated full-bleed cover. Your photo, name and stats sit on top of it.</p>'}
      </div>`;
    /* v2.9.4: profile-only theme picker - sits right under the cover. Base
       themes for VIP + Owner, 24 exclusive palettes for the Owner. */
    const PT = window.ProfileThemes; const meU = myUser() || {};
    const ptAllowed = isPremiumUser(meU);
    const ptOwner = !!(PT && PT.isOwner(meU));
    const ptCur = String(ed.premiumTheme || '');
    const ptList = PT && ptAllowed ? PT.list.filter((t) => !t.extra || ptOwner) : [];
    const ptSec = PT ? `<section class="s2-edit-sec s2-pt-sec">
        <div class="s2-edit-lbl">Profile theme <span>${ptAllowed ? (ptOwner ? 'Owner - base + ' + PT.extras.length + ' exclusive themes' : 'VIP - base themes, profile only') : 'VIP + Owner only'}</span></div>
        ${ptAllowed ? `<div class="s2-pt-row" role="radiogroup" aria-label="Profile theme">
          <button class="s2-pt-opt${!ptCur ? ' on' : ''}" type="button" data-sact="ed-ptheme" data-k="" aria-pressed="${!ptCur}"><i class="s2-pt-sw pt-none"></i><b>Default</b></button>
          ${ptList.map((t) => `<button class="s2-pt-opt${ptCur === t.key ? ' on' : ''}${t.extra ? ' owner' : ''}" type="button" data-sact="ed-ptheme" data-k="${esc(t.key)}" aria-pressed="${ptCur === t.key}" style="--sw1:${t.a1};--sw2:${t.a2};--sw3:${t.a3};--swbg:${t.bg}"><i class="s2-pt-sw"><em></em></i><b>${esc(t.name)}</b>${t.extra ? '<u>OWNER</u>' : ''}</button>`).join('')}
        </div>` : `<div class="s2-pt-locked"><i class="s2-pt-lockrow">${PT.base.map((t) => `<span style="--sw1:${t.a1};--sw2:${t.a2};--sw3:${t.a3};--swbg:${t.bg}"></span>`).join('')}</i><p>Profile themes are unlocked for <b>VIP</b> and <b>Owner</b> accounts. When the admin grants VIP, your base themes appear here.</p></div>`}
        <p class="s2-prem-hint">${ptAllowed ? 'Shown to everyone who opens your profile. Your app theme is separate.' : 'Profile themes change how your profile looks to visitors - not the app.'}</p>
      </section>` : '';
    return `<form class="s2-edit" data-s2form="edit" novalidate>
      <section class="s2-edit-sec">
        <div class="s2-edit-lbl">Photo</div>
        <div class="s2-edit-avrow">
          ${avPrev}
          <div class="s2-edit-avbtns">
            <button class="s2-btn primary sm" type="button" data-sact="ed-photo">${ic('image', 15)} Choose photo</button>
            <button class="s2-btn ghost sm" type="button" data-sact="ed-av-reset">Remove</button>
          </div>
        </div>
        <div class="s2-edit-lbl">Avatar style <span>if no photo</span></div>
        <div class="s2-presets">${Array.from({ length: AVATAR_STYLES }, (_, i) => i).map((i) => `<button class="s2-preset${!ed.avatar && ed.avatarPreset === i ? ' on' : ''}" type="button" data-sact="ed-preset" data-i="${i}" aria-label="Avatar style ${i + 1}" aria-pressed="${!ed.avatar && ed.avatarPreset === i}">${avHtml({ id: 'style' + i, name: String(i + 1), avatarPreset: i }, 'md')}<em>Style ${i + 1}</em></button>`).join('')}</div>
        <div class="s2-edit-lbl">Cover</div>
        <div class="s2-covers">${covers}</div>
        ${coverExtra}
        ${bannerSec}
      </section>
      ${ptSec}
      <section class="s2-edit-sec">
        <label class="s2-lab">Display name
          <input class="s2-input" data-s2inp="ed-name" maxlength="60" placeholder="Your name" value="${esc(ed.name)}" autocapitalize="words" autocomplete="name">
        </label>
        <label class="s2-lab">Username
          <div class="s2-at-wrap"><span>@</span><input class="s2-input" data-s2inp="ed-username" maxlength="24" placeholder="username" value="${esc(ed.username)}" autocapitalize="off" autocomplete="off" spellcheck="false"></div>
          <em class="s2-ustate">3–24 lowercase letters, numbers or underscore.</em>
        </label>
        <label class="s2-lab">Bio <span class="s2-opt">${(ed.bio || '').length}/160</span>
          <textarea class="s2-input s2-bio-inp" data-s2inp="ed-bio" rows="3" maxlength="160" placeholder="Tell people what you're into…">${esc(ed.bio)}</textarea>
        </label>
        <div class="s2-edit-2">
          <label class="s2-lab">Location
            <input class="s2-input" data-s2inp="ed-location" maxlength="50" placeholder="City, Country" value="${esc(ed.location)}">
          </label>
          <label class="s2-lab">Pronouns
            <input class="s2-input" data-s2inp="ed-pronouns" maxlength="24" placeholder="they/them" value="${esc(ed.pronouns)}">
          </label>
        </div>
        <label class="s2-lab">Link
          <input class="s2-input" data-s2inp="ed-link" type="url" inputmode="url" maxlength="200" placeholder="https://…" value="${esc(ed.link)}" autocapitalize="off" spellcheck="false">
        </label>
      </section>
      <section class="s2-edit-sec">
        <div class="s2-edit-lbl">Privacy</div>
        <button class="s2-toggle-row" type="button" data-sact="ed-toggle" data-k="privateAccount" aria-pressed="${!!ed.privateAccount}"><span><b>Private account</b><em>Show a lock on your profile</em></span><i class="s2-switch${ed.privateAccount ? ' on' : ''}"></i></button>
        <button class="s2-toggle-row" type="button" data-sact="ed-toggle" data-k="showStatus" aria-pressed="${!!ed.showStatus}"><span><b>Show listening activity</b><em>Show what you're playing on your profile</em></span><i class="s2-switch${ed.showStatus ? ' on' : ''}"></i></button>
      </section>
      ${isPremiumUser(myUser() || {}) ? `<section class="s2-edit-sec s2-prem-sec">
        <div class="s2-edit-lbl">Premium profile effect <span>${(myUser() || {}).owner === true ? 'Owner' : 'VIP'} - visible to everyone</span></div>
        <div class="s2-prem-row" role="radiogroup" aria-label="Premium profile effect">
          <button class="s2-prem-opt${!ed.premiumBanner ? ' on' : ''}" type="button" data-sact="ed-prem" data-k="" aria-pressed="${!ed.premiumBanner}"><i class="s2-prem-sw pr-none"></i><b>No effect</b></button>
          ${PREM_KEYS.map((k, i) => `<button class="s2-prem-opt${ed.premiumBanner === k ? ' on' : ''}" type="button" data-sact="ed-prem" data-k="${k}" aria-pressed="${ed.premiumBanner === k}"><i class="s2-prem-sw pr-${k}"><em></em></i><b>${esc(PREM_LABELS[k])}</b></button>`).join('')}
        </div>
        <p class="s2-prem-hint">Animated cover, snowfall and whole-profile ambience stay on even in Smooth mode. Static in motion-off.</p>
      </section>` : ''}
      ${ed.error ? `<div class="s2-err" role="alert">${esc(ed.error)}</div>` : ''}
      <div class="s2-edit-btns">
        <button class="s2-btn ghost" type="button" data-sact="edit-cancel">Cancel</button>
        <button class="s2-btn primary" type="submit" ${ed.busy ? 'disabled' : ''}>${ed.busy ? 'Saving…' : 'Save profile'}</button>
      </div>
    </form>`;
  }

  /* ═══════════════════════ connections / activity / playlist ═══════ */
  function connPeople(uidp, kind) {
    const ids = kind === 'following' ? followingIds(uidp) : followerIds(uidp);
    const people = [];
    const seen = new Set();
    ids.forEach((id) => { const u = userOf(id) || displayUser(id); const k = String((u && (u.id || u.email)) || id).toLowerCase(); if (u && !isGhostUser(u) && !seen.has(k) && !isBlocked(id) && !isBlocked((u && u.email) || '') && !privateHidden(u)) { seen.add(k); people.push(u); } });
    return people;
  }
  /* v2.7.2: the owner's followers list is private — only verified viewers
     (or the owner, who is verified) may open it. Following stays public. */
  function followersLockedFor(uidp, kind) {
    /* v3.0.1: every listener can open any profile's followers and following. */
    return false;
  }
  /* v3.0.1: every artist on MOETIFY, followable. Search + All / Following chips. */
  /* v3.2.5: Explore -> All Artists is now the exact same artist window as
     Home -> All Artists (main app directory: real channel photos, live search,
     and tapping a card opens the main artist info page). */
  function bodyArtists() {
    let inner = '';
    try { inner = window.Views && Views.allArtistsHtml ? Views.allArtistsHtml() : ''; } catch (e) { inner = ''; }
    if (!inner) inner = emptyBox('mic', 'No artists found', 'Artists from your Home shelves, your listening and the ones you follow show up here.', '');
    return `<div class="s2-pad s2-art-page s2-art-window">${inner}</div>`;
  }
  /* v3.1.1: followed artists carry a country label — known artists first,
     stored value second, "Global" last. Filters are derived from what the
     listener actually follows so the chip row stays useful. */
  const ARTIST_COUNTRY = {
    'arijit singh': 'India', 'shreya ghoshal': 'India', 'sonu nigam': 'India', 'neha kakkar': 'India',
    'jubin nautiyal': 'India', 'armaan malik': 'India', 'pritam': 'India', 'amit trivedi': 'India',
    'mithoon': 'India', 'shankar mahadevan': 'India', 'kishore kumar': 'India', 'lata mangeshkar': 'India',
    'asha bhosle': 'India', 'kumar sanu': 'India', 'udit narayan': 'India', 'alka yagnik': 'India',
    'sunidhi chauhan': 'India', 'diljit dosanjh': 'India', 'guru randhawa': 'India', 'badshah': 'India',
    'honey singh': 'India', 'yo yo honey singh': 'India', 'sidhu moose wala': 'India', 'karan aujla': 'India',
    'divine': 'India', 'anirudh ravichander': 'India', 'a.r. rahman': 'India', 'ar rahman': 'India',
    'ilaiyaraaja': 'India', 'harris jayaraj': 'India', 'atif aslam': 'Pakistan', 'rahat fateh ali khan': 'Pakistan',
    'ap dhillon': 'Canada', 'taylor swift': 'United States', 'drake': 'Canada', 'the weeknd': 'Canada',
    'billie eilish': 'United States', 'ariana grande': 'United States', 'justin bieber': 'Canada',
    'ed sheeran': 'United Kingdom', 'adele': 'United Kingdom', 'bruno mars': 'United States',
    'rihanna': 'Barbados', 'beyonce': 'United States', 'beyoncé': 'United States', 'eminem': 'United States',
    'post malone': 'United States', 'dua lipa': 'United Kingdom', 'coldplay': 'United Kingdom',
    'imagine dragons': 'United States', 'maroon 5': 'United States', 'selena gomez': 'United States',
    'miley cyrus': 'United States', 'doja cat': 'United States', 'sza': 'United States',
    'bad bunny': 'Puerto Rico', 'bts': 'South Korea', 'blackpink': 'South Korea', 'jung kook': 'South Korea',
    'jimin': 'South Korea', 'shakira': 'Colombia', 'ozuna': 'Puerto Rico', 'maluma': 'Colombia',
    'karol g': 'Colombia', 'shawn mendes': 'Canada', 'charlie puth': 'United States', 'sam smith': 'United Kingdom',
    'harry styles': 'United Kingdom', 'olivia rodrigo': 'United States', 'lady gaga': 'United States',
    'katy perry': 'United States', 'sia': 'Australia', 'onerepublic': 'United States', 'mariah carey': 'United States',
    'michael jackson': 'United States', 'elvis presley': 'United States', 'queen': 'United Kingdom',
    'the beatles': 'United Kingdom', 'metallica': 'United States', 'linkin park': 'United States'
  };
  function artistCountryOf(a) {
    const n = String((a && a.name) || a || '').trim().toLowerCase();
    if (a && typeof a === 'object' && a.country) return String(a.country);
    if (!n) return 'Global';
    if (ARTIST_COUNTRY[n]) return ARTIST_COUNTRY[n];
    if (ARTIST_SEED_MAP[n]) return ARTIST_SEED_MAP[n];
    try {
      const rec = followedArtistList().find((x) => x && artistNameKey(x.name) === n);
      if (rec && rec.country) return String(rec.country);
    } catch (e) {}
    return 'Global';
  }
  function connCountryFilters(listOverride) {
    const countries = [];
    (listOverride || followedArtistList()).forEach((a) => {
      const c = artistCountryOf(a);
      if (c && c !== 'Global' && countries.indexOf(c) < 0) countries.push(c);
    });
    countries.sort((a, b) => a.localeCompare(b));
    if (countries.length > 1) countries.push('Global');
    return countries;
  }
  function bodyConnections() {
    const p = UI.params || {};
    const uidp = p.userId || myId();
    const kind = p.kind === 'following' ? 'following' : 'followers';
    /* v2.8.10: a private account hides both connection lists from everyone. */
    if (privateByKey(uidp)) {
      return `<div class="s2-pad">${emptyBox('lock', 'This account is private', 'Followers and following are only visible to the owner.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    }
    if (followersLockedFor(uidp, kind)) {
      return `<div class="s2-pad">${emptyBox('lock', 'Followers are private', 'Only Pink Verified listeners can open this followers list.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    }
    const people = connPeople(uidp, kind);
    const mine = kind === 'followers' && String(uidp) === String(myId());
    /* v3.1.11: followed artists are a device-local list for the signed-in listener;
       never show them on someone else's Following page or count them there. */
    const ownFollowing = kind === 'following' && !!isMe(uidp);
    const targetUser = ownFollowing ? null : (userOf(uidp) || null);
    const otherArtists = (kind === 'following' && targetUser && Array.isArray(targetUser.followedArtists)) ? targetUser.followedArtists : null;
    const showArtists = ownFollowing || !!(otherArtists && otherArtists.length);
    const artistSource = ownFollowing ? followedArtistList() : (otherArtists || []);
    const q = trim(UI.connQuery || '');
    /* v3.1.1: Following is a stacked list — listeners row/grid first, then
       followed artists as a grid carrying each artist's country, with a
       horizontal country filter strip. No two-column squeeze, no divider. */
    if (kind === 'following') {
      const followed = showArtists ? artistSource.slice().sort((a, b) => (b.at || 0) - (a.at || 0)) : [];
      if (!people.length && !followed.length) {
        return `<div class="s2-pad">${emptyBox('user', 'Not following anyone yet', 'Find listeners in Explore and artists in the Artists directory.', `<button class="s2-btn primary" type="button" data-sact="go" data-route="discover">Explore people</button>`)}</div>`;
      }
    }
    if (!people.length && kind !== 'following') {
      return `<div class="s2-pad">${emptyBox('user', 'No followers yet', 'When someone follows you, they show up here.', `<button class="s2-btn primary" type="button" data-sact="go" data-route="discover">Explore people</button>`)}</div>`;
    }
    let holder;
    if (kind === 'following') {
      const countries = showArtists ? connCountryFilters(artistSource) : [];
      const activeCountry = showArtists && UI.connCountry && countries.indexOf(UI.connCountry) >= 0 ? UI.connCountry : 'All';
      const chips = countries.length ? `<div class="s2-conn-filters" role="tablist" aria-label="Filter artists by country">
          <button class="s2-conn-chip${activeCountry === 'All' ? ' on' : ''}" type="button" data-sact="conn-country" data-country="All">All countries</button>
          ${countries.map((c) => `<button class="s2-conn-chip${activeCountry === c ? ' on' : ''}" type="button" data-sact="conn-country" data-country="${esc(c)}">${esc(c)}</button>`).join('')}
        </div>` : '';
      holder = `<div class="s2-conn-stack">
          <section class="s2-conn-sec s2-conn-users-sec">
            <div class="s2-conn-head"><b>Listeners</b><em id="s2-conn-users-count">${people.length}</em></div>
            <div id="s2-conn-users">${people.length ? connCardsHtml(people, false, q) : `<div class="s2-chat-empty">${q ? 'No listeners match' : 'Not following any listener yet'}</div>`}</div>
          </section>
          ${showArtists ? `<section class="s2-conn-sec s2-conn-art-sec">
            <div class="s2-conn-head"><b>Artists</b><em id="s2-conn-art-count">${followedArtistCount(q, artistSource)}</em></div>
            ${chips}
            <div id="s2-conn-artists">${connArtistListHtml(q, false, artistSource)}</div>
          </section>` : ''}
        </div>`;
    } else {
      holder = `<div id="s2-conn-list">${connCardsHtml(people, mine, q)}</div>`;
    }
    const search = `<div class="s2-conn-bar"><div class="s2-search s2-conn-search"><span class="s2-search-ic">${ic('search', 18)}</span><input class="s2-search-inp" id="s2-conn-q" data-s2inp="connq" type="search" maxlength="60" placeholder="Search listeners and artists" value="${esc(q)}" autocomplete="off" spellcheck="false"><button class="s2-search-x s2-conn-x" type="button" data-sact="conn-clear" aria-label="Clear search" ${q ? '' : 'hidden'}>${ic('x', 15)}</button></div>${connToggleHtml()}</div>`;
    return `<div class="s2-pad${kind === 'following' ? ' s2-following-pad' : ''}">${search}${holder}</div>`;
  }
  function connArtistSource() {
    const p = UI.params || {};
    if (!(p.kind === 'following')) return followedArtistList();
    const uidp = p.userId || myId();
    if (isMe(uidp)) return followedArtistList();
    const u = userOf(uidp);
    return (u && Array.isArray(u.followedArtists)) ? u.followedArtists : [];
  }
  function followedArtistCount(query, listOverride) {
    const q = trim(query || '').toLowerCase();
    const p = UI.params || {};
    const own = isMe(p.userId || myId());
    const country = (listOverride || !own) ? 'All' : (UI.connCountry || 'All');
    const list = listOverride || followedArtistList();
    return list.filter((a) => {
      if (q && !String(a.name || '').toLowerCase().includes(q)) return false;
      if (country !== 'All' && artistCountryOf(a) !== country) return false;
      return true;
    }).length;
  }
  function connArtistListHtml(query, skipCountry, listOverride) {
    const q = trim(query || '').toLowerCase();
    const p = UI.params || {};
    const own = isMe(p.userId || myId());
    const country = (skipCountry || !own) ? 'All' : (UI.connCountry || 'All');
    const all = (listOverride || followedArtistList()).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
    const list = all.filter((a) => {
      if (q && !String(a.name || '').toLowerCase().includes(q)) return false;
      if (country !== 'All' && artistCountryOf(a) !== country) return false;
      return true;
    });
    if (!list.length) {
      if (country !== 'All' || q) return '<div class="s2-chat-empty">No artists match this filter</div>';
      return `<div class="s2-chat-empty">No artists followed yet<button class="s2-btn primary sm" type="button" data-sact="go" data-route="artists">Browse artists</button></div>`;
    }
    const cards = list.map((a) => {
      const c = artistCountryOf(a);
      return `<div class="s2-cartist" data-aname="${esc(a.name)}" data-country="${esc(c)}">
        <button class="s2-cartist-tap" type="button" data-sact="open-artist-s2" data-name="${esc(a.name)}" data-thumb="${esc(a.thumb || '')}" data-id="${esc(artistIdOf(a))}" aria-label="Open ${esc(a.name)}">
          ${artistAvHtml('s2-cartist-av', a)}
          <b class="ellip">${esc(a.name)}</b>
          <em class="s2-cartist-cc">${ic('globe', 11)}<span>${esc(c)}</span></em>
        </button>
        <button class="s2-cartist-x" type="button" data-sact="follow-artist" data-name="${esc(a.name)}" data-thumb="${esc(a.thumb || '')}" data-id="${esc(artistIdOf(a))}" aria-label="Unfollow ${esc(a.name)}">${ic('x', 12)}</button>
      </div>`;
    }).join('');
    return `<div class="s2-pgrid s2-conn-art-grid${artViewMode() === 'list' ? ' is-list' : ''}" id="s2-conn-art-grid">${cards}</div>`;
  }
  function refreshConnDom() {
    try {
      const p = UI.params || {};
      const uidp = p.userId || myId();
      const kind = p.kind === 'following' ? 'following' : 'followers';
      const q = UI.connQuery || '';
      if (kind === 'following') {
        const ppl = connPeople(uidp, 'following');
        const fq = trim(q).toLowerCase();
        const shown = fq ? ppl.filter((u) => ((u.name || '') + ' @' + (u.username || '')).toLowerCase().includes(fq)) : ppl;
        const ub = root && root.querySelector('#s2-conn-users');
        const ab = root && root.querySelector('#s2-conn-artists');
        if (ub) ub.innerHTML = shown.length ? connCardsHtml(ppl, false, q) : `<div class="s2-chat-empty">${fq ? 'No listeners match' : 'Not following any listener yet'}</div>`;
        const asrc = connArtistSource();
        if (ab) ab.innerHTML = connArtistListHtml(q, false, asrc);
        const uc = root && root.querySelector('#s2-conn-users-count');
        if (uc) uc.textContent = String(ppl.length);
        const ac = root && root.querySelector('#s2-conn-art-count');
        if (ac) ac.textContent = String(followedArtistCount(q, asrc));
        /* the country chip strip follows the followed list — repaint on change */
        const filters = root && root.querySelector('.s2-conn-filters');
        if (filters) {
          const countries = connCountryFilters(connArtistSource());
          const cur = UI.connCountry && countries.indexOf(UI.connCountry) >= 0 ? UI.connCountry : 'All';
          filters.innerHTML = `<button class="s2-conn-chip${cur === 'All' ? ' on' : ''}" type="button" data-sact="conn-country" data-country="All">All countries</button>` +
            countries.map((c) => `<button class="s2-conn-chip${cur === c ? ' on' : ''}" type="button" data-sact="conn-country" data-country="${esc(c)}">${esc(c)}</button>`).join('');
        }
      } else {
        const box = root && root.querySelector('#s2-conn-list');
        if (box) box.innerHTML = connCardsHtml(connPeople(uidp, kind), kind === 'followers' && String(uidp) === String(myId()), q);
      }
    } catch (e) {}
  }
  function connViewMode() { return (UI.connView || prefs.connView) === 'list' ? 'list' : 'grid'; }
  function connToggleHtml() {
    const grid = connViewMode() === 'grid';
    return `<span class="s2-sugg-tools s2-xview s2-conn-view">
      <button class="s2-sugg-vt${grid ? ' on' : ''}" type="button" data-sact="conn-view" data-v="grid" aria-label="Grid view" aria-pressed="${grid}" title="Grid view">${ic('grid', 15)}</button>
      <button class="s2-sugg-vt${!grid ? ' on' : ''}" type="button" data-sact="conn-view" data-v="list" aria-label="List view" aria-pressed="${!grid}" title="List view">${ic('list', 15)}</button>
    </span>`;
  }
  function connCardsHtml(people, mine, query) {
    const q = trim(query || '').toLowerCase();
    const list = q ? people.filter((u) => ((u.name || '') + ' @' + (u.username || '')).toLowerCase().includes(q)) : people;
    if (!list.length) return `<div class="s2-chat-empty">No one matches “${esc(trim(query || ''))}”</div>`;
    if (connViewMode() === 'list') {
      /* v3.1.4: list view — same people, one compact row each */
      const rows = list.map((u) => {
        const tr = listeningFor(u.id);
        const sub = tr ? `Listening to ${esc(tr.title)}` : (followsYou(u.id) ? 'Follows you back' : '@' + esc(u.username || 'listener'));
        const acts = mine
          ? `<button class="s2-fbtn sm" type="button" data-sact="remove-follower" data-id="${esc(u.id)}">Remove</button>${msgBtn(u.id)}`
          : `${followBtn(u.id, true)}${msgBtn(u.id)}`;
        return `<div class="s2-xrow s2-conn-row" data-uid="${esc(u.id)}">
          <button class="s2-xrow-tap" type="button" data-sact="open-profile" data-id="${esc(u.id)}">
            ${avLiveHtml(u, 'md')}
            <span class="s2-xrow-txt"><b>${esc(u.name || u.username || 'Listener')}${badgeSeal(u)}</b><em>${sub}</em></span>
          </button>
          <span class="s2-xrow-acts">${acts}</span>
        </div>`;
      }).join('');
      return `<div class="s2-xlist s2-conn-list">${rows}</div>`;
    }
    const cards = list.map((u) => {
      const tr = listeningFor(u.id);
      const now = tr
        ? `<button class="s2-fcard-now" type="button" data-sact="play-listen" data-uid="${esc(u.id)}" aria-label="Play what ${esc(u.name)} is listening to">${ic('play', 11)}<span>${esc(tr.title)}</span></button>`
        : `<span class="s2-fcard-now dim">${followsYou(u.id) ? 'Follows you back' : '@' + esc(u.username || 'listener')}</span>`;
      const acts = mine
        ? `<div class="s2-fcard-acts"><button class="s2-fbtn sm" type="button" data-sact="remove-follower" data-id="${esc(u.id)}">Remove</button>${msgBtn(u.id)}</div>`
        : `<div class="s2-fcard-acts">${followBtn(u.id, true)}${msgBtn(u.id)}</div>`;
      return `<div class="s2-fcard" data-uid="${esc(u.id)}">
        <button class="s2-fcard-tap" type="button" data-sact="open-profile" data-id="${esc(u.id)}">
          <span class="s2-fcard-ring">${avLiveHtml(u, 'lg')}</span>
          <b>${esc(u.name)}${badgeSeal(u)}</b>
          <span>@${esc(u.username || 'listener')}</span>
        </button>
        ${now}${acts}
      </div>`;
    }).join('');
    return `<div class="s2-pgrid s2-pgrid-conn">${cards}</div>`;
  }
  function bodyActivity() {
    const acts = activity();
    if (!acts.length) {
      return `<div class="s2-pad">${emptyBox('heartPulse', 'No activity yet', 'Likes and comments on your posts land here.', `<button class="s2-btn primary" type="button" data-sact="go" data-route="feed">Go to feed</button>`)}</div>`;
    }
    const rows = acts.map((a) => {
      const u = displayUser(a.userId);
      const isFollow = a.type === 'follow', isMsg = a.type === 'message';
      const txt = a.type === 'like' ? 'liked your post' : a.type === 'follow' ? 'started following you' : isMsg ? `messaged: “${esc(String(a.text || '').slice(0, 90))}”` : `commented: “${esc(String(a.text || '').slice(0, 90))}”`;
      const icn = a.type === 'like' ? 'heartFill' : a.type === 'follow' ? 'user' : isMsg ? 'chat' : 'chat';
      const cls = a.type === 'like' ? 'like' : a.type === 'follow' ? 'follow' : 'cmt';
      const actAttr = isFollow ? `data-sact="open-profile" data-id="${esc(a.userId)}"` : isMsg && a.threadId ? `data-sact="open-chat" data-id="${esc(a.threadId)}"` : a.postId ? `data-sact="open-post" data-id="${esc(a.postId)}"` : `data-sact="open-profile" data-id="${esc(a.userId)}"`;
      return `<button class="s2-actrow" type="button" ${actAttr}>
        <span class="s2-actrow-ic ${cls}">${ic(icn, 15)}</span>
        ${avHtml(u, 'md')}
        <span class="s2-actrow-txt"><b>${esc(u.name)}${badgeSeal(u)}</b><span>${txt}</span><em>${fmtAgo(a.at)}</em></span>
      </button>`;
    }).join('');
    return `<div class="s2-pad s2-acts-list">${rows}</div>`;
  }
  function bodyPlaylist() {
    const p = UI.params || {};
    if ((p.userId || p.uid) && privateByKey(p.userId || p.uid)) {
      return `<div class="s2-pad">${emptyBox('lock', 'This account is private', 'This playlist is not available.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    }
    const pl = playlistById(p.id, p.userId || p.uid);
    if (!pl) return `<div class="s2-pad">${emptyBox('playlist', 'Playlist not found', 'It may have been removed from the library.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    if ((pl.owner || p.uid) && privateByKey(pl.owner || p.uid)) {
      return `<div class="s2-pad">${emptyBox('lock', 'This account is private', 'This playlist is not available.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    }
    const owner = displayUser(pl.owner || p.uid || '');
    const tracks = pl.tracks || [];
    const first = tracks[0];
    const art = imageSrc(pl.cover || '') || (first ? imageSrc(first.artworkUrl || '') : '');
    const rows = tracks.map((t, i) => {
      const ta = imageSrc(t.artworkUrl || '');
      return `<button class="s2-ptrack" type="button" data-sact="play-pl-track" data-id="${esc(pl.id)}" data-uid="${esc(pl.owner || p.uid || '')}" data-i="${i}" aria-label="Play ${esc(t.title)}">
        <em>${i + 1}</em>
        <span class="s2-ptrack-art">${ta ? `<img src="${esc(srcFor(ta))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('music', 16)}</i></span>
        <span class="s2-ptrack-txt"><b>${esc(t.title)}</b><span>${esc(t.artist || '')}</span></span>
        <small>${t.duration ? fmtTime(t.duration) : ''}</small>
        <i class="s2-ptrack-play">${ic('play', 14)}</i>
      </button>`;
    }).join('');
    /* v2.8.3: per-playlist song search — filters the rows in place so each
       row keeps its original track index for playback. */
    const ps = UI.plSearch && UI.plSearch.id === String(pl.id) ? (UI.plSearch.q || '') : '';
    const searchBar = tracks.length > 1 ? `<div class="s2-plsearch" role="search">
        <span class="s2-plsearch-ic">${ic('search', 17)}</span>
        <input class="s2-plsearch-inp" data-s2inp="plsearch" type="search" maxlength="60" placeholder="Search songs in this playlist" aria-label="Search songs in this playlist" value="${esc(ps)}" autocomplete="off" spellcheck="false" enterkeyhint="search">
        <button class="s2-plsearch-x" type="button" data-sact="pl-search-clear" aria-label="Clear search" ${ps ? '' : 'hidden'}>${ic('x', 14)}</button>
        <span class="s2-plsearch-count" aria-live="polite"></span>
      </div>
      <div class="s2-plsearch-empty" hidden></div>` : '';
    return `<div class="s2-plpage">
      <div class="s2-plhero">
        <div class="s2-plhero-art">${art ? `<img src="${esc(srcFor(art))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('playlist', 30)}</i></div>
        <div class="s2-plhero-txt"><b>${esc(pl.name)}</b><span>by ${esc(owner.name)}${pl.desc ? ' · ' + esc(pl.desc) : ''}</span><em>${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}</em></div>
        <div class="s2-plhero-acts">
          ${tracks.length ? `<button class="s2-btn primary" type="button" data-sact="play-playlist" data-id="${esc(pl.id)}" data-uid="${esc(pl.owner || p.uid || '')}">${ic('play', 16)} Play all</button>` : ''}
          ${canSharePl(pl) ? `<button class="s2-btn ghost s2-pl-share" type="button" data-sact="share-playlist" data-id="${esc(pl.id)}" data-uid="${esc(pl.owner || p.uid || '')}" aria-label="Share playlist to chat">${ic('share', 15)} Share</button>` : ''}
          ${tracks.length && pl.visibility !== 'private' && !isMe(pl.owner || p.uid || '') ? `<button class="s2-btn ghost s2-pl-addbtn" type="button" data-sact="add-to-my-playlists" data-id="${esc(pl.id)}" data-uid="${esc(pl.owner || p.uid || '')}">${ic('plus', 16)} Add to your playlist</button>` : ''}
        </div>
      </div>
      ${searchBar}
      <div class="s2-pltracks">${rows || `<div class="s2-empty sm"><span class="s2-empty-ic">${ic('playlist', 24)}</span><b>Empty playlist</b><em>No tracks here yet.</em></div>`}</div>
    </div>`;
  }
  function filterSocialPlaylist() {
    const page = root && root.querySelector ? root.querySelector('.s2-plpage') : null;
    if (!page) return;
    const box = page.querySelector('.s2-plsearch');
    const inp = box && box.querySelector('.s2-plsearch-inp');
    if (!box || !inp) return;
    const raw = String(inp.value || '');
    const q = raw.trim().toLowerCase();
    const toks = q ? q.split(/\s+/) : [];
    const rows = page.querySelectorAll('.s2-pltracks .s2-ptrack');
    let shown = 0;
    rows.forEach((r) => {
      let ok = true;
      if (toks.length) {
        const txt = ((r.querySelector('.s2-ptrack-txt b') || {}).textContent || '') + ' ' + ((r.querySelector('.s2-ptrack-txt span') || {}).textContent || '');
        const low = txt.toLowerCase();
        for (const w of toks) { if (low.indexOf(w) < 0) { ok = false; break; } }
      }
      if (r.hidden === ok) r.hidden = !ok;
      if (ok) shown++;
    });
    const xb = box.querySelector('.s2-plsearch-x');
    if (xb) xb.hidden = !q;
    box.classList.toggle('has-q', !!q);
    const cnt = box.querySelector('.s2-plsearch-count');
    if (cnt) cnt.textContent = q ? (shown + ' of ' + rows.length) : '';
    const em = page.querySelector('.s2-plsearch-empty');
    if (em) {
      em.hidden = !(q && shown === 0);
      if (q && shown === 0) em.textContent = 'No songs in this playlist match "' + raw.trim() + '"';
    }
  }

/*__PART2C__*/

  /* ═══════════════════════ inbox / thread helpers ═══════════════════════ */
  function hm(ts) { try { return new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } }
  function dayLabel(ts) {
    try {
      const d = new Date(ts), n = new Date();
      const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
      if (same(d, n)) return 'Today';
      const y = new Date(n.getTime() - 86400000);
      if (same(d, y)) return 'Yesterday';
      return fmtDate(ts);
    } catch (e) { return ''; }
  }
  function findMsg(tid, mid) { const t = threadById(tid); if (!t) return null; return t.msgs.find((m) => m.id === mid) || null; }
  function msgStatus(m) { return m && m.seenAt ? 'seen' : 'sent'; }
  function ticksHtml(m) {
    const st = msgStatus(m);
    if (st === 'sent') {
      return `<svg class="s2-tick" width="15" height="11" viewBox="0 0 16 11" aria-label="Sent" role="img"><path d="M1.4 6.2l2.7 2.8 6-6.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
    /* two separate checks — the second sits lower-right with clear air between
       its down-stroke and the first check's rising arm, so the strokes never
       touch or cross (v2.5.2) */
    return `<svg class="s2-tick${st === 'seen' ? ' seen' : ''}" width="22" height="12" viewBox="0 0 22 12" aria-label="${st === 'seen' ? 'Seen' : 'Delivered'}" role="img"><path d="M1.2 6.2l2.8 2.8 6-6.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.6 8.4l2 1.8 9-7.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  function msgPreview(m) {
    if (!m) return '';
    if (m.media) {
      if (isLegacyLocalMedia(m.media.url)) return 'Older ' + (m.media.type === 'video' ? 'video' : 'photo');
      return m.media.type === 'video' ? 'Video' : 'Photo';
    }
    if (m.track) return 'Song · ' + m.track.title;
    return String(m.text || '').replace(/\s+/g, ' ').slice(0, 140);
  }
  function inboxPreview(t) {
    const last = t.msgs.length ? t.msgs[t.msgs.length - 1] : null;
    if (!last) return { text: 'Say hello', at: t.createdAt || 0, fromMe: false, has: false };
    const fromMe = last.from === myEmail();
    let text = msgPreview(last);
    if (!text) text = 'Message';
    if (last.media) text = last.media.type === 'video' ? 'Video' : 'Photo';
    return { text: (fromMe ? 'You: ' : '') + text, at: last.at || 0, fromMe, has: true, status: fromMe ? msgStatus(last) : '' };
  }
  /* ── 24h thoughts / notes (v3.0.1) ─────────────────────────────────── */
  function myNoteRec() {
    try { return (window.LiveCloud && LiveCloud.noteOf) ? LiveCloud.noteOf(myEmail()) : null; } catch (e) { return null; }
  }
  function noteOfUser(u) {
    if (!u) return null;
    try {
      const em = emailOfUser(u.id || u.email || '');
      if (!em || !window.LiveCloud || !LiveCloud.noteOf) return null;
      if (isBlocked(u.id || em) || !canSeePrivate(u)) return null;
      return LiveCloud.noteOf(em) || null;
    } catch (e) { return null; }
  }
  function noteAge(ts) {
    const d = Math.max(0, Date.now() - (Number(ts) || 0));
    const m = Math.floor(d / 60000);
    if (m < 1) return 'now';
    if (m < 60) return m + 'm';
    return Math.floor(m / 60) + 'h';
  }
  function noteLeft(rec) {
    const ms = Math.max(0, (Number(rec && rec.expireAt) || 0) - Date.now());
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h > 0 ? (h + 'h ' + m + 'm') : (m + 'm');
  }
  function lastSeenGap(id) {
    try {
      const u = userOf(id); if (!u) return 0;
      if (isBlocked(id) || !isLivePeer(id)) return 0;
      const em = emailOfUser(id); if (!em || !window.LiveCloud || !LiveCloud.lastSeenOf) return 0;
      if (presenceFor(id) !== 'offline') return 0;
      return Number(LiveCloud.lastSeenOf(em) || 0) || 0;
    } catch (e) { return 0; }
  }
  function presenceRank(id) {
    try {
      if (listeningFor(id)) return 0;
      const st = presenceFor(id);
      if (st === 'chat') return 1;
      if (st === 'active') return 1;
      return lastSeenGap(id) ? 2 : 3;
    } catch (e) { return 3; }
  }
  function noteFriendSort(a, b) {
    const na = noteOfUser(a) ? 0 : 1, nb = noteOfUser(b) ? 0 : 1;
    if (na !== nb) return na - nb;
    if (na === 0) return (noteOfUser(b).at || 0) - (noteOfUser(a).at || 0);
    const ra = presenceRank(a.id), rb = presenceRank(b.id);
    if (ra !== rb) return ra - rb;
    if (ra === 2) return lastSeenGap(b.id) - lastSeenGap(a.id);
    return String(a.name || '').localeCompare(String(b.name || ''));
  }
  function noteBubbleText(rec) {
    if (!rec) return '';
    if (rec.text) return rec.text;
    return rec.track ? '\u266a ' + rec.track.title : '';
  }
  function noteAvatarTile(u, rec, opt) {
    const o = opt || {};
    const uid = String(u.id || '');
    const playing = listeningFor(uid);
    /* v3.1.4: a note shared with a song gets the animated story ring + wave
       for every viewer, whether or not the author is still listening live. */
    const noteSong = !!(rec && rec.track);
    const live = !!(playing || noteSong);
    const gap = lastSeenGap(uid);
    const status = playing ? playing.title : (noteSong ? (rec.track.title || '') : (gap ? 'last seen ' + fmtAgo(gap) : ''));
    const bubble = rec ? noteBubbleText(rec) : (o.me ? 'Share a thought\u2026' : '');
    const sact = o.me ? 'note-open' : (rec ? 'note-open' : 'open-profile');
    return `<button class="s2-note${o.me ? ' s2-note-me' : ''}${rec ? ' has-note' : ''}${noteSong ? ' has-song' : ''}${live ? ' is-playing' : ''}" type="button" data-sact="${sact}" data-id="${esc(uid)}" aria-label="${esc(o.me ? (rec ? 'Your note' : 'Add a note') : shortName(u.name))}">
      ${bubble ? `<span class="s2-note-bub${o.me && !rec ? ' s2-note-bub-add' : ''}">${esc(bubble.slice(0, 60))}</span>` : ''}
      <span class="s2-note-ring${live ? ' live' : ''}${rec ? ' has-note' : ''}${o.me && !rec ? ' add' : ''}">${avLiveHtml(u, 'lg', '', live)}</span>
      <b>${esc(o.me ? 'Your note' : (threadNick('u_' + uid) || shortName(u.name)))}</b>${status ? `<em>${esc(String(status).slice(0, 18))}</em>` : ''}
    </button>`;
  }
  function refreshNotesStrip() {
    try {
      const strip = root && root.querySelector('#s2-notes-strip');
      if (!strip || UI.route !== 'inbox') return;
      const html = notesStripHtml(allPeople().filter((u) => isFollowing(u.id)));
      if (!html) { strip.remove(); return; }
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      if (tmp.firstElementChild) strip.replaceWith(tmp.firstElementChild);
    } catch (e) {}
  }
  function notesStripHtml(friends) {
    const meU = myUser() || displayUser(myId());
    const meNote = myNoteRec();
    const list = friends.slice().sort(noteFriendSort).slice(0, 24);
    const tiles = [];
    if (meU) tiles.push(noteAvatarTile(meU, meNote, { me: true }));
    for (const u of list) tiles.push(noteAvatarTile(u, noteOfUser(u), {}));
    if (!tiles.length) return '';
    return `<div class="s2-inbox-notes" id="s2-notes-strip">${tiles.join('')}</div>`;
  }
  function inboxRowsHtml() {
    const q = trim(UI.inboxQuery || '').toLowerCase();
    let list = inboxThreads();
    if (q) {
      list = list.filter((t) => {
        const peer = displayUser(peerOfThread(t));
        const pv = inboxPreview(t);
        const hay = [peer.name, peer.username, threadNick(t.id), pv.text, t.msgs.length ? msgPreview(t.msgs[t.msgs.length - 1]) : ''].join(' ').toLowerCase();
        return hay.indexOf(q) >= 0;
      });
    }
    if (!list.length) return `<div class="s2-chat-empty">${q ? 'No chats match “' + esc(trim(UI.inboxQuery)) + '”' : 'No chats yet'}</div>`;
    /* v2.8.2: pinned chats sit above everything, newest pin first */
    const pinnedKeys = Object.keys(prefs.pinned || {});
    if (pinnedKeys.length) {
      list = list.slice().sort((a, b) => {
        const pa = threadPinned(a.id) ? 1 : 0, pb = threadPinned(b.id) ? 1 : 0;
        if (pa !== pb) return pb - pa;
        if (pa && pb) return (Number(prefs.pinned[b.id]) || 0) - (Number(prefs.pinned[a.id]) || 0);
        return 0;
      });
    }
    return list.map((t) => {
      const peer = displayUser(peerOfThread(t));
      const un = unreadIn(t);
      const pv = inboxPreview(t);
      const tr = listeningFor(peer.id);
      const pNote = noteOfUser(peer);
      const noteSong = !!(pNote && pNote.track && !isMe(peer.id));
      const ringLive = !!(tr || noteSong);
      const nm = peerDisplayName(t, peer);
      const muted = threadMuted(t.id);
      const pinned = threadPinned(t.id);
      const livePeer = isLivePeer(peer.id);
      const tRec = (livePeer && emailOfUser(peer.id)) ? peerTypingRec(emailOfUser(peer.id)) : null;
      const typingNow = !!(tRec && !typingStale(t, emailOfUser(peer.id), tRec));
      return `<div class="s2-chatrow${un && !muted ? ' unread' : ''}${muted ? ' muted' : ''}${pinned ? ' pinned' : ''}${typingNow ? ' peer-typing' : ''}" data-tid="${esc(t.id)}" data-peer="${esc(peer.id)}" data-uid="${esc(peer.id)}" data-row-peer="${esc(peer.id)}" data-presence="${presenceFor(peer.id)}">
        <button class="s2-chatrow-tap" type="button" data-sact="open-chat" data-id="${esc(t.id)}" aria-label="Open chat with ${esc(nm)}">
          <span class="s2-chatrow-av${ringLive ? ' is-live' : ''}">${avLiveHtml(peer, 'lg', '', ringLive)}${livePeer ? `<i class="s2-adot st-${presenceFor(peer.id)}" data-adot="${esc(emailOfUser(peer.id))}" aria-label="${PRES_LABEL[presenceFor(peer.id)]}"></i>` : ''}</span>
          <span class="s2-chatrow-txt">
            <b>${esc(nm)}${badgeSeal(peer)}${pinned ? `<i class="s2-pin-ic" aria-label="Pinned">${ic('pin', 11)}</i>` : ''}${muted ? `<i class="s2-mute-ic" aria-label="Muted">${ic('bell', 11)}</i>` : ''}</b>
            <span class="s2-chatrow-prev">${pv.fromMe && pv.status ? ticksHtml({ deliveredAt: pv.status !== 'sent' ? 1 : 0, seenAt: pv.status === 'seen' ? 1 : 0 }) : ''}${esc(pv.text)}</span>
          </span>
          <span class="s2-chatrow-side"><time>${pv.at ? fmtAgo(pv.at) : ''}</time>${un && !muted ? `<i class="s2-unread-n">${un > 99 ? '99+' : un}</i>` : ''}</span>
        </button>
        <button class="s2-chatrow-more" type="button" data-sact="chat-opts" data-id="${esc(t.id)}" aria-label="Chat options">${ic('dots', 18)}</button>
      </div>`;
    }).join('');
  }
  function bodyInbox() {
    const list = inboxThreads();
    if (!list.length) {
      return `<div class="s2-pad">${emptyBox('chat', 'No chats yet', 'Find someone in Explore and tap the chat icon to start a conversation.', `<button class="s2-btn primary" type="button" data-sact="new-chat">Start a chat</button>`)}</div>`;
    }
    const q = UI.inboxQuery || '';
    /* v2.7: search bar slides open over the width of the screen with the keyboard */
    const search = `<div class="s2-csearch${trim(q) ? ' has-q' : ''}" id="s2-csearch">
      <span class="s2-csearch-ic">${ic('search', 17)}</span>
      <input class="s2-csearch-inp" id="s2-inbox-q" data-s2inp="inbox-q" type="search" maxlength="60" placeholder="Search chats" value="${esc(q)}" autocomplete="off" spellcheck="false" enterkeyhint="search">
      <button class="s2-csearch-x" type="button" data-sact="inbox-clear" aria-label="Clear search" ${trim(q) ? '' : 'hidden'}>${ic('x', 13)}</button>
    </div>`;
    const friends = allPeople().filter((u) => isFollowing(u.id));
    const strip = notesStripHtml(friends);
    return `<div class="s2-inbox">${search}${strip}<div class="s2-chatlist" id="s2-chatlist">${inboxRowsHtml()}</div></div>`;
  }
  function replyQuoteHtml(r) {
    if (!r) return '';
    const u = displayUser(r.from);
    const txt = r.kind === 'track' ? 'Song' : r.kind === 'image' ? 'Photo' : r.kind === 'video' ? 'Video' : (String(r.text || '').slice(0, 120) || 'Message');
    return `<div class="s2-quote"><b>${esc(shortName(u.name))}</b><span>${esc(txt)}</span></div>`;
  }
  function reactionsHtml(m, tid) {
    if (!m.react || typeof m.react !== 'object') return '';
    const keys = Object.keys(m.react).filter((g) => Array.isArray(m.react[g]) && m.react[g].length);
    if (!keys.length) return '';
    return `<div class="s2-reacts">${keys.map((g) => {
      const it = emojiItem(g);
      const glyph = it ? it.g : g;
      const src = emojiStill(glyph) || emojiAnimated(glyph);
      const mine = m.react[g].map(lowEmail).includes(myEmail());
      return `<button class="s2-react-chip${mine ? ' mine' : ''}" type="button" data-sact="react-pick" data-tid="${esc(tid)}" data-mid="${esc(m.id)}" data-g="${esc(glyph)}" aria-label="React ${esc(glyph)}">${src ? `<img src="${esc(src)}" alt="${esc(glyph)}" loading="lazy" decoding="async" onerror="this.style.display='none';this.nextElementSibling&&(this.nextElementSibling.style.display='inline')"><span class="s2-react-fb" style="display:none">${esc(glyph)}</span>` : `<span>${esc(glyph)}</span>`}<b>${m.react[g].length > 1 ? m.react[g].length : ''}</b></button>`;
    }).join('')}</div>`;
  }
  function mediaInMsg(m, tid) {
    if (!m.media || !m.media.url) return '';
    if (isLegacyLocalMedia(m.media.url)) {
      const vidL = m.media.type === 'video';
      return `<div class="s2-mmedlegacy" role="img" aria-label="Older ${vidL ? 'video' : 'photo'}">${ic(vidL ? 'video' : 'image', 18)}<span>Sent before 2.5.7 - only visible on the sender's device</span></div>`;
    }
    const vid = m.media.type === 'video';
    const url = socRes(m.media.url);
    if (!url) return '';
    return `<button class="s2-mmedia${vid ? ' vid' : ''}${m.media.sticker ? ' sticker' : ''}${m.media.gif ? ' gif' : ''}" type="button" data-sact="view-media" data-tid="${esc(tid)}" data-mid="${esc(m.id)}" aria-label="Open ${vid ? 'video' : (m.media.sticker ? 'sticker' : (m.media.gif ? 'GIF' : 'photo'))}">
      ${vid ? `<video src="${esc(url)}" muted playsinline preload="metadata"></video><span class="s2-mmedia-play">${ic('play', 22)}</span>` : `<img src="${esc(srcFor(url))}" alt="${m.media.sticker ? 'Sticker' : (m.media.gif ? 'GIF' : 'Photo')}" loading="lazy">`}
    </button>`;
  }
  function postShareHtml(s) {
    if (!s) return '';
    /* v3.2.0: a shared playlist card in chat - tap opens the playlist. */
    if (s.kind === 'playlist') {
      const cov = s.cover && !isLegacyLocalMedia(s.cover) ? imageSrc(s.cover) : '';
      const img = cov ? `<img src="${esc(srcFor(cov))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '';
      return `<button class="s2-pshare s2-pshare-pl" type="button" data-sact="open-shared-playlist" data-id="${esc(s.id || '')}" data-uid="${esc(s.uid || '')}">
        <span class="s2-pshare-av"><span class="s2-pshare-plart">${img}<i>${ic('playlist', 22)}</i></span></span>
        <span class="s2-pshare-bd">
          <span class="s2-pshare-top">${ic('playlist', 12)}<b>${esc(s.name || 'Playlist')}</b>${s.username ? `<em>@${esc(s.username)}</em>` : ''}</span>
          <span class="s2-pshare-txt">${esc(s.ownerName || 'Listener')} · ${Number(s.count) || 0} ${Number(s.count) === 1 ? 'track' : 'tracks'} · Tap to open</span>
        </span>
        <span class="s2-pshare-go">${ic('chev', 16)}</span>
      </button>`;
    }
    if (s.kind === 'profile') {
      /* v3.0.0: snapshot avatar first, then the live profile picture of that
         user (snapshots taken before an upload used to render the placeholder). */
      let avSrc = (s.avatar && !isLegacyLocalMedia(s.avatar)) ? imageSrc(s.avatar) : '';
      if (!avSrc) {
        try {
          const P = Social.people;
          const u = s.uid && P && P.userOf ? P.userOf(s.uid) : null;
          const live = u && P && P.avatarUrl ? P.avatarUrl(u) : (u && u.avatar) || '';
          if (live && !isLegacyLocalMedia(live)) avSrc = String(live);
        } catch (e) {}
      }
      if (avSrc && !/^(https?:|data:)/i.test(avSrc)) avSrc = '';
      const av = avSrc ? `<img src="${esc(srcFor(avSrc))}" alt="" onerror="this.style.display='none'">` : '';
      return `<button class="s2-pshare s2-pshare-prof" type="button" data-sact="open-shared-profile" data-uid="${esc(s.uid || s.id || '')}">
        <span class="s2-pshare-av">${av || ic('user', 22)}</span>
        <span class="s2-pshare-bd">
          <span class="s2-pshare-top">${ic('user', 12)}<b>${esc(shortName(s.name || 'MOETIFY user'))}</b>${s.username ? `<em>@${esc(s.username)}</em>` : ''}</span>
          <span class="s2-pshare-txt">Shared profile — tap to view</span>
        </span>
        <span class="s2-pshare-go">${ic('chev', 16)}</span>
      </button>`;
    }
    const pic = s.photo && !isLegacyLocalMedia(s.photo)
      ? `<div class="s2-pshare-img"><img src="${esc(srcFor(imageSrc(s.photo)))}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.remove()"></div>` : '';
    const txt = String(s.text || '').trim();
    const song = s.track && s.track.title ? `<div class="s2-pshare-song">${ic('music', 13)}<span><b>${esc(s.track.title)}</b>${s.track.artist ? `<em>${esc(s.track.artist)}</em>` : ''}</span></div>` : '';
    const hasBody = !!(txt || song);
    return `<button class="s2-pshare" type="button" data-sact="open-shared-post" data-pid="${esc(s.id)}">
      ${pic}
      <span class="s2-pshare-bd">
        <span class="s2-pshare-top">${ic('note', 12)}<b>${esc(shortName(s.name || 'MOETIFY user'))}</b>${s.username ? `<em>@${esc(s.username)}</em>` : ''}</span>
        ${txt ? `<span class="s2-pshare-txt">${esc(txt.slice(0, 220))}</span>` : ''}
        ${song}
        ${!hasBody && !pic ? '<span class="s2-pshare-txt">View post</span>' : ''}
      </span>
    </button>`;
  }
  /* v2.9.2: compact fingerprint of everything that can change a row's HTML.
     Same fingerprint = the DOM row is already right and is left untouched. */
  function rowHash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function rowSig(t, m, prev, freshRow) {
    const u = displayUser(m.from);
    const cont = !!(prev && prev.from === m.from && (m.at - prev.at) < 5 * 60000);
    /* v3.1.4: include the resolved byte length so a vaulted photo that finishes
       loading from IndexedDB forces the row to repaint (ref length never moves) */
    const medBytes = m.media ? String(socRes(m.media.url) || '').length : 0;
    const med = m.media ? [m.media.type || '', String(m.media.url || '').length, medBytes, m.media.sticker ? 1 : 0, m.media.gif ? 1 : 0].join('/') : '';
    let rx = '';
    if (m.react) { try { rx = JSON.stringify(m.react); } catch (e) { rx = ''; } }
    let tr = '';
    if (m.track) { try { tr = JSON.stringify(m.track); } catch (e) { tr = ''; } }
    let rp = '';
    if (m.replyTo) { try { rp = JSON.stringify(m.replyTo); } catch (e) { rp = ''; } }
    let ps = '';
    if (m.postShare) { try { ps = JSON.stringify(m.postShare); } catch (e) { ps = ''; } }
    const pop = (UI.pendingSendAnim === m.id || !!freshRow) ? 1 : 0;
    return rowHash([
      m.id, m.from, m.at, m.text || '', m.editedAt || 0, m.forwarded ? 1 : 0, cont ? 1 : 0, pop,
      m.seenAt || 0, med, rx, tr, rp, ps,
      u ? (u.id || '') + '~' + (u.name || '') + '~' + String(u.avatar || '').length : '',
      customEmojiList().length,
    ].join('\u0001'));
  }
  function msgHtml(t, m, prev, freshRow) {
    const me = myEmail();
    const mine = m.from === me;
    const u = displayUser(m.from);
    const cont = !!(prev && prev.from === m.from && (m.at - prev.at) < 5 * 60000);
    const enter = !!(UI.pendingSendAnim && m.id === UI.pendingSendAnim);
    const c = chatTextHtml(m.text || '', enter || !!freshRow);
    const onlyEmoji = c.onlyEmoji && !m.media && !m.track && !m.replyTo && !m.postShare;
    const textHtml = m.text ? `<div class="s2-mtxt${onlyEmoji ? ' big' : ''}">${c.html}</div>` : '';
    const tr = m.track ? msgTrackHtml(t, m) : '';
    const edited = m.editedAt ? `<span class="s2-medited">edited</span>` : '';
    const meta = `<span class="s2-mmeta">${edited}${hm(m.at)}${mine ? `<span class="s2-mticks">${ticksHtml(m)}</span>` : ''}</span>`;
    const tail = `<div class="s2-mtail">${m.text ? textHtml : ''}${meta}${mine && m.text ? '' : ''}</div>`;
    const body = `${m.forwarded ? `<div class="s2-fwd"><i>${ic('share', 12)}</i>Forwarded</div>` : ''}
      ${replyQuoteHtml(m.replyTo)}
      ${mediaInMsg(m, t.id)}
      ${m.postShare ? postShareHtml(m.postShare) : ''}
      ${tr}
      ${tail}
      ${reactionsHtml(m, t.id)}`;
    return `<div class="s2-mrow ${mine ? 'mine' : 'theirs'}${cont ? ' cont' : ''}${enter ? ' s2-enter' : ''}" data-msg="${esc(m.id)}" data-tid="${esc(t.id)}" data-sig="${rowSig(t, m, prev, freshRow)}">
      <span class="s2-swipe-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9.5 14.2L4.3 9l5.2-5.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.6 9h10.6a5.2 5.2 0 0 1 0 10.4H10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></span>
      ${mine ? '' : (cont ? '<span class="s2-mav sp"></span>' : `<button class="s2-mav" type="button" data-sact="open-profile" data-id="${esc(u.id || m.from)}" aria-label="${esc(u.name)}">${avHtml(u, 'xs')}</button>`)}
      <div class="s2-mcol">
        <div class="s2-bubble${onlyEmoji ? ' emoji-only' : ''}${(m.media && !m.text) ? (' bare' + ((m.media.sticker || m.media.gif) ? ' bare-st' : '')) : ''}" data-tid="${esc(t.id)}" data-mid="${esc(m.id)}">${body}</div>
      </div>
    </div>`;
  }
  function threadMessagesHtml(t, fromIndex, freshRows) {
    const rows = [];
    let prev = null;
    const msgs = t.msgs || [];
    const start = Math.max(0, Number(fromIndex) || 0);
    for (let mi = start; mi < msgs.length; mi++) {
      const m = msgs[mi];
      if (mi === start && start > 0) prev = msgs[mi - 1];
      if (!prev || dayLabel(m.at) !== dayLabel(prev.at)) {
        rows.push(`<div class="s2-daysep"><span>${esc(dayLabel(m.at))}</span></div>`);
      } else if ((m.at - prev.at) > 3600000) {
        rows.push('<div class="s2-daygap" aria-hidden="true"></div>');
      }
      rows.push(msgHtml(t, m, prev, freshRows));
      prev = m;
    }
    return rows.join('');
  }
  /* v3.1.4: emoji sticker playback = at least TWO loops, never more. Noto's
     animated webp cycle averages ~2.1s, so the swap back to the still PNG
     happens at ~4.4s (two full loops) and the node stops consuming CPU. */
  const EMOJI_LOOPS = 2;
  const EMOJI_LOOP_MS = 2200;
  const EMOJI_PLAY_MS = EMOJI_LOOPS * EMOJI_LOOP_MS;
  let emojiSettleT = 0;
  function settleEmojiAnims() {
    if (!root || UI.route !== 'thread') return;
    const nodes = root.querySelectorAll('img.s2-emoji-pop');
    if (!nodes.length) return;
    const t0 = Date.now();
    for (const img of nodes) {
      if (!img.getAttribute('data-pop-at')) img.setAttribute('data-pop-at', String(t0));
    }
    if (emojiSettleT) return;
    const tick = () => {
      emojiSettleT = 0;
      if (!root) return;
      let nextIn = 0;
      const t = Date.now();
      root.querySelectorAll('img.s2-emoji-pop').forEach((img) => {
        const at = Number(img.getAttribute('data-pop-at')) || t;
        if (t - at >= EMOJI_PLAY_MS) {
          const still = img.getAttribute('data-still');
          if (still) img.src = still;
          img.removeAttribute('data-pop-at');
          img.classList.remove('s2-emoji-pop');
        } else {
          nextIn = Math.max(nextIn, EMOJI_PLAY_MS - (t - at));
        }
      });
      if (nextIn > 0) emojiSettleT = setTimeout(tick, nextIn + 30);
    };
    emojiSettleT = setTimeout(tick, EMOJI_PLAY_MS + 40);
  }
  /* v2.5.8: long chats render the newest 60 messages first; "earlier" pages
     in 60 more. Keeps a 150+ message thread at ~1/3 the DOM and scroll cost. */
  const THREAD_PAGE = 60;
  function threadWin(t) {
    const msgs = (t && t.msgs) || [];
    const cid = String((t && t.id) || '');
    if (UI.msgWin.convId !== cid) UI.msgWin = { convId: cid, start: Math.max(0, msgs.length - THREAD_PAGE) };
    const cur = UI.msgWin.start;
    if (!(cur >= 0) || cur > msgs.length) UI.msgWin.start = Math.max(0, msgs.length - THREAD_PAGE);
    return Math.max(0, Math.min(UI.msgWin.start, msgs.length));
  }
  /* v2.8.12: patch only rows whose HTML changed (receipts, edits, reactions,
     deletes). Bubbles that are already right are never touched or re-decoded. */
  function patchThreadRows(holder, t) {
    if (!holder) return;
    try {
      const msgs = t.msgs || [];
      const win = threadWin(t);
      const curRows = Array.from(holder.querySelectorAll('.s2-mrow[data-msg]'));
      const curById = new Map();
      for (const r of curRows) curById.set(r.getAttribute('data-msg'), r);
      /* v2.9.2: fingerprint diff. Only the row(s) whose data actually changed
         are rebuilt; the other 30-60 bubbles (and their decoded images) stay
         in the DOM untouched. Reacting to one message used to re-run
         msgHtml() + outerHTML for every visible message. */
      let prev = win > 0 ? msgs[win - 1] : null;
      let anchor = null;
      for (let mi = win; mi < msgs.length; mi++) {
        const m = msgs[mi];
        const id = String(m.id);
        const sig = rowSig(t, m, prev, false);
        const old = curById.get(id);
        if (!old || old.getAttribute('data-sig') !== sig) {
          const tmp = document.createElement('div');
          tmp.innerHTML = msgHtml(t, m, prev, false);
          const nr = tmp.firstElementChild;
          if (nr) {
            if (old) { old.replaceWith(nr); curById.delete(id); }
            else if (anchor && anchor.parentNode === holder) anchor.after(nr);
            else holder.appendChild(nr);
          }
        }
        const rowNow = curById.get(id) || holder.querySelector('.s2-mrow[data-msg="' + id.replace(/["\\]/g, '\\$&') + '"]');
        if (rowNow) anchor = rowNow;
        prev = m;
      }
    } catch (e) {}
  }
  function bodyThread() {
    const t = threadById(UI.params.convId);
    /* v3.1.2: a private account's profile stays hidden from strangers, but a
       1:1 conversation you are already part of stays open — messages, typing
       ticks and live preview included. */
    if (!t || isBlocked(peerOfThread(t))) return `<div class="s2-pad">${emptyBox('chat', 'Chat not found', 'This conversation was removed.', `<button class="s2-btn ghost" type="button" data-sact="back">Go back</button>`)}</div>`;
    if (!t.msgs.length) {
      const peer = displayUser(peerOfThread(t));
      const tr = listeningFor(peer.id);
      return `<div class="s2-pad">${emptyBox('chat', 'Say hi to ' + shortName(peer.name || 'them'), 'Send a message, a photo, a video or a song you love.', `<button class="s2-btn primary" type="button" data-sact="send-now-playing">${ic('music', 15)} Share what you're playing</button>`)}${tr ? `<div class="s2-hint-now">${playMini(tr)}</div>` : ''}</div>`;
    }
    const peerT = displayUser(peerOfThread(t));
    const start = threadWin(t);
    const earlier = start > 0 ? `<button class="s2-earlier" type="button" data-sact="thread-earlier">Show ${start} earlier message${start === 1 ? '' : 's'}</button>` : '';
    return `<div class="s2-thread" id="s2-messages" data-uid="${esc(peerT.id)}">${earlier}${threadMessagesHtml(t, start)}</div>`;
  }

  /* ═══════════════════════ emoji picker ═══════════════════════ */
  const POPULAR_EMOJI = ['❤️', '😂', '😮', '😢', '😡', '👍', '🔥', '🎉', '🙏', '💯', '🥰', '😍', '😭', '🤯', '😎', '👀'];
  function customEmojiList() {
    try { return Array.isArray(window.MoetifyCustomEmoji) ? window.MoetifyCustomEmoji.filter((c) => c && c.tag && c.url) : []; } catch (e) { return []; }
  }
  function customEmojiHtml(html) {
    const list = customEmojiList();
    if (!list.length) return html;
    for (const c of list) {
      try {
        const rx = new RegExp(':' + String(c.tag).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':', 'g');
        html = html.replace(rx, `<img class="s2-emoji custom" src="${esc(c.url)}" alt=":${esc(c.tag)}:" loading="lazy">`);
      } catch (e) {}
    }
    return html;
  }
  function pickerData() {
    const p = UI.picker;
    const q = trim(p.q).toLowerCase();
    if (q) {
      const out = [];
      for (const it of EMO.items) {
        if (it.n.toLowerCase().includes(q) || (it.tag && it.tag.toLowerCase().includes(q)) || it.g === p.q) out.push(it);
        if (out.length >= 360) break;
      }
      return { items: out, total: out.length, more: 0, empty: out.length ? '' : 'No emoji match: ' + p.q };
    }
    if (p.cat === 'recent') {
      const seen = new Set(), arr = [];
      (prefs.recents || []).forEach((g) => { const it = emojiItem(g); if (it && !seen.has(it.norm)) { seen.add(it.norm); arr.push(it); } });
      return { items: arr, total: arr.length, more: 0, empty: arr.length ? '' : 'No recent emoji yet - pick one below.' };
    }
    if (p.cat === 'custom') {
      const arr = customEmojiList().map((c) => ({ custom: true, tag: c.tag, url: c.url, n: c.tag }));
      return { items: arr, total: arr.length, more: 0, empty: arr.length ? '' : 'No custom emoji yet - set window.MoetifyCustomEmoji = [{ tag, url }].' };
    }
    if (p.cat === 'animated') {
      const arr = EMO.items.filter((it) => it.code);
      const lim = Math.max(240, Number(p.limitAnimated) || 240);
      return { items: arr.slice(0, lim), total: arr.length, more: Math.max(0, arr.length - lim) };
    }
    const c = EMO.cats.find((x) => x.k === p.cat) || EMO.cats[0];
    if (!c) return { items: [], total: 0, more: 0 };
    const lim = Math.max(240, Math.min(c.to - c.from, Number(p.limit) || 240));
    return { items: EMO.items.slice(c.from, c.from + lim), total: c.to - c.from, more: Math.max(0, (c.to - c.from) - lim) };
  }
  function pickerGridHtml(data) {
    if (data.empty) return `<div class="s2-ep-empty">${esc(data.empty)}</div>`;
    return data.items.map((it) => {
      if (it.custom) {
        const tag = ':' + it.tag + ':';
        return `<button class="s2-eb custom lazy" type="button" data-sact="emoji" data-g="${esc(tag)}" data-src="${esc(it.url)}" title="${esc(tag)}" aria-label="${esc(tag)}"><span class="s2-eb-fb">${ic('heartFill', 15)}</span></button>`;
      }
      const code = it.code || EMO.animMap.get(it.norm);
      const glyph = it.g;
      if (!code) return `<button class="s2-eb" type="button" data-sact="emoji" data-g="${esc(glyph)}" title="${esc(it.n)}" aria-label="${esc(it.n)}"><span class="s2-eb-fb">${esc(glyph)}</span></button>`;
      return `<button class="s2-eb lazy" type="button" data-sact="emoji" data-g="${esc(glyph)}" data-src="${esc(NOTO_BASE + code + '/512.png')}" data-anim="${esc(NOTO_BASE + code + '/512.webp')}" title="${esc(it.n)}" aria-label="${esc(it.n)}"><span class="s2-eb-fb">${esc(glyph)}</span></button>`;
    }).join('');
  }
  function pickerMoreHtml(data) {
    return data.more > 0 ? `<button class="s2-ep-more" type="button" data-sact="ep-more">Show all ${data.total} emoji</button>` : '';
  }
  function pickerMetaText(data) {
    const p = UI.picker;
    return `${data.total} emoji${trim(p.q) ? ' · search' : p.cat === 'animated' ? ' · animated Noto set' : ''}`;
  }
  function refreshPickerGrid() {
    if (!root || !UI.picker.open) return;
    const data = pickerData();
    const grid = root.querySelector('.s2-ep-grid');
    if (grid) { grid.innerHTML = pickerGridHtml(data); grid.scrollTop = 0; }
    const meta = root.querySelector('.s2-ep-meta span');
    if (meta) meta.textContent = pickerMetaText(data);
    const more = root.querySelector('.s2-ep-more');
    if (more) more.outerHTML = pickerMoreHtml(data);
    const clr = root.querySelector('.s2-ep-clear');
    if (clr) clr.hidden = !trim(UI.picker.q);
    hydratePicker();
  }
  function emojiPickerHtml() {
    const p = UI.picker;
    if (!p.open) return '';
    const cats = EMO.cats || [];
    const custom = customEmojiList();
    const tabs = [
      `<button class="s2-ep-tab${p.cat === 'recent' ? ' on' : ''}" type="button" data-sact="ep-cat" data-cat="recent" aria-label="Recent">${ic('clock', 17)}</button>`,
      `<button class="s2-ep-tab${p.cat === 'animated' ? ' on' : ''}" type="button" data-sact="ep-cat" data-cat="animated" aria-label="Animated"><span class="s2-ep-spark">${ic('sparkle', 16)}</span></button>`,
      ...(custom.length ? [`<button class="s2-ep-tab${p.cat === 'custom' ? ' on' : ''}" type="button" data-sact="ep-cat" data-cat="custom" aria-label="Custom server emoji">${ic('heartFill', 15)}</button>`] : []),
      ...cats.map((c) => `<button class="s2-ep-tab${p.cat === c.k ? ' on' : ''}" type="button" data-sact="ep-cat" data-cat="${esc(c.k)}">${esc(c.n)}</button>`),
    ].join('');
    const data = pickerData();
    return `<div class="s2-picker" role="dialog" aria-label="Emoji picker">
      <div class="s2-ep-search"><span class="s2-ep-search-ic">${ic('search', 14)}</span><input class="s2-ep-inp" data-s2inp="ep-q" type="search" maxlength="40" placeholder="Search emoji" value="${esc(p.q || '')}" autocomplete="off" spellcheck="false"><button class="s2-ep-clear" type="button" data-sact="ep-clear" aria-label="Clear emoji search" ${p.q ? '' : 'hidden'}>${ic('x', 13)}</button></div>
      <div class="s2-ep-tabs" role="tablist">${tabs}</div>
      <div class="s2-ep-meta"><span>${pickerMetaText(data)}</span></div>
      <div class="s2-ep-grid" role="listbox" aria-label="Emoji">${pickerGridHtml(data)}</div>
      ${pickerMoreHtml(data)}
    </div>`;
  }

  /* visible-only hydration: 25 KB static PNG per tile, animated WebP on press/hover */
  let epIO = null;
  function stopPickerHydration() { if (epIO) { try { epIO.disconnect(); } catch (e) {} epIO = null; } }
  function hydratePicker() {
    stopPickerHydration();
    if (!UI.open || !UI.picker.open || !root) return;
    const grid = root.querySelector('.s2-ep-grid'); if (!grid) return;
    const tiles = Array.from(grid.querySelectorAll('.s2-eb.lazy')).filter((t) => t.dataset.loaded !== '1' && !t.classList.contains('no-img'));
    const reduce = (() => { try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } })();
    const load = (btn) => {
      if (!btn || btn.dataset.loaded === '1' || !btn.dataset.src) return;
      btn.dataset.loaded = '1';
      const img = new Image();
      img.alt = btn.getAttribute('aria-label') || '';
      img.decoding = 'async'; img.draggable = false; img.className = 's2-eb-img';
      img.onload = () => btn.classList.add('has-img');
      img.onerror = () => {
        if (btn.dataset.anim && img.src === btn.dataset.anim) {
          img.onerror = () => { img.remove(); btn.classList.remove('has-img'); btn.dataset.loaded = ''; btn.classList.add('no-img'); };
          btn.classList.remove('has-img'); img.src = btn.dataset.src;
          return;
        }
        img.remove(); btn.classList.remove('has-img'); btn.dataset.loaded = ''; btn.classList.add('no-img');
      };
      img.src = btn.dataset.src;
      btn.insertBefore(img, btn.firstChild);
    };
    if (!grid.__s2epBound) {
      grid.__s2epBound = true;
      const animate = (e) => {
        const b = e.target && e.target.closest ? e.target.closest('.s2-eb[data-anim]') : null; if (!b) return;
        load(b);
        const img = b.querySelector('img.s2-eb-img'); if (!img || reduce) return;
        const want = b.dataset.anim, cur = img.getAttribute('src') || '';
        if (!want || cur === want) return;
        /* one animated tile at a time: put the previous one back on its 25 KB still */
        const prev = grid.__s2anim;
        if (prev && prev !== b && prev.dataset && prev.dataset.loaded === '1') {
          const pi = prev.querySelector('img.s2-eb-img'); if (pi && prev.dataset.src) pi.src = prev.dataset.src;
        }
        grid.__s2anim = b;
        img.src = want;
      };
      const settle = () => {
        const b = grid.__s2anim; if (!b) return;
        const t = setTimeout(() => { try { const pi = b.querySelector('img.s2-eb-img'); if (pi && b.dataset.src) pi.src = b.dataset.src; if (grid.__s2anim === b) grid.__s2anim = null; } catch (er) {} }, 650);
        grid.__s2settle = t;
      };
      grid.addEventListener('pointerup', settle);
      grid.addEventListener('pointercancel', settle);
      grid.addEventListener('pointerleave', settle);
      grid.addEventListener('pointerover', animate);
      grid.addEventListener('pointerdown', animate);
    }
    if (!('IntersectionObserver' in window)) { tiles.slice(0, 64).forEach(load); return; }
    epIO = new IntersectionObserver((ents) => {
      for (const en of ents) { if (en.isIntersecting) { load(en.target); try { epIO.unobserve(en.target); } catch (e) {} } }
    }, { root: grid, rootMargin: '60px 0px' });
    tiles.forEach((t) => epIO.observe(t));
  }

  /* ═══════════════════════ sheets (bottom dialogs) ═══════════════════════ */
  let pendingAfterSheet = null;
  let trackSearchTimer = 0;
  function openSheet(kind, ctx) {
    /* v2.4: drop the keyboard before a sheet opens so chat options / reactions
       are never buried under it. */
    try {
      const a = document.activeElement;
      if (a && a.tagName && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.blur) a.blur();
    } catch (e) {}
    UI.sheet = kind; UI.sheetCtx = ctx || {};
    if (innerMap.sheet) { paintSheet(); return; }
    openInner('sheet', () => {
      UI.sheet = ''; UI.sheetCtx = null;
      paintSheet();
      const f = pendingAfterSheet; pendingAfterSheet = null;
      if (f) setTimeout(() => { try { f(); } catch (e) { console.error('[social] after sheet', e); } }, 16);
    });
    paintSheet();
  }
  function closeSheet() {
    if (innerMap.sheet) { closeInner('sheet'); return; }
    UI.sheet = ''; UI.sheetCtx = null; paintSheet();
    const f = pendingAfterSheet; pendingAfterSheet = null;
    if (f) setTimeout(() => { try { f(); } catch (e) { console.error('[social] after sheet', e); } }, 16);
  }
  function closeSheetThen(fn) { pendingAfterSheet = typeof fn === 'function' ? fn : null; closeSheet(); }
  function sheetCard(label, inner, cls) {
    return `<div class="s2-sheet-card${cls ? ' ' + cls : ''}" role="dialog" aria-modal="true" aria-label="${esc(label)}"><span class="s2-sheet-handle" aria-hidden="true"></span>${inner}</div>`;
  }
  function sheetHead(title) { return `<div class="s2-sheet-head"><b>${esc(title)}</b><button class="s2-ib sm" type="button" data-sact="sheet-close" aria-label="Close">${ic('x', 18)}</button></div>`; }
  function musicResultsHtml() {
    const ts = UI.trackSearch;
    if (ts.busy) return `<div class="s2-mus-state">Searching…</div>`;
    if (!trim(ts.q)) return `<div class="s2-mus-state">Search a song or artist to send a track card.</div>`;
    if (!ts.results.length) return `<div class="s2-mus-state">No songs found for “${esc(trim(ts.q))}”.</div>`;
    return ts.results.map((t, i) => `<button class="s2-musrow" type="button" data-sact="send-track" data-i="${i}">
      <span class="s2-musrow-art">${t.artworkUrl ? `<img src="${esc(imageSrc(t.artworkUrl))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('music', 17)}</i></span>
      <span class="s2-musrow-txt"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.duration ? ' · ' + fmtTime(t.duration) : ''}</span></span>
      <span class="s2-musrow-send">${ic('send', 15)}</span>
    </button>`).join('');
  }
  function refreshMusicResults() { if (!sheetEl) return; const box = sheetEl.querySelector('#s2-mus-res'); if (box) box.innerHTML = musicResultsHtml(); }
  function runTrackSearch() {
    const q = trim(UI.trackSearch.q); const seq = ++UI.trackSearch.seq;
    if (!q) { UI.trackSearch.results = []; UI.trackSearch.busy = false; refreshMusicResults(); return; }
    UI.trackSearch.busy = true; refreshMusicResults();
    const done = (list) => { if (seq !== UI.trackSearch.seq) return; UI.trackSearch.busy = false; UI.trackSearch.results = list; refreshMusicResults(); };
    try {
      if (!window.API || typeof API.get !== 'function') { done([]); return; }
      API.get('/api/search', { q: q, scope: 'songs', limit: 14 }, { timeout: 30000 }).then((d) => {
        const tracks = (d && (d.tracks || d.results || d.items)) || [];
        done(tracks.map((t) => sanitizeTrack({ videoId: t.video_id || t.videoId || t.id, title: t.title, artist: t.artist || t.channel || t.uploader, thumbnail: t.thumbnail || t.artworkUrl || '', duration_sec: t.duration_sec || t.duration })).filter(Boolean));
      }).catch(() => done([]));
    } catch (e) { done([]); }
  }
  function sheetHtml() {
    const k = UI.sheet, ctx = UI.sheetCtx || {};
    if (k === 'msg') {
      const m = findMsg(ctx.tid, ctx.mid);
      if (!m) return '';
      const mine = lowEmail(m.from) === myEmail();
      const canEdit = mine && !!m.text;
      const hasImg = !!(m.media && m.media.type === 'image' && m.media.url);
      const reacts = POPULAR_EMOJI.slice(0, 8).map((g) => {
        const it = emojiItem(g); const glyph = it ? it.g : g;
        return `<button class="s2-reactpick" type="button" data-sact="react-pick" data-tid="${esc(ctx.tid)}" data-mid="${esc(ctx.mid)}" data-g="${esc(glyph)}" aria-label="React ${esc(glyph)}">${esc(glyph)}</button>`;
      }).join('');
      /* v2.8.13: icon-only actions - no words on the sheet, every label lives
         in aria-label for screen readers */
      const svgIc = (d) => `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
      const ICO_REPLY = svgIc('<path d="M9.5 14.2L4.3 9l5.2-5.2"/><path d="M4.6 9h10.6a5.2 5.2 0 0 1 0 10.4H10"/>');
      const ICO_FWD = svgIc('<path d="M14.5 14.2L19.7 9l-5.2-5.2"/><path d="M19.4 9H8.8a5.2 5.2 0 0 0 0 10.4H14"/>');
      const ICO_COPY = svgIc('<rect x="8.5" y="8.5" width="11" height="11" rx="2.2"/><path d="M15.5 8.5V6.2A1.7 1.7 0 0 0 13.8 4.5H6.2A1.7 1.7 0 0 0 4.5 6.2v7.6a1.7 1.7 0 0 0 1.7 1.7h2.3"/>');
      const actBtn = (sact, glyph, label, extraCls) => `<button class="s2-msgact${extraCls ? ' ' + extraCls : ''}" type="button" data-sact="${sact}" data-tid="${esc(ctx.tid)}" data-mid="${esc(ctx.mid)}" aria-label="${label}" title="${label}">${glyph}</button>`;
      return sheetCard('Message actions', `
        <div class="s2-msgreacts">${reacts}</div>
        <div class="s2-msgacts">
          ${actBtn('msg-reply', ICO_REPLY, 'Reply')}
          ${actBtn('msg-forward', ICO_FWD, 'Forward')}
          ${(m.text || m.postShare) ? actBtn('msg-copy', ICO_COPY, 'Copy text') : ''}
          ${canEdit ? actBtn('msg-edit', ic('edit', 21), 'Edit') : ''}
          ${hasImg ? actBtn('msg-save-image', ic('download', 21), 'Save image') : ''}
          ${mine ? actBtn('msg-delete', ic('trash', 21), 'Delete', 'danger') : ''}
        </div>`);
    }
    if (k === 'shareprofile' && ctx && ctx.html) return ctx.html;
    if (k === 'sharepl') {
      const pl = playlistById(ctx.pid, ctx.uid);
      if (!pl) return '';
      const list = threads().slice().sort((a, b) => {
        const la = a.msgs && a.msgs.length ? a.msgs[a.msgs.length - 1].at : (a.createdAt || 0);
        const lb = b.msgs && b.msgs.length ? b.msgs[b.msgs.length - 1].at : (b.createdAt || 0);
        return lb - la;
      });
      const rows = list.map((t) => { const peer = displayUser(peerOfThread(t)); return `<button class="s2-fwrow" type="button" data-sact="sharepl-to" data-tid="${esc(t.id)}" data-pid="${esc(pl.id)}" data-uid="${esc(pl.owner || '')}">${avLiveHtml(peer, 'md')}<span><b>${esc(peer.name)}</b><em>@${esc(peer.username || 'listener')}</em></span>${ic('send', 16)}</button>`; }).join('');
      const haveChat = new Set(list.map((t) => String(peerOfThread(t) || '').toLowerCase()));
      const extra = allPeople().filter((u) => u && !isMe(u.id) && !isBlocked(u.id) && !isBlocked(u.email || '') && !privateHidden(u) && !haveChat.has(String(u.id || '').toLowerCase()))
        .map((u) => `<button class="s2-fwrow" type="button" data-sact="sharepl-user" data-uid="${esc(u.id)}" data-pid="${esc(pl.id)}" data-ouid="${esc(pl.owner || '')}">${avLiveHtml(u, 'md')}<span><b>${esc(u.name)}</b><em>@${esc(u.username || 'listener')}</em></span>${ic('send', 16)}</button>`).join('');
      const allRows = rows + extra;
      return sheetCard('Share playlist', `${sheetHead('Share to chat')}
        <div class="s2-sharepl-hd"><span class="s2-sharepl-ic">${ic('playlist', 18)}</span><span><b>${esc(pl.name || 'Playlist')}</b><em>${(pl.tracks || []).length} ${(pl.tracks || []).length === 1 ? 'track' : 'tracks'}</em></span></div>
        <div class="s2-sheet-list">${allRows || `<div class="s2-mus-state">No listeners to message yet.</div>`}</div>
        <button class="s2-sl" type="button" data-sact="sharepl-copy" data-pid="${esc(pl.id)}" data-uid="${esc(pl.owner || '')}"><i class="s2-sl-ic">${ic('link', 19)}</i><span>Copy playlist name</span></button>`);
    }
    if (k === 'sharepost') {
      const p = postById(ctx.postId);
      if (!p) return '';
      const list = threads().slice().sort((a, b) => {
        const la = a.msgs && a.msgs.length ? a.msgs[a.msgs.length - 1].at : (a.createdAt || 0);
        const lb = b.msgs && b.msgs.length ? b.msgs[b.msgs.length - 1].at : (b.createdAt || 0);
        return lb - la;
      });
      /* v3.1.3: anyone can receive a post — existing chats first, then every
         other listener (tapping starts a fresh chat and sends the post). */
      const rows = list.map((t) => { const peer = displayUser(peerOfThread(t)); return `<button class="s2-fwrow" type="button" data-sact="sharepost-to" data-id="${esc(t.id)}" data-pid="${esc(p.id)}">${avLiveHtml(peer, 'md')}<span><b>${esc(peer.name)}</b><em>@${esc(peer.username || 'listener')}</em></span>${ic('send', 15)}</button>`; }).join('');
      const haveChat = new Set(list.map((t) => String(peerOfThread(t) || '').toLowerCase()));
      const extra = allPeople().filter((u) => u && !isMe(u.id) && !isBlocked(u.id) && !isBlocked(u.email || '') && !privateHidden(u) && !haveChat.has(String(u.id || '').toLowerCase()))
        .map((u) => `<button class="s2-fwrow" type="button" data-sact="sharepost-user" data-uid="${esc(u.id)}" data-pid="${esc(p.id)}">${avLiveHtml(u, 'md')}<span><b>${esc(u.name)}</b><em>@${esc(u.username || 'listener')}</em></span>${ic('send', 15)}</button>`).join('');
      const allRows = rows + extra;
      return sheetCard('Share post', `${sheetHead('Share to chat')}
        <div class="s2-sheet-list">${allRows || `<div class="s2-mus-state">No listeners to message yet.</div>`}</div>
        <button class="s2-sl" type="button" data-sact="sharepost-copy" data-pid="${esc(p.id)}"><i class="s2-sl-ic">${ic('link', 19)}</i><span>Copy post text</span></button>`);
    }
    if (k === 'forward') {
      const list = threads().filter((t) => !(t.id === ctx.tid));
      const rows = list.map((t) => { const peer = displayUser(peerOfThread(t)); return `<button class="s2-fwrow" type="button" data-sact="fwd-to" data-id="${esc(t.id)}">${avLiveHtml(peer, 'md')}<span><b>${esc(peer.name)}</b><em>@${esc(peer.username || 'listener')}</em></span>${ic('send', 15)}</button>`; }).join('');
      const haveChat = new Set(list.map((t) => String(peerOfThread(t) || '').toLowerCase()));
      const extra = allPeople().filter((u) => u && !isMe(u.id) && !isBlocked(u.id) && !isBlocked(u.email || '') && !privateHidden(u) && !haveChat.has(String(u.id || '').toLowerCase()))
        .map((u) => `<button class="s2-fwrow" type="button" data-sact="fwd-user" data-uid="${esc(u.id)}" data-tid="${esc(ctx.tid || '')}">${avLiveHtml(u, 'md')}<span><b>${esc(u.name)}</b><em>@${esc(u.username || 'listener')}</em></span>${ic('send', 15)}</button>`).join('');
      return sheetCard('Forward to', `${sheetHead('Forward to…')}
        <div class="s2-sheet-list">${rows + extra || `<div class="s2-mus-state">Nobody else to forward to yet.</div>`}</div>`);
    }
    if (k === 'chat') {
      const t = threadById(ctx.tid);
      if (!t) return '';
      const peer = displayUser(peerOfThread(t));
      const muted = threadMuted(t.id), nick = threadNick(t.id), pinned = threadPinned(t.id);
      /* v2.8.2: Pin / Unpin this user at the top of Chats */
      return sheetCard('Chat options', `${sheetHead('Chat options')}
        <div class="s2-sheet-who">${avLiveHtml(peer, 'lg')}<div><b>${esc(nick || peer.name)}</b><span>@${esc(peer.username || 'listener')}</span></div></div>
        <button class="s2-chat-msgbtn" type="button" data-sact="chat-focus" data-id="${esc(t.id)}">${ic('chat', 18)}<span>Message</span></button>
        <div class="s2-sheet-list s2-chat-menu">
          <button class="s2-sl${pinned ? ' is-on' : ''}" type="button" data-sact="chat-pin" data-id="${esc(t.id)}" aria-pressed="${pinned}"><i class="s2-sl-ic">${ic('pin', 19)}</i><span>${pinned ? 'Unpin from top' : 'Pin to top'}</span><em class="s2-sl-state">${pinned ? 'Pinned' : ''}</em></button>
          <button class="s2-sl${muted ? ' is-on' : ''}" type="button" data-sact="chat-mute" data-id="${esc(t.id)}" aria-pressed="${muted}"><i class="s2-sl-ic">${ic('bell', 19)}</i><span>${muted ? 'Unmute notifications' : 'Mute notifications'}</span><em class="s2-sl-state">${muted ? 'Muted' : 'On'}</em></button>
          <button class="s2-sl" type="button" data-sact="chat-rename" data-id="${esc(t.id)}"><i class="s2-sl-ic">${ic('edit', 19)}</i><span>Edit name</span><em class="s2-sl-state">${nick ? esc(nick) : 'Set a nickname'}</em></button>
          <button class="s2-sl${draftOn() ? ' is-on' : ''}" type="button" data-sact="toggle-draft" aria-pressed="${draftOn()}"><i class="s2-sl-ic">${ic('eye', 19)}</i><span>Live typing preview</span><em class="s2-sl-state">${draftOn() ? 'On' : 'Off'}</em></button>
          <button class="s2-sl" type="button" data-sact="chat-clear" data-id="${esc(t.id)}"><i class="s2-sl-ic">${ic('refresh', 19)}</i><span>Clear chat</span><em class="s2-sl-state">Keep contacts</em></button>
          <button class="s2-sl danger" type="button" data-sact="chat-block" data-id="${esc(t.id)}"><i class="s2-sl-ic">${ic('ban', 19)}</i><span>Block user</span></button>
          <button class="s2-sl danger" type="button" data-sact="chat-delete" data-id="${esc(t.id)}"><i class="s2-sl-ic">${ic('trash', 19)}</i><span>Delete chat</span></button>
        </div>`);
    }
    if (k === 'note') {
      const uid = String(ctx.uid || myId());
      const mine = isMe(uid) || lowEmail(emailOfUser(uid) || uid) === myEmail();
      const u = mine ? (myUser() || displayUser(myId())) : displayUser(uid);
      if (!u) return sheetCard('Note', `${sheetHead('Note')}<div class="s2-mus-state">This listener is no longer available.</div>`);
      if (mine) {
        const rec = myNoteRec();
        const textNow = UI.noteText != null ? UI.noteText : (rec ? rec.text : '');
        const playing = (function () { try { return listeningFor(myId()); } catch (e) { return null; } })();
        const attach = UI.noteTrack !== false && !!playing;
        return sheetCard('Your note', `${sheetHead(rec ? 'Your note' : 'New note')}
          <div class="s2-note-edit">
            <div class="s2-sheet-who">${avLiveHtml(u, 'lg')}<div><b>${esc(u.name || 'Listener')}${badgeSeal(u)}</b><span>Visible to friends \u00b7 disappears in 24 hours</span></div></div>
            <textarea class="s2-note-inp" id="s2-note-inp" data-s2inp="note-text" rows="3" maxlength="100" placeholder="Share a thought\u2026">${esc(textNow)}</textarea>
            ${playing ? `<button class="s2-note-track${attach ? ' on' : ''}" type="button" data-sact="note-track-toggle" aria-pressed="${attach ? 'true' : 'false'}">
              <span class="s2-note-track-art">${playing.artworkUrl || playing.thumbnail ? `<img src="${esc(imageSrc(playing.artworkUrl || playing.thumbnail))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('music', 15)}</i></span>
              <span class="s2-note-track-tx"><em>Attach what you are playing</em><b>${esc(playing.title)}</b></span>
              <span class="s2-note-switch" aria-hidden="true"><i></i></span>
            </button>` : `<div class="s2-note-hint">${ic('music', 14)} Play a song to attach it to your note.</div>`}
            ${rec ? `<div class="s2-note-meta">Expires in ${esc(noteLeft(rec))}</div>` : ''}
            <div class="s2-note-acts">
              <button class="s2-btn primary" type="button" data-sact="note-save">${rec ? 'Update note' : 'Share note'}</button>
              ${rec ? `<button class="s2-btn s2-note-del" type="button" data-sact="note-remove">Delete note</button>` : ''}
            </div>
          </div>`);
      }
      const rec = noteOfUser(u);
      if (!rec) {
        return sheetCard('Note', `${sheetHead(shortName(u.name))}
          <div class="s2-sheet-who s2-note-who">${avLiveHtml(u, 'lg')}<div><b>${esc(u.name)}${badgeSeal(u)}</b><span>@${esc(u.username || 'listener')}</span></div></div>
          <div class="s2-mus-state">No active thought right now.</div>
          <button class="s2-btn primary" type="button" data-sact="note-chat" data-id="${esc(u.id)}">${ic('chat', 16)} Send a message</button>`);
      }
      const tr = rec.track;
      const noteAvCls = tr ? 's2-note-view-av has-song' : 's2-note-who';
      return sheetCard('Note', `${sheetHead(shortName(u.name) + '\u2019s note')}
        <div class="s2-note-view">
          <div class="s2-sheet-who ${noteAvCls}">${avLiveHtml(u, 'lg', '', !!tr)}<div><b>${esc(u.name)}${badgeSeal(u)}</b><span>${esc(noteAge(rec.at))} \u00b7 expires in ${esc(noteLeft(rec))}</span></div></div>
          ${rec.text ? `<div class="s2-note-thought">${esc(rec.text)}</div>` : ''}
          ${tr ? `<button class="s2-note-track on s2-st-track" type="button" data-sact="note-play" data-uid="${esc(u.id)}" aria-label="Play ${esc(tr.title)}">
            <span class="s2-note-track-art">${tr.thumbnail || tr.artworkUrl ? `<img src="${esc(imageSrc(tr.artworkUrl || tr.thumbnail))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('music', 15)}</i></span>
            <span class="s2-note-track-tx"><em>Shared song</em><b>${esc(tr.title)}</b></span>
            <span class="s2-note-playic">${ic('play', 16)}</span>
          </button>` : ''}
          <div class="s2-note-acts">
            <button class="s2-btn primary" type="button" data-sact="note-chat" data-id="${esc(u.id)}">${ic('chat', 16)} Reply to note</button>
            <button class="s2-btn" type="button" data-sact="sheet-close">Close</button>
          </div>
        </div>`);
    }
    if (k === 'now') {
      /* v2.7.1: own-profile listening slide-up */
      const meU = myUser() || displayUser(myId());
      const live = statusOn();
      const trNow = live ? listeningFor(myId()) : null;
      const trLast = (!trNow && live) ? lastPlayedFor(myId()) : null;
      const trShow = trNow || trLast;
      const artShow = trShow ? imageSrc(trShow.artworkUrl) : '';
      return sheetCard('Listening now', `${sheetHead('Listening now')}
        <div class="s2-sheet-who">${avLiveHtml(meU, 'lg')}<div><b>${esc(meU.name || 'Listener')}${badgeSeal(meU)}</b><span>@${esc(meU.username || 'listener')}</span></div></div>
        ${trShow ? `<div class="s2-mus-now s2-st-track s2-nowsheet-track">
          <span class="s2-musrow-art">${artShow ? `<img src="${esc(artShow)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('music', 18)}</i></span>
          <span class="s2-musrow-txt"><em>${trNow ? 'Playing now' : 'Last played'}</em><b>${esc(trShow.title)}</b><span>${esc(trShow.artist || '')}</span></span>
        </div>` : `<div class="s2-sheet-note">${live ? 'Play something and it shows up here — and on your profile for everyone.' : 'Listening activity is off. Turn it on below so friends can see what you are playing.'}</div>`}
        <div class="s2-sheet-list">
          <button class="s2-sl s2-set-row" type="button" data-sact="sheet-pref" data-k="hideStatus" aria-pressed="${live}"><i class="s2-sl-ic">${ic('wave', 19)}</i><span><b>Show what I'm listening to</b><em>${live ? 'On — visible to others on your profile and cards' : 'Off — hidden from others'}</em></span><i class="s2-switch${live ? ' on' : ''}"></i></button>
          <button class="s2-sl s2-nowrow" type="button" data-sact="now-open"><i class="s2-sl-ic">${ic('play', 19)}</i><span><b>Open player</b><em>Jump into Now Playing</em></span></button>
          <button class="s2-sl s2-nowrow" type="button" data-sact="edit-profile"><i class="s2-sl-ic">${ic('edit', 19)}</i><span><b>Edit profile</b><em>Name, photo and account</em></span></button>
        </div>
        <button class="s2-sheet-cancel" type="button" data-sact="sheet-close">Close</button>`);
    }
    if (k === 'addtomine') {
      const ap = UI.addPl || { name: 'Playlist', tracks: [] };
      const mine = (window.L && L.playlistsAll) ? L.playlistsAll() : [];
      const rows = mine.map((p) => `<button class="s2-sl" type="button" data-sact="add-pl-pick" data-pid="${esc(p.id)}"><i class="s2-sl-ic">${ic('playlist', 19)}</i><span>${esc(p.name || 'Playlist')}</span><em class="s2-sl-state">${(p.tracks || []).length} tracks</em></button>`).join('');
      return sheetCard('Add to your playlist', `${sheetHead('Add to your playlist')}
        <div class="s2-sheet-note s2-addpl-note">${ap.tracks.length} ${ap.tracks.length === 1 ? 'track' : 'tracks'} from “${esc(ap.name || 'Playlist')}”</div>
        <div class="s2-addpl-new">
          <input class="s2-input" data-s2inp="add-pl-name" type="text" maxlength="60" placeholder="New playlist name" value="${esc(ap.name || 'Playlist')} (copy)" autocomplete="off">
          <button class="s2-btn primary" type="button" data-sact="add-pl-new">${ic('plus', 15)} Create</button>
        </div>
        <div class="s2-sheet-list s2-chat-menu">${rows || ''}</div>
        <button class="s2-sheet-cancel" type="button" data-sact="add-pl-cancel">Cancel</button>`);
    }

    if (k === 'sharetrack') {
      const tr = ctx.track || {};
      const art = imageSrc(tr.artworkUrl || '');
      const link = tr.videoId ? 'https://www.youtube.com/watch?v=' + tr.videoId : '';
      const myKey = myId();
      const people = followingIds(myKey).map((id) => userOf(id)).filter(Boolean);
      const rows = people.map((u) => `<button class="s2-fwrow" type="button" data-sact="st-to" data-uid="${esc(u.id)}">${avLiveHtml(u, 'md')}<span><b>${esc(u.name)}</b><em>@${esc(u.username || 'listener')}</em></span>${ic('send', 15)}</button>`).join('');
      return sheetCard('Share song', `${sheetHead('Share song')}
        <div class="s2-mus-now s2-st-track">
          <span class="s2-musrow-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('music', 18)}</i></span>
          <span class="s2-musrow-txt"><em>Song</em><b>${esc(tr.title || 'Track')}</b><span>${esc(tr.artist || '')}</span></span>
        </div>
        <div class="s2-sheet-list">
          <button class="s2-sl" type="button" data-sact="st-copy" data-link="${esc(link)}"><i class="s2-sl-ic">${ic('link', 19)}</i><span>Copy link</span></button>
        </div>
        <div class="s2-sheet-sub">People I follow</div>
        <div class="s2-sheet-list s2-st-people">${rows || `<div class="s2-mus-state">Follow people in Explore and they show up here.</div>`}</div>`);
    }
    if (k === 'plus') {
      return sheetCard('Create', `${sheetHead('Create')}
        <div class="s2-sheet-list">
          <button class="s2-sl s2-plus-row" type="button" data-sact="plus-post"><i class="s2-sl-ic">${ic('edit', 19)}</i><span><b>New post</b><em>Text, photo or video on your feed</em></span></button>
          <button class="s2-sl s2-plus-row" type="button" data-sact="plus-song"><i class="s2-sl-ic">${ic('music', 19)}</i><span><b>Share a song</b><em>Post what is playing or pick a track</em></span></button>
          <button class="s2-sl s2-plus-row" type="button" data-sact="plus-thought"><i class="s2-sl-ic">${ic('sparkle', 19)}</i><span><b>Thoughts</b><em>Just say something</em></span></button>
        </div>
        <button class="s2-sheet-cancel" type="button" data-sact="sheet-close">Cancel</button>`);
    }
    if (k === 'newchat') {
      const ppl = allPeople();
      const rows = ppl.map((u) => `<button class="s2-fwrow" type="button" data-sact="chat-with" data-uid="${esc(u.id)}">${avHtml(u, 'md')}<span><b>${esc(u.name)}</b><em>@${esc(u.username || 'listener')}${listeningFor(u.id) ? ' · ' + esc(listeningFor(u.id).title) : ''}</em></span>${ic('chat', 15)}</button>`).join('');
      return sheetCard('New message', `${sheetHead('New message')}<div class="s2-sheet-list">${rows || `<div class="s2-mus-state">No one else is on this device yet.</div>`}</div>`);
    }
    if (k === 'settings') {
      const u = myUser() || {};
      let pp = {};
      try { pp = AUTH().profilePrefs() || {}; } catch (e) {}
      const showPl = pp.showPlaylists !== false;
      const liveOn = pp.hideStatus !== true;
      return sheetCard('Profile options', `
        <div class="s2-sheet-who">${avHtml(u, 'lg')}<div><b>${esc(u.name || 'Listener')}${badgeSeal(u)}</b><span>@${esc(u.username || 'listener')}</span></div></div>
        <div class="s2-sheet-list">
          <button class="s2-sl" type="button" data-sact="edit-profile"><i class="s2-sl-ic">${ic('edit', 19)}</i><span>Edit profile</span></button>
          <button class="s2-sl" type="button" data-sact="go-activity"><i class="s2-sl-ic">${ic('heartPulse', 19)}</i><span>Activity</span></button>
          <button class="s2-sl" type="button" data-sact="go-saved"><i class="s2-sl-ic">${ic('bookmark', 19)}</i><span>Saved posts</span></button>
          <button class="s2-sl" type="button" data-sact="sheet-share-profile"><i class="s2-sl-ic">${ic('share', 19)}</i><span>Share profile</span></button>
        </div>
        <div class="s2-sheet-sub">Privacy</div>
        <div class="s2-sheet-list">
          <button class="s2-sl s2-set-row" type="button" data-sact="toggle-draft" aria-pressed="${draftOn()}"><i class="s2-sl-ic">${ic('eye', 19)}</i><span><b>Live typing preview</b><em>${draftOn() ? 'On - both people in a chat see typing live' : 'Off - typing is only shown as dots'}</em></span><i class="s2-switch${draftOn() ? ' on' : ''}"></i></button>
          <button class="s2-sl s2-set-row" type="button" data-sact="sheet-pref" data-k="privateAccount" aria-pressed="${!!u.privateAccount}"><i class="s2-sl-ic">${ic('lock', 19)}</i><span><b>Private account</b><em>${u.privateAccount ? 'On — hidden from Explore, search, feeds and everyone else' : 'Off — anyone can find and see your profile'}</em></span><i class="s2-switch${u.privateAccount ? ' on' : ''}"></i></button>
          <button class="s2-sl s2-set-row" type="button" data-sact="sheet-pref" data-k="showPlaylists" aria-pressed="${showPl}"><i class="s2-sl-ic">${ic('playlist', 19)}</i><span><b>Show playlist to others</b><em>${showPl ? 'On — visible on your profile' : 'Off — hidden from others'}</em></span><i class="s2-switch${showPl ? ' on' : ''}"></i></button>
          <button class="s2-sl s2-set-row" type="button" data-sact="sheet-pref" data-k="hideStatus" aria-pressed="${liveOn}"><i class="s2-sl-ic">${ic('wave', 19)}</i><span><b>Current listening</b><em>${liveOn ? 'On — shows what you are playing' : 'Off — hidden from others'}</em></span><i class="s2-switch${liveOn ? ' on' : ''}"></i></button>
        </div>
        ${prefs.blocks.length ? `<div class="s2-sheet-sub">Blocked accounts · ${prefs.blocks.length}</div>
        <div class="s2-sheet-list" id="s2-blocklist">${prefs.blocks.map((k) => {
          const bu = userOf(k);
          return `<button class="s2-sl" type="button" data-sact="unblock" data-id="${esc(k)}"><i class="s2-sl-ic">${ic('lock', 18)}</i><span><b>${esc((bu && (bu.name || bu.username)) || k)}</b><em>Tap to unblock</em></span>${ic('x', 15)}</button>`;
        }).join('')}</div>` : ''}
        <div class="s2-sheet-sub">Secret code</div>
        <div class="s2-codebox">
          <input class="s2-input s2-code-inp" data-s2inp="secret-code" type="text" maxlength="48" placeholder="Paste your code" value="${esc(UI.secretCode || '')}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Secret badge code">
          <button class="s2-btn primary sm" type="button" data-sact="redeem-code">${ic('check', 15)}<span>Apply</span></button>
        </div>
        <div class="s2-sheet-note">${hasAnyBadge(u)
          ? `Badge active: ${userBadges(u).owner ? 'Owner' : (userBadges(u).developer ? 'Developer' : 'Verified')} — everyone sees it on your profile and next to your name.`
          : 'Owner, developer or verified codes unlock a badge on your profile and next to your name.'}</div>
        ${UI.codeMsg ? `<div class="s2-code-msg ${UI.codeMsg.ok ? 'ok' : 'err'}" role="status">${esc(UI.codeMsg.text)}</div>` : ''}
        <button class="s2-sheet-signout" type="button" data-sact="signout">${ic('lock', 17)} Sign out</button>
        <button class="s2-sheet-cancel" type="button" data-sact="sheet-close">Cancel</button>`);
    }
    if (k === 'music') {
      const tid = ctx.tid || '';
      const cur = currentTrack();
      const curArt = cur && cur.artworkUrl ? imageSrc(cur.artworkUrl) : '';
      return sheetCard('Share music', `${sheetHead('Share music')}
        ${cur ? `<button class="s2-mus-now" type="button" data-sact="send-now-track" data-tid="${esc(tid)}">
          <span class="s2-musrow-art">${curArt ? `<img src="${esc(curArt)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${ic('wave', 18)}</i></span>
          <span class="s2-musrow-txt"><em>Now playing</em><b>${esc(cur.title)}</b><span>${esc(cur.artist)}</span></span>
          <span class="s2-musrow-send">${ic('send', 15)}</span></button>` : ''}
        <div class="s2-search s2-search-sheet"><span class="s2-search-ic">${ic('search', 17)}</span>
          <input class="s2-search-inp" data-s2inp="music-q" type="search" maxlength="80" placeholder="Search songs to share" value="${esc(UI.trackSearch.q || '')}" autocomplete="off" spellcheck="false"></div>
        <div class="s2-mus-res" id="s2-mus-res">${musicResultsHtml()}</div>`, 'sheet-music');
    }
    return '';
  }
  let lastSheetHtml = null;
  /* v2.8.10: after an in-place sheet switch update, record the freshly
     generated sheet markup as already-painted so the next paintSheet() is a
     no-op and the CSS transitions finish without a DOM swap. */
  function holdSheetPaint() {
    try { if (sheetEl && UI.sheet) lastSheetHtml = sheetHtml(); } catch (e) {}
  }
  /* v2.8.10: smooth preference switches - label text for the live row */
  function prefRowText(k, on, el) {
    if (k === 'privateAccount') return on ? 'On - hidden from Explore, search, feeds and everyone else' : 'Off - anyone can find and see your profile';
    if (k === 'showPlaylists') return on ? 'On - visible on your profile' : 'Off - hidden from others';
    if (k === 'hideStatus') {
      const b = el && el.querySelector('span > b');
      const listeningSheet = !!(b && /listening to/i.test(b.textContent || ''));
      return listeningSheet ? (on ? 'On - visible to others on your profile and cards' : 'Off - hidden from others') : (on ? 'On - shows what you are playing' : 'Off - hidden from others');
    }
    return '';
  }
  function syncPrefRow(el, k, on) {
    if (!el) return;
    try {
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
      const sw = el.querySelector('.s2-switch'); if (sw) sw.classList.toggle('on', !!on);
      const em = el.querySelector('span > em');
      if (em) { const t = prefRowText(k, !!on, el); if (t) em.textContent = t; }
    } catch (e) {}
  }
  function paintSheet() {
    if (!sheetEl) return;
    const html = UI.sheet ? sheetHtml() : '';
    /* skip the rebuild when nothing changed: keeps picker scroll, emoji art
       and focus from resetting on unrelated repaints */
    try { if (window.App && App.syncSocialTabbar) App.syncSocialTabbar(UI); } catch (e) {}
    if (html === lastSheetHtml) return;
    lastSheetHtml = html;
    if (!html) { sheetEl.classList.remove('on'); sheetEl.setAttribute('aria-hidden', 'true'); sheetEl.innerHTML = ''; return; }
    sheetEl.innerHTML = html;
    sheetEl.classList.add('on'); sheetEl.setAttribute('aria-hidden', 'false');
  }

  /* ═══════════════════════ media viewer ═══════════════════════ */
  function viewMedia(url, type) {
    if (!url) return;
    UI.viewer = { url: String(url), type: type === 'video' ? 'video' : 'image' };
    if (!innerMap.viewer) {
      openInner('viewer', () => { UI.viewer = null; paintViewer(); });
    }
    paintViewer();
  }
  let lastViewerKey = null;
  function paintViewer() {
    if (!viewerEl) return;
    const key = UI.viewer ? String(UI.viewer.url) + '|' + UI.viewer.type : '';
    if (!key) {
      lastViewerKey = '';
      viewerEl.classList.remove('on'); viewerEl.setAttribute('aria-hidden', 'true'); viewerEl.innerHTML = '';
      return;
    }
    const v = UI.viewer;
    const viewerUrl = socRes(v.url);
    if (!viewerUrl) return;                 /* vault bytes still loading — repaint on moetify:media */
    if (key === lastViewerKey) return;
    lastViewerKey = key;
    /* v3.1.2: photos / GIFs open inside a zoom stage (pinch, double-tap, wheel,
       drag-pan) — videos keep native controls. */
    viewerEl.innerHTML = `<div class="s2-viewer-in">
      <button class="s2-viewer-x" type="button" data-sact="viewer-close" aria-label="Close">${ic('x', 22)}</button>
      ${v.type === 'video' ? `<video src="${esc(viewerUrl)}" controls autoplay playsinline></video>` : `<div class="s2-vzoom" id="s2-vzoom"><img src="${esc(srcFor(viewerUrl))}" alt="Photo" draggable="false"></div><button class="s2-viewer-save" type="button" data-sact="viewer-save" aria-label="Save image" title="Save image">${ic('download', 20)}</button>`}
    </div>`;
    viewerEl.classList.add('on'); viewerEl.setAttribute('aria-hidden', 'false');
    try { vzoomReset(); } catch (e) {}
  }
  /* ── v3.1.2 media zoom ─────────────────────────────────────────────── */
  function vzoomReset() {
    const st = vzoom;
    st.s = 1; st.tx = 0; st.ty = 0;
    if (st.el) { st.el.style.transition = ''; st.el.style.transform = ''; st.el.classList.remove('zoomed'); }
  }
  function vzoomApply(smooth) {
    const st = vzoom; const el = st.el; if (!el) return;
    const img = el.querySelector('img'); if (!img) return;
    const w = img.clientWidth || 1, h = img.clientHeight || 1;
    const minX = Math.max(0, (w * st.s - el.clientWidth) / 2) + 8;
    const minY = Math.max(0, (h * st.s - el.clientHeight) / 2) + 8;
    st.tx = Math.max(-minX, Math.min(minX, st.tx));
    st.ty = Math.max(-minY, Math.min(minY, st.ty));
    el.style.transition = smooth ? 'transform .22s cubic-bezier(.2,.9,.25,1)' : 'none';
    el.style.transform = 'translate3d(' + st.tx.toFixed(1) + 'px,' + st.ty.toFixed(1) + 'px,0) scale(' + st.s.toFixed(3) + ')';
    el.classList.toggle('zoomed', st.s > 1.02);
  }
  const vzoom = { el: null, s: 1, tx: 0, ty: 0, mode: '', x0: 0, y0: 0, d0: 0, s0: 1, tx0: 0, ty0: 0, lastTap: 0, lx: 0, ly: 0, moved: false };

  /* v2.5.7: media sharing repair. Older builds stored a picked photo/video
     as a file:// path into the sender's private storage and synced that path
     to RTDB — nothing other users could open. On the author's device the
     native bridge can still read those files, so convert them to data URLs
     once; the cloud sync then pushes the real content to everyone. */
  let mediaMigrating = false;
  const mediaLegacyTried = {};
  function migrateLegacyMedia() {
    if (mediaMigrating || !signedIn()) return;
    const N = window.MoetifyNative;
    if (!N || typeof N.readLocalMedia !== 'function') return;
    const me = myEmail();
    if (!me) return;
    const todo = [];
    for (const p of DB.posts) {
      if (!p || lowEmail(p.author) !== me) continue;
      if (isLegacyLocalMedia(p.photo) && !mediaLegacyTried[p.photo]) todo.push({ u: p.photo, vid: false });
      if (isLegacyLocalMedia(p.video) && !mediaLegacyTried[p.video]) todo.push({ u: p.video, vid: true });
    }
    for (const t of DB.threads) for (const m of t.msgs) {
      if (!m || !m.media || lowEmail(m.from) !== me) continue;
      if (isLegacyLocalMedia(m.media.url) && !mediaLegacyTried[m.media.url]) todo.push({ u: m.media.url, vid: m.media.type === 'video' });
    }
    if (!todo.length) return;
    mediaMigrating = true;
    const batch = todo.slice(0, 4);
    let idx = 0, dirty = false;
    const next = () => {
      if (idx >= batch.length) {
        mediaMigrating = false;
        if (dirty) { try { persist(true); changed(); } catch (e) {} }
        if (todo.length > batch.length) setTimeout(() => { try { migrateLegacyMedia(); } catch (e) {} }, 1400);
        return;
      }
      const it = batch[idx++];
      mediaLegacyTried[it.u] = 1;
      let done = false;
      const finish = (dataUrl) => {
        if (done) return; done = true;
        const d = String(dataUrl || '');
        const ok = /^data:(image|video)\//i.test(d) && d.length <= (it.vid ? MAX_POST_MEDIA : MAX_PHOTO);
        if (ok) {
          /* recover the right field by URL match — store in the vault */
          const vd = vaultMedia(d);
          let hit = false;
          for (const p of DB.posts) {
            if (!p || lowEmail(p.author) !== me) continue;
            if (p.photo === it.u) { p.photo = vd; hit = true; }
            if (p.video === it.u) { p.video = vd; hit = true; }
          }
          for (const t of DB.threads) for (const m of t.msgs) {
            if (m && m.media && lowEmail(m.from) === me && m.media.url === it.u) { m.media.url = vd; hit = true; }
          }
          if (hit) dirty = true;
        }
        next();
      };
      try {
        const r = N.readLocalMedia(it.u);
        if (r && typeof r.then === 'function') r.then(finish, () => finish(''));
        else finish(r);
      } catch (e) { finish(''); }
    };
    next();
  }

  /* ═══════════════════════ input / draft helpers ═══════════════════════ */
  /* v3.2.0: measure without collapsing the textarea. Setting height:'auto' on
     every keystroke made the footer (and the whole thread above it) shrink and
     re-expand twice per key - the vertical shake while typing. The last
     committed height lives in a WeakMap; the box is only written when the
     measured content height actually changed (shrinks re-measure from the
     floor inside the same task, so nothing paints in between). */
  const growState = new WeakMap();
  function autoGrow(el) {
    if (!el) return;
    try {
      const min = el.classList && el.classList.contains('s2-comp-inp') ? 36 : 24;
      const max = 132;
      const st = growState.get(el) || { h: min, len: 0 };
      const len = el.value ? el.value.length : 0;
      let h = el.scrollHeight || min;
      /* text got shorter: scrollHeight cannot report below the current box, so
         re-measure once from the floor (same task, no paint in between) */
      if (h < st.h - 0.5 || (len < st.len && h <= st.h + 0.5)) {
        el.style.height = min + 'px';
        h = el.scrollHeight || min;
      }
      h = Math.max(min, Math.min(max, h));
      if (Math.abs(h - st.h) < 0.5 && len === st.len) return;
      st.h = h; st.len = len;
      growState.set(el, st);
      if (Math.abs(h - (parseFloat(el.style.height) || min)) >= 0.5) el.style.height = h + 'px';
    } catch (e) {}
  }
  function focusMsgInput() {
    try { const el = root && root.querySelector('#s2-msg-input'); if (el) { el.focus({ preventScroll: true }); const n = el.value.length; if (el.setSelectionRange) el.setSelectionRange(n, n); autoGrow(el); } } catch (e) {}
  }
  function focusComp() {
    try { UI.focusComp = false; const el = root && root.querySelector('[data-s2inp="comp-text"]'); if (el) { el.focus({ preventScroll: true }); const n = el.value.length; if (el.setSelectionRange) el.setSelectionRange(n, n); autoGrow(el); bodyEl.scrollTop = 0; } } catch (e) {}
  }
  function cancelEdit() {
    const tid = UI.params && UI.params.convId;
    UI.editMsg = null;
    if (tid) UI.msgDrafts[tid] = '';
    paint();
    focusMsgInput();
  }
  function insertEmoji(glyph) {
    if (!glyph) return;
    const tid = UI.params.convId; if (!tid) return;
    const inp = root && root.querySelector('#s2-msg-input');
    if (!inp) {
      UI.msgDrafts[tid] = (UI.msgDrafts[tid] || '') + glyph;
    } else {
      const s = inp.selectionStart == null ? inp.value.length : inp.selectionStart;
      const e = inp.selectionEnd == null ? s : inp.selectionEnd;
      const v = inp.value.slice(0, s) + glyph + inp.value.slice(e);
      inp.value = v.slice(0, 4000);
      const pos = Math.min(inp.value.length, s + glyph.length);
      UI.msgDrafts[tid] = inp.value;
      if (document.activeElement === inp) { try { if (inp.setSelectionRange) inp.setSelectionRange(pos, pos); } catch (er) {} }
      autoGrow(inp);
    }
    if (customEmojiList().some((c) => glyph === ':' + c.tag + ':')) { /* custom tokens recorded below */ }
    else recordRecentEmoji(glyph);
    scrollBottomSoon();
  }
  function submitMessage() {
    const tid = UI.params.convId; const t = threadById(tid); if (!t) return;
    const inp = root && root.querySelector('#s2-msg-input');
    const raw = inp ? inp.value : (UI.msgDrafts[tid] || '');
    UI.msgDrafts[tid] = raw;
    if (UI.editMsg && UI.editMsg.threadId === tid) {
      if (!trim(raw)) { toast('Message cannot be empty', 'alert'); return; }
      UI.msgDrafts[tid] = '';
      editMessage(tid, UI.editMsg.msgId || UI.editMsg.mid, raw);
      setTimeout(focusMsgInput, 30);
      return;
    }
    if (!trim(raw)) return;
    /* v2.8.8: keep the keyboard open across send — focus on the live node now
       and again after the coalesced paint swaps in the fresh composer. */
    UI.picker.open = false;
    UI.keepFocus = true;
    try { stopTyping(); } catch (e) {}
    try { hideDraftRow(); } catch (e) {}
    sendMessage(tid, raw);
    /* paint() may not re-render the composer when the draft was empty before typing, so clear the live node too */
    if (inp) { inp.value = ''; try { autoGrow(inp); } catch (e) {} }
    focusMsgInput();
    try {
      requestAnimationFrame(() => {
        UI.keepFocus = false;
        if (UI.open && UI.route === 'thread' && UI.params && UI.params.convId === tid) focusMsgInput();
      });
    } catch (e) { UI.keepFocus = false; }
    scrollBottomSoon();
  }
  function toggleTrackPlayback(track) {
    const tr = sanitizeTrack(track); if (!tr) return;
    if (isPlayingTrack(tr)) { try { Player.toggle(); } catch (e) {} }
    else { playSocialTrack(tr, false); }
    try { refreshPlaybackDom(); } catch (e) {}
  }
  function shareProfile(userId) {
    /* v3.0.0: Share opens a sheet — send the profile card straight into any
       chat, or copy the handle text. */
    const uid = userId || myId();
    const u = displayUser(uid) || {};
    const list = threads().slice().sort((a, b) => {
      const la = a.msgs && a.msgs.length ? a.msgs[a.msgs.length - 1].at : (a.createdAt || 0);
      const lb = b.msgs && b.msgs.length ? b.msgs[b.msgs.length - 1].at : (b.createdAt || 0);
      return lb - la;
    });
    const rows = list.map((t) => { const peer = displayUser(peerOfThread(t)); return `<button class="s2-fwrow" type="button" data-sact="shareprofile-to" data-id="${esc(t.id)}" data-uid="${esc(uid)}">${avLiveHtml(peer, 'md')}<span><b>${esc(peer.name)}</b><em>@${esc(peer.username || 'listener')}</em></span>${ic('send', 15)}</button>`; }).join('');
    const sheetName = sheetCard('Share profile', `${sheetHead('Share profile')}
      <div class="s2-sheet-who">${avHtml(u, 'lg')}<div><b>${esc(u.name || 'Listener')}</b><span>@${esc(u.username || 'listener')}</span></div></div>
      <div class="s2-sheet-list">${rows || `<div class="s2-mus-state">No chats yet — start one from a profile first.</div>`}</div>
      <button class="s2-sl" type="button" data-sact="shareprofile-copy" data-uid="${esc(uid)}"><i class="s2-sl-ic">${ic('link', 19)}</i><span>Copy profile handle</span></button>`);
    openSheet('shareprofile', { uid, html: sheetName });
  }
  function profileShareSnap(uid) {
    const u = userOf(uid) || displayUser(uid) || {};
    let avatar = '';
    try { avatar = Social.people && Social.people.avatarUrl ? Social.people.avatarUrl(u) : (u.avatar || ''); } catch (e) { avatar = u.avatar || ''; }
    return { id: String(u.id || u.email || uid || ''), uid: String(u.id || u.email || uid || ''), author: lowEmail(u.email || (String(uid || '').indexOf('@') > 0 ? uid : '')), name: u.name || 'Listener', username: u.username || '', kind: 'profile', avatar: String(avatar || '').slice(0, 1000000), text: '' };
  }
  function postShareText(p) {
    if (!p) return '';
    const u = displayUser(p.author);
    return [p.text, p.track ? 'Song: ' + p.track.title + ' - ' + p.track.artist : '', (u.username ? '- @' + u.username : '') + ' on MOETIFY'].filter(Boolean).join('\n');
  }
  /* compact snapshot kept inside the message: text, author, optional small
     photo data URL / https artwork and song meta. Large inline photos are not
     duplicated into every chat (RTDB child size cap). */
  function postShareSnap(p) {
    if (!p) return null;
    const u = displayUser(p.author);
    const snap = {
      id: p.id, author: p.author || '', name: u.name || 'MOETIFY user', username: u.username || '',
      text: String(p.text || '').slice(0, 280), at: p.createdAt || Date.now(),
    };
    const pic = String(p.photo || '');
    if (pic && !isLegacyLocalMedia(pic) && (pic.length <= 90000 || /^https?:\/\//i.test(pic))) snap.photo = pic;
    else if (p.video) snap.video = true;
    const tr = p.track ? sanitizeTrack(p.track) : null;
    if (tr) snap.track = { videoId: tr.videoId, title: tr.title, artist: tr.artist || '', artworkUrl: /^https?:/i.test(String(tr.artworkUrl || '')) ? tr.artworkUrl : '', duration: tr.duration || 0 };
    return snap;
  }
  function msgCopyText(m) {
    if (!m) return '';
    if (m.text) return m.text;
    if (m.postShare) { if (m.postShare.kind === 'profile') return '@' + (m.postShare.username || m.postShare.name || 'listener') + ' on MOETIFY'; return postShareText({ text: m.postShare.text, track: m.postShare.track || null, author: m.postShare.author, }); }
    return '';
  }
  /* v2.8.13: the bridge method is fire-and-forget (async download + insert) and
     reports completion via window.MoetifyNative.onImageSaved(ok). The toast is
     raised from that callback; browsers fall back to a normal anchor download. */
  let pendingImgSave = null;
  function onImageSaved(ok) {
    const p = pendingImgSave; pendingImgSave = null;
    try { toast(ok ? 'Image saved to Photos' : 'Could not save image', ok ? 'check' : 'alert'); } catch (e) {}
    if (p && p.url && !ok && p.retry !== false) { /* no retry loop; report only */ }
  }
  function saveImageToDevice(url) {
    const u = String(socRes(url) || ''); if (!u) return;
    try {
      const n = window.MoetifyNative;
      if (n && typeof n.saveImage === 'function') {
        pendingImgSave = { url: u, at: Date.now() };
        n.saveImage(u, 'moetify-' + Date.now() + (/^data:image\/png/i.test(u) ? '.png' : '.jpg'));
        return;
      }
    } catch (e) {}
    try {
      const a = document.createElement('a');
      a.href = u; a.download = 'moetify-' + Date.now() + (/^data:image\/png/i.test(u) ? '.png' : '.jpg');
      a.rel = 'noopener'; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      toast('Image saved', 'download');
    } catch (e) { toast('Could not save image', 'alert'); }
  }
  function sharePost(id) {
    const p = postById(id); if (!p) return;
    openSheet('sharepost', { postId: id });
  }
  /* v3.2.0: share a playlist into any chat (or start a new chat). */
  function playlistShareSnap(pl) {
    if (!pl) return null;
    const owner = displayUser(pl.owner || (UI.params && (UI.params.uid || UI.params.userId)) || myId());
    const tracks = pl.tracks || [];
    const first = tracks[0];
    let cover = imageSrc(pl.cover || '') || (first ? imageSrc(first.artworkUrl || '') : '');
    if (cover && !/^https?:\/\//i.test(cover)) cover = '';
    return {
      kind: 'playlist', id: String(pl.id || ''), uid: String(pl.owner || owner.id || myId()),
      name: String(pl.name || 'Playlist').slice(0, 80),
      ownerName: owner.name || 'Listener', username: owner.username || '',
      count: tracks.length, cover: cover || '', at: Date.now(),
    };
  }
  function sharePlaylist(id, uid) {
    const pl = playlistById(id, uid);
    if (!pl) { toast('That playlist is no longer available', 'alert'); return; }
    if (pl.visibility === 'private' && !isMe(pl.owner || myId())) { toast('That playlist is private', 'lock'); return; }
    openSheet('sharepl', { pid: pl.id, uid: pl.owner || uid || '' });
  }

  /* ═══════════════════════ action dispatcher ═══════════════════════ */
  function act(name, el) {
    const d = Object.assign({}, (el && el.dataset) || {});
    switch (name) {
      case 'close': close(); break;
      case 'back': back(); break;
      case 'go': {
        const r = d.route || 'feed';
        if (r === 'profile') go('profile', { userId: d.uid || d.id || myId() });
        else go(r, {});
        break;
      }
      case 'nav': {
        const n = d.nav;
        const want = n === 'discover' ? 'discover' : n === 'inbox' ? 'inbox' : n === 'profile' ? 'profile' : 'feed';
        switchRoot(want);
        break;
      }
      case 'open-profile': if (d.id) go('profile', { userId: d.id }); break;
      case 'follow': if (d.id) toggleFollow(d.id); break;
      case 'follow-artist': if (d.name) toggleArtistFollow(d.name, d.thumb, d.id); break;
      case 'art-tab': UI.artTab = d.tab === 'following' ? 'following' : 'all'; UI.lastRouteKey = ''; changed(); break;
      case 'conn-view': {
        UI.connView = d.v === 'list' ? 'list' : 'grid';
        prefs.connView = UI.connView; savePrefs();
        UI.lastRouteKey = '';
        paint();
        break;
      }
      case 'art-clear': {
        UI.artQuery = '';
        const inp = root && root.querySelector('#s2-art-q');
        if (inp) { inp.value = ''; try { inp.focus(); } catch (e) {} }
        const x = root && root.querySelector('.s2-art-x'); if (x) x.hidden = true;
        const old = root && root.querySelector('#s2-art-list');
        if (old) {
          const list = artistDirectory().filter((a) => UI.artTab !== 'following' || isFollowingArtist(a.name));
          old.outerHTML = `<div class="s2-ugrid s2-artgrid${artViewMode() === 'list' ? ' is-list' : ''}" id="s2-art-list">${list.map(artistSocialCard).join('')}</div>`;
          const tally = root.querySelector('.s2-art-chips [data-tab="all"] em'); if (tally) tally.textContent = String(artistDirectory().length);
          const tally2 = root.querySelector('.s2-art-chips [data-tab="following"] em'); if (tally2) tally2.textContent = String(followedArtistList().length);
        }
        break;
      }
      case 'open-artist-s2': {
        const nm = d.name || '';
        if (!nm) break;
        const th = realArtistThumb(nm, d.thumb || '');
        /* v3.1.11: open the artist page ON TOP of Social instead of closing
           Social first - Back then returns to Social, not the app menu. */
        /* v3.2.0: a card without a cached channel id resolves it first, so
           tapping ANY artist card always lands on that artist's page. */
        const openIt = (cid) => {
          try { window.__s2ArtistOpen = true; } catch (e) {}
          try { if (window.Actions && Actions.openArtist) Actions.openArtist(cid || '', nm, realArtistThumb(nm, d.thumb || '') || th); else if (window.Views) Views.openArtist(cid || '', { name: nm, thumb: realArtistThumb(nm, d.thumb || '') || th }); } catch (e) {}
        };
        const known = d.id || cachedArtId(nm);
        if (known) { openIt(known); break; }
        if (window.UI && UI.toast) { try { toast('Opening ' + nm + '…', 'user'); } catch (e) {} }
        ensureArtistIdentity(nm).then((cid) => openIt(cid || '')).catch(() => openIt(''));
        break;
      }
      case 'remove-follower': {
        const fid = d.id;
        const fu = userOf(fid);
        const actorKeys = [String(fid || ''), lowEmail(fid || '')];
        if (fu && fu.email) { actorKeys.push(String(fu.email)); actorKeys.push(lowEmail(fu.email)); }
        const me = myEmail();
        const targetKeys = [String(myId() || ''), String(me || ''), lowEmail(me || '')];
        if (fid && fid !== myId()) {
          const before = DB.follows.length;
          DB.follows = DB.follows.filter((f) => {
            const a = String(f.actor || ''); const t = String(f.target || '');
            const acts = actorKeys.indexOf(a) >= 0 || actorKeys.indexOf(a.toLowerCase()) >= 0;
            const hitsMe = targetKeys.indexOf(t) >= 0 || targetKeys.indexOf(t.toLowerCase()) >= 0;
            return !(acts && hitsMe);
          });
          if (DB.follows.length !== before) { persist(true); changed(); toast('Follower removed', 'check'); }
        }
        break;
      }
      case 'like': toggleLike(d.id); break;
      case 'save': toggleSave(d.id); break;
      case 'open-post': if (d.id) go('post', { postId: d.id }); break;
      case 'share-post': sharePost(d.id); break;
      case 'share-profile': shareProfile(d.id || (UI.params && UI.params.userId) || myId()); break;
      case 'delete-post': {
        const p = postById(d.id); if (!p) break;
        window.UI.confirm({ title: 'Delete this post?', message: 'It disappears from the feed and your profile on this device.', confirm: 'Delete', danger: true }).then((ok) => { if (ok) deletePost(d.id); });
        break;
      }
      case 'more-posts': UI.shown += 8; paint(); break;
      case 'sugg-view': {
        const sv = d.v === 'list' ? 'list' : 'grid';
        UI.suggView = sv; prefs.suggView = sv; try { savePrefs(); } catch (e) {}
        paint();
        break;
      }
      case 'art-view': {
        const v = d.v === 'list' ? 'list' : 'grid';
        UI.artView = v; prefs.artView = v; try { savePrefs(); } catch (e) {}
        if (UI.route === 'artists') paint(); else changed();
        break;
      }
      case 'explore-view': {
        const sec = d.sec === 'mutuals' || d.sec === 'following' ? d.sec : 'sugg';
        const v = d.v === 'grid' ? 'grid' : 'list';
        UI.eView = Object.assign({ mutuals: 'grid', following: 'grid', sugg: 'grid' }, UI.eView || {});
        UI.eView[sec] = v;
        prefs.exploreView = Object.assign({}, UI.eView);
        try { savePrefs(); } catch (e) {}
        const box = root && root.querySelector('#s2-dres');
        if (box && UI.route === 'discover') {
          const keep = box.scrollTop;
          box.innerHTML = discoverResultsHtml();
          try { box.scrollTop = keep; } catch (e) {}
        } else paint();
        break;
      }
      case 'thread-earlier': {
        const te = threadById(UI.params.convId); if (!te) break;
        const curStart = threadWin(te);
        if (curStart <= 0) break;
        UI.msgWin.start = Math.max(0, curStart - THREAD_PAGE);
        UI.forceThreadBody = { prevH: bodyEl.scrollHeight, prevTop: bodyEl.scrollTop };
        lastBody = ''; lastThreadId = '';
        paint();
        break;
      }
      case 'connections': {
        if (!d.id) break;
        const ck = d.kind === 'following' ? 'following' : 'followers';
        if (privateByKey(d.id)) { toast('This account is private', 'lock'); break; }
        if (followersLockedFor(d.id, ck)) { toast('Followers are private - only Pink Verified listeners can open them', 'lock'); break; }
        go('connections', { userId: d.id, kind: ck }); break;
      }
      case 'prof-tab': UI.profileTab = d.tab === 'saved' ? 'saved' : 'posts'; UI.lastRouteKey = ''; paint(); break;
      case 'create-post': createPost(); break;
      case 'comp-song': {
        /* v3.1.4: composer music picker — use the song that's playing now,
           or search any track and attach it without leaving the composer. */
        const curKind = UI.compKind || 'post';
        UI.sheetCtx = Object.assign({}, UI.sheetCtx || {}, { feed: true, kind: curKind });
        openSheet('music', { feed: true, kind: curKind });
        break;
      }
      case 'comp-clear-track': UI.compTrack = null; UI.compErr = ''; if (UI.compKind === 'song') UI.compKind = 'post'; changed(); break;
      case 'comp-photo': pickComposerMedia('image'); break;
      case 'comp-video': pickComposerMedia('video'); break;
      case 'comp-clear-media': UI.compPhoto = ''; UI.compVideo = ''; UI.compErr = ''; changed(); break;
      case 'send-comment': {
        const inp = root.querySelector('[data-s2inp="cmt"]'); if (!inp) break;
        const rp = UI.cmtReply && UI.cmtReply.post === d.post ? UI.cmtReply : null;
        const res = addComment(d.post, inp.value, rp ? rp.cid : null);
        if (res && res.error) { toast(res.error, 'alert'); break; }
        inp.value = '';
        UI.cmtReply = null;
        try { const again = root.querySelector('[data-s2inp="cmt"]'); if (again) again.placeholder = 'Add a comment…'; } catch (er) {}
        break;
      }
      case 'reply-comment': {
        const p = postById(d.post); const c = p && (p.comments || []).find((x) => x && x.id === d.cid);
        if (!p || !c) break;
        UI.cmtReply = { post: d.post, cid: c.id, author: c.author };
        try {
          const inp = root.querySelector('[data-s2inp="cmt"]');
          if (inp) { inp.placeholder = 'Write a reply…'; inp.focus(); }
          const strip = root.querySelector('.s2-cmt-replying'); if (!strip) changed();
        } catch (er) {}
        break;
      }
      case 'cancel-reply': {
        UI.cmtReply = null;
        try { const inp = root.querySelector('[data-s2inp="cmt"]'); if (inp) { inp.placeholder = 'Add a comment…'; inp.focus(); } } catch (er) {}
        /* v3.0.1: the same cancel-reply action backs the message reply strip.
           Previously the comment case shadowed it (duplicate switch label) and
           the X on the strip did nothing. */
        if (UI.reply) { UI.reply = null; paint(); focusMsgInput(); }
        else changed();
        break;
      }
      case 'del-comment': deleteComment(d.post, d.cid); break;
      case 'disc-clear': UI.discQuery = ''; UI.lastRouteKey = ''; paint(); break;
      case 'play-track': playTrackFromPost(d.post || d.id); setTimeout(() => { try { changed(); } catch (e) {} }, 80); break;
      case 'play-msg-track': { const m = findMsg(d.tid, d.mid); if (m && m.track) toggleTrackPlayback(m.track); break; }
      case 'now-sheet': openSheet('now'); break;
      case 'now-open': closeSheetThen(() => { try { if (window.PlayerUI && PlayerUI.openNp) PlayerUI.openNp(); } catch (e) { if (window.App && App.goto) App.goto('home'); } }); break;
      case 'play-listen': { const tr = listeningFor(d.uid); if (tr) toggleTrackPlayback(tr); break; }
      case 'play-last': { const tr = lastPlayedFor(d.uid); if (tr) playSocialTrack(tr, false); break; }
      case 'open-playlist': if (d.id) {
        if (d.uid && privateByKey(d.uid)) { toast('This account is private', 'lock'); break; }
        UI.plSearch = null; go('playlist', { id: d.id, uid: d.uid || '' });
      } break;
      case 'add-to-my-playlists': {
        /* v2.8.8: public playlist → Add to your playlist (copy all tracks) */
        const src = playlistById(d.id, d.uid || '');
        if (!src) { toast('Playlist not found', 'alert'); break; }
        const tracks = (src.tracks || []).map((t) => {
          const st = sanitizeTrack(t); if (!st) return null;
          return { video_id: st.videoId, title: st.title, artist: st.artist, duration: st.duration || '', duration_sec: Number(st.duration_sec) || 0, thumbnail: st.thumbnail || st.artworkUrl || '' };
        }).filter((t) => t && t.video_id);
        if (!tracks.length) { toast('That playlist has no tracks yet', 'music'); break; }
        const myPls = (window.L && L.playlistsAll) ? L.playlistsAll() : [];
        UI.addPl = { srcId: String(src.id), name: src.name || 'Playlist', tracks, busy: false };
        if (myPls.length) openSheet('addtomine', { srcId: String(src.id) });
        else {
          const name = (src.name || 'Playlist') + ' (copy)';
          const np = L.createPlaylist(name, tracks, { visibility: 'public' });
          if (np) { toast(`Added to your playlist · ${name}`, 'check'); changed(); }
          else toast('Could not add that playlist', 'alert');
        }
        break;
      }
      case 'add-pl-pick': {
        const ap = UI.addPl; const pid = d.pid;
        if (!ap || !pid) break;
        let added = 0, skipped = 0;
        ap.tracks.forEach((t) => { try { if (L.addToPlaylist(pid, t)) added++; else skipped++; } catch (e) {} });
        const pl = (window.L && L.getPlaylist) ? L.getPlaylist(pid) : null;
        closeSheetThen(() => {
          toast(added ? `Added ${added} ${added === 1 ? 'track' : 'tracks'} to ${pl ? pl.name : 'your playlist'}${skipped ? ' · ' + skipped + ' already there' : ''}` : 'Those tracks are already in that playlist', added ? 'check' : 'music');
        });
        break;
      }
      case 'add-pl-new': {
        const ap = UI.addPl;
        if (!ap) break;
        const inp = sheetEl && sheetEl.querySelector('[data-s2inp="add-pl-name"]');
        const raw = inp ? String(inp.value || '').trim() : '';
        const name = raw || ((ap.name || 'Playlist') + ' (copy)');
        const np = L.createPlaylist(name, ap.tracks, { visibility: 'public' });
        closeSheetThen(() => {
          if (np) toast(`Added to your playlist · ${name}`, 'check'); else toast('Could not create that playlist', 'alert');
        });
        break;
      }
      case 'add-pl-cancel': closeSheetThen(() => {}); break;
      case 'play-playlist': playPlaylist(d.id, 0, d.uid); setTimeout(() => { try { changed(); } catch (e) {} }, 80); break;
      case 'play-pl-track': playPlaylist(d.id, Number(d.i) || 0, d.uid); setTimeout(() => { try { changed(); } catch (e) {} }, 80); break;
      case 'pl-search-clear': {
        const page = root.querySelector('.s2-plpage');
        const inp = page && page.querySelector('.s2-plsearch-inp');
        if (inp) {
          inp.value = '';
          UI.plSearch = { id: String((UI.params && UI.params.id) || ''), q: '' };
          filterSocialPlaylist();
          try { inp.focus(); } catch (e) {}
        }
        break;
      }
      case 'view-media': {
        let url = '', type = 'image';
        if (d.post) { const p = postById(d.post); if (p) { if (p.video) { url = p.video; type = 'video'; } else url = p.photo || ''; } }
        else if (d.tid && d.mid) { const m = findMsg(d.tid, d.mid); if (m && m.media) { url = m.media.url; type = m.media.type === 'video' ? 'video' : 'image'; } }
        if (url && !isLegacyLocalMedia(url)) {
          const resolved = socRes(url);
          if (resolved) viewMedia(resolved, type);
        }
        else if (url) toast('That media was shared before 2.5.7 and only lives on the sender\'s device', 'alert');
        break;
      }
      case 'viewer-close': closeInner('viewer'); break;
      case 'edit-profile':
        if (UI.sheet) { closeSheetThen(() => { try { startEdit(); } catch (e) { toast('Could not open editor', 'alert'); } }); } else startEdit();
        break;
      case 'open-settings': UI.codeMsg = null; openSheet('settings'); break;
      case 'redeem-code': {
        const inp = sheetEl && sheetEl.querySelector('[data-s2inp="secret-code"]');
        const raw = String((inp && inp.value) || UI.secretCode || '').trim();
        if (!raw) { UI.codeMsg = { ok: false, text: 'Paste your secret code first.' }; paintSheet(); break; }
        const flags = applySecretCode(raw);
        if (!flags) { UI.codeMsg = { ok: false, text: 'That code is not valid.' }; paintSheet(); break; }
        UI.secretCode = '';
        const role = flags.owner ? 'Owner' : (flags.developer ? 'Developer' : 'Verified');
        UI.codeMsg = { ok: true, text: role + ' badge unlocked — it now shows on your profile for everyone.' };
        toast(role + ' badge unlocked', 'check');
        haptic(12);
        paintSheet(); changed();
        try {
          if (window.MoetifyCloud && typeof MoetifyCloud.onLocalChange === 'function') MoetifyCloud.onLocalChange();
        } catch (e) {}
        break;
      }
      case 'ed-photo': editPickPhoto(); break;
      case 'ed-av-reset': if (UI.edit) { UI.edit.avatar = ''; UI.edit.avatarPreset = UI.edit.avatarPreset >= 0 ? UI.edit.avatarPreset : 0; UI.edit.error = ''; paint(); } break;
      case 'ed-preset': if (UI.edit) { UI.edit.avatar = ''; UI.edit.avatarPreset = Number(d.i) || 0; UI.edit.error = ''; paint(); } break;
      case 'ed-cover': if (UI.edit) { UI.edit.cover = COVER_RX.test(d.k || '') ? d.k : 'g1'; haptic(6); UI.edit.coverImg = ''; UI.edit.coverVideo = ''; UI.edit.coverVideoDraft = ''; UI.edit.bannerTheme = ''; paint(); } break;
      case 'ed-banner': if (UI.edit) { const k = String(d.k || ''); UI.edit.bannerTheme = BANNER_KEYS.indexOf(k) >= 0 ? k : ''; UI.edit.error = ''; haptic(6); paint(); } break;
      /* v2.9.4: profile-only theme (VIP + Owner; extra palettes Owner only) */
      case 'ed-ptheme': if (UI.edit) { const k = String(d.k || ''); const meU = myUser() || {}; if (!k || (window.ProfileThemes && window.ProfileThemes.canUse(k, meU))) { UI.edit.premiumTheme = k; UI.edit.error = ''; paint(); } else { toast('That theme is locked', 'lock'); } } break;
      case 'ed-cover-video': editPickCoverVideo(); break;
      case 'ed-cover-video-clear': if (UI.edit) { UI.edit.coverVideo = ''; UI.edit.coverVideoDraft = ''; UI.edit.error = ''; paint(); } break;
      /* v2.9.0: pick the Owner's premium profile effect (no save until Save profile) */
      case 'ed-prem': if (UI.edit) { UI.edit.premiumBanner = PREM_KEYS.indexOf(String(d.k || '')) >= 0 ? String(d.k) : ''; UI.edit.error = ''; paint(); } break;
      case 'ed-toggle': {
        const ed = UI.edit; const k = d.k;
        if (ed && (k === 'privateAccount' || k === 'showStatus')) { ed[k] = !ed[k]; paint(); }
        break;
      }
      case 'edit-cancel': dropAllInners(); back(); break;
      case 'go-activity': closeSheetThen(() => go('activity', {})); break;
      case 'go-saved': closeSheetThen(() => { UI.profileTab = 'saved'; if (UI.route === 'profile' && isMe((UI.params && UI.params.userId) || myId())) { UI.lastRouteKey = ''; paint(); } else go('profile', { userId: myId() }); }); break;
      case 'sheet-share-profile': closeSheetThen(() => shareProfile(myId())); break;
      case 'signout':
        closeSheetThen(() => {
          window.UI.confirm({ title: 'Sign out of MOETIFY?', message: 'Your posts, chats and playlists stay on this device.', confirm: 'Sign out', danger: true }).then((ok) => { if (ok) { try { AUTH().signOut(); } catch (e) {} } });
        });
        break;
      case 'toggle-draft': {
        prefs.draftPreview = !draftOn();
        savePrefs();
        if (!draftOn()) { stopTyping(); syncDraftLive(false, '', ''); hideDraftRow(); }
        else { try { syncChatPresence(); } catch (e) {} }
        try { paintDraftRow(); } catch (e) {}
        toast(draftOn() ? 'Live typing preview on' : 'Live typing preview off', 'eye');
        paint();
        break;
      }
      case 'sheet-pref': {
        const k2 = d.k;
        if (k2 !== 'showPlaylists' && k2 !== 'hideStatus' && k2 !== 'privateAccount') break;
        let next = false;
        if (k2 === 'privateAccount') {
          const curU = myUser() || {};
          next = !curU.privateAccount;
          /* one saveUser + one silent pref write = one auth emit, not three */
          try { AUTH().saveUser({ privateAccount: next }); } catch (e) {}
          try { if (typeof AUTH().setProfilePref === 'function') AUTH().setProfilePref('privateAccount', next, true); } catch (e) {}
          try { publishMyPlaylists(); } catch (e) {}
          try { pushLiveStatus(true); } catch (e) {}
          toast(next ? 'Account is now private - hidden from everyone' : 'Account is public again', 'lock');
        } else if (k2 === 'showPlaylists') {
          let cur = true;
          try { cur = AUTH().profilePrefs().showPlaylists !== false; } catch (e) { cur = true; }
          next = !cur;
          try { AUTH().setProfilePref(k2, next); } catch (e) {}
          try { publishMyPlaylists(); } catch (e) {}
          toast(next ? 'Playlists hidden from others' : 'Playlists visible to others', 'check');
        } else {
          next = !statusOn(); /* next hideStatus */
          /* saveUser persists the flag and emits once; pref write stays silent */
          try { AUTH().setProfilePref(k2, next, true); } catch (e) {}
          try { AUTH().saveUser({ hideStatus: next }); } catch (e) {}
          try { pushLiveStatus(true); } catch (e) {}
          toast(next ? 'Current listening hidden' : 'Current listening shown', 'check');
        }
        /* v2.8.10: flip the switch in place - no sheet rebuild, no flicker.
           The CSS transition on .s2-switch / the row runs on the live node. */
        syncPrefRow(el, k2, next);
        holdSheetPaint();
        changed();
        break;
      }
      case 'block-user': {
        const bid = d.id;
        if (!bid) break;
        const bu = displayUser(bid);
        closeSheetThen(() => {
          window.UI.confirm({ title: 'Block ' + (bu.name || 'this account') + '?', message: 'They disappear from your feed, Explore, search, comments and chats, and any follow between you is removed.', confirm: 'Block', danger: true }).then((ok) => {
            if (!ok) return;
            blockUser(bid);
            if (UI.route === 'profile' || UI.route === 'thread') { UI.lastRouteKey = ''; }
            changed();
          });
        });
        break;
      }
      case 'unblock': {
        if (d.id) { unblockUser(d.id); UI.lastRouteKey = ''; paint(); if (UI.sheet === 'settings') paintSheet(); }
        break;
      }
      case 'sheet-close': closeSheet(); break;
      case 'msg-menu': openMsgPop(d.tid, d.mid, null); break;
      case 'sheet-react': openSheet('react', { tid: d.tid, mid: d.mid }); break;
      case 'react-pick': closeMsgPop(); toggleReaction(d.tid, d.mid, d.g); if (UI.sheet === 'react' || UI.sheet === 'msg') closeSheet(); break;
      case 'msg-reply':
        closeMsgPop();
        closeSheetThen(() => { UI.reply = { threadId: d.tid, msgId: d.mid }; if (UI.route !== 'thread' || UI.params.convId !== d.tid) { go('thread', { convId: d.tid }); } else { paint(); } focusMsgInput(); });
        break;
      case 'msg-copy': { const m = findMsg(d.tid, d.mid); closeMsgPop(); copyText(msgCopyText(m)); closeSheet(); break; }
      case 'msg-forward': closeMsgPop(); openSheet('forward', { tid: d.tid, mid: d.mid }); break;
      case 'msg-save-image': {
        const m = findMsg(d.tid, d.mid);
        closeMsgPop();
        closeSheetThen(() => { if (m && m.media && m.media.type === 'image' && m.media.url) saveImageToDevice(m.media.url); else toast('No image in this message', 'alert'); });
        break;
      }
      case 'viewer-save': if (UI.viewer && UI.viewer.type !== 'video' && UI.viewer.url) saveImageToDevice(UI.viewer.url); break;
      case 'sharepost-to': {
        const target = threadById(d.id), p = postById(d.pid);
        if (!target || !p) { toast('That post is no longer available', 'alert'); closeSheet(); break; }
        const share = postShareSnap(p);
        const peer = displayUser(peerOfThread(target));
        closeSheetThen(() => {
          const m = pushMsg(target.id, { text: '', postShare: share });
          if (!m) { toast('Could not share that post', 'alert'); return; }
          notifyUser(peerOfThread(target), { type: 'message', threadId: target.id, text: 'shared a post' });
          toast('Shared to ' + peer.name, 'send');
          changed();
        });
        break;
      }
      case 'sharepost-user': {
        /* v3.1.3: share a post to anyone, even with no existing chat yet */
        const p = postById(d.pid);
        const peer = userOf(d.uid) || displayUser(d.uid);
        const target = peer ? ensureThread(peer.id || d.uid) : null;
        if (!target || !p) { toast('That post is no longer available', 'alert'); closeSheet(); break; }
        const share = postShareSnap(p);
        const who = displayUser(peerOfThread(target));
        closeSheetThen(() => {
          const m = pushMsg(target.id, { text: '', postShare: share });
          if (!m) { toast('Could not share that post', 'alert'); return; }
          notifyUser(peerOfThread(target), { type: 'message', threadId: target.id, text: 'shared a post' });
          toast('Shared to ' + who.name, 'send');
          changed();
        });
        break;
      }
      case 'msg-post-author': {
        /* v3.1.3: chat with the author straight from any post */
        const p = postById(d.id);
        if (!p) { toast('That post is no longer available', 'alert'); break; }
        if (isMe(p.author)) { toast('That is your own post', 'user'); break; }
        if (isBlocked(p.author) || hiddenAuthor(p.author)) { toast('You cannot message this listener', 'lock'); break; }
        const target = ensureThread(p.author);
        if (!target || !peerOfThread(target)) { toast('Could not open that chat', 'alert'); break; }
        go('thread', { convId: target.id });
        break;
      }
      case 'sharepost-copy': { const p = postById(d.pid); copyText(p ? postShareText(p) : ''); closeSheet(); break; }
      case 'share-playlist': sharePlaylist(d.id, d.uid || ''); break;
      case 'sharepl-to': {
        const target = threadById(d.tid);
        const pl = playlistById(d.pid, d.ouid || '');
        if (!target || !pl) { toast('That playlist is no longer available', 'alert'); closeSheet(); break; }
        const snap = playlistShareSnap(pl);
        const peer = displayUser(peerOfThread(target));
        closeSheetThen(() => {
          const m = pushMsg(target.id, { text: '', postShare: snap });
          if (!m) { toast('Could not share that playlist', 'alert'); return; }
          notifyUser(peerOfThread(target), { type: 'message', threadId: target.id, text: 'shared a playlist' });
          toast('Playlist sent to ' + peer.name, 'send');
          changed();
        });
        break;
      }
      case 'sharepl-user': {
        const pl = playlistById(d.pid, d.ouid || '');
        const peer = userOf(d.uid) || displayUser(d.uid);
        const target = peer ? ensureThread(peer.id || d.uid) : null;
        if (!target || !pl) { toast('That playlist is no longer available', 'alert'); closeSheet(); break; }
        const snap = playlistShareSnap(pl);
        const who = displayUser(peerOfThread(target));
        closeSheetThen(() => {
          const m = pushMsg(target.id, { text: '', postShare: snap });
          if (!m) { toast('Could not share that playlist', 'alert'); return; }
          notifyUser(peerOfThread(target), { type: 'message', threadId: target.id, text: 'shared a playlist' });
          toast('Playlist sent to ' + who.name, 'send');
          changed();
        });
        break;
      }
      case 'sharepl-copy': {
        const pl = playlistById(d.pid, d.uid || '');
        const t = pl ? (pl.name || 'Playlist') + ' - a playlist on MOETIFY' : '';
        if (t) copyText(t);
        closeSheet();
        break;
      }
      case 'open-shared-playlist': {
        const pid = d.id || '', puid = d.uid || '';
        closeSheet();
        if (!pid || !playlistById(pid, puid)) { toast('That playlist is no longer available', 'alert'); break; }
        go('playlist', { id: pid, uid: puid });
        break;
      }
      case 'shareprofile-to': {
        const target = threadById(d.id);
        if (!target) { toast('That chat is no longer available', 'alert'); closeSheet(); break; }
        const snap = profileShareSnap(d.uid);
        const peer = displayUser(peerOfThread(target));
        closeSheetThen(() => {
          const m = pushMsg(target.id, { text: '', postShare: snap });
          if (!m) { toast('Could not share that profile', 'alert'); return; }
          notifyUser(peerOfThread(target), { type: 'message', threadId: target.id, text: 'shared a profile' });
          toast('Profile sent to ' + peer.name, 'send');
          changed();
        });
        break;
      }
      case 'shareprofile-copy': {
        const u = userOf(d.uid) || displayUser(d.uid) || {};
        const text = (u.username ? '@' + u.username : u.name || 'Listener') + ' on MOETIFY';
        try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text); } catch (e) {}
        copyText(text);
        closeSheet();
        break;
      }
      case 'open-shared-profile': {
        const uid = d.uid || '';
        closeSheet();
        if (uid && uid !== myId()) go('profile', { userId: uid }); else go('profile', { userId: myId() });
        break;
      }
      case 'open-shared-post': {
        const p = postById(d.pid);
        closeSheet();
        if (p && !privateHidden(displayUser(p.author))) go('post', { postId: p.id });
        else toast('That post is not available', 'alert');
        break;
      }
      case 'fwd-to': {
        const ctx = UI.sheetCtx || {}; const target = threadById(d.id);
        if (ctx.tid && ctx.mid && target) { closeSheet(); forwardMessage(ctx.tid, ctx.mid, peerOfThread(target)); }
        break;
      }
      case 'fwd-user': {
        const ctx = UI.sheetCtx || {};
        const peer = d.uid ? (userOf(d.uid) || displayUser(d.uid)) : null;
        if (ctx.tid && ctx.mid && peer && peer.id) { closeSheet(); forwardMessage(ctx.tid, ctx.mid, peer.id); }
        else toast('Could not forward there', 'alert');
        break;
      }
      case 'msg-edit': {
        const m = findMsg(d.tid, d.mid); if (!m || lowEmail(m.from) !== myEmail() || !m.text) break;
        closeMsgPop();
        closeSheetThen(() => { UI.editMsg = { threadId: d.tid, msgId: d.mid }; UI.msgDrafts[d.tid] = m.text || ''; paint(); focusMsgInput(); });
        break;
      }
      case 'msg-delete': {
        const ctx = { tid: d.tid, mid: d.mid };
        closeMsgPop();
        closeSheetThen(() => {
          window.UI.confirm({ title: 'Delete this message?', message: 'It is removed from this chat on this device.', confirm: 'Delete', danger: true }).then((ok) => { if (ok) { deleteMessage(ctx.tid, ctx.mid); toast('Message deleted', 'trash'); } });
        });
        break;
      }
      case 'cancel-edit': cancelEdit(); break;
      case 'chat-with': {
        const uidv = d.uid || d.id;
        if (isBlocked(uidv)) { toast('Unblock this account first', 'lock'); break; }
        const run = () => {
          const t = ensureThread(uidv);
          if (!t) { toast('Could not open that chat', 'alert'); return; }
          if (UI.route === 'thread' && UI.params.convId === t.id) { UI.lastRouteKey = ''; paint(); }
          else go('thread', { convId: t.id });
        };
        if (UI.sheet) closeSheetThen(run); else run();
        break;
      }
      case 'open-chat': {
        try { if (window.MoetifyAuth && MoetifyAuth.askNotifOnce) MoetifyAuth.askNotifOnce(); } catch (e) {}
        const t = threadById(d.id);
        if (t && !isBlocked(peerOfThread(t))) go('thread', { convId: t.id });
        else if (t) { toast('Unblock this account to open the chat', 'lock'); changed(); }
        break;
      }
      case 'new-chat': openSheet('newchat'); break;
      case 'conn-country': {
        UI.connCountry = d.country && d.country !== 'All' ? d.country : (d.country === 'All' ? 'All' : (UI.connCountry || 'All'));
        refreshConnDom();
        break;
      }
      case 'conn-clear': {
        UI.connQuery = '';
        const p = UI.params || {};
        const uidp = p.userId || myId();
        const kind = p.kind === 'following' ? 'following' : 'followers';
        refreshConnDom();
        const inp = root && root.querySelector('#s2-conn-q');
        if (inp) { inp.value = ''; try { inp.focus(); } catch (e) {} }
        const x = root && root.querySelector('.s2-conn-x'); if (x) x.hidden = true;
        break;
      }
      case 'inbox-clear': {
        UI.inboxQuery = '';
        const inp = root && root.querySelector('#s2-inbox-q');
        if (inp) { inp.value = ''; try { inp.focus(); } catch (e) {} }
        const l = root && root.querySelector('#s2-chatlist');
        if (l) l.innerHTML = inboxRowsHtml();
        const w = root && root.querySelector('#s2-csearch'); if (w) w.classList.remove('has-q');
        const x = root && root.querySelector('.s2-csearch-x'); if (x) x.hidden = true;
        break;
      }
      case 'chat-opts': openSheet('chat', { tid: d.id }); break;
      case 'chat-focus': {
        closeSheetThen(() => {
          setTimeout(() => {
            try {
              const inp = document.querySelector('#s2-msg-input');
              if (inp) { inp.focus(); const n = inp.value.length; try { inp.setSelectionRange(n, n); } catch (e) {} }
            } catch (e) {}
          }, 150);
        });
        break;
      }
      case 'chat-pin': {
        const tid = d.id; const t = threadById(tid);
        const on = !threadPinned(tid);
        setThreadPinned(tid, on);
        const peer = t ? displayUser(peerOfThread(t)) : null;
        /* v2.8.2: update in place — the sheet repaints through changed() with
           no close/reopen gap, so the switch flips on the same frame. */
        haptic(8);
        changed();
        toast(on ? `Pinned ${peer ? peer.name : 'chat'} to top` : 'Unpinned from top', 'pin');
        break;
      }
      case 'chat-mute': {
        const tid = d.id;
        if (!prefs.muted) prefs.muted = {};
        if (prefs.muted[tid]) { delete prefs.muted[tid]; toast('Notifications unmuted', 'bell'); }
        else { prefs.muted[tid] = true; toast('Chat muted — no alerts from this chat', 'bell'); }
        savePrefs(); updateBadgeDom();
        haptic(8);
        changed();
        break;
      }
      case 'chat-rename': {
        const tid = d.id; const t = threadById(tid); if (!t) break;
        const peer = displayUser(peerOfThread(t));
        const cur = threadNick(tid);
        closeSheetThen(() => {
          Promise.resolve(window.UI.prompt({ title: 'Edit name', message: 'Set a private name for this chat — only you see it.', placeholder: shortName(peer.name || 'Listener'), value: cur, confirm: 'Save' }))
            .then((val) => {
              if (val === null || val === undefined) return;
              const nm = trim(val).slice(0, 40);
              if (!prefs.nick) prefs.nick = {};
              if (!nm) delete prefs.nick[tid]; else prefs.nick[tid] = nm;
              savePrefs(); changed();
              toast(nm ? 'Chat renamed' : 'Name reset', 'check');
            }).catch(() => {});
        });
        break;
      }
      case 'chat-view-profile': { const t = threadById(d.id); closeSheetThen(() => { if (t) go('profile', { userId: peerOfThread(t) }); }); break; }
      case 'chat-clear': {
        const tid = d.id;
        closeSheetThen(() => { window.UI.confirm({ title: 'Clear all messages?', message: 'The chat stays, the bubbles go.', confirm: 'Clear', danger: true }).then((ok) => { if (ok) clearThread(tid); }); });
        break;
      }
      case 'chat-delete': {
        const tid = d.id;
        closeSheetThen(() => { window.UI.confirm({ title: 'Delete this chat?', message: 'The whole conversation is removed from this device.', confirm: 'Delete chat', danger: true }).then((ok) => { if (ok) deleteThread(tid); }); });
        break;
      }
      case 'chat-block': {
        const tid = d.id;
        const bt = threadById(tid);
        const bp = bt ? displayUser(peerOfThread(bt)) : null;
        closeSheetThen(() => {
          window.UI.confirm({ title: 'Block ' + (bp ? bp.name : 'this user') + '?', message: 'They will be hidden from your feed, explore and chats.', confirm: 'Block user', danger: true }).then((ok) => {
            if (!ok || !bp) return;
            blockUser(bp.id);
            if (UI.route === 'thread' && UI.params && UI.params.convId === tid) back();
          });
        });
        break;
      }
      case 'open-music': {
        if (UI.picker.open) { UI.picker.open = false; paint(); }
        openSheet('music', { tid: UI.params.convId || '' });
        break;
      }
      case 'send-now-playing': {
        const tr = currentTrack(); if (!tr) { toast('Nothing is playing right now — start a song first', 'music'); break; }
        sendMessage(UI.params.convId, '', { track: tr });
        break;
      }
      case 'send-now-track': {
        const tr = currentTrack(); const tid = d.tid || (UI.sheetCtx && UI.sheetCtx.tid) || UI.params.convId;
        if (!tr) { toast('Nothing is playing right now — start a song first', 'music'); break; }
        if (UI.sheetCtx && UI.sheetCtx.feed) {
          const st = sanitizeTrack(tr);
          const keepKind = UI.sheetCtx.kind === 'thought' ? 'thought' : 'song';
          closeSheetThen(() => { UI.compTrack = st; UI.compErr = ''; openComposerFromPlus(keepKind, false); });
          break;
        }
        if (tid) { UI.msgDrafts[tid] = UI.msgDrafts[tid] || ''; closeSheet(); sendMessage(tid, '', { track: tr }); toast('Track sent', 'music'); }
        break;
      }
      case 'send-track': {
        const tr = UI.trackSearch.results[Number(d.i) || 0];
        if (!tr) break;
        if (UI.sheetCtx && UI.sheetCtx.feed) {
          const st = sanitizeTrack(tr);
          const keepKind = UI.sheetCtx.kind === 'thought' ? 'thought' : 'song';
          UI.trackSearch.q = ''; UI.trackSearch.results = [];
          closeSheetThen(() => { UI.compTrack = st; UI.compErr = ''; openComposerFromPlus(keepKind, false); });
          break;
        }
        const tid = (UI.sheetCtx && UI.sheetCtx.tid) || UI.params.convId;
        if (!tid) break;
        UI.msgDrafts[tid] = UI.msgDrafts[tid] || '';
        closeSheet();
        sendMessage(tid, '', { track: tr });
        toast('Track sent', 'music');
        break;
      }
      case 'toggle-picker': {
        const opening = !UI.picker.open;
        try { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.blur(); } catch (e) {}
        UI.picker.open = opening;
        if (opening) {
          UI.picker.cat = prefs.pickerCat || UI.picker.cat || 'smileys';
          UI.picker.q = ''; UI.picker.limit = 240;
          UI.picker.limitAnimated = 240;
        } else {
          UI.keepFocus = true;
        }
        paint();
        /* v2.4: closing the picker brings the keyboard back; opening hides it */
        if (!opening) focusMsgInput();
        break;
      }
      case 'ep-cat': {
        UI.picker.cat = d.cat || 'smileys'; UI.picker.q = ''; UI.picker.limit = 240;
        prefs.pickerCat = UI.picker.cat; savePrefs();
        paint();
        break;
      }
      case 'ep-clear': UI.picker.q = ''; paint(); break;
      case 'ep-more':
        if (UI.picker.cat === 'animated') UI.picker.limitAnimated = 2000; else UI.picker.limit = 5000;
        paint();
        break;
      case 'emoji': {
        insertEmoji(d.g || '');
        if (UI.picker.open) {
          UI.picker.open = false;
          UI.keepFocus = true;
          paint();
          focusMsgInput();
          try { requestAnimationFrame(() => { if (UI.open && UI.route === 'thread') focusMsgInput(); }); } catch (e) {}
        } else if (UI.route === 'thread') {
          focusMsgInput();
        }
        break;
      }
      case 'send-msg': submitMessage(); break;
      case 'send-photo': sendMedia('image'); break;
      case 'send-video': sendMedia('video'); break;
      case 'new-post-focus': break;
      case 'st-copy': {
        const lk = d.link || '';
        if (!lk) { toast('No link for this track', 'alert'); break; }
        copyText(lk);
        closeSheet();
        break;
      }
      case 'st-to': {
        const tr = UI.sheetCtx && UI.sheetCtx.track;
        const peer = d.uid ? userOf(d.uid) : null;
        const t = peer ? ensureThread(d.uid) : null;
        closeSheet();
        if (!tr || !t) { toast('Could not send that song', 'alert'); break; }
        sendMessage(t.id, '', { track: tr });
        toast('Sent to ' + displayUser(peer.id).name, 'send');
        break;
      }
      case 'mini-open': {
        try { if (window.PlayerUI && PlayerUI.openNp) PlayerUI.openNp({ from: 'social' }); } catch (e) {}
        break;
      }
      case 'mini-toggle': try { if (window.Player) Player.toggle(); } catch (e) {} break;
      case 'mini-next': try { if (window.Player) Player.next(); } catch (e) {} break;
      case 'mini-prev': try { if (window.Player) Player.prev(); } catch (e) {} break;
      case 'pl-view': {
        UI.plView = UI.plView === 'compact' ? 'grid' : 'compact';
        prefs.playlistView = UI.plView; savePrefs();
        UI.lastRouteKey = '';
        paint();
        break;
      }
      case 'prof-pl-view': {
        UI.profPlView = UI.profPlView === 'list' ? 'grid' : 'list';
        prefs.profPlaylistView = UI.profPlView; savePrefs();
        paint();
        break;
      }
      case 'ed-cover-upload': editPickCover(); break;
      case 'ed-cover-clear': if (UI.edit) { UI.edit.coverImg = ''; UI.edit.coverVideo = ''; UI.edit.coverVideoDraft = ''; UI.edit.error = ''; paint(); } break;
      case 'onb-next': onbNext(); break;
case 'onb-skip-name': onbSkipName(); break;
      case 'onb-back': {
        if (UI.onb.step === 2) { UI.onb.step = 1; UI.onb.error = ''; drawOnboarding(); }
        break;
      }
      case 'new-post': {
        openComposerFromPlus('post', false);
        break;
      }
      case 'note-open': {
        UI.noteText = null; UI.noteTrack = true;
        try { const mine = isMe(d.id || '') || lowEmail(emailOfUser(d.id || '') || d.id || '') === myEmail(); if (mine) { const r = myNoteRec(); UI.noteText = r ? r.text : ''; } } catch (e) {}
        openSheet('note', { uid: d.id || myId() });
        break;
      }
      case 'note-track-toggle': {
        try { const inp = sheetEl && sheetEl.querySelector('#s2-note-inp'); if (inp) UI.noteText = inp.value; } catch (e) {}
        UI.noteTrack = UI.noteTrack === false;
        paintSheet();
        break;
      }
      case 'note-save': {
        let tx = UI.noteText != null ? UI.noteText : '';
        try { const inp = sheetEl && sheetEl.querySelector('#s2-note-inp'); if (inp) tx = inp.value; } catch (e) {}
        tx = String(tx || '').trim().slice(0, 100);
        let tr = null;
        if (UI.noteTrack !== false) { try { tr = listeningFor(myId()); } catch (e) {} }
        if (!tx && !tr) { toast('Write a thought or play a song first', 'edit'); break; }
        try {
          const ok = window.LiveCloud && LiveCloud.publishNote ? LiveCloud.publishNote({ text: tx, track: tr || null }) : false;
          if (!ok) { toast('Could not share that note', 'alert'); break; }
        } catch (e) { toast('Could not share that note', 'alert'); break; }
        UI.noteText = null; UI.noteTrack = true;
        closeSheet();
        changed();
        refreshNotesStrip();
        toast('Note shared \u00b7 visible for 24 hours', 'sparkle');
        break;
      }
      case 'note-remove': {
        try { if (window.LiveCloud && LiveCloud.clearNote) LiveCloud.clearNote(); } catch (e) {}
        UI.noteText = null; UI.noteTrack = true;
        closeSheet();
        changed();
        refreshNotesStrip();
        toast('Note removed', 'trash');
        break;
      }
      case 'note-play': {
        const u = displayUser(d.uid || ''); const rec = u ? noteOfUser(u) : null;
        const tr = rec && rec.track ? rec.track : null;
        closeSheetThen(() => { if (tr) playSocialTrack(tr, false); });
        break;
      }
      case 'note-chat': {
        const uidv = d.id || '';
        if (!uidv || isBlocked(uidv)) break;
        closeSheetThen(() => {
          const t = ensureThread(uidv);
          if (!t) { toast('Could not open that chat', 'alert'); return; }
          if (UI.route === 'thread' && UI.params.convId === t.id) paint();
          else go('thread', { convId: t.id });
          setTimeout(() => { try { focusMsgInput(); } catch (e) {} }, 120);
        });
        break;
      }
      case 'plus-menu': openSheet('plus'); break;
      case 'plus-post': closeSheetThen(() => { UI.compTrack = null; UI.compErr = ''; openComposerFromPlus('post', false); }); break;
      case 'plus-thought': {
        /* v3.1.4: Share thoughts auto-attaches the song that's playing now
           (still removable in the composer, or swap it via the music picker). */
        let cur = null; try { cur = currentTrack(); } catch (e) {}
        const autoTr = cur ? sanitizeTrack(cur) : null;
        closeSheetThen(() => { UI.compTrack = autoTr; UI.compErr = ''; openComposerFromPlus('thought', true); });
        break;
      }
      case 'plus-song': {
        UI.sheetCtx = Object.assign({}, UI.sheetCtx || {}, { feed: true });
        openSheet('music', { feed: true });
        break;
      }
      default: break;
    }
  }

  /* ═══════════════════════ painting the shell ═══════════════════════ */
  let root = null, panelEl = null, headEl = null, bodyEl = null, footEl = null, sheetEl = null, viewerEl = null, miniEl = null, onbEl = null;
  let lastHead = '', lastBody = '', lastFoot = '', mounted = false;
  let lastThreadId = '', lastThreadCount = 0;
  /* v2.8.7: feed patch cache — last rendered feed chrome + rendered route */
  let lastFeedTop = null, lastFeedMore = null, lastFeedPosts = '';
  let renderedFeedTopKey = null, renderedFeedMore = null;
  let lastBodyRoute = '';
  /* The composer textarea carries the draft as DOM text, not in UI state —
     strip its inner text so a draft never blocks the in-place feed patch. */
  function feedTopKey(s) {
    return String(s || '').replace(/(<textarea[^>]*>)[\s\S]*?(<\/textarea>)/, '$1$2');
  }
  let scrollRaf = 0;

  function bodyHtml() {
    switch (UI.route) {
      case 'feed': return bodyFeed();
      case 'post': return bodyPost();
      case 'discover': return bodyDiscover();
      case 'profile': return bodyProfile();
      case 'editprofile': return bodyEdit();
      case 'connections': return bodyConnections();
      case 'artists': return bodyArtists();
      case 'activity': return bodyActivity();
      case 'playlist': return bodyPlaylist();
      case 'inbox': return bodyInbox();
      case 'thread': return bodyThread();
      default: return bodyFeed();
    }
  }
  function footHtml() {
    const r = UI.route;
    if (r === 'thread') {
      const t = threadById(UI.params.convId);
      if (!t) return '';
      /* v2.5.2: emoji picker removed from chat - emojis come from the keyboard
         and still render/animate inside message bubbles. */
      return `<div class="s2-foot-t">${composerHtml(t)}</div>`;
    }
    if (r === 'post') return commentBarHtml();
    if (r === 'feed' || r === 'discover' || r === 'inbox' || (r === 'profile' && isMe(UI.params.userId || myId()))) return socialNav(r);
    return '';
  }
  function openComposerFromPlus(kind, focus) {
    if (UI.picker.open) UI.picker.open = false;
    dropAllInners();
    UI.compKind = kind || 'post';
    UI.focusComp = !!focus;
    if (UI.route !== 'feed') go('feed', {});
    else paint();
    try { if (bodyEl) bodyEl.scrollTop = 0; } catch (e) {}
    try { const c = root && root.querySelector('#s2-composer'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'start' }); } catch (e) {}
  }
  function captureFocus() {
    try {
      const el = document.activeElement;
      if (!el || !root || !root.contains(el)) return null;
      let key = el.id || el.getAttribute('data-s2inp') || '';
      if (!key) return null;
      const start = typeof el.selectionStart === 'number' ? el.selectionStart : null;
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : null;
      return { key, start, end };
    } catch (e) { return null; }
  }
  function restoreFocus(f) {
    if (!f) return;
    let el = null;
    try {
      if (f.key === 's2-msg-input') el = root.querySelector('#s2-msg-input');
      else if (f.key === 'comp-text') el = root.querySelector('[data-s2inp="comp-text"]');
      else el = root.querySelector(`[data-s2inp="${f.key}"]`);
      if (!el || el === document.activeElement) return;
      if (el.offsetParent === null) return;
      el.focus({ preventScroll: true });
      if (f.start != null && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(f.start, f.end == null ? f.start : f.end); } catch (er) {}
      }
    } catch (e) {}
  }
  /* v3.1.2: smooth, compositor-friendly scroll to the newest message.
     Earlier this jumped scrollTop = scrollHeight on every composer keystroke,
     which is what made typing feel like the thread was snapping at you. */
  function scrollBottomSoon(opts) {
    UI.scrollBottom = true;
    if (scrollRaf) return;
    scrollRaf = 1;
    const run = () => {
      scrollRaf = 0;
      if (!(UI.open && UI.route === 'thread' && bodyEl)) return;
      UI.scrollBottom = false;
      const top = Math.max(0, bodyEl.scrollHeight - bodyEl.clientHeight);
      const dist = top - bodyEl.scrollTop;
      if (dist <= 2) return;
      const still = document.documentElement.classList.contains('motion-off') || document.documentElement.classList.contains('perf-extreme');
      const instant = (opts && opts.instant) || still;
      if (!instant && bodyEl.scrollTo) {
        try { bodyEl.scrollTo({ top, behavior: 'smooth' }); return; } catch (e) {}
      }
      bodyEl.scrollTop = top;
    };
    if (window.requestAnimationFrame) requestAnimationFrame(run);
    else setTimeout(run, 16);
  }
  /* Follow only when the reader is already parked near the tail — scrolling up
     to read history must never be yanked back by an incoming message or by
     the composer growing under the finger. */
  function followBottomSoon() {
    if (!bodyEl) return;
    const near = bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight < 180;
    if (near) scrollBottomSoon();
  }
  let miniProgEl = null;
  function miniTrackKey(cur) { return cur ? String(cur.video_id || cur.id || cur.title || '') : ''; }
  function syncMiniState() {
    if (!miniEl || miniEl.hidden) return;
    let playing = false;
    try { playing = !!(window.Player && Player.playing); } catch (e) {}
    miniEl.classList.toggle('paused', !playing);
    const em = miniEl.querySelector('.s2-mini-txt em');
    const st = playing ? 'Now playing' : 'Paused';
    if (em && em.textContent !== st) em.textContent = st;
    const btn = miniEl.querySelector('[data-sact="mini-toggle"]');
    if (btn) {
      const lab = playing ? 'Pause' : 'Play';
      if (btn.getAttribute('aria-label') !== lab) btn.setAttribute('aria-label', lab);
      btn.classList.toggle('is-playing', playing);
    }
  }
  function syncMini(force) {
    if (!miniEl) return;
    let cur = null, pos = 0, dur = 0;
    try { cur = window.Player && Player.current; pos = window.Player ? Player.pos || 0 : 0; dur = window.Player ? Player.dur || 0 : 0; } catch (e) {}
    if (!cur) {
      if (!miniEl.hidden) miniEl.hidden = true;
      if (UI.miniKey) { UI.miniKey = ''; miniEl.innerHTML = ''; }
      return;
    }
    /* v2.5: keep the mini player out of the chat — listener is reading messages */
    if (UI.route === 'thread') { if (!miniEl.hidden) miniEl.hidden = true; return; }
    const key = miniTrackKey(cur);
    if (force || key !== UI.miniKey || !miniEl.querySelector('.s2-mini-tap')) {
      UI.miniKey = key;
      const thumb = cur.thumbnail || cur.artworkUrl || '';
      const art = imageSrc(thumb);
      miniEl.innerHTML = `<button class="s2-mini-tap" type="button" data-sact="mini-open" aria-label="Open now playing">
          <span class="s2-mini-art">${art ? `<img src="${esc(srcFor(art))}" alt="" decoding="async" onerror="this.remove()">` : ''}<i>${ic('music', 18)}</i></span>
          <span class="s2-mini-txt"><em>Now playing</em><b>${esc(cur.title || 'Now playing')}</b><span>${esc(cur.artist || '')}</span></span>
          <span class="s2-mini-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <span class="s2-mini-ctl">
          <button class="s2-mini-btn" type="button" data-sact="mini-prev" aria-label="Previous track">${ic('prev', 18)}</button>
          <button class="s2-mini-btn play" type="button" data-sact="mini-toggle" aria-label="Pause"><i class="mp-play">${ic('play', 17)}</i><i class="mp-pause">${ic('pause', 17)}</i></button>
          <button class="s2-mini-btn" type="button" data-sact="mini-next" aria-label="Next track">${ic('next', 18)}</button>
        </span>
        <button class="s2-mini-prog" type="button" data-mini-prog aria-label="Seek"><i></i></button>`;
      miniProgEl = null;
    }
    if (miniEl.hidden) miniEl.hidden = false;
    syncMiniState();
    const bar = miniProgEl && miniProgEl.isConnected ? miniProgEl : (miniProgEl = miniEl.querySelector('.s2-mini-prog i'));
    if (bar) {
      const pct = dur > 0 ? Math.max(0, Math.min(1, pos / dur)) : 0;
      const tf = 'scaleX(' + pct.toFixed(4) + ')';
      if (bar.style.transform !== tf) bar.style.transform = tf;
    }
  }
  /* v2.8.0: play/pause repaints only the affected bits — never a full paint() */
  function refreshPlaybackDom() {
    try { syncMini(); } catch (e) {}
    try {
      if (!UI.open || !root) return;
      let curId = '', playing = false;
      try { const c = window.Player && Player.current; curId = c ? String(c.video_id || '') : ''; playing = !!(window.Player && Player.playing); } catch (e) {}
      const rows = root.querySelectorAll('.s2-track[data-vid]');
      for (let i = 0; i < rows.length; i++) {
        const el = rows[i];
        const on = !!(curId && el.dataset.vid === curId && playing);
        if (el.classList.contains('playing') !== on) el.classList.toggle('playing', on);
      }
    } catch (e) {}
  }
  /* v2.8.0: instant Back — the outgoing view's DOM is kept alive (decoded
     avatars, covers, layout) and restored on return instead of re-parsed. */
  const snapCache = new Map();
  let snapKeyLive = '';
let rootFadeR1 = 0, rootFadeR2 = 0, rootSettleT = 0;
/* v3.0.1: the Social window opens as a pure opacity fade. The root is built
   while hidden, painted once, then faded in on the compositor. Directional
   page settles on root-tab switches use the Web Animations API so they never
   fight the stylesheet's route animation rules. */
function settleRoot(dir) {
  /* v3.1.2: Social root switches use the exact same settle as dock tab
     switches — one keyframe class, one duration, one easing. */
  if (!bodyEl) return;
  try {
    bodyEl.classList.remove('s2-switch-in');
    void bodyEl.offsetWidth;
    bodyEl.classList.add('s2-switch-in');
    if (rootSettleT) clearTimeout(rootSettleT);
    rootSettleT = setTimeout(() => { try { bodyEl.classList.remove('s2-switch-in'); } catch (e) {} rootSettleT = 0; }, 420);
  } catch (e) {}
}
  function snapSave(key, top) {
    if (!key || !bodyEl) return;
    try {
      snapCache.delete(key);
      snapCache.set(key, { html: bodyEl.innerHTML, top: top || 0, fresh: lastBody || '' });
      while (snapCache.size > 6) snapCache.delete(snapCache.keys().next().value);
    } catch (e) {}
  }
  function snapReconcileInbox(freshHtml) {
    try {
      const tmp = document.createElement('div');
      tmp.innerHTML = freshHtml;
      const freshRows = tmp.querySelectorAll('.s2-chatrow[data-tid]');
      for (let i = 0; i < freshRows.length; i++) {
        const fr = freshRows[i];
        const id = fr.getAttribute('data-tid') || '';
        let cur = null;
        try { cur = bodyEl.querySelector('.s2-chatrow[data-tid="' + id.replace(/["\\]/g, '\\$&') + '"]'); } catch (e) { cur = null; }
        if (!cur) continue;
        if (cur.outerHTML !== fr.outerHTML) { try { cur.replaceWith(fr.cloneNode(true)); } catch (e) {} }
      }
    } catch (e) {}
  }
  function paint() {
    if (!mounted || !root) return;
    if (!UI.open) {
      snapCache.clear(); snapKeyLive = '';
      UI.justOpened = false; UI.rootSettle = 0;
      if (rootFadeR1) { cancelAnimationFrame(rootFadeR1); rootFadeR1 = 0; }
      if (rootFadeR2) { cancelAnimationFrame(rootFadeR2); rootFadeR2 = 0; }
      root.classList.remove('on', 's2-fadein'); root.setAttribute('aria-hidden', 'true');
      delete root.dataset.pthemeView; root.classList.remove('has-wptheme');
      try { bodyEl.classList.remove('s2-root-fwd', 's2-root-back'); } catch (e) {}
      try { document.documentElement.classList.remove('s2-open', 's2-in-thread', 's2-has-mini'); } catch (e) {}
      try { root.classList.remove('s2-post-route'); } catch (e) {}
      lastHead = lastBody = lastFoot = '';
      lastFeedTop = null; renderedFeedTopKey = null; lastFeedMore = renderedFeedMore = null; lastBodyRoute = '';
      lastThreadId = ''; lastThreadCount = 0; UI.navDir = '';
      stopPickerHydration();
      if (onbEl) onbEl.hidden = true;
      paintSheet(); paintViewer();
      return;
    }
    const justOpened = !!UI.justOpened;
    UI.justOpened = false;
    if (justOpened) {
      if (rootFadeR1) { cancelAnimationFrame(rootFadeR1); rootFadeR1 = 0; }
      if (rootFadeR2) { cancelAnimationFrame(rootFadeR2); rootFadeR2 = 0; }
      root.classList.remove('on');
      root.classList.add('s2-fadein');
    } else if (!root.classList.contains('s2-fadein')) {
      root.classList.add('on');
    }
    root.setAttribute('aria-hidden', justOpened ? 'true' : 'false');
    try {
      document.documentElement.classList.add('s2-open');
      document.documentElement.classList.toggle('s2-in-thread', UI.route === 'thread');
    } catch (e) {}
    try { syncProfileWindowTheme(); } catch (e) {}
    try { bindSocialKb(); syncSocialKb(); } catch (e) {}
    try { bodyEl.classList.remove('s2-route-in', 's2-route-back'); } catch (e) {}
    const f = UI.keepFocus ? captureFocus() : null;
    UI.keepFocus = false;
    const p = UI.params || {};
    const routeKey = UI.route + '|' + (p.convId || p.postId || p.userId || p.id || '') + '|' + (p.kind || '');
    const routeChanged = routeKey !== UI.lastRouteKey;
    const prevTop = bodyEl.scrollTop;
    const navDirNow = UI.navDir || '';
    if (routeChanged && navDirNow === 'in' && UI.lastRouteKey) snapSave(UI.lastRouteKey, prevTop);
    if (routeChanged && navDirNow === 'out') snapKeyLive = '';
    const head = headHtml();
    const threadNow = UI.route === 'thread' ? threadById(p.convId) : null;
    /* v2.8.12: open-thread hot path. Sending or receiving a message used to
       regenerate the ENTIRE thread HTML (Segmenter + emoji lookups for every
       bubble) and then diff it again. Same-thread paints now append only the
       new rows (1) or patch rows whose HTML changed (2) straight into the DOM. */
    let fastThread = 0;
    if (threadNow && !routeChanged && !UI.forceThreadBody && lastThreadId === String(p.convId || '')) {
      const holderPre = bodyEl.querySelector('#s2-messages');
      if (holderPre) {
        const nPre = (threadNow.msgs || []).length;
        if (nPre > lastThreadCount) {
          const wrapF = document.createElement('div');
          wrapF.innerHTML = threadMessagesHtml(threadNow, lastThreadCount, true);
          while (wrapF.firstChild) holderPre.insertBefore(wrapF.firstChild, null);
          fastThread = 1;
        } else if (nPre === lastThreadCount) {
          patchThreadRows(holderPre, threadNow);
          fastThread = 2;
        }
      }
    }
    let body = fastThread ? lastBody : bodyHtml();
    const foot = footHtml();
    panelEl.className = 's2-panel is-' + UI.route + (UI.route === 'profile' || UI.route === 'editprofile' ? ' is-profile' : '');
    if (head !== lastHead) { headEl.innerHTML = head; lastHead = head; }
    if (!fastThread && body !== lastBody) {
      let appended = false;
      /* v2.8.7: same feed, same chrome — swap only the post cards that changed
         (like / save / comment). Composer, textarea, images and scroll stay put. */
      let patched = false;
      if (!routeChanged && UI.route === 'feed' && lastBodyRoute === 'feed' && lastFeedTop != null &&
          lastFeedMore === renderedFeedMore && feedTopKey(lastFeedTop) === renderedFeedTopKey) {
        try {
          const holderPosts = bodyEl.querySelector('.s2-feed > .s2-posts');
          if (holderPosts) {
            const tmp = document.createElement('div');
            tmp.innerHTML = lastFeedPosts;
            const cur = Array.from(holderPosts.children);
            const next = Array.from(tmp.children);
            const curArts = cur.filter((el) => el.hasAttribute && el.hasAttribute('data-post'));
            const nextArts = next.filter((el) => el.hasAttribute && el.hasAttribute('data-post'));
            const sameOrder = cur.length === next.length && curArts.length === nextArts.length && curArts.length > 0 &&
              curArts.every((el, i) => el.getAttribute('data-post') === nextArts[i].getAttribute('data-post'));
            if (sameOrder) {
              for (let i = 0; i < next.length; i++) {
                if (cur[i].outerHTML !== next[i].outerHTML) {
                  try { cur[i].replaceWith(next[i]); } catch (e) {}
                }
              }
              patched = true;
              renderedFeedTopKey = feedTopKey(lastFeedTop);
              renderedFeedMore = lastFeedMore;
            }
          }
        } catch (e) { patched = false; }
      }
      const holderNow = threadNow && !routeChanged && lastThreadId === String(p.convId || '') ? bodyEl.querySelector('#s2-messages') : null;
      if (holderNow) {
        const n = (threadNow.msgs || []).length;
        if (n > lastThreadCount) {
          /* append only the new rows — existing bubbles, images and scroll stay put */
          const wrap = document.createElement('div');
          wrap.innerHTML = threadMessagesHtml(threadNow, lastThreadCount);
          while (wrap.firstChild) holderNow.insertBefore(wrap.firstChild, null);
          appended = true;
        } else if (n === lastThreadCount) {
          /* v2.9.2: reactions / edits / ticks patch only the touched row by
             fingerprint, keeping every other bubble, image and the scroll
             position intact without rebuilding the thread HTML. */
          patchThreadRows(holderNow, threadNow);
          appended = true;
        }
      }
      let restoredTop = -1;
      const rootRoute = UI.route === 'feed' || UI.route === 'discover' || UI.route === 'inbox' || (UI.route === 'profile' && isMe(p.userId || myId()));
      const snapAllowed = navDirNow === 'out' || (navDirNow === 'in' && rootRoute);
      const snap = (!appended && routeChanged && snapAllowed && UI.route !== 'thread') ? snapCache.get(routeKey) : null;
      if (snap && snap.html) {
        bodyEl.innerHTML = snap.html;
        restoredTop = snap.top || 0;
        snapCache.delete(routeKey);
        if (UI.route === 'inbox') snapReconcileInbox(body);
        /* v2.8.3: root tabs restore their cached DOM instantly on switch. If the
           data changed while away, refresh quietly after the frame lands. */
        if (navDirNow === 'in' && rootRoute && snap.fresh !== body) {
          lastBody = '';
          const wantKey = entryKey(UI.route, UI.params);
          setTimeout(() => {
            try {
              if (!UI.open) return;
              if (entryKey(UI.route, UI.params) !== wantKey) return;
              if (Date.now() - lastUserScroll < 220) return;
              const ae = document.activeElement;
              if (ae && root && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) return;
              const keepTop = bodyEl.scrollTop;
              const f2 = captureFocus();
              UI.lastRouteKey = '';
              lastBody = '';
              paint();
              bodyEl.scrollTop = keepTop;
              if (f2) restoreFocus(f2);
            } catch (e) {}
          }, 420);
        }
      } else if (!appended && !patched) bodyEl.innerHTML = body;
      if (!patched) {
        lastBodyRoute = UI.route;
        if (UI.route === 'feed') { renderedFeedTopKey = feedTopKey(lastFeedTop); renderedFeedMore = lastFeedMore; }
      }
      lastBody = body;
      msgSeekRows = null;
      lastThreadId = threadNow ? String(p.convId || '') : '';
      lastThreadCount = threadNow ? (threadNow.msgs || []).length : 0;
      if (UI.route === 'thread') {
        const ft = UI.forceThreadBody && !appended ? UI.forceThreadBody : null;
        UI.forceThreadBody = null;
        if (ft) {
          bodyEl.scrollTop = ft.prevTop + Math.max(0, bodyEl.scrollHeight - ft.prevH);
        } else if (routeChanged || appended || UI.scrollBottom) {
          UI.scrollBottom = false;
          requestAnimationFrame(() => { try { bodyEl.scrollTop = bodyEl.scrollHeight; } catch (e) {} });
          try { bodyEl.scrollTop = bodyEl.scrollHeight; } catch (e) {}
        } else bodyEl.scrollTop = prevTop;
      } else if (restoredTop >= 0) bodyEl.scrollTop = restoredTop;
      else if (routeChanged) bodyEl.scrollTop = 0;
      else bodyEl.scrollTop = prevTop;
      if (restoredTop >= 0) { try { paintPresenceDom(); } catch (e) {} }
    } else if (routeChanged) {
      bodyEl.scrollTop = UI.route === 'thread' ? bodyEl.scrollHeight : 0;
    }
    /* v2.8.12: state bookkeeping for the open-thread fast path (DOM already patched). */
    if (fastThread) {
      msgSeekRows = null;
      lastThreadId = String(p.convId || '');
      lastThreadCount = (threadNow.msgs || []).length;
      if (fastThread === 1 && UI.route === 'thread') {
        /* v3.1.2: new row appended. Own sends always ease down; incoming rows
           only follow when the reader is already parked at the tail. */
        UI.scrollBottom = false;
        const msgsNow = (threadNow && threadNow.msgs) || [];
        const newest = msgsNow[msgsNow.length - 1];
        const mineNew = !!(newest && lowEmail(newest.from) === myEmail());
        if (mineNew) scrollBottomSoon();
        else followBottomSoon();
      }
    }
    if (foot !== lastFoot) { footEl.innerHTML = foot; lastFoot = foot; }
    footEl.hidden = !foot;
    if (UI.route === 'thread' && foot) {
      const ta = root.querySelector('#s2-msg-input');
      if (ta) {
        const dv = msgInputValue(UI.params.convId);
        if (ta.value !== dv) { ta.value = dv; try { autoGrow(ta); } catch (e) {} }
      }
    }
    if (routeChanged && navDirNow && navDirNow !== 'none' && UI.route !== 'thread') {
      try { bodyEl.classList.add(navDirNow === 'out' ? 's2-route-back' : 's2-route-in'); } catch (e) {}
    }
    if (routeChanged) UI.navDir = '';
    UI.lastRouteKey = routeKey;
    if (UI.route === 'thread') {
      const ta = root.querySelector('#s2-msg-input');
      if (ta) autoGrow(ta);
      if (routeChanged) requestAnimationFrame(() => { try { bodyEl.scrollTop = bodyEl.scrollHeight; } catch (e) {} });
    }
    if (f) restoreFocus(f);
    if (UI.focusComp) focusComp();
    UI.pendingSendAnim = '';
    hydratePicker();
    try { settleEmojiAnims(); } catch (e) {}
    paintSheet();
    paintViewer();
    /* v2.8.8: swap chat-row previews to dots / restore them after any repaint */
    try { paintPresenceDom(); } catch (e) {}
    /* updateBadgeDom() ends with paintBrand(), so the brand is refreshed once here */
    updateBadgeDom();
    syncMini();
    syncMsgSeek();
    if (UI.route === 'playlist') { try { filterSocialPlaylist(); } catch (e) {} }
    drawOnboarding();
    try { hydrateArtistThumbs(bodyEl); } catch (e) {}
    syncDock();
    try {
      root.classList.toggle('s2-post-route', UI.route === 'post' || UI.route === 'thread');
      document.documentElement.classList.toggle('s2-has-mini', !!document.querySelector('#mini-player') && !document.querySelector('#mini-player').classList.contains('hidden'));
    } catch (e) {}
    try { syncMsgPop(); } catch (e) {}
    if (justOpened) {
      /* two frames: frame 1 paints the fully-built root hidden, frame 2 fades it in */
      rootFadeR1 = requestAnimationFrame(() => {
        rootFadeR1 = 0;
        rootFadeR2 = requestAnimationFrame(() => {
          rootFadeR2 = 0;
          try {
            if (!UI.open) { root.classList.remove('s2-fadein'); return; }
            root.classList.remove('s2-fadein');
            root.classList.add('on');
            root.setAttribute('aria-hidden', 'false');
          } catch (e) { try { root.classList.remove('s2-fadein'); root.classList.add('on'); } catch (e2) {} }
        });
      });
    } else if (routeChanged && UI.rootSettle && (UI.route === 'feed' || UI.route === 'discover' || UI.route === 'inbox' || UI.route === 'profile')) {
      settleRoot(UI.rootSettle);
    }
    UI.rootSettle = 0;
  }
  /* v2.8.12: the Moetify dock + its single #mini-player are the only mini
     player now, also inside Social. Toggle the classes the dock reads and
     hand the live tab state to App so the tabbar can morph in place. */
  function syncDock() {
    try {
      const hasMini = !!(window.Player && Player.current) && UI.open && UI.route !== 'thread';
      if (root) root.classList.toggle('has-mini', hasMini);
      document.documentElement.classList.toggle('has-mini', hasMini && UI.open);
      if (window.App && App.syncSocialTabbar) App.syncSocialTabbar(UI);
    } catch (e) {}
  }

  /* ═══════════════════════ events ═══════════════════════ */
  let suppressClickUntil = 0;
  /* v2.8.10: swipe-right to reply on chat messages. The bubble column follows
     the finger at 1:1 (rubber band past the threshold), a reply pill fades in
     behind it, haptic ticks at the arm point, and releasing snaps the column
     home while the reply strip slides into the composer - no full repaint. */
  let swipeReply = null;
  /* v2.9.2: hold a message bubble (like Instagram) to open the action sheet.
     A slow press arms the reply swipe immediately; holding still for 420ms
     opens the sheet and swallows the release so no swipe/tap fires after. */
  const PRESS_MS = 420, PRESS_SLOP = 9;
  function pressCancel(s) {
    const p = s && s.press;
    if (!p) return false;
    if (p.timer) { clearTimeout(p.timer); p.timer = 0; }
    p.done = true;
    try { if (s.col) s.col.classList.remove('s2-pressing'); } catch (e) {}
    return true;
  }
  function pressArm(s) {
    const p = s.press;
    s.col.classList.add('s2-pressing');
    p.timer = setTimeout(() => {
      p.timer = 0;
      if (p.done || swipeReply !== s) return;
      p.done = true;
      const pc = s.col.classList.contains('s2-pressing');
      try { s.col.classList.remove('s2-pressing'); } catch (e) {}
      try { haptic(12); } catch (e) {}
      suppressClickUntil = Date.now() + 420;
      const tid = s.tid, mid = s.mid;
      s.longFired = true;
      swipeCleanup();
      if (pc && tid && mid) openMsgActions(tid, mid, s.row);
    }, PRESS_MS);
    swipeReply.press = p;
  }
  function openMsgActions(tid, mid, row) {
    if (!threadById(tid) || !findMsg(tid, mid)) return;
    openMsgPop(tid, mid, row || null);
  }
  /* v2.9.4: floating WhatsApp/Instagram-style message popover - a compact
     card anchored to the held bubble: horizontal emoji reactions on top,
     horizontal action pills below. No full-screen sheet, no backdrop. */
  let msgPop = null;
  function closeMsgPop() {
    const p = msgPop; if (!p) return;
    msgPop = null;
    try { document.removeEventListener('pointerdown', p.outside, true); } catch (e) {}
    try { window.removeEventListener('resize', p.repos); } catch (e) {}
    try { if (bodyEl) bodyEl.removeEventListener('scroll', p.onScroll, true); } catch (e) {}
    try { if (window.UI && UI.topLayer && UI.topLayer() === p.layer) UI.closeLayer(p.layer); } catch (e) {}
    try { if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el); } catch (e) {}
  }
  function positionMsgPop(p) {
    const row = p.row && p.row.isConnected ? p.row : null;
    const el = p.el;
    if (!row || !el) return;
    const r = row.getBoundingClientRect();
    const vw = window.innerWidth || 390, vh = window.innerHeight || 700;
    const pw = el.offsetWidth, ph = el.offsetHeight;
    const edge = 10, gap = 10;
    let top;
    if (r.top - ph - gap >= edge + 6) top = r.top - ph - gap;
    else if (r.bottom + ph + gap <= vh - edge - 6) top = r.bottom + gap;
    else top = Math.max(edge + 6, Math.min(vh - ph - edge - 8, r.top - ph - gap));
    const mine = row.classList.contains('mine');
    let left = mine ? r.right - pw : r.left;
    left = Math.max(edge, Math.min(vw - pw - edge, left));
    el.style.top = Math.round(top) + 'px';
    el.style.left = Math.round(left) + 'px';
    el.style.transformOrigin = (mine ? '88%' : '12%') + (top < r.top ? ' 100%' : ' 0%');
  }
  function openMsgPop(tid, mid, row) {
    const m = findMsg(tid, mid);
    if (!threadById(tid) || !m) return;
    closeMsgPop();
    const mine = lowEmail(m.from) === myEmail();
    const canEdit = mine && !!m.text;
    const hasImg = !!(m.media && m.media.type === 'image' && m.media.url);
    const reacts = POPULAR_EMOJI.slice(0, 8).map((g) => {
      const it = emojiItem(g); const glyph = it ? it.g : g;
      return `<button class="s2-mpop-e" type="button" data-sact="react-pick" data-tid="${esc(tid)}" data-mid="${esc(mid)}" data-g="${esc(glyph)}" aria-label="React ${esc(glyph)}">${esc(glyph)}</button>`;
    }).join('');
    const svgIc = (d) => `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const ICO_REPLY = svgIc('<path d="M9.5 14.2L4.3 9l5.2-5.2"/><path d="M4.6 9h10.6a5.2 5.2 0 0 1 0 10.4H10"/>');
    const ICO_FWD = svgIc('<path d="M14.5 14.2L19.7 9l-5.2-5.2"/><path d="M19.4 9H8.8a5.2 5.2 0 0 0 0 10.4H14"/>');
    const ICO_COPY = svgIc('<rect x="8.5" y="8.5" width="11" height="11" rx="2.2"/><path d="M15.5 8.5V6.2A1.7 1.7 0 0 0 13.8 4.5H6.2A1.7 1.7 0 0 0 4.5 6.2v7.6a1.7 1.7 0 0 0 1.7 1.7h2.3"/>');
    const opt = (sact, icon, label, cls) => `<button class="s2-mpop-o${cls ? ' ' + cls : ''}" type="button" data-sact="${sact}" data-tid="${esc(tid)}" data-mid="${esc(mid)}" aria-label="${label}">${icon}<span>${label}</span></button>`;
    const opts = [
      opt('msg-reply', ICO_REPLY, 'Reply'),
      opt('msg-forward', ICO_FWD, 'Forward'),
      (m.text || m.postShare) ? opt('msg-copy', ICO_COPY, 'Copy') : '',
      canEdit ? opt('msg-edit', ic('edit', 19), 'Edit') : '',
      hasImg ? opt('msg-save-image', ic('download', 19), 'Save') : '',
      mine ? opt('msg-delete', ic('trash', 19), 'Delete', 'danger') : '',
    ].join('');
    const el = document.createElement('div');
    el.id = 's2-msgpop'; el.className = 's2-msgpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Message actions');
    el.innerHTML = `<div class="s2-mpop-emoji">${reacts}</div><div class="s2-mpop-opts">${opts}</div>`;
    const host = root || document.body;
    host.appendChild(el);
    const p = { tid, mid, el, row: row || document.querySelector('.s2-mrow[data-msg="' + String(mid).replace(/["\\]/g, '\\$&') + '"]'), layer: null };
    p.repos = () => { try { positionMsgPop(p); } catch (e) {} };
    p.onScroll = () => {
      try {
        if (!p.row || !p.row.isConnected) { closeMsgPop(); return; }
        const r = p.row.getBoundingClientRect();
        if (r.bottom < 4 || r.top > (window.innerHeight || 700) - 4) { closeMsgPop(); return; }
        positionMsgPop(p);
      } catch (e) {}
    };
    p.outside = (ev) => {
      if (msgPop !== p) return;
      if (p.el && p.el.contains(ev.target)) return;
      closeMsgPop();
    };
    p.layer = { __msgpop: true, close() { if (msgPop === p) closeMsgPop(); } };
    msgPop = p;
    positionMsgPop(p);
    document.addEventListener('pointerdown', p.outside, true);
    window.addEventListener('resize', p.repos);
    try { if (bodyEl) bodyEl.addEventListener('scroll', p.onScroll, { passive: true, capture: true }); } catch (e) {}
    try { if (window.UI && UI.pushLayer) UI.pushLayer(p.layer); } catch (e) {}
    requestAnimationFrame(() => { if (msgPop === p) { try { positionMsgPop(p); } catch (e) {} el.classList.add('on'); } });
    try { haptic(5); } catch (e) {}
  }
  function syncMsgPop() {
    if (!msgPop) return;
    const p = msgPop;
    if (UI.route !== 'thread' || UI.params.convId !== p.tid || !findMsg(p.tid, p.mid)) { closeMsgPop(); return; }
    try {
      const sel = '.s2-mrow[data-msg="' + String(p.mid).replace(/["\\]/g, '\\$&') + '"]';
      const row = bodyEl && bodyEl.querySelector(sel);
      if (!row) { closeMsgPop(); return; }
      p.row = row;
      requestAnimationFrame(() => { if (msgPop === p) { try { positionMsgPop(p); } catch (e) {} } });
    } catch (e) { closeMsgPop(); }
  }
  function swipeCleanup() {
    window.removeEventListener('pointermove', swipeMove);
    window.removeEventListener('pointerup', swipeEnd);
    window.removeEventListener('pointercancel', swipeEnd);
    const s = swipeReply;
    if (!s) return null;
    pressCancel(s);
    try { if (s.row && s.row.releasePointerCapture && s.pid != null) s.row.releasePointerCapture(s.pid); } catch (e) {}
    try { if (s.col) s.col.style.transition = ''; } catch (e) {}
    swipeReply = null;
    return s;
  }
  function startSwipe(row, e) {
    const col = row.querySelector('.s2-mcol');
    const ind = row.querySelector('.s2-swipe-ic');
    if (!col) return;
    swipeReply = { pid: e.pointerId, row, col, ind, x0: e.clientX, y0: e.clientY, dx: 0, axis: '', max: 84, ready: false, tid: row.dataset.tid || '', mid: row.dataset.msg || '', longFired: false, press: { timer: 0, done: false } };
    pressArm(swipeReply);
    try { row.setPointerCapture && e.pointerId != null && row.setPointerCapture(e.pointerId); } catch (er) {}
    window.addEventListener('pointermove', swipeMove, { passive: false });
    window.addEventListener('pointerup', swipeEnd);
    window.addEventListener('pointercancel', swipeEnd);
  }
  function swipeMove(e) {
    const s = swipeReply;
    if (!s || e.pointerId !== s.pid) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.axis) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      /* moved past the slop before the hold fired -> it is a drag/scroll or
         a fast swipe, not a long-press */
      if (s.press && Math.hypot(dx, dy) > PRESS_SLOP) pressCancel(s);
      /* vertical first = the user is scrolling; left = nothing to do */
      if (Math.abs(dy) >= Math.abs(dx) * 1.05 || dx <= 0) { swipeCleanup(); return; }
      s.axis = 'h';
      s.row.classList.add('s2-swiping');
      s.col.style.transition = 'none';
    }
    if (e.cancelable) { try { e.preventDefault(); } catch (er) {} }
    const max = s.max;
    let d = dx;
    if (d > max) d = max + (d - max) * 0.16;       /* rubber band past arm point */
    if (d > max + 22) d = max + 22;
    s.dx = d;
    s.col.style.transform = 'translate3d(' + d.toFixed(1) + 'px,0,0)';
    const prog = Math.max(0, Math.min(1, d / 52));
    if (s.ind) {
      s.ind.style.opacity = prog.toFixed(2);
      s.ind.style.transform = 'scale(' + (0.55 + prog * 0.45).toFixed(2) + ') translateX(' + Math.max(0, (d - 34) * 0.18).toFixed(1) + 'px)';
    }
    const ready = d >= 58;
    if (ready !== s.ready) {
      s.ready = ready;
      s.row.classList.toggle('sw-ready', ready);
      if (ready) { try { haptic(7); } catch (er) {} }
    }
  }
  function swipeEnd(e) {
    const s = swipeReply;
    if (!s || (e && e.pointerId !== s.pid)) return;
    swipeCleanup();
    if (s.longFired) return;
    if (s.axis !== 'h') return;
    const arm = s.ready || s.dx >= 58;
    s.col.style.transition = 'transform .24s cubic-bezier(.22,1.1,.36,1)';
    s.col.style.transform = 'translate3d(0,0,0)';
    if (s.ind) {
      s.ind.style.transition = 'opacity .18s ease, transform .22s cubic-bezier(.22,1,.36,1)';
      s.ind.style.opacity = '0';
      s.ind.style.transform = 'scale(.55)';
    }
    s.row.classList.remove('sw-ready', 's2-swiping');
    setTimeout(() => {
      try {
        s.col.style.transition = '';
        s.col.style.transform = '';
        if (s.ind) { s.ind.style.transition = ''; s.ind.style.transform = ''; }
      } catch (er) {}
    }, 280);
    suppressClickUntil = Date.now() + 340;
    if (arm) armReplyFromSwipe(s.tid, s.mid);
  }
  function armReplyFromSwipe(tid, mid) {
    try {
      if (UI.route !== 'thread' || !UI.params || UI.params.convId !== tid) return;
      const t = threadById(tid);
      const m = t && (t.msgs || []).find((x) => x.id === mid);
      if (!m) return;
      UI.editMsg = null;
      UI.reply = { threadId: tid, msgId: mid };
      const wrap = footEl && footEl.querySelector('.s2-comp-wrap');
      if (wrap) {
        const old = wrap.querySelector('.s2-strip');
        if (old && old.querySelector('[data-sact="cancel-reply"]')) {
          const b = old.querySelector('.s2-strip-txt b');
          const em = old.querySelector('.s2-strip-txt em');
          if (b) b.textContent = 'Replying to ' + displayUser(m.from).name;
          if (em) em.textContent = msgPreview(m).slice(0, 80);
          old.classList.remove('s2-strip-pop'); void old.offsetWidth; old.classList.add('s2-strip-pop');
        } else {
          if (old) old.remove();
          wrap.insertAdjacentHTML('afterbegin', replyStripHtml(m));
        }
        const ta = wrap.querySelector('#s2-msg-input');
        if (ta) ta.placeholder = 'Message.';
      }
      /* the footer was patched in place - sync the cached markup so the next
         paint compares against what is actually on screen */
      try { if (footEl) lastFoot = footHtml(); } catch (er) {}
      try { haptic(4); } catch (er) {}
      focusMsgInput();
    } catch (er) {}
  }
  function handleRootClick(e) {
    const t0 = e.target && e.target.closest ? e.target.closest('[data-sact]') : null;
    /* v3.0.1: the reply/edit strip Cancel X (and the composer controls) must
       work immediately after a swipe-reply - never swallow those clicks. */
    const stripTap = !!(t0 && (t0.closest('.s2-strip') || t0.dataset.sact === 'cancel-reply' || t0.dataset.sact === 'cancel-edit'));
    if (Date.now() < suppressClickUntil && !stripTap) { try { e.preventDefault(); e.stopPropagation(); } catch (er) {} return; }
    const t = t0;
    if (!t || !root.contains(t)) return;
    /* v3.1.2: tapping a message (outside its buttons / media / seek bar) eases
       the thread down to the newest messages, same as tapping the composer. */
    if (!t.dataset.sact && UI.route === 'thread' && t.closest('.s2-mrow') &&
        !t.closest('button, a, input, textarea, .s2-mseek, .s2-mtrack, .s2-track')) {
      try { scrollBottomSoon(); } catch (er) {}
      return;
    }
    e.preventDefault();
    if (t.dataset.sact === 'seek-msg-track') {
      try { seekMsgTrack(t.dataset.tid, t.dataset.mid, seekRatioFromX(t, e.clientX)); } catch (err) { console.error('[social] seek', err); }
      return;
    }
    try { act(t.dataset.sact, t); } catch (err) { console.error('[social] act', t.dataset.sact, err); }
  }
  let msgGrowRaf = 0;
  function handleRootInput(e) {
    const el = e.target.closest ? e.target.closest('[data-s2inp]') : null;
    if (!el || !root.contains(el)) return;
    const k = el.dataset.s2inp;
    if (k === 'msg') {
      const tid = UI.params.convId; if (!tid) { return; }
      UI.msgDrafts[tid] = el.value;
      /* typing tick: throttled inside LiveCloud, no thread/body repaint here */
      if (trim(el.value)) noteTyping(tid, el.value); else stopTyping();
      /* v3.2.0: grow inside the same frame; only compensate the scroll when
         the composer actually got taller and the reader is parked at the tail.
         No smooth-scroll per keystroke (that retargeted a scroll animation on
         every key and made bubbles bounce). */
      if (!msgGrowRaf) msgGrowRaf = requestAnimationFrame(() => {
        msgGrowRaf = 0;
        const before = el.offsetHeight;
        try { autoGrow(el); } catch (er) {}
        const grew = el.offsetHeight - before;
        if (grew > 0 && !UI.editMsg && bodyEl && UI.route === 'thread') {
          const near = bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight - grew < 180;
          if (near) bodyEl.scrollTop = bodyEl.scrollHeight - bodyEl.clientHeight;
        }
      });
      return;
    }
    if (k === 'comp-text') {
      UI.compText = el.value;
      autoGrow(el);
      return;
    }
    if (k === 'cmt') return;
    if (k === 'plsearch') {
      UI.plSearch = { id: String((UI.params && UI.params.id) || ''), q: el.value };
      filterSocialPlaylist();
      return;
    }
    if (k === 'disc') {
      UI.discQuery = el.value;
      const box = root.querySelector('#s2-dres');
      if (box) box.innerHTML = discoverResultsHtml(); else paint();
      const x = root.querySelector('.s2-search-x');
      if (x) x.hidden = !trim(UI.discQuery);
      return;
    }
    if (k === 'inbox-q') {
      UI.inboxQuery = el.value;
      const wrap = root.querySelector('#s2-csearch');
      if (wrap) wrap.classList.toggle('has-q', !!trim(UI.inboxQuery));
      const x = root.querySelector('.s2-csearch-x');
      if (x) x.hidden = !trim(UI.inboxQuery);
      const listBox = root.querySelector('#s2-chatlist');
      if (listBox) listBox.innerHTML = inboxRowsHtml();
      return;
    }
    if (k === 'connq') {
      UI.connQuery = el.value;
      const p = UI.params || {};
      const uidp = p.userId || myId();
      const kind = p.kind === 'following' ? 'following' : 'followers';
      refreshConnDom();
      const x = root.querySelector('.s2-conn-x');
      if (x) x.hidden = !trim(UI.connQuery);
      return;
    }
    if (k === 'artq') {
      UI.artQuery = el.value;
      const q = trim(UI.artQuery).toLowerCase();
      const all = artistDirectory();
      const tab = UI.artTab === 'following' ? 'following' : 'all';
      const pool = tab === 'following' ? all.filter((a) => isFollowingArtist(a.name)) : all;
      const list = q ? pool.filter((a) => a.name.toLowerCase().includes(q)) : pool;
      const old = root.querySelector('#s2-art-list');
      if (old) {
        if (list.length) old.outerHTML = `<div class="s2-ugrid s2-artgrid${artViewMode() === 'list' ? ' is-list' : ''}" id="s2-art-list">${list.map(artistSocialCard).join('')}</div>`;
        else { old.className = ''; old.innerHTML = `<div class="s2-chat-empty">${tab === 'following' && !followedArtistList().length ? 'Not following any artist yet' : 'No artists match'}</div>`; }
        try { const nl = root.querySelector('#s2-art-list'); if (nl) hydrateArtistThumbs(nl); } catch (e) {}
      }
      const x = root.querySelector('.s2-art-x');
      if (x) x.hidden = !trim(UI.artQuery);
      return;
    }
    if (k === 'ep-q') {
      UI.picker.q = el.value;
      refreshPickerGrid();
      return;
    }
    if (k === 'secret-code') { UI.secretCode = el.value; UI.codeMsg = null; return; }
    if (k === 'onb-username') { UI.onb.username = el.value; UI.onb.error = ''; return; }
    if (k === 'onb-name') { UI.onb.name = el.value; UI.onb.error = ''; return; }
    if (k && k.indexOf('ed-') === 0 && UI.edit) {
      const map = { 'ed-name': 'name', 'ed-username': 'username', 'ed-bio': 'bio', 'ed-location': 'location', 'ed-pronouns': 'pronouns', 'ed-link': 'link' };
      const fld = map[k];
      if (fld) {
        UI.edit[fld] = el.value;
        if (k === 'ed-bio') {
          const lab = el.closest('.s2-lab'); const opt = lab && lab.querySelector('.s2-opt');
          if (opt) opt.textContent = el.value.length + '/160';
        }
      }
    }
  }
  function handleRootKeydown(e) {
    const el = e.target;
    if (!el || !el.dataset) return;
    const k = el.dataset.s2inp;
    if (k === 'cmt' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const btn = root.querySelector('.s2-cmtbar-send');
      if (btn) { try { act('send-comment', btn); } catch (er) {} }
      return;
    }
    if (k === 'msg' && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
      e.preventDefault();
      try { stopTyping(); } catch (er) {}
      try { act('send-msg', el); } catch (er) {}
      return;
    }
    if (k === 'disc' && e.key === 'Enter') e.preventDefault();
    if (k === 'plsearch') {
      if (e.key === 'Enter') { e.preventDefault(); try { el.blur(); } catch (er) {} }
      else if (e.key === 'Escape') { e.preventDefault(); el.value = ''; UI.plSearch = { id: String((UI.params && UI.params.id) || ''), q: '' }; filterSocialPlaylist(); el.blur(); }
    }
    if ((k === 'onb-username' || k === 'onb-name') && e.key === 'Enter') { e.preventDefault(); try { onbNext(); } catch (er) { console.error(er); } }
  }
  function handleRootSubmit(e) {
    const form = e.target.closest ? e.target.closest('form[data-s2form="edit"]') : null;
    if (!form) return;
    e.preventDefault();
    try { saveEdit(); } catch (err) { console.error('[social] save edit', err); }
  }
  let rowDrag = null, rowDragSwallowUntil = 0;
  function wireRoot() {
    /* capture-phase scroll tracking (scroll doesn't bubble) — feeds the
       scroll-idle guards so live updates never repaint mid-swipe */
    root.addEventListener('scroll', () => { lastUserScroll = Date.now(); }, { capture: true, passive: true });
    /* v2.9.0: after a mouse/pen drag on a horizontal style row, swallow the
       synthetic click so the dragged card is not selected by accident. */
    root.addEventListener('click', (e) => {
      if (rowDragSwallowUntil && Date.now() < rowDragSwallowUntil) {
        rowDragSwallowUntil = 0;
        try { e.preventDefault(); e.stopPropagation(); } catch (er) {}
      }
    }, true);
    /* v3.2.5: taps on the main-app All Artists cards close Social and open the
       main artist info window (it lives below Social's layer). */
    root.addEventListener('click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.s2-art-window .allart') : null;
      if (!card) return;
      try { e.preventDefault(); e.stopImmediatePropagation(); } catch (er) {}
      const id = card.dataset.id || '', name = card.dataset.name || '', thumb = card.dataset.thumb || '';
      try { close(); } catch (er) {}
      setTimeout(() => { try { if (window.Views && Views.openArtist) Views.openArtist(id, { name, thumb }); } catch (er) { console.error('[social] openArtist', er); } }, 80);
    }, true);
    root.addEventListener('click', handleRootClick);
    /* v2.8.8: tapping Send must not steal focus from the message field.
       v2.8.9: same for reaction chips and the composer toolbar - the keyboard
       stays open while texting and reacting.
       v3.1.4: the whole message-bar / composer shell (padding, border, gaps,
       empty space around buttons) is part of the field — tapping it keeps the
       keyboard up, focuses the input and jumps the chat to the newest message. */
    const keepComposerFocus = (e) => {
      const tgt = e.target;
      if (!tgt || !tgt.closest) return;
      const inThreadBar = tgt.closest('.s2-foot-t .s2-comp-wrap, .s2-foot-t .s2-comp');
      const inFeedBar = tgt.closest('#s2-composer');
      if (!inThreadBar && !inFeedBar) return;
      const onField = tgt.closest('textarea, input');
      const onCtl = tgt.closest('button, a, select, video, [contenteditable="true"]');
      if (inThreadBar) {
        const el = root.querySelector('#s2-msg-input');
        if (onCtl) return;
        if (!onField) { try { e.preventDefault(); } catch (er) {} }
        if (el) {
          if (document.activeElement !== el) { try { el.focus({ preventScroll: true }); } catch (er) {} }
          try { scrollBottomSoon(); setTimeout(() => { try { scrollBottomSoon({ instant: true }); } catch (er) {} }, 280); } catch (er) {}
        }
        return;
      }
      if (onCtl) return;
      if (!onField) {
        try { e.preventDefault(); } catch (er) {}
        const el = inFeedBar.querySelector('[data-s2inp="comp-text"]');
        if (el && document.activeElement !== el) { try { el.focus({ preventScroll: true }); } catch (er) {} }
      }
    };
    root.addEventListener('pointerdown', keepComposerFocus, { capture: true, passive: false });
    root.addEventListener('touchstart', keepComposerFocus, { capture: true, passive: false });
    root.addEventListener('focusin', (e) => {
      if (e.target && e.target.id === 's2-msg-input' && UI.route === 'thread') {
        try { scrollBottomSoon(); setTimeout(() => { try { scrollBottomSoon({ instant: true }); } catch (er) {} }, 280); } catch (er) {}
      }
    });
    root.addEventListener('mousedown', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-sact="send-msg"], .s2-react-chip, .s2-comp-tools .s2-tool, .s2-comp-tools .s2-send') : null;
      if (b && root.querySelector('#s2-msg-input')) { try { e.preventDefault(); } catch (er) {} }
    }, true);
    root.addEventListener('input', handleRootInput);
    root.addEventListener('keydown', handleRootKeydown);
    root.addEventListener('submit', handleRootSubmit);
    root.addEventListener('pointerdown', (e) => {
      const tgt = e.target;
      /* v2.8.9: while the composer owns focus, a tap on non-interactive chat
         content (bubble text, day dividers, empty space) never blurs it — the
         IME stays up and the layout never jumps. Buttons/links/media/seekers
         keep their own focus behaviour. */
      try {
        const ae = document.activeElement;
        if (ae && ae.id === 's2-msg-input' && tgt && tgt.closest && UI.route === 'thread'
            && !tgt.closest('input, textarea, button, a, video, [data-sact], [data-mini-prog], .s2-mseek')
            && tgt.closest('.s2-body, .s2-thread, .s2-mrow, #s2-messages')) {
          if (e.cancelable) e.preventDefault();
        }
      } catch (er) {}
      /* v2.7: Social mini-player progress is a real seek bar (tap or drag) */
      const mpg = tgt && tgt.closest && tgt.closest('[data-mini-prog]');
      if (mpg) {
        const seekTo = (x) => {
          try {
            const r = mpg.getBoundingClientRect(); if (!r.width) return;
            const f = Math.max(0, Math.min(1, (x - r.left) / r.width));
            const d = (window.Player && (Player.dur || (Player.S && (Player.S.dur || Player.S.duration)))) || 0;
            if (d > 0) Player.seek(f * d);
          } catch (er) {}
        };
        seekTo(e.clientX);
        const mv = (ev) => seekTo(ev.clientX);
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
        try { e.preventDefault(); } catch (er) {}
        return;
      }
      /* v2.5.2: scrub a song sent in chat — tap or drag the seek rail */
      const sk = tgt && tgt.closest && tgt.closest('.s2-mseek');
      if (sk) {
        const wrap = sk.closest('.s2-mtrack');
        seekDrag = { el: sk, wrap, tid: sk.dataset.tid || '', mid: sk.dataset.mid || '' };
        if (wrap) wrap.classList.add('seek-drag');
        try { sk.setPointerCapture && e.pointerId != null && sk.setPointerCapture(e.pointerId); } catch (er) {}
        paintSeekDrag(seekRatioFromX(sk, e.clientX));
        try { e.preventDefault(); } catch (er) {}
        return;
      }
      /* v2.9.0: style rows (avatar styles, cover styles, premium effects) are
         single horizontal strips. Touch/pen scroll natively; mouse drags them. */
      const srow = tgt && tgt.closest && !(e.pointerType === 'mouse' && e.button !== 0) ? tgt.closest('.s2-presets, .s2-covers, .s2-prem-row') : null;
      if (srow) {
        rowDrag = { el: srow, x: e.clientX, left: srow.scrollLeft, moved: false, id: e.pointerId };
        try { if (e.pointerType === 'mouse') e.preventDefault(); } catch (er) {}
        if (e.pointerType === 'mouse') { try { srow.classList.add('row-drag'); } catch (er) {} }
        return;
      }
      /* v2.8.10: swipe a chat message to the right to reply. Skip interactive
         controls (buttons, links, media cards, seekers, reaction chips). */
      if (UI.route === 'thread' && e.isPrimary !== false && tgt && tgt.closest && !(e.pointerType === 'mouse' && e.button !== 0)) {
        const mrow = tgt.closest('.s2-mrow[data-msg]');
        if (mrow && !tgt.closest('button, a, input, textarea, video, [data-sact], [data-mini-prog], .s2-mseek, .s2-react')) {
          startSwipe(mrow, e);
          return;
        }
      }
    });
    root.addEventListener('pointermove', (e) => {
      if (rowDrag) {
        const dx = e.clientX - rowDrag.x;
        if (Math.abs(dx) > 5) {
          if (!rowDrag.moved) { rowDrag.moved = true; try { rowDrag.el.classList.add('dragging'); } catch (er) {} }
          try { rowDrag.el.scrollLeft = rowDrag.left - dx; } catch (er) {}
        }
        return;
      }
      if (seekDrag) {
        try { e.preventDefault(); } catch (er) {}
        paintSeekDrag(seekRatioFromX(seekDrag.el, e.clientX));
        return;
      }
    });
    const endPress = (e) => {
      if (rowDrag) {
        const rd = rowDrag; rowDrag = null;
        try { rd.el.classList.remove('row-drag', 'dragging'); } catch (er) {}
        if (rd.moved) { rowDragSwallowUntil = Date.now() + 420; try { haptic(3); } catch (er) {} }
        return;
      }
      if (seekDrag) {
        const sd = seekDrag; seekDrag = null;
        const ratio = e && typeof e.clientX === 'number' ? seekRatioFromX(sd.el, e.clientX) : 0;
        if (sd.wrap) sd.wrap.classList.remove('seek-drag');
        seekMsgTrack(sd.tid, sd.mid, ratio);
        suppressClickUntil = Date.now() + 260;
        if (e && e.cancelable) { try { e.preventDefault(); } catch (er) {} }
        return;
      }
    };
    root.addEventListener('pointerup', endPress);
    root.addEventListener('pointercancel', endPress);
    /* v2.9.2: Android WebView raises its own context menu on a long-press.
       Route that gesture to the message sheet too, and keep it off images. */
    root.addEventListener('contextmenu', (e) => {
      const et = e.target && e.target.closest ? e.target : null;
      if (!et) return;
      const mrow = et.closest('.s2-mrow[data-msg]');
      if (mrow && UI.route === 'thread' && !et.closest('input, textarea, a, video')) {
        try { e.preventDefault(); } catch (er) {}
        suppressClickUntil = Date.now() + 420;
        openMsgActions(mrow.dataset.tid || UI.params.convId, mrow.dataset.msg || '', mrow);
        return;
      }
      if (et.closest('.s2-bubble, .s2-msgact, .s2-reactpick')) { try { e.preventDefault(); } catch (er) {} }
    });
    root.addEventListener('paste', onPasteMedia);
  }
  function wireSheet() {
    sheetEl.addEventListener('click', (e) => {
      if (e.target === sheetEl) { closeSheet(); return; }
      const t = e.target.closest('[data-sact]'); if (!t) return;
      e.preventDefault();
      try { act(t.dataset.sact, t); } catch (err) { console.error('[social] sheet act', t.dataset.sact, err); }
    });
    sheetEl.addEventListener('input', (e) => {
      const el = e.target.closest ? e.target.closest('[data-s2inp]') : null;
      if (!el) return;
      if (el.dataset.s2inp === 'note-text') { UI.noteText = el.value; return; }
      if (el.dataset.s2inp === 'music-q') {
        UI.trackSearch.q = el.value;
        clearTimeout(trackSearchTimer);
        if (!trim(el.value)) {
          UI.trackSearch.seq++; UI.trackSearch.busy = false; UI.trackSearch.results = [];
          refreshMusicResults();
          return;
        }
        trackSearchTimer = setTimeout(runTrackSearch, 300);
      }
    });
    sheetEl.addEventListener('keydown', (e) => {
      const el = e.target;
      if (el && el.dataset && el.dataset.s2inp === 'music-q' && e.key === 'Enter') { e.preventDefault(); clearTimeout(trackSearchTimer); runTrackSearch(); }
    });
  }
  function wireViewer() {
    viewerEl.addEventListener('click', (e) => {
      const t = e.target.closest('[data-sact]'); if (!t) { if (e.target === viewerEl) closeInner('viewer'); return; }
      e.preventDefault();
      try { act(t.dataset.sact, t); } catch (err) { console.error('[social] viewer act', err); }
    });
    /* zoom gestures live on the viewer wrapper (delegated so they survive the
       per-image re-render): pinch, double-tap, drag-pan and wheel. */
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const mid = (a, b) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
    viewerEl.addEventListener('touchstart', (e) => {
      const st = vzoom; st.el = viewerEl.querySelector('#s2-vzoom');
      if (!st.el) return;
      if (e.touches.length === 2) {
        st.mode = 'pinch'; st.d0 = dist(e.touches[0], e.touches[1]) || 1; st.s0 = st.s;
        const m = mid(e.touches[0], e.touches[1]); st.x0 = m.x; st.y0 = m.y; st.tx0 = st.tx; st.ty0 = st.ty;
      } else if (e.touches.length === 1) {
        if (st.s > 1.02) {
          st.mode = 'pan'; st.lx = e.touches[0].clientX; st.ly = e.touches[0].clientY; st.moved = false;
        } else {
          const now = Date.now(); const t = e.touches[0];
          if (now - st.lastTap < 300) {
            /* double tap: zoom in at the tapped point, or back out */
            if (st.s > 1.02) { vzoomReset(); }
            else {
              st.s = 2.5; st.mode = 'pan'; st.lx = t.clientX; st.ly = t.clientY;
              const r = st.el.getBoundingClientRect();
              st.tx = (r.left + r.width / 2 - t.clientX) * 1.6; st.ty = (r.top + r.height / 2 - t.clientY) * 1.6;
              vzoomApply(true);
            }
            st.lastTap = 0;
          } else st.lastTap = now;
        }
      }
    }, { passive: true });
    viewerEl.addEventListener('touchmove', (e) => {
      const st = vzoom; if (!st.el) return;
      if (st.mode === 'pinch' && e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        const d = dist(e.touches[0], e.touches[1]) || 1;
        const ns = Math.max(1, Math.min(5, st.s0 * (d / st.d0)));
        const m = mid(e.touches[0], e.touches[1]);
        st.s = ns; st.tx = st.tx0 + (m.x - st.x0); st.ty = st.ty0 + (m.y - st.y0);
        vzoomApply(false);
      } else if (st.mode === 'pan' && e.touches.length === 1) {
        if (e.cancelable) e.preventDefault();
        const t = e.touches[0];
        st.tx += t.clientX - st.lx; st.ty += t.clientY - st.ly;
        st.lx = t.clientX; st.ly = t.clientY; st.moved = true;
        vzoomApply(false);
      }
    }, { passive: false });
    viewerEl.addEventListener('touchend', (e) => {
      const st = vzoom;
      if (st.mode === 'pinch') { st.mode = ''; if (st.s < 1.06) vzoomReset(); else vzoomApply(true); }
      else if (st.mode === 'pan' && (!e.touches || e.touches.length === 0)) { st.mode = ''; }
    }, { passive: true });
    viewerEl.addEventListener('wheel', (e) => {
      const st = vzoom; if (st.el) { /* assigned by touchstart; wheel-only users get it here */ } else st.el = viewerEl.querySelector('#s2-vzoom');
      if (!st.el) return;
      e.preventDefault();
      st.s = Math.max(1, Math.min(5, st.s * (e.deltaY < 0 ? 1.15 : 0.87)));
      if (st.s <= 1.02) vzoomReset(); else vzoomApply(true);
    }, { passive: false });
  }
  function onDocKeydown(e) {
    if (e.key !== 'Escape' || !UI.open) return;
    /* capture phase: app.js has its own Escape handler that would also pop layers */
    const ks = Object.keys(innerMap);
    if (ks.length) closeInner(ks[ks.length - 1]);
    else if (UI.picker.open) { UI.picker.open = false; paint(); }
    else if (UI.reply) { UI.reply = null; paint(); }
    else if (UI.editMsg) cancelEdit();
    else if (UI.navLayers.length) back();
    else close();
    try { e.preventDefault(); e.stopPropagation(); } catch (er) {}
  }

  /* v2.8.9: IME viewport sync. On Android WebView the layout viewport stays
     tall while the keyboard shrinks the visual viewport. Publishing the
     inset as --s2kb + pinning the panel lets the composer ride just above the
     keyboard and keeps the thread pinned to the newest message while typing —
     no page scroll jump, no focus loss. */
  let s2KbBound = false, s2KbRaf = 0, s2KbLast = 0, s2KbOpen = false;
  function syncSocialKb() {
    const vv = window.visualViewport;
    const de = document.documentElement;
    if (!UI.open || !vv) { s2KbLast = 0; s2KbOpen = false; de.style.removeProperty('--s2kb'); de.classList.remove('s2-kb-open'); return; }
    const layoutH = window.innerHeight || de.clientHeight || 0;
    /* v3.1.7: only lift the panel while the message composer itself holds
       focus. Otherwise Android's non-keyboard viewport insets shrank the
       panel and left a tall empty strip under the thread. */
    const ae = document.activeElement;
    const typing = !!(ae && ae.id === 's2-msg-input' && UI.route === 'thread');
    let raw = typing ? Math.max(0, Math.round(layoutH - vv.height - vv.offsetTop)) : 0;
    if (raw > layoutH * 0.55) raw = 0;
    /* v3.2.0: Android fires visualViewport resize a few pixels apart while the
       IME animates / the composer grows. Re-writing --s2kb on every one of
       those re-laid the whole panel and shook the thread. Keep the open state
       and inset stable unless it really changes; same for the close edge. */
    let open = s2KbOpen, kb = s2KbLast;
    if (typing) {
      if (raw > 80) { open = true; kb = (s2KbOpen && Math.abs(raw - s2KbLast) < 28) ? s2KbLast : raw; }
      else if (s2KbOpen && raw > 40) { kb = s2KbLast; }
      else { open = false; kb = raw > 0 && raw <= 40 ? raw : 0; }
    } else { open = false; kb = 0; }
    if (kb === s2KbLast && open === s2KbOpen && de.style.getPropertyValue('--s2kb') === (kb + 'px')) return;
    s2KbLast = kb; s2KbOpen = open;
    de.style.setProperty('--s2kb', kb + 'px');
    de.classList.toggle('s2-kb-open', open);
  }
  function queueSocialKb() {
    if (s2KbRaf) return;
    s2KbRaf = requestAnimationFrame(() => { s2KbRaf = 0; try { syncSocialKb(); } catch (e) {} });
  }
  function bindSocialKb() {
    if (s2KbBound) return;
    s2KbBound = true;
    try { if (window.visualViewport) window.visualViewport.addEventListener('resize', queueSocialKb, { passive: true }); } catch (e) {}
    window.addEventListener('resize', queueSocialKb, { passive: true });
  }
  function unbindSocialKb() {
    if (!s2KbBound) return;
    try { if (window.visualViewport) window.visualViewport.removeEventListener('resize', queueSocialKb); } catch (e) {}
    window.removeEventListener('resize', queueSocialKb);
    s2KbBound = false;
    if (s2KbRaf) { try { cancelAnimationFrame(s2KbRaf); } catch (e) {} s2KbRaf = 0; }
    s2KbLast = 0; s2KbOpen = false;
    try { document.documentElement.style.removeProperty('--s2kb'); document.documentElement.classList.remove('s2-kb-open'); } catch (e) {}
  }

  function mount() {
    if (mounted) return;
    mounted = true;
    root = document.createElement('div');
    root.id = 'social-root';
    root.className = 's2-root';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `<div class="s2-panel" id="s2-panel">
      <header class="s2-head" id="s2-head"></header>
      <main class="s2-body" id="s2-body" tabindex="-1"></main>
      <div class="s2-typing-live" id="s2-typing" aria-live="polite" aria-label="Typing" hidden><span class="s2-mav sp s2-typing-av" id="s2-typing-av" aria-hidden="true"></span><div class="s2-mcol"><div class="s2-bubble s2-tb"><span class="s2-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span></div></div></div>
      <div class="s2-mini" id="s2-mini" hidden></div>
      <footer class="s2-foot" id="s2-foot" hidden></footer>
    </div>
    <div class="s2-onb" id="s2-onb" hidden></div>`;
    document.body.appendChild(root);
    panelEl = root.querySelector('#s2-panel');
    headEl = root.querySelector('#s2-head');
    bodyEl = root.querySelector('#s2-body');
    footEl = root.querySelector('#s2-foot');
    miniEl = root.querySelector('#s2-mini');
    onbEl = root.querySelector('#s2-onb');
    typingRowEl = root.querySelector('#s2-typing');
    sheetEl = document.createElement('div');
    sheetEl.className = 's2-sheetwrap';
    sheetEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(sheetEl);
    viewerEl = document.createElement('div');
    viewerEl.className = 's2-viewerwrap';
    viewerEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(viewerEl);
    wireRoot(); wireSheet(); wireViewer();
    try { mergeProfileFollowedArtists(); } catch (e) {}
    try { prefetchArtistPhotos(); } catch (e) {}
    document.addEventListener('keydown', onDocKeydown, true);
    try {
      if (window.Player && typeof Player.on === 'function') {
        const onPlayerTick = () => {
          /* v2.8.2: no Social DOM work while Social is closed — the time
             event fires every frame and was the main background jank source. */
          if (!mounted || !root || !UI.open) return;
          try { syncMini(); } catch (e) {}
          try { syncDock(); } catch (e) {}
          try { applyPendingMsgSeek(); } catch (e) {}
          try { if (UI.route === 'thread') syncMsgSeek(); } catch (e) {}
        };
        /* v2.5.2: "You are listening to" follows the song live — whenever the
           track or play state changes, re-render the open Social view so the
           now-playing card updates without navigating away. Throttled to one
           frame so rapid state bursts (load → play) repaint once. */
        let livePaintT = 0;
        const onLiveChange = (kind) => {
          if (!UI.open) return; /* v2.8.2: closed Social does zero playback DOM sync */
          try { refreshPlaybackDom(); } catch (e) {}
          try { applyPendingMsgSeek(); } catch (e) {}
          try { if (UI.route === 'thread') syncMsgSeek(); } catch (e) {}
          if (kind !== 'track') return; /* play/pause/queue never rebuild a view */
          if (!mounted || !root || !UI.open) return;
          if (livePaintT) return;
          livePaintT = setTimeout(() => {
            livePaintT = 0;
            try {
              if (!mounted || !root || !UI.open) return;
              if (UI.route === 'thread') return; /* chat stays put; mini-player updates in place */
              const ae = document.activeElement;
              if (ae && root.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) return;
              paint();
            } catch (e) {}
          }, 90);
        };
        ['track', 'state', 'queue'].forEach((ev) => Player.on(ev, () => onLiveChange(ev)));
        Player.on('time', onPlayerTick);
        /* v2.7: publish live listening status whenever playback changes */
        ['track', 'state', 'playing'].forEach((ev) => Player.on(ev, () => { try { pushLiveStatus(false); } catch (e) {} }));
      }
    } catch (e) {}
    /* v2.9.4: IndexedDB media vault bytes arrived - repaint open views */
    try {
      window.addEventListener('moetify:media', () => {
        try { if (UI.open) changed(); paintBrand(); } catch (e) {}
      });
    } catch (e) {}
    try {
      AUTH().onChange((ev) => {
        /* v2.7: connect live status + notifications + playlist sync on real accounts */
        try {
          if (ev && ev.type === 'signin') startLive();
          else if (ev && (ev.type === 'signout' || ev.type === 'account')) { if (window.LiveCloud) LiveCloud.stop(); }
          else if (ev && ev.type === 'user') pushLiveStatus(true);
        } catch (e) {}

        /* v3.0.0: sign-in lands on Home; a brand-new / unfinished account goes
           straight into the onboarding overlay (username -> typed display name). */
        if (ev && ev.type === 'signin') {
          setTimeout(() => {
            try {
              if (window.App && App.goto) App.goto('home', { replaceHistory: true });
              if (onboardingNeeded()) {
                if (!UI.open && typeof open === 'function') open({ tab: 'feed' });
                setTimeout(() => { try { drawOnboarding(); } catch (e) {} }, 140);
                return;
              }
              if (UI.open) return;
            } catch (e) {}
          }, 60);
        }
        if (!UI.open) { paintBrand(); updateBadgeDom(); return; }
        if (ev && ev.type === 'user') { if (!onboardingNeeded()) { UI.onb.step = 1; UI.onb.error = ''; } drawOnboarding(); return; }
        if (!signedIn()) {
          try { close(); } catch (e) {}
          UI.history = []; UI.route = 'feed'; UI.params = {}; UI.edit = null; UI.profileTab = 'posts';
          UI.picker.open = false; UI.reply = null; UI.editMsg = null;
          hardClose();
        } else {
          normalizeThreads(); normalizeReceipts();
          try { migrateLegacyMedia(); } catch (e) {}
          changed();
        }
      });
    } catch (e) {}
    if (signedIn()) { try { normalizeThreads(); normalizeReceipts(); } catch (e) {} startLive(); }
    paintBrand();
    updateBadgeDom();
    /* v3.0.0: a returning session that never finished onboarding resumes it */
    try {
      if (signedIn() && onboardingNeeded()) {
        setTimeout(() => {
          try {
            if (UI.open || !onboardingNeeded()) return;
            open({ tab: 'feed' });
            setTimeout(() => { try { drawOnboarding(); } catch (e) {} }, 120);
          } catch (e) {}
        }, 420);
      }
    } catch (e) {}
  }

  /* ── cloud sync bridge (used by firebase-cloud.js) ─────────────────── */
  function cloudApplyThread(t, me) {
    if (!t || !t.id) return;
    const idx = DB.threads.findIndex((x) => x.id === t.id);
    const incoming = (t.msgs || []).slice().sort((a, b) => (a.at || 0) - (b.at || 0));
    if (idx < 0) {
      DB.threads.push({ id: t.id, a: t.a, b: t.b, createdAt: t.createdAt || Date.now(), readAt: t.readAt || 0, msgs: incoming });
      return;
    }
    const cur = DB.threads[idx];
    cur.a = t.a; cur.b = t.b;
    if (!cur.createdAt) cur.createdAt = t.createdAt || Date.now();
    cur.readAt = Math.max(Number(cur.readAt) || 0, Number(t.readAt) || 0);
    const oldById = {};
    for (const m of cur.msgs || []) oldById[m.id] = m;
    cur.msgs = incoming.map((m) => {
      const o = oldById[m.id];
      if (o && String(o.text || '') === String(m.text || '') && (o.at || 0) === (m.at || 0)) {
        /* keep the live object; fold receipt advances inet */
        o.deliveredAt = Math.max(Number(o.deliveredAt) || 0, Number(m.deliveredAt) || 0) || undefined;
        o.seenAt = Math.max(Number(o.seenAt) || 0, Number(m.seenAt) || 0) || undefined;
        /* v2.8.9: reactions arrive through the three-way merged thread and
           must replace the live message's react map — keeping the old object
           without copying react silently dropped the other user's reactions. */
        if (m.react && typeof m.react === 'object' && Object.keys(m.react).length) {
          const rx = {};
          for (const g of Object.keys(m.react)) {
            const arr = (Array.isArray(m.react[g]) ? m.react[g] : []).map(lowEmail).filter(Boolean);
            const uniq = Array.from(new Set(arr)).sort();
            if (uniq.length) rx[g] = uniq;
          }
          if (Object.keys(rx).length) o.react = rx; else delete o.react;
        } else {
          delete o.react;
        }
        /* v2.9.0: structural fields that arrive on the same text/at (media,
           shared posts, shared tracks, edits, reply quotes) must land too -
           keeping the old object dropped a postShare/image when the cloud
           echo or a second device delivered it onto an existing message. */
        for (const f of ['editedAt', 'replyTo', 'track', 'media', 'postShare']) {
          if (m[f] === undefined || m[f] === null) { if (o[f] !== undefined) delete o[f]; }
          else if (JSON.stringify(o[f]) !== JSON.stringify(m[f])) o[f] = m[f];
        }
        return o;
      }
      return m;
    });
    /* v2.8.8: a message that lands while this exact chat is on screen is read
       immediately — no unread dot, no badge count after going back. */
    if (isViewingThread(cur.id)) {
      const last = cur.msgs.length ? (cur.msgs[cur.msgs.length - 1].at || 0) : 0;
      const stamp = Math.max(Date.now(), last);
      cur.readAt = Math.max(Number(cur.readAt) || 0, stamp);
      prefs.readAt[cur.id] = cur.readAt;
      savePrefs();
    }
  }
  function cloudRemoveThread(id) { DB.threads = DB.threads.filter((x) => x.id !== id); }
  function cloudTouchMsg() { persist(); }
  const cloudBridge = {
    posts: () => DB.posts,
    setPosts(list) { DB.posts = list; },
    follows: () => DB.follows,
    setFollows(list) { DB.follows = list; persist(); },
    threads: () => DB.threads,
    applyThread: cloudApplyThread,
    removeThread: cloudRemoveThread,
    touchMsg: cloudTouchMsg,
    ui: () => UI,
    myName: () => myName(),
  };

  /* v3.1.3: programmatic hooks for Moetify AI (post creation + song DMs). */
  function aiCreatePost(opts) {
    const o = opts || {};
    try { if (window.Admin && Admin.enforce && Admin.enforce('posting')) return { ok: false, error: 'Posting is paused by Moetify right now.' }; } catch (e) {}
    const me = myEmail(); const u = myUser();
    if (!me || !u) return { ok: false, error: 'Sign in first so the post has an author.' };
    const text = trim(o.caption || o.text || '').slice(0, MAX_POST);
    const track = sanitizeTrack(o.track || null);
    let photo = String(o.imageUrl || o.photo || o.image_url || '');
    if (photo && !/^(data:image\/|https?:\/\/)/i.test(photo)) photo = '';
    if (!text && !track && !photo) return { ok: false, error: 'Nothing to post yet — add a caption, song, or image.' };
    if (photo && /^data:image\//.test(photo) && photo.length > MAX_PHOTO) return { ok: false, error: 'Generated image is too large to post — try a smaller style.' };
    const post = { id: uid('p'), author: me, text, track, photo: vaultMedia(photo), video: '', createdAt: Date.now(), likes: [], likeAt: {}, comments: [], savedBy: [] };
    DB.posts.push(post);
    persist(true);
    try { toast('Posted', 'check'); } catch (e) {}
    changed();
    return { ok: true, postId: post.id, caption: text, hasTrack: !!track, hasImage: !!photo };
  }
  function aiFindRecipient(needle) {
    const q = lowEmail(String(needle || '').replace(/^@/, '').trim());
    if (!q) return null;
    const users = localUsers();
    const list = Object.keys(users).map((k) => users[k]).filter((x) => x && x.email && !isMe(x.id) && !isMe(x.email));
    return list.find((x) => lowEmail(x.username || '') === q)
      || list.find((x) => lowEmail(x.email || '') === q || lowEmail(x.id || '') === q)
      || list.find((x) => lowEmail(x.name || '') === q)
      || list.find((x) => lowEmail(x.username || '').indexOf(q) >= 0 || lowEmail(x.name || '').indexOf(q) >= 0)
      || null;
  }
  function aiSendSongDM(opts) {
    const o = opts || {};
    const me = myEmail(); if (!me) return { ok: false, error: 'Sign in first to send a DM.' };
    const user = aiFindRecipient(o.recipient || o.recipient_username || o.to || '');
    if (!user) return { ok: false, error: 'No MOETIFY listener found for "' + String(o.recipient || o.recipient_username || '') + '".' };
    if (isBlocked(user.id) || isBlocked(user.email || '')) return { ok: false, error: 'That account is blocked.' };
    const tr = sanitizeTrack(o.track || null);
    if (!tr) return { ok: false, error: 'No valid song to send.' };
    let t = ensureThread(user.id);
    if (!t) return { ok: false, error: 'Could not open a chat with ' + (user.name || user.username || 'that listener') + '.' };
    const msg = { id: uid('m'), from: me, text: trim(o.message || '').slice(0, 500), track: tr, at: Date.now() };
    t.msgs.push(msg);
    persist(true);
    try { toast('Sent to ' + (user.name || user.username || 'listener'), 'send'); } catch (e) {}
    changed();
    return { ok: true, threadId: t.id, to: user.name || user.username || user.email, track: tr.title, message: msg.text };
  }
  window.Social = {
    S: { get open() { return UI.open; }, get route() { return UI.route; }, get unread() { return { total: unreadMessages() }; } },
    aiCreatePost, aiSendSongDM,
    UIState: UI,
    canOpenFollowers: (uid, kind) => !followersLockedFor(uid, kind === 'following' ? 'following' : 'followers'),
    helpers: { sanitizeTrack, imageSrc, avatarHtml: avHtml },
  topbarAv,
    people: { userOf, displayUser, avatarUrl: safeAvUrl, emailOfUser, userIdOf, hintFor },
    noteIncomingMessage, rememberPeer,
    isFollowingArtist, setArtistFollow, toggleArtistFollow,
    on, changed, emit,
    onKeyboardMedia, attachSticker: (url, mime) => sendStickerData(url, mime, ''),
    open, prewarm, close, back, go, push, setRouteTab, switchRoot, refreshBadges: updateBadgeDom, refreshLive: pushLiveStatus, publishPlaylists: publishMyPlaylists,
    /* v2.8.12: dock hooks - the Moetify tabbar drives Social's five tabs */
    nav(key) {
      const k = key === 'discover' ? 'discover' : key === 'inbox' ? 'inbox' : key === 'profile' ? 'profile' : 'feed';
      switchRoot(k);
    },
    /* v3.1.1: the dock "+" fires on pointerup; opening the sheet synchronously
       let the same tap's click land on the sheet's Cancel button and close it.
       Defer past the click so the sheet actually stays open. */
    openPlus() { try { setTimeout(() => { try { openSheet('plus'); } catch (e) { console.error(e); } }, 120); } catch (e) { console.error(e); } },
    openPostComposer() {
      try {
        const run = () => { closeSheetThen(() => { UI.compTrack = null; UI.compErr = ''; openComposerFromPlus('post', true); }); };
        if (!UI.open) { Social.open({ tab: 'feed' }); setTimeout(run, 220); } else run();
        return true;
      } catch (e) { console.error('[social] openPostComposer', e); return false; }
    },
    unreadCount: unreadMessages,
    noteOfUser, myNoteRec, lastSeenGap,
    artistDirectory, followedArtistList, isFollowingArtist, toggleArtistFollow,
    artistCachedId: cachedArtId, artistCachedThumb: cachedArtThumb,
    openChatWith,
    isViewingChatFor,
    shareTrack(track) {
      try {
        const tr = sanitizeTrack(track);
        if (!tr) return;
        if (!UI.open) open({ tab: 'feed' });
        openSheet('sharetrack', { track: tr });
      } catch (e) { console.error('[social] shareTrack', e); }
    },
    updateBadgeDom, paintBrand, statusOn,
    onImageSaved,
    _saveImage: saveImageToDevice,
    onBack() { return handleBack(); },
    /* Admin Panel hook: mutate the on-device DB, persist immediately, repaint. */
    _adminEdit(fn) {
      try {
        const out = typeof fn === 'function' ? fn(DB) : undefined;
        persist(true);
        changed();
        return out;
      } catch (e) { console.warn('[social] _adminEdit', e); return undefined; }
    },
    _db: () => DB, _act: act, _ui: UI, _emoji: () => EMO, _cloud: cloudBridge, _flush: flushPersist,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();

