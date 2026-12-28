/* MOETIFY v3.1.1 - runtime touch + paint polish. */
(function () {
  'use strict';
  try {
    /* mark native shell and keep scrolling fling budget tidy */
    var doc = document.documentElement;
    if (window.MoetifyNative || /Android/i.test(String(navigator.userAgent || ''))) doc.classList.add('native-app');
  } catch (e) {}
})();

