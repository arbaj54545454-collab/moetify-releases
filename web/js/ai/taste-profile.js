/* MOETIFY · Music Taste Profile (v3.1.3)
   Lightweight listening memory stored per account. Persists locally first
   (source of truth when offline) and mirrors a compact copy into the user
   profile so the cloud sync layer carries it across devices. */
(function () {
  'use strict';
  var KEY = 'moetify.taste.v1.';
  var MAX_HISTORY = 30;

  function uid() {
    try {
      var s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session();
      if (s && s.email) return String(s.email).toLowerCase();
    } catch (e) {}
    try { var u = window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user(); if (u && (u.id || u.email)) return String(u.id || u.email).toLowerCase(); } catch (e) {}
    return 'guest';
  }
  function nowHour() { return new Date().getHours(); }
  function timeOfDay(h) {
    var hr = typeof h === 'number' ? h : nowHour();
    if (hr >= 5 && hr < 12) return 'morning';
    if (hr >= 12 && hr < 18) return 'afternoon';
    if (hr >= 18 && hr < 22) return 'evening';
    return 'late-night';
  }
  function blank() {
    return {
      version: 1,
      recentHistory: [],
      topArtists: {},
      topGenres: {},
      energyByTime: { morning: {}, afternoon: {}, evening: {}, 'late-night': {} },
      negativeTracks: {},
      negativeArtists: {},
      social: { liked: [], reposted: [], sent: [] },
      seedGenres: [],
      seedArtists: [],
      feedback: {},
      updatedAt: 0
    };
  }
  function ensureShape(p) {
    var b = blank();
    if (!p || typeof p !== 'object') return b;
    Object.keys(b).forEach(function (k) { if (p[k] === undefined || p[k] === null) p[k] = b[k]; });
    if (!Array.isArray(p.recentHistory)) p.recentHistory = [];
    if (!p.social || typeof p.social !== 'object') p.social = b.social;
    ['liked', 'reposted', 'sent'].forEach(function (k) { if (!Array.isArray(p.social[k])) p.social[k] = []; });
    if (!p.energyByTime || typeof p.energyByTime !== 'object') p.energyByTime = b.energyByTime;
    ['morning', 'afternoon', 'evening', 'late-night'].forEach(function (d) { if (!p.energyByTime[d]) p.energyByTime[d] = {}; });
    return p;
  }
  function readKey(id) {
    try { return ensureShape(JSON.parse(localStorage.getItem(KEY + id) || 'null')); } catch (e) { return blank(); }
  }
  function profileFromUser() {
    try {
      var u = window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user();
      var lp = u && u.listeningProfile;
      if (lp && typeof lp === 'object') return ensureShape(JSON.parse(JSON.stringify(lp)));
    } catch (e) {}
    return null;
  }
  function load() {
    var id = uid();
    var p = readKey(id);
    if (!p.updatedAt) {
      var cloud = profileFromUser();
      if (cloud && cloud.updatedAt) p = cloud;
    }
    return p;
  }
  var syncTimer = 0;
  function save(p, opts) {
    p.updatedAt = Date.now();
    var id = uid();
    try { localStorage.setItem(KEY + id, JSON.stringify(p)); } catch (e) {}
    /* Mirror compact copy to the account profile (best effort; local wins offline). */
    if (!opts || opts.sync !== false) {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(function () {
        syncTimer = 0;
        try {
          if (window.MoetifyAuth && MoetifyAuth.saveUser && MoetifyAuth.session && MoetifyAuth.session()) {
            var snap = JSON.parse(JSON.stringify(p));
            snap.recentHistory = snap.recentHistory.slice(0, 12);
            MoetifyAuth.saveUser({ listeningProfile: snap });
          }
        } catch (e) {}
      }, 1400);
    }
    return p;
  }
  function bump(map, key, delta) {
    if (!key) return;
    map[key] = Math.max(0, Number(map[key] || 0) + delta);
    if (map[key] === 0) { try { delete map[key]; } catch (e) {} map[key] = 0; }
  }
  function cleanArtist(raw) {
    return String(raw || '').split(/[,&]|feat\.?|ft\.?/i)[0].trim().slice(0, 80);
  }
  var GENRE_RULES = [
    ['bollywood', /bollywood|hindi|arijit|shreya|atif|pritam|jubin|sonu|kumar sanu|alka|udit|neha kakkar|himesh|tanishk/i],
    ['bhojpuri', /bhojpuri|pawan singh|khesari|nirahua|akshara singh|neelkamal/i],
    ['punjabi', /punjabi|diljit|karan aujla|sidhu|moosewala|ap dhillon|badshah|honey singh|ammy virk|shubh|jasmine sandlas|guru randhawa/i],
    ['haryanvi', /haryanvi|raja|sapna choudhary|renuka panwar/i],
    ['south', /tamil|telugu|malayalam|kannada|anirudh|sid sriram|devi sri prasad|a\.?r\.? rahman|kollywood|tollywood/i],
    ['desi hip-hop', /desi hip|kr\$na|seedhe maut|divine|raftaar|ikka|mc stan|emiway|hanumankind/i],
    ['ghazal', /ghazal|sufi|nusrat|rahat fateh|mehdi hasan|jagjit/i],
    ['phonk', /phonk|kordhell|dvrst|interworld|playaphonk|hensonn|kslv|murder in my mind|sigma/i],
    ['lo-fi', /lofi|lo-fi|chillhop|sleepy|study beats|rainy/i],
    ['edm', /edm|house|techno|dubstep|avicii|marshmello|martin garrix|david guetta|kygo|alan walker|zeds dead|tiesto|skrillex/i],
    ['rock', /rock|metal|queen|nirvana|linkin park|arctic monkeys|imagine dragons|coldplay|ac\/dc|green day|radiohead/i],
    ['hip-hop', /hip.?hop|rap|drake|kendrick|travis scott|future|21 savage|j\.? cole|eminem|kanye|nicki minaj|cardi b|central cee/i],
    ['r&b', /r&b|rnb|the weeknd|sza|frank ocean|brent faiyaz|daniel caesar|h\.?e\.?r\.?|usher|chris brown/i],
    ['k-pop', /k-pop|kpop|bts|blackpink|stray kids|twice|newjeans|aespa|enhypen|seventeen|jennie|jimin|jung kook/i],
    ['classical', /classical|symphony|beethoven|mozart|bach|chopin|instrumental|piano/i],
    ['hollywood pop', /pop|taylor swift|ariana|bruno mars|billie eilish|justin bieber|dua lipa|ed sheeran|olivia rodrigo|harry styles|sabrina carpenter|charlie puth|selena/i]
  ];
  function inferGenre(track) {
    if (!track) return 'pop';
    var declared = String(track.genre || track.mood || '').toLowerCase().trim();
    if (declared && declared.length < 40) return declared;
    var blob = String(track.title || '') + ' ' + String(track.artist || '') + ' ' + String(track.query || '');
    for (var i = 0; i < GENRE_RULES.length; i++) if (GENRE_RULES[i][1].test(blob)) return GENRE_RULES[i][0];
    return 'pop';
  }
  function energyOf(track) {
    var g = inferGenre(track);
    if (/phonk|edm|rock|hip-hop|desi hip-hop|party|workout|punjabi|bhojpuri|haryanvi/.test(g)) return 'high';
    if (/lo-fi|ghazal|classical|sad|acoustic|r&b/.test(g)) return 'low';
    return 'medium';
  }
  function recordPlay(track) {
    if (!track || !track.video_id) return load();
    var p = load();
    var genre = inferGenre(track);
    var artist = cleanArtist(track.artist);
    var id = String(track.video_id);
    var existing = p.recentHistory.find(function (h) { return h.trackId === id && !h.completionRate && !h.skipped; });
    if (!existing) {
      p.recentHistory.unshift({
        trackId: id, title: String(track.title || '').slice(0, 120), artist: artist, genre: genre,
        mood: energyOf(track), playedAt: Date.now(), completionRate: 0, skipped: false
      });
      p.recentHistory = p.recentHistory.slice(0, MAX_HISTORY);
    }
    bump(p.topArtists, artist, 1);
    bump(p.topGenres, genre, 1);
    bump(p.energyByTime[timeOfDay()], energyOf(track), 1);
    /* positive play clears a prior dislike for this exact track */
    if (p.negativeTracks[id]) { delete p.negativeTracks[id]; }
    return save(p);
  }
  function finishPlay(trackId, completionRate) {
    var p = load();
    var h = p.recentHistory.find(function (x) { return x.trackId === String(trackId); });
    var rate = Math.max(0, Math.min(1, Number(completionRate) || 0));
    if (h) {
      h.completionRate = Math.round(rate * 100) / 100;
      if (rate >= 0.85) h.skipped = false;
    }
    if (rate > 0 && rate < 0.3) markNegative(p, String(trackId), h && h.title, h && h.artist);
    return save(p);
  }
  function markNegative(p, id, title, artist) {
    var a = cleanArtist(artist);
    if (id) bump(p.negativeTracks, id, 1);
    if (a) bump(p.negativeArtists, a, 1);
    if (title) p.negativeTracks['title:' + String(title).toLowerCase()] = Number(p.negativeTracks['title:' + String(title).toLowerCase()] || 0) + 1;
  }
  function markSkip(trackOrId, artist) {
    var p = load();
    var id = typeof trackOrId === 'string' ? trackOrId : (trackOrId && trackOrId.video_id);
    var h = p.recentHistory.find(function (x) { return x.trackId === String(id); });
    if (h) { h.skipped = true; h.completionRate = Math.min(Number(h.completionRate) || 0.2, 0.25); }
    markNegative(p, String(id || ''), h && h.title, (trackOrId && trackOrId.artist) || artist || (h && h.artist));
    return save(p);
  }
  function recordFeedback(trackId, feedback, meta) {
    var p = load();
    var id = String(trackId || '');
    var fb = String(feedback || '').toLowerCase();
    if (!id || !fb) return { ok: false, error: 'track_id and feedback are required.' };
    if (!/^(like|dislike|skip_reason|save)$/.test(fb)) return { ok: false, error: 'feedback must be like, dislike, skip_reason or save.' };
    p.feedback[id] = { value: fb, note: meta && meta.note ? String(meta.note).slice(0, 160) : '', at: Date.now() };
    var h = p.recentHistory.find(function (x) { return x.trackId === id; });
    if (fb === 'dislike' || fb === 'skip_reason') {
      markNegative(p, id, h && h.title, (meta && meta.artist) || (h && h.artist));
      if (h) h.skipped = true;
    } else {
      if (p.negativeTracks[id]) { delete p.negativeTracks[id]; }
      if (h && !p.topArtists[cleanArtist((meta && meta.artist) || h.artist)]) bump(p.topArtists, cleanArtist((meta && meta.artist) || h.artist), 1);
    }
    save(p);
    return { ok: true, trackId: id, feedback: fb };
  }
  function recordSocial(action, track) {
    if (!track) return;
    var p = load();
    var act = String(action || '').toLowerCase();
    var key = act === 'repost' ? 'reposted' : act === 'send' ? 'sent' : 'liked';
    var item = { trackId: String(track.video_id || ''), title: String(track.title || '').slice(0, 120), artist: cleanArtist(track.artist), at: Date.now() };
    p.social[key] = [item].concat((p.social[key] || []).filter(function (x) { return x.trackId !== item.trackId; })).slice(0, 40);
    bump(p.topArtists, item.artist, 0.5);
    bump(p.topGenres, inferGenre(track), 0.5);
    save(p);
  }
  function seedFromOnboarding(genres, artists) {
    var p = load();
    (genres || []).forEach(function (g) {
      var k = String(g || '').toLowerCase().trim(); if (!k) return;
      if (p.seedGenres.indexOf(k) < 0) p.seedGenres.push(k);
      bump(p.topGenres, k, 5);
    });
    (artists || []).forEach(function (a) {
      var k = cleanArtist(a); if (!k) return;
      if (p.seedArtists.indexOf(k) < 0) p.seedArtists.push(k);
      bump(p.topArtists, k, 5);
    });
    return save(p);
  }
  function topKeys(obj, n) {
    return Object.keys(obj || {}).filter(function (k) { return Number(obj[k]) > 0; })
      .sort(function (a, b) { return obj[b] - obj[a] }).slice(0, n || 8);
  }
  function isNegative(track) {
    if (!track) return false;
    var p = load();
    var id = String(track.video_id || track.trackId || '');
    var artist = cleanArtist(track.artist);
    var title = String(track.title || '').toLowerCase();
    if (id && Number(p.negativeTracks[id] || 0) > 0) return true;
    if (title && Number(p.negativeTracks['title:' + title] || 0) > 0) return true;
    if (artist && Number(p.negativeArtists[artist] || 0) >= 2) return true;
    var fb = p.feedback[id];
    if (fb && (fb.value === 'dislike' || fb.value === 'skip_reason')) return true;
    return false;
  }
  function getProfile() {
    var p = load();
    var day = timeOfDay();
    var energyMap = p.energyByTime[day] || {};
    return {
      uid: uid(),
      timeOfDay: day,
      hour: nowHour(),
      recentHistory: p.recentHistory.slice(0, MAX_HISTORY),
      topArtists: topKeys(p.topArtists, 10),
      favoriteGenres: topKeys(p.topGenres, 8),
      preferredEnergy: topKeys(energyMap, 1)[0] || 'medium',
      seedGenres: p.seedGenres.slice(),
      seedArtists: p.seedArtists.slice(),
      negativeTracks: Object.keys(p.negativeTracks).filter(function (k) { return k.indexOf('title:') !== 0 && Number(p.negativeTracks[k]) > 0; }).slice(0, 40),
      negativeArtists: topKeys(p.negativeArtists, 15),
      social: { liked: p.social.liked.slice(0, 10), reposted: p.social.reposted.slice(0, 10), sent: p.social.sent.slice(0, 10) },
      feedback: p.feedback,
      updatedAt: p.updatedAt
    };
  }
  function historyArtists() {
    var p = load(); var s = {};
    p.recentHistory.forEach(function (h) { if (h.artist) s[h.artist] = 1; });
    return Object.keys(s);
  }
  window.MusicTasteProfile = {
    uid, timeOfDay, load, save, recordPlay, finishPlay, markSkip, recordFeedback, recordSocial,
    seedFromOnboarding, getProfile, isNegative, inferGenre, energyOf, cleanArtist, historyArtists, topKeys
  };
})();
