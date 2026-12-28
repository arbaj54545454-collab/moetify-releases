/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · util.js — icons, logo, formatters, tiny helpers
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ── stroke icons (24×24) ───────────────────────────────────── */
  const P = {
    play: 'M8 5.2v13.6c0 .9 1 1.4 1.7.9l10-6.8c.7-.4.7-1.4 0-1.8l-10-6.8c-.7-.5-1.7 0-1.7.9z',
    video: 'M4 6.5h11.5v11H4zM15.5 10.2l4.5-2.7v9l-4.5-2.7',
    grid: 'M4 4h6.6v6.6H4zM13.4 4H20v6.6h-6.6zM4 13.4h6.6V20H4zM13.4 13.4H20V20h-6.6z',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    sort: 'M8 4v16M8 4L5 7M8 4l3 3M16 20V4M16 20l-3-3M16 20l3-3',
    grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    headphones: 'M4 14v-2a8 8 0 0116 0v2M4 14h3.2v5.5H5.2A1.2 1.2 0 014 18.3zM20 14h-3.2v5.5h1.8a1.2 1.2 0 001.2-1.2z',
    image: 'M4 5.5h16v13H4zM4.5 16l4.2-4.2 3.3 3.3 2.5-2.5L20 17.5M15.8 9.2h.01',
    pause: 'M7.5 5h3v14h-3zM13.5 5h3v14h-3z',
    next: 'M6 6.2v11.6c0 .8.9 1.3 1.6.8l8.2-5.8c.6-.4.6-1.2 0-1.6L7.6 5.4C6.9 4.9 6 5.4 6 6.2zM18 5.5v13',
    prev: 'M18 6.2v11.6c0 .8-.9 1.3-1.6.8L8.2 12.8c-.6-.4-.6-1.2 0-1.6l8.2-5.8c.7-.5 1.6 0 1.6.8zM6 5.5v13',
    shuffle: 'M3 7h3.2c2 0 3.6 1 4.8 2.8l2 3.4c1.2 1.8 2.8 2.8 4.8 2.8H21M3 17h3.2c1.2 0 2.2-.4 3.1-1.1M13.7 8.1c.9-.7 1.9-1.1 3.1-1.1H21M18 4l3 3-3 3M18 13l3 3-3 3',
    repeat: 'M17 2.5l3.5 3.5L17 9.5M3.5 11V9a3 3 0 013-3h14M7 21.5L3.5 18 7 14.5M20.5 13v2a3 3 0 01-3 3h-14',
    repeat1: 'M17 2.5l3.5 3.5L17 9.5M3.5 11V9a3 3 0 013-3h14M7 21.5L3.5 18 7 14.5M20.5 13v2a3 3 0 01-3 3h-14M12 10.5v5M12 10.5l-1.8 1.3',
    heart: 'M12 20.3S3.8 15.4 3.8 9.6A4.6 4.6 0 0112 6.9a4.6 4.6 0 018.2 2.7c0 5.8-8.2 10.7-8.2 10.7z',
    heartFill: 'M12 20.8S3.4 15.7 3.4 9.5A4.9 4.9 0 0112 6.6a4.9 4.9 0 018.6 2.9c0 6.2-8.6 11.3-8.6 11.3z',
    dots: 'M5 12h.01M12 12h.01M19 12h.01',
    eye: 'M2.5 12s3.6-6.4 9.5-6.4S21.5 12 21.5 12s-3.6 6.4-9.5 6.4S2.5 12 2.5 12zM12 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z',
    plus: 'M12 5v14M5 12h14',
    check: 'M4.5 12.5l5 5 10-11',
    x: 'M6 6l12 12M18 6L6 18',
    back: 'M14.5 5.5L8 12l6.5 6.5',
    chev: 'M9.5 5.5L16 12l-6.5 6.5',
    down: 'M5.5 9.5L12 16l6.5-6.5',
    search: 'M11 4.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM16 16l4.5 4.5',
    sparkle: 'M12 2.8l2.2 5.6 5.6 2.2-5.6 2.2L12 18.4l-2.2-5.6-5.6-2.2 5.6-2.2L12 2.8zM19 16.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1z',
    mic: 'M12 3a3 3 0 00-3 3v5.5a3 3 0 006 0V6a3 3 0 00-3-3zM6 11.2a6 6 0 0012 0M12 17.2V21M9 21h6',
    home: 'M4 10.6L12 4l8 6.6V19a1.4 1.4 0 01-1.4 1.4H5.4A1.4 1.4 0 014 19v-8.4zM9.5 20.4v-6.2h5v6.2',
    compass: 'M12 3a9 9 0 100 18 9 9 0 000-18zM15.6 8.4l-2 5.2-5.2 2 2-5.2 5.2-2z',
    globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3.2 12h17.6M12 3c2.4 2.5 3.7 5.6 3.7 9s-1.3 6.5-3.7 9c-2.4-2.5-3.7-5.6-3.7-9S9.6 5.5 12 3z',
    library: 'M4 5.5v13M8.5 5.5v13M12.5 4.6l7 13.8M4 8.5h4.5M4 12h4.5',
    playlist: 'M4 6h12M4 11h9M4 16h6M15 17V6.2l5-1.1v10.7M15 17a2.1 2.1 0 11-4.2 0 2.1 2.1 0 014.2 0zM20 15.8a2.1 2.1 0 11-4.2 0 2.1 2.1 0 014.2 0z',
    settings: 'M12 8.6a3.4 3.4 0 100 6.8 3.4 3.4 0 000-6.8zM19.4 12a7.4 7.4 0 00-.1-1.2l2-1.5-2-3.4-2.3 1a7.5 7.5 0 00-2-1.2L14.6 3h-4l-.4 2.7a7.5 7.5 0 00-2 1.2l-2.3-1-2 3.4 2 1.5a7.4 7.4 0 000 2.4l-2 1.5 2 3.4 2.3-1a7.5 7.5 0 002 1.2l.4 2.7h4l.4-2.7a7.5 7.5 0 002-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z',
    radio: 'M12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM7.8 7.8a6 6 0 000 8.4M16.2 7.8a6 6 0 010 8.4M4.9 4.9a10 10 0 000 14.2M19.1 4.9a10 10 0 010 14.2',
    queue: 'M4 6h11M4 11h11M4 16h7M17 13v7M17 13l4 1.6M17 20l4-1.6',
    lyrics: 'M4 6.5h16M4 11h10M4 15.5h7M15.5 14.5c1.8 0 3 1.4 3 3.4v2.6M15.5 14.5c-1.8 0-3 1.4-3 2.7s1.2 2.3 2.6 2.3c1.5 0 3.4-1.2 3.4-3.3',
    sliders: 'M5 7h6M15 7h4M5 12h2M11 12h8M5 17h9M18 17h1M13 5v4M9 10v4M16 15v4',
    moon: 'M19.5 14.5A8 8 0 019.5 4.5a8 8 0 109.9 10z',
    gauge: 'M5 18a9 9 0 1114 0M12 13l3.5-4.5M7.5 18h9',
    share: 'M12 15V4M8.5 7.2L12 3.7l3.5 3.5M5 12.5v6.2A1.3 1.3 0 006.3 20h11.4a1.3 1.3 0 001.3-1.3v-6.2',
    link: 'M10 14a4.5 4.5 0 006.4 0l2.4-2.4a4.5 4.5 0 00-6.4-6.4L11 6.6M14 10a4.5 4.5 0 00-6.4 0l-2.4 2.4a4.5 4.5 0 006.4 6.4l1.4-1.4',
    plusQueue: 'M4 6h11M4 11h11M4 16h7M17 13v8M13 17h8',
    artist: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20.5c.6-3.8 3.6-6 7.5-6s6.9 2.2 7.5 6',
    album: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 10.3a1.7 1.7 0 100 3.4 1.7 1.7 0 000-3.4z',
    trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.2a1.3 1.3 0 001.3 1.3h6.8a1.3 1.3 0 001.3-1.3L17.5 7M10 11v6M14 11v6',
    clock: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM12 7.5V12l3 2',
    pin: 'M9 3.5h6l-.6 5.2 3.1 3.1v1.7H6.5v-1.7l3.1-3.1L9 3.5zM12 13.5V21',
    podcast: 'M12 11.5a2.2 2.2 0 100-4.4 2.2 2.2 0 000 4.4zM8.2 20.5a8.6 8.6 0 112.4-6.4M9.5 20.5c-1.5-2-2.4-4.3-2.2-6.6M14.5 20.5c1.5-2 2.4-4.3 2.2-6.6M12 14v6.5',
    up: 'M12 19V5M6 11l6-6 6 6',
    bell: 'M6 16.5V11a6 6 0 0112 0v5.5l1.7 2H4.3l1.7-2zM10 20.2a2.1 2.1 0 004 0',
    phoneOff: 'M4 6.5c2-2 4.5-2.5 7-1.5M14 5.2c2.5 0 5 .9 6 2.3l-2.5 3-2.6-1v3.2M4 10.4l2.5 3 2.6-1v3.2M12 14.5v5M9.5 19.5h5M4 4l16 16',
    battery: 'M4 8.5h13.5v7H4zM17.5 10.5h2.2v3h-2.2M7 11v3M10 11v3',
    scissors: 'M7.2 6.2a2.4 2.4 0 11-3.4 3.4 2.4 2.4 0 013.4-3.4zM7.2 17.8a2.4 2.4 0 11-3.4-3.4 2.4 2.4 0 013.4 3.4zM7 8.2L20 18M7 15.8L20 6',
    chat: 'M4.5 5.5h15v10.2h-8.2L7 19.5v-3.8H4.5zM8.5 9.5h7M8.5 12.5h4.5',
    chart: 'M4 19.5h16M6.5 19.5v-6M11 19.5V8M15.5 19.5v-9M20 19.5V5',
    mixer: 'M5 8.5h14M5 15.5h14M9 6.2v4.6M15.5 13.2v4.6',
    note: 'M6 4.5h9l3.5 3.5v11.5H6zM14.5 4.5V8H18M9 12.5h6M9 15.5h4',
    flame: 'M12 3.2c3.6 3.6 5.8 6.3 5.8 9.5a5.8 5.8 0 01-11.6 0c0-1.8.8-3.4 2.1-5 .3 1.3 1 2 2 2 .1-2.6.7-4.6 1.7-6.5z',
    bolt: 'M13.2 3L5.5 13.2h5.4L9.6 21l8.9-11h-5.7z',
    sortSize: 'M4 6.5h8M4 11.5h5M4 16.5h3M16 4.5v15M12.5 16l3.5 3.5 3.5-3.5',
    sortTime: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4.2l2.8 1.8',
    pulse: 'M3 12h4l2-6 4 12 2.5-7 1.5 1h4',
    heartPulse: 'M12 20.3S3.8 15.4 3.8 9.6A4.6 4.6 0 0112 6.9a4.6 4.6 0 018.2 2.7c0 5.8-8.2 10.7-8.2 10.7zM3 12.5h5l1.5-2.5 2 4 1.5-2.5H21',
    story: 'M5 5h14a1 1 0 011 1v10a1 1 0 01-1 1H9l-4 3zM8 9h8M8 12.5h5',
    down2: 'M12 5v14M6 13l6 6 6-6',
    music: 'M9 18.2V6.5l10-2v11.4M9 18.2a2.6 2.6 0 11-5.2 0 2.6 2.6 0 015.2 0zM19 15.9a2.6 2.6 0 11-5.2 0 2.6 2.6 0 015.2 0z',
    local: 'M4 7.5h16v11H4zM4 7.5l2-3h12l2 3M9 12.5h6',
    wave: 'M4 12h2l1.5-5 2.5 10 2.5-14 2.5 16 2 6 1-11H20',
    speed: 'M5 18a9 9 0 1114 0M12 13l3.5-4.5M6.5 18h11M12 13a1.3 1.3 0 100 .01',
    wifi: 'M4 9.5a12 12 0 0116 0M7 12.8a8 8 0 0110 0M10 16a3.5 3.5 0 014 0M12 19.2h.01',
    sad: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM8.5 10h.01M15.5 10h.01M8.5 16.2c.9-1 2.1-1.5 3.5-1.5s2.6.5 3.5 1.5',
    fire: 'M12 3s1 3.5-1.2 5.6C8.8 10.5 7 11.6 7 14.4A5.2 5.2 0 0012.2 20a5.3 5.3 0 005.3-5.4c0-3.4-2.5-4.6-2.5-4.6s.2 2-1 2.6c.2-4-2-9.6-2-9.6z',
    radio2: 'M4 9.5h16v9.5H4zM7 9.5l10-5M15.5 14a2 2 0 100 .01',
    volume: 'M4 9.5h3.2l4.6-3.8v12.6L7.2 14.5H4zM15.5 9a4.3 4.3 0 010 6M18.2 6.4a8 8 0 010 11.2',
    volumeOff: 'M4 9.5h3.2l4.6-3.8v12.6L7.2 14.5H4zM16 9.5l5 5M21 9.5l-5 5',
    download: 'M12 4.5v11M7.5 11.5L12 16l4.5-4.5M5 19.5h14',
    update: 'M19.5 12a7.5 7.5 0 11-2.2-5.3M19.5 4.5v4h-4',
    spotify: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM7.6 9.4c2.8-.8 6-.5 8.8 1M8.2 12.6c2.3-.6 4.9-.3 7.1.9M8.8 15.6c1.8-.4 3.7-.2 5.5.7',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6',
    bookmark: 'M6.5 4h11a1 1 0 011 1v15l-6.5-4-6.5 4V5a1 1 0 011-1z',
    bookmarkFill: 'M6.5 4h11a1 1 0 011 1v15l-6.5-4-6.5 4V5a1 1 0 011-1z',
    user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20.5c.6-3.8 3.6-6 7.5-6s6.9 2.2 7.5 6',
    edit: 'M4 20h4l10.5-10.5a2.1 2.1 0 00-3-3L5 17l-1 3zM14 7l3 3',
    lock: 'M6.5 10.5h11V20h-11zM8.5 10.5V8a3.5 3.5 0 017 0v2.5',
    ban: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM5.9 5.9l12.2 12.2',
    send: 'M20.5 3.5L3.5 10.5l7 2.7 2.7 7 7.3-16.7zM10.5 13.2l5-5',
    smile: 'M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM8.5 10h.01M15.5 10h.01M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8',
    /* four-point AI spark with a satellite spark — the assistant mark */
    ai: 'M10.2 2.6l2.05 5.35L17.6 10l-5.35 2.05L10.2 17.4l-2.05-5.35L2.8 10l5.35-2.05L10.2 2.6zM18.6 13.4l1.05 2.75L22.4 17.2l-2.75 1.05L18.6 21l-1.05-2.75L14.8 17.2l2.75-1.05L18.6 13.4z',
    /* v3.0.0: comment reply arrow */
    reply: 'M9.5 6.5L4 11.5l5.5 5M4 11.5h9.4a5.6 5.6 0 015.6 5.6V19',
  };
  const FILLED = { play: 1, pause: 1, heartFill: 1, sparkle: 1, fire: 1, bookmarkFill: 1, ai: 1 };

  function ico(name, size) {
    const s = size || 22;
    const d = P[name] || P.music;
    const fill = FILLED[name] ? 'currentColor' : 'none';
    const sw = name === 'dots' ? 3.4 : (name === 'heartFill' ? 0 : 1.75);
    return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${name === 'dots' ? `<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>` : `<path d="${d}"/>`}</svg>`;
  }

  /* ── MOETIFY mark — retro sunset glass badge ────────────────── */
  function logoDefs() {
    return `<svg id="m-defs" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">
      <defs>
        <linearGradient id="mBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#d4d4d8"/><stop offset=".2" stop-color="#8a8a95"/>
          <stop offset=".46" stop-color="#3a3a44"/><stop offset=".72" stop-color="#121216"/>
          <stop offset="1" stop-color="#2a2a33"/>
        </linearGradient>
        <linearGradient id="mInk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffffff"/><stop offset=".58" stop-color="#f4f4f5"/><stop offset="1" stop-color="#d4d4d8"/>
        </linearGradient>
        <linearGradient id="mRim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#000000" stop-opacity=".96"/><stop offset=".42" stop-color="#000000" stop-opacity=".78"/>
          <stop offset=".72" stop-color="#000000" stop-opacity=".88"/><stop offset="1" stop-color="#000000" stop-opacity=".96"/>
        </linearGradient>
        <radialGradient id="mGloss" cx=".32" cy=".2" r=".7">
          <stop offset="0" stop-color="#ffffff" stop-opacity=".62"/><stop offset=".55" stop-color="#ffffff" stop-opacity=".08"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="mShade" x1="0" y1="0" x2="0" y2="1">
          <stop offset=".45" stop-color="#05050c" stop-opacity="0"/><stop offset="1" stop-color="#05050c" stop-opacity=".5"/>
        </linearGradient>
        <clipPath id="mClip"><circle cx="100" cy="100" r="88"/></clipPath>
      </defs>
    </svg>`;
  }

  function logo(size) {
    const s = size || 64;
    return `<svg class="m-logo" width="${s}" height="${s}" viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="MOETIFY">
      <circle cx="100" cy="100" r="94" fill="#0b0b16" opacity=".55"/>
      <circle cx="100" cy="100" r="90" fill="url(#mBg)"/>
      <g clip-path="url(#mClip)">
        <rect x="0" y="0" width="200" height="200" fill="url(#mShade)"/>
        <rect x="8" y="121" width="184" height="3.4" rx="1.7" fill="#07070f" opacity=".72"/>
        <rect x="14" y="130.6" width="172" height="5.4" rx="2.7" fill="#07070f" opacity=".74"/>
        <rect x="22" y="141.5" width="156" height="7.6" rx="3.8" fill="#07070f" opacity=".76"/>
        <rect x="34" y="154" width="132" height="10.5" rx="5.2" fill="#07070f" opacity=".78"/>
        <circle cx="100" cy="100" r="88" fill="url(#mGloss)"/>
        <ellipse cx="100" cy="152" rx="66" ry="30" fill="#ffffff" opacity=".09"/>
      </g>
      <path d="M61 127V85.5C61 74.5 74 70 81.5 80L100 104.5 118.5 80C126 70 139 74.5 139 85.5V127" stroke="#080812" stroke-opacity=".34" stroke-width="13.5" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 2.6)"/>
      <path d="M61 127V85.5C61 74.5 74 70 81.5 80L100 104.5 118.5 80C126 70 139 74.5 139 85.5V127" stroke="url(#mInk)" stroke-width="12.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M66.5 89V83C66.5 79.2 71 77.6 73.8 81.2L76.5 84.8" stroke="#ffffff" stroke-opacity=".9" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M38 86A74 74 0 0 1 118 29.5" stroke="#000000" stroke-opacity=".92" stroke-width="5" stroke-linecap="round"/>
      <path d="M162 74a76 76 0 0 1 4 40" stroke="#000000" stroke-opacity=".8" stroke-width="3.4" stroke-linecap="round"/>
      <circle cx="100" cy="100" r="88.8" stroke="url(#mRim)" stroke-width="3.4"/>
      <circle cx="100" cy="100" r="79" stroke="#ffffff" stroke-opacity=".12" stroke-width="1"/>
      <path d="M153 44l2.3 6 6 2.3-6 2.3-2.3 6-2.3-6-6-2.3 6-2.3 2.3-6z" fill="#ffffff" opacity=".92"/>
      <path d="M45 134l1.4 3.6 3.6 1.4-3.6 1.4-1.4 3.6-1.4-3.6-3.6-1.4 3.6-1.4 1.4-3.6z" fill="#ffffff" opacity=".7"/>
      <circle cx="150" cy="112" r="2.2" fill="#ffffff" opacity=".7"/>
      <circle cx="54" cy="58" r="1.8" fill="#ffffff" opacity=".6"/>
      <g class="m-xeyes" aria-hidden="true">
        <g class="m-xe a"><path d="M69 80l12 12M81 80l-12 12"/></g>
        <g class="m-xe b"><path d="M119 80l12 12M131 80l-12 12"/></g>
      </g>
    </svg>`;
  }

  /* ── formatters ─────────────────────────────────────────────── */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }
  function fmtTotal(sec) {
    /* v3.1.3: round once at total-minutes level so 59:40 never renders "60 min"
       and 1:59:40 never renders "1 hr 60 min". */
    const totalMin = Math.max(0, Math.round((Number(sec) || 0) / 60));
    const h = Math.floor(totalMin / 60), m = totalMin % 60;
    if (h) return `${h} hr ${m} min`;
    return `${m} min`;
  }
  /* v3.1.3: one duration truth for every track object — numeric seconds first,
     clock string ("3:45" / "1:02:03") as fallback, so totals and rows never
     disagree when a track only carries one of the two. */
  function parseClock(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v > 0 ? Math.round(v) : 0;
    const s = String(v).trim();
    if (!s) return 0;
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
    const parts = s.split(':').map((x) => Number(x) || 0);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    const m = s.match(/^(\d+)\s*min(?:ute)?s?(?:\s*(\d+)\s*s(?:ec(?:ond)?s?)?)?/i);
    if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
    return 0;
  }
  /* v3.3.3: persisted duration cache. Some catalogue rows (explore/trending)
     ship without a length; once resolved from video details it is remembered
     by video_id so rows and playlist totals stay correct across reloads. */
  const DUR_KEY = 'moetify.durations.v1';
  let durMap = {};
  try { durMap = JSON.parse(localStorage.getItem(DUR_KEY) || '{}') || {}; } catch (e) { durMap = {}; }
  let durSaveT = 0;
  function durCacheSave() {
    if (durSaveT) return;
    durSaveT = setTimeout(() => {
      durSaveT = 0;
      try {
        const keys = Object.keys(durMap);
        if (keys.length > 4000) {
          keys.sort((a, b) => ((durMap[a] && durMap[a].at) || 0) - ((durMap[b] && durMap[b].at) || 0));
          keys.slice(0, keys.length - 2500).forEach((k) => { delete durMap[k]; });
        }
        localStorage.setItem(DUR_KEY, JSON.stringify(durMap));
      } catch (e) {}
    }, 400);
  }
  function durCached(vid) {
    if (!vid) return 0;
    const e = durMap[String(vid)];
    return e ? Math.max(0, Math.round(Number(e.s) || 0)) : 0;
  }
  function durRemember(vid, sec) {
    sec = Math.round(Number(sec) || 0);
    if (!vid || sec <= 0) return;
    durMap[String(vid)] = { s: sec, at: Date.now() };
    durCacheSave();
  }
  function durSecOf(t) {
    if (!t) return 0;
    const own = Math.max(0, Math.round(Number(t.duration_sec) || 0)) || parseClock(t.duration) || parseClock(t.length) || 0;
    if (own > 0) return own;
    return durCached(t.video_id || t.id || '');
  }
  const durPending = {};
  function durFetch(vid) {
    if (durPending[vid]) return durPending[vid];
    return (durPending[vid] = (async () => {
      try {
        const r = await API.get('/api/details', { id: vid }, { timeout: 12000 });
        const tr = r && (r.track || r);
        const sec = tr ? Math.max(0, Math.round(Number(tr.duration_sec) || 0)) || parseClock(tr.duration) || 0 : 0;
        if (sec > 0) durRemember(vid, sec);
        return sec;
      } catch (e) { return 0; } finally { delete durPending[vid]; }
    })());
  }
  /* Resolve real lengths for any track whose duration is 0/missing. Updates
     the track objects in place, the cache, any matching rendered row, and
     (via L.noteDuration) saved playlists/favourites. Bounded to 80 lookups. */
  let durBackfillRunning = 0;
  async function backfillDurations(tracks, onOne) {
    const list = Array.isArray(tracks) ? tracks : [];
    const need = [];
    const seen = new Set();
    for (const t of list) {
      if (!t || !t.video_id) continue;
      if (durSecOf(t) > 0) continue;
      const vid = String(t.video_id);
      const c = durCached(vid);
      if (c > 0) { t.duration_sec = c; if (!t.duration || t.duration === '0:00') t.duration = fmtTime(c); if (onOne) { try { onOne(t, c); } catch (e) {} } continue; }
      if (seen.has(vid) || need.length >= 80) continue;
      seen.add(vid); need.push(t);
    }
    if (!need.length) return 0;
    let fixed = 0, next = 0;
    durBackfillRunning++;
    try {
      const worker = async () => {
        while (next < need.length) {
          const t = need[next++];
          const vid = String(t.video_id);
          const sec = await durFetch(vid);
          if (!(sec > 0)) continue;
          fixed++;
          for (const x of list) {
            if (!x || String(x.video_id) !== vid) continue;
            x.duration_sec = sec;
            if (!x.duration || x.duration === '0:00') x.duration = fmtTime(sec);
          }
          try { if (window.L && L.noteDuration) L.noteDuration(vid, sec); } catch (e) {}
          try {
            const esc = (window.CSS && CSS.escape) ? CSS.escape(vid) : vid;
            document.querySelectorAll('.trow[data-vid="' + esc + '"] .tdur, [data-vid="' + esc + '"] .tdur').forEach((el) => { el.textContent = fmtTime(sec); });
          } catch (e) {}
          if (onOne) { try { onOne(t, sec); } catch (e) {} }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, need.length) }, () => worker()));
    } finally { durBackfillRunning--; }
    return fixed;
  }
  function fmtCount(n) {
    n = Number(n) || 0;
    if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(n);
  }
  function fmtDate(ts) {
    try {
      const d = new Date(ts);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    } catch (e) { return ''; }
  }
  function fmtAgo(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 86400 * 30) return Math.floor(s / 86400) + 'd ago';
    return fmtDate(ts);
  }
  function plural(n, one, many) { return `${n} ${n === 1 ? one : (many || one + 's')}`; }
  function pad2(n) { return pad(n); }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  /* ── art url high-res upgrade ───────────────────────────────── */
  function artUrl(t, size) {
    const sz = size || 400;
    let s = String(t || '').trim();
    if (!s) return '';
    if (s.startsWith('//')) s = 'https:' + s;
    if (s.includes('googleusercontent.com')) {
      if (/=w\d+-h\d+/.test(s)) s = s.replace(/=w\d+-h\d+[^=]*/g, `=w${sz}-h${sz}-l90-rj`);
      else if (/=s\d+/.test(s)) s = s.replace(/=s\d+[^=]*/g, `=s${sz}`);
      else if (!s.includes('=')) s += `=w${sz}-h${sz}-l90-rj`;
    } else if (s.includes('ytimg.com') && /\/(hq|sd|mq)default\./.test(s)) {
      s = s.replace(/\/(hq|sd|mq)default\./, '/hqdefault.');
    }
    // Inside the Android app artwork loads straight from the CDN (the
    // WebView fetches it without CORS limits). Only the optional desktop
    // engine mode routes images through /api/img.
    if (/^https?:\/\//i.test(s) && typeof API !== 'undefined' && API && API.url && !API.native) {
      try { return API.url('/api/img', { url: s }); } catch (e) { return s; }
    }
    return s;
  }

  /* ── colour helpers ─────────────────────────────────────────── */
  function hexRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()) || /^#?([0-9a-f]{3})$/i.exec(String(hex || '').trim());
    if (!m) return [255, 255, 255];
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgbHex(r, g, b) { return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
  function mix(hexA, hexB, t) {
    const a = hexRgb(hexA), b = hexRgb(hexB);
    return rgbHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  }
  function lum(hex) { const [r, g, b] = hexRgb(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; }
  function hueOf(hex) {
    const [r, g, b] = hexRgb(hex).map((v) => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!d) return 0;
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return ((h * 60) + 360) % 360;
  }
  function hueHex(hue, sat, light) {
    // HSL → RGB hex
    const s = sat / 100, l = light / 100, k = (n) => (n + hue / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbHex(f(0) * 255, f(8) * 255, f(4) * 255);
  }

  /* ── misc ───────────────────────────────────────────────────── */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rafThrottle = (fn) => { let queued = false, lastArgs; return function (...args) { lastArgs = args; if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fn.apply(this, lastArgs); }); }; };
  function debounce(fn, ms) { let t; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); }; }
  /* v3.1.2: one gate for every vibration in the app. The Settings "Haptic
     ticks" switch is the only authority: off → nothing vibrates (no caller can
     bypass it), on → short ticks on option taps. 24 ms debounce so a single
     gesture that fires two handlers never buzzes twice. */
  let _hapAt = 0;
  function haptic(ms) {
    try {
      if (!window.L || !L.pref) return;
      if (L.pref('haptics') !== true && !L.pref('ultraPro')) return;
      const t = performance.now ? performance.now() : Date.now();
      if (t - _hapAt < 24) return;
      _hapAt = t;
      if (navigator.vibrate) navigator.vibrate(ms || 8);
    } catch (e) { /* noop */ }
  }
  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* MOETIFY themes: graphite glass default + v1.6 colours. */
  const THEMES = [
    { key: 'mono', name: 'Monochrome', c: ['#f4f4f5', '#a1a1aa', '#52525b'] },
    /* v3.3.1: legacy themes now carry full palettes too, so every surface in
       the app + Social picks up the theme instead of only a few CSS rules. */
    { key: 'rose', name: 'Baby Pinkish', c: ['#ffd3e2', '#f6a8c8', '#b96f93'], p: { a1: '#ffd3e2', a2: '#f6a8c8', a3: '#b96f93', bg: '#0a0508', ink: '#fff5f9', b1: '#ffd3e2', b2: '#f6a8c8', bi: '#2a1020' } },
    { key: 'crimson', name: 'Dark Red · Glassy Black', c: ['#ff5d5d', '#b91c1c', '#450a0a'], p: { a1: '#ff8a8a', a2: '#d63a3a', a3: '#7f1d1d', bg: '#050203', ink: '#fff1f1', b1: '#ffc2c2', b2: '#ff5d5d', bi: '#1c0505' } },
    { key: 'violet', name: 'Premium Violet', c: ['#e6d4ff', '#a78bfa', '#5b21b6'], p: { a1: '#e6d4ff', a2: '#a78bfa', a3: '#6d3fd1', bg: '#05030a', ink: '#f6f1ff', b1: '#e6d4ff', b2: '#a78bfa', bi: '#1b0f33' } },
    { key: 'emerald', name: 'Premium Emerald', c: ['#c9ffe8', '#34d399', '#065f46'], p: { a1: '#c9ffe8', a2: '#34d399', a3: '#0f8f66', bg: '#030706', ink: '#f0fff8', b1: '#c9ffe8', b2: '#34d399', bi: '#04241b' } },
    { key: 'rainbow', name: 'Light Rainbow', c: ['#ff8fb1', '#8fd3ff', '#c7a8ff'], p: { a1: '#ff8fb1', a2: '#8fd3ff', a3: '#c7a8ff', bg: '#fbf8ff', ink: '#1a1026', b1: '#ff8fb1', b2: '#8fd3ff', bi: '#1a1026', light: true } },
    /* v2.8.2 premium dark + shiny themes */
    { key: 'sapphire', name: 'Midnight Sapphire', c: ['#bfe3ff', '#3b82f6', '#0b2a6b'] },
    { key: 'aurora', name: 'Aurora Teal', c: ['#b8fff4', '#22d3ee', '#0b4f55'] },
    { key: 'gold', name: 'Royal Gold', c: ['#ffe9a8', '#d4a437', '#5c3d06'] },
    { key: 'neon', name: 'Neon Magenta', c: ['#ffc4f4', '#f046d0', '#5b0b6e'] },
    { key: 'titanium', name: 'Titanium Gloss', c: ['#eef2f7', '#8fa3b8', '#1e2833'] },
    /* v3.0.1: 24 premium dark, black/white and light themes */
    { key: 'obsidian', name: 'Obsidian Indigo', c: ['#f4f4f5', '#818cf8', '#1e1b4b'], p: { a1: '#eef0ff', a2: '#818cf8', a3: '#3730a3', bg: '#05050c', ink: '#f4f5ff', b1: '#e0e7ff', b2: '#818cf8', bi: '#0b0b18' } },
    { key: 'onyx', name: 'Onyx · Pure Black & White', c: ['#ffffff', '#d4d4d8', '#26262b'], p: { a1: '#ffffff', a2: '#d4d4d8', a3: '#71717a', bg: '#000000', ink: '#ffffff', b1: '#fafafa', b2: '#b4b4bd', bi: '#000000' } },
    { key: 'wine', name: 'Velvet Wine', c: ['#ffd6e2', '#be123c', '#4c0519'], p: { a1: '#ffe0ea', a2: '#e11d48', a3: '#881337', bg: '#0d0407', ink: '#fff3f7', b1: '#ffd6e2', b2: '#e11d48', bi: '#2a0810' } },
    { key: 'forest', name: 'Deep Forest', c: ['#d9ffe6', '#22c55e', '#14532d'], p: { a1: '#e0ffe9', a2: '#34d058', a3: '#15803d', bg: '#03100a', ink: '#f2fff6', b1: '#c9ffe0', b2: '#22c55e', bi: '#052013' } },
    { key: 'ocean', name: 'Deep Ocean', c: ['#d6f1ff', '#0ea5e9', '#0c4a6e'], p: { a1: '#e0f5ff', a2: '#38bdf8', a3: '#0369a1', bg: '#030b12', ink: '#f0f9ff', b1: '#cdeeff', b2: '#38bdf8', bi: '#04202e' } },
    { key: 'ice', name: 'Glacier Ice', c: ['#f0f9ff', '#bae6fd', '#3b82f6'], p: { a1: '#f4fbff', a2: '#bae6fd', a3: '#60a5fa', bg: '#060b14', ink: '#f5fbff', b1: '#e0f2fe', b2: '#7dd3fc', bi: '#0b2438' } },
    { key: 'lavender', name: 'Lavender Mist', c: ['#ede9fe', '#c4b5fd', '#7c3aed'], p: { a1: '#f1edff', a2: '#c4b5fd', a3: '#8b5cf6', bg: '#0a0716', ink: '#faf7ff', b1: '#ede9fe', b2: '#c4b5fd', bi: '#221545' } },
    { key: 'sunset', name: 'Sunset Amber', c: ['#ffe0c2', '#fb7185', '#7c2d12'], p: { a1: '#ffeedd', a2: '#fb923c', a3: '#e11d48', bg: '#100604', ink: '#fff6ee', b1: '#ffe4cc', b2: '#fb7185', bi: '#2c1008' } },
    { key: 'copper', name: 'Brushed Copper', c: ['#ffe1cf', '#e07a4d', '#431407'], p: { a1: '#ffeadc', a2: '#e8895c', a3: '#c2410c', bg: '#0d0704', ink: '#fff6f0', b1: '#ffe0cf', b2: '#e07a4d', bi: '#2e1208' } },
    { key: 'matcha', name: 'Matcha Green', c: ['#eaffd6', '#a3e635', '#365314'], p: { a1: '#efffdc', a2: '#a3e635', a3: '#4d7c0f', bg: '#070c03', ink: '#f8ffee', b1: '#e6ffc7', b2: '#a3e635', bi: '#16230a' } },
    { key: 'peach', name: 'Peach Sorbet', c: ['#ffe9e0', '#ffb4a2', '#a14d5c'], p: { a1: '#fff2ec', a2: '#ffb4a2', a3: '#e07a8f', bg: '#0e0708', ink: '#fff7f4', b1: '#ffe3d8', b2: '#ffb4a2', bi: '#34151b' } },
    { key: 'bloodmoon', name: 'Blood Moon', c: ['#ffc9c9', '#ef4444', '#450a0a'], p: { a1: '#ffdede', a2: '#ef4444', a3: '#991b1b', bg: '#0b0303', ink: '#fff3f3', b1: '#ffd0d0', b2: '#ef4444', bi: '#2c0606' } },
    { key: 'cyber', name: 'Cyber Mint', c: ['#e2ffcf', '#34f5a0', '#0f766e'], p: { a1: '#e6ffe7', a2: '#34f5a0', a3: '#0d9488', bg: '#020d0b', ink: '#eefff8', b1: '#d4ffe4', b2: '#34f5a0', bi: '#04231c' } },
    { key: 'cosmic', name: 'Cosmic Indigo', c: ['#dbe2ff', '#6366f1', '#1e1b4b'], p: { a1: '#e6ebff', a2: '#6366f1', a3: '#4338ca', bg: '#050514', ink: '#f2f5ff', b1: '#dbe2ff', b2: '#818cf8', bi: '#10123a' } },
    { key: 'mocha', name: 'Mocha Cream', c: ['#f2dcc4', '#b07d56', '#3b2416'], p: { a1: '#f8e9d8', a2: '#c08f63', a3: '#8a5a36', bg: '#0b0705', ink: '#fff6ec', b1: '#f2dcc4', b2: '#b07d56', bi: '#2a180d' } },
    { key: 'rosegold', name: 'Rose Gold', c: ['#ffe3d8', '#f4a58a', '#8c4a3c'], p: { a1: '#fff0e9', a2: '#f4a58a', a3: '#d97b6c', bg: '#0e0706', ink: '#fff7f3', b1: '#ffe3d8', b2: '#f4a58a', bi: '#33120f' } },
    { key: 'midnight', name: 'Midnight Blue', c: ['#dbeafe', '#2563eb', '#0b1d45'], p: { a1: '#e3efff', a2: '#3b82f6', a3: '#1d4ed8', bg: '#02060f', ink: '#f0f6ff', b1: '#d6e8ff', b2: '#60a5fa', bi: '#06183a' } },
    { key: 'ember', name: 'Ember Orange', c: ['#ffe3b8', '#ff6b35', '#6b1d0b'], p: { a1: '#ffeed4', a2: '#ff7a45', a3: '#d9411e', bg: '#0e0502', ink: '#fff6ee', b1: '#ffe0c0', b2: '#ff7a45', bi: '#2e0d05' } },
    { key: 'plum', name: 'Plum Noir', c: ['#f3d9ff', '#c026d3', '#4a044e'], p: { a1: '#f7e4ff', a2: '#d946ef', a3: '#86198f', bg: '#0a040c', ink: '#fdf2ff', b1: '#f0d4ff', b2: '#d946ef', bi: '#2a0730' } },
    { key: 'jade', name: 'Jade Frost', c: ['#d1fae5', '#10b981', '#064e3b'], p: { a1: '#dcfff0', a2: '#2dd4a0', a3: '#059669', bg: '#030d0a', ink: '#f0fff9', b1: '#c8ffe6', b2: '#2dd4a0', bi: '#04241b' } },
    { key: 'steel', name: 'Gunmetal Steel', c: ['#e5edf5', '#64748b', '#1e293b'], p: { a1: '#eef4fa', a2: '#7f93a8', a3: '#475569', bg: '#05080b', ink: '#f4f8fc', b1: '#dde7f0', b2: '#94a8bc', bi: '#0f1a24' } },
    { key: 'paper', name: 'Paper White', c: ['#ffffff', '#e4e4e7', '#a1a1aa'], p: { a1: '#ffffff', a2: '#e4e4e7', a3: '#d4d4d8', bg: '#f7f7f8', ink: '#101014', b1: '#18181b', b2: '#27272a', bi: '#ffffff', light: true } },
    { key: 'snow', name: 'Snow Silver', c: ['#f8fafc', '#cbd5e1', '#64748b'], p: { a1: '#ffffff', a2: '#cbd5e1', a3: '#94a3b8', bg: '#f6f8fb', ink: '#0f172a', b1: '#0f172a', b2: '#1e293b', bi: '#ffffff', light: true } },
    { key: 'cream', name: 'Cream Latte', c: ['#fff8ef', '#f0dfc8', '#b08968'], p: { a1: '#fffdf9', a2: '#f0dfc8', a3: '#c9a27e', bg: '#fbf4ea', ink: '#2a1c12', b1: '#2a1c12', b2: '#3d2a1c', bi: '#fff8ef', light: true } },
  ];


  /* v3.0.1: full-palette theme engine. New themes carry a complete palette (p)
     and stamp every design token inline on <html>, so app, player, sheets and
     Social all take the same colours. Old themes keep their CSS rules. */
  function hexRgbArr(hex) {
    const h = String(hex || '').replace('#', '');
    const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    const n = parseInt(f, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const TVARS = ['--a1','--a1-rgb','--a2','--a2-rgb','--a3','--a3-rgb','--ink','--ink-rgb','--dim','--faint','--ghost','--bg','--bg0','--bg1','--bg2','--glass-hi','--glass-mid','--glass-lo','--stroke','--stroke-hi','--s2-ink','--s2-dim','--s2-faint','--s2-bg0','--s2-bg1','--s2-bg2','--s2-surf','--s2-surf2','--s2-line','--s2-line2','--s2-bub-them','--s2-bub-them-ink','--s2-bub-mine-1','--s2-bub-mine-2','--s2-bub-mine-ink','--s2-accent','--s2-accent-ink','--s2-accent-rgb','--s2-accent2-rgb','--s2-panel-glow','--s2-sheet-bg'];
  function applyThemeVars(key) {
    const root = document.documentElement;
    const t = THEMES.find((x) => x.key === key);
    const s2Style = (() => { let el = document.getElementById('v301-s2vars'); if (!el) { el = document.createElement('style'); el.id = 'v301-s2vars'; (document.head || root).appendChild(el); } return el; })();
    if (!t || !t.p) {
      TVARS.forEach((p) => root.style.removeProperty(p));
      root.classList.remove('th-light');
      if (s2Style) s2Style.textContent = '';
      return false;
    }
    const P = t.p;
    const a1 = hexRgbArr(P.a1), a2 = hexRgbArr(P.a2), a3 = hexRgbArr(P.a3), ink = hexRgbArr(P.ink);
    const rgb = (a) => a.join(', ');
    const rgba = (a, al) => 'rgba(' + a.join(', ') + ', ' + al + ')';
    const set = (k, v) => root.style.setProperty(k, v);
    set('--a1', P.a1); set('--a1-rgb', rgb(a1));
    set('--a2', P.a2); set('--a2-rgb', rgb(a2));
    set('--a3', P.a3); set('--a3-rgb', rgb(a3));
    set('--ink', P.ink); set('--ink-rgb', rgb(ink));
    set('--dim', rgba(ink, P.light ? .72 : .66));
    set('--faint', rgba(ink, P.light ? .52 : .42));
    set('--ghost', rgba(ink, P.light ? .24 : .2));
    set('--bg', P.bg);
    set('--bg0', P.bg); set('--bg1', P.bg); set('--bg2', P.bg);
    set('--glass-hi', rgba(a2, P.light ? .16 : .11));
    set('--glass-mid', rgba(a2, P.light ? .09 : .06));
    set('--glass-lo', rgba(a2, P.light ? .045 : .028));
    set('--stroke', rgba(a2, P.light ? .3 : .15));
    set('--stroke-hi', rgba(a2, P.light ? .5 : .3));
    set('--s2-ink', P.ink);
    set('--s2-dim', rgba(ink, P.light ? .74 : .68));
    set('--s2-faint', rgba(ink, P.light ? .54 : .46));
    set('--s2-bg0', P.bg); set('--s2-bg1', P.bg); set('--s2-bg2', P.bg);
    set('--s2-surf', rgba(ink, P.light ? .05 : .06));
    set('--s2-surf2', rgba(ink, P.light ? .09 : .1));
    set('--s2-line', rgba(ink, P.light ? .12 : .13));
    set('--s2-line2', rgba(ink, P.light ? .22 : .22));
    set('--s2-bub-them', rgba(a2, P.light ? .16 : .11));
    set('--s2-bub-them-ink', P.ink);
    set('--s2-bub-mine-1', P.b1);
    set('--s2-bub-mine-2', P.b2);
    set('--s2-bub-mine-ink', P.bi);
    set('--s2-accent', P.a1);
    set('--s2-accent-ink', P.bi);
    set('--s2-accent-rgb', rgb(a2));
    set('--s2-accent2-rgb', rgb(a3));
    set('--s2-panel-glow', rgba(a2, P.light ? .2 : .16));
    set('--s2-sheet-bg', P.light
      ? 'linear-gradient(180deg, rgba(255,255,255,.99) 0%, rgba(246,247,250,.995) 46%, rgba(240,242,246,1) 100%)'
      : 'linear-gradient(180deg, rgba(' + rgb(hexRgbArr(P.bg)) + ',.5) 0%, ' + P.bg + ' 46%, ' + P.bg + ' 100%)');
    root.classList.toggle('th-light', !!P.light);
    /* v3.0.1: Social's own CSS re-declares --s2-* on .s2-root for older themes,
       which shadowed the palette inline on <html>. A generated rule with a
       higher-specificity id selector carries the palette into every Social
       surface (root, sheets, viewer, onboarding) for this theme only. */
    try {
      if (s2Style) {
        const k = String(t.key || '').replace(/"/g, '');
        const body = TVARS.filter((x) => x.indexOf('--s2-') === 0).map((x) => x + ':' + root.style.getPropertyValue(x) + ';').join('');
        s2Style.textContent = 'html[data-theme="' + k + '"] #social-root, html[data-theme="' + k + '"] body .s2-sheetwrap, html[data-theme="' + k + '"] body .s2-viewerwrap, html[data-theme="' + k + '"] body .soc {' + body + '}';
      }
    } catch (e) {}
    return true;
  }
  window.U = {
    $, $$, esc, ico, logo, logoDefs,
    fmtTime, fmtTotal, parseClock, durSecOf, durCached, durRemember, backfillDurations, fmtCount, fmtDate, fmtAgo, plural, pad2, norm,
    artUrl, hexRgb, rgbHex, mix, lum, hueOf, hueHex,
    clamp, rafThrottle, debounce, haptic, uid, sleep, pick, THEMES, applyThemeVars, hexRgbArr,
  };
})();
