/* ═══════════════════════════════════════════════════════════════════
   MOETIFY v2.8.2 · v281.js — account playlists backup, chat-first
   message alerts, and Social speed hooks. Loaded after v280.js.
   ───────────────────────────────────────────────────────────────────
   1. Playlists
      · every playlist belongs to the signed-in account (store.js)
      · mirrored to RTDB /userPlaylists/<ekey>/<id> as soon as it changes
      · restored + merged (newest update wins, tombstones delete) on sign-in
        and on app start, so a fresh install / re-login gets everything back
   2. Messages
      · direct messages never enter the notification center / bell
      · on Android they post an OS notification with the sender's name and
        profile picture; tapping it opens that chat
      · browser fallback uses the Web Notifications API with the avatar icon
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const low = (s) => String(s || '').toLowerCase();
  const ekey = (email) => encodeURIComponent(low(email)).replace(/\./g, '%2E');
  const kkey = (id) => String(id || '').replace(/[.$#\[\]\/]/g, '_').slice(0, 80);
  const now = () => Date.now();
  function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJSON(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function authEmail() {
    try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? low(s.email) : ''; } catch (e) { return ''; }
  }
  function db() {
    try {
      if (!window.MoetifyCloud || !MoetifyCloud.useCloud || !MoetifyCloud.useCloud()) return null;
      if (!window.firebase || !window.MOETIFY_FIREBASE) return null;
      const app = (firebase.apps && firebase.apps[0]) || firebase.initializeApp(window.MOETIFY_FIREBASE);
      return app && app.database ? app.database() : (firebase.database ? firebase.database(app) : null);
    } catch (e) { return null; }
  }

  /* ── 1 · account playlists ⇄ RTDB ─────────────────────────────────── */
  const K_BACKUP = 'moetify.pl.backup.v1.';
  let backupTimer = 0, backupInFlight = false, backupAgain = false, restoring = false;

  function coverForCloud(cover) {
    const c = String(cover || '');
    if (!c) return '';
    /* v2.8.12: never strip an uploaded playlist picture from the backup. A
       size gate here is what made pictures disappear after relogin; only a
       hard RTDB safety ceiling remains (10 MB per write). */
    if (/^data:image\//i.test(c)) return c.length <= 4000000 ? c : '';
    return c.slice(0, 1000);
  }
  function liteTrack(t) {
    if (!t || typeof t !== 'object') return null;
    const vid = String(t.video_id || t.videoId || '').trim();
    const title = String(t.title || '').trim();
    if (!vid || !title) return null;
    return {
      video_id: vid.slice(0, 32), title: title.slice(0, 180), artist: String(t.artist || '').slice(0, 160),
      duration_sec: Math.max(0, Math.min(86400, Number(t.duration_sec) || 0)),
      thumbnail: String(t.thumbnail || t.artworkUrl || '').slice(0, 1000),
      duration: String(t.duration || '').slice(0, 20), kind: String(t.kind || 'song').slice(0, 20),
    };
  }
  function buildBackupPayload(email) {
    const em = low(email);
    const list = (window.L && L.playlistsAll) ? L.playlistsAll() : [];
    const tombs = (window.L && L.tombstonesFor) ? L.tombstonesFor(em) : {};
    const updates = {};
    const base = 'userPlaylists/' + ekey(em) + '/';
    const t = now();
    list.forEach((p) => {
      if (!p || !p.id) return;
      updates[base + kkey(p.id)] = {
        id: String(p.id), owner: em, name: String(p.name || 'Playlist').slice(0, 80),
        desc: String(p.desc || '').slice(0, 400), cover: coverForCloud(p.cover),
        visibility: p.visibility === 'private' ? 'private' : 'public',
        tracks: (p.tracks || []).map(liteTrack).filter(Boolean).slice(0, 300),
        created: Number(p.created) || t, updated: Number(p.updated) || t, deleted: false,
        coverUpdated: Number(p.coverUpdated) || (p.cover ? (Number(p.updated) || t) : 0),
      };
    });
    Object.keys(tombs).forEach((id) => {
      if (list.some((p) => p.id === id)) return;
      const dt = Number(tombs[id]) || t;
      updates[base + kkey(id)] = { id: String(id), owner: em, deleted: true, deletedAt: dt, updated: dt };
    });
    return updates;
  }
  async function runBackup(em) {
    if (low(em) !== authEmail()) return;
    const d = db(); if (!d) return;
    /* v2.8.12: never push before the cloud copy has been merged - a slow
       restore racing a backup is how old pictures / deleted playlists got
       overwritten by an empty local list. */
    if (restoring) { backupAgain = true; scheduleBackup(500); return; }
    if (backupInFlight) { backupAgain = true; return; }
    const updates = buildBackupPayload(em);
    if (!Object.keys(updates).length) return;
    backupInFlight = true;
    try {
      await d.ref('/').update(updates);
      writeJSON(K_BACKUP + em, now());
    } catch (e) { /* offline: the next playlists change / sign-in retries */ }
    backupInFlight = false;
    if (backupAgain) { backupAgain = false; scheduleBackup(400); }
  }
  function scheduleBackup(delay) {
    const em = authEmail(); if (!em) return;
    if (backupTimer) clearTimeout(backupTimer);
    backupTimer = setTimeout(() => { backupTimer = 0; try { runBackup(em); } catch (e) {} }, delay == null ? 600 : delay);
  }
  let restoreAt = 0, restoreEmail = '';
  async function restore(email, force) {
    const em = low(email || authEmail());
    if (!em || em !== authEmail()) return false;
    if (!force && restoreEmail === em && now() - restoreAt < 2500) return false;
    restoreEmail = em; restoreAt = now();
    const d = db();
    if (!d) return false;
    restoring = true;
    try {
      const snap = await d.ref('userPlaylists/' + ekey(em)).once('value');
      const val = snap && snap.val ? snap.val() : null;
      if (!val || typeof val !== 'object') { restoring = false; scheduleBackup(900); return false; }
      const changed = (window.L && L.mergeCloudPlaylists) ? L.mergeCloudPlaylists(em, val) : false;
      restoring = false;
      scheduleBackup(900);
      return !!changed;
    } catch (e) { restoring = false; return false; }
  }
  function syncAccount(email, force) {
    const em = low(email == null ? authEmail() : email);
    try { if (window.L && L.switchPlaylistsAccount) L.switchPlaylistsAccount(em); } catch (e) {}
    if (em) {
      scheduleBackup(700);
      restore(em, force).catch(() => {});
    }
  }
  function bootPlaylists() {
    syncAccount(authEmail(), true);
    try {
      if (window.L && L.on) L.on('playlists', () => scheduleBackup(650));
    } catch (e) {}
    try {
      if (window.MoetifyAuth && MoetifyAuth.onChange) {
        MoetifyAuth.onChange((ev) => {
          const t = ev && ev.type;
          if (t === 'signin') syncAccount(ev.email || authEmail(), true);
          else if (t === 'signout') syncAccount('', false);
        });
      }
    } catch (e) {}
    try { window.addEventListener('online', () => { const em = authEmail(); if (em) { restore(em, true).catch(() => {}); scheduleBackup(500); } }); } catch (e) {}
  }

  /* ── 2 · message alerts: chat + OS tray with photo & name ─────────── */
  const sessionAt = now();
  const K_MSG_FIRED = 'moetify.msgfired.v281.';
  function firedSet(em) { const a = readJSON(K_MSG_FIRED + em, []); return new Set(Array.isArray(a) ? a : []); }
  function saveFired(em, set) { writeJSON(K_MSG_FIRED + em, Array.from(set).slice(-400)); }
  function peerInfo(n) {
    let u = null;
    try { u = window.Social && Social.people ? (Social.people.userOf(n.from) || Social.people.userOf(n.fromName || '')) : null; } catch (e) {}
    if (!u && window.Social && Social.people && Social.people.displayUser) { try { const d = Social.people.displayUser(n.from); if (d && !d.fallback) u = d; } catch (e) {} }
    if (!u && window.Social && Social.people && Social.people.hintFor) { try { u = Social.people.hintFor(n.from); } catch (e) {} }
    const name = (u && (u.name || u.username)) || n.fromName || String(n.from || '').split('@')[0] || 'Someone';
    let avatar = '';
    try { avatar = (u && window.Social && Social.people) ? Social.people.avatarUrl(u) : ''; } catch (e) {}
    /* fall back to the avatar the sender stamped on the notification record */
    if (!avatar && n.fromAvatar) avatar = String(n.fromAvatar);
    if (avatar && !/^(https?:|data:image\/)/i.test(avatar)) avatar = '';
    return { name: String(name).slice(0, 60), avatar };
  }
  function fireMessageNotif(n) {
    try { if (window.Social && Social.isViewingChatFor && Social.isViewingChatFor(n && n.from)) return 'none'; } catch (e) {}
    const info = peerInfo(n);
    const body = String(n.text || 'New message').slice(0, 160);
    const thread = String(n.threadId || n.id || '');
    const N = window.MoetifyNative;
    if (N && typeof N.notify === 'function') {
      try { N.notify(info.name, body, thread, String(n.from || ''), info.name, info.avatar || ''); return 'native'; } catch (e) {}
    }
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const opts = { body, tag: 'moetify-msg-' + thread, renotify: true, icon: info.avatar || 'icons/icon-192.png', badge: 'icons/icon-192.png' };
        const nt = new Notification(info.name, opts);
        nt.onclick = () => { try { window.focus(); if (window.Social && Social.openChatWith) Social.openChatWith(n.from, thread); nt.close(); } catch (e) {} };
        return 'browser';
      }
    } catch (e) {}
    return 'none';
  }
  function handleNotifs() {
    const em = authEmail(); if (!em) return 0;
    const list = (window.LiveCloud && LiveCloud.notificationsFor) ? LiveCloud.notificationsFor(em) : [];
    const fired = firedSet(em);
    let changed = false, firedCount = 0;
    (Array.isArray(list) ? list : []).forEach((n) => {
      if (!n || n.type !== 'message' || !n.id || !n.from || low(n.from) === em) return;
      if (fired.has(n.id)) return;
      fired.add(n.id); changed = true;
      const fresh = (Number(n.at) || 0) >= sessionAt - 4000;
      if (!fresh) return;
      try { if (window.Social && Social.noteIncomingMessage) Social.noteIncomingMessage(n); } catch (e) {}
      /* v2.8.8: no alert while that exact chat is open on screen */
      let viewing = false;
      try { viewing = !!(window.Social && Social.isViewingChatFor && Social.isViewingChatFor(n.from)); } catch (e) {}
      if (!viewing) {
        /* v3.0.0: shared fingerprint ledger — a duplicate record for the same
           message never rings the tray twice. */
        const ok = !(window.V270 && typeof V270.claimNotif === 'function') || V270.claimNotif(n, 'msg');
        if (ok) { fireMessageNotif(n); firedCount++; }
      }
      try { if (window.Social && Social.refreshBadges) Social.refreshBadges(); } catch (e) {}
    });
    if (changed) saveFired(em, fired);
    return firedCount;
  }
  function messagePromptText(n) { return n && n.type === 'message'; }
  function bootMessages() {
    try {
      if (window.LiveCloud && LiveCloud.on) {
        LiveCloud.on((kind) => { if (kind === 'notifs') { try { handleNotifs(); } catch (e) {} } });
      }
    } catch (e) {}
    try {
      if (window.MoetifyAuth && MoetifyAuth.onChange) {
        MoetifyAuth.onChange((ev) => {
          const t = ev && ev.type;
          if (t === 'signin') setTimeout(() => { try { handleNotifs(); } catch (e) {} }, 120);
        });
      }
    } catch (e) {}
    setTimeout(() => { try { handleNotifs(); } catch (e) {} }, 300);
    setTimeout(() => { try { handleNotifs(); } catch (e) {} }, 1600);
  }

  /* ── 3 · init ─────────────────────────────────────────────────────── */
  function init() {
    bootPlaylists();
    bootMessages();
    try { if (window.V280) V280.v281 = true; } catch (e) {}
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(init, 0);
  else document.addEventListener('DOMContentLoaded', init);

  /* Native notification tap lands here (MainActivity dispatches). */
  window.MoetifyOpenChatFromNotify = function (peer, threadId) {
    try {
      if (window.Social && Social.openChatWith) return !!Social.openChatWith(peer, threadId);
    } catch (e) {}
    return false;
  };

  window.V281 = {
    version: '3.3.3',
    syncAccount, restore, runBackup, handleNotifs, fireMessageNotif,
    _buildBackupPayload: buildBackupPayload,
    _firedSet: firedSet,
  };
})();
