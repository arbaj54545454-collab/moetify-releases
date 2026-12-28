/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · ui.js — layers (back-aware), sheets, toasts, confirm/prompt,
   track rows, list registry, touch fx (ripples + light trail)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const { $, esc, ico, artUrl, haptic } = U;

  /* ── layer stack wired to hardware/browser back ─────────────── */
  const stack = [];
  let ignorePop = 0;
  let lastPopOwn = false, lastPopAt = 0;
  /* v2.5.4: entries this stack pushed above the app base and has not yet
     stepped back over. Dropping a layer leaves its history entry in place, so
     the raw stack length under-counts — final unwinds (close / jump) step
     back by this depth so no orphan entry is left between Social and the app. */
  let depthCount = 0;
  function markPop(own) { lastPopOwn = !!own; lastPopAt = performance.now(); }
  function pushLayer(layer) {
    stack.push(layer);
    try { history.pushState({ moetify: stack.length }, ''); depthCount++; } catch (e) {}
  }
  function replaceTop(layer) {
    if (stack.length) stack[stack.length - 1] = layer;
    else pushLayer(layer);
  }
  function closeLayer(layer) {
    const i = stack.indexOf(layer);
    if (i < 0) { layer.close(true); return; }
    const isTop = i === stack.length - 1;
    stack.splice(i, 1);
    if (isTop) {
      ignorePop++;
      depthCount = Math.max(0, depthCount - 1);
      layer.close(true);
      try { history.back(); } catch (e) { ignorePop = Math.max(0, ignorePop - 1); depthCount++; }
    } else {
      layer.close(true);
    }
  }
  function dropLayer(layer) {
    const i = stack.indexOf(layer);
    if (i >= 0) stack.splice(i, 1);
    try { layer.close(true); } catch (e) {}
  }
  function dropAllLayersExcept(keep) {
    const gone = stack.filter((l) => l !== keep);
    stack.length = 0;
    if (keep) stack.push(keep);
    for (const l of gone) { try { l.close(true); } catch (e) {} }
  }
  let muteUntil = 0;
  function muteBack(ms) { muteUntil = Math.max(muteUntil, performance.now() + (ms || 600)); }
  /* step the browser back over `n` of this stack's entries (multi-pop / close) */
  function goBackSteps(n, muteMs) {
    n = Math.max(0, Math.min(depthCount, Math.floor(Number(n) || 0)));
    if (!n) return 0;
    depthCount -= n;
    if (muteMs) muteBack(muteMs);
    try { history.go(-n); } catch (e) {}
    return n;
  }
  function depth() { return depthCount; }
  window.addEventListener('popstate', () => {
    if (ignorePop > 0) { ignorePop--; markPop(true); return; }
    /* v2.3: a multi-step history.go(-n) used by Social's jump-to-feed
       Back rule may deliver extra popstate notices; swallow them all. */
    if (performance.now() < muteUntil) { markPop(true); return; }
    const top = stack.pop();
    depthCount = Math.max(0, depthCount - 1);
    markPop(!!top);
    if (top) top.close(true);
  });
  function consumePop() {
    const hit = lastPopOwn && (performance.now() - lastPopAt) < 240;
    lastPopOwn = false;
    return hit;
  }
  function hasLayers() { return stack.length > 0; }
  function popTop() { const top = stack[stack.length - 1]; if (top) closeLayer(top); return !!top; }

  /* ── toast ──────────────────────────────────────────────────── */
  let toastKey = '', toastAt = 0;
  function toast(msg, icon, opts) {
    const root = $('#toast-root');
    if (!root) return;
    const o = opts || {};
    /* the same notice fired repeatedly (e.g. queued Back callbacks) is one toast */
    const key = (icon || '') + '|' + msg;
    const now = performance.now();
    if (key === toastKey && now - toastAt < 650) return;
    toastKey = key; toastAt = now;
    const node = document.createElement('div');
    node.className = 'toast';
    node.innerHTML = `<span class="ti">${ico(icon || 'check', 15)}</span><span>${esc(msg)}</span>`;
    root.appendChild(node);
    while (root.children.length > 3) root.firstChild.remove();
    if (o.haptic !== false && L.pref('haptics')) haptic(7);
    setTimeout(() => {
      node.classList.add('out');
      setTimeout(() => node.remove(), 340);
    }, o.ms || 2400);
  }

  /* ── sheets ─────────────────────────────────────────────────── */
  let activeSheet = null;

  function sheet(opts) {
    const o = Object.assign({ title: '', sub: '', html: '', flush: false, head: true, className: '', onMount: null, onClose: null, maxH: '', refresh: null }, opts || {});
    // replace any existing sheet while keeping the history stack aligned
    let reuseSlot = false;
    if (activeSheet) {
      const old = activeSheet; activeSheet = null;
      const i = stack.indexOf(old._layer);
      if (i >= 0) {
        if (i === stack.length - 1) { stack.pop(); reuseSlot = true; }
        else stack.splice(i, 1);
      }
      old.destroy();
    }

    const back = document.createElement('div');
    back.className = 'sheet-back';
    const el = document.createElement('div');
    el.className = 'sheet ' + o.className;
    if (o.maxH) el.style.maxHeight = o.maxH;
    el.innerHTML = `
      <div class="grab"></div>
      ${o.head ? `<div class="sheet-head">
        <div class="sh-txt"><h3>${esc(o.title)}</h3>${o.sub ? `<div class="sub">${esc(o.sub)}</div>` : ''}</div>
        ${o.refresh ? `<button class="sheet-x sheet-refresh" data-sheet-refresh aria-label="Refresh" title="Refresh">${ico('refresh', 16)}</button>` : ''}
        <button class="sheet-x" data-sheet-close aria-label="Close">${ico('x', 17)}</button>
      </div>` : ''}
      <div class="sheet-body ${o.flush ? 'flush' : ''}">${o.html}</div>`;
    document.body.appendChild(back);
    document.body.appendChild(el);

    let closed = false;
    const api = {
      el, back, body: el.querySelector('.sheet-body'),
      close() { closeLayer(layer); },
      _destroy() { closed = true; if (o.onClose) { try { o.onClose(); } catch (e) {} } },
      destroy() {
        closed = true;
        back.remove(); el.remove();
        if (activeSheet === api) activeSheet = null;
        document.body.classList.toggle('sheet-open', !!activeSheet);
        if (o.onClose) { try { o.onClose(); } catch (e) {} }
      },
    };
    const layer = {
      close(fromPop) {
        if (closed) return;
        closed = true;
        el.classList.remove('open'); back.classList.remove('open');
        if (activeSheet === api) activeSheet = null;
        document.body.classList.toggle('sheet-open', !!activeSheet);
        if (o.onClose) { try { o.onClose(); } catch (e) {} }
        /* v2.8.7: the exit takes ~200 ms in Smooth — drop the nodes right after
           instead of leaving a dead sheet in the DOM for over half a second. */
        setTimeout(() => { back.remove(); el.remove(); }, 280);
      },
    };

    /* v3.1.1: append → commit the closed pose → add .open on the next frame.
       The old synchronous offsetHeight flush laid out the whole Settings
       sheet inside the tap handler, which dropped frames on open. */
    activeSheet = api;
    document.body.classList.add('sheet-open');
    el.style.transform = 'translate3d(0, 104%, 0)';
    void el.offsetHeight;
    el.style.transform = '';
    requestAnimationFrame(() => {
      if (closed) return;
      back.classList.add('open'); el.classList.add('open');
    });

    back.addEventListener('click', () => api.close());
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-sheet-close]')) api.close();
      else if (e.target.closest('[data-sheet-refresh]') && typeof o.refresh === 'function') { try { o.refresh(api); } catch (err) {} }
    });

    /* drag-to-dismiss on the grabber / header — tracks release velocity so a
       quick flick closes while a slow short tug springs back into place */
    let sy = 0, dy = 0, dragging = false, dragT0 = 0, vel = 0, lastY = 0, lastT = 0, springTimer = 0;
    const SPRING = 'cubic-bezier(.22, 1.18, .36, 1)';
    const startDrag = (e) => {
      if (closed || e.target.closest('[data-sheet-close]') || e.target.closest('input,button:not(.grab)')) return;
      clearTimeout(springTimer);
      dragging = true; sy = e.clientY; dy = 0; vel = 0; lastY = e.clientY; lastT = performance.now(); dragT0 = lastT;
      el.classList.add('dragging');
      el.style.transition = 'none';
      back.style.transition = 'none';
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    };
    const moveDrag = (e) => {
      if (!dragging) return;
      const now = performance.now();
      const y = e.clientY;
      dy = Math.max(0, y - sy);
      if (now > lastT) {
        const v = (y - lastY) / (now - lastT);
        vel = vel ? vel * 0.55 + v * 0.45 : v;
        lastY = y; lastT = now;
      } else if (y < lastY) { vel = 0; lastY = y; }
      el.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
      back.style.opacity = String(Math.max(0, 1 - dy / 420));
    };
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      try { el.releasePointerCapture(e && e.pointerId); } catch (err) {}
      el.classList.remove('dragging');
      const now = performance.now();
      if (now - lastT > 110) vel = 0;      // paused before lift-off: no flick
      if (dy < 8 && vel < 0.35) {          // a plain tap on the header
        el.style.transition = ''; back.style.transition = '';
        el.style.transform = ''; back.style.opacity = '';
        return;
      }
      const h = el.offsetHeight || 420;
      const wantClose = dy > Math.min(150, h * 0.32) || (vel > 0.62 && dy > 26);
      if (wantClose) {
        /* hand the current position to the sheet's exit transition */
        const dur = Math.max(150, Math.min(300, 260 - vel * 40));
        el.style.transition = `transform ${dur}ms cubic-bezier(.32, 0, .72, .2)`;
        back.style.transition = `opacity ${dur}ms ease`;
        el.style.transform = `translate3d(0, ${Math.max(h + 40, dy + 120)}px, 0)`;
        back.style.opacity = '0';
        api.close();
        return;
      }
      /* interruptible spring-back: same compositor property, gentle overshoot */
      el.style.transition = 'none'; back.style.transition = 'none';
      el.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
      void el.offsetHeight;
      el.style.transition = `transform .44s ${SPRING}`;
      back.style.transition = 'opacity .24s ease';
      el.style.transform = 'translate3d(0, 0, 0)';
      back.style.opacity = '1';
      springTimer = setTimeout(() => {
        if (dragging || closed) return;
        el.style.transition = ''; back.style.transition = '';
        el.style.transform = ''; back.style.opacity = '';
      }, 470);
    };
    const grab = el.querySelector('.grab');
    if (grab) {
      grab.style.touchAction = 'none'; grab.style.cursor = 'grab';
      grab.addEventListener('pointerdown', startDrag);
      grab.addEventListener('pointermove', moveDrag);
      grab.addEventListener('pointerup', endDrag);
      grab.addEventListener('pointercancel', endDrag);
    }
    const headEl = el.querySelector('.sheet-head');
    if (headEl) {
      headEl.style.touchAction = 'none';
      headEl.addEventListener('pointerdown', (e) => { if (e.target === headEl || e.target.closest('.sh-txt')) startDrag(e); });
      headEl.addEventListener('pointermove', moveDrag);
      headEl.addEventListener('pointerup', endDrag);
      headEl.addEventListener('pointercancel', endDrag);
    }

    api._layer = layer;
    if (reuseSlot) stack.push(layer); else pushLayer(layer);
    if (o.onMount) { try { o.onMount(api); } catch (e) { console.error(e); } }
    // delegated close for dynamically injected buttons
    api.body.addEventListener('click', (e) => {
      const c = e.target.closest('[data-close-sheet]');
      if (c) api.close();
    });
    return api;
  }

  function closeSheet() { if (activeSheet) activeSheet.close(); }

  /* ── confirm dialog ─────────────────────────────────────────── */
  function confirmDialog(opts) {
    const o = Object.assign({ title: 'Are you sure?', message: '', confirm: 'Confirm', cancel: 'Cancel', danger: false }, opts || {});
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      const s = sheet({
        head: false,
        html: `
          <div style="padding:14px 8px 6px;text-align:center">
            <div style="width:58px;height:58px;border-radius:20px;margin:0 auto 14px;display:grid;place-items:center;color:#fff;background:linear-gradient(150deg,${o.danger ? 'rgba(244,244,245,.42),rgba(161,161,170,.22)' : 'rgba(var(--a1-rgb),.6),rgba(var(--a2-rgb),.3)'});border:1px solid rgba(255,255,255,.16);box-shadow:0 14px 34px -12px rgba(var(--a2-rgb),.6)">${ico(o.danger ? 'trash' : 'sparkle', 26)}</div>
            <h3 style="font-size:19px;font-weight:650;letter-spacing:-.015em">${esc(o.title)}</h3>
            ${o.message ? `<p style="font-size:13px;color:var(--dim);line-height:1.55;margin-top:8px;padding:0 8px">${esc(o.message)}</p>` : ''}
          </div>
          <div style="display:flex;gap:10px;padding:16px 6px 6px">
            <button class="btn btn-glass" data-cancel style="flex:1">${esc(o.cancel)}</button>
            <button class="btn ${o.danger ? '' : 'btn-primary'}" data-ok style="flex:1.2;${o.danger ? 'color:#09090b;background:linear-gradient(135deg,#f4f4f5,#a1a1aa);border:1px solid rgba(255,255,255,.22);box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 14px 34px -10px rgba(255,255,255,.35)' : ''}">${esc(o.confirm)}</button>
          </div>`,
        onMount(api) {
          api.body.querySelector('[data-cancel]').addEventListener('click', () => { finish(false); api.close(); });
          api.body.querySelector('[data-ok]').addEventListener('click', () => { finish(true); api.close(); });
        },
        onClose() { finish(false); },
      });
    });
  }

  /* ── prompt dialog ──────────────────────────────────────────── */
  function promptDialog(opts) {
    const o = Object.assign({ title: 'Name', message: '', value: '', placeholder: '', confirm: 'Save', maxlength: 60, multiline: false }, opts || {});
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      const inputHtml = o.multiline
        ? `<textarea data-inp rows="4" maxlength="${o.maxlength}" placeholder="${esc(o.placeholder)}" style="width:100%;resize:none;padding:12px 14px;border-radius:16px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.1);font-size:14px;line-height:1.5;color:var(--ink)">${esc(o.value)}</textarea>`
        : `<label class="field" style="width:100%">${ico('sparkle', 18)}<input data-inp maxlength="${o.maxlength}" placeholder="${esc(o.placeholder)}" value="${esc(o.value)}" autocomplete="off"></label>`;
      const api = sheet({
        head: false,
        html: `
          <div style="padding:16px 8px 2px">
            <h3 style="font-size:19px;font-weight:650;letter-spacing:-.02em;text-align:center">${esc(o.title)}</h3>
            ${o.message ? `<p style="font-size:12.5px;color:var(--dim);line-height:1.5;margin:7px 0 0;text-align:center">${esc(o.message)}</p>` : ''}
            <div style="margin-top:14px">${inputHtml}</div>
          </div>
          <div style="display:flex;gap:10px;padding:14px 6px 6px">
            <button class="btn btn-glass" data-cancel style="flex:1">Cancel</button>
            <button class="btn btn-primary" data-ok style="flex:1.2">${esc(o.confirm)}</button>
          </div>`,
        onMount(s) {
          const inp = s.body.querySelector('[data-inp]');
          setTimeout(() => { try { inp.focus(); if (!o.multiline) inp.select(); } catch (e) {} }, 120);
          const ok = () => { finish(inp.value); s.close(); };
          s.body.querySelector('[data-cancel]').addEventListener('click', () => { finish(null); s.close(); });
          s.body.querySelector('[data-ok]').addEventListener('click', ok);
          if (!o.multiline) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
        },
        onClose() { finish(null); },
      });
    });
  }

  /* ── artwork image ──────────────────────────────────────────── */
  function artImg(thumb, cls, size) {
    const src = artUrl(thumb, size || 400);
    if (!src) return '';
    return `<img class="${cls || ''}" src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">`;
  }
  function artBg(styleUrl) { return ''; }

  /* ── list registry (rows reference a list id + index) ───────── */
  const lists = {};
  let listSeq = 0;
  const listLabels = {};
  function registerList(tracks, name, label) {
    const id = (name || 'L') + ':' + (++listSeq);
    lists[id] = (tracks || []).slice();
    if (label) listLabels[id] = String(label);
    return id;
  }
  function setListLabel(id, label) { if (id && label) listLabels[id] = String(label); return id; }
  function listLabel(id) { return listLabels[id] || ''; }
  function listOf(id) { return lists[id] || []; }
  function trackAt(ctx, i) { return (lists[ctx] || [])[Number(i)]; }

  /* ── track row ──────────────────────────────────────────────── */
  function trackRow(t, opts) {
    const o = opts || {};
    const ctx = o.ctx || '';
    const i = o.i != null ? o.i : 0;
    const local = t.kind === 'local' || String(t.video_id).startsWith('local-');
    const pod = t.kind === 'podcast' || String(t.video_id).startsWith('podcast-');
    const badge = pod ? '<span class="badge">POD</span>' : local ? '<span class="badge">LOCAL</span>' : '';
    /* v3.1.3: trust whichever field is real; a track with duration_sec but an
       empty/"0:00" clock string now still prints its length. */
    const durSec = U.durSecOf ? U.durSecOf(t) : (Number(t.duration_sec) || 0);
    const durFromSec = durSec ? U.fmtTime(durSec) : '';
    const durStr = String(t.duration || '').trim();
    const dur = durFromSec || (durStr && durStr !== '0:00' ? durStr : '');
    const sub = o.sub ? ' · ' + o.sub : '';
    const dled = L.isDownloaded(t.video_id);
    return `<div class="trow ${local || pod ? 'is-local' : ''}${dled ? ' dled' : ''}" data-ctx="${esc(ctx)}" data-i="${i}" data-vid="${esc(t.video_id)}" role="button" tabindex="0">
      ${o.num != null ? `<span class="tnum">${o.num}</span>` : ''}
      <div class="tart">${artImg(t.thumbnail, '', 160)}<div class="eq"><span></span><span></span><span></span><span></span></div></div>
      <div class="tmeta"><div class="tt ellip">${esc(t.title || 'Unknown')}</div><div class="ts ellip">${badge}${esc(t.artist || 'Unknown artist')}${esc(sub)}</div></div>
      <span class="tdl" aria-hidden="true"></span>
      <span class="tdur">${esc(dur)}</span>
      <button class="tmore" data-more="${i}" aria-label="Options">${ico('dots', 18)}</button>
    </div>`;
  }
  function downloaded(vid) { return L.isDownloaded(vid); }

  /* v2.8.13: big playlists stream their rows. The first screenful renders
     synchronously with the page (so the open itself is instant), the rest
     arrive in 60-row chunks on idle frames via one delegated template node.
     Small lists (<= 90 songs) render exactly as before in one shot. */
  const trackChunkQueue = {};
  let trackChunkSeq = 0;
  function runTrackChunk(token) {
    const fn = trackChunkQueue[token];
    if (fn) fn();
  }
  function scheduleTrackChunk(fn) {
    if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: 180 });
    else setTimeout(fn, 16);
  }
  function flushTracks(tracks, opts) {
    const o = opts || {};
    const list = (tracks || []).filter((t) => t && t.video_id);
    const ctx = o.ctx || registerList(list, o.name || 'list');
    if (o.ctx && o.register !== false) lists[ctx] = list.slice();
    const rowOpts = (t, i) => ({ ctx, i, num: o.numbered ? i + 1 : (o.numFrom != null ? o.numFrom + i : null), sub: o.sub ? o.sub(t, i) : '' });
    const parts = list.map((t, i) => trackRow(t, rowOpts(t, i)));
    const first = o.first != null ? Math.max(1, Number(o.first) || 1) : 60;
    if (parts.length <= first + 30) return `<div class="tracks" data-list="${esc(ctx)}">${parts.join('')}</div>`;
    const token = 'tq' + (++trackChunkSeq);
    const rest = parts.slice(first);
    const pending = `<template data-pending="${token}"></template>`;
    const step = () => {
      const holder = document.querySelector('template[data-pending="' + token + '"]');
      if (!holder || !holder.parentNode) { delete trackChunkQueue[token]; return; }
      const piece = rest.splice(0, 60);
      if (piece.length) holder.insertAdjacentHTML('beforebegin', piece.join(''));
      if (rest.length) scheduleTrackChunk(() => scheduleTrackChunk(() => runTrackChunk(token)));
      else { try { holder.remove(); } catch (e) {} delete trackChunkQueue[token]; }
    };
    trackChunkQueue[token] = step;
    /* first chunk lands right after the first paint of the page shell */
    const kick = () => scheduleTrackChunk(() => runTrackChunk(token));
    if (window.requestAnimationFrame) window.requestAnimationFrame(kick); else setTimeout(kick, 0);
    return `<div class="tracks" data-list="${esc(ctx)}">${parts.slice(0, first).join('')}${pending}</div>`;
  }
  function tracksHtml(tracks, opts) {
    const o = opts || {};
    if (o.progressive === false) {
      const list = (tracks || []).filter((t) => t && t.video_id);
      const ctx = o.ctx || registerList(list, o.name || 'list');
      if (o.ctx && o.register !== false) lists[ctx] = list.slice();
      const rows = list.map((t, i) => trackRow(t, { ctx, i, num: o.numbered ? i + 1 : (o.numFrom != null ? o.numFrom + i : null), sub: o.sub ? o.sub(t, i) : '' })).join('');
      return `<div class="tracks" data-list="${esc(ctx)}">${rows}</div>`;
    }
    return flushTracks(tracks, o);
  }

  /* ── touch fx: ripples + light trail ────────────────────────── */
  let fxColors = [[255, 255, 255], [212, 212, 216], [161, 161, 170]];
  function refreshFxColors() {
    try {
      const cs = getComputedStyle(document.documentElement);
      const get = (n) => (cs.getPropertyValue(n) || '').trim().split(',').map((x) => parseInt(x, 10)).filter((x) => !isNaN(x));
      const c = [get('--a1-rgb'), get('--a2-rgb'), get('--a3-rgb')].filter((a) => a.length === 3);
      if (c.length === 3) fxColors = c;
    } catch (e) {}
  }

  /* ── row entrance: pure CSS, compositor-only slide + silver shine ──
     Rows are visible the instant they are inserted. Only the leading rows
     run a one-shot entrance animation; no IntersectionObserver, no hidden
     rows, no timers, and scrolling never triggers repaints. */
  function installReveal() {
    document.documentElement.classList.add('rv-on');
  }

  /* ── downloaded tick on rows (live sync) ───────────────────── */
  function syncDownloads() {
    const rows = document.querySelectorAll('.trow[data-vid]');
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      r.classList.toggle('dled', L.isDownloaded(r.getAttribute('data-vid')));
    }
  }

  /* ── scroll sheen: deterministic, compositor-only silver sweep ──
     One IntersectionObserver tracks when a row enters / leaves the
     readable band. Entering rows are sorted top-to-bottom and handed a
     steady 44 ms ripple delay, so fast scrolling produces a smooth
     cascading shine instead of random overlapping flashes. Animations
     never force layout: the .rv-in class is toggled on the next frame
     and every keyframe stays on transform + opacity. New rows are wired
     in incrementally; detached rows are released from the observer. */
  const SHEEN_GAP = 44, SHEEN_CAP = 440;
  let sheenIo = null, sheenMo = null, sheenSeq = 0, sheenNextAt = 0;

  function sheenStart(el, delay) {
    const tok = ++sheenSeq;
    el._sheenTok = tok;
    el.classList.remove('rv-in');
    el.style.setProperty('--sd', Math.max(0, Math.round(delay)) + 'ms');
    requestAnimationFrame(() => {
      if (el._sheenTok === tok && el._sheenIn && el.isConnected) el.classList.add('rv-in');
    });
  }
  function sheenRun(list) {
    if (!list.length) return;
    const now = performance.now();
    for (let i = 0; i < list.length; i++) list[i]._sheenTop = list[i].getBoundingClientRect().top;
    list.sort((a, b) => a._sheenTop - b._sheenTop);
    const n = list.length;
    /* Continue the cadence of any sweep already queued, but squeeze the gap
       when a fast flick adds many rows at once so nothing waits longer than
       SHEEN_CAP. Start times stay strictly top-to-bottom. */
    const base = Math.max(now, sheenNextAt);
    const room = Math.max(0, SHEEN_CAP - (base - now));
    const gap = n > 1 ? Math.min(SHEEN_GAP, room / (n - 1)) : 0;
    const offset = base - now;
    for (let i = 0; i < n; i++) sheenStart(list[i], offset + i * gap);
    sheenNextAt = base + (n - 1) * gap + (gap || 18);
  }
  function sheenOnIo(entries) {
    const enter = [];
    for (let i = 0; i < entries.length; i++) {
      const en = entries[i], el = en.target;
      if (en.isIntersecting) {
        if (en.intersectionRatio >= 0.34 && !el._sheenIn) {
          el._sheenIn = true;
          enter.push(el);
        }
      } else {
        el._sheenIn = false;
        el._sheenTok = 0;
        el.classList.remove('rv-in');
      }
    }
    if (enter.length) sheenRun(enter);
  }
  function sheenWanted() {
    return L.pref('motion') !== false && L.pref('shine') !== false &&
      document.documentElement.classList.contains('shine-on');
  }
  function sheenPrepRow(el) {
    if (!el || el.hasAttribute('data-sheen')) return;
    el.setAttribute('data-sheen', '1');
    if (sheenIo && sheenWanted()) { el._sheenIn = false; sheenIo.observe(el); }
  }
  function sheenPrep(root) {
    if (!root || !root.querySelectorAll) return;
    const rows = root.querySelectorAll('.trow:not([data-sheen])');
    for (let i = 0; i < rows.length; i++) sheenPrepRow(rows[i]);
  }
  function sheenDropRow(el) {
    if (!el) return;
    if (sheenIo) sheenIo.unobserve(el);
    el._sheenTok = 0;
    el._sheenIn = false;
    el.classList.remove('rv-in');
    el.removeAttribute('data-sheen');
  }
  function sheenScan() {
    if (!sheenIo && 'IntersectionObserver' in window) {
      sheenIo = new IntersectionObserver(sheenOnIo, {
        root: null, rootMargin: '-3% 0px -13% 0px', threshold: [0, 0.34],
      });
    }
    sheenPrep(document.getElementById('viewport'));
    sheenPrep(document.getElementById('detail-view'));
    sheenPrep(document.getElementById('sheet-root'));
  }
  function sheenWire(muts) {
    for (let i = 0; i < muts.length; i++) {
      const m = muts[i];
      const rem = m.removedNodes;
      if (rem && rem.length) {
        for (let j = 0; j < rem.length; j++) {
          const n = rem[j];
          if (!n || n.nodeType !== 1) continue;
          if (n.classList && n.classList.contains('trow') && n.hasAttribute('data-sheen')) sheenDropRow(n);
          if (n.querySelectorAll) {
            const gone = n.querySelectorAll('.trow[data-sheen]');
            for (let k = 0; k < gone.length; k++) sheenDropRow(gone[k]);
          }
        }
      }
      const add = m.addedNodes;
      if (add && add.length) {
        for (let j = 0; j < add.length; j++) {
          const n = add[j];
          if (!n || n.nodeType !== 1) continue;
          if (n.classList && n.classList.contains('trow') && !n.hasAttribute('data-sheen')) sheenPrepRow(n);
          if (n.querySelectorAll) {
            const rows = n.querySelectorAll('.trow:not([data-sheen])');
            for (let k = 0; k < rows.length; k++) sheenPrepRow(rows[k]);
          }
        }
      }
    }
  }
  function sheenRefresh() {
    sheenNextAt = 0;
    const on = sheenWanted();
    document.querySelectorAll('.trow[data-sheen]').forEach((el) => {
      el._sheenTok = 0;
      el._sheenIn = false;
      el.classList.remove('rv-in');
      if (!sheenIo) return;
      sheenIo.unobserve(el);
      if (on) sheenIo.observe(el);
    });
  }
  function armSheen() {
    /* v1.5.9: scroll shine is back and cheap: only rows entering the readable
       band get a one-shot compositor sweep, and the whole pass is gated by the
       shine pref + shine-on class so the Settings toggle really turns it off. */
    if (!('IntersectionObserver' in window)) return;
    sheenScan();
    if (sheenWanted()) sheenRefresh();
    if (sheenMo || !('MutationObserver' in window)) return;
    sheenMo = new MutationObserver(sheenWire);
    const mo = { childList: true, subtree: true };
    ['viewport', 'detail-view', 'sheet-root'].forEach((id) => {
      const r = document.getElementById(id);
      if (r) sheenMo.observe(r, mo);
    });
  }
  /* track rows in long lists also keep the old entrance class small & cheap */
  function installTouchFx() {
    L.on('pref', (d) => {
      if (d && (d.key === 'motion' || d.key === 'shine')) sheenRefresh();
    });
  }

  function installFx() {
    refreshFxColors();
    installReveal();
    armSheen();
    installTouchFx();
    L.on('downloads', syncDownloads);
    L.on('pref', (d) => { if (d.key === 'theme' || d.key === 'paletteFx') setTimeout(refreshFxColors, 30); });
    Player.on('palette', () => setTimeout(refreshFxColors, 30));

    /* v3.1.2: tap the MOETIFY eyes logo — first tap draws X crosses on the
       eyes, second tap melts them away. The Home brand button does not open
       the profile while the mark is showing. */
    window.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('.m-logo') : null;
      if (!target) return;
      if (target.closest('.ai-btn, .ai-fab, .ai-sheet')) return;
      try { e.preventDefault(); e.stopPropagation(); } catch (er) {}
      target.classList.toggle('x-eyes');
      if (target.classList.contains('x-eyes')) { try { haptic(6); } catch (er) {} }
    }, true);

    /* touch effect: a silver ring blooms wherever the screen is touched */
    let lastRippleAt = 0;
    window.addEventListener('pointerdown', (e) => {
      if (!L.pref('touchFx')) return;
      const x = e.clientX, y = e.clientY;
      if (!x && !y) return;
      /* v3.1.2: no vibration here — a pointerdown also fires on scroll starts
         and stray touches. Haptics only fire from real option taps. */
      /* v1.5.7: one ring at a time, and none while the player / a sheet is
         animating — DOM ring churn on every touchdown was fighting the NP slide */
      const now = performance.now();
      if (now - lastRippleAt < 120) return;
      if (window.PlayerUI && PlayerUI.npOpen) return;
      if (document.body.classList.contains('sheet-open')) return;
      lastRippleAt = now;
      const r = document.createElement('span');
      r.className = 'ripple';
      r.style.left = x + 'px'; r.style.top = y + 'px';
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 500);
    }, { passive: true });

    /* light trail canvas — skipped entirely when the layer is disabled */
    const cv = document.getElementById('trail');
    if (!cv) return;
    if (getComputedStyle(cv).display === 'none') return;
    const ctx = cv.getContext('2d');
    let W = 0, H = 0, dpr = 1;
    let trailNative = !!(window.API && API.native);
    function resize() {
      if (trailNative) { cv.width = 0; cv.height = 0; return; } // on-device: no full-screen FX canvas
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.floor(window.innerWidth * dpr); H = Math.floor(window.innerHeight * dpr);
      cv.width = W; cv.height = H;
    }
    resize();
    window.addEventListener('resize', U.debounce(resize, 150));

    const pts = [];
    let raf = null;
    function addPoint(x, y) {
      if (trailNative || !L.pref('trail') || !L.pref('touchFx') || !L.pref('motion')) { pts.length = 0; return; }
      const n = performance.now() / 1000;
      pts.push({ x: x * dpr, y: y * dpr, t: n, h: (n * 0.55) % 1 });
      if (pts.length > 26) pts.shift();
      if (!raf) raf = requestAnimationFrame(draw);
    }
    let lastMove = 0;
    window.addEventListener('pointermove', (e) => {
      const now = performance.now();
      if (now - lastMove < 16) return;
      lastMove = now;
      if (e.pointerType === 'mouse' && e.buttons === 0) return; // only drag with mouse, any touch move
      addPoint(e.clientX, e.clientY);
    }, { passive: true });

    function draw() {
      raf = null;
      const now = performance.now() / 1000;
      ctx.clearRect(0, 0, W, H);
      while (pts.length && now - pts[0].t > 0.62) pts.shift();
      const d = dpr;
      // ribbon polyline
      if (pts.length > 1) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i];
            const age = (now - b.t) / 0.62;
            if (age > 1) continue;
            const life = 1 - age;
            const col = fxColors[pass === 0 ? 1 : 2];
            ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${(pass === 0 ? 0.34 : 0.55) * life * life})`;
            ctx.lineWidth = (pass === 0 ? 14 : 5.5) * life * d;
            ctx.shadowColor = `rgba(${col[0]},${col[1]},${col[2]},${0.9 * life})`;
            ctx.shadowBlur = 26 * life * d;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
        ctx.shadowBlur = 0;
      }
      // sparkles at the newest point
      for (const p of pts) {
        const age = (now - p.t) / 0.62;
        if (age > 0.35) continue;
        const life = 1 - age / 0.35;
        const col = fxColors[Math.floor(p.h * 3) % 3];
        const rad = 2.4 * life * d;
        ctx.fillStyle = `rgba(255,255,255,${0.85 * life})`;
        ctx.shadowColor = `rgba(${col[0]},${col[1]},${col[2]},0.95)`;
        ctx.shadowBlur = 16 * d;
        ctx.beginPath(); ctx.arc(p.x + Math.sin(p.t * 30) * 6 * d, p.y + Math.cos(p.t * 23) * 6 * d, Math.max(0, rad), 0, Math.PI * 2); ctx.fill();
      }
      ctx.shadowBlur = 0;
      if (pts.length) raf = requestAnimationFrame(draw);
    }
  }

  /* ── press shine ────────────────────────────────────────────── */
  function shine(el) {
    if (!el || !L.pref('motion') || !el.classList.contains('shine')) return;
    el.classList.remove('go');
    void el.offsetWidth;
    el.classList.add('go');
    setTimeout(() => el.classList.remove('go'), 950);
  }

  window.UI = {
    pushLayer, replaceTop, closeLayer, dropLayer, dropAllLayersExcept, hasLayers, popTop, consumePop, muteBack,
  depth, goBackSteps,
    topLayer: () => stack[stack.length - 1] || null,
    toast, sheet, closeSheet, confirm: confirmDialog, prompt: promptDialog,
    artImg, registerList, setListLabel, listLabel, listOf, trackAt, trackRow, tracksHtml,
    installFx, refreshFxColors, shine, downloaded, syncDownloads,
    setGlobalVolume(v) {
      const n = Math.max(0, Math.min(1, Number(v) || 0));
      document.querySelectorAll('[data-global-vol]').forEach((sl) => {
        const p = Math.round(n * 100);
        if (document.activeElement !== sl) sl.value = String(p);
        sl.style.setProperty('--val', p + '%');
      });
    },
    haptic(ms) { haptic(ms == null ? 7 : ms); },
  };
})();
