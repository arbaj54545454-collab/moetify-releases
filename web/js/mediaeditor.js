/* ==========================================================================
   MOETIFY v2.9.4 - mediaeditor.js
   Reusable crop / zoom / ratio editor for profile photos, covers and video
   covers. Pure client-side canvas; exports JPEG data URLs the caller hands to
   saveUser (which moves the bytes into the IndexedDB media vault).
   ========================================================================== */
(function () {
  'use strict';

  const RATIOS = {
    avatar: [['1:1', 1]],
    cover: [['Wide 3:1', 3], ['16:9', 16 / 9], ['4:3', 4 / 3], ['1:1', 1]],
  };

  let cur = null; /* single active editor */

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function open(opts) {
    const o = opts || {};
    if (cur) { try { cur.destroy(); } catch (e) {} cur = null; }
    const kind = o.kind === 'avatar' ? 'avatar' : 'cover';
    const isVideo = !!o.video;
    const ratios = o.ratios && o.ratios.length ? o.ratios : RATIOS[kind];
    const outW = kind === 'avatar' ? 512 : 1280;
    const quality = kind === 'avatar' ? 0.9 : 0.86;

    const el = document.createElement('div');
    el.className = 'med-ed' + (isVideo ? ' med-ed-video' : '');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', isVideo ? 'Crop video cover' : (kind === 'avatar' ? 'Crop profile photo' : 'Crop cover'));
    el.innerHTML = `
      <div class="med-ed-top">
        <button class="med-ed-btn ghost" type="button" data-med-cancel>Cancel</button>
        <b class="med-ed-title">${isVideo ? 'Cover video' : (kind === 'avatar' ? 'Profile photo' : 'Cover image')}</b>
        <button class="med-ed-btn primary" type="button" data-med-done ${isVideo ? 'disabled' : ''}>${isVideo ? 'Record' : 'Done'}</button>
      </div>
      <div class="med-ed-stage">
        <div class="med-ed-frame"><canvas class="med-ed-cvs"></canvas><span class="med-ed-grid" aria-hidden="true"></span></div>
      </div>
      <div class="med-ed-tools">
        <div class="med-ed-ratios" role="group" aria-label="Aspect ratio">
          ${ratios.map(([label, r], i) => `<button class="med-ed-chip${i === 0 ? ' on' : ''}" type="button" data-med-ratio="${i}" data-r="${r}" aria-pressed="${i === 0}">${label}</button>`).join('')}
        </div>
        <div class="med-ed-row">
          <span class="med-ed-zoom-ic" aria-hidden="true">−</span>
          <input class="med-ed-zoom" type="range" min="1" max="5" step="0.01" value="1" aria-label="Zoom">
          <span class="med-ed-zoom-ic" aria-hidden="true">+</span>
        </div>
        ${isVideo ? `
        <div class="med-ed-row med-ed-time">
          <button class="med-ed-play" type="button" data-med-play aria-label="Play or pause video">Pause</button>
          <input class="med-ed-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="Video position">
          <span class="med-ed-ts" data-med-ts>0:00</span>
        </div>
        <p class="med-ed-hint">Pan, zoom and choose the frame. A short 3-second cropped clip will loop as your cover video.</p>` : `<p class="med-ed-hint">Drag to reposition. Pinch or use the slider to zoom.</p>`}
        <div class="med-ed-err" role="alert"></div>
      </div>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => { try { el.classList.add('on'); } catch (e) {} });

    const q = (sel) => el.querySelector(sel);
    const cvs = q('.med-ed-cvs');
    const ctx = cvs.getContext('2d');
    const zoomEl = q('.med-ed-zoom');
    const errEl = q('.med-ed-err');
    const doneBtn = q('[data-med-done]');
    const seekEl = q('.med-ed-seek');
    const tsEl = q('[data-med-ts]');
    const playBtn = q('[data-med-play]');

    let img = null, vid = null, srcUrl = '';
    let iw = 0, ih = 0, ratio = ratios[0][1];
    let zoom = 1, cx = 0.5, cy = 0.5; /* normalized center 0..1 */
    let raf = 0, alive = true, busy = false, playing = isVideo;
    let recorder = null, chunks = [], recTimer = 0, clipUrl = '';
    let destroyed = false;

    function ratioValue() { return ratio; }
    function baseSize() {
      const a = ratioValue();
      if (iw / ih > a) return { sw: ih * a, sh: ih };
      return { sw: iw, sh: iw / a };
    }
    function cropRect() {
      const base = baseSize();
      const sw = base.sw / zoom, sh = base.sh / zoom;
      const x = clamp(cx * iw - sw / 2, 0, Math.max(0, iw - sw));
      const y = clamp(cy * ih - sh / 2, 0, Math.max(0, ih - sh));
      return { x, y, sw, sh };
    }
    function layout() {
      const stage = q('.med-ed-stage');
      const frame = q('.med-ed-frame');
      const availW = Math.max(120, stage.clientWidth - 28);
      const availH = Math.max(120, stage.clientHeight - 22);
      const a = ratioValue();
      let w = availW, h = w / a;
      if (h > availH) { h = availH; w = h * a; }
      w = Math.round(w); h = Math.round(h);
      frame.style.width = w + 'px'; frame.style.height = h + 'px';
      const maxDpr = 2;
      const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
      const pw = Math.min(1200, Math.round(w * dpr)), ph = Math.round(pw / a);
      if (cvs.width !== pw || cvs.height !== ph) { cvs.width = pw; cvs.height = ph; }
      draw();
    }
    function draw() {
      const source = isVideo ? vid : img;
      if (!source || !iw || !ih) return;
      const W = cvs.width, H = cvs.height;
      const r = cropRect();
      try {
        ctx.fillStyle = '#0a0a0c';
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(source, r.x, r.y, r.sw, r.sh, 0, 0, W, H);
      } catch (e) {}
    }
    function loop() {
      if (!alive) return;
      if (isVideo && vid && !vid.paused && !vid.ended) {
        draw();
        if (seekEl && document.activeElement !== seekEl && vid.duration > 0) {
          seekEl.value = String(Math.round((vid.currentTime / vid.duration) * 1000));
          if (tsEl) tsEl.textContent = fmtTime(vid.currentTime);
        }
      }
      raf = requestAnimationFrame(loop);
    }
    function fmtTime(t) { t = Math.max(0, Number(t) || 0); const s = Math.floor(t % 60); return Math.floor(t / 60) + ':' + String(s).padStart(2, '0'); }
    function zoomTo(z) { zoom = clamp(z, 1, 5); zoomEl.value = String(zoom); clampCenter(); draw(); }
    function clampCenter() {
      const base = baseSize();
      const sw = base.sw / zoom, sh = base.sh / zoom;
      const hx = sw / 2 / iw, hy = sh / 2 / ih;
      cx = clamp(cx, hx, 1 - hx); cy = clamp(cy, hy, 1 - hy);
    }
    function setRatio(r) { ratio = r; clampCenter(); layout(); }

    function loadSource(src, videoMode) {
      if (destroyed) return;
      if (srcUrl) { try { URL.revokeObjectURL(srcUrl); } catch (e) {} srcUrl = ''; }
      if (videoMode) {
        vid = document.createElement('video');
        vid.muted = true; vid.playsInline = true; vid.setAttribute('playsinline', ''); vid.preload = 'auto'; vid.loop = false;
        vid.addEventListener('loadedmetadata', () => {
          if (destroyed) return;
          iw = vid.videoWidth || 1280; ih = vid.videoHeight || 720;
          vid.currentTime = Math.min(0.1, (vid.duration || 1) * 0.05);
          layout();
          if (doneBtn) doneBtn.disabled = false;
          try { vid.play().then(() => { playing = true; if (playBtn) playBtn.textContent = 'Pause'; }).catch(() => { playing = false; if (playBtn) playBtn.textContent = 'Play'; }); } catch (e) {}
        });
        vid.addEventListener('error', () => { if (errEl) errEl.textContent = 'Could not load that video.'; });
        vid.addEventListener('seeked', () => { draw(); });
        vid.src = src;
        try { vid.load(); } catch (e) {}
      } else {
        img = new Image();
        img.onload = () => { if (destroyed) return; iw = img.naturalWidth || 1; ih = img.naturalHeight || 1; zoom = 1; zoomEl.value = '1'; cx = 0.5; cy = 0.5; layout(); };
        img.onerror = () => { if (errEl) errEl.textContent = 'Could not load that image.'; };
        img.src = src;
      }
    }
    function exportFrame(width, q) {
      const source = isVideo ? vid : img;
      const r = cropRect();
      const c = document.createElement('canvas');
      c.width = width; c.height = Math.max(1, Math.round(width / ratioValue()));
      const x = c.getContext('2d');
      x.fillStyle = '#0a0a0c'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(source, r.x, r.y, r.sw, r.sh, 0, 0, c.width, c.height);
      return c;
    }

    /* ---- video clip recording (short looping cover clip) ---- */
    function pickMime() {
      try {
        const MR = window.MediaRecorder;
        if (!MR) return '';
        for (const m of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']) {
          if (!MR.isTypeSupported || MR.isTypeSupported(m)) return m;
        }
      } catch (e) {}
      return '';
    }
    function blobToDataUrl(blob) {
      return new Promise((resolve) => {
        try {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result || ''));
          fr.onerror = () => resolve('');
          fr.readAsDataURL(blob);
        } catch (e) { resolve(''); }
      });
    }
    async function recordClip() {
      const mime = pickMime();
      const cap = document.createElement('canvas');
      const W = 640; const H = Math.max(1, Math.round(W / ratioValue()));
      cap.width = W; cap.height = H;
      const c2 = cap.getContext('2d');
      const r = cropRect();
      const startAt = clamp(vid.currentTime || 0, 0, Math.max(0, (vid.duration || 0) - 0.05));
      vid.loop = false;
      vid.pause();
      vid.currentTime = startAt;
      await new Promise((res) => { const to = setTimeout(res, 600); vid.addEventListener('seeked', () => { clearTimeout(to); res(); }, { once: true }); });
      if (!mime || !cap.captureStream) {
        /* no recorder support: poster frame only */
        return '';
      }
      const stream = cap.captureStream(24);
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1200000 });
      recorder = rec; chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise((resolve) => { rec.onstop = () => resolve(new Blob(chunks, { type: mime })); });
      let paintRaf = 0;
      const paint = () => {
        if (!alive) return;
        try { c2.drawImage(vid, r.x, r.y, r.sw, r.sh, 0, 0, W, H); } catch (e) {}
        paintRaf = requestAnimationFrame(paint);
      };
      try { vid.currentTime = startAt; await vid.play(); } catch (e) {}
      rec.start();
      paintRaf = requestAnimationFrame(paint);
      const ms = 3000;
      await new Promise((res) => { recTimer = setTimeout(res, ms); });
      try { rec.stop(); } catch (e) { try { rec.onstop && rec.onstop(); } catch (er) {} }
      cancelAnimationFrame(paintRaf);
      try { vid.pause(); vid.currentTime = startAt; } catch (e) {}
      const blob = await stopped;
      try { stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
      recorder = null;
      if (!blob || blob.size < 1000) return '';
      return await blobToDataUrl(blob);
    }

    async function finish() {
      if (busy) return;
      const source = isVideo ? vid : img;
      if (!source || !iw || !ih) return;
      busy = true; doneBtn.disabled = true; const prevLabel = doneBtn.textContent; doneBtn.textContent = isVideo ? 'Recording…' : 'Saving…';
      if (errEl) errEl.textContent = '';
      try {
        let videoData = '';
        if (isVideo) {
          /* freeze the live preview while recording */
          try { vid.pause(); } catch (e) {}
          videoData = await recordClip();
          doneBtn.textContent = 'Saving…';
        }
        const out = exportFrame(outW, quality);
        const image = out.toDataURL('image/jpeg', quality);
        if (cur === handle) cur = null;
        const result = { image, video: videoData || '', kind, ratio: ratioValue() };
        destroy(true);
        try { if (typeof o.onDone === 'function') o.onDone(result); } catch (e) { console.error('[mediaeditor] onDone', e); }
      } catch (e) {
        busy = false; doneBtn.disabled = false; doneBtn.textContent = prevLabel;
        if (errEl) errEl.textContent = 'Could not export - try again.';
      }
    }
    function finishSync() {
      /* images export synchronously; video waits for the clip */
      if (isVideo) { finish(); return; }
      finish();
    }
    function destroy(skipCancel) {
      if (destroyed) return;
      destroyed = true; alive = false;
      try { cancelAnimationFrame(raf); } catch (e) {}
      try { clearTimeout(recTimer); } catch (e) {}
      try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch (e) {}
      try { if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); } } catch (e) {}
      try { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); } catch (e) {}
      try { window.removeEventListener('resize', onResize); } catch (e) {}
      try { el.classList.remove('on'); } catch (e) {}
      setTimeout(() => { try { if (el.parentNode) el.parentNode.removeChild(el); } catch (e) {} }, 180);
      if (!skipCancel && typeof o.onCancel === 'function') { try { o.onCancel(); } catch (e) {} }
    }
    const handle = { destroy };

    /* ---- gestures ---- */
    const pts = new Map();
    let dragBase = null, pinchBase = null;
    function onDown(e) {
      if (busy) return;
      try { el.setPointerCapture && e.target.setPointerCapture && e.pointerId != null && cvs.setPointerCapture(e.pointerId); } catch (er) {}
      pts.set(e.pointerId != null ? e.pointerId : 'm', { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        dragBase = { x: e.clientX, y: e.clientY, cx, cy, zoom };
        pinchBase = null;
      } else if (pts.size === 2) {
        const arr = [...pts.values()];
        const dist = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) || 1;
        pinchBase = { dist, zoom };
        dragBase = null;
      }
      e.preventDefault();
    }
    function onMove(e) {
      if (busy || !pts.has(e.pointerId != null ? e.pointerId : 'm')) return;
      pts.set(e.pointerId != null ? e.pointerId : 'm', { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinchBase) {
        const arr = [...pts.values()];
        const dist = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) || 1;
        zoom = clamp(pinchBase.zoom * (dist / pinchBase.dist), 1, 5);
        zoomEl.value = String(zoom);
        clampCenter(); draw();
        return;
      }
      if (dragBase && pts.size === 1 && !pinchBase) {
        const rect = cvs.getBoundingClientRect();
        const base = baseSize();
        const sw = base.sw / dragBase.zoom, sh = base.sh / dragBase.zoom;
        /* dragging right moves the image right => crop center moves left */
        const dx = (e.clientX - dragBase.x) * (sw / Math.max(1, rect.width));
        const dy = (e.clientY - dragBase.y) * (sh / Math.max(1, rect.height));
        cx = dragBase.cx - dx / iw;
        cy = dragBase.cy - dy / ih;
        clampCenter(); draw();
      }
      try { e.preventDefault(); } catch (er) {}
    }
    function onUp(e) {
      const key = e.pointerId != null ? e.pointerId : 'm';
      pts.delete(key);
      if (pts.size < 2) pinchBase = null;
      if (pts.size === 0) dragBase = null;
      else if (pts.size === 1) {
        const p = [...pts.values()][0];
        dragBase = { x: p.x, y: p.y, cx, cy, zoom };
      }
    }
    cvs.addEventListener('pointerdown', onDown);
    cvs.addEventListener('touchstart', (e) => { if (e.touches && e.touches.length === 2) { /* pointer events already handle it */ } }, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    cvs.addEventListener('wheel', (e) => { if (busy) return; e.preventDefault(); zoomTo(zoom * (e.deltaY < 0 ? 1.08 : 0.926)); }, { passive: false });

    /* ---- controls ---- */
    zoomEl.addEventListener('input', () => { zoom = clamp(Number(zoomEl.value) || 1, 1, 5); clampCenter(); draw(); });
    el.querySelectorAll('[data-med-ratio]').forEach((b) => b.addEventListener('click', () => {
      if (busy) return;
      el.querySelectorAll('[data-med-ratio]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      const r = Number(b.dataset.r);
      if (isFinite(r) && r > 0) setRatio(r);
    }));
    q('[data-med-cancel]').addEventListener('click', () => destroy(false));
    doneBtn.addEventListener('click', finishSync);
    if (isVideo) {
      playBtn.addEventListener('click', () => {
        if (!vid) return;
        if (vid.paused) { try { vid.play(); playBtn.textContent = 'Pause'; } catch (e) {} }
        else { try { vid.pause(); playBtn.textContent = 'Play'; } catch (e) {} }
      });
      seekEl.addEventListener('input', () => {
        if (!vid || !vid.duration) return;
        try { vid.pause(); playBtn.textContent = 'Play'; vid.currentTime = (Number(seekEl.value) / 1000) * vid.duration; } catch (e) {}
        if (tsEl) tsEl.textContent = fmtTime((Number(seekEl.value) / 1000) * (vid.duration || 0));
      });
    }
    function onResize() { if (!destroyed) layout(); }
    window.addEventListener('resize', onResize);
    /* tap outside the frame cancels (images only - video has a time slider) */
    el.addEventListener('click', (e) => { if (!busy && e.target === el) destroy(false); });

    cur = handle;
    loadSource(o.src, isVideo);
    raf = requestAnimationFrame(loop);
    return handle;
  }

  window.MediaEditor = { open, close() { if (cur) { try { cur.destroy(true); } catch (e) {} cur = null; } } };
})();
