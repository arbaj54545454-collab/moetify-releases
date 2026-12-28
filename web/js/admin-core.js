/* ══════════════════════════════════════════════════════════════════════════
   MOETIFY · admin-core.js — hidden admin brain (no UI panels here)
   ──────────────────────────────────────────────────────────────────────────
   What lives in this file:
     · the Settings 🖤 easter egg tap counter (10 taps → passcode)
     · the "coolright" check, unlock persistence, lock/hide
     · small WebAudio sounds + haptics for the easter egg
     · the admin nav button injected just left of the MOETIFY AI button
     · user decoration (admin badges / follower boost / profile edits)
     · sign-in / posting / commenting restrictions
     · maintenance overlay, feature-flag guards, Home featured banner
     · the heartbeat that tells the dashboard who is listening right now
     · the live popup runtime (rate / report / poll / announcement)
   The admin panel screens live in admin.js. Shared cloud I/O lives in
   admin-cloud.js. Keep this file logic-only so every screen stays portable.
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const C = () => window.AdminCloud;
  const K_UNLOCK = 'moetify.admin.unlocked.v1';
  const K_POP_SEEN = 'moetify.admin.popSeen.v1';
  const K_POP_QUEUE = 'moetify.admin.popQueue.v1';
  /* ⚠ BEGINNER NOTE
     The passcode below is the one from the spec. It is checked on the device,
     which is fine for personal testing. Before shipping publicly, move the
     check to a backend / Firebase Rules so people cannot read it in the JS. */
  const ADMIN_CODE = 'coolright';
  const BADGE_SET = ['verified', 'owner', 'developer', 'pink', 'vip', 'creator', 'staff', 'founding', 'og'];
  const SESSION_START = Date.now();

  const state = {
    overlayTimer: 0, lastTrackId: '', lastPlayAt: 0, heartBound: null,
    popupShowing: false, lastPopupShown: 0, lastInboxAt: 0, heartbeatTimer: 0,
    maintEl: null, passEl: null, popEl: null, guardsInstalled: false,
  };

  /* ── tiny audio engine (soft sine blips; lazily unlocked on first tap) ── */
  let ac = null;
  function audio() {
    try {
      if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ac = new AC(); }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    } catch (e) { return null; }
  }
  function blip(freq, dur, gain, type, delay) {
    const a = audio(); if (!a) return;
    try {
      const t0 = a.currentTime + (delay || 0);
      const o = a.createOscillator(); const g = a.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain || 0.045, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + (dur || 0.1));
      o.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + (dur || 0.1) + 0.02);
    } catch (e) {}
  }
  const Sound = {
    tap(step) { blip(440 + Math.min(9, step) * 38, 0.085, 0.04, 'sine'); },
    open() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => blip(f, 0.22, 0.05, 'sine', i * 0.075)); },
    error() { blip(196, 0.13, 0.055, 'triangle'); blip(146.8, 0.18, 0.05, 'triangle', 0.1); },
    pop() { blip(587.3, 0.12, 0.045, 'sine'); blip(880, 0.2, 0.04, 'sine', 0.085); },
  };
  function vibe(ms) { try { if (window.UI && UI.haptic) UI.haptic(ms); else if (window.U && U.haptic) U.haptic(ms); } catch (e) {} }

  /* ── unlock state ──────────────────────────────────────────────────── */
  function isUnlocked() { try { return localStorage.getItem(K_UNLOCK) === '1'; } catch (e) { return false; } }
  function setUnlocked(on) {
    try { if (on) localStorage.setItem(K_UNLOCK, '1'); else localStorage.removeItem(K_UNLOCK); } catch (e) {}
    refreshNav();
    if (on) Sound.open();
  }
  function unlock(code) {
    const ok = String(code == null ? '' : code).trim().toLowerCase() === ADMIN_CODE;
    if (!ok) { Sound.error(); return false; }
    setUnlocked(true);
    return true;
  }
  function lock() {
    try { localStorage.removeItem(K_UNLOCK); } catch (e) {}
    if (state.passEl) closePasscode();
    refreshNav();
    try { if (window.App && (App.tab === 'admin' || App._pendingTab === 'admin')) App.goto('home', { force: true }); } catch (e) {}
    if (window.App && App.tab === 'admin') { try { document.querySelector('#tabbar .tab[data-tab="home"]').click(); } catch (e) {} }
    try { UI.toast('Admin panel hidden', 'lock'); } catch (e) {}
  }
  function myLabel() {
    try {
      const u = (window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user()) || null;
      if (u && (u.name || u.username || u.email)) return String(u.name || u.username || u.email);
    } catch (e) {}
    return 'Owner';
  }

  /* ── Settings 🖤 easter egg ────────────────────────────────────────── */
  /* Called from sheets.js after the Settings sheet has painted. Binds one
     little heart button at the bottom of the sheet. Tap state is local to
     this binding, so closing Settings (DOM removed) resets it automatically. */
  function bindSettings(body) {
    if (!body) return;
    const btn = body.querySelector('[data-adm-heart]');
    if (!btn) return;
    let count = 0, lastTap = 0, busy = false;
    function armReset() {
      clearTimeout(state.overlayTimer);
      state.overlayTimer = setTimeout(() => { count = 0; }, 2550);
    }
    function doTap(ev) {
      if (ev) { try { ev.preventDefault(); } catch (e) {} }
      const now = Date.now();
      if (now - lastTap > 2500) count = 0;      // paused > 2.5s → restart count
      lastTap = now;
      count += 1;
      armReset();
      /* pulse animation: restart the CSS animation every tap */
      btn.classList.remove('pulse'); void btn.offsetWidth; btn.classList.add('pulse');
      Sound.tap(count); vibe(8);
      if (count >= 10 && !busy) {
        count = 0; busy = true;
        clearTimeout(state.overlayTimer);
        /* special reveal: flip the heart solid + glow, then open either the
           panel (already unlocked) or the passcode dialog */
        btn.style.filter = 'none'; btn.style.opacity = '1';
        btn.classList.add('unlocked-burst');
        Sound.open(); vibe(24);
        setTimeout(() => { busy = false; }, 450);
        setTimeout(() => {
          if (isUnlocked()) {
            closePasscode();
            try { UI.closeSheet && UI.closeSheet(); } catch (e) {}
            try { if (window.App) App.goto('admin', { force: true }); } catch (e) {}
            nudgePendingAdmin();
          } else {
            openPasscode();
          }
        }, 260);
      }
    }
    btn.addEventListener('click', doTap);
  }

  /* ── passcode modal ────────────────────────────────────────────────── */
  function ensurePasscode() {
    if (state.passEl) return state.passEl;
    const el = document.createElement('div');
    el.className = 'adm-overlay adm-pass-back';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="adm-pass" role="dialog" aria-modal="true" aria-label="Admin access">
      <div class="adm-pass-ico" aria-hidden="true">🖤</div>
      <h3>Admin access</h3>
      <p>This corner is invite-only. Enter the access code to continue.</p>
      <input id="adm-pass-input" type="password" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Access code" aria-label="Access code">
      <div class="adm-pass-err" id="adm-pass-err"></div>
      <div class="adm-pass-actions">
        <button class="adm-btn ghost" type="button" data-adm-pass-cancel>Not now</button>
        <button class="adm-btn primary" type="button" data-adm-pass-submit>Unlock</button>
      </div>
    </div>`;
    document.body.appendChild(el);
    const input = el.querySelector('#adm-pass-input');
    const err = el.querySelector('#adm-pass-err');
    const card = el.querySelector('.adm-pass');
    function submit() {
      const val = input.value;
      if (!val) { input.focus(); return; }
      if (String(val).trim().toLowerCase() === ADMIN_CODE) {
        el.classList.remove('open'); el.setAttribute('aria-hidden', 'true');
        input.value = ''; err.textContent = '';
        setUnlocked(true);
        try { UI.closeSheet && UI.closeSheet(); } catch (e) {}
        try { UI.toast('New admin option is opened', 'check'); } catch (e) {}
        Sound.open(); vibe(26);
        setTimeout(() => {
          try { if (window.App) App.goto('admin', { force: true }); } catch (e) {}
          nudgePendingAdmin();
          window.dispatchEvent(new CustomEvent('moetify:admin-unlocked'));
        }, 380);
      } else {
        Sound.error(); vibe([12, 40, 12]);
        err.textContent = 'That code is not right. Try again.';
        input.value = '';
        card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
        input.focus();
      }
    }
    el.querySelector('[data-adm-pass-submit]').addEventListener('click', submit);
    el.querySelector('[data-adm-pass-cancel]').addEventListener('click', closePasscode);
    el.addEventListener('click', (e) => { if (e.target === el) closePasscode(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    state.passEl = el;
    return el;
  }
  function openPasscode() {
    const el = ensurePasscode();
    el.classList.add('open'); el.setAttribute('aria-hidden', 'false');
    Sound.pop();
    setTimeout(() => { try { el.querySelector('#adm-pass-input').focus(); } catch (e) {} }, 120);
  }
  function closePasscode() {
    if (!state.passEl) return;
    state.passEl.classList.remove('open'); state.passEl.setAttribute('aria-hidden', 'true');
  }
  /* if App.goto('admin') ran before the admin tab registered, replay it */
  function nudgePendingAdmin() {
    if (!isUnlocked()) return;
    if ((window.App && App.tab !== 'admin') && state.wantAdmin) {
      state.wantAdmin = false;
      try { App.goto('admin', { force: true }); } catch (e) {}
    }
  }

  /* ── admin nav button (left of the MOETIFY AI button) ──────────────── */
  function refreshNav() {
    document.querySelectorAll('.top-actions').forEach((box) => {
      const ai = box.querySelector('.ai-btn') || box.querySelector('[data-act="open-ai"]');
      if (!ai) return;
      let btn = box.querySelector('.admin-nav-btn');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'icon-btn tap admin-nav-btn';
        btn.setAttribute('data-act', 'open-admin');
        btn.setAttribute('aria-label', 'Admin panel');
        btn.title = 'Admin panel';
        btn.innerHTML = '<span class="adm-heart-glyph" aria-hidden="true">🖤</span>';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          if (!isUnlocked()) return;
          Sound.tap(4); vibe(8);
          try { if (window.App) App.goto('admin'); } catch (err) {}
        });
        box.insertBefore(btn, ai);          // immediately to the LEFT of MOETIFY AI
      }
      btn.hidden = !isUnlocked();
      btn.style.display = isUnlocked() ? '' : 'none';
      btn.classList.toggle('on', !!(window.App && App.tab === 'admin'));
    });
  }

  /* ── user decoration: admin overrides shown everywhere ─────────────── */
  function emailOf(u) {
    if (!u) return '';
    if (typeof u === 'string') return u.indexOf('@') > 0 ? u.toLowerCase() : '';
    return String(u.email || (String(u.id || '').indexOf('@') > 0 ? u.id : '')).trim().toLowerCase();
  }
  function creatorEmail() {
    try { return String((C() && C().creatorEmail && C().creatorEmail()) || window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com').trim().toLowerCase(); }
    catch (e) { return 'mohit4625b@gmail.com'; }
  }
  function decorate(u) {
    if (!u || typeof u !== 'object') return u;
    const email = emailOf(u);
    if (!email) return u;
    const isCreator = email === creatorEmail();
    let ov = null;
    if (C()) { try { ov = C().userOverride(email); } catch (e) {} }
    const hasOv = !!(ov && Object.keys(ov).length);
    const out = Object.assign({}, u);
    if (!hasOv && u.vip !== true) { /* keep vip from the user record */ }
    /* v2.8.6: single Owner — only the creator account may carry the crown */
    if (!isCreator && out.owner) out.owner = false;
    if (!hasOv) { if (isCreator && !out.owner) out.owner = true; return out; }
    if (ov.name != null && ov.name !== '') out.name = String(ov.name);
    if (ov.username != null && ov.username !== '') out.username = String(ov.username).replace(/^@/, '');
    if (ov.bio != null) out.bio = String(ov.bio);
    if (ov.avatar != null && ov.avatar !== '') { out.avatar = String(ov.avatar); out.avatarPreset = -1; }
    /* v2.8.10: admin force-private override - authoritative in both directions */
    if (ov.privateAccount != null) out.privateAccount = !!ov.privateAccount;
    const b = Object.assign({}, ov.badges || {});
    const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
    /* v2.8.6: an explicit override is authoritative — toggling a badge OFF in
       the admin panel clears the flag; toggling it ON adds it. */
    if (has('verified') || has('owner') || has('developer')) {
      const own = !!b.owner && isCreator;
      out.owner = own;
      if (has('owner') && !isCreator) out.owner = false;
      out.verified = b.verified === true || own || b.developer === true;
      if (has('verified') && b.verified === false && !own && b.developer !== true) out.verified = false;
      out.developer = b.developer === true;
    } else {
      if (b.owner && isCreator) out.owner = true;
      if (b.developer) out.developer = true;
    }
    if (isCreator) out.owner = true;
    /* v2.9.4: VIP grants the premium profile effects - propagate it onto the user object */
    if (has('vip')) out.vip = b.vip === true;
    else out.vip = !!(b.vip || u.vip);
    const extra = BADGE_SET.filter((k) => k !== 'verified' && k !== 'owner' && k !== 'developer' && b[k]);
    if (Array.isArray(ov.customBadges)) ov.customBadges.forEach((c) => { if (c && c.label) extra.push({ label: String(c.label), icon: String(c.icon || '') }); });
    if (extra.length) out.admBadges = extra; else delete out.admBadges;
    if (ov.followersBoost != null) out.admFollowersBoost = Math.max(0, Number(ov.followersBoost) || 0);
    return out;
  }
  const ADM_SEAL_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 1.6l2.6 1.9 3.2-.2 1 3.1 2.7 1.7-.9 3.1.9 3.1-2.7 1.7-1 3.1-3.2-.2L12 22.4l-2.6-1.9-3.2.2-1-3.1-2.7-1.7.9-3.1-.9-3.1 2.7-1.7 1-3.1 3.2.2L12 1.6z"/><path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#2a0a1e" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function verifiedPinkBadge(u, label) {
    if (!u || !u.verified) return '';
    const text = label ? `<b>${escAttr(label)}</b>` : '';
    return `<span class="adm-vseal" title="Verified listener" aria-label="Verified listener">${ADM_SEAL_SVG}</span>${text}`;
  }
  function badgeInline(u) {
    if (!u) return '';
    let d = u;
    try { if (typeof C === 'function' && C()) d = decorate(u); } catch (e) {}
    u = d;
    let out = u.verified ? `<span class="adm-inline-badge adm-vbadge" title="Verified">${ADM_SEAL_SVG}<span>Verified</span></span>` : '';
    if (!Array.isArray(u.admBadges) || !u.admBadges.length) return out;
    const labels = { pink: 'Pink Verified', vip: 'VIP', creator: 'Creator', staff: 'Staff', founding: 'Founding Member', og: 'OG Listener' };
    return out + u.admBadges.map((b) => {
      if (typeof b === 'string') {
        if (b === 'pink') return `<span class="adm-inline-badge adm-pinkbadge" title="Pink Verified">${ADM_SEAL_SVG}<span>Pink Verified</span></span>`;
        return `<span class="adm-inline-badge">${labels[b] || b}</span>`;
      }
      const ic = b.icon ? escAttr(b.icon) : '';
      const lb = escAttr(b.label || '');
      const text = (b.icon && /^[^\w\s]{1,4}$/.test(String(b.icon))) ? b.icon + ' ' + lb : lb;
      return `<span class="adm-inline-badge" title="${lb}">${text}</span>`;
    }).join('');
  }
  function escAttr(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function followerBoost(idOrEmail) {
    if (!C()) return 0;
    const u = typeof idOrEmail === 'object' ? idOrEmail : null;
    const email = u ? emailOf(u) : (String(idOrEmail || '').indexOf('@') > 0 ? String(idOrEmail).toLowerCase() : '');
    if (!email) return 0;
    let ov = null; try { ov = C().userOverride(email); } catch (e) {}
    return ov ? Math.max(0, Number(ov.followersBoost) || 0) : 0;
  }

  /* ── restrictions: mute / suspend / ban + feature flags ────────────── */
  function flag(name) {
    if (!C()) return true;
    const f = C().settings().flags || {};
    return f[name] !== false;
  }
  function restriction(email) {
    const out = { muted: false, banned: false, suspended: false, until: 0, canPost: true, canComment: true };
    if (!email || !C()) return out;
    const ov = C().userOverride(email);
    if (!ov) return out;
    const t = Date.now();
    if (ov.muted) { out.muted = true; out.canPost = false; out.canComment = false; }
    if (ov.ban && ov.ban.on) {
      const until = Number(ov.ban.until || 0);
      if (!until || until > t) {
        out.banned = true; out.canPost = false; out.canComment = false;
        if (ov.ban.login !== false) { out.suspended = true; out.until = until; }
      }
    }
    return out;
  }
  function myEmail() {
    try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? String(s.email).toLowerCase() : ''; } catch (e) { return ''; }
  }
  function enforce(kind) {
    /* admin device bypasses feature flags so the owner can keep testing */
    if (isUnlocked()) return false;
    if (kind === 'posting' && !flag('posting')) { try { UI.toast('Posting is paused right now', 'lock'); } catch (e) {} return true; }
    if (kind === 'comments' && !flag('comments')) { try { UI.toast('Comments are paused right now', 'lock'); } catch (e) {} return true; }
    const r = restriction(myEmail());
    if ((kind === 'posting' || kind === 'comments') && (r.banned || r.muted)) {
      const msg = r.banned ? (r.until ? 'Your account is suspended until ' + new Date(r.until).toLocaleString() : 'Your account is suspended') : 'You are muted right now';
      try { UI.toast(msg, 'lock'); } catch (e) {}
      return true;
    }
    return false;
  }
  function blockReason(kind) {
    if (!flag(kind === 'comments' ? 'comments' : 'posting')) return kind === 'comments' ? 'Comments are paused right now.' : 'Posting is paused right now.';
    const r = restriction(myEmail());
    if (r.banned) return r.until ? 'Your account is suspended until ' + new Date(r.until).toLocaleString() + '.' : 'Your account is suspended.';
    if (r.muted) return 'You are muted right now.';
    return '';
  }
  /* Login / signup gate called from social-auth.js finishSignIn */
  function signInBlocked(email) {
    if (!email) return '';
    const r = restriction(email);
    if (r.banned && r.suspended) {
      return r.until ? 'This account is suspended until ' + new Date(r.until).toLocaleString() + '.' : 'This account is suspended.';
    }
    if (!flag('signups')) {
      let known = false;
      try { const users = (window.MoetifyAuth && MoetifyAuth.users && MoetifyAuth.users()) || {}; known = !!users[String(email).toLowerCase()]; } catch (e) {}
      if (!known && C()) {
        const k = C()._helpers.ekey(email);
        known = !!C().remote.users[k];
      }
      if (!known) return 'New signups are paused right now.';
    }
    return '';
  }
  /* call on every cloud refresh — if the signed-in user got suspended, drop them */
  function enforceSession() {
    const email = myEmail(); if (!email) return;
    const r = restriction(email);
    if (r.banned && r.suspended) {
      try { MoetifyAuth.signOut(); } catch (e) {}
      try { UI.toast(r.until ? 'Account suspended until ' + new Date(r.until).toLocaleString() : 'Account suspended', 'lock'); } catch (e) {}
    }
  }

  /* ── maintenance mode overlay ──────────────────────────────────────── */
  function adminBypassMaintenance() {
    if (isUnlocked()) return true;
    try {
      const u = (window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user()) || null;
      if (u && (u.owner || u.developer)) return true;
    } catch (e) {}
    return false;
  }
  function applyMaintenance() {
    if (!C()) return;
    const s = C().settings();
    const show = !!s.maintenanceOn && !adminBypassMaintenance();
    let el = state.maintEl;
    if (!show) { if (el) El.classListRemove(el); return; }
    if (!el) {
      el = document.createElement('div');
      el.className = 'adm-maint-back';
      el.id = 'adm-maint';
      el.innerHTML = `<div class="adm-maint-card">
        <div class="adm-maint-gear" aria-hidden="true">⚙️</div>
        <h2>Under maintenance</h2>
        <p id="adm-maint-msg"></p>
        <button class="adm-btn primary" type="button" id="adm-maint-retry">Try again</button>
      </div>`;
      document.body.appendChild(el);
      el.querySelector('#adm-maint-retry').addEventListener('click', () => {
        if (C()) C().refreshLive().then(applyMaintenance);
      });
      state.maintEl = el;
    }
    el.querySelector('#adm-maint-msg').textContent = s.maintenanceMsg || 'Back in a few minutes.';
    el.classList.add('open');
  }
  const El = { classListRemove(el) { try { el.classList.remove('open'); } catch (e) {} } };

  /* ── Home featured banner ──────────────────────────────────────────── */
  function renderFeatured() {
    const slot = document.getElementById('adm-feat-slot');
    if (!slot || !C()) return;
    const f = C().settings().featured || {};
    if (!f.type || f.type === 'none' || !f.title) { slot.innerHTML = ''; return; }
    const arts = [];
    const artist = String(f.sub || '');
    const kicker = f.type === 'song' ? 'Featured song' : f.type === 'playlist' ? 'Featured playlist' : f.type === 'news' ? 'Announcement' : 'Featured';
    let artHtml = '';
    if (f.image) artHtml = `<span class="adm-feat-art"><img src="${escAttr(f.image)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover" onerror="this.remove()"></span>`;
    else if (!f.image && f.type === 'song' && f.art) artHtml = `<span class="adm-feat-art"><img src="${escAttr(f.art)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover" onerror="this.remove()"></span>`;
    else artHtml = `<span class="adm-feat-art" aria-hidden="true">${f.type === 'song' ? '♪' : f.type === 'playlist' ? '☰' : '✦'}</span>`;
    const cta = f.type === 'news' ? 'Read' : (f.type === 'song' ? 'Play' : 'Open');
    slot.innerHTML = `<button class="adm-feat" type="button" data-adm-feat>
      ${artHtml}
      <span class="adm-feat-txt"><em>${kicker}</em><b>${escAttr(f.title)}</b>${f.sub ? `<span>${escAttr(f.sub)}</span>` : ''}</span>
      <span class="adm-feat-go">${cta}</span>
    </button>`;
    const btn = slot.querySelector('[data-adm-feat]');
    if (btn) btn.addEventListener('click', () => onFeaturedTap(f));
  }
  function onFeaturedTap(f) {
    vibe(8);
    try {
      if (f.type === 'song' && f.videoId) {
        if (window.Actions && Actions.playTrackNow) Actions.playTrackNow({ video_id: f.videoId, videoId: f.videoId, title: f.title, artist: f.sub || '', thumbnail: f.image || '' });
        else if (window.Player && Player.playTrack) Player.playTrack({ video_id: f.videoId, videoId: f.videoId, title: f.title, artist: f.sub || '', thumbnail: f.image || '' });
        return;
      }
      if (f.type === 'playlist' && f.playlistId) {
        try {
          if (window.L && L.playlistsAll) {
            const pl = L.playlistsAll().find((p) => p.id === f.playlistId);
            if (pl && window.Views && Views.openLocalPlaylist) { Views.openLocalPlaylist(pl.id); return; }
          }
        } catch (e) {}
        if (f.sub && window.MoetifyAI) { /* nothing to open — fall through to toast */ }
        UI.toast('Playlist: ' + f.title, 'music');
        return;
      }
      if (f.type === 'news' && f.link) {
        if (/^https?:\/\//i.test(f.link)) window.open(f.link, '_blank', 'noopener');
        else if (f.link.indexOf('sheet:') === 0) { /* allow internal hints */ }
        return;
      }
      if (f.link && /^https?:\/\//i.test(f.link)) window.open(f.link, '_blank', 'noopener');
    } catch (e) { console.warn('[admin] featured', e); }
  }

  /* ── heartbeat / listening-now feed ────────────────────────────────── */
  function currentTrack() {
    try {
      const c = window.Player && Player.current;
      if (!c) return null;
      return { title: c.title || c.name || '', artist: c.artist || c.channel || '', thumbnail: c.thumbnail || (Array.isArray(c.thumbnail) ? c.thumbnail[0] && c.thumbnail[0].url : '') || c.artworkUrl || '', duration_sec: c.duration_sec || c.duration || 0, video_id: c.video_id || c.videoId || '' };
    } catch (e) { return null; }
  }
  function beat() {
    if (!C() || !C().online) return;
    const track = currentTrack();
    const playing = !!(window.Player && Player.S && Player.S.playing);
    C().heartbeat(track, playing).catch(() => {});
  }
  function installHeartbeat() {
    try {
      if (window.Player && typeof Player.on === 'function') {
        Player.on('track', (ev) => {
          const t = (ev && ev.track) || currentTrack();
          const id = t && (t.video_id || t.videoId || t.title);
          if (id) { C().bumpPlay(t); }
          beat();
        });
        Player.on('state', () => beat());
      }
      if (window.U && typeof U.on === 'function') { /* optional */ }
    } catch (e) {}
    if (state.heartbeatTimer) clearInterval(state.heartbeatTimer);
    state.heartbeatTimer = setInterval(() => { if (document.visibilityState !== 'hidden') beat(); }, 25000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') beat(); });
    window.addEventListener('pagehide', () => { try { C().clearPresence(); } catch (e) {} });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { try { C().clearPresence(); } catch (e) {} } });
    setTimeout(beat, 1200);
  }

  /* ── admin tab registration helpers (called by admin.js after patch) ─ */
  function onCloudState() {
    applyMaintenance();
    renderFeatured();
    enforceSession();
    refreshNav();
    try { if (window.AdminPopups && AdminPopups.pump) AdminPopups.pump(); } catch (e) {}
  }

  window.Admin = {
    isUnlocked, unlock, lock, myLabel, bindSettings, decorate, badgeInline, followerBoost,
    flag, restriction, enforce, blockReason, signInBlocked,
    applyMaintenance, renderFeatured, refreshNav, Sound, vibe,
    currentTrack, installHeartbeat, onCloudState, pulse: beat,
    ADMIN_CODE_HINT: 'checked locally — move to backend before public release',
    _state: state,
    _requestAdmin() { state.wantAdmin = true; },
  };
})();
