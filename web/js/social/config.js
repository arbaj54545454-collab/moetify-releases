/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/config.js — public Agora client settings
   Only public values live here: base URL, project id, Google client id.
   No secrets. The App Certificate / service keys stay on the server.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  function normBase(raw) {
    return String(raw || '').trim().replace(/\/+$/, '');
  }
  function cleanProject(raw) {
    const v = String(raw || '').trim();
    /* project ids are UUIDs on Agora; anything else is a typo */
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : '';
  }

  const SocialConfig = {
    get() {
      const apiBase = normBase(L.pref('socialApiBase'));
      const projectId = cleanProject(L.pref('socialProjectId'));
      const googleClientId = String(L.pref('socialGoogleClientId') || '').trim();
      return { apiBase, projectId, googleClientId };
    },
    set(patch) {
      const p = patch || {};
      if (p.apiBase !== undefined) L.pref('socialApiBase', normBase(p.apiBase));
      if (p.projectId !== undefined) L.pref('socialProjectId', String(p.projectId || '').trim());
      if (p.googleClientId !== undefined) L.pref('socialGoogleClientId', String(p.googleClientId || '').trim());
    },
    isConfigured() {
      const c = this.get();
      return !!(c.apiBase && c.projectId);
    },
    /** /v7/:projectId — every REST path hangs off this */
    restBase() {
      const c = this.get();
      return c.apiBase && c.projectId ? c.apiBase + '/v7/' + c.projectId : '';
    },
    socketUrl() {
      return this.get().apiBase;
    },
    isNative() {
      try { return !!(window.MoetifyNative && (window.MoetifyNative.openExternal || window.MoetifyNative.info)); } catch (e) { return false; }
    },
    /** Where Agora sends the browser after Google sign-in. */
    redirectUri() {
      if (this.isNative()) return 'mootify://auth-callback';
      try {
        const u = new URL(location.href);
        /* keep preview query flags (?device=1&film=0) but drop any stale hash */
        return u.origin + u.pathname + (u.pathname.endsWith('/') ? '' : '/') + u.search;
      } catch (e) { return 'http://127.0.0.1:8765/'; }
    },
  };

  window.SocialConfig = SocialConfig;
})();
