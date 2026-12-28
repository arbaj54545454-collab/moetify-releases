/* MOETIFY · AI Assistant Sheet (v3.1.3)
   Sleek bottom-sheet chat UI for Moetify AI: bubbles, live tool status chips,
   suggestion cards (+ Queue / Play), queue preview banner, confirmation cards
   for public actions, image previews and quick-action starter chips. */
(function () {
  'use strict';
  var legacy = window.MoetifyAI || { open: function () {}, ask: function () {}, answer: function () { return ''; } };
  window.MoetifyAILegacy = legacy;

  var wrap = null, chatEl = null, inputEl = null, chipsEl = null, sendBtn = null, statusEl = null;
  var messages = []; /* {role:'user'|'bot'|'tool'|'pending', text, tools:[], pending, resolved, image, suggestions} */
  var currentTools = null; /* live tool list on the active bot message */
  var pendingCards = [];
  var listening = false;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function fmt(t) {
    return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  }
  function ico(n, s) {
    var p = { send: '<path d="M3 11l18-8-8 18-2-7-8-3z"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>', plus: '<path d="M12 5v14M5 12h14"/>', play: '<path d="M8 5l11 7-11 7z"/>', check: '<path d="M4 12l5 5L20 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>' }[n] || '';
    return '<svg viewBox="0 0 24 24" width="' + (s || 18) + '" height="' + (s || 18) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  }

  var QUICK = [
    { label: 'Meme & post it', icon: 'spark', text: 'Make a funny meme about late night studying, attach Starboy, and post it with caption "3am grind"' },
    { label: 'Play chill music', icon: 'play', text: 'Play chill music' },
    { label: 'Build gym queue', icon: 'plus', text: 'Build a gym queue' },
    { label: 'Dark mode on', icon: 'check', text: 'Dark mode on' },
    { label: 'My stats', icon: 'spark', text: 'Show my listening stats' }
  ];

  function mount() {
    if (wrap) return;
    wrap = document.createElement('div');
    wrap.className = 'ai3-wrap';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', 'Moetify AI');
    wrap.innerHTML =
      '<div class="ai3-scrim" data-ai3-close></div>' +
      '<div class="ai3-panel">' +
        '<div class="ai3-head">' +
          '<div class="ai3-brand"><span class="ai3-logo">' + ((window.U && U.ico) ? U.ico('ai', 20) : ico('spark', 18)) + '</span><div><b>MOETIFY AI</b><em id="ai3-status">Music Taste AI · ready</em></div></div>' +
          '<button class="ai3-x" type="button" data-ai3-close aria-label="Close">' + ico('close', 18) + '</button>' +
        '</div>' +
        '<div class="ai3-chat" id="ai3-chat"></div>' +
        '<div class="ai3-chips" id="ai3-chips"></div>' +
        '<form class="ai3-form" id="ai3-form" autocomplete="off">' +
          '<input id="ai3-input" class="ai3-input" type="text" placeholder="Ask anything or tell me what to do…" maxlength="1200" enterkeyhint="send">' +
          '<button class="ai3-send" id="ai3-send" type="submit" aria-label="Send">' + ico('send', 18) + '</button>' +
        '</form>' +
      '</div>';
    document.body.appendChild(wrap);
    chatEl = wrap.querySelector('#ai3-chat');
    inputEl = wrap.querySelector('#ai3-input');
    chipsEl = wrap.querySelector('#ai3-chips');
    sendBtn = wrap.querySelector('#ai3-send');
    statusEl = wrap.querySelector('#ai3-status');
    chipsEl.innerHTML = QUICK.map(function (q, i) { return '<button class="ai3-chip" type="button" data-ai3-quick="' + i + '">' + esc(q.label) + '</button>'; }).join('');
    wrap.addEventListener('click', onClick);
    wrap.querySelector('#ai3-form').addEventListener('submit', function (e) { e.preventDefault(); submit(inputEl.value); });
    inputEl.addEventListener('focus', function () { setTimeout(function () { try { chatEl.scrollTop = chatEl.scrollHeight; } catch (e) {} }, 260); });
    if (!listening) {
      listening = true;
      window.addEventListener('moetify-ai:preview', onPreviewEvent);
    }
  }
  function open() {
    mount();
    wrap.classList.add('open');
    document.documentElement.classList.add('ai3-open');
    if (!messages.length) {
      messages.push({ role: 'bot', text: 'Hey — I\'m **Moetify AI**. Ask me anything, or tell me to play music, build a smart queue, change settings, send a song to a friend, or make a meme and post it. I never interrupt what\'s playing unless you say so.', tools: [], greeting: true });
    }
    render();
    try { inputEl.blur(); } catch (e) {}
    return { close: close };
  }
  function close() {
    if (!wrap) return;
    wrap.classList.remove('open');
    document.documentElement.classList.remove('ai3-open');
    try { inputEl && inputEl.blur(); } catch (e) {}
  }
  function isOpen() { return !!(wrap && wrap.classList.contains('open')); }
  /* v3.1.6: hardware / in-app Back closes the sheet only, never pops the tab */
  (function hookBack() {
    var prev = window.moetifyBack;
    if (typeof prev !== 'function' || prev.__ai3Back) return;
    var wrapped = function () {
      if (isOpen()) { close(); return true; }
      return prev.apply(this, arguments);
    };
    wrapped.__ai3Back = true;
    window.moetifyBack = wrapped;
  })();
  function setStatus(t) { if (statusEl) statusEl.textContent = t || 'Music Taste AI · ready'; }

  function submit(preset) {
    var text = String(preset != null ? preset : (inputEl ? inputEl.value : '')).trim();
    if (!text) return;
    if (inputEl) inputEl.value = '';
    messages.push({ role: 'user', text: text });
    var bot = { role: 'bot', text: '', tools: [], pending: null, thinking: true };
    messages.push(bot);
    currentTools = bot;
    render();
    setStatus('Thinking…');
    MoetifyAgent.send(text, function (ev, data) {
      if (ev === 'status') { if (data.label === '') setStatus(''); else setStatus(data.label); }
      if (ev === 'tool') {
        bot.tools.push({ name: data.name, label: data.label || 'Working…', done: false });
        setStatus(data.label || 'Working…');
        render();
      }
    }).then(function (res) {
      bot.thinking = false;
      var rtxt = res && res.text;
      if (rtxt && typeof rtxt === 'object') rtxt = rtxt.text != null ? rtxt.text : '';
      bot.text = (rtxt == null ? '' : String(rtxt)) || 'Done.';
      bot.engine = res && res.engine;
      bot.image = res && res.image;
      bot.tools.forEach(function (t) { t.done = true; });
      if (res && res.pending) { bot.pending = res.pending; bot.pendingOptional = !!res.pending.optional; bot.resolved = false; }
      setStatus('');
      render();
      if (res && Array.isArray(res.suggestions)) { /* preview event handles cards */ }
      if (bot.image && !(res.pending && !res.pendingOptional)) { /* show generated image above text */ }
    }).catch(function () {
      bot.thinking = false; bot.text = 'Something glitched — try again.'; setStatus(''); render();
    });
  }

  function onPreviewEvent() { render(); }
  function previewSnapshot() {
    try { return window.MoetifyActionRegistry ? MoetifyActionRegistry.preview : { suggestions: [], queue: [] }; } catch (e) { return { suggestions: [], queue: [] }; }
  }
  function suggestionCardsHtml() {
    var p = previewSnapshot();
    if (!p.suggestions || !p.suggestions.length) return '';
    var cards = p.suggestions.map(function (s, i) {
      var t = s.track || {};
      return '<div class="ai3-sug" data-vid="' + esc(t.video_id) + '">' +
        (t.thumbnail ? '<img src="' + esc(t.thumbnail) + '" alt="" loading="lazy" onerror="this.remove()">' : '<span class="ai3-sug-ph">' + ico('spark', 18) + '</span>') +
        '<div class="ai3-sug-tx"><b>' + esc(t.title || 'Track') + '</b><em>' + esc(t.artist || '') + '</em><small>' + esc(s.reason || '') + '</small></div>' +
        '<div class="ai3-sug-bt"><button type="button" class="ai3-mini" data-ai3-queue="' + esc(t.video_id) + '">+ Queue</button><button type="button" class="ai3-mini primary" data-ai3-play="' + esc(t.video_id) + '">' + ico('play', 12) + ' Play</button></div>' +
      '</div>';
    }).join('');
    var banner = '<div class="ai3-qbanner"><span>' + p.suggestions.length + ' song' + (p.suggestions.length === 1 ? '' : 's') + ' ready' + (p.theme ? ' · ' + esc(p.theme) : '') + '</span>' +
      '<button type="button" class="ai3-mini" data-ai3-addall>Add all to Up Next</button>' +
      '<button type="button" class="ai3-mini primary" data-ai3-playfirst>Play first</button></div>';
    return '<div class="ai3-sugwrap">' + banner + cards + '</div>';
  }

  function render() {
    if (!chatEl) return;
    var html = '';
    messages.forEach(function (m, mi) {
      if (m.role === 'user') { html += '<div class="ai3-row user"><div class="ai3-bub user">' + fmt(m.text) + '</div></div>'; return; }
      if (m.role !== 'bot') return;
      html += '<div class="ai3-row bot">';
      if (m.tools && m.tools.length) {
        html += '<div class="ai3-tools">' + m.tools.map(function (t) {
          return '<span class="ai3-tool' + (t.done ? ' done' : ' run') + '"><i>' + ico(t.done ? 'check' : 'spark', 12) + '</i>' + esc(t.label) + '</span>';
        }).join('') + '</div>';
      }
      if (m.image) html += '<div class="ai3-img"><img src="' + esc(m.image) + '" alt="Generated image" loading="lazy"></div>';
      if (m.thinking && !m.text) html += '<div class="ai3-bub bot thinking"><span class="ai3-dots"><i></i><i></i><i></i></span> Working on it…</div>';
      if (m.text) html += '<div class="ai3-bub bot">' + fmt(m.text) + '</div>';
      if (m.pending && !m.resolved) {
        var pa = m.pending.args || {};
        var summary = m.pending.name === 'create_social_post'
          ? 'Post to feed' + (pa.caption ? ' · "' + String(pa.caption).slice(0, 90) + '"' : '') + (pa.song_name ? ' · song: ' + String(pa.song_name).slice(0, 40) : '')
          : m.pending.name;
        html += '<div class="ai3-confirm" data-mi="' + mi + '"><b>Confirm: ' + esc(summary) + '</b>' +
          (pa.image_url ? '<img src="' + esc(pa.image_url) + '" alt="" loading="lazy">' : '') +
          '<div class="ai3-confirm-bt"><button type="button" class="ai3-mini" data-ai3-cancel="' + mi + '">Cancel</button><button type="button" class="ai3-mini primary" data-ai3-confirm="' + mi + '">' + ico('check', 13) + ' Confirm &amp; Post</button></div></div>';
      }
      if (m.resolved) html += '<div class="ai3-donechip">' + (m.resolveOk ? ico('check', 12) + ' Posted to feed' : ico('x', 12) + ' Cancelled') + '</div>';
      html += '</div>';
    });
    html += suggestionCardsHtml();
    chatEl.innerHTML = html;
    /* v3.1.6: always pin to the newest message after layout settles */
    var pin = function () { try { chatEl.scrollTop = chatEl.scrollHeight; } catch (e) {} };
    pin();
    if (window.requestAnimationFrame) requestAnimationFrame(function () { pin(); requestAnimationFrame(pin); });
    setTimeout(pin, 120);
  }

  async function onClick(e) {
    var t = e.target;
    if (t.closest('[data-ai3-close]')) { close(); return; }
    var q = t.closest('[data-ai3-quick]');
    if (q) {
      var item = QUICK[Number(q.dataset.ai3Quick)]; if (item) submit(item.text); return;
    }
    var c = t.closest('[data-ai3-confirm]');
    if (c) {
      var mi = Number(c.dataset.ai3Confirm); var m = messages[mi];
      if (!m || !m.pending || m.resolved) return;
      c.disabled = true; c.textContent = 'Posting…';
      var r = await MoetifyAgent.confirm(m.pending);
      m.resolved = true; m.resolveOk = !!(r && r.ok);
      if (m.resolveOk) {
        messages.push({ role: 'bot', text: '✅ Posted to your feed' + (r.caption ? ': "' + r.caption.slice(0, 110) + '"' : '') + '.', tools: [] });
      } else {
        messages.push({ role: 'bot', text: 'Could not post: ' + ((r && r.error) || 'unknown error'), tools: [] });
      }
      render(); return;
    }
    var cx = t.closest('[data-ai3-cancel]');
    if (cx) {
      var ci = Number(cx.dataset.ai3Cancel); var cm = messages[ci];
      if (cm && cm.pending && !cm.resolved) { cm.resolved = true; cm.resolveOk = false; render(); }
      return;
    }
    var qb = t.closest('[data-ai3-queue]');
    if (qb) {
      var vid = qb.dataset.ai3Queue;
      qb.disabled = true; qb.textContent = 'Adding…';
      var rr = await MoetifyActionRegistry.execute('add_to_queue', { track_ids: [vid], position: 'end' });
      qb.textContent = rr && rr.ok ? '✓ Queued' : 'Failed'; return;
    }
    var pb = t.closest('[data-ai3-play]');
    if (pb) {
      var pvid = pb.dataset.ai3Play;
      var p = previewSnapshot();
      var hit = (p.suggestions || []).find(function (x) { return x.track.video_id === pvid; });
      if (!hit) return;
      var res = await MoetifyActionRegistry.execute('play_song', { song_name: hit.track.title, artist: hit.track.artist });
      pb.innerHTML = res && res.ok ? 'Playing' : 'Retry'; return;
    }
    if (t.closest('[data-ai3-addall]')) {
      var pa = previewSnapshot();
      var ids = (pa.suggestions || []).map(function (x) { return x.track.video_id; });
      if (!ids.length) return;
      var ra = await MoetifyActionRegistry.execute('add_to_queue', { track_ids: ids, position: 'end' });
      messages.push({ role: 'bot', text: ra && ra.ok ? 'Added ' + ra.added + ' songs to Up Next' + (ra.autoPlayed ? '' : ' — current song keeps playing.') : 'Could not queue those right now.', tools: [] });
      render(); return;
    }
    if (t.closest('[data-ai3-playfirst]')) {
      var pf = previewSnapshot();
      var first = (pf.suggestions || [])[0];
      if (first) { await MoetifyActionRegistry.execute('play_song', { song_name: first.track.title, artist: first.track.artist }); }
      return;
    }
  }

  window.MoetifyAI = {
    open: open,
    close: close,
    isOpen: isOpen,
    ask: function (text) { open(); submit(text); },
    answer: function (text) { return legacy.answer ? legacy.answer(text) : ''; },
    _messages: function () { return messages; }
  };
})();
