/* MOETIFY · Gemini Tool Declarations (v3.1.3)
   Strict function schemas for the Moetify AI agent. Every tool the model may
   call is declared here; anything not on this list is rejected by the registry. */
(function () {
  'use strict';
  var S = { STRING: 'STRING', NUMBER: 'NUMBER', BOOLEAN: 'BOOLEAN', ARRAY: 'ARRAY', OBJECT: 'OBJECT' };

  var declarations = [
    {
      name: 'play_song',
      description: 'Search the MOETIFY catalog and immediately start playing a song. ONLY call this when the user explicitly asks to play something right now (e.g. "play X", "play X now", taps Play). Never call it for mood/vibe/recommendation requests — use suggest_songs or build_smart_queue instead.',
      parameters: { type: S.OBJECT, properties: {
        song_name: { type: S.STRING, description: 'Song title to search and play.' },
        artist: { type: S.STRING, description: 'Optional artist name to narrow the match.' }
      }, required: ['song_name'] }
    },
    {
      name: 'control_playback',
      description: 'Control the current playback session (pause, resume, next, previous, shuffle on/off, repeat one).',
      parameters: { type: S.OBJECT, properties: {
        action: { type: S.STRING, enum: ['pause', 'resume', 'next', 'previous', 'shuffle_on', 'shuffle_off', 'repeat_one'], description: 'Playback action to perform.' }
      }, required: ['action'] }
    },
    {
      name: 'queue_song',
      description: 'Add one track to the Up Next queue without interrupting the current song.',
      parameters: { type: S.OBJECT, properties: {
        song_name: { type: S.STRING, description: 'Song title to queue.' },
        artist: { type: S.STRING, description: 'Optional artist name.' },
        position: { type: S.STRING, enum: ['next', 'end'], description: 'Where in Up Next to insert the track. Default end.' }
      }, required: ['song_name'] }
    },
    {
      name: 'create_playlist',
      description: 'Create a new personal playlist and fill it with matching catalog tracks.',
      parameters: { type: S.OBJECT, properties: {
        name: { type: S.STRING, description: 'Playlist name.' },
        description: { type: S.STRING, description: 'Short playlist description.' },
        song_names: { type: S.ARRAY, items: { type: S.STRING }, description: 'Song titles (optionally "Title - Artist") to add.' }
      }, required: ['name', 'song_names'] }
    },
    {
      name: 'change_setting',
      description: 'Change an app setting and apply it instantly. Allowed keys: dark_mode (boolean), light_mode (boolean), theme (mono/rose/crimson/violet/emerald/rainbow/sapphire/aurora/gold/neon/titanium), audio_quality (360/480/720), notifications (boolean), autoplay (boolean), data_saver (boolean), smooth_mode (boolean), extreme_mode (boolean), haptics (boolean), motion (boolean), glow (full/soft/off), private_account (boolean), always_video (boolean).',
      parameters: { type: S.OBJECT, properties: {
        setting_key: { type: S.STRING, enum: ['dark_mode', 'light_mode', 'theme', 'audio_quality', 'notifications', 'autoplay', 'data_saver', 'smooth_mode', 'extreme_mode', 'haptics', 'motion', 'glow', 'private_account', 'always_video'] },
        value: { type: S.STRING, description: 'New value as a string or boolean (e.g. "true", "false", "720", "violet").' }
      }, required: ['setting_key', 'value'] }
    },
    {
      name: 'send_song_dm',
      description: 'Send a song card in a direct message to another MOETIFY listener. Use the currently playing song when the user says "this song".',
      parameters: { type: S.OBJECT, properties: {
        recipient_username: { type: S.STRING, description: 'Recipient username, display name or email.' },
        song_name: { type: S.STRING, description: 'Song title; omit or use "current" for the currently playing track.' },
        artist: { type: S.STRING, description: 'Optional artist filter.' },
        message: { type: S.STRING, description: 'Optional short message with the song.' }
      }, required: ['recipient_username'] }
    },
    {
      name: 'generate_image_or_meme',
      description: 'Generate a custom image or meme from a prompt and optional top/bottom text. Returns { imageUrl } for use in a post or chat. Never pass raw image blobs to other tools.',
      parameters: { type: S.OBJECT, properties: {
        prompt: { type: S.STRING, description: 'What the image/meme shows.' },
        meme_top_text: { type: S.STRING, description: 'Optional top caption.' },
        meme_bottom_text: { type: S.STRING, description: 'Optional bottom punchline.' },
        style: { type: S.STRING, enum: ['neon', 'dark', 'retro', 'meme', 'cinematic', 'kawaii', 'fire'], description: 'Visual style.' }
      }, required: ['prompt'] }
    },
    {
      name: 'create_social_post',
      description: 'Publish a post to the MOETIFY social feed with optional attached song, generated image, and mood hashtag. This is a public action and ALWAYS requires the user to confirm before execution.',
      parameters: { type: S.OBJECT, properties: {
        caption: { type: S.STRING, description: 'Post caption text.' },
        song_name: { type: S.STRING, description: 'Optional song title; use "current" for the currently playing song.' },
        artist: { type: S.STRING, description: 'Optional artist for the attached song.' },
        image_url: { type: S.STRING, description: 'Optional imageUrl returned by generate_image_or_meme.' },
        mood_tag: { type: S.STRING, description: 'Optional mood hashtag, e.g. "3amgrind" or "heartbreak".' }
      }, required: ['caption'] }
    },
    {
      name: 'get_user_stats',
      description: 'Summarize the user\'s listening stats: top played songs, favorite artists/genres, mood history, and recent social likes/comments/posts.',
      parameters: { type: S.OBJECT, properties: {
        timeframe: { type: S.STRING, enum: ['day', 'week', 'month', 'all'], description: 'Stats window.' }
      }, required: ['timeframe'] }
    },
    {
      name: 'explain_or_chat',
      description: 'Answer any general knowledge question, music trivia, lyric meaning, advice or casual chat directly without forcing any app action or tool call.',
      parameters: { type: S.OBJECT, properties: {
        topic: { type: S.STRING, description: 'Optional topic label.' }
      } }
    },
    {
      name: 'get_user_taste_profile',
      description: 'Read the user\'s listeningProfile (recent plays, skips, favorite artists/genres, preferred energy by time of day, social signals) plus the current time of day. ALWAYS call this before recommending music or building a queue.',
      parameters: { type: S.OBJECT, properties: { uid: { type: S.STRING, description: 'Optional user id; defaults to the signed-in user.' } } }
    },
    {
      name: 'suggest_songs',
      description: 'Present 5-10 curated track suggestions as interactive cards, each with a one-line reason. NEVER auto-plays. The user chooses + Queue or Play on a card.',
      parameters: { type: S.OBJECT, properties: {
        songs: { type: S.ARRAY, items: { type: S.OBJECT, properties: {
          title: { type: S.STRING }, artist: { type: S.STRING }, reason: { type: S.STRING, description: 'One-line "Why you\'ll like this".' }
        }, required: ['title', 'reason'] }, description: 'Curated song suggestions.' },
        reason: { type: S.STRING, description: 'Short vibe summary for the whole set.' }
      }, required: ['songs', 'reason'] }
    },
    {
      name: 'add_to_queue',
      description: 'Add selected songs to the Up Next queue without changing the currently playing track. If nothing is playing they go to a preview queue the user can start explicitly.',
      parameters: { type: S.OBJECT, properties: {
        track_ids: { type: S.ARRAY, items: { type: S.STRING }, description: 'Track ids (or "Title - Artist" queries) to add.' },
        position: { type: S.STRING, enum: ['next', 'end'], description: 'Insert after current track or at the end.' }
      }, required: ['track_ids'] }
    },
    {
      name: 'build_smart_queue',
      description: 'Build a cohesive, smoothly flowing queue preview mixing ~70% familiar taste with ~30% fresh discoveries. Saves to preview state only — NEVER auto-plays and never interrupts current playback.',
      parameters: { type: S.OBJECT, properties: {
        theme: { type: S.STRING, description: 'Queue theme, e.g. "late night drive", "gym", "heartbreak".' },
        mood: { type: S.STRING, description: 'Mood label, e.g. sad, happy, tired, hype, chill.' },
        energy_level: { type: S.STRING, enum: ['low', 'medium', 'high'], description: 'Desired energy arc.' },
        track_count: { type: S.NUMBER, description: 'How many tracks (3-15). Default 8.' }
      }, required: ['theme'] }
    },
    {
      name: 'record_feedback',
      description: 'Save user feedback about a track (like, dislike, skip_reason, save) so future recommendations get smarter.',
      parameters: { type: S.OBJECT, properties: {
        track_id: { type: S.STRING, description: 'Track id (video_id).' },
        feedback: { type: S.STRING, enum: ['like', 'dislike', 'skip_reason', 'save'] },
        note: { type: S.STRING, description: 'Optional skip reason or note.' }
      }, required: ['track_id', 'feedback'] }
    },
    {
      name: 'explain_recommendation',
      description: 'Explain why a specific track fits the user\'s taste, mood, or current queue.',
      parameters: { type: S.OBJECT, properties: {
        track_id: { type: S.STRING, description: 'Track id or title.' }
      }, required: ['track_id'] }
    }
  ];

  var PUBLIC_TOOLS = { create_social_post: true };
  var ENUMS = {};
  declarations.forEach(function (d) {
    if (d.parameters && d.parameters.properties) {
      Object.keys(d.parameters.properties).forEach(function (k) {
        var p = d.parameters.properties[k];
        if (p.enum) ENUMS[d.name + '.' + k] = p.enum.slice();
      });
    }
  });

  window.MoetifyGeminiTools = {
    declarations: declarations,
    publicTools: PUBLIC_TOOLS,
    enums: ENUMS,
    names: declarations.map(function (d) { return d.name; }),
    isValidName: function (n) { return declarations.some(function (d) { return d.name === n; }); },
    requiresConfirmation: function (n) { return !!PUBLIC_TOOLS[n]; }
  };
})();
