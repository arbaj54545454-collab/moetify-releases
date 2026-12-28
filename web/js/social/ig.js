/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/ig.js — social-media layer on stock Agora primitives

   Everything here rides the exact REST surface the chat already uses:
     · users   — GET/PATCH /users/:id, /users/suggestions, /users/check-username
     · entities — public, moderator-readable rows used as posts / likes /
                  comments / follows (metadata.kind tells them apart):
        { kind: 'mootify-post',    id, text, track, at, editedAt }
        { kind: 'mootify-like',    postId, at }
        { kind: 'mootify-follow',  followee, at }
        { kind: 'mootify-comment', postId, text, at, author }
   No server changes, no secrets, readable by every signed-in member, each row
   writable only by its owner. All state lives in `IG` and repaints via
   Social.changed(); DOM stays in igui.js.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const KIND_POST = 'mootify-post';
  const KIND_LIKE = 'mootify-like';
  const KIND_FOLLOW = 'mootify-follow';
  const KIND_COMMENT = 'mootify-comment';
  const MAX_PAGES = 12;                 // 12 × 100 rows = plenty for a feed
  const PAGE_SIZE = 100;
  const STALE_MS = 25000;               // background refresh window
  const ROWS_CACHE_MAX = 280000;        // bytes of cached rows per user (localStorage)

  const IG = {
    loadedFor: null,
    loading: false,
    loaded: false,
    error: '',
    at: 0,
    rows: [],                 // raw entity rows from last load (for cache)
    posts: new Map(),         // postId -> post
    order: [],                // postIds, newest first
    likes: new Map(),         // postId -> [{ entityId, userId, at }]
    myLikes: new Map(),       // postId -> like entityId
    comments: new Map(),      // postId -> [{ entityId, id, userId, text, at, author }]
    follows: [],              // [{ entityId, actor, followee, at }]
    users: new Map(),         // userId -> public user
    userJobs: new Set(),      // userIds currently being fetched
    busy: new Set(),          // "like:<postId>" / "follow:<userId>" single-flight guards
    discover: { q: '', loading: false, rows: [], error: '', searched: false },
    commentsBusy: new Set(),  // postIds currently posting a comment
    composerTrack: null,      // track attached in the feed composer
    edit: null,               // profile edit form state
    booted: false,
  };

  const trim = (v) => String(v == null ? '' : v).trim();
  const meId = () => { try { return Social.helpers.meId(); } catch (e) { return ''; } };
  const me = () => { try { return Social.S.user || null; } catch (e) { return null; } };
  const notify = () => { try { Social.changed(); } catch (e) {} };
  const toast = (msg, icon) => { try { if (window.UI && UI.toast) UI.toast(msg, icon || 'check'); } catch (e) {} };
  const errText = (e) => { try { return Social.helpers.errText(e); } catch (x) { return (e && e.message) || 'Something went wrong'; } };
  const num = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;

  function rowTs(e, m) {
    const at = num(m && m.at);
    if (at > 0) return at;
    const t = Date.parse(e && e.createdAt) || 0;
    return t || Date.now();
  }

  /* ── caching rows per user so the feed paints instantly ──────────────── */
  function cacheKey() { return 'moetify.social.ig.rows.' + (meId() || 'anon'); }
  function readCache() {
    try {
      const raw = localStorage.getItem(cacheKey());
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (d && Array.isArray(d.rows)) return d.rows;
    } catch (e) {}
    return null;
  }
  function writeCache(rows) {
    try {
      const text = JSON.stringify(rows);
      if (text.length > ROWS_CACHE_MAX) return;
      localStorage.setItem(cacheKey(), JSON.stringify({ at: Date.now(), rows: rows }));
    } catch (e) {}
  }

  /* ── ingesting entity rows into typed maps ───────────────────────────── */
  function ingest(rows) {
    IG.posts = new Map();
    IG.order = [];
    IG.likes = new Map();
    IG.myLikes = new Map();
    IG.comments = new Map();
    IG.follows = [];
    const mine = meId();
    for (const e of (rows || [])) {
      if (!e || !e.metadata) continue;
      const m = e.metadata;
      if (m.kind === KIND_POST) {
        const id = String(m.id || e.id);
        if (!id) continue;
        IG.posts.set(id, {
          id,
          entityId: e.id,
          userId: e.userId,
          text: String(m.text || ''),
          track: m.track && typeof m.track === 'object' ? m.track : null,
          at: rowTs(e, m),
          editedAt: num(m.editedAt),
        });
      } else if (m.kind === KIND_LIKE) {
        const pid = String(m.postId || '');
        if (!pid) continue;
        if (!IG.likes.has(pid)) IG.likes.set(pid, []);
        IG.likes.get(pid).push({ entityId: e.id, userId: e.userId, at: rowTs(e, m) });
        if (e.userId === mine) IG.myLikes.set(pid, e.id);
      } else if (m.kind === KIND_FOLLOW) {
        const followee = String(m.followee || '');
        if (!followee) continue;
        IG.follows.push({ entityId: e.id, actor: e.userId, followee, at: rowTs(e, m) });
      } else if (m.kind === KIND_COMMENT) {
        const pid = String(m.postId || '');
        if (!pid) continue;
        if (!IG.comments.has(pid)) IG.comments.set(pid, []);
        const a = m.author && typeof m.author === 'object' ? m.author : {};
        IG.comments.get(pid).push({
          entityId: e.id,
          id: String(m.id || e.id),
          userId: e.userId,
          text: String(m.text || ''),
          at: rowTs(e, m),
          author: { name: String(a.name || ''), username: String(a.username || ''), avatar: String(a.avatar || '') },
        });
      }
    }
    for (const list of IG.comments.values()) list.sort((a, b) => a.at - b.at);
    IG.order = Array.from(IG.posts.keys()).sort((a, b) => (IG.posts.get(b).at - IG.posts.get(a).at));
  }

  /* ── public user records (cached) ────────────────────────────────────── */
  function ensureUsers(ids) {
    const want = Array.from(new Set((ids || []).filter((id) => id && id !== meId() && !IG.users.has(id) && !IG.userJobs.has(id))));
    if (!want.length) return;
    want.forEach((id) => IG.userJobs.add(id));
    Promise.all(want.map(async (id) => {
      try {
        const u = await SocialAPI.get('/users/' + encodeURIComponent(id));
        if (u && u.id) IG.users.set(u.id, { id: u.id, name: u.name || '', username: u.username || '', avatar: u.avatar || '', bio: u.bio || '', metadata: u.metadata || {} });
      } catch (e) { /* deleted / blocked account: leave out, repaint handles missing */ }
      finally { IG.userJobs.delete(id); }
    })).then(() => { notify(); });
  }
  function userOf(userId) {
    if (!userId) return null;
    const my = me();
    if (userId === meId() && my) return my;
    const u = IG.users.get(userId);
    if (u) return u;
    /* placeholders from snapshots (comment authors) */
    for (const list of IG.comments.values()) {
      for (const c of list) {
        if (c.userId === userId && c.author && (c.author.username || c.author.name)) {
          return { id: userId, name: c.author.name, username: c.author.username, avatar: c.author.avatar };
        }
      }
    }
    return { id: userId, name: 'MOETIFY listener', username: '', avatar: '' };
  }
  function nameOf(userId) {
    const u = userOf(userId) || {};
    return u.name || (u.username ? '@' + u.username : 'Listener');
  }
  function missingUsers() {
    const ids = [];
    IG.posts.forEach((p) => ids.push(p.userId));
    IG.comments.forEach((list) => list.forEach((c) => ids.push(c.userId)));
    IG.follows.forEach((f) => { ids.push(f.actor); ids.push(f.followee); });
    return ids;
  }

  /* ── loading the graph ───────────────────────────────────────────────── */
  async function load(force) {
    const mine = meId();
    if (!mine || !SocialAPI.isSignedIn()) { IG.loadedFor = null; IG.loaded = false; return; }
    if (IG.loading) return;
    if (IG.loaded && IG.loadedFor === mine && !force && Date.now() - IG.at < STALE_MS) return;
    if (IG.loadedFor !== mine) {
      IG.loadedFor = mine;
      IG.loaded = false; IG.error = ''; IG.at = 0;
      IG.users = new Map();
      const cached = readCache();
      if (cached) { IG.rows = cached; ingest(cached); IG.loaded = true; }
    }
    IG.loading = true;
    if (!IG.loaded) { IG.error = ''; notify(); }
    try {
      const all = [];
      let page = 1;
      let pagination = null;
      do {
        const res = await SocialAPI.get('/entities', { page, limit: PAGE_SIZE, sortBy: 'createdAt', sortDir: 'desc' });
        const rows = (res && res.data) || [];
        all.push(...rows);
        pagination = (res && res.pagination) || null;
        page += 1;
      } while (pagination && pagination.hasMore && page <= MAX_PAGES);
      IG.rows = all;
      ingest(all);
      IG.loaded = true; IG.loading = false; IG.error = ''; IG.at = Date.now();
      writeCache(all);
      notify();
      ensureUsers(missingUsers());
    } catch (e) {
      IG.loading = false;
      if (!IG.loaded) IG.error = errText(e);
      notify();
    }
  }
  function ensureLoaded() {
    const mine = meId();
    if (!mine || !SocialAPI.isSignedIn()) return;
    if (!SocialAPI.isSignedIn() || IG.loadedFor !== mine) {
      IG.loadedFor = mine; IG.loaded = false; IG.at = 0;
      const cached = readCache();
      if (cached) { IG.rows = cached; ingest(cached); IG.loaded = true; }
    }
    if (!IG.loaded || Date.now() - IG.at > STALE_MS) load(true);
    else ensureUsers(missingUsers());
  }
  function reset() {
    IG.loadedFor = null; IG.loaded = false; IG.loading = false; IG.error = ''; IG.at = 0; IG.rows = [];
    IG.posts = new Map(); IG.order = []; IG.likes = new Map(); IG.myLikes = new Map(); IG.comments = new Map(); IG.follows = [];
    IG.users = new Map(); IG.discover = { q: '', loading: false, rows: [], error: '', searched: false };
    IG.composerTrack = null; IG.edit = null;
  }
  let lastMine = '';
  setInterval(() => {
    const mine = meId();
    if (mine !== lastMine) { lastMine = mine; reset(); }
    let open = false, route = '';
    try { open = !!(window.Social && Social.S.open); route = (Social.S.route || ''); } catch (e) {}
    if (!open || !mine || !SocialAPI.isSignedIn()) return;
    if (['feed', 'discover', 'profile', 'post', 'connections', 'inbox'].includes(route) && Date.now() - IG.at > STALE_MS && !IG.loading) load(true);
  }, 6000);

  /* ── derived reads ───────────────────────────────────────────────────── */
  function postById(id) { return IG.posts.get(String(id || '')) || null; }
  function commentsOf(postId) { return IG.comments.get(String(postId || '')) || []; }
  function likeCount(postId) { return (IG.likes.get(String(postId || '')) || []).length; }
  function likedByMe(postId) { return IG.myLikes.has(String(postId || '')); }
  function isMinePost(p) { return !!(p && p.userId === meId()); }
  function stats(userId) {
    let posts = 0;
    for (const id of IG.order) if (IG.posts.get(id).userId === userId) posts += 1;
    const followers = IG.follows.filter((f) => f.followee === userId).length;
    const following = IG.follows.filter((f) => f.actor === userId).length;
    return { posts, followers, following };
  }
  function postsBy(userId) {
    const out = [];
    for (const id of IG.order) { const p = IG.posts.get(id); if (p && p.userId === userId) out.push(p); }
    return out;
  }
  function following(userId) {
    const mine = meId();
    return IG.follows.some((f) => f.actor === mine && f.followee === userId);
  }
  function followerIds(userId) {
    return Array.from(new Set(IG.follows.filter((f) => f.followee === userId).map((f) => f.actor)));
  }
  function followingIds(userId) {
    return Array.from(new Set(IG.follows.filter((f) => f.actor === userId).map((f) => f.followee)));
  }
  function suggestions(limit) {
    const mine = meId();
    const skip = new Set([mine, ...IG.follows.filter((f) => f.actor === mine).map((f) => f.followee)]);
    const out = [];
    for (const u of IG.users.values()) {
      if (!u || skip.has(u.id)) continue;
      out.push(u);
      if (out.length >= (limit || 10)) break;
    }
    return out;
  }
  /* likes + comments other people left on my posts, newest first */
  function activity() {
    const mine = meId();
    if (!mine) return [];
    const out = [];
    IG.likes.forEach((list, postId) => {
      const p = IG.posts.get(postId);
      if (!p || p.userId !== mine) return;
      list.forEach((l) => { if (l.userId !== mine) out.push({ type: 'like', userId: l.userId, postId, at: l.at }); });
    });
    IG.comments.forEach((list, postId) => {
      const p = IG.posts.get(postId);
      if (!p || p.userId !== mine) return;
      list.forEach((c) => { if (c.userId !== mine) out.push({ type: 'comment', userId: c.userId, postId, text: c.text, at: c.at }); });
    });
    out.sort((a, b) => b.at - a.at);
    return out;
  }
  function topPosts(limit) {
    return IG.order.map((id) => IG.posts.get(id)).filter(Boolean)
      .map((p) => ({ p, score: likeCount(p.id) * 2 + commentsOf(p.id).length }))
      .sort((a, b) => b.score - a.score || b.p.at - a.p.at)
      .slice(0, limit || 6).map((x) => x.p);
  }

  /* ── posting ─────────────────────────────────────────────────────────── */
  function sanitizeTrack(t) {
    if (!t) return null;
    const id = trim(t.video_id || t.videoId || t.id);
    if (!id) return null;
    return {
      videoId: id,
      title: trim(t.title).slice(0, 160) || 'Unknown title',
      artist: trim(t.artist).slice(0, 120) || 'Unknown artist',
      artworkUrl: trim(t.thumbnail || t.artworkUrl || '').slice(0, 500),
      duration: Math.round(num(t.duration_sec || t.duration)),
    };
  }
  function currentTrackPayload() {
    try {
      if (window.Player && Player.current) return sanitizeTrack({
        video_id: Player.current.video_id || Player.current.videoId,
        title: Player.current.title, artist: Player.current.artist,
        thumbnail: Player.current.thumbnail || Player.current.artworkUrl,
        duration_sec: Player.current.duration_sec || Player.current.duration || Player.dur,
      });
    } catch (e) {}
    return null;
  }

  async function createPost(text, track) {
    const mine = meId();
    if (!mine) return { error: 'Sign in first.' };
    const body = trim(text).slice(0, 2000);
    const tr = sanitizeTrack(track);
    if (!body && !tr) return { error: 'Write something or attach a song.' };
    const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const meta = { kind: KIND_POST, id, text: body, track: tr, at: Date.now(), v: 2 };
    try {
      const row = await SocialAPI.post('/entities', {
        title: (tr ? tr.title : body).slice(0, 120) || 'Post',
        content: 'mootify-post',
        foreignId: 'mootify-post:' + mine + ':' + id,
        keywords: ['mootify-post', mine],
        isDraft: false,
        metadata: meta,
      });
      IG.posts.set(id, { id, entityId: row && row.id, userId: mine, text: body, track: tr, at: meta.at, editedAt: 0 });
      IG.order.unshift(id);
      IG.order = Array.from(new Set(IG.order));
      notify();
      return { id };
    } catch (e) { return { error: errText(e) }; }
  }

  async function deletePost(postId) {
    const p = postById(postId);
    if (!p) return;
    if (!isMinePost(p)) return;
    try { await SocialAPI.del('/entities/' + encodeURIComponent(p.entityId)); } catch (e) { toast(errText(e), 'alert'); return; }
    IG.posts.delete(p.id);
    IG.order = IG.order.filter((x) => x !== p.id);
    IG.likes.delete(p.id); IG.myLikes.delete(p.id); IG.comments.delete(p.id);
    toast('Post deleted', 'trash');
    notify();
  }

  async function toggleLike(postId) {
    const id = String(postId || '');
    const p = postById(id);
    if (!p || !meId()) return;
    const key = 'like:' + id;
    if (IG.busy.has(key)) return;
    IG.busy.add(key);
    const mine = meId();
    try {
      const existing = IG.myLikes.get(id);
      if (existing) {
        await SocialAPI.del('/entities/' + encodeURIComponent(existing));
        IG.myLikes.delete(id);
        const list = (IG.likes.get(id) || []).filter((l) => !(l.userId === mine && l.entityId === existing));
        IG.likes.set(id, list);
      } else {
        const meta = { kind: KIND_LIKE, postId: id, at: Date.now() };
        const row = await SocialAPI.post('/entities', {
          title: 'Like', content: 'mootify-like', foreignId: 'mootify-like:' + mine + ':' + id,
          keywords: ['mootify-like'], isDraft: false, metadata: meta,
        });
        if (!IG.likes.has(id)) IG.likes.set(id, []);
        IG.likes.get(id).push({ entityId: row && row.id, userId: mine, at: meta.at });
        IG.myLikes.set(id, row && row.id);
        /* a like implies interest in the author — nothing else, no auto-follow */
      }
      notify();
    } catch (e) { toast(errText(e), 'alert'); }
    finally { IG.busy.delete(key); }
  }

  async function toggleFollow(userId) {
    const target = String(userId || '');
    const mine = meId();
    if (!target || target === mine) return;
    const key = 'follow:' + target;
    if (IG.busy.has(key)) return;
    IG.busy.add(key);
    try {
      const idx = IG.follows.findIndex((f) => f.actor === mine && f.followee === target);
      if (idx >= 0) {
        const row = IG.follows[idx];
        await SocialAPI.del('/entities/' + encodeURIComponent(row.entityId));
        IG.follows.splice(idx, 1);
      } else {
        const meta = { kind: KIND_FOLLOW, followee: target, at: Date.now() };
        const row = await SocialAPI.post('/entities', {
          title: 'Follow', content: 'mootify-follow', foreignId: 'mootify-follow:' + mine + ':' + target,
          keywords: ['mootify-follow'], isDraft: false, metadata: meta,
        });
        IG.follows.push({ entityId: row && row.id, actor: mine, followee: target, at: meta.at });
      }
      notify();
    } catch (e) { toast(errText(e), 'alert'); }
    finally { IG.busy.delete(key); }
  }

  async function addComment(postId, text) {
    const id = String(postId || '');
    const p = postById(id);
    const clean = trim(text).slice(0, 1000);
    if (!p || !clean || !meId()) return { error: !clean ? 'Write a comment first.' : '' };
    if (IG.commentsBusy.has(id)) return { error: '' };
    IG.commentsBusy.add(id);
    const mine = meId();
    const my = me() || {};
    const author = { name: my.name || '', username: my.username || '', avatar: my.avatar || '' };
    try {
      const meta = { kind: KIND_COMMENT, postId: id, text: clean, at: Date.now(), author };
      const row = await SocialAPI.post('/entities', {
        title: 'Comment', content: 'mootify-comment', foreignId: 'mootify-comment:' + mine + ':' + id + ':' + Date.now().toString(36),
        keywords: ['mootify-comment'], isDraft: false, metadata: meta,
      });
      if (!IG.comments.has(id)) IG.comments.set(id, []);
      IG.comments.get(id).push({ entityId: row && row.id, id: String(meta.at), userId: mine, text: clean, at: meta.at, author });
      notify();
      return { ok: true };
    } catch (e) { return { error: errText(e) }; }
    finally { IG.commentsBusy.delete(id); }
  }
  async function deleteComment(postId, entityId) {
    const id = String(postId || '');
    const list = IG.comments.get(id) || [];
    const c = list.find((x) => x.entityId === entityId);
    if (!c || c.userId !== meId()) return;
    try { await SocialAPI.del('/entities/' + encodeURIComponent(entityId)); } catch (e) { toast(errText(e), 'alert'); return; }
    IG.comments.set(id, list.filter((x) => x.entityId !== entityId));
    notify();
  }

  /* ── people discovery ────────────────────────────────────────────────── */
  let discSeq = 0;
  async function searchPeople(q) {
    const query = trim(q).replace(/^@+/, '');
    IG.discover.q = q;
    const seq = ++discSeq;
    IG.discover.loading = true; IG.discover.error = '';
    notify();
    try {
      const args = query ? { query, limit: 24 } : { limit: 24 };
      const res = await SocialAPI.get('/users/suggestions', args);
      if (seq !== discSeq) return;
      const rows = Array.isArray(res) ? res : ((res && (res.data || res.users || res.suggestions)) || []);
      IG.discover.rows = rows.filter((u) => u && u.id);
      IG.discover.loading = false; IG.discover.searched = true;
      rows.forEach((u) => { if (u && u.id && u.id !== meId()) IG.users.set(u.id, { id: u.id, name: u.name || '', username: u.username || '', avatar: u.avatar || '', bio: u.bio || '', metadata: u.metadata || {} }); });
      notify();
    } catch (e) {
      if (seq !== discSeq) return;
      IG.discover.loading = false; IG.discover.error = errText(e);
      notify();
    }
  }

  /* ── profile editing (name, handle, bio, avatar, cover, location, link…) */
  const AVATAR_PRESETS = [
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-1&backgroundColor=b6e3f4',
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-2&backgroundColor=ffd5dc',
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-3&backgroundColor=ffdfbf',
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-4&backgroundColor=c0aede',
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-5&backgroundColor=d1d4f9',
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-6&backgroundColor=b5ead7',
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-7&backgroundColor=ffd5dc',
    'https://api.dicebear.com/9.x/thumbs/svg?seed=moetify-8&backgroundColor=b6e3f4',
  ];
  const COVERS = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'];
  const URL_RX = /^https?:\/\/\S+$/i;

  function prepareEdit() {
    const u = me() || {};
    const m = u.metadata || {};
    IG.edit = {
      name: u.name || '', username: u.username || '', bio: u.bio || '',
      location: String(m.location || ''), link: String(m.link || ''),
      avatar: u.avatar || '', cover: String(m.cover || 'g1'),
      privateAcct: !!m.privateAcct, showStatus: m.showStatus !== false,
      busy: false, error: '', field: '',
      usernameChecking: false, usernameAvailable: null,
    };
    return IG.edit;
  }
  function startEdit() {
    prepareEdit();
    Social.push('editprofile', {});
  }
  function editField(key, value) {
    if (!IG.edit) return;
    if (!(key in IG.edit)) return;
    IG.edit[key] = value;
    if (key === 'username') {
      IG.edit.usernameAvailable = null;
      clearTimeout(editField._t);
      editField._t = setTimeout(checkEditUsername, 420);
    }
  }
  async function checkEditUsername() {
    const ed = IG.edit;
    if (!ed) return;
    const v = trim(ed.username).toLowerCase();
    const myHandle = trim((me() || {}).username).toLowerCase();
    if (!v) { ed.usernameAvailable = null; ed.usernameChecking = false; notify(); return; }
    if (!/^[a-z0-9_]{3,24}$/.test(v)) { ed.usernameAvailable = false; ed.usernameChecking = false; notify(); return; }
    if (v === myHandle) { ed.usernameAvailable = true; ed.usernameChecking = false; notify(); return; }
    ed.usernameChecking = true; notify();
    try {
      const r = await SocialAPI.get('/users/check-username', { username: v });
      if (IG.edit !== ed || trim(ed.username).toLowerCase() !== v) return;
      ed.usernameAvailable = !!(r && r.available);
    } catch (e) { if (IG.edit === ed) ed.usernameAvailable = null; }
    finally { if (IG.edit === ed) { ed.usernameChecking = false; notify(); } }
  }
  function editSetAvatar(url) { if (IG.edit) { IG.edit.avatar = url || ''; notify(); } }
  function editSetCover(key) { if (IG.edit) { IG.edit.cover = key || 'g1'; notify(); } }

  async function saveEdit() {
    const ed = IG.edit;
    const u = me() || {};
    if (!ed || ed.busy || !u.id) return;
    const name = trim(ed.name);
    const username = trim(ed.username).toLowerCase();
    const bio = trim(ed.bio).slice(0, 300);
    const location = trim(ed.location).slice(0, 60);
    const link = trim(ed.link).slice(0, 200);
    const avatar = trim(ed.avatar);
    ed.error = ''; ed.field = '';
    if (!name) { ed.error = 'Display name cannot be empty.'; ed.field = 'name'; notify(); return; }
    if (name.length > 120) { ed.error = 'Display name is too long (120 max).'; ed.field = 'name'; notify(); return; }
    if (!/^[a-z0-9_]{3,24}$/.test(username)) { ed.error = 'Username must be 3–24 lowercase letters, numbers or underscore.'; ed.field = 'username'; notify(); return; }
    const myHandle = trim(u.username).toLowerCase();
    if (username !== myHandle) {
      try {
        const r = await SocialAPI.get('/users/check-username', { username });
        if (!(r && r.available)) { ed.error = 'That username is taken. Try another.'; ed.field = 'username'; notify(); return; }
      } catch (e) { ed.error = errText(e); notify(); return; }
    }
    if (avatar && !URL_RX.test(avatar)) { ed.error = 'Avatar must be a photo link starting with http(s)://.'; ed.field = 'avatar'; notify(); return; }
    if (link && !URL_RX.test(link)) { ed.error = 'Link must start with http(s)://.'; ed.field = 'link'; notify(); return; }
    ed.busy = true; notify();
    try {
      const meta = Object.assign({}, u.metadata || {}, {
        location, link,
        cover: COVERS.includes(ed.cover) || URL_RX.test(ed.cover) ? ed.cover : 'g1',
        privateAcct: !!ed.privateAcct,
        showStatus: !!ed.showStatus,
      });
      const body = { name, username, bio, metadata: meta };
      if (avatar) body.avatar = avatar;
      const merged = await SocialAPI.patch('/users/' + encodeURIComponent(u.id), body);
      const nextUser = Object.assign({}, u, merged || {}, { metadata: meta });
      /* keep the session + Social state in sync */
      const cur = me();
      if (cur) Object.assign(cur, nextUser);
      try { SocialAPI.setUser && SocialAPI.setUser(nextUser); } catch (e) {}
      try {
        const sess = SocialAPI.getSession ? SocialAPI.getSession() : null;
        if (sess && sess.user) Object.assign(sess.user, nextUser);
      } catch (e) {}
      const mine = meId();
      if (IG.users.has(mine)) Object.assign(IG.users.get(mine), nextUser);
      IG.edit = null;
      toast('Profile updated', 'check');
      Social.go('profile', { userId: u.id });
    } catch (e) {
      ed.busy = false;
      if (e && (e.code === 'users/username-taken' || e.status === 409)) { ed.error = 'That username is taken. Try another.'; ed.field = 'username'; }
      else ed.error = errText(e);
      notify();
    }
  }

  /* ── local demo media check ──────────────────────────────────────────── */
  function shareableTextPost(p) {
    return p && p.text ? p.text : (p && p.track ? (p.track.title + ' — ' + p.track.artist) : '');
  }

  window.SocialIG = {
    IG, KIND_POST, KIND_LIKE, KIND_FOLLOW, KIND_COMMENT,
    AVATAR_PRESETS, COVERS,
    load, ensureLoaded, reset,
    ensureUsers, userOf, nameOf, missingUsers,
    postById, commentsOf, likeCount, likedByMe, isMinePost, stats, postsBy, following,
    followerIds, followingIds, suggestions, activity, topPosts,
    currentTrackPayload, createPost, deletePost, toggleLike, toggleFollow, addComment, deleteComment,
    searchPeople,
    prepareEdit, startEdit, editField, editSetAvatar, editSetCover, saveEdit,
    shareableTextPost,
    _ingest: ingest,
  };
})();
