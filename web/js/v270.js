/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY v2.7 · v270.js — notification centre, OS notifications, live
   listening presence for signed-in listeners, and small polish helpers.
   Loaded after app.js; hooks the public Player / LiveCloud / Social APIs.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const K_FIRED = 'moetify.v270.notified.v1';
  const K_SEENLOG = 'moetify.v270.seenlog.v1';
  const low = (s) => String(s == null ? '' : s).trim().toLowerCase();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJSON(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function me() { try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? low(s.email) : ''; } catch (e) { return ''; } }
  function isSignedIn() { try { return !!(window.MoetifyAuth && MoetifyAuth.isSignedIn && MoetifyAuth.isSignedIn()); } catch (e) { return false; } }
  function now() { return Date.now(); }
  function fmtAgo(t) {
    const s = Math.max(0, Math.floor((now() - (Number(t) || 0)) / 1000));
    if (s < 60) return 'now';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    return Math.floor(s / 86400) + 'd';
  }
  function fmtTime(t) {
    try { return new Date(Number(t) || 0).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; }
  }
  function hashColor(s) {
    const palette = [['#ffd5dc', '#c2415f'], ['#b6e3f4', '#0e7490'], ['#ffdfbf', '#b45309'], ['#c0aede', '#6d28d9'], ['#d1d4f9', '#4338ca'], ['#b5ead7', '#047857']];
    let h = 0; const str = String(s || 'm'); for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }
  function initials(name) {
    const parts = String(name || 'Listener').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] || 'L')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }

  /* ── OS notifications ─────────────────────────────────────────────── */
  function nativeBridge() { try { return window.MoetifyNative || null; } catch (e) { return null; } }
  function osPermissionState() {
    const N = nativeBridge();
    if (N && typeof N.notify === 'function') return 'native';
    try { if ('Notification' in window) return Notification.permission; } catch (e) {}
    return 'unsupported';
  }
  function requestOSPermission() {
    const N = nativeBridge();
    if (N && typeof N.notify === 'function') {
      try { if (typeof N.requestNotificationPermission === 'function') { N.requestNotificationPermission(); return Promise.resolve('native'); } } catch (e) {}
      return Promise.resolve('native');
    }
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        return Notification.requestPermission().then((p) => { paintCenterPerm(); return p; }).catch(() => 'denied');
      }
      return Promise.resolve(Notification.permission);
    } catch (e) { return Promise.resolve('unsupported'); }
  }
  function notifyText(n) {
    const who = n.fromName || String(n.from || '').split('@')[0] || 'Someone';
    if (n.type === 'message') return { title: who + ' messaged you', body: n.text || 'New message on MOETIFY' };
    if (n.type === 'follow') return { title: who + ' started following you', body: 'Open MOETIFY to follow back' };
    if (n.type === 'like') return { title: who + ' liked your post', body: n.text || 'Your post got a new like' };
    if (n.type === 'comment') return { title: who + ' commented on your post', body: n.text || 'New comment' };
    if (n.type === 'reply') return { title: who + ' replied to your comment', body: n.text || 'New reply' };
    return { title: 'MOETIFY', body: n.text || 'You have a new notification' };
  }
  function notifAvatarOf(n) {
    /* v3.0.0: avatar shown on likes / comments / replies / follows — profile
       picture from the live social graph, else the one stamped on the record. */
    let av = '';
    try {
      const P = window.Social && Social.people;
      if (P) {
        const u = P.userOf(n.from) || P.userOf(n.fromName || '') || (P.displayUser ? P.displayUser(n.from) : null);
        if (u && !u.fallback) av = P.avatarUrl ? P.avatarUrl(u) : (u.avatar || '');
      }
    } catch (e) {}
    if (!av && n.fromAvatar) av = String(n.fromAvatar);
    if (!av) av = String(n.from || '');
    return /^(https?:|data:image\/)/i.test(av) ? av : '';
  }
  function fireOS(n) {
    if (!isSignedIn()) return false;
    const t = notifyText(n);
    const N = nativeBridge();
    if (N && typeof N.notifySocial === 'function') {
      try {
        const tag = String(n.type || 'social') + '-' + String(n.postId || n.threadId || n.id || '');
        N.notifySocial(t.title, t.body, tag, String(n.from || ''), String(n.fromName || ''), notifAvatarOf(n), String(n.type || 'social'));
        return true;
      } catch (e) {}
    }
    if (N && typeof N.notify === 'function') {
      try { N.notify(t.title, t.body, String(n.threadId || n.postId || n.id || '')); return true; } catch (e) {}
    }
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        const opts = { body: t.body, tag: 'moetify-' + String(n.id || n.type || 'n'), renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' };
        try { new Notification(t.title, opts); return true; } catch (e) {}
      }
    } catch (e) {}
    return false;
  }
  /* v3.0.0: shared event-fingerprint ledger. Two notification records for
     the same event (different ids, or a re-synced snapshot) collapse to one
     OS alert; native postNotification runs the same 5s guard again. */
  const K_LEDGER = 'moetify.notif.fired.v300';
  function notifFingerprint(n, scope) {
    const parts = [scope || '', String(n.type || ''), low(n.from || n.fromName || ''), String(n.postId || ''), String(n.threadId || ''), String(n.commentId || ''), String(n.text || '').replace(/\s+/g, ' ').trim().slice(0, 120).toLowerCase()];
    return parts.join('|');
  }
  function claimNotif(n, scope) {
    try {
      const em = me(); if (!em) return true;
      const fp = notifFingerprint(n, scope);
      const at = Number(n && n.at) || now();
      const key = K_LEDGER + '.' + em;
      let m = readJSON(key, {}); if (!m || typeof m !== 'object' || Array.isArray(m)) m = {};
      const prev = Number(m[fp]);
      if (prev && Math.abs(at - prev) <= 6000) return false;
      m[fp] = at;
      const keys = Object.keys(m);
      if (keys.length > 240) { keys.sort((a, b) => Number(m[a]) - Number(m[b])); for (const k of keys.slice(0, keys.length - 180)) delete m[k]; }
      writeJSON(key, m);
      return true;
    } catch (e) { return true; }
  }
  function resetLedger() { try { localStorage.removeItem(K_LEDGER + '.' + me()); } catch (e) {} }
  function firedSet() { const a = readJSON(K_FIRED, []); return new Set(Array.isArray(a) ? a : []); }
  function markFired(id) {
    const s = firedSet(); s.add(id);
    writeJSON(K_FIRED, Array.from(s).slice(-300));
  }

  /* ── notification list ────────────────────────────────────────────── */
  function notifications() {
    const em = me(); if (!em || !isSignedIn()) return [];
    try {
      const list = (window.LiveCloud && LiveCloud.notificationsFor) ? LiveCloud.notificationsFor(em) : [];
      /* v2.8.1: direct messages never show in the notification center or OS tray —
         they arrive as chats with the sender's avatar and name instead */
      return (Array.isArray(list) ? list : [])
        .filter((n) => n && n.from && low(n.from) !== em && n.type !== 'message')
        .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    } catch (e) { return []; }
  }
  function unreadCount() {
    try {
      if (!isSignedIn() || !window.LiveCloud) return 0;
      const em = me();
      const seenKey = 'moetify.live.notifSeen.v1.' + em;
      const seen = Number(readJSON(seenKey, 0)) || 0;
      return notifications().filter((n) => (Number(n.at) || 0) > seen).length;
    } catch (e) { return 0; }
  }
  function markSeen() {
    try { if (window.LiveCloud && LiveCloud.markNotifsSeen) LiveCloud.markNotifsSeen(now()); } catch (e) {}
    refreshBell();
  }

  /* ── live notification ingestion ───────────────────────────────────── */
  let started = false, startAt = 0;
  function onNotifsChanged() {
    const list = notifications();
    const fired = firedSet();
    let changed = false;
    for (const n of list.slice().reverse()) {
      if (!n || !n.id || fired.has(n.id)) continue;
      fired.add(n.id); markFired(n.id); changed = true;
      /* only alert for records that arrived after this session armed — except
         notifications that are genuinely unread from the last few minutes */
      const fresh = (Number(n.at) || 0) >= startAt - 4000;
      if (fresh && low(n.from) !== me()) {
        if (claimNotif(n, 'social')) fireOS(n);
        try { if (window.Social && Social.refreshBadges) Social.refreshBadges(); } catch (e) {}
      }
    }
    if (changed) refreshBell();
    refreshBell();
  }
  /* called by social.js notifyUser right after writing a row for someone else
     on this device; if the signed-in listener is the recipient, surface it. */
  function onLocalNotify(target, rec) {
    try {
      if (!rec || low(target) !== me()) return;
      /* same-device second account: write into my local live cache via ingest */
      if (window.LiveCloud && LiveCloud._ingestNotifs) { /* remote listener handles snapshot */ }
      refreshBell();
    } catch (e) {}
  }

  /* ── live listening presence ──────────────────────────────────────── */
  function statusOn() {
    try { const a = window.MoetifyAuth; if (a && a.profilePrefs) return a.profilePrefs().hideStatus !== true; } catch (e) {}
    return true;
  }
  function snapshot() {
    let playing = false, tr = null, pos = 0;
    try {
      const c = window.Player && Player.current;
      const S = window.Player && Player.S;
      if (c && c.video_id) {
        playing = !!(S && S.playing && !S.loading);
        pos = Number(S && S.pos) || 0;
        tr = { videoId: c.video_id, title: c.title || '', artist: c.artist || '', thumbnail: c.thumbnail || c.artworkUrl || '', duration: Number(c.duration_sec || c.duration || 0) || 0 };
      }
    } catch (e) {}
    if (!statusOn()) return { playing: false, track: null, pos: 0 };
    return { playing: !!(playing && tr), track: tr, pos: pos };
  }
  let statusT = 0;
  function pushStatus(force) {
    if (!isSignedIn() || !window.LiveCloud || !LiveCloud.available || !LiveCloud.available()) return;
    clearTimeout(statusT);
    statusT = setTimeout(() => {
      try { if (window.LiveCloud && LiveCloud.publishStatus) LiveCloud.publishStatus(snapshot()); } catch (e) {}
    }, force ? 0 : 450);
  }

  /* ── top bar bell + notification sheet ────────────────────────────── */
  function ensureBell() {
    /* v2.7.2: the Home top-bar bell is retired — notifications live in Social inbox. */
    try { const old = document.getElementById('v270-bell'); if (old) old.remove(); } catch (e) {}
  }
  function refreshBell() {
    try {
      const b = document.getElementById('v270-bell');
      const n = unreadCount();
      if (b) {
        b.hidden = !isSignedIn();
        const c = b.querySelector('.v270-count');
        if (c) { c.textContent = n > 99 ? '99+' : String(n); c.hidden = n <= 0; }
        b.classList.toggle('has-unread', n > 0);
      }
      const nav = document.querySelector('.s2-nav-b[data-nav="inbox"]');
      if (nav && window.Social && Social.S && Social.S.open) {
        /* social's own nav badges are refreshed by social.js */
      }
    } catch (e) {}
  }

  function paintCenterPerm() {
    const el = document.querySelector('#v270-sheet [data-v270-perm]');
    if (!el) return;
    const st = osPermissionState();
    el.textContent = st === 'granted' || st === 'native' ? 'Device notifications are on' : st === 'denied' ? 'Notifications blocked in browser settings' : st === 'unsupported' ? 'On-device alerts appear inside MOETIFY' : 'Turn on device notifications';
    el.disabled = st === 'granted' || st === 'native' || st === 'denied' || st === 'unsupported';
  }
  function openCenter() {
    if (!isSignedIn()) { return; }
    const list = notifications();
    markSeen();
    const rows = list.length ? list.map((n) => {
      const who = n.fromName || String(n.from || '').split('@')[0] || 'Listener';
      const [bg, fg] = hashColor(n.from || who);
      const avUrl = notifAvatarOf(n);
      const sub = n.type === 'follow' ? 'started following you' : n.type === 'like' ? 'liked your post' : n.type === 'comment' ? 'commented: ' + (n.text || '') : n.type === 'reply' ? 'replied: ' + (n.text || '') : n.type === 'message' ? (n.text || 'sent you a message') : (n.text || '');
      return `<button class="v270-nrow" type="button" data-v270-open="${esc(n.type || '')}" data-from="${esc(n.from || '')}" data-post="${esc(n.postId || '')}" data-thread="${esc(n.threadId || '')}">
        <span class="v270-av" style="background:${bg};color:${fg}">${avUrl ? `<img src="${esc(avUrl)}" alt="" onerror="this.remove()">` : ''}<span class="v270-av-ini">${esc(initials(who))}</span></span>
        <span class="v270-ntxt"><b>${esc(who)}</b><span>${esc(sub)}</span><em>${esc(fmtAgo(n.at))} · ${esc(fmtTime(n.at))}</em></span>
        <i class="v270-nic ${esc(n.type || '')}">${n.type === 'like' ? '♥' : n.type === 'follow' ? '+' : n.type === 'message' ? '✉' : '💬'}</i>
      </button>`;
    }).join('') : '<div class="v270-empty">No notifications yet.<br><span>Follows, likes, comments and messages land here the moment they happen.</span></div>';
    const sheet = UI.sheet({
      title: 'Notifications',
      sub: list.length ? list.length + ' recent' : 'All caught up',
      className: 'v270-sheet',
      html: `<div id="v270-sheet">
        <button class="v270-perm" type="button" data-v270-perm>Turn on device notifications</button>
        ${rows ? `<div class="v270-nlist">${rows}</div>` : ''}
        ${rows ? '' : `<div class="v270-emptywrap">${rows}</div>`}
        <button class="v270-clear" type="button" data-v270-clear>Clear all</button>
      </div>`,
      onClose() {},
    });
    try { sheet.el.id = 'v270-sheet-wrap'; } catch (e) {}
    paintCenterPerm();
    sheet.body.addEventListener('click', (e) => {
      const perm = e.target.closest('[data-v270-perm]');
      if (perm) { requestOSPermission(); return; }
      const clear = e.target.closest('[data-v270-clear]');
      if (clear) {
        try { if (window.LiveCloud) LiveCloud.clearNotifs(); } catch (er) {}
        try { sheet.close(); } catch (er) {}
        setTimeout(() => { try { openCenter(); } catch (er) {} }, 60);
        refreshBell();
        return;
      }
      const row = e.target.closest('[data-v270-open]');
      if (!row) return;
      const kind = row.dataset.v270Open, from = row.dataset.from, post = row.dataset.post, thread = row.dataset.thread;
      sheet.close();
      setTimeout(() => { openTarget(kind, from, post, thread); }, 80);
    });
  }
  function openTarget(kind, from, post, thread) {
    try {
      if (window.MoetifyOpenChat) MoetifyOpenChat({}); else if (window.Social && Social.open) Social.open({});
      setTimeout(() => {
        try {
          if (!window.Social || !Social.S || !Social.S.open) return;
          if (kind === 'message' && thread) Social.go('thread', { convId: thread });
          else if ((kind === 'like' || kind === 'comment' || kind === 'reply') && post) Social.go('post', { postId: post });
          else if (from) Social.go('profile', { userId: from });
          else Social.go('feed', {});
        } catch (e) {}
      }, 180);
    } catch (e) {}
  }

  /* ── lifecycle ────────────────────────────────────────────────────── */
  function startLive(email) {
    const em = low(email || me());
    if (!em || !window.LiveCloud) return;
    try {
      LiveCloud.start(em);
      LiveCloud.startStatusHeartbeat(snapshot);
      pushStatus(true);
    } catch (e) {}
  }
  function arm() {
    if (started) return;
    started = true; startAt = now();
    try {
      if (window.LiveCloud && LiveCloud.on) LiveCloud.on((kind) => {
        if (kind === 'notifs') onNotifsChanged();
        else if (kind === 'status') { try { if (window.Social && Social.refreshBadges) Social.refreshBadges(); } catch (e) {} }
      });
    } catch (e) {}
    try {
      if (window.Player && Player.on) {
        const kick = () => pushStatus(false);
        ['track', 'state', 'playing'].forEach((ev) => Player.on(ev, kick));
        Player.on('time', () => { const S = Player.S; if (!S || !S.playing) return; if (Math.floor((S.pos || 0) % 15) === 0) pushStatus(false); });
      }
    } catch (e) {}
    setTimeout(() => {
      ensureBell();
      if (isSignedIn()) {
        const em = me();
        /* load persisted notification cache immediately, then connect */
        try { if (window.LiveCloud && LiveCloud.refresh) LiveCloud.refresh(); } catch (e) {}
        startLive(em);
        onNotifsChanged();
      }
    }, 1200);
    setInterval(() => { ensureBell(); refreshBell(); }, 4000);
  }

  function boot() {
    /* v2.7: every playlist create/edit/delete publishes to the live channel,
       so a listener's public playlists show on their profile for everyone. */
    try {
      if (window.L && L.on) {
        L.on('playlists', () => {
          try { if (window.Social && Social.publishPlaylists) Social.publishPlaylists(); } catch (e) {}
        });
      }
    } catch (e) {}
    try {
      if (window.MoetifyAuth && MoetifyAuth.onChange) {
        MoetifyAuth.onChange((ev) => {
          const t = ev && ev.type;
          if (t === 'signin') {
            startAt = now();
            const em = me();
            localStorage.removeItem('moetify.live.notifs.v1.' + em);
            writeJSON('moetify.live.notifSeen.v1.' + em, now() - 1000);
            setTimeout(() => {
              ensureBell(); startLive(em); onNotifsChanged();
              try { if (window.Social && Social.publishPlaylists) Social.publishPlaylists(); } catch (e) {}
            }, 600);
          } else if (t === 'signout') {
            try { if (window.LiveCloud) LiveCloud.stop(); } catch (e) {}
            ensureBell(); refreshBell();
          } else if (t === 'user') {
            refreshBell();
            setTimeout(() => pushStatus(true), 200);
          }
        });
      }
    } catch (e) {}
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm); else arm();
  }

  /* ── pull-to-refresh: Home tab + Social Home feed ─────────────────── */
  let ptrEl = null, ptrState = null;
  function ptrInit() {
    if (ptrEl) return;
    ptrEl = document.createElement('div');
    ptrEl.className = 'v270-ptr';
    ptrEl.setAttribute('aria-hidden', 'true');
    ptrEl.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg>';
    document.body.appendChild(ptrEl);
  }
  function ptrTarget(t) {
    /* which screen is scrolling under the finger? */
    try {
      const s = window.Social && Social.S;
      if (s && s.open) {
        const body = t.closest && t.closest('.s2-body');
        if (s.route === 'feed' && !Social.UIState.navLayers.length && body && body.scrollTop <= 0) return 'social';
        return '';
      }
      if (window.App && App.tab === 'home') {
        const dv = document.getElementById('detail-view');
        if (dv && dv.classList.contains('open')) return '';
        if (document.querySelector('.sheet.open')) return '';
        const vp = document.getElementById('viewport');
        if (vp && (vp.scrollTop || 0) <= 0) return 'home';
      }
    } catch (e) {}
    return '';
  }
  function ptrRefresh(kind) {
    return new Promise((resolve) => {
      try {
        if (kind === 'home') {
          if (window.Views && Views.loadHome) Views.loadHome(true);
          else if (window.App && App.refreshCurrentTab) App.refreshCurrentTab();
        } else if (kind === 'social') {
          try { if (window.LiveCloud && LiveCloud.refresh) LiveCloud.refresh(); } catch (e) {}
          try { if (window.Social) { if (Social.refreshLive) Social.refreshLive(); if (Social.refreshBadges) Social.refreshBadges(); if (Social.changed) Social.changed(); } } catch (e) {}
        }
      } catch (e) {}
      setTimeout(resolve, 650);
    });
  }
  function ptrBoot() {
    ptrInit();
    let startY = 0, dy = 0, kind = '', active = false, busy = false;
    document.addEventListener('touchstart', (e) => {
      if (busy || !e.touches || e.touches.length !== 1) return;
      const t = e.target;
      kind = ptrTarget(t); if (!kind) return;
      active = true; startY = e.touches[0].clientY; dy = 0;
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!active || busy) return;
      const y = e.touches[0].clientY;
      const d = y - startY;
      if (d <= 0) { dy = 0; ptrEl.classList.remove('show'); return; }
      dy = Math.min(110, d * 0.52);
      ptrEl.classList.add('show');
      ptrEl.classList.toggle('ready', dy >= 56);
      ptrEl.style.transform = `translateY(${Math.max(0, dy - 18)}px) scale(.86)`;
      if (d > 8 && e.cancelable) { try { e.preventDefault(); } catch (er) {} }
    }, { passive: false });
    const end = () => {
      if (!active) return;
      active = false;
      const ready = dy >= 56;
      ptrEl.style.transform = '';
      ptrEl.classList.remove('ready');
      if (!ready) { ptrEl.classList.remove('show'); return; }
      busy = true; ptrEl.classList.add('spin');
      ptrRefresh(kind).then(() => {
        ptrEl.classList.remove('spin');
        ptrEl.classList.add('done');
        setTimeout(() => { ptrEl.classList.remove('show', 'done'); busy = false; }, 220);
      });
    };
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', end, { passive: true });
  }

  /* ── Home watchdog: a stuck skeleton never lives past ~8s ─────────── */
  function homeWatchdog() {
    let lastTry = 0;
    setInterval(() => {
      try {
        if (!window.App || App.tab !== 'home') return;
        const body = document.getElementById('home-body');
        if (!body) return;
        const stuck = !!body.querySelector('.skel') && !(window.Views && Views.state && Views.state.home);
        if (!stuck) return;
        const t = Date.now();
        if (t - lastTry < 9000) return;
        lastTry = t;
        if (window.Views && Views.loadHome) Views.loadHome(true);
      } catch (e) {}
    }, 2500);
  }

  window.V270 = {
    notifications, unreadCount, markSeen, refreshBell, openCenter, openTarget,
    onLocalNotify, fireOS, requestOSPermission, osPermissionState, snapshot, pushStatus, refreshPresence: () => pushStatus(true),
    claimNotif, resetLedger, notifFingerprint,
    _fired: () => Array.from(firedSet()),
  };
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { ptrBoot(); homeWatchdog(); }); else { ptrBoot(); homeWatchdog(); } } catch (e) {}
  boot();
})();
