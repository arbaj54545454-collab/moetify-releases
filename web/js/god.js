/* ============================================================================
   MOETIFY v2.9.0 — god.js
   Admin "Login as <user>": a real session swap so the whole app runs as the
   target account (profile edit, chats, shared media, private playlists,
   notifications). A fixed red bar stays on top until Exit restores the admin.
   Keys are stashed under K_GOD; the swap survives reloads; Exit returns to
   the Admin panel with the same user inspector open.
   ============================================================================ */
(function () {
  'use strict';

  const K_SESSION = 'moetify.auth.session.v1';
  const K_USERS = 'moetify.auth.users.v1';
  const K_ACCT = 'moetify.cloud.account.v1';
  const K_TOK = 'moetify.cloud.tokens.v1';
  const K_GOD = 'moetify.god.v1';
  const K_RETURN = 'moetify.god.return.v1';
  const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const low = (s) => String(s == null ? '' : s).trim().toLowerCase();

  function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJSON(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function stash() {
    const g = readJSON(K_GOD, null);
    return g && g.admin && g.admin.session && g.target && EMAIL_RX.test(String(g.target.email || '')) ? g : null;
  }
  function active() {
    const g = stash(); if (!g) return null;
    const s = readJSON(K_SESSION, null);
    if (!s || low(s.email) !== low(g.target.email)) return null;
    return { email: low(g.target.email), name: g.target.name || '', username: g.target.username || '', at: g.at || 0, by: (g.admin.session && g.admin.session.email) || '' };
  }

  /* the target must exist in the local account store and be onboarded, or the
     app's onboarding gate would interrupt the god session */
  function ensureTargetRecord(target) {
    const db = readJSON(K_USERS, {}) || {};
    const key = low(target.email);
    let cur = null;
    for (const k of Object.keys(db)) {
      const u = db[k];
      if (u && (low(u.email || k) === key || low(u.id) === key)) { cur = u; break; }
    }
    if (!cur) {
      cur = {
        id: key, email: key, name: target.name || key.split('@')[0], username: target.username || '',
        bio: target.bio || '', location: target.location || '', link: target.link || '', pronouns: target.pronouns || '',
        avatar: target.avatar || '', avatarPreset: Number.isInteger(target.avatarPreset) ? target.avatarPreset : 0,
        cover: target.cover || 'g1', coverImg: target.coverImg || '', premiumBanner: target.premiumBanner || '',
        privateAccount: !!target.privateAccount, hideStatus: false, showPlaylists: true,
        verified: !!target.verified, owner: !!target.owner, developer: !!target.developer,
        provider: 'god', createdAt: Number(target.createdAt) || Date.now(), onboarded: true,
      };
      db[key] = cur;
      writeJSON(K_USERS, db);
      return cur;
    }
    /* never let a half-written record trip the onboarding gate */
    let fix = false;
    if (cur.onboarded !== true) { cur.onboarded = true; fix = true; }
    if (!String(cur.name || '').trim() && target.name) { cur.name = target.name; fix = true; }
    if (fix) { db[key] = cur; writeJSON(K_USERS, db); }
    return cur;
  }

  function enter(email, info) {
    const em = low(email);
    if (!EMAIL_RX.test(em)) throw new Error('Invalid account');
    const cur = active();
    if (cur && cur.email === em) return true;
    let prev = stash();
    /* entering another account from inside god mode keeps the ORIGINAL admin stash */
    if (!prev) {
      prev = {
        admin: {
          session: readJSON(K_SESSION, null),
          acct: readJSON(K_ACCT, null),
          tok: readJSON(K_TOK, null),
        },
        target: null,
        at: Date.now(),
      };
    }
    const src = info || {};
    prev.target = {
      email: em, name: String(src.name || ''), username: String(src.username || ''),
      bio: src.bio || '', location: src.location || '', link: src.link || '', pronouns: src.pronouns || '',
      avatar: src.avatar || '', avatarPreset: src.avatarPreset, cover: src.cover || '', coverImg: src.coverImg || '',
      premiumBanner: src.premiumBanner || '', privateAccount: !!src.privateAccount,
      verified: !!src.verified, owner: !!src.owner, developer: !!src.developer, createdAt: src.createdAt || 0,
    };
    const u = ensureTargetRecord(prev.target);
    prev.target.name = u.name || prev.target.name;
    prev.target.username = u.username || prev.target.username;
    prev.at = Date.now();

    writeJSON(K_GOD, prev);
    writeJSON(K_SESSION, { email: em, name: u.name || u.username || em.split('@')[0], provider: 'god', at: Date.now(), remember: true });
    writeJSON(K_ACCT, { uid: em, email: em, provider: 'god', at: Date.now() });
    writeJSON(K_TOK, null);
    try { writeJSON(K_RETURN, null); } catch (e) {}
    /* drop the per-session route memory so the target lands on a clean Home */
    try { sessionStorage.removeItem('moetify.god.booted'); } catch (e) {}
    location.reload();
    return true;
  }

  function exit() {
    const g = stash();
    if (!g) { try { localStorage.removeItem(K_GOD); } catch (e) {} location.reload(); return; }
    const email = low(g.target.email);
    let adminSession = g.admin.session, adminAcct = g.admin.acct, adminTok = g.admin.tok;
    if (adminSession && EMAIL_RX.test(String(adminSession.email || ''))) {
      writeJSON(K_SESSION, adminSession);
      writeJSON(K_ACCT, adminAcct || { uid: low(adminSession.email), email: low(adminSession.email), provider: 'google', at: Date.now() });
      if (adminTok) writeJSON(K_TOK, adminTok); else writeJSON(K_TOK, null);
    } else {
      /* no admin session was stashed (should never happen) - drop the swap only */
      writeJSON(K_SESSION, null); writeJSON(K_ACCT, null); writeJSON(K_TOK, null);
    }
    writeJSON(K_GOD, null);
    writeJSON(K_RETURN, { email, name: g.target.name || '', at: Date.now() });
    location.reload();
  }

  /* ── the red bar ─────────────────────────────────────────────────────── */
  function barHtml(g) {
    return `<span class="gdot" aria-hidden="true"></span>
      <span class="gmeta"><span class="gk">God mode · viewing as</span>
        <span class="gn">${esc(g.name || g.email)}<em>@${esc(g.username || g.email.split('@')[0])}</em></span></span>
      <button class="gbtn opt" type="button" data-god-admin>Admin</button>
      <button class="gbtn exit" type="button" data-god-exit>Exit</button>`;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function mountBar(g) {
    if (!document.body) return;
    document.documentElement.classList.add('god-on');
    let bar = document.getElementById('godbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'godbar';
      bar.setAttribute('role', 'status');
      bar.setAttribute('aria-label', 'God mode active');
      document.body.appendChild(bar);
    }
    bar.innerHTML = barHtml(g);
    bar.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      e.preventDefault();
      if (t.hasAttribute('data-god-exit')) {
        try { if (window.Admin && Admin.currentTrack) {} } catch (e2) {}
        exit();
      } else if (t.hasAttribute('data-god-admin')) {
        try {
          document.body.classList.remove('s2-open');
          if (document.documentElement) document.documentElement.classList.remove('s2-open');
          if (window.Social && Social.S && Social.S.open && Social.close) { try { Social.close(true); } catch (e2) {} }
          if (window.App && App.goto) App.goto('admin', { force: true });
        } catch (e2) {}
      }
    });
  }

  /* ── boot: show the bar, or return to the admin inspector after Exit ─── */
  function bootReturn() {
    const r = readJSON(K_RETURN, null);
    if (!r || !r.email) return;
    let tries = 0;
    const iv = setInterval(() => {
      tries++;
      const unlocked = !!(window.Admin && Admin.isUnlocked && Admin.isUnlocked());
      const app = window.App && App.goto;
      if (!unlocked || !app) { if (tries > 40) { clearInterval(iv); writeJSON(K_RETURN, null); } return; }
      const admPageReady = document.getElementById('adm-page') || (window.AdminUI && window.AdminUI.S && window.AdminUI.S.mounted);
      if (!admPageReady) { try { App.goto('admin', { force: true }); } catch (e) {} return; }
      clearInterval(iv);
      setTimeout(() => {
        try { if (window.AdminUI && AdminUI.openUser) AdminUI.openUser(r.email); } catch (e) {}
        writeJSON(K_RETURN, null);
      }, 260);
    }, 180);
    setTimeout(() => { if (tries > 0) { try { clearInterval(iv); } catch (e) {} } }, 9000);
  }

  function boot() {
    const g = active();
    if (g) {
      mountBar(g);
      /* the Admin tab nav button is only injected after unlock refreshes - it already persists */
      try { if (window.Admin && Admin.refreshNav) Admin.refreshNav(); } catch (e) {}
      return;
    }
    /* a stale K_GOD without a matching session means the swap was broken - restore admin */
    const stale = stash();
    if (stale) {
      const s = readJSON(K_SESSION, null);
      if (!s || low(s.email) !== low((readJSON(K_GOD, {}) || {}).target?.email || '')) {
        try { exit(); } catch (e) {}
      }
    }
    bootReturn();
  }

  window.MoetifyGod = { enter, exit, active, stash };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
