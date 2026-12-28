/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/core.js — state + flows for the social overlay
   Auth / onboarding, conversations, 1:1 chat (optimistic send + socket +
   `after` catch-up), song cards, listening-status reads, privacy toggle.
   No DOM here: ui.js renders from this state and calls these methods.
   Pinned contract: agora-oss-org/agora-server@aa54b79 (docs/MANIFEST.md).
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;        // Agora default MAX_UPLOAD_BYTES (25 MiB)
  const MAX_MESSAGE_CHARS = 10000;                  // sendMessageSchema content max
  const STATUS_FRESH_MS = 5 * 60 * 1000;            // newer than this + isPlaying => "Now playing"
  const TYPING_TTL_MS = 4500;
  const POLL_MS = 7000;
  const USERNAME_RX = /^[a-z0-9_]{3,24}$/;
  const ROOTS = ['connect', 'auth', 'onboarding', 'feed', 'discover', 'inbox', 'share'];

  const S = {
    inited: false,
    open: false,
    layer: null,
    route: 'inbox',
    params: {},
    history: [],
    /* session */
    user: null,
    bootedFor: null,
    configured: false,
    config: { apiBase: '', projectId: '', googleClientId: '' },
    /* auth screen */
    auth: { mode: 'signin', busy: false, error: '', notice: '' },
    oauth: { busy: false, error: '' },
    dev: { accounts: null, loading: false, error: '', projectId: '' },
    /* onboarding / edit profile */
    onboard: { mode: 'onboard', name: '', username: '', bio: '', checking: false, available: null, busy: false, error: '', field: '', notice: '' },
    /* inbox */
    inboxTab: 'chats',
    conversations: [],
    convsLoading: false,
    convsLoaded: false,
    convsError: '',
    unread: { total: 0, provisioned: false },
    /* find */
    find: { query: '', results: [], loading: false, error: '', searched: false },
    /* profile */
    profile: { userId: null, user: null, loading: false, error: '', status: undefined, polledAt: 0 },
    /* active thread */
    activeId: null,
    peer: null,
    peerStatus: undefined,
    peerTypingAt: 0,
    threads: {},
    draft: '',
    /* share */
    pendingShare: null,
    share: { track: null, step: 'pick', target: null, targetUser: null, desc: '', file: null, fileError: '', busy: false, error: '', people: null, peopleLoading: false, query: '', pickedConvId: '' },
    /* settings sheet bits */
    settings: { open: false },
    /* runtime */
    rtState: 'idle',
    pollTimer: 0,
    pollBusy: false,
    tick: 0,
    lastPaintRoute: '',
  };

  let subs = [];
  function on(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; }
  let paintQueued = false;
  function changed() {
    if (paintQueued) return;
    paintQueued = true;
    const run = () => { paintQueued = false; subs.slice().forEach((fn) => { try { fn(); } catch (e) { console.error('[social]', e); } }); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else setTimeout(run, 0);
  }

  /* ── small helpers ──────────────────────────────────────────────────── */
  const nowIso = () => new Date().toISOString();
  const trim = (v) => String(v == null ? '' : v).trim();
  const lower = (v) => trim(v).toLowerCase();
  const ts = (iso) => { const n = Date.parse(iso || ''); return isNaN(n) ? 0 : n; };
  const clone = (v) => { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } };
  const uid = (p) => (p || 'l') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  function meId() { return (S.user && S.user.id) || ''; }
  function isMine(m) { return !!(m && m.userId && m.userId === meId()); }
  function metaOf(m) { return (m && m.metadata && typeof m.metadata === 'object' && !Array.isArray(m.metadata)) ? m.metadata : {}; }
  function isSong(m) { const x = metaOf(m); return x.type === 'song' && !!x.videoId; }
  function songOf(m) { const x = metaOf(m); return { videoId: String(x.videoId || ''), title: String(x.title || 'Unknown title'), artist: String(x.artist || 'Unknown artist'), artworkUrl: String(x.artworkUrl || ''), duration: Number(x.duration) || 0, isLocal: !!x.isLocal, attached: !!x.attached }; }
  function errText(e) { return (e && (e.message || e.code)) || 'Something went wrong'; }
  function statusLine(st) {
    if (!st || !st.song) return '';
    const fresh = !!st.isPlaying && (Date.now() - ts(st.updatedAt) < STATUS_FRESH_MS);
    return (fresh ? 'Now playing' : 'Last played') + ' — ' + (st.song.title || 'Unknown title') + ' · ' + (st.song.artist || 'Unknown artist');
  }
  function isFreshStatus(st) {
    return !!(st && st.isPlaying && (Date.now() - ts(st.updatedAt) < STATUS_FRESH_MS));
  }
  function needsOnboarding(u) {
    if (!u) return true;
    return !trim(u.username) || !(u.metadata && u.metadata.mootifyOnboarded === true);
  }
  function normalizeMsg(m) {
    if (!m || typeof m !== 'object') return null;
    const out = Object.assign({}, m);
    if (!out.metadata || typeof out.metadata !== 'object') out.metadata = {};
    if (!Array.isArray(out.files)) out.files = Array.isArray(m.files) ? m.files : [];
    return out;
  }
  function sortMsgs(list) {
    list.sort((a, b) => (ts(a.createdAt) - ts(b.createdAt)) || String(a.id).localeCompare(String(b.id)));
    return list;
  }

  /* ── route / overlay lifecycle ──────────────────────────────────────── */
  function defaultRoute() {
    if (!S.configured) return 'connect';
    if (!SocialAPI.isSignedIn() || !S.user) return 'auth';
    if (needsOnboarding(S.user)) return 'onboarding';
    if (S.pendingShare) return 'share';
    return 'inbox';
  }

  function routeView() {
    for (let i = S.history.length - 1; i >= 0; i--) {
      const r = S.history[i].route;
      if (!ROOTS.includes(r)) continue;
      if (r === 'connect' && S.configured) continue;
      if ((r === 'auth' || r === 'onboarding') && S.configured && SocialAPI.isSignedIn() && S.user && !needsOnboarding(S.user)) continue;
      if (r === 'share' && !S.share.track) continue;
      return r;
    }
    return 'feed';
  }

  function go(route, params, opts) {
    const o = opts || {};
    /* keep roots canonical: reset the stack when jumping to a root */
    if (ROOTS.includes(route) || !o.keep) {
      S.history = [{ route, params: params || {} }];
    } else {
      S.history.push({ route, params: params || {} });
    }
    S.route = route;
    S.params = params || {};
    onRouteEnter();
    changed();
  }

  function push(route, params) {
    S.history.push({ route, params: params || {} });
    S.route = route;
    S.params = params || {};
    onRouteEnter();
    changed();
  }

  /** Move back inside the overlay. Returns false when there is nowhere left to go. */
  function back() {
    /* modal steps inside share flow first */
    if (S.route === 'share' && S.share.step === 'compose') {
      S.share.step = 'pick'; S.share.error = ''; changed(); return true;
    }
    if (S.route === 'onboarding' && S.onboard.mode === 'edit') {
      S.onboard.mode = 'onboard';
      go('profile', { userId: meId() }); return true;
    }
    if (S.history.length > 1) {
      S.history.pop();
      const top = S.history[S.history.length - 1];
      S.route = top.route; S.params = top.params || {};
      onRouteEnter(true);
      changed();
      return true;
    }
    if (S.route === 'connect' && S.configured) { go('feed'); return true; }
    if (S.route !== 'inbox' && S.route !== 'feed' && S.route !== 'discover' && S.route !== 'connect' && S.route !== 'auth' && S.route !== 'onboarding') {
      go('feed'); return true;
    }
    return false;
  }

  function onRouteEnter(backNav) {
    const r = S.route;
    const IG = window.SocialIG;
    if (IG && ['feed', 'post', 'discover', 'connections', 'activity', 'editprofile'].includes(r)) IG.ensureLoaded();
    if (r === 'thread') {
      const cid = S.params.convId;
      if (!cid) { go('inbox'); return; }
      enterThread(cid, backNav);
    } else if (r === 'profile') {
      const uidp = S.params.userId || meId();
      enterProfile(uidp);
      if (IG) { IG.ensureLoaded(); IG.ensureUsers([uidp]); }
    } else if (r === 'inbox') {
      leaveThread();
      if (S.inboxTab === 'chats') loadConversations(true);
      refreshUnread();
    } else if (r === 'share') {
      leaveThread();
      enterShare();
    } else if (r === 'onboarding') {
      leaveThread();
      if (S.onboard.mode !== 'edit') prefillOnboarding();
    } else if (r === 'auth' || r === 'connect') {
      leaveThread();
    } else if (r === 'feed') {
      leaveThread();
      if (IG) IG.ensureUsers(IG.missingUsers());
    } else if (r === 'discover') {
      leaveThread();
      if (IG && !IG.IG.discover.searched) IG.searchPeople(IG.IG.discover.q || '');
    } else if (r === 'post') {
      leaveThread();
      if (IG) {
        const p = IG.postById(S.params.postId);
        IG.ensureUsers((p ? [p.userId] : []).concat(IG.commentsOf(S.params.postId).map((c) => c.userId)));
      }
    } else if (r === 'connections') {
      leaveThread();
      if (IG) {
        const uidp = S.params.userId || meId();
        IG.ensureUsers(S.params.kind === 'following' ? IG.followingIds(uidp) : IG.followerIds(uidp));
      }
    } else if (r === 'editprofile') {
      leaveThread();
      if (IG && !IG.IG.edit) IG.prepareEdit();
    } else if (r === 'activity') {
      leaveThread();
    }
    ensurePolling();
  }

  function open(opts) {
    const o = opts || {};
    if (S.open) {
      /* already open: an explicit tab still steers to Chat */
      if (o.tab && S.configured && S.user && !needsOnboarding(S.user) && S.route !== 'inbox' && !S.history.some((h) => h.route === 'thread' || h.route === 'share')) {
        go('inbox');
      } else changed();
      return;
    }
    S.open = true;
    bootState();
    if (o.track) {
      S.pendingShare = o.track;
      S.share.track = o.track;
      S.share.step = 'pick'; S.share.target = null; S.share.targetUser = null;
      S.share.desc = ''; S.share.file = null; S.share.fileError = ''; S.share.error = ''; S.share.people = null; S.share.query = '';
    }
    if (!S.history.length) {
      if (o.tab) S.inboxTab = o.tab;
      const r = (o.tab && S.configured && S.user && !needsOnboarding(S.user)) ? 'inbox' : defaultRoute();
      S.history = [{ route: r, params: {} }];
      S.route = r; S.params = {};
    }
    onRouteEnter();
    const layer = { close(fromPop) { hardClose(); } };
    S.layer = layer;
    try { UI.pushLayer(layer); } catch (e) { console.error('[social] layer', e); }
    changed();
  }

  function hardClose() {
    if (!S.open) return;
    S.open = false;
    S.layer = null;
    leaveThread();
    stopPolling();
    if (S.route === 'share' || S.history.some((h) => h.route === 'share')) resetShare();
    changed();
  }

  /** Called by the Android/browser Back button. */
  function handleBack() {
    if (!S.open) return false;
    if (back()) return true;
    close();
    return true;
  }

  function close() {
    if (!S.open) return;
    const layer = S.layer;
    if (layer) {
      try {
        if (window.UI && UI.closeLayer) UI.closeLayer(layer);
        else hardClose();
        return;
      } catch (e) {}
    }
    hardClose();
  }

  /* ── boot state ─────────────────────────────────────────────────────── */
  function bootState() {
    S.config = SocialConfig.get();
    S.configured = SocialConfig.isConfigured();
    const sessUser = SocialAPI.getUser();
    if (SocialAPI.isSignedIn() && sessUser) S.user = sessUser;
    if (!SocialAPI.isSignedIn()) { S.user = null; S.bootedFor = null; }
  }

  function applySessionUser(user) {
    S.user = user || null;
    if (!user) {
      S.bootedFor = null;
      if (window.SocialIG) SocialIG.reset();
      S.conversations = []; S.convsLoaded = false; S.threads = {}; S.activeId = null; S.peer = null; S.peerStatus = undefined;
      S.unread = { total: 0, provisioned: false };
      S.profile = { userId: null, user: null, loading: false, error: '', status: undefined, polledAt: 0 };
      S.draft = ''; S.find = { query: '', results: [], loading: false, error: '', searched: false };
      return;
    }
    if (S.bootedFor !== user.id) {
      S.bootedFor = user.id;
      S.conversations = []; S.convsLoaded = false; S.threads = {}; S.unread = { total: 0, provisioned: false };
      refreshUnread();
    }
  }

  /* ── config screen ──────────────────────────────────────────────────── */
  async function saveConfig(input) {
    const v = input || {};
    const apiBase = trim(v.apiBase).replace(/\/+$/, '');
    const projectId = trim(v.projectId);
    const googleClientId = trim(v.googleClientId);
    if (!/^https?:\/\/[^\s]+$/i.test(apiBase)) throw new Error('Server URL must start with http:// or https://');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) throw new Error('Project ID must look like 11111111-1111-4111-8111-111111111111');
    SocialConfig.set({ apiBase, projectId, googleClientId });
    S.config = SocialConfig.get();
    S.configured = SocialConfig.isConfigured();
    S.dev.accounts = null; S.dev.error = '';
    await loadDevAccounts();
    go(defaultRoute());
    return true;
  }

  async function loadDevAccounts() {
    if (!S.configured) return;
    S.dev.loading = true; changed();
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 4000);
      const res = await fetch(S.config.apiBase + '/dev/accounts', { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(timer);
      if (!res.ok) { S.dev.accounts = null; return; }
      const data = await res.json();
      if (data && data.projectId && String(data.projectId).toLowerCase() !== S.config.projectId.toLowerCase()) {
        S.dev.accounts = null; return;
      }
      S.dev.accounts = Array.isArray(data && data.accounts) ? data.accounts : null;
      S.dev.projectId = (data && data.projectId) || '';
    } catch (e) {
      S.dev.accounts = null;
    } finally {
      S.dev.loading = false; changed();
    }
  }

  /* ── auth ───────────────────────────────────────────────────────────── */
  function setAuthMode(mode) {
    S.auth.mode = mode === 'signup' ? 'signup' : 'signin';
    S.auth.error = ''; S.auth.notice = ''; S.oauth.error = '';
    changed();
  }

  async function submitAuth(form) {
    if (S.auth.busy) return;
    const f = form || {};
    S.auth.error = ''; S.auth.notice = '';
    if (S.auth.mode === 'signup') {
      if (!f.email || !f.password) { S.auth.error = 'Enter an email and a password.'; changed(); return; }
      if (String(f.password).length < 8) { S.auth.error = 'Password must be at least 8 characters.'; changed(); return; }
    } else if (!f.email || !f.password) {
      S.auth.error = 'Enter your email and password.'; changed(); return;
    }
    S.auth.busy = true; changed();
    try {
      let user;
      if (S.auth.mode === 'signup') {
        const r = await SocialAPI.signUp({ email: f.email, password: f.password, name: f.name || '' });
        if (r.confirmationRequired) {
          S.auth.busy = false;
          S.auth.notice = 'Check ' + r.email + ' for a confirmation link, then sign in.';
          S.auth.mode = 'signin';
          changed(); return;
        }
        user = r.user;
      } else {
        user = await SocialAPI.signIn(f.email, f.password);
      }
      S.auth.busy = false;
      afterSignedIn(user);
    } catch (e) {
      S.auth.busy = false;
      S.auth.error = errText(e);
      changed();
    }
  }

  function afterSignedIn(user) {
    applySessionUser(user);
    S.auth.busy = false; S.oauth.busy = false; S.oauth.error = '';
    if (S.dev.accounts) { /* keep the account list for switching in dev */ }
    if (needsOnboarding(S.user)) {
      prefillOnboarding();
      go('onboarding');
    } else if (S.pendingShare) {
      go('share');
    } else {
      if (window.SocialIG) { SocialIG.reset(); }
      S.inboxTab = 'chats';
      go('feed');
      if (window.SocialIG) SocialIG.ensureLoaded();
    }
  }

  async function oauthGoogle() {
    if (S.oauth.busy) return;
    S.oauth.error = ''; S.oauth.busy = true; changed();
    try {
      const url = await SocialAPI.requestOAuth('google', SocialConfig.redirectUri());
      S.oauth.busy = false; changed();
      const N = window.MoetifyNative;
      if (N && typeof N.openExternal === 'function' && SocialConfig.isNative()) {
        N.openExternal(url);
      } else {
        /* browser preview: leave the page for the provider */
        location.href = url;
      }
    } catch (e) {
      S.oauth.busy = false;
      S.oauth.error = errText(e);
      changed();
    }
  }

  async function devSignIn(account) {
    if (S.auth.busy) return;
    S.auth.error = ''; S.auth.busy = true; changed();
    try {
      const res = await fetch(S.config.apiBase + '/dev/sign-in', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.accessToken) throw new Error((data && data.error) || 'Dev sign-in failed');
      SocialAPI.adoptSession(data, 'sign-in');
      S.auth.busy = false;
      afterSignedIn(data.user);
    } catch (e) {
      S.auth.busy = false;
      S.auth.error = errText(e);
      changed();
    }
  }

  async function logout() {
    try { await SocialAPI.signOut(); } catch (e) {}
    applySessionUser(null);
    S.share.track = null; S.pendingShare = null; S.history = [];
    try { SocialPresence.invalidate(); } catch (e) {}
    go('auth');
  }

  /** OAuth return URL (browser hash or Android deep link handed over by MainActivity). */
  async function handleAuthCallback(rawUrl) {
    if (!rawUrl) return false;
    const p = SocialAPI.parseAuthCallback(rawUrl);
    if (!p.accessToken && !p.error) return false;
    bootState();
    S.oauth.busy = true; changed();
    const res = await SocialAPI.completeOAuth(rawUrl);
    S.oauth.busy = false;
    if (res && res.ok) {
      S.auth.error = '';
      afterSignedIn(res.user);
      return true;
    }
    applySessionUser(null);
    S.auth.error = (res && res.error && res.error.message) || 'Sign-in failed';
    /* make sure the overlay is open on the auth screen so the error is visible */
    S.history = [{ route: 'auth', params: {} }]; S.route = 'auth'; S.params = {};
    if (!S.open) open(); else changed();
    return false;
  }

  /* ── onboarding + edit profile ──────────────────────────────────────── */
  function prefillOnboarding() {
    const u = S.user || {};
    S.onboard.mode = 'onboard';
    S.onboard.name = u.name || '';
    S.onboard.username = u.username || '';
    S.onboard.bio = u.bio || '';
    S.onboard.checking = false; S.onboard.available = null;
    S.onboard.busy = false; S.onboard.error = ''; S.onboard.field = ''; S.onboard.notice = '';
  }

  function startEditProfile() {
    const u = S.user || {};
    S.onboard.mode = 'edit';
    S.onboard.name = u.name || '';
    S.onboard.username = u.username || '';
    S.onboard.bio = u.bio || '';
    S.onboard.checking = false; S.onboard.available = null;
    S.onboard.busy = false; S.onboard.error = ''; S.onboard.field = ''; S.onboard.notice = '';
    go('onboarding');
  }

  function onboardField(key, value) {
    if (!(key in S.onboard)) return;
    S.onboard[key] = value;
    if (key === 'username') {
      const v = lower(value).replace(/^@+/, '').replace(/[^a-z0-9_]/g, '').slice(0, 24);
      S.onboard.username = v;
      S.onboard.available = null;
      S.onboard.field = ''; S.onboard.error = '';
      if (S.onboard._checkTimer) clearTimeout(S.onboard._checkTimer);
      if (USERNAME_RX.test(v)) {
        S.onboard.checking = true;
        S.onboard._checkTimer = setTimeout(() => { checkUsername(); }, 350);
        changed();
      } else {
        S.onboard.checking = false;
        changed();                                   // shows the format hint
      }
      return;
    }
    if (key === 'name' || key === 'bio') { S.onboard.field = ''; S.onboard.error = ''; }
  }

  async function checkUsername() {
    const v = lower(S.onboard.username);
    if (!USERNAME_RX.test(v)) { S.onboard.checking = false; S.onboard.available = null; changed(); return; }
    S.onboard.checking = true; changed();
    try {
      const r = await SocialAPI.get('/users/check-username', { username: v });
      if (lower(S.onboard.username) !== v) return;         // stale answer
      S.onboard.available = !!(r && r.available);
      const me = S.user && trim(S.user.username).toLowerCase();
      if (!S.onboard.available) {
        S.onboard.error = me === v ? 'That is already your username.' : 'That username is taken. Try another.';
        S.onboard.field = 'username';
      } else if (S.onboard.field === 'username') {
        S.onboard.error = ''; S.onboard.field = '';
      }
    } catch (e) {
      if (lower(S.onboard.username) === v) S.onboard.available = null;
    } finally {
      if (lower(S.onboard.username) === v) S.onboard.checking = false;
      changed();
    }
  }

  async function submitOnboarding() {
    if (S.onboard.busy || !S.user) return;
    const o = S.onboard;
    const name = trim(o.name);
    const username = lower(o.username);
    const bio = trim(o.bio);
    o.error = ''; o.field = '';
    if (!name) { o.error = 'Please add a display name.'; o.field = 'name'; changed(); return; }
    if (name.length > 120) { o.error = 'Display name must be 120 characters or fewer.'; o.field = 'name'; changed(); return; }
    if (!USERNAME_RX.test(username)) { o.error = 'Username must be 3–24 characters: a–z, 0–9 or _.'; o.field = 'username'; changed(); return; }
    if (bio.length > 300) { o.error = 'Bio must be 300 characters or fewer.'; o.field = 'bio'; changed(); return; }
    o.busy = true; changed();
    try {
      const check = await SocialAPI.get('/users/check-username', { username });
      if (!(check && check.available)) {
        o.busy = false; o.available = false;
        o.error = 'That username is taken. Try another.'; o.field = 'username';
        changed(); return;
      }
      const currentMeta = (S.user.metadata && typeof S.user.metadata === 'object') ? S.user.metadata : {};
      const meta = Object.assign({}, currentMeta, { mootifyOnboarded: true });
      const body = { name, username, metadata: meta };
      if (bio) body.bio = bio;
      const updated = await SocialAPI.patch('/users/' + encodeURIComponent(S.user.id), body);
      const merged = Object.assign({}, S.user, updated || {}, { email: S.user.email, metadata: Object.assign({}, meta, (updated && updated.metadata) || {}) });
      SocialAPI.setUser(merged);
      S.user = merged;
      o.busy = false; o.field = ''; o.error = '';
      if (o.mode === 'edit') {
        o.mode = 'onboard';
        go('profile', { userId: merged.id });
        UI.toast && UI.toast('Profile updated', 'check');
      } else if (S.pendingShare) {
        go('share');
      } else {
        if (window.SocialIG) { SocialIG.reset(); SocialIG.ensureLoaded(); }
        go('feed');
      }
    } catch (e) {
      o.busy = false;
      if (e && (e.code === 'users/username-taken' || e.status === 409)) {
        o.available = false; o.field = 'username';
        o.error = 'That username is taken. Try another.';
      } else if (e && e.field === 'username') {
        o.field = 'username'; o.error = errText(e);
      } else {
        o.error = errText(e);
      }
      changed();
    }
  }

  /* ── players status → privacy toggle ────────────────────────────────── */
  function setStatusOn(onNow) {
    L.pref('socialStatusOn', !!onNow);
    changed();
  }
  function statusOn() { return L.pref('socialStatusOn') !== false; }

  /* ── conversations ──────────────────────────────────────────────────── */
  function peerOf(conv) {
    if (!conv) return null;
    const others = (Array.isArray(conv.otherMembers) ? conv.otherMembers : []).filter((m) => m && m.id && m.id !== meId());
    if (others.length) return others[0];
    if (conv.otherMember && conv.otherMember.id && conv.otherMember.id !== meId()) return conv.otherMember;
    return null;
  }
  function convPeer(conv, cid) {
    const p = peerOf(conv);
    if (p) return p;
    const t = cid ? S.threads[cid] : null;
    if (t && t.peer) return t.peer;
    if (t && t.preview) return peerOf(t.preview);
    return null;
  }
  function convTitle(conv, cid) {
    const p = convPeer(conv, cid);
    if (p) return p.name || (p.username ? '@' + p.username : 'Listener');
    return (conv && conv.name) || 'Chat';
  }
  function previewText(conv) {
    const lm = conv && conv.lastMessage;
    if (!lm) return 'Say hi — no messages yet';
    const mine = lm.userId === meId();
    const prefix = mine ? 'You: ' : '';
    if (isSong(lm)) {
      const s = songOf(lm);
      return prefix + '🎵 ' + s.title + (lm.content ? ' — ' + lm.content : '');
    }
    if (lm.content) return prefix + lm.content;
    if (Array.isArray(lm.files) && lm.files.length) return prefix + 'Attachment';
    return prefix + 'Message';
  }
  function findConversation(cid) {
    for (let i = 0; i < S.conversations.length; i++) if (S.conversations[i].id === cid) return S.conversations[i];
    return null;
  }
  function sortConversations() {
    S.conversations.sort((a, b) => ts(b.lastMessageAt || b.createdAt) - ts(a.lastMessageAt || a.createdAt));
  }
  function upsertConversation(preview) {
    if (!preview || !preview.id) return null;
    const i = S.conversations.findIndex((c) => c.id === preview.id);
    if (i >= 0) {
      const merged = Object.assign({}, S.conversations[i], preview);
      /* zero-state socket previews must not wipe a richer row */
      if (preview.lastMessage === null && S.conversations[i].lastMessage && !preview.lastMessageAt) {
        merged.lastMessage = S.conversations[i].lastMessage;
        merged.lastMessageAt = S.conversations[i].lastMessageAt;
      }
      S.conversations[i] = merged;
    } else {
      S.conversations.push(preview);
    }
    sortConversations();
    return findConversation(preview.id);
  }

  async function loadConversations(silent) {
    if (!SocialAPI.isSignedIn()) return;
    if (S.convsLoading) return;
    S.convsLoading = true;
    if (!silent) S.convsError = '';
    changed();
    try {
      const res = await SocialAPI.get('/chat/conversations', { limit: 40, types: 'direct' });
      const rows = (res && Array.isArray(res.conversations)) ? res.conversations : [];
      /* keep locally-known extra pages? MVP: first page is the truth, append cached older ones */
      S.conversations = rows.slice();
      S.convsHasMore = !!(res && res.hasMore);
      sortConversations();
      S.convsLoaded = true; S.convsError = '';
      /* keep thread previews in sync */
      rows.forEach((c) => { const t = S.threads[c.id]; if (t) t.preview = c; });
    } catch (e) {
      if (!silent || !S.convsLoaded) S.convsError = errText(e);
    } finally {
      S.convsLoading = false;
      changed();
    }
  }

  async function loadMoreConversations() {
    if (S.convsLoading || !S.convsHasMore || !S.conversations.length) return;
    const last = S.conversations[S.conversations.length - 1];
    const boundary = last.lastMessageAt || last.createdAt;
    S.convsLoading = true; changed();
    try {
      const q = { limit: 40, types: 'direct' };
      if (boundary) q.cursor = boundary;
      if (last.createdAt) q.cursorCreatedAt = last.createdAt;
      const res = await SocialAPI.get('/chat/conversations', q);
      const rows = (res && Array.isArray(res.conversations)) ? res.conversations : [];
      rows.forEach((c) => { if (!findConversation(c.id)) S.conversations.push(c); });
      S.convsHasMore = !!(res && res.hasMore) && rows.length > 0;
      sortConversations();
    } catch (e) {
      S.convsError = errText(e);
    } finally {
      S.convsLoading = false; changed();
    }
  }

  /** Ask for (or create) the 1:1 conversation with another user; returns base Conversation. */
  async function startDirectConversation(user) {
    const uidp = typeof user === 'string' ? user : (user && user.id);
    if (!uidp) throw new Error('Missing user');
    const base = await SocialAPI.post('/chat/conversations/direct', { userId: uidp });
    if (!base || !base.id) throw new Error('Could not open that chat');
    if (!findConversation(base.id)) {
      const nowPreview = Object.assign({}, base, {
        otherMembers: (typeof user === 'object' && user && user.id) ? [{ id: user.id, name: user.name || null, username: user.username || null, avatar: user.avatar || null }] : [],
        unreadCount: 0, lastMessage: null,
      });
      upsertConversation(nowPreview);
    }
    return base;
  }

  async function refreshUnread() {
    if (!SocialAPI.isSignedIn()) return;
    try {
      const r = await SocialAPI.get('/chat/conversations/unread-count');
      S.unread = { total: Number(r && r.totalUnread) || 0, provisioned: true };
      updateBadgeDom();
      changed();
    } catch (e) {}
  }

  function updateBadgeDom() {
    try {
      const total = S.unread.total || 0;
      document.querySelectorAll('[data-social-badge]').forEach((el) => {
        el.textContent = total > 99 ? '99+' : String(total);
        el.classList.toggle('on', total > 0);
        el.hidden = total <= 0;
      });
      document.querySelectorAll('[data-act="open-social"]').forEach((el) => {
        el.classList.toggle('has-unread', total > 0);
        el.setAttribute('aria-label', total > 0 ? 'Chat — ' + total + ' unread' : 'Chat');
      });
    } catch (e) {}
  }

  /* ── threads / messages ─────────────────────────────────────────────── */
  function getThread(cid) {
    if (!cid) return null;
    let t = S.threads[cid];
    if (!t) {
      t = {
        id: cid, messages: [], hasMore: false, loading: false, loaded: false, loadingOlder: false, error: '',
        peer: null, peerStatus: undefined, peerStatusAt: 0, peerTypingAt: 0, preview: null, catchUpBusy: false,
      };
      S.threads[cid] = t;
    }
    return t;
  }
  function activeThread() { return S.activeId ? getThread(S.activeId) : null; }
  function activePeer() {
    const t = activeThread();
    if (!t) return null;
    return t.peer || convPeer(findConversation(S.activeId), S.activeId);
  }

  function mergeIncoming(cid, raw) {
    const msg = normalizeMsg(raw);
    if (!msg || !msg.id) return;
    const t = getThread(cid);
    const list = t.messages;
    const localId = msg.localId || '';
    let byId = -1, byLocal = -1, byClient = -1;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (m.id === msg.id) byId = i;
      if (localId && m._localId === localId) byLocal = i;
      if (localId && m._clientId === localId) byClient = i;
    }
    if (byId >= 0) {
      const existing = list[byId];
      const merged = Object.assign({}, existing, msg, { _local: false, _localId: existing._localId || localId || existing._localId || '', _status: 'sent', _error: '' });
      list[byId] = merged;
      /* an optimistic twin may still be sitting elsewhere in the list */
      for (let i = list.length - 1; i >= 0; i--) {
        if (i !== byId && list[i]._local && ((localId && list[i]._localId === localId) || (localId && list[i]._clientId === localId))) list.splice(i, 1);
      }
    } else if (byLocal >= 0 || byClient >= 0) {
      const idx = byLocal >= 0 ? byLocal : byClient;
      const existing = list[idx];
      list[idx] = Object.assign({}, existing, msg, { _local: false, _localId: existing._localId || localId, _status: 'sent', _error: '' });
    } else {
      list.push(msg);
    }
    sortMsgs(t.messages);
  }
  function hasServerId(cid, id) {
    const t = getThread(cid);
    return t.messages.some((m) => m.id === id);
  }

  async function fetchMessagesAsc(cid, opts) {
    const o = opts || {};
    const out = [];
    let guard = 0;
    let cursor = o.after || '';
    while (guard < 5) {
      guard += 1;
      const q = { limit: 100, sort: 'asc' };
      if (cursor) q.after = cursor; else if (o.since) q.after = o.since;
      const res = await SocialAPI.get('/chat/conversations/' + encodeURIComponent(cid) + '/messages', q);
      const rows = (res && Array.isArray(res.messages)) ? res.messages : [];
      for (let i = 0; i < rows.length; i++) out.push(rows[i]);
      if (!(res && res.hasMore) || !rows.length) break;
      cursor = rows[rows.length - 1].createdAt;
    }
    return out;
  }

  async function loadThread(cid) {
    const t = getThread(cid);
    if (t.loading) return;
    t.loading = true; t.error = '';
    changed();
    try {
      const res = await SocialAPI.get('/chat/conversations/' + encodeURIComponent(cid) + '/messages', { limit: 50, sort: 'desc' });
      const rows = (res && Array.isArray(res.messages)) ? res.messages.slice() : [];
      rows.reverse();
      /* keep any pending/failed optimistic rows from this session */
      const keepLocal = t.messages.filter((m) => m._local && !m.id);
      t.messages = [];
      rows.forEach((m) => mergeIncoming(cid, m));
      keepLocal.forEach((m) => { if (!t.messages.some((x) => x._localId === m._localId)) t.messages.push(m); });
      sortMsgs(t.messages);
      t.hasMore = !!(res && res.hasMore);
      t.loaded = true; t.error = '';
    } catch (e) {
      t.error = errText(e);
    } finally {
      t.loading = false;
      changed();
    }
  }

  async function loadOlder(cid) {
    const t = getThread(cid);
    if (!t || t.loadingOlder || !t.hasMore) return;
    const first = t.messages.find((m) => !m._local && m.createdAt);
    if (!first) return;
    t.loadingOlder = true; changed();
    try {
      const res = await SocialAPI.get('/chat/conversations/' + encodeURIComponent(cid) + '/messages', { limit: 50, sort: 'desc', before: first.createdAt });
      const rows = (res && Array.isArray(res.messages)) ? res.messages : [];
      rows.slice().reverse().forEach((m) => mergeIncoming(cid, m));
      t.hasMore = !!(res && res.hasMore);
    } catch (e) {
      t.error = errText(e);
    } finally {
      t.loadingOlder = false; changed();
    }
  }

  async function catchUpThread(cid) {
    const t = getThread(cid);
    if (!t || t.catchUpBusy) return;
    let last = '';
    for (let i = t.messages.length - 1; i >= 0; i--) {
      const m = t.messages[i];
      if (m.id && m.createdAt && !String(m.id).startsWith('pending')) { last = m.createdAt; break; }
    }
    if (!last) return;
    t.catchUpBusy = true;
    try {
      const rows = await fetchMessagesAsc(cid, { after: last });
      let added = 0;
      rows.forEach((m) => { if (!hasServerId(cid, m.id)) added += 1; mergeIncoming(cid, m); });
      if (added) {
        changed();
        if (S.activeId === cid && S.open) markRead(cid);
      }
    } catch (e) {
      /* 400 chat/invalid-after or offline: next reconnect retries */
    } finally {
      t.catchUpBusy = false;
    }
  }

  async function refreshPeerStatus(cid, force) {
    const t = getThread(cid);
    if (!t) return;
    const p = t.peer || convPeer(findConversation(cid), cid);
    if (!p) return;
    if (p.id === meId()) { t.peerStatus = null; changed(); return; }
    const st = await SocialPresence.getStatus(p.id, !!force);
    if (S.threads[cid] === t) {
      t.peerStatus = st || null;
      t.peerStatusAt = Date.now();
      changed();
    }
  }

  async function resolvePeer(cid) {
    const t = getThread(cid);
    if (!t) return;
    let p = t.peer || convPeer(findConversation(cid), cid);
    if (p) { t.peer = p; return p; }
    try {
      const res = await SocialAPI.get('/chat/conversations/' + encodeURIComponent(cid) + '/members');
      const rows = (res && Array.isArray(res.data)) ? res.data : [];
      const other = rows.find((m) => m && m.user && m.user.id !== meId());
      if (other && other.user) {
        t.peer = { id: other.user.id, name: other.user.name || null, username: other.user.username || null, avatar: other.user.avatar || null, bio: other.user.bio || '' };
        changed();
        return t.peer;
      }
    } catch (e) {}
    return null;
  }

  async function enterThread(cid, backNav) {
    const t = getThread(cid);
    if (S.activeId && S.activeId !== cid) {
      try { SocialRT.leaveConversation(S.activeId); } catch (e) {}
    }
    S.activeId = cid;
    S.draft = '';
    S.params = Object.assign({}, S.params, { convId: cid });
    t.peerTypingAt = 0;
    try { SocialRT.joinConversation(cid); } catch (e) {}
    if (!t.loaded && !t.loading) loadThread(cid);
    resolvePeer(cid).then((p) => {
      if (p) {
        if (!findConversation(cid)) refreshPreviewIntoThread(cid);
        refreshPeerStatus(cid, true);
      }
    });
    /* a conversation opened from a share notification may not be in the inbox yet */
    if (!findConversation(cid)) refreshPreviewIntoThread(cid);
    markRead(cid);
    if (!backNav) { /* scroll handled by UI on route change */ }
  }

  async function refreshPreviewIntoThread(cid) {
    try {
      const prev = await SocialAPI.get('/chat/conversations/' + encodeURIComponent(cid) + '/preview');
      if (prev && prev.id) {
        const row = upsertConversation(prev);
        const t = getThread(cid);
        t.preview = row || prev;
        const p = peerOf(row || prev);
        if (p && !t.peer) t.peer = p;
        changed();
        if (p) refreshPeerStatus(cid, true);
      }
    } catch (e) {}
  }

  function leaveThread() {
    if (!S.activeId) return;
    const cid = S.activeId;
    try { SocialRT.typing(cid, false); } catch (e) {}
    try { SocialRT.leaveConversation(cid); } catch (e) {}
    S.activeId = null;
  }

  async function markRead(cid) {
    if (!cid || !SocialAPI.isSignedIn()) return;
    const conv = findConversation(cid);
    if (conv && conv.unreadCount) conv.unreadCount = 0;
    const t = S.threads[cid];
    if (t && t.preview) t.preview.unreadCount = 0;
    try { await SocialAPI.post('/chat/conversations/' + encodeURIComponent(cid) + '/read', {}); } catch (e) {}
    refreshUnread();
  }

  let typingOn = false;
  function processDraftTyping() {
    let stopTimer = 0;
    return function pingTyping(active) {
      const cid = S.activeId;
      if (!cid) return;
      if (active && S.draft.trim()) {
        if (!typingOn) { typingOn = true; try { SocialRT.typing(cid, true); } catch (e) {} }
        clearTimeout(stopTimer);
        stopTimer = setTimeout(() => { typingOn = false; try { SocialRT.typing(cid, false); } catch (e) {} }, 2200);
      } else if (typingOn) {
        typingOn = false; clearTimeout(stopTimer);
        try { SocialRT.typing(cid, false); } catch (e) {}
      }
    };
  }
  const pingTyping = processDraftTyping();

  function setDraft(v) {
    S.draft = String(v == null ? '' : v);
    pingTyping(!!S.draft.trim());
    /* no repaint while typing: ui.js updates the send button directly */
  }

  async function postMessage(convId, input) {
    const content = String(input.content == null ? '' : input.content);
    const localId = input.localId || uid('m');
    const meta = input.metadata || null;
    if (input.file) {
      const form = new FormData();
      form.append('content', content.trim() ? content : ' ');
      if (meta) form.append('metadata', JSON.stringify(meta));
      form.append('localId', localId);
      form.append('files', input.file, input.file.name || 'audio-file');
      const row = await SocialAPI.postForm('/chat/conversations/' + encodeURIComponent(convId) + '/messages', form);
      return normalizeMsg(row);
    }
    const body = { content: content, localId };
    if (meta) body.metadata = meta;
    const row = await SocialAPI.post('/chat/conversations/' + encodeURIComponent(convId) + '/messages', body);
    return normalizeMsg(row);
  }

  function optimisticRow(convId, input, localId) {
    return {
      id: '', _local: true, _localId: localId, _clientId: localId, _localAt: Date.now(), _status: 'sending', _error: '',
      projectId: S.config.projectId, conversationId: convId, userId: meId(),
      content: String(input.content || ''), gif: null, mentions: [],
      metadata: input.metadata || {}, parentMessageId: null, quotedMessageId: null,
      reactionCounts: {}, userReactions: [], files: input.localFile ? [{
        id: 'local-file', originalPath: input.localFile.url || '', originalSize: input.localFile.size || 0,
        originalMimeType: input.localFile.type || '', type: 'other', metadata: { name: input.localFile.name || 'audio' },
      }] : [],
      createdAt: nowIso(), updatedAt: nowIso(),
    };
  }

  function touchPreview(convId, msg) {
    const conv = findConversation(convId);
    const t = S.threads[convId];
    const previewMsg = Object.assign({}, msg, { files: undefined, content: String(msg.content || '').slice(0, 100) });
    const when = msg.createdAt || nowIso();
    if (conv && ts(when) >= ts(conv.lastMessageAt || 0)) {
      conv.lastMessage = previewMsg; conv.lastMessageAt = when;
      if (S.activeId !== convId && !isMine(msg)) conv.unreadCount = (conv.unreadCount || 0) + 1;
    }
    if (t) { t.preview = conv || t.preview; }
    sortConversations();
  }

  async function sendDraft() {
    const cid = S.activeId;
    if (!cid) return;
    const text = S.draft;
    if (!text.trim() || text.length > MAX_MESSAGE_CHARS) return;
    S.draft = '';
    pingTyping(false);
    const localId = uid('m');
    const input = { content: text, localId };
    const t = getThread(cid);
    const row = optimisticRow(cid, input, localId);
    t.messages.push(row);
    sortMsgs(t.messages);
    changed();
    try {
      const saved = await postMessage(cid, input);
      if (saved) {
        mergeIncoming(cid, Object.assign({}, saved));
        touchPreview(cid, saved);
      }
      refreshUnread();
    } catch (e) {
      const cur = t.messages.find((m) => m._localId === localId);
      if (cur) { cur._status = 'failed'; cur._error = errText(e); }
    }
    changed();
  }

  async function retryMessage(localId) {
    const cid = S.activeId;
    if (!cid || !localId) return;
    const t = getThread(cid);
    const cur = t.messages.find((m) => m._localId === localId && m._status === 'failed');
    if (!cur) return;
    cur._status = 'sending'; cur._error = '';
    changed();
    const input = { content: cur.content, metadata: clone(cur.metadata || null), localId };
    try {
      const saved = await postMessage(cid, input);
      if (saved) { mergeIncoming(cid, saved); touchPreview(cid, saved); }
      refreshUnread();
    } catch (e) {
      cur._status = 'failed'; cur._error = errText(e);
    }
    changed();
  }

  /** Called by the Share flow: sends a song card to a conversation and returns the saved message. */
  async function sendSongCard(convId, input) {
    const localId = uid('s');
    const saved = await postMessage(convId, {
      content: input.content, metadata: Object.assign({ type: 'song' }, input.song), localId, file: input.file || null,
    });
    if (saved) {
      const t = getThread(convId);
      mergeIncoming(convId, saved);
      if (!findConversation(convId)) { refreshPreviewIntoThread(convId); }
      touchPreview(convId, saved);
    }
    return saved;
  }

  /* ── inbox people search ────────────────────────────────────────────── */
  function setInboxTab(tab) {
    S.inboxTab = (tab === 'find' || tab === 'you') ? tab : 'chats';
    if (S.inboxTab === 'chats') { loadConversations(!!S.convsLoaded); refreshUnread(); }
    if (S.inboxTab === 'find' && !S.find.searched && !S.find.loading) runSearch();
    changed();
  }
  function setFindQuery(q) {
    S.find.query = String(q == null ? '' : q);
    if (S.find._t) clearTimeout(S.find._t);
    S.find._t = setTimeout(() => { runSearch(); }, 320);
    changed();
  }
  async function runSearch() {
    const raw = trim(S.find.query).replace(/^@+/, '');
    const seq = (S.find._seq = (S.find._seq || 0) + 1);
    S.find.loading = true; S.find.error = ''; S.find.searched = true;
    changed();
    try {
      let rows = [];
      if (raw) {
        const r = await SocialAPI.get('/users/suggestions', { query: raw, limit: 20 });
        rows = Array.isArray(r) ? r : [];
        if (!rows.length && USERNAME_RX.test(lower(raw))) {
          try {
            const u = await SocialAPI.get('/users/by-username', { username: lower(raw) });
            if (u && u.id) rows = [u];
          } catch (e) { /* 404 = no exact match */ }
        }
      } else {
        const r = await SocialAPI.get('/users/suggestions', { limit: 20 });
        rows = Array.isArray(r) ? r : [];
      }
      if (seq !== S.find._seq) return;
      S.find.results = rows.filter((u) => u && u.id && u.id !== meId());
      S.find.error = '';
    } catch (e) {
      if (seq !== S.find._seq) return;
      S.find.error = errText(e);
      S.find.results = [];
    } finally {
      if (seq === S.find._seq) { S.find.loading = false; changed(); }
    }
  }

  /* ── profile ────────────────────────────────────────────────────────── */
  function ownLiveStatus() {
    if (!statusOn()) return null;
    let cur = (typeof Player !== 'undefined' && Player.current) || null;
    if (cur && cur.video_id) {
      return { song: SocialPresence.songOf(cur), isPlaying: !!(window.Player && Player.playing), updatedAt: nowIso() };
    }
    const last = SocialPresence.lastTrack;
    if (last) return { song: last, isPlaying: false, updatedAt: nowIso() };
    return null;
  }
  async function enterProfile(userId) {
    const uidp = userId || meId();
    const prev = S.profile;
    S.profile = { userId: uidp, user: uidp === meId() ? S.user : (prev.userId === uidp ? prev.user : null), loading: true, error: '', status: undefined, polledAt: 0 };
    changed();
    try {
      if (uidp === meId()) {
        const fresh = await SocialAPI.get('/users/' + encodeURIComponent(uidp)).catch(() => null);
        if (fresh && fresh.id) { /* public shape; merge into cached auth user? keep local auth user as is */ }
        if (S.profile.userId === uidp) {
          S.profile.user = S.user;
          S.profile.loading = false;
          S.profile.status = ownLiveStatus();
          S.profile.polledAt = Date.now();
          changed();
        }
        return;
      }
      const u = await SocialAPI.get('/users/' + encodeURIComponent(uidp));
      if (S.profile.userId !== uidp) return;
      S.profile.user = u; S.profile.loading = false; S.profile.error = '';
      changed();
      refreshProfileStatus(true);
    } catch (e) {
      if (S.profile.userId !== uidp) return;
      S.profile.loading = false;
      S.profile.error = (e && e.status === 404) ? 'That listener could not be found.' : errText(e);
      changed();
    }
  }
  async function refreshProfileStatus(force) {
    const p = S.profile;
    if (!p.userId || !S.open) return;
    if (p.userId === meId()) {
      p.status = ownLiveStatus(); p.polledAt = Date.now(); changed(); return;
    }
    const st = await SocialPresence.getStatus(p.userId, !!force);
    if (S.profile.userId !== p.userId) return;
    p.status = st || null; p.polledAt = Date.now(); changed();
  }

  /* ── polling (listening status + unread fallback) ───────────────────── */
  function ensurePolling() {
    if (S.pollTimer) return;
    S.pollTimer = setInterval(pollTick, POLL_MS);
  }
  function stopPolling() {
    if (S.pollTimer) clearInterval(S.pollTimer);
    S.pollTimer = 0;
  }
  async function pollTick() {
    if (!S.open || !SocialAPI.isSignedIn() || S.pollBusy) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    S.pollBusy = true;
    S.tick += 1;
    try {
      if (S.route === 'profile') await refreshProfileStatus(true);
      else if (S.route === 'thread' && S.activeId) await refreshPeerStatus(S.activeId, true);
      else if (S.route === 'inbox') {
        if (S.inboxTab === 'chats' && !S.convsLoading) await loadConversations(true);
        await refreshUnread();
      }
      if (S.route !== 'inbox') {
        if (S.tick % 3 === 0) await refreshUnread();
      }
    } finally {
      S.pollBusy = false;
      changed();
    }
  }

  /* ── realtime wiring ────────────────────────────────────────────────── */
  function wireRealtime() {
    SocialRT.on('status', (p) => {
      const st = (p && p.state) || 'idle';
      const prev = S.rtState;
      S.rtState = st;
      if (st === 'connected' && prev !== 'connected') {
        /* reconnect: catch up every loaded thread with `after` (no duplicates via merge) */
        Object.keys(S.threads).forEach((cid) => { catchUpThread(cid); });
        loadConversations(true);
        refreshUnread();
        if (S.route === 'thread' && S.activeId) markRead(S.activeId);
      }
      changed();
    });

    SocialRT.on('message:created', (msg) => {
      if (!msg || !msg.id || !msg.conversationId) return;
      const cid = msg.conversationId;
      const t = S.threads[cid];
      const added = !hasServerId(cid, msg.id);
      if (t) mergeIncoming(cid, msg);
      const activeHere = S.activeId === cid && S.open && S.route === 'thread';
      const conv = findConversation(cid);
      if (conv) {
        if (ts(msg.createdAt) >= ts(conv.lastMessageAt || 0)) {
          conv.lastMessage = Object.assign({}, msg, { content: String(msg.content || '').slice(0, 100), files: undefined });
          conv.lastMessageAt = msg.createdAt || nowIso();
        }
        if (!isMine(msg) && !activeHere) conv.unreadCount = (conv.unreadCount || 0) + 1;
        sortConversations();
      } else if (!isMine(msg)) {
        /* conversation we have never listed: pull a preview row */
        refreshPreviewIntoThread(cid);
      }
      if (activeHere && added) {
        if (!t.peer && !conv) resolvePeer(cid);
        markRead(cid);
        if (msg.userId && msg.userId !== meId()) { const tt = getThread(cid); if (tt) tt.peerTypingAt = 0; }
      }
      if (!isMine(msg) && !activeHere) refreshUnread();
      if (S.route === 'inbox' && S.inboxTab === 'chats' && !conv && S.convsLoaded) loadConversations(true);
      changed();
    });

    SocialRT.on('message:updated', (msg) => {
      if (!msg || !msg.conversationId || !msg.id) return;
      const t = S.threads[msg.conversationId];
      if (t && hasServerId(msg.conversationId, msg.id)) mergeIncoming(msg.conversationId, msg);
      changed();
    });
    SocialRT.on('message:deleted', (payload) => {
      const cid = payload && (payload.conversationId || payload.message && payload.conversationId);
      const id = payload && (payload.messageId || payload.id || (payload.message && payload.message.id));
      if (!id) return;
      Object.keys(S.threads).forEach((c) => {
        if (cid && c !== cid) return;
        const t = S.threads[c];
        const i = t.messages.findIndex((m) => m.id === id);
        if (i >= 0) { t.messages[i] = Object.assign({}, t.messages[i], { content: null, metadata: {}, gif: null, userDeletedAt: nowIso(), _deleted: true }); }
      });
      changed();
    });
    SocialRT.on('message:reaction', (payload) => {
      const cid = payload && payload.conversationId;
      const id = payload && payload.messageId;
      if (!cid || !id) return;
      const t = S.threads[cid];
      if (!t) return;
      const m = t.messages.find((x) => x.id === id);
      if (m && payload.reactionCounts) m.reactionCounts = payload.reactionCounts;
      changed();
    });

    SocialRT.on('typing:start', (p) => {
      if (!p || !p.conversationId || p.userId === meId()) return;
      const t = S.threads[p.conversationId];
      if (!t) return;
      t.peerTypingAt = Date.now();
      changed();
      if (t._typingTimer) clearTimeout(t._typingTimer);
      t._typingTimer = setTimeout(() => { t.peerTypingAt = 0; changed(); }, TYPING_TTL_MS);
    });
    SocialRT.on('typing:stop', (p) => {
      if (!p || p.userId === meId()) return;
      const t = S.threads[p.conversationId];
      if (!t) return;
      t.peerTypingAt = 0; changed();
    });

    SocialRT.on('conversation:created', (prev) => {
      if (!prev || !prev.id) return;
      upsertConversation(prev);
      if (S.route === 'inbox') loadConversations(true);
      changed();
    });
    SocialRT.on('conversation:updated', (prev) => {
      if (prev && prev.id) { upsertConversation(prev); changed(); }
    });
    SocialRT.on('conversation:deleted', (p) => {
      const cid = p && (p.conversationId || p.id);
      if (!cid) return;
      S.conversations = S.conversations.filter((c) => c.id !== cid);
      delete S.threads[cid];
      if (S.activeId === cid) go('inbox');
      changed();
    });
  }

  /* ── Share to Chat flow ─────────────────────────────────────────────── */
  function shareTrackOf(t) {
    if (!t) return null;
    const id = String(t.video_id || t.videoId || '');
    if (!id) return null;
    const kind = t.kind || '';
    const local = kind === 'local' || id.startsWith('local-');
    return {
      videoId: id,
      title: String(t.title || 'Unknown title'),
      artist: String(t.artist || 'Unknown artist'),
      artworkUrl: String(t.thumbnail || t.artworkUrl || ''),
      duration: Math.round(Number(t.duration_sec || t.duration) || 0) || 0,
      isLocal: local,
      url: String(t.url || ''),
    };
  }

  function resetShare() {
    S.pendingShare = null;
    S.share.track = null; S.share.step = 'pick'; S.share.target = null; S.share.targetUser = null;
    S.share.desc = ''; S.share.file = null; S.share.fileError = ''; S.share.busy = false; S.share.error = '';
    S.share.people = null; S.share.peopleLoading = false; S.share.query = ''; S.share.pickedConvId = ''; S.share.uploaded = false;
    if (S.share._t) clearTimeout(S.share._t);
  }

  /** Entry point from track menu / player overflow. */
  function shareTrack(track) {
    const info = shareTrackOf(track);
    if (!info) { UI.toast && UI.toast('This item cannot be shared', 'alert'); return; }
    resetShare();
    S.pendingShare = info;
    S.share.track = info;
    if (!S.open) {
      open({ track: info });
      return;
    }
    go('share');
  }

  async function enterShare() {
    if (!S.share.track) {
      if (S.pendingShare) S.share.track = S.pendingShare;
      else { go(S.configured && S.user && !needsOnboarding(S.user) ? 'feed' : defaultRoute()); return; }
    }
    if (S.share.step !== 'compose') S.share.step = 'pick';
    await loadSharePeople();
  }

  async function loadSharePeople() {
    S.share.peopleLoading = true; changed();
    try {
      if (!S.convsLoaded) await loadConversations(true);
      const q = lower(S.share.query).replace(/^@+/, '');
      if (q) {
        const r = await SocialAPI.get('/users/suggestions', { query: q, limit: 15 });
        S.share.people = Array.isArray(r) ? r.filter((u) => u && u.id && u.id !== meId()) : [];
      } else {
        S.share.people = null;
      }
    } catch (e) {
      S.share.people = null;
    } finally {
      S.share.peopleLoading = false; changed();
    }
  }
  function shareSetQuery(q) {
    S.share.query = String(q == null ? '' : q);
    if (S.share._t) clearTimeout(S.share._t);
    S.share._t = setTimeout(() => { loadSharePeople(); }, 320);
    changed();
  }
  function shareChooseConv(convId) {
    const conv = findConversation(convId);
    if (!conv) return;
    S.share.target = conv.id;
    S.share.targetUser = convPeer(conv, conv.id);
    S.share.error = '';
    if (!S.share.targetUser) {
      resolvePeer(conv.id).then((p) => { if (S.share.target === conv.id && p) { S.share.targetUser = p; changed(); } });
    }
    S.share.step = 'compose';
    changed();
  }
  async function shareChooseUser(user) {
    if (!user || !user.id || S.share.busy) return;
    if (user.id === meId()) return;
    S.share.error = ''; S.share.busy = true; changed();
    try {
      const base = await startDirectConversation(user);
      S.share.busy = false;
      S.share.target = base.id;
      S.share.targetUser = { id: user.id, name: user.name || null, username: user.username || null, avatar: user.avatar || null };
      const conv = findConversation(base.id);
      if (conv && !peerOf(conv)) conv.otherMembers = [S.share.targetUser];
      S.share.step = 'compose';
    } catch (e) {
      S.share.busy = false; S.share.error = errText(e);
    }
    changed();
  }
  function shareBackToPick() {
    S.share.step = 'pick'; S.share.error = ''; S.share.fileError = '';
    changed();
  }
  function shareSetDesc(v) {
    S.share.desc = String(v == null ? '' : v);
    if (S.share.error) S.share.error = '';
    /* no repaint while typing: ui.js updates the counter/button directly */
  }
  function shareSetFile(file) {
    S.share.fileError = '';
    if (!file) { S.share.file = null; changed(); return; }
    if (file.size > MAX_UPLOAD_BYTES) {
      S.share.file = null;
      S.share.fileError = 'That audio file is ' + (file.size / 1048576).toFixed(1) + ' MB. The upload limit is 25 MB.';
      changed(); return;
    }
    const isAudio = /^audio\//i.test(file.type || '') || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(file.name || '');
    if (!isAudio) {
      S.share.file = null;
      S.share.fileError = 'Pick an audio file (mp3, m4a, wav, ogg, opus…).';
      changed(); return;
    }
    S.share.file = file;
    changed();
  }
  function shareClearFile() { S.share.file = null; S.share.fileError = ''; changed(); }

  async function shareSend() {
    const sh = S.share;
    if (sh.busy) return;
    const info = sh.track;
    if (!info) { sh.error = 'Nothing to share.'; changed(); return; }
    if (!sh.target) { sh.step = 'pick'; sh.error = 'Pick someone to send this to.'; changed(); return; }
    const desc = sh.desc.trim();
    if (!desc) { sh.error = 'Add a short description so they know why you sent it.'; changed(); return; }
    if (desc.length > MAX_MESSAGE_CHARS) { sh.error = 'Description is too long.'; changed(); return; }
    if (info.isLocal && !sh.file) {
      sh.fileError = 'Attach the audio file so they can play this local track.';
      changed(); return;
    }
    sh.busy = true; sh.error = ''; sh.fileError = '';
    changed();
    const song = {
      videoId: info.videoId, title: info.title, artist: info.artist, artworkUrl: info.artworkUrl,
      duration: info.duration, isLocal: !!info.isLocal, attached: !!(sh.file),
    };
    try {
      await sendSongCard(sh.target, { content: desc, song, file: sh.file || null });
      const targetConv = sh.target;
      const who = (sh.targetUser && (sh.targetUser.name || sh.targetUser.username)) || 'chat';
      resetShare();
      UI.toast && UI.toast('Song sent to ' + who, 'check');
      S.history = [{ route: 'inbox', params: {} }, { route: 'thread', params: { convId: targetConv } }];
      S.route = 'thread'; S.params = { convId: targetConv };
      onRouteEnter();
      changed();
    } catch (e) {
      sh.busy = false;
      sh.error = (e && e.status === 413) ? 'That file is larger than the server upload limit (25 MB).' : errText(e);
      changed();
    }
  }

  /* ── song card playback (receiver + sender) ─────────────────────────── */
  let cardErrorTimer = 0;
  function playSongFromCard(msg) {
    const x = metaOf(msg);
    const song = songOf(msg);
    if (!song.videoId) return;
    const attached = Array.isArray(msg.files) && msg.files.length ? msg.files[0] : null;
    let track;
    if (x.isLocal || song.isLocal || attached) {
      if (!attached || !attached.originalPath) {
        UI.toast && UI.toast('Couldn’t play this track', 'alert');
        return;
      }
      track = {
        video_id: 'local-share-' + String(song.videoId).replace(/^local-/, ''),
        title: song.title, artist: song.artist, thumbnail: song.artworkUrl || '',
        duration_sec: song.duration || 0, kind: 'local', source: 'chat', url: attached.originalPath,
      };
    } else {
      track = {
        video_id: song.videoId, title: song.title, artist: song.artist, thumbnail: song.artworkUrl || '',
        duration_sec: song.duration || 0, kind: 'song', source: 'chat',
      };
    }
    let finished = false;
    const off = (window.Player && Player.on) ? Player.on('error', (ev) => {
      if (finished) return;
      if (ev && ev.track && ev.track.video_id !== track.video_id) return;
      finished = true;
      off && off();
      UI.toast && UI.toast('Couldn’t play this track', 'alert');
    }) : null;
    if (cardErrorTimer) clearTimeout(cardErrorTimer);
    cardErrorTimer = setTimeout(() => {
      if (finished) return;
      finished = true; if (off) off();
      const cur = window.Player && Player.current;
      if (!cur || cur.video_id !== track.video_id) UI.toast && UI.toast('Couldn’t play this track', 'alert');
    }, 20000);
    try {
      if (!window.Player || typeof Player.playTrack !== 'function') { UI.toast && UI.toast('Couldn’t play this track', 'alert'); return; }
      Player.playTrack(track);
    } catch (e) {
      UI.toast && UI.toast('Couldn’t play this track', 'alert');
    }
  }

  /* ── init / wiring ──────────────────────────────────────────────────── */
  function ensureBooted() {
    if (S.inited) return;
    S.inited = true;
    bootState();
    wireRealtime();
    SocialAPI.on('session', (ev) => {
      if (!ev) return;
      if (ev.reason === 'refresh') {
        const u = (ev.session && ev.session.user) || null;
        if (u && S.user) S.user = Object.assign({}, S.user, u);
        return;
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && S.open) { pollTick(); }
    });
    window.addEventListener('online', () => {
      if (!SocialAPI.isSignedIn()) return;
      loadConversations(true); refreshUnread();
      if (S.route === 'thread' && S.activeId) catchUpThread(S.activeId);
    });
    window.addEventListener('focus', () => {
      if (!SocialAPI.isSignedIn()) return;
      if (S.open && S.route === 'thread' && S.activeId) catchUpThread(S.activeId);
      refreshUnread();
    });
    if (S.configured) loadDevAccounts();
    if (S.configured && SocialAPI.isSignedIn() && S.user) {
      try { SocialRT.connect(); } catch (e) {}
      if (!needsOnboarding(S.user)) refreshUnread();
    }
    changed();
  }

  function init() {
    ensureBooted();
    /* Bridge for MainActivity: it hands the mootify://auth-callback URL to this function. */
    window.moetifySocialAuth = function (url) { return handleAuthCallback(url); };
    window.__moetifyAuth = window.moetifySocialAuth;
    /* Browser preview: Agora redirects back with tokens in the hash (#accessToken=…). */
    try {
      const h = location.hash || '';
      const s = location.search || '';
      if (/accessToken=|refreshToken=|error=/.test(h) || /[?&](accessToken|refreshToken|code|error)=/.test(s)) {
        const raw = location.href;
        const looksAuth = /accessToken=|refreshToken=/.test(h) || /[?&](code|error|accessToken|refreshToken)=/.test(s) || /[?&]error=/.test(h);
        if (looksAuth) {
          handleAuthCallback(raw).then(() => {
            try { history.replaceState(null, '', location.pathname + (s || '')); } catch (e) {}
          });
        }
      }
    } catch (e) {}
    /* the app boots asynchronously; pick up sessions created later */
    const bootWatch = setInterval(() => {
      const signed = SocialAPI.isSignedIn();
      const u = SocialAPI.getUser();
      if (signed && u && S.bootedFor !== u.id) {
        if (!S.open) {
          S.user = u;
          applySessionUser(u);
          try { SocialRT.connect(); } catch (e) {}
          if (!needsOnboarding(u)) refreshUnread();
        }
        if (!needsOnboarding(u)) clearInterval(bootWatch);
      }
      if (!signed && S.bootedFor) { applySessionUser(null); }
    }, 1500);
  }

  /* @@APPEND@@ */

  window.Social = {
    S, on, changed,
    open, close, go, push, back, handleBack, hardClose,
    saveConfig, loadDevAccounts, setAuthMode, submitAuth, oauthGoogle, devSignIn, logout, handleAuthCallback,
    onboardField, checkUsername, submitOnboarding, startEditProfile, prefillOnboarding,
    setStatusOn, statusOn,
    loadConversations, loadMoreConversations, startDirectConversation, refreshUnread, updateBadgeDom, refreshPreviewIntoThread,
    getThread, activeThread, activePeer, loadThread, loadOlder, catchUpThread, refreshPeerStatus, markRead, setDraft, sendDraft, retryMessage, sendSongCard,
    setInboxTab, setFindQuery, runSearch,
    enterProfile, refreshProfileStatus,
    shareTrack, enterShare, loadSharePeople, shareSetQuery, shareChooseConv, shareChooseUser, shareBackToPick, shareSetDesc, shareSetFile, shareClearFile, shareSend, resetShare, playSongFromCard,
    pollTick, init, ensureBooted,
    helpers: {
      meId, isMine, metaOf, isSong, songOf, statusLine, isFreshStatus, needsOnboarding, errText, ts,
      peerOf, convPeer, convTitle, previewText, findConversation, shareTrackOf, USERNAME_RX, MAX_UPLOAD_BYTES, ROOTS,
    },
  };
  /* auto-init once the DOM exists (other scripts load before app.js boots) */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else setTimeout(init, 0);
})();
