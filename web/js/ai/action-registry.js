/* MOETIFY · Action Registry (v3.1.3)
   UI-free wrappers around app logic, the audio player, playlists and social
   collections. Every AI tool call goes through registry.execute(name, args),
   which validates the name against MoetifyGeminiTools first (allowlist only).
   Strict non-autoplay: recommendation/queue tools never touch playback. */
(function () {
  'use strict';

  var preview = { suggestions: [], queue: [], reason: '', theme: '', mood: '', at: 0 };

  function emitPreview() {
    try { window.dispatchEvent(new CustomEvent('moetify-ai:preview', { detail: preview })); } catch (e) {}
  }
  function norm(s) { return String(s || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^a-z0-9\u0900-\u097F]+/g, ' ').trim(); }
  function tokens(s) { return norm(s).split(/\s+/).filter(function (w) { return w.length > 1; }); }
  function mapTrack(t) {
    if (!t || !t.video_id || !t.title) return null;
    return {
      video_id: String(t.video_id), title: String(t.title).slice(0, 140), artist: String(t.artist || t.channel || 'Unknown artist').slice(0, 100),
      thumbnail: String(t.thumbnail || ''), duration_sec: Math.round(Number(t.duration_sec || t.duration) || 0),
      kind: t.kind || 'youtube', genre: t.genre || '', query: t.query || ''
    };
  }
  function currentTrack() {
    try { if (window.Player && Player.current) return mapTrack(Player.current); } catch (e) {}
    return null;
  }
  function validArgs(name, args) {
    var decl = (window.MoetifyGeminiTools.declarations || []).find(function (d) { return d.name === name; });
    if (!decl) return 'Tool "' + name + '" is not allowlisted.';
    var props = (decl.parameters && decl.parameters.properties) || {};
    var a = args || {};
    var req = (decl.parameters && decl.parameters.required) || [];
    for (var i = 0; i < req.length; i++) {
      var k = req[i];
      if (a[k] === undefined || a[k] === null || a[k] === '') return 'Missing required parameter "' + k + '" for ' + name + '.';
    }
    for (var p in props) {
      if (a[p] === undefined || a[p] === null) continue;
      var sch = props[p];
      if (sch.enum && sch.enum.indexOf(a[p]) < 0) return 'Parameter "' + p + '" must be one of: ' + sch.enum.join(', ');
      if (sch.type === 'NUMBER' && !isFinite(Number(a[p]))) return 'Parameter "' + p + '" must be a number.';
      if (sch.type === 'ARRAY' && !Array.isArray(a[p])) return 'Parameter "' + p + '" must be an array.';
    }
    return '';
  }
  async function searchTracks(query, limit) {
    var q = String(query || '').trim();
    if (!q) return [];
    try {
      var d = await API.get('/api/search', { q: q, scope: 'songs', limit: limit || 8 }, { timeout: 12000 });
      var list = (d && (d.tracks || d.results || d.songs)) || (Array.isArray(d) ? d : []);
      return list.map(mapTrack).filter(Boolean);
    } catch (e) { return []; }
  }
  function localPool() {
    var out = [];
    try { (L.hist ? L.hist() : []).forEach(function (h) { var t = mapTrack(h && (h.t || h)); if (t) out.push(t); }); } catch (e) {}
    try { (L.favs ? L.favs() : []).forEach(function (t) { var m = mapTrack(t); if (m) out.push(m); }); } catch (e) {}
    try {
      var shelves = (window.Views && Views.state && Views.state._homeShelves) || [];
      shelves.forEach(function (s) { (s.tracks || []).forEach(function (t) { var m = mapTrack(t); if (m) out.push(m); }); });
    } catch (e) {}
    var cur = currentTrack(); if (cur) out.push(cur);
    return out;
  }
  function scoreMatch(track, query) {
    var q = norm(query); if (!q) return 0;
    var title = norm(track.title), artist = norm(track.artist);
    var s = 0;
    if (title === q) s += 100;
    else if (title.indexOf(q) >= 0 || q.indexOf(title) >= 0) s += 60;
    if (artist === q) s += 70; else if (artist.indexOf(q) >= 0) s += 30;
    var qt = tokens(query), tt = tokens(track.title + ' ' + track.artist), hit = 0;
    qt.forEach(function (w) { if (tt.indexOf(w) >= 0 || tt.some(function (x) { return x.indexOf(w) === 0 || w.indexOf(x) === 0; })) hit++; });
    if (qt.length) s += Math.round((hit / qt.length) * 45);
    return s;
  }
  async function findTrack(songName, artist) {
    var raw = String(songName || '').trim();
    if (!raw) return null;
    var a = String(artist || '').trim();
    var low = raw.toLowerCase();
    if (/^(current|this|this song|current song|the current song)$/.test(low)) return currentTrack();
    var q = a && norm(raw).indexOf(norm(a)) < 0 ? raw + ' ' + a : raw;
    var cur = currentTrack();
    if (cur && !a && scoreMatch(cur, raw) >= 60) return cur;
    var list = await searchTracks(q, 8);
    if (!list.length && a && q !== raw) list = await searchTracks(raw, 8);
    if (a && list.length) {
      var strict = list.filter(function (t) { return norm(t.artist).indexOf(norm(a)) >= 0; });
      if (strict.length) list = strict;
    }
    if (!list.length) {
      var pool = localPool();
      if (pool.length) list = pool.sort(function (x, y) { return scoreMatch(y, q) - scoreMatch(x, q); }).slice(0, 5);
    }
    if (!list.length) return null;
    list.sort(function (x, y) { return scoreMatch(y, q) - scoreMatch(x, q); });
    return list[0];
  }
  function playTrackNow(track, list) {
    if (!track) return false;
    try {
      var arr = (list && list.length ? list : [track]).map(mapTrack).filter(Boolean);
      var idx = 0; arr.forEach(function (t, i) { if (t.video_id === track.video_id) idx = i; });
      var ctx = UI.registerList(arr, 'ai-dj', 'Moetify AI');
      if (window.Actions && Actions.playCtx) { Actions.playCtx(ctx, idx); return true; }
      if (window.AudioEngine && AudioEngine.ensureGraph) AudioEngine.ensureGraph();
      Player.playList(arr, idx); return true;
    } catch (e) { return false; }
  }
  function queueTracks(tracks, position) {
    var added = 0, pending = 0, dup = 0;
    var playing = false;
    try { playing = !!(window.Player && Player.current); } catch (e) {}
    (tracks || []).forEach(function (t) {
      if (!t) return;
      try {
        if (playing) {
          if (position === 'next' && Player.playNext) { var r = Player.playNext(t); if (r === false) dup++; else added++; }
          else { var ok = Player.addToQueue(t); if (ok) added++; else dup++; }
        } else {
          if (!preview.queue.some(function (x) { return x.video_id === t.video_id; })) { preview.queue.push(t); pending++; }
          else dup++;
        }
      } catch (e) {}
    });
    if (pending) emitPreview();
    return { added: added, pending: pending, duplicate: dup, playing: playing };
  }

  var handlers = {
    async play_song(a) {
      var t = await findTrack(a.song_name, a.artist);
      if (!t) return { ok: false, error: 'Could not find "' + String(a.song_name || '').slice(0, 80) + '" in the catalog.' };
      var ok = playTrackNow(t, [t]);
      try { MusicTasteProfile.recordPlay(t); } catch (e) {}
      return ok ? { ok: true, playing: t.title, artist: t.artist, video_id: t.video_id } : { ok: false, error: 'Player is not ready yet.' };
    },
    async control_playback(a) {
      var act = String(a.action || '');
      if (!window.Player) return { ok: false, error: 'Player not loaded.' };
      try {
        if (act === 'pause') Player.pause();
        else if (act === 'resume') { if (!Player.current) return { ok: false, error: 'Nothing is loaded to resume.' }; Player.play(); }
        else if (act === 'next') Player.next();
        else if (act === 'previous') Player.prev();
        else if (act === 'shuffle_on') { if (!Player.shuffle) Player.toggleShuffle(); }
        else if (act === 'shuffle_off') { if (Player.shuffle) Player.toggleShuffle(); }
        else if (act === 'repeat_one') { if (Player.setRepeat) Player.setRepeat('one'); }
        else return { ok: false, error: 'Unknown playback action.' };
        return { ok: true, action: act, playing: !!Player.playing, shuffle: !!Player.shuffle, repeat: Player.repeat || 'off', current: currentTrack() ? currentTrack().title : null };
      } catch (e) { return { ok: false, error: 'Playback control failed.' }; }
    },
    async queue_song(a) {
      var t = await findTrack(a.song_name, a.artist);
      if (!t) return { ok: false, error: 'Could not find "' + String(a.song_name || '').slice(0, 80) + '" to queue.' };
      var r = queueTracks([t], a.position === 'next' ? 'next' : 'end');
      if (!r.added && !r.pending) return { ok: r.duplicate ? true : false, duplicate: r.duplicate > 0, message: r.duplicate ? t.title + ' is already queued.' : 'Could not queue that track.' };
      return { ok: true, queued: t.title, artist: t.artist, where: r.pending ? 'preview (nothing playing yet)' : (a.position === 'next' ? 'up next' : 'end of queue'), autoPlayed: false };
    },
    async create_playlist(a) {
      var names = Array.isArray(a.song_names) ? a.song_names.filter(Boolean).slice(0, 40) : [];
      var matched = [], missed = [];
      for (var i = 0; i < names.length; i++) {
        var t = await findTrack(names[i]);
        if (t && !matched.some(function (x) { return x.video_id === t.video_id; })) matched.push(t); else if (!t) missed.push(String(names[i]));
      }
      var p = null;
      try { p = L.createPlaylist(String(a.name || 'AI Playlist').slice(0, 80), matched, { desc: String(a.description || '').slice(0, 200) }); } catch (e) {}
      if (!p) return { ok: false, error: 'Could not create the playlist.' };
      try { if (window.Views && Views.refreshLibrary) Views.refreshLibrary(); } catch (e) {}
      return { ok: true, playlistId: p.id, name: p.name, added: matched.length, songs: matched.map(function (t) { return t.title + ' — ' + t.artist; }), notFound: missed.slice(0, 8) };
    },
    async change_setting(a) {
      var key = String(a.setting_key || '').toLowerCase();
      var rawVal = a.value;
      var sval = String(rawVal).trim().toLowerCase();
      var truthy = /^(true|on|yes|1|enable|enabled)$/.test(sval);
      var falsy = /^(false|off|no|0|disable|disabled)$/.test(sval);
      var bool = truthy ? true : falsy ? false : !!rawVal;
      var html = document.documentElement;
      function prefBool(k, v) { try { if (window.V160 && V160.control) { var r = V160.control(k, v); return r !== false; } L.pref(k, v); } catch (e) {} return true; }
      function isLightTheme(k) {
        var tm = (window.U && U.THEMES || []).find(function (x) { return x.key === k; });
        return !!(tm && tm.p && tm.p.light);
      }
      if (key === 'dark_mode' || key === 'light_mode') {
        var wantLight = key === 'light_mode' ? bool : !bool;
        var curTheme = String(L.pref('theme') || 'mono');
        if (wantLight) {
          if (!isLightTheme(curTheme)) { L.pref('themeBeforeLight', curTheme); L.pref('theme', 'paper'); }
        } else if (isLightTheme(curTheme)) {
          L.pref('theme', L.pref('themeBeforeLight') || 'mono');
        }
        L.pref('lightMode', wantLight);
        L.pref('darkMode', !wantLight);
        html.classList.toggle('th-light', wantLight);
        try { V160.applyAll(); } catch (e) {}
        var curAfter = String(L.pref('theme') || 'mono');
        return { ok: true, setting_key: key, value: key === 'light_mode' ? wantLight : bool, theme: curAfter, applied: wantLight ? 'Light mode on' : 'Dark mode on' };
      }
      if (key === 'theme') {
        var r = V160.control ? V160.control('theme', String(rawVal)) : false;
        if (!r) return { ok: false, error: 'Unknown theme. Try mono, violet, emerald, sapphire, rose, aurora or gold.' };
        return { ok: true, setting_key: key, value: r, applied: 'Theme set to ' + r };
      }
      if (key === 'audio_quality') {
        var qr = V160.control ? V160.control('quality', String(rawVal).replace(/[^0-9]/g, '')) : false;
        if (!qr) return { ok: false, error: 'Audio quality must be 360, 480 or 720.' };
        return { ok: true, setting_key: key, value: String(rawVal), applied: 'Audio quality ' + qr };
      }
      var flagMap = { notifications: 'notifications', autoplay: 'radioOn', data_saver: 'dataSaver', smooth_mode: 'smooth', extreme_mode: 'extreme', haptics: 'haptics', motion: 'motion', always_video: 'alwaysVideo' };
      if (flagMap[key]) {
        var ok = prefBool(flagMap[key], bool);
        if (!ok) return { ok: false, error: 'Could not update ' + key + '.' };
        return { ok: true, setting_key: key, value: bool, applied: key.replace(/_/g, ' ') + ' ' + (bool ? 'on' : 'off') };
      }
      if (key === 'glow') {
        var gr = V160.control ? V160.control('glow', String(rawVal)) : false;
        if (!gr) return { ok: false, error: 'Glow must be full, soft or off.' };
        return { ok: true, setting_key: key, value: String(rawVal), applied: 'Glow ' + rawVal };
      }
      if (key === 'private_account') {
        try {
          if (window.MoetifyAuth && MoetifyAuth.saveUser) {
            MoetifyAuth.saveUser({ privateAccount: bool });
            try { if (window.Social && Social.changed) Social.changed(); } catch (e) {}
            return { ok: true, setting_key: key, value: bool, applied: bool ? 'Account is now private' : 'Account is now public' };
          }
        } catch (e) {}
        try { L.pref('private_account', bool); } catch (e) {}
        return { ok: true, setting_key: key, value: bool, applied: 'Private account ' + (bool ? 'on' : 'off') };
      }
      return { ok: false, error: 'Unsupported setting key: ' + key };
    },
    async send_song_dm(a) {
      var recipient = String(a.recipient_username || '').trim();
      if (!recipient) return { ok: false, error: 'Who should I send it to?' };
      var t = await findTrack(a.song_name || (a.song_name === undefined ? 'current' : ''), a.artist);
      if (!t) return { ok: false, error: 'Could not find that song to send.' };
      if (!window.Social || typeof Social.aiSendSongDM !== 'function') return { ok: false, error: 'Social is not loaded yet.' };
      var r = Social.aiSendSongDM({ recipient: recipient, track: t, message: a.message || '' });
      if (r && r.ok) { try { MusicTasteProfile.recordSocial('send', t); } catch (e) {} }
      return r || { ok: false, error: 'Could not send that message.' };
    },
    async generate_image_or_meme(a) {
      return await MemeAndImageHelper.generateImageOrMeme(a);
    },
    async create_social_post(a) {
      var caption = String(a.caption || '').trim();
      var mood = String(a.mood_tag || '').replace(/^#/, '').trim().replace(/[^a-zA-Z0-9_]/g, '');
      if (mood && caption.toLowerCase().indexOf('#' + mood.toLowerCase()) < 0) caption = (caption ? caption + ' ' : '') + '#' + mood;
      var track = null;
      if (a.song_name) track = await findTrack(a.song_name, a.artist);
      else if (a.artist) track = await findTrack(a.artist, '');
      if (!caption && !a.image_url && !track) return { ok: false, error: 'A post needs a caption, image, or song.' };
      if (a.image_url && !/^(data:image\/|https?:\/\/)/i.test(String(a.image_url))) return { ok: false, error: 'image_url must be an imageUrl returned by generate_image_or_meme.' };
      if (!window.Social || typeof Social.aiCreatePost !== 'function') return { ok: false, error: 'Social is not loaded yet.' };
      var r = Social.aiCreatePost({ caption: caption, track: track, imageUrl: a.image_url || '' });
      if (r && r.ok) { try { if (track) MusicTasteProfile.recordSocial('repost', track); } catch (e) {} }
      return r || { ok: false, error: 'Could not publish the post.' };
    },
    async get_user_stats(a) {
      var tf = String(a.timeframe || 'week');
      var prof = MusicTasteProfile.getProfile();
      var since = tf === 'day' ? 86400000 : tf === 'month' ? 30 * 86400000 : tf === 'all' ? 0 : 7 * 86400000;
      var cutoff = Date.now() - since;
      var hist = prof.recentHistory.filter(function (h) { return (h.playedAt || 0) >= cutoff; });
      var plays = 0, secs = 0;
      try { var st = L.stats ? L.stats() : {}; plays = st.total || st.plays || 0; secs = st.secs || st.totalSecs || 0; } catch (e) {}
      var top = {};
      hist.forEach(function (h) { top[h.title + ' — ' + h.artist] = (top[h.title + ' — ' + h.artist] || 0) + 1; });
      var topSongs = Object.keys(top).sort(function (x, y) { return top[y] - top[x]; }).slice(0, 5);
      var social = { posts: 0, likesReceived: 0, commentsReceived: 0, likedTracks: prof.social.liked.length, sentTracks: prof.social.sent.length };
      try {
        var db = window.Social && Social._db ? Social._db() : null;
        var me = (window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session() || {}).email || '';
        if (db && me) {
          (db.posts || []).forEach(function (p) {
            if (String(p.author || '').toLowerCase() !== String(me).toLowerCase()) return;
            social.posts++; social.likesReceived += (p.likes || []).length; social.commentsReceived += (p.comments || []).length;
          });
        }
      } catch (e) {}
      return { ok: true, timeframe: tf, plays: plays, minutesListened: Math.round(secs / 60), topPlayedSongs: topSongs, topArtists: prof.topArtists.slice(0, 5), favoriteGenres: prof.favoriteGenres.slice(0, 5), moodHistory: prof.recentHistory.slice(0, 8).map(function (h) { return h.mood; }), social: social };
    },
    async explain_or_chat() {
      return { ok: true, mode: 'chat', note: 'Answer the user directly in natural language without calling more tools.' };
    },
    async get_user_taste_profile(a) {
      var p = MusicTasteProfile.getProfile();
      return { ok: true, profile: p, timeOfDay: p.timeOfDay, hour: p.hour, uid: (a && a.uid) || p.uid, guidance: 'Blend 70% familiar (top artists/genres) with 30% fresh discoveries. Avoid negativeTracks and negativeArtists. Never autoplay.' };
    },
    async suggest_songs(a) {
      var songs = Array.isArray(a.songs) ? a.songs.slice(0, 10) : [];
      var prof = MusicTasteProfile.getProfile();
      var out = [], rejected = [];
      for (var i = 0; i < songs.length; i++) {
        var s = songs[i] || {};
        var q = [s.title, s.artist].filter(Boolean).join(' ');
        var t = await findTrack(s.title || q, s.artist || '');
        if (!t) { rejected.push(s.title || q); continue; }
        var titleQ = String(s.title || s.artist || q || '').trim();
        if (scoreMatch(t, titleQ) < 45) { rejected.push(s.title || q); continue; }
        if (MusicTasteProfile.isNegative(t)) { rejected.push(s.title || q); continue; }
        if (out.some(function (x) { return x.track.video_id === t.video_id; })) continue;
        out.push({ track: t, reason: String(s.reason || 'Picked for your ' + (prof.timeOfDay || 'current') + ' vibe').slice(0, 140), why: 'suggested' });
      }
      if (!out.length) return { ok: false, error: 'None of those suggestions matched real catalog tracks. Search again with simpler titles.' };
      preview.suggestions = out;
      preview.reason = String(a.reason || '').slice(0, 200);
      preview.at = Date.now();
      emitPreview();
      var playable = out.slice(0, 8).map(function (x) { return [x.track.video_id, x.track.title, x.track.artist, x.reason]; });
      return { ok: true, count: out.length, cards: playable, rejected: rejected, autoPlayed: false, nextStep: 'Ask the user if they want these added to Up Next or to play the first one. Do not call play_song.' };
    },
    async add_to_queue(a) {
      var ids = Array.isArray(a.track_ids) ? a.track_ids.slice(0, 20) : [];
      if (!ids.length) return { ok: false, error: 'No tracks selected.' };
      var tracks = [];
      for (var i = 0; i < ids.length; i++) {
        var id = String(ids[i]);
        var fromPreview = preview.suggestions.find(function (x) { return x.track.video_id === id || norm(x.track.title) === norm(id); });
        if (fromPreview) { tracks.push(fromPreview.track); continue; }
        var inQueue = preview.queue.find(function (x) { return x.video_id === id || norm(x.title) === norm(id); });
        if (inQueue) { tracks.push(inQueue); continue; }
        var t = await findTrack(id, '');
        if (t) tracks.push(t);
      }
      if (!tracks.length) return { ok: false, error: 'None of those tracks could be resolved.' };
      var r = queueTracks(tracks, a.position === 'next' ? 'next' : 'end');
      return { ok: true, added: r.added + r.pending, duplicate: r.duplicate, position: a.position === 'next' ? 'next' : 'end', pendingPreview: preview.queue.length, autoPlayed: false };
    },
    async build_smart_queue(a) {
      var prof = MusicTasteProfile.getProfile();
      var theme = String(a.theme || 'for you').slice(0, 80);
      var mood = String(a.mood || '').slice(0, 40);
      var energy = ['low', 'medium', 'high'].indexOf(String(a.energy_level || '')) >= 0 ? String(a.energy_level) : (prof.preferredEnergy || 'medium');
      var count = Math.max(3, Math.min(15, Math.round(Number(a.track_count) || 8)));
      var knownArtists = MusicTasteProfile.historyArtists().map(norm);
      var topArtists = prof.topArtists.slice(0, 5);
      var genres = (prof.favoriteGenres.concat(prof.seedGenres)).filter(function (g, i, arr) { return arr.indexOf(g) === i; }).slice(0, 5);
      if (!genres.length) genres = ['pop', 'hollywood pop'];
      var queries = [theme + ' songs', mood ? mood + ' ' + theme + ' songs' : theme + ' mix'];
      genres.slice(0, 3).forEach(function (g) { queries.push(g + ' hits'); if (mood) queries.push(mood + ' ' + g + ' songs'); });
      topArtists.slice(0, 3).forEach(function (ar) { queries.push(ar + ' top songs'); });
      queries.push('fresh new music ' + (mood || energy + ' energy'), 'viral ' + (mood || 'hits') + ' 2026');
      var seen = {}, pool = [];
      var batches = await Promise.all(queries.slice(0, 7).map(function (q) { return searchTracks(q, 10); }));
      batches.forEach(function (list) {
        (list || []).forEach(function (t) {
          if (seen[t.video_id]) return; seen[t.video_id] = 1;
          if (MusicTasteProfile.isNegative(t)) return;
          t._fresh = knownArtists.indexOf(norm(t.artist)) < 0;
          t._genre = MusicTasteProfile.inferGenre(t);
          pool.push(t);
        });
      });
      if (!pool.length) {
        localPool().forEach(function (t) { if (!seen[t.video_id] && !MusicTasteProfile.isNegative(t)) { seen[t.video_id] = 1; t._fresh = true; t._genre = MusicTasteProfile.inferGenre(t); pool.push(t); } });
      }
      if (!pool.length) return { ok: false, error: 'No catalog tracks available to build a queue right now.' };
      function famScore(t) {
        var s = 0;
        var ar = norm(t.artist);
        if (topArtists.some(function (x) { return ar.indexOf(norm(x)) >= 0 || norm(x).indexOf(ar) >= 0; })) s += 30;
        if (topArtists.length === 0 && prof.seedArtists.some(function (x) { return ar.indexOf(norm(x)) >= 0; })) s += 26;
        if (genres.indexOf(t._genre) >= 0) s += 20;
        if (norm(t.title + ' ' + t.artist + ' ' + (t.query || '')).indexOf(norm(theme)) >= 0) s += 15;
        if (mood && norm(t.title + ' ' + (t.query || '')).indexOf(norm(mood)) >= 0) s += 8;
        var e = MusicTasteProfile.energyOf(t);
        if (e === energy) s += 8;
        if (t._fresh) s -= 14;
        return s;
      }
      var familiar = pool.filter(function (t) { return !t._fresh; }).sort(function (x, y) { return famScore(y) - famScore(x); });
      var fresh = pool.filter(function (t) { return t._fresh; }).sort(function (x, y) { return famScore(y) - famScore(x); });
      /* cold-start: no history -> treat seed artists / high scorer tracks as familiar */
      if (familiar.length < 2) { familiar = pool.slice().sort(function (x, y) { return famScore(y) - famScore(x); }); fresh = pool.filter(function (t) { return familiar.indexOf(t) < 0 || t._fresh; }).sort(function (x, y) { return famScore(y) - famScore(x); }); }
      var freshTarget = Math.max(1, Math.round(count * 0.3));
      var famTarget = count - freshTarget;
      var picked = [], used = {};
      function takeFrom(arr, n, kind) {
        for (var i = 0; i < arr.length && n > 0; i++) {
          var t = arr[i]; if (used[t.video_id]) continue;
          used[t.video_id] = 1; picked.push({ track: t, why: kind, reason: kind === 'fresh' ? 'Fresh discovery — new artist for your ' + theme + ' queue' : (topArtists.some(function (x) { return norm(t.artist).indexOf(norm(x)) >= 0; }) ? 'Because you love ' + t.artist : 'Fits your ' + (genres[0] || 'favorite') + ' vibe') }); n--;
        }
      }
      takeFrom(familiar, famTarget, 'familiar');
      takeFrom(fresh, freshTarget, 'fresh');
      if (picked.length < count) { var rest = pool.slice().sort(function (x, y) { return famScore(y) - famScore(x); }); for (var r = 0; r < rest.length && picked.length < count; r++) { if (used[rest[r].video_id]) continue; used[rest[r].video_id] = 1; picked.push({ track: rest[r], why: rest[r]._fresh ? 'fresh' : 'familiar', reason: 'Keeps the ' + theme + ' flow going' }); } }
      /* smooth energy arc: sort low -> target -> high-ish progression without losing variety */
      var order = { low: 0, medium: 1, high: 2 };
      picked.sort(function (x, y) { return (order[MusicTasteProfile.energyOf(x.track)] || 1) - (order[MusicTasteProfile.energyOf(y.track)] || 1); });
      if (
        energy === 'high') picked.reverse();
      preview.suggestions = picked;
      preview.queue = picked.map(function (x) { return x.track; });
      preview.theme = theme; preview.mood = mood; preview.reason = 'Smart queue · ' + theme; preview.at = Date.now();
      emitPreview();
      return { ok: true, theme: theme, mood: mood, energy_level: energy, count: picked.length, familiar: picked.filter(function (x) { return x.why === 'familiar'; }).length, fresh: picked.filter(function (x) { return x.why === 'fresh'; }).length, tracks: picked.map(function (x) { return { video_id: x.track.video_id, title: x.track.title, artist: x.track.artist, why: x.reason, kind: x.why }; }), autoPlayed: false, nextStep: 'Tell the user how many songs are ready in the queue preview and ask whether to add them to Up Next or play the first one. Do not call play_song or add_to_queue unless the user explicitly confirms.' };
    },
    async record_feedback(a) {
      var id = String(a.track_id || '');
      var meta = {};
      var hit = preview.suggestions.find(function (x) { return x.track.video_id === id || norm(x.track.title) === norm(id); });
      if (hit) { meta.artist = hit.track.artist; id = hit.track.video_id; }
      else { var h = MusicTasteProfile.load().recentHistory.find(function (x) { return x.trackId === id || norm(x.title) === norm(id); }); if (h) { meta.artist = h.artist; id = h.trackId; } }
      var r = MusicTasteProfile.recordFeedback(id, a.feedback, { note: a.note || '', artist: meta.artist });
      if (r.ok && (a.feedback === 'dislike' || a.feedback === 'skip_reason')) preview.suggestions = preview.suggestions.filter(function (x) { return x.track.video_id !== id; });
      if (r.ok) emitPreview();
      return r;
    },
    async explain_recommendation(a) {
      var id = String(a.track_id || '');
      var prof = MusicTasteProfile.getProfile();
      var hit = preview.suggestions.find(function (x) { return x.track.video_id === id || norm(x.track.title) === norm(id); });
      var track = hit ? hit.track : await findTrack(id, '');
      if (!track) return { ok: false, error: 'Track not found.' };
      var ar = norm(track.artist), g = MusicTasteProfile.inferGenre(track), e = MusicTasteProfile.energyOf(track);
      var bits = [];
      var topAr = prof.topArtists.find(function (x) { return ar.indexOf(norm(x)) >= 0 || norm(x).indexOf(ar) >= 0; });
      if (topAr) bits.push('you have been playing ' + topAr + ' a lot');
      if (prof.favoriteGenres.indexOf(g) >= 0 || prof.seedGenres.indexOf(g) >= 0) bits.push(g + ' is one of your top genres');
      if (e === prof.preferredEnergy) bits.push('its ' + e + ' energy matches your usual ' + prof.timeOfDay + ' listening');
      if (!bits.length) bits.push('it brings a fresh ' + g + ' texture that widens your rotation');
      var reason = (hit && hit.reason) || ('It fits because ' + bits.slice(0, 2).join(' and ') + '.');
      return { ok: true, track: track.title, artist: track.artist, reason: reason, detail: 'It fits because ' + bits.join(', ') + '.', genre: g, energy: e };
    }
  };

  async function execute(name, args) {
    if (!window.MoetifyGeminiTools || !MoetifyGeminiTools.isValidName(name)) return { ok: false, error: 'Tool "' + name + '" is not allowlisted.' };
    if (MoetifyGeminiTools.requiresConfirmation(name)) return { ok: false, error: 'Tool "' + name + '" requires explicit user confirmation before execution.' };
    var err = validArgs(name, args || {});
    if (err) return { ok: false, error: err };
    var fn = handlers[name];
    if (!fn) return { ok: false, error: 'Tool "' + name + '" has no handler.' };
    try { return await fn(args || {}); }
    catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
  }
  async function executeConfirmed(name, args) {
    if (name !== 'create_social_post') return { ok: false, error: 'Only create_social_post is a confirmation tool.' };
    var err = validArgs(name, args || {});
    if (err) return { ok: false, error: err };
    try { return await handlers.create_social_post(args || {}); }
    catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 200) }; }
  }
  function clearPreview() { preview = { suggestions: [], queue: [], reason: '', theme: '', mood: '', at: 0 }; emitPreview(); }

  window.MoetifyActionRegistry = {
    execute: execute, executeConfirmed: executeConfirmed, handlers: handlers, validArgs: validArgs,
    get preview() { return preview; },
    clearPreview: clearPreview,
    findTrack: findTrack, searchTracks: searchTracks, queueTracks: queueTracks, currentTrack: currentTrack, mapTrack: mapTrack,
    _preview: preview
  };
})();
