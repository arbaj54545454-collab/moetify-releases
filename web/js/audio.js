/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · audio.js — media element + Web Audio graph
   source → 10-band EQ → preamp/volume gain → analyser → speakers
   plus a tiny procedural ambient mixer (campfire / rain)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

  const PROFILES = {
    flat:    { name: 'Flat',        desc: 'Pure, untouched signal',            gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    warm:    { name: 'Warm Vinyl',  desc: 'Velvet lows, softened highs',       gains: [3, 2.6, 2, 1.2, 0.4, -0.4, -1, -1.4, -1.8, -2] },
    bass:    { name: 'Sub Zero',    desc: 'Deep sub-bass lift',                gains: [6.5, 6, 4.6, 2.2, 0, -0.4, -0.4, 0.2, 0.6, 0.4] },
    vocal:   { name: 'Crystal',     desc: 'Forward vocals, crisp presence',    gains: [-1.5, -1, 0, 1, 2.4, 3.6, 3.2, 1.8, 0.4, -1] },
    bright:  { name: 'Air',         desc: 'Open top end, sparkling air',       gains: [-1, -0.5, 0, 0, 0.2, 1, 2.2, 3.2, 4.2, 4.6] },
    night:   { name: 'Midnight',    desc: 'Soft, late-night listening',        gains: [-4, -3, -1.6, 0, 0.6, 0.6, 0, -1, -2, -3] },
    club:    { name: 'Club',        desc: 'Punchy lows, bright edges',         gains: [3, 2.2, 1.2, 0.8, -1, -1, 0, 1, 2, 3] },
    acoustic:{ name: 'Acoustic',    desc: 'Natural body and warmth',           gains: [2, 2, 1.5, 1, 0.2, 0, 0.4, 1, 1.6, 1.6] },
  };

  /* ── pure math helpers (from Hearth's Sound Forge ideas, MIT) ── */
  function clampGain(db) { return Math.max(-12, Math.min(12, Number(db) || 0)); }
  function dbToLin(db) { return Math.pow(10, (Number(db) || 0) / 20); }
  function preampFactor(db) {
    // gentle attenuation for loud masters; never boosts beyond unity
    const v = Math.max(-6, Math.min(6, Number(db) || 0));
    return v >= 0 ? 1 : dbToLin(v);
  }
  function normalizeFactor(loudnessDb) {
    if (loudnessDb == null || isNaN(loudnessDb)) return 1;
    // target roughly -14 LUFS; clamp any boost to +6 dB
    const delta = -14 - Number(loudnessDb);
    return dbToLin(Math.max(-10, Math.min(6, delta)));
  }

  /* v3.0.0: user-built EQ presets ("+" in Settings › Sound). Stored as
     { name, desc, gains[10] } under L.pref('soundProfiles'). */
  const CUSTOM_KEY = 'soundProfiles';
  function customProfiles() {
    try {
      const m = L.pref(CUSTOM_KEY);
      if (!m || typeof m !== 'object' || Array.isArray(m)) return {};
      const out = {};
      Object.keys(m).forEach((k) => {
        const p = m[k];
        if (!p || !Array.isArray(p.gains) || p.gains.length !== BANDS.length) return;
        out[k] = { name: String(p.name || 'Custom').slice(0, 28), desc: String(p.desc || 'Custom 10-band curve').slice(0, 48), gains: p.gains.map((g) => clampGain(g)), custom: true };
      });
      return out;
    } catch (e) { return {}; }
  }
  function allProfiles() { return Object.assign({}, PROFILES, customProfiles()); }
  function resolveProfile(key) { const all = allProfiles(); return all[key] || all.flat; }
  function saveCustomProfile(id, name, gains) {
    const cur = customProfiles();
    const key = /^cus_/.test(String(id || '')) ? String(id) : ('cus_' + Date.now().toString(36));
    const nm = String(name || '').trim().slice(0, 28) || ('My EQ ' + (Object.keys(cur).length + 1));
    const arr = Array.from({ length: BANDS.length }, (_, i) => Math.round(clampGain(gains && gains[i]) * 10) / 10);
    const desc = 'Custom ' + arr.map((g) => (g > 0 ? '+' : '') + g).slice(0, 3).join(' ') + '…';
    cur[key] = { name: nm, desc, gains: arr };
    try { L.pref(CUSTOM_KEY, cur); } catch (e) {}
    return key;
  }
  function deleteCustomProfile(id) {
    const cur = customProfiles();
    if (!cur[id]) return false;
    delete cur[id];
    try { L.pref(CUSTOM_KEY, cur); } catch (e) {}
    try { if (L.pref('sound') === id) { L.pref('sound', 'flat'); A._applyGains(); } } catch (e) {}
    return true;
  }

  const A = {
    BANDS, PROFILES, dbToLin, preampFactor, normalizeFactor,
    customProfiles, allProfiles, resolveProfile, saveCustomProfile, deleteCustomProfile,

    el: null,
    ctx: null,
    src: null,
    filters: [],
    preamp: null,
    volGain: null,
    fadeGain: null,
    analyser: null,
    _freq: null,
    _userVol: 1,
    _trackGain: 1,      // loudness normalisation factor for current track
    _perTrack: 1,       // per-song volume fader (0..1)
    _perTrackAt: 0,
    _preampDb: 0,
    _fade: 1,           // crossfade / sleep fades (0..1)
    _ensureAt: 0,

    init() {
      if (this.el) return;
      const el = new Audio();
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.setAttribute('playsinline', '');
      el.volume = 1;
      this.el = el;
    },

    /* Build Web Audio graph. MUST be called from a user gesture the first time. */
    ensureGraph() {
      this.init();
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ctx = new AC();
        this.ctx = ctx;
        this.src = ctx.createMediaElementSource(this.el);
        let node = this.src;
        this.filters = BANDS.map((f, i) => {
          const bq = ctx.createBiquadFilter();
          bq.type = i === 0 ? 'lowshelf' : (i === BANDS.length - 1 ? 'highshelf' : 'peaking');
          bq.frequency.value = f;
          bq.Q.value = 1.1;
          bq.gain.value = 0;
          node.connect(bq);
          node = bq;
          return bq;
        });
        /* extra bass shelf controlled from Settings > Sound */
        this.bass = ctx.createBiquadFilter();
        this.bass.type = 'lowshelf';
        this.bass.frequency.value = 96;
        this.bass.gain.value = Math.max(0, Math.min(12, Number(L.pref('bass')) || 0));
        node.connect(this.bass);
        node = this.bass;
        this.preamp = ctx.createGain();
        this.volGain = ctx.createGain();
        this.fadeGain = ctx.createGain();
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 128;
        this.analyser.smoothingTimeConstant = 0.78;
        node.connect(this.preamp);
        this.preamp.connect(this.volGain);
        this.volGain.connect(this.fadeGain);
        this.fadeGain.connect(this.analyser);
        this.analyser.connect(ctx.destination);
        this._freq = new Uint8Array(this.analyser.frequencyBinCount);
        this._applyGains(true);
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch (e) {
        console.warn('WebAudio unavailable, falling back to element volume', e);
        this.ctx = null;
      }
    },

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    },

    _applyGains(instant) {
      const t = instant ? 0 : 0.08;
      const now = this.ctx ? this.ctx.currentTime : 0;
      /* Hi-Res / external DAC mode: untouched signal — EQ, bass boost and
         preamp are bypassed, only the user volume and fades remain. */
      const bypass = !!L.pref('hiRes');
      if (this.filters && this.filters.length) {
        const gains = bypass ? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] : resolveProfile(L.pref('sound')).gains;
        this.filters.forEach((f, i) => {
          try { f.gain.setTargetAtTime(clampGain(gains[i] || 0), now, t || 0.001); } catch (e) { f.gain.value = gains[i] || 0; }
        });
      }
      if (this.bass) { try { this.bass.gain.setTargetAtTime(bypass ? 0 : Math.max(0, Math.min(12, Number(L.pref('bass')) || 0)), now, t || 0.001); } catch (e) { try { this.bass.gain.value = bypass ? 0 : (Number(L.pref('bass')) || 0); } catch (e2) {} } }
      if (this.preamp) { try { this.preamp.gain.setTargetAtTime(bypass ? 1 : preampFactor(this._preampDb), now, t || 0.001); } catch (e) {} }
      if (this.volGain) { try { this.volGain.gain.setTargetAtTime(this._userVol * (bypass ? 1 : this._trackGain) * this._perTrack, now, t || 0.001); } catch (e) {} }
      if (this.fadeGain) { try { this.fadeGain.gain.setTargetAtTime(this._fade, now, t || 0.001); } catch (e) {} }
      if (!this.ctx) {
        // fallback: element volume only
        try { this.el.volume = Math.max(0, Math.min(1, this._userVol * (bypass ? 1 : this._trackGain) * this._perTrack * this._fade * (bypass ? 1 : preampFactor(this._preampDb)))); } catch (e) {}
      }
    },

    setVolume(v) { this._userVol = Math.max(0, Math.min(1, Number(v) || 0)); this._applyGains(); },
    /* per-song volume fader — kept separate from loudness normalisation */
    setTrackVol(v) {
      v = Math.max(0, Math.min(1, Number(v)));
      if (!(v >= 0)) v = 1;
      this._perTrack = v; this._perTrackAt = Date.now();
      // short smooth glide so dragging the song slider never clicks
      if (this.volGain && this.ctx) {
        try { this.volGain.gain.setTargetAtTime(this._userVol * this._trackGain * this._perTrack, this.ctx.currentTime, 0.03); return; } catch (e) {}
      }
      this._applyGains(true);
    },
    getTrackVol() { return this._perTrack; },
    setPreamp(db) { this._preampDb = Math.max(-6, Math.min(6, Number(db) || 0)); this._applyGains(); },
    setBass(db) { L.pref('bass', Math.max(0, Math.min(12, Math.round(Number(db) || 0)))); this._applyGains(); },
    setTrackGain(factor) {
      const f = Math.max(0.3, Math.min(2.2, Number(factor) || 1));
      if (Math.abs(f - this._trackGain) < 0.01) return;
      this._trackGain = f; this._applyGains();
    },
    setSound(key) { if (allProfiles()[key]) { L.pref('sound', key); this._applyGains(); } },
    setEqBands(gains) {
      if (!this.filters) return;
      const now = this.ctx ? this.ctx.currentTime : 0;
      this.filters.forEach((f, i) => { try { f.gain.setTargetAtTime(clampGain(gains[i] || 0), now, 0.04); } catch (e) {} });
    },

    /* fade level 0..1 (for crossfade / sleep timer fades) */
    setFade(v, rampMs) {
      const f = Math.max(0, Math.min(1, Number(v) || 0));
      this._fade = f;
      if (this.ctx && this.fadeGain) {
        const now = this.ctx.currentTime;
        const sec = Math.max(0.02, (rampMs || 60) / 1000);
        try {
          this.fadeGain.gain.cancelScheduledValues(now);
          this.fadeGain.gain.setValueAtTime(this.fadeGain.gain.value, now);
          this.fadeGain.gain.linearRampToValueAtTime(f, now + sec);
        } catch (e) { this.fadeGain.gain.value = f; }
      } else {
        this.fallBackVolume();
      }
    },
    getFade() { return this._fade; },
    fallBackVolume() {
      if (this.ctx) return;
      const eff = this._userVol * this._trackGain * this._perTrack * this._fade * preampFactor(this._preampDb);
      try { this.el.volume = Math.max(0, Math.min(1, eff)); } catch (e) {}
    },

    /* frequency bars: returns normalised values 0..1 (bass → air) with
       live `bass`, `vocal` and `energy` readings attached for v1.6.1. */
    bars(count) {
      const n = count || 24;
      const out = new Array(n).fill(0);
      out.bass = 0; out.vocal = 0; out.energy = 0; out.peak = 0;
      if (!this.analyser || !this._freq) return out;
      try {
        this.analyser.getByteFrequencyData(this._freq);
        const len = this._freq.length; // 64 bins up to ~11kHz at 48k/128
        let peak = 0, sum = 0;
        for (let j = 0; j < len; j++) { const v = this._freq[j] / 255; if (v > peak) peak = v; sum += v; }
        const bassBins = Math.min(len, 3);
        let bsum = 0, bcount = 0;
        for (let j = 0; j < bassBins; j++) { bsum += this._freq[j]; bcount++; }
        const bass = Math.min(1.35, (bsum / Math.max(1, bcount)) / 150);
        let vsum = 0, vcount = 0;
        for (let j = 3; j < Math.min(len, 12); j++) { vsum += this._freq[j]; vcount++; }
        const vocal = Math.min(1.3, (vsum / Math.max(1, vcount)) / 110);
        out.bass = Math.min(1, bass);
        out.vocal = Math.min(1, vocal);
        out.energy = Math.min(1, (sum / len) / 0.38);
        out.peak = Math.min(1, peak);
        for (let i = 0; i < n; i++) {
          // log-ish distribution with more resolution in bass
          const a = Math.floor(Math.pow(i / n, 1.55) * (len - 3));
          const b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / n, 1.55) * (len - 2)));
          let s = 0, c = 0;
          for (let j = a; j < b && j < len; j++) { s += this._freq[j]; c++; }
          /* v2.0: band values stay in 0.04..0.92 with headroom — playerui adds
             the living wave on top so every string travels without clipping */
          let v = Math.pow(Math.max(0, Math.min(1, (s / Math.max(1, c)) / 200)), 0.85) * 0.92;
          if (i < n * 0.42) v += bass * 0.20;
          else if (i < n * 0.78) v += vocal * 0.16;
          else v += out.energy * 0.12;
          out[i] = Math.max(0.04, Math.min(0.92, v));
        }
      } catch (e) {}
      return out;
    },
  };

  /* ═════════════════════════════════════════════════════════════════
     AMBIENT MIXER — procedural campfire + rain, no audio files
     ═════════════════════════════════════════════════════════════════ */
  const Amb = {
    ctx: null, started: false, gains: { fire: null, rain: null }, levels: { fire: 0, rain: 0 },

    _noiseBuffer(ctx, seconds, shake) {
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        if (shake) {
          // soft pink-ish rain hiss
          b0 = 0.99765 * b0 + white * 0.0990460;
          b1 = 0.96300 * b1 + white * 0.2965164;
          b2 = 0.57000 * b2 + white * 1.0526913;
          d[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
        } else {
          d[i] = white * 0.5;
        }
      }
      // crossfade the buffer edges so the loop is seamless
      const fade = Math.floor(ctx.sampleRate * 0.08);
      for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * k + d[len - fade + i] * (1 - k); }
      return buf;
    },

    _build() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      this.ctx = ctx;

      /* rain: pink noise → highpass → lowpass → gain */
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = this._noiseBuffer(ctx, 5, true);
      rainSrc.loop = true;
      const rainHP = ctx.createBiquadFilter(); rainHP.type = 'highpass'; rainHP.frequency.value = 520;
      const rainLP = ctx.createBiquadFilter(); rainLP.type = 'lowpass'; rainLP.frequency.value = 6200;
      const rainG = ctx.createGain(); rainG.gain.value = 0;
      rainSrc.connect(rainHP); rainHP.connect(rainLP); rainLP.connect(rainG); rainG.connect(ctx.destination);
      rainSrc.start();
      this.gains.rain = rainG;

      /* fire: crackling = noise bursts gated by slow random envelope + rumble */
      const fireG = ctx.createGain(); fireG.gain.value = 0;
      const fireLP = ctx.createBiquadFilter(); fireLP.type = 'lowpass'; fireLP.frequency.value = 760;
      const fireBP = ctx.createBiquadFilter(); fireBP.type = 'bandpass'; fireBP.frequency.value = 1800; fireBP.Q.value = 0.7;
      const fireMix = ctx.createGain(); fireMix.gain.value = 0.8;
      fireLP.connect(fireMix); fireBP.connect(fireMix); fireMix.connect(fireG); fireG.connect(ctx.destination);

      // looping rumble bed
      const bed = ctx.createBufferSource();
      bed.buffer = this._noiseBuffer(ctx, 4, true);
      bed.loop = true;
      const bedLP = ctx.createBiquadFilter(); bedLP.type = 'lowpass'; bedLP.frequency.value = 240;
      const bedG = ctx.createGain(); bedG.gain.value = 0.9;
      bed.connect(bedLP); bedLP.connect(bedG); bedG.connect(fireLP); bed.start();

      // crackles: a repeating scheduler spawning tiny noise pops
      const popBuf = this._noiseBuffer(ctx, 0.09, false);
      const self = this;
      let alive = true;
      this._fireStop = () => { alive = false; };
      const schedule = () => {
        if (!alive) return;
        const now = ctx.currentTime;
        const rate = 4 + Math.random() * 9; // pops per second-ish
        const count = Math.random() < 0.55 ? 1 : 2;
        for (let i = 0; i < count; i++) {
          const src = ctx.createBufferSource(); src.buffer = popBuf;
          const g = ctx.createGain();
          const t = now + Math.random() * 0.22;
          const dur = 0.02 + Math.random() * 0.07;
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.12 + Math.random() * 0.5, t + 0.004);
          g.gain.exponentialRampToValueAtTime(0.001, t + dur);
          const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
          if (p) { p.pan.value = Math.random() * 1.2 - 0.6; src.connect(g); g.connect(p); p.connect(fireBP); }
          else { src.connect(g); g.connect(fireBP); }
          src.start(t); src.stop(t + dur + 0.02);
        }
        setTimeout(schedule, 140 + Math.random() * 180);
      };
      schedule();

      this.gains.fire = fireG;
      this.started = true;
      return true;
    },

    setLevels(levels) {
      this.levels = Object.assign({ fire: 0, rain: 0 }, levels || {});
      const any = this.levels.fire > 0.01 || this.levels.rain > 0.01;
      if (!any && !this.started) return;
      try {
        if (!this.started) { if (!this._build()) return; }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        const now = this.ctx.currentTime;
        if (this.gains.fire) this.gains.fire.gain.setTargetAtTime(Math.min(1, this.levels.fire) * 0.55, now, 0.35);
        if (this.gains.rain) this.gains.rain.gain.setTargetAtTime(Math.min(1, this.levels.rain) * 0.6, now, 0.35);
      } catch (e) { console.warn('ambient failed', e); }
    },
    levelsNow() { return Object.assign({}, this.levels); },
    refresh() { this.setLevels(L.pref('ambient')); },
    stop() { try { if (this.gains.fire) this.gains.fire.gain.value = 0; if (this.gains.rain) this.gains.rain.gain.value = 0; } catch (e) {} this.levels = { fire: 0, rain: 0 }; },
  };

  window.AudioEngine = A;
  window.Ambient = Amb;
})();
