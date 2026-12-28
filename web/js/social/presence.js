/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/presence.js — live "now playing / last played" status

   Storage choice (documented in social/README.md): Agora's /db custom tables
   are per-row-owner only (another user can never read your row), so they
   cannot hold a public presence. We store one small Agora *entity* per user
   (feed rows are readable by every signed-in member; only the owner can
   PATCH/DELETE their own row) and update its metadata in place:
     metadata = { kind: "mootify-status", song, isPlaying, updatedAt, hidden? }
   Realtime = short polling (~7 s) of the rows we are looking at, which is the
   simplest method that works on stock Agora without modifying the server.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const KIND = 'mootify-status';
  const LAST_KEY = 'moetify.social.lastTrack';
  const CACHE_MS = 4000;

  const state = {
    entityId: null,
    lastKey: '',
    lastTrack: null,
    timer: 0,
    busy: false,
    started: false,
    cache: {},        // userId -> { at, status }
    adopt: null,      // in-flight promise while looking up the caller's own row
  };

  function statusOn() { return L.pref('socialStatusOn') !== false; }
  function configured() { return SocialConfig.isConfigured() && SocialAPI.isSignedIn(); }
  function canPublish() { return configured() && statusOn(); }
  function myId() { return (SocialAPI.getUser() && SocialAPI.getUser().id) || ''; }

  function songOf(t) {
    if (!t || !t.video_id) return null;
    return {
      videoId: String(t.video_id),
      title: String(t.title || 'Unknown title'),
      artist: String(t.artist || 'Unknown artist'),
      artworkUrl: String(t.thumbnail || ''),
      duration: Math.round(Number(t.duration_sec) || 0) || null,
    };
  }

  function savedLastTrack() {
    try { const v = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); return v && v.videoId ? v : null; } catch (e) { return null; }
  }
  function saveLastTrack(song) {
    try { localStorage.setItem(LAST_KEY, JSON.stringify(song)); } catch (e) {}
  }

  /** What this device should currently advertise, or null when nothing is known. */
  function currentWanted() {
    const cur = (typeof Player !== 'undefined' && Player.current) || null;
    if (cur && cur.video_id) {
      const song = songOf(cur);
      state.lastTrack = song;
      saveLastTrack(song);
      const playing = !!(window.Player && Player.playing);
      return { song, isPlaying: playing };
    }
    const last = state.lastTrack || savedLastTrack();
    if (last) { state.lastTrack = last; return { song: last, isPlaying: false }; }
    return null;
  }

  function metaFor(want, hidden) {
    return hidden
      ? { kind: KIND, hidden: true, song: null, isPlaying: false, updatedAt: new Date().toISOString() }
      : { kind: KIND, hidden: false, song: want.song, isPlaying: !!want.isPlaying, updatedAt: new Date().toISOString() };
  }

  /* ── find the caller's existing status entity (one per user, ever) ──── */
  function isOwnStatusRow(row) {
    return !!(row && row.metadata && row.metadata.kind === KIND);
  }
  function ensureEntityId() {
    if (state.entityId) return Promise.resolve(state.entityId);
    if (state.adopt) return state.adopt;
    state.adopt = (async () => {
      try {
        const res = await SocialAPI.get('/entities', {
          userId: myId(), limit: 20, sortBy: 'createdAt', sortDir: 'desc',
        });
        const rows = ((res && res.data) || []).filter(isOwnStatusRow);
        if (rows.length) {
          rows.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
          state.entityId = rows[0].id;
          /* leftovers from older builds: remove extras so only one row exists */
          for (let i = 1; i < rows.length; i++) {
            SocialAPI.del('/entities/' + rows[i].id).catch(() => {});
          }
        }
      } catch (e) { /* offline: try again next flush */ }
      finally { state.adopt = null; }
      return state.entityId;
    })();
    return state.adopt;
  }

  /* one request at a time; a change that arrives mid-flight re-runs once after */
  function schedule(delay) {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => { state.timer = 0; flush(); }, delay == null ? 350 : delay);
  }

  async function flush() {
    if (state.busy) return;
    if (!canPublish()) return;
    const want = currentWanted();
    if (!want) return;
    const key = want.song.videoId + '|' + (want.isPlaying ? '1' : '0');
    if (key === state.lastKey && state.entityId) return;
    state.busy = true;
    try {
      await ensureEntityId();
      if (!canPublish()) return;                 // toggled off while we were looking up the row
      const meta = metaFor(want, false);
      if (state.entityId) {
        try {
          await SocialAPI.patch('/entities/' + state.entityId, { metadata: meta });
        } catch (e) {
          if (e && e.status === 404) {
            state.entityId = null;
            state.busy = false;
            const row = await SocialAPI.post('/entities', {
              title: 'Listening status', content: 'mootify-listening-status',
              foreignId: 'mootify-status:' + (myId() || 'me'), isDraft: false, metadata: meta,
            });
            state.entityId = (row && row.id) || null;
          } else {
            throw e;
          }
        }
      } else {
        const row = await SocialAPI.post('/entities', {
          title: 'Listening status',
          content: 'mootify-listening-status',
          foreignId: 'mootify-status:' + (myId() || 'me'),
          isDraft: false,
          metadata: meta,
        });
        state.entityId = (row && row.id) || null;
      }
      state.lastKey = key;
      if (myId()) state.cache[myId()] = { at: Date.now(), status: { song: want.song, isPlaying: want.isPlaying, updatedAt: meta.updatedAt } };
    } catch (e) {
      /* offline / server hiccup: retry once shortly, never spam */
      if (!state.timer) state.timer = setTimeout(() => { state.timer = 0; flush(); }, 6000);
    } finally {
      state.busy = false;
    }
  }

  /** Toggle Off: blank the public row right away, then remove it so nothing is left public. */
  async function hideRemote() {
    if (!configured()) return;
    await ensureEntityId();
    const id = state.entityId;
    state.lastKey = '';
    if (id) {
      try { await SocialAPI.patch('/entities/' + id, { metadata: metaFor(null, true) }); } catch (e) {}
      try { await SocialAPI.del('/entities/' + id); } catch (e) {}
      if (state.entityId === id) state.entityId = null;
    }
    Object.keys(state.cache).forEach((k) => { delete state.cache[k]; });
  }

  /* ── reading other people's status ─────────────────────────────────── */
  function statusFromEntity(e) {
    const m = e && e.metadata;
    if (!m || m.kind !== KIND || m.hidden || !m.song || !m.song.videoId) return null;
    return { song: m.song, isPlaying: !!m.isPlaying, updatedAt: m.updatedAt || e.updatedAt || '' };
  }

  async function fetchStatus(userId) {
    if (!userId || !configured()) return null;
    try {
      const res = await SocialAPI.get('/entities', {
        userId, limit: 10, sortBy: 'createdAt', sortDir: 'desc',
      });
      const rows = ((res && res.data) || []).filter((r) => r && r.metadata && r.metadata.kind === KIND);
      if (!rows.length) return null;
      /* newest status row is the only truth: if it is hidden, the user is hidden */
      rows.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      return statusFromEntity(rows[0]);
    } catch (e) {
      return null;
    }
  }

  function cachedStatus(userId) {
    const c = state.cache[userId];
    return c && Date.now() - c.at < CACHE_MS ? c.status : undefined;
  }

  /** Cached-or-fetched status. Returns null when hidden/unknown. */
  async function getStatus(userId, force) {
    if (!userId) return null;
    if (!force) {
      const c = cachedStatus(userId);
      if (c !== undefined) return c;
    }
    const st = await fetchStatus(userId);
    state.cache[userId] = { at: Date.now(), status: st };
    return st;
  }

  /* ── player hooks ──────────────────────────────────────────────────── */
  function onPlayerChange() {
    const cur = (typeof Player !== 'undefined' && Player.current) || null;
    if (cur && cur.video_id) {
      const s = songOf(cur);
      if (s) { state.lastTrack = s; saveLastTrack(s); }
    }
    schedule(350);
  }

  function start() {
    if (state.started) return;
    state.started = true;
    state.lastTrack = savedLastTrack();
    try {
      if (window.Player && Player.on) {
        Player.on('track', onPlayerChange);
        Player.on('playing', onPlayerChange);
        Player.on('state', onPlayerChange);
      }
    } catch (e) {}
    SocialAPI.on('session', (ev) => {
      if (ev && ev.reason === 'refresh') return;
      if (SocialAPI.isSignedIn()) {
        state.lastKey = ''; state.entityId = null;
        schedule(250);
      } else {
        clearTimeout(state.timer); state.timer = 0;
        state.cache = {}; state.lastKey = ''; state.entityId = null;
      }
    });
    L.on('pref', (ev) => {
      if (!ev || ev.key !== 'socialStatusOn') return;
      if (ev.val === false) { clearTimeout(state.timer); state.timer = 0; hideRemote(); }
      else { state.lastKey = ''; schedule(100); }
    });
    if (canPublish()) schedule(400);
  }

  function stop() {
    clearTimeout(state.timer); state.timer = 0;
    state.started = false;
  }

  /** Clear cached reads so the next paint hits the server (used by pull-to-refresh). */
  function invalidate() { state.cache = {}; }

  window.SocialPresence = {
    KIND,
    start, stop, schedule, flush, invalidate, ensureEntityId,
    getStatus, cachedStatus,
    statusOn, canPublish, songOf,
    get lastTrack() { return state.lastTrack; },
    _flushNow: () => { clearTimeout(state.timer); state.timer = 0; return flush(); },
    _resetEntity() { state.entityId = null; state.lastKey = ''; },
    _state: state,
  };
})();
