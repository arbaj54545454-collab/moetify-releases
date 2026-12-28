/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · features.js — downloads, song volume, Spotify import,
   in-app updates (check → download → install) and release manifest
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { esc, ico, fmtTime } = U;
  const BRIDGE = () => (window.MoetifyNative || null);
  const NATIVE_MP4 = (function () {
    try { return /Android/i.test(navigator.userAgent || '') && !!window.MoetifyNative; } catch (e) { return false; }
  })();

  /* ── small shared helpers ───────────────────────────────────── */
  function copyText(text) {
    const s = String(text == null ? '' : text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(s).then(() => true).catch(() => legacyCopy(s));
    }
    return Promise.resolve(legacyCopy(s));
  }
  function legacyCopy(s) {
    try {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }
  function attrEsc(s) { return esc(s).replace(/\n/g, '&#10;'); }

  /* ── floating download chip ─────────────────────────────────── */
  let chipEl = null, chipHideT = 0, chipRaf = 0, chipPending = null;
  function chipNode() {
    if (chipEl) return chipEl;
    chipEl = document.createElement('div');
    chipEl.id = 'dl-chip';
    chipEl.setAttribute('role', 'status');
    chipEl.setAttribute('aria-live', 'polite');
    chipEl.innerHTML = `<span class="dc-ico"></span><span class="dc-txt"></span><i class="dc-bar"><b></b></i>`;
    const host = document.getElementById('dock');
    if (host) host.insertBefore(chipEl, host.firstChild); else document.body.appendChild(chipEl);
    return chipEl;
  }
  function paintChip(pct, text, state) {
    const el = chipNode();
    const icoName = state === 'done' ? 'check' : state === 'error' ? 'sad' : state === 'install' ? 'update' : 'download';
    el.querySelector('.dc-ico').innerHTML = ico(icoName, 15);
    el.querySelector('.dc-txt').textContent = text || '';
    const bar = el.querySelector('.dc-bar'), fill = bar.querySelector('b');
    if (pct == null || state === 'done' || state === 'error') bar.style.display = 'none';
    else {
      bar.style.display = '';
      fill.style.width = pct < 0 ? '45%' : Math.max(0, Math.min(100, pct)) + '%';
      bar.classList.toggle('wait', pct < 0);
    }
    el.dataset.state = state || 'run';
    el.classList.add('on');
  }
  function chipUpdate(pct, text, state) {
    chipPending = { pct, text, state };
    if (chipRaf) return;
    chipRaf = requestAnimationFrame(() => {
      chipRaf = 0;
      if (!chipPending) return;
      const p = chipPending; chipPending = null;
      paintChip(p.pct, p.text, p.state);
      clearTimeout(chipHideT);
      if (p.state === 'done' || p.state === 'error') {
        chipHideT = setTimeout(() => { if (chipEl) chipEl.classList.remove('on'); }, 3600);
      }
    });
  }
  window.__dlChip = chipUpdate;

  /* ═══════════════════════ song downloads ═══════════════════════ */
  const downloading = {};   // vid → rid

  function isStreamable(t) {
    return !!(t && t.video_id && !/^(local-|podcast-)/.test(String(t.video_id)) && t.kind !== 'local' && t.kind !== 'podcast');
  }
  function fileBase(t) {
    const raw = String(t.artist || 'Unknown artist').split(/[,&]/)[0].trim() + ' - ' + String(t.title || 'Track').trim();
    return raw.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 82) || 'MOETIFY track';
  }
  function extFor(meta, url) {
    const mime = String((meta && meta.mime) || '').toLowerCase();
    if (mime.includes('webm')) return '.webm';
    if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
    if (mime.includes('ogg')) return '.ogg';
    if (/[?&]mime=audio%2Fwebm/i.test(String(url || ''))) return '.webm';
    return '.m4a';
  }

  function startDownload(t, opts) {
    const o = opts || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => { if (settled) return; settled = true; resolve(ok); };
      const fail = (msg, icon) => { if (!o.silent) UI.toast(msg, icon || 'sad'); finish(false); };
      if (!isStreamable(t)) { fail('Only YouTube Music tracks can be downloaded'); return; }
      if (L.isDownloaded(t.video_id)) { if (!o.silent) UI.toast('Already saved in Music/MOETIFY', 'check'); finish(true); return; }
      if (downloading[t.video_id]) { if (!o.silent) UI.toast('Already downloading this one…', 'download'); finish(false); return; }
      const N = BRIDGE();
      if (!N || typeof N.download !== 'function') { fail('Downloads are available in the Android app'); return; }

      const short = (t.title || 'Track').slice(0, 28);
      chipUpdate(-1, (o.prefix || 'Preparing') + ' · ' + short, 'run');
      (async () => {
        let r;
        try {
          r = await API.get('/api/stream', { id: t.video_id, fresh: 1 }, { timeout: 35000 });
        } catch (e) { r = null; }
        if (!r || !r.url) {
          chipUpdate(0, 'Could not fetch that song', 'error');
          if (!o.silent) UI.toast('Could not fetch that song', 'sad');
          finish(false);
          return;
        }
        const fname = fileBase(t) + extFor(r.meta, r.url);
        const rid = 'dl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        downloading[t.video_id] = rid;
        window.__moetifyDownload = window.__moetifyDownload || {};
        window.__moetifyDownload[rid] = (phase, pct, msg, err) => {
          if (phase === 'progress') {
            const p = pct == null || pct < 0 ? -1 : pct;
            chipUpdate(p, (o.prefix ? o.prefix + ' ' + Math.max(0, Math.round(p)) + '% · ' : 'Downloading · ') + short, 'run');
          } else if (phase === 'done') {
            delete window.__moetifyDownload[rid];
            delete downloading[t.video_id];
            L.markDownloaded(t.video_id, { path: String(msg || ''), name: fname, file: fname, at: Date.now(), track: t });
            if (!o.batch) chipUpdate(100, 'Saved · ' + (String(msg || '').replace(/^Music\//, '') || fname), 'done');
            finish(true);
          } else {
            delete window.__moetifyDownload[rid];
            delete downloading[t.video_id];
            if (!o.batch) chipUpdate(0, 'Download failed' + (err ? ' — ' + String(err).slice(0, 40) : ''), 'error');
            if (!o.silent && err) UI.toast('Download failed', 'sad');
            finish(false);
          }
        };
        try {
          N.download(rid, fname, r.url);
        } catch (e) {
          delete window.__moetifyDownload[rid];
          delete downloading[t.video_id];
          chipUpdate(0, 'Download could not start', 'error');
          finish(false);
        }
      })();
    });
  }

  /* ── whole-playlist download (one song after another) ───────── */
  let playlistBatch = null;
  async function downloadPlaylist(tracks, name) {
    const list = (tracks || []).filter(isStreamable);
    if (!list.length) { UI.toast('This playlist has no downloadable songs', 'sad'); return; }
    const todo = list.filter((t) => !L.isDownloaded(t.video_id));
    if (!todo.length) { UI.toast('All songs in this playlist are already downloaded', 'check'); return; }
    const N = BRIDGE();
    if (!N || typeof N.download !== 'function') { UI.toast('Downloads are available in the Android app', 'sad'); return; }
    if (playlistBatch) { UI.toast('A playlist download is already running', 'download'); return; }
    playlistBatch = { done: 0, total: todo.length, ok: 0, cancelled: false };
    UI.toast(`Downloading ${todo.length} songs from "${name || 'playlist'}"`, 'download');
    for (let i = 0; i < todo.length; i++) {
      if (!playlistBatch || playlistBatch.cancelled) break;
      const t = todo[i];
      const prefix = `Playlist ${i + 1}/${todo.length}`;
      chipUpdate(Math.round((i / todo.length) * 100), `${prefix} · ${(t.title || 'Track').slice(0, 24)}`, 'run');
      const ok = await startDownload(t, { silent: true, batch: true, prefix });
      playlistBatch.done = i + 1;
      if (ok) playlistBatch.ok++;
      chipUpdate(Math.round(playlistBatch.done / todo.length * 100), `${prefix} ready · ${(t.title || 'Track').slice(0, 22)}`, 'run');
    }
    const finished = playlistBatch;
    playlistBatch = null;
    if (finished.cancelled) { chipUpdate(0, 'Playlist download stopped', 'error'); UI.toast('Playlist download stopped', 'download'); return; }
    const msg = `Playlist downloaded · ${finished.ok}/${finished.total} songs in Music/MOETIFY`;
    chipUpdate(100, msg, finished.ok ? 'done' : 'error');
    UI.toast(finished.ok === finished.total ? `Playlist saved · ${finished.ok} songs` : `Saved ${finished.ok} of ${finished.total} songs`, finished.ok ? 'check' : 'sad');
  }
  function cancelPlaylistDownload() {
    if (playlistBatch) playlistBatch.cancelled = true;
  }

  Sheets.downloadTrack = function (t) {
    if (!t) return;
    if (L.isDownloaded(t.video_id)) {
      const d = L.downloaded(t.video_id) || {};
      UI.sheet({
        title: 'Downloaded', sub: 'Saved on this device',
        html: `<div class="ctx-track"><div class="art">${U.artUrl(t.thumbnail, 200) ? `<img src="${esc(U.artUrl(t.thumbnail, 200))}" alt="" onerror="this.style.opacity='0'">` : ''}</div>
            <div style="flex:1;min-width:0"><div class="tt ellip">${esc(t.title || 'Unknown')}</div><div class="ts ellip">${esc(t.artist || '')}</div></div></div>
          <div class="dl-card">
            <div class="dl-row"><span>${ico('check', 15)} File</span><b class="ellip">${esc(String(d.path || d.name || '').split('/').pop() || 'Saved')}</b></div>
            <div class="dl-row"><span>${ico('library', 15)} Folder</span><b>Music/MOETIFY</b></div>
            <div class="dl-row"><span>${ico('clock', 15)} Saved</span><b>${esc(U.fmtAgo(d.at || Date.now()))}</b></div>
          </div>
          <div class="dl-note">${ico('sparkle', 12)} The audio file stays in your Music folder even if you clear this mark. It is a normal .m4a / .webm file any player can open.</div>
          <div style="display:flex;gap:8px;margin-top:12px">
            <button class="btn btn-primary btn-sm" data-dl-act="play" style="flex:1">${ico('play', 15)} Play now</button>
            <button class="btn btn-glass btn-sm" data-dl-act="forget">${ico('trash', 15)} Remove mark</button>
          </div>`,
        onMount(s) {
          s.body.querySelector('[data-dl-act="play"]').addEventListener('click', () => { s.close(); setTimeout(() => Actions.playTrackNow(t), 120); });
          s.body.querySelector('[data-dl-act="forget"]').addEventListener('click', () => {
            L.unmarkDownloaded(t.video_id); UI.toast('Download mark removed', 'check'); s.close();
          });
        },
      });
      return;
    }
    if (!isStreamable(t)) { UI.toast('Only YouTube Music tracks can be downloaded', 'sad'); return; }
    UI.sheet({
      title: 'Download song', sub: 'Save to this device',
      html: `<div class="ctx-track"><div class="art">${U.artUrl(t.thumbnail, 200) ? `<img src="${esc(U.artUrl(t.thumbnail, 200))}" alt="" onerror="this.style.opacity='0'">` : ''}</div>
          <div style="flex:1;min-width:0"><div class="tt ellip">${esc(t.title || 'Unknown')}</div><div class="ts ellip">${esc(t.artist || '')}</div></div></div>
        <div class="dl-card">
          <div class="dl-row"><span>${ico('download', 15)} Format</span><b>Best audio · m4a / webm</b></div>
          <div class="dl-row"><span>${ico('library', 15)} Saves to</span><b>Music/MOETIFY</b></div>
          <div class="dl-row"><span>${ico('volume', 15)} Exact file</span><b class="ellip">${esc(fileBase(t))}.m4a</b></div>
        </div>
        <div class="dl-note">${ico('sparkle', 12)} Downloaded songs stay in your phone's Music/MOETIFY folder — playable offline by any player, ticked here in MOETIFY.</div>
        <button class="btn btn-primary shine" data-dl-go style="width:100%;margin-top:12px;height:46px">${ico('download', 17)} Download now</button>`,
      onMount(s) {
        s.body.querySelector('[data-dl-go]').addEventListener('click', () => {
          s.close();
          setTimeout(() => { startDownload(t); }, 140);
        });
      },
    });
  };

  /* ─────────────────── music video player ─────────────────────── */
  const videoCache = {};
  const noHlsUntil = {};
  const VIDEO_START_H = 360;            // first-paint quality: start fast
  const VIDEO_TTL = 25 * 60 * 1000;
  const VIDEO_FAIL_TTL = 4 * 60 * 1000;
  /* v2.7.2: start at 360p and keep it — the silent HD swap opened a second
     decoder 1.5s in and stuttered the first playback. HD only after 9s idle-buffer. */
  const VIDEO_UPGRADE_DELAY = 9000;

  function qualityCapH() {
    try {
      const raw = String(L.pref('quality') || '720').toLowerCase().replace(/[^0-9]/g, '');
      const n = Number(raw) || 720;
      /* v3.3.3: Ultra Pro Max Graphics unlocks 1080p; everyone else stays at 720p */
      if (L.pref('ultraPro')) return 1080;
      /* v2.7: 720p is the ceiling — 4K/1080p options in old settings files are
         clamped down; phones decode 720p smoothly and stay cool. */
      return Math.max(240, Math.min(720, n >= 2160 ? 720 : n));
    } catch (e) { return 720; }
  }
  function videoNetCap() {
    const prefH = qualityCapH();
    let net = 1080;
    try {
      if (typeof window.__videoNetTier === 'function') net = Math.max(240, Number(window.__videoNetTier().maxH) || 720);
    } catch (e) { net = 720; }
    if (L.pref('ultraPro')) net = Math.max(net, 1080);
    /* v2.0: optimisation modes (Smooth / Extreme / battery) never cap video —
       only Data Saver turns video off entirely. */
    return Math.max(240, Math.min(prefH, net));
  }

  /* Start every video at VIDEO_START_H (360p) so the first frame appears
     quickly, then silently upgrade to the live network tier. Callers can
     pass a numeric ceiling or { maxH, fresh }. */
  const vidInflight = {};
  function fetchVideo(t, maxHOrOpts) {
    const o = (typeof maxHOrOpts === 'number') ? { maxH: maxHOrOpts } : (maxHOrOpts || {});
    if (o.fresh || L.pref('dataSaver')) return fetchVideoInner(t, o);
    if (!t || !t.video_id || !isStreamable(t)) return Promise.resolve(null);
    let alt = null;
    try { alt = (window.L && L.altVideo) ? L.altVideo(t.video_id) : null; } catch (e) {}
    const key = ((alt && alt.id) ? String(alt.id) : String(t.video_id)) + '|' + (Number(o.maxH) || VIDEO_START_H);
    if (vidInflight[key]) return vidInflight[key];
    const p = fetchVideoInner(t, o);
    vidInflight[key] = p;
    const clear = () => { if (vidInflight[key] === p) delete vidInflight[key]; };
    try { p.then(clear, clear); } catch (e) { clear(); }
    return p;
  }
  /* v2.8.3: no-video fallback — when the track's own YouTube id has no
     playable video/stream, search YouTube videos for "title artist", score the
     candidates against the track and play the best matching upload. */
  const FB_STOP = new Set(['the', 'and', 'for', 'with', 'feat', 'ft', 'official', 'video', 'music', 'lyrics', 'lyric', 'audio', 'song', 'full', 'hd', 'mv', 'from', 'this', 'that', 'remix', 'version']);
  function fbNorm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function fbTokens(s) { return fbNorm(s).split(' ').filter((w) => w.length > 1 && !FB_STOP.has(w)); }
  function fbScore(t, row) {
    const tt = fbNorm(t.title), ta = fbNorm(t.artist);
    const rt = fbNorm(row.title), ra = fbNorm(row.channel || row.author || row.artist || '');
    const ttok = fbTokens(t.title).filter((w) => w.length > 2);
    let hit = 0; ttok.forEach((w) => { if (rt.indexOf(w) >= 0) hit++; });
    const cov = ttok.length ? hit / ttok.length : 0;
    let sc = cov * 60;
    if (tt && rt.indexOf(tt) >= 0) sc += 18;
    const atok = fbTokens(t.artist).filter((w) => w.length > 2);
    let ahit = 0; atok.forEach((w) => { if (ra.indexOf(w) >= 0 || rt.indexOf(w) >= 0) ahit++; });
    if (atok.length) sc += (ahit / atok.length) * 22;
    if (/\bofficial\b/.test(rt) || /\bofficial\b/.test(ra)) sc += 6;
    if (/\b(lyrics?|audio|slowed|reverb|sped\s*up|nightcore|8d|cover|karaoke|instrumental|reaction|live)\b/.test(rt) && !/\b(live)\b/.test(tt)) sc -= 9;
    if (/\b(topic)\b/.test(ra)) sc += 4;
    return sc;
  }
  async function findFallbackVideo(t, exclude) {
    if (!t || !t.title) return null;
    const skip = new Set([String(t.video_id || '')].concat(exclude || []));
    const queries = [String(t.title + ' ' + (t.artist || '')).trim(), String(t.title + ' song video').trim()];
    const seen = {};
    const cands = [];
    for (const q of queries) {
      let r = null;
      try { r = await API.get('/api/search', { q, scope: 'videos', limit: 12 }, { timeout: 18000 }); } catch (e) { r = null; }
      const rows = (r && (r.tracks || r.videos || r.results || r.items)) || (Array.isArray(r) ? r : []);
      if (!Array.isArray(rows)) continue;
      for (const row of rows.slice(0, 25)) {
        const id = String((row && (row.video_id || row.videoId || row.id)) || '').trim();
        if (!id || skip.has(id) || seen[id]) continue;
        if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) continue;
        seen[id] = true;
        cands.push({
          id, title: String(row.title || t.title || ''), author: String(row.channel || row.author || row.artist || ''),
          thumb: String(row.thumbnail || row.thumb || row.artworkUrl || ''),
          score: fbScore(t, row),
        });
      }
      if (cands.length && Math.max.apply(null, cands.map((c) => c.score)) >= 55) break;
    }
    if (!cands.length) return null;
    cands.sort((a, b) => b.score - a.score);
    const best = cands[0];
    return best.score >= 22 ? best : null;
  }
  async function resolveFallbackVideo(t, o, prevAlt) {
    if (!t || o.noFallback || o.fbTried) return null;
    const exclude = [];
    if (prevAlt && prevAlt.id) exclude.push(String(prevAlt.id));
    (Array.isArray(t._fbBad) ? t._fbBad : []).forEach((id) => exclude.push(String(id)));
    if (prevAlt && prevAlt.auto && prevAlt.id) {
      /* the earlier auto pick could not play here — remember it so it is not chosen again */
      t._fbBad = (Array.isArray(t._fbBad) ? t._fbBad : []).concat(String(prevAlt.id)).slice(-4);
    }
    let pick = null;
    try { pick = await findFallbackVideo(t, exclude); } catch (e) { pick = null; }
    if (!pick || !pick.id) return null;
    try { if (window.L && L.setAltVideo) L.setAltVideo(t.video_id, pick); } catch (e) {}
    let entry = null;
    try {
      entry = await fetchVideoInner(t, Object.assign({}, o, { noFallback: true, fbTried: true, fresh: true, mv: pick.id }));
    } catch (e) { entry = null; }
    if (entry && entry.url) return entry;
    /* picked upload was itself unplayable — clear the auto-pick so manual choice still works */
    try { if (window.L && L.setAltVideo) L.setAltVideo(t.video_id, null); } catch (e) {}
    return null;
  }
  async function fetchVideoInner(t, maxHOrOpts) {
    const o = (typeof maxHOrOpts === 'number') ? { maxH: maxHOrOpts } : (maxHOrOpts || {});
    if (L.pref('dataSaver')) return null;
    if (!t || !t.video_id || !isStreamable(t)) return null;
    const fresh = !!o.fresh;
    const cap = Math.max(160, Number(o.maxH) || VIDEO_START_H);
    const lowReq = cap <= VIDEO_START_H + 40;
    /* v1.6 Audio→Video picker: a listener-chosen video for this song wins. */
    let alt = null;
    try { alt = (window.L && L.altVideo) ? L.altVideo(t.video_id) : null; } catch (e) {}
    const vid = (alt && alt.id) ? String(alt.id) : t.video_id;
    const bucket = videoCache[vid] || (videoCache[vid] = {});
    if (!fresh) {
      if (bucket.artFallback && !bucket.low && Date.now() - bucket.at < VIDEO_FAIL_TTL) return null;
      if (lowReq && bucket.low && Date.now() - bucket.low.at < VIDEO_TTL) return bucket.low;
      if (bucket.hi && Date.now() - bucket.hi.at < VIDEO_TTL && (Number(bucket.hi.requested) || 0) >= cap) return bucket.hi;
    }

    const until = noHlsUntil[vid] || 0;
    const hls = NATIVE_MP4 ? false : !(until && Date.now() < until);
    /* The silent quality upgrade reuses whatever the fast 360p pass settled
       on (official MV id or the song's own fallback stream) so it never pays
       for the official-video search a second time. */
    const hint = bucket.low || bucket.hi;
    let r;
    try {
      const q = {
        id: vid, title: t.title || '', artist: t.artist || '',
        duration_sec: Math.round(Number(t.duration_sec) || 0),
        fresh: fresh ? 1 : 0, hls: hls ? 1 : 0, maxH: cap,
      };
      if (fresh) q.mvfresh = 1;                 // v2.0: refresh a stale MV match too
      if (!fresh && !lowReq && hint && hint.videoId) {
        /* v2.8.5: a fast-pass result that is the song's own OMV/UGC upload is
           not a last-resort fallback — let the upgrade pass still look for an
           official MV; only true artwork fallbacks skip the MV search. */
        const ownReal = hint.fallback && hint.videoId === vid && /^(OMV|UGC)$/i.test(String(hint.sourceType || ''));
        if (hint.fallback && !ownReal) q.fallback = 1;
        else if (hint.videoId !== vid) { q.mv = hint.videoId; q.mvsrc = hint.sourceType || ''; }
      }
      if (o.mv) { q.mv = String(o.mv); q.mvsrc = 'search'; q.fallback = 1; }
      /* v2.0: mobile networks need more than 18s for the fresh MV search + resolve */
      r = await API.get('/api/video', q, { timeout: 26000 });
    } catch (e) { r = null; }
    if (!r || r.error || !r.url) {
      /* v2.8.3: no direct stream for this id — AI/search picks a matching video */
      if (!o.noFallback && !t._fbTried) {
        const fb = await resolveFallbackVideo(t, o, alt);
        if (fb && fb.url) return fb;
      }
      if (r && r.artFallback) { bucket.artFallback = true; bucket.at = Date.now(); }
      return null;
    }
    const entry = {
      url: r.url, mime: r.mime || '', hls: !!r.hls, videoOnly: !!r.videoOnly, itag: r.itag || 0,
      width: r.width || 0, height: r.height || 0, title: r.title || '', author: r.author || '',
      videoId: r.videoId || vid, sourceType: r.sourceType || '', fallback: !!r.fallback, requested: cap, at: Date.now(),
    };
    if (lowReq) bucket.low = entry; else bucket.hi = entry;
    bucket.artFallback = false;
    return entry;
  }
  /* Some WebViews cannot play HLS: switch this song to the relayed MP4. */
  function chosenVid(t) {
    try {
      const alt = (window.L && L.altVideo && t && t.video_id) ? L.altVideo(t.video_id) : null;
      if (alt && alt.id) return String(alt.id);
    } catch (e) {}
    return String((t && t.video_id) || '');
  }
  function retryVideoMp4(t) {
    if (!t || !t.video_id) return Promise.resolve(null);
    const ck = chosenVid(t);
    noHlsUntil[ck] = Date.now() + 30 * 60 * 1000;
    const b = videoCache[ck];
    if (b) { delete b.low; delete b.hi; delete b.artFallback; }
    return fetchVideo(t, { fresh: true, maxH: VIDEO_START_H });
  }

  /* ── inline music video in Now Playing ──────────────────────────
     The song stays the single source of truth: the player owns audio
     and controls, while a muted, controls-less <video> in the stage
     follows play / pause / seek. Video starts at 360p for an instant
     first frame and silently upgrades to the live network tier. */
  const vidState = {
    active: false, token: 0, trackId: null, box: null, video: null, info: null,
    parked: null,
    retriedMp4: false, retriedFresh: false, failed: false, loading: false, started: false,
    watchdog: 0, hooked: false, preferId: null, upgradeTimer: 0, upgradeToken: 0,
    upgraded: false, upgrading: false, morph: null,
  };
  function currentAudioRate() {
    const a = window.AudioEngine && AudioEngine.el;
    const r = a && Number(a.playbackRate);
    return r && isFinite(r) && r > 0 ? r : 1;
  }
  function npRoot() { return document.querySelector('.np'); }
  function stageEl() { return document.querySelector('.np .np-stage'); }
  function clearWatchdog() { if (vidState.watchdog) { clearTimeout(vidState.watchdog); vidState.watchdog = 0; } }
  function alwaysVideoOn() {
    try { return !!(L.pref('alwaysVideo') && !L.pref('dataSaver') && !L.pref('extreme')); } catch (e) { return false; }
  }
  function wantsVideo() {
    try {
      if (typeof Player === 'undefined' || !Player.current) return false;
      if (L.pref('ultraPro') && isStreamable(Player.current)) return true;
      if (vidState.preferId && Player.current.video_id === vidState.preferId) return true;
      /* v1.5.6 always-on video: opening the player engages the video stage
         for a streamable song; data saver and local tracks stay on artwork */
      return alwaysVideoOn() && isStreamable(Player.current);
    } catch (e) { return false; }
  }
  function emitVideoEvent() {
    try {
      window.dispatchEvent(new CustomEvent('moetify:video', { detail: { active: !!vidState.active, loading: !!vidState.loading, failed: !!vidState.failed, started: !!vidState.started } }));
    } catch (e) {}
  }
  function reflectUi() {
    const np = npRoot();
    const mode = !!vidState.active;
    const ready = !!(mode && vidState.started);
    if (np) {
      np.classList.toggle('video-mode', mode);
      np.classList.toggle('video-ready', ready);
      np.classList.toggle('video-loading', !!(mode && vidState.loading));
      np.classList.toggle('video-failed', !!(mode && vidState.failed));
      np.classList.remove('video-finding');
    }
    emitVideoEvent();
  }
  function removePill() {
    const arr = document.querySelectorAll('[data-np-vid-pill]');
    for (let i = 0; i < arr.length; i++) { try { arr[i].remove(); } catch (e) {} }
  }
  function videoMotionOk() {
    /* v2.0: performance modes no longer gate video visuals — only the OS
       reduce-motion preference skips the decorative art→video morph. */
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      return true;
    } catch (e) { return true; }
  }
  function clearVideoMorph() {
    const m = vidState.morph;
    vidState.morph = null;
    if (m) {
      m.cancelled = true;
      try { m.a1.cancel(); } catch (e) {}
      try { m.a2.cancel(); } catch (e) {}
    }
    const np = npRoot();
    if (np) { try { np.classList.remove('video-morphing'); } catch (e) {} }
  }
  /* The square cover morphs into the 16:9 video frame using only transforms:
     the art box scales to the video box while the <img> counter-scales on Y so
     the picture is cropped (not squashed) as the frame flattens to widescreen. */
  function morphArtToVideo(box, v, token, onDone) {
    const np = npRoot();
    const wrap = np && np.querySelector('.np-art-wrap');
    const art = wrap && wrap.querySelector('.np-art');
    const img = art && art.querySelector('img');
    let called = false;
    const finish = () => {
      if (called) return;
      called = true;
      if (vidState.token !== token) return;
      /* hand over in the same paint: video is already at full opacity under
         the landed cover, so clearing the morph reveals it without a gap */
      try {
        np.classList.add('video-reveal');
        requestAnimationFrame(() => requestAnimationFrame(() => { try { np.classList.remove('video-reveal'); } catch (e) {} }));
      } catch (e) {}
      onDone();
    };
    if (!np || !wrap || !art || !img || !videoMotionOk()) { finish(); return; }
    let ar, vr;
    try { ar = wrap.getBoundingClientRect(); vr = v.getBoundingClientRect(); } catch (e) {}
    if (!ar || !vr || !(ar.width > 24 && ar.height > 24 && vr.width > 24 && vr.height > 12)) { finish(); return; }
    const sx = vr.width / ar.width, sy = vr.height / ar.height;
    const dx = (vr.left + vr.width / 2) - (ar.left + ar.width / 2);
    const dy = (vr.top + vr.height / 2) - (ar.top + ar.height / 2);
    const imgY = Math.max(1, sx / Math.max(0.1, sy));
    const D = 220, EASE = 'cubic-bezier(.22, .8, .26, 1)';
    clearVideoMorph();
    let a1 = null, a2 = null;
    try {
      np.classList.add('video-morphing');
      a1 = art.animate([
        { transform: 'translate3d(0,0,0) scale(1,1)' },
        { transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})` },
      ], { duration: D, easing: EASE, fill: 'forwards' });
      a2 = img.animate([
        { transform: 'scale(1,1)' },
        { transform: `scale(1, ${imgY.toFixed(4)})` },
      ], { duration: D, easing: EASE, fill: 'forwards' });
    } catch (e) {
      clearVideoMorph(); finish(); return;
    }
    const m = { a1, a2, cancelled: false, timer: 0 };
    vidState.morph = m;
    const end = () => {
      if (m.cancelled || m.done) return;
      m.done = true;
      clearTimeout(m.timer);
      if (vidState.morph === m) clearVideoMorph();
      finish();
    };
    m.timer = setTimeout(end, D + 80);
    try { a1.finished.then(end, () => {}); } catch (e) { end(); }
  }
  function disposeBox(box, video) {
    if (video) {
      try { video.pause(); } catch (e) {}
      try { video.removeAttribute('src'); video.load(); } catch (e) {}
    }
    if (box && box.parentNode) { try { box.parentNode.removeChild(box); } catch (e) {} }
  }
  function disposeParked() {
    const p = vidState.parked;
    vidState.parked = null;
    if (p) disposeBox(p.box, p.video);
  }
  /* Park the current video box off-DOM with its src and buffer intact so the
     next Now Playing open resumes the same stream instead of fetching and
     reloading from zero. */
  function parkVideoBox(ok) {
    clearVideoMorph();
    const np = npRoot();
    if (np) { try { np.classList.remove('video-reveal'); } catch (e) {} }
    const b = vidState.box, v = vidState.video, info = vidState.info, tid = vidState.trackId;
    const arr = document.querySelectorAll('.np .np-vid');
    for (let i = 0; i < arr.length; i++) {
      const ob = arr[i];
      if (ob === b) continue;
      const ov = ob.querySelector('video');
      disposeBox(ob, ov);
    }
    disposeParked();
    if (ok && b && v && info && tid && !v.error) {
      try { v.pause(); } catch (e) {}
      try { if (b.parentNode) b.parentNode.removeChild(b); } catch (e) {}
      let altKey = '';
      try { const av = (window.L && L.altVideo) ? L.altVideo(tid) : null; altKey = av && av.id ? String(av.id) : ''; } catch (e) {}
      vidState.parked = { box: b, video: v, info, trackId: tid, altKey };
    } else {
      disposeBox(b, v);
    }
    vidState.box = null; vidState.video = null; vidState.info = null;
    vidState.started = false; vidState.upgrading = false;
  }
  function resumeParkedVideo(track, p) {
    const stage = stageEl();
    if (!stage || !p.video || p.video.error || p.video.readyState < 1) { disposeParked(); return false; }
    const token = ++vidState.token;
    clearTimeout(vidState.upgradeTimer); vidState.upgradeTimer = 0; vidState.upgradeToken++;
    clearWatchdog();
    vidState.parked = null;
    vidState.trackId = p.trackId;
    vidState.box = p.box; vidState.video = p.video; vidState.info = p.info;
    vidState.active = true; vidState.failed = false; vidState.loading = false;
    vidState.started = true; vidState.upgraded = true; vidState.upgrading = false;
    vidState.retriedMp4 = false; vidState.retriedFresh = false;
    vidState.preferId = track.video_id;
    const box = p.box, v = p.video;
    box.classList.remove('leaving', 'pending');
    box.classList.add('ready');
    if (box.parentNode !== stage) stage.appendChild(box);
    v.addEventListener('error', () => {
      if (vidState.token === token && vidState.video === v) handleVideoFailure(token, 'error', v);
    });
    removePill();
    reflectUi();
    syncVideoPlayback(true);
    return true;
  }
  function removeVideoBox() {
    disposeParked();
    clearVideoMorph();
    const np = npRoot();
    if (np) { try { np.classList.remove('video-reveal'); } catch (e) {} }
    const b = vidState.box, v = vidState.video;
    disposeBox(b, v);
    const arr = document.querySelectorAll('.np .np-vid');
    for (let i = 0; i < arr.length; i++) { if (arr[i] !== b) { const ov = arr[i].querySelector('video'); disposeBox(arr[i], ov); } }
    vidState.box = null; vidState.video = null; vidState.info = null;
    vidState.started = false; vidState.upgrading = false;
  }
  function trimOldBoxes(keep) {
    const arr = document.querySelectorAll('.np .np-vid');
    for (let i = 0; i < arr.length; i++) {
      const b = arr[i];
      if (b === keep || b.classList.contains('upgrading')) continue;
      if (!b.classList.contains('leaving')) {
        b.classList.add('leaving');
        (function (old) { setTimeout(() => { if (old && old.parentNode) { try { old.parentNode.removeChild(old); } catch (e) {} const ov = old.querySelector('video'); if (ov) { try { ov.pause(); ov.removeAttribute('src'); ov.load(); } catch (e) {} } } }, 340); })(b);
      }
    }
  }
  let seekUntil = 0, seekTo = 0;
  function syncVideoPlayback(force) {
    const v = vidState.video;
    if (!v || !vidState.info || !vidState.active || vidState.failed) return;
    try {
      const rate = currentAudioRate();
      if (v.playbackRate !== rate) v.playbackRate = rate;
    } catch (e) {}
    const pos = Math.max(0, Number(Player.pos) || 0);
    const ready = v.readyState >= 2;
    const now = Date.now();
    if (ready && !v.seeking) {
      const vd = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const clampT = (t) => vd ? Math.max(0, Math.min(t, vd - 0.12)) : t;
      if (now < seekUntil) {
        /* explicit seek: land on the target once, then let playback run */
        if (Math.abs(v.currentTime - seekTo) > 0.45) { try { v.currentTime = clampT(seekTo); } catch (e) {} }
      } else {
        const drift = Math.abs(v.currentTime - pos);
        const limit = force ? 0.45 : 1.25;
        if (drift > limit) { try { v.currentTime = clampT(pos); } catch (e) {} }
      }
    }
    const wantPlay = !!(Player.playing && !Player.loading && !Player.buffering) && !document.hidden;
    if (wantPlay) {
      if (v.paused && v.readyState >= 1) {
        try {
          const p = v.play();
          if (p && p.catch) p.catch(() => { /* autoplay gate: retry muted, sound is the audio engine's job */ try { v.muted = true; v.play().catch(() => {}); } catch (e2) {} });
        } catch (e) {}
      }
    } else if (!v.paused) {
      try { v.pause(); } catch (e) {}
    }
  }
  function armWatchdog(ms, kind) {
    clearWatchdog();
    const token = vidState.token;
    vidState.watchdog = setTimeout(() => {
      vidState.watchdog = 0;
      if (token !== vidState.token || !vidState.active) return;
      if (kind === 'stall' && vidState.video && vidState.info) {
        const v = vidState.video;
        try { v.currentTime = Math.max(0, Number(Player.pos) || 0); } catch (e) {}
        if (Player.playing) { try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
      }
      handleVideoFailure(token, kind);
    }, ms);
  }
  function failVideo(msg, token) {
    if (token != null && token !== vidState.token) return;
    clearWatchdog();
    clearTimeout(vidState.upgradeTimer); vidState.upgradeTimer = 0; vidState.upgradeToken++;
    vidState.loading = false;
    vidState.failed = true;
    vidState.upgrading = false;
    /* v1.6: when the video is unavailable or has ended early, drop straight
       back to audio-only artwork with the song still playing - never a black
       screen. The player stays the source of truth. */
    vidState.active = false;
    vidState.preferId = null;
    removeVideoBox();
    removePill();
    try {
      const np = npRoot();
      if (np) np.classList.remove('video-reveal', 'video-loading');
      if (window.Player && Player.playing) { /* audio untouched, keeps playing */ }
    } catch (e) {}
    reflectUi();
    try { window.dispatchEvent(new CustomEvent('moetify:video', { detail: { failed: true } })); } catch (e) {}
  }
  function handleVideoFailure(token, kind, failedVideo) {
    if (token !== vidState.token) return;
    if (failedVideo && vidState.video && vidState.video !== failedVideo) return; // stale box
    clearWatchdog();
    clearTimeout(vidState.upgradeTimer); vidState.upgradeTimer = 0; vidState.upgradeToken++;
    const t = Player.current;
    const info = vidState.info;
    const tid = vidState.trackId;
    if (!t || !tid) { failVideo('Music video unavailable - showing song picture', token); return; }
    /* HLS failed on this WebView: retry once with the relayed MP4 stream. */
    if (info && info.hls && !vidState.retriedMp4) {
      vidState.retriedMp4 = true;
      const ck = chosenVid(t);
      noHlsUntil[ck] = Date.now() + 30 * 60 * 1000;
      delete videoCache[ck];
      const my = ++vidState.token;
      removeVideoBox();
      vidState.loading = true; vidState.failed = false; vidState.started = false;
      reflectUi();
      fetchVideo(t, { maxH: VIDEO_START_H }).then((ni) => {
        if (vidState.token !== my) return;
        if (!ni || !ni.url || ni.hls) { failVideo('Music video unavailable - showing song picture', my); return; }
        mountVideoEl(t, ni, my);
      }).catch(() => { if (vidState.token === my) failVideo('Music video unavailable - showing song picture', my); });
      return;
    }
    /* expired signed URL / one-off network blip: one fresh low-res resolve */
    if (!vidState.retriedFresh) {
      vidState.retriedFresh = true;
      const my = ++vidState.token;
      removeVideoBox();
      vidState.loading = true; vidState.failed = false; vidState.started = false;
      reflectUi();
      fetchVideo(t, { maxH: VIDEO_START_H, fresh: true }).then((ni) => {
        if (vidState.token !== my) return;
        if (!ni || !ni.url) { failVideo('Music video unavailable - showing song picture', my); return; }
        mountVideoEl(t, ni, my);
      }).catch(() => { if (vidState.token === my) failVideo('Music video unavailable - showing song picture', my); });
      return;
    }
    failVideo('Music video unavailable - showing song picture', token);
  }

  function mountVideoEl(track, info, token, upgrade) {
    if (!upgrade) disposeParked();
    const stage = stageEl();
    if (!stage) { if (!upgrade) failVideo('Music video unavailable - showing song picture', token); return; }
    const up = upgrade ? { id: ++vidState.upgradeToken } : null;
    const prevBox = vidState.box;
    const box = document.createElement('div');
    box.className = 'np-vid pending' + (up ? ' upgrading' : '');
    box.setAttribute('data-np-vid', '');
    const v = document.createElement('video');
    v.className = 'np-vid-el';
    v.muted = true; v.defaultMuted = true; v.setAttribute('muted', '');
    v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.setAttribute('x5-playsinline', '');
    v.preload = 'auto';
    v.controls = false;
    v.disablePictureInPicture = true; v.setAttribute('disablepictureinpicture', '');
    v.disableRemotePlayback = true; v.setAttribute('disableremoteplayback', '');
    v.setAttribute('tabindex', '-1');
    v.setAttribute('aria-hidden', 'true');
    box.appendChild(v);
    if (prevBox && prevBox.parentNode === stage) stage.insertBefore(box, prevBox.nextSibling);
    else stage.appendChild(box);
    if (!up) {
      vidState.box = box; vidState.video = v; vidState.info = info; vidState.loading = true;
      vidState.upgrading = false;
      if (prevBox && prevBox !== box) disposeBox(prevBox, prevBox.querySelector('video'));
    } else {
      vidState.upgrading = true;
    }
    vidState.failed = false;
    if (!up) reflectUi();

    let started = false, committed = !up, commitQueued = false, upKill = 0;
    const live = () => {
      if (vidState.token !== token || !vidState.active) return false;
      if (vidState.video === v) return true;
      return !!(up && committed === false && vidState.upgradeToken === up.id);
    };
    const wakeVideo = () => {
      if (!live() || vidState.video !== v) return;
      syncVideoPlayback(true);
    };
    /* upgrade boxes stay invisible while they buffer and run muted right
       under the playing 360p stream, so the swap is a single fade of the old
       box with no pause, no spinner and no blank frame */
    const runUpgrade = () => {
      if (!up || committed || !live()) return;
      try {
        const pos = Number(Player.pos) || 0;
        const vd = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        if (vidState.video === v || v.currentTime < 0.05) {
          if (pos > 0.35) v.currentTime = vd ? Math.max(0, Math.min(pos, vd - 0.15)) : pos;
        }
      } catch (e) {}
      try { v.playbackRate = currentAudioRate(); } catch (e) {}
      if (!Player.playing) return;
      try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
    };
    const abortUpgrade = () => {
      if (upKill) { clearTimeout(upKill); upKill = 0; }
      if (up && vidState.video !== v) {
        if (vidState.upgradeToken === up.id) vidState.upgradeToken = 0;
        vidState.upgrading = false;
        disposeBox(box, v);
      }
    };
    if (up) {
      upKill = setTimeout(() => { if (live() && vidState.video !== v) abortUpgrade(); }, 20000);
    }
    v.addEventListener('loadedmetadata', () => {
      if (!live()) return;
      try {
        const pos = Number(Player.pos) || 0;
        const vd = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        if (pos > 0.35) v.currentTime = vd ? Math.max(0, Math.min(pos, vd - 0.15)) : pos;
        const rate = currentAudioRate();
        if (rate !== 1) v.playbackRate = rate;
      } catch (e) {}
      if (!up) armWatchdog(22000, 'start');
      wakeVideo();
    }, { once: true });
    v.addEventListener('loadeddata', () => { if (up) runUpgrade(); else wakeVideo(); });
    v.addEventListener('canplay', () => { if (up) runUpgrade(); else wakeVideo(); });
    let frameQueued = false, frameTimer = 0;
    const revealFirstFrame = () => {
      if (!live() || started) return;
      clearTimeout(frameTimer);
      started = true;
      vidState.started = true;
      vidState.loading = false;
      box.classList.remove('pending');
      box.classList.add('ready');
      if (!up) {
        /* hold the video at opacity 0 until the cover has morphed into its
           widescreen frame, then reveal the already-playing video */
        morphArtToVideo(box, v, token, () => {
          trimOldBoxes(box);
          reflectUi();
          if (!vidState.upgraded && !vidState.upgradeTimer) scheduleUpgrade(track, info, token);
        });
        return;
      }
      trimOldBoxes(box);
      reflectUi();
      if (!vidState.upgraded && !vidState.upgradeTimer) scheduleUpgrade(track, info, token);
    };
    v.addEventListener('playing', () => {
      if (!live()) return;
      clearWatchdog(); removePill();
      if (up && !committed) {
        /* v2.8.3: never swap on 'playing' alone — the higher-res stream is
           still black until its first frame is decoded. Commit only after a
           real frame is presented, then cross-fade old → new so the YouTube
           black/grey placeholder never flashes during the quality switch. */
        if (commitQueued) return;
        commitQueued = true;
        let done = false;
        const commitUpgrade = () => {
          if (done || committed || !live()) return;
          done = true;
          committed = true;
          if (upKill) { clearTimeout(upKill); upKill = 0; }
          const oldBox = prevBox && prevBox !== box ? prevBox : null;
          const oldVid = oldBox ? oldBox.querySelector('video') : null;
          try {
            const pos0 = Number(Player.pos) || 0;
            const vd0 = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
            if (v.currentTime < 0.05 && pos0 > 0.05) v.currentTime = vd0 ? Math.max(0, Math.min(pos0, vd0 - 0.15)) : pos0;
            v.playbackRate = currentAudioRate();
            if (Player.playing) { const pp = v.play(); if (pp && pp.catch) pp.catch(() => {}); }
          } catch (e) {}
          vidState.box = box; vidState.video = v; vidState.info = info;
          vidState.upgradeToken = 0; vidState.upgrading = false; vidState.upgraded = true;
          box.classList.remove('pending'); box.classList.add('ready');
          if (oldBox) {
            oldBox.classList.add('leaving');
            setTimeout(() => { disposeBox(oldBox, oldVid); }, 460);
          }
          started = true; vidState.started = true; vidState.loading = false;
          reflectUi();
        };
        if (typeof v.requestVideoFrameCallback === 'function') {
          let capT = 0;
          try {
            v.requestVideoFrameCallback(() => { if (capT) clearTimeout(capT); commitUpgrade(); });
            capT = setTimeout(() => { if (!done && live() && v.readyState >= 2) commitUpgrade(); }, 260);
            return;
          } catch (e) { try { clearTimeout(capT); } catch (e2) {} }
        }
        if (v.readyState >= 3) { commitUpgrade(); return; }
        const onReady = () => { if (live()) { v.removeEventListener('canplay', onReady); commitUpgrade(); } };
        v.addEventListener('canplay', onReady);
        setTimeout(() => { try { v.removeEventListener('canplay', onReady); } catch (e) {} if (!done && live() && v.readyState >= 2) commitUpgrade(); }, 320);
        return;
      }
      if (!started) {
        if (frameQueued) return;
        /* wait for the very first decoded frame (not just 'canplay') so the
           reveal never flashes a blank or poster frame; cap the wait at 160ms */
        if (typeof v.requestVideoFrameCallback === 'function') {
          frameQueued = true;
          try {
            v.requestVideoFrameCallback(() => {
              if (live()) revealFirstFrame();
            });
            frameTimer = setTimeout(() => { if (live() && v.readyState >= 2) revealFirstFrame(); }, 160);
            return;
          } catch (e) { frameQueued = false; }
        }
        revealFirstFrame();
      }
    });
    v.addEventListener('waiting', () => {
      if (vidState.token !== token || vidState.video !== v || !started) return;
      armWatchdog(16000, 'stall');
    });
    v.addEventListener('stalled', () => {
      if (vidState.token !== token || vidState.video !== v || !started || vidState.watchdog) return;
      armWatchdog(16000, 'stall');
    });
    v.addEventListener('error', () => {
      if (up && vidState.video !== v) { abortUpgrade(); return; }
      if (vidState.token !== token || vidState.video !== v) return;
      handleVideoFailure(token, 'error', v);
    });
    /* v1.6: the video can be shorter than the song (or end on a different
       cut). Keep the audio going and switch to audio mode immediately so
       there's no black frame or flicker. */
    /* v3.3.3: when the video reaches its end, replay it from the top on the
       Now Playing stage instead of dropping back to artwork. The audio track
       stays in charge of when the song itself finishes. */
    v.addEventListener('ended', () => {
      if (vidState.video !== v || vidState.token !== token || up) return;
      try {
        v.currentTime = 0;
        const pr = v.play();
        if (pr && pr.catch) pr.catch(() => {});
      } catch (e) { failVideo('Video ended - back to audio', token); }
    });
    v.src = info.url;
    try { v.load(); } catch (e) {}
    /* v2.5.3: fail back to artwork quickly instead of leaving a dark/grey
       loading stage for 22s when a stream is blocked or unreachable */
    /* v2.7.2: back to the v2.1 22s grace — a slow first byte must not drop the
       stage back to artwork mid-load (that was the flash on opening the player). */
    if (!up) armWatchdog(22000, 'load');
    if (vidState.video === v) syncVideoPlayback(true);
  }

  /* After the first (360p) frame is playing, fetch the connection tier and
     swap it in only once it is actually decoding - the low-res stream keeps
     playing underneath, so there is no pause, no spinner and no blank. */
  function scheduleUpgrade(track, info, token) {
    clearTimeout(vidState.upgradeTimer);
    vidState.upgradeTimer = 0;
    if (vidState.upgraded || (info && info.hls) || L.pref('dataSaver')) return;
    const curH = Number(info && info.height) || VIDEO_START_H;
    const target = videoNetCap();
    if (target <= curH + 160) return;
    /* v2.7.0: never compete with startup. Only fetch the HD pass once the
       360p stream has buffered a couple of seconds ahead, so the first
       seconds stay smooth on slow links; defer up to ~12s if still filling. */
    const runCheck = () => {
      vidState.upgradeTimer = 0;
      if (vidState.token !== token || !vidState.active || !vidState.started || vidState.upgraded || vidState.failed) return;
      if (!Player.playing) return;
      const cv = vidState.video;
      if (cv && !cv.error) {
        let ahead = 0;
        try {
          const b = cv.buffered;
          if (b && b.length) ahead = b.end(b.length - 1) - (cv.currentTime || 0);
        } catch (e) {}
        if (ahead < 2 && (vidState.upgradeDefer || 0) < 8) {
          vidState.upgradeDefer = (vidState.upgradeDefer || 0) + 1;
          vidState.upgradeTimer = setTimeout(runCheck, 1500);
          return;
        }
      }
      fetchVideo(track, { maxH: target }).then((hi) => {
        if (vidState.token !== token || !vidState.active || !vidState.started || vidState.upgraded || vidState.failed) return;
        if (!hi || !hi.url || !vidState.info) return;
        if (hi.url === vidState.info.url && (Number(hi.height) || 0) <= curH) return;
        if ((Number(hi.height) || 0) <= curH && !hi.hls && (Number(hi.requested) || 0) <= curH) return;
        mountVideoEl(track, hi, token, { fromH: curH });
      }).catch(() => {});
    };
    vidState.upgradeTimer = setTimeout(runCheck, VIDEO_UPGRADE_DELAY);
  }

  async function startVideoFor(track) {
    clearTimeout(vidState.upgradeTimer); vidState.upgradeTimer = 0; vidState.upgradeToken++;
    if (!track || !isStreamable(track)) {
      const tk = ++vidState.token;
      vidState.trackId = (track && track.video_id) || null;
      vidState.info = null;
      failVideo('No music video for this track - showing artwork', tk);
      return false;
    }
    const parked = vidState.parked;
    let altNow = '';
    try { const av = (window.L && L.altVideo) ? L.altVideo(track.video_id) : null; altNow = av && av.id ? String(av.id) : ''; } catch (e) {}
    if (parked && parked.trackId === track.video_id && String(parked.altKey || '') === altNow) {
      if (resumeParkedVideo(track, parked)) return true;
    } else if (parked) disposeParked();
    const token = ++vidState.token;
    vidState.trackId = track.video_id;
    vidState.retriedMp4 = false;
    vidState.retriedFresh = false;
    vidState.failed = false;
    vidState.loading = true;
    vidState.started = false;
    vidState.upgraded = false;
    vidState.upgrading = false;
    vidState.upgradeDefer = 0;
    clearWatchdog();
    removePill();
    removeVideoBox();
    reflectUi();
    /* v2.8.6: bound the resolve phase. Before this, a slow /api/video plus
       the fallback search could leave the stage on "loading" for 30-60s with
       nothing on screen — the "video never plays" report. After 20s with no
       stream, run the normal failure ladder (fresh resolve → artwork) so the
       stage always resolves to something visible. */
    const resolveWatch = setTimeout(() => {
      if (vidState.token !== token || vidState.started || vidState.info) return;
      handleVideoFailure(token, 'resolve');
    }, 20000);
    let info = await fetchVideo(track, { maxH: VIDEO_START_H });
    if (vidState.token !== token) { clearTimeout(resolveWatch); return false; }
    if (!info || !info.url) {
      info = await fetchVideo(track, { maxH: VIDEO_START_H, fresh: true });
      if (vidState.token !== token) { clearTimeout(resolveWatch); return false; }
    }
    clearTimeout(resolveWatch);
    if (vidState.video && vidState.info) return true;
    if (!info || !info.url) { failVideo('No music video found - showing artwork', token); return false; }
    removePill();
    mountVideoEl(track, info, token);
    return true;
  }
  function ensureVideoHooks() {
    if (vidState.hooked) return;
    vidState.hooked = true;
    if (typeof Player === 'undefined' || !Player.on) return;
    Player.on('track', (ev) => {
      try {
        const pf = (ev && ev.track) || Player.current;
        if (pf && isStreamable(pf) && !L.pref('dataSaver') && !vidState.active) fetchVideo(pf, { maxH: VIDEO_START_H }).catch(() => {});
      } catch (e) {}
      if (!vidState.active) {
        /* always-on video: a new song tapped/advanced while the player is
           open starts its video automatically; songs with no video and data
           saver stay on the artwork stage without touching video state */
        if (alwaysVideoOn()) {
          const nt = (ev && ev.track) || Player.current;
          const open = !!(window.PlayerUI && PlayerUI.npOpen);
          if (open && nt && isStreamable(nt)) startVideoMode();
        }
        return;
      }
      const t = (ev && ev.track) || Player.current;
      if (!t) { stopVideoMode(); return; }
      if (!isStreamable(t)) {
        vidState.preferId = null;
        const tk = ++vidState.token;
        vidState.trackId = t.video_id || null;
        vidState.info = null;
        failVideo('No music video for this track - showing artwork', tk);
        return;
      }
      /* auto-advance / picking another track keeps video mode on the new song */
      vidState.preferId = t.video_id;
      startVideoFor(t);
    });
    Player.on('state', () => { if (vidState.active) syncVideoPlayback(false); });
    Player.on('playing', () => { if (vidState.active) syncVideoPlayback(false); });
    Player.on('time', () => { if (vidState.active) syncVideoPlayback(false); });
    Player.on('seek', (ev) => {
      const to = Math.max(0, Number(ev && ev.pos != null ? ev.pos : Player.pos) || 0);
      seekUntil = Date.now() + 1400; seekTo = to;
      const v = vidState.video;
      if (vidState.active && v && v.readyState >= 1) {
        const vd = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        try { v.currentTime = vd ? Math.max(0, Math.min(to, vd - 0.12)) : to; } catch (e) {}
      }
    });
    /* no video decoding while the app is in the background — audio keeps going */
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (vidState.active || (vidState.parked && vidState.parked.video)) stopVideoMode({ keep: true });
      } else if (alwaysVideoOn() && Player.playing && Player.current && isStreamable(Player.current)
                 && window.PlayerUI && PlayerUI.npOpen) {
        startVideoMode();
      }
    });
  }
  function stopVideoMode(opts) {
    const o = opts || {};
    const canPark = !!(o.keep && vidState.started && !vidState.failed);
    vidState.token++;
    vidState.upgradeToken++;
    clearTimeout(vidState.upgradeTimer); vidState.upgradeTimer = 0;
    vidState.active = false; vidState.failed = false; vidState.loading = false; vidState.started = false;
    vidState.upgraded = false; vidState.upgrading = false;
    if (!o.keep) vidState.preferId = null;
    clearWatchdog();
    if (o.keep) parkVideoBox(canPark); else removeVideoBox();
    removePill();
    reflectUi();
  }
  function startVideoMode(opts) {
    const o = opts || {};
    /* v3.1.3: Extreme Bhikhari phone = audio only, zero video decoding. */
    if (L.pref('extreme')) { try { stopVideoMode(); } catch (e) {} return Promise.resolve(false); }
    if (L.pref('dataSaver')) { UI.toast('Data saver is on - videos are off', 'sad'); return Promise.resolve(false); }
    const t = Player.current;
    if (!t) return Promise.resolve(false);
    ensureVideoHooks();
    vidState.active = true;
    vidState.failed = false;
    vidState.preferId = t.video_id;
    reflectUi();
    if (!isStreamable(t)) {
      const tk = ++vidState.token;
      vidState.trackId = t.video_id || null;
      vidState.info = null;
      failVideo('No music video for this track - showing artwork', tk);
      return Promise.resolve(true);
    }
    return startVideoFor(t).then(() => !!vidState.active && !vidState.failed);
  }
  function toggleVideoMode() {
    if (vidState.active) { stopVideoMode(); return Promise.resolve(false); }
    return startVideoMode();
  }

  /* Compatibility bridge: anything that still calls Sheets.video(t) now
     plays the track inside Now Playing with the inline video stage. */
  Sheets.video = function (t) {
    if (!t) return;
    if (!isStreamable(t)) { UI.toast('Music video is not available for this track', 'sad'); return; }
    const cur = Player.current;
    if (cur && cur.video_id === t.video_id) {
      if (window.PlayerUI && PlayerUI.openNp) PlayerUI.openNp();
      startVideoMode();
      return;
    }
    if (window.Actions && Actions.playTrackNow) Actions.playTrackNow(t);
    setTimeout(() => {
      if (window.PlayerUI && PlayerUI.openNp) PlayerUI.openNp();
      startVideoMode();
    }, 300);
  };

  /* ── song volume fader ─────────────────────────────────────── */
  Sheets.trackVolume = function (t) {

    if (!t || !t.video_id) return;
    const vid = t.video_id;
    const pct = () => Math.round((Player.trackVolume ? Player.trackVolume(vid) : 1) * 100);
    let unmuteTo = pct() > 0 ? pct() : 100;
    const html = `
      <div class="ctx-track"><div class="art">${U.artUrl(t.thumbnail, 200) ? `<img src="${esc(U.artUrl(t.thumbnail, 200))}" alt="" onerror="this.style.opacity='0'">` : ''}</div>
        <div style="flex:1;min-width:0"><div class="tt ellip">${esc(t.title || 'Unknown')}</div><div class="ts ellip">${esc(t.artist || '')}</div></div></div>
      <div class="tv-wrap">
        <div class="tv-head"><span>${ico('volume', 18)} Song volume</span><b data-tv-val>${pct()}%</b></div>
        <input class="slider tv-slider" type="range" min="0" max="100" step="1" value="${pct()}" style="--val:${pct()}%" data-tv-slider aria-label="Volume for this song">
        <div class="tv-scale"><span>Mute</span><span>Full</span></div>
        <div class="dl-note">${ico('sparkle', 12)} This fader belongs to <b>${esc(t.title || 'this song')}</b> only. The main volume in Now Playing is shared by every song — this song-only trim sits on top of it and leaves other tracks untouched.</div>
        <div style="display:flex;gap:8px;margin-top:12px">
          <button class="btn btn-glass btn-sm" data-tv-mute>${ico('volumeOff', 15)} Mute</button>
          <button class="btn btn-glass btn-sm" data-tv-reset>${ico('update', 15)} Reset to 100%</button>
        </div>
      </div>`;
    let offTv = () => {};
    UI.sheet({
      title: 'Song volume', sub: t.title || 'Per-song fader', html,
      onMount(s) {
        const sl = s.body.querySelector('[data-tv-slider]');
        const val = s.body.querySelector('[data-tv-val]');
        const mute = s.body.querySelector('[data-tv-mute]');
        const paint = (v) => {
          sl.value = String(v);
          sl.style.setProperty('--val', v + '%');
          val.textContent = v + '%';
          mute.classList.toggle('on', v === 0);
          mute.innerHTML = v === 0 ? `${ico('volume', 15)} Unmute` : `${ico('volumeOff', 15)} Mute`;
        };
        sl.addEventListener('input', () => {
          const v = Math.max(0, Math.min(100, Number(sl.value) || 0));
          if (v > 0) unmuteTo = v;
          Player.setTrackVolume(vid, v / 100);
          paint(v);
        });
        mute.addEventListener('click', () => {
          const cur = Number(sl.value) || 0;
          const v = cur === 0 ? (unmuteTo || 100) : 0;
          Player.setTrackVolume(vid, v / 100);
          paint(v);
          U.haptic(7);
          if (v > 0) UI.shine(mute);
        });
        s.body.querySelector('[data-tv-reset]').addEventListener('click', () => {
          Player.setTrackVolume(vid, 1);
          unmuteTo = 100;
          paint(100);
          UI.toast('Song volume reset to 100%', 'check');
        });
        /* keep the sheet truthful if the same song updates elsewhere */
        offTv = Player.on('trackvol', (d) => { if (d && d.id === vid) { const v = Math.round(d.v * 100); paint(v); if (v > 0) unmuteTo = v; } });
      },
      onClose() { try { offTv(); } catch (e) {} },
    });
  };

  /* ═══════════════════════ Spotify import ═══════════════════════ */
  /* ══════════════════════════════════════════════════════════════════
     v3.0.0 · Connect your Spotify — background importer
     Takes every playlist link the listener pastes, imports each one as a
     MOETIFY playlist (name, picture, tracks, missing-song list) while the
     current song keeps playing. A slim loading bar rides above the mini
     player; tapping it opens the missing-song resolver (auto / manual).
     ══════════════════════════════════════════════════════════════════ */
  const SP_BG_KEY = 'moetify.spotify.bg.v1';
  const SP_MAX_LINKS = 60;
  /* v3.1.3: no artificial 300-song ceiling — background import takes every
     track Spotify returns (the reader pages up to 5000). */
  const SP_IMPORT_MAX = 5000;
  let spBg = null;
  function spParseLinks(text) {
    const out = [], seen = {};
    String(text || '').split(/[\s,;]+/).forEach((tok) => {
      const raw = tok.trim().replace(/^["'<(]+|[">)]+$/g, '');
      if (!raw) return;
      /* v3.1.2: bare 22-char playlist ids are accepted alongside full links */
      let id = '';
      const m = raw.match(/playlist[\/:]([A-Za-z0-9]{22})/);
      if (m) id = m[1];
      else if (/^[A-Za-z0-9]{22}$/.test(raw)) id = raw;
      else if (!/spotify/i.test(raw)) return;
      if (!id) return;
      const ref = 'https://open.spotify.com/playlist/' + id;
      if (seen[id]) return;
      seen[id] = 1; out.push(ref);
    });
    return out.slice(0, SP_MAX_LINKS);
  }
  function spBgSave() { try { if (spBg) localStorage.setItem(SP_BG_KEY, JSON.stringify(Object.assign({}, spBg, { hubOpen: !!spHubOpen }))); else localStorage.removeItem(SP_BG_KEY); } catch (e) {} }
  function spBgLoad() { try { const j = JSON.parse(localStorage.getItem(SP_BG_KEY) || 'null'); return (j && Array.isArray(j.links)) ? j : null; } catch (e) { return null; } }
  function spBgPct(j) {
    if (!j) return 0;
    const n = Math.max(1, j.links.length);
    const cur = Math.min(j.idx, j.links.length);
    const inner = j.curTotal ? Math.min(1, j.curDone / j.curTotal) : 0;
    const base = j.status === 'done' ? j.links.length : cur + inner;
    return Math.max(0, Math.min(100, Math.round(base / n * 100)));
  }
  /* v3.3.3: a miss is "unresolved" until it turns into a song (added) or is skipped */
  function spMissOpen(m) { return !!m && m.status !== 'added' && !m.skipped; }
  function spUnresolved(j) { return !j ? [] : (j.misses || []).filter(spMissOpen); }
  function spBgStatusLine(j) {
    if (!j) return '';
    if (j.status === 'running') {
      const total = (j.results || []).reduce((n, r) => n + (Number(r.total) || 0), 0) + (j.curTotal || 0);
      const done = (j.results || []).reduce((n, r) => n + (Number(r.total) || 0), 0) + (j.curDone || 0);
      const open = spUnresolved(j).length;
      return (j.phase === 'reading' && !j.curTotal ? 'Reading playlist…' : ('Adding songs · ' + Math.min(done, total || done) + (total ? ' / ' + total : ''))) + (open ? ' · ' + open + ' missing' : '');
    }
    const open = spUnresolved(j).length;
    const skipped = (j.misses || []).filter((m) => m && m.skipped).length;
    if (j.error && !j.results.length) return j.error;
    if (open) return 'Imported ' + j.results.length + ' playlist' + (j.results.length === 1 ? '' : 's') + ' · ' + open + ' still missing — tap to fix';
    return 'Imported ' + j.results.length + ' playlist' + (j.results.length === 1 ? '' : 's') + ' · all songs added' + (skipped ? ' · ' + skipped + ' skipped' : '');
  }

  let spDockEl = null, spHubEl = null, spHubOpen = false, spDockRaf = 0, spDismissT = 0, spAuto = null, spHubTimer = 0;
  function dockHost() { return document.getElementById('dock') || document.body; }
  let spHubUi = { manual: -1, q: '', results: [], searching: false, error: '', previewKey: '', loadingKey: '', note: '' };
  let spPrevAudio = null;
  function spArtUrl(src, size) { try { return (window.U && U.artUrl) ? U.artUrl(src, size || 96) : String(src || ''); } catch (e) { return String(src || ''); } }
  function spRowThumb(t) {
    const raw = (t && (t.thumb || t.thumbnail)) || '';
    let src = raw;
    if (!src && t && t.video_id && /^[\w-]{8,}$/.test(String(t.video_id))) src = 'https://i.ytimg.com/vi/' + t.video_id + '/mqdefault.jpg';
    const u = src ? spArtUrl(src, 96) : '';
    return `<span class="sph-th">${u ? `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">` : ico('music', 14)}</span>`;
  }
  function spStopPrev() {
    try { if (spPrevAudio) { spPrevAudio.pause(); spPrevAudio.removeAttribute('src'); spPrevAudio.load(); } } catch (e) {}
    spPrevAudio = null;
    if (spHubUi) { spHubUi.previewKey = ''; spHubUi.loadingKey = ''; }
  }
  function spHubEnsure() {
    if (spHubEl && spHubEl.isConnected) return spHubEl;
    spHubEl = document.createElement('div');
    spHubEl.id = 'sp-hub';
    spHubEl.setAttribute('role', 'dialog');
    spHubEl.setAttribute('aria-label', 'Spotify import songs');
    spHubEl.innerHTML = `<div class="sph-head"><div class="sph-title"><b data-sph-title>Spotify import</b><span data-sph-sub></span></div><button class="sph-x" type="button" data-sph-close aria-label="Close">${ico('x', 16)}</button></div>
      <div class="sph-actions" data-sph-actions></div>
      <div class="sph-manual" data-sph-manual hidden></div>
      <div class="sph-list" data-sph-list></div>`;
    const host = dockHost();
    const anchor = (spDockEl && spDockEl.isConnected) ? spDockEl : host.firstChild;
    if (host.id === 'dock') host.insertBefore(spHubEl, anchor); else document.body.appendChild(spHubEl);
    spHubEl.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const j = spBg;
      if (b.closest('[data-sph-close]')) { spHubClose(); return; }
      if (b.closest('[data-sph-ai-all]')) { spAutoAll(j); return; }
      if (b.closest('[data-sph-skip-all]')) { spSkipAll(j); return; }
      if (b.closest('[data-sph-ai-one]')) { spAutoOne(j, Number(b.dataset.sphAiOne)); return; }
      if (b.closest('[data-sph-skip-one]')) { spSkipOne(j, Number(b.dataset.sphSkipOne)); return; }
      if (b.dataset && b.dataset.sphManual != null) { spManualOpen(Number(b.dataset.sphManual)); return; }
      if (b.closest('[data-sph-mclose]')) { spStopPrev(); spHubUi.manual = -1; spHubUi.results = []; spManualPaint(); return; }
      if (b.closest('[data-sph-mqgo]')) { spManualSearch(); return; }
      if (b.closest('[data-sph-prev]')) { spManualTogglePrev(Number(b.dataset.sphPrev)); return; }
      if (b.closest('[data-sph-pick]')) { spManualPick(Number(b.dataset.sphPick)); return; }
      if (b.closest('[data-sph-open]')) {
        const id = b.dataset.sphOpen || (j && j.results && j.results[0] && j.results[0].playlistId);
        spHubClose();
        if (id) { try { if (window.App) App.goto('library'); } catch (er) {} setTimeout(() => { try { if (window.Views && Views.openLocalPlaylist) Views.openLocalPlaylist(id); } catch (er) {} }, 220); }
      }
    });
    spHubEl.addEventListener('keydown', (e) => {
      const t = e.target;
      if (t && t.matches && t.matches('[data-sph-mq]')) { if (e.key === 'Enter') { e.preventDefault(); spManualSearch(); } }
    });
    spHubEl.addEventListener('input', (e) => {
      const t = e.target;
      if (t && t.matches && t.matches('[data-sph-mq]')) spHubUi.q = t.value;
    });
    return spHubEl;
  }
  function spHubRefresh() { try { spHubPaint(); } catch (e) {} }
  function spBeginRefresh() {
    if (spHubTimer) return;
    spHubTimer = setInterval(() => {
      if (spBg && spBg.status === 'running') { try { spHubPaint(); } catch (e) {} }
      else { clearInterval(spHubTimer); spHubTimer = 0; }
    }, 450);
  }
  function spHubToggle() { spHubOpen = !spHubOpen; if (spHubOpen) { spBeginRefresh(); spManualPaint(); } else { spStopPrev(); spHubUi.manual = -1; } spDockPaint(true); }
  function spHubClose() { spHubOpen = false; spStopPrev(); spHubUi.manual = -1; try { spDockPaint(true); } catch (e) {} }
  function spBgDismiss() {
    if (spBg && spBg.status === 'running') return;
    spStopPrev(); spHubUi.manual = -1; spHubUi.results = [];
    spBg = null;
    try { spAuto = null; } catch (e) {}
    try { localStorage.removeItem(SP_BG_KEY); } catch (e) {}
    if (spHubTimer) { clearInterval(spHubTimer); spHubTimer = 0; }
    spHubOpen = false;
    try { spDockPaint(true); } catch (e) {}
  }
  function spBgMaybeDismiss(j, ms) {
    if (spDismissT) { clearTimeout(spDismissT); spDismissT = 0; }
    if (!j || spBg !== j) return;
    if (spUnresolved(j).length) return;
    spDismissT = setTimeout(() => { spDismissT = 0; if (spBg === j && j.status !== 'running' && !spUnresolved(j).length) spBgDismiss(); }, Math.max(400, ms || 1800));
  }
  function spBgCancel() {
    const j = spBg;
    if (j && j.status === 'running') {
      j.cancel = true; j.status = 'error'; j.error = 'Import stopped';
      j.curName = ''; spBgSave(); spDockPaint(true);
      UI.toast('Spotify import stopped', 'download');
      return;
    }
    spBgDismiss();
  }
  function spBgOpen() { spHubOpen = true; spDockPaint(true); try { spManualPaint(); } catch (e) {} return spHubOpen; }

  function spDockEnsure() {
    if (spDockEl && spDockEl.isConnected) return spDockEl;
    spDockEl = document.createElement('div');
    spDockEl.id = 'sp-dock';
    spDockEl.setAttribute('role', 'status');
    spDockEl.setAttribute('aria-live', 'polite');
    spDockEl.innerHTML = `<div class="spd-main" data-spd-open role="button" tabindex="0" aria-label="Open Spotify import">
        <span class="spd-ic"><i class="spd-ring"></i>${ico('spotify', 16)}</span>
        <span class="spd-txt"><b data-spd-title>Spotify import</b><span data-spd-sub></span></span>
        <span class="spd-chev">${ico('chev', 15)}</span>
      </div>
      <button class="spd-x" type="button" data-spd-x aria-label="Close import banner">${ico('x', 14)}</button>
      <i class="spd-bar"><b data-spd-fill></b></i>`;
    const host = dockHost();
    if (host.id === 'dock') host.insertBefore(spDockEl, host.firstChild); else document.body.appendChild(spDockEl);
    const main = spDockEl.querySelector('[data-spd-open]');
    if (main) {
      main.addEventListener('click', () => { spHubToggle(); });
      main.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); spHubToggle(); } });
    }
    const x = spDockEl.querySelector('[data-spd-x]');
    if (x) x.addEventListener('click', (e) => { e.stopPropagation(); spBgCancel(); });
    return spDockEl;
  }
  function spDockPaint(force) {
    if (!force && spDockRaf) return;
    const run = () => {
      spDockRaf = 0;
      const j = spBg;
      if (!j) {
        if (spDockEl) spDockEl.classList.remove('on');
        if (spHubEl) spHubEl.classList.remove('on');
        return;
      }
      const el = spDockEnsure();
      spDismissT && spUnresolved(j).length === 0 && j.status !== 'running' && spBgMaybeDismiss(j, 1800);
      const pct = spBgPct(j);
      const running = j.status === 'running';
      const open = spUnresolved(j).length;
      const name = running ? (j.curName || 'Spotify import') : ((j.results && j.results.length > 1) ? (j.results.length + ' playlists') : ((j.results && j.results[0] && j.results[0].name) || j.curName || 'Spotify import'));
      el.classList.toggle('busy', running);
      el.classList.toggle('done', !running && !open);
      el.classList.toggle('warn', !running && !!open);
      el.classList.toggle('err', j.status === 'error' && !(j.results || []).length);
      el.classList.add('on');
      const t = el.querySelector('[data-spd-title]'), sub = el.querySelector('[data-spd-sub]');
      if (t) t.textContent = running ? ('Importing · ' + name) : (name || 'Spotify import');
      if (sub) sub.textContent = spBgStatusLine(j);
      const fill = el.querySelector('[data-spd-fill]');
      if (fill) fill.style.width = (running ? Math.max(4, pct) : 100) + '%';
      if (spHubEl && spHubEl.isConnected) spHubPaint();
      else if (spHubOpen) { spHubEnsure(); spHubPaint(); }
    };
    if (force) { run(); return; }
    spDockRaf = requestAnimationFrame(run);
  }
  function spDockSchedule() { try { spDockPaint(); } catch (e) {} }

  function spHubPaint() {
    const j = spBg;
    const el = spHubEl;
    if (!j || !el) return;
    const running = j.status === 'running';
    const open = spUnresolved(j);
    el.classList.toggle('on', !!spHubOpen);
    const title = el.querySelector('[data-sph-title]'), sub = el.querySelector('[data-sph-sub]');
    const pname = (j.results && j.results.length === 1 && j.results[0].name) || j.curName || (j.results && j.results.length > 1 ? j.results.length + ' playlists' : 'Spotify import');
    if (title) title.textContent = pname;
    const matchedN = (j.matchedList || []).length;
    const skippedN = (j.misses || []).filter((m) => m && m.skipped).length;
    const addedN = (j.misses || []).filter((m) => m && m.status === 'added').length;
    const known = matchedN + (j.misses || []).length;
    if (sub) sub.textContent = !running && !open.length
      ? ('All ' + Math.max(0, known - skippedN) + ' songs added' + (skippedN ? ' · ' + skippedN + ' skipped' : ''))
      : ((running ? ('Adding songs · ' + (j.curDone || 0) + (j.curTotal ? ' / ' + j.curTotal : '') + ' in "' + (j.curName || 'playlist') + '"') : (j.results.length + ' playlist' + (j.results.length === 1 ? '' : 's') + ' saved')) + ' · ' + (matchedN + addedN) + ' added · ' + open.length + ' missing' + (skippedN ? ' · ' + skippedN + ' skipped' : ''));
    const act = el.querySelector('[data-sph-actions]');
    if (act) {
      const autoBusy = !!spAuto && spAuto.running;
      act.innerHTML = `<button class="sph-act sph-act-ai${autoBusy ? ' busy' : ''}" type="button" data-sph-ai-all ${(open.length && !autoBusy) ? '' : 'disabled'}>${autoBusy ? '<i class="sph-spin"></i>' : ico('sparkle', 13)} <span>${autoBusy ? ('AI auto-adding ' + spAuto.done + ' / ' + spAuto.total) : (open.length ? 'Auto add all missing' : 'All songs added')}</span></button>
        <button class="sph-act sph-act-skip" type="button" data-sph-skip-all ${(open.length && !autoBusy) ? '' : 'disabled'}>Skip all</button>`;
    }
    const list = el.querySelector('[data-sph-list]');
    if (list) {
      const frag = [];
      const misses = j.misses || [];
      const mIdx = misses.map((m, i) => ({ m, i })).filter((x) => x.m);
      const openRows = mIdx.filter((x) => spMissOpen(x.m));
      if (openRows.length) {
        frag.push(`<div class="sph-sec"><span class="sph-kick">Missing · ${openRows.length}</span><span class="sph-hint">AI reads the real lyrics first; Manual lets you search and preview</span></div>`);
        for (const { m, i } of openRows) {
          const busy = m.status === 'searching-auto' || m.status === 'searching';
          const dis = busy || (spAuto && spAuto.running);
          frag.push(`<div class="sph-row sph-miss${spAuto && spAuto.idx === i ? ' now' : ''}" data-sph-row="${i}">
            ${spRowThumb(m)}
            <span class="sph-tx"><b class="ellip">${esc(m.title || 'Unknown')}</b><span class="ellip">${esc(m.artist || '')}${m.video_id ? ' · added' : ''}${m.note ? ' · ' + esc(m.note) : ''}</span></span>
            <span class="sph-rowacts">${m.video_id ? `<button class="sph-mini sph-open" type="button" data-sph-open="${esc(m.playlistId || '')}">Open</button>` : (busy
              ? `<button class="sph-mini sph-ai" type="button" disabled><i class="sph-spin"></i> AI…</button><button class="sph-mini sph-skip" type="button" data-sph-skip-one="${i}">Skip</button>`
              : `<button class="sph-mini sph-ai" type="button" data-sph-ai-one="${i}" ${dis ? 'disabled' : ''}>${ico('sparkle', 11)} AI add</button><button class="sph-mini sph-man" type="button" data-sph-manual="${i}">${ico('search', 11)} Manual</button><button class="sph-mini sph-skip" type="button" data-sph-skip-one="${i}" ${dis ? 'disabled' : ''}>Skip</button>`)}</span>
          </div>`);
        }
      }
      const skippedRows = mIdx.filter((x) => !spMissOpen(x.m) && !x.m.video_id);
      if (skippedRows.length) {
        frag.push(`<div class="sph-sec"><span class="sph-kick">Skipped · ${skippedRows.length}</span><span class="sph-hint">Still addable any time</span></div>`);
        for (const { m, i } of skippedRows.slice(0, 80)) {
          frag.push(`<div class="sph-row sph-miss skipped" data-sph-row="${i}">${spRowThumb(m)}<span class="sph-tx"><b class="ellip">${esc(m.title || 'Unknown')}</b><span class="ellip">${esc(m.artist || '')} · skipped</span></span><span class="sph-rowacts"><button class="sph-mini sph-ai" type="button" data-sph-ai-one="${i}">${ico('sparkle', 11)} AI add</button><button class="sph-mini sph-man" type="button" data-sph-manual="${i}">${ico('search', 11)} Manual</button></span></div>`);
        }
      }
      /* AI/manual-resolved misses show under Added too (with their own thumbnail) */
      const resolved = mIdx.filter((x) => x.m.status === 'added' && x.m.video_id);
      const ml = (j.matchedList || []).slice();
      const seenAdd = new Set();
      if (ml.length) {
        frag.push(`<div class="sph-sec"><span class="sph-kick">Added · ${ml.length}</span><span class="sph-hint">Saved in your playlist</span></div>`);
        const cap = ml.slice(-160).reverse();
        for (const t of cap) {
          const key = t.video_id || (t.title + '|' + t.artist);
          if (seenAdd.has(key)) continue; seenAdd.add(key);
          frag.push(`<div class="sph-row sph-ok">${spRowThumb(t)}<span class="sph-tx"><b class="ellip">${esc(t.title || 'Unknown')}</b><span class="ellip">${esc(t.artist || '')}${t.via ? ' · ' + esc(t.via) : ''}</span></span><span class="sph-rowacts">${t.playlistId ? `<button class="sph-mini sph-open" type="button" data-sph-open="${esc(t.playlistId)}">Open</button>` : ''}</span></div>`);
        }
      }
      for (const { m } of resolved) {
        const key = m.video_id;
        if (seenAdd.has(key)) continue; seenAdd.add(key);
      }
      if (running && !openRows.length) {
        frag.push(`<div class="sph-loading"><i class="sph-spin"></i><span>Reading “${esc(j.curName || 'playlist')}” and adding songs…</span></div>`);
      }
      if (!frag.length) frag.push(`<div class="sph-loading"><i class="sph-spin"></i><span>Reading playlist…</span></div>`);
      const html = frag.join('');
      if (list._h !== html) { list._h = html; list.innerHTML = html; }
    }
    try { spManualPaint(); } catch (e) {}
  }

  /* ── manual add: search bar (song / artist), thumbnails, preview, pick ── */
  function spManualOpen(idx) {
    const j = spBg;
    const m = j && (j.misses || [])[idx];
    if (!m) return;
    spStopPrev();
    spHubUi.manual = idx;
    spHubUi.q = ((m.title || '') + (m.artist ? ' ' + m.artist : '')).trim();
    spHubUi.results = []; spHubUi.error = ''; spHubUi.searching = false; spHubUi.note = '';
    const panel = spHubEl && spHubEl.querySelector('[data-sph-manual]');
    if (panel) { panel.hidden = false; const inp = panel.querySelector('[data-sph-mq]'); if (inp) inp.value = spHubUi.q; }
    spManualPaint();
    spManualSearch();
  }
  function spManualPaint() {
    const j = spBg, el = spHubEl;
    if (!el || !j) return;
    const panel = el.querySelector('[data-sph-manual]');
    if (!panel) return;
    const idx = spHubUi.manual;
    const m = idx >= 0 ? (j.misses || [])[idx] : null;
    if (!m) { panel.hidden = true; panel.innerHTML = ''; panel._sig = ''; return; }
    panel.hidden = false;
    const sig = [idx, m.title, m.artist, spHubUi.searching ? 1 : 0, spHubUi.error, spHubUi.previewKey, spHubUi.loadingKey, spHubUi.results.length, (spHubUi.results || []).map((c) => c.video_id).join(',')].join('|');
    if (panel._sig === sig) return;
    const first = !panel._sig;
    panel._sig = sig;
    const results = spHubUi.results || [];
    const rows = results.map((c, ri) => {
      const prevOn = spHubUi.previewKey === c.video_id;
      const loading = spHubUi.loadingKey === c.video_id;
      const cd = Number(c.duration_sec) || (window.U && U.durSecOf ? U.durSecOf(c) : 0);
      return `<div class="sphm-row">
        <button class="sphm-play${prevOn ? ' on' : ''}" type="button" data-sph-prev="${ri}" aria-label="${prevOn ? 'Pause preview' : 'Play preview'}">${loading ? '<i class="sph-spin"></i>' : ico(prevOn ? 'pause' : 'play', 13)}</button>
        ${spRowThumb(c)}
        <span class="sph-tx"><b class="ellip">${esc(c.title || 'Unknown')}</b><span class="ellip">${esc(c.artist || '')}${cd ? ' · ' + esc((window.U && U.fmtTime) ? U.fmtTime(cd) : '') : ''}</span></span>
        <button class="sph-mini sph-pick" type="button" data-sph-pick="${ri}">${ico('plus', 11)} Add</button>
      </div>`;
    }).join('');
    const listHtml = spHubUi.searching
      ? `<div class="sph-loading"><i class="sph-spin"></i><span>Searching songs and artists…</span></div>`
      : (spHubUi.error
        ? `<div class="sphm-empty">${esc(spHubUi.error)}</div>`
        : (results.length ? rows : `<div class="sphm-empty">Type a song or artist and tap Search. Tap play to preview before adding.</div>`));
    panel.innerHTML = `<div class="sphm-head"><span class="sphm-tag">${ico('search', 12)} Manual add</span><b class="ellip">${esc(m.title || 'Unknown')}</b><span class="ellip sphm-sub">${esc(m.artist || '')}</span><button class="sphm-x" type="button" data-sph-mclose aria-label="Close manual search">${ico('x', 14)}</button></div>
      <div class="sphm-bar"><input class="sphm-inp" data-sph-mq type="search" inputmode="search" placeholder="Song or artist" autocomplete="off" spellcheck="false" value="${esc(spHubUi.q || '')}"><button class="sphm-go" type="button" data-sph-mqgo>${spHubUi.searching ? '<i class="sph-spin"></i>' : ico('search', 14)}<span>Search</span></button></div>
      <div class="sphm-list" data-sphm-list>${listHtml}</div>`;
    if (!first) { const inp = panel.querySelector('[data-sph-mq]'); if (inp && document.activeElement !== inp) inp.value = spHubUi.q || ''; }
  }
  async function spManualSearch() {
    const j = spBg;
    if (!j) return;
    const panel = spHubEl && spHubEl.querySelector('[data-sph-manual]');
    const inp = panel && panel.querySelector('[data-sph-mq]');
    if (inp) spHubUi.q = String(inp.value || '');
    const q = String(spHubUi.q || '').trim();
    if (!q) { spHubUi.error = 'Type a song or artist to search'; spHubUi.results = []; spManualPaint(); return; }
    spStopPrev();
    spHubUi.searching = true; spHubUi.error = ''; spManualPaint();
    let list = [];
    try {
      const d = await API.get('/api/search', { q, scope: 'songs', limit: 14 }, { timeout: 20000 });
      list = (d && d.tracks) || [];
    } catch (e) { list = []; }
    if (spHubUi.manual < 0) return;
    const seen = new Set();
    spHubUi.results = (list || []).filter((c) => { if (!c || !c.video_id || seen.has(c.video_id)) return false; seen.add(c.video_id); return true; }).slice(0, 14);
    if (!spHubUi.results.length) spHubUi.error = 'No songs found for “' + q + '”. Try the song name or the artist.';
    spHubUi.searching = false;
    spManualPaint();
  }
  async function spManualTogglePrev(ri) {
    const c = (spHubUi.results || [])[ri];
    if (!c) return;
    if (spHubUi.previewKey === c.video_id) { spStopPrev(); spManualPaint(); return; }
    spStopPrev();
    spHubUi.loadingKey = c.video_id;
    spManualPaint();
    let ok = false;
    try { const r = await API.get('/api/stream', { id: c.video_id, fresh: 0 }, { timeout: 20000 }); ok = !!(r && r.url); } catch (e) { ok = false; }
    if (spHubUi.loadingKey !== c.video_id) return;
    if (!ok) { spHubUi.loadingKey = ''; spManualPaint(); UI.toast('Preview unavailable for this one', 'sad'); return; }
    const a = new Audio();
    a.preload = 'auto';
    a.src = API.url('/api/audio', { id: c.video_id, r: Date.now() });
    spPrevAudio = a;
    spHubUi.loadingKey = ''; spHubUi.previewKey = c.video_id;
    a.addEventListener('ended', () => { if (spPrevAudio === a) { spPrevAudio = null; spHubUi.previewKey = ''; spManualPaint(); } });
    a.addEventListener('error', () => { if (spPrevAudio === a) { spPrevAudio = null; spHubUi.previewKey = ''; spManualPaint(); } });
    spManualPaint();
    try { const pr = a.play(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) {}
  }
  function spManualPick(ri) {
    const j = spBg;
    const c = (spHubUi.results || [])[ri];
    const idx = spHubUi.manual;
    const m = j && idx >= 0 && (j.misses || [])[idx];
    if (!j || !m || !c) return;
    spStopPrev();
    const best = { video_id: c.video_id, title: c.title || m.title || '', artist: c.artist || m.artist || '', thumbnail: c.thumbnail || c.thumb || '', duration_sec: c.duration_sec || m.duration_sec || 0, via: 'manual' };
    spAddResolved(j, m, best);
    m.status = 'added'; m.note = 'Added manually';
    spHubUi.manual = -1; spHubUi.results = []; spHubUi.error = '';
    const panel = spHubEl && spHubEl.querySelector('[data-sph-manual]');
    if (panel) { panel.hidden = true; panel.innerHTML = ''; panel._sig = ''; }
    spBgSave(); spHubRefresh(); spDockPaint();
    spBgMaybeDismiss(j, 1800);
    UI.toast('Added “' + (c.title || m.title || 'song') + '”', 'check');
  }

  /* ── AI auto-add for missing songs (one song / all) ────────────── */
  async function spMatchAi(m) {
    const r = await API.get('/api/spotifymatch', { title: m.title || '', artist: m.artist || '', dur: m.duration_sec || 0, duration: m.duration_sec || 0, ai: 1 }, { timeout: 90000 });
    const best = r && (r.track || (r.best && r.best.video_id ? r.best : null));
    return (best && best.video_id) ? best : null;
  }
  function spAddResolved(j, m, best) {
    const t = { video_id: best.video_id, title: best.title || m.title || '', artist: best.artist || m.artist || '', thumbnail: best.thumbnail || best.thumb || '', duration_sec: best.duration_sec || m.duration_sec || 0 };
    let added = false;
    try { if (m.playlistId && window.L && L.addToPlaylist) added = L.addToPlaylist(m.playlistId, t); } catch (e) { added = false; }
    m.status = 'added'; m.video_id = t.video_id; m.added = t; m.error = ''; m.thumb = t.thumbnail;
    m.note = (best.via === 'manual') ? 'Added manually' : (best.via === 'ai' ? (best.lyricMatched != null ? 'AI matched · lyrics ' + Math.round(best.lyricMatched * 100) + '%' : 'AI matched · lyrics verified') : 'matched');
    if (!Array.isArray(j.matchedList)) j.matchedList = [];
    j.matchedList.push({ video_id: t.video_id, title: t.title, artist: t.artist, thumb: t.thumbnail, duration_sec: t.duration_sec || 0, playlistId: m.playlistId || '', via: (best.via === 'manual' ? 'manual' : 'AI') });
    try { if (window.Views && Views.refreshLocalDetail) Views.refreshLocalDetail(); } catch (e) {}
    return added;
  }
  async function spAutoOne(j, idx) {
    if (!j) return false;
    const m = (j.misses || [])[idx];
    if (!m || m.status === 'added' || m.status === 'searching-auto') return false;
    m.skipped = false;
    m.status = 'searching-auto'; m.error = '';
    if (spAuto) spAuto.idx = idx;
    spBgSave(); spHubRefresh(); spDockPaint();
    let best = null;
    try { best = await spMatchAi(m); } catch (e) { best = null; }
    if (spBg !== j) return false;
    if (best) { spAddResolved(j, m, best); m.status = 'added'; }
    else { m.status = 'missing'; m.note = 'AI found no exact match'; }
    if (spAuto) spAuto.idx = -1;
    spBgSave(); spHubRefresh(); spDockPaint();
    spBgMaybeDismiss(j, 1800);
    return !!best;
  }
  async function spAutoAll(j) {
    if (!j || (spAuto && spAuto.running)) return null;
    const idxs = (j.misses || []).map((m, i) => (spMissOpen(m) ? i : -1)).filter((i) => i >= 0);
    if (!idxs.length) { UI.toast('Nothing missing — every song is in', 'check'); return null; }
    spAuto = { running: true, done: 0, total: idxs.length, added: 0, failed: 0, idx: -1 };
    UI.toast('AI is reading lyrics to find ' + idxs.length + ' missing song' + (idxs.length === 1 ? '' : 's') + '…', 'sparkle');
    spHubRefresh(); spDockPaint();
    let next = 0, addN = 0;
    const worker = async () => {
      while (next < idxs.length) {
        const i = idxs[next++];
        if (spBg !== j) return;
        const ok = await spAutoOne(j, i);
        if (!spAuto) return;
        spAuto.done++;
        if (ok) { addN++; spAuto.added = addN; } else spAuto.failed++;
        spHubRefresh(); spDockPaint();
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, idxs.length) }, () => worker()));
    const addedTotal = addN;
    spAuto = { running: false, done: idxs.length, total: idxs.length, added: addedTotal, failed: idxs.length - addedTotal, idx: -1 };
    spBgSave(); spHubRefresh(); spDockPaint();
    spBgMaybeDismiss(j, 2200);
    UI.toast('AI added ' + addedTotal + ' song' + (addedTotal === 1 ? '' : 's') + (idxs.length - addedTotal ? ', ' + (idxs.length - addedTotal) + ' still missing — try Manual' : ' — all done'), addedTotal ? 'check' : 'sad');
    return spAuto;
  }
  function spSkipOne(j, idx) {
    const m = j && (j.misses || [])[idx];
    if (!m || m.status === 'added') return;
    m.skipped = true; m.status = 'missing'; m.error = '';
    if (spHubUi.manual === idx) { spStopPrev(); spHubUi.manual = -1; spHubUi.results = []; }
    spBgSave(); spHubRefresh(); spDockPaint();
    spBgMaybeDismiss(j, 1800);
  }
  function spSkipAll(j) {
    if (!j) return;
    const open = spUnresolved(j);
    if (!open.length) return;
    open.forEach((m) => { m.skipped = true; m.status = 'missing'; m.error = ''; });
    spStopPrev(); spHubUi.manual = -1; spHubUi.results = [];
    spBgSave(); spHubRefresh(); spDockPaint();
    spBgMaybeDismiss(j, 1500);
  }
  function spBgMissing(m, playlistId) {
    return { title: m.title || 'Unknown', artist: m.artist || '', thumb: m.thumb || m.thumbnail || '', duration_sec: m.duration_sec || 0, status: 'missing', query: '', candidates: [], added: null, error: '', skipped: !!m.skipped, playlistId: playlistId || '' };
  }

  async function spBgWake() {
    if (!spBg || spBg.cancel) return;
    if (spBg.status !== 'running') { spDockPaint(); return; }
    const j = spBg;
    const saveAndPaint = () => { spBgSave(); spDockSchedule(); };
    try {
      while (j.idx < j.links.length && !j.cancel) {
        const ref = j.links[j.idx];
        j.phase = 'reading'; j.curName = ''; j.curTotal = 0; j.curDone = 0; saveAndPaint();
        let d;
        try { d = await API.get('/api/spotify', { url: ref }, { timeout: 30000 }); }
        catch (e) { d = { error: (e && e.message) || 'Network error' }; }
        if (j.cancel || spBg !== j) return;
        if (!d || d.error) {
          j.failed = (j.failed || 0) + 1; j.lastError = (d && d.error) || 'Could not read that playlist';
          j.idx++; continue;
        }
        const tracks = Array.isArray(d.tracks) ? d.tracks : [];
        let name = String(d.name || 'Spotify playlist').trim().slice(0, 80) || 'Spotify playlist';
        let pl = L.playlistsAll().find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
        j.curName = name; j.curTotal = Math.min(tracks.length, SP_IMPORT_MAX); j.curDone = 0; j.phase = 'matching';
        if (pl && pl._spImporting) { /* same playlist resumed */ }
        else if (pl) {
          /* never overwrite an existing library playlist — import as a copy */
          let n2 = (name + ' (Spotify)').slice(0, 80), k = 2;
          while (L.playlistsAll().some((x) => x.name.trim().toLowerCase() === n2.toLowerCase())) { n2 = (name + ' (Spotify ' + k + ')').slice(0, 80); k++; }
          name = n2; pl = null;
        }
        const limit = Math.min(tracks.length, SP_IMPORT_MAX);
        const matched = [], misses = []; let firstThumb = '';
        let rateLimited = false;
        /* v3.3.3: match 4 songs at a time (was one-by-one - a 290-song
           playlist took minutes and hit rate limits). Each song retries once
           on a network miss before it is marked missing. */
        const outBy = new Array(limit).fill(null);
        let nextI = 0, doneN = 0, rateHits = 0;
        const matchOne = async (tr) => {
          const q = { title: tr.title || '', artist: tr.artist || '', dur: tr.duration_sec || 0, duration: tr.duration_sec || 0 };
          for (let attempt = 0; attempt < 2; attempt++) {
            let res = null;
            try { res = await API.get('/api/spotifymatch', q, { timeout: 30000 }); }
            catch (e) {
              if (/429|rate/i.test(String(e && e.message || ''))) { rateHits++; }
              res = null;
              await new Promise((r) => setTimeout(r, attempt ? 1200 : 350));
              continue;
            }
            if (res && res.rateLimited) { rateHits++; await new Promise((r) => setTimeout(r, 600)); continue; }
            const best = res && (res.best || (res.track && res.track) || (res.match && res.match) || null);
            const bestTrack = best && (best.video_id ? best : (best.track && best.track.video_id ? best.track : null));
            if (bestTrack && bestTrack.video_id) return bestTrack;
            if (res && !res.error) return null;
          }
          return null;
        };
        const worker = async () => {
          while (!j.cancel && spBg === j) {
            const i = nextI++;
            if (i >= limit) return;
            const tr = tracks[i] || {};
            const bestTrack = await matchOne(tr);
            if (j.cancel || spBg !== j) return;
            if (bestTrack) {
              if (!firstThumb) firstThumb = bestTrack.thumbnail || bestTrack.thumb || '';
              outBy[i] = { video_id: bestTrack.video_id, title: bestTrack.title || tr.title || '', artist: bestTrack.artist || tr.artist || '', thumbnail: bestTrack.thumbnail || bestTrack.thumb || '', duration_sec: bestTrack.duration_sec || tr.duration_sec || 0 };
            } else {
              outBy[i] = spBgMissing(tr, pl && pl.id);
            }
            doneN++;
            j.curDone = doneN;
            if (doneN % 2 === 0) saveAndPaint();
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, limit) }, () => worker()));
        if (j.cancel || spBg !== j) return;
        for (let i = 0; i < limit; i++) {
          const r = outBy[i];
          if (!r) { misses.push(spBgMissing(tracks[i] || {}, pl && pl.id)); continue; }
          if (r.video_id) matched.push(r); else misses.push(r);
        }
        /* v3.3.3: matched tracks should always carry a real length; resolve any
           that came back without one before the playlist is written to Library. */
        try { if (window.U && U.backfillDurations) await U.backfillDurations(matched); } catch (e) {}
        if (!Array.isArray(j.matchedList)) j.matchedList = [];
        const mlStart = j.matchedList.length;
        for (const t of matched) j.matchedList.push({ video_id: t.video_id || '', title: t.title || '', artist: t.artist || '', thumb: t.thumbnail || t.thumb || '', duration_sec: t.duration_sec || 0, playlistId: (pl && pl.id) || '' });
        if (rateHits >= 3) rateLimited = true;
        if (j.cancel || spBg !== j) return;
        /* drop the placeholder-less empty case: always create the playlist so
           the listener sees what came over, even when every song needs a hand */
        if (!pl) {
          const cover = d.image || d.cover || d.thumbnail || firstThumb || '';
          try { pl = L.createPlaylist(name, matched, { desc: d.description || 'Imported from Spotify', cover, visibility: 'public' }); } catch (e) { pl = null; }
        } else {
          for (const t of matched) { try { if (!L.inPlaylist(pl.id, t.video_id)) L.addToPlaylist(pl.id, t); } catch (e) {} }
        }
        if (pl) {
          for (let mi = mlStart; mi < j.matchedList.length; mi++) j.matchedList[mi].playlistId = pl.id;
          for (const m of misses) m.playlistId = pl.id;
          j.misses = j.misses.concat(misses);
          j.results.push({ ref, name, playlistId: pl.id, matched: matched.length, total: limit, image: d.image || d.cover || d.thumbnail || firstThumb || '', songs: matched.slice(0, 400).map((t) => ({ t: t.title || '', a: t.artist || '' })) });
          j.failed = j.failed || 0;
        } else {
          j.failed = (j.failed || 0) + 1; j.lastError = 'Could not save a playlist';
        }
        j.idx++;
        saveAndPaint();
        if (rateLimited) { j.error = 'Spotify matching is rate-limited right now — remaining playlists were skipped.'; break; }
      }
      if (j.cancel || spBg !== j) return;
      j.status = 'done';
      j.curName = ''; j.phase = 'done';
      spBgSave(); spDockPaint();
      spBgMaybeDismiss(j, 1900);
      try { if (window.Views && Views.refreshLocalDetail) Views.refreshLocalDetail(); } catch (e) {}
      try { if (window.App && App.refreshLibrarySoon) App.refreshLibrarySoon(); } catch (e) {}
      const okN = j.results.length;
      UI.toast(j.error ? j.error : `Spotify import done — ${okN} playlist${okN === 1 ? '' : 's'} added${j.misses.length ? ', ' + j.misses.length + ' songs missing' : ''}`, j.error ? 'sad' : 'check');
    } catch (e) {
      if (spBg === j) { j.status = 'error'; j.error = 'Import stopped unexpectedly'; spBgSave(); spDockPaint(); }
    }
  }
  function startSpotifyBg(links) {
    const refs = Array.isArray(links) ? links.slice(0, SP_MAX_LINKS) : spParseLinks(links);
    if (!refs.length) { UI.toast('No Spotify playlist links found', 'sad'); return null; }
    if (spBg && spBg.status === 'running') {
      const have = {}; spBg.links.forEach((x) => { have[x] = 1; });
      refs.forEach((r) => { if (!have[r]) spBg.links.push(r); });
      UI.toast('Added to the Spotify import queue', 'download');
      spBgWake(); spDockSchedule();
      return spBg;
    }
    spBg = { status: 'running', links: refs, idx: 0, results: [], misses: [], matchedList: [], failed: 0, cancel: false, curName: '', curTotal: 0, curDone: 0, phase: 'reading' };
    spBgSave(); spDockPaint();
    spBgWake();
    return spBg;
  }
  /* a finished import stays dismissible; tapping outside the bar dismisses
     nothing, the × removes it. On a fresh boot a leftover finished job shows
     its bar again so missing songs can still be resolved. */
  try {
    const saved = spBgLoad();
    if (saved) {
      if (saved.status === 'running') { saved.status = 'error'; saved.error = 'Import interrupted — paste the links again to continue'; }
      /* v3.3.3: only bring the banner back when something is still missing */
      if (!spUnresolved(saved).length) { try { localStorage.removeItem(SP_BG_KEY); } catch (e) {} return; }
      spBg = saved;
      const bootDock = () => { try { spDockPaint(); } catch (e) {} };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(bootDock, 900)); else setTimeout(bootDock, 900);
    }
  } catch (e) {}
  /* one helper kept on the module for probes + other screens */
  Sheets.spotify = { start: startSpotifyBg, parse: spParseLinks, state: () => spBg, cancel: spBgCancel, open: spBgOpen };

  Sheets.importSpotify = function (presetUrl, opts) {
    let state = { phase: 'idle', name: '', total: 0, done: 0, matched: [], misses: [], error: '', playlist: null, cancelled: false, rateLimited: false, _focusMiss: null };
    if (opts && opts.resume) state = Object.assign(state, opts.resume, { cancelled: false, _focusMiss: null });
    /* v2.8.4: audio preview inside the import sheet so a song can be heard
       before it is added. One preview plays at a time; closing the sheet
       or adding a track stops it. */
    let preview = { audio: null, key: '', loading: false };
    function stopPreview() {
      try { if (preview.audio) { preview.audio.pause(); preview.audio.removeAttribute('src'); preview.audio.load(); } } catch (e) {}
      preview.audio = null; preview.key = ''; preview.loading = false;
    }
    function paintPreview() {
      try {
        const root = document.querySelector('#sp-stage') || document;
        root.querySelectorAll('[data-sp-prev]').forEach((el) => {
          const ref = el.getAttribute('data-sp-prev');
          const on = preview.key === ref && preview.audio && !preview.audio.paused;
          const loading = preview.key === ref && preview.loading;
          el.classList.toggle('on', !!on);
          el.classList.toggle('loading', !!loading);
          el.innerHTML = loading ? '<i class="sp-spin"></i>' : ico(on ? 'pause' : 'play', 14);
        });
      } catch (e) {}
    }
    /* strict ranking shared with the importer: exact song, same artist,
       same length; slowed/reverb/sped-up/cover/short clips sink to the end */
    function strictRank(want, list) {
      try {
        const D = window.Device && Device._internals;
        if (D && D.spotifyFilterCands) return D.spotifyFilterCands(want, list);
      } catch (e) {}
      return (list || []).map((c) => ({ c, sc: 0, ok: true }));
    }
    function missEntry(tr, skipped) {
      return { title: (tr && tr.title) || 'Unknown', artist: (tr && tr.artist) || '', duration_sec: (tr && tr.duration_sec) || 0,
        status: 'missing', query: '', candidates: [], added: null, error: '', skipped: !!skipped };
    }
    function missQuery(m) { return (((m && m.title) || '') + ((m && m.artist) ? ' ' + m.artist : '')).trim(); }
    const html = `
      <div class="sp-hero sp-hero-connect">
        <span class="sp-ico">${ico('spotify', 24)}</span>
        <div><b>Connect your Spotify</b>
          <span>Open Spotify, copy any playlist links and paste them here — one link or many at once. MOETIFY matches every song and saves each playlist to your Library.</span></div>
      </div>
      <button class="sp-connect-card" type="button" data-sp-connect aria-expanded="true">
        <span class="sp-connect-ic">${ico('spotify', 22)}</span>
        <span class="sp-connect-txt"><b>Connect Spotify</b><span>Open Spotify · paste your playlist link · import</span></span>
        <span class="sp-connect-go">${ico('chev', 17)}</span>
      </button>
      <div class="sp-connect-panel" id="sp-connect-panel">
        <div class="sp-connect-steps">
          <span><i>1</i>Open Spotify</span><span><i>2</i>Copy a playlist link</span><span><i>3</i>Paste &amp; import</span>
        </div>
        <div class="sp-connect-row">
          <button class="btn btn-glass sp-open-sp" type="button" data-sp-openapp>${ico('spotify', 17)} <span>Open Spotify</span></button>
          <button class="btn btn-glass sp-paste-sp" type="button" data-sp-paste>${ico('link', 16)} <span>Paste link</span></button>
        </div>
        <div class="sp-link-head"><label class="sp-connect-label" for="sp-url">Spotify playlist links</label><button class="sp-attach-btn" type="button" data-sp-addlink aria-label="Attach another playlist" title="Attach another playlist">${ico('plus', 14)}<span>Add playlist</span></button></div>
        <div class="sp-link-rows" data-sp-linkrows></div>
        <label class="sp-connect-label sp-single-label" for="sp-url">Spotify playlist link</label>
        <div class="sp-link-row sp-link-row-main">
          <textarea id="sp-url" class="sp-connect-inp sp-single-inp sp-multi-inp" rows="2" inputmode="url" placeholder="https://open.spotify.com/playlist/…" autocomplete="off" autocapitalize="off" spellcheck="false">${esc(presetUrl || '')}</textarea>
          <button class="sp-attach-plus" type="button" data-sp-addlink aria-label="Attach another playlist" title="Attach another playlist">${ico('plus', 18)}</button>
        </div>
        <div class="sp-hint">${ico('sparkle', 11)} Paste <b>multiple links at once</b> (one per line or separated by spaces). Works with <b>open.spotify.com/playlist/…</b>, share links, <b>spotify:playlist:…</b> and 22-character playlist IDs. Public playlists only.</div>
        <button class="btn btn-primary shine sp-connect-go-btn" type="button" data-sp-go style="width:100%;margin-top:10px;height:46px">${ico('download', 17)} <span>Import playlist</span></button>
      </div>
      <div id="sp-stage" class="sp-stage"></div>`;
    UI.sheet({
      title: 'Import from Spotify', sub: 'Link → playlist in MOETIFY', html,
      onClose() { state.cancelled = true; stopPreview(); },
      onMount(s) {
        const stage = s.body.querySelector('#sp-stage');
        const go = s.body.querySelector('[data-sp-go]');
        const inp = s.body.querySelector('#sp-url');
        /* v3.0.1: single Connect flow — open Spotify, paste one playlist link, import. */
        const cBtn = s.body.querySelector('[data-sp-connect]');
        const cPanel = s.body.querySelector('#sp-connect-panel');
        if (cBtn && cPanel) {
          cBtn.classList.add('open');
          cBtn.addEventListener('click', () => {
            const open = cPanel.hidden;
            cPanel.hidden = !open;
            cBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            cBtn.classList.toggle('open', open);
            if (open) setTimeout(() => { try { inp.focus(); } catch (e) {} }, 80);
          });
        }
        const openApp = s.body.querySelector('[data-sp-openapp]');
        if (openApp) openApp.addEventListener('click', () => {
          U.haptic(7);
          try {
            const LK = 'https://open.spotify.com/';
            const N = window.MoetifyNative;
            if (N && typeof N.openExternal === 'function') N.openExternal(LK);
            else if (N && typeof N.openAuthUrl === 'function') N.openAuthUrl(LK);
            else window.open(LK, '_blank', 'noopener');
          } catch (e) { try { window.open('https://open.spotify.com/', '_blank', 'noopener'); } catch (er) {} }
        });
        const pasteBtn = s.body.querySelector('[data-sp-paste]');
        if (pasteBtn) pasteBtn.addEventListener('click', async () => {
          try {
            let txt = '';
            if (navigator.clipboard && navigator.clipboard.readText) txt = await navigator.clipboard.readText();
            txt = String(txt || '').trim();
            if (!txt) { UI.toast('Nothing on the clipboard — copy the playlist link in Spotify first', 'sad'); try { inp.focus(); } catch (e) {} return; }
            const cur = String(inp.value || '').trim();
            inp.value = cur ? (cur + '\n' + txt) : txt; inp.focus(); U.haptic(7);
          } catch (e) { UI.toast('Clipboard is blocked — paste the link into the box', 'sad'); try { inp.focus(); } catch (er) {} }
        });
        const linkRows = s.body.querySelector('[data-sp-linkrows]');
        const syncLinkMode = () => {
          const multi = !!(linkRows && linkRows.children.length);
          const singleLbl = s.body.querySelector('.sp-single-label');
          if (singleLbl) singleLbl.textContent = multi ? 'Spotify playlist links' : 'Spotify playlist link';
          if (inp) inp.rows = multi ? 3 : 2;
        };
        s.body.querySelectorAll('[data-sp-addlink]').forEach((b) => b.addEventListener('click', () => {
          if (!linkRows || !inp) return;
          if (linkRows.children.length >= SP_MAX_LINKS - 1) { UI.toast('Up to ' + SP_MAX_LINKS + ' playlists at once', 'sad'); return; }
          const row = document.createElement('div');
          row.className = 'sp-link-row sp-link-row-extra';
          row.innerHTML = '<input class="sp-connect-inp sp-extra-inp" type="url" inputmode="url" placeholder="Paste another playlist link" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="sp-extra-x" type="button" aria-label="Remove this playlist">' + ico('x', 14) + '</button>';
          linkRows.appendChild(row);
          row.querySelector('.sp-extra-x').addEventListener('click', () => { row.remove(); syncLinkMode(); U.haptic(6); });
          const xin = row.querySelector('input');
          xin.addEventListener('paste', (ev) => {
            const txt = String((ev.clipboardData && ev.clipboardData.getData('text')) || '');
            const refs = spParseLinks(txt);
            if (refs.length > 1) {
              ev.preventDefault();
              const cur = String(inp.value || '').trim();
              inp.value = (cur ? cur + '\n' : '') + refs.slice(0, 20).join('\n');
              UI.toast('Attached ' + Math.min(refs.length, 20) + ' playlist links', 'check');
            }
          });
          syncLinkMode(); U.haptic(6);
          setTimeout(() => { try { xin.focus(); } catch (e) {} }, 40);
        }));
        const collectLinks = () => {
          const parts = [String(inp && inp.value || '')];
          if (linkRows) linkRows.querySelectorAll('input').forEach((x) => parts.push(String(x.value || '')));
          return parts.join('\n');
        };
        if (opts && opts.resume) { try { inp.value = ''; inp.disabled = true; } catch (e) {} }
        let paintRaf = 0;
        function paint() {
          if (paintRaf) return;
          paintRaf = requestAnimationFrame(() => {
            paintRaf = 0;
            if (!stage.isConnected) return;
            if (state.phase === 'idle') { stage.innerHTML = ''; go.style.display = ''; return; }
            go.style.display = 'none';
            if (state.phase === 'reading') {
              stage.innerHTML = `<div class="sp-prog"><div class="sp-prog-head"><b>Reading the Spotify playlist…</b><span>${ico('spotify', 15)}</span></div>
                <i class="sp-bar wait"><b></b></i><div class="sp-sub">Fetching name and track list</div></div>`;
            } else if (state.phase === 'matching') {
              const pct = state.total ? Math.round(state.done / state.total * 100) : 0;
              stage.innerHTML = `<div class="sp-prog"><div class="sp-prog-head"><b class="ellip">${esc(state.name)}</b><span>${state.done} / ${state.total}</span></div>
                <i class="sp-bar"><b style="width:${pct}%"></b></i>
                <div class="sp-sub">Matching songs on YouTube Music · ${state.matched.length} found${state.misses.length ? ` · ${state.misses.length} missing` : ''}</div>
                <button class="btn btn-glass btn-sm" data-sp-cancel style="margin-top:10px">Stop</button></div>`;
              const c = stage.querySelector('[data-sp-cancel]');
              if (c) c.addEventListener('click', () => { state.cancelled = true; c.disabled = true; c.textContent = 'Stopping…'; });
            } else if (state.phase === 'saving') {
              stage.innerHTML = `<div class="sp-prog"><div class="sp-prog-head"><b>Building playlist…</b><span>${ico('plus', 15)}</span></div><i class="sp-bar wait"><b></b></i></div>`;
            } else if (state.phase === 'done') {
              renderDone();
            } else if (state.phase === 'error') {
              stage.innerHTML = `<div class="sp-err"><span>${ico('sad', 16)}</span><div><b>Could not import</b><p>${esc(state.error || 'Something went wrong')}</p></div></div>`;
              go.style.display = '';
              go.querySelector('span').textContent = 'Try again';
            }
          });
        }

        async function run() {
          const rawText = collectLinks().trim();
          if (!rawText) { UI.toast('Paste a Spotify playlist link first', 'sad'); inp.focus(); return; }
          const parsed = spParseLinks(rawText);
          if (!parsed.length) {
            UI.toast('That does not look like a Spotify playlist link', 'sad'); inp.focus(); return;
          }
          /* v3.3.3: every import runs in the background. The sheet closes and
             the floating banner above the mini player / menu shows live progress;
             tapping it opens the song list with AI auto-add + Skip. */
          stopPreview();
          const job = startSpotifyBg(parsed);
          if (!job) return;
          UI.toast(parsed.length > 1 ? ('Importing ' + parsed.length + ' playlists in the background') : 'Importing in the background — tap the banner to watch', 'download');
          try { s.close(); } catch (e) {}
          return;
          const url = parsed[0];
          stopPreview();
          state = { phase: 'reading', name: '', total: 0, done: 0, matched: [], misses: [], error: '', playlist: null, cancelled: false, rateLimited: false, _focusMiss: null };
          inp.blur(); inp.disabled = true; paint();
          let d;
          try { d = await API.get('/api/spotify', { url }, { timeout: 30000 }); }
          catch (e) { d = { error: (e && e.message) || 'Network error' }; }
          if (state.cancelled) return;
          if (!d || d.error) {
            state.phase = 'error'; state.error = (d && d.error) || 'Could not read that Spotify link'; inp.disabled = false; paint(); return;
          }
          const tracks = (d.tracks || []).filter((t) => t && t.title);
          if (!tracks.length) {
            state.phase = 'error'; state.error = 'That playlist has no tracks MOETIFY can read (it may be empty or region-locked).'; inp.disabled = false; paint(); return;
          }
          state.name = d.name || 'Spotify playlist';
          state.total = tracks.length;
          state.phase = 'matching';
          paint();

          /* One song at a time with a short breath between requests: big
             playlists import reliably without tripping YouTube Music's
             search rate limit. */
          const results = new Array(tracks.length).fill(null);
          const missIdx = {};
          let broke = false;
          for (let i = 0; i < tracks.length; i++) {
            if (state.cancelled) break;
            const tr = tracks[i];
            let r = null;
            try {
              r = await API.get('/api/spotifymatch', {
                title: tr.title, artist: tr.artist || '', duration_sec: tr.duration_sec || 0,
              }, { timeout: 25000 });
              if (r && r.error === 'rate_limited') {
                state.rateLimited = true; broke = true;
                break;
              }
            } catch (e) { r = null; }
            if (r && r.track) results[i] = r.track;
            else { state.misses.push(missEntry(tr, false)); missIdx[i] = 1; }
            state.done++;
            state.matched = results.filter(Boolean);
            paint();
            await new Promise((res) => setTimeout(res, 650));
          }
          if (state.cancelled) return;
          if (broke) {
            for (let i = 0; i < tracks.length; i++) {
              if (!results[i] && !missIdx[i]) { state.misses.push(missEntry(tracks[i], true)); missIdx[i] = 1; }
            }
          }
          state.done = Math.max(state.done, state.total);

          /* de-duplicate matches, keep the Spotify order */
          const seen = {}, matched = [];
          for (const t of results) {
            if (!t || !t.video_id || seen[t.video_id]) continue;
            seen[t.video_id] = 1; matched.push(t);
          }
          state.matched = matched;
          if (!matched.length && !state.misses.length) {
            state.phase = 'error';
            state.error = state.rateLimited
              ? 'YouTube Music asked us to slow down after too many searches. Wait a minute, then tap Try again.'
              : 'None of those songs could be matched on YouTube Music. Try another playlist.';
            inp.disabled = false; paint(); return;
          }
          state.phase = 'saving'; paint();
          try {
            const want = String(state.name || 'Spotify playlist').trim().slice(0, 80) || 'Spotify playlist';
            let p = L.playlistsAll().find((x) => x.name.trim().toLowerCase() === want.toLowerCase());
            if (!p) {
              p = L.createPlaylist(want, matched);
            } else {
              for (const t of matched) { try { L.addToPlaylist(p.id, t); } catch (e) {} }
            }
            state.playlist = p;
            state.phase = 'done';
            UI.toast(`Imported "${p.name}" - ${matched.length} songs`, 'check');
            paint();
          } catch (e) {
            state.phase = 'error'; state.error = 'Could not save the playlist'; inp.disabled = false; paint();
          }
        }

        /* ── missing songs resolver (auto search + manual add) ───── */
        function renderDone() {
          const missingLeft = state.misses.filter((m) => m && m.status !== 'added').length;
          const addedNow = state.misses.filter((m) => m && m.status === 'added').length;
          const rows = state.misses.map((m, idx) => {
            const st = m.status || 'missing';
            const song = `<div class="sp-miss-song"><b class="ellip">${esc(m.title || 'Unknown')}</b><span class="ellip">${esc(m.artist || '')}${m.skipped ? ' - skipped' : ''}</span></div>`;
            let body = '';
            if (st === 'added') {
              const at = m.added || {};
              body = `<div class="sp-miss-added">${ico('check', 13)}<span class="ellip">Added${at.title ? ': ' + esc(at.title) : ''}${at.artist ? ' - ' + esc(at.artist) : ''}</span></div>`;
            } else if (st === 'searching') {
              body = `<div class="sp-miss-note"><i class="sp-spin"></i> Searching MOETIFY...</div>`;
            } else if (st === 'typing') {
              body = `${m.error ? `<div class="sp-miss-note err">${esc(m.error)}</div>` : ''}
                <div class="sp-miss-search"><label class="field sp-mini-field">${ico('search', 15)}<input data-sp-q="${idx}" value="${esc(m.query || missQuery(m))}" placeholder="Song or artist" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
                <div class="sp-miss-actions"><button class="btn btn-primary btn-sm" data-sp-qgo="${idx}">${ico('search', 13)} Search</button><button class="btn btn-glass btn-sm" data-sp-qcancel="${idx}">Cancel</button></div></div>`;
            } else if (st === 'results') {
              const cands = (m.candidates || []).slice(0, 8);
              body = `<div class="sp-miss-note">${esc(m.error || 'Pick the right match:')}</div>
                <div class="sp-cands">${cands.map((c, ci) => {
                  const th = c.thumbnail || c.thumb || '';
                  const tu = th ? ((window.U && U.artUrl) ? U.artUrl(th, 120) : th) : '';
                  const playRef = idx + ':' + ci;
                  const pOn = preview.key === playRef && preview.audio && !preview.audio.paused;
                  const pLoad = preview.key === playRef && preview.loading;
                  const ok = c._spOk !== false;
                  return `<div class="sp-cand${ok ? '' : ' off'}">
                    <button class="sp-cand-play${pOn ? ' on' : ''}${pLoad ? ' loading' : ''}" data-sp-prev="${playRef}" aria-label="Preview ${esc(c.title || 'song')}">${pLoad ? '<i class="sp-spin"></i>' : ico(pOn ? 'pause' : 'play', 14)}</button>
                    ${tu ? `<img class="sp-cand-thumb" src="${esc(tu)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">` : `<span class="sp-cand-thumb" aria-hidden="true">${ico('music', 15)}</span>`}
                    <div class="sp-cand-txt"><b class="ellip">${esc(c.title || 'Unknown')}</b><span class="ellip">${esc(c.artist || '')}${c.duration_sec ? ' - ' + fmtTime(c.duration_sec) : ''}${ok ? '' : ' - different version'}</span></div>
                    <button class="btn btn-primary btn-sm" data-sp-pick="${idx}:${ci}">${ico('plus', 13)} Add</button></div>`;
                }).join('')}</div>
                <div class="sp-miss-actions"><button class="btn btn-glass btn-sm" data-sp-auto="${idx}">${ico('search', 13)} Auto search again</button><button class="btn btn-glass btn-sm" data-sp-manual="${idx}">${ico('search', 13)} Try another search</button></div>`;
            } else if (st === 'none') {
              body = `<div class="sp-miss-note err">${esc(m.error || 'No match found on MOETIFY. Try Manual add.')}</div>
                <div class="sp-miss-actions"><button class="btn btn-primary btn-sm" data-sp-manual="${idx}">${ico('plus', 13)} Manual add</button><button class="btn btn-glass btn-sm" data-sp-auto="${idx}">${ico('search', 13)} Auto search again</button></div>`;
            } else {
              body = `<div class="sp-miss-actions"><button class="btn btn-primary btn-sm" data-sp-auto="${idx}">${ico('search', 13)} Auto search</button><button class="btn btn-glass btn-sm" data-sp-manual="${idx}">${ico('plus', 13)} Manual add</button></div>`;
            }
            return `<div class="sp-miss-item" data-miss="${idx}">${song}${body}</div>`;
          }).join('');
          const bits = [`${state.matched.length} of ${state.total} matched`];
          if (addedNow) bits.push(`${addedNow} added manually`);
          if (missingLeft) bits.push(`${missingLeft} still missing`);
          stage.innerHTML = `<div class="sp-done">
            <div class="sp-done-head"><span class="sp-ok">${ico('check', 17)}</span><div><b class="ellip">${esc(state.name)}</b><span>${state._spBgOpen ? 'Spotify import' : 'Saved to your Library'} - ${state._spBgOpen ? (state.misses.length + ' song' + (state.misses.length === 1 ? '' : 's') + ' could not be matched') : bits.join(' - ')}</span></div></div>
            ${state.misses.length ? `<div class="sp-miss"><b>${state.misses.length} song${state.misses.length === 1 ? '' : 's'} could not be matched</b><div class="sp-miss-sub">Search each missing song in MOETIFY automatically, or add it manually.</div><div class="sp-miss-list">${rows}</div></div>` : ''}
            <div style="display:flex;gap:8px;margin-top:12px">
              <button class="btn btn-primary btn-sm" data-sp-open style="flex:1">${ico('play', 15)} Open playlist</button>
              <button class="btn btn-glass btn-sm" data-sp-close>Done</button>
            </div></div>`;
          if (state._focusMiss != null) {
            const idx = state._focusMiss; state._focusMiss = null;
            setTimeout(() => {
              const input = stage.querySelector('[data-sp-q="' + idx + '"]');
              if (input) { try { input.focus(); input.setSelectionRange(input.value.length, input.value.length); } catch (e) {} }
            }, 60);
          }
        }

        /* ── in-sheet audio preview (listen before adding) ───────── */
        function candAt(ref) {
          const bits = String(ref || '').split(':');
          const m = state.misses[Number(bits[0])];
          const c = m && m.candidates && m.candidates[Number(bits[1])];
          return (c && c.video_id) ? c : null;
        }
        async function togglePreview(ref) {
          if (!candAt(ref)) return;
          if (preview.key === ref && preview.audio) {
            if (preview.audio.paused) { try { await preview.audio.play(); } catch (e) {} }
            else { try { preview.audio.pause(); } catch (e) {} }
            paintPreview(); return;
          }
          stopPreview();
          preview.key = ref; preview.loading = true; paintPreview();
          const c = candAt(ref);
          let okStream = false;
          try {
            const r = await API.get('/api/stream', { id: c.video_id, fresh: 0 }, { timeout: 20000 });
            okStream = !!(r && r.url);
          } catch (e) { okStream = false; }
          if (preview.key !== ref) return;
          if (!okStream) {
            preview = { audio: null, key: '', loading: false };
            paintPreview();
            UI.toast('Preview unavailable for this one', 'sad');
            return;
          }
          const a = new Audio();
          a.preload = 'auto';
          a.src = API.url('/api/audio', { id: c.video_id, r: Date.now() });
          preview.audio = a; preview.loading = false;
          a.addEventListener('ended', () => { if (preview.audio === a) { preview.audio = null; preview.key = ''; paintPreview(); } });
          a.addEventListener('error', () => { if (preview.audio === a) { preview.audio = null; preview.key = ''; paintPreview(); } });
          try { await a.play(); } catch (e) {}
          paintPreview();
        }

        function addMissTrack(idx, track) {
          const m = state.misses[idx];
          const p = (m && m.playlistId && L.getPlaylist(m.playlistId)) || state.playlist;
          if (!m || !p || !track || !track.video_id) return;
          stopPreview();
          let ok = true;
          try {
            if (!L.inPlaylist(p.id, track.video_id)) ok = L.addToPlaylist(p.id, track);
          } catch (e) { ok = false; }
          if (!ok) { m.error = 'Could not add that song. Pick another match.'; renderDone(); return; }
          m.status = 'added'; m.added = track; m.candidates = []; m.error = ''; m.skipped = false;
          /* keep the background-import dock's missing count in step */
          try {
            if (spBg && Array.isArray(spBg.misses)) {
              spBg.misses.forEach((bm) => {
                if (bm.status !== 'added' && bm.title === m.title && bm.artist === m.artist && (!m.playlistId || bm.playlistId === m.playlistId)) { bm.status = 'added'; bm.added = track; }
              });
              spBgSave(); spDockSchedule();
            }
          } catch (e) {}
          UI.toast('Added "' + (track.title || m.title) + '"', 'check');
          try { if (window.Views && Views.refreshLocalDetail) Views.refreshLocalDetail(); } catch (e) {}
          renderDone();
        }

        async function autoSearch(idx) {
          const m = state.misses[idx];
          if (!m || !(state.playlist || (m.playlistId && L.getPlaylist(m.playlistId)))) return;
          m.status = 'searching'; m.error = ''; renderDone();
          let failed = false;
          const tryQ = async (q) => {
            try {
              const d = await API.get('/api/search', { q, scope: 'songs', limit: 8 }, { timeout: 30000 });
              return (d && d.tracks) || [];
            } catch (e) { failed = true; return []; }
          };
          let tracks = await tryQ(missQuery(m));
          if (!tracks.length && m.artist && m.title) tracks = await tryQ(m.title);
          if (state.misses[idx] !== m) return;
          if (!tracks.length) {
            m.status = 'none';
            m.error = failed ? 'Search failed. Check your connection or try Manual add.' : 'No match found on MOETIFY. Use Manual add to search with a different spelling.';
            renderDone(); return;
          }
          /* v2.8.4 strict gates: same base title, same artist, same length,
             no slowed/reverb/sped-up/cover/karaoke/short clip. Only a track
             that passes every gate is auto-added; everything else is offered
             for manual picking with its picture and a preview button. */
          const want = { title: m.title, artist: m.artist, duration_sec: m.duration_sec };
          const ranked = strictRank(want, tracks);
          ranked.forEach((r) => { r.c._spOk = !!r.ok; });
          const exact = ranked.filter((r) => r.ok);
          if (exact.length) {
            addMissTrack(idx, exact[0].c);
            return;
          }
          const shown = ranked.slice(0, 12).map((r) => r.c);
          m.status = 'results';
          m.candidates = shown.length ? shown : tracks.slice(0, 8).map((c) => { c._spOk = false; return c; });
          m.error = 'No exact same-artist, same-length match was auto-added. Pick the right one below or search again:';
          renderDone();
        }

        function manualSearch(idx, query) {
          const m = state.misses[idx];
          if (!m) return;
          const q = String(query || '').trim();
          if (!q) { UI.toast('Type a song or artist to search', 'sad'); return; }
          m.query = q; m.status = 'searching'; m.error = ''; renderDone();
          API.get('/api/search', { q, scope: 'songs', limit: 14 }, { timeout: 30000 }).then((d) => {
            const tracks = (d && d.tracks) || [];
            if (state.misses[idx] !== m) return;
            if (!tracks.length) {
              m.status = 'typing'; state._focusMiss = idx;
              m.error = 'No results for "' + q + '". Try a different spelling.';
              renderDone(); return;
            }
            const ranked = strictRank({ title: m.title, artist: m.artist, duration_sec: m.duration_sec }, tracks);
            ranked.forEach((r) => { r.c._spOk = !!r.ok; });
            m.status = 'results';
            m.candidates = ranked.slice(0, 8).map((r) => r.c);
            m.error = 'Pick the song to add - tap play to listen before adding:';
            renderDone();
          }).catch(() => {
            if (state.misses[idx] !== m) return;
            m.status = 'typing'; state._focusMiss = idx;
            m.error = 'Search failed. Check your connection and try again.';
            renderDone();
          });
        }

        stage.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          const prev = e.target.closest('[data-sp-prev]');
          if (prev) { togglePreview(prev.dataset.spPrev); return; }
          const auto = e.target.closest('[data-sp-auto]');
          if (auto) { stopPreview(); autoSearch(Number(auto.dataset.spAuto)); return; }
          const manual = e.target.closest('[data-sp-manual]');
          if (manual) {
            const idx = Number(manual.dataset.spManual), m = state.misses[idx];
            if (m) { m.status = 'typing'; m.error = ''; if (!m.query) m.query = missQuery(m); state._focusMiss = idx; renderDone(); }
            return;
          }
          const pick = e.target.closest('[data-sp-pick]');
          if (pick) {
            const bits = pick.dataset.spPick.split(':');
            const idx = Number(bits[0]), ci = Number(bits[1]);
            const m = state.misses[idx];
            if (m && m.candidates && m.candidates[ci]) addMissTrack(idx, m.candidates[ci]);
            return;
          }
          const qgo = e.target.closest('[data-sp-qgo]');
          if (qgo) {
            const idx = Number(qgo.dataset.spQgo);
            const input = stage.querySelector('[data-sp-q="' + idx + '"]');
            manualSearch(idx, input ? input.value : '');
            return;
          }
          const qc = e.target.closest('[data-sp-qcancel]');
          if (qc) {
            const idx = Number(qc.dataset.spQcancel), m = state.misses[idx];
            if (m) { m.status = 'missing'; m.error = ''; renderDone(); }
            return;
          }
          const open = e.target.closest('[data-sp-open]');
          if (open) {
            const id = state.playlist && state.playlist.id; s.close();
            if (id) setTimeout(() => { App.goto('library'); setTimeout(() => Views.openLocalPlaylist(id), 220); }, 160);
            return;
          }
          const close = e.target.closest('[data-sp-close]');
          if (close) s.close();
        });
        stage.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          const input = e.target.closest('[data-sp-q]');
          if (!input) return;
          e.preventDefault();
          manualSearch(Number(input.dataset.spQ), input.value);
        });
        go.addEventListener('click', run);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
        if (opts && opts.resume) { try { paint(); } catch (e) {} }
      },
    });
  };

  /* ═══════════════════════ updates & releases ═══════════════════ */
  const DEFAULT_FEED = 'https://tinyurl.com/28gbwjra';
  function appInfo() {
    const N = BRIDGE();
    try { if (N && typeof N.info === 'function') return JSON.parse(N.info()); } catch (e) {}
    return { platform: 'web', version: '3.3.3' };
  }
  function verParts(v) { return String(v || '').replace(/^v/i, '').split(/[.\-+]/).map((x) => parseInt(x, 10) || 0); }
  function cmpVer(a, b) {
    const A = verParts(a), B = verParts(b);
    for (let i = 0; i < 4; i++) { const d = (A[i] || 0) - (B[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  }
  function nextVer(v) {
    const p = verParts(v);
    return `${p[0] || 1}.${p[1] || 0}.${(p[2] || 0) + 1}`;
  }
  const LEGACY_FEEDS = [
    'https://raw.githubusercontent.com/moetify/moetify-releases/main/latest.json',
    'https://raw.githubusercontent.com/moetify/moetify-releases/master/latest.json',
    'https://raw.githubusercontent.com/arbaj54545454-collab/moetify-releases/main/latest.json',
  ];
  function feedUrl() {
    const raw = String(L.pref('updateFeed') || '').trim();
    if (!raw) return DEFAULT_FEED;
    /* Older 1.3.0 builds saved the dead placeholder feed on first check.
       Never let that stale preference shadow the live release feed. */
    if (LEGACY_FEEDS.indexOf(raw) >= 0 || /raw\.githubusercontent\.com\/moetify\/moetify-releases\//i.test(raw)) return DEFAULT_FEED;
    return raw;
  }

  /* v2.5.1: the primary feed (tinyurl → raw.githubusercontent.com) is blocked or
     slow on some mobile carriers, which surfaced as "Update feed unreachable".
     Every release is mirrored on independent CDNs; race the mirrors first and
     fall back to the origin URLs only when all of them fail. */
  const RELEASE_REPO = 'arbaj54545454-collab/moetify-releases';
  const RELEASE_BRANCH = 'main';
  const GH_API_FEED = 'https://api.github.com/repos/' + RELEASE_REPO + '/contents/latest.json?ref=' + RELEASE_BRANCH;
  const FEED_MIRRORS = [
    'https://raw.githack.com/' + RELEASE_REPO + '/' + RELEASE_BRANCH + '/latest.json',
    'https://cdn.statically.io/gh/' + RELEASE_REPO + '/' + RELEASE_BRANCH + '/latest.json',
    'https://gh-proxy.com/https://raw.githubusercontent.com/' + RELEASE_REPO + '/' + RELEASE_BRANCH + '/latest.json',
    'https://cdn.jsdelivr.net/gh/' + RELEASE_REPO + '@' + RELEASE_BRANCH + '/latest.json',
    /* v2.5.4: cdn.jsdelivr.net is blocked on several Indian carriers —
       jsDelivr's alternate PoPs and ghproxy.net stay reachable there. */
    'https://fastly.jsdelivr.net/gh/' + RELEASE_REPO + '@' + RELEASE_BRANCH + '/latest.json',
    'https://gcore.jsdelivr.net/gh/' + RELEASE_REPO + '@' + RELEASE_BRANCH + '/latest.json',
    'https://ghproxy.net/https://raw.githubusercontent.com/' + RELEASE_REPO + '/' + RELEASE_BRANCH + '/latest.json',
  ];
  const FEED_ORIGINS = [
    DEFAULT_FEED,
    'https://raw.githubusercontent.com/' + RELEASE_REPO + '/' + RELEASE_BRANCH + '/latest.json',
    'https://github.com/' + RELEASE_REPO + '/raw/' + RELEASE_BRANCH + '/latest.json',
    /* GitHub's contents API (raw media type) is not on the raw. host blocklist */
    GH_API_FEED,
  ];
  const FEED_MIRROR_HOSTS = {
    'raw.githack.com': 1, 'cdn.statically.io': 1, 'gh-proxy.com': 1, 'cdn.jsdelivr.net': 1,
    'fastly.jsdelivr.net': 1, 'gcore.jsdelivr.net': 1, 'ghproxy.net': 1,
  };
  /* v2.8.7: CDN mirrors cache latest.json for minutes-to-hours after a release.
     The old check raced mirrors first and accepted the first 200 (often a stale
     copy), so "Check for updates" reported an older feed and the startup popup
     never fired. Fresh origins always outrank caching mirrors now. */
  function feedIsFresh(u) {
    const host = feedHost(u);
    return !!host && !FEED_MIRROR_HOSTS[host];
  }
  function isReleaseFeed(u) {
    return /^https?:\/\/(?:tinyurl\.com\/28gbwjra|(?:raw\.githubusercontent\.com|raw\.githack\.com|cdn\.statically\.io|cdn\.jsdelivr\.net|fastly\.jsdelivr\.net|gcore\.jsdelivr\.net|github\.com|api\.github\.com\/repos|gh-proxy\.com|ghproxy\.net)\/[^?#]*arbaj54545454-collab\/moetify-releases)/i.test(String(u || ''));
  }
  function feedHost(u) {
    try { return new URL(String(u || '')).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; }
  }
  function uniqueUrls(list) {
    const out = [];
    list.forEach((x) => { x = String(x || '').trim(); if (/^https?:\/\//i.test(x) && out.indexOf(x) < 0) out.push(x); });
    return out;
  }
  function feedPlan(u) {
    u = String(u || '').trim();
    const origins = uniqueUrls(FEED_ORIGINS.slice());
    /* v2.5.4: unknown/custom feed: the user's own URL is authoritative, then
       the official origins, then mirrors — a dead custom link still falls back. */
    if (!isReleaseFeed(u)) {
      const wave1 = uniqueUrls((u ? [u] : []).concat(origins));
      const wave2 = uniqueUrls(FEED_MIRRORS.filter((x) => wave1.indexOf(x) < 0));
      return [wave1, wave2];
    }
    /* v2.8.7: fresh origins first (tinyurl → raw, raw, github raw, GitHub API).
       Every caching mirror — including a saved mirror URL — is fallback only. */
    const wave1 = uniqueUrls(origins.filter((x) => feedIsFresh(x)));
    const mirrors = uniqueUrls([u].concat(FEED_MIRRORS));
    const wave2 = uniqueUrls(mirrors.filter((x) => wave1.indexOf(x) < 0));
    return [wave1, wave2];
  }
  /* v2.8.7: one priority race. `run(url)` resolves to {version} or {error}.
     - fresh (non-mirror) answers outrank any mirror answer, even a faster one
     - after the first fresh answer, other fresh origins get `settleMs` to
       report a newer manifest, then the race ends (no 22s two-wave crawl)
     - mirrors are only used when every fresh origin failed/timed out
     - `budget` is a hard ceiling; a hanging host can never stall the check */
  function raceWithPriority(urls, run, budget, settleMs) {
    return new Promise((resolve) => {
      const list = uniqueUrls(urls || []);
      let left = list.length, authLeft = 0, done = false, settle = 0, hard = 0;
      let bestAuth = null, bestAny = null, firstErr = '';
      const finish = (r) => { if (done) return; done = true; clearTimeout(settle); clearTimeout(hard); resolve(r); };
      const finalize = () => {
        const b = bestAuth || bestAny;
        if (b) finish({ j: b.j, via: b.via });
        else finish({ j: null, error: firstErr || 'Update feed unreachable' });
      };
      if (!left) { resolve({ j: null, error: '' }); return; }
      list.forEach((x) => { if (feedIsFresh(x)) authLeft++; });
      hard = setTimeout(finalize, budget);
      const onDone = (x, fresh, j) => {
        if (done) return;
        if (j && !j.error && j.version) {
          const rec = { j, via: x };
          if (fresh) { if (!bestAuth || cmpVer(j.version, bestAuth.j.version) > 0) bestAuth = rec; }
          else if (!bestAny || cmpVer(j.version, bestAny.j.version) > 0) bestAny = rec;
          if (fresh && !settle) settle = setTimeout(finalize, settleMs || 900);
        } else {
          const err = (j && j.error) || '';
          if (!firstErr) firstErr = err;
        }
        if (fresh) authLeft--;
        if (--left === 0) { finalize(); return; }
        /* every authoritative origin has answered or failed — mirrors cannot win */
        if (fresh && authLeft <= 0) finalize();
      };
      list.forEach((x) => {
        const fresh = feedIsFresh(x);
        let p;
        try { p = Promise.resolve(run(x)); } catch (e) { p = Promise.reject(e); }
        p.then((j) => onDone(x, fresh, j)).catch(() => onDone(x, fresh, null));
      });
    });
  }
  function raceFeed(urls, timeout, t) {
    const budget = timeout || 10000;
    return raceWithPriority(urls, (x) => API.get('/api/update', { url: x, t: t || 5 }, { timeout: budget }), budget, 900);
  }
  /* v2.8.5: last-resort feed race through the WebView's own fetch stack.
     If the native HTTP bridge fails (timeouts, redirect refusals on some
     ROMs), the page fetch can still pull the manifest — every release host
     serves it with permissive CORS. */
  function fetchFeedJson(raw, timeoutMs) {
    return new Promise((resolve) => {
      const ctl = new AbortController();
      const timer = setTimeout(() => { try { ctl.abort(); } catch (e) {} }, timeoutMs || 9000);
      const finish = (v) => { clearTimeout(timer); resolve(v); };
      fetch(raw, { cache: 'no-store', signal: ctl.signal }).then((r) => {
        if (!r.ok) { finish({ error: 'HTTP ' + r.status }); return; }
        return r.text().then((text) => {
          let j = null;
          try { j = JSON.parse(text); } catch (e) { finish({ error: 'Bad JSON' }); return; }
          if (j && j.encoding === 'base64' && typeof j.content === 'string') {
            try { const bin = atob(j.content.replace(/\s+/g, '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); j = JSON.parse(new TextDecoder('utf-8').decode(bytes)); } catch (e) { finish({ error: 'Bad JSON' }); return; }
          }
          if (j && j.version) finish({ j });
          else finish({ error: (j && j.error) || 'empty feed' });
        });
      }).catch(() => finish({ error: 'unreachable' }));
    });
  }
  function raceFeedFetch(urls, timeoutMs) {
    const budget = timeoutMs || 9000;
    return raceWithPriority(urls, (raw) => {
      const x = raw + (raw.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now();
      /* v3.0.0: raceWithPriority expects run() to resolve the manifest itself
         (like the native /api/update bridge), while fetchFeedJson resolves
         {j}|{error}. Unwrap here - previously the wrapper had no .version
         and every WebView-fallback check ended as "Update feed unreachable". */
      return fetchFeedJson(x, budget).then((r) => (r && r.j) ? r.j : { error: (r && r.error) || 'unreachable' });
    }, budget, 1200);
  }
  async function firstUpdateFeed(u, opts) {
    const o = opts || {};
    const plan = feedPlan(u);
    /* v2.8.7: fresh origins and stale mirrors race together once, in priority
       order — the old sequential two-wave crawl could wait 22s on a bad link
       and still accepted a cached mirror as the answer. */
    const all = uniqueUrls([].concat(plan[0] || [], plan[1] || []));
    const budget = Math.max(5000, Number(o.timeout) || 9500);
    const r = await raceFeed(all, budget, o.t || 6);
    if (r.j) return r;
    /* native bridge failed everywhere — try the WebView fetch stack */
    const rf = await raceFeedFetch(all, 8000);
    if (rf.j) return rf;
    return { j: null, error: r.error || rf.error || 'Update feed unreachable' };
  }
  /* Build the download candidates for an APK URL: the CDN that answered the
     feed check first, then explicit mirrors, then the remaining mirrors and
     the origin (jsDelivr last — it refuses files over 20 MB). */
  function apkCandidates(apk, viaFeed, extra) {
    const list = Array.isArray(extra) ? extra : [];
    const urls = uniqueUrls(list);
    const src = String(apk || '').trim();
    let m = src.match(/^https?:\/\/(?:raw\.githubusercontent\.com|raw\.githack\.com)\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/);
    if (!m) m = src.match(/^https?:\/\/cdn\.statically\.io\/gh\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/);
    if (!m) m = src.match(/^https?:\/\/(?:cdn\.jsdelivr\.net|fastly\.jsdelivr\.net|gcore\.jsdelivr\.net)\/gh\/([^/]+)\/([^/]+)@([^/]+)\/(.+)$/);
    if (!m) m = src.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/([^/]+)\/(.+)$/);
    if (!m) {
      const w = src.match(/^https?:\/\/(?:gh-proxy\.com|ghproxy\.net)\/(https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+))$/);
      if (w) m = [w[0], w[2], w[3], w[4], w[5]];
    }
    const out = [];
    if (m) {
      const owner = m[1], repo = m[2], branch = m[3], file = m[4];
      const raw = 'https://raw.githubusercontent.com/' + owner + '/' + repo + '/' + branch + '/' + file;
      const byHost = {
        'raw.githubusercontent.com': raw,
        'tinyurl.com': raw,
        'raw.githack.com': 'https://raw.githack.com/' + owner + '/' + repo + '/' + branch + '/' + file,
        'cdn.statically.io': 'https://cdn.statically.io/gh/' + owner + '/' + repo + '/' + branch + '/' + file,
        'gh-proxy.com': 'https://gh-proxy.com/' + raw,
        'ghproxy.net': 'https://ghproxy.net/' + raw,
        'github.com': 'https://github.com/' + owner + '/' + repo + '/raw/' + branch + '/' + file,
        'cdn.jsdelivr.net': 'https://cdn.jsdelivr.net/gh/' + owner + '/' + repo + '@' + branch + '/' + file,
        'fastly.jsdelivr.net': 'https://fastly.jsdelivr.net/gh/' + owner + '/' + repo + '@' + branch + '/' + file,
        'gcore.jsdelivr.net': 'https://gcore.jsdelivr.net/gh/' + owner + '/' + repo + '@' + branch + '/' + file,
      };
      const viaHost = feedHost(viaFeed);
      /* v2.8.5: jsDelivr serves latest.json fine but answers 403 for 23 MB APKs,
         so a jsDelivr feed win must not promote its APK URL to first place. */
      const viaNoApk = /(^|\.)jsdelivr\.net$/i.test(viaHost);
      if (viaHost && byHost[viaHost] && !viaNoApk) out.push(byHost[viaHost]);
      urls.forEach((x) => out.push(x));
      /* v2.8.5: working mirrors first. jsDelivr refuses 23 MB APKs (HTTP 403)
         and ghproxy.net often times out, so both moved to the very end —
         trying them first burned the download budget before a working host. */
      [byHost['gh-proxy.com'], byHost['raw.githack.com'], raw, byHost['github.com'],
       byHost['cdn.statically.io'], byHost['ghproxy.net'],
       byHost['cdn.jsdelivr.net'], byHost['fastly.jsdelivr.net'], byHost['gcore.jsdelivr.net']].forEach((x) => out.push(x));
    } else {
      urls.forEach((x) => out.push(x));
      if (src) out.push(src);
    }
    return uniqueUrls(out);
  }

  function manifestFromForm(o) {
    const p = verParts(o.version);
    const j = {
      app: 'moetify',
      version: String(o.version || '').trim(),
      versionCode: p[0] * 10000 + p[1] * 100 + p[2],
      published: new Date().toISOString().slice(0, 10),
      notes: String(o.notes || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 12),
      apk: String(o.apk || '').trim(),
    };
    if (!j.versionCode) delete j.versionCode;
    return j;
  }

  Sheets.updates = function () {
    const info = appInfo();
    const cur = String(info.version || '3.3.3');
    const nxt = nextVer(cur);
    let phase = 'idle';       // idle | checking | found | downloading | ready | installing | error
    let manifest = null, manifestVia = '', error = '', progress = -1, installMsg = '';
    let dlUrls = [], dlIdx = 0;
    const html = `
      <div class="up-card">
        <div class="up-logo">${U.logo(56)}</div>
        <div style="flex:1;min-width:0">
          <b>MOETIFY <span data-up-cur>v${esc(cur)}</span></b>
          <span>Installed on this device · ${esc(info.platform === 'android' ? 'Android ' + (info.sdk || '') : 'preview')}</span>
        </div>
        <span class="up-pill" data-up-pill>${ico('check', 13)} Installed</span>
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Check for updates</div>
        <div class="set-row"><div class="lbl"><b>Update feed</b><span>The latest.json you publish with each release</span></div></div>
        <label class="field" style="height:44px;margin:0 6px 8px">${ico('link', 16)}<input data-up-feed value="${esc(feedUrl())}" placeholder="https://…/latest.json" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <div style="display:flex;gap:8px;padding:0 6px 6px">
          <button class="btn btn-primary btn-sm" data-up-check style="flex:1">${ico('update', 15)} <span>Check for updates</span></button>
        </div>
        <div id="up-stage" class="up-stage"></div>
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Publish the next version</div>
        <div class="set-row"><div class="lbl"><b>Generate a release manifest</b><span>Upload the new APK somewhere reachable, paste its direct link, and publish the JSON next to it as <code>latest.json</code>. Every installed MOETIFY can then update straight from Settings.</span></div></div>
        <div class="up-form">
          <label class="up-f"><span>New version</span><input data-pub-ver value="${esc(nxt)}" inputmode="decimal" autocomplete="off"></label>
          <label class="up-f"><span>Direct APK link</span><input data-pub-apk placeholder="https://…/MOETIFY-${esc(nxt)}.apk" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label class="up-f"><span>What's new (one line each)</span><textarea data-pub-notes rows="3" placeholder="Sped-up playlist scrolling&#10;Download progress chip&#10;Bug fixes">${esc('What\'s new in ' + nxt + ':\n')}</textarea></label>
        </div>
        <div style="display:flex;gap:8px;padding:0 6px 8px">
          <button class="btn btn-glass btn-sm" data-pub-go style="flex:1">${ico('sparkle', 15)} Generate manifest</button>
        </div>
        <div id="pub-stage" class="up-stage"></div>
      </div>

      <div class="dl-note" style="padding:0 8px 10px">${ico('sparkle', 12)} Updates are downloaded inside MOETIFY and handed to Android's installer. Android may ask you once to allow installs from MOETIFY — that permission is only used for this.</div>`;

    UI.sheet({
      title: 'Updates', sub: 'Install the next version from here', html,
      onMount(s) {
        const stage = s.body.querySelector('#up-stage');
        const pubStage = s.body.querySelector('#pub-stage');
        const feedInp = s.body.querySelector('[data-up-feed]');
        const checkBtn = s.body.querySelector('[data-up-check]');
        const pill = s.body.querySelector('[data-up-pill]');
        let pubRaf = 0, upRaf = 0;

        function setPill(kind) {
          if (kind === 'found') { pill.innerHTML = ico('sparkle', 13) + ' Update'; pill.dataset.kind = 'found'; }
          else if (kind === 'ready') { pill.innerHTML = ico('check', 13) + ' Ready'; pill.dataset.kind = 'ready'; }
          else if (kind === 'error') { pill.innerHTML = ico('sad', 13) + ' Error'; pill.dataset.kind = 'error'; }
          else { pill.innerHTML = ico('check', 13) + ' Installed'; pill.dataset.kind = ''; }
        }
        function paintUp() {
          if (upRaf) return; upRaf = requestAnimationFrame(() => { upRaf = 0; paintNow(); });
        }
        function paintNow() {
          if (!stage.isConnected) return;
          if (phase === 'checking') {
            setPill('');
            stage.innerHTML = `<div class="sp-prog"><div class="sp-prog-head"><b>Checking the feed…</b><span>${ico('update', 15)}</span></div><i class="sp-bar wait"><b></b></i></div>`;
          } else if (phase === 'error') {
            setPill('error');
            stage.innerHTML = `<div class="sp-err"><span>${ico('sad', 16)}</span><div><b>Update check failed</b><p>${esc(error || 'Could not read the feed')}</p></div></div>`;
          } else if (manifest && (phase === 'found' || phase === 'downloading' || phase === 'installing')) {
            const rawNotes = manifest.notes;
            const notesList = Array.isArray(rawNotes)
              ? rawNotes
              : String(rawNotes || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
            const notes = notesList.map((n) => `<li>${esc(n)}</li>`).join('');
            const pct = progress >= 0 ? progress : 0;
            const dling = phase === 'downloading';
            const installing = phase === 'installing';
            const ready = progress >= 0;
            const busy = dling || installing;
            setPill(ready || installing ? 'ready' : 'found');
            stage.innerHTML = `<div class="up-found">
              <div class="up-found-head"><span class="sp-ok">${ico('sparkle', 16)}</span><div><b>Version ${esc(manifest.version)} is available</b><span>Installed: v${esc(cur)}${manifest.published ? ' · ' + esc(manifest.published) : ''}</span></div></div>
              ${notes ? `<ul class="up-notes">${notes}</ul>` : ''}
              ${dling ? `<div class="up-dl"><i class="sp-bar"><b style="width:${Math.max(2, Math.min(100, pct))}%"></b></i><span>${progress >= 0 ? 'Downloading update · ' + pct + '%' : 'Opening the download…'}</span></div>` : ''}
              ${installing ? `<div class="up-dl"><i class="sp-bar wait"><b></b></i><span>${esc(installMsg || 'Opening Android installer…')}</span></div>` : ''}
              ${!busy && ready ? `<div class="up-dl"><i class="sp-bar"><b style="width:100%"></b></i><span>Update downloaded · ready to install</span></div>` : ''}
              <div style="display:flex;gap:8px;margin-top:10px">
                <button class="btn btn-primary btn-sm" data-up-install style="flex:1" ${busy ? 'disabled' : ''}>${ico('download', 15)} ${busy ? 'Please wait…' : (ready ? 'Install update' : 'Download & install')}</button>
              </div>
              <div class="dl-note" style="padding-top:8px">${ico('sparkle', 11)} ${busy ? (installing ? 'Android is opening the installer. Confirm the update there.' : 'MOETIFY is downloading the APK in the background…') : ready ? (installMsg ? esc(installMsg) : 'Update downloaded. Tap Install to hand it to Android.') : 'MOETIFY downloads the APK in the background, then Android asks you to confirm the install.'}</div>
            </div>`;
            const ib = stage.querySelector('[data-up-install]');
            if (ib) {
              ib.disabled = busy;
              ib.addEventListener('click', () => {
                if (phase === 'downloading' || phase === 'installing') return;
                if (progress >= 0) installUpdate(); else downloadUpdate();
              });
            }
          } else if (phase === 'latest') {
            setPill('');
            stage.innerHTML = `<div class="up-found">
              <div class="up-found-head"><span class="sp-ok">${ico('check', 16)}</span><div><b>You're on the latest version</b><span>Installed v${esc(cur)}${manifest && manifest.version ? ' · feed has v' + esc(manifest.version) : ''}</span></div></div>
              <div class="dl-note" style="padding:7px 0 6px">${ico('sparkle', 11)} No update needed. When a newer version is published, it will show up here.</div>
            </div>`;
          } else if (phase === 'idle') {
            setPill('');
            stage.innerHTML = `<div class="up-idle">${ico('sparkle', 13)} Tap <b>Check for updates</b> to look for the next version published on your feed.</div>`;
          }
        }
        function paintPub() {
          if (pubRaf) return; pubRaf = requestAnimationFrame(() => { pubRaf = 0; paintPubNow(); });
        }
        function paintPubNow() {
          if (!pubStage.isConnected) return;
          const j = pubStage._manifest;
          if (!j) { pubStage.innerHTML = ''; return; }
          pubStage.innerHTML = `<div class="up-pub">
            <div class="up-pub-head"><b>latest.json</b><span>Serves every installed MOETIFY</span></div>
            <pre data-pub-json>${esc(JSON.stringify(j, null, 2))}</pre>
            <div style="display:flex;gap:8px;margin-top:8px">
              <button class="btn btn-primary btn-sm" data-pub-copy style="flex:1">${ico('share', 15)} Copy manifest</button>
              <button class="btn btn-glass btn-sm" data-pub-use>${ico('update', 15)} Use as my feed</button>
            </div>
            <div class="dl-note" style="padding-top:8px">${ico('sparkle', 11)} Upload the APK at the link above and save this file as <b>latest.json</b> in the same place, then set the Update feed above to that file's URL. Keep the full URL to <b>latest.json</b> in the feed field.</div>
          </div>`;
          pubStage.querySelector('[data-pub-copy]').addEventListener('click', async () => {
            const ok = await copyText(JSON.stringify(j, null, 2));
            UI.toast(ok ? 'Manifest JSON copied' : 'Clipboard unavailable', ok ? 'check' : 'sad');
          });
          pubStage.querySelector('[data-pub-use]').addEventListener('click', () => {
            const base = j.apk.replace(/[^/]+(\?.*)?$/, '');
            if (!/^https?:\/\//i.test(base)) { UI.toast('Add a direct APK link first', 'sad'); return; }
            const u = base + 'latest.json';
            feedInp.value = u;
            L.pref('updateFeed', u);
            UI.toast('Feed set — tap Check for updates', 'check');
          });
        }

        /* ── check ─────────────────────────────────────────────── */
        checkBtn.addEventListener('click', async () => {
          if (phase === 'checking' || phase === 'downloading') return;
          const u = String(feedInp.value || '').trim();
          if (!/^https?:\/\//i.test(u)) { UI.toast('Enter the full https:// link to latest.json', 'sad'); feedInp.focus(); return; }
          L.pref('updateFeed', u);
          phase = 'checking'; error = ''; manifest = null; manifestVia = ''; dlUrls = []; progress = -1; paintNow();
          const res = await firstUpdateFeed(u);
          if (!s.el.isConnected) return;
          const j = res.j;
          if (!j) { phase = 'error'; error = res.error || 'Update feed unreachable'; paintNow(); return; }
          if (!j.version) { phase = 'error'; error = 'Feed JSON has no "version" field'; paintNow(); return; }
          if (!/^https?:\/\//i.test(String(j.apk || ''))) { phase = 'error'; error = 'Feed JSON has no full "apk" link'; paintNow(); return; }
          manifest = j; manifestVia = res.via || '';
          dlUrls = apkCandidates(j.apk, manifestVia, j.apkMirrors);
          if (cmpVer(j.version, cur) < 0) {
            phase = 'error'; error = `The feed points to v${j.version}, older than the installed v${cur}. Use a newer version.`; paintNow(); return;
          }
          if (cmpVer(j.version, cur) === 0) {
            phase = 'latest'; error = ''; paintNow(); return;
          }
          phase = 'found'; paintNow();
        });

        /* ── download → install ────────────────────────────────── */
        function downloadUpdate() {
          const N = BRIDGE();
          if (!N || typeof N.downloadUpdate !== 'function') { UI.toast('In-app updates are available in the Android app', 'sad'); return; }
          if (!manifest || !manifest.apk) return;
          if (!dlUrls.length) dlUrls = apkCandidates(manifest.apk, manifestVia, manifest.apkMirrors);
          dlIdx = 0;
          const rid = 'up' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          const fail = (err) => {
            delete window.__moetifyUpdate[rid];
            phase = 'error'; error = 'Download failed' + (err ? ' — ' + String(err).slice(0, 44) : ''); progress = -1;
            UI.toast('Update download failed', 'sad'); paintUp();
          };
          const attempt = () => {
            try { N.downloadUpdate(rid, dlUrls[dlIdx]); return true; } catch (e) { return false; }
          };
          window.__moetifyUpdate = window.__moetifyUpdate || {};
          window.__moetifyUpdate[rid] = (ph, pct, msg, err) => {
            if (!s.el.isConnected) { delete window.__moetifyUpdate[rid]; return; }
            if (ph === 'progress') { progress = pct == null ? -1 : pct; paintUp(); return; }
            if (ph === 'done') {
              delete window.__moetifyUpdate[rid];
              progress = 100;
              UI.toast('Update downloaded — install when ready', 'check');
              paintUp();
              installUpdate(); // hand straight to the Android installer
              return;
            }
            /* this mirror failed — try the next one before giving up */
            if (dlIdx + 1 < dlUrls.length) {
              while (++dlIdx < dlUrls.length) {
                progress = -1; paintNow();
                if (attempt()) return;
              }
            }
            fail(err || msg || '');
          };
          phase = 'downloading'; progress = -1; paintNow();
          if (!attempt()) {
            while (++dlIdx < dlUrls.length) if (attempt()) return;
            fail('Could not start the download');
          }
        }
        function installUpdate() {
          const N = BRIDGE();
          if (!N || typeof N.installUpdate !== 'function') { UI.toast('Installer bridge unavailable', 'sad'); return; }
          phase = 'installing'; installMsg = 'Opening Android installer…'; paintNow();
          window.__moetifyInstall = (ph, msg) => {
            if (!s.el.isConnected) return;
            if (ph === 'permission') {
              phase = 'found'; installMsg = msg || 'Allow installs from MOETIFY, then tap Install again.';
              UI.toast('Allow installs from MOETIFY, then tap Install again', 'update', { ms: 3600 });
              paintNow();
            } else if (ph === 'error') {
              phase = 'error'; error = msg || 'Android installer could not open'; installMsg = ''; paintNow();
            } else if (ph === 'started') {
              phase = 'found'; installMsg = 'Android installer opened — confirm the update there.';
              UI.toast('Confirm the update in Android', 'update');
              paintNow();
            }
          };
          try { N.installUpdate(); }
          catch (e) { phase = 'error'; error = 'Android installer unavailable'; paintNow(); }
        }

        /* ── publish manifest ──────────────────────────────────── */
        s.body.querySelector('[data-pub-go]').addEventListener('click', () => {
          const v = s.body.querySelector('[data-pub-ver]').value.trim();
          const apk = s.body.querySelector('[data-pub-apk]').value.trim();
          const notes = s.body.querySelector('[data-pub-notes]').value;
          if (!/^\d+\.\d+(\.\d+)?$/.test(v)) { UI.toast('Version should look like 1.3.0', 'sad'); return; }
          if (!/^https?:\/\/.+/i.test(apk)) { UI.toast('Paste the direct https:// link to the new APK', 'sad'); return; }
          if (cmpVer(v, cur) <= 0) { UI.toast(`Version must be newer than installed v${cur}`, 'sad'); return; }
          pubStage._manifest = manifestFromForm({ version: v, notes, apk });
          paintPubNow();
          UI.toast('Manifest ready', 'check');
        });

        paintNow();
      },
    });
  };

  /* ── startup update prompt ─────────────────────────────────────
     On launch, quietly ask the public feed whether a newer build exists.
     When it does, show a monochrome popup whose primary button downloads
     the APK and hands it straight to Android's installer (one tap). A
     "Later" tap or hardware Back dismisses it without nagging again in
     the same session. */
  let startupUpdateBusy = false, startupUpdateDone = false;
  /* v2.8.10: the prompt is remembered for the current app session only. The
     old localStorage key hid it forever after the first "Later"; now every
     fresh launch of an older build asks again. */
  const UPDATE_SEEN_KEY = 'moetify.updatePopupSeen.session';
  const UPDATE_SEEN_LEGACY = 'moetify.updatePopupSeen';
  try { localStorage.removeItem(UPDATE_SEEN_LEGACY); } catch (e) {}
  /* v3.0.1: "Later" is remembered in memory only, for the current page life.
     Nothing persists to sessionStorage/localStorage, so every fresh app open
     (or WebView restore) re-offers a newer published version. Foreground
     resumes force the prompt regardless of this value. */
  let __updSeenMem = '';
  try { sessionStorage.removeItem(UPDATE_SEEN_KEY); } catch (e) {}
  function updateSeenGet() { return __updSeenMem; }
  function updateSeenSet(v) { __updSeenMem = String(v || ''); }
  function normalizeFeedManifest(j) {
    if (!j || typeof j !== 'object') return null;
    const version = String(j.version || '').trim();
    const apk = String(j.apk || '').trim();
    if (!version || !/^https?:\/\//i.test(apk)) return null;
    const notes = Array.isArray(j.notes)
      ? j.notes.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
      : String(j.notes || '').split(/\r?\n/).map((x) => x.replace(/^[-*•]\s*/, '').trim()).filter(Boolean).slice(0, 8);
    const mirrors = Array.isArray(j.apkMirrors) ? j.apkMirrors.map((x) => String(x || '').trim()).filter((x) => /^https?:\/\//i.test(x)).slice(0, 8) : [];
    return { version, apk, notes, published: String(j.published || '').trim(), apkMirrors: mirrors };
  }

  function openUpdatePopup(man, cur, viaFeed) {
    if (!man || document.querySelector('.up-pop')) return null;
    const fresh = cmpVer(man.version, cur) > 0;
    if (!fresh) return null;
    const back = document.createElement('div');
    back.className = 'up-pop-back';
    const card = document.createElement('div');
    card.className = 'up-pop';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'up-pop-title');
    card.innerHTML = `
      <span class="up-pop-aurora" aria-hidden="true"></span>
      <div class="up-pop-head">
        <div class="up-pop-logo">${U.logo(46)}</div>
        <div class="up-pop-headtx">
          <span class="up-pop-kick">${ico('sparkle', 11)} ${fresh ? 'MOETIFY UPDATE' : 'MOETIFY RELEASE'}</span>
          <b id="up-pop-title">${fresh ? 'Version ' + esc(man.version) + ' is ready' : "What's new in v" + esc(man.version)}</b>
        </div>
        <button class="up-pop-x" type="button" data-up-close aria-label="Close update popup">${ico('x', 16)}</button>
      </div>
      <div class="up-pop-main" data-up-main></div>
      <div class="up-pop-actions" data-up-actions></div>`;
    document.body.appendChild(back);
    document.body.appendChild(card);

    const main = card.querySelector('[data-up-main]');
    const actions = card.querySelector('[data-up-actions]');
    let closed = false, phase = 'found', progress = -1, downloaded = false;
    let error = '', installMsg = '', rid = null, installRid = null;

    function dropCallbacks() {
      try { if (rid && window.__moetifyUpdate) delete window.__moetifyUpdate[rid]; } catch (e) {}
      rid = null;
    }
    const layer = {
      close() {
        if (closed) return;
        closed = true;
        dropCallbacks();
        window.__moetifyInstall = null;
        document.removeEventListener('keydown', onKey);
        back.classList.add('out'); card.classList.add('out');
        setTimeout(() => { try { back.remove(); card.remove(); } catch (e) {} }, 300);
      },
    };
    function closePopup() {
      if (closed) return;
      if (phase === 'downloading' || phase === 'installing') { UI.toast('Update is in progress', 'update'); return; }
      UI.closeLayer(layer);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); closePopup(); }
    }
    document.addEventListener('keydown', onKey);

    function paint() {
      if (closed) return;
      card.dataset.phase = phase;
      if (phase === 'found') {
        main.innerHTML = `
          <div class="up-pop-vers">
            <span class="up-pop-from">v${esc(cur)}</span>
            <i>${ico('chev', 15)}</i>
            <span class="up-pop-to">v${esc(man.version)}</span>
          </div>
          <div class="up-pop-meta">
            <span>${ico('bolt', 12)} Faster, smoother playback</span>
            ${man.published ? `<span>${ico('clock', 12)} ${esc(man.published)}</span>` : ''}
          </div>
          ${man.notes.length ? `<div class="up-pop-what"><b>What's new</b><ul class="up-pop-notes">${man.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
          <div class="up-pop-hint">${ico('check', 12)} Downloaded inside MOETIFY · Android installs it over the old version</div>`;
        actions.innerHTML = `
          <button class="btn btn-primary up-pop-btn" type="button" data-up-go>${ico('download', 17)}<span>Update now</span></button>
          <button class="btn btn-glass up-pop-btn up-pop-later" type="button" data-up-close>Later</button>`;
      } else if (phase === 'downloading') {
        const known = progress >= 0;
        const pct = known ? Math.max(0, Math.min(100, Math.round(progress))) : 0;
        main.innerHTML = `
          <div class="up-pop-vers"><span class="up-pop-from">v${esc(cur)}</span><i>${ico('chev', 15)}</i><span class="up-pop-to">v${esc(man.version)}</span></div>
          <div class="up-pop-prog">
            <div class="up-pop-prog-head"><b>${known ? 'Downloading update…' : 'Connecting to the update server…'}</b><span>${known ? pct + '%' : ico('update', 14)}</span></div>
            <i class="up-pop-bar ${known ? '' : 'wait'}"><b style="width:${known ? pct : 38}%"></b></i>
            <div class="up-pop-hint">${ico('sparkle', 12)} Keep MOETIFY open — installing starts automatically</div>
          </div>`;
        actions.innerHTML = `<button class="btn btn-primary up-pop-btn" type="button" disabled>${ico('update', 17)}<span>${known ? 'Downloading ' + pct + '%' : 'Downloading…'}</span></button>`;
      } else if (phase === 'installing') {
        main.innerHTML = `
          <div class="up-pop-install">
            <span class="up-pop-spin">${ico('update', 22)}</span>
            <b>${installMsg ? esc(installMsg) : 'Opening Android installer…'}</b>
            <span>Confirm Install to finish updating to v${esc(man.version)}.</span>
          </div>`;
        actions.innerHTML = `<button class="btn btn-primary up-pop-btn" type="button" disabled>${ico('check', 17)}<span>Opening installer…</span></button>`;
      } else if (phase === 'permission') {
        main.innerHTML = `
          <div class="up-pop-install">
            <span class="up-pop-spin perm">${ico('check', 22)}</span>
            <b>Allow installs from MOETIFY</b>
            <span>${esc(installMsg || 'Turn on "Allow from this source", go back, then tap Open installer.')}</span>
          </div>`;
        actions.innerHTML = `
          <button class="btn btn-primary up-pop-btn" type="button" data-up-go>${ico('update', 17)}<span>Open installer</span></button>
          <button class="btn btn-glass up-pop-btn up-pop-later" type="button" data-up-close>Later</button>`;
      } else if (phase === 'done') {
        main.innerHTML = `
          <div class="up-pop-install">
            <span class="up-pop-spin ok">${ico('check', 22)}</span>
            <b>Installer opened</b>
            <span>Finish the install on Android's screen, then reopen MOETIFY.</span>
          </div>`;
        actions.innerHTML = `<button class="btn btn-primary up-pop-btn" type="button" data-up-close>Done</button>`;
      } else {
        main.innerHTML = `
          <div class="up-pop-err">
            <span>${ico('sad', 20)}</span>
            <div><b>Update didn't finish</b><p>${esc(error || 'The update feed could not be reached.')}</p></div>
          </div>`;
        actions.innerHTML = `
          <button class="btn btn-primary up-pop-btn" type="button" data-up-go>${ico('update', 17)}<span>Try again</span></button>
          <button class="btn btn-glass up-pop-btn up-pop-later" type="button" data-up-close>Later</button>`;
      }
    }

    function startInstall() {
      if (closed) return;
      const N = BRIDGE();
      if (!N || typeof N.installUpdate !== 'function') {
        phase = 'error'; error = 'Installer bridge unavailable'; paint(); return;
      }
      phase = 'installing'; installMsg = ''; paint();
      U.haptic(8);
      const iid = 'inst' + Date.now().toString(36);
      installRid = iid;
      window.__moetifyInstall = (ph, msg) => {
        if (closed || installRid !== iid) return;
        if (ph === 'started') {
          installRid = null;
          phase = 'done'; installMsg = '';
          UI.toast('Android installer opened', 'update', { ms: 2600 });
          paint();
          setTimeout(() => { if (!closed) { UI.closeLayer(layer); } }, 1800);
        } else if (ph === 'permission') {
          phase = 'permission'; installMsg = msg || 'Allow installs from MOETIFY, then tap Open installer.';
          UI.toast('Allow installs from MOETIFY', 'check', { ms: 3000 });
          paint();
        } else if (ph === 'error') {
          phase = 'error'; error = msg || 'Android installer could not open'; paint();
        }
      };
      try { N.installUpdate(); }
      catch (e) { phase = 'error'; error = 'Android installer unavailable'; paint(); }
    }

    function startDownload() {
      if (closed) return;
      if (downloaded) { startInstall(); return; }
      const N = BRIDGE();
      if (!N || typeof N.downloadUpdate !== 'function') {
        UI.toast('In-app updates are available in the Android app', 'sad');
        phase = 'error'; error = 'In-app updates are available in the Android app'; paint(); return;
      }
      phase = 'downloading'; progress = -1; error = ''; paint();
      U.haptic(7);
      const id = 'up' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      rid = id;
      const urls = apkCandidates(man.apk, viaFeed, man.apkMirrors);
      let idx = 0;
      window.__moetifyUpdate = window.__moetifyUpdate || {};
      window.__moetifyUpdate[id] = (ph, pct, msg, err) => {
        if (closed || rid !== id) { try { delete window.__moetifyUpdate[id]; } catch (e) {} return; }
        if (ph === 'progress') {
          progress = pct == null ? -1 : pct;
          paint();
        } else if (ph === 'done') {
          dropCallbacks();
          downloaded = true; progress = 100;
          startInstall();
        } else if (idx + 1 < urls.length) {
          /* mirror failed — try the next download URL */
          while (++idx < urls.length) {
            progress = -1; paint();
            try { N.downloadUpdate(id, urls[idx]); return; } catch (e) {}
          }
          dropCallbacks();
          phase = 'error'; error = err || msg || 'Download failed'; paint();
        } else {
          dropCallbacks();
          phase = 'error'; error = err || msg || 'Download failed'; paint();
        }
      };
      let started = false;
      while (idx < urls.length) {
        try { N.downloadUpdate(id, urls[idx]); started = true; break; } catch (e) { idx++; }
      }
      if (!started) {
        dropCallbacks(); phase = 'error'; error = 'Could not start the download'; paint();
      }
    }

    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-up-close]')) { closePopup(); return; }
      if (e.target.closest('[data-up-go]')) {
        if (phase === 'downloading' || phase === 'installing') return;
        if (phase === 'permission' || downloaded) startInstall();
        else startDownload();
      }
    });
    back.addEventListener('click', () => {
      if (phase === 'downloading' || phase === 'installing') { U.haptic(4); return; }
      closePopup();
    });

    UI.pushLayer(layer);
    /* remembers "Later" for this app session only - the next launch asks again */
    try { updateSeenSet(String(man.version)); } catch (e) {}
    paint();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (closed) return;
      back.classList.add('on'); card.classList.add('on');
      U.haptic(7);
    }));
    return { close: closePopup, card };
  }

  async function checkStartupUpdate(opts) {
    const o = opts || {};
    if (startupUpdateBusy) return null;
    /* the first-run launch film owns the screen until it closes */
    if (window.LaunchFilm && LaunchFilm.isOpen && LaunchFilm.isOpen()) return null;
    if (document.querySelector('.up-pop')) return null;
    startupUpdateBusy = true;
    const cur = String(appInfo().version || '1.3.0');
    const u = String(o.url || feedUrl() || '').trim();
    const res = await firstUpdateFeed(u, { timeout: o.timeout || 9000 });
    startupUpdateBusy = false;
    const j = res.j;
    if (!j || j.error) return null;
    const man = normalizeFeedManifest(j);
    if (!man) return null;
    /* already installed, older, or already offered for this exact version */
    if (cmpVer(man.version, cur) <= 0) { if (!o.force) startupUpdateDone = true; return null; }
    if (!o.force && startupUpdateDone) return null;
    let seen = '';
    try { seen = updateSeenGet(); } catch (e) {}
    /* A normal check stays quiet after "Later" for this session; a forced
       check (app brought back to the foreground) always re-offers an update
       to a still-older install. */
    if (!o.force && seen === man.version) { startupUpdateDone = true; return null; }
    /* the feed being reachable again clears the once-per-launch latch so a
       newly published build during the same session can still be offered */
    startupUpdateDone = false;
    if (!o.force) startupUpdateDone = true;
    openUpdatePopup(man, cur, res.via || '');
    return man;
  }

  /* expose for tests and wiring */
  try {
    window.addEventListener('moetify:perf', function (ev) {
      if (ev && ev.detail && ev.detail.extreme) { try { stopVideoMode(); } catch (e) {} }
    });
  } catch (e) {}

  window.Features = {
    startDownload, downloadPlaylist, cancelPlaylistDownload, isStreamable, fileBase,
    cmpVer, nextVer, manifestFromForm, checkStartupUpdate, openUpdatePopup,
    videoForSong: fetchVideo,
    retryVideoMp4,
    downloadedFile(track) {
      if (!track || !track.video_id) return '';
      try {
        if (!L.isDownloaded(track.video_id)) return '';
        const d = L.downloaded(track.video_id) || {};
        return String(d.file || d.name || '');
      } catch (e) { return ''; }
    },
    toggleVideoMode, startVideoMode, stopVideoMode,
    prewarmVideo,
    /* v2.8.2: warm the next track's 360p video URL while the current song
       plays, so switching in video mode doesn't pay a cold resolve. */
    warmVideo(track) {
      try {
        if (!track || !isStreamable(track) || L.pref('dataSaver')) return;
        fetchVideo(track, { maxH: VIDEO_START_H }).catch(() => {});
      } catch (e) {}
    },
    prefersVideo: wantsVideo,
    alwaysVideoOn,
    videoModeActive() { return !!vidState.active; },
    videoLoading() { return !!vidState.loading; },
    videoFailed() { return !!(vidState.active && vidState.failed); },
    videoStarted() { return !!(vidState.active && vidState.started); },
    videoBox() { return vidState.box; },
    currentVersion() { return String(appInfo().version || '3.3.3'); },
    feedUrl, feedPlan, firstUpdateFeed, apkCandidates,
    spotifyImport: {
      state: () => spBg,
      hubOpen: () => spHubOpen,
      toggle: () => spHubToggle(),
      close: () => spHubClose(),
      autoAll: () => spAutoAll(spBg),
      autoOne: (i) => spAutoOne(spBg, i),
      skipAll: () => spSkipAll(spBg),
      skipOne: (i) => spSkipOne(spBg, i),
      dismiss: () => spBgDismiss(),
    },
  };
  /* v2.5: listen from boot so the next song's 360p video URL is already warm
     before Now Playing opens or the listener switches audio -> video */
  function prewarmVideo() { try { ensureVideoHooks(); } catch (e) {} }
  try { prewarmVideo(); } catch (e) {}
})();
