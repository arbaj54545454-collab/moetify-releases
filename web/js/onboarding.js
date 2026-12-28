/* MOETIFY · Post-login Onboarding (v3.1.3)
   Screen 1 GenreSelection → Screen 2 ArtistSelection → Screen 3 Personalizing
   → Home. Runs when users/{uid}.onboardingCompleted is false / unset for a
   new account. Each step is its own full-screen route with the app's slide +
   fade transition; saved prefs prime MusicTasteProfile + Home shelves. */
(function () {
  'use strict';

  /* ── seedArtistsData: genre → artists ─────────────────────────────── */
  var seedArtistsData = {
    bollywood: ['Arijit Singh', 'Shreya Ghoshal', 'Atif Aslam', 'Pritam', 'Sonu Nigam', 'Vishal-Shekhar', 'Jubin Nautiyal', 'Neha Kakkar', 'Kishore Kumar', 'Lata Mangeshkar', 'Mohit Chauhan'],
    bhojpuri: ['Pawan Singh', 'Khesari Lal Yadav', 'Nirahua', 'Akshara Singh', 'Neelkamal Singh', 'Ritesh Pandey', 'Shilpi Raj', 'Kallu'],
    punjabi: ['Diljit Dosanjh', 'Karan Aujla', 'Sidhu Moose Wala', 'Honey Singh', 'Badshah', 'AP Dhillon', 'Ammy Virk', 'Guru Randhawa', 'Shubh', 'Jasmine Sandlas', 'B Praak', 'Bali Brar'],
    haryanvi: ['Raja', 'Sapna Choudhary', 'Renuka Panwar', 'Amit Saini Rohtakiya', 'Masoom Sharma', 'Khasa Aala Chahar', 'Gulzaar Chhaniwala', 'Sumit Parta'],
    south: ['Anirudh Ravichander', 'Sid Sriram', 'A.R. Rahman', 'Devi Sri Prasad', 'Ilaiyaraaja', 'Karthik', 'Shreya Ghoshal', 'Vijay Yesudas', 'S.P. Balasubrahmanyam', 'Dhibu Ninan Thomas'],
    'indie india': ['Prateek Kuhad', 'Ritviz', 'Anuv Jain', 'Lifafa', 'The Local Train', 'When Chai Met Toast', 'Peter Cat Recording Co.', 'Osho Jain', 'Bombay Talkies'],
    'desi hip-hop': ['KR$NA', 'Seedhe Maut', 'Divine', 'Raftaar', 'Ikka', 'MC Stan', 'Emiway Bantai', 'Hanumankind', 'Fotty Seven', 'Dino James'],
    ghazal: ['Nusrat Fateh Ali Khan', 'Rahat Fateh Ali Khan', 'Mehdi Hassan', 'Jagjit Singh', 'Ghulam Ali', 'Pankaj Udhas', 'Abida Parveen', 'Rekha Bhardwaj'],
    hollywood: ['The Weeknd', 'Taylor Swift', 'Drake', 'Billie Eilish', 'Justin Bieber', 'Bruno Mars', 'Ariana Grande', 'Ed Sheeran', 'Dua Lipa', 'Harry Styles', 'Olivia Rodrigo', 'Sabrina Carpenter', 'Coldplay', 'Post Malone', 'SZA', 'Katy Perry'],
    'hip-hop': ['Drake', 'Kendrick Lamar', 'Travis Scott', 'Future', '21 Savage', 'J. Cole', 'Eminem', 'Kanye West', 'Nicki Minaj', 'Cardi B', 'Central Cee', 'Lil Baby', 'Metro Boomin', 'Playboi Carti'],
    'r&b': ['The Weeknd', 'SZA', 'Frank Ocean', 'Brent Faiyaz', 'Daniel Caesar', 'H.E.R.', 'Usher', 'Chris Brown', 'Summer Walker', 'Giveon', 'Jhené Aiko', 'Steve Lacy'],
    rock: ['Queen', 'Nirvana', 'Linkin Park', 'Arctic Monkeys', 'Imagine Dragons', 'Coldplay', 'AC/DC', 'Green Day', 'Radiohead', 'Led Zeppelin', 'Pink Floyd', 'The Beatles', 'Foo Fighters', 'Metallica'],
    edm: ['Avicii', 'Marshmello', 'Martin Garrix', 'David Guetta', 'Kygo', 'Alan Walker', 'Tiësto', 'Skrillex', 'Calvin Harris', 'Zedd', 'The Chainsmokers', 'Illenium', 'Peggy Gou'],
    'lo-fi': ['Lofi Girl', 'Chillhop Music', 'Sleepy Fish', 'Idealism', 'Jinsang', 'Nujabes', 'Tomppabeats', 'Kupla', 'eevee', 'Philanthrope'],
    'k-pop': ['BTS', 'BLACKPINK', 'Stray Kids', 'TWICE', 'NewJeans', 'aespa', 'ENHYPEN', 'SEVENTEEN', 'JENNIE', 'Jimin', 'Jung Kook', 'LE SSERAFIM', 'IVE', 'TXT'],
    classical: ['Ludwig van Beethoven', 'Wolfgang Amadeus Mozart', 'Johann Sebastian Bach', 'Frédéric Chopin', 'Pyotr Ilyich Tchaikovsky', 'Claude Debussy', 'Antonio Vivaldi', 'Franz Liszt', 'Ravi Shankar', 'A.R. Rahman'],
    phonk: ['Kordhell', 'DVRST', 'Interworld', 'PlayaPhonk', 'Hensonn', 'KSLV', 'Ghostface Playa', 'g3ox_em', 'MoonDeity', 'Pharmacist', 'Freddie Dredd', 'SXMPRA'],
    workout: ['Kanye West', 'Eminem', 'Travis Scott', 'The Weeknd', 'Dua Lipa', 'Diljit Dosanjh', 'Karan Aujla', 'Badshah', 'Kordhell', 'Avicii', 'David Guetta', 'Rihanna'],
    'late night drive': ['The Weeknd', 'Chase Atlantic', 'Arctic Monkeys', 'Cigarettes After Sex', 'Lana Del Rey', 'Arijit Singh', 'Prateek Kuhad', 'Anuv Jain', 'DVRST', 'Kavinsky', 'The Neighbourhood', 'Joji'],
    sad: ['Arijit Singh', 'Shreya Ghoshal', 'Atif Aslam', 'Anuv Jain', 'Prateek Kuhad', 'Billie Eilish', 'Olivia Rodrigo', 'Adele', 'Sam Smith', 'Lana Del Rey', 'Joji', 'Taylor Swift', 'Jubin Nautiyal'],
    party: ['Badshah', 'Diljit Dosanjh', 'Karan Aujla', 'Honey Singh', 'AP Dhillon', 'Dua Lipa', 'David Guetta', 'The Weeknd', 'Bruno Mars', 'Rihanna', 'Pitbull', 'Ariana Grande'],
    chill: ['Lofi Girl', 'Prateek Kuhad', 'Anuv Jain', 'Ritviz', 'The Weeknd', 'SZA', 'Frank Ocean', 'Cigarettes After Sex', 'Rex Orange County', 'Clairo', 'Joji', 'Coldplay'],
    party_viral: ['Badshah', 'Diljit Dosanjh', 'Karan Aujla', 'Honey Singh', 'Dua Lipa', 'The Weeknd', 'David Guetta', 'Bruno Mars']
  };
  var GENRE_GROUPS = [
    { title: 'Indian & Regional', key: 'indian', items: [
      ['bollywood', 'Bollywood', '🎬'], ['bhojpuri', 'Bhojpuri', '🪘'], ['punjabi', 'Punjabi', '🪯'], ['haryanvi', 'Haryanvi', '🎺'], ['south', 'South (Tamil/Telugu)', '🎞️'], ['indie india', 'Indie India', '🎸'], ['desi hip-hop', 'Desi Hip-Hop', '🎤'], ['ghazal', 'Ghazal & Sufi', '🪶']
    ] },
    { title: 'Global', key: 'global', items: [
      ['hollywood', 'Hollywood / English Pop', '🌆'], ['hip-hop', 'Hip-Hop / Rap', '🔥'], ['r&b', 'R&B', '🌙'], ['rock', 'Rock', '🎸'], ['edm', 'EDM', '🎛️'], ['lo-fi', 'Lo-Fi', '☕'], ['k-pop', 'K-Pop', '💜'], ['classical', 'Classical', '🎻']
    ] },
    { title: 'Moods & Viral', key: 'moods', items: [
      ['phonk', 'Phonk', '🏎️'], ['workout', 'Workout / Gym', '💪'], ['late night drive', 'Late Night Drive', '🌃'], ['sad', 'Sad / Heartbreak', '💔'], ['party', 'Party', '🎉'], ['chill', 'Chill / Study', '📚']
    ] }
  ];
  var LANGUAGES = ['English', 'Hindi', 'Punjabi', 'Tamil', 'Telugu', 'Korean', 'Spanish', 'Instrumental'];
  var GENRE_LABEL = {}; var GENRE_EMOJI = {};
  GENRE_GROUPS.forEach(function (g) { g.items.forEach(function (it) { GENRE_LABEL[it[0]] = it[1]; GENRE_EMOJI[it[0]] = it[2]; }); });
  function labelOf(k) { return GENRE_LABEL[k] || k.charAt(0).toUpperCase() + k.slice(1); }
  function artistsForGenres(genres) {
    var out = [], seen = {};
    (genres || []).forEach(function (g) {
      var list = seedArtistsData[g] || seedArtistsData[g.replace(/s$/, '')] || [];
      list.forEach(function (name) {
        if (seen[name]) { seen[name].score++; return; }
        seen[name] = { name: name, genres: [g], score: 1 };
        out.push(seen[name]);
      });
    });
    return out.sort(function (a, b) { return b.score - a.score; });
  }
  var ALL_ARTISTS = [];
  (function () {
    var s = {};
    Object.keys(seedArtistsData).forEach(function (g) { seedArtistsData[g].forEach(function (n) { if (!s[n]) { s[n] = { name: n, genres: [] }; ALL_ARTISTS.push(s[n]); } s[n].genres.push(g); }); });
  })();

  /* ── state ─────────────────────────────────────────────────────────── */
  var S = { step: 1, selectedGenres: [], selectedLangs: [], selectedArtists: [], search: '', edit: false, busy: false, root: null, timer: 0 };
  var STORE_KEY = 'moetify.onboarding.v1.';
  function accountKey() { try { var s = MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? String(s.email).toLowerCase() : ''; } catch (e) { return ''; } }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(STORE_KEY + accountKey()) || 'null'); } catch (e) { return null; } }
  function saveDraft() { try { localStorage.setItem(STORE_KEY + accountKey(), JSON.stringify({ genres: S.selectedGenres, langs: S.selectedLangs, artists: S.selectedArtists, at: Date.now() })); } catch (e) {} }
  function isPreview() { try { return new URLSearchParams(location.search).get('preview') === '1' && new URLSearchParams(location.search).get('onboard') !== '1'; } catch (e) { return false; } }

  /* ── icons ─────────────────────────────────────────────────────────── */
  function svg(name, size) {
    var p = { chev: '<path d="M9 6l6 6-6 6"/>', back: '<path d="M15 6l-6 6 6 6"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', check: '<path d="M4 12l5 5L20 7"/>', spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>' }[name] || '';
    return '<svg viewBox="0 0 24 24" width="' + (size || 18) + '" height="' + (size || 18) + '" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function mono(name) {
    var parts = String(name || '?').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    var a = (parts[0] || '?')[0] || '?';
    var b = parts.length > 1 ? (parts[parts.length - 1][0] || '') : ((parts[0] || '?')[1] || '');
    return (a + b).toUpperCase();
  }
  function buzz(ms) { try { if (window.U && U.haptic) U.haptic(ms || 6); else if (navigator.vibrate) navigator.vibrate(ms || 6); } catch (e) {} }

  function mountRoot() {
    if (S.root) return S.root;
    var r = document.getElementById('onboarding-root');
    if (!r) { r = document.createElement('div'); r.id = 'onboarding-root'; document.body.appendChild(r); }
    S.root = r;
    r.addEventListener('click', onClick);
    r.addEventListener('input', onInput);
    return r;
  }

  /* ── Screen 1: GenreSelectionScreen ───────────────────────────────── */
  function screen1Html() {
    var gsel = {}; S.selectedGenres.forEach(function (g) { gsel[g] = 1; });
    var lsel = {}; S.selectedLangs.forEach(function (l) { lsel[l] = 1; });
    var groups = GENRE_GROUPS.map(function (grp) {
      return '<div class="ob-grp"><div class="ob-grp-title">' + esc(grp.title) + '</div><div class="ob-grid" role="group" aria-label="' + esc(grp.title) + '">' +
        grp.items.map(function (it) {
          var k = it[0], sel = !!gsel[k];
          return '<button type="button" class="ob-pill' + (sel ? ' ob-sel' : '') + '" data-ob-genre="' + esc(k) + '" aria-pressed="' + sel + '"><span class="ob-pill-dot">' + it[2] + '</span><span>' + esc(it[1]) + '</span><span class="ob-tick">✓</span></button>';
        }).join('') + '</div></div>';
    }).join('');
    var n = S.selectedGenres.length;
    return '<section class="ob-screen ob-s1 ob-active" data-ob-step="1">' +
      '<div class="ob-head">' +
        '<div class="ob-brand"><span class="ob-logo">MOETIFY</span><span class="ob-brand-r"><span class="ob-step">STEP 1 OF 3</span><button type="button" class="ob-skip" data-ob-skip="1">Skip</button></span></div>' +
        '<span class="ob-kicker">' + svg('spark', 13) + ' Language · Genre · Vibe</span>' +
        '<h1>What\'s your sound?</h1>' +
        '<p>Pick the languages, genres and moods you love. Your Home and Moetify AI tune to these.</p>' +
      '</div>' +
      '<div class="ob-body">' +
        '<div class="ob-grp"><div class="ob-grp-title">Languages you listen to</div><div class="ob-langs">' +
          LANGUAGES.map(function (l) { return '<button type="button" class="ob-lang' + (lsel[l] ? ' ob-sel' : '') + '" data-ob-lang="' + esc(l) + '">' + esc(l) + '</button>'; }).join('') +
        '</div></div>' + groups +
      '</div>' +
      '<div class="ob-foot"><span class="ob-count" id="ob-s1-count">' + (n ? n + ' selected' : 'Pick at least 1 to continue') + '</span>' +
        '<button type="button" class="ob-next" id="ob-s1-next" data-ob-next="1"' + (n ? '' : ' disabled') + '>Next ' + svg('chev', 17) + '</button></div>' +
    '</section>';
  }

  /* ── Screen 2: ArtistSelectionScreen ──────────────────────────────── */
  function filteredArtists(query) {
    var base = S.selectedGenres.length ? artistsForGenres(S.selectedGenres)
      : ALL_ARTISTS.map(function (a) { return { name: a.name, genres: a.genres, score: 1 }; });
    var q = String(query || '').trim().toLowerCase();
    if (!q) return base.map(function (a) { return { name: a.name, genres: a.genres, score: a.score }; });
    var out = base.filter(function (a) { return a.name.toLowerCase().indexOf(q) >= 0; }).map(function (a) { return { name: a.name, genres: a.genres, score: a.score }; });
    if (out.length < 4) {
      var inBase = {}; base.forEach(function (a) { inBase[a.name] = 1; });
      ALL_ARTISTS.forEach(function (a) { if (!inBase[a.name] && a.name.toLowerCase().indexOf(q) >= 0) out.push({ name: a.name, genres: a.genres, score: 0.5, searchResult: true }); });
    }
    return out;
  }
  function artThumbCacheKey(name) { return 'moetify.ob.art.' + name.toLowerCase(); }
  function cachedArt(name) { try { return localStorage.getItem(artThumbCacheKey(name)) || ''; } catch (e) { return ''; } }
  function artistCardsHtml(list) {
    var sel = {}; S.selectedArtists.forEach(function (a) { sel[a] = 1; });
    if (!list.length) return '<div class="ob-empty">No artists match that search for your picks.<br>Try another name or go back and add a genre.</div>';
    return list.map(function (a) {
      var img = cachedArt(a.name);
      var isSel = !!sel[a.name];
      return '<button type="button" class="ob-art' + (isSel ? ' ob-sel' : '') + '" data-ob-artist="' + esc(a.name) + '" aria-pressed="' + isSel + '" data-art-name="' + esc(a.name) + '">' +
        '<span class="ob-art-av' + (img ? ' ob-loaded' : '') + '"><span class="ob-mono">' + esc(mono(a.name)) + '</span>' +
        /* no empty src attr: an empty src fires error and deletes the node before hydration */
        '<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"' + (img ? ' src="' + esc(window.U && U.artUrl ? U.artUrl(img, 140) : img) + '" class="ob-in"' : ' hidden') + ' onload="this.hidden=false;this.classList.add(\'ob-in\');if(this.parentNode)this.parentNode.classList.add(\'ob-loaded\')" onerror="if(this.parentNode)this.parentNode.classList.add(\'ob-loaded\');this.remove()">' +
        '<span class="ob-check">✓</span></span><span class="ob-art-name">' + esc(a.name) + '</span></button>';
    }).join('');
  }
  function setCardImage(el, url) {
    if (!el || !S.root || !document.body.contains(el)) return;
    var img = el.querySelector('img'), av = el.querySelector('.ob-art-av');
    if (!img || !url) { if (av) av.classList.add('ob-loaded'); return; }
    try { url = window.U && U.artUrl ? U.artUrl(url, 140) : url; } catch (e) {}
    img.onload = function () { img.hidden = false; img.classList.add('ob-in'); if (av) av.classList.add('ob-loaded'); };
    img.onerror = function () { try { img.remove(); } catch (e) {} if (av) av.classList.add('ob-loaded'); };
    img.src = url;
  }
  /* v3.2.6: batch-resolve channel photos 12 at a time; the cards already on
     screen jump the queue, everything else stays lazy until it scrolls in. */
  async function fetchArtistBatch(names) {
    var out = {}, hints = {};
    var ids = names.map(function (n) {
      var id = '';
      try { if (window.Social && Social.artistCachedId) id = Social.artistCachedId(n) || ''; } catch (e) {}
      return id;
    });
    try {
      var d = await API.get('/api/artists_batch', { names: names.join('|'), ids: ids.join('|') }, { timeout: 25000, share: false });
      var map = (d && d.artists) || {};
      names.forEach(function (n) {
        var hit = map[n];
        if (hit && hit.avatar && hit.avatar.indexOf('https://yt3.googleusercontent.com/') === 0) {
          out[n] = hit.avatar;
          try { localStorage.setItem(artThumbCacheKey(n), hit.avatar); } catch (e2) {}
        }
      });
    } catch (e) {}
    return out;
  }
  function hydrateArtistThumbs() {
    var nodes = S.root ? S.root.querySelectorAll('.ob-art[data-art-name]') : [];
    var byName = {}, order = [];
    var vh = window.innerHeight || 800;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i], name = el.dataset.artName;
      if (!name || cachedArt(name)) continue;
      if (!byName[name]) { byName[name] = []; order.push({ name: name, el: el }); }
      byName[name].push(el);
    }
    if (!order.length) return;
    order.sort(function (a, b) {
      var ra = a.el.getBoundingClientRect(), rb = b.el.getBoundingClientRect();
      var va = ra.top < vh && ra.bottom > 0 ? 0 : 1, vb = rb.top < vh && rb.bottom > 0 ? 0 : 1;
      return va - vb || ra.top - rb.top;
    });
    var names = order.map(function (o) { return o.name; });
    var idx = 0;
    function pump() {
      if (idx >= names.length) return;
      if (!S.root || S.state !== undefined && S.step !== 2) return;
      var chunk = names.slice(idx, idx + 12); idx += 12;
      fetchArtistBatch(chunk).then(function (map) {
        chunk.forEach(function (n) {
          var url = map[n];
          (byName[n] || []).forEach(function (el) {
            if (url) setCardImage(el, url);
            else { var av = el.querySelector('.ob-art-av'); if (av) av.classList.add('ob-loaded'); }
          });
        });
        pump();
      }).catch(function () { pump(); });
    }
    pump();
  }
  async function fetchArtistThumb(name) {
    var cached = cachedArt(name);
    if (cached && /^https:\/\/yt3\.googleusercontent\.com\//i.test(cached)) return cached;
    try {
      /* v3.2.5: real channel profile photo, not the album/header art the
         artist search returns. */
      var hint = '';
      try { if (window.Social && Social.artistCachedId) hint = Social.artistCachedId(name) || ''; } catch (e2) {}
      var d = await API.get('/api/artists_batch', { names: name, ids: hint }, { timeout: 20000 });
      var hit = d && d.artists && d.artists[name];
      var u = (hit && hit.avatar) || '';
      if (/^https:\/\/yt3\.googleusercontent\.com\//i.test(u)) {
        try { localStorage.setItem(artThumbCacheKey(name), u); } catch (e3) {}
        return u;
      }
    } catch (e) {}
    try {
      var d2 = await API.get('/api/search', { q: name, scope: 'artists', limit: 1 }, { timeout: 9000 });
      var a = (d2 && (d2.artists || d2.results || d2.items) || [])[0];
      return (a && (a.thumbnail || a.thumb || a.image)) || '';
    } catch (e4) { return ''; }
  }
  function screen2Html() {
    var list = filteredArtists('');
    var picks = S.selectedGenres.map(labelOf).join(' + ');
    var n = S.selectedArtists.length;
    return '<section class="ob-screen ob-s2" data-ob-step="2">' +
      '<div class="ob-head">' +
        '<div class="ob-brand"><span class="ob-logo">MOETIFY</span><span class="ob-brand-r"><span class="ob-step">STEP 2 OF 3</span><button type="button" class="ob-skip" data-ob-skip="2">Skip</button></span></div>' +
        '<span class="ob-kicker">' + svg('spark', 13) + ' Artists for your picks</span>' +
        '<h1>Pick your artists</h1>' +
      '</div>' +
      '<div class="ob-body">' +
        '<label class="ob-search">' + svg('search', 17) + '<input id="ob-art-search" type="text" placeholder="Search any artist" autocomplete="off" autocapitalize="words" spellcheck="false" value="' + esc(S.search) + '"></label>' +
        '<div class="ob-art-grid" id="ob-art-grid">' + artistCardsHtml(list) + '</div>' +
      '</div>' +
      '<div class="ob-foot">' +
        '<button type="button" class="ob-back" data-ob-back="1" aria-label="Back to genres">' + svg('back', 19) + '</button>' +
        '<span class="ob-count" id="ob-s2-count">' + (n ? n + ' selected' : 'Select artists or skip') + '</span>' +
        '<button type="button" class="ob-next" id="ob-s2-done" data-ob-done="1">Build My Vibe ' + svg('spark', 16) + '</button>' +
      '</div>' +
    '</section>';
  }

  /* ── Screen 3: PersonalizingScreen ────────────────────────────────── */
  function screen3Html() {
    var topArtist = S.selectedArtists[0] || 'your artists';
    var topGenre = labelOf(S.selectedGenres[0] || 'your genres');
    return '<section class="ob-screen ob-s3" data-ob-step="3">' +
      '<div class="ob-load ob-active" id="ob-load">' +
        '<div class="ob-pulse"><div class="ob-pulse-core">M</div></div>' +
        '<div class="ob-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
        '<div class="ob-status" id="ob-status">Tuning your vibe…</div>' +
        '<div class="ob-sub" id="ob-status-sub">Saving your picks and priming Moetify AI — this takes a second.</div>' +
      '</div>' +
    '</section>';
  }

  /* ── screen transitions ───────────────────────────────────────────── */
  function showScreen(step) {
    S.step = step;
    var r = mountRoot();
    var cur = r.querySelectorAll('.ob-screen');
    var nextEl = r.querySelector('[data-ob-step="' + step + '"]');
    if (!nextEl) {
      r.innerHTML = step === 1 ? screen1Html() : step === 2 ? screen2Html() : screen3Html();
      nextEl = r.querySelector('[data-ob-step="' + step + '"]');
    }
    for (var i = 0; i < cur.length; i++) {
      var el = cur[i];
      if (el === nextEl) continue;
      if (!el.classList.contains('ob-active')) { try { el.remove(); } catch (e) {} }
      else { el.classList.remove('ob-active'); el.classList.add('ob-left'); setTimeout(function () { try { el.remove(); } catch (e) {} }, 320); }
    }
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { if (nextEl && nextEl.parentNode) nextEl.classList.add('ob-active'); });
    });
    if (step === 2) hydrateArtistThumbs();
    if (step === 3) runPersonalize();
  }

  /* ── Screen 3 logic: parallel writes + seed + prefetch ────────────── */
  var STATUS_STEPS = [];
  function setLoadStatus(i) {
    var el = document.getElementById('ob-status'); if (!el || !STATUS_STEPS[i]) return;
    el.classList.add('ob-swap');
    setTimeout(function () {
      el.textContent = STATUS_STEPS[i];
      el.classList.remove('ob-swap');
    }, 130);
  }
  function runPersonalize() {
    if (S.busy) return; S.busy = true;
    var t0 = performance.now();
    var topArtist = S.selectedArtists[0] || 'your picks';
    var topGenre = labelOf(S.selectedGenres[0] || 'your genres');
    STATUS_STEPS = ['Tuning your vibe…', 'Adding ' + topArtist + ' & ' + topGenre + '…', 'Preparing your Home & Moetify AI…'];
    var si = 0;
    clearInterval(S.timer);
    S.timer = setInterval(function () { si = Math.min(2, si + 1); setLoadStatus(si); }, 420);
    var genres = S.selectedGenres.slice(), artists = S.selectedArtists.slice();
    /* v3.2.6: skipped steps never write empty/fake preference arrays */
    var prefs = { onboardingCompleted: true, onboardingUpdatedAt: Date.now() };
    if (genres.length) prefs.preferredGenres = genres;
    if (artists.length) prefs.favoriteArtists = artists;
    if (S.selectedLangs.length) prefs.preferredLanguages = S.selectedLangs.slice();

    /* 1) Firestore / account profile write (async, best-effort with local retry queue) */
    var savePrefs = (async function () {
      try {
        if (!window.MoetifyAuth || !MoetifyAuth.saveUser) return { ok: false, offline: true };
        MoetifyAuth.saveUser(prefs);
        try { if (window.MoetifyCloud && MoetifyCloud.onLocalChange) MoetifyCloud.onLocalChange('user'); } catch (e) {}
        return { ok: true };
      } catch (e) {
        try { localStorage.setItem('moetify.onboarding.pending.v1', JSON.stringify({ prefs: prefs, at: Date.now() })); } catch (e2) {}
        return { ok: false, offline: true };
      }
    })();

    /* 2) Seed taste profile so Music Taste AI knows picks before first play */
    var seedTaste = (async function () {
      try {
        window.MusicTasteProfile && MusicTasteProfile.seedFromOnboarding(genres, artists);
        try {
          if (genres.length) L.pref('preferredGenres', genres);
          if (artists.length) L.pref('favoriteArtists', artists);
          L.pref('aiVibeCard', true);
        } catch (e) {}
        return { ok: true };
      } catch (e) {
        try { localStorage.setItem('moetify.onboarding.pending.v1', JSON.stringify({ prefs: prefs, at: Date.now() })); } catch (e2) {}
        return { ok: false };
      }
    })();

    /* 3) Reset Home so it rebuilds from the new taste (no stale feed, no double fetch) */
    var prefetchHome = (async function () {
      try {
        if (window.Views && Views.resetHomeFeed) Views.resetHomeFeed();
        try { localStorage.removeItem('moetify.ob.home.v1'); } catch (e) {}
        try { sessionStorage.removeItem('moetify.ob.prefetch.v1'); } catch (e) {}
        return { ok: true };
      } catch (e) { return { ok: false }; }
    })();

    Promise.all([savePrefs, seedTaste, prefetchHome]).then(function (results) {
      /* Keep the screen on for at least ~1.15s so it feels intentional, never sluggish (max 1.6s). */
      var elapsed = performance.now() - t0;
      var wait = Math.max(0, Math.min(1600, Math.max(1150, elapsed + 220)) - elapsed);
      setTimeout(function () {
        clearInterval(S.timer); S.busy = false;
        var offline = results[0] && results[0].offline;
        finish(offline);
      }, wait);
    });
  }
  function finish(offline) {
    try { localStorage.setItem(STORE_KEY + accountKey(), JSON.stringify({ genres: S.selectedGenres, langs: S.selectedLangs, artists: S.selectedArtists, done: true, at: Date.now() })); } catch (e) {}
    if (offline) {
      try { if (window.UI && UI.toast) UI.toast('Saved offline — will sync when you reconnect', 'wifi'); } catch (e) {}
    }
    closeRoot();
    /* v3.1.6: start the personal mix fetch now so Home paints songs on entry */
    try { buildHomePersonal().catch(function () {}); } catch (e) {}
    try {
      if (window.App && App.goto) App.goto('home', { replaceHistory: true, noHistory: true, force: true });
      else if (window.Views && Views.loadHome) Views.loadHome(true);
    } catch (e) {}
    requestAnimationFrame(function () { try { document.body.classList.add('ob-home-in'); setTimeout(function () { document.body.classList.remove('ob-home-in'); }, 420); } catch (e) {} });
  }
  function closeRoot() {
    if (S.root) { S.root.classList.remove('on'); S.root.innerHTML = ''; }
    document.documentElement.classList.remove('ob-open');
    clearInterval(S.timer);
  }

  /* ── events ───────────────────────────────────────────────────────── */
  function onClick(e) {
    var t = e.target; if (!t || !t.closest) return;
    var g = t.closest('[data-ob-genre]');
    if (g) {
      var k = g.dataset.obGenre, i = S.selectedGenres.indexOf(k);
      if (i >= 0) S.selectedGenres.splice(i, 1); else S.selectedGenres.push(k);
      g.classList.toggle('ob-sel', i < 0); g.setAttribute('aria-pressed', i < 0 ? 'true' : 'false');
      buzz(6); saveDraft();
      var c = document.getElementById('ob-s1-count'), n = S.selectedGenres.length;
      if (c) c.textContent = n ? n + ' selected' : 'Pick at least 1 to continue';
      var b = document.getElementById('ob-s1-next'); if (b) b.disabled = !n;
      return;
    }
    var lg = t.closest('[data-ob-lang]');
    if (lg) {
      var l = lg.dataset.obLang, li = S.selectedLangs.indexOf(l);
      if (li >= 0) S.selectedLangs.splice(li, 1); else S.selectedLangs.push(l);
      lg.classList.toggle('ob-sel', li < 0); buzz(5); saveDraft(); return;
    }
    var nx = t.closest('[data-ob-next]');
    if (nx) {
      if (!S.selectedGenres.length) return;
      buzz(8);
      if (S.edit && S.selectedArtists.length && false) {}
      showScreen(2); return;
    }
    var bk = t.closest('[data-ob-back]');
    if (bk) { buzz(5); showScreen(1); return; }
    var ar = t.closest('[data-ob-artist]');
    if (ar) {
      var name = ar.dataset.obArtist, ai = S.selectedArtists.indexOf(name);
      if (ai >= 0) S.selectedArtists.splice(ai, 1); else S.selectedArtists.push(name);
      ar.classList.toggle('ob-sel', ai < 0); ar.setAttribute('aria-pressed', ai < 0 ? 'true' : 'false');
      buzz(7); saveDraft();
      var c2 = document.getElementById('ob-s2-count'), n2 = S.selectedArtists.length;
      if (c2) c2.textContent = n2 ? n2 + ' selected' : 'Select artists or skip';
      return;
    }
    var dn = t.closest('[data-ob-done]');
    if (dn) {
      buzz(10); showScreen(3); return;
    }
    var sk = t.closest('[data-ob-skip]');
    if (sk) {
      buzz(6); saveDraft();
      if (sk.dataset.obSkip === '1') { showScreen(2); return; }
      showScreen(3); return;
    }
  }
  var searchTimer = 0;
  function onInput(e) {
    if (!e.target || e.target.id !== 'ob-art-search') return;
    var val = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      S.search = val;
      var grid = document.getElementById('ob-art-grid'); if (!grid) return;
      var list = filteredArtists(val);
      grid.innerHTML = artistCardsHtml(list);
      hydrateArtistThumbs();
    }, 250);
  }

  /* ── public API + auth gate ───────────────────────────────────────── */
  function start(opts) {
    var o = opts || {};
    S.edit = !!o.edit;
    S.selectedGenres = Array.isArray(o.genres) ? o.genres.slice() : [];
    S.selectedLangs = Array.isArray(o.langs) ? o.langs.slice() : [];
    S.selectedArtists = Array.isArray(o.artists) ? o.artists.slice() : [];
    if (!o.edit) {
      var draft = loadDraft();
      if (draft && draft.genres && draft.genres.length) { S.selectedGenres = draft.genres.slice(); S.selectedLangs = draft.langs || []; S.selectedArtists = draft.artists || []; }
    }
    S.search = ''; S.busy = false; S.step = 1;
    var r = mountRoot();
    r.innerHTML = screen1Html();
    r.classList.add('on');
    document.documentElement.classList.add('ob-open');
    return true;
  }
  function completedFor(u) {
    if (!u) return false;
    if (u.onboardingCompleted === true) return true;
    if (u.onboardingCompleted === false) return false;
    /* field missing (older account): treat as existing user if they already have local usage, else new */
    var key = STORE_KEY + accountKey();
    try { var d = JSON.parse(localStorage.getItem(key) || 'null'); if (d && d.done) return true; if (d && d.genres && d.genres.length) return false; } catch (e) {}
    try { if (L.hist && L.hist().length) return true; } catch (e) {}
    try { if (L.playlistsAll && L.playlistsAll().length) return true; } catch (e) {}
    return false;
  }
  function maybeStart(u) {
    if (isPreview()) return false;
    if (!u) { try { u = MoetifyAuth.user && MoetifyAuth.user(); } catch (e) {} }
    if (!u) return false;
    if (completedFor(u)) {
      /* migrate existing accounts silently so the gate never re-opens */
      if (u.onboardingCompleted === undefined) { try { MoetifyAuth.saveUser({ onboardingCompleted: true }); } catch (e) {} }
      return false;
    }
    if (S.root && S.root.classList.contains('on')) return false;
    var draft = loadDraft();
    start({ genres: (u.preferredGenres || (draft && draft.genres) || []), langs: (u.preferredLanguages || (draft && draft.langs) || []), artists: (u.favoriteArtists || (draft && draft.artists) || []) });
    return true;
  }
  function scheduleGate() {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      if (tries > 40) { clearInterval(iv); return; }
      if (isPreview()) { clearInterval(iv); return; }
      if (window.MoetifyAuth && MoetifyAuth.isSignedIn && MoetifyAuth.isSignedIn() && MoetifyAuth.user && MoetifyAuth.user()) {
        clearInterval(iv);
        var gateOpen = document.querySelector('#auth-gate.on');
        if (gateOpen) return;
        setTimeout(function () { maybeStart(); }, 900);
      }
    }, 300);
  }

  /* ── Home personalization helper ─────────────────────────────────── */
  var homeCacheKey = 'moetify.ob.home.v1';
  function homePrefs() {
    var g = [], a = [];
    try { g = L.pref('preferredGenres') || []; a = L.pref('favoriteArtists') || []; } catch (e) {}
    if ((!g || !g.length) || (!a || !a.length)) {
      try { var u = MoetifyAuth.user && MoetifyAuth.user(); if (u) { g = g && g.length ? g : (u.preferredGenres || []); a = a && a.length ? a : (u.favoriteArtists || []); } } catch (e) {}
    }
    if ((!g || !g.length) || (!a || !a.length)) { try { var p = MusicTasteProfile.getProfile(); g = g && g.length ? g : (p.seedGenres.length ? p.seedGenres : p.favoriteGenres); a = a && a.length ? a : (p.seedArtists.length ? p.seedArtists : p.topArtists); } catch (e) {} }
    return { genres: (g || []).filter(Boolean), artists: (a || []).filter(Boolean) };
  }
  function escAttr(s) { return esc(s); }
  async function searchList(q) {
    try {
      var d = await API.get('/api/search', { q: q, scope: 'songs', limit: 10 }, { timeout: 12000 });
      return ((d && (d.tracks || d.results || d.songs)) || []).filter(function (t) { return t && t.video_id && t.title; }).slice(0, 10);
    } catch (e) { return []; }
  }
  async function buildHomePersonal(opts) {
    var p = homePrefs();
    if (!p.genres.length && !p.artists.length) return null;
    var topArtist = p.artists[0] || '', secondArtist = p.artists[1] || '', topGenre = p.genres[0] || '', secondGenre = p.genres[1] || '';
    /* v3.1.5: two searches only - fast first Home paint on-device. */
    var jobs = [];
    jobs.push(searchList(topArtist || topGenre));
    jobs.push(searchList(labelOf(topGenre) + ' hits'));
    var res = await Promise.all(jobs);
    var dedupe = function (list) { var seen = {}, out = []; list.forEach(function (t) { if (t && !seen[t.video_id]) { seen[t.video_id] = 1; out.push(t); } }); return out; };
    var mix = dedupe(res[0].slice(0, 6).concat(res[1] ? res[1].slice(0, 6) : []));
    var byArtist = res[0].filter(function (t) { return topArtist && String(t.artist || '').toLowerCase().indexOf(topArtist.toLowerCase().split(' ')[0]) >= 0; });
    if (!byArtist.length) byArtist = res[0].slice(0, 8);
    var out = {
      at: Date.now(),
      mixTitle: 'Made For You' + (topGenre && secondGenre ? ' · ' + labelOf(topGenre) + ' + ' + labelOf(secondGenre) + ' Mix' : ''),
      mix: mix,
      artistTitle: topArtist ? 'Because you picked ' + topArtist : '',
      byArtist: byArtist.length ? byArtist : res[0],
      topTitle: topGenre ? 'Top in ' + labelOf(topGenre) : '',
      topGenreTracks: res[1] || [],
      secondTitle: secondGenre ? 'Top in ' + labelOf(secondGenre) : '',
      secondTracks: secondGenre ? (res[1] || []) : []
    };
    out.prefKey = (p.genres[0] || '') + '|' + (p.artists[0] || '');
    try { localStorage.setItem(homeCacheKey, JSON.stringify(out)); sessionStorage.setItem(homeCacheKey, JSON.stringify(out)); } catch (e) {}
    /* v3.1.6: first run seeds a real playable starter playlist from the picks */
    try {
      if (mix.length && window.L && (!L.playlistsAll || L.playlistsAll().length === 0)) {
        var plName = 'Made for you' + (topGenre ? ' · ' + labelOf(topGenre) : '');
        L.createPlaylist(plName, mix.slice(0, 20), { desc: 'Starter playlist built from your onboarding picks' });
        var plSlot = document.getElementById('home-pl-slot');
        if (plSlot && window.Views && Views.homePlaylistsHtml) plSlot.innerHTML = Views.homePlaylistsHtml();
      }
    } catch (e) {}
    return out;
  }
  function personalHtml(data) {
    if (!data) return '';
    function esc2(s) { return esc(s); }
    function rail(title, kick, list, key) {
      if (!list || !list.length) return '';
      var ctx = window.UI && UI.registerList ? UI.registerList(list, key, title) : '';
      var cards = list.slice(0, 12).map(function (t, i) {
        var thumb = t.thumbnail || (t.thumb) || '';
        var artist = t.artist || t.channel || '';
        var dur = (window.U && U.durSecOf) ? U.durSecOf(t) : (Number(t.duration_sec) || 0);
        return '<button class="card hp-card" type="button" data-ctx="' + esc(ctx) + '" data-i="' + i + '"><div class="art">' +
          (thumb ? '<img src="' + esc(window.U && U.artUrl ? U.artUrl(thumb, 300) : thumb) + '" alt="" loading="lazy" decoding="async" onerror="this.style.opacity=0">' : '<span class="art-ph"></span>') +
          '<span class="card-play">' + '▶' + '</span></div><b class="t ellip">' + esc2(t.title || 'Track') + '</b><small class="s ellip">' + esc2(artist) + '</small></button>';
      }).join('');
      return '<div class="sec" data-hp-rail="' + key + '">' + (window.Views && Views.secHead ? Views.secHead(kick, title) : '<div class="sec-head"><h2>' + esc2(title) + '</h2></div>') + '<div class="rail">' + cards + '</div></div>';
    }
    var h = '';
    h += '<div class="sec hp-ai"><button class="hp-vibe" type="button" data-act="open-ai"><span class="hp-vibe-ic">✦</span><span><b>Tuned to your picks</b><small>Tap to build a smart queue — no auto-play.</small></span></button></div>';
    h += rail(data.mixTitle || 'Made For You', 'FOR YOU', data.mix, 'hp-mix');
    if (data.artistTitle) h += rail(data.artistTitle, 'YOUR ARTIST', data.byArtist, 'hp-artist');
    if (data.topTitle) h += rail(data.topTitle, 'TOP PICKS', data.topGenreTracks, 'hp-genre');
    return h;
  }
  var homeSeq = 0;
  function mountHome(body, mix) {
    if (isPreview() && new URLSearchParams(location.search).get('onboard') !== '1') { /* preview still gets personalization if prefs exist */ }
    var slot = document.getElementById('home-personal-slot');
    if (!slot) return;
    var prefs = homePrefs();
    if (!prefs.genres.length && !prefs.artists.length) { slot.innerHTML = ''; return; }
    var seq = ++homeSeq;
    /* v3.2.7: personal rails persist across app opens (localStorage) and paint
       on the first frame; stale data refreshes quietly in the background. */
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(homeCacheKey) || 'null'); } catch (e) {}
    if (!cached || !cached.mix || !cached.mix.length) { try { cached = JSON.parse(sessionStorage.getItem(homeCacheKey) || 'null'); } catch (e) {} }
    var fresh = !!(cached && cached.mix && cached.mix.length && cached.prefKey === prefs.genres[0] + '|' + prefs.artists[0] && Date.now() - (cached.at || 0) < 30 * 60 * 1000);
    if (cached && cached.mix && cached.mix.length) {
      slot.innerHTML = personalHtml(cached);
      if (fresh) return;
    } else {
      slot.innerHTML = '<div class="sec"><div class="hp-skel" aria-label="Loading personalized picks"><i></i><i></i><i></i><i></i></div></div>';
    }
    /* v3.1.6: fill the personal rails immediately (cached data paints on first frame) */
    buildHomePersonal().then(function (data) {
      if (seq !== homeSeq || !document.getElementById('home-personal-slot')) return;
      var s2 = document.getElementById('home-personal-slot'); if (!s2) return;
      s2.innerHTML = personalHtml(data);
      try { var pl = document.getElementById('home-pl-slot'); if (pl && window.Views && Views.homePlaylistsHtml) pl.innerHTML = Views.homePlaylistsHtml(); } catch (e) {}
    }).catch(function () {
      var s2 = document.getElementById('home-personal-slot'); if (s2 && seq === homeSeq) s2.innerHTML = '';
    });
  }
  function personalizeHomeReload() {
    try { localStorage.removeItem(homeCacheKey); sessionStorage.removeItem(homeCacheKey); } catch (e) {}
    try { if (window.Views && Views.loadHome) Views.loadHome(true); } catch (e) {}
  }

  /* ── wiring ───────────────────────────────────────────────────────── */
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    if (t.closest('[data-onboard-taste]')) {
      e.preventDefault();
      var prefs = homePrefs();
      try { if (window.UI && UI.closeSheet) UI.closeSheet(); } catch (er) {}
      start({ edit: true, genres: prefs.genres, artists: prefs.artists, langs: (L.pref('preferredLanguages') || []) });
    }
  });
  function bootGate() {
    try {
      if (window.MoetifyAuth && MoetifyAuth.onChange) MoetifyAuth.onChange(function () { setTimeout(function () { maybeStart(); }, 400); });
    } catch (e) {}
    scheduleGate();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootGate); else bootGate();

  window.Onboarding = {
    start: start, maybeStart: maybeStart, completedFor: completedFor, close: closeRoot, fetchArtistThumb: fetchArtistThumb,
    seedArtistsData: seedArtistsData, GENRE_GROUPS: GENRE_GROUPS, LANGUAGES: LANGUAGES,
    artistsForGenres: artistsForGenres, filteredArtists: filteredArtists,
    get state() { return S; },
    homePrefs: homePrefs, buildHomePersonal: buildHomePersonal, personalHtml: personalHtml, mountHome: mountHome,
    personalizeHome: personalizeHomeReload
  };
})();
