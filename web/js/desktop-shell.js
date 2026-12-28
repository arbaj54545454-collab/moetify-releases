/* Moetify desktop shell bridge (Windows Electron).
   Adds a draggable title strip, window controls, tray/media-key actions and
   now-playing telemetry on top of the unmodified Moetify web app. */
(function () {
  'use strict';
  var shell = window.moetifyShell;
  if (!shell) return;

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  function buildBar() {
    if (document.getElementById('mz-shell-bar')) return;
    document.documentElement.classList.add('desktop-shell');
    var bar = document.createElement('div');
    bar.id = 'mz-shell-bar';
    bar.innerHTML =
      '<div class="mz-shell-brand"><span class="mz-shell-dot"></span><span class="mz-shell-word">MOETIFY</span><span class="mz-shell-tag">DESKTOP</span></div>' +
      '<div class="mz-shell-ctl">' +
      '<button type="button" class="mz-shell-btn" data-mz-win="minimize" aria-label="Minimize"><svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 6h8" stroke="currentColor" stroke-width="1.3" fill="none"/></svg></button>' +
      '<button type="button" class="mz-shell-btn" data-mz-win="toggle-maximize" aria-label="Maximize"><svg viewBox="0 0 12 12" width="12" height="12"><rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.3" fill="none"/></svg></button>' +
      '<button type="button" class="mz-shell-btn mz-shell-close" data-mz-win="close" aria-label="Close"><svg viewBox="0 0 12 12" width="12" height="12"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.3" fill="none"/></svg></button>' +
      '</div>';
    bar.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-mz-win]');
      if (b) shell.window(b.getAttribute('data-mz-win'));
    });
    document.body.appendChild(bar);
  }

  function act(action) {
    try {
      var P = window.Player;
      if (!P) return;
      if (action === 'play-pause') P.toggle();
      else if (action === 'next') P.next();
      else if (action === 'prev') P.prev();
      else if (action === 'stop') { if (P.playing) P.toggle(); }
    } catch (e) {}
  }

  function report() {
    try {
      var P = window.Player;
      if (!P || !P.current) return;
      var t = P.current;
      shell.nowPlaying({
        title: String(t.title || t.name || ''),
        artist: String(t.artist || t.author || ''),
        isPlaying: !!(P.playing && !P.paused),
      });
    } catch (e) {}
  }

  ready(function () {
    buildBar();
    if (shell.onAction) shell.onAction(act);
    setInterval(report, 1500);
    report();
  });
})();
