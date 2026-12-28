/* MOETIFY v3.0.0 — runtime polish shared by web + native shell.
   · marks the native shell so scroll surfaces keep an opaque underlay
   · tracks active scrolling (one passive capture listener) to pause
     decorative animations + drop heavy shadows mid-fling, which is what
     kept Android WebView from dropping tiles during fast scrolls. */
(function () {
  'use strict';
  var doc = document.documentElement;
  try {
    var ua = String(navigator.userAgent || '');
    if (window.MoetifyNative || /Android/i.test(ua)) doc.classList.add('native-app');
  } catch (e) {}

  var timer = 0;
  var scrolling = false;
  /* v3.1.15: the old html.is-scrolling class forced a whole-document style
     recalc at the start and end of every fling on Android WebView. The
     state is still tracked for callers, but the root class is never toggled. */
  function onScroll() {
    if (!scrolling) scrolling = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      scrolling = false;
      timer = 0;
    }, 140);
  }
  try {
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  } catch (e) {
    try { document.addEventListener('scroll', onScroll, true); } catch (e2) {}
  }

  /* After a scroll fling on the social body, make sure no route-level
     entrance animation is left holding a layer. */
  try {
    window.addEventListener('pageshow', function () {
      if (timer) { clearTimeout(timer); timer = 0; }
      scrolling = false;
    });
  } catch (e) {}

  window.V300 = { version: '3.3.3', scrolling: function () { return scrolling; } };
})();
