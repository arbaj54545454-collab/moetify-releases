/* MOETIFY · Meme & Image Helper (v3.1.3)
   Generates a custom image/meme (Gemini image model when available, a polished
   local canvas renderer as fallback), uploads it to Firebase Storage when an
   auth token exists, and returns a compact { imageUrl } string. Raw blobs never
   leave this module. */
(function () {
  'use strict';

  function cfg() {
    try { return window.MOETIFY_FIREBASE || {}; } catch (e) { return {}; }
  }
  function apiKey() {
    var k = '';
    try { k = localStorage.getItem('moetify.gemini.key') || ''; } catch (e) {}
    if (!k) { try { k = localStorage.getItem('moetify.ai.key') || ''; } catch (e) {} }
    if (!k) { try { k = window.MOETIFY_GEMINI_KEY || ''; } catch (e) {} }
    if (!k) k = cfg().apiKey || '';
    return String(k || '').trim();
  }
  function uid() {
    try {
      var s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session();
      if (s && s.email) return String(s.email).toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 40);
      var u = window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user();
      if (u && u.id) return String(u.id).toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 40);
    } catch (e) {}
    return 'guest';
  }

  async function geminiImage(prompt) {
    var key = apiKey();
    if (!key) return null;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 24000) : 0;
    try {
      var models = ['gemini-2.5-flash-image', 'gemini-2.0-flash-preview-image-generation'];
      for (var i = 0; i < models.length; i++) {
        var res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent?key=' + encodeURIComponent(key), {
          method: 'POST', signal: ctrl ? ctrl.signal : undefined,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
          })
        });
        if (!res.ok) continue;
        var data = await res.json();
        var parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
        for (var j = 0; j < parts.length; j++) {
          var inline = parts[j].inlineData || parts[j].inline_data;
          if (inline && inline.data) {
            var mime = inline.mimeType || inline.mime_type || 'image/png';
            return 'data:' + mime + ';base64,' + inline.data;
          }
        }
      }
    } catch (e) {}
    finally { if (timer) clearTimeout(timer); }
    return null;
  }

  var STYLES = {
    neon: ['#2b0a4a', '#0b1030', '#ff4fd8', '#4de8ff'],
    dark: ['#16161c', '#050508', '#f4f4f5', '#a1a1aa'],
    retro: ['#ff9966', '#ff5e62', '#1b1035', '#fff3c4'],
    meme: ['#f7f7f2', '#ffffff', '#111111', '#ff2e63'],
    cinematic: ['#0f2027', '#203a43', '#f6d365', '#ffffff'],
    kawaii: ['#ffd6e7', '#d7c4ff', '#5b3a70', '#ff5d9e'],
    fire: ['#1a0500', '#3b0a00', '#ff8a00', '#ffe066']
  };

  function wrapLines(ctx, text, maxWidth, maxLines) {
    var words = String(text || '').trim().split(/\s+/).filter(Boolean);
    var lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var trial = cur ? cur + ' ' + words[i] : words[i];
      if (ctx.measureText(trial).width > maxWidth && cur) { lines.push(cur); cur = words[i]; }
      else cur = trial;
      if (lines.length >= maxLines) break;
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    return lines;
  }
  function drawBubbleText(ctx, text, x, y, maxWidth, size, top, fill, stroke) {
    if (!text) return y;
    ctx.font = '900 ' + size + 'px Impact, "Arial Black", "Anton", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var maxLines = 3;
    var lines = wrapLines(ctx, text, maxWidth, maxLines);
    var lh = size * 1.04;
    var startY = top ? y + (lines.length > 1 ? 0 : lh * 0.25) : y;
    lines.forEach(function (ln, i) {
      var ly = startY + i * lh;
      ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(6, size * 0.13); ctx.strokeStyle = stroke || '#000';
      ctx.strokeText(ln.toUpperCase(), x, ly);
      ctx.fillStyle = fill || '#fff';
      ctx.fillText(ln.toUpperCase(), x, ly);
    });
    return lines.length;
  }

  function renderLocalMeme(o) {
    var W = 720, H = 720;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    var pal = STYLES[o.style] || STYLES.neon;
    var g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, pal[0]); g.addColorStop(1, pal[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    /* soft glowing orbs for depth */
    for (var i = 0; i < 5; i++) {
      var rg = ctx.createRadialGradient(120 + i * 150, 120 + (i % 2) * 420, 10, 120 + i * 150, 120 + (i % 2) * 420, 230);
      rg.addColorStop(0, (i % 2 ? pal[2] : pal[3]) + '55');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    }
    /* translucent panel behind the prompt so the idea reads even without a model image */
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    roundRect(ctx, 54, 210, W - 108, 300, 36); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2; ctx.stroke();
    var prompt = String(o.prompt || '').trim();
    if (prompt) {
      ctx.font = '600 30px "Sora", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var pl = wrapLines(ctx, prompt, W - 170, 5);
      var py = H / 2 - (pl.length - 1) * 21;
      ctx.fillStyle = '#ffffff';
      pl.forEach(function (ln, idx) { ctx.fillText(ln, W / 2, py + idx * 42); });
    }
    var topText = o.meme_top_text || (prompt ? '' : 'MOETIFY AI');
    var botText = o.meme_bottom_text || (!topText ? 'TUNED TO YOUR VIBE' : '');
    if (topText) drawBubbleText(ctx, topText, W / 2, 78, W - 90, 58, true, '#ffffff', '#000000');
    if (botText) {
      ctx.font = '900 58px Impact, "Arial Black", system-ui, sans-serif';
      var mb = wrapLines(ctx, botText, W - 90, 3);
      var by = H - 80 - (mb.length - 1) * 58;
      drawBubbleText(ctx, botText, W / 2, by, W - 90, 58, false, pal[2] || '#ffffff', '#000000');
    }
    /* brand stamp */
    ctx.font = '700 20px "Sora", system-ui, sans-serif';
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText('MOETIFY AI', W - 28, H - 24);
    try { return c.toDataURL('image/jpeg', 0.86); } catch (e) { try { return c.toDataURL('image/png'); } catch (e2) { return ''; } }
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  function dataUrlToBlob(dataUrl) {
    var parts = String(dataUrl).split(',');
    var mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'image/png';
    var bin = atob(parts[1] || '');
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  async function uploadToStorage(imageUrl) {
    try {
      if (!/^data:image\//.test(imageUrl)) return imageUrl;
      var fb = window.firebase;
      var user = fb && fb.auth && fb.auth().currentUser;
      var bucket = (cfg().storageBucket || '').trim();
      if (!user || !bucket || typeof user.getIdToken !== 'function') return imageUrl;
      var token = await user.getIdToken();
      if (!token) return imageUrl;
      var blob = dataUrlToBlob(imageUrl);
      var path = 'memes/' + uid() + '/' + Date.now() + '.png';
      var url = 'https://firebasestorage.googleapis.com/v0/b/' + encodeURIComponent(bucket) + '/o?uploadType=media&name=' + encodeURIComponent(path);
      var res = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': blob.type || 'image/png' }, body: blob });
      if (!res.ok) return imageUrl;
      var meta = await res.json();
      var dl = 'https://firebasestorage.googleapis.com/v0/b/' + encodeURIComponent(bucket) + '/o/' + encodeURIComponent(meta.name || path) + '?alt=media&token=' + encodeURIComponent(meta.downloadTokens || '');
      return dl;
    } catch (e) { return imageUrl; }
  }

  async function generateImageOrMeme(args) {
    var o = args || {};
    var prompt = String(o.prompt || '').slice(0, 600).trim();
    var top = String(o.meme_top_text || '').slice(0, 80).trim();
    var bottom = String(o.meme_bottom_text || '').slice(0, 80).trim();
    var style = String(o.style || 'neon').toLowerCase();
    if (!STYLES[style]) style = 'neon';
    if (!prompt && !top && !bottom) return { ok: false, error: 'Give a prompt or meme text to generate.' };
    var fullPrompt = 'Create a crisp, shareable social media meme image (no real celebrities, no minors). Style: ' + style + '. ' +
      (prompt ? 'Scene/idea: ' + prompt + '. ' : '') +
      (top ? 'Top caption text exactly: "' + top + '". ' : '') +
      (bottom ? 'Bottom caption text exactly: "' + bottom + '". ' : '') +
      'Bold readable typography, strong composition, safe for a music social feed.';
    var out = await geminiImage(fullPrompt);
    var source = 'gemini';
    if (!out || out.length > 1450 * 1024) {
      out = renderLocalMeme({ prompt: prompt || top, meme_top_text: top, meme_bottom_text: bottom || (top ? '' : 'MOETIFY AI'), style: style });
      source = out ? 'canvas' : 'none';
    }
    if (!out) return { ok: false, error: 'Image generation did not return an image — try again.' };
    var uploaded = await uploadToStorage(out);
    return { ok: true, imageUrl: uploaded, source: source, style: style, prompt: prompt, meme_top_text: top, meme_bottom_text: bottom };
  }

  window.MemeAndImageHelper = { generateImageOrMeme, renderLocalMeme, apiKey, uploadToStorage, STYLES };
})();
