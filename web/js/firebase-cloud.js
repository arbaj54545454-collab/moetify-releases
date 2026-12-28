/* ══════════════════════════════════════════════════════════════════════════
   MOETIFY v2.5 · firebase-cloud.js — real accounts + realtime cloud sync
   ──────────────────────────────────────────────────────────────────────────
   · Auth: Google sign-in + email/password through Firebase Identity Toolkit.
       - Browser preview: Google popup (or redirect fallback) via the bundled
         Firebase JS SDK, project moetify-59913.
       - Android APK: Google via Chrome custom tab against the project's
         hosted auth handler, returned over the local AudioProxy loopback
         (/__auth/return + /__auth/poll). Email/password works directly.
   · Data: Firebase Realtime Database (same project) holds users, posts,
     follows and chat threads. Local storage stays the UI source of truth;
     a three-way merge (base / local / remote) syncs both ways:
       local-only change → pushed, remote-only change → applied to UI,
       both changed → per-entity merge (posts merge likes/comments/saves,
       threads merge messages, follows merge as sets).
   · Delivery/seen receipts are stamped on incoming messages and pushed back.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const CFG = window.MOETIFY_FIREBASE || null;
  const API = 'https://identitytoolkit.googleapis.com/v1';
  const TOKEN_API = 'https://securetoken.googleapis.com/v1/token';
  const K_ACCT = 'moetify.cloud.account.v1';
  const K_TOK = 'moetify.cloud.tokens.v1';
  const K_REDIR = 'moetify.cloud.redirect.v1';
  const DB_NAME = 'moetify-cloud';
  const SDK_VERSION = '11.6.0';

  const low = (s) => String(s == null ? '' : s).trim().toLowerCase();
  const emailOf = (s) => low(s);
  const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || ''));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function num(v, d) { const n = Number(v); return isFinite(n) ? n : d; }
  function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJSON(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* v2.8.6: permanent admin deletes. AdminCloud keeps the tombstone list
     (local + /admin/tombstones); the sync engine drops anything tombstoned
     before merging and never pushes it back, so a deleted user / post /
     comment / chat / playlist can never reappear after a refresh or update. */
  function tombOf(kind, id) {
    try {
      const AC = window.AdminCloud;
      if (AC && typeof AC.isTombed === 'function') return AC.isTombed(kind, id);
    } catch (e) {}
    return false;
  }
  function creatorEmail() { return low(window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com'); }
  /* v2.8.6: ids the cloud has ever shown us (so a remote delete of a
     previously-synced item wins over the local cache). */
  const knownRemote = { users: {}, posts: {}, follows: {}, threads: {} };
  function wasKnown(kind, k) { return !!(knownRemote[kind] && knownRemote[kind][k]); }
  function noteKnown(kind, keys) { for (const k of (keys || [])) knownRemote[kind][k] = 1; }

  /* RTDB keys cannot contain . $ # [ ] / — emails become url-ish keys. */
  function ekey(email) { return encodeURIComponent(low(email)).replace(/\./g, '%2E'); }
  function dkey(k) { try { return low(decodeURIComponent(String(k))); } catch (e) { return low(k); } }

  /* ── environment ────────────────────────────────────────────────────── */
  function previewMode() {
    try {
      if (/[?&]cloud=1/.test(location.search)) return false;
      if (/[?&]preview=1/.test(location.search)) return true;
      return !!navigator.webdriver;
    } catch (e) { return false; }
  }
  function sdkReady() { return !!(window.firebase && CFG && CFG.apiKey && CFG.databaseURL); }
  function available() { return sdkReady(); }
  function nativeBridge() {
    try { return (window.MoetifyNative && CFG && CFG.authDomain) ? window.MoetifyNative : null; } catch (e) { return null; }
  }
  function useCloud() { return available() && !previewMode(); }

  function account() {
    const a = readJSON(K_ACCT, null);
    if (!a || !isEmail(a.email)) return null;
    return a;
  }
  function tokens() {
    const t = readJSON(K_TOK, null);
    return t && t.idToken ? t : null;
  }
  function myEmail() {
    try {
      const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session();
      return s && s.email ? low(s.email) : '';
    } catch (e) { return ''; }
  }

  /* ── auth REST ──────────────────────────────────────────────────────── */
  const errorText = (code) => {
    const c = String(code || '').split(' : ')[0].split('_').length ? String(code || '').split(' : ')[0] : '';
    switch (c) {
      case 'EMAIL_EXISTS': return 'An account with this email already exists. Sign in instead.';
      case 'EMAIL_NOT_FOUND': return 'No account found with that email. Create one first.';
      case 'INVALID_PASSWORD': case 'INVALID_LOGIN_CREDENTIALS': return 'Wrong email or password.';
      case 'USER_DISABLED': return 'This account has been disabled.';
      case 'WEAK_PASSWORD': return 'Password must be at least 6 characters.';
      case 'INVALID_EMAIL': return 'Enter a valid email address.';
      case 'MISSING_PASSWORD': return 'Enter your password.';
      case 'MISSING_EMAIL': return 'Enter your email address.';
      case 'TOO_MANY_ATTEMPTS_TRY_LATER': return 'Too many attempts. Try again in a few minutes.';
      case 'OPERATION_NOT_ALLOWED': case 'PASSWORD_LOGIN_DISABLED':
        return 'Email sign-in is not enabled for this Firebase project yet.';
      case 'popup-blocked': return 'The Google popup was blocked. Allow popups and try again.';
      case 'popup-closed-by-user': case 'cancelled-popup-request': return '';
      case 'auth/popup-closed-by-user': case 'auth/cancelled-popup-request': return '';
      case 'auth/unauthorized-domain': return 'Google sign-in is allowed on localhost and inside the Moetify Windows app. Open the Windows app or http://localhost:8765 for Google, or use email here.';
      case 'auth/operation-not-allowed': return 'Google sign-in is not enabled for this Firebase project yet.';
      case 'auth/network-request-failed': return 'Network error. Check your connection and try again.';
      default: return code ? 'Sign-in failed (' + String(code).replace(/^auth\//, '') + '). Try again.' : 'Sign-in failed. Try again.';
    }
  };

  async function authFetch(path, body) {
    if (!CFG || !CFG.apiKey) { const e = new Error('NO_CONFIG'); e.code = 'NO_CONFIG'; throw e; }
    const r = await fetch(API + path + '?key=' + encodeURIComponent(CFG.apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = String((j.error && j.error.message) || 'UNKNOWN').split(' : ')[0];
      const e = new Error(code); e.code = code; throw e;
    }
    return j;
  }
  async function tokenRefresh(refreshToken) {
    const r = await fetch(TOKEN_API + '?key=' + encodeURIComponent(CFG.apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error('REFRESH_FAILED'); e.code = 'REFRESH_FAILED'; throw e; }
    return j;
  }

  function saveTokens(j, provider) {
    const idToken = j.idToken || j.id_token || '';
    const refreshToken = j.refreshToken || j.refresh_token || '';
    const email = low(j.email || j.user_id && '' || '');
    const uid = email;
    if (!isEmail(email)) return null;
    const expiresIn = num(j.expiresIn || j.expires_in, 3600);
    writeJSON(K_TOK, { idToken, refreshToken, expiresAt: Date.now() + expiresIn * 1000, email, uid });
    const acct = { uid, email, provider: provider || 'password', at: Date.now() };
    writeJSON(K_ACCT, acct);
    return { ok: true, email, uid, provider: acct.provider };
  }

  /* ── email / password ───────────────────────────────────────────────── */
  async function emailSignUp(email, password) {
    email = low(email); const pw = String(password || '');
    if (!isEmail(email)) return { error: errorText('INVALID_EMAIL') };
    if (pw.length < 6) return { error: errorText('WEAK_PASSWORD') };
    try {
      const j = await authFetch('/accounts:signUp', { email, password: pw, returnSecureToken: true });
      return saveTokens(j, 'password') || { error: 'Could not create the account.' };
    } catch (e) { return { error: errorText(e.code) }; }
  }
  async function emailSignIn(email, password) {
    email = low(email); const pw = String(password || '');
    if (!isEmail(email)) return { error: errorText('INVALID_EMAIL') };
    if (!pw) return { error: errorText('MISSING_PASSWORD') };
    try {
      const j = await authFetch('/accounts:signInWithPassword', { email, password: pw, returnSecureToken: true });
      return saveTokens(j, 'password') || { error: 'Could not sign in.' };
    } catch (e) { return { error: errorText(e.code) }; }
  }
  async function emailReset(email) {
    email = low(email);
    if (!isEmail(email)) return { error: errorText('INVALID_EMAIL') };
    try {
      await authFetch('/accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email });
      return { ok: true, notice: 'Password reset email sent to ' + email + '. Check your inbox.' };
    } catch (e) { return { error: errorText(e.code) }; }
  }

  /* ── Google: browser popup / redirect ───────────────────────────────── */
  function fbApp() {
    if (!sdkReady()) return null;
    try { return firebase.app(DB_NAME); } catch (e) { /* not yet */ }
    try { return firebase.initializeApp(CFG, DB_NAME); } catch (e) { return null; }
  }
  function fbAuth() { const a = fbApp(); if (!a) return null; try { return firebase.auth(a); } catch (e) { return null; } }

  function handlerUrl(redirectUrl, eventId) {
    const q = [
      'apiKey=' + encodeURIComponent(CFG.apiKey),
      'appName=' + encodeURIComponent('[DEFAULT]'),
      'authType=signInViaRedirect',
      'redirectUrl=' + encodeURIComponent(redirectUrl),
      'v=' + SDK_VERSION,
      'eventId=' + encodeURIComponent(eventId),
      'providerId=google.com',
      'scopes=' + encodeURIComponent('profile,email'),
    ];
    return 'https://' + CFG.authDomain + '/__/auth/handler?' + q.join('&');
  }
  function eventId() { return Array.from({ length: 12 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]).join(''); }

  function landingAuth(landingUrl) {
    try {
      const u = new URL(landingUrl, location.href);
      const link = u.searchParams.get('link');
      if (!link) return null;
      const cb = decodeURIComponent(link);
      if (cb.indexOf('/__/auth/callback') < 0) return null;
      const cu = new URL(cb, location.href);
      const errRaw = cu.searchParams.get('firebaseError');
      if (errRaw) { try { const fe = JSON.parse(decodeURIComponent(errRaw)); const code = String(fe.code || fe.message || '').split('auth/')[1]; return { error: errorText(code ? 'auth/' + code : '') || 'Google sign-in was cancelled.' }; } catch (e) { return { error: 'Google sign-in did not complete. Try again.' }; } }
      const sessionId = cu.searchParams.get('sessionId') || u.searchParams.get('sessionId') || '';
      const eventIdv = cu.searchParams.get('eventId') || u.searchParams.get('eventId') || '';
      return { callbackUrl: cb, sessionId, eventId: eventIdv };
    } catch (e) { return null; }
  }
  async function completeLanding(landingUrl) {
    const p = landingAuth(landingUrl);
    if (!p) return { error: 'Google sign-in did not return a credential. Try again.' };
    if (p.error) return { error: p.error };
    try {
      const j = await authFetch('/accounts:signInWithIdp', {
        requestUri: p.callbackUrl, sessionId: p.sessionId, returnSecureToken: true,
      });
      /* the email lives inside the idToken payload when the response omits it */
      let email = low(j.email || '');
      if (!email && j.idToken) { try { email = low(JSON.parse(atob(j.idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || ''); } catch (e) {} }
      j.email = email;
      return saveTokens(j, 'google') || { error: 'Google sign-in did not complete. Try again.' };
    } catch (e) { return { error: errorText(e.code) }; }
  }

  async function browserGoogle() {
    const auth = fbAuth();
    if (!auth) return { error: 'Firebase is not available.' };
    const prov = new firebase.auth.GoogleAuthProvider();
    prov.addScope('email'); prov.addScope('profile');
    prov.setCustomParameters({ prompt: 'select_account' });
    try {
      const res = await auth.signInWithPopup(prov);
      const u = res && res.user; if (!u || !u.email) return { error: 'Google sign-in did not return an email.' };
      let idToken = ''; try { idToken = await u.getIdToken(); } catch (e) {}
      const stm = u.stsTokenManager || {};
      let refresh = ''; try { refresh = (res.user && res.user.refreshToken) || stm.refreshToken || ''; } catch (e) {}
      return saveTokens({ idToken, refreshToken: refresh, expiresIn: Math.max(60, Math.floor(((stm.expirationTime || (Date.now() + 3600e3)) - Date.now()) / 1000)), email: u.email }, 'google') || { error: 'Could not complete sign-in.' };
    } catch (e) {
      const code = (e && e.code) || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        return beginBrowserRedirect();
      }
      return { error: errorText(code || String(e && e.message || e)) || '' };
    }
  }
  function beginBrowserRedirect() {
    try {
      const url = new URL(location.href);
      url.searchParams.delete('link'); url.searchParams.delete('deep_link_id');
      sessionStorage.setItem(K_REDIR, JSON.stringify({ at: Date.now(), url: location.href }));
      location.href = handlerUrl(url.href, eventId());
    } catch (e) {}
    return { pending: true };
  }

  /* ── Google: native Android in-app account chooser (v2.5.2) ───────────
     No Chrome custom tab, no web redirect, no loopback capture. The APK
     opens the system account picker dialog over the WebView and returns
     the chosen Gmail address straight to JS; the account is then linked
     into the local + cloud profile and onboarding asks for username/name. */
  function rememberNativeAccount(email) {
    email = low(email);
    writeJSON(K_ACCT, { uid: email, email, provider: 'google-native', at: Date.now() });
    return { ok: true, email, native: true };
  }
  async function nativeGoogle() {
    const N = nativeBridge();
    if (!N || typeof N.googleSignIn !== 'function') return browserGoogle();
    const picked = await new Promise((resolve) => {
      const id = 'ng' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      let done = false;
      const timer = setTimeout(() => {
        if (done) return; done = true;
        try { delete window.__moetifyGoogle[id]; } catch (e) {}
        resolve({ error: 'Google sign-in timed out. Try again.' });
      }, 180000);
      window.__moetifyGoogle = window.__moetifyGoogle || {};
      window.__moetifyGoogle[id] = (em, er) => {
        if (done) return; done = true; clearTimeout(timer);
        try { delete window.__moetifyGoogle[id]; } catch (e) {}
        if (er === 'cancelled') { resolve({ error: 'Google sign-in was cancelled.', cancelled: true }); return; }
        if (er || !isEmail(String(em || ''))) {
          resolve({ error: er === 'unavailable' ? 'Google account chooser is not available on this device.' : 'Google sign-in did not complete. Try again.' });
          return;
        }
        resolve({ ok: true, email: low(em) });
      };
      try { N.googleSignIn(id); } catch (e) {
        if (done) return; done = true; clearTimeout(timer);
        try { delete window.__moetifyGoogle[id]; } catch (er) {}
        resolve({ error: 'Could not open the Google account chooser.' });
      }
    });
    if (!picked || !picked.ok || !picked.email) return picked || { error: 'Google sign-in did not complete. Try again.' };
    return rememberNativeAccount(picked.email);
  }
  async function nativeGoogleWait() {
    /* the WebView gets killed while Chrome is foreground: resume from a captured URL */
    const N = nativeBridge();
    if (!N || typeof N.audioBase !== 'function') return null;
    const base = String(N.audioBase() || '').replace(/\/+$/, '');
    if (!base) return null;
    try {
      const r = await fetch(base + '/__auth/poll?since=' + (Date.now() - 180000), { cache: 'no-store' });
      if (!r.ok) return null;
      const j = await r.json();
      if (j && j.url && Date.now() - num(j.at, 0) < 180000) return await completeLanding(j.url);
    } catch (e) {}
    return null;
  }

  async function authenticateGoogle() {
    if (!available()) return { error: 'Firebase config is missing.' };
    if (nativeBridge()) return nativeGoogle();
    return browserGoogle();
  }

  /* ── RTDB sync ──────────────────────────────────────────────────────── */
  let db = null;
  let started = false, syncing = false, again = false, syncTimer = null;
  let listeners = [];   // [{ref, cb}]
  let connectedRef = null, connectedCb = null, presenceRef = null;
  let online = false;
  let baseSnap = null;
  const remote = { users: {}, posts: {}, follows: {}, threads: {} };
  const ready = { users: false, posts: false, follows: false, threads: false };
  let usernames = {};   // username → uid, mirrored from /usernames
  let activeEmail = '';
  const statusSubs = new Set();
  const status = { state: 'off', online: false, email: '', lastSync: 0, error: '', pending: 0 };

  const trace = [];
  function T(ev, detail) { try { trace.push({ t: Date.now() % 1000000, ev, d: detail }); if (trace.length > 80) trace.shift(); } catch (e) {} }

  function emitStatus() {
    status.state = !started ? 'off' : (online ? 'online' : 'connecting');
    status.online = online; status.email = activeEmail;
    statusSubs.forEach((fn) => { try { fn(Object.assign({}, status)); } catch (e) {} });
  }

  /* normalized shapes — identical for local and remote so comparison is JSON-stable */
  function normUser(email, u) {
    u = u || {};
    const em = emailOf(email || u.email);
    return {
      email: em, name: String(u.name || ''), username: low(u.username || ''),
      bio: String(u.bio || ''), location: String(u.location || ''), link: String(u.link || ''), pronouns: String(u.pronouns || ''),
      avatar: String(u.avatar || ''), avatarPreset: num(u.avatarPreset, -1),
      cover: String(u.cover || ''), coverImg: String(u.coverImg || ''), coverVideo: String(u.coverVideo || ''),
      /* v3.0.1: animated full-profile banner theme (every listener) */
      bannerTheme: /^(aurora|neonwave|sunburst|galaxy|embers|ocean|sakura|cyber|gold|prism|storm|hologram|velour|matrix|frost|lava|blackshine|classicshine)$/.test(String(u.bannerTheme || '')) ? String(u.bannerTheme) : '',
      /* v3.0.1: Owner + VIP premium profile effects (26 animated themes) */
      vip: !!u.vip,
      premiumBanner: ((em === creatorEmail() || u.vip === true) && /^(snow|aurora|gold|neon|embers|sakura|rain|storm|bubbles|stars|galaxy|matrix|fireflies|confetti|hearts|petals|frost|lava|ocean|cyber|prism|halo|meteor|smoke|bokeh|eclipse)$/.test(String(u.premiumBanner || ''))) ? String(u.premiumBanner) : '',
      premiumTheme: String(u.premiumTheme || ''),
      privateAccount: !!u.privateAccount, hideStatus: !!u.hideStatus, showPlaylists: u.showPlaylists !== false,
      verified: !!u.verified, owner: !!u.owner && em === creatorEmail(), developer: !!u.developer,
      onboarded: !!u.onboarded, createdAt: num(u.createdAt, 0), updatedAt: num(u.updatedAt, 0),
    /* v3.1.17: artists this listener follows ride on the profile so other
       viewers can see them on the Following page. Sanitized and capped. */
    followedArtists: normFollowedArtists(u.followedArtists),
    };
  }
  function normFollowedArtists(v) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const a of v) {
      if (!a || typeof a !== 'object' || !a.name) continue;
      const name = String(a.name).trim().slice(0, 70); if (!name) continue;
      const thumb = /^https?:\/\/(?:[a-z0-9-]+\.googleusercontent\.com|.*\/yt3\/)/i.test(String(a.thumb || '')) ? String(a.thumb).slice(0, 500) : '';
      out.push({ name, thumb, id: String(a.id || '').slice(0, 60), at: num(a.at, 0) });
      if (out.length >= 80) break;
    }
    return out;
  }
  function normTrack(t) {
    if (!t || typeof t !== 'object') return null;
    const vid = String(t.videoId || t.video_id || ''); const title = String(t.title || '');
    if (!vid || !title) return null;
    return { videoId: vid, title, artist: String(t.artist || ''), artworkUrl: String(t.artworkUrl || t.thumbnail || ''), duration: num(t.duration || t.duration_sec, 0) };
  }
  function normComment(c, fallbackId) {
    const o = { id: String(c.id || fallbackId || ''), author: emailOf(c.author), text: String(c.text || ''), createdAt: num(c.createdAt, 0) };
    if (c.replyTo && typeof c.replyTo === 'object') {
      o.replyTo = { id: String(c.replyTo.id || '').slice(0, 80), author: emailOf(c.replyTo.author || ''), name: String(c.replyTo.name || '').slice(0, 80), text: String(c.replyTo.text || '').slice(0, 120) };
    }
    return o;
  }
  function normPost(id, p) {
    p = p || {};
    return {
      id: String(p.id || id || ''), author: emailOf(p.author), text: String(p.text || ''), track: normTrack(p.track),
      photo: String(p.photo || ''), video: String(p.video || ''), createdAt: num(p.createdAt, 0),
      statLikes: p.statLikes != null ? Math.max(0, num(p.statLikes, 0)) : null,
      statComments: p.statComments != null ? Math.max(0, num(p.statComments, 0)) : null,
      likes: p.likes && typeof p.likes === 'object' ? p.likes : {}, savedBy: p.savedBy && typeof p.savedBy === 'object' ? p.savedBy : {},
      comments: p.comments && typeof p.comments === 'object' ? p.comments : {},
    };
  }
  function normMsg(m) {
    m = m || {}; const o = { id: String(m.id || ''), from: emailOf(m.from), at: num(m.at, 0) };
    if (m.text) o.text = String(m.text);
    if (m.deliveredAt) o.deliveredAt = num(m.deliveredAt, 0);
    if (m.seenAt) o.seenAt = num(m.seenAt, 0);
    if (m.editedAt) o.editedAt = num(m.editedAt, 0);
    if (m.replyTo && (m.replyTo.id || m.replyTo.text)) o.replyTo = { id: String(m.replyTo.id || ''), from: emailOf(m.replyTo.from), text: String(m.replyTo.text || '').slice(0, 120), kind: String(m.replyTo.kind || 'text') };
    const tr = normTrack(m.track); if (tr) o.track = tr;
    if (m.media && m.media.url) {
      o.media = { type: m.media.type === 'video' ? 'video' : 'image', url: String(m.media.url) };
      /* v2.9.2: stickers / GIFs keep their flags through the cloud round-trip */
      if (m.media.sticker) o.media.sticker = true;
      if (m.media.gif) o.media.gif = true;
    }
    if (m.postShare && typeof m.postShare === 'object') {
      const ps = m.postShare; const snap = { id: String(ps.id || ''), author: emailOf(ps.author || ''), name: String(ps.name || '').slice(0, 80), username: String(ps.username || '').slice(0, 60), text: String(ps.text || '').slice(0, 280), at: num(ps.at, 0) };
      if (snap.id) {
        if (ps.photo) { const ph = String(ps.photo); if (ph.length <= 90000 || /^https?:\/\//i.test(ph)) snap.photo = ph; }
        if (ps.video) snap.video = true;
        if (ps.kind === 'profile') { snap.kind = 'profile'; snap.uid = String(ps.uid || ps.id || '').slice(0, 120); snap.username = String(ps.username || '').slice(0, 40); if (ps.avatar && /^https?:\/\//i.test(String(ps.avatar))) snap.avatar = String(ps.avatar).slice(0, 1000); }
        const pst = normTrack(ps.track); if (pst) snap.track = pst;
        o.postShare = snap;
      }
    }
    if (m.react && typeof m.react === 'object') {
      const rx = {};
      for (const g of Object.keys(m.react)) {
        const arr = (Array.isArray(m.react[g]) ? m.react[g] : []).map(emailOf).filter(Boolean);
        const uniq = Array.from(new Set(arr)).sort();
        if (uniq.length) rx[g] = uniq;
      }
      if (Object.keys(rx).length) o.react = rx;
    }
    return o;
  }
  function normThread(id, t, me) {
    t = t || {};
    const msgs = {};
    if (t.msgs && typeof t.msgs === 'object') {
      for (const k of Object.keys(t.msgs)) {
        const raw = t.msgs[k]; if (!raw) continue;
        const m = normMsg(Object.assign({ id: k }, raw));
        if (m.id) msgs[m.id] = m;
      }
    }
    return { id: String(t.id || id || ''), a: emailOf(t.a), b: emailOf(t.b), createdAt: num(t.createdAt, 0), you: num(t.readAt && t.readAt[me], 0), msgs };
  }

  /* remote converters (RTDB value → normalized) */
  function convRemoteUsers(val) {
    const out = {}; if (!val || typeof val !== 'object') return out;
    for (const k of Object.keys(val)) {
      const u = val[k]; if (!u || typeof u !== 'object') continue;
      const em = emailOf(u.email || dkey(k)); if (!isEmail(em)) continue;
      if (tombOf('users', em)) continue;
      const nu = normUser(em, u);
      /* v2.8.6: single Owner — only the creator account may carry owner */
      if (nu.owner && em !== creatorEmail()) nu.owner = false;
      out[em] = nu;
    }
    return out;
  }
  function convRemotePosts(val) {
    const out = {}; if (!val || typeof val !== 'object') return out;
    for (const k of Object.keys(val)) {
      const r = val[k]; if (!r || typeof r !== 'object') continue;
      const pid = String(r.id || k);
      if (tombOf('posts', pid)) continue;
      const author = emailOf(r.author);
      if (author && tombOf('users', author)) continue;
      const likes = {}; if (r.likes && typeof r.likes === 'object') for (const a of Object.keys(r.likes)) { const em = emailOf(dkey(a)); if (em && !tombOf('users', em)) likes[em] = num(r.likes[a], 1); }
      const saved = {}; if (r.savedBy && typeof r.savedBy === 'object') for (const a of Object.keys(r.savedBy)) if (r.savedBy[a]) { const em = emailOf(dkey(a)); if (em && !tombOf('users', em)) saved[em] = 1; }
      const comments = {}; if (r.comments && typeof r.comments === 'object') for (const a of Object.keys(r.comments)) {
        const c = r.comments[a]; if (!c) continue;
        const nc = normComment(c, a);
        if (tombOf('comments', pid + '/' + nc.id)) continue;
        if (tombOf('users', emailOf(nc.author))) continue;
        comments[nc.id] = nc;
      }
      out[pid] = normPost(pid, Object.assign({}, r, { likes, savedBy: saved, comments }));
    }
    return out;
  }
  function convRemoteFollows(val) {
    const out = {}; if (!val || typeof val !== 'object') return out;
    for (const a of Object.keys(val)) {
      const actor = String(dkey(a) || '').trim().toLowerCase(); if (!actor) continue; const row = val[a]; if (!row || typeof row !== 'object') continue;
      const t = {};
      for (const tk of Object.keys(row)) {
        const tgt = String(dkey(tk) || '').trim().toLowerCase(); if (!tgt) continue;
        if (tombOf('users', actor) || tombOf('users', tgt)) continue;
        if (row[tk]) t[tgt] = num(row[tk], 1);
      }
      if (Object.keys(t).length) out[actor] = t;
    }
    return out;
  }
  function convRemoteThreads(val, me) {
    const out = {}; if (!val || typeof val !== 'object') return out;
    for (const k of Object.keys(val)) {
      const r = val[k]; if (!r || typeof r !== 'object') continue;
      if (tombOf('threads', String(r.id || k))) continue;
      const a = emailOf(r.a), b = emailOf(r.b);
      if (a !== me && b !== me) continue;           // only threads I take part in
      if (tombOf('users', a) || tombOf('users', b)) continue;
      if (!isEmail(a) || !isEmail(b)) continue;
      /* readAt keys are ekey-encoded in RTDB (emails hold dots) */
      const readAt = {};
      if (r.readAt && typeof r.readAt === 'object') for (const rk of Object.keys(r.readAt)) readAt[dkey(rk)] = r.readAt[rk];
      out[String(r.id || k)] = normThread(r.id || k, Object.assign({}, r, { readAt }), me);
    }
    return out;
  }
  function convRemoteUsernames(val) { const out = {}; if (!val || typeof val !== 'object') return out; for (const k of Object.keys(val)) out[low(k)] = emailOf(val[k] || ''); return out; }

  /* local converters (app state → normalized) */
  function prefsOf(email) { try { return email === myEmail() && window.MoetifyAuth ? (MoetifyAuth.profilePrefs() || {}) : {}; } catch (e) { return {}; } }
  /* v3.0.0: photo bytes sit in the MoetifyAuth IndexedDB vault; the auth
     store only holds a 'moetify-media:' ref. The cloud always receives real
     data URLs, so expand refs right before any sync compare / push. An
     unresolved ref expands to '' and kicks its async load (see the
     'moetify:media' listener at the bottom of start()). */
  function mediaExpand(v) {
    const s = String(v == null ? '' : v);
    if (s.indexOf('moetify-media:') === 0) {
      try { return String((window.MoetifyAuth && MoetifyAuth.mediaResolve && MoetifyAuth.mediaResolve(s)) || ''); } catch (e) { return ''; }
    }
    /* v3.1.4: chat / post media bytes also live in the IndexedDB vault */
    if (s.indexOf('moetify-soc:') === 0) {
      try { return String((window.MoetifyAuth && MoetifyAuth.socResolve && MoetifyAuth.socResolve(s)) || ''); } catch (e) { return ''; }
    }
    return s;
  }
  /* incoming remote data URLs are stored in the vault so localStorage stays small */
  function localMedia(v) {
    try { return (window.MoetifyAuth && MoetifyAuth.socRef) ? MoetifyAuth.socRef(v) : v; } catch (e) { return v; }
  }
  function cloudUser(u) {
    if (!u) return u;
    const n = Object.assign({}, u);
    for (const f of ['avatar', 'coverImg', 'coverVideo']) {
      if (n[f]) {
        const x = mediaExpand(n[f]);
        /* a cover video too large for a RTDB node rides local-only */
        if (f === 'coverVideo' && x.length > 2600 * 1024) n[f] = '';
        else n[f] = x;
      }
    }
    return n;
  }
  function localUsers() {
    const out = {}; let store = {}; try { store = MoetifyAuth.users() || {}; } catch (e) {}
    for (const k of Object.keys(store)) {
      const u = store[k]; if (!u || u.seed || !isEmail(u.email)) continue;
      const em = emailOf(u.email);
      if (tombOf('users', em)) continue;
      const n = cloudUser(normUser(em, u));
      if (em === myEmail()) { const p = prefsOf(em); n.showPlaylists = p.showPlaylists !== false; if (u.hideStatus !== undefined) n.hideStatus = !!u.hideStatus; }
      out[em] = n;
    }
    return out;
  }
  /* v2.9.0: normalize a single user for the targeted profile push. Calling
     localUsers() there walked and copied every account (avatars/cover data
     URLs included) on each profile save for no reason. */
  function localUserOne(email) {
    const em = emailOf(email); if (!em) return null;
    let store = {}; try { store = MoetifyAuth.users() || {}; } catch (e) {}
    let u = store[em] || store[email] || null;
    if (!u) {
      for (const k of Object.keys(store)) {
        const c = store[k];
        if (c && !c.seed && isEmail(c.email) && emailOf(c.email) === em) { u = c; break; }
      }
    }
    if (!u || u.seed || !isEmail(u.email)) return null;
    if (tombOf('users', em)) return null;
    const n = cloudUser(normUser(em, u));
    if (em === myEmail()) {
      const p = prefsOf(em);
      n.showPlaylists = p.showPlaylists !== false;
      if (u.hideStatus !== undefined) n.hideStatus = !!u.hideStatus;
    }
    return n;
  }
  function localPosts(posts) {
    const out = {};
    for (const p of posts || []) {
      if (!p || !p.id) continue;
      if (tombOf('posts', p.id)) continue;
      const author = emailOf(p.author);
      if (!isEmail(author)) continue;               // seed posts stay local
      if (tombOf('users', author)) continue;
      const likes = {}; for (const uid of (Array.isArray(p.likes) ? p.likes : [])) { const e = emailOf(uid); if (e && !tombOf('users', e)) likes[e] = num(p.likeAt && p.likeAt[e], 1); }
      const saved = {}; for (const uid of (Array.isArray(p.savedBy) ? p.savedBy : [])) { const e = emailOf(uid); if (e && !tombOf('users', e)) saved[e] = 1; }
      const comments = {}; for (const c of (Array.isArray(p.comments) ? p.comments : [])) { if (!c || !c.id) continue; if (tombOf('comments', String(p.id) + '/' + String(c.id))) continue; if (tombOf('users', emailOf(c.author))) continue; const nc = normComment(c); comments[nc.id] = nc; }
      const np = normPost(p.id, { id: p.id, author, text: p.text, track: p.track, photo: p.photo, video: p.video, createdAt: p.createdAt, likes, savedBy: saved, comments });
      if (np.photo) np.photo = mediaExpand(np.photo);
      if (np.video) np.video = mediaExpand(np.video);
      out[String(p.id)] = np;
    }
    return out;
  }
  function localFollows(edges) {
    /* v2.8.5: keep every edge. Follow targets can be a uid/handle rather than
       an email on older records; dropping those silently lost followers. */
    const out = {};
    for (const f of edges || []) {
      if (!f) continue;
      const a = String(emailOf(f.actor) || '').trim().toLowerCase();
      const t = String(emailOf(f.target) || '').trim().toLowerCase();
      if (!a || !t) continue;
      if (tombOf('users', a) || tombOf('users', t)) continue;
      if (!out[a]) out[a] = {};
      out[a][t] = num(f.at, 1);
    }
    return out;
  }
  function localThreads(threads, me) {
    const out = {};
    for (const t of threads || []) {
      if (!t || !t.id) continue;
      if (tombOf('threads', t.id)) continue;
      const a = emailOf(t.a), b = emailOf(t.b);
      if (a !== me && b !== me) continue;
      if (!isEmail(a) || !isEmail(b)) continue;
      if (tombOf('users', a) || tombOf('users', b)) continue;
      const msgs = {};
      for (const m of t.msgs || []) {
        if (!m || !m.id) continue;
        if (m.media && m.media.url && String(m.media.url).indexOf('moetify-soc:') === 0) {
          msgs[m.id] = Object.assign({}, m, { media: Object.assign({}, m.media, { url: mediaExpand(m.media.url) }) });
        } else msgs[m.id] = m;
      }
      out[String(t.id)] = normThread(t.id, { id: t.id, a, b, createdAt: t.createdAt, readAt: { [me]: num(t.readAt, 0) }, msgs }, me);
    }
    return out;
  }
  function soc() { return window.Social && Social._cloud ? Social._cloud : null; }
  function localSnapshot() {
    const me = myEmail(); const C = soc(); if (!C || !me) return { users: {}, posts: {}, follows: {}, threads: {} };
    return { users: localUsers(), posts: localPosts(C.posts()), follows: localFollows(C.follows()), threads: localThreads(C.threads(), me) };
  }

  /* receipts: incoming messages get delivered/seen stamps while this device holds them */
  function stampReceipts(me) {
    const C = soc(); if (!C) return;
    const now = Date.now(); const ui = C.ui ? C.ui() : null;
    const viewing = ui && ui.open && ui.route === 'thread' && ui.params ? ui.params.convId : '';
    for (const t of C.threads() || []) {
      const a = emailOf(t.a), b = emailOf(t.b);
      if (!isEmail(a) || !isEmail(b)) continue;
      if (a !== me && b !== me) continue;
      for (const m of t.msgs || []) {
        if (!m || !m.id || emailOf(m.from) === me) continue;
        let dirty = false;
        if (!m.deliveredAt) { m.deliveredAt = now; dirty = true; }
        if (String(t.id) === String(viewing) && !m.seenAt) { m.seenAt = now; dirty = true; }
        if (dirty) C.touchMsg(t.id, m);
      }
    }
  }

  /* ── merge engine ───────────────────────────────────────────────────── */
  function stable(v) {
    if (v === null || v === undefined) return 'null';
    const t = typeof v;
    if (t !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) {
      let s = '[';
      for (let i = 0; i < v.length; i++) { if (i) s += ','; s += stable(v[i]); }
      return s + ']';
    }
    const ks = Object.keys(v).sort();
    let out = '{';
    for (let i = 0; i < ks.length; i++) { if (i) out += ','; out += JSON.stringify(ks[i]) + ':' + stable(v[ks[i]]); }
    return out + '}';
  }
  /* v2.8.13: deep equality without building serialized strings. The old
     stable(a) === stable(b) allocated a full JSON copy of both sides on every
     comparison; on a real account with base64 avatars/photos in users, posts
     and threads a profile save ran hundreds of those in runSync/pushMerged
     and froze the UI thread for seconds. Same semantics as stable(): object
     key order ignored, undefined and null treated alike, non-finite numbers
     compare like null. Primitives short-circuit on ===. */
  function eq(a, b) {
    if (a === b) return true;
    if (a == null || b == null) {
      if (a == null && b == null) return true;
      const o = a == null ? b : a;
      return typeof o === 'number' && !isFinite(o);
    }
    const ta = typeof a, tb = typeof b;
    if (ta !== 'object' || tb !== 'object') {
      if (ta === 'number' && !isFinite(a)) return b == null || (tb === 'number' && !isFinite(b));
      if (tb === 'number' && !isFinite(b)) return ta === 'number' && !isFinite(a);
      return false;
    }
    const aa = Array.isArray(a), ab = Array.isArray(b);
    if (aa !== ab) return false;
    if (aa) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!eq(a[i], b[i])) return false;
      return true;
    }
    /* undefined object properties are absent for sync purposes - RTDB never
       stores them, and local objects carry them all the time */
    const ka = Object.keys(a).filter((k) => a[k] != null);
    const kb = Object.keys(b).filter((k) => b[k] != null);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) {
      const k = ka[i];
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!eq(a[k], b[k])) return false;
    }
    return true;
  }
  function unionKeys() { const s = new Set(); for (const o of arguments) if (o) for (const k of Object.keys(o)) s.add(k); return Array.from(s); }

  /* v2.8.12: a follow/unfollow tapped on this device is held for 15s so a
     stale remote snapshot (other device, delayed echo) cannot undo it. */
  const followHold = {};
  function noteFollow(actor, target, present) {
    const a = String(actor || '').trim().toLowerCase();
    const t = String(target || '').trim().toLowerCase();
    if (!a || !t) return;
    followHold[a + '|' + t] = { a: a, t: t, on: !!present, until: Date.now() + 15000 };
  }
  function applyFollowHold(out) {
    const nowT = Date.now();
    for (const k of Object.keys(followHold)) {
      const h = followHold[k];
      if (!h || h.until < nowT) { delete followHold[k]; continue; }
      if (h.on) {
        if (!out[h.a]) out[h.a] = {};
        if (out[h.a][h.t] === undefined) out[h.a][h.t] = h.until - 14990;
      } else if (out[h.a]) {
        delete out[h.a][h.t];
        if (!Object.keys(out[h.a]).length) delete out[h.a];
      }
    }
    return out;
  }
  /* v2.8.5: follows are a two-level map (actor → target → at). Merging the
     actor row as one blob made a local follow/unfollow clobber every remote
     follower on the same account, so "follows you" and follower counts kept
     resetting. Merge per edge instead. */
  function mergeFollows(b, l, r) {
    b = b || {}; l = l || {}; r = r || {}; const out = {};
    for (const actor of unionKeys(b, l, r)) {
      /* v2.8.6: follow edges touching an admin-deleted user stay gone */
      if (tombOf('users', actor)) continue;
      const bv = b[actor], lv = l[actor], rv = r[actor];
      /* v2.8.12: a missing local row must never erase remote edges. The old
         actor-level shortcuts dropped the whole remote row when lv was absent
         (stale cache / fresh edge from another device) and the push then
         deleted those follows in RTDB - that was the "following resets" bug. */
      if (eq(lv, rv)) { if (lv !== undefined) out[actor] = lv; continue; }
      if (eq(bv, rv)) { const keep = lv !== undefined ? lv : rv; if (keep !== undefined) out[actor] = keep; continue; }
      if (eq(bv, lv)) { if (rv !== undefined) out[actor] = rv; continue; }
      const row = {};
      for (const t of unionKeys(bv, lv, rv)) {
        if (tombOf('users', t)) continue;
        const bt = bv ? bv[t] : undefined, lt = lv ? lv[t] : undefined, rt = rv ? rv[t] : undefined;
        if (eq(lt, rt)) { if (lt !== undefined) row[t] = lt; continue; }
        if (eq(bt, rt)) { if (lt !== undefined) row[t] = lt; continue; }   // remote edge unchanged, local wins
        if (eq(bt, lt)) { if (rt !== undefined) row[t] = rt; continue; }   // local edge unchanged, remote wins
        if (lt === undefined) continue;     // this device unfollowed, remote touched the edge
        if (rt === undefined) {
          /* v3.0.0: a follow tapped here that never reached RTDB (offline /
             failed write) used to be deleted on the next launch because the
             in-memory base was empty and the remote had no edge. Only treat
             a missing remote edge as an unfollow when the base snapshot
             actually knew that remote edge. New local edges survive and are
             pushed back up. */
          if (bt === undefined && lt !== undefined) { row[t] = lt; continue; }
          continue;
        }
        row[t] = Math.min(num(lt, 1), num(rt, 1)) || lt;      // re-followed on both — keep the first stamp
      }
      if (Object.keys(row).length) out[actor] = row;
    }
    return applyFollowHold(out);
  }
  function mergeMap(kind, b, l, r) {
    if (kind === 'follows') return mergeFollows(b, l, r);
    b = b || {}; l = l || {}; r = r || {}; const out = {};
    for (const k of unionKeys(b, l, r)) {
      const bv = b[k], lv = l[k], rv = r[k];
      /* v2.8.6: admin-deleted (tombstoned) entities never come back */
      if (tombOf(kind, k)) continue;
      if (eq(lv, rv)) { if (lv !== undefined) out[k] = lv; continue; }
      if (eq(bv, rv)) { if (lv !== undefined) out[k] = lv; continue; }
      if (eq(bv, lv)) { if (rv !== undefined) out[k] = rv; continue; }
      if (lv === undefined || rv === undefined) {
        /* v2.8.6: delete beats edit. Remote missing an item this device has:
           keep it only if it is a brand-new local item the cloud has never
           seen; anything the cloud saw before was deleted remotely (admin)
           and must stay gone even after a reload / app update. */
        if (lv !== undefined && rv === undefined && bv === undefined && !wasKnown(kind, k)) out[k] = lv;
        continue;
      }
      out[k] = mergeEntity(kind, bv, lv, rv, true);
    }
    /* v2.8.6: single Owner survives every merge path — including equal/echoed
       records that bypass mergeUser — creator only, everybody else cleared */
    if (kind === 'users') {
      for (const k of Object.keys(out)) {
        const u = out[k]; if (!u || typeof u !== 'object') continue;
        const isCr = low(u.email || k) === creatorEmail();
        if (isCr && u.owner !== true) out[k] = Object.assign({}, u, { owner: true });
        else if (!isCr && u.owner) out[k] = Object.assign({}, u, { owner: false });
      }
    }
    return out;
  }
  function mergeSetMap(b, l, r) {
    b = b || {}; l = l || {}; r = r || {}; const out = {};
    for (const k of unionKeys(b, l, r)) {
      const bv = b[k], lv = l[k], rv = r[k];
      if (lv !== undefined && rv !== undefined) { out[k] = eq(lv, rv) ? lv : (eq(bv, lv) ? rv : lv); continue; }
      if (lv !== undefined) { out[k] = lv; continue; }
      if (rv !== undefined) { if (bv !== undefined) continue; out[k] = rv; continue; }
      /* neither side keeps it → removed */
    }
    return out;
  }
  function mergeComment(b, l, r) {
    if (eq(l, r)) return l;
    if (!l || !r) return l || r;
    /* comment edits don't exist — keep the local record, or newer */
    return l;
  }
  function mergePost(b, l, r) {
    b = b || {}; const out = {};
    for (const f of ['id', 'author', 'text', 'track', 'photo', 'video', 'createdAt']) {
      out[f] = eq(l[f], b[f]) ? r[f] : l[f];
    }
    out.likes = mergeSetMap(b.likes, l.likes, r.likes);
    out.savedBy = mergeSetMap(b.savedBy, l.savedBy, r.savedBy);
    const bc = b.comments || {}, lc = l.comments || {}, rc = r.comments || {};
    const comments = {};
    for (const k of unionKeys(bc, lc, rc)) {
      const bv = bc[k], lv = lc[k], rv = rc[k];
      /* v2.8.6: admin-deleted comments stay deleted */
      if (tombOf('comments', String(out.id || l.id || r.id || '') + '/' + String(k))) continue;
      if (lv !== undefined && rv !== undefined) comments[k] = eq(lv, rv) ? lv : (eq(bv, lv) ? rv : mergeComment(bv, lv, rv));
      else if (lv !== undefined) { if (bv === undefined || !eq(lv, bv)) comments[k] = lv; /* remote removed & local unchanged → gone; local changed → keep */ }
      else if (rv !== undefined) { /* local removed → respect local delete unless remote edited (comments can't be edited) */ }
    }
    out.comments = comments;
    return out;
  }
  function mergeMsg(b, l, r) {
    if (eq(l, r)) return l;
    if (!l || !r) return undefined;                     /* delete beats edit */
    b = b || {}; const out = Object.assign({}, l);
    for (const f of ['text', 'editedAt', 'replyTo', 'track', 'media', 'postShare']) {
      if (f === 'text') { if (eq(l.text, b.text) && r.text !== undefined) { if (r.text === undefined) delete out.text; else out.text = r.text; } continue; }
      if (eq(l[f], b[f]) && !eq(r[f], l[f])) { if (r[f] === undefined) delete out[f]; else out[f] = r[f]; }
    }
    out.deliveredAt = Math.max(num(l.deliveredAt, 0), num(r.deliveredAt, 0)) || undefined;
    out.seenAt = Math.max(num(l.seenAt, 0), num(r.seenAt, 0)) || undefined;
    if (out.deliveredAt === undefined) delete out.deliveredAt;
    if (out.seenAt === undefined) delete out.seenAt;
    out.at = num(l.at, num(r.at, 0)); out.from = l.from || r.from; out.id = l.id || r.id;
    const br = b.react || {}, lr = l.react || {}, rr = r.react || {};
    const rx = {};
    for (const g of unionKeys(br, lr, rr)) {
      const bl = br[g] || [], ll = lr[g] || [], rl = rr[g] || [];
      const lChanged = !eq(bl, ll), rChanged = !eq(bl, rl);
      let arr;
      if (!lChanged) arr = rl; else if (!rChanged) arr = ll; else arr = Array.from(new Set(ll.concat(rl))).sort();
      /* both-changed union resurrects removed reactions; acceptable rare case */
      if (arr && arr.length) rx[g] = arr;
    }
    if (Object.keys(rx).length) out.react = rx; else delete out.react;
    return out;
  }
  function mergeThread(b, l, r) {
    b = b || {}; const out = { id: l.id || r.id || b.id, a: l.a || r.a, b: l.b || r.b, createdAt: num(l.createdAt, num(r.createdAt, 0)), you: Math.max(num(l.you, 0), num(r.you, 0)), msgs: {} };
    const bm = b.msgs || {}, lm = l.msgs || {}, rm = r.msgs || {};
    for (const k of unionKeys(bm, lm, rm)) {
      const bv = bm[k], lv = lm[k], rv = rm[k];
      if (eq(lv, rv)) { if (lv !== undefined) out.msgs[k] = lv; continue; }
      if (eq(bv, rv)) { if (lv !== undefined) out.msgs[k] = lv; continue; }
      if (eq(bv, lv)) { if (rv !== undefined) out.msgs[k] = rv; continue; }
      const m = mergeMsg(bv, lv, rv); if (m) out.msgs[k] = m;
    }
    return out;
  }
  const USER_FIELDS = ['name', 'username', 'bio', 'location', 'link', 'pronouns', 'avatar', 'avatarPreset', 'cover', 'coverImg', 'coverVideo', 'bannerTheme', 'premiumBanner', 'premiumTheme', 'vip', 'privateAccount', 'hideStatus', 'showPlaylists', 'verified', 'owner', 'developer', 'onboarded'];
  function mergeUser(b, l, r) {
    if (eq(l, r)) return l;
    if (!l) return r;
    if (!r) return l;
    /* a local profile that never finished onboarding is a generated default:
       the cloud profile fills it in. A real local profile wins conflicts. */
    const fresh = l.onboarded !== true && r.onboarded === true;
    const empty = (v) => v === '' || v === null || v === undefined;
    const out = {};
    for (const f of USER_FIELDS) {
      const lv = l[f], rv = r[f], bv = b ? b[f] : undefined;
      if (eq(lv, rv)) { out[f] = lv; continue; }
      /* v2.8.3: a pending/blank cloud record must never erase real local profile data */
      if (empty(rv) && !empty(lv)) { out[f] = lv; continue; }
      if (b) {
        if (eq(lv, bv)) { out[f] = rv; continue; }
        if (eq(rv, bv)) { out[f] = lv; continue; }
      }
      /* v2.8.5: badge flags are grants — a fresh device's local `false`
         must never erase a verified/owner/developer flag from the cloud */
      if (f === 'verified' || f === 'owner' || f === 'developer' || f === 'vip') { out[f] = !!(lv || rv); continue; }
      if (f === 'premiumBanner' || f === 'premiumTheme') { out[f] = String(lv || rv || ''); continue; }
      out[f] = fresh ? rv : lv;
    }
    if (l.onboarded === true && r.onboarded !== true) out.onboarded = true;
    out.email = l.email || r.email;
    /* v2.8.6: Owner is never merged in from a stale local flag — creator only */
    out.owner = low(out.email) === creatorEmail();
    out.createdAt = (l.createdAt && r.createdAt) ? Math.min(l.createdAt, r.createdAt) : (l.createdAt || r.createdAt || 0);
    out.updatedAt = Math.max(num(l.updatedAt, 0), num(r.updatedAt, 0));
    return out;
  }
  function mergeEntity(kind, b, l, r, nested) {
    if (eq(l, r)) return l;
    if (l === undefined) return undefined;
    if (r === undefined) return undefined;
    if (kind === 'posts') return mergePost(b, l, r);
    if (kind === 'threads') return mergeThread(b, l, r);
    if (kind === 'users') return mergeUser(b, l, r);
    return l;
  }

  /* ── push (normalized → RTDB writes) ────────────────────────────────── */
  function stripEmpty(v) { const o = {}; for (const k of Object.keys(v)) { if (v[k] !== '' && v[k] !== undefined && v[k] !== null) o[k] = v[k]; } return o; }
  function rtUser(u) { return { email: u.email, name: u.name, username: u.username, bio: u.bio, location: u.location, link: u.link, pronouns: u.pronouns, avatar: u.avatar, avatarPreset: u.avatarPreset, cover: u.cover, coverImg: u.coverImg, coverVideo: u.coverVideo || '', followedArtists: (Array.isArray(u.followedArtists) && u.followedArtists.length) ? u.followedArtists.slice(0, 80) : undefined, bannerTheme: /^(aurora|neonwave|sunburst|galaxy|embers|ocean|sakura|cyber|gold|prism|storm|hologram|velour|matrix|frost|lava|blackshine|classicshine)$/.test(String(u.bannerTheme || '')) ? String(u.bannerTheme) : '', premiumBanner: (u.premiumBanner && (low(u.email) === creatorEmail() || u.vip === true)) ? String(u.premiumBanner) : '', premiumTheme: String(u.premiumTheme || ''), vip: !!u.vip, privateAccount: u.privateAccount, hideStatus: u.hideStatus, showPlaylists: u.showPlaylists, verified: !!u.verified, owner: !!u.owner && low(u.email) === creatorEmail(), developer: !!u.developer, onboarded: u.onboarded, createdAt: u.createdAt, updatedAt: u.updatedAt }; }
  function rtPost(p) {
    const o = { id: p.id, author: p.author, createdAt: p.createdAt };
    if (p.text) o.text = p.text;
    if (p.track) o.track = p.track;
    if (p.photo) o.photo = p.photo;
    if (p.video) o.video = p.video;
    if (p.statLikes != null) o.statLikes = Math.max(0, num(p.statLikes, 0));
    if (p.statComments != null) o.statComments = Math.max(0, num(p.statComments, 0));
    /* RTDB keys cannot contain dots — emails are ekey-encoded in every map key */
    if (Object.keys(p.likes || {}).length) { const l = {}; for (const a of Object.keys(p.likes)) l[ekey(a)] = p.likes[a]; o.likes = l; }
    if (Object.keys(p.savedBy || {}).length) { const sv = {}; for (const a of Object.keys(p.savedBy)) sv[ekey(a)] = 1; o.savedBy = sv; }
    if (Object.keys(p.comments || {}).length) o.comments = p.comments;
    return o;
  }
  function rtMsg(m) { return stripEmpty({
    id: m.id, from: m.from, at: m.at, text: m.text, deliveredAt: m.deliveredAt, seenAt: m.seenAt, editedAt: m.editedAt,
    replyTo: m.replyTo, track: m.track, media: m.media, postShare: m.postShare, react: m.react && Object.keys(m.react).length ? m.react : undefined,
  }); }
  function rtThread(t, me) {
    const msgs = {}; for (const k of Object.keys(t.msgs || {})) msgs[k] = rtMsg(t.msgs[k]);
    return { id: t.id, a: t.a, b: t.b, createdAt: t.createdAt, readAt: { [ekey(me)]: t.you }, msgs };
  }
  function pruneFollows(f) { const o = {}; for (const a of Object.keys(f || {})) { const row = f[a]; if (row && Object.keys(row).length) o[a] = row; } return o; }

  function pushMerged(merged) {
    if (!db) return;
    const me = myEmail(); const updates = {};
    /* users */
    for (const k of unionKeys(merged.users, remote.users)) {
      if (tombOf('users', k)) continue;
      const m = merged.users[k], r = remote.users[k];
      if (!eq(m, r)) {
        if (!m) { updates['users/' + ekey(k)] = null; continue; }
        const mu = cloudUser(m);
        const rr = r || {};
        for (const f of ['avatar', 'coverImg', 'coverVideo']) { if (!mu[f] && rr[f]) mu[f] = rr[f]; }
        updates['users/' + ekey(k)] = rtUser(mu);
      }
    }
    /* posts */
    for (const k of unionKeys(merged.posts, remote.posts)) {
      if (tombOf('posts', k)) continue;
      const m = merged.posts[k], r = remote.posts[k];
      if (!eq(m, r)) updates['posts/' + k] = m ? rtPost(m) : null;
    }
    /* follows - RTDB keys cannot hold dots, so emails are ekey-encoded.
       v2.8.12: push per edge (actor/target), never the whole map. Replacing
       the whole node meant any device with a stale snapshot wiped follows
       added on another device - which is why follows kept "resetting". */
    if (!eq(merged.follows, remote.follows)) {
      const pf = pruneFollows(merged.follows);
      for (const a of unionKeys(pf, remote.follows)) {
        if (tombOf('users', a)) continue;
        const row = pf[a] || {}, rrow = (remote.follows || {})[a] || {};
        for (const t of unionKeys(row, rrow)) {
          if (tombOf('users', t)) continue;
          if (eq(row[t], rrow[t])) continue;
          updates['follows/' + ekey(a) + '/' + ekey(t)] = row[t] === undefined ? null : row[t];
        }
      }
    }
    /* threads - granular so concurrent chats don't clobber each other */
    for (const tid of unionKeys(merged.threads, remote.threads)) {
      if (tombOf('threads', tid)) continue;
      const m = merged.threads[tid], r = remote.threads[tid];
      if (!m) { if (r) updates['threads/' + tid] = null; continue; }
      if (!r || r.a !== m.a || r.b !== m.b || r.createdAt !== m.createdAt) { updates['threads/' + tid] = rtThread(m, me); continue; }
      if (m.you !== r.you) updates['threads/' + tid + '/readAt/' + ekey(me)] = m.you;
      for (const mid of unionKeys(m.msgs, r.msgs)) {
        const mm = m.msgs[mid], rr = r.msgs[mid];
        if (eq(mm, rr)) continue;
        updates['threads/' + tid + '/msgs/' + mid] = mm ? rtMsg(mm) : null;
      }
    }
    if (!Object.keys(updates).length) return;
    const ref = db.ref('/');
    try {
      ref.update(updates).catch((e) => { status.error = String(e && e.message || e); emitStatus(); });
    } catch (e) { status.error = String(e && e.message || e); emitStatus(); }
  }

  /* ── apply (merged remote diffs → local app state) ──────────────────── */
  function toLocalPost(p) {
    const likes = Object.keys(p.likes || {}); const likeAt = {};
    for (const k of likes) likeAt[k] = p.likes[k];
    return {
      id: p.id, author: p.author, text: p.text || '', track: p.track || null, photo: localMedia(p.photo || ''), video: localMedia(p.video || ''),
      createdAt: p.createdAt || 0, likes, likeAt, savedBy: Object.keys(p.savedBy || []),
      ...(p.statLikes != null ? { statLikes: num(p.statLikes, 0) } : {}),
      ...(p.statComments != null ? { statComments: num(p.statComments, 0) } : {}),
      comments: Object.keys(p.comments || {}).map((k) => Object.assign({ id: p.comments[k].id, author: p.comments[k].author, text: p.comments[k].text, createdAt: p.comments[k].createdAt }, p.comments[k].replyTo ? { replyTo: p.comments[k].replyTo } : {})),
    };
  }
  function toLocalThread(t) {
    const msgs = Object.keys(t.msgs || {}).map((k) => t.msgs[k]).sort((a, b) => (a.at || 0) - (b.at || 0)).map((m) => {
      const o = { id: m.id, from: m.from, at: m.at, text: m.text || '' };
      if (m.deliveredAt) o.deliveredAt = m.deliveredAt;
      if (m.seenAt) o.seenAt = m.seenAt;
      if (m.editedAt) o.editedAt = m.editedAt;
      if (m.replyTo) o.replyTo = m.replyTo;
      if (m.track) o.track = m.track;
      if (m.media) o.media = Object.assign({}, m.media, { url: localMedia(m.media.url || '') });
      if (m.postShare) o.postShare = m.postShare;
      if (m.react) o.react = m.react;
      return o;
    });
    return { id: t.id, a: t.a, b: t.b, createdAt: t.createdAt || 0, readAt: num(t.you, 0), msgs };
  }
  function applyMerged(merged, loc) {
    const me = myEmail(); const C = soc(); if (!C) return false;
    let applied = false;
    /* users */
    const userChanges = [];
    for (const k of Object.keys(merged.users)) if (!eq(merged.users[k], loc.users[k])) userChanges.push(Object.assign({ email: k }, merged.users[k]));
    const removedUsers = Object.keys(loc.users).filter((k) => !merged.users[k] && k !== me);
    if ((userChanges.length || removedUsers.length) && window.MoetifyAuth && typeof MoetifyAuth.mergeCloudUsers === 'function') {
      MoetifyAuth.mergeCloudUsers(userChanges, removedUsers, me); applied = true;
    }
    /* posts */
    if (!eq(merged.posts, loc.posts) || (baseSnap && !eq(Object.keys(loc.posts).sort(), Object.keys(merged.posts).sort()))) {
      const cur = C.posts(); const curById = {}; for (const p of cur) curById[p.id] = p;
      /* v2.8.6: drop anything admin deleted (tombstoned) from local cache too */
      const keep = cur.filter((p) => !isEmail(p.author) && !tombOf('posts', p.id));
      const next = keep.slice();
      for (const k of Object.keys(merged.posts)) {
        const m = merged.posts[k]; const existing = curById[k];
        const same = existing && loc.posts[k] && eq(m, loc.posts[k]);
        next.push(same ? existing : toLocalPost(m));
      }
      C.setPosts(next); applied = true;
    }
    /* follows */
    const localEdgeList = C.follows();
    const curFollows = localFollows(localEdgeList);
    if (!eq(merged.follows, curFollows)) {
      /* v2.8.5: localFollows now keeps non-email edges too, and mergeFollows
         preserves local-only edges in merged.follows — rebuild straight from
         merged so seed follows are neither lost nor duplicated. */
      const next = [];
      for (const a of Object.keys(merged.follows)) for (const t of Object.keys(merged.follows[a])) next.push({ actor: a, target: t, at: merged.follows[a][t] });
      C.setFollows(next); applied = true;
    }
    /* threads */
    const thMerged = merged.threads, thLoc = loc.threads;
    let thChanged = false;
    for (const k of Object.keys(thMerged)) if (!eq(thMerged[k], thLoc[k])) { C.applyThread(toLocalThread(thMerged[k]), me); thChanged = true; }
    for (const k of Object.keys(thLoc)) if (!thMerged[k]) { C.removeThread(k); thChanged = true; }
    if (thChanged) applied = true;
    return applied;
  }

  /* ── sync driver ────────────────────────────────────────────────────── */
  function schedule(why) {
    if (!started) return;
    if (why === 'local') { status.pending = Date.now(); }
    if (syncTimer) clearTimeout(syncTimer);
    /* v2.8.9: profile saves/settings used to fire a full merge+diff 90ms later
       on every toggle and keystroke-ish write. Debounce local bursts longer. */
    syncTimer = setTimeout(() => { syncTimer = null; runSync(); }, why === 'local' ? 260 : 40);
  }
  function allReady() { return ready.users && ready.posts && ready.follows && ready.threads; }
  function runSync() {
    if (!started || syncing || !allReady() || !db) { T('sync-skip', { started, syncing, ready: Object.keys(ready).filter((k) => ready[k]).join(',') }); return; }
    const me = myEmail(); if (!me) return;
    /* v3.1.4: wait for vaulted chat/post bytes to load before diffing, so an
       unresolved ref never looks like a removed photo to the merge engine. */
    if (window.MoetifyAuth && MoetifyAuth.socLoading && MoetifyAuth.socLoading() > 0) { schedule('media'); return; }
    syncing = true;
    try {
      /* v2.8.9: two passes max (apply, then push receipts/stamps). The old
         5-pass loop re-diffed every huge map five times whenever a merge
         kept reporting drift, burning seconds on the main thread. */
      for (let guard = 0; guard < 2; guard++) {
        stampReceipts(me);
        const loc = localSnapshot();
        const b = baseSnap;
        const merged = {
          users: mergeMap('users', b && b.users, loc.users, remote.users),
          posts: mergeMap('posts', b && b.posts, loc.posts, remote.posts),
          follows: mergeMap('follows', b && b.follows, loc.follows, remote.follows),
          threads: mergeMap('threads', b && b.threads, loc.threads, remote.threads),
        };
        /* a seed post or local-only thread never reaches merged, so base tracks only cloud entities */
        const applied = applyMerged(merged, loc);
        T('sync', { g: guard, keys: { u: [Object.keys(loc.users).length, Object.keys(remote.users).length, Object.keys(merged.users).length, Object.keys(b ? b.users : {}).length], p: [Object.keys(loc.posts).length, Object.keys(remote.posts).length], th: [Object.keys(loc.threads).length, Object.keys(remote.threads).length] }, applied, names: { l: loc.users[me] && loc.users[me].name, r: remote.users[me] && remote.users[me].name, m: merged.users[me] && merged.users[me].name } });
        pushMerged(merged);
        baseSnap = merged;
        if (applied) {
          status.lastSync = Date.now();
          try { if (window.Social && typeof Social.changed === 'function') Social.changed(); } catch (e) {}
          continue;   // local now reflects merged; loop re-stamps receipts & pushes stamps
        }
        break;
      }
      status.lastSync = Date.now(); status.error = '';
    } catch (e) { status.error = String(e && e.message || e); }
    syncing = false;
    emitStatus();
  }

  /* v2.8.9: raw remote trees kept so a tombstone that lands mid-session can
     re-filter every conversion immediately (admin delete reaches open apps). */
  const rawRemote = { users: null, posts: null, follows: null, threads: null, usernames: null };
  function reconvertRemote(rawKey) {
    const val = rawRemote[rawKey];
    if (rawKey === 'users') remote.users = convRemoteUsers(val);
    else if (rawKey === 'posts') remote.posts = convRemotePosts(val);
    else if (rawKey === 'follows') remote.follows = convRemoteFollows(val);
    else if (rawKey === 'threads') remote.threads = convRemoteThreads(val, myEmail());
    else if (rawKey === 'usernames') usernames = convRemoteUsernames(val);
  }
  function onTombsRemote(val) {
    try {
      const AC = window.AdminCloud;
      if (!AC || typeof AC.mergeRemoteTombs !== 'function') return;
      AC.mergeRemoteTombs(val);
    } catch (e) {}
    if (!started) return;
    ['users', 'posts', 'threads', 'usernames'].forEach((k) => { if (rawRemote[k] !== null) { try { reconvertRemote(k); } catch (e) {} } });
    schedule('remote');
  }
  function onRemote(key, val) {
    T('remote', { key, has: val != null, users: key === 'users' && val ? Object.keys(val).length : undefined, mine: key === 'users' && val ? Object.values(val).map((u) => u && u.name + '/' + u.onboarded).join('|') : undefined });
    if (!started) return;
    /* v2.9.4: permanent delete must stick. If another device re-uploads a
       tombstoned account, wipe that node again and keep it out of the merge. */
    if (key === 'users' && val && typeof val === 'object') {
      const clean = {};
      let purged = false;
      for (const rk of Object.keys(val)) {
        const raw = val[rk];
        const em = raw && typeof raw === 'object' ? emailOf(raw.email || dkey(rk)) : '';
        if (em && tombOf('users', em)) {
          purged = true;
          try { db.ref('users/' + rk).remove(); } catch (e) {}
          continue;
        }
        clean[rk] = raw;
      }
      if (purged) {
        val = clean;
        try { MoetifyAuth.purgeTombstonedUsers && MoetifyAuth.purgeTombstonedUsers(); } catch (e) {}
      }
    }
    if (key in rawRemote) rawRemote[key] = val == null ? {} : val;
    const me = myEmail();
    if (key === 'users') {
      const prevUsers = remote.users;
      const nextUsers = convRemoteUsers(val);
      remote.users = nextUsers; noteKnown('users', Object.keys(nextUsers));
      /* v2.9.0: echo of our own targeted user write - no other user changed and
         remote now equals local, so the full merge pass can be skipped. */
      const locMe = localUserOne(me);
      if (prevUsers && locMe && eq(nextUsers[me], locMe)) {
        let onlyMe = true;
        for (const k of unionKeys(prevUsers, nextUsers)) {
          if (k === me) continue;
          if (!eq(prevUsers[k], nextUsers[k])) { onlyMe = false; break; }
        }
        if (onlyMe) {
          if (baseSnap && baseSnap.users) baseSnap.users[me] = nextUsers[me];
          ready.users = true;
          T('echo-own-user', { email: me });
          return;
        }
      }
    }
    else if (key === 'posts') { remote.posts = convRemotePosts(val); noteKnown('posts', Object.keys(remote.posts)); }
    else if (key === 'follows') { remote.follows = convRemoteFollows(val); noteKnown('follows', Object.keys(remote.follows)); }
    else if (key === 'threads') { remote.threads = convRemoteThreads(val, me); noteKnown('threads', Object.keys(remote.threads)); }
    else if (key === 'usernames') usernames = convRemoteUsernames(val);
    ready[key] = key === 'usernames' ? ready.usernames : true;
    schedule('remote');
  }
  function detach() {
    for (const l of listeners) { try { l.ref.off('value', l.cb); } catch (e) {} }
    listeners = [];
    if (connectedRef && connectedCb) { try { connectedRef.off('value', connectedCb); } catch (e) {} }
    connectedRef = null; connectedCb = null;
    if (presenceRef) { try { presenceRef.onDisconnect().cancel(); presenceRef.set(false); } catch (e) {} presenceRef = null; }
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    ready.users = ready.posts = ready.follows = ready.threads = ready.usernames = false;
    remote.users = {}; remote.posts = {}; remote.follows = {}; remote.threads = {}; usernames = {};
    knownRemote.users = {}; knownRemote.posts = {}; knownRemote.follows = {}; knownRemote.threads = {};
    rawRemote.users = rawRemote.posts = rawRemote.follows = rawRemote.threads = rawRemote.usernames = null;
    baseSnap = null; online = false;
  }

  function attach() {
    detach();
    const a = fbApp(); if (!a) { status.error = 'Firebase failed to initialise'; emitStatus(); return false; }
    try { db = firebase.database(a); } catch (e) { status.error = String(e && e.message || e); emitStatus(); return false; }
    const me = myEmail();
    const mk = (path, key, conv) => {
      const ref = db.ref(path);
      const cb = (snap) => { try { onRemote(key, snap.val()); } catch (e) { status.error = String(e && e.message || e); } };
      ref.on('value', cb, (err) => { status.error = String(err && err.message || err); emitStatus(); });
      listeners.push({ ref, cb });
    };
    mk('users', 'users'); mk('posts', 'posts'); mk('follows', 'follows'); mk('threads', 'threads'); mk('usernames', 'usernames');
    /* v2.8.9: live admin tombstones — a delete made on any device reaches every
       signed-in client without waiting for an admin panel refresh */
    try {
      const tref = db.ref('admin/tombstones');
      const tcb = (snap) => { try { onTombsRemote(snap.val()); } catch (e) {} };
      tref.on('value', tcb, () => {});
      listeners.push({ ref: tref, cb: tcb });
    } catch (e) {}
    /* v3.0.0: vault bytes arrived from IndexedDB - re-run sync so photos resolve + push */
    try { window.addEventListener('moetify:media', () => { if (started) schedule('local'); }); } catch (e) {}
    /* connected flag + presence */
    try {
      connectedRef = db.ref('.info/connected');
      connectedCb = (snap) => {
        online = !!snap.val();
        if (online && started) {
          try {
            /* v2.7.4: only flip the connection flag here. LiveCloud owns
               state/chatWith/name/username on the same presence row, so the
               two writers never clobber each other. */
            presenceRef = db.ref('presence/' + ekey(me) + '/online');
            presenceRef.onDisconnect().set(false);
            presenceRef.set(true);
          } catch (e) {}
        }
        emitStatus();
      };
      connectedRef.on('value', connectedCb);
    } catch (e) {}
    return true;
  }

  function start() {
    const acct = account(); const em = myEmail();
    if (!available() || !acct || !em || low(acct.email) !== em) return;
    if (started && activeEmail === em) { schedule('remote'); return; }
    started = true; activeEmail = em;
    status.email = em; status.error = '';
    if (!attach()) { started = false; return; }
    emitStatus();
    schedule('remote');
  }
  function stop() {
    if (!started) return;
    started = false; activeEmail = '';
    detach();
    status.lastSync = 0; status.error = '';
    emitStatus();
  }

  /* v2.9.0: targeted profile push. A profile save used to schedule a full
     runSync (merge every map, diff 1.7MB of users, echo the whole /users tree
     back through mergeCloudUsers). Now only users/<me> is written when it
     actually differs from the normalized remote copy, and the echo of that
     single write is recognised in onRemote and skipped. */
  let userPushTimer = null;
  function scheduleUserPush() {
    if (!started) return;
    if (userPushTimer) clearTimeout(userPushTimer);
    userPushTimer = setTimeout(() => { userPushTimer = null; pushOwnUser(); }, 140);
  }
  function pushOwnUser() {
    if (!started || !db) return;
    const me = myEmail(); if (!me) return;
    const loc = localUserOne(me);
    if (!loc) return;
    if (eq(loc, remote.users[me])) return;
    try {
      const payload = JSON.parse(JSON.stringify(rtUser(cloudUser(loc))));
      const pending = db.ref('users/' + ekey(me)).set(payload);
      if (pending && pending.catch) pending.catch((e) => { status.error = String(e && e.message || e); emitStatus(); });
      remote.users[me] = loc;
      if (baseSnap && baseSnap.users) baseSnap.users[me] = loc;
      T('user-push', { email: me });
    } catch (e) { status.error = String(e && e.message || e); }
  }
  /* called by Social.writeDB() whenever local social data is saved */
  function onLocalChange(kind) {
    if (window.MoetifyAuth && MoetifyAuth.isSignedIn && MoetifyAuth.isSignedIn()) {
      if (!started) { const acct = account(); if (acct && low(acct.email) === myEmail()) start(); }
    }
    if (!started) return;
    if (kind === 'user') { scheduleUserPush(); return; }
    schedule('local');
  }
  function onAuthEvent(ev) {
    if (!ev || !available() || !useCloud()) return;
    if (ev.type === 'signin') {
      const acct = account();
      if (acct && low(acct.email) === low(ev.email)) start();
    } else if (ev.type === 'user') { if (started) scheduleUserPush(); }
    else if (ev.type === 'signout') { stop(); }
  }

  /* ── usernames (global claim) ───────────────────────────────────────── */
  function usernameOwner(name) {
    const h = low(name).replace(/^@/, '');
    if (h === 'mohit' && !usernames[h]) return creatorEmail();
    return h && usernames[h] ? usernames[h] : '';
  }
  function usernameTaken(name) {
    const owner = usernameOwner(name);
    return !!(owner && owner !== myEmail());
  }
  async function claimUsername(name) {
    const h = low(name).replace(/^@/, ''); if (!h) return { ok: true };
    const me = myEmail();
    /* v2.8.12: @mohit is reserved for the Owner account, nobody else. */
    if (h === 'mohit' && me !== creatorEmail()) return { ok: false, error: 'That username is reserved for the owner.' };
    try {
      const r = await fetch(CFG.databaseURL + '/usernames/' + encodeURIComponent(h) + '.json?key=' + encodeURIComponent(CFG.apiKey), { cache: 'no-store' });
      const owner = await r.json().catch(() => null);
      if (owner && emailOf(owner) !== me && !(h === 'mohit' && me === creatorEmail())) return { ok: false, error: 'That username is already taken. Try another.' };
      await fetch(CFG.databaseURL + '/usernames/' + encodeURIComponent(h) + '.json?key=' + encodeURIComponent(CFG.apiKey), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(me) });
      usernames[h] = me;
      /* release any previous handle I owned */
      const mine = Object.keys(usernames).filter((k) => usernames[k] === me && k !== h);
      for (const old of mine) { delete usernames[old]; await fetch(CFG.databaseURL + '/usernames/' + encodeURIComponent(old) + '.json?key=' + encodeURIComponent(CFG.apiKey), { method: 'DELETE' }).catch(() => {}); }
      return { ok: true };
    } catch (e) { return { ok: true }; }   // offline: local onboarding still succeeds; handle syncs on next edit
  }

  /* ── sign-out ───────────────────────────────────────────────────────── */
  async function clearSession() {
    stop();
    try {
      const auth = fbAuth(); const u = auth && auth.currentUser;
      if (u) await auth.signOut().catch(() => {});
    } catch (e) {}
    writeJSON(K_TOK, null); writeJSON(K_ACCT, null);
  }

  /* ── tier-1 token refresh for future authed calls ───────────────────── */
  async function idToken() {
    let t = tokens(); if (!t) return '';
    if (t.expiresAt && Date.now() > t.expiresAt - 60000 && t.refreshToken) {
      try {
        const j = await tokenRefresh(t.refreshToken);
        t = Object.assign({}, t, { idToken: j.id_token || t.idToken, refreshToken: j.refresh_token || t.refreshToken, expiresAt: Date.now() + num(j.expires_in, 3600) * 1000 });
        writeJSON(K_TOK, t);
      } catch (e) {}
    }
    return t.idToken || '';
  }

  /* ── boot ───────────────────────────────────────────────────────────── */
  async function boot() {
    if (!available()) return;
    /* 1) browser redirect landing (popup fallback or blocked popups) */
    let landed = null;
    try {
      const u = new URL(location.href);
      if (u.searchParams.get('link') && String(u.searchParams.get('link')).indexOf('/__/auth/callback') >= 0) landed = location.href;
    } catch (e) {}
    if (landed) {
      let scope = 'app';
      try { const saved = JSON.parse(sessionStorage.getItem(K_REDIR) || 'null'); if (saved && saved.at && Date.now() - saved.at < 10 * 60000) scope = 'app'; sessionStorage.removeItem(K_REDIR); } catch (e) {}
      const r = await completeLanding(landed);
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
      if (r && r.ok && window.MoetifyAuth && MoetifyAuth._cloudFinish) MoetifyAuth._cloudFinish(r.email, scope);
      else if (window.__moetifyAuthBoot) window.__moetifyAuthBoot(r && r.error ? r.error : '');
      return;
    }
    /* 2) native APK resumed after Chrome sign-in */
    if (nativeBridge() && started === false) {
      const acct = account();
      if (!acct) {
        const r = await nativeGoogleWait();
        if (r && r.ok && window.MoetifyAuth && MoetifyAuth._cloudFinish) MoetifyAuth._cloudFinish(r.email, 'app');
        else if (r && r.error && window.__moetifyAuthBoot) window.__moetifyAuthBoot(r.error);
      }
    }
  }

  window.MoetifyCloud = {
    available, useCloud, previewMode, authenticateGoogle, emailSignUp, emailSignIn, emailReset,
    start, stop, onLocalChange, status: () => Object.assign({}, status), onStatus(fn) { if (typeof fn === 'function') { statusSubs.add(fn); return () => statusSubs.delete(fn); } return () => {}; },
    usernameTaken, usernameOwner, claimUsername, clearSession, idToken,
    noteFollow,
    /* test hooks — local preview only (WebView debugging is enabled in the APK) */
    _forceSession(email) {
      if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
      email = low(email); writeJSON(K_ACCT, { uid: email, email, provider: 'test', at: Date.now() });
      if (window.MoetifyAuth && MoetifyAuth._cloudFinish) MoetifyAuth._cloudFinish(email, 'app');
      start();
    },
    _state: () => ({ started, syncing, online, ready: Object.assign({}, ready), remote: { users: Object.keys(remote.users).length, posts: Object.keys(remote.posts).length, follows: Object.keys(remote.follows).length, threads: Object.keys(remote.threads).length }, base: baseSnap ? { users: Object.keys(baseSnap.users).length, posts: Object.keys(baseSnap.posts).length, threads: Object.keys(baseSnap.threads).length } : null, usernames: Object.keys(usernames).length }),
    _remote: () => remote,
    /* v2.8.9: initial sign-in restore - pull just this account's user row once
       and merge it into the local store before onboarding/the app decides
       what data exists. Bounded so a dead network cannot block sign-in. */
    pullOwnProfile(email) {
      const em = low(email || myEmail()); if (!em || !available()) return Promise.resolve(false);
      const d = db || (() => { try { const a = fbApp(); return a ? firebase.database(a) : null; } catch (e) { return null; } })();
      if (!d) return Promise.resolve(false);
      return new Promise((resolve) => {
        let done = false;
        const finish = (ok) => { if (done) return; done = true; clearTimeout(tm); resolve(ok); };
        const tm = setTimeout(() => finish(false), 4500);
        try {
          d.ref('users/' + ekey(em)).once('value').then((snap) => {
            try {
              const val = snap && snap.val ? snap.val() : null;
              if (val && typeof val === 'object' && window.MoetifyAuth && typeof MoetifyAuth.mergeCloudUsers === 'function') {
                const nu = convRemoteUsers({ [ekey(em)]: Object.assign({ email: em }, val) })[em];
                if (nu) MoetifyAuth.mergeCloudUsers([nu], [], em);
                finish(true); return;
              }
            } catch (e) {}
            finish(false);
          }).catch(() => finish(false));
        } catch (e) { finish(false); }
      });
    },
    _trace: () => trace.slice(),
    _syncNow() { return new Promise((res) => { if (!started || syncing) return res(false); runSync(); res(true); }); },
    _setBase(b) { baseSnap = b; },
    _mergeMapForTest(kind, b, l, r) { return mergeMap(kind, b || {}, l || {}, r || {}); },
    _mergeFollowsForTest(b, l, r) { return mergeFollows(b || {}, l || {}, r || {}); },
    _pruneFollowsForTest(f) { return pruneFollows(f || {}); },
    _tombForTest(kind, id) { return tombOf(kind, id); },
    _eqForTest(a, b) { return eq(a, b); },
    _rtMsgForTest(m) { return rtMsg(normMsg(m)); },
    _toLocalMsgForTest(m) { return toLocalThread({ id: 'tx', a: 'a@x.dev', b: 'b@x.dev', msgs: { [m.id]: Object.assign({}, normMsg(m), { react: m.react || { '❤️': ['a@x.dev'] } }) } }).msgs[0]; },
    _localThreadForTest(t) { const msgs = Array.isArray(t.msgs) ? t.msgs : Object.keys(t.msgs || {}).map((k) => t.msgs[k]); return localThreads([Object.assign({}, t, { msgs })], myEmail())[String(t.id)]; },
    _localPostForTest(p) { return localPosts([p])[String(p.id)]; },
    _toLocalPostForTest(p) { return toLocalPost(normPost(p.id, p)); },
  };

  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => { boot().catch(() => {}); }, 350);
    if (window.MoetifyAuth && typeof MoetifyAuth.onChange === 'function') MoetifyAuth.onChange(onAuthEvent);
    /* a persisted cloud session resumes automatically on reload */
    setTimeout(() => {
      const acct = account(); const em = myEmail();
      if (acct && em && low(acct.email) === em && !started) start();
    }, 900);
  });
})();
