/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · playerui.js — mini player, Now Playing stage, lyrics,
   visualizer, gestures (tilt, scrub, swipe-to-dismiss)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { $, $$, esc, ico, artUrl, fmtTime, clamp } = U;

  /* ═══════════════════════ MINI PLAYER ═══════════════════════ */
  let miniEl, miniVid = null, miniBuilt = false;

  function buildMini() {
    miniEl = $('#mini-player');
    if (!miniEl) return;
    miniBuilt = true;
    if (!Player.current) miniEl.classList.add('hidden');
    miniEl.addEventListener('click', (e) => {
      /* v3.1.3: the mini player artist label is plain text — it never opens
         the artist page; only controls, the rail and the open-NP tap act. */
      const btn = e.target.closest('[data-mini]');
      if (btn) {
        e.stopPropagation();
        const a = btn.dataset.mini;
        if (a === 'toggle') { Player.toggle(); UI.shine(btn); }
        else if (a === 'next') { Player.next(); }
        else if (a === 'prev') { Player.prev(); }
        return;
      }
      if (miniSeekJustEnded && performance.now() - miniSeekJustEnded < 450) return;
      if (window.Extras && Extras.swipeConsumed && Extras.swipeConsumed()) return;
      if (Player.current) openNp({ from: 'mini' });
    });

    /* scrub the song straight from the mini player rail.
       v3.1.9: dragging only moves compositor transforms (rAF-coalesced); the
       actual audio seek runs once on release instead of on every pointermove,
       so the rail is smooth and the audio never stutters mid-drag. */
    let miniSeekId = null;
    let miniSeekJustEnded = 0;
    let miniSeekRatio = 0;
    let miniSeekRaf = 0;
    let miniSeekLastX = 0;
    const paintMiniSeek = (ratio) => {
      const r = Math.max(0, Math.min(1, ratio));
      miniSeekRatio = r;
      if (!miniRail || !miniRail.isConnected) {
        miniRail = miniEl.querySelector('.m-prog');
        miniBar = miniEl.querySelector('.m-prog i');
        miniKnob = miniEl.querySelector('.m-prog b');
        miniW = miniRail ? miniRail.clientWidth : 0;
      }
      if (miniW <= 0 && miniRail) miniW = miniRail.clientWidth;
      if (miniBar) miniBar.style.transform = 'scaleX(' + r.toFixed(4) + ')';
      if (miniKnob && miniW > 0) miniKnob.style.transform = 'translate3d(' + (r * miniW).toFixed(1) + 'px,0,0)';
      miniLastPct = r;
    };
    const ratioOf = (e) => {
      const rail = miniEl.querySelector('[data-mini-seek]');
      if (!rail) return 0;
      const r = rail.getBoundingClientRect();
      return r.width > 0 ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : 0;
    };
    const scheduleMiniSeek = () => {
      if (miniSeekRaf) return;
      miniSeekRaf = requestAnimationFrame(() => {
        miniSeekRaf = 0;
        if (miniSeekId == null) return;
        const rail = miniEl.querySelector('[data-mini-seek]');
        if (!rail) return;
        const r = rail.getBoundingClientRect();
        if (r.width > 0) paintMiniSeek((miniSeekLastX - r.left) / r.width);
      });
    };
    miniEl.addEventListener('pointerdown', (e) => {
      const rail = e.target.closest('[data-mini-seek]');
      if (!rail) return;
      e.preventDefault(); e.stopPropagation();
      miniSeekId = e.pointerId;
      miniSeekLastX = e.clientX;
      miniEl.classList.add('seeking');
      rail.classList.add('dragging');
      try { rail.setPointerCapture(e.pointerId); } catch (err) {}
      paintMiniSeek(ratioOf(e));
    });
    miniEl.addEventListener('pointermove', (e) => {
      if (miniSeekId !== e.pointerId) return;
      miniSeekLastX = e.clientX;
      scheduleMiniSeek();
    });
    const endMiniSeek = (e) => {
      if (miniSeekId !== e.pointerId) return;
      miniSeekId = null;
      if (miniSeekRaf) { cancelAnimationFrame(miniSeekRaf); miniSeekRaf = 0; }
      miniSeekJustEnded = performance.now();
      miniEl.classList.remove('seeking');
      const rail = miniEl.querySelector('[data-mini-seek]'); if (rail) rail.classList.remove('dragging');
      const ratio = ratioOf(e);
      paintMiniSeek(ratio);
      const d = Player.dur || 0;
      if (d > 0 && e.type !== 'pointercancel') Player.seek(ratio * d, { silent: true });
      U.haptic(6);
    };
    miniEl.addEventListener('pointerup', endMiniSeek);
    miniEl.addEventListener('pointercancel', endMiniSeek);
    miniEl.addEventListener('click', (e) => { if (e.target.closest('[data-mini-seek]')) { e.stopPropagation(); e.preventDefault(); } }, true);
    window.addEventListener('resize', () => { miniW = 0; if (miniRail && miniRail.isConnected) miniW = miniRail.clientWidth; }, { passive: true });
  }

  function updateMini() {
    if (!miniEl) return;
    const t = Player.current;
    if (!t) { miniEl.classList.add('hidden'); miniVid = null; miniEl.innerHTML = ''; return; }
    miniEl.classList.remove('hidden');
    if (miniVid !== t.video_id) {
      miniVid = t.video_id;
      const art = artUrl(t.thumbnail, 150);
      /* v2.8.9: same anatomy as the Social mini player (.s2-mini) - tap
         target with art + Now playing caption, three-bar wave, prev /
         play-pause / next cluster and a full-width progress rail. */
      miniEl.innerHTML = `
        <button class="m-tap" type="button" aria-label="Open now playing">
          <span class="m-art">${art ? `<img src="${esc(art)}" alt="" onerror="this.style.opacity='0'">` : `<i class="m-art-ic">${ico('music', 18)}</i>`}</span>
          <span class="m-txt"><em>Now playing</em><b class="m-title ellip">${esc(t.title)}</b><span class="m-artist ellip">${esc(t.artist || '')}</span></span>
          <span class="m-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <span class="m-ctl">
          <button class="m-btn" data-mini="prev" aria-label="Previous track">${ico('prev', 18)}</button>
          <button class="m-play" data-mini="toggle" aria-label="Play or pause"><span class="m-ic-play">${ico('play', 17)}</span><span class="m-ic-pause" style="display:none">${ico('pause', 17)}</span></button>
          <button class="m-btn" data-mini="next" aria-label="Next track">${ico('next', 18)}</button>
        </span>
        <div class="m-prog" data-mini-seek><i></i><b></b></div>`;
    }
    miniEm = null; miniIp = null; miniIq = null;
    updateMiniState();
  }
  let miniEm = null, miniIp = null, miniIq = null, miniEmTxt = '';
  let miniRail = null, miniW = 0, miniLastPct = -1;
  function updateMiniState() {
    if (!miniEl || !Player.current) return;
    const playing = Player.playing && !Player.loading;
    const buf = !!(Player.loading || Player.buffering);
    if (miniEl._buf !== buf) { miniEl._buf = buf; miniEl.classList.toggle('buffering', buf); }
    if (miniEl._paused !== !playing) { miniEl._paused = !playing; miniEl.classList.toggle('paused', !playing); }
    if (!miniEm || !miniEm.isConnected) {
      miniEm = miniEl.querySelector('.m-txt em');
      miniIp = miniEl.querySelector('.m-ic-play');
      miniIq = miniEl.querySelector('.m-ic-pause');
      miniEmTxt = '';
    }
    if (miniEm) { const st = playing ? 'Now playing' : 'Paused'; if (miniEmTxt !== st) { miniEmTxt = st; miniEm.textContent = st; } }
    if (miniIp && miniIp._d !== !playing) { miniIp._d = !playing; miniIp.style.display = playing ? 'none' : ''; }
    if (miniIq && miniIq._d !== playing) { miniIq._d = playing; miniIq.style.display = playing ? '' : 'none'; }
  }
  let miniBar = null, miniKnob = null;
  function updateMiniProgress() {
    if (!miniEl || !Player.current) return;
    if (!miniBar || !miniBar.isConnected) {
      miniBar = miniEl.querySelector('.m-prog i');
      miniKnob = miniEl.querySelector('.m-prog b');
      miniRail = miniEl.querySelector('.m-prog');
      miniW = miniRail ? miniRail.clientWidth : 0;
      miniLastPct = -1;
    }
    if (!miniBar) return;
    const d = Player.dur || 0;
    const pct = d > 0 ? Math.max(0, Math.min(1, Player.pos / d)) : 0;
    /* v3.1.3: both fill and knob move with composited transforms only —
       zero per-tick layout, zero left/width animation on the mini player. */
    if (Math.abs(pct - miniLastPct) < 0.0004) return;
    miniLastPct = pct;
    miniBar.style.transform = 'scaleX(' + pct.toFixed(4) + ')';
    if (miniW <= 0 && miniRail) miniW = miniRail.clientWidth;
    if (miniKnob && miniW > 0) miniKnob.style.transform = 'translate3d(' + (pct * miniW).toFixed(1) + 'px,0,0)';
  }

  /* ═══════════════════════ NOW PLAYING ═══════════════════════ */
  let npEl = null, npLayer = null, npOpen = false, npVid = null;
  let artWrap, haloEl, scrubEl, lyrEl, lyrTrack = null, lyrToken = 0, lyrUserScroll = 0, lyrActive = -1, lyrLines = [];
  /* v1.5.7: cached NP node refs — hot paint/tick paths stop re-querying the DOM */
  let npNodes = null;
  function npq(sel) {
    if (!npEl) return null;
    if (!npNodes) npNodes = new Map();
    let el = npNodes.get(sel);
    if (el && el.isConnected) return el;
    el = npEl.querySelector(sel);
    if (el) npNodes.set(sel, el);
    return el;
  }
  const Lyr = { videoId: null, loading: false, synced: false, lines: [], plain: null, error: false, mode: 'synced' };

  function npHtml() {
    /* v1.5.7: 21 slim bars — same look, ~22% fewer nodes restyled per tick */
    const vizBars = Array.from({ length: 21 }, (_, i) => `<i style="--h:${28 + ((i * 37) % 62)}%;--dur:${(0.7 + ((i * 13) % 9) / 10).toFixed(2)}s;--del:-${((i * 7) % 10) / 10}s"></i>`).join('');
    return `
      <div class="np-bg-grad"></div>
      <div class="np-artbg" data-np-artbg aria-hidden="true"></div>
      <div class="np-inner">
        <div class="np-story" data-np-story aria-live="polite"></div>
        <div class="np-head">
          <div class="np-head-l"><button class="icon-btn" data-np="close" aria-label="Close player">${ico('down', 21)}</button></div>
          <div class="np-ctx"><div class="l1" data-np-src1>PLAYING FROM</div><div class="l2 ellip" data-np-src2><span class="np-src-ico">${ico('sparkle', 11)}</span><span class="np-src-txt">Glow Mix · MOETIFY</span></div></div>
          <div class="np-head-r">
            <button class="icon-btn" data-np="mixer" aria-label="Mood mixer" title="Mood mixer">${ico('mixer', 19)}</button>
            <button class="icon-btn" data-np="ambient" aria-label="Ambient gesture mode" title="Ambient gesture mode">${ico('moon', 19)}</button>
            <button class="icon-btn" data-np="queue" aria-label="Queue">${ico('queue', 20)}</button>
          </div>
        </div>

        <div class="np-brand" aria-hidden="true"><i></i><span>MOETIFY</span><i></i></div>

        <div class="np-stage">
          <div class="np-art-wrap">
            <div class="np-art"><img data-np-art alt="" onerror="this.style.opacity='0'"></div>
          </div>
        </div>

        <div class="np-lyrics" data-np-lyrics>
          <div class="np-lyrics-inner" data-np-lyr-inner></div>
        </div>

        <div class="np-modewrap">
          <div class="np-viz" data-np-viz>${vizBars}</div>
          <div class="np-mode np-mode-big" role="tablist" aria-label="Audio or video mode">
            <span class="np-mode-glide" aria-hidden="true"></span>
            <button class="np-mode-btn on" data-np="mode-audio" role="tab" aria-selected="true" aria-label="Audio mode" title="Audio mode">${ico('headphones', 19)}<span>Audio</span></button>
            <button class="np-mode-btn" data-np="mode-video" role="tab" aria-selected="false" aria-label="Video mode" title="Video mode">${ico('video', 19)}<span>Video</span><i class="np-mode-spin"></i></button>
          </div>
        </div>

        <div class="np-info">
          <div class="np-meta">
            <div class="np-title ellip" data-np-title>Nothing playing</div>
            <button class="np-artist ellip" type="button" data-np="artist" aria-label="Open artist page"><span data-np-artist></span> <i class="np-artist-chev">${ico('chev', 12)}</i></button>
          </div>
          <div class="np-side">
            <button class="np-pickfab" data-np="pickvideo" aria-label="Change song video" title="Change song video">${ico('video', 18)}</button>
            <button class="np-like shine" data-np="like" aria-label="Like">${ico('heart', 22)}</button>
          </div>
        </div>

        <div class="np-scrub" data-np-scrub>
          <div class="rail-bg"><div class="rail-fill" data-np-fill></div></div>
        </div>
        <div class="np-times"><span data-np-cur>0:00</span><span data-np-dur>0:00</span></div>

        <div class="np-vol">
          <button class="np-vico" data-np="mute" aria-label="Mute or unmute">${ico('volume', 18)}</button>
          <input class="slider np-vslider" type="range" min="0" max="100" step="1" value="100" style="--val:100%" data-np-vol data-global-vol aria-label="App volume">
          <span class="np-vval" data-np-volval>100%</span>
        </div>

        <div class="np-ctrl">
          <button class="np-cbtn small" data-np="shuffle" aria-label="Shuffle">${ico('shuffle', 21)}</button>
          <button class="np-cbtn" data-np="prev" aria-label="Previous">${ico('prev', 30)}</button>
          <button class="np-play" data-np="toggle" aria-label="Play or pause">
            <span class="ico-play">${ico('play', 33)}</span>
            <span class="ico-pause">${ico('pause', 33)}</span>
            <span class="spinner"></span>
          </button>
          <button class="np-cbtn" data-np="next" aria-label="Next">${ico('next', 30)}</button>
          <button class="np-cbtn small" data-np="repeat" aria-label="Repeat">${ico('repeat', 21)}<span class="rbadge" data-np-rbadge></span></button>
        </div>

        <div class="np-extras">
          <button class="np-xbtn" data-np="lyrics">${ico('lyrics', 19)}<span>Lyrics</span></button>
          <button class="np-xbtn" data-np="queue2">${ico('queue', 19)}<span>Queue</span></button>
          <button class="np-xbtn" data-np="sound">${ico('sliders', 19)}<span>Sound</span></button>
          <button class="np-xbtn" data-np="download">${ico('download', 19)}<span>Save</span></button>
          <button class="np-xbtn" data-np="more">${ico('dots', 19)}<span>More</span></button>
        </div>
      </div>
      <section class="np-upnext" data-np-upnext aria-hidden="true" aria-label="Up next">
        <div class="un-grab" data-upnext-close><i></i></div>
        <div class="un-head"><div><span class="kick">UP NEXT</span><h3>Playing next</h3></div>
          <button class="un-x" data-upnext-close aria-label="Close up next">${ico('down', 18)}</button></div>
        <div class="un-list" data-upnext-list></div>
      </section>`;
  }

  let upNextOpen = false;
  /* v1.6.1: true upcoming order. Mirrors Player.step(): in shuffle it walks
     the live S.order from the current position; otherwise it simply walks the
     queue from the current index. Never random, never empty when songs await. */
  function upcomingFromState(S, max) {
    const q = ((S && S.queue) || []).slice();
    if (!q.length) return [];
    const idx = Number(S.idx);
    let idxs;
    if (S.shuffle && S.order && S.order.length === q.length) {
      let p = Number(S.opos);
      if (p < 0 || S.order[p] !== idx) p = S.order.indexOf(idx);
      if (p < 0) return [];
      idxs = S.order.slice(p + 1);
      if (S.repeat === 'all') idxs = idxs.concat(S.order.slice(0, p));
    } else {
      const at = (idx >= 0 && idx < q.length) ? idx : 0;
      idxs = [];
      for (let k = at + 1; k < q.length; k++) idxs.push(k);
      if (S.repeat === 'all') for (let k = 0; k < at; k++) idxs.push(k);
    }
    const cur = S.current && S.current.video_id, out = [], seen = {};
    for (let k = 0; k < idxs.length; k++) {
      const i = idxs[k];
      const t = q[i];
      if (!t || !t.video_id || t.video_id === cur || seen[t.video_id]) continue;
      seen[t.video_id] = 1;
      out.push({ t, i });
      if (out.length >= (max || 40)) break;
    }
    return out;
  }
  function upNextItems() {
    const S = (Player && Player.S) || {};
    const q = Player.queue || S.queue || [];
    return upcomingFromState(Object.assign({}, S, { queue: q }), 40);
  }
  function renderUpNext() {
    if (!npEl) return;
    const list = npq('[data-upnext-list]');
    if (!list) return;
    const items = upNextItems();
    if (!items.length) {
      list.innerHTML = `<div class="un-empty">${ico('queue', 30)}<b>Nothing queued up</b><span>Play a playlist, album or mix to see what comes next.</span></div>`;
      return;
    }
    list.innerHTML = items.map(({ t, i }, n) => {
      const art = artUrl(t.thumbnail, 150);
      const dsec = (window.U && U.durSecOf) ? U.durSecOf(t) : (Number(t.duration_sec) || 0);
      const dur = dsec ? fmtTime(dsec) : '';
      return `<button class="un-row" data-upnext-i="${i}" style="--i:${n}">
        <span class="un-n">${n + 1}</span>
        <span class="un-art">${art ? `<img src="${esc(art)}" alt="" loading="lazy" onerror="this.style.opacity='0'">` : ico('music', 20)}</span>
        <span class="un-txt"><b class="ellip">${esc(t.title || 'Unknown')}</b><small class="ellip">${esc(t.artist || '')}</small></span>
        <span class="un-dur">${dur}</span></button>`;
    }).join('');
  }
  /* v3.1.17: the queue is a real section BELOW the bottom bar in the player's
     own vertical scroll container. Opening scrolls the player up to it with
     the same smooth ease as swiping; closing scrolls back to the controls. */
  let npScrollLock = 0, npScrollEnd = 0;
  function npMaxScroll() { return Math.max(0, (npEl ? npEl.scrollHeight - npEl.clientHeight : 0)); }
  function npScrollTo(top, ms) {
    if (!npEl) return;
    npScrollLock = performance.now() + (ms || 560);
    try {
      npEl.style.scrollBehavior = 'smooth';
      npEl.scrollTo({ top, behavior: 'smooth' });
    } catch (e) { try { npEl.scrollTop = top; } catch (e2) {} }
    clearTimeout(npScrollTo._t);
    npScrollTo._t = setTimeout(() => { try { if (npEl) npEl.style.scrollBehavior = ''; } catch (e) {} npScrollLock = 0; clearTimeout(npScrollEnd); }, (ms || 560) + 40);
  }
  function setUpNext(open) {
    if (!npEl) return;
    const on = !!open && !!(Player.current && ((Player.queue || []).length > 1 || (Player.S && Player.S.repeat === 'all')));
    upNextOpen = on;
    npEl.classList.toggle('upnext', on);
    npEl.classList.remove('up-pulling');
    const p = npq('.np-upnext');
    if (p) p.setAttribute('aria-hidden', on ? 'false' : 'true');
    if (on) renderUpNext();
    const max = npMaxScroll();
    if (!on && npEl.scrollTop < 2) return;
    if (on && max <= 0) return;
    npScrollTo(on ? max : 0, 520);
  }
  function buildNp() {
    npEl = document.createElement('section');
    npEl.className = 'np';
    npEl.setAttribute('aria-hidden', 'true');
    npEl.innerHTML = npHtml();
    document.body.appendChild(npEl);
    artWrap = npq('.np-art-wrap');
    haloEl = npq('.np-halo');
    scrubEl = npq('[data-np-scrub]');
    lyrEl = npq('[data-np-lyrics]');

    /* buttons */
    npEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-np]');
      if (!b) return;
      const act = b.dataset.np;
      U.haptic(6);
      if (act === 'close') closeNp();
      else if (act === 'toggle') { Player.toggle(); UI.shine(b); }
      else if (act === 'prev') Player.prev();
      else if (act === 'next') Player.next();
      else if (act === 'shuffle') { Player.toggleShuffle(); UI.toast(Player.shuffle ? 'Shuffle on' : 'Shuffle off', 'shuffle'); }
      else if (act === 'repeat') {
        const next = Player.repeat === 'off' ? 'all' : Player.repeat === 'all' ? 'one' : 'off';
        Player.setRepeat(next);
        UI.toast(next === 'off' ? 'Repeat off' : next === 'all' ? 'Repeat queue' : 'Repeat this song', 'repeat');
      }
      else if (act === 'artist') {
        const cur = Player.current;
        if (!cur || !cur.artist) return;
        closeNp();
        setTimeout(() => { try { Actions.openArtist(cur.artist_id || '', cur.artist, cur.thumbnail || ''); } catch (e) {} }, 260);
      }
      else if (act === 'like') toggleLike(b);
      else if (act === 'video') {
        if (!Player.current) return;
        /* v3.1.3: Extreme Bhikhari phone never switches to or plays video. */
        if (L.pref('extreme')) return;
        if (L.pref('dataSaver')) { UI.toast('Data saver is on - videos are off', 'wifi'); return; }
        if (window.Features && Features.toggleVideoMode) { UI.shine(b); Features.toggleVideoMode().then(() => paintVideoBtn()); }
      }
      else if (act === 'mode-audio') {
        if (window.Features && Features.videoModeActive && Features.videoModeActive()) {
          if (Features.stopVideoMode) Features.stopVideoMode();
          U.haptic(8);
          paintVideoBtn();
        }
      }
      else if (act === 'mode-video') {
        if (!Player.current) return;
        if (L.pref('extreme')) return; /* v3.1.3: audio-only in Extreme Bhikhari */
        if (L.pref('dataSaver')) { UI.toast('Data saver is on - videos are off', 'wifi'); return; }
        if (window.Features && Features.videoModeActive && Features.videoModeActive()) return;
        if (window.Features && Features.startVideoMode) {
          UI.shine(b); U.haptic(8);
          setUpNext(false);
          if (npEl && npEl.classList.contains('lyrics-mode')) toggleLyrics();
          paintVideoBtn('video');
          Features.startVideoMode().then(() => {
            paintVideoBtn();
            if (npEl && npEl.classList.contains('video-failed') && npEl.classList.contains('upnext') === false) { /* stay in video mode for next track */ }
          }).catch(() => paintVideoBtn());
        }
      }
      else if (act === 'pickvideo') {
        if (!Player.current || L.pref('extreme')) return;
        if (window.V160 && V160.openVideoPicker) V160.openVideoPicker(Player.current);
      }
      else if (act === 'lyrics') toggleLyrics();
      /* v3.1.14: queue lives inside the player, sliding down below the top menu. */
      else if (act === 'queue' || act === 'queue2') { if (npOpen) setUpNext(true); else Sheets.queue(); }
      else if (act === 'speed') Sheets.speed();
      else if (act === 'sleep') Sheets.sleep();
      else if (act === 'sound') Sheets.sound();
      else if (act === 'download') {
        const t = Player.current;
        if (!t) return;
        if (L.isDownloaded(t.video_id)) { UI.toast('Already saved in Music/MOETIFY', 'check'); return; }
        if (!(window.Features && Features.isStreamable(t))) { UI.toast('Only YouTube Music tracks can be downloaded', 'sad'); return; }
        UI.toast('Downloading ' + (t.title || 'song').slice(0, 26) + '…', 'download');
        window.Features.startDownload(t);
      }
      else if (act === 'mute') {
        const cur = Math.round((Player.volume != null ? Player.volume : 1) * 100);
        const nv = cur === 0 ? (npLastVol || 100) / 100 : 0;
        if (nv > 0) npLastVol = Math.round(nv * 100);
        Actions.setVolume(nv);
        paintNpVol();
      }
      else if (act === 'more') { if (Player.current) Sheets.trackMenu(Player.current); }
      else if (act === 'story') { if (Player.current && window.Extras && Extras.storyEditor) Extras.storyEditor(Player.current); }
      else if (act === 'mixer') { if (window.Extras && Extras.moodMixer) Extras.moodMixer(); }
      else if (act === 'ambient') { if (window.Extras && Extras.screenOff) Extras.screenOff(); }
    });

    /* app volume fader (global, persists across every track change) */
    const vSl = npq('[data-np-vol]');
    if (vSl) vSl.addEventListener('input', () => {
      const v = Math.max(0, Math.min(100, Number(vSl.value) || 0));
      if (v > 0) npLastVol = v;
      Actions.setVolume(v / 100);
      vSl.style.setProperty('--val', v + '%');
      const lab = npq('[data-np-volval]'); if (lab) lab.textContent = v + '%';
      const mi = npq('[data-np="mute"]'); if (mi) mi.innerHTML = ico(v === 0 ? 'volumeOff' : 'volume', 18);
    });

    /* swipe down anywhere outside the stage/scrubber/lyrics closes the player.
       A short guard swallows the trailing click so controls never fire by accident. */
    let swipeClickGuard = 0;
    npEl.addEventListener('click', (e) => {
      if (performance.now() < swipeClickGuard) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    function pullDismiss(scope, skipSel) {
      if (!scope) return;
      let id = null, x0 = 0, y0 = 0, dy = 0, t0 = 0, active = false;
      scope.addEventListener('pointerdown', (e) => {
        if (id !== null) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest(skipSel || 'input, textarea, select, a')) return;
        if (npEl && npEl.scrollTop > 1) return;
        id = e.pointerId; x0 = e.clientX; y0 = e.clientY; dy = 0; t0 = performance.now(); active = false;
      });
      scope.addEventListener('pointermove', (e) => {
        if (id !== e.pointerId) return;
        const dx = e.clientX - x0, ddy = e.clientY - y0;
        if (!active) {
          if (Math.hypot(dx, ddy) < 10) return;
          if (ddy <= 0 || Math.abs(ddy) <= Math.abs(dx) * 1.15 || (npEl && npEl.scrollTop > 1)) { id = null; return; }
          active = true;
          npEl.classList.add('dragging');
          try { scope.setPointerCapture(e.pointerId); } catch (err) {}
        }
        dy = Math.max(0, ddy);
        npEl.style.transform = `translateY(${Math.min(dy, window.innerHeight * 0.72)}px)`;
      });
      const finish = (e, cancelled) => {
        if (id !== e.pointerId) return;
        id = null;
        if (!active) return;
        active = false;
        npEl.classList.remove('dragging');
        npEl.style.transform = '';
        const v = dy / Math.max(1, performance.now() - t0);
        if (!cancelled && (dy > 64 || (dy > 24 && v > 0.42))) {
          swipeClickGuard = performance.now() + 320;
          U.haptic(8);
          closeNp();
        }
      };
      scope.addEventListener('pointerup', (e) => finish(e, false));
      scope.addEventListener('pointercancel', (e) => finish(e, true));
    }

    /* header + all lower Now Playing sections share the pull-down dismissal */
    const head = npq('.np-head');
    pullDismiss(head, 'button, input, textarea, select, a');
    const inner = npq('.np-inner');
    if (inner) {
      /* attach to the inner surface but skip regions that own their gesture
         and controls, so swiping down only starts on non-interactive areas */
      pullDismiss(inner, 'button, input, textarea, select, a, .np-stage, .np-head, .np-lyrics, .np-scrub, .np-upnext, .np-story');
    }

    /* lyrics: pulling down from the top of the lyric scroll dismisses; normal
       scrolling inside the lyrics keeps the player open. */
    const lyrBox = npq('.np-lyrics');
    if (lyrBox) {
      let lid = null, lx0 = 0, ly0 = 0, ldy = 0, lt0 = 0, lmode = 0;
      lyrBox.addEventListener('pointerdown', (e) => {
        if (lid !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
        if (e.target.closest('button, input, a')) return;
        lid = e.pointerId; lx0 = e.clientX; ly0 = e.clientY; ldy = 0; lt0 = performance.now(); lmode = 0;
      });
      lyrBox.addEventListener('pointermove', (e) => {
        if (lid !== e.pointerId) return;
        const dx = e.clientX - lx0, dy = e.clientY - ly0;
        if (!lmode) {
          if (Math.hypot(dx, dy) < 10) return;
          const atTop = lyrBox.scrollTop <= 1;
          if (atTop && dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.15) {
            lmode = 1;
            npEl.classList.add('dragging');
            try { lyrBox.setPointerCapture(e.pointerId); } catch (err) {}
          } else { lmode = 2; return; }
        }
        if (lmode === 1) {
          ldy = Math.max(0, dy);
          npEl.style.transform = `translateY(${Math.min(ldy, window.innerHeight * 0.72)}px)`;
        }
      });
      const lyrEnd = (e, cancelled) => {
        if (lid !== e.pointerId) return;
        const mode = lmode;
        lid = null; lmode = 0;
        if (mode !== 1) return;
        npEl.classList.remove('dragging');
        npEl.style.transform = '';
        const v = ldy / Math.max(1, performance.now() - lt0);
        if (!cancelled && (ldy > 64 || (ldy > 24 && v > 0.42))) {
          swipeClickGuard = performance.now() + 320;
          U.haptic(8);
          closeNp();
        }
      };
      lyrBox.addEventListener('pointerup', (e) => lyrEnd(e, false));
      lyrBox.addEventListener('pointercancel', (e) => lyrEnd(e, true));
    }

    /* v3.1.17: swipe up / down anywhere on the player is native vertical
       scroll of the .np container; when the finger lifts it snaps to either
       the controls (top) or the queue (bottom). */
    npEl.addEventListener('scroll', () => {
      const max = npMaxScroll();
      if (!max) return;
      clearTimeout(npScrollEnd);
      npScrollEnd = setTimeout(() => {
        if (!npEl || npScrollLock) return;
        const t = npEl.scrollTop, m = npMaxScroll();
        if (!m) return;
        npScrollTo(t > m * 0.35 ? m : 0, 360);
      }, 140);
      if (npScrollLock) return;
      const open = npEl.scrollTop > Math.min(70, max * 0.35);
      if (open !== npEl.classList.contains('upnext')) {
        upNextOpen = open;
        npEl.classList.toggle('upnext', open);
        const p = npq('.np-upnext');
        if (p) p.setAttribute('aria-hidden', open ? 'false' : 'true');
        if (open) renderUpNext();
      }
    }, { passive: true });

    /* v3.1.18: touch drag scrolls the whole player directly, so swiping up
       anywhere (header, controls, info, artwork) always slides the queue in,
       even where a pointer capture or WebView quirk would swallow native scroll. */
    (function npTouchScroll() {
      let tid = null, y0 = 0, top0 = 0, moved = false, driving = false, lastY = 0, lastT = 0, vy = 0;
      const findT = (list) => { for (let i = 0; i < list.length; i++) if (list[i].identifier === tid) return list[i]; return null; };
      npEl.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) { tid = null; return; }
        const t = e.target;
        if (t && t.closest && t.closest('.un-list, input[type="range"]')) return;
        const p = e.touches[0];
        tid = p.identifier; y0 = lastY = p.clientY; top0 = npEl.scrollTop; moved = false; driving = false; vy = 0; lastT = performance.now();
      }, { passive: true });
      npEl.addEventListener('touchmove', (e) => {
        if (tid === null) return;
        const p = findT(e.touches); if (!p) return;
        const dy = p.clientY - y0;
        const now = performance.now();
        const dt = Math.max(1, now - lastT);
        if (p.clientY !== lastY) { vy = (p.clientY - lastY) / dt; lastY = p.clientY; lastT = now; }
        if (!moved) {
          if (Math.abs(dy) < 8) return;
          moved = true;
          /* downward at the very top belongs to pull-to-dismiss */
          if (dy > 0 && top0 <= 1 && !npEl.classList.contains('upnext')) { tid = null; return; }
          driving = true;
          clearTimeout(npScrollEnd); npScrollLock = 0;
          try { npEl.style.scrollBehavior = 'auto'; } catch (er) {}
        }
        if (!driving) return;
        if (e.cancelable) { try { e.preventDefault(); } catch (er) {} }
        const max = npMaxScroll();
        npEl.scrollTop = Math.min(max, Math.max(0, top0 - dy));
      }, { passive: false });
      const end = () => {
        if (tid === null) return; tid = null;
        if (!driving) return; driving = false;
        const max = npMaxScroll(); const cur = npEl.scrollTop;
        const fastUp = vy < -0.35, fastDown = vy > 0.35;
        const open = fastUp ? true : fastDown ? false : cur > max * 0.3;
        swipeClickGuard = performance.now() + 240;
        if (open !== npEl.classList.contains('upnext')) {
          upNextOpen = open;
          npEl.classList.toggle('upnext', open);
          const pn = npq('.np-upnext');
          if (pn) pn.setAttribute('aria-hidden', open ? 'false' : 'true');
          if (open) renderUpNext();
        }
        npScrollTo(open && max > 0 ? max : 0, 420);
      };
      npEl.addEventListener('touchend', end, { passive: true });
      npEl.addEventListener('touchcancel', end, { passive: true });
    })();

    /* Up Next panel: close button, tap a song to play it; the queue closes by
       scrolling back down (native scroll + snap) or the close button. */
    const upPanel = npq('.np-upnext');
    if (upPanel) {
      upPanel.addEventListener('click', (e) => {
        if (e.target.closest('[data-upnext-close]')) { setUpNext(false); U.haptic(6); return; }
        const row = e.target.closest('[data-upnext-i]');
        if (!row) return;
        const i = Number(row.dataset.upnextI);
        setUpNext(false);
        if (isFinite(i) && Player.goTo) { UI.haptic(8); Player.goTo(i); }
      });
    }

    /* scrub */
    let scrubbing = false;
    const scrubAt = (clientX) => {
      const r = scrubEl.getBoundingClientRect();
      return clamp((clientX - r.left) / r.width, 0, 1);
    };
    const scrubPaint = (ratio) => {
      const fill = scrubEl.querySelector('[data-np-fill]');
      const d = Player.dur || 0;
      fill.style.setProperty('--p', (ratio * 100) + '%');
      npq('[data-np-cur]').textContent = fmtTime(ratio * d);
    };
    scrubEl.addEventListener('pointerdown', (e) => {
      scrubbing = true; scrubEl.classList.add('drag');
      try { scrubEl.setPointerCapture(e.pointerId); } catch (err) {}
      scrubPaint(scrubAt(e.clientX));
    });
    scrubEl.addEventListener('pointermove', (e) => { if (scrubbing) scrubPaint(scrubAt(e.clientX)); });
    const scrubEnd = (e) => {
      if (!scrubbing) return;
      scrubbing = false; scrubEl.classList.remove('drag');
      const ratio = scrubAt(e.clientX);
      const d = Player.dur || 0;
      if (d > 0) Player.seek(ratio * d);
    };
    scrubEl.addEventListener('pointerup', scrubEnd);
    scrubEl.addEventListener('pointercancel', () => { scrubbing = false; scrubEl.classList.remove('drag'); });

    /* lyric interaction: manual scroll pauses auto-centering; tap line seeks */
    lyrEl.addEventListener('touchstart', () => { lyrUserScroll = Date.now(); }, { passive: true });
    lyrEl.addEventListener('wheel', () => { lyrUserScroll = Date.now(); }, { passive: true });
    lyrEl.addEventListener('click', (e) => {
      const ln = e.target.closest('.lyr-line');
      if (!ln || !Lyr.synced) return;
      const i = Number(ln.dataset.i);
      const line = Lyr.lines[i];
      if (line) { Player.seek(line.time_ms / 1000); lyrUserScroll = 0; U.haptic(6); }
    });
  }

  /* ── open / close ───────────────────────────────────────────── */
  /* ───────── shared-element artwork morph: mini-player <-> Now Playing ───────── */
  let flyerEl = null, flyerAnim = null, morphT1 = 0, morphT2 = 0, morphT3 = 0;
  let morphGen = 0; /* invalidates stale animation callbacks after clearMorph */

  function morphMotionOk() {
    try {
      if (document.documentElement.classList.contains('motion-off')) return false;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      return true;
    } catch (e) { return false; }
  }
  function morphMini() {
    const el = document.getElementById('mini-player');
    if (!el || el.classList.contains('hidden')) return null;
    const art = el.querySelector('.m-art');
    if (!art) return null;
    const img = art.querySelector('img');
    const rect = art.getBoundingClientRect();
    if (!(rect.width > 8 && rect.height > 8)) return null;
    return {
      el, art, img, rect,
      src: (img && (img.currentSrc || img.src)) || '',
      radius: parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0,
    };
  }
  function mountFlyer(rect, src, cls) {
    const el = document.createElement('div');
    el.className = 'np-fly ' + cls;
    el.setAttribute('aria-hidden', 'true');
    el.style.left = rect.left + 'px';
    el.style.top = rect.top + 'px';
    el.style.width = rect.width + 'px';
    el.style.height = rect.height + 'px';
    const im = document.createElement('img');
    im.alt = '';
    im.draggable = false;
    im.src = src;
    el.appendChild(im);
    document.body.appendChild(el);
    return el;
  }
  function clearMorph() {
    morphGen++;
    clearTimeout(morphT1); morphT1 = 0;
    clearTimeout(morphT2); morphT2 = 0;
    clearTimeout(morphT3); morphT3 = 0;
    if (flyerAnim) { try { flyerAnim.cancel(); } catch (e) {} flyerAnim = null; }
    if (flyerEl) { try { flyerEl.remove(); } catch (e) {} flyerEl = null; }
    const mini = document.getElementById('mini-player');
    if (mini) mini.classList.remove('morph-from', 'morph-to');
    if (npEl) {
      npEl.classList.remove('morph-measure', 'morph-open', 'morph-reveal', 'morph-done', 'morph-leave');
      try {
        npEl.style.removeProperty('--morph-hold');
        npEl.style.removeProperty('transition');
        if (npEl.style.transform === 'translateY(100%)') npEl.style.removeProperty('transform');
      } catch (e) {}
    }
  }
  /* maps the resting NP gc rect into a flyer transform starting at fromRect */
  function flyerKeys(tr, fromRect, fromRadius) {
    const s = Math.max(0.01, Math.min(1, fromRect.width / tr.width));
    const dx = fromRect.left - tr.left + (fromRect.width - tr.width * s) / 2;
    const dy = fromRect.top - tr.top + (fromRect.height - tr.height * s) / 2;
    return {
      s,
      fromTransform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${s.toFixed(4)})`,
      toTransform: 'translate3d(0px, 0px, 0) scale(1)',
      fromRadius: (s > 0 && s < 1 ? fromRadius / s : fromRadius).toFixed(2) + 'px',
    };
  }

  function launchMorphOpen() { return false; }

  /* v1.5.7: shared-element flyer morph is retired — it forced layout reads and
     WAAPI flyer layers on every open. The panel now runs one composited slide. */
  function launchMorphOpenLegacy() {
    if (!npEl || !morphMotionOk()) return false;
    const mini = morphMini();
    if (!mini) return false;
    if (npEl.classList.contains('video-ready')) return false;
    const wrap = npq('.np-art-wrap');
    const art = npq('.np-art');
    const artImg = npq('.np-art img');
    if (!wrap || !art || !artImg) return false;
    const npSrc = (artImg.complete && artImg.naturalWidth > 0) ? (artImg.currentSrc || artImg.src) : '';
    const src = npSrc || mini.src || artImg.currentSrc || artImg.src || '';
    if (!src) return false;

    /* measure the resting Now Playing artwork (no breath offset, no tilt
       animation) so the flyer lands exactly where the live cover rests */
    npEl.classList.add('morph-measure');
    const tr = wrap.getBoundingClientRect();
    const toR = parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0;
    npEl.classList.remove('morph-measure');
    if (!(tr.width > 24 && tr.height > 24)) return false;

    npEl.classList.add('morph-open');
    npEl.classList.remove('np-enter-near', 'np-enter-far', 'np-leave-near');
    mini.el.classList.add('morph-from');

    const k = flyerKeys(tr, mini.rect, mini.radius);
    flyerEl = mountFlyer(tr, src, 'to-np');
    const D = 300, REVEAL = 140, STEP = 9, SLIDE = 300, STAGGER_END = 6;
    try {
      flyerAnim = flyerEl.animate([
        { transform: k.fromTransform, opacity: 0.92, borderRadius: k.fromRadius, offset: 0 },
        { transform: k.toTransform, opacity: 1, borderRadius: toR + 'px', offset: 1 },
      ], { duration: D, easing: 'cubic-bezier(.22, .8, .26, 1)', fill: 'both' });
    } catch (e) { flyerAnim = null; }

    /* Land on the cover's true resting frame: wait for the flight to finish
       (plus a short hold so the final frame paints), then swap flyer → art
       in the same tick. Timer-only landing caused a visible 1-frame pop. */
    const gen = ++morphGen;
    let landed = false;
    const land = () => {
      if (landed || gen !== morphGen) return;
      landed = true;
      clearTimeout(morphT2); morphT2 = 0;
      if (!npEl) return;
      npEl.classList.add('morph-done');
      if (flyerEl) { try { flyerEl.remove(); } catch (e) {} flyerEl = null; }
      flyerAnim = null;
      mini.el.classList.remove('morph-from');
      clearTimeout(morphT3);
      morphT3 = setTimeout(() => {
        morphT3 = 0;
        if (npEl) npEl.classList.remove('morph-open', 'morph-reveal', 'morph-done');
      }, REVEAL + STAGGER_END * STEP + SLIDE + 50);
    };
    if (flyerAnim) flyerAnim.onfinish = () => {
      if (gen !== morphGen) return;
      clearTimeout(morphT2);
      morphT2 = setTimeout(land, 36);
    };
    morphT2 = setTimeout(land, D + 180);

    clearTimeout(morphT1);
    morphT1 = setTimeout(() => {
      morphT1 = 0;
      if (npEl && gen === morphGen) npEl.classList.add('morph-reveal');
    }, REVEAL);
    return true;
  }

  function launchMorphBack() { return false; }

  function launchMorphBackLegacy() {
    if (!npEl || !morphMotionOk()) return false;
    const mini = morphMini();
    if (!mini) return false;
    if (npEl.classList.contains('video-ready')) return false;
    const wrap = npq('.np-art-wrap');
    const art = npq('.np-art');
    const artImg = npq('.np-art img');
    if (!wrap || !art || !artImg) return false;
    const npSrc = (artImg.complete && artImg.naturalWidth > 0) ? (artImg.currentSrc || artImg.src) : '';
    const src = npSrc || mini.src || '';
    if (!src) return false;

    const ar = wrap.getBoundingClientRect();
    if (!(ar.width > 24 && ar.height > 24)) return false;
    const fromR = parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0;
    const hold = npEl.style.transform || 'none';

    clearMorph();
    npEl.classList.add('morph-leave');
    try { npEl.style.setProperty('--morph-hold', hold); } catch (e) {}
    mini.el.classList.add('morph-to');

    const k = flyerKeys(ar, mini.rect, mini.radius);
    flyerEl = mountFlyer(ar, src, 'to-mini');
    const D = 240;
    try {
      flyerAnim = flyerEl.animate([
        { transform: 'translate3d(0px, 0px, 0) scale(1)', opacity: 1, borderRadius: fromR + 'px', offset: 0 },
        { transform: k.fromTransform, opacity: 0.96, borderRadius: k.fromRadius, offset: 1 },
      ], { duration: D, easing: 'cubic-bezier(.32, 0, .24, 1)', fill: 'both' });
    } catch (e) { flyerAnim = null; }

    /* hold the exact home frame briefly before swapping to the mini
       thumbnail so the landing paints and never pops a frame early */
    const gen = ++morphGen;
    let landed = false;
    const landBack = () => {
      if (landed || gen !== morphGen) return;
      landed = true;
      clearTimeout(morphT1); morphT1 = 0;
      if (flyerEl) { try { flyerEl.remove(); } catch (e) {} flyerEl = null; }
      flyerAnim = null;
      mini.el.classList.remove('morph-to');
      if (!npEl) return;
      /* the panel is already invisible; drop the morph state and park it
         off-screen without a trailing slide so the next open starts clean */
      npEl.classList.remove('morph-leave');
      try {
        npEl.style.removeProperty('--morph-hold');
        npEl.style.transition = 'none';
        npEl.style.transform = 'translateY(100%)';
        requestAnimationFrame(() => {
          if (!npEl) return;
          npEl.style.removeProperty('transition');
          npEl.style.removeProperty('transform');
        });
      } catch (e) {}
    };
    if (flyerAnim) flyerAnim.onfinish = () => {
      if (gen !== morphGen) return;
      clearTimeout(morphT1);
      morphT1 = setTimeout(landBack, 36);
    };
    morphT1 = setTimeout(landBack, D + 180);
    return true;
  }

  function openNp(from) {
    if (!npEl) buildNp();
    if (npOpen) return;
    npOpen = true;
    /* the Home banner preview yields to the full player */
    try { if (window.Views && Views.syncHero) Views.syncHero(true); } catch (e) {}
    /* YouTube-Music-style continuity: rising from the mini-player / a row
       starts tight and settles; a full reopen keeps the rising reveal. */
    const origin = (from && typeof from === 'object') ? from.from : from;
    const near = origin === 'near' || origin === 'back' || origin === 'mini' || origin === 'hero' || origin === 'home';
    clearTimeout(openNp._t);
    clearMorph();
    npEl.classList.remove('np-enter-near', 'np-enter-far', 'np-leave-near');
    npEl.classList.add('open');
    /* artwork visibly flies from the mini-player into the stage, then the
       panel fades up and controls stagger in; other entries keep the slide */
    let morphing = false;
    if (near) { try { morphing = launchMorphOpen(); } catch (e) { morphing = false; } }
    if (!morphing) {
      npEl.classList.add(near ? 'np-enter-near' : 'np-enter-far');
      openNp._t = setTimeout(() => { if (npEl) npEl.classList.remove('np-enter-near', 'np-enter-far'); }, 760);
    }
    if (window.Extras && Extras.transitionSource) { try { Extras.transitionSource(near ? 'near' : 'far'); } catch (e) {} }
    npEl.setAttribute('aria-hidden', 'false');
    setUpNext(false);
    /* on close the video preference for this song survives (stopVideoMode
       is called with keep:true) so reopening restores the video stage */
    npLayer = {
      close(fromPop) {
        if (!npOpen) return;
        npOpen = false;
        setUpNext(false);
        /* stop the inline video with the player; audio keeps playing and the
           video preference for this song survives the close */
        try { if (window.Features && Features.stopVideoMode) Features.stopVideoMode({ keep: true }); } catch (e) {}
        /* morph back into the mini-player when it is visible underneath */
        const mini = document.getElementById('mini-player');
        const miniShown = !!(mini && !mini.classList.contains('hidden'));
        let backMorph = false;
        if (miniShown) { try { backMorph = launchMorphBack(); } catch (e) { backMorph = false; } }
        /* resume the Home banner video only after the morph has landed so
           its decoder start-up never fights the close animation */
        setTimeout(() => {
          if (npOpen) return;
          try { if (window.Views && Views.syncHero) Views.syncHero(true); } catch (e) {}
        }, backMorph ? 300 : 260);
        npEl.classList.remove('open', 'dragging', 'np-enter-near', 'np-enter-far');
        if (miniShown) {
          if (window.Extras && Extras.returnToMini) { try { Extras.returnToMini(); } catch (e) {} }
          if (!backMorph) {
            npEl.classList.add('np-leave-near');
            clearTimeout(closeNp._t);
            closeNp._t = setTimeout(() => { if (npEl) npEl.classList.remove('np-leave-near'); }, 700);
          }
        }
        npEl.style.transform = '';
        npEl.setAttribute('aria-hidden', 'true');
        if (npLayer) npLayer = null;
      },
    };
    UI.pushLayer(npLayer);
    npVid = null;
    updateNp(true);
    if (Player.current) loadLyrics(Player.current);
    startViz();
    /* opening a song that was switched to video (or the Home video hero)
       restores the video stage right away, reusing any parked video box */
    try {
      const heroEntry = origin === 'hero' || origin === 'home';
      const f = window.Features;
      if (L.pref('extreme')) { if (f && f.stopVideoMode && f.videoModeActive && f.videoModeActive()) f.stopVideoMode(); }
      else if (f && f.startVideoMode && ((f.prefersVideo && f.prefersVideo()) ||
          (heroEntry && f.isStreamable && Player.current && f.isStreamable(Player.current)))) {
        f.startVideoMode();
      }
    } catch (e) {}
  }
  function closeNp() {
    try { stopLyricLoop(); } catch (e) {}
    const layer = npLayer;
    npLayer = null;
    if (layer) UI.closeLayer(layer);
  }

  /* ── now playing paint ──────────────────────────────────────── */
  let npLastVol = 100;

  function paintNpVol() {
    if (!npEl) return;
    const v = Math.round((Player.volume != null ? Player.volume : 1) * 100);
    if (v > 0) npLastVol = v;
    const sl = npq('[data-np-vol]');
    if (sl) { if (document.activeElement !== sl) sl.value = String(v); sl.style.setProperty('--val', v + '%'); }
    const lab = npq('[data-np-volval]'); if (lab) lab.textContent = v + '%';
    const mi = npq('[data-np="mute"]'); if (mi) mi.innerHTML = ico(v === 0 ? 'volumeOff' : 'volume', 18);
  }

  function paintVideoBtn(mode) {
    if (!npEl) return;
    const extreme = !!L.pref('extreme');
    const saver = !!L.pref('dataSaver') || extreme;
    if (extreme) {
      npEl.classList.add('extreme-audio');
      try { if (window.Features && Features.videoModeActive && Features.videoModeActive() && Features.stopVideoMode) Features.stopVideoMode(); } catch (e) {}
    } else {
      npEl.classList.remove('extreme-audio');
    }
    const active = !extreme && !!(window.Features && Features.videoModeActive && Features.videoModeActive());
    const loading = !!(window.Features && Features.videoLoading && Features.videoLoading());
    const failed = !!(window.Features && Features.videoFailed && Features.videoFailed());
    const btnAudio = npq('[data-np="mode-audio"]'), btnVideo = npq('[data-np="mode-video"]');
    const pill = npq('.np-mode');
    if (pill) { pill.classList.toggle('video-on', active); pill.classList.toggle('saver', saver); pill.classList.toggle('failed', active && failed); }
    if (btnAudio) { btnAudio.classList.toggle('on', !active); btnAudio.setAttribute('aria-selected', active ? 'false' : 'true'); }
    if (btnVideo) { btnVideo.classList.toggle('on', active); btnVideo.classList.toggle('loading', !!loading); btnVideo.setAttribute('aria-selected', active ? 'true' : 'false'); btnVideo.disabled = saver; }
    try { if (typeof mode === 'string') npEl.dataset.mode = mode; } catch (e) {}
  }

  function sourceLabel() {
    const c = String((window.App && App._ctx) || '');
    const head = c.split(':')[0] || '';
    let label = '';
    try { label = String((window.App && App._ctxLabel) || (window.UI && UI.listLabel && UI.listLabel(c)) || ''); } catch (e) {}
    const map = {
      mix: ['PLAYING FROM', 'Glow Mix · MOETIFY'],
      shelf: ['PLAYING FROM', 'Home'],
      'shelf-d': ['PLAYING FROM', 'Home'],
      localpl: ['PLAYING FROM', 'Your playlist'],
      favs: ['PLAYING FROM', 'Liked Songs'],
      'builtin-liked': ['PLAYING FROM', 'Liked Songs'],
      'builtin-downloads': ['PLAYING FROM', 'Downloaded Songs'],
      libdl: ['PLAYING FROM', 'Downloaded Songs'],
      station: ['PLAYING FROM', 'World station'],
      trending: ['PLAYING FROM', 'Trending songs'],
      'trending-all': ['PLAYING FROM', 'Trending songs'],
      detail: ['PLAYING FROM', 'Album'],
      album: ['PLAYING FROM', 'Album'],
      artist: ['PLAYING FROM', 'Artist'],
      playlist: ['PLAYING FROM', 'YouTube playlist'],
      search: ['PLAYING FROM', 'Search results'],
      recent: ['PLAYING FROM', 'Recently played'],
      videos: ['PLAYING FROM', 'Music videos'],
      single: ['PLAYING FROM', 'Single track'],
    };
    if (label) {
      if (head === 'mix') return ['PLAYING FROM', `${label} · MOETIFY`];
      return ['PLAYING FROM', label];
    }
    if (map[head]) return map[head];
    if (head.indexOf('viral') === 0) return ['PLAYING FROM', 'Viral charts'];
    if (head.indexOf('hist') === 0) return ['PLAYING FROM', 'History'];
    return ['PLAYING FROM', 'MOETIFY'];
  }

  function updateNp(force) {
    if (!npEl) return;
    const t = Player.current;
    if (!t) return;
    const src = sourceLabel();
    const s1 = npq('[data-np-src1]'); if (s1) s1.textContent = src[0];
    const s2 = npq('[data-np-src2]');
    if (s2 && s2.dataset.txt !== src[1]) {
      s2.dataset.txt = src[1];
      const c0 = String((window.App && App._ctx) || '').split(':')[0] || '';
      s2.innerHTML = `<span class="np-src-ico">${c0 === 'single' ? ico('music', 11) : ico('sparkle', 11)}</span><span class="np-src-txt">${esc(src[1])}</span>`;
    }
    const likeBtn = npq('[data-np="like"]');
    const trackChanged = npVid !== t.video_id || !!force;
    if (trackChanged) {
      const vidNow = t.video_id;
      npVid = vidNow;
      /* v1.6.1: never let the previous song's picture or video linger.
         Blank the artwork instantly (palette glow takes over), preload the
         new cover, and drop any stale video box from the prior track. */
      const img = npq('[data-np-art]');
      let altPick = null;
      try { altPick = (window.L && L.altVideo) ? L.altVideo(t.video_id) : null; } catch (e) {}
      const artSource = altPick && (altPick.thumb || altPick.thumbnail) ? (altPick.thumb || altPick.thumbnail) : t.thumbnail;
      const art = artUrl(artSource, 640);
      if (img) {
        img.style.opacity = '0';
        if (art) {
          const probe = new Image();
          probe.onload = () => {
            if (npVid !== vidNow) return;
            img.src = art;
            img.style.opacity = '';
          };
          probe.src = art;
        } else { img.removeAttribute('src'); }
      }
      const artBg = npq('[data-np-artbg]');
      if (artBg) {
        artBg.style.opacity = '0';
        if (art) {
          const small = artUrl(artSource, 220);
          const p2 = new Image();
          p2.onload = () => {
            if (npVid !== vidNow) return;
            artBg.style.backgroundImage = `url("${encodeURI(small)}")`;
            artBg.style.opacity = '';
          };
          p2.src = small;
        } else { artBg.style.backgroundImage = ''; }
      }
      npq('[data-np-title]').textContent = t.title || 'Unknown';
      npq('[data-np-artist]').textContent = t.artist || '';
      { const ab = npq('[data-np="artist"]'); if (ab) ab.style.display = t.artist ? '' : 'none'; }
      npq('[data-np-dur]').textContent = fmtTime((window.U && U.durSecOf) ? U.durSecOf(t) : (t.duration_sec || 0));
      try { if (window.U && U.backfillDurations && !U.durSecOf(t)) U.backfillDurations([t]).catch(() => {}); } catch (e) {}
      try {
        const oldBoxes = npEl.querySelectorAll('.np-vid:not(.leaving)');
        for (let i = 0; i < oldBoxes.length; i++) {
          const ob = oldBoxes[i];
          const ov = ob.querySelector('video');
          if (ob !== (window.Features && Features.videoBox ? Features.videoBox() : null)) {
            ob.classList.add('leaving');
            setTimeout(() => { try { if (ov) { ov.pause(); ov.removeAttribute('src'); ov.load(); } ob.remove(); } catch (e) {} }, 140);
          }
        }
      } catch (e) {}
    }
    npEl.classList.toggle('playing', Player.playing && !Player.loading);
    npEl.classList.toggle('loading', !!(Player.loading || Player.buffering));
    paintPhonk(t);
    const liked = L.isFav(t.video_id);
    if (likeBtn) {
      likeBtn.classList.toggle('on', liked);
      if (likeBtn.dataset.likeOn !== (liked ? '1' : '0')) {
        likeBtn.dataset.likeOn = liked ? '1' : '0';
        likeBtn.innerHTML = ico(liked ? 'heartFill' : 'heart', 22);
      }
    }
    paintVideoBtn();
    paintNpVol();
    const dlb = npq('[data-np="download"]');
    if (dlb) {
      const dl = L.isDownloaded(t.video_id);
      const can = dl || !!(window.Features && Features.isStreamable(t));
      dlb.style.display = can ? '' : 'none';
      dlb.classList.toggle('dled', dl);
      const lb = dlb.querySelector('span'); if (lb) lb.textContent = 'Save';
    }
    const sh = npq('[data-np="shuffle"]');
    if (sh) sh.classList.toggle('on', Player.shuffle);
    const rp = npq('[data-np="repeat"]');
    if (rp) {
      rp.classList.toggle('on', Player.repeat !== 'off');
      const badge = npq('[data-np-rbadge]');
      if (badge) badge.textContent = Player.repeat === 'one' ? '1' : '';
    }
    const lyrBtn = npq('[data-np="lyrics"]');
    if (lyrBtn) lyrBtn.classList.toggle('on', npEl.classList.contains('lyrics-mode'));
    /* 12) song story: softly surfaced when a new song starts */
    if (window.Extras && Extras.paintStory) { try { Extras.paintStory(t, trackChanged); } catch (e) {} }
    updateNpTime();
  }

  function updateNpTime() {
    if (!npEl) return;
    if (scrubEl.classList.contains('drag')) return;
    const d = Player.dur || 0, p = Player.pos || 0;
    const ratio = d > 0 ? clamp(p / d, 0, 1) : 0;
    const fill = npq('[data-np-fill]');
    if (fill) fill.style.setProperty('--p', (ratio * 100).toFixed(2) + '%');
    const cur = npq('[data-np-cur]');
    if (cur) cur.textContent = fmtTime(p);
    const dur = npq('[data-np-dur]');
    if (dur) dur.textContent = fmtTime(d || (Player.current && ((window.U && U.durSecOf) ? U.durSecOf(Player.current) : (Player.current.duration_sec || 0))) || 0);
    syncLyricsActive();
  }

  /* v1.6 — like button front popup: a graphite circle pops out over the
     button with a black heart and a white ring, then dissolves. Same feel
     as the toast popup, matched to the active theme. */
  function likePopFx(btn, added) {
    if (!btn) return;
    const host = npEl || document.body;
    if (!host) return;
    try {
      const r = btn.getBoundingClientRect();
      const old = host.querySelector('.like-pop-fx');
      if (old) old.remove();
      const fx = document.createElement('span');
      fx.className = 'like-pop-fx' + (added ? ' added' : ' removed');
      fx.style.left = (r.left + r.width / 2) + 'px';
      fx.style.top = (r.top + r.height / 2) + 'px';
      fx.innerHTML = `<span class="lpf-ring"></span><span class="lpf-core">${ico(added ? 'heartFill' : 'heart', 30)}</span>`;
      host.appendChild(fx);
      clearTimeout(likePopFx._t);
      likePopFx._t = setTimeout(() => { try { fx.remove(); } catch (e) {} }, 760);
    } catch (e) {}
  }

  function toggleLike(btn) {
    const t = Player.current;
    if (!t) return;
    const added = L.toggleFav(t);
    likePopFx(btn, added);
    if (btn) {
      btn.classList.toggle('on', added);
      btn.dataset.likeOn = added ? '1' : '0';
      btn.innerHTML = ico(added ? 'heartFill' : 'heart', 22);
      btn.classList.remove('like-pop');
      void btn.offsetWidth;
      btn.classList.add('like-pop');
      clearTimeout(btn._likeT);
      btn._likeT = setTimeout(() => { try { btn.classList.remove('like-pop'); } catch (e) {} }, 680);
      try { U.haptic(added ? 9 : 5); } catch (e) {}
    }
    UI.shine(btn);
    UI.toast(added ? 'Added to Liked songs' : 'Removed from Liked songs', added ? 'heartFill' : 'heart');
  }

  /* ── visualizer ─────────────────────────────────────────────── */
  let vizRunning = false, vizIdle = 0, vizFrame = 0;
  /* v1.6.1: phonk tracks (title / artist / album tag) get the high-shooting
     waveform and a harder stage pulse. */
  const PHONK_RE = /\b(phonk|drift\s*phonk|memphis|phonk\s*house|cowbell|gym\s*phonk|aggres(?:sive)?|shinra|kordhell|playa\s*phonk|dxrk|phnk|hard\s*phonk|phonk\s*edit)\b/i;
  function isPhonk(t) {
    if (!t) return false;
    const s = [t.title, t.artist, t.album, t.genre].filter(Boolean).join(' ');
    if (PHONK_RE.test(s)) return true;
    try {
      const alt = window.L && L.altVideo ? L.altVideo(t.video_id) : null;
      if (alt && PHONK_RE.test(String(alt.title || '') + ' ' + String(alt.author || ''))) return true;
    } catch (e) {}
    return false;
  }
  function paintPhonk(t) {
    if (!npEl) return;
    let on = isPhonk(t);
    if (window.L && L.pref && L.pref('phonkViz') === false) on = false;
    npEl.classList.toggle('phonk', on);
  }
  /* v2.0 waveform: every bar rides the live analyser across its full height.
     No phonk sky-shot branch — the wave is one calm band for every song, but
     each string visibly bounces (bass / vocal / energy + a living ripple). */
  function startViz() {
    if (vizRunning) return;
    if (!npOpen || !Player.playing || Player.loading || !AudioEngine.analyser) {
      // idle: CSS handles the resting bars, no per-frame work while paused
      if (npEl) npEl.classList.remove('has-analyzer');
      return;
    }
    vizRunning = true;
    const bars = $$('[data-np-viz] i', npEl);
    if (npEl) npEl.classList.add('has-analyzer');
    const n = bars.length || 1;
    const smooth = new Array(n).fill(0.3);
    const phase = new Array(n);
    for (let i = 0; i < n; i++) phase[i] = i * 0.62;
    let lastTs = 0;
    function loop(ts) {
      if (!npOpen || !Player.playing || Player.loading || !AudioEngine.analyser || document.hidden) {
        vizRunning = false;
        return;
      }
      const now = typeof ts === 'number' ? ts : performance.now();
      const dt = Math.min(0.09, Math.max(0.016, (now - (lastTs || now - 16)) / 1000));
      lastTs = now;
      let slow = false;
      try {
        const h = document.documentElement;
        slow = h.classList.contains('perf-extreme') || h.classList.contains('saver-on') || h.classList.contains('battery-saver');
      } catch (e) {}
      // ~30 Hz bar paints (or ~15 Hz under manual smooth/saver); CSS carries the rest
      const every = slow ? 4 : 2;
      if ((++vizFrame % every) === 0) {
        const data = AudioEngine.bars(n);
        const bass = Math.min(1, Math.max(0, Number(data.bass) || 0));
        const vocal = Math.min(1, Math.max(0, Number(data.vocal) || 0));
        const energy = Math.min(1, Math.max(0, Number(data.energy) || 0));
        const t = now / 1000;
        const speed = 2.4 + energy * 3.2 + bass * 2.0;
        const k = Math.min(0.85, dt * 60 * 0.42);
        for (let i = 0; i < n; i++) {
          const raw = Math.min(1, Math.max(0, Number(data[i]) || 0));
          const pos = i / Math.max(1, n - 1);
          const focus = Math.max(0, 1 - Math.abs(pos - 0.42) * 1.5);
          /* target height: low end lifts the left half, vocal band lifts the middle */
          let target = 0.16 + raw * 0.58 * (0.78 + energy * 0.42) + focus * bass * 0.14;
          if (pos > 0.25 && pos < 0.82) target += vocal * 0.08;
          target = Math.max(0.14, Math.min(0.9, target));
          smooth[i] += (target - smooth[i]) * k;
          /* living wave: every string keeps moving even in quiet passages */
          const wave = Math.sin(t * speed + phase[i]);
          const ripple = Math.sin(t * (speed * 0.55) - i * 0.74);
          const amp = 0.15 + energy * 0.10 + bass * 0.06;
          const v = Math.max(0.08, Math.min(1, smooth[i] + wave * amp + ripple * 0.055));
          bars[i].style.transform = 'scaleY(' + v.toFixed(2) + ')';
          bars[i].style.opacity = String(Math.min(1, 0.58 + v * 0.44));
        }
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  /* ── lyrics ─────────────────────────────────────────────────── */
  function toggleLyrics() {
    if (!npEl) return;
    const on = npEl.classList.toggle('lyrics-mode');
    if (on) setUpNext(false);
    const btn = npq('[data-np="lyrics"]');
    if (btn) btn.classList.toggle('on', on);
    if (on) {
      if (Player.current && (Lyr.videoId !== Player.current.video_id || (!Lyr.loading && !Lyr.lines.length && !Lyr.plain && !Lyr.error))) loadLyrics(Player.current);
      else { lyrActive = -1; renderLyrics(); syncLyricsActive(true); }
      startLyricLoop();
    } else stopLyricLoop();
  }

  async function loadLyrics(track) {
    const tok = ++lyrToken;
    Lyr.videoId = track.video_id; Lyr.loading = true; Lyr.synced = false; Lyr.lines = []; Lyr.plain = null; Lyr.error = false; Lyr.mode = 'synced';
    lyrActive = -1; lyrLines = [];
    renderLyrics();
    try {
      const d = await API.get('/api/lyrics', {
        video_id: track.video_id, artist: track.artist || '', title: track.title || '',
        duration: Math.round(track.duration_sec || 0),
      }, { timeout: 25000 });
      if (tok !== lyrToken) return;
      Lyr.loading = false;
      Lyr.lines = (d.lines || []).filter((l) => l && typeof l.time_ms === 'number');
      Lyr.synced = !!d.synced && Lyr.lines.length > 0;
      Lyr.plain = d.plain || null;
      Lyr.mode = Lyr.synced ? 'synced' : 'plain';
      /* v1.6.1: Devanagari lines are rendered in Hinglish; Latin untouched */
      try {
        if (window.V161 && V161.maybeHinglish) {
          Lyr.lines = Lyr.lines.map((l) => Object.assign({}, l, { text: V161.maybeHinglish(l.text || '') }));
          if (Lyr.plain) Lyr.plain = V161.maybeHinglish(Lyr.plain);
        }
      } catch (e) {}
      /* v3.1.7: estimate where each sung line ends. LRC only carries line
         starts; a word-count estimate capped by the next line gives us the
         instrumental breaks so the glow can switch off between phrases. */
      try {
        const ls = Lyr.lines;
        for (let i = 0; i < ls.length; i++) {
          const cur = ls[i], nx = ls[i + 1];
          const words = String(cur.text || '').trim().split(/\s+/).filter(Boolean).length;
          let est = 620 + words * 430;
          est = Math.max(1200, Math.min(7000, est));
          const start = cur.time_ms;
          const next = nx ? nx.time_ms : Infinity;
          cur.end_ms = Math.max(start + 350, Math.min(next, start + est));
        }
      } catch (e) {}
      if (!Lyr.synced && !Lyr.plain) Lyr.error = true;
    } catch (e) {
      if (tok !== lyrToken) return;
      Lyr.loading = false; Lyr.error = true;
    }
    lyrActive = -1; lyrLines = [];
    renderLyrics();
    syncLyricsActive(true);
  }

  function renderLyrics() {
    if (!lyrEl) return;
    const inner = lyrEl.querySelector('[data-np-lyr-inner]');
    if (!inner) return;
    if (Lyr.loading) {
      inner.style.transform = 'translate3d(0,0,0)';
      inner.innerHTML = `<div class="lyr-skel">${'<i style="width:' + (52 + Math.round(Math.random() * 40)) + '%"></i>'.repeat(6)}</div>`;
      return;
    }
    if (Lyr.error) {
      inner.style.transform = 'translate3d(0,0,0)';
      inner.innerHTML = `<div class="lyr-state"><div class="ic">${ico('lyrics', 28)}</div><b>No lyrics found</b><span>LRCLIB doesn't have this one yet.<br>Try another track — most popular songs are covered.</span></div>`;
      return;
    }
    if (Lyr.mode === 'synced' && Lyr.lines.length) {
      if (inner.dataset.lyrVid === String(Lyr.videoId || '') && inner.children.length === Lyr.lines.length) {
        lyrLines = Array.from(inner.querySelectorAll('.lyr-line'));
        return;
      }
      inner.dataset.lyrVid = String(Lyr.videoId || '');
      inner.innerHTML = Lyr.lines.map((l, i) => `<div class="lyr-line" data-i="${i}" style="--d:${Math.min(i, 12) * 18}ms">${esc(l.text || '♪')}</div>`).join('');
      lyrLines = Array.from(inner.querySelectorAll('.lyr-line'));
      return;
    }
    inner.removeAttribute('data-lyr-vid');
    inner.style.transform = 'translate3d(0,0,0)';
    if (Lyr.plain) {
      inner.innerHTML = `<div class="lyr-plain">${esc(Lyr.plain)}</div>`;
      return;
    }
    inner.innerHTML = `<div class="lyr-state"><div class="ic">${ico('lyrics', 28)}</div><b>Lyrics unavailable</b></div>`;
  }

  function findActiveLine(t) {
    const lines = Lyr.lines;
    if (!lines.length) return -1;
    let lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].time_ms / 1000 <= t + 0.12) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  /* v3.1.7: real-time position for the lyric loop. The audio element knows
     its clock to the frame; Player.pos only refreshes on timeupdate (~4 Hz),
     which is what made every line change feel up to 250 ms late. */
  function lyricClock() {
    try {
      const ae = window.AudioEngine && (AudioEngine.el || (AudioEngine.audio && AudioEngine.audio.el));
      if (ae && typeof ae.currentTime === 'number' && !ae.paused && !ae.ended) return ae.currentTime;
    } catch (e) {}
    return Player.pos || 0;
  }
  let lyrRaf = 0;
  function lyricLoop() {
    lyrRaf = 0;
    if (!npOpen || !npEl || !npEl.classList.contains('lyrics-mode') || !Lyr.synced) return;
    if (Player.playing) syncLyricsActive(false, lyricClock());
    lyrRaf = requestAnimationFrame(lyricLoop);
  }
  function startLyricLoop() {
    if (!lyrRaf) lyrRaf = requestAnimationFrame(lyricLoop);
  }
  function stopLyricLoop() {
    if (lyrRaf) { cancelAnimationFrame(lyrRaf); lyrRaf = 0; }
  }

  function syncLyricsActive(forceCenter, tOverride) {
    if (!lyrEl || !npEl.classList.contains('lyrics-mode') || !Lyr.synced) return;
    const t = typeof tOverride === 'number' ? tOverride : lyricClock();
    const started = findActiveLine(t);
    if (started === lyrActive && !forceCenter) return;
    lyrActive = started;
    const line = started >= 0 ? Lyr.lines[started] : null;
    const singing = !!line && (line.end_ms == null || t * 1000 <= line.end_ms + 60);
    const show = started;          /* line kept on screen while an instrumental plays */
    const now = singing ? started : -1; /* only a sung line gets the glow */
    lyrLines.forEach((el, i) => {
      el.classList.toggle('active', i === now);
      el.classList.toggle('near', i === show + 1);
      el.classList.toggle('passed', i < show || (i === show && !singing));
      /* v3.1.3: karaoke window — the just-sung line rises and fades out,
         the current line glides up into the spotlight, the next line rises
         from below. Everything is driven by composited transforms. */
      el.classList.toggle('lyr-prev', i === show - 1);
      el.classList.toggle('lyr-now', i === now);
      el.classList.toggle('lyr-next', i === show + 1);
      el.classList.toggle('lyr-gap', i === show && !singing);
    });
    const inner = lyrEl.querySelector('[data-np-lyr-inner]');
    if (!inner) return;
    if (show < 0) { inner.style.transform = 'translate3d(0,0,0)'; inner._lyrTf = ''; return; }
    const el = lyrLines[show];
    if (!el) return;
    const center = Math.max(120, lyrEl.clientHeight * 0.42);
    const off = el.offsetTop - center + el.offsetHeight / 2;
    const tf = 'translate3d(0,' + (-off).toFixed(1) + 'px,0)';
    if (inner._lyrTf !== tf) { inner._lyrTf = tf; inner.style.transform = tf; }
  }

  /* ── events ─────────────────────────────────────────────────── */
  function init() {
    buildMini();
    /* v1.5.7: construct the hidden Now Playing panel in idle time right after
       boot. The first player open then only slides a ready layer in — no DOM
       build, no first style resolution, no 900 ms cold-open stall. */
    const warmNp = () => {
      if (npEl) return;
      try { buildNp(); if (Player.current) updateNp(true); } catch (e) {}
    };
    if (document.readyState === 'complete') setTimeout(warmNp, 900);
    else window.addEventListener('load', () => setTimeout(warmNp, 700), { once: true });
    window.addEventListener('moetify:video', () => { paintVideoBtn(); if (npEl && npOpen) { const failed = npEl.classList.contains('video-failed'); if (failed && npEl.classList.contains('upnext')) setUpNext(false); } });
    Player.on('track', () => {
      updateMini();
      if (npOpen) {
        npVid = null;
        updateNp(true);
        if (npEl && npEl.classList.contains('upnext')) renderUpNext();
        if (Player.current) loadLyrics(Player.current);
        else closeNp();
      }
    });
    /* delegated favourite-state refresh while NP is open */
    L.on('favs', () => { if (npOpen) updateNp(false); });
    L.on('pref', (d) => {
      if (!d || d.key === '*' || d.key === 'dataSaver' || d.key === 'touchFx') {
        if (d && d.key === 'dataSaver' && L.pref('dataSaver')) { try { if (window.Features && Features.stopVideoMode) Features.stopVideoMode(); } catch (e) {} }
        paintVideoBtn();
        if (npOpen) updateNp(false);
      }
    });

    /* visualizer analyser class */
    Player.on('state', () => { updateMiniState(); if (npOpen) { updateNp(false); startViz(); if (npEl && npEl.classList.contains('lyrics-mode')) { if (Player.playing) startLyricLoop(); } } });
  Player.on('track', () => { if (npEl) paintPhonk(Player.current); });
    Player.on('time', () => { updateMiniProgress(); if (npOpen) updateNpTime(); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && npOpen && Player.playing) startViz();
    });
    Player.on('repeat', () => { if (npOpen) updateNp(false); });
    Player.on('shuffle', () => { if (npOpen) { updateNp(false); if (npEl && npEl.classList.contains('upnext')) renderUpNext(); } });
    Player.on('queue', () => { if (npOpen && npEl && npEl.classList.contains('upnext')) renderUpNext(); });
    Player.on('favs', () => { if (npOpen) updateNp(false); });
    Player.on('trackvol', () => { if (npOpen) paintNpVol(); });
    Player.on('volume', () => { if (npOpen) paintNpVol(); });
    L.on('downloads', () => { if (npOpen) updateNp(false); });
    Player.on('error', (d) => {
      const msg = d && d.message ? d.message : 'Playback failed';
      const t = (d && d.track) || Player.current || {};
      const title = String(t.title || 'This song');
      const query = [t.title, String(t.artist || '').split(',')[0]].filter(Boolean).join(' ').trim() || title;
      let el = document.getElementById('pf-card');
      if (!el) { el = document.createElement('div'); el.id = 'pf-card'; el.className = 'pf-card'; el.setAttribute('role', 'alert'); document.body.appendChild(el); }
      el.innerHTML = '<span class="pf-ic">' + ico('sad', 18) + '</span>'
        + '<span class="pf-txt"><b>Couldn\'t play "' + esc(title) + '"</b><span>' + esc(/engine|network|fetch/i.test(msg) ? 'Connection hiccup — retry or find it again' : 'Try the other source or search for it') + '</span></span>'
        + '<button type="button" class="primary" data-pf="search">' + ico('search', 13) + ' Search</button>'
        + '<button type="button" data-pf="retry">Retry</button>';
      el.classList.add('on');
      const hide = () => { el.classList.remove('on'); };
      el.onclick = (ev) => {
        const b = ev.target && ev.target.closest ? ev.target.closest('[data-pf]') : null;
        if (!b) return;
        const k = b.getAttribute('data-pf');
        hide();
        if (k === 'search') {
          try { if (window.Extras && Extras.searchFor) Extras.searchFor(query); } catch (e) {}
        } else if (k === 'retry') {
          try {
            if (Player.current && Player.current.video_id === t.video_id && Player.play) Player.play();
            else if (t && t.video_id && window.Actions && Actions.playTrackNow) Actions.playTrackNow(t);
          } catch (e) {}
        }
      };
      clearTimeout(el._pfT);
      el._pfT = setTimeout(hide, 16000);
      UI.toast(msg === 'Engine unreachable' || /fetch|network/i.test(msg) ? 'Engine unreachable — check connection' : 'Couldn\'t play that one', 'sad');
    });
  }

  /* Back button: a swipe-up Up Next panel sits over Now Playing; close it first. */
  function closeUpNext() {
    if (!npEl || !upNextOpen) return false;
    setUpNext(false);
    return true;
  }

  window.PlayerUI = {
    init, openNp, closeNp, updateMini, updateMiniProgress, closeUpNext, paintVideoBtn, toggleLyrics,
    updateNpNow(force) { if (npEl) updateNp(force == null ? true : !!force); if (npOpen && Player.current) loadLyrics(Player.current, true); },
    syncAltVisual(force) { if (npEl) updateNp(force == null ? true : !!force); },
    upcomingFromState, upNextItems,
    get npOpen() { return npOpen; },
    get upNextOpen() { return upNextOpen; },
    get miniEl() { return miniEl; },
  };
})();
