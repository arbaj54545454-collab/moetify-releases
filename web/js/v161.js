/* ═══════════════════════════════════════════════════════════════════
   MOETIFY v1.6.1 · v161.js — the polish layer:
   Hinglish lyrics, real mood artwork, owner dashboard + device list,
   one-tap rating with fold-away animation, no search lock-in, no
   optimising popup (silent auto-tune), instant alt-video sync.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { esc, ico, artUrl } = U;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  function pref(k, v) { return arguments.length > 1 ? L.pref(k, v) : L.pref(k); }
  function toast(m, i) { try { UI.toast(m, i || 'sparkle'); } catch (e) {} }

  /* ── 1 · Devanagari → Hinglish (Roman) transliteration ─────────── */
  const H_CON = {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
    'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
    'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
    'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
    'ळ': 'l', 'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y',
    'क्ष': 'ksh', 'ज्ञ': 'gyan', 'त्र': 'tr', 'श्र': 'shr', 'द्य': 'dy', 'द्व': 'dv', 'ह्म': 'hm', 'ट्र': 'tr', 'ड्र': 'dr',
  };
  const H_VOW = {
    'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
    'ऑ': 'o', 'ऍ': 'e', 'ऎ': 'e', 'ऒ': 'o',
  };
  const H_MATRA = {
    'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
    'ॉ': 'o', 'ॅ': 'e', 'ॆ': 'e', 'ॊ': 'o', 'ऺ': '', 'ऻ': 'aa',
  };
  const H_SIGN = {
    'ं': 'n', 'ँ': 'n', 'ः': 'h', '़': '', '्': '', 'ऽ': '', 'ॐ': 'om',
    '।': '. ', '॥': '. ', '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
    '\u200c': '', '\u200d': '', '\u200b': '', '\ufeff': '',
  };
  function hinglish(input) {
    const s = String(input == null ? '' : input);
    if (!/[\u0900-\u097F]/.test(s)) return s;
    let out = '';
    let i = 0;
    const isCon = (ch) => !!ch && Object.prototype.hasOwnProperty.call(H_CON, ch);
    while (i < s.length) {
      const ch = s[i];
      /* two-char conjuncts first */
      const two = s.slice(i, i + 2);
      if (H_CON[two]) {
        out += H_CON[two];
        i += 2;
        const nx = s[i];
        if (nx && H_MATRA[nx]) { out += H_MATRA[nx]; i++; }
        else if (nx === '्') { i++; }
        else if (!isCon(nx) && !(nx && H_VOW[nx])) out += 'a';
        continue;
      }
      if (H_CON[ch]) {
        out += H_CON[ch];
        i++;
        const nx = s[i];
        if (nx && H_MATRA[nx] != null) { out += H_MATRA[nx]; i++; }
        else if (nx === '्') { i++; }
        else if (nx === 'ँ' || nx === 'ं') {
          out += 'a';
          out += H_SIGN[nx]; i++;
        } else if (!isCon(nx)) {
          /* inherent 'a' unless at word end before a space/punct (keep soft) */
          if (nx && /[\s,.;:!?)\]]/.test(nx)) { /* word-final schwa dropped, Hinglish style */ }
          else if (nx != null && H_VOW[nx]) { /* next independent vowel: keep a */ out += 'a'; }
          else if (nx == null) { /* end */ }
          else out += 'a';
        }
        continue;
      }
      if (H_VOW[ch]) { out += H_VOW[ch]; i++; continue; }
      if (H_MATRA[ch] != null) { out += H_MATRA[ch]; i++; continue; }
      if (H_SIGN[ch] != null) { out += H_SIGN[ch]; i++; continue; }
      if (/[\u0900-\u097F]/.test(ch)) { i++; continue; }
      out += ch; i++;
    }
    out = out.replace(/aa+/g, 'aa').replace(/[ \t]+/g, ' ');
    return out;
  }
  function maybeHinglish(text) {
    if (text == null) return text;
    const s = String(text);
    return /[\u0900-\u097F]/.test(s) ? hinglish(s) : s;
  }

  /* ── 2 · hero + now-playing text mappers ───────────────────────── */
  function tracksHinglish(lines) {
    if (!Array.isArray(lines)) return lines;
    return lines.map((l) => (l && l.text != null ? Object.assign({}, l, { text: maybeHinglish(l.text) }) : l));
  }

  /* ── 3 · devices registry (owner dashboard) ────────────────────── */
  function lsGet(k, fb) { try { const r = localStorage.getItem(k); return r == null ? fb : JSON.parse(r); } catch (e) { return fb; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function deviceName() {
    try {
      const uname = (window.V160 && V160.username && V160.username()) || '';
      if (uname) return uname;
      const ua = navigator.userAgent || '';
      const m = ua.match(/Android [\d.]+;\s*([^;)]+?)(?:\s+Build|\))/);
      if (m && m[1] && !/^wv$/i.test(m[1].trim())) return m[1].trim().slice(0, 28);
      if (/Android/i.test(ua)) return 'Android phone';
      if (/iPhone|iPad/i.test(ua)) return 'iPhone';
      return 'This device';
    } catch (e) { return 'This device'; }
  }
  function devices() {
    const list = lsGet('moetify.devices', []);
    return Array.isArray(list) ? list.slice().sort((a, b) => (b.at || 0) - (a.at || 0)) : [];
  }
  function registerDevice() {
    try {
      let id = localStorage.getItem('moetify.deviceId');
      if (!id) { id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem('moetify.deviceId', id); }
      const list = lsGet('moetify.devices', []);
      const arr = Array.isArray(list) ? list : [];
      const now = Date.now();
      const nm = deviceName();
      const hit = arr.find((x) => x && x.id === id);
      if (hit) { hit.at = now; hit.name = nm; }
      else arr.push({ id, name: nm, at: now, first: now, ua: String(navigator.userAgent || '').slice(0, 120) });
      if (arr.length > 60) arr.length = 60;
      lsSet('moetify.devices', arr);
      registerDevice._id = id;
      return id;
    } catch (e) { return ''; }
  }

  /* ── 4 · owner code + dashboard ────────────────────────────────── */
  const OWNER_CODE = 'MOETIFY-OWNER-6767';
  function isOwner() { return !!pref('owner'); }
  function ownerCode() { return OWNER_CODE; }
  function importOwnerCode(code) {
    const c = String(code || '').trim().toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');
    if (c === OWNER_CODE || c === 'MOETIFY-OWNER:6767' || /^MOETIFY[-]?OWNER[: -]?6767$/.test(c)) {
      pref('owner', true);
      try { window.dispatchEvent(new CustomEvent('moetify:owner', { detail: { owner: true } })); } catch (e) {}
      return true;
    }
    return false;
  }
  function fmtDay(ts) {
    try {
      const d = new Date(ts || Date.now());
      return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }
  function starSvg(n) {
    const full = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5 6.1 20.6l1.2-6.5L2.5 9.5l6.6-.9z"/></svg>';
    const dim = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" opacity=".22" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5 6.1 20.6l1.2-6.5L2.5 9.5l6.6-.9z"/></svg>';
    return { full, dim };
  }
  function ownerHtml() {
    /* v2.7: the public "Owner access" row is gone from Settings. The owner
       dashboard only appears on devices already unlocked with the owner code. */
    if (!isOwner()) return '';
    const localId = registerDevice._id || (function () { try { return localStorage.getItem('moetify.deviceId') || ''; } catch (e) { return ''; } })();
    const r = L.ratings();
    const inbox = (r.inbox || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
    const n = inbox.length;
    const avg = n ? inbox.reduce((a, x) => a + (Number(x.stars) || 0), 0) / n : 0;
    const st = (k) => `<i class="od-star ${k <= Math.round(avg) ? 'on' : ''}">${k <= Math.round(avg) ? starSvg().full : starSvg().dim}</i>`;
    const rows = inbox.slice(0, 40).map((x) => {
      const s = Math.max(1, Math.min(5, Number(x.stars) || 0));
      let stars = '';
      for (let k = 1; k <= 5; k++) stars += k <= s ? starSvg().full : starSvg().dim;
      return `<div class="od-row"><span class="od-who ellip"><b>${esc(String(x.from || 'MOETIFY user'))}</b><small>${esc(fmtDay(x.at))}${x.version ? ' · v' + esc(String(x.version).slice(0, 8)) : ''}${x.note ? ' · ' + esc(String(x.note).slice(0, 80)) : ''}</small></span><span class="rt-stars">${stars}</span></div>`;
    }).join('');
    /* device list = locally registered devices + any device ids found in
       imported ratings, so the count reflects everyone who rated too */
    const byId = {};
    devices().forEach((d) => { if (d && d.id) byId[d.id] = Object.assign({ rated: 0 }, d); });
    inbox.forEach((x) => {
      const id = String(x.device || '').trim();
      if (!id) return;
      if (!byId[id]) byId[id] = { id, name: String(x.from || 'MOETIFY user'), at: Number(x.at) || 0, via: 'rating', rated: 0 };
      byId[id].rated = (byId[id].rated || 0) + 1;
      if (byId[id].via === 'rating') byId[id].name = String(x.from || byId[id].name || 'MOETIFY user');
    });
    const devList = Object.keys(byId).map((k) => byId[k]).sort((a, b) => (b.at || 0) - (a.at || 0));
    const devRows = devList.map((d) => `<div class="od-row"><span class="od-who ellip"><b>${esc(String(d.name || 'Device'))}</b><small>${esc(fmtDay(d.at))}${d.id === localId ? ' · this phone' : ''}${d.rated ? ' · ' + d.rated + ' rating' + (d.rated === 1 ? '' : 's') : ''}</small></span><span class="od-dot" title="Running MOETIFY"></span></div>`).join('');
    return `<div class="set-sec v161-owner" data-owner-root>
      <div class="set-sec-title">Owner · private dashboard</div>
      <div class="od-sum">
        <div class="od-stat"><b data-od-devcount>${devList.length}</b><span>${devList.length === 1 ? 'device' : 'devices'} running MOETIFY</span></div>
        <div class="od-stat"><b>${n}</b><span>${n === 1 ? 'rating' : 'ratings'} received</span></div>
        <div class="od-stat"><b>${n ? avg.toFixed(1) : '—'}</b><span>average rating</span></div>
      </div>
      <div class="od-card"><div class="od-head"><span>Devices</span><small>${devList.length} seen</small></div>${devRows || '<div class="od-empty">No devices logged yet.</div>'}</div>
      <div class="od-card"><div class="od-head"><span>Ratings inbox</span><small>${n ? avg.toFixed(1) + ' / 5 · ' + n + ' rating' + (n === 1 ? '' : 's') : 'none yet'}</small></div>
        <div class="od-avg">${n ? [1, 2, 3, 4, 5].map(st).join('') + `<b>${avg.toFixed(1)}</b>` : ''}</div>
        ${rows || '<div class="od-empty">No ratings yet. When users rate the app and you import their ratings code, they show up here.</div>'}</div>
      <div class="od-btns">
        <button class="btn btn-primary btn-sm" data-owner-ratings-import>Import ratings code</button>
        <button class="btn btn-glass btn-sm" data-owner-export>Share my ratings code</button>
        <button class="btn btn-glass btn-sm" data-owner-copy>Copy owner code</button>
        <button class="btn btn-glass btn-sm" data-owner-refresh>Refresh</button>
      </div>
      <div class="own-hint">Owner code: <b>${esc(OWNER_CODE)}</b> — enter it under Owner access on any device running MOETIFY.</div>
    </div>`;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e) { return false; }
  }
  function bindOwner(root) {
    const sec = root.querySelector('[data-owner-root]');
    if (!sec) return;
    const unlock = sec.querySelector('[data-owner-unlock]');
    if (unlock) unlock.addEventListener('click', async () => {
      let code = '';
      try {
        code = await UI.prompt({ title: 'Owner access', message: 'Paste your MOETIFY owner code to unlock the private dashboard.', placeholder: 'MOETIFY-OWNER:…', confirm: 'Unlock' });
      } catch (e) { code = ''; }
      if (!code) return;
      if (importOwnerCode(code)) {
        toast('Owner dashboard unlocked', 'check');
        /* the prompt sheet replaces Settings while it is open, so reopen
           Settings straight away and land the user on the owner dashboard */
        if (document.querySelector('.sheet.open')) refreshSettingsOwner(root);
        else setTimeout(() => { try { if (window.Sheets && Sheets.settings) Sheets.settings(); } catch (e) {} }, 140);
      } else toast('That owner code is not valid', 'sad');
    });
    const imp = sec.querySelector('[data-owner-ratings-import]');
    if (imp) imp.addEventListener('click', async () => {
      let code = '';
      try { code = await UI.prompt({ title: 'Import ratings code', message: 'Paste a MOETIFYR1:… code from a user to add their ratings here.', placeholder: 'MOETIFYR1:…', confirm: 'Import' }); } catch (e) { code = ''; }
      if (!code) return;
      try {
        const added = V160.importRatingsCode(code);
        toast(added ? `Added ${added} rating${added === 1 ? '' : 's'}` : 'No new ratings in that code', 'check');
        refreshSettingsOwner(root);
      } catch (e) { toast('That ratings code is not valid', 'sad'); }
    });
    const cp = sec.querySelector('[data-owner-copy]');
    if (cp) cp.addEventListener('click', async () => { await copyText(OWNER_CODE); toast('Owner code copied', 'check'); });
    const ex = sec.querySelector('[data-owner-export]');
    if (ex) ex.addEventListener('click', async () => {
      let code = '';
      try { code = (window.V160 && V160.ratingsCode) ? V160.ratingsCode() : ''; } catch (e) {}
      if (!code) { toast('Nothing to export yet', 'sad'); return; }
      const ok = await copyText(code);
      toast(ok ? 'Ratings code copied' : 'Could not copy — long-press to copy', ok ? 'check' : 'sad');
    });
    const rf = sec.querySelector('[data-owner-refresh]');
    if (rf) rf.addEventListener('click', () => refreshSettingsOwner(root));
  }
  function refreshSettingsOwner(root) {
    const body = (root && root.querySelector) ? (root.querySelector('.sheet-body') || root) : (document.querySelector('.sheet.open .sheet-body') || document.querySelector('.sheet-body'));
    const old = body && body.querySelector('[data-owner-root]');
    if (!old) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = ownerHtml();
    old.replaceWith(wrap.firstElementChild);
    bindOwner(body);
  }
  function decorateSettings(sheet) {
    try {
      const body = (sheet && sheet.body) || document.querySelector('.sheet.open .sheet-body');
      if (!body || body.querySelector('[data-owner-root]')) return;
      const html = ownerHtml();
      if (!html) return;
      const wrap = document.createElement('div');
      wrap.innerHTML = html;
      if (wrap.firstElementChild) body.appendChild(wrap.firstElementChild);
      bindOwner(body);
    } catch (e) {}
  }
  function patchSheets() {
    if (!window.UI || !UI.sheet || UI.sheet._v161) return;
    const orig = UI.sheet;
    const wrapped = function (opts) {
      const s = orig.apply(this, arguments);
      try {
        if (opts && /^Settings/i.test(String(opts.title || ''))) {
          setTimeout(() => decorateSettings(s), 20);
          setTimeout(() => decorateSettings(s), 260);
        }
      } catch (e) {}
      return s;
    };
    wrapped._v161 = true;
    UI.sheet = wrapped;
  }

  /* ── 5 · rating card override (one-tap, folds away cleanly) ─────── */
  function ratingHtml() {
    const mine = Number(pref('rated') || 0);
    const star = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5 6.1 20.6l1.2-6.5L2.5 9.5l6.6-.9z"/></svg>';
    const starsHtml = [1, 2, 3, 4, 5].map((n) => `<button class="rt-btn${mine >= n ? ' hot' : ''}" data-rt-star="${n}" aria-label="${n} star${n === 1 ? '' : 's'}" aria-pressed="${mine === n ? 'true' : 'false'}">${star}</button>`).join('');
    /* v2.0: once rated, the prompt is gone for good — no re-rate card */
    if (mine > 0) return '';
    return `<div class="set-sec v161-rating" id="v16-rating-sec">
      <div class="rt-box" data-rt-box>
        <div class="rt-main">
          <div class="rt-tx" data-rt-main-tx><b data-rt-title>Rate MOETIFY</b><span data-rt-sub>How is the app treating you? Tap a star — it only takes a second.</span></div>
          <div class="rt-stars" data-rt-pick role="radiogroup" aria-label="Rate MOETIFY">${starsHtml}</div>
        </div>
        <div class="rt-thanks" data-rt-thanks aria-live="polite">
          <span class="rt-thanks-ico">${ico('heartFill', 26)}</span>
          <b>Thanks for rating!</b><span data-rt-thanks-sub>Saved to your ratings</span>
        </div>
      </div>
    </div>`;
  }
  function bindRating(root) {
    const sec = (root || document).querySelector('#v16-rating-sec');
    if (!sec) return;
    const box = sec.querySelector('[data-rt-box]');
    const pick = sec.querySelector('[data-rt-pick]');
    const sub = sec.querySelector('[data-rt-sub]');
    const thanksSub = sec.querySelector('[data-rt-thanks-sub]');
    if (!box || !pick) return;
    const compact = box.classList.contains('rt-compact');
    let initial = compact ? Number(pref('rated') || 0) : 0;
    let busy = false;
    const stars = $$('[data-rt-star]', pick);
    const paint = (n) => stars.forEach((el) => el.classList.toggle('hot', Number(el.dataset.rtStar) <= n));
    const labels = ['', 'Ouch', 'Meh', 'Pretty good', 'Really good', 'Love it!'];
    stars.forEach((el) => {
      const n = Number(el.dataset.rtStar) || 0;
      el.addEventListener('pointerenter', () => { if (!box.classList.contains('rated') && !busy) { paint(n); if (sub) sub.textContent = labels[n] || ''; } });
      el.addEventListener('pointerleave', () => { if (!box.classList.contains('rated') && !busy) { paint(initial); if (sub) sub.textContent = compact ? 'Tap a star to change your rating.' : 'How is the app treating you? Tap a star — it only takes a second.'; } });
      el.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (busy || box.classList.contains('rated')) return;
        busy = true;
        paint(n);
        try { L.rate(n); } catch (e) {}
        try { UI.haptic(12); } catch (e) {}
        try { window.dispatchEvent(new CustomEvent('moetify:rated', { detail: { stars: n } })); } catch (e) {}
        try { if (window.V160 && V160.refreshInboxRow) V160.refreshInboxRow(); } catch (e) {}
        let who = '';
        try {
          who = (window.MoetifyAuth && MoetifyAuth.displayName && MoetifyAuth.displayName()) || (window.V160 && V160.username && V160.username()) || '';
        } catch (e) { who = ''; }
        who = String(who || '').trim();
        if (who === 'there') who = '';
        if (compact) {
          /* re-rating: acknowledge, then fold the card away smoothly */
          if (sub) sub.textContent = (labels[n] ? labels[n] + ' — ' : '') + 'updated. Thank you!';
          const b = sec.querySelector('[data-rt-main-tx] b');
          if (b) b.textContent = `You rated MOETIFY ${n} / 5`;
          box.classList.add('fold');
          setTimeout(() => { try { sec.remove(); } catch (e) {} }, 520);
          return;
        }
        /* v2.7: full-width thank-you with the reviewer's name + owner visibility tag */
        const tb = box.querySelector('.rt-thanks b');
        if (tb) tb.textContent = who ? `Thank you, ${who}!` : 'Thank you for rating!';
        box.classList.add('rated');
        if (thanksSub) thanksSub.textContent = (labels[n] ? labels[n] + ' · ' : '') + 'saved for the owner';
        let tag = box.querySelector('.rt-thanks-tag');
        if (!tag) {
          tag = document.createElement('span');
          tag.className = 'rt-thanks-tag';
          box.querySelector('.rt-thanks').appendChild(tag);
        }
        tag.textContent = (isOwner() ? 'Owner view' : 'Visible to owner') + ' · ' + n + '/5';
        setTimeout(() => { box.classList.add('fold'); }, 900);
        setTimeout(() => { try { sec.remove(); } catch (e) {} }, 1480);
      });
    });
  }

  /* ── 6 · mood artwork hydration ────────────────────────────────── */
  const moodArt = (function () { try { const c = JSON.parse(localStorage.getItem('moetify.moodArt') || '{}'); return (c && typeof c === 'object') ? c : {}; } catch (e) { return {}; } })();
  const moodWaiting = {};
  function saveMoodArt() { try { localStorage.setItem('moetify.moodArt', JSON.stringify(moodArt)); } catch (e) {} }
  async function moodThumb(params) {
    if (!params) return '';
    if (moodArt[params]) return moodArt[params];
    if (moodWaiting[params]) return moodWaiting[params];
    moodWaiting[params] = (async () => {
      try {
        const d = await API.get('/api/mood-playlists', { params }, { timeout: 14000 });
        const cols = (d && (d.collections || d.playlists || d.items)) || [];
        const hit = cols.find((c) => c && (c.thumbnail || c.thumb || c.cover));
        const u = hit ? String(hit.thumbnail || hit.thumb || hit.cover) : '';
        if (u) { moodArt[params] = u; saveMoodArt(); }
        return u;
      } catch (e) { return ''; }
    })();
    const u = await moodWaiting[params];
    delete moodWaiting[params];
    return u;
  }
  async function hydrateMoodArt() {
    /* Discover tiles, the All moods sheet and any album/playlist tiles all
       share .mood-tile > .mt-art — hydrate every one of them. */
    const tiles = $$('.mood-tile:not([data-art-done])').slice(0, 120);
    if (!tiles.length) return;
    let idx = 0;
    const worker = async () => {
      while (idx < tiles.length) {
        const tile = tiles[idx++];
        tile.dataset.artDone = '1';
        const art = tile.querySelector('.mt-art');
        const params = tile.dataset.params || tile.dataset.amParams || '';
        if (!art || !params) continue;
        /* if render already supplied a real cover, keep it and remember it */
        const existing = art.querySelector('img');
        if (existing && existing.getAttribute('src')) {
          const curThumb = tile.dataset.thumb || tile.dataset.amThumb || '';
          if (curThumb && !moodArt[params]) { moodArt[params] = curThumb; saveMoodArt(); }
          continue;
        }
        let u = moodArt[params];
        if (!u) { try { u = await moodThumb(params); } catch (e) { u = ''; } }
        if (!u || art.querySelector('img')) continue;
        if (tile.dataset.amParams != null) tile.dataset.amThumb = u;
        else tile.dataset.thumb = u;
        try {
          const img = document.createElement('img');
          img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
          img.onload = () => img.classList.add('in');
          img.onerror = () => { try { img.remove(); } catch (e) {} };
          img.src = artUrl(u, 320);
          art.insertBefore(img, art.firstChild);
          art.classList.add('has-art');
        } catch (e) {}
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  }
  let moodObs = null;
  let moodDeb = 0;
  function watchMoodArt() {
    if (moodObs) return;
    const host = document.body || document.documentElement;
    moodObs = new MutationObserver(() => {
      /* cheap debounce: do the DOM query once things settle, not per mutation */
      clearTimeout(moodDeb);
      moodDeb = setTimeout(hydrateMoodArt, 120);
    });
    moodObs.observe(host, { childList: true, subtree: true });
  }

  /* ── 7 · search: tabs stay, leaving search resets it cleanly ───── */
  let lastTab = '';
  function resetSearchUi() {
    try {
      const q = document.getElementById('q');
      if (q) {
        if (q.value) {
          q.value = '';
          try { q.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
        }
        try { q.blur(); } catch (e) {}
      }
      const c = document.getElementById('q-clear');
      if (c) c.hidden = true;
      const lt = document.getElementById('lyric-toggle');
      if (lt && lt.classList.contains('on')) { try { lt.click(); } catch (e) {} }
      try { Views.state.searchLyric = false; Views.state.searchScope = 'songs'; Views.state.lastQuery = ''; } catch (e) {}
      try { const b = document.getElementById('search-body'); if (b && q && !q.value.trim()) { /* idle page re-renders via input handler */ } } catch (e) {}
    } catch (e) {}
  }
  function syncTabState() {
    try {
      const tab = (window.App && App.tab) || '';
      if (lastTab === 'search' && tab !== 'search') resetSearchUi();
      lastTab = tab;
      document.documentElement.classList.remove('v16-searching');
      if (document.body) document.body.classList.remove('v16-searching');
    } catch (e) {}
  }
  function patchSearch() {
    if (window.V160) {
      V160.syncSearching = function () {
        document.documentElement.classList.remove('v16-searching');
        if (document.body) document.body.classList.remove('v16-searching');
      };
    }
    if (window.App && typeof App.goto === 'function' && !App.goto._v161) {
      const orig = App.goto;
      const wrapped = function (tab) {
        try {
          const cur = (window.App && App.tab) || lastTab;
          if ((cur === 'search' || lastTab === 'search') && tab !== 'search') resetSearchUi();
        } catch (e) {}
        const r = orig.apply(this, arguments);
        setTimeout(syncTabState, 60);
        return r;
      };
      wrapped._v161 = true;
      App.goto = wrapped;
    }
  }

  /* ── 8 · alt-video switch → refresh Home hero + NP immediately ─── */
  let altDeb = 0;
  function onAltChanged() {
    /* v160.select dispatches the event and L.setAltVideo emits pref — collapse
       both into one refresh so Home/NP never double-render. */
    clearTimeout(altDeb);
    altDeb = setTimeout(() => {
      try {
        if (window.PlayerUI && PlayerUI.syncAltVisual) PlayerUI.syncAltVisual();
      } catch (e) {}
      try {
        if (window.Views && Views.state && window.App && App.tab === 'home' && Views.refreshHomeResume) {
          Views.refreshHomeResume();
        }
      } catch (e) {}
    }, 0);
  }
  function hookAlt() {
    if (hookAlt._on) return;
    hookAlt._on = true;
    window.addEventListener('moetify:altvideo', onAltChanged);
    window.addEventListener('moetify:username', () => {
      try { registerDevice(); } catch (e) {}
      try { if (isOwner()) refreshSettingsOwner(document); } catch (e) {}
    });
    try {
      L.on('pref', (d) => {
        if (!d || !d.key) return;
        if (d.key === 'altVideo' || d.key === 'username') {
          if (d.key === 'altVideo') onAltChanged();
          else { try { registerDevice(); } catch (e) {} }
        }
      });
    } catch (e) {}
  }

  /* ── 9 · periodic tab watcher (covers popstate / native back) ──── */
  function startWatcher() {
    setInterval(syncTabState, 350);
    window.addEventListener('popstate', () => setTimeout(syncTabState, 80));
    document.addEventListener('visibilitychange', () => { syncTabState(); });
  }

  let inited = false;
  function init() {
    if (inited) return;
    inited = true;
    registerDevice();
    registerDevice._id = (function () { try { return localStorage.getItem('moetify.deviceId') || ''; } catch (e) { return ''; } })();
    patchSheets();
    patchSearch();
    hookAlt();
    watchMoodArt();
    if (window.V160) {
      V160.ratingHtml = ratingHtml;
      V160.bindRating = bindRating;
    }
    try { if (window.Sheets && Sheets.settings) { /* UI.sheet wrapper covers it */ } } catch (e) {}
    setTimeout(() => { syncTabState(); hydrateMoodArt(); }, 600);
    setTimeout(hydrateMoodArt, 2200);
    setTimeout(patchSearch, 1600);
    setTimeout(patchSheets, 1600);
  }

  window.addEventListener('load', () => setTimeout(init, 30));
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(init, 60);
  startWatcher();

  window.V161 = {
    version: '3.3.3',
    hinglish, maybeHinglish, tracksHinglish,
    devices, registerDevice, deviceName,
    isOwner, ownerCode, importOwnerCode, ownerHtml, bindOwner, decorateSettings, refreshSettingsOwner, OWNER_CODE,
    ratingHtml, bindRating,
    hydrateMoodArt, moodArt,
    resetSearchUi, syncTabState,
    init,
  };
})();
