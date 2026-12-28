/* ══════════════════════════════════════════════════════════════════════════
   MOETIFY · admin.js — the hidden Admin Panel screens
   ──────────────────────────────────────────────────────────────────────────
   Tabs: Overview · Users · Content · Popups · Inbox · Controls · Log
   Every action goes through AdminCloud (Firebase) and/or Social._adminEdit
   (the app's on-device state), then refreshes the snapshot and logs to the
   audit trail. UI pieces: a bottom sheet helper, typed confirmations, and
   the live overview that re-renders whenever AdminCloud refreshes.
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const esc = (s) => window.U.esc(s);
  const C = () => window.AdminCloud;
  const A = () => window.Admin;
  const D = () => window.AdminData;
  const low = (s) => String(s == null ? '' : s).trim().toLowerCase();
  const num = (v, d) => { const n = Number(v); return isFinite(n) ? n : (d || 0); };

  const TABS = [
    ['overview', 'Overview'], ['users', 'Users'], ['content', 'Content'],
    ['popups', 'Popups'], ['inbox', 'Inbox'], ['controls', 'Controls'], ['audit', 'Log'],
  ];

  function defaultDraft() {
    return { template: 'announce', title: '', message: '', emoji: '', image: '', actionLabel: '', actionLink: '', options: '', audience: 'all', target: '', schedule: 'now', onlyOnce: false };
  }
  function defaultFeat() {
    const f = C() ? C().settings().featured : {};
    return { type: f.type || 'none', title: f.title || '', sub: f.sub || '', image: f.image || '', videoId: f.videoId || '', playlistId: f.playlistId || '', link: f.link || '' };
  }

  /* ── panel state (kept across re-renders) ──────────────────────────── */
  const S = {
    tab: 'overview',
    userQ: '', userFilter: 'all',
    contentKind: 'posts', contentQ: '', contentLimit: 40,
    popDraft: defaultDraft(),
    inboxKind: 'all', inboxStatus: 'all',
    featDraft: null,
    maintDraft: null,
    lastSnap: null,
    boundHost: null,
  };

  function toast(msg, icon) { try { UI.toast(msg, icon || 'check'); } catch (e) {} }
  function refreshIcons() { try { if (window.Lucide && window.lucide) lucide.createIcons(); } catch (e) {} }
  function audit(action, detail) { try { C().addAudit(action, detail); } catch (e) {} }
  const escAttr = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ── picture upload helper (gallery on Android, file picker in browser) ──
     The picked file is downscaled + JPEG-compressed to a data URL so it can be
     stored directly in the Firebase record — no separate file server needed. */
  function compressImageURL(dataUrl, maxSide, cb) {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, (maxSide || 1200) / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#0b0b0e'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          cb(c.toDataURL('image/jpeg', 0.84));
        } catch (e) { cb(dataUrl); }
      };
      img.onerror = () => cb('');
      img.src = dataUrl;
    } catch (e) { cb(''); }
  }
  function pickAdminImage(cb) {
    const N = window.MoetifyNative;
    if (N && typeof N.pickImage === 'function') {
      /* Android WebView: native gallery picker already returns a 1400px JPEG data URL */
      const id = 'adm' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
      window.__moetifyPicked = window.__moetifyPicked || {};
      let done = false;
      const timer = setTimeout(() => { if (done) return; done = true; try { delete window.__moetifyPicked[id]; } catch (e) {} cb('', 'timeout'); }, 180000);
      window.__moetifyPicked[id] = (url, err) => {
        if (done) return; done = true; clearTimeout(timer);
        try { delete window.__moetifyPicked[id]; } catch (e) {}
        if (url) compressImageURL(String(url), 1200, (u) => cb(u || String(url), ''));
        else cb('', String(err || 'cancelled'));
      };
      try { N.pickImage(id); } catch (e) { done = true; clearTimeout(timer); cb('', 'unavailable'); }
      return;
    }
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (!f) { inp.remove(); return; }
      if (!/^image\//i.test(f.type || '')) { toast('Pick an image file', 'sad'); inp.remove(); return; }
      const fr = new FileReader();
      fr.onload = () => compressImageURL(String(fr.result || ''), 1200, (u) => { cb(u || '', u ? '' : 'read-failed'); });
      fr.onerror = () => cb('', 'read-failed');
      fr.readAsDataURL(f);
      setTimeout(() => inp.remove(), 800);
    });
    inp.click();
  }
  /* Markup for a picture field: thumbnail + Upload + Remove buttons. */
  function imgFieldHtml(key, value, label, hint) {
    const has = !!value;
    return `<div class="adm-field adm-imgfield">
      <b>${esc(label)}</b>
      <div class="adm-imgpick" data-adm-img="${esc(key)}" data-value="${escAttr(value || '')}">
        <div class="adm-imgthumb" data-adm-img-thumb>${has ? `<img src="${escAttr(value)}" alt="">` : `<span>No picture</span>`}</div>
        <div class="adm-imgside">
          <button class="adm-btn sm primary" type="button" data-adm-img-upload>Upload picture</button>
          <button class="adm-btn sm ghost" type="button" data-adm-img-remove ${has ? '' : 'hidden'}>Remove</button>
          <span class="adm-hint">${esc(hint || 'Pick from gallery — resized automatically.')}</span>
        </div>
      </div>
    </div>`;
  }
  function imgFieldValue(root, key) {
    const box = root && root.querySelector('[data-adm-img="' + key + '"]');
    return box ? String(box.dataset.value || '') : '';
  }
  /* Wires every [data-adm-img] box under root; onChange(key, value) fires after upload/remove. */
  function bindImgFields(root, onChange) {
    if (!root) return;
    root.querySelectorAll('[data-adm-img]').forEach((box) => {
      const key = box.dataset.admImg;
      const thumb = box.querySelector('[data-adm-img-thumb]');
      const removeBtn = box.querySelector('[data-adm-img-remove]');
      const set = (v) => {
        const val = String(v || '');
        box.dataset.value = val;
        thumb.innerHTML = val ? `<img src="${escAttr(val)}" alt="">` : '<span>No picture</span>';
        removeBtn.hidden = !val;
        if (onChange) onChange(key, val);
      };
      box.querySelector('[data-adm-img-upload]').addEventListener('click', () => {
        pickAdminImage((url, err) => {
          if (url) { set(url); toast('Picture added', 'check'); A().vibe(8); }
          else if (err && err !== 'cancelled' && err !== 'cancel') toast('Could not read that picture', 'sad');
        });
      });
      removeBtn.addEventListener('click', () => set(''));
    });
  }

  /* ── bottom sheet helper ───────────────────────────────────────────── */
  let sheetEl = null;
  function openSheet(html, cls) {
    closeSheet(true);
    const back = document.createElement('div');
    back.className = 'adm-sheet-back' + (cls ? ' ' + cls : '');
    back.innerHTML = `<div class="adm-sheet" role="dialog" aria-modal="true"><div class="adm-sheet-handle"></div>${html}</div>`;
    document.body.appendChild(back);
    requestAnimationFrame(() => requestAnimationFrame(() => back.classList.add('open')));
    back.addEventListener('click', (e) => { if (e.target === back) closeSheet(); });
    sheetEl = back;
    return back.querySelector('.adm-sheet');
  }
  function closeSheet(instant) {
    if (!sheetEl) return;
    const el = sheetEl; sheetEl = null;
    el.classList.remove('open');
    if (instant) el.remove(); else setTimeout(() => { try { el.remove(); } catch (e) {} }, 340);
  }
  function closeAllSheets() { closeSheet(); }

  /* typed confirmation for destructive actions (returns Promise<boolean>) */
  function confirmTyped(o) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'adm-sheet-back open';
      back.style.zIndex = '1720';
      back.innerHTML = `<div class="adm-sheet" role="alertdialog" aria-modal="true">
        <div class="adm-sheet-handle"></div>
        <h3>${esc(o.title || 'Are you sure?')}</h3>
        <p>${esc(o.message || '')}</p>
        ${o.word ? `<div class="adm-field"><b>Type <span style="color:var(--ink)">${esc(o.word)}</span> to confirm</b><input class="adm-inp" id="adm-cf-word" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${esc(o.word)}"></div>` : ''}
        <div class="adm-rowf" style="justify-content:flex-end;margin-top:4px">
          <button class="adm-btn ghost" type="button" data-cf-no>Cancel</button>
          <button class="adm-btn danger" type="button" data-cf-yes ${o.word ? 'disabled' : ''}>${esc(o.confirm || 'Confirm')}</button>
        </div>
      </div>`;
      document.body.appendChild(back);
      const inp = back.querySelector('#adm-cf-word');
      const yes = back.querySelector('[data-cf-yes]');
      if (inp) inp.addEventListener('input', () => { yes.disabled = low(inp.value) !== low(o.word); });
      const done = (v) => { back.remove(); resolve(v); };
      back.querySelector('[data-cf-no]').addEventListener('click', () => done(false));
      yes.addEventListener('click', () => done(true));
      back.addEventListener('click', (e) => { if (e.target === back) done(false); });
      setTimeout(() => { try { (inp || yes).focus(); } catch (e) {} }, 80);
    });
  }

  /* ── small html helpers ────────────────────────────────────────────── */
  function fav(u, online, lg) {
    let h = D().favatar(u);
    if (lg) h = h.replace('class="adm-av"', 'class="adm-av lg"');
    if (online) h = h.replace('class="adm-av', 'class="adm-av adm-online-ring');
    return h;
  }
  function toneBtn(label, attr, extra) { return `<button class="adm-btn ${extra || ''}" type="button" ${attr}>${label}</button>`; }
  function switchHtml(on, attr) { return `<button class="adm-sw ${on ? 'on' : ''}" type="button" ${attr} role="switch" aria-checked="${on ? 'true' : 'false'}"></button>`; }
  function chartHtml(labels, vals, alt) {
    const max = Math.max(1, ...vals.map((v) => Number(v) || 0));
    if (!labels || !labels.length) return '<div class="adm-empty">No data yet</div>';
    return `<div class="adm-chart">${labels.map((lb, i) => {
      const v = Number(vals[i]) || 0;
      const h = Math.max(3, Math.round((v / max) * 86));
      return `<div class="adm-bar-wrap" title="${esc(lb)}: ${v}"><b style="font-size:9.5px;color:var(--dim);font-weight:600">${v}</b><div class="adm-bar ${alt ? 'alt' : ''}" style="height:${h}%"></div><span class="adm-bar-lbl">${esc(lb)}</span></div>`;
    }).join('')}</div>`;
  }
  function emptyBox(text) { return `<div class="adm-empty">${esc(text)}</div>`; }

  /* ══════════════════════════════════════════════════════════════════════
     TAB · OVERVIEW
     ══════════════════════════════════════════════════════════════════════ */
  function htmlOverview() {
    const snap = S.lastSnap = D().snapshot();
    const s = C().settings();
    const live = C().state.error ? '' : (C().online ? 'Live' : 'Local only');
    const onlineUsers = snap.users.filter((u) => u._online).sort((a, b) => b._lastSeen - a._lastSeen);
    const kpis = [
      ['Total users', snap.totalUsers, 'registered accounts', ''],
      ['Online now', snap.online, 'active in the last 90s', 'live'],
      ['Plays today', snap.playsToday, 'track starts today', ''],
      ['Plays all-time', snap.playsAll, 'since stats began', ''],
      ['Posts', snap.totalPosts, snap.totalComments + ' comments', ''],
      ['Playlists', snap.totalPlaylists, 'community + library', ''],
    ];
    return `
      <div class="adm-kpis">${kpis.map(([k, v, sub, cls]) => `<div class="adm-kpi ${cls}"><span>${k}</span><b>${Number(v).toLocaleString()}</b><em>${esc(sub)}</em></div>`).join('')}</div>

      ${s.maintenanceOn ? `<div class="adm-card" style="border-color:rgba(251,191,36,.4)"><div class="adm-rowf between"><div><b style="font-size:13px;color:#fde68a">Maintenance mode is ON</b><p class="adm-sub">${esc(s.maintenanceMsg)}</p></div><button class="adm-btn sm" type="button" data-adm-quick="controls">Open Controls</button></div></div>` : ''}

      <div class="adm-card">
        <div class="adm-card-title"><h3>Quick actions</h3><span>${esc(live)}</span></div>
        <div class="adm-quick">
          <button type="button" data-adm-quick="popup"><span class="qi">📣</span><span>Send App Popup</span></button>
          <button type="button" data-adm-quick="users"><span class="qi">👥</span><span>Manage Users</span></button>
          <button type="button" data-adm-quick="inbox"><span class="qi">📥</span><span>View Bug Reports</span></button>
          <button type="button" data-adm-quick="content"><span class="qi">🛡️</span><span>Moderate Posts</span></button>
        </div>
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Top songs</h3><span>${snap.topSongs.length ? 'plays tracked across all users' : 'starts collecting on next play'}</span></div>
        ${snap.topSongs.length ? snap.topSongs.map((x, i) => {
          const max = Number(snap.topSongs[0].count) || 1;
          const pct = Math.max(6, Math.round((Number(x.count) / max) * 100));
          return `<div class="adm-toprow"><span class="adm-toprank${i === 0 ? ' first' : ''}">${i + 1}</span><div class="adm-item-main"><b>${esc(x.title)}</b><span>${esc(x.artist || 'Unknown artist')}</span><div class="adm-prog"><i style="width:${pct}%"></i></div></div><em>${Number(x.count).toLocaleString()} play${Number(x.count) === 1 ? '' : 's'}</em></div>`;
        }).join('') : emptyBox('No plays counted yet.')}
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Currently listening now</h3><span>${snap.listeningTotal} live</span></div>
        ${snap.listening.length ? snap.listening.map((x) => {
          const pct = x.dur > 0 ? Math.min(100, Math.max(0, Math.round((num(x.pos) / num(x.dur)) * 100))) : 0;
          return `<div class="adm-live-row">
            ${fav({ name: x.name || x.username || 'Guest', avatar: x.avatar })}
            <div class="adm-item-main">
              <b>${esc(x.name || x.username || 'Listener')}${x.playing ? '<span class="adm-live-eq" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}</b>
              <span>${esc(x.song || '—')}${x.artist ? ' · ' + esc(x.artist) : ''}</span>
              ${x.dur > 0 ? `<div class="adm-prog"><i style="width:${pct}%"></i></div>` : ''}
              <em>${x.playing ? 'Playing' : 'Paused'}${x.dur > 0 ? ` · ${fmtClock(x.pos)} / ${fmtClock(x.dur)}` : ''} · seen ${fmtAgo(x.at)}</em>
            </div>
          </div>`;
        }).join('') : emptyBox('Nobody is playing a track right now. Open MOETIFY on a signed-in device and hit play.')}
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Daily active users</h3><span>last 7 days</span></div>
        ${chartHtml(snap.charts.labels, snap.charts.dau, false)}
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>New signups</h3><span>last 7 days</span></div>
        ${chartHtml(snap.charts.labels, snap.charts.signups, true)}
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Recently played</h3><span>all users</span></div>
        ${snap.recent.length ? snap.recent.map((r) => `<div class="adm-item"><div class="adm-item-main"><b>${esc(r.title)}</b><span>${esc(r.artist || 'Unknown artist')}</span></div><em>${fmtAgo(r.at)}</em></div>`).join('') : emptyBox('No plays logged yet.')}
      </div>
    `;
  }
  function fmtClock(sec) { const s = Math.max(0, Math.round(Number(sec) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function fmtAgo(ts) {
    const t = Number(ts) || 0; if (!t) return '—';
    const d = Math.max(0, Date.now() - t);
    if (d < 60000) return 'just now';
    if (d < 3600000) return Math.floor(d / 60000) + 'm ago';
    if (d < 86400000) return Math.floor(d / 3600000) + 'h ago';
    return Math.floor(d / 86400000) + 'd ago';
  }

  /* ══════════════════════════════════════════════════════════════════════
     TAB · USERS
     ══════════════════════════════════════════════════════════════════════ */
  function htmlUsers() {
    return `
      <div class="adm-card">
        <input class="adm-inp" id="adm-user-q" type="search" placeholder="Search username, display name, email or user ID…" value="${esc(S.userQ)}" autocomplete="off" spellcheck="false">
        <div class="adm-rowf" id="adm-user-filters">
          ${[['all', 'All'], ['online', 'Online'], ['banned', 'Banned'], ['verified', 'Verified']].map(([k, lb]) => `<button class="adm-chip ${S.userFilter === k ? 'on' : ''}" type="button" data-adm-uf="${k}">${lb}</button>`).join('')}
          <span class="adm-hint" id="adm-user-count" style="margin-left:auto"></span>
        </div>
      </div>
      <div class="adm-list" id="adm-users-list"></div>
    `;
  }
  function filteredUsers(snap) {
    const q = low(S.userQ);
    return snap.users.filter((u) => {
      if (S.userFilter === 'online' && !u._online) return false;
      if (S.userFilter === 'banned' && !u._banned) return false;
      if (S.userFilter === 'verified' && !u._verified) return false;
      if (!q) return true;
      return [u.username, u.name, u.email, u.id].some((x) => low(x).indexOf(q) >= 0);
    });
  }
  function htmlUserRows(snap) {
    snap = snap || (S.lastSnap = D().snapshot());
    const list = filteredUsers(snap);
    const cnt = document.getElementById('adm-user-count'); if (cnt) cnt.textContent = list.length + ' / ' + snap.totalUsers;
    if (!list.length) return emptyBox('No users match that search.');
    return list.map((u) => {
      const chips = [];
      if (u._online) chips.push('<span class="adm-chip ok">Online</span>');
      if (u._banned) chips.push('<span class="adm-chip bad">Suspended</span>');
      else if (u._muted) chips.push('<span class="adm-chip warn">Muted</span>');
      if (u._verified) chips.push(`<span class="adm-chip pink adm-chip-v"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.6l2.6 1.9 3.2-.2 1 3.1 2.7 1.7-.9 3.1.9 3.1-2.7 1.7-1 3.1-3.2-.2L12 22.4l-2.6-1.9-3.2.2-1-3.1-2.7-1.7.9-3.1-.9-3.1 2.7-1.7 1-3.1 3.2.2L12 1.6z"/><path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#2a0a1e" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>Verified</span>`);
      if (u._boost) chips.push(`<span class="adm-chip">+${u._boost} followers</span>`);
      if (u.owner) chips.push('<span class="adm-chip on">Owner</span>');
      chips.push(u._appVersion ? `<span class="adm-chip" title="Current app version">v${esc(u._appVersion)}</span>` : '<span class="adm-chip" title="No version reported yet">v—</span>');
      return `<button class="adm-item" type="button" data-adm-open-user="${esc(u.email)}">
        ${fav(u, u._online)}
        <span class="adm-item-main"><b>${esc(u.name || u.username || u.email.split('@')[0])}${window.Admin && Admin.badgeInline ? Admin.badgeInline(u) : ''}</b>
          <span>@${esc(u.username || '—')} · ${esc(u.email)}</span>
          <em>${u._followers} followers · ${u._following} following · joined ${D().fdate(u.createdAt)}</em>
          ${chips.length ? `<span class="adm-rowf" style="margin-top:4px">${chips.join('')}</span>` : ''}
        </span>
      </button>`;
    }).join('');
  }
  /* update only the list element so the search box never loses focus */
  function paintUsersList() {
    const el = document.getElementById('adm-users-list');
    if (el) el.innerHTML = htmlUserRows();
  }

  /* ── patch local MoetifyAuth user store (for this device) ──────────── */
  function patchLocalAuthUser(email, patch) {
    try {
      const K = 'moetify.auth.users.v1';
      const db = JSON.parse(localStorage.getItem(K) || '{}') || {};
      let hit = false;
      Object.keys(db).forEach((k) => {
        const u = db[k];
        if (u && low(u.email || k) === email) { Object.assign(u, patch); hit = true; }
      });
      if (hit) localStorage.setItem(K, JSON.stringify(db));
    } catch (e) {}
  }

  /* ── GOD MODE helpers (v2.9.0) ─────────────────────────────────────── */
  const GM_MEDIA_RX = /^(data:image\/|data:video\/|https?:\/\/|file:\/\/|blob:|assets\/)/i;
  function gmSafeUrl(u) { const s = String(u || '').trim(); return GM_MEDIA_RX.test(s) ? s : ''; }
  function gmGod() { try { return window.MoetifyGod || null; } catch (e) { return null; } }
  function gmActive() { try { const g = gmGod(); return g && g.active ? g.active() : null; } catch (e) { return null; } }
  function gmSessionEmail() { try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? low(s.email) : ''; } catch (e) { return ''; } }
  function gmFmtDur(sec) {
    const n = Math.max(0, Math.round(Number(sec) || 0));
    if (!n) return '';
    const m = Math.floor(n / 60), s = n % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function gmNormMsgs(msgs) {
    const arr = Array.isArray(msgs) ? msgs : Object.keys(msgs && typeof msgs === 'object' ? msgs : {}).map((k) => Object.assign({ id: k }, msgs[k]));
    return arr.filter(Boolean).map((m) => ({
      id: String(m.id || ''), from: low(m.from || m.author || ''), at: num(m.at || m.createdAt, 0),
      text: String(m.text || ''),
      media: m.media && m.media.url ? { type: m.media.type === 'video' ? 'video' : 'image', url: String(m.media.url) } : null,
      track: m.track && (m.track.title || m.track.name) ? { title: String(m.track.title || m.track.name), artist: String(m.track.artist || ''), video_id: String(m.track.videoId || m.track.video_id || '') } : null,
      postShare: m.postShare ? { id: String(m.postShare.id || ''), text: String(m.postShare.text || ''), author: low(m.postShare.author || '') } : null,
    })).sort((a, b) => a.at - b.at);
  }
  function gmRawThread(id) {
    let best = null;
    try {
      const rem = C().remoteThreadsRaw ? C().remoteThreadsRaw() : {};
      const t = rem && rem[id];
      if (t) best = { a: low(t.a || ''), b: low(t.b || ''), msgs: gmNormMsgs(t.msgs) };
    } catch (e) {}
    try {
      const db = window.Social && Social._db ? Social._db() : null;
      const t = db && Array.isArray(db.threads) ? db.threads.find((x) => x && String(x.id) === String(id)) : null;
      if (t) { const m = gmNormMsgs(t.msgs); if (!best || m.length > best.msgs.length) best = { a: low(t.a || ''), b: low(t.b || ''), msgs: m }; }
    } catch (e) {}
    return best;
  }
  function gmThreadForAdmin(t) {
    const raw = gmRawThread(t.id);
    if (raw && raw.msgs.length) return { id: t.id, a: t.a || raw.a, b: t.b || raw.b, msgs: raw.msgs, msgCount: raw.msgs.length };
    return {
      id: t.id, a: t.a, b: t.b, msgCount: t.msgCount || (t.msgs || []).length,
      msgs: (t.msgs || []).map((m) => ({ id: m.id, from: m.from, at: m.at, text: m.text || '', media: null, track: m.track ? { title: m.track, artist: '' } : null, postShare: null })),
    };
  }
  function gmPeerOf(t, email) {
    const other = low(t.a) === email ? t.b : t.a;
    const snap = (S && S.lastSnap) || null;
    const list = (snap && snap.users) || [];
    const u = list.find((x) => low(x.email) === low(other) || low(x.id) === low(other));
    return { key: String(other || ''), name: (u && (u.name || u.username)) || String(other || 'Unknown').split('@')[0], email: u ? u.email : '' };
  }
  function gmUserMedia(email, snap, threads) {
    const out = [];
    (threads || []).forEach((t) => {
      const full = gmThreadForAdmin(t);
      const peer = gmPeerOf(full, email);
      full.msgs.forEach((m) => {
        if (m.from !== email) return;
        const u = m.media && gmSafeUrl(m.media.url);
        if (u) out.push({ kind: m.media.type === 'video' ? 'video' : 'photo', url: u, at: m.at, from: 'chat', peer: peer.name, tid: t.id, mid: m.id });
      });
    });
    (snap.posts || []).forEach((p) => {
      if (p.author !== email) return;
      if (gmSafeUrl(p.photo)) out.push({ kind: 'photo', url: p.photo, at: p.createdAt, from: 'post', pid: p.id });
      if (gmSafeUrl(p.video)) out.push({ kind: 'video', url: p.video, at: p.createdAt, from: 'post', pid: p.id });
    });
    out.sort((a, b) => (b.at || 0) - (a.at || 0));
    return out;
  }

  /* ── media viewer (full-screen sheet) ──────────────────────────────── */
  function openMediaViewer(list, index, title) {
    const items = (list || []).filter((x) => x && gmSafeUrl(x.url));
    if (!items.length) return;
    let i = Math.max(0, Math.min(items.length - 1, Number(index) || 0));
    const sheet = openSheet('<div class="adm-media-wrap" data-adm-media-wrap></div>', 'adm-media-sheet');
    function paintMedia() {
      const it = items[i];
      const wrap = sheet.querySelector('[data-adm-media-wrap]');
      const mediaHtml = it.kind === 'video'
        ? `<video class="adm-media-el" src="${esc(it.url)}" controls playsinline preload="metadata"></video>`
        : `<img class="adm-media-el" src="${esc(it.url)}" alt="${esc(title || 'Shared media')}">`;
      wrap.innerHTML = `
        <div class="adm-rowf between adm-media-head">
          <div class="adm-item-main"><b>${esc(title || 'Shared media')}</b><span>${it.kind === 'video' ? 'Video' : 'Photo'}${it.peer ? ' · with ' + esc(it.peer) : ''}${it.at ? ' · ' + D().fdate(it.at) : ''}</span></div>
          <button class="adm-btn sm ghost" type="button" data-mv-close>Close</button>
        </div>
        <div class="adm-media-stage">${mediaHtml}</div>
        <div class="adm-rowf between adm-media-foot">
          <button class="adm-btn sm ghost" type="button" data-mv-prev ${i <= 0 ? 'disabled' : ''}>‹ Prev</button>
          <span class="adm-hint">${i + 1} / ${items.length}${it.from === 'chat' ? ' · from chat' : ' · from post'}</span>
          <button class="adm-btn sm ghost" type="button" data-mv-next ${i >= items.length - 1 ? 'disabled' : ''}>Next ›</button>
        </div>`;
      const q = (sel) => wrap.querySelector(sel);
      q('[data-mv-close]').addEventListener('click', closeSheet);
      q('[data-mv-prev]').addEventListener('click', () => { if (i > 0) { i--; paintMedia(); } });
      q('[data-mv-next]').addEventListener('click', () => { if (i < items.length - 1) { i++; paintMedia(); } });
    }
    paintMedia();
  }

  /* ── chat transcript sheet (all messages + shared media/songs) ─────── */
  function openUserChatSheet(threadId, email) {
    const snap = D().snapshot();
    const t = (snap.threads || []).find((x) => x.id === threadId);
    if (!t) { toast('Chat no longer exists', 'sad'); return; }
    const full = gmThreadForAdmin(t);
    const peer = gmPeerOf(full, email);
    const owner = snap.byEmail[email] || { name: email };
    const media = [];
    full.msgs.forEach((m) => { const u = m.media && gmSafeUrl(m.media.url); if (m.from === email && u) media.push({ kind: m.media.type === 'video' ? 'video' : 'photo', url: u, at: m.at, from: 'chat', peer: peer.name }); });
    const rows = full.msgs.map((m) => {
      const mine = m.from === email;
      const who = mine ? (owner.name || 'User') : peer.name;
      const body = [];
      if (m.text) body.push(`<div class="adm-chat-text">${esc(m.text)}</div>`);
      if (m.track) body.push(`<div class="adm-chat-track"><span>♪</span><div><b>${esc(m.track.title)}</b>${m.track.artist ? `<em>${esc(m.track.artist)}</em>` : ''}</div></div>`);
      if (m.postShare) body.push(`<div class="adm-chat-share"><b>Shared post</b><span>${esc(m.postShare.text || '')}</span></div>`);
      if (m.media && gmSafeUrl(m.media.url)) {
        const idx = media.findIndex((x) => x.url === m.media.url && x.at === m.at);
        body.push(`<button class="adm-chat-media" type="button" data-adm-mv="${idx}" data-adm-mv-t="${esc(t.id)}"><${m.media.type === 'video' ? 'video' : 'img'} src="${esc(m.media.url)}" ${m.media.type === 'video' ? 'muted playsinline preload="metadata"' : 'loading="lazy" alt=""'}></${m.media.type === 'video' ? 'video' : 'img'}><i>${m.media.type === 'video' ? '▶ Video' : 'Open photo'}</i></button>`);
      }
      return `<div class="adm-chat-msg${mine ? ' mine' : ''}">
        <div class="adm-chat-who"><b>${esc(who)}</b><em>${m.at ? D().fdate(m.at) : ''}</em></div>
        <div class="adm-chat-bubble">${body.join('') || '<span class="adm-hint">(empty)</span>'}</div>
      </div>`;
    }).join('');
    const sheet = openSheet(`
      <div class="adm-rowf between">
        <div><h3>${esc(owner.name || 'User')} ⇄ ${esc(peer.name)}</h3><span class="adm-hint">${full.msgCount} message${full.msgCount === 1 ? '' : 's'}${media.length ? ` · ${media.length} media` : ''} · read-only god view</span></div>
        <button class="adm-btn sm ghost" type="button" data-chat-close>Close</button>
      </div>
      <div class="adm-chat-scroll">${rows || '<p class="adm-sub">No messages in this chat.</p>'}</div>
      <div class="adm-rowf" style="justify-content:space-between">
        <button class="adm-btn sm ghost" type="button" data-chat-open-social>Open my inbox as ${esc(owner.name || 'user')}</button>
        <button class="adm-btn sm danger" type="button" data-adm-thd="${esc(t.id)}">Delete chat</button>
      </div>
    `);
    const q = (sel) => sheet.querySelector(sel);
    q('[data-chat-close]').addEventListener('click', closeSheet);
    sheet.querySelectorAll('[data-adm-mv]').forEach((b) => b.addEventListener('click', () => openMediaViewer(media, Number(b.dataset.admMv) || 0, (owner.name || 'User') + ' → ' + peer.name)));
    q('[data-chat-open-social]').addEventListener('click', () => {
      closeSheet();
      try { if (gmActive() && low(gmActive().email) === email) { if (window.Social && Social.open) { Social.open({ tab: 'inbox' }); } } else { toast('Use Login as ' + (owner.name || 'user') + ' first to open their inbox', 'lock'); } } catch (e) {}
    });
    q('[data-adm-thd]').addEventListener('click', async () => { closeSheet(); try { await deleteChatFlow(t.id); } catch (e) { toast('Delete failed', 'sad'); } });
  }


  /* ── badges manager sheet ──────────────────────────────────────────── */
  const BADGE_LABELS = { verified: 'Verified (blue tick)', owner: 'Owner', developer: 'Developer', pink: 'Pink Verified', vip: 'VIP', creator: 'Creator', staff: 'Staff', founding: 'Founding Member', og: 'OG Listener' };
  function openBadgesSheet(email) {
    email = low(email);
    const u = D().snapshot().byEmail[email]; if (!u) return;
    const ov = C().userOverride(email) || {};
    const ob = ov.badges || {};
    /* v2.8.6: single Owner - only the creator account can ever be Owner */
    const isCreator = email === low((C().creatorEmail && C().creatorEmail()) || 'mohit4625b@gmail.com');
    const flags = {
      verified: ob.verified !== undefined ? !!ob.verified : !!u.verified,
      owner: isCreator && (ob.owner !== undefined ? !!ob.owner : !!u.owner),
      developer: ob.developer !== undefined ? !!ob.developer : !!u.developer,
      pink: !!ob.pink,
      vip: !!ob.vip, creator: !!ob.creator, staff: !!ob.staff, founding: !!ob.founding, og: !!ob.og,
    };
    let custom = Array.isArray(ov.customBadges) ? ov.customBadges.map((c) => Object.assign({}, c)) : [];
    const sheet = openSheet(`
      <h3>Badges & cult</h3>
      <p class="adm-sub">Awarding a badge shows it next to <b>${esc(u.name || email)}</b>'s name on posts, comments, chats and profile.</p>
      <div class="adm-card" style="gap:4px;border-radius:20px" id="adm-badge-list">
        ${Object.keys(BADGE_LABELS).map((k) => `<div class="adm-rowf between" style="padding:7px 2px">
          <div><b style="font-size:12.5px">${BADGE_LABELS[k]}</b><p class="adm-hint">${k === 'verified' ? 'Blue checkmark seal next to the name' : k === 'pink' ? 'Pink checkmark seal - optional award, only shows when you grant it' : k === 'owner' ? (isCreator ? 'Crown pill - locked to the creator account' : 'Locked - only the creator account can be Owner') : k === 'developer' ? 'Code pill (needs Verified)' : 'Extra admin badge next to the name'}</p></div>
          ${k === 'owner' && !isCreator ? '<span class="adm-chip bad">Locked</span>' : switchHtml(flags[k], `data-adm-badge="${k}"`)}
        </div>`).join('')}
      </div>
      <div class="adm-card" style="border-radius:20px;gap:8px">
        <b style="font-size:12px">Custom badges</b>
        <div class="adm-rowf" id="adm-cbadges">${custom.map((c, i) => `<span class="adm-badge">${c.icon ? esc(c.icon) + ' ' : ''}${esc(c.label || '')}<button type="button" data-adm-cbadge-del="${i}" aria-label="Remove">✕</button></span>`).join('') || '<span class="adm-hint">None yet.</span>'}</div>
        <div class="adm-rowf">
          <input class="adm-inp" id="adm-cb-icon" style="width:72px;text-align:center" maxlength="4" placeholder="🔥">
          <input class="adm-inp" id="adm-cb-label" style="flex:1;min-width:120px" maxlength="24" placeholder="Badge label (e.g. Beat Maker)">
          <button class="adm-btn sm" type="button" id="adm-cb-add">Add</button>
        </div>
      </div>
      <p class="adm-hint" id="adm-badge-err" style="color:#fca5a5"></p>
      <div class="adm-rowf" style="justify-content:flex-end">
        <button class="adm-btn ghost" type="button" data-bd-cancel>Cancel</button>
        <button class="adm-btn primary" type="button" data-bd-save>Save badges</button>
      </div>
    `);
    function paintCustom() {
      const box = sheet.querySelector('#adm-cbadges');
      box.innerHTML = custom.map((c, i) => `<span class="adm-badge">${c.icon ? esc(c.icon) + ' ' : ''}${esc(c.label || '')}<button type="button" data-adm-cbadge-del="${i}" aria-label="Remove">✕</button></span>`).join('') || '<span class="adm-hint">None yet.</span>';
      box.querySelectorAll('[data-adm-cbadge-del]').forEach((b) => b.addEventListener('click', () => { custom.splice(Number(b.dataset.admCbadgeDel), 1); paintCustom(); }));
    }
    paintCustom();
    sheet.querySelectorAll('[data-adm-badge]').forEach((sw) => sw.addEventListener('click', () => {
      const k = sw.dataset.admBadge;
      if (k === 'owner' && !isCreator) return;
      flags[k] = !flags[k]; sw.classList.toggle('on', flags[k]); sw.setAttribute('aria-checked', flags[k] ? 'true' : 'false');
      if (k === 'owner' && !flags.owner) flags.owner = false;
      A().vibe(6);
    }));
    sheet.querySelector('#adm-cb-add').addEventListener('click', () => {
      const label = String(sheet.querySelector('#adm-cb-label').value || '').trim().slice(0, 24);
      const icon = String(sheet.querySelector('#adm-cb-icon').value || '').trim().slice(0, 4);
      if (!label) return;
      custom.push({ label, icon }); sheet.querySelector('#adm-cb-label').value = ''; sheet.querySelector('#adm-cb-icon').value = ''; paintCustom();
    });
    sheet.querySelector('[data-bd-cancel]').addEventListener('click', closeSheet);
    sheet.querySelector('[data-bd-save]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="adm-spin"></span> Saving';
      try {
        if (flags.owner && !isCreator) flags.owner = false;
        if (!flags.owner) flags.owner = false;
        await C().saveUserOverride(email, { badges: Object.assign({}, flags), customBadges: custom });
        await C().remoteUpdateUser(email, { verified: !!flags.verified, owner: !!flags.owner, developer: !!flags.developer, vip: !!flags.vip });
        patchLocalAuthUser(email, { verified: !!flags.verified, owner: !!flags.owner, developer: !!flags.developer, vip: !!flags.vip });
        /* v2.8.6: single Owner - granting Owner to the creator clears stale
           owner flags from every other account (local + cloud). */
        if (flags.owner && isCreator) {
          try {
            if (C().revokeOtherOwners) await C().revokeOtherOwners(email);
            const db = JSON.parse(localStorage.getItem('moetify.auth.users.v1') || '{}') || {};
            Object.keys(db).forEach((k) => { const x = db[k]; if (x && low(x.email || k) !== email) { x.owner = false; } });
            localStorage.setItem('moetify.auth.users.v1', JSON.stringify(db));
          } catch (e) {}
        }
        const names = Object.keys(flags).filter((k) => flags[k]).map((k) => BADGE_LABELS[k]).concat(custom.map((c) => c.label));
        audit('user.badges', `${email}: ${names.join(', ') || 'none'}`);
        await C().refreshAll();
        try { if (window.Social && Social.changed) Social.changed(); } catch (e) {}
        closeSheet(); renderAll(); toast('Badges updated', 'check');
      } catch (e) { const er = sheet.querySelector('#adm-badge-err'); if (er) er.textContent = 'Save failed: ' + (e && e.message || e); btn.disabled = false; btn.textContent = 'Save badges'; }
    });
  }

  /* ── follower control sheet ────────────────────────────────────────── */
  function openFollowersSheet(email) {
    email = low(email);
    const u = D().snapshot().byEmail[email]; if (!u) return;
    const real = Math.max(0, u._followers - u._boost);
    const sheet = openSheet(`
      <h3>Follower control</h3>
      <p class="adm-sub"><b>${esc(u.name || email)}</b> has <b id="adm-fc-total">${u._followers}</b> followers (real ${real} + admin boost ${u._boost}).</p>
      <div class="adm-field"><b>Amount</b><input class="adm-inp" id="adm-fc-n" type="number" min="0" step="1" inputmode="numeric" placeholder="e.g. 1000" value="${u._boost || ''}"></div>
      <div class="adm-rowf">
        <button class="adm-btn" type="button" data-adm-fc="add">+ Add</button>
        <button class="adm-btn" type="button" data-adm-fc="sub">− Subtract</button>
        <button class="adm-btn primary" type="button" data-adm-fc="set">Set exact count</button>
      </div>
      <p class="adm-hint">"Add" raises the admin boost. "Subtract" lowers the boost first, then removes real follow edges if needed. "Set exact" gives the account exactly that follower total (removing real edges only if you go below the real count).</p>
      <p class="adm-hint" id="adm-fc-err" style="color:#fca5a5"></p>
      <div class="adm-rowf" style="justify-content:flex-end">
        <button class="adm-btn ghost" type="button" data-fc-cancel>Close</button>
        <button class="adm-btn" type="button" data-fc-clear>Remove boost</button>
      </div>
    `);
    sheet.querySelector('[data-fc-cancel]').addEventListener('click', closeSheet);
    async function syncLocalFollows() {
      try {
        if (window.Social && Social._adminEdit && C().followsMap) {
          const fm = C().followsMap();
          Social._adminEdit((db) => {
            db.follows = Object.keys(fm).map((a) => ({ actor: C()._helpers.dkey(a), target: '' }));
          });
        }
      } catch (e) {}
    }
    sheet.querySelector('[data-fc-clear]').addEventListener('click', async () => {
      await C().saveUserOverride(email, { followersBoost: null });
      audit('user.followers', `${email}: boost cleared (total ${real})`);
      await finishFollowers(email);
    });
    sheet.querySelectorAll('[data-adm-fc]').forEach((b) => b.addEventListener('click', async () => {
      const errEl = sheet.querySelector('#adm-fc-err');
      const n = Math.floor(Number(sheet.querySelector('#adm-fc-n').value));
      if (!isFinite(n) || n < 0) { errEl.textContent = 'Enter a whole number of followers.'; return; }
      const mode = b.dataset.admFc;
      const curU = D().snapshot().byEmail[email] || u;
      const curBoost = curU._boost || 0;
      const curReal = Math.max(0, curU._followers - curBoost);
      b.disabled = true;
      try {
        let newBoost = curBoost;
        if (mode === 'add') newBoost = curBoost + n;
        else if (mode === 'sub') {
          const fromBoost = Math.min(curBoost, n);
          newBoost = curBoost - fromBoost;
          const fromReal = n - fromBoost;
          if (fromReal > 0) await removeRealFollowers(email, fromReal);
        } else if (mode === 'set') {
          if (n >= curReal) newBoost = n - curReal;
          else { newBoost = 0; await removeRealFollowers(email, curReal - n); }
        }
        await C().saveUserOverride(email, { followersBoost: newBoost ? newBoost : null });
        audit('user.followers', `${email}: ${mode} ${n} → boost ${newBoost}`);
        await finishFollowers(email);
      } catch (e) { errEl.textContent = 'Failed: ' + (e && e.message || e); b.disabled = false; }
    }));
    async function finishFollowers(em) {
      await C().refreshAll();
      try { if (window.Social && Social.changed) Social.changed(); } catch (e) {}
      closeSheet(); renderAll(); toast('Followers updated', 'check');
    }
  }
  /* removes up to n real follow edges pointing AT targetEmail (oldest keys first) */
  async function removeRealFollowers(targetEmail, n) {
    if (n <= 0) return;
    const fm = C().followsMap() || {};
    const targetKey = C()._helpers.ekey(targetEmail);
    const actors = [];
    Object.keys(fm).forEach((aKey) => {
      const row = fm[aKey] || {};
      if (row[targetKey] || row[targetEmail]) actors.push({ actor: C()._helpers.dkey(aKey), at: num(row[targetKey] || row[targetEmail], 0) });
    });
    actors.sort((a, b) => a.at - b.at);
    const take = actors.slice(0, n);
    for (const a of take) {
      try { await C().remoteSetFollow(a.actor, targetEmail, false); } catch (e) {}
    }
    try {
      if (window.Social && Social._adminEdit && take.length) {
        const kill = {}; take.forEach((x) => { kill[x.actor] = 1; });
        Social._adminEdit((db) => {
          db.follows = (db.follows || []).filter((f) => !(low(f.target) === low(targetEmail) && kill[low(f.actor)]));
        });
      }
    } catch (e) {}
  }

  /* ── restrict / mute / ban sheet ───────────────────────────────────── */
  function openRestrictSheet(email) {
    email = low(email);
    const u = D().snapshot().byEmail[email]; if (!u) return;
    const ov = C().userOverride(email) || {};
    const ban = ov.ban || {};
    const sheet = openSheet(`
      <h3>Restrictions</h3>
      <p class="adm-sub">Apply a mute, temporary suspension or full login ban to <b>${esc(u.name || email)}</b>.</p>
      <div class="adm-card" style="border-radius:20px;gap:8px">
        <div class="adm-rowf between"><div><b style="font-size:12.5px">Mute (block posting & commenting)</b><p class="adm-hint">User can still sign in and listen.</p></div>${switchHtml(!!ov.muted, 'data-rs-mute')}</div>
        <div class="adm-rowf between"><div><b style="font-size:12.5px">Suspend / ban account</b><p class="adm-hint">Blocks login immediately and revokes the session.</p></div>${switchHtml(!!(ban && ban.on && !(ban.until && ban.until < Date.now())), 'data-rs-ban')}</div>
        <div class="adm-field"><b>Duration</b>
          <select class="adm-sel" id="adm-rs-dur">
            <option value="3600000">1 hour</option>
            <option value="86400000">24 hours</option>
            <option value="604800000">7 days</option>
            <option value="2592000000">30 days</option>
            <option value="0">Indefinite</option>
          </select>
        </div>
        <div class="adm-rowf between"><div><b style="font-size:12.5px">Block login</b><p class="adm-hint">Off = can log in but cannot post or comment.</p></div>${switchHtml(ban && ban.login !== false, 'data-rs-login')}</div>
      </div>
      <p class="adm-hint" id="adm-rs-err" style="color:#fca5a5"></p>
      <div class="adm-rowf" style="justify-content:space-between">
        <button class="adm-btn ghost" type="button" data-rs-clear>Clear all restrictions</button>
        <button class="adm-btn primary" type="button" data-rs-apply>Apply</button>
      </div>
    `);
    const muteSw = sheet.querySelector('[data-rs-mute]'), banSw = sheet.querySelector('[data-rs-ban]'), loginSw = sheet.querySelector('[data-rs-login]');
    [muteSw, banSw, loginSw].forEach((sw) => sw.addEventListener('click', () => sw.classList.toggle('on')));
    sheet.querySelector('[data-rs-clear]').addEventListener('click', async () => {
      try {
        await C().saveUserOverride(email, { ban: null, muted: null });
        audit('user.restrictions.clear', email);
        await C().refreshAll(); closeSheet(); renderAll(); toast('Restrictions cleared', 'check');
      } catch (e) { sheet.querySelector('#adm-rs-err').textContent = 'Failed: ' + (e && e.message || e); }
    });
    sheet.querySelector('[data-rs-apply]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const muted = muteSw.classList.contains('on'); const on = banSw.classList.contains('on'); const login = loginSw.classList.contains('on');
      const ms = Number(sheet.querySelector('#adm-rs-dur').value) || 0;
      const until = on && ms > 0 ? Date.now() + ms : 0;
      btn.disabled = true;
      try {
        await C().saveUserOverride(email, {
          muted: muted ? true : null,
          ban: on ? { on: true, until, login, at: Date.now() } : null,
        });
        const bits = [];
        if (muted) bits.push('muted');
        if (on) bits.push((login ? 'suspended ' : 'post/comment blocked ') + (until ? 'until ' + D().fdate(until) : 'indefinitely'));
        audit('user.restrictions', `${email}: ${bits.join(', ') || 'none'}`);
        await C().refreshAll(); closeSheet(); renderAll(); toast('Restrictions saved', 'lock');
      } catch (e) { sheet.querySelector('#adm-rs-err').textContent = 'Failed: ' + (e && e.message || e); btn.disabled = false; }
    });
  }

  /* ── delete user (typed DELETE confirmation) ──────────────────────── */
  async function deleteUserFlow(email) {
    email = low(email);
    const u = D().snapshot().byEmail[email]; if (!u) return;
    /* v2.8.6: the Owner (creator) account can never be deleted */
    const creator = String((C().creatorEmail && C().creatorEmail()) || window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com').toLowerCase();
    if (email === creator || u.owner) { toast('Owner account cannot be deleted', 'lock'); return; }
    const ok = await confirmTyped({
      title: 'Delete ' + (u.name || email) + ' permanently?',
      message: 'This removes the account, all posts, all comments, playlists, follows and revokes access immediately. This cannot be undone.',
      word: 'DELETE', confirm: 'Delete user',
    });
    if (!ok) return;
    /* v3.0.0: local tombstone + in-memory auth purge run first so the account
       vanishes from every list even if a network step below fails. */
    try { if (C().addTomb) C().addTomb('users', email); } catch (e) {}
    try { if (window.MoetifyAuth && MoetifyAuth.purgeUser) MoetifyAuth.purgeUser(email); } catch (e) {}
    try {
      const snap = D().snapshot();
      const myPosts = snap.posts.filter((p) => p.author === email);
      for (const p of myPosts) { try { await C().remoteDeletePost(p.id); } catch (e) {} }
      /* strip this user's comments from other posts */
      const otherPosts = snap.posts.filter((p) => p.author !== email);
      for (const p of otherPosts) {
        for (const c of (p.comments || [])) if (c.author === email) { try { await C().remoteDeleteComment(p.id, c.id); } catch (e) {} }
      }
      /* remove follow edges touching them */
      const fm = C().followsMap() || {};
      const tk = C()._helpers.ekey(email);
      for (const aKey of Object.keys(fm)) {
        const row = fm[aKey] || {};
        if (row[tk] || row[email]) { try { await C().remoteSetFollow(C()._helpers.dkey(aKey), email, false); } catch (e) {} }
        if (C()._helpers.dkey(aKey) === email) {
          for (const tKey of Object.keys(row)) { try { await C().remoteSetFollow(email, C()._helpers.dkey(tKey), false); } catch (e) {} }
        }
      }
      if (u.username) { try { await C().remoteReleaseUsername(low(u.username)); } catch (e) {} }
      await C().remoteDeleteUser(email);
      await C().clearUserOverride(email);
      /* local device state */
      try {
        if (window.Social && Social._adminEdit) {
          Social._adminEdit((db) => {
            db.posts = (db.posts || []).filter((p) => p && low(p.author) !== email);
            (db.posts || []).forEach((p) => { if (Array.isArray(p.comments)) p.comments = p.comments.filter((c) => c && low(c.author) !== email); });
            db.follows = (db.follows || []).filter((f) => f && low(f.actor) !== email && low(f.target) !== email);
            db.threads = (db.threads || []).filter((t) => t && low(t.a) !== email && low(t.b) !== email);
            db.playlists = (db.playlists || []).filter((pl) => pl && low(pl.owner) !== email);
          });
        }
      } catch (e) {}
      try {
        /* v3.0.0: purge through the auth module (memory cache + disk + vault)
           instead of editing the raw localStorage blob behind its back. */
        if (window.MoetifyAuth && MoetifyAuth.purgeUser) MoetifyAuth.purgeUser(email);
        else {
          const K = 'moetify.auth.users.v1';
          const db = JSON.parse(localStorage.getItem(K) || '{}') || {};
          Object.keys(db).forEach((k) => { const x = db[k]; if (x && low(x.email || k) === email) delete db[k]; });
          localStorage.setItem(K, JSON.stringify(db));
        }
        /* v2.8.6: wipe local profile backup + cached cloud account so a
           deleted account can never come back from device storage */
        try { localStorage.removeItem('moetify.auth.profilebackup.v1.' + C()._helpers.ekey(email)); } catch (e2) {}
        try { const acct = JSON.parse(localStorage.getItem('moetify.cloud.account.v1') || 'null'); if (acct && low(acct.email) === email) { localStorage.removeItem('moetify.cloud.account.v1'); localStorage.removeItem('moetify.cloud.tokens.v1'); } } catch (e2) {}
        /* local popups/notifications aimed at them are gone too */
        try { const seen = JSON.parse(localStorage.getItem('moetify.admin.popSeen.v1') || '{}') || {}; void seen; } catch (e2) {}
      } catch (e) {}
      audit('user.delete', `${email} (${u.name || ''}) — account, content and follows removed`);
      await C().refreshAll();
      closeSheet(); renderAll(); toast('User deleted', 'trash');
    } catch (e) { toast('Delete failed: ' + (e && e.message || e), 'sad'); }
  }

  /* ══════════════════════════════════════════════════════════════════════
     TAB · CONTENT MODERATION
     ══════════════════════════════════════════════════════════════════════ */
  function htmlContent() {
    const kinds = [['posts', 'Posts'], ['comments', 'Comments'], ['chats', 'Chats'], ['playlists', 'Playlists']];
    return `
      <div class="adm-card">
        <div class="adm-rowf">${kinds.map(([k, lb]) => `<button class="adm-chip ${S.contentKind === k ? 'on' : ''}" type="button" data-adm-ck="${k}">${lb}</button>`).join('')}</div>
        <input class="adm-inp" id="adm-content-q" type="search" placeholder="Search by keyword, username or email…" value="${esc(S.contentQ)}" autocomplete="off" spellcheck="false">
        <span class="adm-hint">Every post, comment, chat and playlist in the app. Edit carefully — actions are logged.</span>
      </div>
      <div class="adm-list" id="adm-content-list"></div>
    `;
  }
  function htmlContentList(snap) {
    snap = snap || (S.lastSnap = D().snapshot());
    const q = low(S.contentQ);
    const who = (em) => (snap.byEmail[em] && (snap.byEmail[em].name || snap.byEmail[em].username)) || String(em || '').split('@')[0];
    if (S.contentKind === 'posts') {
      const list = snap.posts.filter((p) => !q || [p.text, p._author && p._author.username, p.author, p._author && p._author.name, p.id].some((x) => low(x).indexOf(q) >= 0));
      if (!list.length) return emptyBox('No posts match.');
      const thumb = (src) => { src = String(src || ''); return /^(https?:\/\/|data:image\/|assets\/)/i.test(src) ? `<img class="adm-c-thumb" src="${esc(src)}" alt="" loading="lazy">` : ''; };
      return `<div class="adm-hint" style="padding:0 2px">${list.length} post${list.length === 1 ? '' : 's'}</div>` + list.slice(0, S.contentLimit).map((p) => {
        const au = snap.byEmail[p.author] || p._author || {};
        const art = p.track && (p.track.artworkUrl || p.track.thumbnail || '') ? thumb(p.track.artworkUrl || p.track.thumbnail) : '';
        return `<div class="adm-card" style="border-radius:20px;padding:13px;gap:8px">
        <div class="adm-rowf between">
          <div class="adm-rowf" style="gap:10px;align-items:center">${fav(au, false)}<div class="adm-item-main"><b>${esc(p._author && (p._author.name || p._author.username) || who(p.author))}${p.pinned ? ' <span class="adm-chip on">Pinned</span>' : ''}${p.editedAt ? ' <span class="adm-chip">Edited</span>' : ''}</b><span>${esc(p.author)} · ${D().fdate(p.createdAt)}</span></div></div>
        </div>
        ${p.text ? `<div class="adm-pre" style="font-size:13px;color:var(--ink)">${esc(p.text)}</div>` : ''}
        ${p.track ? `<div class="adm-rowf" style="gap:9px;align-items:center">${art || '<span class="adm-c-thumb ph">♪</span>'}<span class="adm-hint">♪ ${esc(p.track.title || '')} — ${esc(p.track.artist || '')}</span></div>` : ''}
        ${p.photo ? `<img class="adm-c-img" src="${esc(p.photo)}" alt="" loading="lazy">` : ''}${p.video ? `<span class="adm-hint">video attachment</span>` : ''}
        <span class="adm-hint">${Math.max(p.likes, p.statLikes || 0)} likes · ${Math.max(p.commentCount, p.statComments || 0)} comments · id ${esc(p.id)}</span>
        <div class="adm-rowf">
          ${toneBtn('Edit text', `data-adm-pe="${esc(p.id)}"`, 'sm')}
          ${toneBtn(p.pinned ? 'Unpin' : 'Pin to top', `data-adm-pp="${esc(p.id)}"`, 'sm')}
          ${toneBtn('Delete', `data-adm-pd="${esc(p.id)}"`, 'sm danger')}
        </div>
      </div>`; }).join('') + (list.length > S.contentLimit ? `<button class="adm-btn ghost block" type="button" data-adm-more="posts">Show more (${list.length - S.contentLimit} left)</button>` : '');
    }
    if (S.contentKind === 'comments') {
      const list = snap.comments.filter((c) => !q || [c.text, c.author, who(c.author), c._post && c._post.text].some((x) => low(x).indexOf(q) >= 0));
      if (!list.length) return emptyBox('No comments match.');
      return `<div class="adm-hint" style="padding:0 2px">${list.length} comment${list.length === 1 ? '' : 's'}</div>` + list.slice(0, S.contentLimit).map((c) => `<div class="adm-card" style="border-radius:20px;padding:13px;gap:7px">
        <div class="adm-rowf" style="gap:10px;align-items:center">${fav(snap.byEmail[c.author] || { email: c.author }, false)}<div class="adm-item-main"><b>${esc(who(c.author))}</b><span>${esc(c.author)} · ${D().fdate(c.createdAt)}</span></div></div>
        <div class="adm-pre" style="font-size:13px;color:var(--ink)">${esc(c.text)}</div>
        <span class="adm-hint">on post: ${esc(String((c._post && c._post.text) || '(media post)').slice(0, 90))}</span>
        <div class="adm-rowf">
          ${toneBtn('Edit', `data-adm-ce="${esc(c.id)}" data-pid="${esc(c.postId)}"`, 'sm')}
          ${toneBtn('Delete', `data-adm-cd="${esc(c.id)}" data-pid="${esc(c.postId)}"`, 'sm danger')}
        </div>
      </div>`).join('') + (list.length > S.contentLimit ? `<button class="adm-btn ghost block" type="button" data-adm-more="comments">Show more (${list.length - S.contentLimit} left)</button>` : '');
    }
    if (S.contentKind === 'chats') {
      const ths = snap.threads || [];
      const list = ths.filter((t) => !q || [t.a, t.b, who(t.a), who(t.b), t.preview, t.id].some((x) => low(x).indexOf(q) >= 0));
      if (!list.length) return emptyBox('No chats match.');
      return `<div class="adm-hint" style="padding:0 2px">${list.length} chat${list.length === 1 ? '' : 's'}</div>` + list.slice(0, S.contentLimit).map((t) => `<div class="adm-card" style="border-radius:20px;padding:13px;gap:8px">
        <div class="adm-rowf between">
          <div class="adm-rowf" style="gap:8px;align-items:center">${fav(t._a || { email: t.a }, false)}${fav(t._b || { email: t.b }, false)}<div class="adm-item-main"><b>${esc(who(t.a))} ⇄ ${esc(who(t.b))}</b><span>${esc(t.a)} · ${esc(t.b)}</span><em>${t.msgCount} message${t.msgCount === 1 ? '' : 's'} · last ${D().fdate(t.lastAt || t.createdAt)}</em></div></div>
        </div>
        ${t.preview ? `<div class="adm-pre" style="font-size:13px;color:var(--ink)">${esc(String(t.preview).slice(0, 220))}</div>` : ''}
        <div class="adm-rowf">
          ${toneBtn('Delete chat', `data-adm-thd="${esc(t.id)}"`, 'sm danger')}
        </div>
      </div>`).join('') + (list.length > S.contentLimit ? `<button class="adm-btn ghost block" type="button" data-adm-more="chats">Show more (${list.length - S.contentLimit} left)</button>` : '');
    }
    const list = snap.playlists.filter((pl) => !q || [pl.name, pl.desc, pl.owner, who(pl.owner)].some((x) => low(x).indexOf(q) >= 0) || pl.tracks.some((t) => low(t.title).indexOf(q) >= 0));
    if (!list.length) return emptyBox('No playlists match.');
    return `<div class="adm-hint" style="padding:0 2px">${list.length} playlist${list.length === 1 ? '' : 's'}</div>` + list.slice(0, S.contentLimit).map((pl) => `<button class="adm-item" type="button" data-adm-pl-open="${esc(pl.id)}" data-adm-pl-owner="${esc(pl.owner || '')}">
      ${fav(pl._owner || { name: pl.owner || 'Playlist' }, false)}
      <span class="adm-item-main"><b>${esc(pl.name)}</b><span>by ${esc(who(pl.owner))} · ${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'} · ${esc(pl._source || '')}</span><em>${esc(pl.desc || '')}</em></span>
      <span class="adm-chip">View</span>
    </button>`).join('');
  }
  function paintContentList() {
    const el = document.getElementById('adm-content-list');
    if (el) el.innerHTML = htmlContentList();
  }

  /* ── social local-state edit bridge is added in social.js; cloud is direct ── */
  function localEdit(fn) { try { if (window.Social && Social._adminEdit) Social._adminEdit(fn); } catch (e) { console.warn('[admin] localEdit', e); } }

  /* edit post text (with optional "edited" tag) */
  function openEditPost(postId) {
    const p = D().snapshot().posts.find((x) => x.id === postId);
    if (!p) return;
    const sheet = openSheet(`
      <h3>Edit post</h3>
      <p class="adm-sub">Author: <b>${esc(p._author && (p._author.name || p._author.username) || p.author)}</b> · ${D().fdate(p.createdAt)}</p>
      <div class="adm-field"><b>Post text</b><textarea class="adm-ta" id="adm-pedit-text" maxlength="2000">${esc(p.text || '')}</textarea></div>
      <label class="adm-rowf" style="font-size:12px;color:var(--dim);gap:8px">${switchHtml(true, 'id="adm-pedit-tag"')} <span>Show an "edited" tag on the post</span></label>
      <div class="adm-rowf" style="gap:10px">
        <div class="adm-field" style="flex:1"><b>Visible likes</b><input class="adm-inp" id="adm-pedit-likes" type="number" inputmode="numeric" min="0" step="1" value="${Math.max(0, Number(p.statLikes != null ? p.statLikes : p.likes) || 0)}"></div>
        <div class="adm-field" style="flex:1"><b>Visible comments</b><input class="adm-inp" id="adm-pedit-cmts" type="number" inputmode="numeric" min="0" step="1" value="${Math.max(0, Number(p.statComments != null ? p.statComments : p.commentCount) || 0)}"></div>
      </div>
      <p class="adm-hint">Shown as the post's like and comment numbers, even before that many real reactions arrive.</p>
      <p class="adm-hint" id="adm-pedit-err" style="color:#fca5a5"></p>
      <div class="adm-rowf" style="justify-content:flex-end">
        <button class="adm-btn ghost" type="button" data-pe-cancel>Cancel</button>
        <button class="adm-btn primary" type="button" data-pe-save>Save</button>
      </div>
    `);
    const tagSw = sheet.querySelector('#adm-pedit-tag');
    tagSw.addEventListener('click', () => tagSw.classList.toggle('on'));
    sheet.querySelector('[data-pe-cancel]').addEventListener('click', closeSheet);
    sheet.querySelector('[data-pe-save]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const text = String(sheet.querySelector('#adm-pedit-text').value || '').trim();
      const showTag = tagSw.classList.contains('on');
      if (!text) { sheet.querySelector('#adm-pedit-err').textContent = 'Post text cannot be empty — delete it instead if unwanted.'; return; }
      btn.disabled = true; btn.innerHTML = '<span class="adm-spin"></span>';
      try {
        const statLikes = Math.max(0, Math.floor(Number(sheet.querySelector('#adm-pedit-likes').value) || 0));
        const statComments = Math.max(0, Math.floor(Number(sheet.querySelector('#adm-pedit-cmts').value) || 0));
        await C().remoteUpdatePost(postId, { text, statLikes, statComments });
        localEdit((db) => { const x = (db.posts || []).find((q) => q && q.id === postId); if (x) { x.text = text; x.statLikes = statLikes; x.statComments = statComments; } });
        await C().setPostTag(postId, showTag ? { editedAt: Date.now() } : null);
        audit('post.edit', `${postId} (${p.author}) → "${text.slice(0, 60)}"${showTag ? ' [edited tag]' : ''}`);
        await C().refreshAll();
        closeSheet(); renderAll(); toast('Post updated', 'check');
      } catch (e) { sheet.querySelector('#adm-pedit-err').textContent = 'Save failed: ' + (e && e.message || e); btn.disabled = false; btn.textContent = 'Save'; }
    });
  }
  async function deletePostFlow(postId) {
    const p = D().snapshot().posts.find((x) => x.id === postId); if (!p) return;
    const ok = await confirmTyped({ title: 'Delete this post?', message: 'The post and all its comments will be removed permanently for everyone.', word: 'DELETE', confirm: 'Delete post' });
    if (!ok) return;
    try {
      await C().remoteDeletePost(postId);
      localEdit((db) => { db.posts = (db.posts || []).filter((q) => q && q.id !== postId); });
      await C().setPinned(postId, false);
      await C().setPostTag(postId, null);
      audit('post.delete', `${postId} by ${p.author}: "${String(p.text || '').slice(0, 60)}"`);
      await C().refreshAll();
      renderAll(); toast('Post deleted', 'trash');
    } catch (e) { toast('Delete failed: ' + (e && e.message || e), 'sad'); }
  }
  async function togglePinPost(postId) {
    const p = D().snapshot().posts.find((x) => x.id === postId); if (!p) return;
    const on = !p.pinned;
    try {
      await C().setPinned(postId, on);
      audit(on ? 'post.pin' : 'post.unpin', `${postId} by ${p.author}`);
      renderAll(); toast(on ? 'Pinned to top of feed' : 'Unpinned', 'check');
    } catch (e) { toast('Pin failed', 'sad'); }
  }
  function openEditComment(postId, commentId) {
    const c = D().snapshot().comments.find((x) => x.id === commentId && x.postId === postId);
    if (!c) return;
    const sheet = openSheet(`
      <h3>Edit comment</h3>
      <p class="adm-sub">Author: <b>${esc(c.author)}</b> · ${D().fdate(c.createdAt)}</p>
      <div class="adm-field"><b>Comment text</b><textarea class="adm-ta" id="adm-cedit-text" maxlength="600">${esc(c.text || '')}</textarea></div>
      <p class="adm-hint" id="adm-cedit-err" style="color:#fca5a5"></p>
      <div class="adm-rowf" style="justify-content:flex-end">
        <button class="adm-btn ghost" type="button" data-ce-cancel>Cancel</button>
        <button class="adm-btn primary" type="button" data-ce-save>Save</button>
      </div>
    `);
    sheet.querySelector('[data-ce-cancel]').addEventListener('click', closeSheet);
    sheet.querySelector('[data-ce-save]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const text = String(sheet.querySelector('#adm-cedit-text').value || '').trim();
      if (!text) { sheet.querySelector('#adm-cedit-err').textContent = 'Comment cannot be empty.'; return; }
      btn.disabled = true; btn.innerHTML = '<span class="adm-spin"></span>';
      try {
        await C().remoteUpdateComment(postId, commentId, { text });
        localEdit((db) => { const p = (db.posts || []).find((q) => q && q.id === postId); if (p && Array.isArray(p.comments)) p.comments.forEach((x) => { if (x && x.id === commentId) x.text = text; }); });
        audit('comment.edit', `${commentId} on ${postId} (${c.author}) → "${text.slice(0, 60)}"`);
        await C().refreshAll();
        closeSheet(); renderAll(); toast('Comment updated', 'check');
      } catch (e) { sheet.querySelector('#adm-cedit-err').textContent = 'Save failed: ' + (e && e.message || e); btn.disabled = false; btn.textContent = 'Save'; }
    });
  }
  async function deleteCommentFlow(postId, commentId) {
    const c = D().snapshot().comments.find((x) => x.id === commentId && x.postId === postId); if (!c) return;
    const ok = await confirmTyped({ title: 'Delete this comment?', message: 'It will disappear from the post for everyone.', confirm: 'Delete comment' });
    if (!ok) return;
    try {
      await C().remoteDeleteComment(postId, commentId);
      localEdit((db) => { const p = (db.posts || []).find((q) => q && q.id === postId); if (p && Array.isArray(p.comments)) p.comments = p.comments.filter((x) => !(x && x.id === commentId)); });
      audit('comment.delete', `${commentId} on ${postId} by ${c.author}`);
      await C().refreshAll();
      renderAll(); toast('Comment deleted', 'trash');
    } catch (e) { toast('Delete failed: ' + (e && e.message || e), 'sad'); }
  }

  async function deleteChatFlow(threadId) {
    const t = (D().snapshot().threads || []).find((x) => x.id === threadId); if (!t) return;
    const ok = await confirmTyped({ title: 'Delete this chat permanently?', message: 'Every message in this chat is removed for both people and can never come back after refresh or update.', word: 'DELETE', confirm: 'Delete chat' });
    if (!ok) return;
    try {
      await C().remoteDeleteThread(threadId);
      localEdit((db) => { db.threads = (db.threads || []).filter((x) => x && x.id !== threadId); });
      audit('thread.delete', `${threadId} (${t.a} ⇄ ${t.b}, ${t.msgCount} messages)`);
      await C().refreshAll();
      renderAll(); toast('Chat deleted permanently', 'trash');
    } catch (e) { toast('Delete failed: ' + (e && e.message || e), 'sad'); }
  }

  /* playlist inspector + track removal */
  function localOwnerIsMe(owner) {
    try {
      const em = (window.MoetifyAuth && MoetifyAuth.email && MoetifyAuth.email && MoetifyAuth.email()) || '';
      return !!em && String(owner || '').toLowerCase() === String(em).toLowerCase();
    } catch (e) { return false; }
  }

  function openPlaylistSheet(plId, owner) {
    const snap = D().snapshot();
    const pl = snap.playlists.find((x) => x.id === plId && (!owner || x.owner === owner)) || snap.playlists.find((x) => x.id === plId); if (!pl) return;
    const covers = [];
    pl.tracks.forEach((t) => { if (t.thumbnail && gmSafeUrl(t.thumbnail) && covers.indexOf(t.thumbnail) < 0) covers.push(t.thumbnail); });
    const coverRaw = gmSafeUrl(pl.cover || '');
    /* library covers live one-per-key in the content-addressed vault */
    let vaultCover = '';
    if (!coverRaw) { try { if (window.L && L.getPlaylist && pl._source === 'library') { const lp = L.getPlaylist(pl.id); if (lp && lp.cover) vaultCover = gmSafeUrl(lp.cover); } } catch (e) {} }
    const coverImg = coverRaw || vaultCover;
    const ownerName = (pl._owner && (pl._owner.name || pl._owner.username)) || String(pl.owner || '').split('@')[0];
    const total = pl.tracks.reduce((n, t) => n + (Number(t.duration_sec) || 0), 0);
    const heroCover = coverImg
      ? `<span class="adm-plhero-art" style="background-image:url('${esc(coverImg)}')"></span>`
      : (covers.length >= 4
        ? `<span class="adm-plhero-art adm-plhero-mosaic">${covers.slice(0, 4).map((c) => `<i style="background-image:url('${esc(c)}')"></i>`).join('')}</span>`
        : `<span class="adm-plhero-art adm-plhero-art1" style="background-image:linear-gradient(150deg, #52525b, #18181b)">${covers[0] ? `<i style="background-image:url('${esc(covers[0])}')"></i>` : '<b>♪</b>'}</span>`);
    const sheet = openSheet(`
      <div class="adm-plhero">
        ${heroCover}
        <div class="adm-plhero-txt">
          <span class="adm-plhero-kicker">Playlist</span>
          <h3>${esc(pl.name)}</h3>
          ${pl.desc ? `<p class="adm-sub">${esc(pl.desc)}</p>` : ''}
          <div class="adm-rowf" style="gap:6px;flex-wrap:wrap">
            <span class="adm-chip${pl.visibility === 'private' ? '' : ' ok'}">${pl.visibility === 'private' ? 'Private' : 'Public'}</span>
            <span class="adm-chip">${esc(pl._source || '')}</span>
            <span class="adm-hint">by ${esc(ownerName)} · ${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'}${total ? ' · ' + gmFmtDur(total) : ''}</span>
          </div>
        </div>
      </div>
      <div class="adm-rowf adm-placts">
        <button class="adm-btn primary sm" type="button" data-pl-play ${pl.tracks.length ? '' : 'disabled'}>▶ Play all</button>
        <button class="adm-btn ghost sm" type="button" data-pl-shuffle ${pl.tracks.length ? '' : 'disabled'}>⤨ Shuffle</button>
        <button class="adm-btn ghost sm" type="button" data-pl-addlib>Add to library</button>
        <button class="adm-btn danger sm" type="button" data-pl-del>Delete playlist</button>
        <button class="adm-btn ghost sm" type="button" data-pl-close>Close</button>
      </div>
      <div class="adm-list adm-pltrack-list" id="adm-pl-tracks">
        ${pl.tracks.length ? pl.tracks.map((t, idx) => `<div class="adm-pltrack">
          <button class="adm-pltrack-main" type="button" data-pl-play="${idx}">
            <span class="adm-pltrack-n">${idx + 1}</span>
            <span class="adm-pltrack-art">${t.thumbnail && gmSafeUrl(t.thumbnail) ? `<img src="${esc(t.thumbnail)}" alt="" loading="lazy">` : '♪'}</span>
            <span class="adm-item-main"><b>${esc(t.title || '')}</b><span>${esc(t.artist || '')}</span></span>
            ${t.duration_sec ? `<em>${gmFmtDur(t.duration_sec)}</em>` : ''}
            <span class="adm-pltrack-go">▶</span>
          </button>
          <button class="adm-btn sm danger ghost" type="button" data-pl-rm="${esc(t.video_id)}" aria-label="Remove song">Remove</button>
        </div>`).join('') : '<p class="adm-sub">This playlist has no songs yet.</p>'}
      </div>
    `, 'adm-playlist-sheet');
    const q = (sel) => sheet.querySelector(sel);
    q('[data-pl-close]').addEventListener('click', closeSheet);
    function playFrom(startIdx, shuffle) {
      const tracks = pl.tracks.map((t) => ({ video_id: t.video_id, title: t.title, artist: t.artist || '', thumbnail: t.thumbnail || '', duration_sec: Number(t.duration_sec) || 0 }));
      try {
        if (!window.Player || !Player.playList) { toast('Player not ready', 'sad'); return; }
        closeSheet();
        Player.playList(tracks, startIdx, shuffle ? { shuffle: true } : undefined);
        toast(shuffle ? 'Shuffling ' + pl.name : 'Playing ' + pl.name, 'play');
      } catch (e) { toast('Could not play: ' + (e && e.message || e), 'sad'); }
    }
    sheet.querySelectorAll('[data-pl-play]').forEach((b) => b.addEventListener('click', () => playFrom(Number(b.dataset.plPlay) || 0, false)));
    if (q('[data-pl-shuffle]')) q('[data-pl-shuffle]').addEventListener('click', () => playFrom(Math.floor(Math.random() * Math.max(1, pl.tracks.length)), true));
    async function afterEdit(removed) {
      audit(removed ? 'playlist.track.remove' : 'playlist.delete', removed ? `${pl.id} "${pl.name}" (owner ${pl.owner}) · removed ${removed}` : `${pl.id} "${pl.name}" (owner ${pl.owner})`);
      try { await C().refreshAll(); } catch (e) {}
      renderAll();
      if (removed) openPlaylistSheet(plId, owner);
      else { closeSheet(); toast('Playlist deleted', 'check'); return; }
      toast('Song removed', 'check');
    }
    sheet.querySelectorAll('[data-pl-rm]').forEach((b) => b.addEventListener('click', () => {
      const vid = b.dataset.plRm;
      if (pl._source === 'library') { try { L.removeFromPlaylist(pl.id, vid); } catch (e) {} }
      if (pl._source === 'cloud') {
        C().remoteRemovePlaylistTrack(pl.owner, pl.id, vid).catch((e) => toast('Cloud remove failed: ' + (e && e.message || e), 'sad'));
      } else {
        localEdit((db) => { const x = (db.playlists || []).find((p) => p && p.id === pl.id); if (x) x.tracks = (x.tracks || []).filter((q2) => String(q2.video_id || q2.videoId || '') !== String(vid)); });
      }
      afterEdit(vid);
    }));
    /* v2.9.4: copy any user's playlist into the admin's own on-device library */
    q('[data-pl-addlib]').addEventListener('click', () => {
      try {
        if (!window.L || typeof L.createPlaylist !== 'function') { toast('Library not ready', 'sad'); return; }
        const tracks = (pl.tracks || []).map((t) => ({
          video_id: String(t.video_id || ''), title: String(t.title || ''), artist: String(t.artist || ''),
          thumbnail: String(t.thumbnail || ''), duration_sec: Number(t.duration_sec) || 0,
        })).filter((t) => t.video_id);
        const name = String(pl.name || 'Playlist').trim() || 'Playlist';
        const lib = (L.playlistsAll ? L.playlistsAll() : []) || [];
        const existing = lib.find((x) => x && String(x.name || '').trim().toLowerCase() === name.toLowerCase());
        if (existing) {
          const have = new Set((existing.tracks || []).map((t) => String(t.video_id || '')));
          const add = tracks.filter((t) => !have.has(t.video_id));
          if (!add.length) { toast('Already in your library', 'check'); return; }
          add.slice().reverse().forEach((t) => { try { L.addToPlaylist(existing.id, t); } catch (e) {} });
          toast('Added ' + add.length + ' song' + (add.length === 1 ? '' : 's') + ' to ' + (existing.name || name), 'check');
        } else {
          const copy = L.createPlaylist(name, tracks, { desc: pl.desc || '', visibility: pl.visibility === 'private' ? 'private' : 'public' });
          toast('Added "' + (copy && copy.name || name) + '" to your library', 'check');
        }
        audit('playlist.copy', `${pl.id} "${name}" (owner ${pl.owner}) -> admin library`);
      } catch (e) { toast('Could not add: ' + (e && e.message || e), 'sad'); }
    });
    q('[data-pl-del]').addEventListener('click', async () => {
      const ok = await confirmTyped({ title: 'Delete "' + pl.name + '"?', message: 'The playlist will be removed for its owner (' + pl.owner + ') and can never come back.', confirm: 'Delete playlist' });
      if (!ok) return;
      if (localOwnerIsMe(pl.owner)) {
        try { L.deletePlaylist(pl.id); } catch (e) {}
        /* record the local tombstone so the library backup does not resurrect it */
        try { if (window.L && L.tombstone) L.tombstone(pl.id); } catch (e) {}
      }
      /* v2.8.6: always delete the cloud + backup copies and write a tombstone */
      try { await C().remoteDeletePlaylist(pl.owner, pl.id); } catch (e) { toast('Cloud delete failed: ' + (e && e.message || e), 'sad'); }
      localEdit((db) => { db.playlists = (db.playlists || []).filter((p) => p && p.id !== pl.id); });
      afterEdit('');
    });
  }

  /* ── USER INSPECTOR ────────────────────────────────────────────────── */
  function openUserInspector(email) {
    email = low(email);
    const snap = D().snapshot();
    const u = snap.byEmail[email];
    if (!u) { toast('User no longer exists', 'sad'); return; }
    const listen = (C().listeningMap && (C().listeningMap()[C().overrideKey(email)] || C().listeningMap()[email])) || null;
    const live = listen && Date.now() - num(listen.at, 0) < 90000 ? listen : null;
    const recent = (live && Array.isArray(live.recent) ? live.recent : []).slice(0, 8);
    const myPosts = snap.posts.filter((p) => p.author === email).slice(0, 30);
    const myComments = snap.comments.filter((c) => c.author === email).slice(0, 30);
    const myPls = snap.playlists.filter((p) => p.owner === email);
    const myThreads = (snap.threads || []).filter((t) => low(t.a) === email || low(t.b) === email).sort((x, y) => (y.lastAt || 0) - (x.lastAt || 0));
    const myMedia = gmUserMedia(email, snap, myThreads);
    const gm = gmActive();
    const viewingThis = !!(gm && low(gm.email) === email);
    const selfSigned = gmSessionEmail() === email;
    const r = u._restriction || {};
    const badgeNames = { pink: 'Pink Verified', vip: 'VIP', creator: 'Creator', staff: 'Staff', founding: 'Founding Member', og: 'OG Listener' };
    const badgesLine = (window.Admin && Admin.badgeInline && u.admBadges && u.admBadges.length) ? `<div class="adm-badge-row">${u.admBadges.map((b) => typeof b === 'string' ? `<span class="adm-badge${b === 'pink' ? ' pink' : ''}">${esc(badgeNames[b] || b)}</span>` : `<span class="adm-badge">${b.icon ? esc(b.icon) + ' ' : ''}${esc(b.label || '')}</span>`).join('')}</div>` : '';
    const godBlock = viewingThis
      ? `<div class="adm-god-banner"><span>Logged in as <b>${esc(u.name || 'Listener')}</b> · ${esc(email)}</span><button class="adm-btn sm" type="button" data-adm-god-exit>Exit god mode</button></div>`
      : selfSigned
        ? `<div class="adm-god-note">Signed in as this account on this device.</div>`
        : `<button class="adm-god-btn" type="button" data-adm-u-god><span class="adm-god-ic">▶</span><span><b>Login as ${esc(u.name || 'Listener')}</b><em>God mode · profile, chats, media, private playlists</em></span></button>`;
    const html = `
      <div class="adm-rowf" style="gap:12px">
        ${fav(u, u._online, true)}
        <div class="adm-item-main" style="flex:1">
          <b style="font-size:16px">${esc(u.name || 'Listener')}${window.Admin && Admin.badgeInline ? Admin.badgeInline(u) : ''}</b>
          <span>@${esc(u.username || '—')} · ${esc(u.email)}</span>
          <em>${u._online ? '● Online now' : 'Offline'}</em>
        </div>
        ${u._verified ? '<span class="adm-chip pink adm-chip-v"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.6l2.6 1.9 3.2-.2 1 3.1 2.7 1.7-.9 3.1.9 3.1-2.7 1.7-1 3.1-3.2-.2L12 22.4l-2.6-1.9-3.2.2-1-3.1-2.7-1.7.9-3.1-.9-3.1 2.7-1.7 1-3.1 3.2.2L12 1.6z"/><path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#2a0a1e" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>Verified</span>' : ''}
        ${u.privateAccount ? '<span class="adm-chip priv">Private</span>' : ''}
      </div>
      ${badgesLine}
      ${godBlock}
      ${u.bio ? `<p class="adm-sub">${esc(u.bio)}</p>` : ''}
      <div class="adm-rowf">
        ${toneBtn('Edit profile', 'data-adm-u-edit')}
        ${toneBtn('Badges', 'data-adm-u-badges')}
        ${toneBtn('Followers', 'data-adm-u-followers')}
        ${toneBtn(u.privateAccount ? 'Make public' : 'Make private', 'data-adm-u-private', u.privateAccount ? '' : 'danger')}
        ${toneBtn('Send popup', 'data-adm-u-popup')}
        ${toneBtn('Send update popup', 'data-adm-u-update')}
        ${toneBtn(u._banned || u._muted ? 'Restrictions' : 'Restrict', 'data-adm-u-restrict', (u._banned || u._muted) ? 'danger' : '')}
        ${toneBtn('Delete user', 'data-adm-u-delete', 'danger')}
      </div>
      ${viewingThis ? `<div class="adm-rowf adm-god-quick">
        <button class="adm-btn sm primary" type="button" data-adm-god-profile>Open profile</button>
        <button class="adm-btn sm ghost" type="button" data-adm-god-inbox>Open inbox</button>
        <button class="adm-btn sm ghost" type="button" data-adm-god-playlists>Open playlists</button>
        <button class="adm-btn sm ghost" type="button" data-adm-god-edit>Edit my profile</button>
      </div>` : ''}
      <div class="adm-card">
        <div class="adm-card-title"><h3>Account</h3></div>
        <dl class="adm-kv">
          <dt>User ID</dt><dd class="adm-mono">${esc(u.id)}</dd>
          <dt>Joined</dt><dd>${D().fdate(u.createdAt)}</dd>
          <dt>App version</dt><dd>${u._appVersion ? `v${esc(u._appVersion)}${u._appVersionAt ? ' · ' + D().fdate(u._appVersionAt) : ''}` : '—'}</dd>
          <dt>Last active</dt><dd>${u._lastSeen ? D().fdate(u._lastSeen) : '—'}</dd>
          <dt>Status</dt><dd>${u._banned ? (r.until ? 'Suspended until ' + D().fdate(r.until) : 'Suspended (indefinite)') : (u._muted ? 'Muted' : 'Active')}</dd>
          <dt>Privacy</dt><dd>${u.privateAccount ? 'Private - hidden from everyone else' : 'Public'}</dd>
          <dt>Followers</dt><dd>${u._followers}${u._boost ? ` (real ${Math.max(0, u._followers - u._boost)} + admin ${u._boost})` : ''}</dd>
          <dt>Following</dt><dd>${u._following}</dd>
          <dt>Chats</dt><dd>${myThreads.length} · ${myThreads.reduce((n, t) => n + (t.msgCount || 0), 0)} messages</dd>
          <dt>Playlists</dt><dd>${myPls.length}</dd>
        </dl>
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>Chats (${myThreads.length})</h3><span>tap to read</span></div>
        ${myThreads.length ? `<div class="adm-list">${myThreads.map((t) => {
          const peer = gmPeerOf(t, email);
          const last = t.msgs && t.msgs.length ? t.msgs[t.msgs.length - 1] : null;
          const full = gmThreadForAdmin(t);
          const mc = full.msgs.filter((m) => m.from === email && m.media).length;
          const preview = last ? (last.text || (last.track ? '♪ ' + last.track : '[media]')) : 'No messages yet';
          return `<button class="adm-item adm-chat-row" type="button" data-adm-chat="${esc(t.id)}" data-adm-chat-email="${esc(email)}">
            <div class="adm-item-main"><b>${esc(peer.name)} <span class="adm-hint">${esc(peer.key)}</span></b><span>${esc(String(preview).slice(0, 90))}</span></div>
            <em>${t.msgCount} msg${mc ? ` · ${mc} media` : ''}<br>${t.lastAt ? fmtAgo(t.lastAt) : ''}</em>
          </button>`;
        }).join('')}</div>` : `<p class="adm-sub">No chats yet.</p>`}
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>Shared media (${myMedia.length})</h3><span>photos & videos</span></div>
        ${myMedia.length ? `<div class="adm-media-grid">${myMedia.slice(0, 24).map((m, i) => `<button class="adm-media-tile" type="button" data-adm-media="${i}" data-adm-media-email="${esc(email)}">
          ${m.kind === 'video' ? `<video src="${esc(m.url)}" muted playsinline preload="metadata"></video><i class="adm-media-play">▶</i>` : `<img src="${esc(m.url)}" alt="" loading="lazy">`}
        </button>`).join('')}</div>${myMedia.length > 24 ? `<span class="adm-hint">Showing newest 24 of ${myMedia.length}</span>` : ''}` : `<p class="adm-sub">No photos or videos shared yet.</p>`}
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>Songs shared (${myThreads.reduce((n, t) => n + gmThreadForAdmin(t).msgs.filter((m) => m.from === email && m.track).length, 0)})</h3></div>
        ${(() => { const rows = []; myThreads.forEach((t) => gmThreadForAdmin(t).msgs.forEach((m) => { if (m.from === email && m.track) rows.push({ t: m.track, at: m.at, peer: gmPeerOf(t, email).name }); })); rows.sort((a, b) => (b.at || 0) - (a.at || 0)); return rows.length ? `<div class="adm-list">${rows.slice(0, 20).map((x) => `<div class="adm-item"><div class="adm-item-main"><b>${esc(x.t.title)}</b><span>${esc(x.t.artist || '')} · to ${esc(x.peer)}</span></div><em>${x.at ? fmtAgo(x.at) : ''}</em></div>`).join('')}</div>` : `<p class="adm-sub">No songs shared in chats yet.</p>`; })()}
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>Playlists (${myPls.length})</h3><span>tap to open</span></div>
        ${myPls.length ? `<div class="adm-plgrid">${myPls.map((pl) => {
          const cov = gmSafeUrl(pl.cover || '');
          const th = (pl.tracks || []).map((t) => t.thumbnail).filter((x) => x && gmSafeUrl(x));
          const art = cov ? `<span class="adm-plcard-art" style="background-image:url('${esc(cov)}')"></span>`
            : th.length >= 4 ? `<span class="adm-plcard-art adm-plcard-mosaic">${th.slice(0, 4).map((c) => `<i style="background-image:url('${esc(c)}')"></i>`).join('')}</span>`
            : th.length ? `<span class="adm-plcard-art" style="background-image:url('${esc(th[0])}')"></span>`
            : `<span class="adm-plcard-art adm-plcard-empty">♪</span>`;
          return `<button class="adm-plcard" type="button" data-adm-pl-open="${esc(pl.id)}" data-adm-pl-owner="${esc(pl.owner)}">
            ${art}
            <span class="adm-plcard-body">
              <b>${esc(pl.name)}</b>
              <em>${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'} · ${pl.visibility === 'private' ? 'Private' : 'Public'}</em>
              <span class="adm-chip${pl.visibility === 'private' ? '' : ' ok'}">${esc(pl._source || '')}</span>
            </span>
          </button>`;
        }).join('')}</div>` : '<p class="adm-sub">No playlists created by this user.</p>'}
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>Listening now</h3></div>
        ${live ? `<div class="adm-live-row">${fav(u, true)}<div class="adm-item-main"><b>${esc(live.song || '—')}</b><span>${esc(live.artist || '')}</span><em>${live.playing ? 'Playing' : 'Paused'} · seen ${fmtAgo(live.at)}</em></div></div>` : `<p class="adm-sub">Not listening right now.</p>`}
        ${recent.length ? `<div class="adm-list">${recent.map((t) => `<div class="adm-item"><div class="adm-item-main"><b>${esc(t.title)}</b><span>${esc(t.artist || '')}</span></div><em>${t.at ? fmtAgo(t.at) : ''}</em></div>`).join('')}</div>` : `<p class="adm-hint">No recent listening captured yet.</p>`}
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>Posts (${myPosts.length})</h3></div>
        ${myPosts.length ? myPosts.map((p) => `<div class="adm-inbox-item"><span class="adm-pre" style="font-size:12px">${esc(p.text || (p.track ? '♪ ' + p.track.title : p.photo ? '[photo]' : p.video ? '[video]' : '(empty)'))}</span><em class="adm-hint">${D().fdate(p.createdAt)} · ${p.commentCount} comments · ${p.likes} likes${p.pinned ? ' · pinned' : ''}</em></div>`).join('') : '<p class="adm-sub">No posts.</p>'}
      </div>
      <div class="adm-card">
        <div class="adm-card-title"><h3>Comments (${myComments.length})</h3></div>
        ${myComments.length ? myComments.map((c) => `<div class="adm-inbox-item"><span class="adm-pre" style="font-size:12px">${esc(c.text || '')}</span><em class="adm-hint">on a post · ${D().fdate(c.createdAt)}</em></div>`).join('') : '<p class="adm-sub">No comments.</p>'}
      </div>
      <button class="adm-btn ghost block" type="button" data-adm-sheet-close>Close</button>
    `;
    const sheet = openSheet(html, 'adm-inspector-sheet');
    const q = (sel) => sheet.querySelector(sel);
    q('[data-adm-sheet-close]').addEventListener('click', closeSheet);
    q('[data-adm-u-edit]').addEventListener('click', () => openEditProfile(email));
    q('[data-adm-u-badges]').addEventListener('click', () => openBadgesSheet(email));
    q('[data-adm-u-followers]').addEventListener('click', () => openFollowersSheet(email));
    q('[data-adm-u-popup]').addEventListener('click', () => {
      S.popDraft = Object.assign(defaultDraft(), { template: 'announce', audience: 'user', target: email, title: 'Hello from MOETIFY', message: '' });
      S.tab = 'popups'; closeSheet(); render(); window.scrollTo(0, 0);
    });
    q('[data-adm-u-update]').addEventListener('click', () => {
      const latest = (window.Features && Features.currentVersion && Features.currentVersion()) || '3.0.0';
      S.popDraft = Object.assign(defaultDraft(), { template: 'announce', audience: 'user', target: email, title: `Update MOETIFY to v${latest}`, message: `Your app is on ${u._appVersion ? 'v' + u._appVersion : 'an older version'} — the newest update v${latest} is ready. Open Settings → Check for updates and install it for the latest fixes and badges.`, onlyOnce: true, schedule: 'once' });
      S.tab = 'popups'; closeSheet(); render(); window.scrollTo(0, 0);
    });
    q('[data-adm-u-restrict]').addEventListener('click', () => openRestrictSheet(email));
    q('[data-adm-u-delete]').addEventListener('click', () => deleteUserFlow(email));
    q('[data-adm-u-private]').addEventListener('click', async (ev) => {
      /* v2.8.10: admin force-private. Writes the account record (so the
         owner's devices sync the flag) and an authoritative override row (so
         every device, including fresh installs, shows the account private). */
      const btn = ev.currentTarget;
      const next = !u.privateAccount;
      const label = next ? 'Make private' : 'Make public';
      if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
      try {
        await C().saveUserOverride(email, { privateAccount: next });
        await C().remoteUpdateUser(email, { privateAccount: next });
        patchLocalAuthUser(email, { privateAccount: next });
        closeSheet();
        render();
        toast(next ? `${u.name || 'User'} is now private - hidden from everyone` : `${u.name || 'User'} is public again`, next ? 'lock' : 'check');
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = label; }
        toast('Could not save privacy - check the connection', 'sad');
      }
    });

    /* ── god mode buttons ─────────────────────────────────────────────── */
    const godBtn = q('[data-adm-u-god]');
    if (godBtn) godBtn.addEventListener('click', async () => {
      const g = gmGod();
      if (!g || !g.enter) { toast('God mode module missing', 'sad'); return; }
      const ok = await confirmTyped({
        title: 'Login as ' + (u.name || u.email) + '?',
        message: 'God mode signs this device into ' + (u.name || 'this listener') + "'s account (" + email + '). You will see and use their profile, chats, shared media and private playlists as them. A red bar stays on top the whole time — Exit restores your admin account.',
        word: 'LOGIN AS', confirm: 'Login as ' + (u.name || 'user'),
      });
      if (!ok) return;
      try { audit('user.impersonate', `${email} (${u.username || 'user'})`); } catch (e) {}
      closeSheet();
      try { g.enter(email, { name: u.name || '', username: u.username || '', bio: u.bio || '', location: u.location || '', link: u.link || '', pronouns: u.pronouns || '', avatar: u.avatar || '', avatarPreset: u.avatarPreset, cover: u.cover || '', coverImg: u.coverImg || '', premiumBanner: u.premiumBanner || '', privateAccount: !!u.privateAccount, verified: !!u.verified, owner: !!u.owner, developer: !!u.developer, createdAt: u.createdAt || 0 }); } catch (e) { toast('Could not start god mode: ' + (e && e.message || e), 'sad'); }
    });
    const exitBtn = q('[data-adm-god-exit]');
    if (exitBtn) exitBtn.addEventListener('click', () => { const g = gmGod(); if (g && g.exit) { try { audit('user.impersonate.exit', email); } catch (e) {} g.exit(); } });
    const bindOpen = (sel, fn) => { const b = q(sel); if (b) b.addEventListener('click', fn); };
    bindOpen('[data-adm-god-profile]', () => { closeSheet(); try { window.Social && Social.open ? Social.open({ tab: 'profile' }) : null; } catch (e) {} });
    bindOpen('[data-adm-god-inbox]', () => { closeSheet(); try { window.Social && Social.open ? Social.open({ tab: 'inbox' }) : null; } catch (e) {} });
    bindOpen('[data-adm-god-playlists]', () => { closeSheet(); try { window.Social && Social.open ? Social.open({ tab: 'profile' }) : null; setTimeout(() => { try { const b = document.querySelector('[data-sact="prof-pl-view"]'); } catch (e) {} }, 400); } catch (e) {} });
    bindOpen('[data-adm-god-edit]', () => { closeSheet(); try { window.Social && Social.open ? Social.open({ tab: 'profile' }) : null; setTimeout(() => { try { const b = document.querySelector('[data-sact="edit-profile"]'); if (b) b.click(); } catch (e) {} }, 450); } catch (e) {} });

    /* ── chat transcript buttons ──────────────────────────────────────── */
    sheet.querySelectorAll('[data-adm-pl-open]').forEach((b) => b.addEventListener('click', () => openPlaylistSheet(b.dataset.admPlOpen, b.dataset.admPlOwner || '')));
    sheet.querySelectorAll('[data-adm-chat]').forEach((b) => b.addEventListener('click', () => openUserChatSheet(b.dataset.admChat, b.dataset.admChatEmail || email)));
    /* ── shared media grid ────────────────────────────────────────────── */
    sheet.querySelectorAll('[data-adm-media]').forEach((b) => b.addEventListener('click', () => openMediaViewer(myMedia, Number(b.dataset.admMedia) || 0, (u.name || 'User') + ' · shared media')));
  }

  function openEditProfile(email) {
    const u = (D().snapshot().byEmail[low(email)]) || null;
    if (!u) return;
    const isOwnerRow = low(email) === (function () { try { return low(window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com'); } catch (e) { return 'mohit4625b@gmail.com'; } })();
    const coverNow = /^g[1-9]$/.test(u.cover || '') ? u.cover : 'g1';
    const PREM_LIST = [['snow','Snowfall'],['aurora','Aurora'],['gold','Gold Shine'],['neon','Neon Pulse'],['embers','Embers'],['sakura','Sakura'],['rain','Rainfall'],['storm','Thunderstorm'],['bubbles','Bubbles'],['stars','Starlight'],['galaxy','Galaxy'],['matrix','Matrix'],['fireflies','Fireflies'],['confetti','Confetti'],['hearts','Hearts'],['petals','Rose Petals'],['frost','Frostbite'],['lava','Lava'],['ocean','Deep Ocean'],['cyber','Cyber Grid'],['prism','Prism'],['halo','Halo'],['meteor','Meteor Shower'],['smoke','Smoke'],['bokeh','Bokeh'],['eclipse','Eclipse']];
    const premNow = PREM_LIST.some((p) => p[0] === String(u.premiumBanner || '')) ? String(u.premiumBanner) : '';
    const coverOpts = Array.from({ length: 9 }, (_, i) => 'g' + (i + 1)).map((g) => `<option value="${g}"${coverNow === g ? ' selected' : ''}>Cover style ${g.slice(1)}</option>`).join('');
    const sheet = openSheet(`
      <h3>Edit profile</h3>
      <p class="adm-sub">Changes apply to the cloud user record and show up across the app immediately.</p>
      <div class="adm-field"><b>Display name</b><input class="adm-inp" id="adm-ed-name" maxlength="60" value="${esc(u.name || '')}"></div>
      <div class="adm-field"><b>Username</b><input class="adm-inp" id="adm-ed-user" maxlength="24" value="${esc(u.username || '')}" autocapitalize="off" spellcheck="false"></div>
      <div class="adm-field"><b>Bio</b><textarea class="adm-ta" id="adm-ed-bio" maxlength="160">${esc(u.bio || '')}</textarea></div>
      <div class="adm-field"><b>Location</b><input class="adm-inp" id="adm-ed-location" maxlength="50" value="${esc(u.location || '')}"></div>
      <div class="adm-field"><b>Pronouns</b><input class="adm-inp" id="adm-ed-pronouns" maxlength="24" value="${esc(u.pronouns || '')}"></div>
      <div class="adm-field"><b>Link</b><input class="adm-inp" id="adm-ed-link" maxlength="200" placeholder="https://…" value="${esc(u.link || '')}" autocapitalize="off" spellcheck="false"></div>
      <div class="adm-field"><b>Cover style</b><select class="adm-inp" id="adm-ed-cover">${coverOpts}</select></div>
      ${imgFieldHtml('avatar', u.avatar || '', 'Profile picture', 'Upload a new avatar for this account.')}
      ${imgFieldHtml('coverimg', u.coverImg || '', 'Cover picture', 'Custom cover image. Leave empty to use the cover style above.')}
      ${isOwnerRow ? `<div class="adm-field"><b>Premium profile effect (Owner)</b><select class="adm-inp" id="adm-ed-prem">
        <option value=""${premNow === '' ? ' selected' : ''}>No effect</option>
        ${PREM_LIST.map((p) => `<option value="${p[0]}"${premNow === p[0] ? ' selected' : ''}>${p[1]}</option>`).join('')}
      </select></div>` : ''}
      <label class="adm-rowf" style="gap:8px;align-items:center;font-size:12.5px;padding:2px 0 6px"><input type="checkbox" id="adm-ed-private" ${u.privateAccount ? 'checked' : ''}> Private account</label>
      <p class="adm-hint" id="adm-ed-err" style="color:#fca5a5"></p>
      <div class="adm-rowf" style="justify-content:flex-end">
        <button class="adm-btn ghost" type="button" data-ed-cancel>Cancel</button>
        <button class="adm-btn primary" type="button" data-ed-save>Save changes</button>
      </div>
    `);
    bindImgFields(sheet);
    sheet.querySelector('[data-ed-cancel]').addEventListener('click', closeSheet);
    sheet.querySelector('[data-ed-save]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const errEl = sheet.querySelector('#adm-ed-err');
      const name = String(sheet.querySelector('#adm-ed-name').value || '').trim().slice(0, 60);
      const username = String(sheet.querySelector('#adm-ed-user').value || '').replace(/^@/, '').trim().toLowerCase().slice(0, 24);
      const bio = String(sheet.querySelector('#adm-ed-bio').value || '').trim().slice(0, 160);
      const location = String(sheet.querySelector('#adm-ed-location').value || '').trim().slice(0, 50);
      const pronouns = String(sheet.querySelector('#adm-ed-pronouns').value || '').trim().slice(0, 24);
      const link = String(sheet.querySelector('#adm-ed-link').value || '').trim().slice(0, 200);
      const cover = /^g[1-9]$/.test(String(sheet.querySelector('#adm-ed-cover').value || '')) ? sheet.querySelector('#adm-ed-cover').value : 'g1';
      const avatar = imgFieldValue(sheet, 'avatar').trim();
      const coverImg = imgFieldValue(sheet, 'coverimg').trim();
      const privEl = sheet.querySelector('#adm-ed-private');
      const privateAccount = !!(privEl && privEl.checked);
      const premEl = sheet.querySelector('#adm-ed-prem');
      const premiumBanner = premEl ? String(premEl.value || '') : '';
      if (!name) { errEl.textContent = 'Display name cannot be empty.'; return; }
      if (username && !/^[a-z0-9._]{2,24}$/.test(username)) { errEl.textContent = 'Username: 2–24 chars, letters, numbers, dots or underscores.'; return; }
      const clash = username ? D().snapshot().users.find((x) => x.email !== low(email) && low(x.username) === username) : null;
      if (clash) { errEl.textContent = 'That username is already taken by ' + clash.email + '.'; return; }
      if (avatar && !/^(https?:\/\/|data:image\/|assets\/)/i.test(avatar)) { errEl.textContent = 'Avatar must be an http(s), data:image or assets/ URL.'; return; }
      if (link && !/^https?:\/\//i.test(link)) { errEl.textContent = 'Link must start with http:// or https://'; return; }
      btn.disabled = true; btn.innerHTML = '<span class="adm-spin"></span> Saving';
      try {
        const patch = { name, username, bio, location, pronouns, link, cover, coverImg, avatar, privateAccount };
        if (isOwnerRow) patch.premiumBanner = premiumBanner;
        const oldUsername = low(u.username);
        await C().remoteUpdateUser(low(email), patch);
        await C().saveUserOverride(low(email), Object.assign({ privateAccount }, isOwnerRow ? { premiumBanner } : {}));
        if (username && username !== oldUsername) {
          if (oldUsername) await C().remoteReleaseUsername(oldUsername);
          await C().remoteClaimUsername(username, low(email));
        }
        patchLocalAuthUser(low(email), patch);
        try { if (window.Social && Social._adminEdit) Social._adminEdit(() => { /* triggers re-render */ }); } catch (e) {}
        audit('user.edit', `${email} → name "${name}"${username ? ', @' + username : ''}`);
        await C().refreshAll();
        closeSheet(); renderAll(); toast('Profile updated', 'check');
      } catch (e) { errEl.textContent = 'Save failed: ' + (e && e.message || e); btn.disabled = false; btn.textContent = 'Save changes'; }
    });
  }

  /* ── playlist viewer sheet (card grid -> real playlist w/ all options) ─ */
  const TPL_META = [
    ['announce', '📣', 'Announcement', 'Title, message, optional image + action button.'],
    ['rate', '★', 'Rate Moetify (1–10)', 'Interactive 1–10 buttons + "What can we improve?" box.'],
    ['report', '⚠️', 'Bug / Problem / Idea', 'Category dropdown (Bug, Problem, Feature, Other) + text box.'],
    ['poll', '📊', 'Poll / Quick question', 'One quick multiple-choice question.'],
  ];
  function popDraftToPopup() {
    const d = S.popDraft;
    const p = {
      template: d.template, title: String(d.title || '').trim(), message: String(d.message || '').trim(),
      emoji: String(d.emoji || '').trim(), image: String(d.image || '').trim(),
      audience: d.audience === 'user' ? 'user' : 'all', target: d.audience === 'user' ? low(d.target) : '',
      schedule: d.schedule || 'now', onlyOnce: !!d.onlyOnce, actionLabel: String(d.actionLabel || '').trim(), actionLink: String(d.actionLink || '').trim(),
    };
    if (d.template === 'poll') p.options = String(d.options || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    return p;
  }
  function popFieldsHtml(d) {
    if (d.template === 'announce') return `
      <div class="adm-field"><b>Emoji or icon</b><input class="adm-inp" data-pf="emoji" maxlength="4" placeholder="🖤 / 🎧 / ✨" value="${esc(d.emoji)}"></div>
      <div class="adm-field"><b>Title</b><input class="adm-inp" data-pf="title" maxlength="70" placeholder="What's new in MOETIFY" value="${esc(d.title)}"></div>
      <div class="adm-field"><b>Message</b><textarea class="adm-ta" data-pf="message" maxlength="600" placeholder="Write the announcement…">${esc(d.message)}</textarea></div>
      <input type="hidden" data-pf="image" value="${escAttr(d.image)}">
      ${imgFieldHtml('pop', d.image, 'Picture (optional)', 'Shown at the top of the popup.')}
      <div class="adm-grid2">
        <div class="adm-field"><b>Button label</b><input class="adm-inp" data-pf="actionLabel" maxlength="24" placeholder="Got it" value="${esc(d.actionLabel)}"></div>
        <div class="adm-field"><b>Optional button link</b><input class="adm-inp" data-pf="actionLink" placeholder="https://…" value="${esc(d.actionLink)}"></div>
      </div>`;
    if (d.template === 'rate') return `
      <div class="adm-field"><b>Title</b><input class="adm-inp" data-pf="title" maxlength="70" placeholder="How are we doing?" value="${esc(d.title)}"></div>
      <div class="adm-field"><b>Message</b><textarea class="adm-ta" data-pf="message" maxlength="400" placeholder="How is Moetify treating you? Rate us from 1 to 10.">${esc(d.message)}</textarea></div>
      <p class="adm-hint">Users tap a number 1–10, may add "What can we improve?", and the answer lands in your Inbox tab with the average score.</p>`;
    if (d.template === 'report') return `
      <div class="adm-field"><b>Title</b><input class="adm-inp" data-pf="title" maxlength="70" placeholder="Spotted something off?" value="${esc(d.title)}"></div>
      <div class="adm-field"><b>Message</b><textarea class="adm-ta" data-pf="message" maxlength="400" placeholder="Found a bug, hit a problem, or have an idea? Tell us below.">${esc(d.message)}</textarea></div>
      <p class="adm-hint">Users pick Bug / Problem / Feature Request / Other, add details, and the report lands in your Inbox tab.</p>`;
    return `
      <div class="adm-field"><b>Title</b><input class="adm-inp" data-pf="title" maxlength="70" placeholder="Quick question" value="${esc(d.title)}"></div>
      <div class="adm-field"><b>Question</b><textarea class="adm-ta" data-pf="message" maxlength="300" placeholder="Which feature should we build next?">${esc(d.message)}</textarea></div>
      <div class="adm-field"><b>Options (one per line, 2–6)</b><textarea class="adm-ta" data-pf="options" placeholder="Offline mode&#10;Social feed&#10;Better playlists">${esc(d.options)}</textarea></div>`;
  }
  function htmlPopups() {
    const d = S.popDraft;
    const history = C().popupList();
    return `
      <div class="adm-card">
        <div class="adm-card-title"><h3>New popup</h3><span>live preview below</span></div>
        <div class="adm-template-row">${TPL_META.map(([k, ic, lb]) => `<button class="adm-btn" type="button" data-adm-tpl="${k}" style="${d.template === k ? 'border-color:rgba(244,244,245,.55);background:rgba(244,244,245,.12)' : ''}">${ic} ${lb}</button>`).join('')}</div>
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Content</h3></div>
        <div class="adm-stack" id="adm-pop-fields">${popFieldsHtml(d)}</div>
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Preview</h3><button class="adm-btn sm" type="button" data-adm-pop-test>Try live</button></div>
        <div class="adm-preview-stage" id="adm-pop-stage"></div>
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Delivery</h3></div>
        <div class="adm-field"><b>Audience</b>
          <div class="adm-rowf" id="adm-pop-aud">
            <button class="adm-chip ${d.audience === 'all' ? 'on' : ''}" type="button" data-adm-aud="all">🌍 All users (broadcast)</button>
            <button class="adm-chip ${d.audience === 'user' ? 'on' : ''}" type="button" data-adm-aud="user">👤 One user</button>
          </div>
        </div>
        <div class="adm-field" id="adm-pop-target-wrap" ${d.audience === 'user' ? '' : 'hidden'}><b>Target username, email or user ID</b>
          <input class="adm-inp" id="adm-pop-target" list="adm-pop-people" placeholder="username or email" value="${esc(d.target)}" autocomplete="off" spellcheck="false">
          <datalist id="adm-pop-people">${((S.lastSnap && S.lastSnap.users) || []).map((u) => `<option value="${esc(u.email)}">${esc((u.name || '') + ' @' + (u.username || '') + ' · ' + u.email)}</option>`).join('')}</datalist>
          <span class="adm-hint" id="adm-pop-target-hint"></span>
        </div>
        <div class="adm-field"><b>When</b>
          <select class="adm-sel" id="adm-pop-sched">
            <option value="once" ${d.schedule === 'once' ? 'selected' : ''}>Show once per user</option>
            <option value="now" ${d.schedule === 'now' ? 'selected' : ''}>Show immediately on active session</option>
            <option value="next" ${d.schedule === 'next' ? 'selected' : ''}>Schedule for next app open</option>
          </select>
        </div>
        <div class="adm-field"><b>One-time delivery</b>
          <button class="act-row ${d.onlyOnce ? 'on' : ''}" type="button" data-adm-pop-once style="border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:10px 12px;width:100%;text-align:left;background:${d.onlyOnce ? 'rgba(244,244,245,.1)' : 'transparent'};color:inherit">
            <span class="act-txt"><b>${d.onlyOnce ? '✓ Send only ONE time to each user' : 'Send only ONE time to each user'}</b><span>Tracked per account on the server — it never shows again on any device, even after re-login or reinstall.</span></span>
          </button>
        </div>
        <p class="adm-hint" id="adm-pop-err" style="color:#fca5a5"></p>
        <div class="adm-rowf" style="justify-content:space-between">
          <button class="adm-btn ghost" type="button" data-adm-pop-reset>Reset draft</button>
          <button class="adm-btn primary" type="button" data-adm-pop-send>Send popup</button>
        </div>
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>History</h3><span>${history.length} sent</span></div>
        ${history.length ? `<div class="adm-list">${history.map((h) => `<div class="adm-card" style="border-radius:18px;padding:11px;gap:6px">
          <div class="adm-rowf between" style="gap:6px">
            <b style="font-size:12.5px">${esc(h.title || '(untitled)')}</b>
            <span class="adm-chip">${esc(h.template || 'announce')}</span>
          </div>
          <span class="adm-hint">${h.audience === 'user' ? 'To ' + esc(h.target || '?') : 'All users'} · ${h.schedule === 'next' ? 'Next app open' : h.schedule === 'now' ? 'Immediate' : 'Once per user'}${h.onlyOnce ? ' · ONE-TIME only' : ''} · ${D().fdate(h.createdAt)}</span>
          ${h.message ? `<span class="adm-pre adm-hint">${esc(String(h.message).slice(0, 110))}</span>` : ''}
          <div class="adm-rowf"><button class="adm-btn sm ghost" type="button" data-adm-pop-del="${esc(h.id)}">Delete from history</button></div>
        </div>`).join('')}</div>` : emptyBox('No popups sent yet.')}
      </div>
    `;
  }
  function paintPopPreview() {
    const stage = document.getElementById('adm-pop-stage');
    if (!stage || !window.AdminPopups) return;
    const p = popDraftToPopup();
    if (!p.title) p.title = 'Preview title';
    if (!p.message && p.template !== 'poll') p.message = '';
    window.AdminPopups.mountPreview(stage, p);
  }
  function bindPopForm(fields) {
    if (!fields) return;
    fields.querySelectorAll('[data-pf]').forEach((el) => {
      el.addEventListener('input', () => {
        S.popDraft[el.dataset.pf] = el.value;
        paintPopPreview();
      });
    });
    bindImgFields(fields, (key, val) => {
      S.popDraft.image = val;
      const hidden = fields.querySelector('[data-pf="image"]'); if (hidden) hidden.value = val;
      paintPopPreview();
    });
  }
  function bindPopupsTab(body) {
    paintPopPreview();
    bindPopForm(body.querySelector('#adm-pop-fields'));
    body.querySelectorAll('[data-adm-tpl]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.admTpl; S.popDraft.template = k;
      if (!S.popDraft.title) {
        S.popDraft.title = k === 'rate' ? 'Rate Moetify' : k === 'report' ? 'Saw something off?' : k === 'poll' ? 'Quick question' : '';
      }
      render();
    }));
    body.querySelectorAll('[data-adm-aud]').forEach((b) => b.addEventListener('click', () => {
      S.popDraft.audience = b.dataset.admAud;
      body.querySelectorAll('[data-adm-aud]').forEach((x) => x.classList.toggle('on', x === b));
      const wrap = body.querySelector('#adm-pop-target-wrap'); if (wrap) wrap.hidden = S.popDraft.audience !== 'user';
    }));
    const targetInp = body.querySelector('#adm-pop-target');
    if (targetInp) {
      const hint = body.querySelector('#adm-pop-target-hint');
      const checkTarget = () => {
        const q = low(targetInp.value); S.popDraft.target = targetInp.value;
        if (!q) { hint.textContent = ''; return; }
        const snap = S.lastSnap = S.lastSnap || D().snapshot();
        const hit = snap.users.find((u) => u.email === q || low(u.username) === q || low(u.id) === q);
        if (hit) { hint.textContent = '✓ ' + (hit.name || 'Listener') + ' · ' + hit.email; hint.style.color = 'var(--dim)'; }
        else { hint.textContent = 'No user with that username / email / ID'; hint.style.color = '#fca5a5'; }
      };
      targetInp.addEventListener('input', checkTarget); checkTarget();
    }
    const sched = body.querySelector('#adm-pop-sched'); if (sched) sched.addEventListener('change', () => { S.popDraft.schedule = sched.value; });
    const onceBtn = body.querySelector('[data-adm-pop-once]');
    if (onceBtn) onceBtn.addEventListener('click', () => { S.popDraft.onlyOnce = !S.popDraft.onlyOnce; render(); });
    body.querySelector('[data-adm-pop-reset]').addEventListener('click', () => { S.popDraft = defaultDraft(); render(); });
    body.querySelector('[data-adm-pop-test]').addEventListener('click', () => {
      const p = popDraftToPopup(); if (!p.title) p.title = 'Preview title';
      if (window.AdminPopups) window.AdminPopups.previewLive(p);
    });
    body.querySelector('[data-adm-pop-send]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const errEl = body.querySelector('#adm-pop-err');
      const p = popDraftToPopup();
      errEl.textContent = '';
      if (!p.title) { errEl.textContent = 'Add a title first.'; return; }
      if (p.template === 'announce' && !p.message && !p.image) { errEl.textContent = 'Add a message or an image for the announcement.'; return; }
      if (p.template === 'poll' && (!p.options || p.options.length < 2)) { errEl.textContent = 'A poll needs at least 2 options (one per line).'; return; }
      if (p.audience === 'user') {
        const snap = S.lastSnap = D().snapshot();
        const hit = snap.users.find((u) => u.email === p.target || low(u.username) === p.target || low(u.id) === p.target);
        if (!hit) { errEl.textContent = 'Pick a valid target user (username, email or ID).'; return; }
        p.target = hit.email; p.title = p.title;
      } else {
        const ok = await confirmTyped({ title: 'Send to ALL users?', message: 'This broadcast will be visible to every account using MOETIFY. Delivery: ' + (p.schedule === 'next' ? 'next app open' : p.schedule === 'now' ? 'immediately on active sessions' : 'once per user on their next suitable session') + '.', word: 'SEND', confirm: 'Broadcast now' });
        if (!ok) return;
      }
      btn.disabled = true; btn.innerHTML = '<span class="adm-spin"></span> Sending';
      try {
        await C().sendPopup(p);
        audit('popup.send', `${p.template} → ${p.audience === 'user' ? p.target : 'ALL USERS'} (${p.schedule}): "${p.title}"`);
        S.popDraft = defaultDraft();
        await C().refreshAll();
        renderAll(); toast(p.audience === 'user' ? 'Popup sent to ' + p.target : 'Broadcast sent to all users', 'check');
      } catch (e) { errEl.textContent = 'Send failed: ' + (e && e.message || e); btn.disabled = false; btn.textContent = 'Send popup'; }
    });
    body.querySelectorAll('[data-adm-pop-del]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmTyped({ title: 'Delete this popup from history?', message: 'Users who have not seen it yet will never receive it.', confirm: 'Delete popup' });
      if (!ok) return;
      try { await C().deletePopup(b.dataset.admPopDel); await C().refreshAll(); renderAll(); toast('Popup removed', 'trash'); } catch (e) { toast('Remove failed', 'sad'); }
    }));
  }

  /* ══════════════════════════════════════════════════════════════════════
     TAB · FEEDBACK INBOX
     ══════════════════════════════════════════════════════════════════════ */
  function htmlInbox() {
    const snap = S.lastSnap = D().snapshot();
    const all = snap.inbox;
    const avg = snap.avgRating;
    const count = (t) => all.filter((x) => (t === 'rating' ? x.type === 'rating' : x.type === 'report')).length;
    const shown = all.filter((x) => {
      if (S.inboxKind === 'rating' && x.type !== 'rating') return false;
      if (S.inboxKind === 'report' && x.type !== 'report') return false;
      if (S.inboxKind === 'poll' && x.type !== 'poll') return false;
      if (S.inboxStatus !== 'all' && (x.status || 'new') !== S.inboxStatus) return false;
      return true;
    });
    const statuses = ['new', 'in_progress', 'resolved', 'archived'];
    return `
      <div class="adm-kpis">
        <div class="adm-kpi"><span>Average rating</span><b>${avg ? avg.toFixed(1) + '<small style="font-size:13px;opacity:.6">/10</small>' : '—'}</b><em>${count('rating')} rating${count('rating') === 1 ? '' : 's'}</em></div>
        <div class="adm-kpi"><span>Reports & ideas</span><b>${count('report')}</b><em>${all.length} total entries</em></div>
      </div>
      <div class="adm-card">
        <div class="adm-rowf">
          ${[['all', 'All'], ['rating', 'Ratings'], ['report', 'Reports'], ['poll', 'Polls']].map(([k, lb]) => `<button class="adm-chip ${S.inboxKind === k ? 'on' : ''}" type="button" data-adm-ik="${k}">${lb}</button>`).join('')}
        </div>
        <select class="adm-sel" id="adm-inbox-status">
          <option value="all" ${S.inboxStatus === 'all' ? 'selected' : ''}>All statuses</option>
          ${statuses.map((st) => `<option value="${st}" ${S.inboxStatus === st ? 'selected' : ''}>${st.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())}</option>`).join('')}
        </select>
      </div>
      ${shown.length ? shown.map((x) => {
        const isRate = x.type === 'rating', isRep = x.type === 'report', isPoll = x.type === 'poll';
        const score = Number(x.score) || 0;
        const stars = isRate ? '●'.repeat(Math.max(0, Math.round(score / 2))) + '○'.repeat(5 - Math.max(0, Math.round(score / 2))) : '';
        const st = x.status || 'new';
        return `<div class="adm-card" style="border-radius:20px;padding:14px;gap:8px">
          <div class="adm-rowf between" style="align-items:flex-start">
            <div class="adm-item-main">
              <b>${isRate ? '★ Rating' : isRep ? '⚠️ ' + esc(x.category || 'Report') : isPoll ? '📊 Poll answer' : 'Entry'} <span class="adm-chip ${st === 'new' ? 'on' : st === 'resolved' ? 'ok' : st === 'archived' ? '' : 'warn'}">${esc(st.replace('_', ' '))}</span></b>
              <span>${esc(x.user || 'Listener')} · ${esc(x.email || 'guest')} · ${D().fdate(x.at)}</span>
            </div>
            ${isRate ? `<span class="adm-stars-inline" title="${score}/10">${score}/10</span>` : ''}
          </div>
          ${x.popupTitle ? `<span class="adm-hint">via popup: ${esc(x.popupTitle)}</span>` : ''}
          ${isRate && stars ? `<span class="adm-stars-inline">${stars}</span>` : ''}
          ${isPoll && x.answer ? `<div class="adm-pre" style="font-size:13px;color:var(--ink)">→ ${esc(x.answer)}</div>` : ''}
          ${x.text ? `<div class="adm-pre" style="font-size:12.5px;color:var(--dim)">${esc(x.text)}</div>` : ''}
          <div class="adm-rowf">
            <select class="adm-sel" style="width:auto;min-height:32px;padding:5px 9px;font-size:11px" data-adm-inbox-st="${esc(x.id)}">
              ${statuses.map((s) => `<option value="${s}" ${st === s ? 'selected' : ''}>${s.replace('_', ' ')}</option>`).join('')}
            </select>
            ${(!isPoll || isRep || isRate) && x.email ? `<button class="adm-btn sm" type="button" data-adm-inbox-reply="${esc(x.id)}">Reply with popup</button>` : ''}
            <button class="adm-btn sm ghost" type="button" data-adm-inbox-del="${esc(x.id)}">Delete</button>
          </div>
        </div>`;
      }).join('') : emptyBox('Nothing in the inbox yet. Send a Rate or Bug Report popup and responses will land here.')}
    `;
  }
  function bindInbox(body) {
    body.querySelectorAll('[data-adm-ik]').forEach((b) => b.addEventListener('click', () => { S.inboxKind = b.dataset.admIk; render(); }));
    const sel = body.querySelector('#adm-inbox-status'); if (sel) sel.addEventListener('change', () => { S.inboxStatus = sel.value; render(); });
    body.querySelectorAll('[data-adm-inbox-st]').forEach((el) => el.addEventListener('change', async () => {
      try { await C().updateInbox(el.dataset.admInboxSt, { status: el.value }); audit('inbox.status', `${el.dataset.admInboxSt} → ${el.value}`); await C().refreshAll(); renderAll(); } catch (e) { toast('Status update failed', 'sad'); }
    }));
    body.querySelectorAll('[data-adm-inbox-del]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmTyped({ title: 'Delete this inbox entry?', message: 'The feedback or report will be removed permanently.', confirm: 'Delete entry' });
      if (!ok) return;
      try { await C().deleteInbox(b.dataset.admInboxDel); await C().refreshAll(); renderAll(); } catch (e) { toast('Delete failed', 'sad'); }
    }));
    body.querySelectorAll('[data-adm-inbox-reply]').forEach((b) => b.addEventListener('click', () => {
      const item = (C().inboxList() || []).find((x) => x.id === b.dataset.admInboxReply); if (!item) return;
      const replyText = item.type === 'rating' ? 'Thanks for rating us ' + (item.score || '') + '/10! ' + (item.text ? 'You said: "' + item.text + '". We are on it.' : 'Tell us what would make it a 10.') : 'Thanks for your ' + String(item.category || 'report').toLowerCase() + '! We received it and will look into it.';
      S.popDraft = Object.assign(defaultDraft(), { template: 'announce', audience: 'user', target: item.email || '', title: 'About your feedback', message: replyText, emoji: '💬', actionLabel: 'Got it' });
      S.tab = 'popups'; render(); try { document.getElementById('viewport').scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
    }));
  }

  /* ══════════════════════════════════════════════════════════════════════
     TAB · CONTROLS (maintenance, flags, featured banner)
     ══════════════════════════════════════════════════════════════════════ */
  const FLAG_META = [
    ['signups', 'New signups', 'Let new people create an account'],
    ['comments', 'Comments', 'Allow commenting on posts'],
    ['posting', 'Posting', 'Allow creating new posts'],
    ['ai', 'MOETIFY AI', 'Open/close the in-app assistant'],
    ['social', 'Social tab', 'Open/close the whole Social screen'],
    ['chat', 'Chat', 'Open/close direct messages'],
  ];
  function htmlControls() {
    const s = C().settings();
    const md = S.maintDraft || (S.maintDraft = { on: s.maintenanceOn, msg: s.maintenanceMsg });
    const fd = S.featDraft || (S.featDraft = defaultFeat());
    return `
      <div class="adm-card">
        <div class="adm-card-title"><h3>Maintenance mode</h3>${switchHtml(md.on, 'data-adm-maint-sw')}</div>
        <p class="adm-sub">Normal users see only a full-screen maintenance message. You (while the admin panel is unlocked) and accounts flagged owner/developer keep using the app normally.</p>
        <div class="adm-field"><b>Maintenance message</b><textarea class="adm-ta" id="adm-maint-msg" maxlength="280">${esc(md.msg)}</textarea></div>
        <button class="adm-btn primary" type="button" data-adm-maint-save>Apply maintenance settings</button>
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Feature flags</h3><span>pause quickly</span></div>
        <div class="adm-stack">
          ${FLAG_META.map(([k, lb, sub]) => `<div class="adm-rowf between">
            <div><b style="font-size:12.5px">${lb}</b><p class="adm-hint">${sub}</p></div>
            ${switchHtml(s.flags[k] !== false, `data-adm-flag="${k}"`)}
          </div>`).join('')}
        </div>
        <p class="adm-hint">Flags work on all devices running the app + this build. The admin device bypasses flags so you can keep testing.</p>
      </div>

      <div class="adm-card">
        <div class="adm-card-title"><h3>Featured banner on Home</h3></div>
        <div class="adm-field"><b>Type</b>
          <select class="adm-sel" id="adm-feat-type">
            <option value="none" ${fd.type === 'none' ? 'selected' : ''}>None (hide banner)</option>
            <option value="song" ${fd.type === 'song' ? 'selected' : ''}>Featured song</option>
            <option value="playlist" ${fd.type === 'playlist' ? 'selected' : ''}>Featured playlist</option>
            <option value="news" ${fd.type === 'news' ? 'selected' : ''}>Announcement / news banner</option>
          </select>
        </div>
        <div class="adm-field"><b>Title</b><input class="adm-inp" id="adm-feat-title" maxlength="60" value="${esc(fd.title)}" placeholder="e.g. Late night discoveries"></div>
        <div class="adm-field"><b>Subtitle / artist</b><input class="adm-inp" id="adm-feat-sub" maxlength="80" value="${esc(fd.sub)}" placeholder="Artist or one-line teaser"></div>
        ${imgFieldHtml('feat', fd.image || '', 'Banner picture (optional)', 'Shown as the banner artwork on Home.')}
        <div class="adm-grid2">
          <div class="adm-field"><b>Song video ID (for Song)</b><input class="adm-inp" id="adm-feat-vid" value="${esc(fd.videoId)}" placeholder="YouTube video id"></div>
          <div class="adm-field"><b>Playlist name/ID (for Playlist)</b><input class="adm-inp" id="adm-feat-pl" value="${esc(fd.playlistId)}" placeholder="playlist id"></div>
        </div>
        <div class="adm-field"><b>Link to open (optional)</b><input class="adm-inp" id="adm-feat-link" value="${esc(fd.link)}" placeholder="https://…"></div>
        <div class="adm-rowf">
          <button class="adm-btn primary" type="button" data-adm-feat-save>Save banner</button>
          <button class="adm-btn ghost" type="button" data-adm-feat-clear>Hide banner</button>
        </div>
        <p class="adm-hint">The banner appears on the Home tab right below the top bar and opens the song / link when tapped.</p>
      </div>
    `;
  }
  function bindControls(body) {
    const maintSw = body.querySelector('[data-adm-maint-sw]');
    if (maintSw) maintSw.addEventListener('click', () => { maintSw.classList.toggle('on'); S.maintDraft.on = maintSw.classList.contains('on'); A().vibe(6); });
    const msg = body.querySelector('#adm-maint-msg');
    if (msg) msg.addEventListener('input', () => { S.maintDraft.msg = msg.value; });
    const saveMaint = body.querySelector('[data-adm-maint-save]');
    if (saveMaint) saveMaint.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const on = !!S.maintDraft.on; const text = String(S.maintDraft.msg || '').trim() || C().DEFAULT_SETTINGS.maintenanceMsg;
      if (on) {
        const ok = await confirmTyped({ title: 'Put MOETIFY into maintenance mode?', message: 'Every normal user will be blocked by the maintenance screen until you turn this off. You keep full access while the admin panel is unlocked.', word: 'MAINTENANCE', confirm: 'Turn on maintenance' });
        if (!ok) return;
      }
      btn.disabled = true; btn.innerHTML = '<span class="adm-spin"></span>';
      try {
        await C().saveSettings({ maintenanceOn: on, maintenanceMsg: text });
        S.maintDraft = { on, msg: text };
        audit('settings.maintenance', on ? 'ON — ' + text.slice(0, 80) : 'OFF');
        await C().refreshAll();
        renderAll(); toast(on ? 'Maintenance mode ON' : 'Maintenance mode OFF', on ? 'lock' : 'check');
      } catch (e) { toast('Save failed: ' + (e && e.message || e), 'sad'); btn.disabled = false; btn.textContent = 'Apply maintenance settings'; }
    });
    body.querySelectorAll('[data-adm-flag]').forEach((sw) => sw.addEventListener('click', async () => {
      const k = sw.dataset.admFlag; const nextVal = !sw.classList.contains('on');
      sw.classList.toggle('on', nextVal); sw.setAttribute('aria-checked', nextVal ? 'true' : 'false');
      try {
        await C().saveSettings({ flags: { [k]: nextVal } });
        audit('settings.flag', `${k} → ${nextVal ? 'ON' : 'OFF'}`);
        await C().refreshAll(); renderAll(); toast(k + ' ' + (nextVal ? 'enabled' : 'disabled'), 'check');
      } catch (e) { sw.classList.toggle('on', !nextVal); toast('Flag save failed', 'sad'); }
    }));
    const readFeat = () => {
      const v = (id) => { const el = body.querySelector('#' + id); return el ? String(el.value || '').trim() : ''; };
      S.featDraft = { type: v('adm-feat-type'), title: v('adm-feat-title'), sub: v('adm-feat-sub'), image: imgFieldValue(body, 'feat'), videoId: v('adm-feat-vid'), playlistId: v('adm-feat-pl'), link: v('adm-feat-link') };
      return S.featDraft;
    };
    bindImgFields(body, () => { readFeat(); });
    const typeSel = body.querySelector('#adm-feat-type'); if (typeSel) typeSel.addEventListener('change', () => { readFeat(); });
    const saveFeat = body.querySelector('[data-adm-feat-save]');
    if (saveFeat) saveFeat.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; const f = readFeat();
      if (f.type !== 'none' && !f.title) { toast('Add a banner title first', 'sad'); return; }
      if (f.type === 'song' && !f.videoId) { toast('Add the song video ID (or use Playlist/News)', 'sad'); return; }
      btn.disabled = true; btn.innerHTML = '<span class="adm-spin"></span>';
      try {
        await C().saveSettings({ featured: Object.assign({}, f, { updatedAt: Date.now() }) });
        audit('settings.featured', f.type === 'none' ? 'hidden' : `${f.type}: "${f.title}"`);
        await C().refreshAll(); S.featDraft = null; renderAll(); toast('Home banner saved', 'check');
      } catch (e) { toast('Save failed', 'sad'); btn.disabled = false; btn.textContent = 'Save banner'; }
    });
    const clearFeat = body.querySelector('[data-adm-feat-clear]');
    if (clearFeat) clearFeat.addEventListener('click', async () => {
      try {
        await C().saveSettings({ featured: { type: 'none', title: '', sub: '', image: '', videoId: '', playlistId: '', link: '', updatedAt: Date.now() } });
        audit('settings.featured', 'hidden'); await C().refreshAll(); S.featDraft = null; renderAll(); toast('Banner hidden', 'check');
      } catch (e) { toast('Failed', 'sad'); }
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
     TAB · AUDIT LOG
     ══════════════════════════════════════════════════════════════════════ */
  function htmlAudit() {
    const list = C().auditList().slice(0, 200);
    return `<div class="adm-card">
      <div class="adm-card-title"><h3>Admin activity</h3><span>${list.length} latest</span></div>
      ${list.length ? `<div>${list.map((r) => `<div class="adm-audit-row"><span class="adm-audit-dot"></span><div><b>${esc(r.action || 'action')}</b><span>${esc(r.detail || '')}</span><em>${esc(r.actor || 'Owner')} · ${D().fdate(r.at)}</em></div></div>`).join('')}</div>` : emptyBox('No admin actions logged yet.')}
      <button class="adm-btn ghost sm" type="button" data-adm-audit-clear>Clear log</button>
    </div>`;
  }

  /* ══════════════════════════════════════════════════════════════════════
     SHELL + RENDER
     ══════════════════════════════════════════════════════════════════════ */
  const SHELL = `
    <div class="adm-top">
      <div class="adm-top-row">
        <div class="adm-title">
          <h1><span class="adm-hg">🖤</span> Admin <span class="adm-live-dot" data-adm-live></span></h1>
          <small data-adm-sub>Owner control room</small>
        </div>
        <div class="adm-top-actions">
          <button class="adm-btn sm ghost" type="button" data-adm-refresh title="Reload everything from the cloud">Refresh</button>
          <button class="adm-btn sm danger" type="button" data-adm-lock title="Hide the Admin tab and lock the panel">Lock / Hide</button>
        </div>
      </div>
    </div>
    <div class="adm-tabs" id="adm-tabs"></div>
    <div class="adm-ptr" id="adm-ptr" aria-hidden="true"><span class="adm-ptr-ico">↻</span><b>Pull up to refresh</b></div>
    <div class="adm-body" id="adm-body"></div>`;

  function renderTabs() {
    const el = document.getElementById('adm-tabs'); if (!el) return;
    el.innerHTML = TABS.map(([k, lb]) => `<button class="adm-tab ${S.tab === k ? 'on' : ''}" type="button" data-adm-tab="${k}">${lb}</button>`).join('');
  }
  function renderHeader() {
    const live = document.querySelector('[data-adm-live]');
    if (live) { const ok = !C().state.error && C().online; live.classList.toggle('off', !ok); live.title = ok ? 'Cloud connected' : 'Cloud unreachable'; }
    const sub = document.querySelector('[data-adm-sub]');
    if (sub) {
      const s = C().state;
      sub.textContent = s.error ? 'Cloud error: ' + String(s.error).slice(0, 40) : (s.loading ? 'Syncing…' : 'Owner control room · ' + (C().online ? 'live' : 'local only'));
    }
  }
  function render() {
    const page = document.getElementById('adm-page');
    if (!page) return;
    if (!A() || !A().isUnlocked()) return;
    renderHeader();
    renderTabs();
    const body = page.querySelector('#adm-body'); if (!body) return;
    if (S.lastSnap == null || C().state.lastLoad) { try { S.lastSnap = D().snapshot(); } catch (e) { S.lastSnap = null; } }
    let html = '';
    if (S.tab === 'overview') html = htmlOverview();
    else if (S.tab === 'users') html = htmlUsers();
    else if (S.tab === 'content') html = htmlContent();
    else if (S.tab === 'popups') html = htmlPopups();
    else if (S.tab === 'inbox') html = htmlInbox();
    else if (S.tab === 'controls') html = htmlControls();
    else if (S.tab === 'audit') html = htmlAudit();
    body.innerHTML = html;
    bindBody(body);
  }
  /* re-render list-only areas without rebuilding forms the user is typing in */
  function renderAll() {
    const page = document.getElementById('adm-page');
    if (!page) return;
    const vp = document.getElementById('viewport');
    const sy = vp ? vp.scrollTop : 0;
    try { S.lastSnap = D().snapshot(); } catch (e) {}
    render();
    if (vp) vp.scrollTop = sy;
  }

  function bindBody(body) {
    body.querySelectorAll('[data-adm-quick]').forEach((b) => b.addEventListener('click', () => {
      const q = b.dataset.admQuick;
      if (q === 'popup') S.tab = 'popups'; else S.tab = q;
      A().vibe(6); render();
    }));
    // overview / audit bindings are simple
    body.querySelectorAll('[data-adm-audit-clear]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmTyped({ title: 'Clear the audit log?', message: 'Every recorded admin action will be forgotten.', word: 'CLEAR', confirm: 'Clear log' });
      if (!ok) return;
      try { await C().clearAudit(); renderAll(); toast('Audit log cleared', 'check'); } catch (e) {}
    }));
    // users tab
    if (S.tab === 'users') {
      const q = body.querySelector('#adm-user-q');
      if (q) q.addEventListener('input', () => { S.userQ = q.value; paintUsersList(); });
      body.querySelectorAll('[data-adm-uf]').forEach((b) => b.addEventListener('click', () => {
        S.userFilter = b.dataset.admUf;
        body.querySelectorAll('[data-adm-uf]').forEach((x) => x.classList.toggle('on', x === b));
        paintUsersList();
      }));
      paintUsersList();
      const list = body.querySelector('#adm-users-list');
      if (list) list.addEventListener('click', (e) => {
        const row = e.target.closest('[data-adm-open-user]');
        if (row) openUserInspector(row.dataset.admOpenUser);
      });
    }
    // content tab
    if (S.tab === 'content') {
      const q = body.querySelector('#adm-content-q');
      if (q) q.addEventListener('input', () => { S.contentQ = q.value; S.contentLimit = 40; paintContentList(); });
      body.querySelectorAll('[data-adm-ck]').forEach((b) => b.addEventListener('click', () => {
        S.contentKind = b.dataset.admCk; S.contentLimit = 40;
        body.querySelectorAll('[data-adm-ck]').forEach((x) => x.classList.toggle('on', x === b));
        paintContentList();
      }));
      paintContentList();
      const list = body.querySelector('#adm-content-list');
      if (list) list.addEventListener('click', (e) => {
        const more = e.target.closest('[data-adm-more]'); if (more) { S.contentLimit += 40; paintContentList(); return; }
        const pe = e.target.closest('[data-adm-pe]'); if (pe) { openEditPost(pe.dataset.admPe); return; }
        const pp = e.target.closest('[data-adm-pp]'); if (pp) { togglePinPost(pp.dataset.admPp); return; }
        const pd = e.target.closest('[data-adm-pd]'); if (pd) { deletePostFlow(pd.dataset.admPd); return; }
        const ce = e.target.closest('[data-adm-ce]'); if (ce) { openEditComment(ce.dataset.pid, ce.dataset.admCe); return; }
        const cd = e.target.closest('[data-adm-cd]'); if (cd) { deleteCommentFlow(cd.dataset.pid, cd.dataset.admCd); return; }
        const thd = e.target.closest('[data-adm-thd]'); if (thd) { deleteChatFlow(thd.dataset.admThd); return; }
        const pl = e.target.closest('[data-adm-pl-open]'); if (pl) { openPlaylistSheet(pl.dataset.admPlOpen, pl.dataset.admPlOwner || ''); return; }
      });
    }
    if (S.tab === 'popups') bindPopupsTab(body);
    if (S.tab === 'inbox') bindInbox(body);
    if (S.tab === 'controls') bindControls(body);
  }

  /* ── pull-up-to-refresh: gesture + live sync ───────────────────────── */
  let refreshing = false;
  function setPtr(text, on, busy) {
    const ind = document.getElementById('adm-ptr'); if (!ind) return;
    ind.classList.toggle('on', !!on); ind.classList.toggle('busy', !!busy);
    const b = ind.querySelector('b'); if (b && text) b.textContent = text;
    if (!on) { ind.style.transform = ''; ind.style.opacity = ''; }
  }
  async function liveRefresh() {
    if (refreshing) return;
    refreshing = true;
    /* silent sync: the indicator is the only feedback — no toast, no popup */
    setPtr('Refreshing…', true, true);
    try {
      /* push our own heartbeat first so this device shows fresh in "listening now" */
      try { if (A().pulse) A().pulse(); } catch (e) {}
      await C().refreshAll();
      try { S.lastSnap = D().snapshot(); } catch (e) {}
      lastCloudSig = cloudSig();
      if (document.getElementById('adm-page')) { if (sheetEl) renderHeader(); else renderAll(); }
    } catch (e) { /* stay quiet — keep showing the last good snapshot */ }
    refreshing = false;
    setPtr('Pull up to refresh', false, false);
  }
  function bindPullToRefresh(page) {
    const vp = document.getElementById('viewport');
    const ind = page.querySelector('#adm-ptr');
    if (!vp || !ind) return;
    if (window.__admGesture) { try { window.__admGesture(); } catch (e) {} }
    let startY = 0, dy = 0, active = false, pulling = false;
    const THRESH = 70;
    const onStart = (e) => {
      if (App.tab !== 'admin' || refreshing) { active = false; return; }
      if (document.querySelector('.adm-sheet-back.open') || document.querySelector('.mo-pop-back.open')) { active = false; return; }
      if (!e.touches || e.touches.length !== 1) { active = false; return; }
      if (vp.scrollTop > 0) { active = false; return; }
      const ae = document.activeElement;
      if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) { active = false; return; }
      startY = e.touches[0].clientY; dy = 0; active = true; pulling = false;
    };
    const onMove = (e) => {
      if (!active || !e.touches || e.touches.length !== 1) return;
      const d = startY - e.touches[0].clientY;   /* swipe up = positive */
      if (d <= 4) {
        if (pulling) { pulling = false; setPtr('Pull up to refresh', false, false); }
        return;
      }
      dy = d; pulling = true;
      if (e.cancelable) e.preventDefault();
      const pull = Math.min(52, dy * 0.5);
      ind.style.transform = `translateY(${pull}px)`;
      ind.style.opacity = String(Math.min(1, 0.35 + dy / 120));
      ind.classList.add('on');
      ind.classList.toggle('ready', dy >= THRESH);
      const b = ind.querySelector('b');
      if (b) b.textContent = dy >= THRESH ? 'Release to refresh' : 'Pull up to refresh';
    };
    const onEnd = () => {
      if (!active) return;
      active = false;
      if (!pulling) return;
      pulling = false;
      if (dy >= THRESH) liveRefresh();
      else { ind.classList.remove('ready'); setPtr('Pull up to refresh', false, false); }
      dy = 0;
    };
    vp.addEventListener('touchstart', onStart, { passive: true });
    vp.addEventListener('touchmove', onMove, { passive: false });
    vp.addEventListener('touchend', onEnd, { passive: true });
    vp.addEventListener('touchcancel', onEnd, { passive: true });
    window.__admGesture = () => {
      vp.removeEventListener('touchstart', onStart);
      vp.removeEventListener('touchmove', onMove);
      vp.removeEventListener('touchend', onEnd);
      vp.removeEventListener('touchcancel', onEnd);
      window.__admGesture = null;
    };
  }
  function mount(host) {
    if (!host) return;
    host.innerHTML = `<div class="page adm-page" id="adm-page">${SHELL}</div>`;
    const page = host.querySelector('#adm-page');
    /* Tabs live outside #adm-body, so bind them once for the life of this page. */
    page.querySelector('#adm-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-adm-tab]');
      if (!b) return;
      S.tab = b.dataset.admTab; A().vibe(6);
      const vp = document.getElementById('viewport'); if (vp) vp.scrollTop = 0;
      render();
    });
    page.querySelector('[data-adm-lock]').addEventListener('click', () => {
      A().lock(); closeSheet();
    });
    page.querySelector('[data-adm-refresh]').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget; btn.disabled = true; btn.textContent = 'Syncing…';
      await liveRefresh();
      btn.disabled = false; btn.textContent = 'Refresh';
    });
    bindPullToRefresh(page);
    try { S.lastSnap = D().snapshot(); } catch (e) { S.lastSnap = null; }
    render();
    /* own heartbeat immediately, then load everything */
    try { if (A().pulse) A().pulse(); } catch (e) {}
    C().refreshAll().then(() => { if (document.getElementById('adm-page')) { try { S.lastSnap = D().snapshot(); } catch (e) {} renderAll(); } }).catch(() => {});
    /* real-time watch while the Admin tab is open: quick live poll every 8 s, full sync every 24 s */
    if (window.__admLiveTimer) clearInterval(window.__admLiveTimer);
    let tick = 0;
    window.__admLiveTimer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (App.tab !== 'admin' || !A() || !A().isUnlocked() || !document.getElementById('adm-page')) return;
      tick++;
      if (tick % 3 === 0) { try { if (A().pulse) A().pulse(); } catch (e) {} C().refreshAll().catch(() => {}); }
      else C().refreshLive().catch(() => {});
    }, 8000);
  }

  /* keep the panel fresh while it is open; never yank focus from a form field */
  let scheduled = false, lastCloudSig = '';
  function cloudSig() {
    try {
      const c = C(), ad = c.admin || {};
      const inbox = Object.keys(ad.inbox || {}).map((k) => k + ':' + ((ad.inbox[k] || {}).status || '') + ':' + ((ad.inbox[k] || {}).updatedAt || '')).join(',');
      const songs = Object.keys((ad.stats && ad.stats.plays && ad.stats.plays.songs) || {}).map((k) => k + ':' + ((ad.stats.plays.songs[k] || {}).count || '')).join(',');
      const listen = Object.keys(ad.listening || {}).map((k) => k + ':' + ((ad.listening[k] || {}).at || '') + ':' + ((ad.listening[k] || {}).song || '')).join(',');
      const stats = ad.stats || {};
      const plays = stats.plays || {};
      const audits = Object.keys(ad.audit || {}).length;
      return [
        JSON.stringify(ad.settings || {}), JSON.stringify(ad.users || {}), Object.keys(ad.popups || {}).length,
        inbox, audits, Object.keys(plays.byDay || {}).length, songs, JSON.stringify(stats.active || {}).length,
        listen, Object.keys(ad.presence || {}).length, (c.remoteUsers ? c.remoteUsers().length : 0),
        Object.keys(c.remotePostsRaw ? c.remotePostsRaw() : {}).length,
        Object.keys(c.remotePlaylistsRaw ? c.remotePlaylistsRaw() : {}).length,
        Object.keys(c.followsMap ? c.followsMap() : {}).length,
      ].join('|');
    } catch (e) { return String(Date.now()); }
  }
  function onCloudChange() {
    if (scheduled) return; scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const page = document.getElementById('adm-page');
      if (!page || !A() || !A().isUnlocked()) return;
      /* a refreshAll in flight starts with loading=true; rebuilding here is what
         made polling flicker — wait for the finished snapshot instead */
      try { if (C().state && C().state.loading) return; } catch (e) {}
      const sig = cloudSig();
      if (sig === lastCloudSig) return;
      lastCloudSig = sig;
      const ae = document.activeElement;
      if (ae && page.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) { renderHeader(); return; }
      if (sheetEl) { renderHeader(); return; }
      renderAll();
    });
  }

  /* public surface used by patched app.js / views.js / social.js */
  window.AdminUI = {
    isTab: (t) => t === 'admin',
    mount, render, renderAll, S,
    onCloudChange, closeSheet,
    openUser: openUserInspector,
    openPlaylist: openPlaylistSheet,
  };
})();
