/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/api.js — plain-JS Agora client (REST + session)
   Talks to a self-hosted Agora server at /v7/:projectId/*. No SDK, no React.
   Contract pinned to agora-oss-org/agora-server@aa54b79 (docs/MANIFEST.md).
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const SESSION_KEY = 'moetify.social.session';
  const API_TIMEOUT = 20000;

  /* ── tiny event bus ─────────────────────────────────────────────────── */
  const subs = {};
  function on(evt, fn) {
    (subs[evt] = subs[evt] || []).push(fn);
    return () => { const a = subs[evt]; if (!a) return; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
  }
  function emit(evt, data) {
    (subs[evt] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error('[social]', e); } });
    (subs['*'] || []).slice().forEach((fn) => { try { fn(evt, data); } catch (e) {} });
  }

  /* ── localStorage helpers ───────────────────────────────────────────── */
  function lsGet(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw == null ? fallback : JSON.parse(raw); } catch (e) { return fallback; }
  }
  function lsSet(key, val) {
    try { if (val == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  /* ── errors ─────────────────────────────────────────────────────────── */
  class SocialApiError extends Error {
    constructor(status, code, message, field) {
      super(message || ('Request failed (' + status + ')'));
      this.name = 'SocialApiError';
      this.status = status || 0;
      this.code = code || '';
      this.field = field || '';
    }
  }
  function toMessage(data, status) {
    if (data && typeof data === 'object') {
      return data.error || data.message || data.code || ('Request failed (' + status + ')');
    }
    return 'Request failed (' + status + ')';
  }

  /* ── session ────────────────────────────────────────────────────────── */
  let session = lsGet(SESSION_KEY, null);
  if (!session || typeof session !== 'object' || !session.refreshToken) session = null;

  function setSession(next, reason) {
    const had = !!session;
    session = next && next.refreshToken ? {
      accessToken: next.accessToken || '',
      refreshToken: next.refreshToken || '',
      user: next.user || null,
    } : null;
    lsSet(SESSION_KEY, session);
    if (reason) emit('session', { session, reason, had });
  }

  let refreshing = null;
  async function refresh() {
    if (!session || !session.refreshToken) throw new SocialApiError(401, 'auth/no-session', 'Not signed in');
    if (refreshing) return refreshing;
    const token = session.refreshToken;
    refreshing = (async () => {
      try {
        const data = await rawFetch('POST', '/auth/request-new-access-token', {
          body: { refreshToken: token }, auth: false, timeout: API_TIMEOUT,
        });
        if (!data || !data.accessToken || !data.refreshToken) {
          throw new SocialApiError(401, 'auth/bad-refresh', 'Session refresh failed');
        }
        setSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user || session.user }, 'refresh');
        return session;
      } catch (e) {
        /* a rejected refresh token means the session is gone — drop it so the UI shows sign-in */
        if (e && (e.status === 401 || e.status === 403 || e.status === 400)) {
          setSession(null, 'expired');
        }
        throw e;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  /* ── fetch ──────────────────────────────────────────────────────────── */
  function buildUrl(path, query) {
    const base = SocialConfig.restBase();
    if (!base) throw new SocialApiError(0, 'social/not-configured', 'Social server is not configured yet');
    let url = base + path;
    if (query && typeof query === 'object') {
      const qs = new URLSearchParams();
      Object.keys(query).forEach((k) => {
        const v = query[k];
        if (v === undefined || v === null || v === '') return;
        qs.append(k, String(v));
      });
      const s = qs.toString();
      if (s) url += '?' + s;
    }
    return url;
  }

  function rawFetch(method, path, opts) {
    const o = opts || {};
    const url = buildUrl(path, o.query);
    const headers = Object.assign({ Accept: 'application/json' }, o.headers || {});
    let body;
    if (o.form) {
      body = o.form;
    } else if (o.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(o.body);
    }
    return new Promise((resolve, reject) => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, o.timeout || API_TIMEOUT) : 0;
      const cleanup = () => clearTimeout(timer);
      fetch(url, { method, headers, body, signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' })
        .then(async (res) => {
          const text = await res.text();
          let data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
          cleanup();
          if (!res.ok) {
            const code = (data && data.code) || ('http/' + res.status);
            const err = new SocialApiError(res.status, code, toMessage(data, res.status), data && data.field);
            if (data && typeof data === 'object') err.body = data;
            return reject(err);
          }
          resolve(data);
        })
        .catch((e) => {
          cleanup();
          if (e && e.name === 'AbortError') return reject(new SocialApiError(0, 'network/timeout', 'The social server took too long to answer'));
          if (e instanceof SocialApiError) return reject(e);
          return reject(new SocialApiError(0, 'network/failed', 'Cannot reach the social server. Check your connection and the server URL.'));
        });
    });
  }

  async function call(method, path, opts) {
    const o = opts || {};
    const auth = o.auth !== false;
    if (auth && session && session.accessToken) {
      o.headers = Object.assign({}, o.headers || {}, { Authorization: 'Bearer ' + session.accessToken });
    }
    try {
      return await rawFetch(method, path, o);
    } catch (e) {
      if (auth && session && e && e.status === 401 && o.retry !== false) {
        try {
          await refresh();
        } catch (e2) {
          throw e2;
        }
        const o2 = Object.assign({}, o, { headers: Object.assign({}, o.headers || {}, { Authorization: 'Bearer ' + session.accessToken }), retry: false });
        return rawFetch(method, path, o2);
      }
      throw e;
    }
  }

  /* ── auth flows ─────────────────────────────────────────────────────── */
  async function signIn(email, password) {
    const data = await rawFetch('POST', '/auth/sign-in', { body: { email: String(email || '').trim(), password: String(password || '') }, auth: false });
    if (!data || !data.accessToken) throw new SocialApiError(500, 'auth/bad-response', 'Sign-in did not return a session');
    setSession(data, 'sign-in');
    return data.user;
  }

  async function signUp(input) {
    const b = input || {};
    const body = { email: String(b.email || '').trim(), password: String(b.password || '') };
    if (b.name) body.name = String(b.name).trim();
    if (b.username) body.username = String(b.username).trim().toLowerCase();
    const data = await rawFetch('POST', '/auth/sign-up', { body, auth: false });
    if (data && data.status === 'confirmation_required') return { confirmationRequired: true, email: data.email || body.email };
    if (!data || !data.accessToken) throw new SocialApiError(500, 'auth/bad-response', 'Sign-up did not return a session');
    setSession(data, 'sign-up');
    return { confirmationRequired: false, user: data.user };
  }

  async function signOut() {
    const rt = session && session.refreshToken;
    const at = session && session.accessToken;
    setSession(null, 'sign-out');
    try {
      await rawFetch('POST', '/auth/sign-out', {
        body: rt ? { refreshToken: rt } : {},
        auth: false,
        headers: at ? { Authorization: 'Bearer ' + at } : {},
        timeout: 6000,
      });
    } catch (e) { /* signing out locally is what matters; the server call is best-effort */ }
  }

  async function requestOAuth(provider, redirectAfterAuth) {
    const target = redirectAfterAuth || SocialConfig.redirectUri();
    const data = await call('POST', '/oauth/authorize', {
      auth: false,
      body: { provider: provider || 'google', redirectAfterAuth: target },
    });
    const url = (data && (data.authorizationUrl || data.url)) || '';
    if (!url) throw new SocialApiError(500, 'oauth/no-url', 'The social server did not return a Google sign-in URL');
    return url;
  }

  /** Reads an OAuth return URL (fragment #accessToken=… or ?error=…). */
  function parseAuthCallback(rawUrl) {
    const out = { accessToken: '', refreshToken: '', error: '', errorDescription: '' };
    if (!rawUrl) return out;
    let u;
    try { u = new URL(String(rawUrl)); } catch (e) { return out; }
    const frag = new URLSearchParams(String(u.hash || '').replace(/^#/, ''));
    const q = u.searchParams;
    out.accessToken = frag.get('accessToken') || q.get('accessToken') || '';
    out.refreshToken = frag.get('refreshToken') || q.get('refreshToken') || '';
    out.error = q.get('error') || frag.get('error') || '';
    out.errorDescription = q.get('error_description') || frag.get('error_description') || '';
    return out;
  }

  /** Exchanges the OAuth-issued tokens for a full session (user object included). */
  async function completeOAuth(rawUrl) {
    const p = parseAuthCallback(rawUrl);
    if (p.error) {
      const err = new SocialApiError(400, 'oauth/' + p.error, p.errorDescription || ('Google sign-in failed: ' + p.error));
      emit('oauth-error', err);
      return { ok: false, error: err };
    }
    if (!p.accessToken || !p.refreshToken) return { ok: false, error: null };
    setSession({ accessToken: p.accessToken, refreshToken: p.refreshToken, user: null }, 'oauth-pending');
    try {
      const s = await refresh();
      return { ok: true, user: s.user };
    } catch (e) {
      return { ok: false, error: e };
    }
  }

  function getSession() { return session; }
  function getUser() { return session && session.user ? session.user : null; }
  function isSignedIn() { return !!(session && session.accessToken && session.refreshToken); }

  /** Update only the cached user object (used after PATCH /users/:id, which returns a public User). */
  function setUser(user) {
    if (!session) return;
    session = Object.assign({}, session, { user: user || null });
    lsSet(SESSION_KEY, session);
  }

  /** Install a complete session returned outside the normal sign-in calls (local dev accounts). */
  function adoptSession(next, reason) {
    if (!next || !next.accessToken || !next.refreshToken) throw new SocialApiError(500, 'auth/bad-response', 'Sign-in did not return a session');
    setSession(next, reason || 'sign-in');
    return next.user;
  }

  window.SocialAPI = {
    on, emit,
    SocialApiError,
    call,
    get: (path, query, opts) => call('GET', path, Object.assign({ query }, opts || {})),
    post: (path, body, opts) => call('POST', path, Object.assign({ body }, opts || {})),
    patch: (path, body, opts) => call('PATCH', path, Object.assign({ body }, opts || {})),
    del: (path, opts) => call('DELETE', path, Object.assign({}, opts || {})),
    postForm: (path, form, opts) => call('POST', path, Object.assign({ form }, opts || {})),
    signIn, signUp, signOut, refresh, requestOAuth, parseAuthCallback, completeOAuth,
    getSession, getUser, isSignedIn, setUser, adoptSession,
  };
})();
