/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY · social/igui.js — DOM for the social-media layer (feed, posts,
   explore, profile grid, connections, edit profile form, bottom nav).
   Pure rendering: reads SocialIG.IG / Social.S, sends taps to SocialIG.*.
   ui.js delegates unknown routes here through SocialIGUI.handlesHead/body/foot,
   SocialIGUI.head/body/foot, SocialIGUI.act, SocialIGUI.input, SocialIGUI.submit.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const { esc, ico, fmtAgo } = U;
  const ROUTES_HEAD = ['feed', 'post', 'discover', 'editprofile', 'connections', 'activity'];
  const ROUTES_BODY = ['feed', 'post', 'discover', 'editprofile', 'connections', 'profile', 'activity'];

  /* local, non-persisted UI state */
  const ui = {
    compText: '',
    compBusy: false,
    compErr: '',
    comments: {},          // postId -> draft text
    cmtBusy: {},
    shown: 30,
    focusComp: false,
    discTimer: 0,
    delArmed: {},          // postId -> timestamp (two-tap delete)
  };

  const IG = () => window.SocialIG.IG;
  const S = () => Social.S;
  const me = () => (Social.S && Social.S.user) || null;
  const meId = () => { try { return Social.helpers.meId(); } catch (e) { return ''; } };
  const num = (n) => { n = Number(n) || 0; return n >= 1000000 ? (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(n); };
  const URL_RX = /^https?:\/\/\S+$/i;
  const toast = (m, i) => { try { UI.toast && UI.toast(m, i || 'check'); } catch (e) {} };

  function closeBtn() { return `<button class="soc-ib ig-ib" data-sact="close" aria-label="Close">${ico('x', 20)}</button>`; }
  function backBtn() { return `<button class="soc-ib ig-ib" data-sact="back" aria-label="Back">${ico('back', 20)}</button>`; }

  function initials(u) {
    const src = String((u && (u.name || u.username)) || 'M').trim();
    return src.slice(0, 1).toUpperCase() || 'M';
  }
  function avatarHtml(u, size) {
    const cls = 'ig-av ' + (size || '');
    if (u && u.avatar) {
      return `<span class="${cls}"><img src="${esc(u.avatar)}" alt="" loading="lazy" onerror="this.remove()"><i>${esc(initials(u))}</i></span>`;
    }
    return `<span class="${cls}"><i>${esc(initials(u))}</i></span>`;
  }
  function rich(text) {
    return esc(String(text || ''))
      .replace(/\n/g, '<br>')
      .replace(/(^|[\s(])(#[\w\u0900-\u097f]+)/g, '$1<span class="ig-tag">$2</span>')
      .replace(/(^|[\s(])(@[a-zA-Z0-9_]{2,24})/g, '$1<span class="ig-tag">$2</span>');
  }
  function coverStyle(meta) {
    const c = String((meta && meta.cover) || 'g1');
    if (URL_RX.test(c)) return ` style="background-image:url('${esc(c).replace(/'/g, '%27')}')" class="ig-cover ig-cover-img"`;
    const key = /^g[1-6]$/.test(c) ? c : 'g1';
    return ` class="ig-cover cov-${key}"`;
  }
  function trackObj(t) {
    if (!t || !t.videoId) return null;
    return { video_id: t.videoId, title: t.title, artist: t.artist, thumbnail: t.artworkUrl || '', duration_sec: t.duration || 0, kind: 'song', source: 'social' };
  }
  function trackCard(t, postId) {
    if (!t || !t.videoId) return '';
    const art = t.artworkUrl ? `<img src="${esc(t.artworkUrl)}" alt="" loading="lazy" onerror="this.remove()">` : '';
    const meta = [t.artist, t.duration ? U.fmtTime(t.duration) : ''].filter(Boolean).join(' · ');
    return `<button class="ig-track" type="button" data-sact="ig-play" data-id="${esc(postId)}" aria-label="Play ${esc(t.title)}">
      <span class="ig-track-art">${art}<i>${ico('music', 20)}</i></span>
      <span class="ig-track-txt"><b>${esc(t.title)}</b><span>${esc(meta)}</span></span>
      <span class="ig-track-play">${ico('play', 16)}</span>
    </button>`;
  }

  /* ── HEAD ────────────────────────────────────────────────────────────── */
  function head(route) {
    const s = S();
    if (route === 'feed') {
      return `<div class="soc-top ig-top">
          <div class="ig-brand"><span class="ig-logo">${U.logo(26)}</span><b>MOETIFY</b><em>Social</em></div>
          <div class="soc-acts">
            <button class="soc-ib ig-ib" data-sact="ig-nav" data-nav="activity" aria-label="Activity">${ico('heart', 19)}</button>
            <button class="soc-ib ig-ib" data-sact="ig-nav" data-nav="discover" aria-label="Explore">${ico('search', 19)}</button>
            ${closeBtn()}
          </div>
        </div>`;
    }
    if (route === 'post') {
      return `<div class="soc-top ig-top">${backBtn()}<div class="soc-title">Post</div>${closeBtn()}</div>`;
    }
    if (route === 'discover') {
      return `<div class="soc-top ig-top"><div class="ig-brand"><b>Explore</b></div><div class="soc-acts">${closeBtn()}</div></div>`;
    }
    if (route === 'activity') {
      return `<div class="soc-top ig-top">${backBtn()}<div class="soc-title">Activity</div>${closeBtn()}</div>`;
    }
    if (route === 'editprofile') {
      return `<div class="soc-top ig-top">${backBtn()}<div class="soc-title">Edit profile</div>${closeBtn()}</div>`;
    }
    if (route === 'connections') {
      const kind = (s.params && s.params.kind) === 'following' ? 'Following' : 'Followers';
      return `<div class="soc-top ig-top">${backBtn()}<div class="soc-title">${kind}</div>${closeBtn()}</div>`;
    }
    return '';
  }

  /* ── shared bits ─────────────────────────────────────────────────────── */
  function skeleton() {
    return `<div class="ig-skel">
      <div class="ig-skel-card"><div class="ig-skel-row"><span class="ig-av skel"></span><div class="ig-skel-lines"><i class="skel"></i><i class="skel short"></i></div></div><div class="skel ig-skel-block"></div><div class="skel ig-skel-block small"></div></div>
      <div class="ig-skel-card"><div class="ig-skel-row"><span class="ig-av skel"></span><div class="ig-skel-lines"><i class="skel"></i><i class="skel short"></i></div></div><div class="skel ig-skel-block"></div></div>
    </div>`;
  }
  function errorBox(msg, retryAct) {
    return `<div class="soc-pad"><div class="ig-err-card"><div class="ig-err-ic">${ico('wifi', 26)}</div><b>Could not load posts</b><p>${esc(msg || 'Check your connection and try again.')}</p><button class="soc-btn soc-btn-ghost" type="button" data-sact="${retryAct || 'ig-reload'}">Try again</button></div></div>`;
  }
  function followBtn(uid) {
    if (!uid || uid === meId()) return '';
    const on = SocialIG.following(uid);
    return `<button class="ig-fbtn ${on ? 'on' : ''}" type="button" data-sact="ig-follow" data-id="${esc(uid)}">${on ? 'Following' : 'Follow'}</button>`;
  }
  function suggestionsStrip() {
    const list = SocialIG.suggestions(10);
    if (!list.length) return '';
    return `<section class="ig-sugg"><div class="ig-sugg-h"><b>People to follow</b><button class="ig-link" type="button" data-sact="ig-nav" data-nav="discover">See all</button></div>
      <div class="ig-sugg-row">${list.map((u) => `<div class="ig-sugg-card">
        <button class="ig-sugg-tap" type="button" data-sact="ig-open-user" data-id="${esc(u.id)}">${avatarHtml(u, 'lg')}<b>${esc(u.username ? '@' + u.username : (u.name || 'Listener'))}</b><span>${esc(u.name || '')}</span></button>
        ${followBtn(u.id)}
      </div>`).join('')}</div></section>`;
  }

  /* ── post card ───────────────────────────────────────────────────────── */
  function commentRow(c, postId, allowDelete) {
    const u = SocialIG.userOf(c.userId) || c.author || {};
    const name = (u.username ? '@' + u.username : (c.author && c.author.username ? '@' + c.author.username : (u.name || c.author && c.author.name || 'Listener')));
    const canDel = allowDelete && c.userId === meId() && c.entityId;
    return `<div class="ig-cmt">
      <button class="ig-cmt-av" type="button" data-sact="ig-open-user" data-id="${esc(c.userId)}">${avatarHtml(u, 'xs')}</button>
      <div class="ig-cmt-b"><b>${esc(name)}</b> <span>${rich(c.text)}</span><time>${esc(fmtAgo(c.at) || '')}</time></div>
      ${canDel ? `<button class="ig-cmt-del" type="button" data-sact="ig-cmt-del" data-post="${esc(postId)}" data-id="${esc(c.entityId)}" aria-label="Delete comment">${ico('trash', 14)}</button>` : ''}
    </div>`;
  }
  function commentForm(p) {
    const v = ui.comments[p.id] || '';
    return `<form class="ig-cmt-form" data-sform="ig-comment" data-post="${esc(p.id)}" autocomplete="off">
      <input class="soc-inp ig-cmt-inp" data-sinp="ig-cmt" data-post="${esc(p.id)}" maxlength="1000" placeholder="Add a comment…" value="${esc(v)}" autocapitalize="sentences" aria-label="Add a comment">
      <button class="ig-cmt-send ${v.trim() ? 'on' : ''}" type="submit" ${v.trim() ? '' : 'disabled'}>Post</button>
    </form>`;
  }
  function postCard(p, detail) {
    const u = SocialIG.userOf(p.userId) || { id: p.userId };
    const own = SocialIG.isMinePost(p);
    const liked = SocialIG.likedByMe(p.id);
    const likes = SocialIG.likeCount(p.id);
    const cmts = SocialIG.commentsOf(p.id);
    const likedTxt = likes ? (liked ? `Liked by you${likes > 1 ? ' and ' + (likes - 1) + ' other' + (likes > 2 ? 's' : '') : ''}` : `${likes} like${likes === 1 ? '' : 's'}`) : '';
    const shownCmts = detail ? cmts : cmts.slice(-2);
    const moreLine = !detail && cmts.length > 2 ? `<button class="ig-viewcmts" type="button" data-sact="ig-open-post" data-id="${esc(p.id)}">View all ${cmts.length} comments</button>` : '';
    const cmtBlock = (shownCmts.length || detail) ? `<div class="ig-cmts">${moreLine}${shownCmts.map((c) => commentRow(c, p.id, detail)).join('')}${detail ? commentForm(p) : ''}</div>` : '';
    return `<article class="ig-post" data-post="${esc(p.id)}">
      <header class="ig-p-head">
        <button class="ig-p-who" type="button" data-sact="ig-open-user" data-id="${esc(p.userId)}">
          ${avatarHtml(u, 'md')}
          <span class="ig-p-names"><b>${esc(SocialIG.nameOf(p.userId))}</b><span>${esc(u.username ? '@' + u.username : '')}${u.username ? ' · ' : ''}${esc(fmtAgo(p.at) || 'just now')}</span></span>
        </button>
        ${own ? `<button class="soc-ib ig-ib ig-del ${ui.delArmed[p.id] ? 'armed' : ''}" type="button" data-sact="ig-del-post" data-id="${esc(p.id)}" aria-label="Delete post">${ico('trash', 17)}</button>` : `<span class="ig-p-dot"></span>`}
      </header>
      ${p.text ? `<p class="ig-text">${rich(p.text)}</p>` : ''}
      ${p.track ? trackCard(p.track, p.id) : ''}
      <div class="ig-acts">
        <button class="ig-act ${liked ? 'liked' : ''}" type="button" data-sact="ig-like" data-id="${esc(p.id)}" aria-pressed="${liked}">${ico(liked ? 'heartFill' : 'heart', 20)}<span>${likes || ''}</span></button>
        <button class="ig-act" type="button" data-sact="ig-open-post" data-id="${esc(p.id)}" aria-label="Comments">${ico('chat', 20)}<span>${cmts.length || ''}</span></button>
        <button class="ig-act ig-act-share" type="button" data-sact="ig-share-post" data-id="${esc(p.id)}" aria-label="Share post">${ico('share', 19)}</button>
      </div>
      ${likedTxt ? `<div class="ig-likedby">${esc(likedTxt)}</div>` : ''}
      ${cmtBlock}
      ${!detail && !cmts.length ? `<button class="ig-viewcmts" type="button" data-sact="ig-open-post" data-id="${esc(p.id)}">Add a comment…</button>` : ''}
    </article>`;
  }

  /* ── feed ────────────────────────────────────────────────────────────── */
  function bodyFeed() {
    const ig = IG();
    if (ig.error && !ig.loaded) return errorBox(ig.error, 'ig-reload');
    if (!ig.loaded) return skeleton();
    const my = me() || {};
    const compTrack = ig.composerTrack;
    const attached = compTrack ? `<div class="ig-attached"><span class="ig-attached-ic">${ico('music', 15)}</span><span class="ig-attached-txt"><b>${esc(compTrack.title)}</b><span>${esc(compTrack.artist)}</span></span><button class="soc-ib ig-ib" type="button" data-sact="ig-comp-clear" aria-label="Remove attached song">${ico('x', 14)}</button></div>` : '';
    const act = SocialIG.activity();
    const actLine = act.length ? `<button class="ig-activity-chip" type="button" data-sact="ig-nav" data-nav="activity">${ico('heart', 15)}<span>${act.length} new interaction${act.length === 1 ? '' : 's'} on your posts</span>${ico('chev', 15)}</button>` : '';
    const ids = ig.order.slice(0, ui.shown);
    const posts = ids.map((id) => postCard(ig.posts.get(id), false)).join('');
    const more = ig.order.length > ids.length ? `<button class="soc-btn soc-btn-ghost ig-more" type="button" data-sact="ig-more">Show more posts</button>` : '';
    const empty = ig.order.length ? '' : `<div class="soc-empty ig-empty"><div class="soc-empty-ic">${ico('image', 26)}</div><b>No posts yet</b><p>Share your first thought or attach the song you're playing. Your followers see it here.</p><button class="soc-btn soc-btn-ghost" type="button" data-sact="ig-focus-comp">Create your first post</button></div>`;
    return `<div class="ig-feed">
      <section class="ig-composer">
        <div class="ig-comp-top">${avatarHtml(my, 'md')}
          <textarea class="ig-comp-inp" data-sinp="ig-comp" rows="2" maxlength="2000" placeholder="Share what's on your mind…" aria-label="New post text">${esc(ui.compText)}</textarea>
        </div>
        ${attached}
        ${ui.compErr ? `<div class="soc-err ig-comp-err" role="alert">${esc(ui.compErr)}</div>` : ''}
        <div class="ig-comp-row">
          <button class="ig-tool" type="button" data-sact="ig-attach-current" title="Attach the song playing now">${ico('music', 16)}<span>${compTrack ? 'Change song' : 'Attach playing song'}</span></button>
          <button class="ig-postbtn ${(ui.compText.trim() || compTrack) ? 'on' : ''}" type="button" data-sact="ig-comp-post" ${ui.compBusy || !(ui.compText.trim() || compTrack) ? 'disabled' : ''}>${ui.compBusy ? 'Posting…' : 'Post'}</button>
        </div>
      </section>
      ${actLine}
      ${suggestionsStrip()}
      ${posts || empty}
      ${more}
    </div>`;
  }

  /* ── single post ─────────────────────────────────────────────────────── */
  function bodyPost() {
    const ig = IG();
    const id = (S().params && S().params.postId) || '';
    const p = SocialIG.postById(id);
    if (!p) {
      if (!ig.loaded) return skeleton();
      return `<div class="soc-pad"><div class="soc-empty"><div class="soc-empty-ic">${ico('image', 26)}</div><b>Post not found</b><p>It may have been deleted by its author.</p></div></div>`;
    }
    return `<div class="ig-feed ig-feed-single">${postCard(p, true)}</div>`;
  }

  /* ── explore / people ────────────────────────────────────────────────── */
  function bodyDiscover() {
    const ig = IG();
    const d = ig.discover;
    const q = d.q || '';
    let list;
    if (d.loading && !d.rows.length) list = `<div class="ig-people">${[1, 2, 3, 4].map(() => `<div class="ig-person"><span class="ig-av md skel"></span><div class="ig-person-txt"><i class="skel ig-sk-line"></i><i class="skel ig-sk-line short"></i></div></div>`).join('')}</div>`;
    else if (d.error && !d.rows.length) list = `<div class="ig-err-card"><div class="ig-err-ic">${ico('wifi', 24)}</div><b>Could not search people</b><p>${esc(d.error)}</p><button class="soc-btn soc-btn-ghost" type="button" data-sact="ig-disc-retry">Try again</button></div>`;
    else if (!d.rows.length) list = `<div class="soc-empty"><div class="soc-empty-ic">${ico('search', 26)}</div><b>${q.trim() ? 'No listeners found' : 'Find your people'}</b><p>${q.trim() ? 'Nobody matches “' + esc(q.replace(/^@+/, '')) + '”. Try an exact @username.' : 'Search by @username or name to follow and message people.'}</p></div>`;
    else list = `<div class="ig-people">${d.rows.map((u) => {
      const full = SocialIG.userOf(u.id) || u;
      return `<div class="ig-person">
        <button class="ig-person-tap" type="button" data-sact="ig-open-user" data-id="${esc(u.id)}">
          ${avatarHtml(full, 'lg')}
          <span class="ig-person-txt"><b>${esc(full.name || 'Listener')}</b><span>${esc(u.username ? '@' + u.username : '')}</span>${full.bio ? `<em>${esc(String(full.bio).slice(0, 70))}</em>` : ''}</span>
        </button>
        <div class="ig-person-acts">
          ${followBtn(u.id)}
          <button class="ig-ib ig-msgbtn" type="button" data-sact="ig-message" data-id="${esc(u.id)}" aria-label="Message">${ico('chat', 17)}</button>
        </div>
      </div>`;
    }).join('')}</div>`;
    const tops = SocialIG.topPosts(6);
    const trending = tops.length && !q.trim() ? `<section class="ig-trending"><div class="ig-sec-h"><b>Trending posts</b></div>
      <div class="ig-grid">${tops.map((p) => tileHtml(p)).join('')}</div></section>` : '';
    return `<div class="ig-discover">
      <div class="ig-disc-search">
        <span class="ig-disc-ic">${ico('search', 17)}</span>
        <input class="soc-inp ig-disc-inp" data-sinp="ig-disc" type="search" placeholder="Search people by @username or name" value="${esc(q)}" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="Search people">
        ${q ? `<button class="soc-ib ig-ib" type="button" data-sact="ig-disc-clear" aria-label="Clear search">${ico('x', 16)}</button>` : ''}
      </div>
      <div class="ig-sec-h"><b>${q.trim() ? 'Results' : 'People to follow'}</b></div>
      ${list}
      ${trending}
    </div>`;
  }

  /* ── profile ─────────────────────────────────────────────────────────── */
  function tileHtml(p) {
    const likes = SocialIG.likeCount(p.id);
    const cmts = SocialIG.commentsOf(p.id).length;
    const art = p.track && p.track.artworkUrl ? `<img src="${esc(p.track.artworkUrl)}" alt="" loading="lazy" onerror="this.remove()">` : '';
    const snippet = p.track ? p.track.title : (p.text || '').slice(0, 60);
    return `<button class="ig-tile" type="button" data-sact="ig-open-post" data-id="${esc(p.id)}" aria-label="Open post">
      ${art}<span class="ig-tile-fallback">${p.track ? ico('music', 26) : `<em>${esc(snippet || 'Post')}</em>`}</span>
      <span class="ig-tile-meta">${ico('heart', 13)} ${num(likes)} · ${ico('chat', 13)} ${num(cmts)}</span>
    </button>`;
  }
  function statusBlock(p, own) {
    const st = p.status;
    if (st === undefined) return '';
    if (!st || !st.song) return '';
    let fresh = false;
    try { fresh = Social.helpers.isFreshStatus(st) && (own ? Social.statusOn() : true); } catch (e) {}
    if (!fresh) return '';
    const s = st.song || {};
    const art = s.artworkUrl ? `<img src="${esc(s.artworkUrl)}" alt="" onerror="this.remove()">` : '';
    return `<div class="ig-now"><span class="ig-now-art">${art}<i>${ico('music', 18)}</i></span>
      <span class="ig-now-txt"><em><span class="ig-live-dot"></span>Listening now</em><b>${esc(s.title || '')}</b><span>${esc(s.artist || '')}</span></span></div>`;
  }
  function profileBody() {
    const s = S(), p = s.profile, mine = meId();
    if (!p || !p.userId) return `<div class="soc-pad"><div class="soc-empty"><p>No profile selected.</p></div></div>`;
    if (p.loading && !p.user) {
      return `<div class="soc-pad"><div class="ig-prof-skel"><div class="skel ig-cover-skel"></div><span class="ig-av xl skel"></span><i class="skel ig-sk-line"></i><i class="skel ig-sk-line short"></i></div></div>`;
    }
    if (p.error && !p.user) return errorBox(p.error, 'ig-prof-retry');
    const u = p.user || {};
    const own = p.userId === mine;
    const meta = u.metadata || {};
    const stt = SocialIG.stats(p.userId);
    const myPosts = SocialIG.postsBy(p.userId);
    const grid = myPosts.length ? `<div class="ig-grid">${myPosts.map(tileHtml).join('')}</div>` : '';
    const bio = u.bio ? `<p class="ig-bio">${rich(u.bio)}</p>` : '';
    const metaBits = [];
    if (meta.location) metaBits.push(`<span class="ig-meta-i">${ico('pin', 14)}${esc(meta.location)}</span>`);
    if (meta.link) metaBits.push(`<a class="ig-meta-i ig-link" href="${esc(meta.link)}" target="_blank" rel="noopener">${ico('link', 14)}${esc(String(meta.link).replace(/^https?:\/\//, '').slice(0, 34))}</a>`);
    const badge = u.isVerified ? `<span class="ig-verified" title="Verified">${ico('check', 12)}</span>` : '';
    const locksBadge = meta.privateAcct ? `<span class="ig-private-tag">Private</span>` : '';
    const actions = own
      ? `<div class="ig-prof-acts"><button class="soc-btn ig-pbtn" type="button" data-sact="ig-edit-open">Edit profile</button><button class="soc-btn ig-pbtn" type="button" data-sact="ig-share-profile">Share profile</button><button class="soc-btn ig-pbtn ig-pbtn-ghost" type="button" data-sact="open-settings">${ico('settings', 15)}</button></div>`
      : `<div class="ig-prof-acts"><button class="ig-fbtn big ${SocialIG.following(u.id) ? 'on' : ''}" type="button" data-sact="ig-follow" data-id="${esc(u.id)}">${SocialIG.following(u.id) ? 'Following' : 'Follow'}</button><button class="soc-btn ig-pbtn" type="button" data-sact="ig-message" data-id="${esc(u.id)}">Message</button><button class="soc-btn ig-pbtn ig-pbtn-ghost" type="button" data-sact="ig-share-profile" data-handle="${esc(u.username || '')}">${ico('share', 15)}</button></div>`;
    const act = own ? SocialIG.activity() : [];
    const actHtml = own ? `<section class="ig-prof-sec"><div class="ig-sec-h"><b>Recent activity</b>${act.length ? `<button class="ig-link" type="button" data-sact="ig-nav" data-nav="activity">View all</button>` : ''}</div>${act.length ? `<div class="ig-act-list">${act.slice(0, 4).map((a) => {
      const au = SocialIG.userOf(a.userId) || {};
      return `<button class="ig-act-row" type="button" data-sact="ig-open-post" data-id="${esc(a.postId)}">${avatarHtml(au, 'xs')}<span><b>${esc(au.username ? '@' + au.username : (au.name || 'Someone'))}</b> ${a.type === 'like' ? 'liked' : 'commented on'} your post${a.type === 'comment' && a.text ? ': “' + esc(String(a.text).slice(0, 48)) + '”' : ''}<time>${esc(fmtAgo(a.at) || '')}</time></span></button>`;
    }).join('')}</div>` : '<p class="ig-muted-line">Nothing yet — likes and comments on your posts show up here.</p>'}</section>` : '';
    const statusToggleLine = own ? `<button class="ig-status-toggle ${Social.statusOn() ? 'on' : ''}" type="button" data-sact="status-toggle"><span class="ig-dot ${Social.statusOn() ? 'on' : ''}"></span>${Social.statusOn() ? 'Listening activity visible to others' : 'Listening activity hidden'}</button>` : '';
    return `<div class="ig-profile">
      <div class="ig-prof-head">
        <div${coverStyle(meta)}>${own ? `<button class="ig-cover-edit" type="button" data-sact="ig-edit-open" aria-label="Edit profile">${ico('image', 15)}</button>` : ''}</div>
        <div class="ig-prof-id">
          ${avatarHtml(u, 'xl ig-av-ring')}
          <div class="ig-prof-idtxt"><h2>${esc(u.name || 'Listener')}${badge}</h2><div class="ig-handle">${u.username ? '@' + esc(u.username) : 'no username yet'}${locksBadge}</div></div>
        </div>
        <div class="ig-stats">
          <div class="ig-stat"><b>${num(stt.posts)}</b><span>posts</span></div>
          <button class="ig-stat" type="button" data-sact="ig-conn" data-id="${esc(p.userId)}" data-kind="followers"><b>${num(stt.followers)}</b><span>followers</span></button>
          <button class="ig-stat" type="button" data-sact="ig-conn" data-id="${esc(p.userId)}" data-kind="following"><b>${num(stt.following)}</b><span>following</span></button>
        </div>
        ${bio}
        ${metaBits.length ? `<div class="ig-meta">${metaBits.join('')}</div>` : ''}
        ${actions}
        ${statusBlock(p, own)}
        ${statusToggleLine}
      </div>
      ${actHtml}
      <div class="ig-prof-sec">
        <div class="ig-sec-h"><b>${own ? 'Your posts' : 'Posts'}</b>${own ? `<button class="ig-link" type="button" data-sact="ig-nav" data-nav="feed">+ New post</button>` : ''}</div>
        ${grid || `<p class="ig-muted-line">${own ? 'No posts yet — tap “+ New post” and share something.' : 'No posts yet.'}</p>`}
      </div>
    </div>`;
  }

  /* ── connections list ────────────────────────────────────────────────── */
  function bodyConnections() {
    const s = S();
    const uid = (s.params && s.params.userId) || meId();
    const kind = (s.params && s.params.kind) === 'following' ? 'following' : 'followers';
    const ids = kind === 'following' ? SocialIG.followingIds(uid) : SocialIG.followerIds(uid);
    if (!ids.length) {
      return `<div class="soc-pad"><div class="soc-empty"><div class="soc-empty-ic">${ico('story', 26)}</div><b>No ${kind} yet</b><p>${kind === 'following' ? 'Follow people from Explore and they show up here.' : 'When people follow this profile they appear here.'}</p></div></div>`;
    }
    return `<div class="ig-people ig-conn-list">${ids.map((id) => {
      const u = SocialIG.userOf(id) || { id };
      const isMe = id === meId();
      return `<div class="ig-person">
        <button class="ig-person-tap" type="button" data-sact="ig-open-user" data-id="${esc(id)}">
          ${avatarHtml(u, 'md')}
          <span class="ig-person-txt"><b>${esc(u.name || 'Listener')}</b><span>${esc(u.username ? '@' + u.username : '')}</span></span>
        </button>
        <div class="ig-person-acts">${isMe ? '' : followBtn(id)}</div>
      </div>`;
    }).join('')}</div>`;
  }

  /* ── edit profile ────────────────────────────────────────────────────── */
  function bodyEdit() {
    const ed = IG().edit;
    if (!ed) return `<div class="soc-pad"><div class="soc-empty"><b>Edit profile</b><p>Close and open Edit profile again.</p></div></div>`;
    let ustate = '';
    if (ed.usernameChecking) ustate = `<span class="ig-ustate wait">Checking availability…</span>`;
    else if (ed.username && !/^[a-z0-9_]{3,24}$/.test(ed.username)) ustate = `<span class="ig-ustate wait">3–24 lowercase letters, numbers or underscore.</span>`;
    else if (ed.username && ed.usernameAvailable === true) ustate = `<span class="ig-ustate ok">@${esc(ed.username)} is available</span>`;
    else if (ed.username && ed.usernameAvailable === false) ustate = `<span class="ig-ustate bad">@${esc(ed.username)} is taken — try another.</span>`;
    const presets = SocialIG.AVATAR_PRESETS.map((url, i) => `<button class="ig-av-preset ${ed.avatar === url ? 'on' : ''}" type="button" data-sact="ig-ed-avatar" data-url="${esc(url)}" aria-label="Avatar preset ${i + 1}"><img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()"></button>`).join('');
    const covers = SocialIG.COVERS.map((k) => `<button class="ig-cover-swatch cov-${k} ${ed.cover === k ? 'on' : ''}" type="button" data-sact="ig-ed-cover" data-key="${k}" aria-label="Cover ${k}"></button>`).join('');
    const customCover = URL_RX.test(ed.cover) ? ed.cover : '';
    return `<form class="ig-edit soc-pad" data-sform="ig-edit" autocomplete="off" novalidate>
      <div class="ig-edit-sec">
        <div class="ig-edit-lbl">Avatar</div>
        <div class="ig-edit-avrow">
          ${avatarHtml({ name: ed.name || 'M', avatar: ed.avatar }, 'xl ig-av-ring')}
          <div class="ig-av-presets">${presets}</div>
        </div>
        <label class="soc-lab">Photo URL <span class="soc-opt">optional</span>
          <input class="soc-inp" data-sinp="ig-ed-avatar" type="url" inputmode="url" placeholder="https://example.com/me.jpg" value="${esc(URL_RX.test(ed.avatar) ? ed.avatar : '')}" autocapitalize="off" spellcheck="false">
        </label>
        ${ed.avatar ? `<button class="ig-link" type="button" data-sact="ig-ed-avatar" data-url="">Remove photo (use initials)</button>` : ''}
      </div>
      <div class="ig-edit-sec">
        <div class="ig-edit-lbl">Cover</div>
        <div class="ig-cover-row">${covers}</div>
        <input class="soc-inp" data-sinp="ig-ed-cover" type="url" inputmode="url" placeholder="…or a cover photo URL (https://…)" value="${esc(customCover)}" autocapitalize="off" spellcheck="false" aria-label="Cover URL">
      </div>
      <div class="ig-edit-sec">
        <label class="soc-lab">Display name
          <input class="soc-inp" data-sinp="ig-ed-name" maxlength="120" placeholder="Your name" value="${esc(ed.name)}" autocapitalize="words">
        </label>
        <label class="soc-lab">Username
          <div class="ig-at-wrap"><span>@</span><input class="soc-inp" data-sinp="ig-ed-username" maxlength="24" placeholder="username" value="${esc(ed.username)}" autocapitalize="off" autocomplete="off" spellcheck="false"></div>
          ${ustate}
        </label>
        <label class="soc-lab">Bio <span class="soc-opt">${ed.bio.length}/300</span>
          <textarea class="soc-inp ig-bio-inp" data-sinp="ig-ed-bio" rows="3" maxlength="300" placeholder="Tell people what you're into…">${esc(ed.bio)}</textarea>
        </label>
        <div class="ig-edit-2">
          <label class="soc-lab">Location
            <input class="soc-inp" data-sinp="ig-ed-loc" maxlength="60" placeholder="City, Country" value="${esc(ed.location)}">
          </label>
          <label class="soc-lab">Link
            <input class="soc-inp" data-sinp="ig-ed-link" type="url" inputmode="url" maxlength="200" placeholder="https://…" value="${esc(ed.link)}" autocapitalize="off" spellcheck="false">
          </label>
        </div>
      </div>
      <div class="ig-edit-sec">
        <div class="ig-edit-lbl">Privacy</div>
        <button class="ig-toggle-row" type="button" data-sact="ig-ed-toggle" data-k="privateAcct" aria-pressed="${ed.privateAcct}"><span><b>Private account</b><em>Only followers can see your posts</em></span><i class="ig-switch ${ed.privateAcct ? 'on' : ''}"></i></button>
        <button class="ig-toggle-row" type="button" data-sact="ig-ed-toggle" data-k="showStatus" aria-pressed="${ed.showStatus}"><span><b>Show listening activity</b><em>Friends see the song you're playing</em></span><i class="ig-switch ${ed.showStatus ? 'on' : ''}"></i></button>
      </div>
      ${ed.error ? `<div class="soc-err" role="alert">${esc(ed.error)}</div>` : ''}
      <div class="ig-edit-btns">
        <button class="soc-btn soc-btn-ghost" type="button" data-sact="ig-edit-cancel">Cancel</button>
        <button class="soc-btn soc-btn-primary" type="submit" ${ed.busy ? 'disabled' : ''}>${ed.busy ? 'Saving…' : 'Save profile'}</button>
      </div>
    </form>`;
  }

  /* ── activity ────────────────────────────────────────────────────────── */
  function bodyActivity() {
    const act = SocialIG.activity();
    if (!act.length) {
      return `<div class="soc-pad"><div class="soc-empty"><div class="soc-empty-ic">${ico('heart', 26)}</div><b>No activity yet</b><p>Likes and comments other people leave on your posts land here.</p></div></div>`;
    }
    return `<div class="ig-pad"><div class="ig-act-list">${act.map((a) => {
      const au = SocialIG.userOf(a.userId) || {};
      return `<button class="ig-act-row" type="button" data-sact="ig-open-post" data-id="${esc(a.postId)}">${avatarHtml(au, 'md')}<span><b>${esc(SocialIG.nameOf(a.userId))}</b> ${a.type === 'like' ? 'liked your post' : 'commented: “' + esc(String(a.text || '').slice(0, 90)) + '”'}<time>${esc(fmtAgo(a.at) || '')}</time></span></button>`;
    }).join('')}</div></div>`;
  }

  /* ── FOOT (bottom nav) ───────────────────────────────────────────────── */
  function foot() {
    const s = S();
    if (!SocialAPI.isSignedIn()) return '';
    const route = s.route;
    if (!['feed', 'discover', 'inbox', 'profile', 'connections', 'activity'].includes(route)) return '';
    const mine = meId();
    const mineUser = me() || {};
    const unread = (s.unread && s.unread.total) || 0;
    const onProf = route === 'profile' && s.profile && s.profile.userId === mine;
    const item = (nav, icon, label, active, extra) => `<button class="ig-nav-b ${active ? 'on' : ''}" type="button" data-sact="ig-nav" data-nav="${nav}" aria-label="${label}"><span class="ig-nav-ic">${icon}${extra || ''}</span><span>${label}</span></button>`;
    return `<nav class="ig-nav" aria-label="Social navigation">
      ${item('feed', ico('home', 21), 'Home', route === 'feed')}
      ${item('discover', ico('compass', 21), 'Explore', route === 'discover')}
      <button class="ig-nav-b ig-nav-plus" type="button" data-sact="ig-new-post" aria-label="New post"><span class="ig-nav-plus-ic">${ico('plus', 22)}</span></button>
      ${item('inbox', ico('chat', 21), 'Chat', route === 'inbox', unread ? `<i class="ig-nav-badge">${unread > 99 ? '99+' : unread}</i>` : '')}
      ${item('profile', avatarHtml(mineUser, 'nav'), 'Profile', onProf || route === 'connections')}
    </nav>`;
  }

  /* ── click actions (delegated from ui.js runAct default) ─────────────── */
  function act(action, el) {
    const d = (el && el.dataset) || {};
    if (!action || action.indexOf('ig-') !== 0) return false;
    const id = d.id || '';
    switch (action) {
      case 'ig-nav': {
        const nav = d.nav || 'feed';
        if (nav === 'profile') { Social.go('profile', { userId: meId() }); break; }
        if (nav === 'activity') { Social.push('activity', {}); break; }
        if (nav === 'feed') {
          Social.go('feed');
          ui.focusComp = false;
        } else if (nav === 'discover') {
          Social.go('discover');
          if (!IG().discover.searched) SocialIG.searchPeople(IG().discover.q || '');
        } else if (nav === 'inbox') {
          Social.go('inbox');
        }
        break;
      }
      case 'ig-new-post': {
        const wasFeed = S().route === 'feed';
        if (!wasFeed) Social.go('feed');
        ui.focusComp = true;
        setTimeout(() => { try { const ta = document.querySelector('.ig-comp-inp'); if (ta) { ta.focus(); if (ta.scrollIntoView) ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); } } catch (e) {} }, 120);
        break;
      }
      case 'ig-focus-comp': {
        try { const ta = document.querySelector('.ig-comp-inp'); if (ta) { ta.focus(); ta.scrollIntoView({ block: 'center' }); } } catch (e) {}
        break;
      }
      case 'ig-reload': SocialIG.load(true); break;
      case 'ig-prof-retry': { try { SocialIG.ensureLoaded(); Social.enterProfile ? Social.enterProfile((S().params || {}).userId || meId()) : Social.refreshProfileStatus(true); } catch (e) { Social.refreshProfileStatus(true); } break; }
      case 'ig-more': ui.shown += 30; Social.changed(); break;
      case 'ig-attach-current': {
        const t = SocialIG.currentTrackPayload();
        if (t) { IG().composerTrack = t; Social.changed(); }
        else toast('Nothing is playing right now — start a song first', 'music');
        break;
      }
      case 'ig-comp-clear': IG().composerTrack = null; Social.changed(); break;
      case 'ig-comp-post': {
        if (ui.compBusy) break;
        const text = ui.compText;
        const track = IG().composerTrack;
        if (!text.trim() && !track) { ui.compErr = 'Write something or attach a song.'; Social.changed(); break; }
        ui.compBusy = true; ui.compErr = ''; Social.changed();
        SocialIG.createPost(text, track).then((res) => {
          ui.compBusy = false;
          if (res && res.error) { ui.compErr = res.error; Social.changed(); return; }
          ui.compText = ''; IG().composerTrack = null;
          toast('Posted', 'check');
          Social.changed();
        }).catch((e) => { ui.compBusy = false; ui.compErr = (e && e.message) || 'Could not post.'; Social.changed(); });
        break;
      }
      case 'ig-open-post': if (id) Social.push('post', { postId: id }); break;
      case 'ig-like': if (id) SocialIG.toggleLike(id); break;
      case 'ig-share-post': {
        const p = SocialIG.postById(id);
        if (!p) break;
        const tr = trackObj(p.track);
        if (tr && window.Social && Social.shareTrack) {
          try { Social.shareTrack({ videoId: tr.video_id, title: tr.title, artist: tr.artist, artworkUrl: tr.thumbnail, duration: tr.duration_sec }); } catch (e) { toast('Could not open share', 'alert'); }
        } else {
          const text = SocialIG.shareableTextPost(p);
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Post text copied', 'link')).catch(() => toast('Could not copy', 'alert'));
          else toast('Nothing to share on this post', 'share');
        }
        break;
      }
      case 'ig-del-post': {
        const now = Date.now();
        if ((ui.delArmed[id] || 0) > now - 4000) {
          delete ui.delArmed[id];
          const wasDetail = S().route === 'post';
          SocialIG.deletePost(id).then(() => { if (wasDetail && S().route === 'post') { try { Social.back(); } catch (e) {} } });
        } else {
          ui.delArmed[id] = now;
          toast('Tap the trash again to delete', 'trash');
          Social.changed();
          setTimeout(() => { if (ui.delArmed[id] === now) { delete ui.delArmed[id]; try { Social.changed(); } catch (e) {} } }, 4200);
        }
        break;
      }
      case 'ig-play': {
        const p = SocialIG.postById(id);
        const tr = p && trackObj(p.track);
        if (!tr) break;
        try {
          if (window.Player && typeof Player.playTrack === 'function') { Player.playTrack(tr); toast('Playing ' + tr.title, 'play'); }
          else toast('Player is still loading', 'music');
        } catch (e) { toast('Could not play this track', 'alert'); }
        break;
      }
      case 'ig-open-user': if (id) Social.push('profile', { userId: id }); break;
      case 'ig-follow': if (id) SocialIG.toggleFollow(id); break;
      case 'ig-message': if (id) Social.startDirectConversation(id).then((conv) => { if (conv && conv.id) Social.push('thread', { convId: conv.id }); }).catch(() => toast('Could not open chat', 'alert')); break;
      case 'ig-conn': {
        if (!id) break;
        const k = d.kind === 'following' ? 'following' : 'followers';
        if (Social.canOpenFollowers && !Social.canOpenFollowers(id, k)) { try { UI.toast('Followers are private — only verified listeners can open them', 'lock'); } catch (e) {} break; }
        Social.push('connections', { userId: id, kind: k }); break;
      }
      case 'ig-edit-open': SocialIG.startEdit(); break;
      case 'ig-edit-cancel': Social.back(); break;
      case 'ig-ed-avatar': SocialIG.editSetAvatar(d.url || ''); break;
      case 'ig-ed-cover': SocialIG.editSetCover(d.key || 'g1'); break;
      case 'ig-ed-toggle': {
        const ed = IG().edit; const k = d.k;
        if (ed && (k === 'privateAcct' || k === 'showStatus')) { ed[k] = !ed[k]; Social.changed(); }
        break;
      }
      case 'ig-cmt-del': if (d.post && id) SocialIG.deleteComment(d.post, id); break;
      case 'ig-share-profile': {
        const s = S();
        const target = s.profile && s.profile.user ? s.profile.user : me();
        const handle = d.handle || (target && target.username) || '';
        const txt = handle ? '@' + handle + ' on MOETIFY' : 'MOETIFY profile';
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast('Profile handle copied', 'link')).catch(() => toast(txt, 'link'));
        else toast(txt, 'link');
        break;
      }
      case 'ig-disc-retry': SocialIG.searchPeople(IG().discover.q || ''); break;
      case 'ig-disc-clear': IG().discover.q = ''; SocialIG.searchPeople(''); break;
      default: return false;
    }
    return true;
  }

  /* ── input (delegated; called on every keystroke inside data-sinp) ───── */
  function input(key, value, el) {
    if (!key || key.indexOf('ig-') !== 0) return false;
    if (key === 'ig-comp') { ui.compText = value; syncCompBtn(); return true; }
    if (key === 'ig-cmt') {
      const pid = (el && el.dataset && el.dataset.post) || '';
      if (pid) {
        ui.comments[pid] = value;
        try {
          const form = el.closest('form');
          const btn = form && form.querySelector('.ig-cmt-send');
          if (btn) { btn.disabled = !value.trim(); btn.classList.toggle('on', !!value.trim()); }
        } catch (e) {}
      }
      return true;
    }
    if (key === 'ig-disc') {
      IG().discover.q = value;
      clearTimeout(ui.discTimer);
      ui.discTimer = setTimeout(() => { SocialIG.searchPeople(value); }, 380);
      return true;
    }
    if (key === 'ig-ed-name') { SocialIG.editField('name', value); return true; }
    if (key === 'ig-ed-username') { SocialIG.editField('username', value.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()); return true; }
    if (key === 'ig-ed-bio') { SocialIG.editField('bio', value); return true; }
    if (key === 'ig-ed-loc') { SocialIG.editField('location', value); return true; }
    if (key === 'ig-ed-link') { SocialIG.editField('link', value); return true; }
    if (key === 'ig-ed-avatar') { const ed = IG().edit; if (ed) ed.avatar = value; return true; }
    if (key === 'ig-ed-cover') { const ed = IG().edit; if (ed) ed.cover = value.trim() || 'g1'; return true; }
    return false;
  }
  function syncCompBtn() {
    try {
      const btn = document.querySelector('.ig-postbtn');
      if (btn) { const ok = !!(ui.compText.trim() || (IG() && IG().composerTrack)); btn.disabled = ui.compBusy || !ok; btn.classList.toggle('on', ok); }
    } catch (e) {}
  }

  /* ── form submit ─────────────────────────────────────────────────────── */
  async function submit(kind, form) {
    if (kind === 'ig-comment') {
      const pid = form.dataset.post || '';
      const inp = form.querySelector('.ig-cmt-inp');
      const text = (ui.comments[pid] || (inp && inp.value) || '').trim();
      if (!pid || !text) return true;
      if (ui.cmtBusy[pid]) return true;
      ui.cmtBusy[pid] = true;
      const res = await SocialIG.addComment(pid, text);
      ui.cmtBusy[pid] = false;
      if (res && res.error) { toast(res.error, 'alert'); return true; }
      ui.comments[pid] = '';
      try { if (inp) inp.value = ''; } catch (e) {}
      Social.changed();
      return true;
    }
    if (kind === 'ig-edit') {
      SocialIG.saveEdit();
      return true;
    }
    return false;
  }

  /* ── exports ─────────────────────────────────────────────────────────── */
  const SocialIGUI = {
    ROUTES_HEAD, ROUTES_BODY,
    handlesHead(route) { return ROUTES_HEAD.includes(route); },
    handlesBody(route) { return ROUTES_BODY.includes(route); },
    head(route) {
      if (route === 'discover') return head(route);
      if (route === 'activity') return head(route);
      if (route === 'connections') return head(route);
      return head(route);
    },
    body(route) {
      if (route === 'feed') return bodyFeed();
      if (route === 'post') return bodyPost();
      if (route === 'discover') return bodyDiscover();
      if (route === 'profile') return profileBody();
      if (route === 'connections') return bodyConnections();
      if (route === 'editprofile') return bodyEdit();
      if (route === 'activity') return bodyActivity();
      return '';
    },
    foot,
    act, input, submit,
    _ui: ui,
  };
  window.SocialIGUI = SocialIGUI;
})();
