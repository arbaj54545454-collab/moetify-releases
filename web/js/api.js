/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · api.js — data layer
   In the Android app everything runs on the device itself (device.js):
   catalogue, stream resolution, lyrics, podcasts. When the page is
   served over HTTP by the optional desktop engine (dev/preview), the
   same /api/* contract is fulfilled over the network instead.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const DEVICE = (typeof window.Device !== 'undefined' && window.Device && window.Device.active) ? window.Device : null;
  const NATIVE = !!(DEVICE && typeof DEVICE.call === 'function');

  const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
  const DEFAULT = isHttp ? location.origin : 'http://127.0.0.1:8765';

  function normalizeBase(raw) {
    let v = String(raw || '').trim();
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
    return v.replace(/\/+$/, '');
  }

  const API = {
    native: NATIVE,
    base: NATIVE ? 'on-device' : (normalizeBase(localStorage.getItem('moetify.engine')) || DEFAULT),
    token: NATIVE ? '' : (localStorage.getItem('moetify.token') || ''),
    online: NATIVE,
    lastPing: NATIVE ? Date.now() : 0,

    setBase(u) {
      if (NATIVE) return;
      this.base = normalizeBase(u) || DEFAULT;
      localStorage.setItem('moetify.engine', this.base);
    },
    setToken(t) {
      if (NATIVE) return;
      this.token = String(t || '').trim();
      localStorage.setItem('moetify.token', this.token);
    },

    url(path, params) {
      if (NATIVE) {
        if (path === '/api/audio') {
          try { return DEVICE.audioUrl(params || {}); } catch (e) { return ''; }
        }
        if (path === '/api/img') return (params && params.url) || '';
      }
      const qs = [];
      if (params) {
        for (const k in params) {
          const v = params[k];
          if (v === undefined || v === null || v === '') continue;
          qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
        }
      }
      if (this.token) qs.push('token=' + encodeURIComponent(this.token));
      return this.base + path + (qs.length ? '?' + qs.join('&') : '');
    },

    /* v2.8.13: singleflight for read-only catalogue endpoints - identical
       calls that overlap in time (Home + Discover prefetch, double taps,
       two rails sharing a seed) share one engine round trip. */
    _inflight: {},
    _shareable: {
      '/api/home': 1, '/api/trending': 1, '/api/viral': 1, '/api/taste': 1, '/api/palette': 1,
      '/api/moods': 1, '/api/charts': 1, '/api/explore': 1, '/api/world': 1, '/api/mood-playlists': 1, '/api/search': 1,
    },
    async request(path, params, opts) {
      const o = opts || {};
      if (!this._shareable[path] || o.share === false) return this._request(path, params, opts);
      let k;
      try { k = path + '|' + JSON.stringify(params || null); } catch (e) { k = ''; }
      if (!k) return this._request(path, params, opts);
      const table = this._inflight;
      if (table[k]) return table[k];
      const p = this._request(path, params, opts);
      table[k] = p;
      const done = () => { if (table[k] === p) delete table[k]; };
      p.then(done, done);
      return p;
    },

    async _request(path, params, opts) {
      const o = opts || {};

      /* ── on-device engine ─────────────────────────────────────── */
      if (NATIVE) {
        const limit = (o.timeout || 25000) + 2500;
        let timer;
        try {
          const data = await Promise.race([
            DEVICE.call(path, params || {}),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Request timed out')), limit); }),
          ]);
          clearTimeout(timer);
          /* v2.5.2: any answered call proves the content network is alive.
             Never mark the app offline from a single timed-out or errored
             content request — one slow catalogue lookup is not "no internet". */
          if (data && typeof data === 'object') {
            if (!o.track && path !== '/api/health' && path !== '/api/ping' && !data.error) { this.online = true; this._netFails = 0; }
          }
          return data;
        } catch (e) {
          clearTimeout(timer);
          const msg = (e && e.message) || 'Request failed';
          throw new Error(msg);
        }
      }

      /* ── optional desktop engine (served over HTTP) ───────────── */
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), o.timeout || 25000);
      try {
        const res = await fetch(this.url(path, params), { signal: ctrl.signal, headers: { 'Accept': 'application/json' } });
        if (res.status === 401 || res.status === 403) {
          const err = new Error('This engine is locked — enter the access token in Settings.');
          err.code = 'locked';
          throw err;
        }
        const text = await res.text();
        let data;
        try { data = text ? JSON.parse(text) : {}; } catch (e) { throw new Error('Bad response from engine'); }
        if (!res.ok) throw new Error(data && data.error ? data.error : ('Engine error ' + res.status));
        this.online = true;
        return data;
      } catch (e) {
        if (e && e.name === 'AbortError') throw new Error('Engine timed out');
        throw e;
      } finally {
        clearTimeout(timer);
      }
    },

    get(path, params, opts) { return this.request(path, params, opts); },

    _netFails: 0,
    async ping(timeout) {
      try {
        const d = await this.request('/api/health', null, { timeout: timeout || 4000 });
        const ok = !!(d && d.ok);
        if (ok) { this._netFails = 0; this.online = true; }
        /* v2.7.2: one slow or empty ping never flips the app offline */
        else if (++this._netFails >= 2) this.online = false;
        this.lastPing = Date.now();
        return d;
      } catch (e) {
        if (++this._netFails >= 2) this.online = false;
        return null;
      }
    },

    /* v2.5.2: real internet reachability probe. Used by the 30s heartbeat and
       when the app comes back to the foreground. A content request error no
       longer flips the offline flag; only the OS signal or this probe does. */
    async probeNet(timeout) {
      let ok = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) ok = false;
        else if (NATIVE) {
          const d = await this.request('/api/ping', null, { timeout: timeout || 4500 });
          ok = !!(d && d.ok);
        } else {
          const d = await this.request('/api/health', null, { timeout: timeout || 4500 });
          ok = !!(d && d.ok);
        }
      } catch (e) { ok = false; }
      /* v2.7.2: require two consecutive failures before declaring offline —
         a single dropped probe on a flaky cell hand-off is not "no internet". */
      if (ok) { this._netFails = 0; this.online = true; }
      else {
        this._netFails = (this._netFails || 0) + 1;
        if (this._netFails >= 2) this.online = false;
        else ok = this.online !== false;
      }
      this.lastPing = Date.now();
      return ok;
    },
  };

  window.API = API;
})();
