/* ══════════════════════════════════════════════════════════════════════════
   MOETIFY · admin-data.js — joins Firebase + on-device state for the panel
   ──────────────────────────────────────────────────────────────────────────
   The app keeps some things locally (library playlists, listening history)
   and mirrors the social graph (users, posts, follows) into Firebase under
   /users /posts /follows /usernames. The admin dashboard needs the full
   picture, so every query here merges both sources into plain arrays.
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const C = () => window.AdminCloud;
  const A = () => window.Admin;

  function low(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function num(v, d) { const n = Number(v); return isFinite(n) ? n : (d || 0); }
  function now() { return Date.now(); }

  function myEmail() { try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? low(s.email) : ''; } catch (e) { return ''; } }
  function localUsers() { try { return (window.MoetifyAuth && MoetifyAuth.users && MoetifyAuth.users()) || {}; } catch (e) { return {}; } }
  function remoteUsers() { return (C() && C().remote && C().remote.users) || {}; }
  function follows() { return (C() && C().remote && C().remote.follows) || {}; }
  function presence() { return (C() && C().remote && C().remote.presence) || {}; }
  function adminPresence() { return (C() && C().remote && C().remote.adminPresence) || {}; }
  function listening() { return (C() && C().admin && C().admin.listening) || {}; }
  function ekey(email) { return C() ? C()._helpers.ekey(email) : encodeURIComponent(low(email)).replace(/\./g, '%2E'); }
  function dkey(k) { try { return low(decodeURIComponent(String(k || ''))); } catch (e) { return low(k); } }
  function fdate(ts) {
    if (!ts) return '—';
    try { return new Date(Number(ts)).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return '—'; }
  }
  function favatar(u) {
    let rawAv = u && u.avatar ? String(u.avatar) : '';
    if (rawAv.indexOf('moetify-media:') === 0) { try { rawAv = String((window.MoetifyAuth && MoetifyAuth.mediaResolve && MoetifyAuth.mediaResolve(rawAv)) || ''); } catch (e) { rawAv = ''; } }
    let src = rawAv && /^(https?:\/\/|data:image\/|assets\/|blob:)/i.test(rawAv) ? rawAv : '';
    /* v2.8.6: profile pictures are shown for every user, including base64 uploads */
    if (u && u.avatarPreset >= 0 && !src) { try { src = 'assets/av' + ((Number(u.avatarPreset) % 12) + 1) + '.jpg'; } catch (e) {} }
    const name = (u && (u.name || u.username || u.email)) || 'Listener';
    const initials = String(name).trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase() || 'M';
    return src ? `<span class="adm-av"><img src="${escAttr(src)}" alt="" loading="lazy" onerror="this.style.display='none';var p=this.parentNode;p.classList.add('img-fallback')"><b style="display:none">${escAttr(initials)}</b></span>` : `<span class="adm-av">${escAttr(initials)}</span>`;
  }
  function escAttr(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  /* ── merged user directory + follow graph ──────────────────────────── */
  function buildUsers() {
    const map = {};
    const rem = remoteUsers();
    const tombU = (em) => { try { return !!(C() && C().isTombed && C().isTombed('users', em)); } catch (e) { return false; } };
    Object.keys(rem).forEach((rk) => {
      const r = rem[rk] || {};
      const em = low(r.email || dkey(rk));
      if (!em || em.indexOf('@') < 0) return;
      if (tombU(em)) return;
      map[em] = Object.assign({}, r, { email: em, id: em, _rk: rk, _remote: true });
    });
    const loc = localUsers();
    Object.keys(loc).forEach((k) => {
      const l = loc[k] || {};
      const em = low(l.email || (k.indexOf('@') > 0 ? k : ''));
      if (!em || em.indexOf('@') < 0) return;
      if (tombU(em)) return;
      const base = map[em] || {};
      map[em] = Object.assign({}, base, l, { email: em, id: em, _rk: base._rk || ekey(em), _local: true, _remote: !!base._remote });
    });
    const f = follows();
    const following = {}, followers = {};
    Object.keys(f).forEach((actorKey) => {
      const actor = dkey(actorKey);
      const row = f[actorKey] || {};
      Object.keys(row).forEach((tKey) => {
        const target = dkey(tKey);
        following[actor] = (following[actor] || 0) + 1;
        followers[target] = (followers[target] || 0) + 1;
      });
    });
    const out = Object.keys(map).map((em) => {
      let u = map[em];
      try { u = A() && A().decorate ? A().decorate(u) : u; } catch (e) {}
      const boost = Math.max(0, num(u.admFollowersBoost, 0));
      u._followers = (followers[em] || 0) + boost;
      u._following = following[em] || 0;
      u._boost = boost;
      const p = presence()[u._rk] || presence()[ekey(em)];
      const ap = adminPresence()[u._rk] || adminPresence()[ekey(em)];
      const onlineFlag = !!(p && p.online) || !!(ap && ap.online && now() - num(ap.at, 0) < 90000);
      u._online = onlineFlag;
      /* v2.8.6: app version each user is currently running (reported by heartbeat) */
      u._appVersion = String((p && (p.appVersion || p.version)) || (ap && (ap.appVersion || ap.version)) || u.appVersion || '').trim();
      u._appVersionAt = Math.max(num(p && p.appVersionAt, 0), num(ap && ap.appVersionAt, 0), num(u.appVersionAt, 0));
      u._platform = String((p && p.platform) || (ap && ap.platform) || u.platform || '').trim();
      u._lastSeen = Math.max(num(p && p.at, 0), num(ap && ap.at, 0));
      u._lastSeen = u._lastSeen || num(u.updatedAt, 0) || num(u.createdAt, 0);
      const restrict = A() && A().restriction ? A().restriction(em) : {};
      u._muted = !!restrict.muted;
      u._banned = !!(restrict.banned && restrict.suspended);
      u._restriction = restrict;
      u._verified = !!u.verified;
      return u;
    });
    out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return out;
  }

  /* ── merged posts + comments ───────────────────────────────────────── */
  function buildPosts(usersByEmail) {
    const map = {};
    const rem = (C() && C().remotePostsRaw()) || {};
    const tomb = (kind, id) => { try { return !!(C() && C().isTombed && C().isTombed(kind, id)); } catch (e) { return false; } };
    Object.keys(rem).forEach((k) => {
      const p = rem[k]; if (!p || typeof p !== 'object') return;
      const id = String(p.id || k);
      if (tomb('posts', id) || tomb('users', low(p.author))) return;
      const comments = [];
      const cm = p.comments && typeof p.comments === 'object' ? p.comments : {};
      Object.keys(cm).forEach((ck) => {
        const c = cm[ck]; if (!c) return;
        if (tomb('comments', id + '/' + String(c.id || ck))) return;
        comments.push({ id: String(c.id || ck), postId: id, author: low(c.author), text: String(c.text || ''), createdAt: num(c.createdAt, 0) });
      });
      comments.sort((a, b) => a.createdAt - b.createdAt);
      map[id] = { id, author: low(p.author), text: String(p.text || ''), createdAt: num(p.createdAt, 0), photo: p.photo || '', video: p.video || '', track: p.track || null, likes: Object.keys(p.likes || {}).length, comments, statLikes: p.statLikes != null ? Math.max(0, num(p.statLikes, 0)) : null, statComments: p.statComments != null ? Math.max(0, num(p.statComments, 0)) : null, _remote: true };
    });
    let db = null; try { db = window.Social && Social._db && Social._db(); } catch (e) {}
    if (db && Array.isArray(db.posts)) db.posts.forEach((p) => {
      if (!p || !p.id) return;
      const id = String(p.id);
      if (tomb('posts', id) || tomb('users', low(p.author))) return;
      const comments = (p.comments || []).map((c) => ({ id: String(c.id || ''), postId: id, author: low(c.author), text: String(c.text || ''), createdAt: num(c.createdAt, 0) }));
      const cur = map[id];
      if (cur) {
        const byId = {};
        cur.comments.forEach((c) => { byId[c.id] = c; });
        comments.forEach((c) => { byId[c.id] = c; });       // local copy wins text edits
        cur.comments = Object.keys(byId).map((k) => byId[k]).filter((c) => !c._localDel).sort((a, b) => a.createdAt - b.createdAt);
        cur.text = String(p.text != null ? p.text : cur.text);
        cur.createdAt = num(p.createdAt, cur.createdAt);
        cur.likes = Math.max(cur.likes, (p.likes || []).length);
        if (p.statLikes != null) cur.statLikes = Math.max(0, num(p.statLikes, 0));
        if (p.statComments != null) cur.statComments = Math.max(0, num(p.statComments, 0));
        cur._local = true;
      } else {
        map[id] = { id, author: low(p.author), text: String(p.text || ''), createdAt: num(p.createdAt, 0), photo: p.photo || '', video: p.video || '', track: p.track || null, likes: (p.likes || []).length, comments, statLikes: p.statLikes != null ? Math.max(0, num(p.statLikes, 0)) : null, statComments: p.statComments != null ? Math.max(0, num(p.statComments, 0)) : null, _local: true };
      }
    });
    const tags = (C() && C().settings().postTags) || {};
    const pins = (C() && C().settings().pinned) || {};
    const out = Object.keys(map).map((id) => {
      const p = map[id];
      p.pinned = !!pins[id];
      p.editedAt = tags[id] && tags[id].editedAt ? Number(tags[id].editedAt) : 0;
      p._author = (usersByEmail && usersByEmail[p.author]) || { name: String(p.author || 'Unknown').split('@')[0], username: '', email: p.author };
      p.commentCount = (p.comments || []).length;
      return p;
    });
    out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return out;
  }

  /* ── merged playlists (community DB + on-device library) ───────────── */
  function buildPlaylists(usersByEmail) {
    const map = {};
    /* keys are owner::id so two users can never overwrite each other's playlist */
    const ownerRaw = (v) => {
      let s = String(v || '').trim();
      if (!s) return '';
      if (s.indexOf('@') >= 0) return low(s);
      /* RTDB keys swap '.' for ',' */
      if (s.indexOf(',') >= 0) { try { s = s.replace(/,/g, '.'); } catch (e) {} }
      if (s.indexOf('@') < 0) { try { if (window.AdminCloud && AdminCloud._helpers && AdminCloud._helpers.dkey) s = AdminCloud._helpers.dkey(v); } catch (e) {} }
      return low(s);
    };
    const tombP = (owner, id) => { try { return !!(C() && C().isTombed && C().isTombed('playlists', low(owner) + '::' + String(id))); } catch (e) { return false; } };
    const tombOwner = (owner) => { try { return !!(C() && C().isTombed && C().isTombed('users', low(owner))); } catch (e) { return false; } };
    /* 0) v2.8.6: account backups at /userPlaylists/<userKey>/<playlistId> carry
       EVERY playlist the user has — private ones included. Admin sees them all. */
    const up = (C() && C().remoteUserPlaylistsRaw && C().remoteUserPlaylistsRaw()) || {};
    Object.keys(up).forEach((uk) => {
      const row = up[uk]; if (!row || typeof row !== 'object') return;
      const fallbackOwner = ownerRaw(uk);
      Object.keys(row).forEach((pk) => {
        const pl = row[pk]; if (!pl || typeof pl !== 'object' || pl.deleted) return;
        const owner = ownerRaw(pl.owner || pl.ownerEmail || fallbackOwner);
        const id = String(pl.id || pk);
        if (!owner || !id || tombP(owner, id)) return;
        const tracks = (Array.isArray(pl.tracks) ? pl.tracks : []).map(normTrack).filter(Boolean).slice(0, 300);
        map[owner + '::' + id] = {
          id, name: String(pl.name || 'Playlist'), desc: String(pl.desc || ''), owner, cover: String(pl.cover || ''),
          visibility: pl.visibility === 'private' ? 'private' : 'public', tracks,
          createdAt: num(pl.createdAt || pl.created, 0), updatedAt: num(pl.updatedAt || pl.updated, 0), _source: 'backup', _raw: pl,
        };
      });
    });
    /* 1) cloud playlists: /playlists/<userKey>/<playlistId> — public copies. */
    const rem = (C() && C().remotePlaylistsRaw && C().remotePlaylistsRaw()) || {};
    Object.keys(rem).forEach((uk) => {
      const row = rem[uk]; if (!row || typeof row !== 'object') return;
      const fallbackOwner = ownerRaw(uk);
      Object.keys(row).forEach((pk) => {
        const pl = row[pk]; if (!pl || typeof pl !== 'object') return;
        const id = String(pl.id || pk); const owner = ownerRaw(pl.owner || pl.ownerEmail || fallbackOwner);
        if (!id || tombP(owner, id) || tombOwner(owner)) return;
        const tracks = (Array.isArray(pl.tracks) ? pl.tracks : []).map(normTrack).filter(Boolean).slice(0, 300);
        const prev = map[owner + '::' + id];
        if (prev) { /* backup copy already has everything incl. private; keep its visibility flag */ return; }
        map[owner + '::' + id] = {
          id, name: String(pl.name || 'Playlist'), desc: String(pl.desc || ''), owner, cover: String(pl.cover || ''),
          visibility: 'public', tracks, createdAt: num(pl.createdAt, 0), updatedAt: num(pl.updatedAt, 0), _source: 'cloud', _raw: pl,
        };
      });
    });
    let db = null; try { db = window.Social && Social._db && Social._db(); } catch (e) {}
    if (db && Array.isArray(db.playlists)) db.playlists.forEach((pl) => {
      if (!pl || !pl.id) return;
      const owner = ownerRaw(pl.owner || '');
      const key = owner + '::' + String(pl.id);
      if (map[key]) return; /* cloud copy is newer (updatedAt) */
      map[key] = { id: String(pl.id), name: String(pl.name || 'Playlist'), desc: String(pl.desc || ''), owner, tracks: (pl.tracks || []).map(normTrack).filter(Boolean), _source: 'social', _raw: pl };
    });
    let lib = [];
    try { lib = (window.L && L.playlistsAll && L.playlistsAll()) || []; } catch (e) {}
    lib.forEach((pl) => {
      if (!pl || !pl.id) return;
      const owner = ownerRaw(pl.owner || myEmail());
      const key = owner + '::' + String(pl.id);
      if (map[key]) {
        /* same id can exist in the library — prefer the library track list for the owner */
        map[key].tracks = (pl.tracks || []).map(normTrack).filter(Boolean);
        map[key]._source = 'library';
        map[key]._raw = pl;
        if (!map[key]._owner) map[key]._owner = usersByEmail[owner] || null;
        map[key].owner = owner;
        map[key].desc = String(pl.desc || map[key].desc || '');
        return;
      }
      map[key] = { id: String(pl.id), name: String(pl.name || 'Playlist'), desc: String(pl.desc || ''), owner, tracks: (pl.tracks || []).map(normTrack).filter(Boolean), _source: 'library', _raw: pl, _owner: usersByEmail[owner] || null };
    });
    return Object.keys(map).map((k) => {
      const pl = map[k];
      if (!pl._owner) pl._owner = usersByEmail[pl.owner] || null;
      return pl;
    }).sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0) || b.tracks.length - a.tracks.length);
  }
  function normTrack(t) {
    if (!t) return null;
    if (typeof t === 'string') return { video_id: t, title: t, artist: '', thumbnail: '', duration_sec: 0 };
    const vid = t.video_id || t.videoId || t.id || '';
    return { video_id: String(vid), title: String(t.title || t.name || 'Untitled'), artist: String(t.artist || t.channel || ''), thumbnail: String(t.thumbnail || t.artworkUrl || ''), duration_sec: num(t.duration_sec || t.duration, 0) };
  }

  /* ── chats (DM threads) — remote + on-device, tombstone-filtered ────── */
  function buildThreads(usersByEmail) {
    const map = {};
    const tomb = (kind, id) => { try { return !!(C() && C().isTombed && C().isTombed(kind, id)); } catch (e) { return false; } };
    const normMsgs = (msgs) => {
      const arr = Array.isArray(msgs) ? msgs : Object.keys(msgs && typeof msgs === 'object' ? msgs : {}).map((k) => Object.assign({ id: k }, msgs[k]));
      return arr.filter(Boolean).map((m) => ({
        id: String(m.id || ''), from: low(m.from || m.author || ''), at: num(m.at || m.createdAt, 0),
        text: String(m.text || ''), track: m.track && (m.track.title || m.track.name) ? String(m.track.title || m.track.name) : '',
      })).sort((a, b) => a.at - b.at);
    };
    const rem = (C() && C().remoteThreadsRaw && C().remoteThreadsRaw()) || {};
    Object.keys(rem).forEach((k) => {
      const t = rem[k]; if (!t || typeof t !== 'object') return;
      const id = String(t.id || k);
      const a = low(t.a || t.from || ''), b = low(t.b || t.to || '');
      if (tomb('threads', id) || tomb('users', a) || tomb('users', b)) return;
      const msgs = normMsgs(t.msgs);
      map[id] = { id, a, b, msgs, msgCount: msgs.length, lastAt: msgs.length ? msgs[msgs.length - 1].at : num(t.createdAt, 0), createdAt: num(t.createdAt, 0), _source: 'cloud' };
    });
    let db = null; try { db = window.Social && Social._db && Social._db(); } catch (e) {}
    if (db && Array.isArray(db.threads)) db.threads.forEach((t) => {
      if (!t || !t.id) return;
      const id = String(t.id), a = low(t.a || ''), b = low(t.b || '');
      if (tomb('threads', id) || tomb('users', a) || tomb('users', b)) return;
      const msgs = normMsgs(t.msgs);
      const localLast = msgs.length ? msgs[msgs.length - 1].at : 0;
      if (map[id] && map[id].msgCount > msgs.length && map[id].lastAt >= localLast) return;
      map[id] = { id, a, b, msgs, msgCount: msgs.length, lastAt: localLast, createdAt: num(t.createdAt, 0), _source: 'local' };
    });
    return Object.keys(map).map((k) => {
      const t = map[k];
      const last = t.msgs[t.msgs.length - 1] || null;
      t._a = usersByEmail[t.a] || { email: t.a };
      t._b = usersByEmail[t.b] || { email: t.b };
      t.preview = last ? (last.text || (last.track ? '♪ ' + last.track : 'Attachment')) : '';
      return t;
    }).sort((x, y) => (y.lastAt || y.createdAt || 0) - (x.lastAt || x.createdAt || 0));
  }

  /* ── metrics, charts, live feed ────────────────────────────────────── */
  function dayLabel(ts) { try { return new Date(ts).toLocaleDateString(undefined, { weekday: 'short' }); } catch (e) { return ''; } }
  function dayKeys(n) {
    const out = []; const d = new Date(); d.setHours(0, 0, 0, 0);
    for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getTime() - i * 86400000); out.push(C().dayKey(x.getTime())); }
    return out;
  }
  function countActiveInDay(day) {
    const a = (C() && C().admin.stats.active && C().admin.stats.active[day]) || null;
    return a && typeof a === 'object' ? Object.keys(a).length : 0;
  }
  function snapshot() {
    const users = buildUsers();
    const byEmail = {}; users.forEach((u) => { byEmail[u.email] = u; });
    const posts = buildPosts(byEmail);
    const playlists = buildPlaylists(byEmail);
    const threads = buildThreads(byEmail);
    const comments = []; posts.forEach((p) => p.comments.forEach((c) => comments.push(Object.assign({ _post: p }, c))));
    const stats = (C() && C().admin.stats) || {};
    const plays = stats.plays || {};
    const day = C().dayKey();
    const todayPlays = ((plays.byDay || {})[day] || {}).count || 0;
    const days = dayKeys(7);
    const signups = days.map((d) => users.filter((u) => C().dayKey(u.createdAt || 0) === d).length);
    const dau = days.map((d) => countActiveInDay(d));
    const labels = days.map((d) => { const parts = d.split('-'); return dayLabel(new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime()); });
    const listen = Object.keys(listening()).map((k) => Object.assign({ _k: k }, listening()[k])).filter((x) => x && x.song && now() - num(x.at, 0) < 90000)
      .sort((a, b) => num(b.at, 0) - num(a.at, 0));
    const recent = Object.keys(stats.recent || {}).map((k) => stats.recent[k]).filter((r) => r && r.title).sort((a, b) => num(b.at, 0) - num(a.at, 0)).slice(0, 10);
    const topSongs = Object.keys(plays.songs || {}).map((k) => Object.assign({ key: k }, plays.songs[k]))
      .filter((s) => s && s.title && Number(s.count) > 0)
      .sort((a, b) => Number(b.count) - Number(a.count) || Number(b.at || 0) - Number(a.at || 0)).slice(0, 8);
    const inbox = (C() && C().inboxList && C().inboxList()) || [];
    const ratings = inbox.filter((x) => x.type === 'rating' && Number(x.score) > 0);
    const avgRating = ratings.length ? ratings.reduce((s, x) => s + Number(x.score), 0) / ratings.length : 0;
    return {
      users, byEmail, posts, playlists, comments, threads, stats, plays, recent, topSongs, listening: listen, inbox, ratings, avgRating,
      totalUsers: users.length,
      online: users.filter((u) => u._online).length,
      playsToday: todayPlays, playsAll: num(plays.total, 0),
      totalPosts: posts.length, totalComments: comments.length, totalPlaylists: playlists.length, totalThreads: threads.length,
      charts: { labels, signups, dau }, today: day,
      listeningTotal: listen.length,
    };
  }

  function historyFor(email) {
    if (low(email) !== myEmail()) return [];
    let h = [];
    try { h = (window.L && L.hist && L.hist()) || []; } catch (e) { h = []; }
    return (Array.isArray(h) ? h : []).slice(0, 12).map((e) => {
      const t = (e && (e.track || e.t)) || e || {};
      const title = t.title || t.name || e.title || '';
      const artist = t.artist || e.artist || '';
      const at = num(e.at || e.playedAt || e.when, 0);
      return title ? { title, artist, at, video_id: t.video_id || t.videoId || '' } : null;
    }).filter(Boolean);
  }

  window.AdminData = {
    snapshot, historyFor, buildUsers, buildPosts, buildPlaylists, buildThreads,
    fdate, favatar, escAttr, normTrack, low, num, dayLabel,
    isFresh: (at) => now() - num(at, 0) < 90000,
    historyKeyFor(email) { return ekey(email); },
  };
})();
