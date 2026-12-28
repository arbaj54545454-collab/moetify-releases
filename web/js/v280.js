/* ═══════════════════════════════════════════════════════════════════
   MOETIFY v2.8.2 · v280.js
   1) Rate MOETIFY — 10-star scale + optional note to owner.
      Fades out with "thank you for keep supporting" and lands in
      Admin → Inbox as type:'rating' (score 1..10, text).
   2) Hardware Back — closes the topmost Admin sheet / confirm /
      popup first and stays inside Admin instead of jumping Home.
   Loaded after v272.js so V161.ratingHtml / V161.bindRating are
   already defined and can be overridden cleanly.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const HIDE_KEY = 'moetify.rate.hide.v1';
  const low = (s) => String(s == null ? '' : s).toLowerCase();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function ratedScore() {
    try { return Math.max(0, Math.min(10, Number((window.L && L.pref && L.pref('rated')) || 0))); } catch (e) { return 0; }
  }
  function hiddenByUser() {
    try { return !!localStorage.getItem(HIDE_KEY); } catch (e) { return false; }
  }
  function setHidden(on) {
    try { if (on) localStorage.setItem(HIDE_KEY, String(Date.now())); else localStorage.removeItem(HIDE_KEY); } catch (e) {}
  }

  const STAR = '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5 6.1 20.6l1.2-6.5L2.5 9.5l6.6-.9z"/></svg>';
  const HEART = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M12 20.6l-1.3-1.2C5.6 14.9 2.5 12.1 2.5 8.6 2.5 5.9 4.6 3.8 7.3 3.8c1.6 0 3.1.7 4.7 2.5 1.6-1.8 3.1-2.5 4.7-2.5 2.7 0 4.8 2.1 4.8 4.8 0 3.5-3.1 6.3-8.2 10.8L12 20.6z"/></svg>';
  const LABELS = {
    1: 'Not good at all', 2: 'Needs a lot of work', 3: 'Rough around the edges', 4: 'Below average',
    5: 'Okay — could be better', 6: 'Decent', 7: 'Good', 8: 'Really good', 9: 'Almost perfect', 10: 'Perfect — love it',
  };

  /* ── 1. Rate MOETIFY: render ───────────────────────────────────── */
  let reRate = false;
  function ratingHtml10() {
    const mine = ratedScore();
    /* once submitted (and not re-opened through AI), the card stays folded away */
    if (!reRate && mine > 0 && hiddenByUser()) return '';
    /* returning rater: small thank-you card with a tap-to-rate-again option */
    if (!reRate && mine > 0) {
      return `<div class="set-sec v161-rating" id="v16-rating-sec">
        <div class="r10-box r10-already" data-r10-box data-r10-already="${mine}">
          <div class="r10-thanks on" data-r10-thanks aria-live="polite">
            <span class="r10-thanks-ico">${HEART}</span>
            <b>thank you for keep supporting</b>
            <span>You rated MOETIFY ${mine}/10${mine >= 9 ? ' — that means a lot.' : '.'}</span>
            <button class="r10-again" type="button" data-r10-again>Change my rating</button>
          </div>
        </div>
      </div>`;
    }
    const stars = [];
    for (let n = 1; n <= 10; n++) {
      stars.push(`<button class="r10-star" type="button" data-r10-star="${n}" aria-label="${n} out of 10" aria-pressed="false" title="${n} — ${LABELS[n]}">${STAR}<i>${n}</i></button>`);
    }
    return `<div class="set-sec v161-rating" id="v16-rating-sec">
      <div class="r10-box" data-r10-box>
        <div class="r10-head">
          <div class="rt-tx">
            <b data-r10-title>Rate MOETIFY</b>
            <span data-r10-sub>Tap 1 to 10 stars — 10 means perfect. You can add a note for the owner.</span>
          </div>
          <span class="r10-score" data-r10-score>–</span>
        </div>
        <div class="r10-stars" data-r10-pick role="radiogroup" aria-label="Rate MOETIFY from 1 to 10">${stars.join('')}</div>
        <div class="r10-note">
          <textarea class="r10-msg" data-r10-msg maxlength="280" rows="2" placeholder="Optional message to the owner… (what should we improve?)" aria-label="Optional message to the owner"></textarea>
          <span class="r10-count" data-r10-count>0/280</span>
        </div>
        <div class="r10-foot">
          <span class="r10-hint" data-r10-hint>Pick a star to continue</span>
          <button class="r10-send" type="button" data-r10-send disabled>Send rating</button>
        </div>
        <div class="r10-thanks" data-r10-thanks aria-live="polite">
          <span class="r10-thanks-ico">${HEART}</span>
          <b>thank you for keep supporting</b>
          <span data-r10-thanks-sub>Your rating went straight to the MOETIFY owner.</span>
        </div>
        <div class="r10-err" data-r10-err aria-live="polite"></div>
      </div>
    </div>`;
  }

  function sendRatingToAdmin(score, note) {
    const name = (() => {
      try {
        if (window.MoetifyAuth && MoetifyAuth.displayName) { const n = String(MoetifyAuth.displayName() || '').trim(); if (n && n !== 'there') return n; }
      } catch (e) {}
      try { if (window.V160 && V160.username) { const n = String(V160.username() || '').trim(); if (n) return n; } } catch (e) {}
      return 'MOETIFY user';
    })();
    let email = '';
    try { if (window.MoetifyAuth && MoetifyAuth.email) email = String(MoetifyAuth.email() || ''); } catch (e) {}
    if (!email) { try { email = String(localStorage.getItem('moetify.auth.session.v1') || '').replace(/^"|"$/g, ''); } catch (e) {} }
    const entry = {
      type: 'rating', score: Number(score) || 0, text: String(note || '').trim().slice(0, 280),
      user: name, email, source: 'settings', popupId: '', popupTitle: 'Settings → Rate MOETIFY',
      platform: 'MOETIFY', version: String((window.Features && Features.currentVersion && Features.currentVersion()) || ''),
    };
    if (window.AdminCloud && AdminCloud.submitInbox) {
      return AdminCloud.submitInbox(entry).catch(() => null);
    }
    return Promise.resolve(null);
  }

  /* ── 1b. Rate MOETIFY: bind ────────────────────────────────────── */
  function bindRating10(root) {
    const host = (root || document).querySelector ? (root || document).querySelector('#v16-rating-sec') : null;
    if (!host) return;
    const box = host.querySelector('[data-r10-box]');
    if (!box) return;

    /* already-rated card → let the user back into the picker */
    const again = box.querySelector('[data-r10-again]');
    if (again) {
      again.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        setHidden(false); reRate = true;
        /* rebuild the picker inside the same section */
        const tmp = document.createElement('div'); tmp.innerHTML = ratingHtml10();
        const fresh = tmp.firstElementChild;
        if (fresh) { host.replaceWith(fresh); bindRating10(document); }
      });
      return;
    }

    const pick = box.querySelector('[data-r10-pick]');
    const stars = Array.from(box.querySelectorAll('[data-r10-star]'));
    const sub = box.querySelector('[data-r10-sub]');
    const scoreEl = box.querySelector('[data-r10-score]');
    const send = box.querySelector('[data-r10-send]');
    const hint = box.querySelector('[data-r10-hint]');
    const msg = box.querySelector('[data-r10-msg]');
    const count = box.querySelector('[data-r10-count]');
    const err = box.querySelector('[data-r10-err]');
    const baseSub = sub ? sub.textContent : '';
    let chosen = 0, busy = false, sent = false;

    function paint(n) {
      stars.forEach((b) => {
        const k = Number(b.dataset.r10Star);
        b.classList.toggle('on', k <= n);
        b.classList.toggle('sel', k === n);
        b.setAttribute('aria-pressed', k === n ? 'true' : 'false');
      });
      if (scoreEl) scoreEl.textContent = n ? n + '/10' : '–';
    }
    function say(n) {
      if (sub) sub.textContent = n ? (n + '/10 — ' + LABELS[n]) : baseSub;
    }

    stars.forEach((b) => {
      const n = Number(b.dataset.r10Star);
      b.addEventListener('pointerenter', () => { if (!busy && !sent) paint(n); });
      b.addEventListener('pointerleave', () => { if (!busy && !sent) paint(chosen); });
      b.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (busy || sent) return;
        chosen = n; paint(n); say(n);
        send.disabled = false;
        hint.textContent = 'Message is optional — tap Send rating.';
        try { UI.haptic(10); } catch (e) {}
      });
    });

    if (msg) {
      msg.addEventListener('input', () => { if (count) count.textContent = msg.value.length + '/280'; });
      msg.addEventListener('click', (ev) => ev.stopPropagation());
    }

    send && send.addEventListener('click', async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (busy || sent || !chosen) return;
      busy = true; send.disabled = true; send.textContent = 'Sending…';
      if (err) err.textContent = '';
      const note = msg ? String(msg.value || '').trim() : '';
      try { L.rate(chosen, note); } catch (e) {}
      try { UI.haptic(16); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent('moetify:rated', { detail: { stars: chosen, note } })); } catch (e) {}
      const req = sendRatingToAdmin(chosen, note);
      /* let the thank-you animation start immediately; the write finishes in the background */
      const wait = Promise.race([req, new Promise((r) => setTimeout(r, 1400))]);
      await wait;
      sent = true; busy = false; reRate = false;
      setHidden(true);
      try { if (window.V160 && V160.refreshInboxRow) V160.refreshInboxRow(document); } catch (e) {}
      box.classList.add('sent');
      box.style.setProperty('--r10-pick-h', (pick ? pick.offsetHeight : 0) + 'px');
      if (pick) pick.classList.add('r10-fade');
      if (msg && msg.parentElement) msg.parentElement.classList.add('r10-fade');
      const foot = box.querySelector('.r10-foot'); if (foot) foot.classList.add('r10-fade');
      if (box.querySelector('.r10-head')) box.querySelector('.r10-head').classList.add('r10-fade');
      const th = box.querySelector('[data-r10-thanks]');
      const thSub = box.querySelector('[data-r10-thanks-sub]');
      if (thSub) thSub.textContent = chosen + '/10 sent — your note went straight to the owner.';
      if (th) th.classList.add('on');
      /* fade the whole card away after the thank-you has been read */
      setTimeout(() => { try { box.classList.add('r10-out'); } catch (e) {} }, 2600);
      setTimeout(() => { try { host.style.display = 'none'; } catch (e) {} }, 3400);
    });
  }

  /* keep the AI / other rating entry points able to bring the card back */
  window.addEventListener('moetify:rated', (ev) => {
    if (ev && ev.detail && ev.detail.stars && !ev.detail.note) setHidden(false);
  });

  function installRating() {
    if (window.V161) { V161.ratingHtml = ratingHtml10; V161.bindRating = bindRating10; }
    if (window.V160) { V160.ratingHtml = ratingHtml10; V160.bindRating = bindRating10; }
  }

  /* ── 2. Back button: Admin owns its layers ─────────────────────── */
  function topAdminSheet() {
    const all = document.querySelectorAll('.adm-sheet-back.open');
    return all.length ? all[all.length - 1] : null;
  }
  function closeAdminLayer() {
    /* typed-confirm dialog (no admin handle close API) */
    const sh = topAdminSheet();
    if (sh) {
      const cfNo = sh.querySelector('[data-cf-no]');
      if (cfNo) { try { cfNo.click(); } catch (e) {} return true; }
      /* leave the "unsaved changes?" confirm to the sheet's own outlet when present */
      try { if (window.AdminUI && AdminUI.closeSheet) AdminUI.closeSheet(false); } catch (e) {}
      return true;
    }
    /* live / preview admin popup */
    const pop = document.querySelector('.mo-pop-back.open') || document.querySelector('.mo-pop-back:not(.preview)');
    if (pop) {
      const x = pop.querySelector('.mo-pop-close-x[data-pop-close]') || pop.querySelector('[data-pop-close]');
      if (x) { try { x.click(); } catch (e) {} return true; }
    }
    /* legacy confirm dialogs that app.js knows about are handled below */
    return false;
  }
  function installBack() {
    const prev = window.moetifyBack;
    if (typeof prev !== 'function' || prev.__v280Wrap) return;
    const wrapped = function () {
      if (!App.closingActive) {
        const sh = topAdminSheet();
        const pop = document.querySelector('.mo-pop-back.open') || document.querySelector('.mo-pop-back:not(.preview)');
        if (sh || pop) {
          if (closeAdminLayer()) { try { window.exitArmedAt = 0; } catch (e) {} return true; }
        }
      }
      return prev.apply(this, arguments);
    };
    wrapped.__v280Wrap = true;
    window.moetifyBack = wrapped;
  }

  /* ── init ──────────────────────────────────────────────────────── */
  function init() {
    installRating();
    installBack();
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(init, 0);
  else document.addEventListener('DOMContentLoaded', init);
  /* V161 exposes itself inside its own init; retry once in case load order shifts */
  setTimeout(installRating, 400);

  window.V280 = { version: '3.3.3', ratingHtml: ratingHtml10, bindRating: bindRating10, sendRatingToAdmin };
})();
