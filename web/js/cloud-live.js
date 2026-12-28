/* ══════════════════════════════════════════════════════════════════════════
   MOETIFY v2.7 · cloud-live.js — realtime side-channels on Firebase RTDB
   ──────────────────────────────────────────────────────────────────────────
   Keeps the three-way sync engine (users/posts/follows/threads) inside
   firebase-cloud.js untouched and adds separate live channels:
     status/<ekey>                 who is listening to what (heartbeat)
     notifications/<ekey>/<id>     likes, comments, follows, messages
     playlists/<ekey>/<id>         every listener's public playlists
   When the cloud is idle / preview / offline these calls no-op quietly and
   the app keeps working from localStorage.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const CFG = window.MOETIFY_FIREBASE || {};
  const low = (s) => String(s == null ? '' : s).trim().toLowerCase();
  function ekey(email) { return encodeURIComponent(low(email)).replace(/\./g, '%2E'); }
  function dkey(k) { try { return low(decodeURIComponent(String(k))); } catch (e) { return low(k); } }
  function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJSON(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function now() { return Date.now(); }
  function uid(p) { return (p || 'n') + now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clamp(v, a, b) { const n = Number(v); return isFinite(n) ? Math.max(a, Math.min(b, n)) : a; }

  function cloudAllowed() {
    try { return !!(window.MoetifyCloud && MoetifyCloud.useCloud && MoetifyCloud.useCloud() && window.firebase && CFG.databaseURL); }
    catch (e) { return false; }
  }
  function myEmail() {
    try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? low(s.email) : ''; } catch (e) { return ''; }
  }
  /* v2.8.10: private accounts do not broadcast - no status, presence or
     playlists leave the device while the account is private. */
  function imPrivate() {
    try { const u = window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user(); return !!(u && u.privateAccount); } catch (e) { return false; }
  }
  function myProfileName() {
    try {
      const u = window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user();
      let av = String((u && u.avatar) || '');
      if (av.indexOf('moetify-media:') === 0) { try { av = String((window.MoetifyAuth && MoetifyAuth.mediaResolve && MoetifyAuth.mediaResolve(av)) || ''); } catch (e) { av = ''; } }
      /* only URLs a notification shade can fetch; data URLs are kept small */
      const avatar = /^https?:\/\//i.test(av) ? av.slice(0, 1000) : (/^data:image\//i.test(av) && av.length <= 420000 ? av : '');
      return { name: (u && (u.name || u.username)) || 'Listener', username: (u && u.username) || '', avatar };
    } catch (e) { return { name: 'Listener', username: '', avatar: '' }; }
  }

  let db = null;
  function getDb() {
    if (db) return db;
    if (!cloudAllowed()) return null;
    try {
      const app = (firebase.apps && firebase.apps[0]) || firebase.initializeApp(CFG);
      db = app.database();
      return db;
    } catch (e) { db = null; return null; }
  }

  const listeners = new Set();
  function emit(kind) { listeners.forEach((fn) => { try { fn(kind); } catch (e) {} }); }
  function on(fn) { if (typeof fn !== 'function') return () => {}; listeners.add(fn); return () => listeners.delete(fn); }

  /* ── live listening status ─────────────────────────────────────────── */
  let statusMap = readJSON('moetify.live.status.v1', {}) || {};
  const STATUS_TTL = 75000;
  function normTrack(t) {
    if (!t || typeof t !== 'object') return null;
    const videoId = String(t.videoId || t.video_id || t.videoID || '').trim();
    const title = String(t.title || '').trim();
    if (!videoId || !title) return null;
    return {
      videoId: videoId.slice(0, 32), title: title.slice(0, 180), artist: String(t.artist || '').slice(0, 160),
      artworkUrl: String(t.artworkUrl || t.thumbnail || t.thumb || '').slice(0, 1000),
      duration: clamp(t.duration || t.duration_sec || 0, 0, 86400),
    };
  }
  /* v2.8.0: remember the last real track each account played. Pausing, closing
     the app or an onDisconnect no longer erases "last played" on profiles. */
  let lastMap = readJSON('moetify.live.last.v1', {}) || {};
  if (!lastMap || typeof lastMap !== 'object') lastMap = {};
  function rememberLast(email, tr) {
    const k = low(email); const t = normTrack(tr);
    if (!k || !t) return;
    const cur = lastMap[k];
    if (cur && cur.videoId === t.videoId && cur.title === t.title) return;
    lastMap[k] = t;
    const keys = Object.keys(lastMap);
    if (keys.length > 240) { keys.sort((a, b) => String(lastMap[a].at || 0).localeCompare(String(lastMap[b].at || 0))); delete lastMap[keys[0]]; }
    writeJSON('moetify.live.last.v1', lastMap);
  }
  function normStatus(v, fallbackEmail) {
    if (!v || typeof v !== 'object') return null;
    const email = low(v.email || fallbackEmail || '');
    if (!email) return null;
    const at = Number(v.at || v.updatedAt || 0) || 0;
    const tr = normTrack(v.track) || normTrack(v.song) || (v.track || v.song ? null : normTrack(v)) || null;
    const last = tr || normTrack(v.last) || lastMap[email] || null;
    if (tr) rememberLast(email, tr);
    return {
      email, at, playing: !!v.playing && !!tr, track: tr, last: last,
      title: last ? last.title : '', artist: last ? last.artist : '',
      pos: clamp(v.pos || 0, 0, 86400), name: String(v.name || '').slice(0, 80), username: String(v.username || '').slice(0, 40),
      updatedAt: at,
    };
  }
  function statusOf(email) {
    const k = low(email);
    const s = statusMap[k];
    if (!s || !s.playing || !s.track) return null;
    if (now() - (s.at || 0) > STATUS_TTL) return null;
    return s;
  }
  function lastStatusOf(email) {
    const k = low(email);
    const s = statusMap[k];
    const t = (s && (s.track || s.last)) || lastMap[k];
    if (!t) return null;
    return s ? Object.assign({}, s, { track: t, last: t, playing: false }) : { email: k, playing: false, track: t, last: t };
  }
  function listeningSnapshot() { return Object.assign({}, statusMap); }

  function ingestStatus(val) {
    const next = {};
    if (val && typeof val === 'object') {
      for (const k of Object.keys(val)) {
        const s = normStatus(val[k], dkey(k));
        if (s) next[s.email] = s;
      }
    }
    statusMap = next;
    writeJSON('moetify.live.status.v1', statusMap);
    emit('status');
  }

  let statusRef = null;
  function subscribeStatus() {
    if (statusRef) { try { statusRef.off(); } catch (e) {} statusRef = null; }
    if (!cloudAllowed()) { emit('status'); return; }
    const d = getDb(); if (!d) return;
    try {
      statusRef = d.ref('status').limitToLast(300);
      statusRef.on('value', (snap) => { try { ingestStatus(snap.val() || {}); } catch (e) {} }, () => {});
    } catch (e) {}
  }

  let lastStatusKey = '', lastStatusAt = 0, statusTimer = null, statusClearTimer = null;
  function publishStatus(st) {
    const d = getDb(); const me = myEmail();
    if (!me) return false;
    /* v2.8.12: private accounts keep publishing status/playlists so the one
       Owner account can see last played & playlists; every other listener
       is blocked client-side by the privacy gate in social.js. */
    if (!d) return false;
    const tr = st && st.track ? normTrack(st.track) : null;
    const playing = !!(st && st.playing && tr);
    if (tr) rememberLast(me, tr);
    const keep = tr || lastMap[me] || (statusMap[me] && (statusMap[me].track || statusMap[me].last)) || null;
    const meta = myProfileName();
    const rec = {
      email: me, at: now(), updatedAt: now(), playing: playing, pos: clamp(st && st.pos || 0, 0, 86400),
      name: meta.name, username: meta.username,
      /* v2.8.0: `track` only while something is loaded; `last` always survives
         pause / close / disconnect so every profile can show "Last played". */
      track: tr || null, last: keep || null,
    };
    const key = JSON.stringify([playing, tr && tr.videoId, tr && tr.title, keep && keep.videoId, Math.floor(rec.pos / 5)]);
    if (key === lastStatusKey && now() - lastStatusAt < 9000) return true;
    lastStatusKey = key; lastStatusAt = now();
    const ref = d.ref('status/' + ekey(me));
    try {
      ref.onDisconnect().cancel();
      ref.onDisconnect().set({ email: me, at: now(), playing: false, track: null, last: keep || null, updatedAt: now() });
      ref.set(rec).catch(() => {});
    } catch (e) { return false; }
    /* keep local view of own status fresh too */
    statusMap[me] = normStatus(rec, me);
    writeJSON('moetify.live.status.v1', statusMap);
    emit('status');
    return true;
  }
  function startStatusHeartbeat(getter) {
    stopStatusHeartbeat();
    statusTimer = setInterval(() => {
      try { const s = typeof getter === 'function' ? getter() : null; if (s) publishStatus(s); } catch (e) {}
    }, 12000);
  }
  function stopStatusHeartbeat() {
    if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
    if (statusClearTimer) { clearTimeout(statusClearTimer); statusClearTimer = null; }
    lastStatusKey = '';
  }
  function clearStatus() {
    const d = getDb(); const me = myEmail();
    lastStatusKey = '';
    if (!d || !me) return;
    const keep = lastMap[me] || (statusMap[me] && (statusMap[me].track || statusMap[me].last)) || null;
    try { d.ref('status/' + ekey(me)).set({ email: me, at: now(), updatedAt: now(), playing: false, track: null, last: keep || null }).catch(() => {}); } catch (e) {}
    if (statusMap[me]) { statusMap[me] = Object.assign({}, statusMap[me], { playing: false, track: null, last: keep, at: now() }); emit('status'); }
  }

  /* ── presence + chat typing (v2.7.4) ──────────────────────────────────
     presence/<ekey>  { online, state: 'chat'|'active'|'offline', chatWith, at, name, username }
       'chat' is only shown while the listener has a chat thread open; it
       degrades to 'active' when the chat marker goes stale and to 'offline'
       when the socket drops (onDisconnect) or the heartbeat stops.
     typing/<ekey(sender)>/<ekey(recipient)>  { tid, name, at }
       ephemeral: expires after TYPING_TTL, cleared on send/leave. One tiny
       row per active typist and one listener per recipient. */
  const PRESENCE_TTL = 40000;   // heartbeat 12s → three missed ticks = offline
  const CHAT_TTL = 22000;       // "in chat" marker lifetime
  const TYPING_TTL = 6500;
  let presenceMap = readJSON('moetify.live.presence.v1', {}) || {};
  let typingInbox = {};
  let presenceRefAll = null, typingRef = null;
  let presenceTimer = null, presenceSweepTimer = null, lastPresenceWrite = 0, lastPresenceKey = '', lastPresSig = '';
  const myPresence = { state: 'active', chatWith: '', chatTid: '' };

  function normPresence(v, fallbackEmail) {
    if (!v || typeof v !== 'object') return null;
    const email = low(v.email || fallbackEmail || '');
    if (!email) return null;
    return {
      email, online: v.online !== false, at: Number(v.at || 0) || 0,
      state: v.state === 'chat' ? 'chat' : 'active',
      chatWith: low(v.chatWith || ''),
      chatTid: low(v.chatTid || ''),
      name: String(v.name || '').slice(0, 80), username: String(v.username || '').slice(0, 40),
    };
  }
  /* v3.0.1: last time this listener was seen. Offline presence keeps the
     disconnect/heartbeat timestamp; we cache the newest value locally so the
     gap stays readable even after a presence row is swept. */
  function lastSeenOf(email) {
    const em = low(email || '');
    if (!em) return 0;
    const p = presenceMap[em];
    let at = 0;
    if (p) {
      at = Number(p.at || 0) || 0;
      if (p.online && (now() - at) <= PRESENCE_TTL) return 0;
    }
    return at > 0 ? at : 0;
  }
  function presenceState(email) {
    const p = presenceMap[low(email || '')];
    if (!p) return 'offline';
    const age = now() - (p.at || 0);
    if (!p.online || age > PRESENCE_TTL) return 'offline';
    if (p.state === 'chat' && p.chatWith && age <= CHAT_TTL) return 'chat';
    return 'active';
  }
  function presenceOf(email) {
    const em = low(email || '');
    const p = presenceMap[em];
    if (!p) return null;
    return Object.assign({}, p, { state: presenceState(em) });
  }
  function isInChatWith(email, peerEmail, tid) {
    const p = presenceMap[low(email || '')];
    if (!p || presenceState(p.email) !== 'chat') return false;
    if (peerEmail && p.chatWith !== low(peerEmail)) return false;
    /* v3.0.0: with a thread id, both sides must be in that exact chat room */
    if (tid && String(p.chatTid || '') !== String(tid)) return false;
    return true;
  }
  function presenceSignature() {
    const parts = [];
    for (const k of Object.keys(presenceMap)) {
      const st = presenceState(k);
      parts.push(k + ':' + st + ':' + (st === 'chat' ? ((presenceMap[k].chatWith || '') + ':' + (presenceMap[k].chatTid || '')) : ''));
    }
    parts.sort();
    return parts.join('|');
  }
  function ingestPresence(val) {
    const next = {};
    if (val && typeof val === 'object') {
      for (const k of Object.keys(val)) {
        const p = normPresence(val[k], dkey(k));
        if (p) next[p.email] = p;
      }
    }
    presenceMap = next;
    writeJSON('moetify.live.presence.v1', presenceMap);
    lastPresSig = presenceSignature();
    emit('presence');
  }
  function subscribePresence() {
    if (presenceRefAll) { try { presenceRefAll.off(); } catch (e) {} presenceRefAll = null; }
    if (!cloudAllowed()) { emit('presence'); return; }
    const d = getDb(); if (!d) return;
    try {
      presenceRefAll = d.ref('presence');
      presenceRefAll.on('value', (snap) => { try { ingestPresence(snap.val() || {}); } catch (e) {} }, () => {});
    } catch (e) {}
  }
  function publishPresence(force) {
    const me = myEmail();
    if (!me) return false;
    /* v2.8.12: presence stays live; non-owners still see a private account
       as offline through social.js presenceFor(). */
    const meta = myProfileName();
    const rec = {
      email: me, online: true,
      state: myPresence.state === 'chat' ? 'chat' : 'active',
      chatWith: myPresence.state === 'chat' ? (myPresence.chatWith || '') : '',
      chatTid: myPresence.state === 'chat' ? (myPresence.chatTid || '') : '',
      at: now(), name: meta.name, username: meta.username,
    };
    const key = rec.state + '|' + rec.chatWith + '|' + rec.chatTid;
    if (!force && key === lastPresenceKey && now() - lastPresenceWrite < 9000) return true;
    lastPresenceKey = key; lastPresenceWrite = now();
    presenceMap[me] = normPresence(rec, me);
    writeJSON('moetify.live.presence.v1', presenceMap);
    lastPresSig = presenceSignature();
    emit('presence');
    const d = getDb(); if (!d) return true;
    try {
      const ref = d.ref('presence/' + ekey(me));
      const gone = { email: me, online: false, state: 'offline', chatWith: '', chatTid: '', at: now(), name: meta.name, username: meta.username };
      try { gone.at = firebase.database.ServerValue.TIMESTAMP; } catch (e) {}
      ref.onDisconnect().cancel().catch(() => {});
      ref.onDisconnect().set(gone).catch(() => {});
      ref.set(rec).catch(() => {});
      return true;
    } catch (e) { return false; }
  }
  function setChatPresence(on, peerEmail, tid) {
    const want = on ? 'chat' : 'active';
    const peer = on ? low(peerEmail || '') : '';
    const room = on ? String(tid || '') : '';
    const same = myPresence.state === want && myPresence.chatWith === peer && myPresence.chatTid === room;
    myPresence.state = want; myPresence.chatWith = peer; myPresence.chatTid = room;
    if (!same || now() - lastPresenceWrite > 10000) publishPresence(true);
  }
  function presenceSweep() {
    const sig = presenceSignature();
    if (sig !== lastPresSig) { lastPresSig = sig; emit('presence'); }
    const t = now();
    let cut = false;
    for (const k of Object.keys(typingInbox)) {
      if (t - (typingInbox[k].at || 0) > TYPING_TTL) { delete typingInbox[k]; cut = true; }
    }
    if (cut) emit('typing');
  }
  function startPresenceHeartbeat() {
    stopPresenceHeartbeat();
    presenceTimer = setInterval(() => { try { publishPresence(true); } catch (e) {} }, 12000);
    presenceSweepTimer = setInterval(() => { try { presenceSweep(); } catch (e) {} }, 3000);
  }
  function stopPresenceHeartbeat() {
    if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null; }
    if (presenceSweepTimer) { clearInterval(presenceSweepTimer); presenceSweepTimer = null; }
  }

  let ownTypingTo = '', ownTypingTid = '', ownTypingSentAt = 0, ownTypingTimer = null;
  function writeTyping(to, tid, clear) {
    const d = getDb(); const me = myEmail();
    if (!d || !me || !to) return;
    /* v2.8.3: mailbox is the recipient's subtree (typing/<recipient>/<sender>).
       Writing under the sender's own subtree echoed our typing back to us and
       the other person never saw it. */
    const path = 'typing/' + ekey(to) + '/' + ekey(me);
    try {
      if (clear) { d.ref(path).remove().catch(() => {}); return; }
      const meta = myProfileName();
      d.ref(path).set({ tid: String(tid || '').slice(0, 80), name: meta.name, at: now() }).catch(() => {});
    } catch (e) {}
  }
  /* Called on every draft keystroke: sends at most one RTDB write per 2.2s
     per recipient and auto-clears ~5.3s after the last keystroke. */
  function setTyping(toEmail, tid, typing) {
    if (!myEmail()) return;
    const to = low(toEmail || '');
    if (!to || !typing) {
      if (ownTypingTimer) { clearTimeout(ownTypingTimer); ownTypingTimer = null; }
      if (ownTypingTo) writeTyping(ownTypingTo, '', true);
      ownTypingTo = ''; ownTypingTid = ''; ownTypingSentAt = 0;
      return;
    }
    if (ownTypingTo && ownTypingTo !== to) writeTyping(ownTypingTo, '', true);
    ownTypingTo = to; ownTypingTid = String(tid || '');
    if (now() - ownTypingSentAt > 2200) { ownTypingSentAt = now(); writeTyping(to, tid, false); }
    if (ownTypingTimer) clearTimeout(ownTypingTimer);
    ownTypingTimer = setTimeout(() => {
      ownTypingTimer = null;
      if (ownTypingTo) { writeTyping(ownTypingTo, '', true); ownTypingTo = ''; ownTypingTid = ''; ownTypingSentAt = 0; }
    }, TYPING_TTL - 1200);
  }
  function ingestTyping(val) {
    const next = {};
    if (val && typeof val === 'object') {
      for (const k of Object.keys(val)) {
        const r = val[k]; if (!r || typeof r !== 'object') continue;
        const email = dkey(k);
        if (email === myEmail()) continue;   // never surface our own typing as the peer's
        const at = Number(r.at || 0) || 0;
        if (!email || now() - at > TYPING_TTL) continue;
        next[email] = { email, tid: String(r.tid || '').slice(0, 80), name: String(r.name || '').slice(0, 80), at };
      }
    }
    typingInbox = next;
    emit('typing');
  }
  function subscribeTyping() {
    if (typingRef) { try { typingRef.off(); } catch (e) {} typingRef = null; }
    typingInbox = {};
    if (!cloudAllowed()) { emit('typing'); return; }
    const me = myEmail(); if (!me) return;
    const d = getDb(); if (!d) return;
    try {
      typingRef = d.ref('typing/' + ekey(me));
      typingRef.on('value', (snap) => { try { ingestTyping(snap.val() || {}); } catch (e) {} }, () => {});
    } catch (e) {}
  }
  function typingOf(senderEmail) {
    const r = typingInbox[low(senderEmail || '')];
    if (!r) return null;
    if (now() - (r.at || 0) > TYPING_TTL) return null;
    return r;
  }

  /* ── live typing preview (v3.0.0) ─────────────────────────────────
     drafts/<ekey(recipient)>/<ekey(sender)>  { tid, text, seq, at, name }
     Ephemeral, RTDB-only and never persisted: not a message, not in
     localStorage, not in notifications or history. The sender writes only
     while the composer has text, this device is visible and on that thread,
     AND the recipient's presence says they are inside the same thread id.
     The recipient listens only while viewing that exact thread and drops
     the listener on leave / switch / minimise / send. Writes are throttled
     to one per DRAFT_MIN_GAP ms; packets older than the last accepted
     (at, seq) are ignored so the preview never rewinds. */
  const DRAFT_MIN_GAP = 24;      // fast typing streams almost per keystroke
  const DRAFT_KEEP = 650;        // keepalive while the composer still holds text
  const DRAFT_FADE = 30 * 60 * 1000; // safety only: sender clears when text is emptied
  const DRAFT_MAX = 1000;
  const draft = { to: '', tid: '', text: '', seq: 0, lastSent: 0, timer: null, idle: null, keep: null, wrote: false, wroteTo: '' };
  let draftView = { peer: '', tid: '', ref: null, inbox: {}, localAt: {}, lastAt: {}, lastSeq: {} };

  function draftPath(to, from) { return 'drafts/' + ekey(to) + '/' + ekey(from); }
  function peerInThread(peer, tid) {
    const em = low(peer || '');
    if (!em || !tid) return false;
    if (presenceState(em) !== 'chat') return false;
    return isInChatWith(em, myEmail(), tid);
  }
  function draftClearRemote() {
    if (!draft.wrote || !draft.wroteTo) { draft.wrote = false; draft.wroteTo = ''; return; }
    const sep = draft.wroteTo.indexOf('|');
    const to = draft.wroteTo.slice(0, sep);
    draft.wrote = false; draft.wroteTo = '';
    const d = getDb(); const me = myEmail();
    if (!d || !me || !to) return;
    try { d.ref(draftPath(to, me)).remove().catch(() => {}); } catch (e) {}
  }
  function draftFlush() {
    const d = getDb(); const me = myEmail();
    if (!d || !me || !draft.to || !draft.tid) return;
    if (!draft.text || !draft.text.trim()) {
      if (draft.wrote) draftClearRemote();
      return;
    }
    draft.seq += 1; draft.lastSent = now();
    draft.wrote = true; draft.wroteTo = draft.to + '|' + draft.tid;
    const meta = myProfileName();
    try {
      d.ref(draftPath(draft.to, me)).set({
        tid: String(draft.tid).slice(0, 80), text: draft.text.slice(0, DRAFT_MAX),
        seq: draft.seq, at: now(), name: meta.name,
      }).catch(() => {});
    } catch (e) {}
  }
  function stopDraftTimers() {
    if (draft.timer) { clearTimeout(draft.timer); draft.timer = null; }
    if (draft.idle) { clearTimeout(draft.idle); draft.idle = null; }
    if (draft.keep) { clearInterval(draft.keep); draft.keep = null; }
  }
  function stopDraft() {
    stopDraftTimers();
    draftClearRemote();
    draft.to = ''; draft.tid = ''; draft.text = ''; draft.seq = 0; draft.lastSent = 0;
  }
  /* Called on every composer keystroke (text non-empty) and with active=false
     to stop. Text-only streaming: nothing touches threads, storage or push. */
  function setDraft(toEmail, tid, text, active) {
    const me = myEmail(); const to = low(toEmail || '');
    const tx = String(text == null ? '' : text).slice(0, DRAFT_MAX);
    if (!me || !to || !active || !tx.trim()) {
      if (!draft.to || draft.to === to) stopDraft();
      return;
    }
    const t = String(tid || '');
    if (draft.to && (draft.to !== to || draft.tid !== t)) { draftClearRemote(); stopDraftTimers(); draft.to = ''; draft.tid = ''; draft.text = ''; draft.seq = 0; draft.lastSent = 0; draft.keep = null; }
    const switched = draft.to !== to || draft.tid !== t;
    draft.to = to; draft.tid = t; draft.text = tx;
    if (switched) { draft.seq = 0; draft.lastSent = 0; }
    /* v3.0.1: no idle expiry. The draft stays visible to the peer for as long
       as the composer holds text; only emptying it, sending, hiding the app or
       leaving the thread clears it (stopDraft / stopTyping). */
    if (!draft.keep) {
      draft.keep = setInterval(() => {
        if (!draft.to || !draft.text) { clearInterval(draft.keep); draft.keep = null; return; }
        if (now() - draft.lastSent >= DRAFT_KEEP) draftFlush();
      }, 300);
    }
    const wait = draft.lastSent ? Math.max(0, DRAFT_MIN_GAP - (now() - draft.lastSent)) : 0;
    if (wait <= 0) {
      if (draft.timer) { clearTimeout(draft.timer); draft.timer = null; }
      draftFlush();
    } else if (!draft.timer) {
      draft.timer = setTimeout(() => { draft.timer = null; draftFlush(); }, wait);
    }
  }
  /* Subscribes to the peer's draft row only while this device is in the room. */
  function setDraftView(peerEmail, tid) {
    const peer = low(peerEmail || ''), t = String(tid || '');
    if (draftView.ref && draftView.peer === peer && draftView.tid === t) return;
    clearDraftView();
    draftView.peer = peer; draftView.tid = t;
    draftView.inbox = {}; draftView.localAt = {}; draftView.lastAt = {}; draftView.lastSeq = {};
    if (!peer || !t || !cloudAllowed()) return;
    const d = getDb(); const me = myEmail(); if (!d || !me) return;
    try {
      draftView.ref = d.ref(draftPath(me, peer));
      draftView.ref.on('value', (snap) => { try { ingestDraft(snap.val()); } catch (e) {} }, () => {});
    } catch (e) { draftView.ref = null; }
  }
  function clearDraftView() {
    if (draftView.ref) { try { draftView.ref.off(); } catch (e) {} }
    const had = !!draftView.peer || Object.keys(draftView.inbox || {}).length > 0;
    draftView = { peer: '', tid: '', ref: null, inbox: {}, localAt: {}, lastAt: {}, lastSeq: {} };
    if (had) emit('draft');
  }
  function ingestDraft(val) {
    const peer = draftView.peer, tid = draftView.tid;
    if (!peer || !tid) return;
    if (!val || typeof val !== 'object' || String(val.tid || '') !== tid || !String(val.text || '').trim()) {
      if (draftView.inbox[peer]) { delete draftView.inbox[peer]; delete draftView.localAt[peer]; emit('draft'); }
      return;
    }
    const at = Number(val.at || 0) || 0;
    const seq = Number(val.seq || 0) || 0;
    const pAt = draftView.lastAt[peer] || 0, pSeq = draftView.lastSeq[peer] || 0;
    /* out-of-order / duplicate packets are ignored: text never rewinds */
    if (at < pAt || (at === pAt && seq <= pSeq)) return;
    if (at === pAt && seq <= pSeq) return;
    draftView.lastAt[peer] = at; draftView.lastSeq[peer] = seq;
    draftView.inbox[peer] = { tid, text: String(val.text || '').slice(0, DRAFT_MAX), seq, at, name: String(val.name || '').slice(0, 80) };
    draftView.localAt[peer] = now();
    emit('draft');
  }
  /* Fresh preview for the viewed room; null when not both in this thread. */
  function draftOf(peerEmail, tid) {
    const peer = low(peerEmail || '');
    const t = String(tid || '');
    if (!peer || !t || draftView.peer !== peer || draftView.tid !== t) return null;
    const rec = draftView.inbox[peer];
    if (!rec || rec.tid !== t || !rec.text) return null;
    const localAt = draftView.localAt[peer] || 0;
    const age = now() - localAt;
    if (age > DRAFT_FADE) return null;
    return Object.assign({}, rec, { localAt, fadeAt: localAt + DRAFT_FADE });
  }

  /* ── notifications ─────────────────────────────────────────────────── */
  const NOTIF_CAP = 120;
  let notifRaw = [];
  let notifRef = null;
  const localNotifs = new Map();   // id -> record (optimistic writes + preview bus)
  function notifKey(me) { return 'moetify.live.notifs.v1.' + low(me); }
  function notifSeenKey(me) { return 'moetify.live.notifSeen.v1.' + low(me); }
  function loadLocalNotifs() {
    const me = low(myEmail());
    notifRaw = me ? (readJSON(notifKey(me), []) || []) : [];
    if (!Array.isArray(notifRaw)) notifRaw = [];
  }
  function saveLocalNotifs() {
    const me = low(myEmail());
    if (me) writeJSON(notifKey(me), notifRaw.slice(0, NOTIF_CAP));
  }
  function normNotif(v, id) {
    if (!v || typeof v !== 'object') return null;
    const from = low(v.from || v.actor || '');
    const to = low(v.to || v.target || '');
    const type = String(v.type || '').slice(0, 20);
    if (!type) return null;
    const rec = Object.assign({}, v, {
      id: String(v.id || id || uid('n')), type, from, to, at: Number(v.at || v.createdAt || 0) || 0,
      fromName: String(v.fromName || v.name || '').slice(0, 80), fromUsername: String(v.fromUsername || v.username || '').slice(0, 40),
      fromAvatar: (function () { const a = String(v.fromAvatar || ''); return /^https?:\/\//i.test(a) ? a.slice(0, 1000) : (/^data:image\//i.test(a) && a.length <= 420000 ? a : ''); })(),
      postId: v.postId ? String(v.postId).slice(0, 80) : '', threadId: v.threadId ? String(v.threadId).slice(0, 100) : '',
      text: v.text ? String(v.text).slice(0, 240) : '',
    });
    return rec;
  }
  function mergeNotifs(remoteList) {
    const byId = new Map();
    for (const n of notifRaw) if (n && n.id) byId.set(n.id, n);
    for (const n of remoteList) if (n && n.id && !byId.has(n.id)) byId.set(n.id, n);
    for (const [id, n] of localNotifs) if (!byId.has(id)) byId.set(id, n);
    const out = Array.from(byId.values()).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, NOTIF_CAP);
    return out;
  }
  function ingestNotifs(val) {
    const list = [];
    if (val && typeof val === 'object') {
      for (const k of Object.keys(val)) { const n = normNotif(val[k], k); if (n) list.push(n); }
    }
    notifRaw = mergeNotifs(list);
    saveLocalNotifs();
    emit('notifs');
  }
  function subscribeNotifs() {
    if (notifRef) { try { notifRef.off(); } catch (e) {} notifRef = null; }
    loadLocalNotifs();
    const me = low(myEmail());
    if (!me || !cloudAllowed()) { emit('notifs'); return; }
    const d = getDb(); if (!d) return;
    try {
      /* only keep the newest records under the user's node to stay small */
      notifRef = d.ref('notifications/' + ekey(me)).limitToLast(NOTIF_CAP);
      notifRef.on('value', (snap) => { try { ingestNotifs(snap.val() || {}); } catch (e) {} }, () => {});
    } catch (e) {}
  }
  function notificationsFor(meArg) {
    const me = low(meArg || myEmail());
    if (!me) return [];
    if (me === low(myEmail())) return notifRaw.slice();
    const cached = readJSON(notifKey(me), []);
    return Array.isArray(cached) ? cached : [];
  }
  function notify(toEmail, n) {
    const to = low(toEmail); const me = low(myEmail());
    if (!to || !n || !n.type) return null;
    const meta = myProfileName();
    const rec = normNotif(Object.assign({}, n, {
      id: uid('n'), from: me, to: to, at: now(), fromName: meta.name, fromUsername: meta.username, fromAvatar: meta.avatar,
    }));
    if (!rec) return null;
    /* never notify yourself and never resurrect a blocked pair */
    if (to === me) return rec;
    const d = getDb();
    if (d) {
      try {
        const ref = d.ref('notifications/' + ekey(to) + '/' + rec.id);
        ref.set(rec).catch(() => {});
      } catch (e) {}
    }
    /* same-device second account / preview simulation still sees it */
    const seen = readJSON(notifKey(to), []) || [];
    if (Array.isArray(seen) && !seen.some((x) => x && x.id === rec.id)) {
      seen.unshift(rec);
      writeJSON(notifKey(to), seen.slice(0, NOTIF_CAP));
    }
    return rec;
  }
  function removeNotif(id) {
    const me = low(myEmail()); if (!me || !id) return;
    notifRaw = notifRaw.filter((n) => n.id !== id);
    saveLocalNotifs();
    const d = getDb();
    if (d) { try { d.ref('notifications/' + ekey(me) + '/' + id).remove().catch(() => {}); } catch (e) {} }
    emit('notifs');
  }
  function clearNotifs() {
    const me = low(myEmail()); if (!me) return;
    notifRaw = notifRaw.filter((n) => n.from === me); /* keep anything I authored for the local bus */
    localNotifs.clear();
    writeJSON(notifKey(me), []);
    markNotifsSeen(Number.MAX_SAFE_INTEGER);
    const d = getDb();
    if (d) { try { d.ref('notifications/' + ekey(me)).remove().catch(() => {}); } catch (e) {} }
    emit('notifs');
  }
  function notifSeenAt(meArg) {
    const me = low(meArg || myEmail());
    const v = Number(readJSON(notifSeenKey(me), 0)) || 0;
    return v;
  }
  function markNotifsSeen(at) {
    const me = low(myEmail()); if (!me) return;
    const stamp = Number(at) || now();
    writeJSON(notifSeenKey(me), Math.max(stamp, notifSeenAt(me)));
    emit('notifs');
  }
  function unreadNotifCount() {
    const seen = notifSeenAt();
    return notifRaw.filter((n) => (n.at || 0) > seen && n.from !== low(myEmail())).length;
  }
  function sendLocalNotif(rec) {
    /* optimistic loopback for own actions (e.g. preview bot replies) */
    const me = low(myEmail()); if (!me) return;
    const n = normNotif(rec);
    if (!n) return;
    if (!notifRaw.some((x) => x.id === n.id)) { notifRaw.unshift(n); saveLocalNotifs(); }
    emit('notifs');
  }

  /* ── public playlists ──────────────────────────────────────────────── */
  let remotePlaylists = readJSON('moetify.live.playlists.v1', {}) || {};
  function normTrackLite(t) {
    if (!t || typeof t !== 'object') return null;
    const vt = String(t.videoId || t.video_id || '').trim(); const title = String(t.title || '').trim();
    if (!vt || !title) return null;
    return {
      videoId: vt.slice(0, 32), title: title.slice(0, 180), artist: String(t.artist || '').slice(0, 160),
      thumbnail: String(t.thumbnail || t.artworkUrl || '').slice(0, 1000),
      duration_sec: clamp(t.duration_sec || t.duration || 0, 0, 86400),
    };
  }
  function normPlaylist(p, id) {
    if (!p || typeof p !== 'object') return null;
    const owner = low(p.owner || p.ownerEmail || '');
    const name = String(p.name || '').trim().slice(0, 80);
    if (!owner || !name) return null;
    const covRaw = String(p.cover || '');
    /* resized covers are data URLs (~60-200 KB); keep them whole, or drop */
    /* v2.8.9: older uploads can be larger than 420KB; keep them up to 900KB */
    const cov = /^data:image\//i.test(covRaw) ? (covRaw.length <= 900000 ? covRaw : '') : covRaw.slice(0, 1000);
    return {
      id: String(p.id || id || uid('pl')), owner, ownerName: String(p.ownerName || '').slice(0, 80),
      name, desc: String(p.desc || '').slice(0, 240), cover: cov,
      visibility: p.visibility === 'private' ? 'private' : 'public',
      tracks: (Array.isArray(p.tracks) ? p.tracks : []).map(normTrackLite).filter(Boolean).slice(0, 300),
      createdAt: Number(p.createdAt || 0) || 0, updatedAt: Number(p.updatedAt || 0) || 0,
    };
  }
  let playlistRef = null;
  function ingestPlaylists(val) {
    const next = {};
    if (val && typeof val === 'object') {
      for (const ok of Object.keys(val)) {
        const owner = dkey(ok); const row = val[ok]; if (!row || typeof row !== 'object') continue;
        const byId = {};
        for (const pk of Object.keys(row)) { const p = normPlaylist(Object.assign({ owner: owner, ownerEmail: owner }, row[pk] || {}), pk); if (p) byId[p.id] = p; }
        next[owner] = byId;
      }
    }
    remotePlaylists = next;
    writeJSON('moetify.live.playlists.v1', remotePlaylists);
    emit('playlists');
  }
  function subscribePlaylists() {
    if (playlistRef) { try { playlistRef.off(); } catch (e) {} playlistRef = null; }
    if (!cloudAllowed()) { emit('playlists'); return; }
    const d = getDb(); if (!d) return;
    try {
      playlistRef = d.ref('playlists');
      playlistRef.on('value', (snap) => { try { ingestPlaylists(snap.val() || {}); } catch (e) {} }, () => {});
    } catch (e) {}
  }
  function playlistsOf(email) {
    const row = remotePlaylists[low(email)] || {};
    return Object.keys(row).map((k) => row[k]);
  }
  function publishPlaylists(email, list) {
    const me = low(email || myEmail()); if (!me) return false;
    const d = getDb();
    const byId = {};
    /* v2.8.12: private accounts publish their shelf so the Owner can read
       it; social.js cloudPlaylistsOf() hides private owners from everyone
       else. Explicitly private playlists (visibility:'private') still never
       leave the device. */
    const srcList = Array.isArray(list) ? list : [];
    for (const p of srcList) {
      const n = normPlaylist(Object.assign({ owner: me }, p)); if (n && n.visibility !== 'private') byId[n.id] = n;
    }
    remotePlaylists[me] = byId;
    writeJSON('moetify.live.playlists.v1', remotePlaylists);
    emit('playlists');
    if (!d) return false;
    try {
      d.ref('playlists/' + ekey(me)).set(byId).catch(() => {});
      return true;
    } catch (e) { return false; }
  }
  function removePlaylist(email, id) {
    const me = low(email || myEmail()); if (!me || !id) return;
    if (remotePlaylists[me]) { delete remotePlaylists[me][id]; writeJSON('moetify.live.playlists.v1', remotePlaylists); emit('playlists'); }
    const d = getDb(); if (d) { try { d.ref('playlists/' + ekey(me) + '/' + String(id).replace(/[.$#[\]/]/g, '_')).remove().catch(() => {}); } catch (e) {} }
  }

  /* ── 24h notes / thoughts (v3.0.1) ────────────────────────────────────
     notes/<ekey(email)>  { text, track, at, expireAt, name, username }
     A note is a short thought plus an optional currently-playing song. It
     lives 24 hours on the clock (expireAt), is public to followers/friends
     like a status, and is written locally too so the UI works offline. */
  let notesMap = {};
  let notesRef = null;
  const NOTES_TTL = 24 * 3600 * 1000;
  function loadLocalNotes() {
    try { return readJSON('moetify.live.notes.v1', {}) || {}; } catch (e) { return {}; }
  }
  function normNote(v, email) {
    if (!v || typeof v !== 'object') return null;
    const em = low(email || v.email || '');
    const text = String(v.text || '').trim().slice(0, 100);
    const tr = v.track ? normTrack(v.track) : null;
    const at = Number(v.at || 0) || 0;
    const exp = Number(v.expireAt || 0) || (at ? at + NOTES_TTL : 0);
    if (!em || (!text && !tr)) return null;
    if (exp && exp <= Date.now()) return null;
    return { email: em, text, track: tr, at, expireAt: exp, name: String(v.name || '').slice(0, 80), username: String(v.username || '').slice(0, 40) };
  }
  function subscribeNotes() {
    if (notesRef) { try { notesRef.off(); } catch (e) {} notesRef = null; }
    if (!cloudAllowed()) { emit('notes'); return; }
    const d = getDb(); if (!d) return;
    try {
      notesRef = d.ref('notes');
      notesRef.on('value', (snap) => {
        const next = {};
        const val = snap.val() || {};
        if (val && typeof val === 'object') {
          for (const k of Object.keys(val)) { const n = normNote(val[k], dkey(k)); if (n) next[n.email] = n; }
        }
        notesMap = next;
        emit('notes');
      }, () => {});
    } catch (e) {}
  }
  function noteOf(email) {
    const em = low(email || '');
    if (!em) return null;
    const local = loadLocalNotes();
    return normNote(notesMap[em], em) || normNote(local[em], em);
  }
  function publishNote(note) {
    const me = myEmail();
    if (!me) return false;
    const local = loadLocalNotes();
    const rec = normNote(Object.assign({}, note || {}, { email: me, at: now() }), me);
    if (!rec) return clearNote();
    /* regenerate expiry from now on every publish */
    rec.at = now(); rec.expireAt = rec.at + NOTES_TTL;
    const meta = myProfileName();
    rec.name = meta.name; rec.username = meta.username;
    local[me] = rec;
    try { writeJSON('moetify.live.notes.v1', local); } catch (e) {}
    notesMap[me] = rec;
    emit('notes');
    if (cloudAllowed()) {
      const d = getDb();
      if (d) { try { d.ref('notes/' + ekey(me)).set({ text: rec.text, track: rec.track || null, at: rec.at, expireAt: rec.expireAt, name: rec.name, username: rec.username }).catch(() => {}); } catch (e) {} }
    }
    return true;
  }
  function clearNote() {
    const me = myEmail();
    if (!me) return false;
    const local = loadLocalNotes();
    if (local[me]) { delete local[me]; try { writeJSON('moetify.live.notes.v1', local); } catch (e) {} }
    delete notesMap[me];
    emit('notes');
    if (cloudAllowed()) {
      const d = getDb();
      if (d) { try { d.ref('notes/' + ekey(me)).remove().catch(() => {}); } catch (e) {} }
    }
    return true;
  }

  /* ── lifecycle ─────────────────────────────────────────────────────── */
  let activeEmail = '', started = false;
  function start(email) {
    const em = low(email || myEmail());
    if (!em) { stop(); return; }
    if (started && activeEmail === em) return;
    activeEmail = em; started = true;
    loadLocalNotifs();
    subscribeStatus();
    subscribePresence();
    subscribeTyping();
    subscribeNotifs();
    subscribePlaylists();
    subscribeNotes();
    startPresenceHeartbeat();
    publishPresence(true);
  }
  function stop() {
    const wasEmail = activeEmail;
    if (ownTypingTo) { try { writeTyping(ownTypingTo, '', true); } catch (e) {} }
    if (ownTypingTimer) { clearTimeout(ownTypingTimer); ownTypingTimer = null; }
    ownTypingTo = ''; ownTypingTid = ''; ownTypingSentAt = 0;
    try { stopDraft(); clearDraftView(); } catch (e) {}
    stopPresenceHeartbeat();
    try {
      const d = getDb();
      if (d && wasEmail && cloudAllowed()) d.ref('presence/' + ekey(wasEmail)).set({ email: wasEmail, online: false, state: 'offline', chatWith: '', at: now() }).catch(() => {});
    } catch (e) {}
    started = false; activeEmail = '';
    myPresence.state = 'active'; myPresence.chatWith = ''; myPresence.chatTid = '';
    lastPresenceKey = ''; lastPresenceWrite = 0;
    if (statusRef) { try { statusRef.off(); } catch (e) {} statusRef = null; }
    if (presenceRefAll) { try { presenceRefAll.off(); } catch (e) {} presenceRefAll = null; }
    if (typingRef) { try { typingRef.off(); } catch (e) {} typingRef = null; }
    if (notifRef) { try { notifRef.off(); } catch (e) {} notifRef = null; }
    if (playlistRef) { try { playlistRef.off(); } catch (e) {} playlistRef = null; }
    if (notesRef) { try { notesRef.off(); } catch (e) {} notesRef = null; }
    statusMap = {}; typingInbox = {}; notifRaw = []; localNotifs.clear();
    notesMap = {};
    emit('status'); emit('presence'); emit('typing'); emit('notifs'); emit('playlists'); emit('notes');
  }
  function refresh() {
    /* reload local caches when the session flips without network mode */
    loadLocalNotifs(); emit('notifs');
  }

  window.LiveCloud = {
    available: cloudAllowed,
    start, stop, refresh, on, emit,
    statusOf, lastStatusOf, listeningSnapshot, publishStatus, clearStatus, startStatusHeartbeat, stopStatusHeartbeat,
    presenceOf, presenceState, isInChatWith, publishPresence, setChatPresence, startPresenceHeartbeat,
    setTyping, typingOf, presenceSignature,
    setDraft, draftOf, setDraftView, clearDraftView,
    noteOf, publishNote, clearNote, lastSeenOf,
    _testNote: (email, rec) => { const em = low(email || ''); if (!em) return; const n = rec ? normNote(Object.assign({ email: em, at: now() }, rec), em) : null; if (n) notesMap[em] = n; else delete notesMap[em]; emit('notes'); },
    _draftState: () => ({ to: draft.to, tid: draft.tid, text: draft.text, seq: draft.seq, wrote: draft.wrote, view: { peer: draftView.peer, tid: draftView.tid, hasRef: !!draftView.ref } }),
    _testDraftView: (peer, tid) => { clearDraftView(); draftView.peer = low(peer || ''); draftView.tid = String(tid || ''); },
    _testIngestDraft: (val) => { try { ingestDraft(val); } catch (e) {} },
    notificationsFor, unreadNotifCount, notifSeenAt, markNotifsSeen, notify, removeNotif, clearNotifs, sendLocalNotif,
    playlistsOf, publishPlaylists, removePlaylist,
    /* test hooks */
    _ingestStatus: ingestStatus, _ingestPresence: ingestPresence, _ingestTyping: ingestTyping, _ingestNotifs: ingestNotifs, _ingestPlaylists: ingestPlaylists,
    _localNotifs: () => localNotifs,
  };
})();
