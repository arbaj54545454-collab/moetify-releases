/* ═══════════════════════════════════════════════════════════════════
   MOETIFY v1.6 — in-app AI assistant (window.MoetifyAI)
   Music search + queue + playlists, general & artist Q&A (/api/wiki),
   Settings control in plain words, app navigation/scroll/playback,
   APK links for any published version, backup/ratings codes, username.
   No external LLM keys: runs on the on-device/engine routes.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const { esc, ico, artUrl, fmtCount } = U;

  const SUGS = [
    'Play Kesariya',
    "Who is Arijit Singh's wife?",
    'Give me APK version 1.5.3',
    'Turn off scroll shine',
    'Theme baby pinkish',
    'Export my backup code',
    'What is a black hole?',
    'Scroll down',
  ];

  const KB = [
    { r: /\b(how are you|how(?:'s| is) it going|how do you feel|what(?:'s| is) up|wassup|how have you been)\b/i,
      a: () => 'Running smooth and ready — all ears for a song, a question, or a setting tweak. What do you want to do?' },
    { r: /^(?:good ?night|bye|goodbye|see you|see ya|good ?bye)\b/i,
      a: () => 'Catch you later — I will keep the music warm. Say my name whenever you are back.' },
    { r: /\b(who are you|what are you|your name|are you (an? )?(ai|bot|robot|human)|moetify ai)\b/i,
      a: () => "I'm MOETIFY AI — the in-app assistant. Ask for songs, artists, moods or years and I'll start the best match in your mini player. Ask general questions or artist facts, tell me to change Settings, scroll the app, play/pause, or hand you any APK version link, a backup code or a ratings code." },
    { r: /\b(what can you do|what do you do|how (do|does) (you|this) work|^help$)\b/i,
      a: () => 'I can play any song or artist, answer general questions and artist facts (wife, age, born, children…), change Settings (theme, glow, video quality, Smooth / Extreme Bhikhari phone, toggles), scroll and navigate the app, hand you MOETIFY APK download links for any named version, export/import your backup code or ratings code, rate MOETIFY and add songs to playlists.' },
    { r: /\b(scroll\s+shine|shine|shiny|shimmer)\b/i,
      a: () => 'Say "turn off scroll shine" or "turn on scroll shine" and I flip it for you. Or open Settings → Appearance → Scroll shine — it applies instantly and is remembered. Shine is automatically off in Smooth / Extreme modes.' },
    { r: /\b(auto.?lock|screen (off|turns off|timeout|sleep|locks)|keep (the )?screen|display (off|sleep)|phone lock)\b/i,
      a: () => 'While MOETIFY is open and playing, the Android app keeps the screen awake so auto-lock cannot pause the song. That is built in — no setting needed.' },
    { r: /\b(screen.?off mode|black screen|gesture mode|pocket mode)\b/i,
      a: () => 'Screen-off mode turns the display black while playback keeps going, with swipe/tap gestures for play-pause, next, previous and volume. Open it from the Home feature tiles.' },
    { r: /\blyrics?\b/i,
      a: () => 'The Home hero shows three rolling lyric lines (previous, current, next) right below the video card whenever timed lyrics exist. Full synced lyrics live in Now Playing — tap the Lyrics button inside the player.' },
    { r: /\b(seek|scrub|mini ?player|progress bar|seek bar|song length|track length|drag the song)\b/i,
      a: () => 'Use the progress rail along the bottom of the mini player: press and drag anywhere on it to scrub, and it glows and widens while you drag. Tap anywhere else on the mini player to open Now Playing for full controls.' },
    { r: /\b(update|upgrade|new version|latest version|what.?s new|version|release)\b/i,
      a: () => 'Settings → Updates → "Check for updates" asks the release feed for the newest build, and MOETIFY checks on startup too. Ask me "give me APK version 2.0" (or any version) for a direct download link. You are on v' + ((window.Features && Features.currentVersion && Features.currentVersion()) || '2.1') + '.' },
    { r: /\b(download|offline|save (song|for offline))\b/i,
      a: () => 'Open the three-dot menu on any song row and tap Download. Saved songs show a tick on their artwork and live in Library → Downloads so they play without a connection.' },
    { r: /\b(equalizer|eq|bass|preamp|sound profile|louder|loudness|normalis|normaliz)\b/i,
      a: () => 'Settings → Sound opens the sound profile: 10-band EQ presets, Bass Boost, Preamp, loudness normalisation and the ambient mixer. Changes apply live to the song that is playing.' },
    { r: /\b(import|spotify|local playlist|new playlist|make.*playlist|create.*playlist)\b/i,
      a: () => 'Say "create playlist Chill" or "add Kesariya to playlist Chill" and I do it. You can also use Library → Playlists → New playlist, and the three-dot menu on any song to add it.' },
    { r: /\b(moods?|genres?|viral playlist|charts?|new releases?|trending playlists?)\b/i,
      a: () => 'The Discover tab has premium aligned mood & genre tiles up top, an "All moods" card that opens the complete searchable mood library, then charts, fresh releases, viral playlists and trending tracks.' },
    { r: /\b(world explorer|world tab|stations? by region|regional stations?)\b/i,
      a: () => 'World Explorer is the colourful card on Home and its own tab: live stations grouped by region. Tap a station to tune it, or switch the seed chips inside to steer the vibe.' },
    { r: /\b(glow mix|home screen|home tab|made for (you|your taste)|up next|queue card)\b/i,
      a: () => 'Home now has "Made for your taste 😋" built from the artists you actually play most, a compact Queue / Up Next card right below the hero lyrics (tap Open to manage the queue), and the Glow Mix card at the bottom.' },
    { r: /\b(crossfade|playback speed|speed control)\b/i,
      a: () => 'Settings → Playback has playback speed and crossfade. Drag the crossfade slider to blend the end of one song into the next.' },
    { r: /\b(login|log in|sign in|account|gmail|username|chat with friends|social)\b/i,
      a: () => 'Gmail / username sign-in and MOETIFY Social with friend chat are built in — sign in once and the app lands on Home. Say "open social" for the feed, "open inbox" for chats, or "open profile" for your page.' },
    { r: /\b(theme|dark mode|light mode|colou?r ?scheme|pink|rainbow|glass)\b/i,
      a: () => 'Say "theme baby pinkish", "theme dark red", "theme violet", "theme emerald", "theme light rainbow", "theme midnight sapphire", "theme aurora teal", "theme royal gold", "theme neon magenta", "theme titanium gloss" or "theme mono". Or open Settings → Appearance. Every corner takes the theme with no lag.' },
    { r: /\b(rate|rating|stars?)\b/i,
      a: () => 'Say "rate MOETIFY 9 stars" or open Settings → Rate MOETIFY, tap 1 to 10 stars and add an optional note to the owner. After you send it, the card fades away with a thank-you; your rating lands in the Admin Inbox.' },
    { r: /\b(backup|export|restore|import data)\b/i,
      a: () => 'Say "export my backup code" to get a copyable MOETIFY1 code, or "import backup MOETIFY1:…" to restore one. Settings → Backup also copies and imports backup codes.' },
    { r: /\b(thanks|thank you|thx|ty)\b/i,
      a: () => 'Anytime! Name another track or ask me anything.' },
  ];

  const GREET = /^(hi|hey|hello|yo|sup|oi|hola|namaste|good (morning|evening|afternoon))[!\s.,?]*$/i;
  const MUSIC_HINT = /\b(songs?|tracks?|music|hits?|tunes?|playlist|mix|vibes?|beats?|bhajan|qawwali|rap|pop|rock|jazz|classical|punjabi|hindi|bollywood|hollywood|tollywood|kollywood|tamil|telugu|malayalam|kannada|bengali|marathi|gujarati|bhojpuri|english|korean|k-pop|j-pop|spanish|latin|arabic|afro|country|edm|house|techno|dnb|dubstep|remix|mashup|cover|live|lofi|lo-fi|chill|party|romantic|sad|happy|workout|gym|focus|study|sleep|drive|road|travel|monsoon|rain|wedding|sangeet|retro|old|classic|90s|80s|70s|2000s|2010s|2026|2025|2024|trending|viral|latest|top|best)\b/i;

  const state = { msgs: [], busy: false, seq: 0 };
  let sheetApi = null, chatEl = null, inputEl = null;
  let lastScrollAt = 0;

  function trimQuote(s) { return String(s || '').trim().replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').trim(); }
  function cleanName(s) { return trimQuote(String(s || '').replace(/\b(the\s+)?(songs?|hits?|tracks?|music)\b\s*$/i, '').trim()); }
  function cleanSongQuery(s) { return trimQuote(String(s || '').replace(/^(?:the\s+)?(?:song|track|music)\s+/i, '').trim()); }
  function cap(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s; }
  function titleCase(s) { return String(s || '').replace(/\b[a-z]/g, (m) => m.toUpperCase()); }

  /* ── music intent from plain text ───────────────────────────── */
  function musicIntent(raw) {
    const q = String(raw || '').trim().replace(/[?!.]+$/g, '').trim();
    if (!q) return null;
    const low = q.toLowerCase();
    let m;
    m = low.match(/^(?:please\s+)?(?:play|put on|start|queue|bajao|chalao|sunao)\s+(.+)$/i);
    if (m) return { query: cleanSongQuery(m[1]), auto: true };
    m = q.match(/^(?:songs? (?:by|from|of)|best of|best songs? (?:by|from|of)|top songs? (?:by|from|of)|hits? of)\s+(.+)$/i);
    if (m) { const name = cleanName(m[1]); return { query: name + ' best songs', auto: true }; }
    m = q.match(/^(?:songs?\s+)?(?:like|similar to)\s+(.+)$/i);
    if (m) return { query: cleanSongQuery(m[1]) + ' songs', auto: true };
    if (/\b(trending|what'?s hot|hot songs|top charts?|chart toppers?)\b/i.test(low)) return { query: 'trending songs 2026', auto: true };
    if (/\bviral\b/i.test(low)) {
      if (/\bpunjabi\b/i.test(low)) return { query: 'viral punjabi songs 2026', auto: true };
      if (/\b(hindi|bollywood|indian|desi)\b/i.test(low)) return { query: 'viral bollywood songs 2026', auto: true };
      if (/\b(english|hollywood|western|pop|billboard|american|uk)\b/i.test(low)) return { query: 'viral english songs 2026', auto: true };
      return { query: 'viral songs 2026', auto: true };
    }
    if (/\b(latest|new releases?|new songs?|fresh)\b/i.test(low) && MUSIC_HINT.test(low)) {
      if (/\b(hindi|bollywood|indian)\b/i.test(low)) return { query: 'new bollywood songs 2026', auto: true };
      if (/\b(english|hollywood|western|pop)\b/i.test(low)) return { query: 'new english songs 2026', auto: true };
      return { query: 'new songs 2026', auto: true };
    }
    if (/\b(play|chalao|bajao|sunao)\b/i.test(low) && !/\b(playlist|list)\b/i.test(low)) {
      const idx = low.search(/\b(play|chalao|bajao|sunao)\b/i);
      const rest = cleanSongQuery(q.slice(idx).replace(/^(?:play|chalao|bajao|sunao)\s+/i, ''));
      if (rest) return { query: rest, auto: true };
    }
    if (MUSIC_HINT.test(low) && !/^(who|what|when|where|why|how|is|are|was|were|do|does|did|can|could|should|would|tell|explain|define)\b/i.test(low)) {
      let query = q;
      if (!/\b(songs?|tracks?|music|hits?|playlist|mix|vibes?)\b/i.test(low)) query = q + ' songs';
      return { query, auto: true };
    }
    return null;
  }

  async function searchTracks(query, limit) {
    const d = await API.get('/api/search', { q: query, scope: 'songs', limit: limit || 12 }, { timeout: 32000 });
    const list = Array.isArray(d && d.tracks) ? d.tracks : (Array.isArray(d) ? d : []);
    return list.filter((t) => t && t.video_id && t.title).slice(0, 8);
  }
  function registerAndMaybePlay(tracks, index, auto) {
    const ctx = UI.registerList(tracks, 'ai' + (++state.seq));
    let active = -1;
    if (auto) { try { Actions.playCtx(ctx, index || 0); active = index || 0; } catch (e) {} }
    return { ctx, active };
  }

  /* ── APK links for any named version ────────────────────────── */
  const REL_BASE = 'https://raw.githubusercontent.com/arbaj54545454-collab/moetify-releases/main';
  let latestRel = { at: 0, data: null };
  async function latestRelease(force) {
    if (!force && latestRel.data && Date.now() - latestRel.at < 10 * 60 * 1000) return latestRel.data;
    try {
      const r = await fetch(REL_BASE + '/latest.json?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        if (j && j.version) {
          latestRel = { at: Date.now(), data: { version: String(j.version), apk: String(j.apk || ''), notes: j.notes || [], code: j.versionCode || 0, published: j.published || '', size: Number(j.size) || 0 } };
          return latestRel.data;
        }
      }
    } catch (e) {}
    return latestRel.data || { version: '', apk: '', notes: [] };
  }
  async function handleApk(q) {
    const low = q.toLowerCase();
    if (!/\b(apk|android app|installer|download (?:the )?(?:app|build|update|version)|latest (?:apk|build|version))\b/.test(low)) return null;
    const vm = q.match(/\b(?:version|build|apk|v)\s*(\d+\.\d+(?:\.\d+)?)\b/i) || q.match(/\b(\d+\.\d+\.\d+)\b/);
    const cur = (window.Features && Features.currentVersion && Features.currentVersion()) || '3.3.3';
    if (vm) {
      const ver = vm[1];
      let url = REL_BASE + '/downloads/MOETIFY-' + encodeURIComponent(ver) + '.apk';
      let exists = true;
      try {
        const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
        exists = r.ok;
      } catch (e) { exists = true; }
      if (!exists) {
        const latest = await latestRelease(true);
        if (latest && latest.version && latest.version === ver && latest.apk) url = latest.apk;
        else return {
          text: `MOETIFY ${ver} isn't published in the release channel yet. Latest published build is ${latest && latest.version ? 'v' + latest.version : 'v' + cur}. Here is that link instead — name another published version any time.`,
          actions: latest && latest.apk ? [{ label: 'Download MOETIFY ' + latest.version + '.apk', url: latest.apk }] : [],
        };
      }
      return {
        text: `MOETIFY ${ver} APK — direct link below. Tap Download or Copy link, open it in Chrome, and install over your current build.`,
        actions: [{ label: 'Download MOETIFY ' + ver + '.apk', url }, { label: 'Copy link', copy: url }],
      };
    }
    const latest = await latestRelease(false);
    const ver = (latest && latest.version) || cur;
    const url = (latest && latest.apk) || (REL_BASE + '/downloads/MOETIFY-' + ver + '.apk');
    const notes = latest && latest.notes && latest.notes.length ? ' Latest notes: ' + cap(latest.notes[0], 180) : '';
    return {
      text: `Latest MOETIFY build is v${ver} (you're on v${cur}).${notes}`,
      actions: [{ label: 'Download MOETIFY ' + ver + '.apk', url }, { label: 'Copy link', copy: url }],
    };
  }

  /* ── Settings in plain language ─────────────────────────────── */
  const FEATURE_WORDS = [
    [/scroll\s*shine|\bshine\b/i, 'shine', 'Scroll shine'],
    [/motion\s*(?:&|and|\+)?\s*shine|motion\b/i, 'motion', 'Motion & shine'],
    [/haptic(?:s| feedback)?/i, 'haptics', 'Haptic ticks'],
    [/data\s*saver|saver mode/i, 'dataSaver', 'Data saver'],
    [/always[\s-]*(?:on\s*)?video/i, 'alwaysVideo', 'Always-on video'],
    [/normalis|normaliz|\bvolume normal/i, 'normalize', 'Loudness normalisation'],
    [/auto.?pause|pause when (?:headphones|headset|buds)/i, 'autoPauseHeadset', 'Pause on headset disconnect'],
    [/auto.?resume|resume when (?:headphones|headset|buds)/i, 'autoResumeHeadset', 'Resume on reconnect'],
    [/battery saver/i, 'batterySaver', 'Battery saver'],
    [/hi[\s-]*res|external dac/i, 'hiRes', 'Hi-Res / DAC output'],
    [/radio autoplay|autoplay radio|auto.?radio/i, 'radioOn', 'Autoplay radio'],
    [/palette fx|ambient palette/i, 'paletteFx', 'Palette FX'],
  ];
  function handleSettings(q) {
    const low = q.toLowerCase().trim();
    const wantsPerf = /\b(smooth|extreme|bhikhari|performance|optimis|optimiz|laggy|lag|lagging|slow|faster|speed up|butter|smoothness|stutter|freez(?:e|es|ing)|boost)\b/.test(low) && (/\b(make|turn|switch|set|enable|disable|put|fix|give|get|app|phone|device|mode|please|on|off|it|my|the)\b/.test(low) || /\b(laggy|lag|smooth|extreme|bhikhari|faster|speed up|stutter|freez(?:e|es|ing))\b/.test(low));
    const wantsTheme = /\b(theme|colou?r|pinkish|baby pink|dark red|glass(?:y)? black|rainbow|violet|purple|emerald|sapphire|aurora|teal|gold|neon|magenta|titanium|chrome)\b/.test(low) && /\b(theme|make|set|switch|change|use|turn|apply)\b/.test(low);
    const wantsGlow = /\bglow\b/.test(low);
    const wantsQuality = /\b(quality|1080p|720p|480p|360p|4k|2160p)\b/.test(low) && /\b(set|change|switch|use|make|quality|to)\b/.test(low);
    const isToggle = /\b(turn|switch|set|put|enable|disable|toggle)\b/.test(low) || /\b(on|off)\b/.test(low);
    if (!wantsPerf && !wantsTheme && !wantsGlow && !wantsQuality && !isToggle) return null;

    /* performance modes */
    if (wantsPerf) {
      const positive = /\b(on|enable|enabled|start|activate|make|fix|give|boost|faster|speed up|smooth|optimis|optimiz|butter|smoothness|reduce lag|less lag|stop lag)\b/.test(low);
      const negative = /\b(off|disable|disabled|stop|normal|full performance|revert|undo)\b/.test(low);
      const laggy = /\b(laggy|lag|slow|stutter|freez(?:e|es|ing)|not smooth)\b/.test(low);
      const on = negative ? false : (positive || laggy ? true : false);
      if (/\bextreme\b|\bbhikhari\b/.test(low)) {
        V160.control('extreme', on);
        if (on) { try { V160.control('smooth', false); } catch (e) {} }
        return { text: on ? 'Extreme Bhikhari phone is ON — bare-minimum resources, no glow or shine, shorter animations. Video playback and quality are untouched in v2.0; only Data Saver affects video.' : 'Extreme Bhikhari phone is OFF. Full effects are back.' };
      }
      if (/\bsmooth\b/.test(low) || laggy || /\b(faster|speed up|butter|smoothness|optimis|optimiz|performance|boost)\b/.test(low)) {
        if (!on && /\b(normal|full performance|revert|undo)\b/.test(low)) {
          V160.control('smooth', false); V160.control('extreme', false);
          return { text: 'Performance modes are OFF — full effects and motion are back.' };
        }
        V160.control('smooth', on);
        if (on) { try { V160.control('extreme', false); } catch (e) {} }
        return { text: on ? 'Done — Smooth mode is ON. I lightened the glass blur, calmed motion, switched off scroll shine and touch effects, and lowered animation load so the whole app scrolls and opens faster. Music and every feature still work.' : 'Smooth mode is OFF. Full visual effects are back.' };
      }
    }
    /* glow */
    const gm = low.match(/\bglow(?:\s+intensity)?\s*(?:to|at|=)?\s*(full|soft|off|low|medium)\b/) || low.match(/\b(full|soft|off)\s+glow\b/);
    if (gm) {
      let g = gm[1]; if (g === 'low' || g === 'medium') g = 'soft';
      V160.control('glow', g);
      return { text: `Glow intensity set to ${titleCase(g)}.` };
    }
    /* theme */
    if (wantsTheme) {
      let term = '';
      let tm = low.match(/\b(?:make (?:it|the app|moetify)|use|switch to|change to|apply)\s+(?:the\s+)?(.+?)(?:\s+theme)?\s*$/i);
      if (tm) term = tm[1].trim();
      tm = low.match(/\btheme\s*(?:to|=|:)?\s*(.+)$/i);
      if (tm) term = tm[1].trim();
      if (!term && /\b(mono|graphite|default)\b/.test(low)) term = 'mono';
      if (!term && /rainbow/.test(low)) term = 'rainbow';
      if (!term && /(baby )?pink|rose/.test(low)) term = 'rose';
      if (!term && /dark red|crimson|blood red/.test(low)) term = 'crimson';
      if (!term && /violet|purple/.test(low)) term = 'violet';
      if (!term && /emerald|green/.test(low)) term = 'emerald';
      const applied = term ? V160.control('theme', term) : false;
      if (applied) return { text: `Theme switched to ${applied}. Every corner of MOETIFY follows it.` };
      return { text: 'I know these themes: Monochrome, Baby Pinkish, Dark Red, Premium Violet, Emerald, Light Rainbow, Midnight Sapphire, Aurora Teal, Royal Gold, Neon Magenta and Titanium Gloss. Say "theme baby pinkish" for example.' };
    }
    /* video quality */
    if (wantsQuality) {
      const qm = low.match(/\b(2160p?|4k|1080p?|720p?|480p?|360p?)\b/);
      if (qm) {
        const v = qm[1] === '4k' ? '2160' : qm[1].replace(/p$/, '');
        V160.control('quality', v);
        return { text: `Video quality cap set to ${v === '2160' ? '4K (capped at 1080p to keep phones cool)' : v + 'p'}. Playback starts low for a smooth first frame, then climbs to the cap.` };
      }
    }
    /* on/off feature switches */
    if (isToggle) {
      const neg = /\b(off|disable|disabled|stop|hide|remove)\b/.test(low);
      const pos = /\b(on|enable|enabled|start|show|activate)\b/.test(low);
      if (!neg && !pos) return null;
      const val = neg ? false : true;
      for (const [re, key, label] of FEATURE_WORDS) {
        if (!re.test(low)) continue;
        const r = V160.control(key, val);
        if (r === false && key !== 'shine' && key !== 'haptics' && key !== 'touchFx' && key !== 'motion' && key !== 'dataSaver' && key !== 'alwaysVideo') return { text: `I couldn't change ${label} right now.` };
        return { text: `${label} is now ${val ? 'ON' : 'OFF'}.` };
      }
      if (/\b(extreme|bhikhari)\b/.test(low)) { V160.control('extreme', val); return { text: `Extreme Bhikhari phone is ${val ? 'ON' : 'OFF'}.` }; }
      if (/\bsmooth\b/.test(low)) { V160.control('smooth', val); return { text: `Smooth mode is ${val ? 'ON' : 'OFF'}.` }; }
    }
    return null;
  }

  /* ── backup / ratings codes ─────────────────────────────────── */
  function handleBackup(q) {
    const low = q.toLowerCase();
    const raw = q.match(/MOETIFY[AR]1:[A-Za-z0-9+/=_-]+/);
    if (raw) {
      const code = raw[0];
      try {
        if (/^MOETIFYR1:/i.test(code)) {
          const n = V160.importRatingsCode(code);
          return { text: n ? `Imported ${n} rating${n === 1 ? '' : 's'} into your Ratings inbox.` : 'No new ratings in that code — all of them were already in your inbox.' };
        }
        V160.importCode(code);
        return { text: 'Backup imported — preferences, favourites, playlists, history and saved albums are restored. Let me know if you want a fresh copy.' };
      } catch (e) { return { text: "That code didn't decode. Check that the whole MOETIFY1:… string was pasted and try again." }; }
    }
    const wantsImport = /\b(import|restore|paste|load)\b/.test(low) && /\b(backup|code|data|ratings?)\b/.test(low);
    if (wantsImport) {
      if (/\bratings?\b/.test(low)) return { text: 'Paste a MOETIFYR1:… ratings code in the box and send it — I import every rating from the inbox.' };
      return { text: 'Paste a MOETIFY1:… backup code in the box and send it — I restore prefs, favourites, playlists, history and saved items from it.' };
    }
    const wantsExport = /\b(export|give|send|share|show|copy|get|generate|create|make|what(?:'s| is)|my)\b/.test(low) && /\b(backup|ratings?)\b/.test(low);
    if (wantsExport) {
      if (/\bratings?\b/.test(low)) {
        const code = V160.ratingsCode();
        return { text: 'Your MOETIFY ratings code is below — paste it on another device to bring the Ratings inbox across.', code: code, codeLang: 'MOETIFYR1' };
      }
      const code = V160.exportCode();
      return { text: 'Your MOETIFY backup code is below. Paste it anywhere to move your prefs, favourites, playlists, history and saved items — or import it on another device.', code: code, codeLang: 'MOETIFY1' };
    }
    return null;
  }

  /* ── navigation, scroll, playback, library commands ─────────── */
  function scrollViewport(delta, smooth) {
    const vp = document.getElementById('viewport');
    if (!vp) return false;
    const max = Math.max(0, vp.scrollHeight - vp.clientHeight);
    const top = Math.max(0, Math.min(max, Math.round(vp.scrollTop + delta)));
    vp.scrollTop = top;
    try {
      if (smooth !== false) vp.scrollTo({ top, behavior: 'smooth' });
      else vp.scrollTop = top;
    } catch (e) {}
    return true;
  }
  function openTab(tab) {
    try { if (window.App && App.goto) App.goto(tab); } catch (e) {}
  }
  function closeOverlays() {
    try { if (sheetApi && sheetApi.close) sheetApi.close(); } catch (e) {}
    try { if (window.UI && UI.closeSheet) UI.closeSheet(); } catch (e) {}
    try { if (window.PlayerUI && !PlayerUI.npOpen && PlayerUI.closeNp) { /* noop */ } } catch (e) {}
  }
  function handleCommands(q) {
    const low = q.toLowerCase().trim();

    /* username */
    let m = q.match(/^(?:call me|my name is|i am|i'm)\s+(.+)$/i) || q.match(/\b(?:set|change|update)\s+(?:my\s+)?(?:username|name)\s+(?:to\s+)?(.+)$/i);
    if (m) {
      const name = V160.setUsername(m[1].replace(/\s+(?:please|now)$/i, '').trim());
      if (name) return { text: `Got it — ${name}. Home will greet you by that name from now on.` };
    }

    /* rating: "rate MOETIFY 9 stars" / "rate 8" / "give 10 out of 10" (v2.8: 1-10 scale) */
    m = low.match(/\b(?:rate(?:\s+moetify)?|give(?:\s+moetify)?|i(?:'d| would)?\s+give(?:\s+(?:it|moetify))?)\s*(?:a\s+|it\s+)?(?:(\d{1,2})\s*(?:stars?|\/10|out of 10)?|(one|two|three|four|five|six|seven|eight|nine|ten)\s*stars?)\b/) || low.match(/^(\d{1,2})\s*(?:stars?|\/10)$/);
    if (m) {
      const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      let n = Number(m[1]) || words[m[2]] || 0;
      if (n >= 1 && n <= 10) {
        try { L.rate(n); } catch (e) {}
        try { if (V160.refreshInboxRow) V160.refreshInboxRow(document); } catch (e) {}
        return { text: `Thank you — your ${n}/10 rating is saved and folded into the Ratings inbox. Rate again from Settings any time.` };
      }
    }

    /* add song to playlist */
    m = q.match(/^add\s+(.+?)\s+to\s+(?:my\s+)?playlist\s+(.+)$/i);
    if (m) {
      const songQ = cleanSongQuery(m[1]), plName = m[2].replace(/\s*[?!.]+$/, '').trim();
      return (async () => {
        let tracks = [];
        try { tracks = await searchTracks(songQ, 6); } catch (e) {}
        if (!tracks.length) return { text: `I couldn't find "${songQ}" to add. Try the full song name.` };
        const all = L.playlistsAll();
        let p = all.find((x) => String(x.name).toLowerCase() === plName.toLowerCase()) || all.find((x) => String(x.name).toLowerCase().indexOf(plName.toLowerCase()) >= 0);
        if (!p) p = L.createPlaylist(plName, []);
        const t = tracks[0];
        let added = false;
        try { added = L.addToPlaylist(p.id, t); } catch (e) {}
        return { text: added === false ? `"${t.title}" is already in "${p.name}".` : `Added "${t.title}" by ${t.artist || 'Unknown'} to playlist "${p.name}".`, tracks, ctx: UI.registerList(tracks, 'ai' + (++state.seq)), active: -1 };
      })();
    }

    /* create playlist */
    m = q.match(/^(?:create|make|start|new|add)\s+(?:a\s+)?(?:new\s+)?playlist(?:\s+(?:called|named|as))?\s*(.*)$/i);
    if (m) {
      const name = trimQuote(m[1]) || 'My playlist';
      let p = null;
      try { p = L.createPlaylist(name, []); } catch (e) {}
      if (p) {
        const pid = p.id, pname = p.name;
        try {
          if (window.MoetifyMix && typeof MoetifyMix.fillPlaylist === 'function') {
            setTimeout(() => {
              MoetifyMix.fillPlaylist(pid).then((n) => {
                try { if (window.Views && Views.refreshLibrary) Views.refreshLibrary(); } catch (e) {}
                if (n) { try { UI.toast(`AI added ${n} songs to "${pname}"`, 'sparkle'); } catch (e) {} }
              }).catch(() => {});
            }, 200);
          }
          if (window.Views && Views.refreshLibrary) Views.refreshLibrary();
        } catch (e) {}
        return { text: `Playlist "${pname}" created. AI is filling it with matching songs now — you can still add more by saying "add <song> to playlist ${pname}".` };
      }
    }

    /* add song to queue / play next */
    m = q.match(/^(?:add|queue|put)\s+(.+?)\s+(?:to|in|on)\s+(?:the\s+)?(?:queue|up next)$/i) || q.match(/^play\s+(.+?)\s+next$/i);
    if (m) {
      const songQ = cleanSongQuery(m[1]);
      return (async () => {
        let tracks = [];
        try { tracks = await searchTracks(songQ, 4); } catch (e) {}
        if (!tracks.length) return { text: `I couldn't find "${songQ}" to queue.` };
        const t = tracks[0];
        let ok = false;
        try { ok = /next$/i.test(low) ? (Player.playNext(t), true) : Player.addToQueue(t); } catch (e) {}
        return { text: ok ? `Queued "${t.title}"${t.artist ? ' by ' + t.artist : ''}${/next$/i.test(low) ? ' to play next' : ''}.` : `"${t.title}" is already in the queue.` };
      })();
    }

    /* playback controls */
    if (/^(?:pause|pause (?:the )?(?:music|song|playback|it))$/.test(low) || /\bpause (?:the )?(?:music|song|playback)\b/.test(low)) {
      try { if (Player.playing) Player.pause(); } catch (e) {}
      return { text: 'Paused. Say "resume" or "play" when you want it back.' };
    }
    if (/^(?:resume|continue|unpause|play|play music|resume (?:the )?(?:music|song))$/.test(low)) {
      try { if (window.Player && Player.current && !Player.playing) Player.play(); } catch (e) {}
      return { text: Player.current ? `Playing "${Player.current.title}".` : 'Nothing is loaded yet — name a song and I start it.' };
    }
    if (/\b(toggle|play or pause|play\/pause)\b/.test(low)) { try { Player.toggle(); } catch (e) {} return { text: Player.playing ? 'Paused.' : 'Playing.' }; }
    if (/^(?:next|next song|next track|skip|skip (?:this|song|track)|change (?:the )?song)$/.test(low) || /\b(play|skip to) (?:the )?next (?:song|track)\b/.test(low)) {
      try { Player.next(); } catch (e) {}
      return { text: 'Skipping to the next track.' };
    }
    if (/^(?:previous|previous song|previous track|prev|go back a (?:song|track)|last song)$/.test(low) || /\b(play|go to) (?:the )?(?:previous|last) (?:song|track)\b/.test(low)) {
      try { Player.prev(); } catch (e) {}
      return { text: 'Going back to the previous track.' };
    }
    if (/\b(what(?:'s| is) playing|what song is this|current song|now playing)\b/.test(low)) {
      const c = Player.current;
      return { text: c ? `"${c.title}" by ${c.artist || 'Unknown'} — ${Player.playing ? 'playing' : 'paused'} at ${U.fmtTime(Player.pos || 0)} / ${U.fmtTime(Player.dur || c.duration_sec || 0)}.` : 'Nothing is playing right now. Name a song and I start it.' };
    }
    if (/\b(like|favourite|favorite|love) (?:this|current|the) ?(?:song|track)?$/.test(low) || /^(?:like|favorite|favourite) (?:it|this)$/.test(low)) {
      const c = Player.current; if (!c) return { text: 'Nothing is playing yet.' };
      try { if (!L.isFav(c.video_id)) L.toggleFav(c); } catch (e) {}
      return { text: `Liked "${c.title}" — it's saved in Library → Liked.` };
    }
    if (/\bunlike\b/.test(low)) {
      const c = Player.current; if (!c) return { text: 'Nothing is playing yet.' };
      try { if (L.isFav(c.video_id)) L.toggleFav(c); } catch (e) {}
      return { text: `Removed "${c.title}" from Liked.` };
    }
    if (/\b(shuffle|shuffle (?:the )?(?:queue|playback|songs))\b/.test(low) && !/\b(open|show)\b/.test(low)) {
      try { Player.toggleShuffle(); } catch (e) {}
      return { text: `Shuffle is ${Player.shuffle ? 'ON' : 'OFF'}.` };
    }
    if (/\brepeat\b/.test(low) && !/\b(open|show|mode)\b/.test(low)) {
      try { Player.setRepeat(Player.repeat === 'off' ? 'all' : Player.repeat === 'all' ? 'one' : 'off'); } catch (e) {}
      return { text: `Repeat set to ${Player.repeat}.` };
    }
    if (/\b(volume|louder|quieter|turn it (?:up|down)|mute|unmute)\b/.test(low)) {
      const cur = Math.round((Number(Player.volume) || 1) * 100);
      m = low.match(/\b(?:volume|set volume)\s*(?:to)?\s*(\d{1,3})\s*%?/) || low.match(/\b(\d{1,3})\s*%/);
      if (m) { const v = Math.max(0, Math.min(100, Number(m[1]))); try { Player.setVolume(v / 100); } catch (e) {} return { text: `Volume set to ${v}%.` }; }
      if (/unmute/.test(low)) { try { Player.setVolume(cur ? cur / 100 : 0.8); } catch (e) {} return { text: 'Unmuted.' }; }
      if (/mute/.test(low)) { try { Player.setVolume(0); } catch (e) {} return { text: 'Muted.' }; }
      if (/up|louder/.test(low)) { const v = Math.min(100, cur + 10); try { Player.setVolume(v / 100); } catch (e) {} return { text: `Volume up to ${v}%.` }; }
      if (/down|quieter/.test(low)) { const v = Math.max(0, cur - 10); try { Player.setVolume(v / 100); } catch (e) {} return { text: `Volume down to ${v}%.` }; }
    }

    /* lyrics + now playing + queue */
    if (/\b(open|show|view|pull up|display)\b.*\b(now playing|player|full player)\b/.test(low)) {
      try { if (window.PlayerUI && PlayerUI.openNp) PlayerUI.openNp(); } catch (e) {}
      return { text: 'Now Playing is open.' };
    }
    if (/\blyrics?\b/.test(low) && /\b(show|open|view|display|see|full)\b/.test(low)) {
      try { if (window.PlayerUI && PlayerUI.openNp) PlayerUI.openNp(); } catch (e) {}
      setTimeout(() => { try { const np = document.querySelector('.np.open'); if (np && !np.classList.contains('lyrics-mode') && PlayerUI.toggleLyrics) PlayerUI.toggleLyrics(); } catch (e) {} }, 650);
      return { text: 'Opening the full synced lyrics in Now Playing.' };
    }
    if (/\b(open|show|manage|edit)\b.*\b(queue|up next)\b/.test(low)) {
      setTimeout(() => { try { Sheets.queue(); } catch (e) {} }, 200);
      return { text: 'Queue / Up Next is opening — reorder, play or remove any track.' };
    }

    /* tabs */
    const navMap = [['settings|preferences', 'settings'], ['discover', 'discover'], ['world(?: explorer)?', 'world'], ['search', 'search'], ['library', 'library'], ['home', 'home']];
    if (/\b(open|go to|go|switch to|show|take me to|navigate to)\b/.test(low)) {
      if (/\bsettings?\b/.test(low)) { setTimeout(() => { try { Sheets.settings(); } catch (e) {} }, 200); return { text: 'Settings is opening.' }; }
      if (/\b(ai assistant|assistant|moetify ai)\b/.test(low)) { setTimeout(open, 200); return { text: 'Here I am.' }; }
      for (const [re, tab] of navMap) {
        if (new RegExp('\\b(?:open|go to|switch to|show|take me to|navigate to)\\s+(?:the\\s+)?(?:' + re + ')(?:\\s+tab)?\\b', 'i').test(low)) {
          closeOverlays();
          setTimeout(() => openTab(tab), 160);
          return { text: `Opening the ${titleCase(tab)} tab.` };
        }
      }
      if (/\b(backup|restore)\b/.test(low)) { setTimeout(() => { try { Sheets.backup(); } catch (e) {} }, 180); return { text: 'Backup & Restore is opening.' }; }
      if (/\bsound|equalizer|equaliser|eq\b/.test(low)) { setTimeout(() => { try { Sheets.sound(); } catch (e) {} }, 180); return { text: 'Sound settings are opening.' }; }
    }
    if (/^(?:go )?back$/.test(low)) {
      try { if (window.Views && document.querySelector('.detail-view.open')) { Views.dismissDetail(); return { text: 'Back.' }; } } catch (e) {}
      try { history.back(); } catch (e) {}
      return { text: 'Back.' };
    }

    /* scrolling */
    if (/\b(scroll|page)\s+(?:down|a bit down)\b/.test(low) || /\bscroll down\b/.test(low)) {
      scrollViewport(Math.round(window.innerHeight * 0.72));
      return { text: 'Scrolled down.' };
    }
    if (/\b(scroll|page)\s+(?:up|a bit up)\b/.test(low) || /\bscroll up\b/.test(low)) {
      scrollViewport(-Math.round(window.innerHeight * 0.72));
      return { text: 'Scrolled up.' };
    }
    if (/\b(scroll|go|jump|back)?\s*to (?:the )?top\b/.test(low) || /^top$/.test(low)) { scrollViewport(-1e7); return { text: 'Back at the top.' }; }
    if (/\b(scroll|jump|go)?\s*to (?:the )?bottom\b/.test(low)) { scrollViewport(1e7); return { text: 'Jumped to the bottom.' }; }
    if (/\bscroll\b/.test(low)) { scrollViewport(Math.round(window.innerHeight * 0.6)); return { text: 'Scrolled.' }; }

    return null;
  }

  /* ── general knowledge + artist facts via Wikipedia ─────────── */
  function relationOf(q) {
    const rels = [['wife', /\bwife\b/i], ['husband', /\bhusband\b/i], ['age', /\b(?:age|how old|birthday|born|birth date|date of birth)\b/i], ['children', /\b(?:children|kids|son|daughter|family)\b/i], ['girlfriend', /\b(?:girlfriend|dating|partner|relationship)\b/i], ['net worth', /\bnet worth\b/i], ['height', /\bheight\b/i], ['real name', /\b(?:real name|full name|born as)\b/i], ['religion', /\b(?:religion|caste)\b/i], ['education', /\b(?:education|college|school|degree)\b/i], ['awards', /\b(?:awards?|achievements?)\b/i]];
    for (const [name, re] of rels) if (re.test(q)) return name;
    return '';
  }
  function subjectFrom(q) {
    let s = String(q || '').trim().replace(/[?!.]+$/g, '');
    s = s.replace(/^(?:who\s+is|who's|who\s+was|tell\s+me\s+about|what\s+about|about|give\s+me\s+(?:info|information|facts|details)\s+(?:about|on)|what\s+(?:is|are)|where\s+(?:is|was)|when\s+(?:is|was|did))\s+/i, '');
    s = s.replace(/['\u2019]s\s+(?:wife|husband|age|birthday|birth|children|kids|son|daughter|family|girlfriend|boyfriend|net\s*worth|height|real\s*name|religion|education|awards?|biography|bio|life|story|profile)\b.*$/i, '');
    s = s.replace(/\s+(?:wife|husband|age|birthday|birth|children|kids|son|daughter|family|girlfriend|boyfriend|net\s*worth|height|real\s*name|religion|education|awards?|biography|bio|life\s*story|profile)\b.*$/i, '');
    s = s.replace(/\b(?:how old is|how old was)\s+/i, '');
    s = s.replace(/^(?:the|a|an)\s+/i, '');
    return s.trim();
  }
  function pickSentences(text, relation) {
    const sents = String(text || '').replace(/([.!?])\s+/g, '$1\n').split('\n').map((x) => x.trim()).filter(Boolean);
    if (!relation) return sents.slice(0, 3).join(' ');
    const syn = {
      wife: /\b(wife|married|marriage|spouse)\b/i, husband: /\b(husband|married|marriage|spouse)\b/i,
      age: /\b(born|age|years old|birth)\b/i, children: /\b(son|daughter|child|children|kids?|family)\b/i,
      girlfriend: /\b(girlfriend|partner|relationship|dating|couple)\b/i, 'net worth': /\b(net worth|worth|earnings|crore|million)\b/i,
      height: /\b(height|tall|cm|feet|ft)\b/i, 'real name': /\b(born|real name|birth name|full name)\b/i,
      religion: /\b(religion|hindu|muslim|sikh|christian|caste)\b/i, education: /\b(educated|college|school|degree|university)\b/i, awards: /\b(award|awards|filmfare|national|padma|honou?r)\b/i,
    }[relation];
    const hits = syn ? sents.filter((x) => syn.test(x)) : [];
    return (hits.length ? hits.slice(0, 2) : sents.slice(0, 2)).join(' ');
  }
  const GENERAL_Q = /\b(who|what|where|when|why|how|which|tell me about|explain|define|meaning of|facts about|born|age|wife|husband|girlfriend|net worth|children|history of|capital of|population of|president|prime minister|invented|discovered|largest|smallest|tallest|longest|difference between|does .* (?:work|mean)|is .* (?:true|real|a|an|the)|can .* (?:happen|live|eat|fly|swim)|country|language|sport|movie|film|book|scientist|planet)\b/;
  async function handleWiki(q) {
    const low = q.toLowerCase().trim();
    if (!GENERAL_Q.test(low)) return null;
    if (/^(?:tell me a joke|joke|sing|rap|what can you do|help|who are you|what are you|how are you|what time|what(?:'s| is) the (?:time|date)|what day)\b/.test(low)) return null;
    const relation = relationOf(q);
    let subject = subjectFrom(q);
    if (!subject) return null;
    const looksGeneral = GENERAL_Q.test(low);
    if (!looksGeneral && !relation) return null;
    /* Try the cleaned subject first, then a few broader phrasings. Never
       dead-end on one failed lookup — fall through to music/local answers. */
    const tries = [];
    const addTry = (s) => { s = String(s || '').trim().replace(/[?!.]+$/g, ''); if (s && tries.indexOf(s) < 0) tries.push(s); };
    addTry(subject);
    if (relation) addTry(subject + ' ' + relation);
    const stripped = low.replace(/^(?:please\s+)?(?:can you\s+)?(?:tell me\s+)?(?:about\s+)?(?:what|who|where|when|why|how|which)\s+(?:is|are|was|were|does|do|did|the|a|an)?\s*/i, '').replace(/^(?:tell me about|explain|define)\s+/i, '').replace(/[?!.]+$/g, '').trim();
    addTry(stripped);
    addTry(low.replace(/[?!.]+$/g, ''));
    let d = null;
    for (let k = 0; k < tries.length; k++) {
      try {
        const got = await API.get('/api/wiki', { q: tries[k], rel: relation || '' }, { timeout: 7000 });
        if (got && got.extract) { d = got; break; }
      } catch (e) { /* try next phrasing */ }
    }
    if (d && d.extract) {
      let extract = String(d.extract || '').trim();
      if (relation) {
        const picked = pickSentences(extract, relation);
        if (picked && picked.length > 16) extract = picked;
      }
      extract = cap(extract.replace(/\s+/g, ' '), 560);
      const title = (d.title && String(d.title).trim()) || subject;
      let text = `${relation ? cap(title, 60) + ' — ' + relation + ': ' : ''}${extract}`;
      /* if it's a music artist, offer their top songs right in the answer */
      if (!relation) {
        try {
          const ar = await API.get('/api/artist', { name: subject }, { timeout: 9000 });
          const arts = (ar && (ar.artists || ar.results)) || [];
          const hit = Array.isArray(arts) ? arts.find((a) => a && a.name && String(a.name).toLowerCase() === subject.toLowerCase()) || arts[0] : (arts && arts.name ? arts : null);
          if (hit && hit.name && String(hit.name).toLowerCase().indexOf(subject.toLowerCase().slice(0, 5)) >= 0) {
            text += ` On MOETIFY: tap Play and ask "best of ${hit.name}" for the top tracks.`;
          }
        } catch (e) {}
      }
      return { text, page: { title: d.title || subject, url: d.url || '', thumb: d.thumb || '' } };
    }
    /* nothing from the lookup: let the orchestrator try local / music paths */
    for (const k of KB) if (k.r.test(q)) return { text: k.a() };
    return null;
  }

  /* ── v2.0 · second knowledge source (DuckDuckGo Instant Answer via engine) ── */
  async function handleAsk(q) {
    const low = q.toLowerCase().trim();
    const isQuestion = /\?$/.test(q) || /^(?:who|what|when|where|why|how|which|is|are|was|were|do|does|did|can|could|should|would|tell me|explain|define|meaning of|name|list)\b/.test(low);
    if (!isQuestion || low.length < 4) return null;
    try {
      const got = await API.get('/api/ask', { q }, { timeout: 9000 });
      const text = got && got.text ? String(got.text).trim() : '';
      if (text && text.length > 12) {
        return {
          text: cap(text.replace(/\s+/g, ' '), 560),
          page: got.url ? { title: got.title || 'Instant answer', url: got.url, thumb: '' } : null,
        };
      }
    } catch (e) { /* offline / route absent on device: fall through */ }
    return null;
  }

  /* ── v2.0 · utility brain: conversions, counting, randomness, memory, queue/social ── */
  function handleExtra(q) {
    const raw = String(q || '').trim();
    const low = raw.toLowerCase();
    let m;

    /* word/character count */
    if (/\b(?:how many words|word count|count (?:the )?words)\b/.test(low)) {
      const body = raw.replace(/^.*?\b(?:in|of|for)\s+/i, '').replace(/^["']|["']$/g, '').trim();
      const words = body ? body.split(/\s+/).filter(Boolean).length : 0;
      if (words) return { text: `"${cap(body, 80)}" has ${words} word${words === 1 ? '' : 's'} and ${body.length} characters.` };
    }
    /* coin flip / dice / random (before reverse so "flip a coin" never flips text) */
    if (/\b(?:flip|toss)\s+(?:a\s+)?coin\b/.test(low)) return { text: `It's ${Math.random() < 0.5 ? 'heads' : 'tails'}.` };
    if (/\broll\s+(?:a\s+)?(?:dice|die)\b/.test(low) || /\broll\s+(?:a\s+)?d\d+\b/.test(low)) {
      const sides = (low.match(/\bd(\d+)\b/) || [])[1] ? Math.max(2, Math.min(1000, Number((low.match(/\bd(\d+)\b/) || [])[1]))) : 6;
      const n = (/dice/.test(low) && sides === 6) ? 2 : 1;
      const rolls = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * sides));
      return { text: `Rolled ${rolls.join(' + ')} = ${rolls.reduce((a, b) => a + b, 0)}${n === 2 ? ' (two d6)' : ` (d${sides})`}.` };
    }
    m = low.match(/^(?:random|pick)\s+(?:number|num)?\s*(?:between|from)?\s*(\d+)\s*(?:to|-|and)\s*(\d+)$/);
    if (m) {
      const a = Math.min(Number(m[1]), Number(m[2])), b = Math.max(Number(m[1]), Number(m[2]));
      return { text: `Random number between ${a} and ${b}: ${a + Math.floor(Math.random() * (b - a + 1))}.` };
    }
    /* reverse text: needs the word text/string/words or quotes */
    m = raw.match(/^(?:reverse|flip)\s+(?:the\s+)?(?:(?:text|string|words?)\s+|["'])(.+?)["']?$/i);
    if (m && m[1] && m[1].length <= 120) return { text: `Reversed: ${m[1].split('').reverse().join('')}` };
    /* upper / lower / title case */
    m = raw.match(/^(?:uppercase|upper case|capitalize|title ?case|lowercase|lower case)\s*:?\s+(.+)$/i);
    if (m && m[1]) {
      const t = m[1].trim();
      if (/^upper|^capitalize|^title/i.test(raw)) return { text: t.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) };
      return { text: t.toLowerCase() };
    }
    /* unit conversions: "10 km to miles", "100 f to c", "5 kg in pounds" */
    const CONV = {
      'km|kilometers?|kilometres?': { base: 'km', to: { 'mi|miles?': 0.621371, 'm|meters?|metres?': 1000, 'ft|feet': 3280.84 } },
      'mi|miles?': { base: 'mi', to: { 'km|kilometers?|kilometres?': 1.60934, 'm|meters?|metres?': 1609.34 } },
      'kg|kilograms?': { base: 'kg', to: { 'lb|lbs|pounds?': 2.20462, 'g|grams?': 1000, 'oz|ounces?': 35.274 } },
      'lb|lbs|pounds?': { base: 'lb', to: { 'kg|kilograms?': 0.453592, 'g|grams?': 453.592 } },
      'cm|centimeters?|centimetres?': { base: 'cm', to: { 'in|inch|inches': 0.393701, 'm|meters?|metres?': 0.01, 'ft|feet': 0.0328084 } },
      'm|meters?|metres?': { base: 'm', to: { 'ft|feet': 3.28084, 'cm|centimeters?|centimetres?': 100 } },
      'in|inch|inches': { base: 'in', to: { 'cm|centimeters?|centimetres?': 2.54, 'ft|feet': 1 / 12 } },
      'ft|feet': { base: 'ft', to: { 'm|meters?|metres?': 0.3048, 'cm|centimeters?|centimetres?': 30.48, 'in|inch|inches': 12 } },
      'gb|gigabytes?': { base: 'gb', to: { 'mb|megabytes?': 1024, 'tb|terabytes?': 1 / 1024 } },
      'mb|megabytes?': { base: 'mb', to: { 'gb|gigabytes?': 1 / 1024, 'kb|kilobytes?': 1024 } },
    };
    m = low.match(/^([-+]?\d+(?:\.\d+)?)\s*([a-z]+)\s*(?:to|in|into|=)\s*([a-z]+)$/);
    if (m) {
      const val = Number(m[1]), from = m[2], to = m[3];
      for (const fk in CONV) {
        if (!new RegExp('^(?:' + fk + ')$').test(from)) continue;
        for (const tk in CONV[fk].to) {
          if (new RegExp('^(?:' + tk + ')$').test(to)) {
            const out = val * CONV[fk].to[tk];
            return { text: `${val} ${from} = ${Math.round(out * 10000) / 10000} ${to}.` };
          }
        }
      }
    }
    /* temperature conversions: "100 c to f", "32f in c" */
    m = low.match(/^(-?\d+(?:\.\d+)?)\s*(?:°\s*)?(c|f|celsius|fahrenheit|k|kelvin)\s*(?:to|in|into|=)\s*(?:°\s*)?(c|f|celsius|fahrenheit|k|kelvin)$/);
    if (m) {
      const v = Number(m[1]), from = m[2][0], to = m[3][0];
      if (from !== to) {
        let c = from === 'c' ? v : from === 'f' ? (v - 32) * 5 / 9 : v - 273.15;
        const out = to === 'c' ? c : to === 'f' ? c * 9 / 5 + 32 : c + 273.15;
        return { text: `${v}°${from.toUpperCase()} = ${Math.round(out * 100) / 100}°${to.toUpperCase()}.` };
      }
    }
    /* days until a date: "how many days until 1 january 2027" / "days until 2027-01-01" */
    m = raw.match(/\b(?:how many )?days?\s+(?:until|till|to)\s+(.+)$/i);
    if (m) {
      const d = new Date(m[1].replace(/(\d)(st|nd|rd|th)\b/gi, '$1'));
      if (!isNaN(d.getTime())) {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const days = Math.ceil((d.getTime() - today.getTime()) / 86400000);
        if (isFinite(days) && Math.abs(days) < 36500) {
          return { text: days === 0 ? `That's today (${d.toDateString()}).` : days > 0 ? `${days} day${days === 1 ? '' : 's'} until ${d.toDateString()}.` : `${d.toDateString()} was ${-days} day${days === -1 ? '' : 's'} ago.` };
        }
      }
    }

    /* "what's next" / queue facts */
    if (/^(?:what(?:'s| is) next|next up|what(?:'s| is) in (?:the )?queue|queue info)$/.test(low)) {
      try {
        const items = (window.PlayerUI && PlayerUI.upcomingFromState) ? PlayerUI.upcomingFromState() : [];
        const S = (window.Player && Player.S) || {};
        if (!items.length) return { text: 'Nothing queued after this track — autoplay radio will line up related songs.' };
        return { text: `Up next: ${items.slice(0, 3).map((t) => `"${t.title}"`).join(', ')}${items.length > 3 ? ` +${items.length - 3} more` : ''}. Queue has ${items.length + 1} tracks.` };
      } catch (e) {}
    }

    /* social: chat, profile, account */
    if (/\b(open |show |go to |switch to )?(chat|messages|inbox|my profile|profile|account|friends|login|log in|sign in)\b/.test(low) && /\b(open|show|go to|switch to|my|view|check|see|start|login|log in|sign in)\b/.test(low)) {
      if (window.Social && Social.open) {
        const tab = /\b(profile|account)\b/.test(low) ? 'profile' : /\b(friends|find|people)\b/.test(low) ? 'discover' : /\b(chat|messages|inbox)\b/.test(low) ? 'inbox' : 'feed';
        try { Social.open({ tab }); } catch (e) {}
        return { text: `Opening ${tab === 'inbox' ? 'Chat' : tab === 'discover' ? 'Explore' : tab === 'profile' ? 'your Profile' : 'your feed'} — sign in with Google to see posts, chat and share songs.` };
      }
    }

    /* remember a short note for this session */
    m = raw.match(/^(?:remember|note)\s+(?:that\s+)?(.+)$/i);
    if (m && m[1]) {
      state.memory = state.memory || {};
      state.memory.lastNote = cap(m[1].trim(), 120);
      return { text: `Noted — I'll remember "${state.memory.lastNote}" for this session.` };
    }
    if (/\b(?:what did i (?:ask|say|tell you)|what do you remember|recall)\b/.test(low)) {
      const note = state.memory && state.memory.lastNote;
      const lastQ = state.lastQuery ? `Your last search was "${cap(state.lastQuery, 60)}".` : '';
      return { text: [note ? `You asked me to remember: "${note}".` : '', lastQ, 'I keep it only for this session.'].filter(Boolean).join(' ') || 'Nothing noted yet — say "remember that ..." and I keep it for this session.' };
    }
    return null;
  }

  /* Direct answers that need no lookup: arithmetic, time/date, jokes, simple facts. */
  const JOKES = [
    'Why did the music note go to the doctor? It had a bad case of the blues.',
    'I told my headphones a secret. They promised to keep it between the two of them.',
    'Why do programmers prefer dark mode? Because light attracts bugs.',
    'A SQL query walks into a bar, sees two tables and asks: may I JOIN you?',
    'Why did the phone go to therapy? It had too many unresolved notifications.',
    'What do you call a fake noodle? An impasta.',
    'Why did the scarecrow win an award? He was outstanding in his field.',
    'Parallel lines have so much in common. It is a shame they will never meet.',
  ];
  function directAnswer(q) {
    const raw = String(q || '').trim();
    const low = raw.toLowerCase();
    if (/\b(?:tell|say|give|make me|know|hear)\b.*\bjoke\b|\bjoke\b/.test(low) && !/\b(song|track|play|music)\b/.test(low)) {
      const j = JOKES[Math.floor(Math.random() * JOKES.length)];
      return { text: j + ' Want another one, or should I line up something to play?' };
    }
    if (/^(?:sing|rap|beatbox)\b/.test(low)) {
      return { text: 'I save my voice for commands, but I can queue a song that does the singing far better. Just say "play" and the vibe you want.' };
    }
    if (/\b(what(?:'s| is) the meaning of life|meaning of life)\b/.test(low)) {
      return { text: 'Forty-two, according to Douglas Adams — though a good playlist and a working pair of headphones is a close second.' };
    }
    /* capitals: direct, accurate answers for the common ones */
    const capAsk = low.match(/\bcapital\s+(?:city\s+)?of\s+(?:the\s+)?([a-z][a-z .'-]{1,30}?)(?:\s+is\b|\s*\?|$)/);
    if (capAsk) {
      const C = { australia: 'Canberra', france: 'Paris', india: 'New Delhi', japan: 'Tokyo', china: 'Beijing', 'united states': 'Washington, D.C.', usa: 'Washington, D.C.', america: 'Washington, D.C.', 'united kingdom': 'London', uk: 'London', england: 'London', russia: 'Moscow', germany: 'Berlin', italy: 'Rome', spain: 'Madrid', canada: 'Ottawa', brazil: 'Brasília', pakistan: 'Islamabad', bangladesh: 'Dhaka', nepal: 'Kathmandu', 'sri lanka': 'Sri Jayawardenepura Kotte', bhutan: 'Thimphu', 'south korea': 'Seoul', 'north korea': 'Pyongyang', thailand: 'Bangkok', indonesia: 'Jakarta', malaysia: 'Kuala Lumpur', singapore: 'Singapore', 'south africa': 'Pretoria', egypt: 'Cairo', turkey: 'Ankara', iran: 'Tehran', iraq: 'Baghdad', israel: 'Jerusalem', 'saudi arabia': 'Riyadh', 'united arab emirates': 'Abu Dhabi', uae: 'Abu Dhabi', mexico: 'Mexico City', argentina: 'Buenos Aires', chile: 'Santiago', peru: 'Lima', colombia: 'Bogotá', switzerland: 'Bern', netherlands: 'Amsterdam', belgium: 'Brussels', sweden: 'Stockholm', norway: 'Oslo', denmark: 'Copenhagen', finland: 'Helsinki', poland: 'Warsaw', greece: 'Athens', portugal: 'Lisbon', ireland: 'Dublin', 'new zealand': 'Wellington', philippines: 'Manila', vietnam: 'Hanoi', kenya: 'Nairobi', nigeria: 'Abuja', ethiopia: 'Addis Ababa', morocco: 'Rabat', ukraine: 'Kyiv', hungary: 'Budapest', austria: 'Vienna', 'czech republic': 'Prague', romania: 'Bucharest', cuba: 'Havana' };
      const country = capAsk[1].trim().replace(/[.?!]+$/, '');
      if (C[country]) {
        const nice = country.replace(/\b\w/g, (c) => c.toUpperCase());
        return { text: `The capital of ${nice} is ${C[country]}.` };
      }
    }
    if (/\b(i (?:am|feel) (?:sad|bored|tired|lonely|down|stressed|anxious))\b/.test(low)) {
      return { text: 'That sounds heavy. I can put on something calm, something loud, or just keep you company — tell me which mood fits and I will find it.' };
    }
    if (/\b(love you|you(?:'re| are) (?:great|awesome|the best|amazing|cool))\b/.test(low)) {
      return { text: 'Right back at you — now let us find something worth playing.' };
    }
    /* mental math: "what is 12*7", "23% of 400", "15 + 27" */
    let m = low.match(/^(?:what(?:'s| is)|calculate|solve|compute|how much is)?\s*([0-9+\-*/().%\s^]+?)\s*(?:\?|=)?$/i);
    if (m && /[0-9]/.test(m[1]) && /[+\-*/^%]/.test(m[1]) && m[1].length <= 40) {
      try {
        let expr = m[1].replace(/\^/g, '**').replace(/(\d)\s*%\s*of\s*(\d+)/gi, '($1/100*$2)');
        if (/^[0-9+\-*/().\s%*]+$/.test(expr)) {
          // eslint-disable-next-line no-new-func
          const val = Function('"use strict";return (' + expr + ')')();
          if (typeof val === 'number' && isFinite(val)) return { text: `${raw.replace(/^(?:what(?:'s| is)|calculate|solve|compute|how much is)\s*/i, '').replace(/\?+$/, '')} = ${Math.round(val * 1e6) / 1e6}` };
        }
      } catch (e) {}
    }
    m = low.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*of\s*(\d+(?:\.\d+)?)/);
    if (m) {
      const val = (Number(m[1]) / 100) * Number(m[2]);
      return { text: `${m[1]}% of ${m[2]} = ${Math.round(val * 1e4) / 1e4}` };
    }
    if (/^(?:what(?:'s| is)? (?:the )?time|time now|current time|what time is it)\b/.test(low)) {
      try { return { text: `It's ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} local time.` }; } catch (e) {}
    }
    if (/^(?:what(?:'s| is)? (?:the )?(?:date|today(?:'s date)?)|what day is (?:it|today)|today(?:'s date)?)\b/.test(low)) {
      try { return { text: `Today is ${new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.` }; } catch (e) {}
    }
    if (/\b(?:who|what) (?:made|built|created|developed) you\b|\byour (?:creator|maker|developer)\b/.test(low)) {
      return { text: 'I am MOETIFY AI — built right into MOETIFY to control the app, find music and answer questions on-device.' };
    }
    return null;
  }

  /* ── orchestrator ─────────────────────────────────────────── */
  async function answer(raw) {
    const q = String(raw || '').trim();
    if (!q) return { text: 'Ask me for a song, an artist fact, a setting change, or an APK version.' };
    const low = q.toLowerCase();

    if (GREET.test(q)) {
      return { text: 'Hey! I can play any song or artist, build a radio of similar songs, answer general questions and artist facts, do quick maths/conversions/random picks, change Settings, open Chat or Profile, scroll the app, or hand you any MOETIFY APK link. What do you need?' };
    }

    /* any pasted backup / ratings code wins */
    let r = handleBackup(q);
    if (r) return r;

    r = await handleApk(q);
    if (r) return r;

    r = handleSettings(q);
    if (r) return r;

    /* direct command verbs */
    if (/^(?:play|pause|resume|next|prev|previous|skip|scroll|scroll down|scroll up|top|go to top|open|show|set|rate|create|make|add|queue|like|unlike|shuffle|volume|mute|unmute|call me|my name is|toggle|go back|back|export|import|give|tell|who|what|where|when|why|how|explain|is|are|do|does|define)\b/i.test(low) || /\b(open|show|switch to|go to|scroll|turn (?:on|off)|set (?:the )?volume|add .+ to playlist)\b/.test(low)) {
      r = handleCommands(q);
      if (r) return await r;
    }

    for (const k of KB) {
      if (k.r.test(q)) {
        /* "how does X work" feature questions stay local; questions about the
           wider world continue to the knowledge lookup below. */
        if (!/\b(how (do|does) (?!.*\b(you|moetify|this app|this)\b))/.test(low)) return { text: k.a() };
      }
    }

    /* instant direct answers (math, time, date) need no network */
    r = directAnswer(q);
    if (r) return r;

    /* v2.0 utility brain: conversions, counting, randomness, queue, social, memory */
    r = handleExtra(q);
    if (r) return r;

    /* "more like this" / "play similar" — radio from the current or last track */
    if (/^(?:play )?(?:more like (?:this|that|it)|similar(?: songs| tracks)?|play similar|radio|more of (?:this|that))\b/i.test(low)) {
      const base = Player.current || (state.lastTrack || null);
      if (base && base.video_id) {
        try {
          const rr = await API.get('/api/radio', { seed: base.video_id, limit: 12 }, { timeout: 25000 });
          const list = (rr.tracks || []).filter((t) => t && t.video_id && String(t.video_id) !== String(base.video_id)).slice(0, 8);
          if (list.length) {
            const { ctx, active } = registerAndMaybePlay(list, 0, true);
            return { text: `More like "${cap(base.title || 'this track', 44)}" — related tracks lined up.`, tracks: list, ctx, active };
          }
        } catch (e) {}
      }
      return { text: 'Play something first (or name a song) and I will build a radio of related songs around it.' };
    }
    /* "play that again" / "play the same song" */
    if (/^(?:play (?:it |that )?again|replay(?: that)?|same song again)$/i.test(low) && Player.current) {
      try { Player.seek(0); if (!Player.playing) Player.play(); } catch (e) {}
      return { text: `Replaying "${Player.current.title}".` };
    }

    /* general knowledge + artist facts */
    r = await handleWiki(q);
    if (r) return r;

    /* v2.0: second lookup source so general questions don't dead-end */
    r = await handleAsk(q);
    if (r) return r;

    /* music search */
    const intent = musicIntent(q) || (q.split(/\s+/).length <= 8 && !/^(?:hi|hey|hello|yo|sup|ok|okay|thanks|thank you)\b/i.test(low) ? { query: q, auto: true } : null);
    if (intent) {
      state.lastQuery = intent.query;
      let tracks = [];
      try { tracks = await searchTracks(intent.query, 10); } catch (e) { tracks = []; }
      let q2 = intent.query;
      if (!tracks.length && /\bsongs?\b$/i.test(q2)) {
        q2 = q2.replace(/\s+songs?$/i, '').trim();
        try { tracks = await searchTracks(q2, 10); } catch (e) { tracks = []; }
      }
      if (tracks.length) {
        state.lastTrack = tracks[0];
        const { ctx, active } = registerAndMaybePlay(tracks, 0, intent.auto !== false);
        return {
          text: `${intent.auto !== false ? 'Playing' : 'Found'} the best match for "${cap(q2, 48)}" — tap any track below to switch.`,
          tracks, ctx, active,
        };
      }
    }

    /* generic settings-ish short reply */
    if (/\b(theme|colou?r|glow|shine|quality|smooth|extreme|bhikhari|video|data saver|haptic|touch)\b/.test(low)) {
      r = handleSettings(q);
      if (r) return r;
      return { text: 'Tell me what to change — for example "theme baby pinkish", "turn off scroll shine", "set video quality to 720p", "smooth mode on" or "extreme mode off".' };
    }
    /* general question with an unreachable knowledge lookup: say so plainly
       and offer the nearest useful next step instead of a dead-end error */
    if (GENERAL_Q.test(low) || /\?$/.test(q)) {
      return { text: `I couldn't reach a knowledge source for "${cap(q, 70)}" just now. Check the connection and ask again — or ask me to play music, change a setting, or hand you an APK link.` };
    }
    return { text: `I couldn't find a song or answer for "${cap(q, 60)}". Try an artist or song name, ask a general question, or say "turn off scroll shine", "make the app smooth", "give me APK version ${(window.Features && Features.currentVersion && Features.currentVersion()) || '2.1'}" or "export my backup code".` };
  }

  /* ── message rendering ─────────────────────────────────────── */
  function tracksHtml(tracks, ctx, active) {
    if (!tracks || !tracks.length) return '';
    return '<div class="ai-tracks">' + tracks.map((t, i) => `
      <button class="ai-track ${i === active ? 'playing' : ''}" data-ai-j="${i}">
        <img src="${esc(artUrl(t.thumbnail, 120))}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">
        <span class="ai-tmeta"><b>${esc(t.title || 'Track')}</b><span>${esc(t.artist || 'Unknown artist')}${t.duration ? ' \u00b7 ' + esc(t.duration) : ''}</span></span>
        <span class="ai-tplay">${ico('play', 14)}</span>
      </button>`).join('') + '</div>';
  }
  function actionsHtml(actions) {
    if (!actions || !actions.length) return '';
    return '<div class="ai-actions">' + actions.map((a, i) => a.url
      ? `<a class="ai-act" href="${esc(a.url)}" target="_blank" rel="noopener">${ico('download', 14)}<span>${esc(a.label || 'Download')}</span></a>`
      : `<button class="ai-act" type="button" data-ai-copy="${i}">${ico('link', 14)}<span>${esc(a.label || 'Copy')}</span></button>`).join('') + '</div>';
  }
  function renderChat() {
    if (!chatEl || !chatEl.isConnected) return;
    let html = '';
    if (!state.msgs.length) {
      html += `<div class="ai-msg bot"><div class="ai-txt">MOETIFY AI here — songs, artist facts, general questions, Settings, app navigation, backup codes and APK links for any version. Try one of the chips below or just type.</div></div>`;
    }
    state.msgs.forEach((m, mi) => {
      if (m.role === 'user') {
        html += `<div class="ai-msg user" data-mi="${mi}">${esc(m.text)}</div>`;
      } else {
        const code = m.code ? `<pre class="ai-code" data-ai-code>${esc(m.code)}</pre><div class="ai-actions"><button class="ai-act" type="button" data-ai-copy="code">${ico('share', 14)}<span>Copy ${esc(m.codeLang || 'code')}</span></button></div>` : '';
        const page = m.page && m.page.url ? `<a class="ai-src" href="${esc(m.page.url)}" target="_blank" rel="noopener">${ico('link', 12)}<span>${esc(m.page.title || 'Source')} · Wikipedia</span></a>` : '';
        html += `<div class="ai-msg bot" data-mi="${mi}"><div class="ai-txt">${esc(m.text || '')}</div>${code}${actionsHtml(m.actions)}${page}${m.tracks && m.tracks.length ? tracksHtml(m.tracks, m.ctx, m.active) : ''}</div>`;
      }
    });
    if (state.busy) {
      html += `<div class="ai-msg bot" id="ai-pending"><span class="ai-thinking" aria-label="Thinking"><i></i><i></i><i></i></span></div>`;
    }
    chatEl.innerHTML = html;
    chatEl.scrollTop = chatEl.scrollHeight;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.setAttribute('readonly', '');
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  /* ── send loop ─────────────────────────────────────────────── */
  async function send(raw) {
    const q = String(raw || '').trim();
    if (!q || state.busy) return;
    state.msgs.push({ role: 'user', text: q });
    state.busy = true;
    renderChat();
    if (inputEl) inputEl.value = '';
    try {
      const res = await answer(q);
      state.msgs.push(Object.assign({ role: 'bot' }, res || { text: 'Done.' }));
    } catch (e) {
      state.msgs.push({ role: 'bot', text: "That didn't go through just now. Check the connection and ask me again." });
    }
    state.busy = false;
    renderChat();
    U.haptic(4);
  }

  function bind(s) {
    if (!chatEl) return;
    chatEl.addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('[data-ai-copy]');
      if (copyBtn) {
        const wrap = copyBtn.closest('.ai-msg[data-mi]');
        const m = wrap ? state.msgs[Number(wrap.dataset.mi)] : null;
        let text = '';
        if (copyBtn.dataset.aiCopy === 'code') text = (m && m.code) || '';
        else {
          const ai = m && m.actions ? m.actions[Number(copyBtn.dataset.aiCopy)] : null;
          text = (ai && (ai.copy || ai.url)) || '';
        }
        if (!text) return;
        const ok = await copyText(text);
        UI.toast(ok ? 'Copied' : 'Could not copy — long-press to copy', ok ? 'check' : 'sad');
        U.haptic(5);
        return;
      }
      const btn = e.target.closest('[data-ai-j]');
      if (!btn) return;
      const wrap = btn.closest('.ai-msg[data-mi]');
      if (!wrap) return;
      const m = state.msgs[Number(wrap.dataset.mi)];
      const j = Number(btn.dataset.aiJ) || 0;
      if (!m || !m.tracks) return;
      if (!m.ctx) m.ctx = UI.registerList(m.tracks, 'ai' + (++state.seq));
      m.active = j;
      try { Actions.playCtx(m.ctx, j); } catch (err) {}
      renderChat();
      U.haptic(6);
    });
    const form = s.body.querySelector('#ai-form');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = (inputEl && inputEl.value || '').trim();
        if (v) send(v);
      });
    }
    s.body.querySelectorAll('[data-ai-sug]').forEach((b) => b.addEventListener('click', () => send(b.dataset.aiSug || '')));
  }

  function sheetHtml() {
    return `<div class="ai-wrap">
      <div class="ai-chat" id="ai-chat" aria-live="polite"></div>
      <div class="ai-sugs" id="ai-sugs">${SUGS.map((s) => `<button class="chip" type="button" data-ai-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <form class="ai-form" id="ai-form" autocomplete="off">
        <input id="ai-input" placeholder="Song, artist fact, setting, APK version\u2026" aria-label="Ask MOETIFY AI" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="send">
        <button type="submit" aria-label="Send">${ico('up', 20)}</button>
      </form>
    </div>`;
  }

  /* v2.8.2: keyboard-aware sheet. On edge-to-edge Android WebViews the visual
     viewport shrinks while the layout viewport stays put — without this the
     sheet sits behind the IME and the browser scrolls the page up on focus.
     We publish the IME height as --kb so the sheet rides just above the
     keyboard, keep the chat scrolled to the newest text, and never let the
     page jump. */
  let kbBound = false, kbSheet = null;
  function syncKeyboard() {
    const vv = window.visualViewport;
    const layoutH = window.innerHeight || document.documentElement.clientHeight || 0;
    const vvH = vv ? vv.height : layoutH;
    const offTop = vv ? vv.offsetTop : 0;
    const kb = Math.max(0, Math.round(layoutH - vvH - offTop));
    const root = document.documentElement;
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--vvh', Math.round(vvH) + 'px');
    const open = kb > 80;
    root.classList.toggle('kb-open', open);
    if (kbSheet) kbSheet.classList.toggle('kb-open', open);
    /* the page itself must stay put — only the chat list scrolls */
    try { if (window.scrollY || window.scrollX) window.scrollTo(0, 0); } catch (e) {}
    try { if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0; if (document.body.scrollTop) document.body.scrollTop = 0; } catch (e) {}
    if (chatEl && chatEl.isConnected) chatEl.scrollTop = chatEl.scrollHeight;
  }
  function onKbViewport() { syncKeyboard(); }
  function onKbFocus() { setTimeout(syncKeyboard, 60); setTimeout(syncKeyboard, 260); }
  function bindKeyboard(el) {
    kbSheet = el || null;
    if (kbBound) { syncKeyboard(); return; }
    kbBound = true;
    try { if (window.visualViewport) { visualViewport.addEventListener('resize', onKbViewport); visualViewport.addEventListener('scroll', onKbViewport); } } catch (e) {}
    window.addEventListener('resize', onKbViewport);
    document.addEventListener('focusin', (e) => { if (e.target && e.target.id === 'ai-input') onKbFocus(); });
    document.addEventListener('focusout', (e) => { if (e.target && e.target.id === 'ai-input') { setTimeout(syncKeyboard, 80); } });
    syncKeyboard();
  }
  function unbindKeyboard() {
    kbSheet = null;
    document.documentElement.classList.remove('kb-open');
    document.documentElement.style.setProperty('--kb', '0px');
    document.documentElement.style.removeProperty('--vvh');
  }

  function open() {
    if (sheetApi) return sheetApi;
    try { if (window.UI && UI.closeSheet) UI.closeSheet(); } catch (e) {}
    sheetApi = UI.sheet({
      title: 'MOETIFY AI', sub: 'Songs, facts, Settings, APK links \u2014 on the device', className: 'ai-sheet',
      html: sheetHtml(),
      onMount(s) {
        chatEl = s.body.querySelector('#ai-chat');
        inputEl = s.body.querySelector('#ai-input');
        bind(s);
        renderChat();
        bindKeyboard(s.el);
        /* v2.7: never auto-focus the input — opening AI must not pop the keyboard */
        try { if (inputEl) inputEl.blur(); } catch (e) {}
      },
      onClose() { sheetApi = null; chatEl = null; inputEl = null; unbindKeyboard(); },
    });
    return sheetApi;
  }

  window.MoetifyAI = { open, ask: send, answer, _state: state };
})();
