/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/ui.js — DOM for the social overlay (Chat / Find / Profile / Share)
   Renders from Social.S; every click/input goes through Social.* methods.
   Only replaces a section when its HTML actually changed, so typing, focus
   and scroll stay put while messages stream in.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const { esc, ico, fmtAgo, fmtDate, fmtTime } = U;
  let root, panelEl, headEl, bodyEl, footEl;
  let mounted = false;
  let lastHead = '', lastBody = '', lastFoot = '', lastRoute = '', lastKey = '';
  const authForm = { email: '', password: '', name: '' };
  const cfgForm = { apiBase: '', projectId: '', googleClientId: '' };
  let pendingBottom = false;
  const DEV_API_BASE = 'http://127.0.0.1:4780';
  const DEV_PROJECT_ID = '11111111-1111-4111-8111-111111111111';

  /* ── tiny view helpers ──────────────────────────────────────────────── */
  function initialOf(u) {
    const n = (u && (u.name || u.username)) || '?';
    return String(n).trim().slice(0, 1).toUpperCase() || '?';
  }
  function avatar(u, cls) {
    const img = u && u.avatar ? `<img src="${esc(u.avatar)}" alt="" loading="lazy" onerror="this.remove()">` : '';
    return `<span class="soc-av ${cls || ''}"><span>${esc(initialOf(u))}</span>${img}</span>`;
  }
  function errBox(text, extra) {
    return text ? `<div class="soc-err ${extra || ''}" role="alert">${esc(text)}</div>` : '';
  }
  function okBox(text) {
    return text ? `<div class="soc-ok" role="status">${esc(text)}</div>` : '';
  }
  function fmtClock(iso) {
    try { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; }
  }
  function dayKey(iso) {
    try { const d = new Date(iso); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); } catch (e) { return ''; }
  }
  function dayLabel(iso) {
    try {
      const d = new Date(iso), n = new Date();
      const k = dayKey(iso);
      if (k === dayKey(n.toISOString())) return 'Today';
      const y = new Date(n.getTime() - 86400000);
      if (k === dayKey(y.toISOString())) return 'Yesterday';
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
    } catch (e) { return ''; }
  }
  function setHTML(el, html, last) { if (html !== last) { el.innerHTML = html; return html; } return last; }
  function connLabel(state) {
    if (state === 'connected') return 'Live';
    if (state === 'connecting') return 'Connecting…';
    if (state === 'error') return 'Reconnecting…';
    return 'Offline';
  }
  function fileSize(n) {
    const b = Number(n) || 0;
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(b / 1024)) + ' KB';
  }

  /* ── HEAD ───────────────────────────────────────────────────────────── */
  function topBar(o) {
    const left = o.left || '<span class="soc-sp"></span>';
    const right = o.right || '<span class="soc-sp"></span>';
    return `<div class="soc-top">${left}<div class="soc-title">${esc(o.title || '')}</div>${right}</div>`;
  }
  function backBtn(act) { return `<button class="soc-ib" data-sact="${act || 'back'}" aria-label="Back">${ico('back', 20)}</button>`; }
  function closeBtn() { return `<button class="soc-ib" data-sact="close" aria-label="Close chat">${ico('x', 20)}</button>`; }

  function buildHead() {
    const S = Social.S, H = Social.helpers;
    /* v2.1 social media routes (feed / post / explore / edit / connections / activity) */
    if (window.SocialIGUI && SocialIGUI.handlesHead(S.route)) return SocialIGUI.head(S.route);
    switch (S.route) {
      case 'connect':
        return `<div class="soc-top"><span class="soc-sp"></span><div class="soc-title">Connect</div>${closeBtn()}</div>`;
      case 'auth': {
        const left = S.configured ? backBtn('back') : '';
        return topBar({ title: 'MOETIFY Chat', left: left || '<span class="soc-sp"></span>', right: closeBtn() });
      }
      case 'onboarding': {
        if (S.onboard.mode === 'edit') return topBar({ title: 'Edit profile', left: backBtn('back'), right: '<span class="soc-sp"></span>' });
        return topBar({ title: 'Create your profile', left: '<span class="soc-sp"></span>', right: closeBtn() });
      }
      case 'inbox': {
        return `<div class="soc-top">
            <div class="soc-brand"><span class="soc-live ${S.rtState === 'connected' ? 'on' : ''}"></span><b>Chat</b></div>
            <div class="soc-acts">
              <button class="soc-ib" data-sact="open-settings" aria-label="Chat settings">${ico('settings', 19)}</button>
              ${closeBtn()}
            </div>
          </div>
          <div class="soc-tabs" role="tablist">
            <button role="tab" class="soc-tab ${S.inboxTab === 'chats' ? 'on' : ''}" data-sact="inbox-tab" data-tab="chats" aria-selected="${S.inboxTab === 'chats'}">Chats${S.unread.total ? ` <i class="soc-pill">${S.unread.total > 99 ? '99+' : S.unread.total}</i>` : ''}</button>
            <button role="tab" class="soc-tab ${S.inboxTab === 'find' ? 'on' : ''}" data-sact="inbox-tab" data-tab="find" aria-selected="${S.inboxTab === 'find'}">Find people</button>
            <button role="tab" class="soc-tab ${S.inboxTab === 'you' ? 'on' : ''}" data-sact="inbox-tab" data-tab="you" aria-selected="${S.inboxTab === 'you'}">You</button>
          </div>`;
      }
      case 'thread': {
        const t = Social.activeThread();
        const peer = Social.activePeer() || (t && t.peer) || {};
        const stLine = H.statusLine(t && t.peerStatus);
        const name = peer.name || (peer.username ? '@' + peer.username : 'Chat');
        const sub = t && t.peerTypingAt && (Date.now() - t.peerTypingAt < 4500)
          ? '<span class="soc-typing">typing…</span>'
          : (stLine ? `<span class="soc-pstatus">${esc(stLine)}</span>` : `<span class="soc-handle">${peer.username ? '@' + esc(peer.username) : (connLabel(S.rtState))}</span>`);
        const canProfile = !!(peer && peer.id);
        return `<div class="soc-top soc-top-thread">
            ${backBtn('back')}
            <button class="soc-peer" ${canProfile ? 'data-sact="open-peer-profile"' : 'disabled'} aria-label="Open profile">
              ${avatar(peer, 'sm')}
              <span class="soc-peer-txt"><b>${esc(name)}</b>${sub}</span>
            </button>
            ${closeBtn()}
          </div>`;
      }
      case 'profile':
        return topBar({ title: 'Profile', left: backBtn('back'), right: closeBtn() });
      case 'share': {
        const left = S.share.step === 'compose' ? backBtn('share-back-pick') : backBtn('back');
        return topBar({ title: 'Share to Chat', left, right: closeBtn() });
      }
      default:
        return topBar({ title: 'Chat', right: closeBtn() });
    }
  }

  /* ── BODY: connect ──────────────────────────────────────────────────── */
  function bodyConnect() {
    const f = cfgForm;
    return `<div class="soc-pad">
      <div class="soc-hero">
        <div class="soc-hero-ic">${ico('chat', 26)}</div>
        <h2>Connect MOETIFY Chat</h2>
        <p>Chat runs on your own Agora server. Enter the three <b>public</b> values — never a secret key, service key or password.</p>
      </div>
      <form data-sform="config" class="soc-form" autocomplete="off" novalidate>
        <label class="soc-lab">Agora server URL
          <input class="soc-inp" name="apiBase" data-sinp="cfg-api" type="url" inputmode="url" placeholder="https://chat.example.com" value="${esc(f.apiBase)}" autocapitalize="off" spellcheck="false">
          <span class="soc-hint">For local testing: http://127.0.0.1:4780</span>
        </label>
        <label class="soc-lab">Project ID
          <input class="soc-inp" name="projectId" data-sinp="cfg-pid" placeholder="11111111-1111-4111-8111-111111111111" value="${esc(f.projectId)}" autocapitalize="off" spellcheck="false">
          <span class="soc-hint">The project UUID from your Agora dashboard or seed script.</span>
        </label>
        <label class="soc-lab">Google client ID <span class="soc-opt">optional, used for Google sign-in</span>
          <input class="soc-inp" name="googleClientId" data-sinp="cfg-gid" placeholder="1234567890-abc.apps.googleusercontent.com" value="${esc(f.googleClientId)}" autocapitalize="off" spellcheck="false">
        </label>
        <div class="soc-err" id="soc-cfg-err" role="alert" hidden></div>
        <button class="soc-btn soc-btn-primary" type="submit">Save &amp; continue</button>
      </form>
      <div class="soc-dev">
        <div class="soc-dev-h">${ico('bolt', 15)} Just testing on this computer?</div>
        <p class="soc-muted">No server yet? The local mock in <code>agora/dev/mock-server.mjs</code> fills in the project ID and server URL for you.</p>
        <button class="soc-btn soc-btn-ghost" data-sact="dev-fill" type="button">Use local demo server</button>
      </div>
      <p class="soc-fine">Only public values are stored on this device. The App Certificate and service keys stay on the server, and this screen never asks for them.</p>
    </div>`;
  }

  /* ── BODY: auth ─────────────────────────────────────────────────────── */
  function devBlock() {
    const S = Social.S;
    if (!S.dev.accounts) {
      return `<div class="soc-dev">
        <div class="soc-dev-h">${ico('bolt', 15)} Local demo server detected</div>
        <p class="soc-muted">Sign in with a one-tap test account — no email needed.</p>
        <button class="soc-btn soc-btn-ghost" data-sact="dev-refresh" type="button">Load demo accounts</button>
      </div>`;
    }
    const chips = S.dev.accounts.map((a) => {
      const key = a.username || a.id;
      const label = a.username ? '@' + a.username : (a.name || 'New user');
      return `<button class="soc-chip" data-sact="dev-signin" data-account="${esc(key)}" type="button">${esc(label)}</button>`;
    }).join('');
    return `<div class="soc-dev">
      <div class="soc-dev-h">${ico('bolt', 15)} Local demo server · one-tap test accounts</div>
      <div class="soc-chips">${chips}
        <button class="soc-chip soc-chip-new" data-sact="dev-signin" data-account="new" type="button">+ New test user</button>
      </div>
      <p class="soc-fine">Mock accounts only. Data resets when the mock server restarts.</p>
    </div>`;
  }

  function bodyAuth() {
    const S = Social.S, a = S.auth, oa = S.oauth;
    const signup = a.mode === 'signup';
    return `<div class="soc-pad">
      <div class="soc-hero">
        <div class="soc-hero-ic">${ico('headphones', 26)}</div>
        <h2>Welcome to MOETIFY Chat</h2>
        <p>Find people by <b>@username</b>, chat one-to-one, share songs and see what friends are listening to.</p>
      </div>
      ${okBox(a.notice)}
      <button class="soc-btn soc-btn-google" type="button" data-sact="oauth-google" ${oa.busy ? 'disabled' : ''}>
        <span class="soc-g">G</span>${oa.busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      ${errBox(oa.error)}
      <p class="soc-fine">${SocialConfig.isNative() ? 'Google opens in your browser and returns to MOETIFY.' : 'Google sign-in opens the provider page and returns here.'}</p>
      ${S.dev.accounts || S.dev.loading ? devBlock() : ''}
      <div class="soc-div"><span>or with email</span></div>
      <div class="soc-seg" role="tablist">
        <button type="button" role="tab" data-sact="auth-mode" data-mode="signin" class="${!signup ? 'on' : ''}" aria-selected="${!signup}">Sign in</button>
        <button type="button" role="tab" data-sact="auth-mode" data-mode="signup" class="${signup ? 'on' : ''}" aria-selected="${signup}">Create account</button>
      </div>
      <form data-sform="auth" class="soc-form" autocomplete="on" novalidate>
        ${signup ? `<label class="soc-lab">Display name<input class="soc-inp" name="name" data-sinp="auth-name" type="text" placeholder="Ava Reed" maxlength="120" value="${esc(authForm.name)}" autocomplete="name"></label>` : ''}
        <label class="soc-lab">Email<input class="soc-inp" name="email" data-sinp="auth-email" type="email" inputmode="email" placeholder="you@example.com" value="${esc(authForm.email)}" autocapitalize="off" spellcheck="false" autocomplete="email"></label>
        <label class="soc-lab">Password${signup ? '<span class="soc-opt">at least 8 characters</span>' : ''}<input class="soc-inp" name="password" data-sinp="auth-pass" type="password" placeholder="••••••••" value="${esc(authForm.password)}" autocomplete="${signup ? 'new-password' : 'current-password'}"></label>
        ${errBox(a.error)}
        <button class="soc-btn soc-btn-primary" type="submit" ${a.busy ? 'disabled' : ''}>${a.busy ? 'Please wait…' : (signup ? 'Create account' : 'Sign in')}</button>
      </form>
      <div class="soc-links"><button class="soc-link" type="button" data-sact="goto-connect">Server settings</button></div>
    </div>`;
  }

  /* ── BODY: onboarding / edit profile ────────────────────────────────── */
  function bodyOnboarding() {
    const S = Social.S, o = S.onboard, u = S.user || {};
    const edit = o.mode === 'edit';
    const v = o.username || '';
    let stateCls = '', stateTxt = '';
    if (o.checking) { stateCls = 'wait'; stateTxt = 'Checking availability…'; }
    else if (v && !/^[a-z0-9_]{3,24}$/.test(v)) { stateCls = 'wait'; stateTxt = 'Use 3–24 lowercase letters, numbers or underscore.'; }
    else if (v && o.available === true) { stateCls = 'ok'; stateTxt = '@' + v + ' is available'; }
    else if (v && o.available === false) { stateCls = 'bad'; stateTxt = '@' + v + ' is taken — try another.'; }
    const canGo = edit ? true : false;
    return `<div class="soc-pad">
      <div class="soc-hero">
        ${avatar(u, 'lg')}
        <h2>${edit ? 'Edit your profile' : 'Set up your profile'}</h2>
        <p>${edit ? 'Update how you appear in chats and search.' : 'Choose a display name and a unique @username. This is how friends find you.'}</p>
      </div>
      <form data-sform="onboard" class="soc-form" autocomplete="off" novalidate>
        <label class="soc-lab">Display name
          <input class="soc-inp ${o.field === 'name' ? 'bad' : ''}" name="name" data-sinp="ob-name" type="text" maxlength="120" placeholder="Ava Reed" value="${esc(o.name)}" autocapitalize="words" autocomplete="name">
        </label>
        <label class="soc-lab">Username
          <div class="soc-uinp ${o.field === 'username' ? 'bad' : (o.available === true ? 'ok' : '')}"><span>@</span><input name="username" data-sinp="ob-username" type="text" maxlength="24" placeholder="ava" value="${esc(v)}" autocapitalize="off" spellcheck="false" autocomplete="off"></div>
        </label>
        <div class="soc-ustate ${stateCls}" id="soc-uname-state">${esc(stateTxt)}</div>
        <label class="soc-lab">Bio <span class="soc-opt">optional · up to 300 characters</span>
          <textarea class="soc-inp soc-ta" name="bio" data-sinp="ob-bio" maxlength="300" rows="2" placeholder="A line about your taste in music">${esc(o.bio)}</textarea>
        </label>
        ${errBox(o.error)}
        <button class="soc-btn soc-btn-primary" type="submit" ${o.busy ? 'disabled' : ''}>${o.busy ? 'Saving…' : (edit ? 'Save changes' : 'Continue')}</button>
      </form>
      <p class="soc-fine">Usernames use lowercase letters, numbers and underscore (3–24 characters). You can change this later.</p>
    </div>`;
  }

  /* ── BODY: share ────────────────────────────────────────────────────── */
  function songHero(info) {
    if (!info) return '';
    const art = info.artworkUrl ? `<img src="${esc(info.artworkUrl)}" alt="" onerror="this.remove()">` : '';
    const meta = [info.artist, info.duration ? fmtTime(info.duration) : ''].filter(Boolean).join(' · ');
    return `<div class="soc-track">
      <div class="soc-art">${art}<span>${ico('music', 22)}</span></div>
      <div class="soc-track-txt"><b>${esc(info.title)}</b><span>${esc(meta)}</span>${info.isLocal ? '<em>Local track — attach the audio file</em>' : ''}</div>
    </div>`;
  }
  function convRow(c, act) {
    const H = Social.helpers;
    const peer = H.convPeer(c, c.id) || {};
    return `<button class="soc-row" data-sact="${act}" data-id="${esc(c.id)}">
      ${avatar(peer, 'md')}
      <span class="soc-row-txt"><b>${esc(H.convTitle(c, c.id))}</b><span>${peer.username ? '@' + esc(peer.username) : 'Direct chat'}</span></span>
      <span class="soc-row-go">${ico('chev', 16)}</span>
    </button>`;
  }
  function userRow(u, act, extra) {
    return `<button class="soc-row" data-sact="${act}" data-id="${esc(u.id)}">
      ${avatar(u, 'md')}
      <span class="soc-row-txt"><b>${esc(u.name || 'Listener')}</b><span>${u.username ? '@' + esc(u.username) : ''}${extra && u.bio ? ' · ' + esc(u.bio) : ''}</span></span>
      <span class="soc-row-go">${extra ? `${ico('plus', 17)}` : ico('chev', 16)}</span>
    </button>`;
  }

  function bodySharePick() {
    const S = Social.S, sh = S.share;
    const q = sh.query.trim();
    let listHtml = '';
    if (sh.peopleLoading) listHtml = `<div class="soc-skel-row"></div><div class="soc-skel-row"></div>`;
    else if (q) {
      const people = (sh.people || []).filter((u) => u && u.id !== Social.helpers.meId());
      listHtml = people.length
        ? people.map((u) => userRow(u, 'share-pick-user', false)).join('')
        : `<div class="soc-empty sm"><p>No listener matches “${esc(q)}”. Try an exact @username.</p></div>`;
    } else if (!S.conversations.length) {
      listHtml = `<div class="soc-empty sm"><div class="soc-empty-ic">${ico('search', 24)}</div><b>No chats yet</b><p>Search a friend's @username above to start one.</p></div>`;
    } else {
      listHtml = S.conversations.map((c) => convRow(c, 'share-pick-conv')).join('');
    }
    return `<div class="soc-pad">
      ${songHero(sh.track)}
      ${errBox(sh.error)}
      <div class="soc-search">
        <span class="soc-search-ic">${ico('search', 17)}</span>
        <input class="soc-inp" data-sinp="shareq" type="search" placeholder="Search @username or name" value="${esc(sh.query)}" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="Search people">
      </div>
      <div class="soc-sec-lbl">${q ? 'People' : 'Recent chats'}</div>
      <div class="soc-list">${listHtml}</div>
      <p class="soc-fine">Your description is sent as a normal message; the song details travel in the message's metadata.</p>
    </div>`;
  }

  function bodyShareCompose() {
    const S = Social.S, sh = S.share, info = sh.track;
    const to = sh.targetUser || {};
    const local = !!(info && info.isLocal);
    const file = sh.file;
    const fileRow = file
      ? `<div class="soc-file on"><span class="soc-file-ic">${ico('music', 18)}</span><span class="soc-file-txt"><b>${esc(file.name)}</b><span>${fileSize(file.size)} · attaches to this message</span></span><button class="soc-ib" type="button" data-sact="share-clear-file" aria-label="Remove audio file">${ico('x', 16)}</button></div>`
      : `<button class="soc-file" type="button" data-sact="pick-file"><span class="soc-file-ic">${ico('plus', 18)}</span><span class="soc-file-txt"><b>${local ? 'Choose audio file' : 'Attach the audio file'}</b><span>${local ? 'Required for local tracks · up to 25 MB' : 'Needed so they can play a local track · up to 25 MB'}</span></span></button>`;
    return `<div class="soc-pad">
      <div class="soc-to">
        <span class="soc-to-lbl">To</span>
        ${avatar(to, 'sm')}
        <span class="soc-to-name"><b>${esc(to.name || (to.username ? '@' + to.username : 'Chat'))}</b>${to.username ? `<span>@${esc(to.username)}</span>` : ''}</span>
        <button class="soc-link" type="button" data-sact="share-back-pick">Change</button>
      </div>
      ${songHero(info)}
      <label class="soc-lab" for="soc-desc">Add a description</label>
      <textarea id="soc-desc" class="soc-inp soc-ta soc-desc" data-sinp="desc" maxlength="10000" rows="4" placeholder="Say something about this song…">${esc(sh.desc)}</textarea>
      <div class="soc-counter"><span id="soc-desc-count">${sh.desc.length}/10000</span></div>
      ${local || file ? fileRow : ''}
      <input type="file" id="soc-audio-file" data-sfile="audio" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" hidden>
      ${errBox(sh.fileError)}
      ${errBox(sh.error)}
      <button class="soc-btn soc-btn-primary" type="button" data-sact="share-send" ${sh.busy ? 'disabled' : ''}>${sh.busy ? 'Sending…' : 'Send song'}</button>
      <p class="soc-fine">They get a card with artwork, title and your description. Play starts it in MOETIFY.</p>
    </div>`;
  }

  function bodyShare() {
    const S = Social.S;
    if (!S.share.track) return `<div class="soc-pad"><div class="soc-empty"><p>Pick a song first, then choose Share to Chat.</p></div></div>`;
    return S.share.step === 'compose' ? bodyShareCompose() : bodySharePick();
  }

  /* ── BODY: inbox ────────────────────────────────────────────────────── */
  function chatRow(c) {
    const H = Social.helpers;
    const peer = H.convPeer(c, c.id) || {};
    const unread = Number(c.unreadCount) || 0;
    const when = c.lastMessageAt || c.createdAt;
    return `<button class="soc-row soc-chat ${unread ? 'unread' : ''}" data-sact="open-chat" data-id="${esc(c.id)}">
      ${avatar(peer, 'md')}
      <span class="soc-row-txt"><b>${esc(H.convTitle(c, c.id))}</b><span>${esc(H.previewText(c))}</span></span>
      <span class="soc-row-side"><time>${esc(when ? fmtAgo(H.ts(when)) : '')}</time>${unread ? `<i class="soc-badge">${unread > 99 ? '99+' : unread}</i>` : ''}</span>
    </button>`;
  }

  function bodyChats() {
    const S = Social.S;
    let list;
    if (!S.convsLoaded && S.convsLoading) {
      list = `<div class="soc-skel-row"></div><div class="soc-skel-row"></div><div class="soc-skel-row"></div>`;
    } else if (!S.convsLoaded && S.convsError) {
      list = `${errBox(S.convsError)}<button class="soc-btn soc-btn-ghost" type="button" data-sact="convs-reload">Try again</button>`;
    } else if (!S.conversations.length) {
      list = `<div class="soc-empty"><div class="soc-empty-ic">${ico('chat', 26)}</div><b>No chats yet</b><p>Find someone by @username, open their profile and tap Message. Or open any song's menu and choose Share to Chat.</p><button class="soc-btn soc-btn-ghost" type="button" data-sact="inbox-tab" data-tab="find">${ico('search', 16)} Find people</button></div>`;
    } else {
      list = S.conversations.map(chatRow).join('');
      if (S.convsError) list += errBox(S.convsError);
      if (S.convsHasMore) list += `<button class="soc-more" type="button" data-sact="convs-more" ${S.convsLoading ? 'disabled' : ''}>${S.convsLoading ? 'Loading…' : 'Show older chats'}</button>`;
    }
    return `<div class="soc-pad soc-pad-tight"><div class="soc-list soc-list-chats">${list}</div></div>`;
  }

  function bodyFind() {
    const S = Social.S, f = S.find;
    let list;
    if (f.loading && !f.results.length) list = `<div class="soc-skel-row"></div><div class="soc-skel-row"></div>`;
    else if (f.error && !f.results.length) list = `${errBox(f.error)}<button class="soc-btn soc-btn-ghost" type="button" data-sact="find-retry">Try again</button>`;
    else if (!f.results.length) {
      const q = f.query.trim();
      list = `<div class="soc-empty"><div class="soc-empty-ic">${ico('search', 26)}</div><b>${q ? 'No listeners found' : 'Find your people'}</b><p>${q ? 'Nobody matches “' + esc(q.replace(/^@+/, '')) + '”. Try an exact @username.' : 'Search by @username or display name.'}</p></div>`;
    } else {
      list = f.results.map((u) => userRow(u, 'open-user', false)).join('');
      if (f.loading) list += `<div class="soc-more">Searching…</div>`;
    }
    return `<div class="soc-find">
      <div class="soc-search">
        <span class="soc-search-ic">${ico('search', 17)}</span>
        <input class="soc-inp" data-sinp="find" type="search" placeholder="Find people by @username or name" value="${esc(f.query)}" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="Find people">
        ${f.query ? `<button class="soc-ib soc-search-x" type="button" data-sact="find-clear" aria-label="Clear search">${ico('x', 15)}</button>` : ''}
      </div>
      <div class="soc-pad soc-pad-tight"><div class="soc-list">${list}</div></div>
    </div>`;
  }

  function bodyYou() {
    const S = Social.S, H = Social.helpers, u = S.user || {};
    const on = Social.statusOn();
    const cur = (window.Player && Player.current) || null;
    const last = cur && cur.video_id ? SocialPresence.songOf(cur) : SocialPresence.lastTrack;
    const playing = !!(cur && cur.video_id && window.Player && Player.playing);
    const line = last
      ? (playing ? 'Now playing' : 'Last played') + ' — ' + last.title + ' · ' + last.artist
      : 'Nothing played on this device yet.';
    return `<div class="soc-pad">
      <div class="soc-me">
        ${avatar(u, 'xl')}
        <h2>${esc(u.name || 'Listener')}</h2>
        <div class="soc-handle">${u.username ? '@' + esc(u.username) : 'no username yet'}</div>
        ${u.bio ? `<p>${esc(u.bio)}</p>` : ''}
      </div>
      <div class="soc-card">
        <div class="soc-card-row">
          <div class="soc-card-txt"><b>Share what you're listening to</b><span>Friends see “Now playing / Last played” on your profile and in chat. Turning this off removes it from the server.</span></div>
          <button class="soc-switch ${on ? 'on' : ''}" type="button" role="switch" aria-checked="${on}" data-sact="status-toggle" aria-label="Share listening status"><i></i></button>
        </div>
        <div class="soc-status-line ${on ? '' : 'off'}">${esc(on ? line : 'Sharing is off — nothing is published.')}</div>
      </div>
      <div class="soc-menu">
        <button class="soc-row" type="button" data-sact="open-user" data-id="${esc(u.id)}">${avatar(u, 'sm')}<span class="soc-row-txt"><b>View my profile</b><span>See what friends see</span></span><span class="soc-row-go">${ico('chev', 16)}</span></button>
        <button class="soc-row" type="button" data-sact="edit-profile"><span class="soc-menu-ic">${ico('settings', 17)}</span><span class="soc-row-txt"><b>Edit profile</b><span>Display name, @username, bio</span></span><span class="soc-row-go">${ico('chev', 16)}</span></button>
        <button class="soc-row" type="button" data-sact="open-settings"><span class="soc-menu-ic">${ico('globe', 17)}</span><span class="soc-row-txt"><b>Chat settings &amp; server</b><span>Server URL, project ID, reconnect</span></span><span class="soc-row-go">${ico('chev', 16)}</span></button>
        <button class="soc-row danger" type="button" data-sact="logout"><span class="soc-menu-ic">${ico('x', 17)}</span><span class="soc-row-txt"><b>Log out</b><span>Clears the session from this device</span></span></button>
      </div>
      <p class="soc-fine">Realtime: ${esc(connLabel(S.rtState))}. Messages arrive instantly; listening status refreshes about every 7 seconds on the other device — stock Agora has no presence channel, so no server changes were needed.</p>
    </div>`;
  }

  function bodyInbox() {
    const S = Social.S;
    if (S.inboxTab === 'find') return bodyFind();
    if (S.inboxTab === 'you') return bodyYou();
    return bodyChats();
  }

  /* ── BODY: profile ──────────────────────────────────────────────────── */
  function statusCard(other) {
    const S = Social.S, p = S.profile, u = p.user || {};
    const own = p.userId === Social.helpers.meId();
    const on = Social.statusOn();
    if (own) {
      let line = '';
      let cls = '';
      if (!on) { line = 'Sharing is off — nothing is published to your profile or chats.'; cls = 'off'; }
      else {
        const cur = (window.Player && Player.current) || null;
        if (cur && cur.video_id) {
          const song = SocialPresence.songOf(cur);
          const playing = !!(window.Player && Player.playing);
          line = (playing ? 'Now playing' : 'Last played') + ' — ' + song.title + ' · ' + song.artist;
        } else if (SocialPresence.lastTrack) {
          line = 'Last played — ' + SocialPresence.lastTrack.title + ' · ' + SocialPresence.lastTrack.artist;
        } else line = 'Nothing played on this device yet.';
      }
      return `<div class="soc-card">
        <div class="soc-card-row">
          <div class="soc-card-txt"><b>Listening status</b><span>Friends see “Now playing / Last played” here and in chat.</span></div>
          <button class="soc-switch ${on ? 'on' : ''}" type="button" role="switch" aria-checked="${on}" data-sact="status-toggle" aria-label="Share listening status"><i></i></button>
        </div>
        <div class="soc-status-line ${cls}">${esc(line)}</div>
      </div>`;
    }
    if (p.status === undefined) return `<div class="soc-card"><div class="soc-status-line">Checking what they're listening to…</div></div>`;
    const st = p.status;
    if (!st || !st.song) return `<div class="soc-card"><div class="soc-status-line off">Nothing playing right now.</div></div>`;
    const fresh = Social.helpers.isFreshStatus(st);
    const art = st.song.artworkUrl ? `<img src="${esc(st.song.artworkUrl)}" alt="" onerror="this.remove()">` : '';
    return `<div class="soc-card soc-now ${fresh ? 'live' : ''}">
      <div class="soc-now-top">
        <div class="soc-art">${art}<span>${ico('music', 20)}</span></div>
        <div class="soc-now-txt">
          <em>${fresh ? 'Now playing' : 'Last played'}</em>
          <b>${esc(st.song.title)}</b>
          <span>${esc(st.song.artist)}</span>
        </div>
      </div>
      <div class="soc-now-foot">${fresh ? '<i class="soc-live on"></i>Live' : 'Updated ' + esc(fmtAgo(Social.helpers.ts(st.updatedAt)) || 'recently')}</div>
    </div>`;
  }

  function bodyProfile() {
    const S = Social.S, p = S.profile, me = Social.helpers.meId();
    if (!p || !p.userId) return `<div class="soc-pad"><div class="soc-empty"><p>No profile selected.</p></div></div>`;
    if (p.loading && !p.user) {
      return `<div class="soc-pad"><div class="soc-me"><span class="soc-av xl skel"></span><div class="soc-skel-line w40"></div><div class="soc-skel-line w25"></div></div><div class="soc-skel-row tall"></div></div>`;
    }
    if (p.error && !p.user) {
      return `<div class="soc-pad">${errBox(p.error)}<button class="soc-btn soc-btn-ghost" type="button" data-sact="profile-reload">Try again</button></div>`;
    }
    const u = p.user || {};
    const own = p.userId === me;
    return `<div class="soc-pad">
      <div class="soc-me">
        ${avatar(u, 'xl')}
        <h2>${esc(u.name || 'Listener')}</h2>
        <div class="soc-handle">${u.username ? '@' + esc(u.username) : ''}</div>
        ${u.bio ? `<p>${esc(u.bio)}</p>` : '<p class="soc-muted">No bio yet.</p>'}
        ${u.createdAt ? `<div class="soc-since">On MOETIFY since ${esc(fmtDate(u.createdAt))}</div>` : ''}
      </div>
      ${own ? '' : `<button class="soc-btn soc-btn-primary" type="button" data-sact="message-user" data-id="${esc(p.userId)}">${ico('chat', 17)} Message</button>`}
      ${statusCard()}
      ${own ? `<div class="soc-rowbtns">
          <button class="soc-btn soc-btn-ghost" type="button" data-sact="edit-profile">Edit profile</button>
          <button class="soc-btn soc-btn-ghost" type="button" data-sact="logout">Log out</button>
        </div>` : ''}
      ${own ? '' : `<p class="soc-fine">Listening status is read from ${esc(u.name || 'their')}'s public profile row and refreshes about every 7 seconds while this screen is open.</p>`}
    </div>`;
  }

  /* ── BODY: thread ───────────────────────────────────────────────────── */
  function fileNameOf(f) {
    const m = f && f.metadata && f.metadata.name;
    if (m) return String(m);
    try { return decodeURIComponent(String((f && f.originalPath) || '').split('/').pop() || 'File'); } catch (e) { return 'File'; }
  }
  function renderSongCard(m) {
    const H = Social.helpers;
    const song = H.songOf(m), x = H.metaOf(m);
    const att = Array.isArray(m.files) && m.files.length ? m.files[0] : null;
    const local = !!(x.isLocal || song.isLocal || att);
    const art = song.artworkUrl ? `<img src="${esc(song.artworkUrl)}" alt="" loading="lazy" onerror="this.remove()">` : '';
    const sub = [song.artist, song.duration ? fmtTime(song.duration) : ''].filter(Boolean).join(' · ');
    const note = local ? (att ? 'Local audio attached · ' + fileNameOf(att) : 'Local track · audio not attached') : '';
    return `<div class="soc-song ${local ? 'local' : ''}">
      <div class="soc-song-top">
        <div class="soc-art lg">${art}<span>${ico('music', 24)}</span></div>
        <div class="soc-song-txt"><b>${esc(song.title)}</b><span>${esc(sub)}</span>${note ? `<em>${esc(note)}</em>` : ''}</div>
      </div>
      ${m.content && String(m.content).trim() ? `<div class="soc-bubble song-desc">${esc(m.content)}</div>` : ''}
      <button class="soc-play" type="button" data-sact="play-song" data-id="${esc(m.id || m._localId || '')}">${ico('play', 15)}<span>Play</span></button>
    </div>`;
  }
  function renderMessage(m, prev) {
    const H = Social.helpers;
    const mine = H.isMine(m);
    const deleted = !!m._deleted || !!m.userDeletedAt;
    let out = '';
    const dk = m.createdAt ? dayKey(m.createdAt) : '';
    if (dk && (!prev || dayKey(prev.createdAt) !== dk)) out += `<div class="soc-day"><span>${esc(dayLabel(m.createdAt))}</span></div>`;
    let inner = '';
    if (deleted) {
      inner = `<div class="soc-bubble deleted">Message deleted</div>`;
    } else if (H.isSong(m)) {
      inner = renderSongCard(m);
    } else {
      if (m.content && String(m.content).trim()) inner += `<div class="soc-bubble">${esc(m.content)}</div>`;
      if (Array.isArray(m.files) && m.files.length) {
        inner += m.files.map((f) => `<a class="soc-attach" href="${esc(f.originalPath || '#')}" target="_blank" rel="noopener">${ico('download', 15)}<span>${esc(fileNameOf(f))}${f.originalSize ? ' · ' + fileSize(f.originalSize) : ''}</span></a>`).join('');
      }
      if (!inner) inner = `<div class="soc-bubble deleted">Empty message</div>`;
    }
    let meta;
    if (m._local && m._status === 'sending') meta = `<span class="soc-meta">Sending…</span>`;
    else if (m._local && m._status === 'failed') meta = `<button class="soc-meta failed" type="button" data-sact="retry" data-id="${esc(m._localId || '')}">Not sent — tap to retry</button>`;
    else meta = `<span class="soc-meta">${esc(fmtClock(m._local ? new Date(m._localAt || Date.now()).toISOString() : m.createdAt))}</span>`;
    out += `<div class="soc-msg ${mine ? 'mine' : 'theirs'}${m._local ? ' pending' : ''}" data-mid="${esc(m.id || m._localId || '')}">${inner}${meta}</div>`;
    return out;
  }

  function bodyThread() {
    const S = Social.S;
    const t = S.activeId ? Social.getThread(S.activeId) : null;
    if (!t) return `<div class="soc-pad"><div class="soc-empty"><p>Choose a chat to start.</p></div></div>`;
    const peer = Social.activePeer() || {};
    if (t.loading && !t.loaded && !t.messages.length) {
      return `<div class="soc-thread"><div class="soc-skel-msg theirs"></div><div class="soc-skel-msg mine"></div><div class="soc-skel-msg theirs"></div></div>`;
    }
    if (t.error && !t.messages.length) {
      return `<div class="soc-pad">${errBox(t.error)}<button class="soc-btn soc-btn-ghost" type="button" data-sact="thread-reload">Try again</button></div>`;
    }
    let rows = '';
    t.messages.forEach((m, i) => { rows += renderMessage(m, t.messages[i - 1]); });
    if (!t.messages.length && t.loaded) {
      rows = `<div class="soc-empty"><div class="soc-empty-ic">${ico('chat', 26)}</div><b>Say hi to ${esc(peer.name || 'them')}</b><p>Send a message below, or open any song's menu and choose “Share to Chat”.</p></div>`;
    }
    if (t.peerTypingAt && Date.now() - t.peerTypingAt < 4500) {
      rows += `<div class="soc-msg theirs typing"><div class="soc-bubble"><i></i><i></i><i></i></div></div>`;
    }
    const more = t.hasMore ? `<button class="soc-more" type="button" data-sact="load-older" ${t.loadingOlder ? 'disabled' : ''}>${t.loadingOlder ? 'Loading…' : 'Load earlier messages'}</button>` : '';
    const errLine = t.error && t.messages.length ? errBox(t.error) : '';
    return `<div class="soc-thread">${more}${errLine}${rows}</div>`;
  }


  function buildBody() {
    if (window.SocialIGUI && SocialIGUI.handlesBody(Social.S.route)) return SocialIGUI.body(Social.S.route);
    switch (Social.S.route) {
      case 'connect': return bodyConnect();
      case 'auth': return bodyAuth();
      case 'onboarding': return bodyOnboarding();
      case 'share': return bodyShare();
      case 'inbox': return bodyInbox();
      case 'thread': return bodyThread();
      case 'profile': return bodyProfile();
      default: return bodyInbox();
    }
  }

  function buildFoot() {
    const S = Social.S;
    if (window.SocialIGUI && S.route !== 'thread') {
      const igFoot = SocialIGUI.foot();
      if (igFoot) return igFoot;
    }
    if (S.route !== 'thread' || !S.activeId) return '';
    const peer = Social.activePeer() || {};
    const first = String(peer.name || 'them').trim().split(/\s+/)[0] || 'them';
    return `<div class="soc-composer">
      <textarea class="soc-msg-inp" data-sinp="msg" rows="1" maxlength="10000" placeholder="Message ${esc(first)}" aria-label="Message" enterkeyhint="send"></textarea>
      <button class="soc-send" type="button" data-sact="send-msg" aria-label="Send message">Send</button>
    </div>`;
  }

  /* ── focus / scroll / paint ─────────────────────────────────────────── */
  function captureFocus() {
    const a = document.activeElement;
    if (!a || !root.contains(a) || !a.dataset || !a.dataset.sinp) return null;
    const f = { key: a.dataset.sinp, start: null, end: null };
    try { if (typeof a.selectionStart === 'number') { f.start = a.selectionStart; f.end = a.selectionEnd; } } catch (e) {}
    return f;
  }
  function restoreFocus(f) {
    if (!f) return;
    const el = root.querySelector('[data-sinp="' + f.key + '"]');
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
      if (f.start != null && typeof el.setSelectionRange === 'function') {
        const n = el.value.length;
        el.setSelectionRange(Math.min(f.start, n), Math.min(f.end != null ? f.end : f.start, n));
      }
    } catch (e) {}
  }

  function scrollSig() {
    const S = Social.S;
    if (S.route !== 'thread' || !S.activeId) return S.route;
    const t = Social.getThread(S.activeId);
    if (!t) return 'thread';
    const last = t.messages.length ? t.messages[t.messages.length - 1] : null;
    return 'thread|' + t.messages.length + '|' + (last ? (last.id || last._localId) + ':' + (last._status || '') : '') + '|' + (t.loading ? 1 : 0) + '|' + (t.error || '') + '|' + (t.hasMore ? 1 : 0);
  }

  function paint() {
    if (!mounted) return;
    const S = Social.S;
    if (!S.open) {
      root.classList.remove('on');
      root.setAttribute('aria-hidden', 'true');
      lastHead = lastBody = lastFoot = ''; lastRoute = ''; lastKey = '';
      return;
    }
    if (!root.classList.contains('on')) {
      root.classList.add('on');
      root.setAttribute('aria-hidden', 'false');
      const c = S.config;
      if (!cfgForm.apiBase && !cfgForm.projectId && c) { cfgForm.apiBase = c.apiBase || ''; cfgForm.projectId = c.projectId || ''; cfgForm.googleClientId = c.googleClientId || ''; }
    }
    const route = S.route, key = route + '|' + (S.params.convId || S.params.userId || '') + '|' + (S.params.postId || '') + '|' + (S.params.kind || '') + '|' + (S.inboxTab || '') + '|' + (S.share.step || '');
    const routeChanged = route !== lastRoute || key !== lastKey;
    const focus = captureFocus();
    const nearBottom = bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight < 90;
    const prevTop = bodyEl.scrollTop;

    const head = buildHead();
    const body = buildBody();
    const foot = buildFoot();
    panelEl.classList.toggle('is-thread', route === 'thread');
    panelEl.classList.toggle('is-inbox', route === 'inbox');
    panelEl.classList.toggle('is-share', route === 'share');

    if (head !== lastHead) { headEl.innerHTML = head; lastHead = head; }
    if (body !== lastBody) {
      bodyEl.innerHTML = body;
      lastBody = body;
      if (route === 'thread') {
        if (routeChanged || nearBottom || pendingBottom) { bodyEl.scrollTop = bodyEl.scrollHeight; pendingBottom = false; }
        else bodyEl.scrollTop = prevTop;
      } else if (routeChanged) {
        bodyEl.scrollTop = 0;
      } else {
        bodyEl.scrollTop = prevTop;
      }
    }
    if (foot !== lastFoot) {
      footEl.innerHTML = foot;
      lastFoot = foot;
      syncComposer();
    }
    footEl.hidden = !foot;
    if (routeChanged) {
      pendingBottom = route === 'thread';
      if (route === 'thread') requestAnimationFrame(() => { try { bodyEl.scrollTop = bodyEl.scrollHeight; } catch (e) {} });
    }
    lastRoute = route; lastKey = key;
    restoreFocus(focus);
  }

  /* ── composer helpers ───────────────────────────────────────────────── */
  function autosize(ta) {
    if (!ta) return;
    try { ta.style.height = 'auto'; ta.style.height = Math.max(38, Math.min(132, ta.scrollHeight)) + 'px'; } catch (e) {}
  }
  function updateComposer() {
    const S = Social.S;
    const btn = footEl.querySelector('[data-sact="send-msg"]');
    if (btn) btn.disabled = !S.draft.trim();
    const ta = footEl.querySelector('[data-sinp="msg"]');
    if (ta) { const n = S.draft.length; ta.classList.toggle('near-max', n > 9500); }
  }
  function syncComposer() {
    const S = Social.S;
    const ta = footEl.querySelector('[data-sinp="msg"]');
    if (ta) { ta.value = S.draft; autosize(ta); }
    const cnt = root.querySelector('#soc-desc-count');
    if (cnt) cnt.textContent = S.share.desc.length + '/10000';
    updateComposer();
  }
  function updateShareMeta() {
    const cnt = root.querySelector('#soc-desc-count');
    if (cnt) cnt.textContent = Social.S.share.desc.length + '/10000';
  }
  function updateUnameStateDom() {
    const o = Social.S.onboard;
    const box = root.querySelector('.soc-uinp');
    const st = root.querySelector('#soc-uname-state');
    if (!box || !st) return;
    const v = o.username || '';
    let cls = '', txt = '';
    if (o.checking) { cls = 'wait'; txt = 'Checking availability…'; }
    else if (v && !/^[a-z0-9_]{3,24}$/.test(v)) { cls = 'wait'; txt = 'Use 3–24 lowercase letters, numbers or underscore.'; }
    else if (v && o.available === true) { cls = 'ok'; txt = '@' + v + ' is available'; }
    else if (v && o.available === false) { cls = 'bad'; txt = '@' + v + ' is taken — try another.'; }
    box.classList.toggle('ok', cls === 'ok');
    box.classList.toggle('bad', cls === 'bad' || o.field === 'username');
    st.className = 'soc-ustate ' + cls;
    st.textContent = txt;
  }

  /* ── events ─────────────────────────────────────────────────────────── */
  function showCfgErr(msg) {
    const el = root.querySelector('#soc-cfg-err');
    if (!el) return;
    if (msg) { el.textContent = msg; el.hidden = false; } else { el.hidden = true; el.textContent = ''; }
  }
  async function runAct(act, el) {
    const S = Social.S;
    const id = el && el.dataset ? el.dataset.id : '';
    switch (act) {
      case 'back': Social.back(); break;
      case 'close': Social.close(); break;
      case 'open-settings': {
        const c = S.config || {};
        cfgForm.apiBase = c.apiBase || '';
        cfgForm.projectId = c.projectId || '';
        cfgForm.googleClientId = c.googleClientId || '';
        Social.go('connect', {}, { keep: true });
        break;
      }
      case 'inbox-tab': Social.setInboxTab(el.dataset.tab); break;
      case 'open-chat': if (id) Social.push('thread', { convId: id }); break;
      case 'open-peer-profile': {
        const p = Social.activePeer();
        if (p && p.id) Social.push('profile', { userId: p.id });
        break;
      }
      case 'dev-fill':
        cfgForm.apiBase = 'http://127.0.0.1:4780';
        cfgForm.projectId = '11111111-1111-4111-8111-111111111111';
        try { showCfgErr(''); await Social.saveConfig(Object.assign({}, cfgForm)); }
        catch (e) { showCfgErr(e && e.message ? e.message : 'Could not save'); }
        break;
      case 'dev-refresh': Social.loadDevAccounts(); break;
      case 'dev-signin': Social.devSignIn(el.dataset.account || ''); break;
      case 'oauth-google': Social.oauthGoogle(); break;
      case 'auth-mode': Social.setAuthMode(el.dataset.mode); break;
      case 'goto-connect': Social.go('connect', {}, { keep: true }); break;
      case 'share-pick-conv': Social.shareChooseConv(id); break;
      case 'share-pick-user': {
        const people = (S.share && S.share.people) || [];
        const u = people.find((x) => x && x.id === id);
        if (u) Social.shareChooseUser(u);
        break;
      }
      case 'pick-file': { const f = root.querySelector('[data-sfile="audio"]'); if (f) f.click(); break; }
      case 'share-clear-file': Social.shareClearFile(); break;
      case 'share-back-pick': Social.shareBackToPick(); break;
      case 'share-send': Social.shareSend(); break;
      case 'convs-reload': Social.loadConversations(true); break;
      case 'convs-more': Social.loadMoreConversations(); break;
      case 'find-retry': Social.runSearch(); break;
      case 'find-clear': Social.setFindQuery(''); break;
      case 'status-toggle': Social.setStatusOn(!Social.statusOn()); break;
      case 'open-user': if (id) Social.push('profile', { userId: id }); else Social.push('profile', {}); break;
      case 'edit-profile': Social.startEditProfile(); break;
      case 'logout': Social.logout(); break;
      case 'profile-reload': Social.refreshProfileStatus(true); break;
      case 'message-user':
        if (id) {
          try {
            const conv = await Social.startDirectConversation(id);
            if (conv && conv.id) Social.push('thread', { convId: conv.id });
          } catch (e) { console.error('[social] dm', e); }
        }
        break;
      case 'play-song': {
        const t = S.activeId ? Social.getThread(S.activeId) : null;
        const msg = t && t.messages ? t.messages.find((m) => (m.id || m._localId) === id) : null;
        if (msg) { try { Social.playSongFromCard(msg); } catch (e) {} }
        break;
      }
      case 'retry': Social.retryMessage(id); break;
      case 'thread-reload': if (S.activeId) Social.loadThread(S.activeId); break;
      case 'load-older': if (S.activeId) Social.loadOlder(S.activeId); break;
      case 'send-msg': Social.sendDraft(); break;
      default:
        if (window.SocialIGUI && SocialIGUI.act(act, el)) break;
        break;
    }
  }
  function wireEvents() {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sact]');
      if (!b || !root.contains(b) || b.disabled) return;
      const act = b.dataset.sact;
      if (!act) return;
      e.preventDefault();
      try { runAct(act, b); } catch (err) { console.error('[social] act ' + act, err); }
    });
    root.addEventListener('submit', async (e) => {
      const f = e.target.closest('[data-sform]');
      if (!f) return;
      e.preventDefault();
      const kind = f.dataset.sform;
      try {
        if (window.SocialIGUI && (kind === 'ig-comment' || kind === 'ig-edit')) {
          const handled = await SocialIGUI.submit(kind, f);
          if (handled) return;
        }
        if (kind === 'config') {
          showCfgErr('');
          await Social.saveConfig({
            apiBase: cfgForm.apiBase, projectId: cfgForm.projectId, googleClientId: cfgForm.googleClientId,
          });
        } else if (kind === 'auth') {
          await Social.submitAuth({ email: authForm.email, password: authForm.password, name: authForm.name });
        } else if (kind === 'onboard') {
          await Social.submitOnboarding();
        }
      } catch (err) {
        if (kind === 'config') showCfgErr(err && err.message ? err.message : 'Could not save');
        else console.error('[social] submit', err);
      }
    });
    root.addEventListener('input', (e) => {
      const el = e.target.closest('[data-sinp]');
      if (!el) return;
      const key = el.dataset.sinp;
      const v = el.value;
      if (key === 'cfg-api') cfgForm.apiBase = v;
      else if (key === 'cfg-pid') cfgForm.projectId = v;
      else if (key === 'cfg-gid') cfgForm.googleClientId = v;
      else if (key === 'auth-name') authForm.name = v;
      else if (key === 'auth-email') authForm.email = v;
      else if (key === 'auth-pass') authForm.password = v;
      else if (key === 'ob-name') Social.onboardField('name', v);
      else if (key === 'ob-username') Social.onboardField('username', v);
      else if (key === 'ob-bio') Social.onboardField('bio', v);
      else if (key === 'shareq') Social.shareSetQuery(v);
      else if (key === 'desc') { Social.shareSetDesc(v); updateShareMeta(); }
      else if (key === 'find') Social.setFindQuery(v);
      else if (key === 'msg') { Social.setDraft(v); autosize(el); updateComposer(); }
      else if (key.indexOf('ig-') === 0 && window.SocialIGUI) SocialIGUI.input(key, v, el);
    });
    root.addEventListener('keydown', (e) => {
      const ta = e.target.closest('[data-sinp="msg"]');
      if (ta && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (Social.S.draft.trim()) Social.sendDraft();
      }
    });
    root.addEventListener('change', (e) => {
      const f = e.target.closest('[data-sfile="audio"]');
      if (!f) return;
      const file = f.files && f.files[0];
      if (file) Social.shareSetFile(file);
      try { f.value = ''; } catch (err) {}
    });
  }

  function mount() {
    if (mounted) return;
    mounted = true;
    root = document.createElement('div');
    root.id = 'soc-root';
    root.className = 'soc';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `<div class="soc-panel" role="dialog" aria-modal="true" aria-label="MOETIFY Chat">
      <header class="soc-head" id="soc-head"></header>
      <main class="soc-body" id="soc-body" tabindex="-1"></main>
      <footer class="soc-foot" id="soc-foot" hidden></footer>
    </div>`;
    document.body.appendChild(root);
    panelEl = root.querySelector('.soc-panel');
    headEl = root.querySelector('#soc-head');
    bodyEl = root.querySelector('#soc-body');
    footEl = root.querySelector('#soc-foot');
    wireEvents();
    Social.on(paint);
    paint();
  }

  window.SocialUI = { paint, mount, updateComposer, updateShareMeta };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else setTimeout(mount, 0);
})();
