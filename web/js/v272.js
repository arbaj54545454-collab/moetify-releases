/* ═══════════════════════════════════════════════════════════════════
   MOETIFY v2.7.2 · v272.js — hero continuity hooks + smart mixing.
   Loaded after v270.js.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* Re-sync the Home banner as soon as Social opens/closes: opening pauses
     the banner decoder, closing resumes it in place (no re-render, no flash). */
  function hookSocial() {
    try {
      if (!window.Social || typeof Social.on !== 'function') return false;
      Social.on(() => {
        try { if (window.Views && Views.syncHero) Views.syncHero(false); } catch (e) {}
      });
      return true;
    } catch (e) { return false; }
  }

  /* ═══════════════════════════════════════════════════════════════════
     MoetifyMix — taste-aware autoplay, AI playlist fill and viral mixing.
     Language / genre comes from the current song first, then from the
     listener's own history, saved songs and playlists. Autoplay next
     songs always belong to that lane (Hollywood -> Hollywood viral /
     famous songs, Bollywood -> Bollywood, phonk -> phonk, etc.).
     ═══════════════════════════════════════════════════════════════════ */
  var GENRE_RE = {
    phonk: /phonk|fonk|drift\s*phonk|memphis\s*rap|sigma\s*(?:boy|male)|house\s*phonk|interworld|kordhell|hensonn|dxrk|skeler|moondeity|freddie\s*dredd|playaphonk|g3ox_em|zecki|vxllain|pastel\s*ghost|lumi\s*athena|murdfield|kloud|ghostface\s*plague/i,
    bhojpuri: /bhojpuri|bhojpuriya|pawan\s*singh|khesari\s*lal|neelkamal\s*singh|nirahua|aamrapali|dinesh\s*lal\s*yadav|shilpi\s*raj|kallu\s*dinesh/i,
    punjabi: /punjabi|diljit|sidhu\s*moose|karan\s*aujla|ap\s*dhillon|guru\s*randhawa|ammy\s*virk|b\s*praak|jass\s*manak|shubh|gurinder\s*gill|prem\s*dhillon|korala\s*maan|babbu\s*maan|amrit\s*maan|navaan\s*sandhu|tarsem\s*jass|[\u0A00-\u0A7F]/i,
    tamil: /tamil|kollywood|[\u0B80-\u0BFF]|harris\s*jayaraj|g\.?\s?v\.?\s?prakash|yuvan\s*shankar|d[\s.]*imman/i,
    telugu: /telugu|tollywood|[\u0C00-\u0C7F]|devi\s*sri\s*prasad|thaman|ss\s*thaman/i,
    kpop: /k-?pop|blackpink|\bbts\b|stray\s*kids|newjeans|aespa|\bive\b|le\s*sserafim|enhypen|jimin|jungkook|jennie|jisoo|\blisa\b|\bexo\b|\bnct\b|red\s*velvet|itzy|g-?idle|ros[eé]\b|\bpsy\b|[\uAC00-\uD7AF]|[\u3040-\u30FF]/i,
    latin: /latin|spanish|reggaeton|bad\s*bunny|piso\s*21|shakira|j\s*balvin|maluma|karol\s*g|ozuna|rauw\s*alejandro|feid|riz\s*z|enrique\s*iglesias|luis\s*fonsi|daddy\s*yankee|anuel|becky\s*g|nicky\s*jam|romeo\s*santos|juanes|manu\s*chao|marc\s*anthony|prilo|jay\s*wheeler|bizarrap|quevedo|mora|arcangel|de\s*la\s*ghetto|cnco|cnco|jhayco|jhay\s*cortez|myke\s*towers|sech|farruko|danny\s*ocean|manuel\s*turizo|vicro|el\s*alfa|natti\s*natasha|don\s*omar|yandel|wisin|tito\s*el\s*bambino|chino\s*y\s*nacho|los\s*enanitos\s*verdes/i,
    bollywood: /bollywood|hindi|arijit|shreya\s*ghoshal|lata\s*mangeshkar|kishore\s*kumar|mohammed\s*rafi|sonu\s*nigam|neha\s*kakkar|pritam|badshah|armaan\s*malik|jubin\s*nautiyal|darshan\s*raval|atif\s*aslam|a\.?\s?r\.?\s?rahman|ilaiyaraaja|anirudh|vijay\s*yesudas|sid\s*sriram|kumar\s*sanu|udit\s*narayan|sunidhi\s*chauhan|honey\s*singh|yo\s*yo\s*honey|divine|tulsi\s*kumar|palak\s*muchhal|neeti\s*mohan|mohit\s*chauhan|javed\s*ali|kavita\s*krishnamurthy|asha\s*bhosle|shaantanu|t-series|zee\s*music|sony\s*music\s*india|saregama|tips\s*official|eros\s*now|\byrf\b|red\s*chillies|shemaroo|rajshri|speed\s*records|desi\s*music\s*factory|white\s*hill\s*music|tipsy\s*music|aditya\s*rikhari|sachin[\s-]?jigar|shaan\b|mithoon|amit\s*trivedi|tanishk\s*bagchi|vishal[\s-]?shekhar|shekhar\s*ravjiani|vishal\s*dadlani|salim[\s-]?sulaiman|salim[\s-]?merchant|jasleen\s*royal|anuv\s*jain|manan\s*bhardwaj|rochak\s*kohli|dhvani\s*bhanushali|himesh\s*reshammiya|mika\s*singh|daler\s*mehndi|akull|b\s*praak|amitabh\s*bhattacharya|sameer\s*anjaan|kumaar|irshad\s*kamil|gulzar|javed\s*akhtar|shailendra|anand\s*bakshi|amit\s*kumar|raja\s*hasan|yuvan\s*shankar|harris\s*jayaraj|karthik|chinmayi|shweta\s*mohapatra|shilpa\s*rao|sukhwinder|daler|richa\s*sharma|akasa|dhvani|neha\s*bhasin|guru\s*randhawa|\bstree\b|stree\s*2\b|kabir\s*singh|ae\s*dil\s*hai\s*mushkil|brahmastra|pushpa|rrr\b|kgf|baahubali|salaar|jawan\b|pathaan|dunki|bhool\s*bhulaiyaa|gadar\b|rocky\s*aur\s*rani|tiger\s*zinda|war\s*2\b|singham|chennai\s*express|om\s*shanti\s*om|kuch\s*kuch\s*hota\s*hai|dilwale|ddlj|kal\s*ho\s*naa\s*ho|3\s*idiots|barfi|devdas|lagaan|swades|jab\s*we\s*met|ye\s*jawaani\s*hai\s*deewani|bajrangi\s*bhaijaan|dangal\b|sanju\b|andhadhun|12th\s*fail|chhichhore|raazi\b|talvar|paan\s*singh\s*tomar|haider\b|maqbool|gulaal|gangs\s*of\s*wasseypur|[\u0900-\u097F]/i,
    hollywood: /hollywood|english|taylor\s*swift|billie\s*eilish|the\s*weeknd|ariana\s*grande|ed\s*sheeran|drake|kanye|rihanna|beyonc|bruno\s*mars|justin\s*bieber|selena|dua\s*lipa|post\s*malone|imagine\s*dragons|coldplay|maroon\s*5|charlie\s*puth|\bsia\b|eminem|adele|harry\s*styles|olivia\s*rodrigo|doja\s*cat|\bsza\b|miley|katy\s*perry|shawn\s*mendes|camila\s*cabello|halsey|ava\s*max|kid\s*laroi|lil\s*baby|travis\s*scott|21\s*savage|future|nicki\s*minaj|cardi\s*b|megan\s*thee|kesha|one\s*direction|one\s*republic|why\s*don'?t\s*we|keshi|joji|xxxtentacion|juice\s*wrld|lana\s*del\s*rey|arctic\s*monkeys|billie\s*eillish|imagine\s*dragons|charlie\s*p|anne-marie|ed\s*sheeran|alan\s*walker|marshmello|the\s*chainsmokers|calvin\s*harris|david\s*guetta|kygo|zedd|avicii|martin\s*garrix|tiesto/i
  };
  var GENRE_BOLLY = { bollywood: 1, bhojpuri: 1, punjabi: 1, tamil: 1, telugu: 1 };
  /* v3.0.0: automatic playback rules.
     - Nothing 10 minutes or longer (600s) is EVER auto-played. A listener can
       still tap a long song manually; the auto-advance path skips it.
     - Autoplay never crosses into a culture/lane the listener does not
       actually listen to. A Hollywood + Bollywood listener never gets a
       Bhojpuri track mixed into the queue, no matter what a search returns. */
  var MAX_AUTO_SEC = 600;
  function durOf(t) {
    var d = t && (t.duration_sec != null ? t.duration_sec : (t.duration != null ? t.duration : t.lengthSeconds));
    d = Number(d);
    if (!isFinite(d) || d <= 0) return 0;
    return d;
  }
  function isLong(t) {
    var d = durOf(t);
    return d >= MAX_AUTO_SEC;
  }
  var CORE_LANES = { bollywood: 1, hollywood: 1 };
  /* Lanes a listener should receive when the seed belongs to seedLane. */
  function allowedLaneMap(prof, seedLane) {
    var allowed = {};
    if (seedLane) allowed[seedLane] = 1;
    var g = (prof && prof.genres) || {};
    var total = 0, any = false;
    Object.keys(g).forEach(function (k) { total += Number(g[k]) || 0; if ((Number(g[k]) || 0) > 0.4) any = true; });
    if (total > 0) {
      Object.keys(g).forEach(function (k) { if ((Number(g[k]) || 0) / total >= 0.12) allowed[k] = 1; });
    }
    if (!any) { allowed.bollywood = 1; allowed.hollywood = 1; }
    return allowed;
  }
  var QUERIES = {
    bollywood: ['bollywood viral songs 2026', 'latest bollywood hits 2026', 'best bollywood songs of all time', 'trending hindi songs 2026'],
    hollywood: ['hollywood viral songs 2026', 'top english songs 2026', 'billboard hot 100 2026', 'famous hollywood songs all time'],
    phonk: ['viral phonk songs 2026', 'best phonk songs', 'drift phonk hits', 'funk phonk viral songs'],
    bhojpuri: ['bhojpuri viral songs 2026', 'latest bhojpuri hits 2026', 'bhojpuri best songs'],
    punjabi: ['punjabi viral songs 2026', 'latest punjabi hits 2026', 'punjabi best songs'],
    tamil: ['tamil viral songs 2026', 'latest tamil hits 2026', 'tamil best songs'],
    telugu: ['telugu viral songs 2026', 'latest telugu hits 2026', 'telugu best songs'],
    kpop: ['kpop viral songs 2026', 'best kpop songs', 'kpop hits 2026'],
    latin: ['latin viral songs 2026', 'spanish hits 2026', 'latin best songs']
  };

  function clean(s) { return String(s || '').toLowerCase(); }
  function hayOf(t) {
    return clean((t && t.title) + ' ' + (t && t.artist) + ' ' + (t && t.channel) + ' ' + (t && t.album) + ' ' + (t && t.owner));
  }
  function classifyText(text, allowDefault) {
    var h = clean(text);
    if (!h.trim()) return allowDefault ? 'hollywood' : '';
    var order = ['phonk', 'bhojpuri', 'punjabi', 'tamil', 'telugu', 'kpop', 'latin', 'bollywood', 'hollywood'];
    for (var i = 0; i < order.length; i++) {
      if (GENRE_RE[order[i]].test(h)) return order[i];
    }
    if (!allowDefault) return '';
    return /[A-Za-z]/.test(h) ? 'hollywood' : '';
  }
  function classify(t) {
    var h = hayOf(t);
    if (!h.trim()) return '';
    var order = ['phonk', 'bhojpuri', 'punjabi', 'tamil', 'telugu', 'kpop', 'latin', 'bollywood', 'hollywood'];
    for (var i = 0; i < order.length; i++) {
      if (GENRE_RE[order[i]].test(h)) return order[i];
    }
    if (/[\u0900-\u097F\u0A00-\u0A7F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/.test(h)) return 'bollywood';
    /* Known Indian playback / indie names with no Latin keywords above
       (e.g. "Sahiba - Aditya Rikhari", "Chand Sifarish - Shaan") are still
       Bollywood; everything else unknown stays lane-less so search-lane
       tags and the listening profile decide. */
    return '';
  }
  function laneOf(t, hint) {
    return classify(t) || (t && t._mixLane) || (hint && hint !== 'any' ? (GENRE_RE[hint] ? hint : '') : '') || '';
  }

  function titleKey(t) {
    var s = clean(t && (t.title || t.name));
    s = s.replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ');
    s = s.replace(/\b(?:official|video|audio|lyric|lyrics|full|song|music|hd|4k|8k|visuali[sz]er|remaster(?:ed)?|slowed|reverb|sped\s*up|speed\s*up|nightcore|mashup|edit|live|performance|movie|film|ost|soundtrack|feat\.?|ft\.?)\b/g, ' ');
    s = s.replace(/[^a-z0-9\u0900-\u097f\u0A00-\u0A7F\u0B80-\u0BFF\u0C00-\u0C7F]+/g, ' ').trim();
    return s || clean((t && (t.title || t.video_id)) || '');
  }
  function artistKey(t) {
    var a = clean(t && t.artist).split(/,|&|\bfeat\b|\bft\b|\bx\b/)[0];
    return a.replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
  }
  function primaryArtist(t) {
    var a = String((t && t.artist) || '').split(/,|&|\bfeat\b|\bft\b|\bx\b|\band\b/i)[0].trim();
    return /unknown/i.test(a) ? '' : a;
  }
  function dedupe(list) {
    var seenId = {}, seenKey = {}, out = [];
    (list || []).forEach(function (t) {
      if (!t || !t.video_id || seenId[t.video_id]) return;
      var k = titleKey(t);
      if (k && seenKey[k]) return;
      seenId[t.video_id] = 1; if (k) seenKey[k] = 1;
      out.push(t);
    });
    return out;
  }

  /* Listening profile built from history (recent plays weigh more), likes,
     playlists and downloaded songs. Used when the seed has no clear lane
     and to boost artists the listener already loves. */
  function profile() {
    var g = {}, artists = {};
    var hist = [];
    try { hist = (window.L && L.hist) ? L.hist() : []; } catch (e) {}
    hist.slice(0, 240).forEach(function (e, i) {
      var t = e && e.t; if (!t) return;
      var w = 1 / (1 + i / 30);
      var k = classify(t);
      if (k) g[k] = (g[k] || 0) + w;
      var a = primaryArtist(t).toLowerCase();
      if (a) artists[a] = (artists[a] || 0) + w;
    });
    try {
      if (window.L && L.favs) (L.favs() || []).slice(0, 80).forEach(function (t) {
        var k = classify(t); if (k) g[k] = (g[k] || 0) + 0.5;
        var a = primaryArtist(t).toLowerCase(); if (a) artists[a] = (artists[a] || 0) + 0.4;
      });
      if (window.L && L.playlistsAll) (L.playlistsAll() || []).forEach(function (p) {
        (p.tracks || []).slice(0, 60).forEach(function (t) {
          var k = classify(t); if (k) g[k] = (g[k] || 0) + 0.25;
          var a = primaryArtist(t).toLowerCase(); if (a) artists[a] = (artists[a] || 0) + 0.2;
        });
      });
    } catch (e) {}
    var topGenre = '', best = 0;
    Object.keys(g).forEach(function (k) { if (g[k] > best) { best = g[k]; topGenre = k; } });
    var topArtists = Object.keys(artists).sort(function (a, b) { return artists[b] - artists[a]; }).slice(0, 10);
    var topSet = {}; topArtists.forEach(function (a) { topSet[a] = 1; });
    var lanes = Object.keys(g).filter(function (k) { return g[k] > 0.4; });
    return { genres: g, lanes: lanes, topGenre: topGenre, artists: artists, topArtists: topArtists, topSet: topSet };
  }

  function search(q, limit, lane) {
    if (!q || !window.API) return Promise.resolve([]);
    return API.get('/api/search', { q: q, scope: 'songs', limit: limit || 20 }, { timeout: 16000 })
      .then(function (r) {
        var list = (r && (r.tracks || (r.data && r.data.tracks))) || [];
        if (lane) list.forEach(function (t) { if (t && !t._mixLane) t._mixLane = lane; });
        return list;
      })
      .catch(function () { return []; });
  }

  function seedGenre(seed, prof) {
    var k = classify(seed);
    if (k) return k;
    if (prof && prof.topGenre) return prof.topGenre;
    var h = hayOf(seed);
    return /[\u0900-\u097F]/.test(h) ? 'bollywood' : 'hollywood';
  }


  function rank(list, genre, prof, seed) {
    var seedArtist = primaryArtist(seed).toLowerCase();
    return list.map(function (t, i) {
      var g = laneOf(t);
      var s = 0;
      if (g === genre) s += 40;
      var a = primaryArtist(t).toLowerCase();
      if (seedArtist && a && (a === seedArtist || a.indexOf(seedArtist) >= 0 || seedArtist.indexOf(a) >= 0)) s += 18;
      if (prof && prof.topSet && a && prof.topSet[a]) s += 9;
      if (/viral|trending|hit|hits|top|best|official|song|music video|2026|2025/i.test(String(t.title || ''))) s += 4;
      if (Number(t.duration_sec) > 45) s += 2;
      return { t: t, s: s + Math.max(0, 6 - i * 0.05) };
    }).sort(function (a, b) { return b.s - a.s; }).map(function (x) { return x.t; });
  }

  /* Related autoplay pool: same language/genre lane as the seed (or the
     listener's learned lane), drawn from viral / famous / best-of searches
     for that lane plus the seed artist's catalogue. */
  async function related(seed, limit) {
    limit = Math.max(1, Math.min(40, Number(limit) || 25));
    if (!seed) return [];
    var prof = profile();
    var genre = seedGenre(seed, prof);
    var artist = primaryArtist(seed);
    var qs = [];
    if (artist && artist.length > 1) qs.push(artist + ' best songs');
    var lane = QUERIES[genre] || QUERIES.hollywood;
    qs.push(lane[0]);
    qs.push(lane[1]);
    if (lane[2]) qs.push(lane[2]);
    var parts = await Promise.allSettled(qs.slice(0, 4).map(function (q) { return search(q, 20, genre); }));
    var pool = [];
    parts.forEach(function (p) { if (p.status === 'fulfilled' && p.value) pool.push.apply(pool, p.value); });
    pool = dedupe(pool).filter(function (t) { return t && t.video_id && t.video_id !== seed.video_id && !isLong(t); });
    var allowed = allowedLaneMap(prof, genre);
    var same = pool.filter(function (t) { return laneOf(t) === genre; });
    var rankedSame = rank(same, genre, prof, seed);
    if (rankedSame.length >= limit) return rankedSame.slice(0, limit);
    /* Top up only with lanes this listener actually listens to (seed lane +
       learned lanes). Bhojpuri / Punjabi / etc. never leak into a
       Hollywood + Bollywood profile. */
    var rest = rank(pool.filter(function (t) {
      var g = laneOf(t);
      return g && g !== genre && allowed[g] && !isLong(t);
    }), genre, prof, seed);
    var combined = rankedSame.concat(rest);
    if (combined.length < Math.min(limit, 6) && (genre === 'hollywood' || genre === 'bollywood')) {
      var unkPool = pool.filter(function (t) {
        if (laneOf(t) || isLong(t)) return false;
        var h = hayOf(t);
        if (genre === 'hollywood') return !/[\u0400-\u04FF\u0530-\u058F\u0590-\u06FF\u0900-\u0DFF\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(h);
        return true;
      });
      combined = combined.concat(rank(unkPool, genre, prof, seed));
    }
    return combined.slice(0, limit);
  }

  /* ── viral mix + queue blending ─────────────────────────────────── */
  var mixSeq = 0;
  var viralCache = { at: 0, data: null };
  function getViral() {
    if (viralCache.data && Date.now() - viralCache.at < 10 * 60 * 1000) return Promise.resolve(viralCache.data);
    return API.get('/api/viral', null, { timeout: 18000 }).then(function (d) {
      if (d && typeof d === 'object') { viralCache.at = Date.now(); viralCache.data = d; }
      return d || {};
    }).catch(function () { return {}; });
  }
  function viralPools(v) {
    var out = [];
    if (!v) return out;
    if (Array.isArray(v.bollywood)) { v.bollywood.forEach(function (t) { if (t && !t._mixLane) t._mixLane = 'bollywood'; }); out.push.apply(out, v.bollywood); }
    if (Array.isArray(v.hollywood)) { v.hollywood.forEach(function (t) { if (t && !t._mixLane) t._mixLane = 'hollywood'; }); out.push.apply(out, v.hollywood); }
    if (Array.isArray(v.tracks)) { v.tracks.forEach(function (t) { if (t && !t._mixLane) { var k = classify(t); if (k) t._mixLane = k; } }); out.push.apply(out, v.tracks); }
    return out;
  }

  function scheduleMix(seed) {
    if (!seed || !seed.video_id) return;
    var token = ++mixSeq;
    setTimeout(function () { mixIntoQueue(seed, token).catch(function () {}); }, 160);
  }

  async function mixIntoQueue(seed, token) {
    if (!window.Player || !seed || !seed.video_id) return 0;
    try { if (window.L && L.pref('radioOn') === false) return 0; } catch (e) {}
    var cur = Player.current;
    if (!cur) return 0;
    var prof = profile();
    var genre = seedGenre(seed, prof);
    var jobs = await Promise.allSettled([related(seed, 18), getViral()]);
    if (token !== mixSeq) return 0;
    if (!Player.current) return 0;
    var relList = (jobs[0].status === 'fulfilled' && jobs[0].value) ? jobs[0].value : [];
    var virAll = viralPools(jobs[1].status === 'fulfilled' ? jobs[1].value : null);
    /* viral tracks in the listener's lane first, then the rest of the viral shelf */
    var allowedMix = allowedLaneMap(prof, genre);
    var virOk = dedupe(virAll.filter(function (t) { return t && !isLong(t) && allowedMix[laneOf(t)]; }));
    var virSame = virOk.filter(function (t) { return laneOf(t) === genre; });
    var virLane = virOk.filter(function (t) { return laneOf(t) !== genre; });
    var relOk = relList.filter(function (t) { return t && !isLong(t) && (laneOf(t) === genre || allowedMix[laneOf(t)]); });
    var combined = [];
    var maxRel = Math.min(relOk.length, 14), maxVir = Math.min(virLane.length, 8);
    for (var i = 0; i < Math.max(maxRel, maxVir); i++) {
      if (i < maxRel && relOk[i]) combined.push(relOk[i]);
      if (i < maxVir && virLane[i] && (i % 2 === 1 || i >= maxRel)) combined.push(virLane[i]);
    }
    /* viral shelf picks are same-lane only - no cross-culture fallback */
    combined.push.apply(combined, virSame);
    combined = dedupe(combined);

    var q = (Player.queue || []).slice();
    if (q.length >= 60) return 0;
    var have = {}, haveKey = {};
    q.forEach(function (t) {
      if (!t) return;
      if (t.video_id) have[t.video_id] = 1;
      var k = titleKey(t); if (k) haveKey[k] = 1;
    });
    var cap = Math.min(22, 60 - q.length);
    var picks = [];
    for (var j = 0; j < combined.length && picks.length < cap; j++) {
      var t = combined[j];
      if (!t || !t.video_id || have[t.video_id] || isLong(t)) continue;
      var tl = laneOf(t);
      if (tl && !allowedMix[tl]) continue;
      var tk = titleKey(t);
      if (tk && (haveKey[tk] || tk === titleKey(seed))) continue;
      have[t.video_id] = 1; if (tk) haveKey[tk] = 1;
      try { t._mixAuto = true; } catch (e) {}
      picks.push(t);
    }
    if (!picks.length) return 0;
    var added = 0;
    try {
      if (typeof Player.appendQueue === 'function') added = Player.appendQueue(picks, { max: 60 });
      else picks.forEach(function (p) { try { if (Player.addToQueue(p) !== false) added++; } catch (e) {} });
    } catch (e) { added = 0; }
    return added;
  }

  /* ── AI playlist fill ───────────────────────────────────────────── */
  async function fillPlaylist(pid, hint) {
    if (!window.L) return 0;
    var p = L.getPlaylist(pid);
    if (!p) return 0;
    var prof = profile();
    var text = String((p.name || '') + ' ' + (p.desc || '') + ' ' + (hint || '')).trim();
    var seedTrack = (p.tracks || []).find(function (t) { return t && t.video_id; });
    var genre = classifyText(text, false) || classify(seedTrack) || prof.topGenre || 'hollywood';
    var cleaned = text.replace(/\b(playlist|songs?|music|mix|hits?|tracks?|my|the|best|new|top|of|for|and)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    var lane = QUERIES[genre] || QUERIES.hollywood;
    var qs = [];
    if (cleaned && cleaned.length > 1) qs.push(cleaned + ' songs');
    qs.push(lane[0]);
    if (lane[1]) qs.push(lane[1]);
    if (seedTrack && primaryArtist(seedTrack)) qs.push(primaryArtist(seedTrack) + ' best songs');
    var uniq = [];
    qs.forEach(function (q) { if (q && uniq.indexOf(q) < 0) uniq.push(q); });
    var parts = await Promise.allSettled(uniq.slice(0, 3).map(function (q) { return search(q, 20, genre); }));
    var pool = [];
    parts.forEach(function (r) { if (r.status === 'fulfilled' && r.value) pool.push.apply(pool, r.value); });
    pool = dedupe(pool).filter(function (t) { return t && t.video_id; });
    var matched = pool.filter(function (t) { return laneOf(t) === genre; });
    var others = pool.filter(function (t) { return laneOf(t) !== genre; });
    var allowedFill = allowedLaneMap(prof, genre);
    var othersOk = others.filter(function (t) { var g = laneOf(t); return g && allowedFill[g]; });
    var ordered = rank(matched, genre, prof, seedTrack).concat(rank(othersOk, genre, prof, seedTrack)).filter(function (t) { return t && !isLong(t); });
    if (!ordered.length) return 0;
    var haveId = {}, haveKey = {};
    (p.tracks || []).forEach(function (t) {
      if (!t) return;
      if (t.video_id) haveId[t.video_id] = 1;
      var k = titleKey(t); if (k) haveKey[k] = 1;
    });
    var target = 20;
    var room = Math.max(0, target - (p.tracks || []).length);
    if (room <= 0) return 0;
    var picks = [];
    for (var i = 0; i < ordered.length && picks.length < room; i++) {
      var t = ordered[i];
      if (!t || !t.video_id || haveId[t.video_id]) continue;
      var tk = titleKey(t);
      if (tk && haveKey[tk]) continue;
      var cur = L.getPlaylist(pid); if (!cur) break;
      var ok = false;
      try { ok = L.addToPlaylist(pid, t) !== false; } catch (e) { ok = false; }
      if (ok) { picks.push(t); haveId[t.video_id] = 1; if (tk) haveKey[tk] = 1; }
    }
    if (picks.length) {
      try { if (window.Views && Views.refreshLocalDetail) Views.refreshLocalDetail(); } catch (e) {}
      try {
        if (window.Views && Views.state && Views.state.tab === 'library' && !Views.state.detail && Views.renderLibraryBody) Views.renderLibraryBody();
      } catch (e) {}
    }
    return picks.length;
  }

  /* AI queue cleanup (v3.0.0): removes auto-added upcoming tracks that are
     10+ minutes long or belong to a lane outside the current song's allowed
     lanes. Tracks the listener queued on purpose are never touched. */
  function cleanQueue() {
    if (!window.Player || !Player.S) return 0;
    var S = Player.S, q = (S.queue || []).slice();
    var cur = S.current || q[S.idx];
    if (!cur || !cur.video_id) return 0;
    var prof = profile();
    var genre = seedGenre(cur, prof);
    var allowed = allowedLaneMap(prof, genre);
    var removed = 0;
    /* only upcoming auto-added entries are touched; idx stays valid because
       everything removed sits strictly after the current index */
    for (var i = q.length - 1; i > S.idx; i--) {
      var t = q[i];
      if (!t || (!t._mixAuto && !t._auto)) continue;
      var lane = laneOf(t);
      var bad = isLong(t) || (lane && !allowed[lane]);
      if (bad) { q.splice(i, 1); removed++; }
    }
    if (!removed) return 0;
    try {
      var curId = cur.video_id;
      var rest = q.filter(function (t) { return t && t !== cur && t.video_id !== curId; });
      if (typeof Player.reshapeQueue === 'function') Player.reshapeQueue([cur].concat(rest), true);
      else if (typeof Player.rebuildOrder === 'function') Player.rebuildOrder();
    } catch (e) {}
    return removed;
  }

  window.MoetifyMix = {
    classify: classify, classifyText: classifyText, laneOf: laneOf, profile: profile,
    related: related, fillPlaylist: fillPlaylist, mixIntoQueue: mixIntoQueue,
    scheduleMix: scheduleMix, viralPools: viralPools, _queries: QUERIES, _genreRe: GENRE_RE,
    isLong: isLong, durOf: durOf, maxAutoSec: MAX_AUTO_SEC, cleanQueue: cleanQueue, allowedLaneMap: allowedLaneMap
  };

  /* Hook Player.playList so every new playback seeds its related/viral mix.
     Internal playTrack calls skip the export; the short-queue track hook
     below covers those as well. */
  function hookPlayer() {
    if (!window.Player || Player.__mixHooked) return false;
    try {
      Player.__mixHooked = true;
      if (typeof Player.playList === 'function') {
        var orig = Player.playList;
        Player.playList = function () {
          var res = orig.apply(this, arguments);
          try { var c = Player.current; if (c && c.video_id) scheduleMix(c); } catch (e) {}
          return res;
        };
      }
      if (typeof Player.on === 'function') {
        Player.on('track', function (ev) {
          try {
            var t = (ev && ev.track) || Player.current;
            if (!t || !t.video_id) return;
            try { cleanQueue(); } catch (e) {}
            var q = Player.queue || [];
            if (q.length <= 2) scheduleMix(t);
          } catch (e) {}
        });
      }
      return true;
    } catch (e) { return false; }
  }

  function boot() {
    if (!hookSocial()) {
      let tries = 0;
      const t = setInterval(() => { if (hookSocial() || ++tries > 20) clearInterval(t); }, 150);
    }
    if (!hookPlayer()) {
      let tries = 0;
      const t = setInterval(() => { if (hookPlayer() || ++tries > 20) clearInterval(t); }, 150);
    }
    /* Returning to the app re-resumes a hero video that was paused in background. */
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      try { if (window.Views && Views.syncHero) Views.syncHero(true); } catch (e) {}
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
