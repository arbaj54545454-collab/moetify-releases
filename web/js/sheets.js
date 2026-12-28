/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · sheets.js — queue, track menu, playlists, settings, sound,
   sleep, speed, ambient, podcasts, command palette, share
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { esc, ico, artUrl, fmtTime, fmtTotal, fmtAgo, pick } = U;
  const Sheets = {};

  /* ═══════════════════════ helpers ═══════════════════════ */
  function ctxHeader(t) {
    const art = artUrl(t.thumbnail, 200);
    return `<div class="ctx-track">
      <div class="art">${art ? `<img src="${esc(art)}" alt="" onerror="this.style.opacity='0'">` : ''}</div>
      <div style="flex:1;min-width:0"><div class="tt ellip">${esc(t.title || 'Unknown')}</div><div class="ts ellip">${esc(t.artist || '')}${t.album ? ' · ' + esc(t.album) : ''}</div></div>
    </div>`;
  }
  function chipRow(items, active) {
    return `<div class="opt-grid">${items.map((it) => `<button class="chip ${it.v === active ? 'accent-on' : ''}" data-val="${esc(String(it.v))}">${esc(it.l)}</button>`).join('')}</div>`;
  }

  /* ═══════════════════════ QUEUE ═══════════════════════ */
  Sheets.queue = function () {
    let offs = [];
    UI.sheet({
      title: 'Up Next', sub: '', flush: true,
      html: `<div id="q-body"></div>`,
      onMount(s) {
        const body = s.body;
        const paint = () => {
          const cur = Player.current;
          const q = Player.queue;
          if (!cur) { body.innerHTML = `<div class="empty" style="padding:34px 16px"><div class="orb-ico">${ico('queue', 28)}</div><h4>Queue is empty</h4><p>Play something and it will show up here.</p></div>`; return; }
          /* v1.6.1: the real upcoming order — follows shuffle order and wraps
             on repeat-all exactly like playback, shared with NP + Home. */
          let up = [];
          if (window.PlayerUI && PlayerUI.upcomingFromState) {
            try { up = PlayerUI.upcomingFromState(Player.S, 200) || []; } catch (e) { up = []; }
          }
          if (!up.length && q.length > 1) {
            const at = Math.max(0, Number(Player.S.idx) || 0);
            for (let k = at + 1; k < q.length; k++) up.push({ t: q[k], i: k });
            if (Player.S.repeat === 'all') for (let k = 0; k < at; k++) up.push({ t: q[k], i: k });
          }
          const sub = s.el.querySelector('.sub');
          if (sub) sub.textContent = `${up.length} up next of ${q.length} track${q.length === 1 ? '' : 's'}${Player.S.shuffle ? ' · shuffled' : ''}`;
          let html = `<div style="display:flex;gap:8px;padding:0 10px 10px">
            <button class="chip" data-q="shuffle-rest">${ico('shuffle', 13)} Shuffle rest</button>
            <button class="chip" data-q="keep-current">${ico('queue', 13)} Clear up next</button>
          </div>
          <div class="q-now-label">NOW PLAYING</div>
          <div style="padding:0 10px 4px" data-q-cur></div>`;
          if (up.length) {
            html += `<div class="q-now-label" style="margin-top:8px">UP NEXT · ${up.length}</div><div class="tracks">`;
            html += up.map(({ t, i }, n) => {
              const dur = t.duration || (t.duration_sec ? fmtTime(t.duration_sec) : '');
              return `<div class="trow" data-qplay="${i}" data-vid="${esc(t.video_id)}">
                <span class="tnum">${n + 1}</span>
                <div class="tart">${artUrl(t.thumbnail, 150) ? `<img src="${esc(artUrl(t.thumbnail, 150))}" alt="" onerror="this.style.opacity='0'">` : ''}</div>
                <div class="tmeta"><div class="tt ellip">${esc(t.title)}</div><div class="ts ellip">${esc(t.artist)}</div></div>
                <span class="tdur">${esc(dur)}</span>
                <button class="tmore" data-qmore="${i}" aria-label="Options">${ico('dots', 17)}</button>
                <button class="tmore" data-qremove="${i}" aria-label="Remove" style="margin-left:-8px">${ico('x', 16)}</button>
              </div>`;
            }).join('');
            html += `</div>`;
          } else {
            html += `<div class="q-hint">Queue is clear — radio keeps the music going when this song ends.</div>`;
          }
          html += `<div class="q-hint">${ico('radio', 11)} Radio autoplay adds related tracks when the queue runs out</div>`;
          body.innerHTML = html;
          // current card (fresh ctx-track with menu button)
          const curBox = body.querySelector('[data-q-cur]');
          if (curBox) {
            curBox.innerHTML = `<div style="display:flex;align-items:center;gap:8px">
              <div style="flex:1;min-width:0">${ctxHeader(cur)}</div>
              <button class="icon-btn" data-qmore="cur" aria-label="Options" style="width:36px;height:36px">${ico('dots', 17)}</button>
            </div>`;
          }
          body.querySelectorAll('[data-qplay]').forEach((el) => el.addEventListener('click', (e) => {
            if (e.target.closest('[data-qremove],[data-qmore]')) return;
            const qi = Number(el.dataset.qplay);
            closeAnd(() => { Player.S.radioOn = true; Player.goTo(qi); });
          }));
          body.querySelectorAll('[data-qremove]').forEach((el) => el.addEventListener('click', (e) => {
            e.stopPropagation();
            Player.removeAt(Number(el.dataset.qremove));
          }));
          body.querySelectorAll('[data-qmore]').forEach((el) => el.addEventListener('click', (e) => {
            e.stopPropagation();
            const k = el.dataset.qmore;
            if (k === 'cur') { Sheets.trackMenu(cur); return; }
            const qi = Number(k);
            const tr = Player.queue[qi];
            if (tr) Sheets.trackMenu(tr, { queueIndex: qi });
          }));
          const sh = body.querySelector('[data-q="shuffle-rest"]');
          if (sh) sh.addEventListener('click', () => { closeAnd(() => Player.shuffleRest()); UI.toast('Up next shuffled', 'shuffle'); });
          const kc = body.querySelector('[data-q="keep-current"]');
          if (kc) kc.addEventListener('click', () => { Player.clearQueue(true); UI.toast('Up next cleared', 'check'); });
        };
        paint();
        offs.push(Player.on('queue', paint));
        offs.push(Player.on('track', paint));
      },
      onClose() { offs.forEach((f) => { try { f(); } catch (e) {} }); offs = []; },
    });
  };
  /* v2.8.7: the sheet is already detached from the layer stack on close, so
     chained actions can start on the next tick instead of waiting 120 ms. */
  function closeAnd(fn) { UI.closeSheet(); setTimeout(fn, 40); }

  /* ═══════════════════════ share / radio ═══════════════════════ */
  Sheets.share = async function (t) {
    /* v2.3: in-app share sheet (Copy link + People I follow) when Social is available */
    try {
      if (t && window.Social && typeof Social.shareTrack === 'function' && window.MoetifyAuth && MoetifyAuth.isSignedIn && MoetifyAuth.isSignedIn()) {
        Social.shareTrack({ videoId: t.video_id || t.videoId, title: t.title, artist: t.artist, artworkUrl: t.thumbnail || t.artworkUrl, duration: t.duration_sec || t.duration });
        return;
      }
    } catch (e) { console.error('[share] social', e); }
    const url = `https://www.youtube.com/watch?v=${t.video_id}`;
    const text = `${t.title} — ${t.artist}`;
    try {
      if (navigator.share && /Android/i.test(navigator.userAgent)) {
        await navigator.share({ title: 'MOETIFY', text, url });
        return;
      }
    } catch (e) { /* cancelled */ }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      UI.toast('Link copied', 'link');
    } catch (e) {
      UI.toast('Could not copy link', 'sad');
    }
  };

  Sheets.startRadio = async function (t) {
    UI.toast('Tuning radio from this song…', 'radio');
    try {
      const d = await API.get('/api/radio', { seed: t.video_id, limit: 30 }, { timeout: 35000 });
      const rel = (d.tracks || []).filter((x) => x && x.video_id && x.video_id !== t.video_id);
      const list = [t, ...rel];
      Player.S.radioOn = true;
      Player.playList(list, 0);
      UI.toast(`Radio started · ${list.length} tracks`, 'radio');
    } catch (e) {
      UI.toast('Radio failed to start', 'sad');
    }
  };

  /* ═══════════════════════ track menu ═══════════════════════ */
  Sheets.trackMenu = function (t, opts) {
    const o = opts || {};
    if (!t) return;
    const fav = L.isFav(t.video_id);
    const isPod = t.kind === 'podcast';
    const cur = Player.current && Player.current.video_id === t.video_id;
    const inPl = o.playlistId && L.inPlaylist(o.playlistId, t.video_id);
    const pl = o.playlistId ? L.getPlaylist(o.playlistId) : null;
    const plIdx = pl && inPl ? (pl.tracks || []).findIndex((x) => x.video_id === t.video_id) : -1;
    const tiles = [];
    if (!o.queueIndex && !cur) tiles.push(['Play now', 'play', 'play-now']);
    tiles.push(['Play next', 'plusQueue', 'play-next']);
    if (!cur) tiles.push(['Add to queue', 'queue', 'add-queue']);
    tiles.push(['Add to playlist', 'plus', 'add-playlist']);
    if (Features.isStreamable(t)) tiles.push([L.isDownloaded(t.video_id) ? 'Downloaded' : 'Download', 'download', 'download']);
    tiles.push(['Song volume', 'volume', 'song-volume']);
    if (!isPod) tiles.push(['Song story', 'story', 'story']);
    if (!isPod) tiles.push(['Set as ringtone', 'bell', 'ringtone']);
    if (!isPod && Features.isStreamable(t)) tiles.push(['Video', 'video', 'video']);
    if (!isPod) tiles.push([fav ? 'Liked' : 'Like song', fav ? 'heartFill' : 'heart', 'like']);
    if (!isPod) tiles.push(['Start radio', 'radio', 'radio']);
    if (!isPod && t.artist) tiles.push(['Go to artist', 'artist', 'artist']);
    if (!isPod && t.album_id) tiles.push(['Go to album', 'album', 'album']);
    if (!isPod && t.artist) tiles.push([L.isSaved('artists', t.artist_id || t.artist) ? 'Artist in library' : 'Add artist to library', 'plus', 'save-artist']);
    if (!isPod && t.album_id) tiles.push([L.isSaved('albums', t.album_id) ? 'Album in library' : 'Add album to library', 'plus', 'save-album']);
    tiles.push(['Share', 'share', 'share']);
    if (o.queueIndex != null) tiles.push(['Remove from queue', 'trash', 'remove-queue']);
    if (plIdx >= 0) {
      if (plIdx > 0) tiles.push(['Move up in playlist', 'up', 'pl-up']);
      if (plIdx < (pl.tracks || []).length - 1) tiles.push(['Move down in playlist', 'down2', 'pl-down']);
    }
    if (o.playlistId && inPl) tiles.push(['Remove from playlist', 'trash', 'remove-playlist']);

    UI.sheet({
      head: false,
      html: `${ctxHeader(t)}<div class="act-grid">${tiles.map(([label, icon, act]) => `
          <button class="act-tile" data-act="${act}"><span class="act-ico">${ico(icon, 17)}</span><b>${esc(label)}</b></button>`).join('')}</div>`,
      onMount(s) {
        s.body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-act]');
          if (!b) return;
          const a = b.dataset.act;
          if (a === 'play-now') { s.close(); setTimeout(() => Actions.playTrackNow(t), 30); }
          else if (a === 'play-next') { Player.playNext(t); s.close(); UI.toast('Playing next', 'plusQueue'); }
          else if (a === 'add-queue') { const ok = Player.addToQueue(t); s.close(); UI.toast(ok ? 'Added to queue' : 'Already in queue', 'queue'); }
          else if (a === 'add-playlist') { s.close(); setTimeout(() => Sheets.picker(t), 40); }
          else if (a === 'download') { s.close(); setTimeout(() => Sheets.downloadTrack(t), 40); }
          else if (a === 'song-volume') { s.close(); setTimeout(() => Sheets.trackVolume(t), 40); }
          else if (a === 'story') { s.close(); setTimeout(() => { if (window.Extras && Extras.storyEditor) Extras.storyEditor(t); }, 50); }
          else if (a === 'ringtone') { s.close(); setTimeout(() => { if (window.Extras && Extras.ringtoneSheet) Extras.ringtoneSheet(t); }, 50); }
          else if (a === 'video') {
            s.close();
            setTimeout(() => {
              const cur = Player.current;
              const same = !!(cur && cur.video_id === t.video_id);
              if (!same) Actions.playTrackNow(t);
              const go = () => {
                const now = Player.current;
                if (!now || now.video_id !== t.video_id) return;
                if (window.PlayerUI && PlayerUI.openNp) PlayerUI.openNp();
                if (window.Features && Features.startVideoMode) Features.startVideoMode();
              };
              if (same) go(); else setTimeout(go, 420);
            }, 50);
          }
          else if (a === 'like') { const added = L.toggleFav(t); UI.toast(added ? 'Added to Liked songs' : 'Removed from Liked songs', added ? 'heartFill' : 'heart'); s.close(); }
          else if (a === 'radio') { s.close(); setTimeout(() => Sheets.startRadio(t), 40); }
          else if (a === 'artist') { s.close(); setTimeout(() => Actions.openArtist(t.artist_id, t.artist, t.thumbnail), 40); }
          else if (a === 'album') { s.close(); setTimeout(() => Actions.openAlbum(t.album_id, t.album, t.artist, t.thumbnail), 40); }
          else if (a === 'save-artist') {
            const id = String(t.artist_id || t.artist || ''); if (!id) return;
            const on = L.isSaved('artists', id);
            if (on) L.removeSaved('artists', id); else L.addSaved('artists', { id, name: t.artist || 'Artist', thumb: t.thumbnail || '' });
            UI.toast(on ? 'Artist removed from library' : 'Artist added to library', on ? 'trash' : 'check'); s.close();
          }
          else if (a === 'save-album') {
            const id = String(t.album_id || ''); if (!id) return;
            const on = L.isSaved('albums', id);
            if (on) L.removeSaved('albums', id); else L.addSaved('albums', { id, title: t.album || 'Album', artist: t.artist || '', thumb: t.thumbnail || '' });
            UI.toast(on ? 'Album removed from library' : 'Album added to library', on ? 'trash' : 'check'); s.close();
          }
          else if (a === 'share') { s.close(); Sheets.share(t); }
          else if (a === 'remove-queue') { Player.removeAt(o.queueIndex); s.close(); UI.toast('Removed from queue', 'check'); }
          else if (a === 'pl-up' || a === 'pl-down') {
            const dir = a === 'pl-up' ? -1 : 1;
            const ok = L.movePlaylistTrack(o.playlistId, plIdx, dir);
            s.close();
            if (ok) { UI.toast(dir < 0 ? 'Moved up' : 'Moved down', 'check'); try { if (window.Views && Views.refreshLocalDetail) Views.refreshLocalDetail(); } catch (e) {} }
          }
          else if (a === 'remove-playlist') { L.removeFromPlaylist(o.playlistId, t.video_id); s.close(); UI.toast('Removed from playlist', 'check'); try { if (window.Views && Views.refreshLocalDetail) Views.refreshLocalDetail(); } catch (e) {} }
        });
      },
    });
  };

  /* ═══════════════════════ playlist picker ═══════════════════════ */
  Sheets.picker = function (track) {
    function paint(s) {
      const pls = L.playlistsAll();
      let html = `<div style="padding:0 2px 6px"><button class="pick-row" data-new>
          <span class="pl-thumb empty" style="background:linear-gradient(140deg,var(--a1),var(--a2))">${ico('plus', 20)}</span>
          <span class="pick-txt"><b>New playlist</b><span>Name it and add this song</span></span>
          <span class="chev">${ico('chev', 17)}</span>
        </button></div>`;
      if (pls.length) {
        html += `<div class="q-now-label">YOUR PLAYLISTS</div>` + pls.map((p) => {
          const has = p.tracks.some((x) => x.video_id === track.video_id);
          const thumbs = p.tracks.slice(0, 4).map((x) => artUrl(x.thumbnail, 120)).filter(Boolean);
          const thumb = p.cover ? `<img src="${esc(p.cover)}" alt="" style="width:100%;height:100%;object-fit:cover">` : thumbs.length === 1 ? `<img src="${esc(thumbs[0])}" alt="">` : thumbs.length > 1
            ? thumbs.concat(thumbs.slice(0, 4 - thumbs.length)).slice(0, 4).map((u) => `<img src="${esc(u)}" style="width:50%;height:50%;position:absolute;object-fit:cover" alt="">`).join('') : ico('music', 20);
          return `<button class="pick-row" data-pick="${esc(p.id)}">
            <span class="pl-thumb" style="${thumbs.length === 0 ? 'display:grid;place-items:center;color:rgba(255,255,255,.8)' : ''}">${thumb}</span>
            <span class="pick-txt"><b class="ellip">${esc(p.name)}</b><span>${p.tracks.length} song${p.tracks.length === 1 ? '' : 's'}</span></span>
            ${has ? `<span class="check">${ico('check', 18)}</span>` : `<span class="chev" style="color:var(--faint)">${ico('plus', 17)}</span>`}
          </button>`;
        }).join('');
      }
      s.body.innerHTML = `${ctxHeader(track)}${html}`;
      s.body.querySelector('[data-new]').addEventListener('click', () => {
        s.close();
        setTimeout(() => Sheets.playlistEdit(null, { track }), 40);
      });
      s.body.querySelectorAll('[data-pick]').forEach((el) => el.addEventListener('click', () => {
        const p = L.getPlaylist(el.dataset.pick);
        if (!p) return;
        if (p.tracks.some((x) => x.video_id === track.video_id)) {
          L.removeFromPlaylist(p.id, track.video_id);
          UI.toast(`Removed from “${p.name}”`, 'check');
        } else {
          L.addToPlaylist(p.id, track);
          UI.toast(`Added to “${p.name}”`, 'check');
        }
        s.close();
      }));
    }
    UI.sheet({ title: 'Add to playlist', sub: track.title, flush: true, html: '', onMount(s) { paint(s); } });
  };

  /* ═══════════════════════ settings ═══════════════════════ */
  /* ── playlist editor: name, cover picture, description, download ── */
  Sheets.addTracksToPlaylist = function (tracks, label) {
    const list = (tracks || []).filter((t) => t && t.video_id);
    if (!list.length) { UI.toast('No songs to add', 'sad'); return; }
    function paint(s) {
      const pls = L.playlistsAll();
      let html = `<div class="pick-head">${ico('plus', 15)} ${list.length} song${list.length === 1 ? '' : 's'} from <b>${esc(label || 'selection')}</b></div>
        <div style="padding:0 2px 6px"><button class="pick-row" data-new>
          <span class="pl-thumb empty" style="background:linear-gradient(140deg,var(--a1),var(--a2))">${ico('plus', 20)}</span>
          <span class="pick-txt"><b>New playlist</b><span>Name it, add a cover &amp; description</span></span>
          <span class="chev">${ico('chev', 17)}</span>
        </button></div>`;
      if (pls.length) {
        html += '<div class="q-now-label">YOUR PLAYLISTS</div>' + pls.map((p) => {
          const all = list.every((t) => p.tracks.some((x) => x.video_id === t.video_id));
          const cover = p.cover ? `<img src="${esc(p.cover)}" alt="" style="width:100%;height:100%;object-fit:cover">` : (p.tracks[0] && artUrl(p.tracks[0].thumbnail, 120) ? `<img src="${esc(artUrl(p.tracks[0].thumbnail, 120))}" alt="">` : ico('music', 20));
          return `<button class="pick-row" data-pick="${esc(p.id)}">
            <span class="pl-thumb" style="${!p.cover && !(p.tracks[0] && p.tracks[0].thumbnail) ? 'display:grid;place-items:center;color:rgba(255,255,255,.8)' : ''}">${cover}</span>
            <span class="pick-txt"><b class="ellip">${esc(p.name)}</b><span>${p.tracks.length} song${p.tracks.length === 1 ? '' : 's'}</span></span>
            ${all ? `<span class="check">${ico('check', 18)}</span>` : `<span class="chev" style="color:var(--faint)">${ico('plus', 17)}</span>`}
          </button>`;
        }).join('');
      } else {
        html += '<div class="search-hint" style="padding:10px 4px">No playlists yet - create one right here.</div>';
      }
      s.body.innerHTML = html;
      s.body.querySelector('[data-new]').addEventListener('click', () => {
        s.close();
        setTimeout(() => Sheets.playlistEdit(null, { tracks: list }), 40);
      });
      s.body.querySelectorAll('[data-pick]').forEach((el) => el.addEventListener('click', () => {
        const p = L.getPlaylist(el.dataset.pick);
        if (!p) return;
        let added = 0;
        list.forEach((t) => { if (!p.tracks.some((x) => x.video_id === t.video_id)) { L.addToPlaylist(p.id, t); added++; } });
        UI.toast(added ? `Added ${added} song${added === 1 ? '' : 's'} to "${p.name}"` : 'Already in that playlist', added ? 'check' : 'queue');
        s.close();
      }));
    }
    UI.sheet({ title: 'Add to playlist', sub: label || '', flush: true, html: '', onMount(s) { paint(s); } });
  };

  function compressImageFile(file, maxSide, cb) {
    try {
      const fr = new FileReader();
      fr.onload = () => {
        const raw = String(fr.result || '');
        const img = new Image();
        img.onload = () => {
          try {
            const sc = Math.min(1, (maxSide || 512) / Math.max(img.width || 1, img.height || 1));
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round((img.width || 1) * sc));
            cv.height = Math.max(1, Math.round((img.height || 1) * sc));
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            cb(cv.toDataURL('image/jpeg', 0.82));
          } catch (e) { cb(raw); }
        };
        img.onerror = () => cb(raw);
        img.src = raw;
      };
      fr.onerror = () => cb('');
      fr.readAsDataURL(file);
    } catch (e) { cb(''); }
  }
  /* v2.8.9: playlist covers come back from the native picker at 1400px JPEG92
     (often 400KB-1MB base64) which exceeded the cloud/LiveCloud size gate and
     vanished on relogin. Resize every picked cover to <=512px and <=170KB
     base64 so it fits localStorage, the cloud backup and the public playlist
     channel alike. */
  const COVER_MAX_CHARS = 170000;
  function fitCoverData(url, cb) {
    const raw = String(url || '');
    if (!raw) { cb(''); return; }
    if (!/^data:image\//i.test(raw)) { cb(raw); return; }
    if (raw.length <= COVER_MAX_CHARS) { cb(raw); return; }
    try {
      const img = new Image();
      img.onload = () => {
        try {
          let side = 560;
          let best = raw;
          const cv = document.createElement('canvas');
          for (let round = 0; round < 4; round++) {
            const sc = Math.min(1, side / Math.max(img.width || 1, img.height || 1));
            cv.width = Math.max(1, Math.round((img.width || 1) * sc));
            cv.height = Math.max(1, Math.round((img.height || 1) * sc));
            const ctx = cv.getContext('2d');
            ctx.clearRect(0, 0, cv.width, cv.height);
            ctx.drawImage(img, 0, 0, cv.width, cv.height);
            for (const q of [0.82, 0.7, 0.58]) {
              const out = cv.toDataURL('image/jpeg', q);
              if (out.length < best.length) best = out;
              if (out.length <= COVER_MAX_CHARS) { cb(out); return; }
            }
            side = Math.round(side * 0.72);
          }
          cb(best);
        } catch (e) { cb(raw); }
      };
      img.onerror = () => cb(raw);
      img.src = raw;
    } catch (e) { cb(raw); }
  }
  function pickCoverImage(cb) {
    const N = window.MoetifyNative;
    if (N && typeof N.pickImage === 'function') {
      const id = 'pk' + Date.now().toString(36);
      window.__moetifyPicked = window.__moetifyPicked || {};
      window.__moetifyPicked[id] = (dataUrl, err) => {
        delete window.__moetifyPicked[id];
        if (dataUrl) { fitCoverData(String(dataUrl), (u) => cb(u)); return; }
        if (err && err !== 'cancelled') UI.toast('Could not read that picture', 'sad');
      };
      try { N.pickImage(id); } catch (e) { UI.toast('Could not open the gallery', 'sad'); }
      return;
    }
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (f) compressImageFile(f, 512, (u) => { fitCoverData(u, (v) => cb(v)); });
      setTimeout(() => inp.remove(), 500);
    });
    inp.click();
  }

  Sheets.playlistEdit = function (plId, opts) {
    const o = opts || {};
    const existing = plId ? L.getPlaylist(plId) : null;
    const isNew = !existing;
    const draft = {
      name: existing ? existing.name : '',
      desc: existing ? (existing.desc || '') : '',
      cover: existing ? (existing.cover || '') : '',
      /* v2.8.1: new playlists are public by default; toggle decides who sees it */
      isPublic: existing ? existing.visibility !== 'private' : true,
    };
    const tracks = existing ? (existing.tracks || []) : (o.tracks ? o.tracks.slice() : (o.track ? [o.track] : []));
    const html = `
      <div class="pl-edit">
        <div class="pl-edit-top">
          <div class="pl-edit-cover" data-pl-cover-view>
            <span class="pl-cover-hint">${ico('image', 24)}</span>
          </div>
          <div class="pl-edit-side">
            <div class="pl-edit-label">Cover picture</div>
            <div class="pl-edit-btns">
              <button class="btn btn-glass btn-sm" data-pl-cover>${ico('image', 15)} ${draft.cover ? 'Change picture' : 'Upload picture'}</button>
              <button class="btn btn-glass btn-sm" data-pl-cover-clear ${draft.cover ? '' : 'hidden'}>${ico('trash', 15)} Remove</button>
            </div>
            <div class="pl-edit-hint">Pick any picture from the gallery. It is resized and stored on this device.</div>
          </div>
        </div>
        <label class="field pl-edit-name">${ico('music', 16)}<input data-pl-name maxlength="80" placeholder="Playlist name" value="${esc(draft.name)}" autocomplete="off"></label>
        <textarea class="pl-edit-desc" data-pl-desc maxlength="400" rows="3" placeholder="Description - what is this playlist about?">${esc(draft.desc)}</textarea>
        <button type="button" class="pl-vis-row" data-pl-vis aria-pressed="${draft.isPublic ? 'true' : 'false'}">
          <span class="pl-vis-ic">${ico(draft.isPublic ? 'playlist' : 'lock', 16)}</span>
          <span class="pl-vis-txt"><b data-pl-vis-title>${draft.isPublic ? 'Public playlist' : 'Private playlist'}</b><em data-pl-vis-sub>${draft.isPublic ? 'Everyone can see it on your Social profile' : 'Only you can see it — hidden from your profile'}</em></span>
          <span class="switch${draft.isPublic ? ' on' : ''}" data-pl-vis-sw aria-hidden="true"></span>
        </button>
        <div class="pl-edit-meta">${tracks.length ? `${tracks.length} song${tracks.length === 1 ? '' : 's'} · ${fmtTotal(tracks.reduce((a, t) => a + (Number(t.duration_sec) || 0), 0))}` : 'No songs yet'}</div>
        <div class="pl-edit-actions">
          <button class="btn btn-primary shine" data-pl-save style="flex:1">${ico('check', 17)} ${isNew ? 'Create playlist' : 'Save changes'}</button>
          ${!isNew && tracks.length ? `<button class="btn btn-glass" data-pl-download title="Download all songs for offline listening">${ico('download', 17)}</button>` : ''}
        </div>
        <div class="pl-edit-foot">
          ${!isNew ? `<button class="link-btn" data-pl-delete>${ico('trash', 13)} Delete playlist</button>` : '<span class="pl-edit-hint">You can add albums and artists to any playlist from their pages.</span>'}
        </div>
      </div>`;
    let coverDirty = false;
    function paintCover() {
      const cv = sBody && sBody.querySelector('[data-pl-cover-view]');
      if (!cv) return;
      if (draft.cover) cv.innerHTML = `<img src="${esc(draft.cover)}" alt="">`;
      else cv.innerHTML = `<span class="pl-cover-hint">${ico('image', 24)}</span><span class="pl-cover-sub">No cover</span>`;
      const clr = sBody && sBody.querySelector('[data-pl-cover-clear]');
      if (clr) clr.hidden = !draft.cover;
      const up = sBody && sBody.querySelector('[data-pl-cover]');
      if (up) up.innerHTML = `${ico('image', 15)} ${draft.cover ? 'Change picture' : 'Upload picture'}`;
    }
    let sBody = null;
    let sheetApi = null;
    UI.sheet({
      title: isNew ? 'New playlist' : 'Edit playlist',
      sub: isNew ? 'Name, cover picture and description' : `${tracks.length} song${tracks.length === 1 ? '' : 's'} on this device`,
      flush: true, html, head: true,
      onMount(s) {
        sBody = s.body; sheetApi = s;
        paintCover();
        s.body.querySelector('[data-pl-cover]').addEventListener('click', () => {
          pickCoverImage((url) => {
            if (!url) return;
            draft.cover = url; coverDirty = true; paintCover();
            UI.toast('Cover picture ready - tap save', 'image');
          });
        });
        s.body.querySelector('[data-pl-cover-clear]').addEventListener('click', () => {
          draft.cover = ''; coverDirty = true; paintCover();
        });
        const visRow = s.body.querySelector('[data-pl-vis]');
        if (visRow) {
          visRow.addEventListener('click', () => {
            draft.isPublic = !draft.isPublic;
            visRow.setAttribute('aria-pressed', draft.isPublic ? 'true' : 'false');
            const sw = visRow.querySelector('[data-pl-vis-sw]'); if (sw) sw.classList.toggle('on', draft.isPublic);
            const tt = visRow.querySelector('[data-pl-vis-title]'); if (tt) tt.textContent = draft.isPublic ? 'Public playlist' : 'Private playlist';
            const sb = visRow.querySelector('[data-pl-vis-sub]'); if (sb) sb.textContent = draft.isPublic ? 'Everyone can see it on your Social profile' : 'Only you can see it — hidden from your profile';
            const icn = visRow.querySelector('.pl-vis-ic'); if (icn) icn.innerHTML = ico(draft.isPublic ? 'playlist' : 'lock', 16);
          });
        }
        const saveBtn = s.body.querySelector('[data-pl-save]');
        saveBtn.addEventListener('click', () => {
          const nameInp = s.body.querySelector('[data-pl-name]');
          const descInp = s.body.querySelector('[data-pl-desc]');
          const name = String(nameInp.value || draft.name || '').trim();
          const desc = String(descInp.value || '').trim();
          if (!name) { UI.toast('Give the playlist a name', 'sad'); try { nameInp.focus(); } catch (e) {} return; }
          let p;
          if (isNew) {
            p = L.createPlaylist(name, tracks, { desc, cover: draft.cover || '', visibility: draft.isPublic ? 'public' : 'private' });
            UI.toast(`Created "${p.name}"`, 'check');
            /* v2.7.2: AI fills every new playlist with matching songs —
               the playlist's own name, description and seed tracks drive
               the search, then the listener's taste lane tops it up. */
            if (p && window.MoetifyMix && typeof MoetifyMix.fillPlaylist === 'function') {
              const pid = p.id, pname = p.name;
              setTimeout(() => {
                MoetifyMix.fillPlaylist(pid).then((n) => {
                  if (!n) return;
                  UI.toast(`AI added ${n} song${n === 1 ? '' : 's'} to "${pname}"`, 'sparkle');
                  try {
                    if (window.Views && Views.refreshLocalDetail) Views.refreshLocalDetail();
                    if (window.Views && Views.state && Views.state.tab === 'library' && !Views.state.detail && Views.renderLibraryBody) Views.renderLibraryBody();
                  } catch (e) {}
                }).catch(() => {});
              }, 280);
            }
          } else {
            p = L.updatePlaylist(plId, { name, desc, visibility: draft.isPublic ? 'public' : 'private' });
            if (coverDirty || draft.cover !== (existing.cover || '')) L.setPlaylistCover(plId, draft.cover || '');
            if (!p) { UI.toast('Playlist not found', 'sad'); return; }
            UI.toast('Playlist saved', 'check');
          }
          try { s.close(); } catch (e) {}
          if (o.onDone) { try { o.onDone(p); } catch (e) {} }
          if (window.Views) {
            if (Views.state.tab === 'library') Views.renderLibraryBody();
            if (!isNew) Views.refreshLocalDetail();
            if (isNew && !tracks.length) setTimeout(() => Views.openLocalPlaylist(p.id), 60);
            else if (isNew && tracks.length) UI.toast(`${tracks.length} song${tracks.length === 1 ? '' : 's'} added`, 'check');
          }
        });
        const dlBtn = s.body.querySelector('[data-pl-download]');
        if (dlBtn) dlBtn.addEventListener('click', () => {
          const p = L.getPlaylist(plId); if (!p || !p.tracks.length) return;
          s.close();
          setTimeout(() => { if (window.Features && Features.downloadPlaylist) Features.downloadPlaylist(p.tracks, p.name); }, 60);
        });
        const del = s.body.querySelector('[data-pl-delete]');
        if (del) del.addEventListener('click', async () => {
          const ok = await UI.confirm({ title: 'Delete this playlist?', message: 'The songs stay in your library - only the playlist is removed.', confirm: 'Delete', danger: true });
          if (!ok) return;
          L.deletePlaylist(plId);
          try { s.close(); } catch (e) {}
          UI.toast('Playlist deleted', 'trash');
          if (window.Views) { try { Views.closeDetail(); } catch (e) {} Views.renderLibraryBody(); }
        });
        /* v2.7: no auto-focus on the name field — the keyboard waits for a tap */
      },
    });
  };

  function applyTheme(key) {
    document.documentElement.dataset.theme = key;
    try { if (U && U.applyThemeVars) U.applyThemeVars(key); } catch (e) {}
    Player.resetPalette();
    const meta = document.querySelector('meta[name="theme-color"]');
    const TC = { mono: '#050508', rose: '#070406', crimson: '#050203', violet: '#05030a', emerald: '#030706', rainbow: '#fbf6ff', sapphire: '#03060f', aurora: '#020b0c', gold: '#080601', neon: '#0a020d', titanium: '#06080a' };
    const tm = (U.THEMES || []).find((x) => x.key === key);
    if (meta) meta.setAttribute('content', (tm && tm.p && tm.p.bg) || TC[key] || '#050508');
  }
  function applyGlow(mode) {
    document.documentElement.classList.toggle('glow-soft', mode === 'soft');
    document.documentElement.classList.toggle('glow-off', mode === 'off');
  }
  function applyMotion(on) { document.documentElement.classList.toggle('motion-off', !on); }

  Sheets.settings = function () {
    const curTheme = L.pref('theme') || 'mono';
    const themes = U.THEMES || [{ key: 'mono', name: 'Monochrome', c: ['#f4f4f5', '#a1a1aa', '#52525b'] }];
    /* v2.7.1: 720p is the hard ceiling — the useless 1080p / 4K rows are gone */
    const qRaw = String(L.pref('quality') || '720');
    const qNow = Number(qRaw) > 720 || !/^(360|480|720)$/.test(qRaw) ? '720' : qRaw;
    const qOpts = [['360', '360p'], ['480', '480p'], ['720', '720p (HD cap)']];
    const html = `
      <div class="set-sec">
        <div class="set-sec-title">Appearance</div>
        <div class="set-row"><div class="lbl"><b>Theme</b><span>Every corner of MOETIFY takes the colour of the theme you pick</span></div></div>
        <div class="theme-grid theme-rail" role="listbox" aria-label="Themes">${themes.map((t) => `<button class="theme-tile ${t.key === curTheme ? 'on' : ''}" data-theme-key="${esc(t.key)}" aria-label="${esc(t.name)}">
          <span class="th-swatch" style="--c1:${esc(t.c[0])};--c2:${esc(t.c[1])};--c3:${esc(t.c[2])}${t.p ? ';--tbg:' + esc(t.p.bg) + ';--tink:' + esc(t.p.ink) : ''}"><i></i></span>
          <span class="th-name ellip">${esc(t.name)}</span>
        </button>`).join('')}</div>
        <div class="set-row"><div class="lbl"><b>Glow intensity</b><span>How much the ambient light breathes behind the glass</span></div></div>
        <div class="seg" data-glow-seg>
          <button data-glow="full" class="${L.pref('glow') === 'full' ? 'on' : ''}">Full</button>
          <button data-glow="soft" class="${L.pref('glow') === 'soft' ? 'on' : ''}">Soft</button>
          <button data-glow="off" class="${L.pref('glow') === 'off' ? 'on' : ''}">Off</button>
        </div>
        <div class="set-row"><div class="lbl"><b>Scroll shine</b><span>Silver sweep across song rows while you scroll</span></div><button class="switch ${L.pref('shine') ? 'on' : ''}" data-toggle="shine"></button></div>
        <div class="set-row"><div class="lbl"><b>Motion &amp; shine</b><span>PS5-style transitions, glow sweeps and springy presses</span></div><button class="switch ${L.pref('motion') ? 'on' : ''}" data-toggle="motion"></button></div>
        <div class="set-row"><div class="lbl"><b>Haptic ticks</b><span>Gentle vibration on taps (where supported)</span></div><button class="switch ${L.pref('haptics') ? 'on' : ''}" data-toggle="haptics"></button></div>
        <div class="set-row"><div class="lbl"><b>Data saver</b><span>Turns off every song video and streams the lightest audio track</span></div><button class="switch ${L.pref('dataSaver') ? 'on' : ''}" data-toggle="dataSaver"></button></div>
        <div class="set-row"><div class="lbl"><b>Always-on video mode</b><span>Songs open in video mode automatically when tapped. Data saver always wins; songs without a video stay on artwork.</span></div><button class="switch ${L.pref('alwaysVideo') ? 'on' : ''}" data-toggle="alwaysVideo"></button></div>
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Video quality</div>
        <div class="set-row"><div class="lbl"><b>Maximum video quality</b><span>Starts at 360p for a fast first frame, then steps up silently to this cap — 720p max keeps phones cool</span></div></div>
        <div class="seg seg-quality" data-quality-seg>${qOpts.map(([v, l]) => `<button data-quality="${v}" class="${qNow === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Performance</div>
        <div class="set-row"><div class="lbl"><b>Smooth mode</b><span>Lighter glass, calmer motion, no opening shine — for a lag-free feel on budget phones</span></div><button class="switch ${L.pref('smooth') ? 'on' : ''}" data-toggle="smooth"></button></div>
        <div class="set-row"><div class="lbl"><b>Ultra Pro Max Graphics</b><span>Unlocks everything for high-end phones: full glow intensity, every animation and scroll shine, motion, haptics always on, video mode for every song and 1080p video. Off by default — turn it on only if your phone can handle it.</span></div><button class="switch ${L.pref('ultraPro') ? 'on' : ''}" data-toggle="ultraPro"></button></div>
        <div class="set-row"><div class="lbl"><b>Extreme Bhikhari phone</b><span>Bare-minimum load: no glow, no shine, no video previews, shortest animations and 480p video — for very low-end devices</span></div><button class="switch ${L.pref('extreme') ? 'on' : ''}" data-toggle="extreme"></button></div>
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Sound</div>
        <button class="act-row" data-open="sound"><span class="act-ico">${ico('sliders', 18)}</span><span class="act-txt"><b>Sound profile</b><span>${esc((AudioEngine.PROFILES[L.pref('sound')] || AudioEngine.PROFILES.flat).name)} · 10-band EQ, bass boost + preamp</span></span><span class="chev">${ico('chev', 17)}</span></button>
        <div class="set-row"><div class="lbl"><b>Loudness normalisation</b><span>Evens out quiet and loud tracks automatically</span></div><button class="switch ${L.pref('normalize') ? 'on' : ''}" data-toggle="normalize"></button></div>
        <button class="act-row" data-open="ambient"><span class="act-ico">${ico('fire', 18)}</span><span class="act-txt"><b>Ambient mixer</b><span>Layer a crackling fire or soft rain over the music</span></span><span class="chev">${ico('chev', 17)}</span></button>
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Playback</div>
        <div class="set-row"><div class="lbl"><b>Crossfade</b><span>Smoothly blend into the next song</span></div><span class="val" data-cf-val>${Number(L.pref('crossfade')) ? L.pref('crossfade') + 's' : 'Off'}</span></div>
        <input class="slider" type="range" min="0" max="12" step="1" value="${Number(L.pref('crossfade')) || 0}" data-slider="crossfade" style="--val:${(Number(L.pref('crossfade')) || 0) / 12 * 100}%">
        <div class="set-row"><div class="lbl"><b>Radio autoplay</b><span>Keep the music going with related tracks when the queue ends</span></div><button class="switch ${Player.S.radioOn ? 'on' : ''}" data-toggle="radioOn"></button></div>
      </div>

      ${window.Extras && Extras.settingsHtml ? Extras.settingsHtml() : ''}

      ${window.V161 && V161.ratingHtml ? V161.ratingHtml() : (window.V160 && V160.ratingHtml ? V160.ratingHtml() : '')}

      <div class="set-sec">
        <div class="set-sec-title">Updates</div>
        <button class="act-row" data-open="updates"><span class="act-ico">${ico('update', 18)}</span><span class="act-txt"><b>Check for updates</b><span>Install the next published version straight from here</span></span><span class="chev">${ico('chev', 17)}</span></button>
        <button class="act-row" data-onboard-taste><span class="act-ico">${ico('sparkle', 18)}</span><span class="act-txt"><b>Change My Taste</b><span>Re-pick your genres &amp; artists — re-tunes Home and Moetify AI</span></span><span class="chev">${ico('chev', 17)}</span></button>
        <button class="act-row" data-open="launch-film"><span class="act-ico">${ico('play', 18)}</span><span class="act-txt"><b>Launch film</b><span>Replay the 1:06 MOETIFY intro film with sound</span></span><span class="chev">${ico('chev', 17)}</span></button>
        <button class="act-row" data-open="spotify"><span class="act-ico">${ico('spotify', 18)}</span><span class="act-txt"><b>Import from Spotify</b><span>Paste a playlist link - same name, songs matched in MOETIFY</span></span><span class="chev">${ico('chev', 17)}</span></button>
        <button class="act-row" data-open="creator"><span class="act-ico">${ico('heart', 18)}</span><span class="act-txt"><b>Contact creator of MOETIFY</b><span>Open Mohit's profile · @mohit — follow, message or say hi</span></span><span class="chev">${ico('chev', 17)}</span></button>
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Engine</div>
        ${API.native ? `<div class="set-row"><div class="lbl"><b>On-device engine</b><span>YouTube Music catalogue, audio streams, synced lyrics and podcasts run right here on this phone. No PC, no Wi-Fi setup, no URL.</span></div><span class="ti mono-badge" style="border-radius:50%">${ico('check', 15)}</span></div>` : `<div class="set-row"><div class="lbl"><b data-conn-title>${API.online ? 'Connected' : 'Not connected'}</b><span data-conn-sub>${esc(API.base)}</span></div><span class="ti" style="width:30px;height:30px;border-radius:50%;display:grid;place-items:center;color:#fff;background:${API.online ? 'linear-gradient(140deg,#fafafa,#8a8a94)' : 'linear-gradient(140deg,#5a5a64,#2a2a32)'};box-shadow:0 0 18px -4px rgba(255,255,255,.45)">${ico(API.online ? 'check' : 'x', 15)}</span></div>
        <div style="padding:2px 6px 8px">
          <label class="field" style="height:46px;width:100%">${ico('wifi', 17)}<input data-engine-url value="${esc(API.base)}" placeholder="http://192.168.1.20:8765" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <div style="display:flex;gap:8px;margin-top:9px">
            <button class="btn btn-primary btn-sm" data-engine-save style="flex:1">Save &amp; reconnect</button>
            <button class="btn btn-glass btn-sm" data-engine-test>Test</button>
          </div>
          <div class="connect-status" data-engine-status style="margin-top:8px;min-height:0"></div>
        </div>
        <div class="set-row" style="padding-top:2px"><div class="lbl"><b>Access token</b><span>Only needed if the engine runs with <code style="font-size:11px">--token</code></span></div></div>
        <div style="padding:0 6px 8px"><label class="field" style="height:46px;width:100%">${ico('link', 17)}<input data-engine-token value="${esc(API.token)}" placeholder="Optional — set on the engine PC" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div>`}
      </div>

      <div class="set-sec">
        <div class="set-sec-title">Data & backup</div>
        <div class="set-row"><div class="lbl"><b>Your data stays on this device</b><span>Likes, playlists and history are stored locally — no account, no tracking</span></div></div>
        <div style="display:flex;gap:8px;padding:2px 6px 8px;flex-wrap:wrap">
          <button class="btn btn-glass btn-sm" data-data="export">${ico('share', 15)} Copy backup</button>
          <button class="btn btn-glass btn-sm" data-data="import">${ico('down2', 15)} Import backup</button>
          <button class="btn btn-glass btn-sm" data-data="clear-history">${ico('clock', 15)} Clear history</button>
        <button class="btn btn-glass btn-sm" data-data="reset-feed">${ico('refresh', 15)} Reset feed</button>
          <button class="btn btn-glass btn-sm" data-data="reset" style="color:#d4d4d8">${ico('trash', 15)} Reset all data</button>
        </div>
      </div>

      <div class="set-sec" style="text-align:center;padding:18px 8px 10px">
        <div style="width:72px;height:72px;margin:0 auto 10px;filter:drop-shadow(0 0 22px rgba(var(--a2-rgb),.5))">${U.logo(72)}</div>
        <div style="font-family:var(--font-display);font-weight:800;font-size:13px;letter-spacing:.22em">MOETIFY</div>
        <div style="font-size:11px;color:var(--faint);margin-top:6px;line-height:1.55">v${esc((window.Features && Features.currentVersion && Features.currentVersion()) || '1.5.0')} · feel every frequency<br>On-device music engine: YouTube Music · LRCLIB · iTunes<br>Catalogue system adapted from Hearth (MIT)</div>
      </div>
      <div class="credit-line"><span class="credit-dot"></span>Made by Mohit<span class="credit-dot"></span></div>
      <div class="adm-heart-wrap"><button type="button" class="adm-heart-btn" data-adm-heart aria-label=""><span class="adm-heart-emoji">🖤</span></button></div>
      <div style="height:6px"></div>`;

    UI.sheet({
      title: 'Settings', sub: 'Make it yours', html, flush: false,
      refresh: () => {
        /* v1.6: refresh button sits left of the sheet X — re-applies prefs,
           refreshes the visible app page and reopens Settings fresh. */
        try { if (window.V160 && V160.refreshNow) V160.refreshNow(); else { applyTheme(L.pref('theme')); applyGlow(L.pref('glow')); applyMotion(L.pref('motion')); } } catch (e) {}
        UI.toast('Refreshed', 'refresh');
        setTimeout(() => { try { Sheets.settings(); } catch (e) {} }, 60);
      },
      onMount(s) {
        const b = s.body;
        /* themes */
        b.querySelectorAll('[data-theme-key]').forEach((el) => el.addEventListener('click', () => {
          const key = el.dataset.themeKey;
          L.pref('theme', key); applyTheme(key);
          b.querySelectorAll('[data-theme-key]').forEach((x) => x.classList.toggle('on', x === el));
          U.haptic(8); UI.toast(`${(U.THEMES.find((t) => t.key === key) || {}).name} theme`, 'sparkle');
        }));
        /* glow */
        b.querySelectorAll('[data-glow]').forEach((el) => el.addEventListener('click', () => {
          const v = el.dataset.glow; L.pref('glow', v); applyGlow(v);
          b.querySelectorAll('[data-glow]').forEach((x) => x.classList.toggle('on', x === el));
        }));
        /* video quality ceiling */
        b.querySelectorAll('[data-quality]').forEach((el) => el.addEventListener('click', () => {
          const v = String(el.dataset.quality || '720');
          L.pref('quality', (Number(v) > 720 && !L.pref('ultraPro')) ? '720' : v);
          b.querySelectorAll('[data-quality]').forEach((x) => x.classList.toggle('on', x === el));
          try { if (window.V160 && V160.refreshVideoQuality) V160.refreshVideoQuality(); } catch (e) {}
          U.haptic(7); UI.toast('Video quality: max ' + (v === '720' ? '720p (HD cap)' : v + 'p'), 'video');
        }));
        /* switches */
        b.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('click', () => {
          const key = el.dataset.toggle;
          let val = !el.classList.contains('on');
          if (key === 'radioOn') { Player.S.radioOn = val; L.pref('radioOn', val); }
          else if (key === 'smooth' || key === 'extreme' || key === 'ultraPro') {
            /* v1.6 performance modes: mutually exclusive where needed; each
               re-applies theme/motion/glow and gates the opening shine. */
            if (window.V160 && V160.setPerfMode) {
              val = V160.setPerfMode(key, val);
              b.querySelectorAll('[data-toggle="smooth"]').forEach((x) => x.classList.toggle('on', !!L.pref('smooth')));
              b.querySelectorAll('[data-toggle="extreme"]').forEach((x) => x.classList.toggle('on', !!L.pref('extreme')));
              b.querySelectorAll('[data-toggle="ultraPro"]').forEach((x) => x.classList.toggle('on', !!L.pref('ultraPro')));
              b.querySelectorAll('[data-toggle="shine"]').forEach((x) => x.classList.toggle('on', !!L.pref('shine')));
              b.querySelectorAll('[data-toggle="motion"]').forEach((x) => x.classList.toggle('on', !!L.pref('motion')));
              b.querySelectorAll('[data-toggle="haptics"]').forEach((x) => x.classList.toggle('on', !!L.pref('haptics')));
              b.querySelectorAll('[data-toggle="alwaysVideo"]').forEach((x) => x.classList.toggle('on', !!L.pref('alwaysVideo')));
              b.querySelectorAll('[data-toggle="dataSaver"]').forEach((x) => x.classList.toggle('on', !!L.pref('dataSaver')));
              b.querySelectorAll('[data-glow]').forEach((x) => x.classList.toggle('on', x.dataset.glow === L.pref('glow')));
            }
          }
          else {
            L.pref(key, val);
            if (key === 'motion') applyMotion(val);
            if (key === 'paletteFx') { if (val && Player.current) Player.refreshPalette(); else if (!val) Player.resetPalette(); }
            if (key === 'dataSaver' && val) { try { if (window.Features && Features.stopVideoMode) Features.stopVideoMode(); } catch (e) {} UI.toast('Data saver on - videos are off', 'wifi'); }
            if (key === 'alwaysVideo') {
              if (val) {
                /* switching it on while the player is open starts the video stage now */
                try {
                  if (window.PlayerUI && PlayerUI.npOpen && window.Features && Features.startVideoMode && Player.current && !L.pref('dataSaver')) {
                    UI.toast('Always-on video mode on', 'video');
                    Promise.resolve(Features.startVideoMode()).then(() => { try { PlayerUI.paintVideoBtn(); } catch (e) {} }).catch(() => {});
                  } else {
                    UI.toast('Always-on video mode on', 'video');
                  }
                } catch (e) { UI.toast('Always-on video mode on', 'video'); }
              } else {
                UI.toast('Always-on video mode off', 'video');
              }
            }
          }
          el.classList.toggle('on', val);
          U.haptic(8);
        }));
        /* crossfade slider */
        const cf = b.querySelector('[data-slider="crossfade"]');
        cf.addEventListener('input', () => {
          const v = Number(cf.value);
          cf.style.setProperty('--val', (v / 12 * 100) + '%');
          b.querySelector('[data-cf-val]').textContent = v ? v + 's' : 'Off';
          Player.setCrossfade(v);
        });
        /* open sub-sheets */
        b.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', () => {
          const k = el.dataset.open;
          if (k === 'sound') Sheets.sound();
          else if (k === 'sleep') Sheets.sleep();
          else if (k === 'speed') Sheets.speed();
          else if (k === 'ambient') Sheets.ambient();
          else if (k === 'podcasts') Sheets.podcasts();
          else if (k === 'updates') Sheets.updates();
          else if (k === 'spotify') Sheets.importSpotify();
          else if (k === 'launch-film') closeAnd(() => { if (window.LaunchFilm) LaunchFilm.open({ source: 'settings' }); });
          else if (k === 'creator') closeAnd(() => {
            /* v2.8.6: Contact creator of MOETIFY → opens the creator's profile */
            const em = String(window.MOETIFY_CREATOR_EMAIL || 'mohit4625b@gmail.com').trim().toLowerCase();
            try {
              if (window.Social) {
                if (!Social.S.open) Social.open({ tab: 'profile' });
                if (Social.S.open) {
                  if (typeof Social.go === 'function') Social.go('profile', { userId: em });
                } else {
                  UI.toast('Sign in to open the creator profile', 'lock');
                }
              }
            } catch (e) {}
          });
        }));
        /* engine (desktop-preview mode only — the Android app uses the on-device engine) */
        const urlInp = b.querySelector('[data-engine-url]');
        const tokInp = b.querySelector('[data-engine-token]');
        const status = b.querySelector('[data-engine-status]');
        const connTitle = b.querySelector('[data-conn-title]');
        const connSub = b.querySelector('[data-conn-sub]');
        if (urlInp && tokInp && status && connTitle && connSub) {
        const setStatus = (txt, cls) => { status.textContent = txt || ''; status.className = 'connect-status ' + (cls || ''); };
        b.querySelector('[data-engine-save]').addEventListener('click', async () => {
          API.setBase(urlInp.value); API.setToken(tokInp.value);
          setStatus('Connecting…', '');
          const h = await API.ping(6000);
          if (h && h.ok) {
            setStatus('Connected · engine ' + (h.version || ''), 'ok');
            connTitle.textContent = 'Connected'; connSub.textContent = API.base;
            UI.toast('Engine connected', 'check');
            Views.state.home = null; Views.state.discover = null;
            if (App && App.refreshCurrentTab) App.refreshCurrentTab();
            Views.updateOfflineSlots();
          } else {
            setStatus('Could not reach that address. Is the engine running?', 'err');
            connTitle.textContent = 'Not connected';
          }
        });
        b.querySelector('[data-engine-test]').addEventListener('click', async () => {
          const old = API.base; API.setBase(urlInp.value);
          setStatus('Testing…', '');
          const h = await API.ping(6000);
          if (h && h.ok) setStatus('Reachable · engine ' + (h.version || ''), 'ok'); else setStatus('No answer from that address', 'err');
          API.setBase(old);
        });
        }
        /* data */
        b.querySelectorAll('[data-data]').forEach((el) => el.addEventListener('click', async () => {
          const k = el.dataset.data;
          if (k === 'export') {
            try { await navigator.clipboard.writeText(L.exportData()); UI.toast('Backup copied to clipboard', 'check'); }
            catch (e) { UI.toast('Clipboard unavailable', 'sad'); }
          } else if (k === 'import') {
            const txt = await UI.prompt({ title: 'Import backup', message: 'Paste a MOETIFY backup you copied earlier.', multiline: true, placeholder: '{ "app": "moetify", … }', confirm: 'Import' });
            if (!txt) return;
            try { L.importData(txt); UI.toast('Backup imported', 'check'); }
            catch (e) { UI.toast('That backup is not valid', 'sad'); }
          } else if (k === 'clear-history') {
            const ok = await UI.confirm({ title: 'Clear listening history?', message: 'Your plays and stats will be forgotten. Likes and playlists stay.', confirm: 'Clear history', danger: true });
            if (ok) { L.resetHistory(); UI.toast('History cleared', 'check'); }
          } else if (k === 'reset-feed') {
            /* v3.0.0: the Home feed is saved and stays identical across
               relaunches — this is the one way to throw it away and let a
               new one be built. Type RESET to confirm. */
            let typed = '';
            try {
              typed = await UI.prompt({ title: 'Reset your feed?', message: 'This clears the saved Home feed. A brand-new feed is built from scratch. Type RESET to confirm.', placeholder: 'RESET', confirm: 'Reset feed' });
            } catch (e) { typed = null; }
            if (typed == null) return;
            if (String(typed).trim().toUpperCase() !== 'RESET') { UI.toast('Type RESET to confirm', 'sad'); return; }
            try { Views.resetHomeFeed(); } catch (e) {}
            try { if (Views.resetTasteCache) Views.resetTasteCache(); } catch (e) {}
            UI.toast('Feed reset — building a fresh one', 'refresh');
            try { if (App.tab === 'home') Views.loadHome(true); } catch (e) {}
          } else if (k === 'reset') {
            const ok = await UI.confirm({ title: 'Reset everything?', message: 'Likes, playlists, history and preferences on this device will be erased. This cannot be undone.', confirm: 'Reset all', danger: true });
            if (ok) { L.resetData(); L.resetPrefs(); applyTheme(L.pref('theme')); applyGlow(L.pref('glow')); applyMotion(L.pref('motion')); UI.toast('Everything reset', 'check'); s.close(); }
          }
        }));
        /* v1.5 listening extras (headphone, swipes, battery, hi-res, tools) */
        if (window.Extras && Extras.bindSettings) { try { Extras.bindSettings(b); } catch (e) {} }
        /* hidden admin easter egg: 10 taps on the Settings 🖤 */
        if (window.Admin && Admin.bindSettings) { try { Admin.bindSettings(b); } catch (e) {} }
        /* v1.6 rating stars + thanks animation + owner ratings inbox */
        if (window.V161 && V161.bindRating) { try { V161.bindRating(b); } catch (e) {} }
        else if (window.V160 && V160.bindRating) { try { V160.bindRating(b); } catch (e) {} }
      },
    });
  };

  function sleepSub() {
    const left = Player.sleepRemaining();
    if (left > 0) return `Fades out in ${Math.ceil(left / 60)} min`;
    if (Player.sleepEnd) return 'Stops after this song finishes';
    return 'Fade out after a set time';
  }
  function speedSub() {
    const r = AudioEngine.el ? (AudioEngine.el.playbackRate || 1) : 1;
    return r === 1 ? 'Normal (1.0×)' : r.toFixed(2).replace(/\.?0+$/, '') + '× speed';
  }

  /* ═══════════════════════ sound ═══════════════════════ */
  Sheets.sound = function () {
    const allProfs = () => (AudioEngine.allProfiles ? AudioEngine.allProfiles() : AudioEngine.PROFILES);
    const bands = (AudioEngine.BANDS || [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
    const fmtBand = (f) => f >= 1000 ? (f / 1000) + 'k' : String(f);
    const cur = L.pref('sound');
    const profs = allProfs();
    const html = `
      <div class="set-row" style="padding-top:2px"><div class="lbl"><b>Sound profile</b><span>10-band EQ tuned per vibe — applied live to the playing song</span></div></div>
      <div class="eq-grid" data-eq-grid>${Object.keys(profs).map((k) => `<button class="eq-preset ${k === cur ? 'on' : ''}${profs[k].custom ? ' eq-custom' : ''}" data-prof="${esc(k)}"><b>${esc(profs[k].name)}</b><span>${esc(profs[k].desc)}</span></button>`).join('')}<button class="eq-preset eq-plus" type="button" data-prof-new aria-label="Create a custom sound profile"><i class="eq-plus-ic">${ico('plus', 22)}</i><b>Custom EQ</b><span>Build your own curve</span></button></div>
      <div class="eq-editor" data-eq-editor hidden>
        <div class="eq-ed-head"><b data-eq-title>New custom profile</b><button class="eq-ed-x" type="button" data-eq-close aria-label="Close editor">${ico('x', 15)}</button></div>
        <input class="s2-input eq-ed-name" data-eq-name maxlength="28" placeholder="Name this curve" aria-label="Preset name">
        <div class="eq-ed-bands">${bands.map((f, i) => `<label class="eq-ed-band"><b data-eq-val="${i}">0</b><input type="range" min="-10" max="10" step="0.5" value="0" data-eq-band="${i}" aria-label="${fmtBand(f)} Hz"><span>${fmtBand(f)}</span></label>`).join('')}</div>
        <div class="eq-ed-actions"><button class="btn btn-primary shine btn-sm" type="button" data-eq-save>${ico('check', 15)} Save preset</button><button class="btn btn-glass btn-sm" type="button" data-eq-reset>Flat</button><button class="btn btn-glass btn-sm" type="button" data-eq-del hidden>Delete</button></div>
      </div>
      <div class="set-row" style="margin-top:8px"><div class="lbl"><b>Preamp</b><span data-pre-val>${Number(L.pref('preamp')) > 0 ? '+' : ''}${Number(L.pref('preamp'))} dB</span></div></div>
      <input class="slider" type="range" min="-6" max="6" step="0.5" value="${Number(L.pref('preamp')) || 0}" data-slider="preamp" style="--val:${((Number(L.pref('preamp')) || 0) + 6) / 12 * 100}%">
      <div class="set-row" style="margin-top:12px"><div class="lbl"><b>Bass Boost</b><span data-bass-val>${Number(L.pref('bass')) > 0 ? '+' + Number(L.pref('bass')) + ' dB low end' : 'Off - extra sub-bass shelf'}</span></div></div>
      <input class="slider" type="range" min="0" max="12" step="1" value="${Number(L.pref('bass')) || 0}" data-slider="bass" style="--val:${(Number(L.pref('bass')) || 0) / 12 * 100}%">
      <div class="dnote" style="padding-top:10px">${ico('sparkle', 11)} Profiles reshape bass, mids and air in real time — no restart needed. Preamp above 0 dB boosts, below 0 dB tames hot masters.</div>`;
    UI.sheet({
      title: 'Sound', sub: 'Shape the frequency', html,
      onMount(s) {
        const body = s.body;
        const grid = body.querySelector('[data-eq-grid]');
        const ed = body.querySelector('[data-eq-editor]');
        const edTitle = body.querySelector('[data-eq-title]');
        const edName = body.querySelector('[data-eq-name]');
        const edSave = body.querySelector('[data-eq-save]');
        const edReset = body.querySelector('[data-eq-reset]');
        const edDel = body.querySelector('[data-eq-del]');
        const edClose = body.querySelector('[data-eq-close]');
        const bandEls = Array.from(body.querySelectorAll('[data-eq-band]'));
        let editingId = '';
        const gainsNow = () => bandEls.map((el) => Number(el.value) || 0);
        const paintBands = (g) => {
          bandEls.forEach((el, i) => {
            const v = Number((g && g[i]) || 0);
            el.value = String(v);
            el.style.setProperty('--val', ((v + 10) / 20 * 100) + '%');
            const lab = body.querySelector(`[data-eq-val="${i}"]`);
            if (lab) lab.textContent = (v > 0 ? '+' : '') + v;
          });
        };
        const livePreview = () => { try { AudioEngine.setEqBands(gainsNow()); } catch (e) {} };
        const paintGrid = () => {
          const all = allProfs();
          const now = L.pref('sound');
          grid.querySelectorAll('[data-prof]').forEach((x) => { x.classList.toggle('on', x.dataset.prof === now); });
          /* drop removed custom tiles, add newly saved ones before the "+" tile */
          grid.querySelectorAll('[data-prof]').forEach((x) => { if (!all[x.dataset.prof]) x.remove(); });
          Object.keys(all).forEach((k) => {
            if (!all[k].custom || grid.querySelector(`[data-prof="${k}"]`)) return;
            const b = document.createElement('button');
            b.className = 'eq-preset eq-custom'; b.dataset.prof = k;
            b.innerHTML = `<b>${esc(all[k].name)}</b><span>${esc(all[k].desc)}</span>`;
            const plus = grid.querySelector('[data-prof-new]');
            grid.insertBefore(b, plus);
          });
          grid.querySelectorAll('[data-prof]').forEach((x) => { if (x.dataset.prof === now) x.classList.add('on'); });
        };
        const openEditor = (id) => {
          const all = allProfs();
          editingId = id && all[id] && all[id].custom ? id : '';
          const p = editingId ? all[editingId] : null;
          edTitle.textContent = p ? 'Edit ' + p.name : 'New custom profile';
          edName.value = p ? p.name : '';
          const start = p ? p.gains : (all[L.pref('sound')] || all.flat).gains;
          paintBands(start);
          edDel.hidden = !editingId;
          ed.hidden = false;
          ed.classList.add('on');
          s.el.classList.add('eq-editing');
          try { ed.scrollIntoView({ block: 'nearest' }); } catch (e) {}
        };
        const closeEditor = () => {
          ed.hidden = true; ed.classList.remove('on'); editingId = '';
          s.el.classList.remove('eq-editing');
          try { const all = allProfs(); AudioEngine.setSound(all[L.pref('sound')] ? L.pref('sound') : 'flat'); } catch (e) {}
          paintGrid();
        };
        grid.addEventListener('click', (e) => {
          const plus = e.target.closest('[data-prof-new]');
          if (plus) { U.haptic(6); openEditor(''); return; }
          const el = e.target.closest('[data-prof]');
          if (!el) return;
          const k = el.dataset.prof, all = allProfs();
          if (!all[k]) return;
          AudioEngine.setSound(k);
          grid.querySelectorAll('[data-prof]').forEach((x) => x.classList.toggle('on', x === el));
          UI.toast(all[k].name + ' profile', 'sliders');
        });
        /* editing a saved custom preset: tap the active custom tile again */
        grid.addEventListener('dblclick', (e) => {
          const el = e.target.closest('[data-prof]'); if (!el) return;
          const all = allProfs(); if (all[el.dataset.prof] && all[el.dataset.prof].custom) openEditor(el.dataset.prof);
        });
        bandEls.forEach((el) => el.addEventListener('input', () => {
          const i = Number(el.dataset.eqBand), v = Number(el.value) || 0;
          el.style.setProperty('--val', ((v + 10) / 20 * 100) + '%');
          const lab = body.querySelector(`[data-eq-val="${i}"]`); if (lab) lab.textContent = (v > 0 ? '+' : '') + v;
          livePreview();
        }));
        edClose.addEventListener('click', closeEditor);
        edReset.addEventListener('click', () => { paintBands([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]); livePreview(); });
        edSave.addEventListener('click', () => {
          const key = AudioEngine.saveCustomProfile(editingId, edName.value, gainsNow());
          AudioEngine.setSound(key);
          U.haptic(8);
          UI.toast((allProfs()[key] || {}).name || 'Custom profile', 'sliders');
          closeEditor();
        });
        edDel.addEventListener('click', () => {
          if (!editingId) return;
          AudioEngine.deleteCustomProfile(editingId);
          U.haptic(8);
          UI.toast('Custom profile removed', 'trash');
          closeEditor();
        });
        const sl = s.body.querySelector('[data-slider="preamp"]');
        const pv = s.body.querySelector('[data-pre-val]');
        sl.addEventListener('input', () => {
          const v = Number(sl.value);
          sl.style.setProperty('--val', ((v + 6) / 12 * 100) + '%');
          pv.textContent = (v > 0 ? '+' : '') + v + ' dB';
          L.pref('preamp', v);
          AudioEngine.setPreamp(v);
        });
        const bl = s.body.querySelector('[data-slider="bass"]');
        const bv = s.body.querySelector('[data-bass-val]');
        if (bl) bl.addEventListener('input', () => {
          const v = Number(bl.value);
          bl.style.setProperty('--val', (v / 12 * 100) + '%');
          bv.textContent = v ? '+' + v + ' dB low end' : 'Off - extra sub-bass shelf';
          if (AudioEngine.setBass) AudioEngine.setBass(v); else { L.pref('bass', v); if (AudioEngine._applyGains) AudioEngine._applyGains(); }
        });
      },
    });
  };

  /* ═══════════════════════ sleep timer ═══════════════════════ */
  let sleepTick = null;
  Sheets.sleep = function () {
    const opts = [10, 20, 30, 45, 60, 90];
    const html = `
      <div class="set-row"><div class="lbl"><b>Fade out after</b><span>The music gently fades to silence, then pauses</span></div><span class="val" data-sleep-left></span></div>
      <div class="opt-grid">${opts.map((m) => `<button class="chip" data-min="${m}">${m} min</button>`).join('')}</div>
      <div class="set-row"><div class="lbl"><b>Stop after this song</b><span>Finish the current track, then rest</span></div><button class="switch ${Player.sleepEnd ? 'on' : ''}" data-end></button></div>
      <div class="opt-grid" style="padding-top:8px"><button class="chip" data-min="0">${ico('x', 13)} Turn off timer</button></div>
      <div class="dnote">${ico('moon', 11)} Tip: pair the sleep timer with the Ambient mixer's campfire for a slow wind-down.</div>`;
    UI.sheet({
      title: 'Sleep timer', sub: sleepSub(), html,
      onMount(s) {
        const left = s.body.querySelector('[data-sleep-left]');
        const paint = () => {
          const rem = Player.sleepRemaining();
          left.textContent = rem > 0 ? U.fmtTime(rem) + ' left' : (Player.sleepEnd ? 'End of song' : 'Off');
          const sub = s.el.querySelector('.sub'); if (sub) sub.textContent = sleepSub();
        };
        paint();
        clearInterval(sleepTick);
        sleepTick = setInterval(() => { if (!document.body.contains(s.el)) { clearInterval(sleepTick); return; } paint(); }, 1000);
        s.body.querySelectorAll('[data-min]').forEach((el) => el.addEventListener('click', () => {
          const m = Number(el.dataset.min);
          if (m === 0) { Player.setSleep(0); UI.toast('Sleep timer off', 'moon'); }
          else { Player.setSleep(m); UI.toast(`Fading out in ${m} minutes`, 'moon'); }
          paint();
        }));
        s.body.querySelector('[data-end]').addEventListener('click', (e) => {
          const on = !e.currentTarget.classList.contains('on');
          e.currentTarget.classList.toggle('on', on);
          Player.setSleepEnd(on);
          paint();
        });
      },
      onClose() { clearInterval(sleepTick); },
    });
  };

  /* ═══════════════════════ playback speed ═══════════════════════ */
  Sheets.speed = function () {
    const opts = [{ v: 0.75, l: '0.75×' }, { v: 1, l: '1.0× Normal' }, { v: 1.25, l: '1.25×' }, { v: 1.5, l: '1.5×' }, { v: 2, l: '2.0×' }];
    const cur = (AudioEngine.el && AudioEngine.el.playbackRate) || 1;
    const html = `<div class="set-row"><div class="lbl"><b>Playback speed</b><span>Pitch stays natural — great for podcasts and long mixes</span></div></div>
      <div class="opt-grid">${opts.map((o) => `<button class="chip ${Math.abs(o.v - cur) < 0.01 ? 'accent-on' : ''}" data-spd="${o.v}">${esc(o.l)}</button>`).join('')}</div>
      <div class="opt-grid"><button class="chip" data-spd="1">${ico('speed', 13)} Reset to normal</button></div>`;
    UI.sheet({
      title: 'Playback speed', sub: 'Set the tempo', html,
      onMount(s) {
        s.body.querySelectorAll('[data-spd]').forEach((el) => el.addEventListener('click', () => {
          const v = Number(el.dataset.spd);
          Actions.setSpeed(v);
          s.body.querySelectorAll('[data-spd]').forEach((x) => x.classList.toggle('accent-on', Math.abs(Number(x.dataset.spd) - v) < 0.01 && x.dataset.spd !== '1'));
          s.el.querySelector('.sub').textContent = v === 1 ? 'Normal (1.0×)' : v + '× speed';
        }));
      },
    });
  };

  /* ═══════════════════════ ambient mixer ═══════════════════════ */
  let ambTimer = null;
  Sheets.ambient = function () {
    const lv = L.pref('ambient') || { fire: 0, rain: 0 };
    const html = `
      <div class="set-row"><div class="lbl"><b>${ico('fire', 13)} Campfire</b><span>Warm crackle with soft room rumble</span></div><span class="val" data-amb-val="fire">${Math.round(lv.fire * 100)}%</span></div>
      <input class="slider" type="range" min="0" max="100" step="1" value="${Math.round(lv.fire * 100)}" data-amb="fire" style="--val:${lv.fire * 100}%">
      <div class="set-row" style="margin-top:8px"><div class="lbl"><b>${ico('wave', 13)} Rain</b><span>A soft, steady rain hush</span></div><span class="val" data-amb-val="rain">${Math.round(lv.rain * 100)}%</span></div>
      <input class="slider" type="range" min="0" max="100" step="1" value="${Math.round(lv.rain * 100)}" data-amb="rain" style="--val:${lv.rain * 100}%">
      <div class="opt-grid" style="padding-top:12px"><button class="chip" data-amb-off>${ico('x', 13)} Silence ambience</button></div>
      <div class="dnote">${ico('sparkle', 11)} Generated live on this device — no files, no downloads. Mixes on top of whatever is playing.</div>`;
    UI.sheet({
      title: 'Ambient mixer', sub: 'Set the room tone', html,
      onMount(s) {
        const update = () => {
          const cur = L.pref('ambient') || { fire: 0, rain: 0 };
          Ambient.setLevels({ fire: cur.fire, rain: cur.rain });
          clearTimeout(ambTimer);
          ambTimer = setTimeout(() => Ambient.setLevels(L.pref('ambient')), 900);
        };
        s.body.querySelectorAll('[data-amb]').forEach((sl) => sl.addEventListener('input', () => {
          const k = sl.dataset.amb; const v = Number(sl.value) / 100;
          sl.style.setProperty('--val', (v * 100) + '%');
          s.body.querySelector(`[data-amb-val="${k}"]`).textContent = Math.round(v * 100) + '%';
          const cur = Object.assign({ fire: 0, rain: 0 }, L.pref('ambient'));
          cur[k] = v; L.pref('ambient', cur);
          Ambient.setLevels(cur);
        }));
        s.body.querySelector('[data-amb-off]').addEventListener('click', () => {
          L.pref('ambient', { fire: 0, rain: 0 });
          Ambient.stop();
          s.body.querySelectorAll('[data-amb]').forEach((sl) => { sl.value = 0; sl.style.setProperty('--val', '0%'); });
          s.body.querySelectorAll('[data-amb-val]').forEach((el) => { el.textContent = '0%'; });
          UI.toast('Ambience silenced', 'moon');
        });
      },
      onClose() { clearTimeout(ambTimer); setTimeout(() => Ambient.setLevels(L.pref('ambient')), 500); },
    });
  };

  /* ═══════════════════════ podcasts ═══════════════════════ */
  function hashId(s) { let h = 0; for (let i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; } return Math.abs(h).toString(36); }
  Sheets.podcasts = function () {
    let mode = 'charts', list = [], feed = null, feedPod = null, token = 0;
    const html = `
      <div class="searchbar" style="height:46px;margin-bottom:10px">
        <span class="s-ico">${ico('search', 18)}</span>
        <input id="pod-q" placeholder="Search podcasts…" autocomplete="off" enterkeyhint="search">
      </div>
      <div id="pod-body"></div>`;
    UI.sheet({
      title: 'Podcasts', sub: 'Charts, search and episodes', flush: true, html,
      onMount(s) {
        const body = s.body.querySelector('#pod-body');
        const inp = s.body.querySelector('#pod-q');
        const sub = s.el.querySelector('.sub');
        const setSub = (t) => { if (sub) sub.textContent = t; };
        const paint = () => {
          if (mode === 'feed' && feed) {
            const eps = feed.episodes || [];
            body.innerHTML = `<div style="padding:2px 10px 10px">
                <button class="chip" data-pod-back style="margin-bottom:12px">${ico('back', 14)} All podcasts</button>
                <div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
                  <div style="width:74px;height:74px;border-radius:20px;overflow:hidden;flex:none;border:1px solid rgba(255,255,255,.14);box-shadow:0 14px 30px -12px rgba(0,0,0,.85)">${(feed.image || (feedPod && feedPod.art)) ? `<img src="${esc(artUrl(feed.image || feedPod.art, 300))}" style="width:100%;height:100%;object-fit:cover" onerror="this.style.opacity='0'">` : ''}</div>
                  <div style="min-width:0"><div style="font-size:16px;font-weight:650;line-height:1.25" class="clamp2">${esc(feed.title || (feedPod && feedPod.name) || 'Podcast')}</div><div style="font-size:11.5px;color:var(--dim);margin-top:4px">${eps.length} episodes</div></div>
                </div>
                ${feed.description ? `<div class="dnote" style="padding:0 0 8px" >${esc(feed.description.slice(0, 190))}${feed.description.length > 190 ? '…' : ''}</div>` : ''}
              </div>
              <div class="tracks" style="padding:0 10px">${eps.slice(0, 60).map((ep, i) => `
                <div class="trow" data-ep="${i}" data-vid="podcast-${esc(hashId(ep.guid || ep.enclosure_url || ep.title))}">
                  <span class="tnum">${i + 1}</span>
                  <div class="tmeta"><div class="tt clamp2">${esc(ep.title || 'Episode')}</div><div class="ts ellip"><span class="badge">EP</span>${esc(ep.published ? ep.published.slice(5, 16) : '')}</div></div>
                  <span class="tdur">${ep.duration_s ? fmtTime(ep.duration_s) : ''}</span>
                </div>`).join('')}</div>
              ${eps.length ? '' : '<div class="empty" style="padding:24px"><h4>No episodes</h4><p>This feed is empty or blocked.</p></div>'}`;
            setSub(`${feed.title || 'Podcast'} · tap an episode to play`);
            body.querySelector('[data-pod-back]').addEventListener('click', () => { mode = feedPod && feedPod._fromSearch ? 'search' : 'charts'; feed = null; paint(); });
            body.querySelectorAll('[data-ep]').forEach((el) => el.addEventListener('click', () => {
              const idx = Number(el.dataset.ep);
              const tracks = eps.filter((e) => e.enclosure_url).map((e) => ({
                video_id: 'podcast-' + hashId(e.guid || e.enclosure_url || e.title),
                title: e.title || 'Episode', artist: feed.title || 'Podcast', album: '',
                duration: e.duration_s ? fmtTime(e.duration_s) : '', duration_sec: Number(e.duration_s) || 0,
                thumbnail: feed.image || (feedPod && feedPod.art) || '', kind: 'podcast', url: e.enclosure_url,
              }));
              const ep = eps[idx];
              const hit = tracks.findIndex((tr) => tr.video_id === 'podcast-' + hashId(ep.guid || ep.enclosure_url || ep.title));
              if (hit < 0) { UI.toast('Episode has no audio file', 'sad'); return; }
              s.close();
              Player.S.radioOn = false; // don't radio-fill podcasts
              setTimeout(() => Player.playList(tracks, hit), 60);
              UI.toast('Playing episode', 'podcast');
            }));
            return;
          }
          if (mode === 'loading') { body.innerHTML = `<div style="padding:4px 10px">${Array.from({ length: 6 }, () => `<div class="search-loading" style="padding:0;margin-bottom:10px"><div class="srow"><div class="skel" style="width:56px;height:56px;border-radius:16px"></div><div style="flex:1"><div class="skel b"></div><div class="skel c" style="margin-top:8px"></div></div></div></div>`).join('')}</div>`; return; }
          if (mode === 'error') { body.innerHTML = `<div class="empty" style="padding:26px 16px"><div class="orb-ico">${ico('wifi', 26)}</div><h4>Couldn't load podcasts</h4><p>Check the engine connection and try again.</p></div>`; return; }
          body.innerHTML = `${mode === 'search' ? `<div class="q-now-label">RESULTS · ${list.length}</div>` : `<div class="q-now-label">TOP PODCASTS · US</div>`}
            <div style="padding:0 4px">${list.map((p, i) => `<button class="pick-row" data-pod="${i}">
              <span class="pl-thumb" style="width:58px;height:58px;border-radius:16px;overflow:hidden">${p.art ? `<img src="${esc(artUrl(p.art, 200))}" alt="" loading="lazy" onerror="this.style.opacity='0'">` : ''}</span>
              <span class="pick-txt"><b class="clamp2" style="line-height:1.25">${esc(p.name)}</b><span class="ellip">${esc(p.artist || p.genre || 'Podcast')}</span></span>
              <span class="chev">${ico('chev', 17)}</span>
            </button>`).join('') || '<div class="q-hint">No podcasts found.</div>'}</div>`;
          setSub(mode === 'search' ? `Results for “${listQ}”` : 'Top shows — or search above');
          body.querySelectorAll('[data-pod]').forEach((el) => el.addEventListener('click', () => {
            const p = list[Number(el.dataset.pod)];
            if (!p) return;
            p._fromSearch = mode === 'search';
            openFeed(p);
          }));
        };
        let listQ = '';
        async function openFeed(p) {
          feedPod = p; mode = 'loading'; const my = ++token; paint(); setSub('Loading episodes…');
          try {
            const d = await API.get('/api/podcasts/feed', { url: p.feed_url || '', itunes_id: p.itunes_id || '' }, { timeout: 25000 });
            if (my !== token) return;
            if (d.error && !(d.episodes || []).length) { mode = 'error'; paint(); setSub(d.error || 'Feed failed'); return; }
            feed = d; mode = 'feed'; paint();
          } catch (e) { if (my !== token) return; mode = 'error'; paint(); }
        }
        async function loadCharts() {
          mode = 'loading'; paint();
          try {
            const d = await API.get('/api/podcasts/charts', { country: 'us' }, { timeout: 20000 });
            list = d.podcasts || []; listQ = '';
            if (!list.length) { mode = 'error'; } else mode = 'charts';
          } catch (e) { mode = 'error'; }
          paint();
        }
        let searchTimer = null;
        inp.addEventListener('input', () => {
          clearTimeout(searchTimer);
          const v = inp.value.trim();
          if (!v) { loadCharts(); return; }
          searchTimer = setTimeout(async () => {
            listQ = v; mode = 'loading'; paint();
            try { const d = await API.get('/api/podcasts/search', { q: v }, { timeout: 20000 }); list = d.podcasts || []; mode = 'search'; }
            catch (e) { mode = 'error'; }
            paint();
          }, 450);
        });
        loadCharts();
      },
    });
  };

  /* ═══════════════════════ command palette ═══════════════════════ */
  Sheets.palette = function () {
    const cmds = [
      { l: 'Go to Home', s: 'Your daily mix', i: 'home', run: () => App.goto('home') },
      { l: 'Go to Discover', s: 'Charts, moods, new releases', i: 'compass', run: () => App.goto('discover') },
      { l: 'Go to World Explorer', s: '74 stations across the globe', i: 'globe', run: () => App.goto('world') },
      { l: 'Go to Search', s: 'Find songs, artists, albums, links', i: 'search', run: () => Actions.focusSearch() },
      { l: 'Go to Library', s: 'Playlists, liked, history, stats', i: 'library', run: () => App.goto('library') },
      { l: 'Open Now Playing', s: 'Full player with lyrics', i: 'wave', run: () => { if (Player.current) PlayerUI.openNp(); else UI.toast('Nothing playing yet', 'sad'); } },
      { l: 'Toggle shuffle', s: 'Shuffle the queue', i: 'shuffle', run: () => { Player.toggleShuffle(); UI.toast(Player.shuffle ? 'Shuffle on' : 'Shuffle off', 'shuffle'); } },
      { l: 'Cycle repeat', s: 'Off / queue / one', i: 'repeat', run: () => { Player.setRepeat(Player.repeat === 'off' ? 'all' : Player.repeat === 'all' ? 'one' : 'off'); UI.toast('Repeat: ' + Player.repeat, 'repeat'); } },
      { l: 'Show queue', s: 'What\'s up next', i: 'queue', run: () => Sheets.queue() },
      { l: 'Sound profile', s: 'EQ and preamp', i: 'sliders', run: () => Sheets.sound() },
      { l: 'Ambient mixer', s: 'Campfire and rain', i: 'fire', run: () => Sheets.ambient() },
      { l: 'Sleep timer', s: 'Fade out and rest', i: 'moon', run: () => Sheets.sleep() },
      { l: 'Podcasts', s: 'Charts and episodes', i: 'podcast', run: () => Sheets.podcasts() },
      { l: 'Playback speed', s: '0.75× to 2×', i: 'speed', run: () => Sheets.speed() },
      { l: 'Music & library', s: 'On-device info, backups, reset', i: 'settings', run: () => Sheets.settings() },
      { l: 'Play something random', s: 'One of your recent songs', i: 'play', run: () => { const r = L.recentTracks(20); if (r.length) { Player.playList(r, Math.floor(Math.random() * r.length)); UI.toast('Playing a random favourite', 'play'); } else UI.toast('Nothing in history yet', 'sad'); } },
      { l: 'Open Settings', s: 'Appearance, audio, data', i: 'settings', run: () => Sheets.settings() },
      { l: 'Copy share link', s: 'Current song on YouTube', i: 'share', run: () => { if (Player.current) Sheets.share(Player.current); } },
    ];
    const html = `<div class="cmd-form"><label class="field">${ico('sparkle', 18)}<input id="cmd-q" placeholder="Type a command…" autocomplete="off" enterkeyhint="go"></label></div><div id="cmd-list"></div>`;
    UI.sheet({
      title: 'Command palette', sub: 'Jump anywhere · do anything', flush: false, html,
      onMount(s) {
        const inp = s.body.querySelector('#cmd-q');
        const listEl = s.body.querySelector('#cmd-list');
        let sel = 0, shown = cmds;
        const paint = () => {
          listEl.innerHTML = shown.map((c, i) => `<button class="cmd-item" data-cmd="${i}" style="${i === sel ? 'background:rgba(255,255,255,.08)' : ''}">
            <span class="act-ico">${ico(c.i, 17)}</span><span><b>${esc(c.l)}</b><small>${esc(c.s)}</small></span>${i === sel ? `<span class="k">${ico('chev', 11)}</span>` : ''}
          </button>`).join('') || `<div class="q-hint">No matching command</div>`;
          listEl.querySelectorAll('[data-cmd]').forEach((el) => el.addEventListener('click', () => run(Number(el.dataset.cmd))));
        };
        const run = (i) => { const c = shown[i]; if (!c) return; s.close(); setTimeout(() => { try { c.run(); } catch (e) { console.error(e); } }, 40); };
        const filter = () => {
          const q = inp.value.trim().toLowerCase();
          shown = !q ? cmds : cmds.filter((c) => (c.l + ' ' + c.s).toLowerCase().includes(q));
          sel = 0; paint();
        };
        inp.addEventListener('input', filter);
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); paint(); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
          else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
        });
        paint();
        setTimeout(() => { try { inp.focus(); } catch (e) {} }, 60);
      },
    });
  };

  /* ═══════════════════════ misc ═══════════════════════ */
  Sheets.offlineHelp = function () {
    UI.sheet({
      title: 'Connect the engine', sub: 'One tiny server, on your PC or laptop',
      html: `<div class="set-sec">
        <div class="connect-steps open" style="display:block">
          <b>1.</b> On the PC, open the <code>moetify</code> folder and run <code>start-engine.bat</code> (Windows) — a terminal window appears with an address like <code>http://192.168.1.20:8765</code>.<br><br>
          <b>2.</b> Phone and PC on the same Wi-Fi.<br><br>
          <b>3.</b> Paste that address below and hit <b>Save &amp; reconnect</b>.<br><br>
          <b>Emulator?</b> Use <code>http://10.0.2.2:8765</code>.
        </div>
        <div style="padding:12px 4px 6px"><label class="field" style="height:48px">${ico('wifi', 17)}<input data-engine-url value="${esc(API.base)}" placeholder="http://192.168.1.20:8765" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div>
        <button class="btn btn-primary" data-engine-save style="width:100%">Save &amp; reconnect</button>
        <div class="connect-status" data-engine-status style="margin-top:10px;text-align:center"></div>
      </div>`,
      onMount(s) {
        const inp = s.body.querySelector('[data-engine-url]');
        const st = s.body.querySelector('[data-engine-status]');
        s.body.querySelector('[data-engine-save]').addEventListener('click', async () => {
          API.setBase(inp.value);
          st.textContent = 'Connecting…'; st.className = 'connect-status';
          const h = await API.ping(6000);
          if (h && h.ok) { st.textContent = 'Connected'; st.className = 'connect-status ok'; UI.toast('Engine connected', 'check'); s.close(); Views.state.home = null; Views.state.discover = null; if (App.refreshCurrentTab) App.refreshCurrentTab(); Views.updateOfflineSlots(); }
          else { st.textContent = 'Still no answer — check the address and that the PC server is running.'; st.className = 'connect-status err'; }
        });
      },
    });
  };

  window.Sheets = Sheets;
})();
