/* ══════════════════════════════════════════════════════════════════════════
   MOETIFY · admin-popups.js — theme-matched popup runtime + preview
   ──────────────────────────────────────────────────────────────────────────
   Four popup templates built from admin/popups records:
     announce  custom title / message / emoji / image / action button
     rate      "Rate Moetify" 1–10 + optional "What can we improve?" text
     report    bug / problem / feature request / other + text box
     poll      quick multiple-choice question
   Responses go to admin/inbox through AdminCloud.submitInbox().
   The panel's live preview (in admin.js) calls mountPreview() with the
   same markup + the same visual bindings, minus the submit side-effects.
   ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const C = () => window.AdminCloud;
  const K_SEEN = 'moetify.admin.popSeen.v1';
  const SESSION_START = Date.now();
  const state = { showing: false, current: null, el: null, lastPump: 0, holdUntil: 0 };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function myEmail() { try { const s = window.MoetifyAuth && MoetifyAuth.session && MoetifyAuth.session(); return s && s.email ? String(s.email).toLowerCase() : ''; } catch (e) { return ''; } }
  function myName() { try { const u = window.MoetifyAuth && MoetifyAuth.user && MoetifyAuth.user(); return (u && (u.name || u.username)) || 'Listener'; } catch (e) { return 'Listener'; } }
  function loadSeen() { try { return JSON.parse(localStorage.getItem(K_SEEN) || '{}') || {}; } catch (e) { return {}; } }
  function saveSeen(m) { try { localStorage.setItem(K_SEEN, JSON.stringify(m)); } catch (e) {} }
  function markSeen(id) { const m = loadSeen(); m[id] = Date.now(); saveSeen(m); }
  function sound(name) { try { window.Admin && Admin.Sound && Admin.Sound[name] && Admin.Sound[name](); } catch (e) {} }
  function vibe(ms) { try { window.Admin && Admin.vibe && Admin.vibe(ms); } catch (e) {} }

  /* ── who should see a popup on THIS device? ─────────────────────────── */
  function matchesMe(p) {
    const em = myEmail();
    if (p.audience === 'all' || p.audience === 'global') return true;
    const target = String(p.target || p.targetEmail || '').trim().toLowerCase();
    return !!target && !!em && target === em;
  }
  function eligible(p) {
    if (!p || p.status === 'deleted') return false;
    try { if (p.id && C() && C().isTombed && C().isTombed('popups', p.id)) return false; } catch (e) {}
    if (!matchesMe(p)) return false;
    const em = myEmail();
    const seen = loadSeen();
    if (seen[p.id]) return false;                       /* already shown once */
    /* v2.8.6: one-time-only popups are tracked per account on the server, so
       they never re-appear after re-login, clear-data or on another device */
    if (p.onlyOnce && p.id && em) {
      try { if (C() && C().popupSeenFor && C().popupSeenFor(p.id, em)) return false; } catch (e) {}
    }
    const sched = p.schedule || 'now';
    if (sched === 'next') {
      /* "next app open": only show a popup sent before this session started */
      return Number(p.createdAt || 0) < SESSION_START;
    }
    return true;                                        /* now / once */
  }

  /* ── the markup for one popup (pure HTML; bind separately) ──────────── */
  function emojiOrIcon(p) {
    const e = String(p.emoji || '').trim();
    if (e) return esc(e);
    if (p.template === 'rate') return '★';
    if (p.template === 'report') return '!';
    if (p.template === 'poll') return '?';
    return '🖤';
  }
  function renderInner(p) {
    const tpl = p.template || 'announce';
    const kicker = tpl === 'rate' ? 'Rate MOETIFY' : tpl === 'report' ? 'Your voice' : tpl === 'poll' ? 'Quick question' : 'From MOETIFY';
    const img = p.image && /^(https?:\/\/|data:image\/|assets\/)/i.test(String(p.image))
      ? `<img class="mo-pop-img" src="${esc(p.image)}" alt="" loading="lazy" onerror="this.remove()">` : '';
    let body = '';
    let actions = '';
    if (tpl === 'announce') {
      body = `<p>${esc(p.message || '')}</p>`;
      const label = p.actionLabel ? esc(p.actionLabel) : 'Got it';
      actions = `<div class="mo-pop-actions"><button class="adm-btn primary" type="button" data-pop-primary>${label}</button></div>`;
    } else if (tpl === 'rate') {
      body = `<p>${esc(p.message || 'How is Moetify treating you? Tap a number from 1 to 10.')}</p>
        <div class="mo-rating-grid" data-pop-rate>${Array.from({ length: 10 }, (_, i) => `<button class="mo-rate-btn" type="button" data-rate="${i + 1}" aria-label="${i + 1} out of 10">${i + 1}</button>`).join('')}</div>
        <div class="adm-field" data-pop-extra hidden><b>What can we improve? (optional)</b><textarea class="adm-ta" data-pop-text maxlength="600" placeholder="Tell us anything…"></textarea></div>`;
      actions = `<div class="mo-pop-actions row"><button class="adm-btn ghost" type="button" data-pop-close>Later</button><button class="adm-btn primary" type="button" data-pop-primary disabled>Send rating</button></div>`;
    } else if (tpl === 'report') {
      body = `<p>${esc(p.message || 'Found a bug, hit a problem, or have an idea? Tell us below.')}</p>
        <select class="adm-sel" data-pop-cat aria-label="Category">
          <option value="Bug">Bug</option><option value="Problem">Problem</option><option value="Feature Request">Feature Request</option><option value="Other">Other</option>
        </select>
        <textarea class="adm-ta" data-pop-text maxlength="1200" placeholder="Describe it in a few words…"></textarea>`;
      actions = `<div class="mo-pop-actions row"><button class="adm-btn ghost" type="button" data-pop-close>Later</button><button class="adm-btn primary" type="button" data-pop-primary>Send report</button></div>`;
    } else if (tpl === 'poll') {
      const opts = Array.isArray(p.options) ? p.options.filter((o) => String(o || '').trim()) : [];
      body = `<p>${esc(p.message || '')}</p>
        <div class="mo-poll-opts" data-pop-poll>${opts.map((o, i) => `<button class="mo-poll-opt" type="button" data-opt="${i}"><i></i><span>${esc(o)}</span></button>`).join('')}</div>`;
      actions = `<div class="mo-pop-actions row"><button class="adm-btn ghost" type="button" data-pop-close>Later</button><button class="adm-btn primary" type="button" data-pop-primary disabled>Send answer</button></div>`;
    }
    return `<button class="mo-pop-close-x" type="button" data-pop-close aria-label="Close">✕</button>
      <div class="mo-pop-glow" aria-hidden="true">${emojiOrIcon(p)}</div>
      ${img}
      <div class="mo-pop-kicker">${esc(kicker)}</div>
      <h3>${esc(p.title || 'Hello there')}</h3>
      ${body}
      <div class="mo-pop-err adm-hint" data-pop-err style="color:#fca5a5"></div>
      ${actions}`;
  }

  function renderPopupElement(p, preview) {
    const back = document.createElement('div');
    back.className = 'mo-pop-back' + (preview ? ' preview' : '');
    const card = document.createElement('div');
    card.className = 'mo-pop';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', preview ? 'false' : 'true');
    card.innerHTML = renderInner(p);
    back.appendChild(card);
    return { back, card };
  }

  /* pure visual binding shared by the live popup and the admin preview */
  function bindVisual(card, p, onDone) {
    const tpl = p.template || 'announce';
    const primary = card.querySelector('[data-pop-primary]');
    const errEl = card.querySelector('[data-pop-err]');
    const textEl = card.querySelector('[data-pop-text]');
    const catEl = card.querySelector('[data-pop-cat]');
    let rating = 0, pollIdx = -1;
    const sel = { gain: () => ({ rating, pollIndex: pollIdx, text: textEl ? String(textEl.value || '').trim() : '', category: catEl ? String(catEl.value || '') : '' }) };

    card.querySelectorAll('[data-pop-close]').forEach((b) => b.addEventListener('click', () => onDone && onDone(false, null)));
    card.querySelectorAll('[data-rate]').forEach((b) => b.addEventListener('click', () => {
      rating = Number(b.dataset.rate) || 0;
      card.querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('on', x === b));
      const extra = card.querySelector('[data-pop-extra]'); if (extra) extra.hidden = false;
      if (primary) primary.disabled = false;
      if (errEl) errEl.textContent = '';
      vibe(7); sound('tap') || null;
    }));
    card.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
      pollIdx = Number(b.dataset.opt);
      card.querySelectorAll('[data-opt]').forEach((x) => x.classList.toggle('on', x === b));
      if (primary) primary.disabled = false;
      if (errEl) errEl.textContent = '';
      vibe(7);
    }));
    if (primary) primary.addEventListener('click', () => {
      const v = sel.gain();
      if (tpl === 'rate' && (!v.rating || v.rating < 1 || v.rating > 10)) { if (errEl) errEl.textContent = 'Pick a number from 1 to 10 first.'; return; }
      if (tpl === 'poll' && v.pollIndex < 0) { if (errEl) errEl.textContent = 'Choose one answer first.'; return; }
      if (tpl === 'report' && v.text.length < 2) { if (errEl) errEl.textContent = 'Write a few words first.'; return; }
      onDone && onDone(true, Object.assign({ template: tpl }, v, { optionText: tpl === 'poll' && Array.isArray(p.options) ? String(p.options[v.pollIndex] || '') : '' }));
    });
    return sel;
  }

  /* ── live runtime ──────────────────────────────────────────────────── */
  function closeLive(seenId) {
    const el = state.el || (state.current && state.current._el) || null;
    if (el) {
      el.classList.remove('open');
      el.style.pointerEvents = 'none';
      setTimeout(() => { try { el.remove(); } catch (e) {} }, 340);
    }
    /* sweep any orphaned overlay so a closed popup can never be left on screen */
    document.querySelectorAll('.mo-pop-back:not(.preview)').forEach((b) => {
      if (b === el) return;
      b.classList.remove('open'); b.style.pointerEvents = 'none';
      setTimeout(() => { try { b.remove(); } catch (e) {} }, 340);
    });
    if (seenId) markSeen(seenId);
    state.el = null; state.current = null; state.showing = false;
    /* small cooldown: a tap that closes popup A must never open popup B mid-gesture */
    state.holdUntil = Date.now() + 520;
    setTimeout(pump, 540);
  }

  function showLive(p) {
    state.showing = true; state.current = p;
    /* v2.7.2: mark seen the moment it is shown — a popup never re-appears
       after logout / sign-in or on the next poll, even if closed by navigating away. */
    try { markSeen(p.id); } catch (e) {}
    if (p.onlyOnce) { try { if (C() && C().markPopupSeen) C().markPopupSeen(p.id, myEmail()); } catch (e) {} }
    const { back, card } = renderPopupElement(p, false);
    document.body.appendChild(back);
    state.el = back;
    requestAnimationFrame(() => requestAnimationFrame(() => back.classList.add('open')));
    sound('pop'); vibe(14);
    const email = myEmail(), name = myName();
    const finish = (submitted, data) => {
      if (!submitted) { closeLive(p.id); return; }
      const tpl = p.template || 'announce';
      if (tpl === 'announce') {
        /* announcement action buttons simply close (and follow a link if one was set) */
        if (p.actionLink && /^https?:\/\//i.test(String(p.actionLink))) { try { window.open(String(p.actionLink), '_blank', 'noopener'); } catch (e) {} }
        closeLive(p.id); return;
      }
      const entry = {
        popupId: p.id, popupTitle: p.title || '', user: name, email,
        type: tpl === 'rate' ? 'rating' : tpl === 'report' ? 'report' : tpl === 'poll' ? 'poll' : 'announcement',
      };
      if (tpl === 'rate') { entry.score = Number(data.rating) || 0; entry.text = data.text || ''; }
      else if (tpl === 'report') { entry.category = data.category || 'Other'; entry.text = data.text || ''; }
      else if (tpl === 'poll') { entry.answer = data.optionText || ''; entry.text = ''; }
      const p2 = C().submitInbox(entry).catch(() => null);
      /* immediate thank-you state — no waiting for the network round-trip */
      if (tpl === 'report') entry.category = data.category || 'Other';
      if (tpl === 'rate') entry.score = Number(data.rating) || 0;
      card.innerHTML = `<button class="mo-pop-close-x" type="button" data-pop-close aria-label="Close">✕</button>
        <div class="mo-pop-glow" aria-hidden="true">${tpl === 'rate' ? '★' : '✓'}</div>
        <div class="mo-pop-kicker">Sent</div>
        <h3>${tpl === 'rate' ? 'Thank you for rating' : tpl === 'report' ? 'Report received' : 'Answer sent'}</h3>
        <p class="mo-pop-thanks">${tpl === 'rate' ? 'Your ' + entry.score + '/10 is in the owner inbox.' : tpl === 'report' ? 'The team will look at your ' + esc(String(entry.category).toLowerCase()) + '.' : 'Your answer was recorded.'}</p>
        <div class="mo-pop-actions"><button class="adm-btn primary" type="button" data-pop-primary>Done</button></div>`;
      card.querySelectorAll('[data-pop-close]').forEach((b) => b.addEventListener('click', () => closeLive(p.id)));
      const doneBtn = card.querySelector('[data-pop-primary]');
      if (doneBtn) doneBtn.addEventListener('click', () => closeLive(p.id));
      sound('open'); vibe(18);
      /* state.showing stays true while the thank-you card is visible — the card closes via Done / ✕ */
      p2.catch(() => {});
    };
    bindVisual(card, p, finish);
  }

  function pump() {
    /* one popup at a time: never stack, never re-open while a card or its closing animation is on screen */
    if (state.showing || state.el) return;
    if (Date.now() < (state.holdUntil || 0)) return;
    if (document.querySelector('.mo-pop-back:not(.preview)')) return;
    if (!C() || !C().online) return;
    let list = [];
    try { list = C().popupList() || []; } catch (e) { return; }
    const next = list.filter(eligible).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
    if (next) showLive(next);
  }

  /* ── preview for the admin builder (no cloud writes, no seen marks) ── */
  function mountPreview(stage, p) {
    if (!stage) return;
    stage.innerHTML = '';
    const { back, card } = renderPopupElement(p, true);
    back.style.opacity = '1'; back.style.pointerEvents = 'auto'; back.style.display = 'block'; back.style.width = '100%';
    card.style.transform = 'none'; card.style.transition = 'none';
    stage.appendChild(back);
    bindVisual(card, p, (submitted) => {
      if (submitted) { card.style.transform = 'scale(.97)'; setTimeout(() => { card.style.transform = 'none'; }, 140); }
    });
  }

  /* pops a popup once right now in "preview/test" mode without saving it */
  function previewLive(p) {
    const { back, card } = renderPopupElement(p, false);
    document.body.appendChild(back);
    requestAnimationFrame(() => requestAnimationFrame(() => back.classList.add('open')));
    bindVisual(card, p, () => {
      back.classList.remove('open'); setTimeout(() => back.remove(), 320);
    });
    card.querySelectorAll('[data-pop-close]').forEach((b) => b.addEventListener('click', () => {
      back.classList.remove('open'); setTimeout(() => back.remove(), 320);
    }));
  }

  window.AdminPopups = { pump, mountPreview, previewLive, renderInner, eligible, _state: state };
})();
