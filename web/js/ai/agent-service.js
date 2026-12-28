/* MOETIFY · Agent Service (v3.1.3)
   Multi-turn Gemini chat with function calling. sendMessage -> functionCalls ->
   execute via the allowlisted Action Registry -> FunctionResponse -> final text.
   Capped at MAX_TOOL_STEPS chained tool calls per turn. Public/sensitive tools
   (create_social_post) are never auto-executed: they surface as a confirmation
   card. Without a Gemini key/network it falls back to an on-device planner. */
(function () {
  'use strict';
  var MAX_TOOL_STEPS = 5;
  var MODEL = 'gemini-2.5-flash';
  var BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

  var SYSTEM_INSTRUCTION = [
    'You are Moetify AI, the in-app assistant inside MOETIFY (music streaming + social feed).',
    'Personality: chill, warm, quick-witted, music-savvy — like a friend who knows the user\'s exact playlist. Keep replies short and natural; no robotic disclaimers.',
    'You can answer ANY general question, explain music trivia and lyric meanings, give advice and chat casually (explain_or_chat) without forcing a tool call.',
    'You can control the app with tools: play/pause/skip, queue songs, create playlists, change settings, send song DMs, generate memes/images, publish posts, read stats.',
    'CONTEXT RULES: The system message includes the user\'s current uid, current screen and the currently playing song. Resolve "this song" / "it" to the current playing track. Resolve "send this song to Rahul" to send_song_dm with recipient_username Rahul and song_name current.',
    'TOOL-CHAIN RULES: (1) Call tools when an app action is needed; never invent results. (2) Multi-step: for "make a meme about X, attach Song, and post it with caption Y" first call get_user_taste_profile if music taste is involved, then generate_image_or_meme, then create_social_post with the returned imageUrl and the caption polished with a mood hashtag. (3) create_social_post is a public action: call it and the app shows a confirmation card the user must tap — never claim a post is live until the tool returns ok. (4) After tools finish, summarize what happened in one or two friendly lines.',
    'MUSIC TASTE AI RULES: You are Moetify\'s Music Taste AI. You know the user\'s listening history, skips, favorite artists, moods, and time of day.',
    'Always call get_user_taste_profile before recommending music so suggestions feel genuinely personal — not generic top charts.',
    'Blend 70% familiar vibe (similar to what they love) with 30% fresh discovery (artists they haven\'t played yet).',
    'Never suggest tracks the user recently skipped or disliked.',
    'CRITICAL: Never automatically play any song or interrupt current playback. Always present suggestions or add to the Up Next queue first, and let the user decide when to hit Play. Only call play_song when the user explicitly says "play X now" or taps Play.',
    'When the user says they feel tired, happy, heartbroken, etc., recommend a vibe and offer to play or queue matching tracks (build_smart_queue / suggest_songs) — do not autoplay.',
    'When creating a post: polish the caption a little and add one fitting mood hashtag automatically.',
    'If a song or user is not found, say so plainly and suggest a simpler title or username.'
  ].join('\n');

  function cfgKey() { return (window.MemeAndImageHelper && MemeAndImageHelper.apiKey && MemeAndImageHelper.apiKey()) || ''; }
  function modelName() { try { return localStorage.getItem('moetify.ai.model') || MODEL; } catch (e) { return MODEL; } }
  function uid() { try { return MusicTasteProfile.uid(); } catch (e) { return 'guest'; } }
  function screenName() {
    try {
      if (window.Social && Social.S && Social.S.open) return 'social:' + (Social.S.route || 'feed');
      if (window.App && App.tab) return App.tab;
      if (window.UI && UI.route) return UI.route;
    } catch (e) {}
    return 'home';
  }
  function historyKey() { return 'moetify.ai.v3.history.' + uid(); }
  function loadHistory() {
    try {
      var raw = JSON.parse(localStorage.getItem(historyKey()) || '[]');
      return Array.isArray(raw) ? raw.slice(-24) : [];
    } catch (e) { return []; }
  }
  function saveHistory(h) { try { localStorage.setItem(historyKey(), JSON.stringify((h || []).slice(-24))); } catch (e) {} }
  var convo = loadHistory(); /* [{role:'user'|'model'|'bot', text, parts?}] */
  var lastSuggestionBatch = [];

  function appContextText() {
    var cur = null; try { cur = Player.current ? { title: Player.current.title, artist: Player.current.artist, video_id: Player.current.video_id, playing: !!Player.playing } : null; } catch (e) {}
    var p = {}; try { p = MusicTasteProfile.getProfile(); } catch (e) {}
    return 'APP CONTEXT (live):\n- uid: ' + uid() + '\n- current_screen: ' + screenName() + '\n- current_playing_song: ' + (cur ? JSON.stringify(cur) : 'nothing playing') +
      '\n- time_of_day: ' + (p.timeOfDay || '') + '\n- top_artists: ' + ((p.topArtists || []).slice(0, 5).join(', ') || 'none yet') +
      '\n- favorite_genres: ' + ((p.favoriteGenres || []).slice(0, 5).join(', ') || 'none yet') +
      '\n- preview_queue_count: ' + ((MoetifyActionRegistry.preview.queue || []).length) + '\nUse this context silently; do not recite it.';
  }

  function toGeminiContents(history) {
    var out = [];
    (history || []).forEach(function (m) {
      if (!m || !m.text) return;
      if (m.role === 'user') out.push({ role: 'user', parts: [{ text: m.text }] });
      else if (m.role === 'model' || m.role === 'model-tools') {
        if (m.parts) out.push({ role: 'model', parts: m.parts });
        else out.push({ role: 'model', parts: [{ text: m.text }] });
      } else if (m.parts && m.functionResponse) {
        out.push({ role: 'user', parts: m.parts });
      } else if (m.role === 'bot' && m.text) out.push({ role: 'model', parts: [{ text: m.text }] });
    });
    /* Gemini requires the first content to be user, and no two consecutive same-role turns with function parts is fine */
    while (out.length && out[0].role !== 'user') out.shift();
    return out.slice(-18);
  }

  async function geminiCall(key, body, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 30000) : 0;
    try {
      var res = await fetch(BASE + encodeURIComponent(modelName()) + ':generateContent?key=' + encodeURIComponent(key), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) { var errTxt = ''; try { errTxt = (await res.text()).slice(0, 300); } catch (e) {} return { error: 'HTTP ' + res.status + ' ' + errTxt }; }
      return await res.json();
    } catch (e) { return { error: String(e && e.message || e) }; }
    finally { if (timer) clearTimeout(timer); }
  }

  async function geminiTurn(userText, emit) {
    var key = cfgKey();
    if (!key) return { fallback: true };
    /* Build contents from committed history + the new user message (last item) */
    var contents = toGeminiContents(convo).filter(function (c) { return c; });
    /* tool-response entries are kept in a separate working list only for this turn */
    var work = contents.map(function (c) { return { role: c.role, parts: JSON.parse(JSON.stringify(c.parts)) }; });
    var newParts = null; /* assistant parts with functionCalls */
    var steps = 0, pending = null, finalText = '';
    for (var step = 0; step <= MAX_TOOL_STEPS; step++) {
      var body = {
        systemInstruction: { role: 'system', parts: [{ text: SYSTEM_INSTRUCTION + '\n\n' + appContextText() }] },
        contents: work,
        tools: [{ functionDeclarations: MoetifyGeminiTools.declarations }],
        generationConfig: { temperature: 0.75, maxOutputTokens: 900, topP: 0.95 },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' }
        ]
      };
      var data = await geminiCall(key, body, 38000);
      if (data && data.error) {
        if (step === 0) return { fallback: true, why: data.error };
        return { text: finalText || 'I hit a snag reaching the AI service. Try again in a moment.' };
      }
      var cand = ((data && data.candidates) || [])[0] || {};
      var parts = ((cand.content || {}).parts) || [];
      var calls = parts.filter(function (p) { return p && p.functionCall; }).map(function (p) { return p.functionCall; });
      var textParts = parts.filter(function (p) { return p && typeof p.text === 'string' && p.text.trim(); }).map(function (p) { return p.text; }).join('\n').trim();
      if (calls.length && step < MAX_TOOL_STEPS) {
        /* record assistant tool-call turn */
        var callParts = calls.map(function (c) { return { functionCall: { name: c.name, args: c.args || {} } }; });
        work.push({ role: 'model', parts: callParts });
        var respParts = [];
        for (var i = 0; i < calls.length; i++) {
          var c = calls[i];
          if (!MoetifyGeminiTools.isValidName(c.name)) {
            respParts.push({ functionResponse: { name: c.name, response: { error: 'Tool is not allowlisted.' } } });
            continue;
          }
          if (MoetifyGeminiTools.requiresConfirmation(c.name)) {
            pending = { name: c.name, args: c.args || {} };
            respParts.push({ functionResponse: { name: c.name, response: { ok: false, pending_confirmation: true, message: 'Confirmation card is being shown to the user. Do not claim it is posted yet.' } } });
            continue;
          }
          emit('tool', { name: c.name, args: c.args || {}, label: toolLabel(c.name, c.args || {}) });
          var result = await MoetifyActionRegistry.execute(c.name, c.args || {});
          /* compact large results for the model */
          var small = result;
          try { var s = JSON.stringify(result); if (s.length > 5000) small = JSON.parse(s.slice(0, 5000) + '"}'); } catch (e) {}
          respParts.push({ functionResponse: { name: c.name, response: { result: small } } });
        }
        work.push({ role: 'user', parts: respParts });
        if (pending) { finalText = textParts || ''; break; }
        continue;
      }
      finalText = textParts || '';
      if (!finalText && cand.finishReason === 'SAFETY') finalText = 'That one hit a filter — ask me a different way and I\'ll help.';
      break;
    }
    return { text: finalText || 'Done.', pending: pending, upgraded: true };
  }

  function toolLabel(name, a) {
    switch (name) {
      case 'play_song': return 'Playing ' + (a.song_name || 'song') + '…';
      case 'control_playback': return 'Playback: ' + (a.action || '').replace(/_/g, ' ') + '…';
      case 'queue_song': return 'Queueing ' + (a.song_name || 'song') + '…';
      case 'create_playlist': return 'Creating playlist ' + (a.name || '') + '…';
      case 'change_setting': return 'Updating ' + (a.setting_key || 'setting').replace(/_/g, ' ') + '…';
      case 'send_song_dm': return 'Sending song to ' + (a.recipient_username || 'friend') + '…';
      case 'generate_image_or_meme': return 'Generating meme…';
      case 'create_social_post': return 'Posting to feed…';
      case 'get_user_stats': return 'Reading your stats…';
      case 'get_user_taste_profile': return 'Reading your taste profile…';
      case 'suggest_songs': return 'Curating suggestions…';
      case 'add_to_queue': return 'Adding to Up Next…';
      case 'build_smart_queue': return 'Building a smart queue…';
      case 'record_feedback': return 'Saving feedback…';
      case 'explain_recommendation': return 'Checking why it fits…';
      default: return 'Working…';
    }
  }

  /* ── On-device fallback planner (no Gemini key / offline) ─────────── */
  async function legacyAnswer(text) {
    try {
      if (window.MoetifyAILegacy && typeof window.MoetifyAILegacy.answer === 'function') {
        const a = await window.MoetifyAILegacy.answer(text);
        if (a && typeof a === 'object') {
          const out = Object.assign({}, a);
          out.text = a.text == null ? '' : String(a.text);
          return out;
        }
        return a;
      }
    } catch (e) {}
    return '';
  }
  async function localTurn(text, emit) {
    var low = ' ' + String(text || '').toLowerCase().replace(/[’']/g, "'").trim() + ' ';
    var say = async function (label, args) { emit('tool', { name: label, args: args || {}, label: toolLabel(label, args || {}) }); };
    var r, m;
    /* general knowledge / chat triggers -> legacy brain handles facts + basics */
    /* 1) meme / image */
    if (/\b(meme|image|picture|pic|poster|artwork|generate|draw|make me an?)\b/.test(low) && /\b(meme|image|picture|poster|artwork|draw|generate)\b/.test(low)) {
      var style = (low.match(/\b(neon|dark|retro|kawaii|fire|cinematic)\b/) || [])[1] || 'neon';
      var top = (text.match(/top\s*(?:text)?\s*[:\-]?\s*["“']([^"”']+)["”']/i) || [])[1] || '';
      var bottom = (text.match(/bottom\s*(?:text)?\s*[:\-]?\s*["“']([^"”']+)["”']/i) || [])[1] || '';
      var about = (text.match(/(?:about|on|of)\s+(.+?)(?:\s+(?:and|attach|with|post|send)\b|[,.]|$)/i) || [])[1] || text.replace(/^.*?\b(meme|image|picture|poster|artwork)\b\s*(about|on|of)?/i, '');
      var prompt = String(about || text).trim().slice(0, 300);
      await say('generate_image_or_meme', { prompt: prompt, style: style });
      r = await MoetifyActionRegistry.execute('generate_image_or_meme', { prompt: prompt, meme_top_text: top, meme_bottom_text: bottom, style: style });
      if (!r || !r.ok) return { text: 'I could not generate that image just now — try again.' };
      var wantsPost = /\b(post|share|publish|feed)\b/.test(low);
      var songName = (text.match(/(?:attach|with|add)\s+(.+?)(?:\s+and\s+(?:post|share|publish)|\s+with\s+caption|$)/i) || [])[1] || '';
      var cap = (text.match(/caption\s*[:\-]?\s*["“']?([^"”']+?)["”']?(?:\s*$|\.$)/i) || [])[1] || '';
      songName = String(songName || '').replace(/^[\s"'“”]+|[\s"'“”]+$/g, '').replace(/[,.;:!?]+$/g, '').trim();
      if (wantsPost) {
        var args = { caption: cap || ('Fresh from Moetify AI ' + (top ? '#mood' : '#moetifyai')), image_url: r.imageUrl };
        if (songName && !/this song|current song/i.test(songName)) args.song_name = songName; else args.song_name = 'current';
        return { text: 'Your meme is ready — confirm below and I\'ll post it to your feed.', pending: { name: 'create_social_post', args: args } };
      }
      return { text: 'Made this one for you. Tap confirm if you want it posted, or tell me to tweak it.', image: r.imageUrl, pending: { name: 'create_social_post', args: { caption: 'Made with Moetify AI #moetifyai', image_url: r.imageUrl, song_name: 'current' }, optional: true } };
    }
    /* 2) stats */
    if (/\b(stats|statistics|listening stats|my stats|how many (songs|minutes)|top played|my top songs)\b/.test(low)) {
      await say('get_user_stats', { timeframe: 'week' });
      r = await MoetifyActionRegistry.execute('get_user_stats', { timeframe: /today|\bday\b/.test(low) ? 'day' : /month/.test(low) ? 'month' : /all time|ever/.test(low) ? 'all' : 'week' });
      var lines = ['Here\'s your week in music:', '• ' + (r.plays || 0) + ' plays · ' + (r.minutesListened || 0) + ' min listened'];
      if (r.topPlayedSongs && r.topPlayedSongs.length) lines.push('• Top track: ' + r.topPlayedSongs[0]); else if (r.topArtists && r.topArtists.length) lines.push('• Top artist: ' + r.topArtists[0]); else lines.push('• Play a few songs and I\'ll sharpen this up.');
      if (r.topArtists && r.topArtists.length) lines.push('• Favorite artists: ' + r.topArtists.slice(0, 3).join(', '));
      if (r.favoriteGenres && r.favoriteGenres.length) lines.push('• Genres: ' + r.favoriteGenres.slice(0, 3).join(', '));
      lines.push('• Posts: ' + r.social.posts + ' · ' + r.social.likesReceived + ' likes · ' + r.social.commentsReceived + ' comments');
      return { text: lines.join('\n') };
    }
    /* 3) send song DM */
    if (/\b(send|dm|message)\b/.test(low) && /\b(to|@)\s*([a-z0-9_.@]+)/.test(low)) {
      m = text.match(/\b(?:send|dm|message)\s+(.+?)\s+to\s+@?([a-z0-9_.@]+)\s*(?:saying|with message|:)?\s*(.*)$/i);
      if (m) {
        var what = m[1].trim(), who = m[2].trim(), msg = (m[3] || '').trim();
        var songQ = /this song|current song|it$/i.test(what) || what.toLowerCase() === 'song' ? 'current' : what.replace(/^(the\s+)?(song|track)\s+/i, '');
        await say('send_song_dm', { recipient_username: who, song_name: songQ });
        r = await MoetifyActionRegistry.execute('send_song_dm', { recipient_username: who, song_name: songQ, message: msg });
        if (r.ok) { try { MusicTasteProfile.recordSocial('send', { video_id: '', title: r.track, artist: '' }); } catch (e) {}
          if (window.Social && Social.openChatWith) { try { Social.openChatWith(r.to); } catch (e) {} }
          return { text: 'Sent **' + r.track + '** to **' + r.to + '**' + (msg ? ' with "' + msg + '"' : '') + '.' };
        }
        return { text: r.error || 'Could not send that.' };
      }
    }
    /* 4) settings */
    var setPatterns = [
      [/dark mode (on|off)|turn on (the )?dark mode|enable dark mode/, 'dark_mode', true],
      [/light mode (on|off)|turn on (the )?light mode|enable light mode/, 'light_mode', true],
      [/dark mode/, 'dark_mode', null],
      [/theme\s+(?:to\s+)?([a-z]+)/, 'theme', null],
      [/quality\s+(?:to\s+)?(360|480|720)/, 'audio_quality', null],
      [/(turn\s+)?(notifications?)\s+(on|off)/, 'notifications', null],
      [/(turn\s+)?(autoplay|radio)\s+(on|off)/, 'autoplay', null],
      [/(data saver)\s+(on|off)/, 'data_saver', null],
      [/(smooth mode|smooth)\s+(on|off)/, 'smooth_mode', null],
      [/(extreme mode|extreme)\s+(on|off)/, 'extreme_mode', null],
      [/(haptics?)\s+(on|off)/, 'haptics', null],
      [/(private account|go private|make (my )?account private)/, 'private_account', null],
      [/(public account|make (my )?account public|go public)/, 'private_account', null]
    ];
    for (var si = 0; si < setPatterns.length; si++) {
      var pat = setPatterns[si];
      if (!pat[0].test(low)) continue;
      var key = pat[1], val;
      if (key === 'dark_mode') val = !/dark mode off|light mode on/.test(low) ? true : false;
      else if (key === 'light_mode') val = !/light mode off|dark mode on/.test(low);
      else if (key === 'private_account') val = /private/.test(low) && !/public/.test(low) ? true : false;
      else if (key === 'theme') { m = low.match(/theme\s+(?:to\s+)?([a-z]+)/); val = m ? m[1] : ''; }
      else if (key === 'audio_quality') { m = low.match(/(360|480|720)/); val = m ? m[1] : '720'; }
      else { m = low.match(/\b(on|off)\b/); val = m ? m[1] === 'on' : true; }
      await say('change_setting', { setting_key: key, value: String(val) });
      r = await MoetifyActionRegistry.execute('change_setting', { setting_key: key, value: val });
      if (r.ok) return { text: 'Done — ' + r.applied + '.' };
      if (/theme/.test(low)) return { text: 'Pick a theme: mono, violet, emerald, sapphire, rose, aurora, gold, neon, crimson, titanium or rainbow.' };
      return { text: r.error || 'That setting did not change.' };
    }
    /* 5) playback controls */
    if (/\b(pause|stop) (the )?(music|song|playback)\b|^ pause$|^ pause\b|\bpause\b/.test(low) && !/\bplay\b/.test(low)) { await say('control_playback', { action: 'pause' }); r = await MoetifyActionRegistry.execute('control_playback', { action: 'pause' }); return { text: r.ok ? 'Paused.' : (r.error || 'Nothing to pause.') }; }
    if (/\b(resume|continue|unpause)\b/.test(low)) { await say('control_playback', { action: 'resume' }); r = await MoetifyActionRegistry.execute('control_playback', { action: 'resume' }); return { text: r.ok ? 'Resumed.' : (r.error || 'Nothing to resume.') }; }
    if (/\b(next|skip)( song| track)?\b/.test(low) && !/\bto\b/.test(low)) { await say('control_playback', { action: 'next' }); r = await MoetifyActionRegistry.execute('control_playback', { action: 'next' }); return { text: r.ok ? 'Next track.' : 'Could not skip.' }; }
    if (/\b(previous|prev|go back a song|last song)\b/.test(low)) { await say('control_playback', { action: 'previous' }); r = await MoetifyActionRegistry.execute('control_playback', { action: 'previous' }); return { text: r.ok ? 'Previous track.' : 'Could not go back.' }; }
    if (/\bshuffle\b/.test(low)) { var on = !/\boff\b|disable/.test(low); var act = on ? 'shuffle_on' : 'shuffle_off'; await say('control_playback', { action: act }); r = await MoetifyActionRegistry.execute('control_playback', { action: act }); return { text: 'Shuffle ' + (on ? 'on' : 'off') + '.' }; }
    if (/\brepeat (one|1|this song|current)\b/.test(low)) { await say('control_playback', { action: 'repeat_one' }); await MoetifyActionRegistry.execute('control_playback', { action: 'repeat_one' }); return { text: 'Repeating this song.' }; }
    /* 6) playlists */
    if (/\b(create|make|build|new)\s+(a\s+)?playlist\b/.test(low)) {
      m = text.match(/(?:named|called)\s*["“']?([^"”']+?)["”']?(?:\s+with|\s+of|\s+featuring|\s+containing|$)/i) || text.match(/playlist\s+["“']([^"”']+)["”']/i);
      var pname = m ? m[1].trim() : 'AI Playlist';
      var withSongs = (text.match(/\b(?:with|of|featuring|containing|songs?|tracks?)\s*:?\s*(.+)$/i) || [])[1] || '';
      if (m && withSongs && withSongs.trim() === m[1].trim()) withSongs = '';
      var songs = withSongs.split(/,|\band\b/).map(function (x) { return x.replace(/^\s*(songs?|tracks?)\s+/i, '').replace(/[.?!]+$/, '').trim(); }).filter(function (x) { return x.length > 1; }).slice(0, 15);
      if (!songs.length) { var curT = MoetifyActionRegistry.currentTrack(); if (curT) songs = [curT.title + ' - ' + curT.artist]; }
      await say('create_playlist', { name: pname, song_names: songs });
      r = await MoetifyActionRegistry.execute('create_playlist', { name: pname, song_names: songs });
      if (!r.ok) return { text: r.error || 'Could not create that playlist.' };
      return { text: 'Created playlist **' + r.name + '** with ' + r.added + ' song' + (r.added === 1 ? '' : 's') + (r.notFound && r.notFound.length ? ' (' + r.notFound.length + ' not found)' : '') + '.' };
    }
    /* 7) queue */
    if (/\b(add|queue|put)\b.*\b(to|in|into)\b.*\b(queue|up next)\b/.test(low) || /^ ?queue /.test(low)) {
      m = text.match(/\b(?:add|queue|put)\s+(.+?)\s+(?:to|in|into)\s+(?:the\s+|my\s+)?(?:queue|up next)/i) || text.match(/^\s*queue\s+(.+)$/i);
      if (m) { var q = m[1].trim(); await say('queue_song', { song_name: q }); r = await MoetifyActionRegistry.execute('queue_song', { song_name: q }); return { text: r.ok ? 'Queued **' + r.queued + '** (' + r.where + '). Current song keeps playing.' : (r.error || r.message || 'Could not queue that.') }; }
    }
    /* 8) explicit play */
    if (/^\s*play\b|^\s*(?:put on|start)\b/.test(low) || /\bplay\b.*\b(now|right now)\b/.test(low)) {
      m = text.match(/^\s*(?:play|put on|start)\s+(?:the\s+song\s+|song\s+)?(.+?)(?:\s+by\s+(.+?))?(?:\s+now)?[.?!]*\s*$/i);
      if (m && !/\b(chill|something|music|songs|vibe|mood|recommend)\b/i.test(m[1])) {
        var title = m[1].trim(), art = (m[2] || '').replace(/^the\s+/i, '').replace(/\s+band$/i, '').trim();
        title = title.replace(/\s+on (moetify|spotify)$/i, '').trim();
        await say('play_song', { song_name: title, artist: art });
        r = await MoetifyActionRegistry.execute('play_song', { song_name: title, artist: art });
        if (r.ok) return { text: 'Playing **' + r.playing + '** by ' + r.artist + '.' };
        return { text: r.error || 'Could not find that song.' };
      }
    }
    /* 9) mood / vibe / recommendation / queue building */
    var moodWord = (low.match(/\b(tired|sleepy|happy|heartbroken|sad|angry|stressed|anxious|chill|relaxed|hype|excited|lonely|romantic|focused|motivated|studying|study)\b/) || [])[1];
    var themeMatch = text.match(/\b(?:for|build|give me|make|need|want|play)\b(.+?)\b(?:songs?|music|playlist|queue|vibe|mix)\b/i);
    if (moodWord || themeMatch || /\b(recommend|suggest|what should i (listen|play)|something to listen|vibe|build .*queue|smart queue|dj)\b/.test(low)) {
      var theme = themeMatch && themeMatch[1] ? themeMatch[1].trim().replace(/^(me|a|some|the)\s+/i, '') : (moodWord ? moodWord + ' ' + (/\b(late night|drive|gym|workout|party|study)\b/.test(low) ? (low.match(/\b(late night|drive|gym|workout|party|study)\b/) || [])[1] : 'vibe') : 'for you');
      var energy = /tired|sad|heartbroken|lonely|chill|sleepy|relaxed|study|studying|calm/.test((moodWord || '') + low) ? 'low' : /hype|gym|workout|party|excited|angry|motivated/.test((moodWord || '') + low) ? 'high' : 'medium';
      await say('get_user_taste_profile', {});
      await MoetifyActionRegistry.execute('get_user_taste_profile', {});
      await say('build_smart_queue', { theme: theme, mood: moodWord || '', energy_level: energy, track_count: 6 });
      r = await MoetifyActionRegistry.execute('build_smart_queue', { theme: theme, mood: moodWord || '', energy_level: energy, track_count: 6 });
      if (!r.ok) return { text: 'I could not build that queue right now — check your connection and try again.' };
      return { text: 'Feeling ' + (moodWord || theme) + ' — here are ' + r.count + ' songs tuned to that vibe (' + r.familiar + ' familiar, ' + r.fresh + ' fresh). Nothing is playing yet. Want me to add these to your Up Next queue or play the first one?' };
    }
    /* 10) post text directly */
    if (/\b(post|share|publish)\b.*\b(feed|profile|moetify)\b|^\s*post\s+/.test(low) && !/\bsend\b/.test(low)) {
      m = text.match(/(?:post|share|publish)\s+(?:that|this|it)?\s*[:\-]?\s*["“']?(.+?)["”']?(?:\s+with\s+(?:this|current|the)?\s*song)?[.?!]*$/i);
      var caption = m ? m[1].trim() : 'Now playing on MOETIFY';
      return { text: 'Ready to post — tap confirm below and it goes live on your feed.', pending: { name: 'create_social_post', args: { caption: caption, song_name: 'current', mood_tag: 'nowplaying' } } };
    }
    /* 11) general fallback: legacy on-device brain (facts, trivia, app commands) */
    var legacy = await legacyAnswer(text);
    /* v3.1.6: legacy brain returns {text,...}; never leak an object into the bubble */
    if (legacy && typeof legacy === 'object') {
      var out = Object.assign({}, legacy);
      out.text = String(legacy.text == null ? '' : legacy.text);
      if (!Array.isArray(out.tracks)) delete out.tracks;
      return out;
    }
    if (legacy) return { text: String(legacy) };
    return { text: 'I\'m here. I can play songs, build smart queues, change settings, send song DMs, make memes and post them, or just chat — what do you need?' };
  }

  var busy = false;
  async function send(userText, emit) {
    var text = String(userText || '').trim();
    if (!text) return null;
    var say = typeof emit === 'function' ? emit : function () {};
    if (busy) return { text: 'One sec — still finishing the last thing.' };
    busy = true;
    convo.push({ role: 'user', text: text });
    var out = null;
    try {
      say('status', { label: 'Thinking…' });
      var g = await geminiTurn(text, say);
      if (g && g.upgraded) out = { text: g.text || 'Done.', pending: g.pending || null, engine: 'gemini' };
      else out = await localTurn(text, say);
      var reply = out.text || 'Done.';
      convo.push({ role: 'bot', text: reply });
      if (out.pending) convo.push({ role: 'pending', text: '[Awaiting user confirmation for ' + out.pending.name + ']' });
      saveHistory(convo);
      say('status', { label: '' });
      return out;
    } catch (e) {
      out = { text: 'Something glitched on that one — try again.', engine: 'error' };
      say('status', { label: '' });
      return out;
    } finally { busy = false; }
  }
  async function confirm(pending) {
    if (!pending || !pending.name) return { ok: false, error: 'Nothing to confirm.' };
    var r = await MoetifyActionRegistry.executeConfirmed(pending.name, pending.args || {});
    convo.push({ role: 'bot', text: r && r.ok ? 'Posted to your feed.' : ('Could not post: ' + ((r && r.error) || 'unknown error')) });
    saveHistory(convo);
    return r;
  }
  function reset() { convo = []; saveHistory(convo); }

  window.MoetifyAgent = {
    send: send, confirm: confirm, reset: reset,
    get history() { return convo; },
    systemInstruction: SYSTEM_INSTRUCTION,
    appContext: appContextText,
    _toGemini: toGeminiContents,
    _localTurn: localTurn,
    MAX_TOOL_STEPS: MAX_TOOL_STEPS
  };
})();
