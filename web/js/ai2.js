/* ──────────────────────────────────────────────────────────────────────────
   MOETIFY AI v2.9 — brain layer (ai2.js)
   Loaded right after ai.js. Wraps window.MoetifyAI.answer and replaces the
   sheet with a richer chat renderer (meme images, code blocks, follow-ups).

   What this layer adds on top of ai.js:
     • personality + emotion emoji engine (😭 🥀 💀 😔 🙏 😝 😋 😍 😥 🤭 🙄)
     • intent router: chat / roast / knowledge / math / tools / app control
     • real app control: every Settings toggle, themes, glow, sound, EQ,
       bass, preamp, volume, playback, queue, sleep, speed, ambient,
       playlists, favourites, navigation, social, admin
     • strict music firewall: music search only fires on explicit asks
     • multi-turn memory (name, preferences, topics, pending destructive ops)
     • offline knowledge pack (math, units, dates, coding snippets, facts)
       plus live /api/wiki + /api/ask + /api/meme through the engine.
   ────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  const AI = window.MoetifyAI;
  if (!AI) return;
  const state = AI._state || (AI._state = { msgs: [], busy: false, seq: 0 });
  const origAnswer = typeof AI.answer === 'function' ? AI.answer.bind(AI) : null;

  /* ── tiny utils ─────────────────────────────────────────────────────── */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (n, s) => { try { return window.U && U.ico ? U.ico(n, s || 16) : ''; } catch (e) { return ''; } };
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const low = (s) => String(s == null ? '' : s).toLowerCase();
  const cap = (s, n) => { const t = String(s || '').trim(); const c = t.charAt(0).toUpperCase() + t.slice(1); return c.length > (n || 80) ? c.slice(0, (n || 80) - 1) + '…' : c; };
  const pref = (k) => { try { return L.pref(k); } catch (e) { return undefined; } };
  const HAS = (name) => !!(window[name] && typeof window[name] === 'object');

  /* ── long-term memory (localStorage) ────────────────────────────────── */
  const MEM_KEY = 'moetify.ai.mem.v1';
  const mem = { name: '', facts: [], topics: [], turns: 0, lastSeen: 0, noEmoji: false, serious: false, roastMode: false, volBefore: 0.7 };
  try { Object.assign(mem, JSON.parse(localStorage.getItem(MEM_KEY) || '{}') || {}); } catch (e) {}
  mem.noEmoji = false; mem.serious = false;
  function saveMem() {
    try {
      localStorage.setItem(MEM_KEY, JSON.stringify({ name: mem.name || '', facts: (mem.facts || []).slice(-12), topics: (mem.topics || []).slice(-8), turns: mem.turns, lastSeen: mem.lastSeen, volBefore: mem.volBefore }));
    } catch (e) {}
  }

  /* ── emoji engine ───────────────────────────────────────────────────── */
  const EMO_RE = /[🥀😥😝😋😍💀🤭🙏😭😔🙄]/;
  const ANY_EMO_RE = /[🥀😥😝😋😍💀🤭🙏😭😔🙄👀✌🔥😎🤡🫡]/;
  const CLUSTERS = {
    funny: ['😭🥀', '💀😭', '🤭💀', '😭🥀💀', '💀🥀', '😭🤭'],
    tragic: ['🥀', '😔🥀', '😔', '😥🥀', '😥'],
    sad: ['😔🥀', '😥', '🥀😔', '😥🥀'],
    love: ['😍', '😋😍', '😍🥀', '😍😋', '😍🤭'],
    hype: ['😝', '😝🥀', '😋😝', '😝😍', '😋🥀'],
    polite: ['🙏', '🙏🥀', '🙏😔', '🙏😭'],
    annoyed: ['🙄', '🙄😭', '🙄🥀', '🙄💀'],
    tasty: ['😋', '😋😝', '😋🤭', '😋🥀'],
    default: ['😭🥀', '🥀', '😭', '🤭🥀', '😝🥀']
  };
  let lastEmo = '';
  function addEmoji(text, emotion) {
    if (!text || mem.noEmoji) return text;
    if (EMO_RE.test(text)) return text;
    const pool = CLUSTERS[emotion] || CLUSTERS.default;
    let c = pick(pool);
    if (c === lastEmo) c = pool[(pool.indexOf(c) + 1) % pool.length];
    lastEmo = c;
    return String(text).replace(/\s+$/, '') + ' ' + c;
  }
  function userMood(lowText) {
    if (/\b(haha|lol|lmao|lmfao|rofl|😂|🤣|funny|meme|joke|troll|roast|ratio|bruh|💀|cooked|ded)\b/.test(lowText)) return 'funny';
    if (/\b(sad|depress|lonely|cry|crying|heartbroken|breakup|broke up|miss (?:her|him|them)|cried|🥀|😔|😭)\b/.test(lowText)) return 'sad';
    if (/\b(love|crush|girlfriend|boyfriend|valentine|wife|husband|date|flirt|cutie|pretty|beautiful|handsome|😍)\b/.test(lowText)) return 'love';
    if (/\b(cool|amazing|awesome|fire|lit|banger|goat|best|hype|lets go|let's go|win|won|passed|topper)\b/.test(lowText)) return 'hype';
    if (/\b(thanks|thank you|thx|ty|please|pls|plz|sorry|🙏)\b/.test(lowText)) return 'polite';
    if (/\b(stupid|dumb|useless|trash|worst|hate you|shut up|boring|mid|bad bot)\b/.test(lowText)) return 'annoyed';
    if (/\b(hungry|food|pizza|burger|momos|chocolate|cake|eat|snack|😋)\b/.test(lowText)) return 'tasty';
    return 'default';
  }

  /* ── language mirroring: Hinglish detection ─────────────────────────── */
  const HI_RE = /\b(kya|kyu|kyun|kaise|kaisa|kaisi|hai|hain|hoon|mujhe|mera|meri|tera|teri|tujhe|tumhe|tum|bata|batao|bataiye|chahiye|karo|kardo|karde|karna|dedo|nahi|nhi|accha|theek|thik|abhi|suno|bolo|matlab|kitna|kitni|kitne|kaun|kaunsa|kahan|kab|bhai|yaar|bajao|baja|chalao|chala|sunao|gaana|gana|gaane|krdo|kro|krna|bnado|bana|bana do|dikhao|kholo|khol|band|chalu|wala|wali|koi|kuch|sab|bahut|bohot|zyada|kam|jaldi)\b/i;
  function isHi(text) { const m = String(text || '').match(new RegExp(HI_RE.source, 'gi')); return !!(m && m.length); }
  function hiPrefix(hi, en) { return hi ? en : ''; }

  /* ── number formatting ──────────────────────────────────────────────── */
  function fmtNum(n) {
    if (typeof n !== 'number' || !isFinite(n)) return 'undefined';
    if (n === 0) return '0';
    const abs = Math.abs(n);
    if (abs >= 1e15 || abs < 1e-6) return n.toExponential(6).replace(/\.?0+e/, 'e');
    const r = Math.round(n * 1e9) / 1e9;
    if (Number.isInteger(r)) return String(r);
    return String(parseFloat(r.toFixed(6)));
  }

  /* ── safe math evaluator (recursive descent, no eval) ───────────────── */
  function evalMath(input) {
    let s = low(input).trim();
    s = s.replace(/^(?:what(?:'s| is| was)|whats|calculate|compute|evaluate|solve|find|answer(?:\s+of)?|tell me|kitna\s+hai|kitna)\s+/i, '')
      .replace(/[?=]+\s*$/g, '').replace(/^=\s*/, '').trim();
    s = s.replace(/\bplus\b/g, '+').replace(/\bminus\b/g, '-')
      .replace(/\b(?:multiplied by|multiply by|times|into)\b/g, '*')
      .replace(/\bx\b(?=\s*[\d(])/g, '*')
      .replace(/\b(?:divided by|divide by|over)\b/g, '/')
      .replace(/\b(?:to the power of|raised to(?: the power)?|power)\b/g, '^')
      .replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3')
      .replace(/\bsquare root of\b/g, 'sqrt').replace(/√/g, 'sqrt')
      .replace(/\bfactorial of\b/g, 'fact').replace(/\bfactorial\b/g, '!')
      .replace(/\bmod(?:ulo)?\b/g, '%').replace(/,/g, '').replace(/\bpercent\b/g, '%')
      .replace(/\bof\b/g, '*').replace(/π/g, 'pi').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').trim();
    if (!s || !/^[0-9a-z+\-*/^%().!\s]+$/i.test(s)) return null;
    if (!/[0-9]/.test(s) && !/\b(pi|e)\b/.test(s)) return null;
    if (!/[0-9]/.test(s.replace(/\b(pi|e|sin|cos|tan|log|ln|sqrt|cbrt|abs|round|floor|ceil|exp|fact)\b/g, ''))) return null;
    const names = { sqrt: 1, cbrt: 1, abs: 1, round: 1, floor: 1, ceil: 1, sin: 1, cos: 1, tan: 1, log: 1, ln: 1, exp: 1, fact: 1, pi: 1, e: 1 };
    const toks = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++;
        const raw = s.slice(i, j);
        if ((raw.match(/\./g) || []).length > 1) return null;
        toks.push({ t: 'n', v: parseFloat(raw) }); i = j; continue;
      }
      if (/[a-z]/.test(c)) {
        let j = i; while (j < s.length && /[a-z]/.test(s[j])) j++;
        const w = s.slice(i, j);
        if (!names[w]) return null;
        toks.push({ t: 'i', v: w }); i = j; continue;
      }
      if ('+-*/^%()!'.includes(c)) { toks.push({ t: 'o', v: c }); i++; continue; }
      return null;
    }
    if (!toks.length) return null;
    let p = 0;
    const peek = () => toks[p];
    const eat = (v) => { if (toks[p] && toks[p].t === 'o' && toks[p].v === v) { p++; return true; } return false; };
    function fact(n) { if (!Number.isInteger(n) || n < 0 || n > 170) throw new Error('bad factorial'); let r = 1; for (let k = 2; k <= n; k++) r *= k; return r; }
    function primary() {
      const tk = peek();
      if (!tk) throw new Error('eof');
      if (tk.t === 'n') { p++; return tk.v; }
      if (tk.t === 'i') {
        p++;
        if (tk.v === 'pi') return Math.PI;
        if (tk.v === 'e') return Math.E;
        if (eat('(')) {
          const a = expr();
          if (!eat(')')) throw new Error('paren');
          const deg = (x) => x * Math.PI / 180;
          switch (tk.v) {
            case 'sqrt': return Math.sqrt(a);
            case 'cbrt': return Math.cbrt(a);
            case 'abs': return Math.abs(a);
            case 'round': return Math.round(a);
            case 'floor': return Math.floor(a);
            case 'ceil': return Math.ceil(a);
            case 'sin': return Math.sin(deg(a));
            case 'cos': return Math.cos(deg(a));
            case 'tan': return Math.tan(deg(a));
            case 'log': return Math.log10(a);
            case 'ln': return Math.log(a);
            case 'exp': return Math.exp(a);
            case 'fact': return fact(a);
          }
        }
        throw new Error('ident');
      }
      if (eat('(')) { const a = expr(); if (!eat(')')) throw new Error('paren'); return a; }
      throw new Error('token');
    }
    function postfix() { let a = primary(); while (peek() && peek().t === 'o' && peek().v === '!') { p++; a = fact(a); } return a; }
    function power() {
      const a = postfix();
      if (eat('^')) { const b = unary(); return Math.pow(a, b); }
      return a;
    }
    function unary() { if (eat('-')) return -unary(); if (eat('+')) return unary(); return power(); }
    function term() {
      let a = unary();
      for (;;) {
        if (eat('*')) a = a * unary();
        else if (eat('/')) { const b = unary(); if (b === 0) throw new Error('div0'); a = a / b; }
        else if (eat('%')) { const b = unary(); if (b === 0) throw new Error('div0'); a = a % b; }
        else return a;
      }
    }
    function expr() {
      let a = term();
      for (;;) {
        if (eat('+')) a = a + term();
        else if (eat('-')) a = a - term();
        else return a;
      }
    }
    try {
      const v = expr();
      if (p !== toks.length || !isFinite(v)) return null;
      return v;
    } catch (e) { return null; }
  }

  /* ── math / percentages / equations ─────────────────────────────────── */
  function tryMath(q) {
    const s = String(q || '').trim();
    const l = low(s).replace(/[?!]+$/g, '').trim();
    const num = (x) => parseFloat(x);
    let m;
    /* "what percent of 80 is 20" */
    if ((m = l.match(/\bwhat\s*(?:percent|percentage|%)\s*of\s*([\d.]+)\s*is\s*([\d.]+)/i))) {
      const a = num(m[1]), b = num(m[2]);
      if (a) return { text: `${m[2]} is **${fmtNum(b / a * 100)}%** of ${m[1]}.` };
    }
    /* increase / decrease by percent */
    if ((m = l.match(/\b(increase|raise|decrease|reduce|drop)\s+([\d.]+)\s+by\s+([\d.]+)\s*(?:%|percent)/i))) {
      const dir = /^inc|^rai/i.test(m[1]) ? 1 : -1, base = num(m[2]), pc = num(m[3]);
      const res = base * (1 + dir * pc / 100);
      return { text: `${m[2]} ${dir > 0 ? 'increased' : 'decreased'} by ${m[3]}% = **${fmtNum(res)}**.` };
    }
    /* x% of / off / on y */
    if ((m = l.match(/\b([\d.]+)\s*(?:%|percent)\s*(of|off|on)\s*([\d.]+)/i))) {
      const pc = num(m[1]), base = num(m[3]);
      const part = base * pc / 100;
      if (m[2].toLowerCase() === 'off') return { text: `${m[1]}% off ${m[3]} = **${fmtNum(base - part)}** (you save ${fmtNum(part)}).` };
      if (m[2].toLowerCase() === 'on') return { text: `${m[1]}% on ${m[3]} = **${fmtNum(part)}**${/tip|tax|gst/i.test(l) ? `, total **${fmtNum(base + part)}**` : ''}.` };
      return { text: `${m[1]}% of ${m[3]} = **${fmtNum(part)}**.` };
    }
    /* linear equation: 2x + 5 = 13 */
    if ((m = l.match(/^(?:solve\s+)?(?:for\s+x\s*:\s*)?(-?\d*)\s*\*?\s*x\s*([+-]\s*\d+(?:\.\d+)?)?\s*=\s*(-?\d+(?:\.\d+)?)\s*$/i))) {
      let a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : num(m[1]);
      const b = m[2] ? num(m[2].replace(/\s+/g, '')) : 0, c = num(m[3]);
      if (a !== 0) return { text: `x = (${fmtNum(c)} ${b >= 0 ? '−' : '+'} ${fmtNum(Math.abs(b))}) / ${fmtNum(a)} = **${fmtNum((c - b) / a)}**.` };
    }
    /* x^2 = n */
    if ((m = l.match(/^(?:solve\s+)?x\s*(?:\^|\*\*)\s*2\s*=\s*([\d.]+)\s*$/i))) {
      const r = Math.sqrt(num(m[1]));
      return { text: `x² = ${m[1]} → x = **±${fmtNum(r)}**.` };
    }
    /* only try to evaluate if it looks like a pure expression */
    if (!/[+\-*/^%!]|sqrt|sin|cos|tan|log|ln|fact|×|÷|plus|minus|times|divided|squared|cubed|power/i.test(l)) return null;
    if (/\b(?:who|when|where|why|which|how many legs|how many people|story|history|difference between|meaning|define|full form)\b/i.test(l)) return null;
    if (l.split(/\s+/).length > 18) return null;
    const v = evalMath(l);
    if (v == null) return null;
    return { text: `**${fmtNum(v)}**` };
  }

  /* ── unit conversion ────────────────────────────────────────────────── */
  const UNITS = {
    /* length -> metre */
    km: ['len', 1000], kilometer: ['len', 1000], kilometers: ['len', 1000], kilometre: ['len', 1000], kilometres: ['len', 1000],
    m: ['len', 1], meter: ['len', 1], meters: ['len', 1], metre: ['len', 1], metres: ['len', 1],
    cm: ['len', 0.01], centimeter: ['len', 0.01], centimeters: ['len', 0.01], mm: ['len', 0.001],
    mi: ['len', 1609.344], mile: ['len', 1609.344], miles: ['len', 1609.344],
    ft: ['len', 0.3048], foot: ['len', 0.3048], feet: ['len', 0.3048],
    in: ['len', 0.0254], inch: ['len', 0.0254], inches: ['len', 0.0254],
    yd: ['len', 0.9144], yard: ['len', 0.9144], yards: ['len', 0.9144],
    /* mass -> kg */
    kg: ['mass', 1], kilogram: ['mass', 1], kilograms: ['mass', 1], kilo: ['mass', 1], kilos: ['mass', 1],
    g: ['mass', 0.001], gram: ['mass', 0.001], grams: ['mass', 0.001], mg: ['mass', 1e-6],
    lb: ['mass', 0.45359237], lbs: ['mass', 0.45359237], pound: ['mass', 0.45359237], pounds: ['mass', 0.45359237],
    oz: ['mass', 0.028349523125], ounce: ['mass', 0.028349523125], ounces: ['mass', 0.028349523125],
    ton: ['mass', 1000], tonne: ['mass', 1000], tonnes: ['mass', 1000],
    /* volume -> litre */
    l: ['vol', 1], liter: ['vol', 1], liters: ['vol', 1], litre: ['vol', 1], litres: ['vol', 1],
    ml: ['vol', 0.001], milliliter: ['vol', 0.001], milliliters: ['vol', 0.001], millilitre: ['vol', 0.001],
    gal: ['vol', 3.785411784], gallon: ['vol', 3.785411784], gallons: ['vol', 3.785411784],
    qt: ['vol', 0.946352946], cup: ['vol', 0.2365882365], cups: ['vol', 0.2365882365],
    /* speed -> m/s */
    kmh: ['spd', 1 / 3.6], kph: ['spd', 1 / 3.6], 'km/h': ['spd', 1 / 3.6], 'kmph': ['spd', 1 / 3.6],
    mph: ['spd', 0.44704], 'mi/h': ['spd', 0.44704],
    ms: ['spd', 1], 'm/s': ['spd', 1], knot: ['spd', 0.514444], knots: ['spd', 0.514444],
    /* data -> bytes */
    byte: ['data', 1], bytes: ['data', 1], b: ['data', 1],
    kb: ['data', 1024], mb: ['data', 1048576], gb: ['data', 1073741824], tb: ['data', 1099511627776],
    kilobyte: ['data', 1024], megabytes: ['data', 1048576], megabyte: ['data', 1048576], mbps: ['data', 1048576],
    gigabyte: ['data', 1073741824], gigabytes: ['data', 1073741824], terabyte: ['data', 1099511627776],
    /* time -> second */
    sec: ['time', 1], secs: ['time', 1], second: ['time', 1], seconds: ['time', 1],
    min: ['time', 60], mins: ['time', 60], minute: ['time', 60], minutes: ['time', 60],
    hr: ['time', 3600], hrs: ['time', 3600], hour: ['time', 3600], hours: ['time', 3600],
    day: ['time', 86400], days: ['time', 86400], week: ['time', 604800], weeks: ['time', 604800],
    year: ['time', 31557600], years: ['time', 31557600]
  };
  const TEMPS = { c: 'c', celsius: 'c', '°c': 'c', centigrade: 'c', f: 'f', fahrenheit: 'f', '°f': 'f', k: 'k', kelvin: 'k', '°k': 'k' };
  function toC(v, u) { return u === 'c' ? v : u === 'f' ? (v - 32) * 5 / 9 : v - 273.15; }
  function fromC(v, u) { return u === 'c' ? v : u === 'f' ? v * 9 / 5 + 32 : v + 273.15; }
  function tryConvert(q) {
    const s = low(q).replace(/°\s*/g, '').replace(/[?]+$/g, '').trim();
    let m = s.match(/(?:convert\s+)?(-?[\d.]+)\s*([a-z/]+)\s+(?:to|in|into|as)\s+([a-z/]+)/);
    let val, from, to;
    if (m) { val = parseFloat(m[1]); from = m[2]; to = m[3]; }
    else if ((m = s.match(/how many\s+([a-z/]+)\s+(?:are\s+)?in\s+(-?[\d.]+)\s*([a-z/]+)/))) { to = m[1]; val = parseFloat(m[2]); from = m[3]; }
    if (!m || !isFinite(val)) return null;
    if (TEMPS[from] && TEMPS[to]) {
      const fu = TEMPS[from], tu = TEMPS[to];
      if (fu === tu) return { text: `${fmtNum(val)}°${fu.toUpperCase()} is already ${fmtNum(val)}°${tu.toUpperCase()} — same thing.` };
      const res = fromC(toC(val, fu), tu);
      return { text: `${fmtNum(val)}°${fu.toUpperCase()} = **${fmtNum(res)}°${tu.toUpperCase()}**.` };
    }
    const a = UNITS[from], b = UNITS[to];
    if (!a || !b || a[0] !== b[0]) return null;
    return { text: `${fmtNum(val)} ${from} = **${fmtNum(val * a[1] / b[1])} ${to}**.` };
  }

  /* ── dates & time ───────────────────────────────────────────────────── */
  function dayDiff(target, from) {
    const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    const b = new Date(target.getFullYear(), target.getMonth(), target.getDate());
    return Math.round((b - a) / 86400000);
  }
  function tryDateTime(q) {
    const l = low(q).trim();
    const d = new Date();
    if (/\b(?:what(?:'s| is)?\s+(?:the\s+)?time|current time|time (?:now|kya|batao)|abhi\s+time|kitne\s+baje)\b/.test(l)) {
      const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return { text: `It's **${t}** right now.`, emotion: 'polite' };
    }
    if (/\b(?:what(?:'s| is)?\s+(?:the\s+)?(?:date|day)(?:\s+(?:today|is it))?|today(?:'s)?\s+date|what day is (?:it|today)|aaj\s+(?:kya\s+din|kaunsi\s+tareekh|kya\s+date))\b/.test(l)) {
      return { text: `Today is **${d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}**.`, emotion: 'default' };
    }
    let m = l.match(/\b(?:how many\s+|how much\s+|kitne\s+)?days?\s+(?:until|till|to|left\s+(?:for|in)|remaining\s+(?:in|for))\s+(.+?)[?.!]*$/);
    if (m) {
      const raw = m[1].trim();
      const fixed = { christmas: [11, 25], 'new year': [0, 1], 'new years': [0, 1], "new year's": [0, 1], halloween: [9, 31], valentine: [1, 14], "valentine's": [1, 14], "valentine's day": [1, 14], 'valentines day': [1, 14], 'new year eve': [11, 31], "new year's eve": [11, 31] };
      let target = null;
      if (fixed[raw]) {
        target = new Date(d.getFullYear(), fixed[raw][0], fixed[raw][1]);
        if (dayDiff(target, d) < 0) target = new Date(d.getFullYear() + 1, fixed[raw][0], fixed[raw][1]);
      } else {
        const parsed = new Date(raw.replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, '$1') + ' ' + d.getFullYear());
        if (!isNaN(parsed.getTime())) {
          target = parsed;
          const dd = dayDiff(target, d);
          if (dd < 0 && fixed[raw] !== undefined) target = new Date(d.getFullYear() + 1, fixed[raw][0], fixed[raw][1]);
        } else {
          const pt = new Date(raw);
          if (!isNaN(pt.getTime())) target = pt;
          else return null;
        }
      }
      if (!target) return null;
      const n = dayDiff(target, d);
      if (n === 0) return { text: `That's **today**! Whatever you're planning, go do it.`, emotion: 'hype' };
      if (n < 0) return { text: `That was **${Math.abs(n)} day${Math.abs(n) === 1 ? '' : 's'} ago**.`, emotion: 'tragic' };
      return { text: `**${n} day${n === 1 ? '' : 's'}** until ${cap(raw, 30)}.`, emotion: 'default' };
    }
    m = l.match(/\bwhat\s+day\s+(?:was|is|will)\s+(.+?)[?.!]*$/);
    if (m) {
      const pt = new Date(m[1].replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, '$1'));
      if (!isNaN(pt.getTime())) {
        const day = pt.toLocaleDateString(undefined, { weekday: 'long' });
        const exact = pt.getFullYear() < 1970 ? ` (Sunday is actually the 7th day — yes, I'm fun at parties)` : '';
        return { text: `${cap(m[1], 32)} falls on a **${day}**${exact}.`, emotion: 'default' };
      }
    }
    return null;
  }

  /* ── small utilities: coin, dice, random, pick, reverse, count ──────── */
  function tryUtil(q) {
    const s = String(q || '').trim(), l = low(s);
    let m;
    if (/\b(?:flip|toss)\s+(?:a\s+)?coin\b/.test(l) || /\bheads or tails\b/.test(l)) {
      const r = Math.random() < 0.5 ? 'Heads' : 'Tails';
      return { text: `**${r}** — the coin has spoken and it's not up for debate.`, emotion: 'hype' };
    }
    if ((m = l.match(/\broll\s+(?:a\s+)?(?:dice|die|d(\d+))\b/)) || /\broll\s+(?:a\s+)?dice\b/.test(l)) {
      const sides = m && m[1] ? clamp(parseInt(m[1], 10), 2, 1000) : 6;
      const n = Math.floor(Math.random() * sides) + 1;
      return { text: `Rolled a d${sides} → **${n}**.`, emotion: 'hype' };
    }
    if ((m = l.match(/\brandom\s+(?:number|no\.?|int(?:eger)?)?\s*(?:between|from)?\s*(-?\d+)\s*(?:and|to|-|\.\.)\s*(-?\d+)/))) {
      let a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (a > b) { const t = a; a = b; b = t; }
      return { text: `Random number between ${a} and ${b} → **${Math.floor(Math.random() * (b - a + 1)) + a}**.`, emotion: 'default' };
    }
    if ((m = s.match(/^(?:pick|choose|select)\s+(?:one\s*)?(?:from\s*)?[:,-]?\s*(.+)$/i))) {
      const parts = m[1].split(/\s*,\s*|\s+or\s+|\s+vs\.?\s+/i).map((x) => x.trim()).filter(Boolean);
      if (parts.length >= 2) return { text: `Going with **${cap(pick(parts), 40)}** — don't overthink it.`, emotion: 'hype' };
    }
    if ((m = s.match(/^(?:reverse|ulta)\s+(?:the\s+)?(?:word|text|string)?\s*["']?(.+?)["']?$/i))) {
      const t = m[1].trim();
      if (t && !/\b(?:string|sentence|word)\b/i.test(t)) return { text: `Reversed: \`${t.split('').reverse().join('')}\``, emotion: 'default' };
    }
    if ((m = l.match(/\b(?:how many|count)\s+(?:the\s+)?(?:words?|letters?|characters?)\s+(?:are\s+)?(?:in|for)\s+(.+)$/))) {
      const t = s.slice(s.toLowerCase().indexOf(' in ') + 4).trim();
      if (/letter|character/i.test(l)) return { text: `"${t}" has **${t.replace(/\s+/g, '').length}** letters (${t.length} characters with spaces).`, emotion: 'default' };
      return { text: `"${t}" → **${t.trim().split(/\s+/).filter(Boolean).length}** words.`, emotion: 'default' };
    }
    if ((m = s.match(/^(uppercase|lowercase|capitalize)\s+(.+)$/i))) {
      const k = m[1].toLowerCase(), t = m[2];
      return { text: k === 'uppercase' ? t.toUpperCase() : k === 'lowercase' ? t.toLowerCase() : cap(t), emotion: 'default' };
    }
    if (/\b(?:generate|make|create|give)\s+(?:me\s+)?(?:a\s+)?(?:strong\s+|random\s+)?password\b/.test(l)) {
      const len = clamp(parseInt((l.match(/\b(\d{1,3})\s*(?:chars?|characters?|digits?|length)?/) || [])[1] || 16, 10), 8, 64);
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+';
      let out = ''; let buf = new Uint32Array(len);
      try { crypto.getRandomValues(buf); } catch (e) { for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 1e9); }
      for (let i = 0; i < len; i++) out += chars[buf[i] % chars.length];
      return { text: `Fresh ${len}-char password:`, code: out, codeLang: 'text', emotion: 'polite' };
    }
    return null;
  }

  /* ── memes & images ─────────────────────────────────────────────────── */
  const MEME_EMOTION = {
    catmemes: 'funny', cats: 'love', dogmemes: 'love', aww: 'love', rarepuppers: 'love', Eyebleach: 'love',
    reactionpics: 'funny', dankmemes: 'funny', memes: 'funny', me_irl: 'tragic', meirl: 'tragic', funny: 'funny',
    ProgrammerHumor: 'annoyed', schoolmemes: 'tragic', gamingmemes: 'hype', gymmemes: 'hype', Coffee: 'tasty', wholesomememes: 'polite'
  };
  function memeSub(text) {
    const l = low(text);
    if (/\b(cat|cats|kitten|meow|billa|billi)\b/.test(l)) return pick(['catmemes', 'cats']);
    if (/\b(dog|dogs|puppy|puppies|doggo|kutta)\b/.test(l)) return pick(['dogmemes', 'rarepuppers']);
    if (/\b(cute|wholesome|aesthetic|aww)\b/.test(l)) return pick(['aww', 'wholesomememes', 'Eyebleach']);
    if (/\b(code|coding|programm|developer|bug|compile|software|engineer|python|javascript|java)\b/.test(l)) return 'ProgrammerHumor';
    if (/\b(school|exam|study|homework|college|class|test|marks|result|student)\b/.test(l)) return 'schoolmemes';
    if (/\b(gym|workout|gains|lift|deadlift|exercise|body)\b/.test(l)) return 'gymmemes';
    if (/\b(game|gaming|gamer|valorant|bgmi|minecraft|fortnite|gta|controller)\b/.test(l)) return 'gamingmemes';
    if (/\b(monday|office|work|meeting|boss|job|coffee|sleepy|tired)\b/.test(l)) return pick(['me_irl', 'meirl', 'workmemes']);
    if (/\b(sus|lie|lying|side.?eye|shock|shocked|disgust|judge|reaction|when\b|mood\b)/.test(l)) return 'reactionpics';
    if (/\b(sad|depress|pain|suffer|tragic|relatable|sleep|2am|3am)\b/.test(l)) return pick(['me_irl', 'meirl']);
    return pick(['memes', 'dankmemes', 'me_irl', 'funny', 'reactionpics']);
  }
  function proxyImg(u) {
    try { return API.url('/api/img', { url: u }); } catch (e) { return u; }
  }
  async function fetchMeme(sub) {
    /* engine proxy first (CORS-safe, cached 6s, validates the image link);
       try a couple of reliable fallback subs if the first one comes back empty */
    const subs = [sub].concat(['memes', 'me_irl', 'dankmemes', 'wholesomememes'].filter((s) => s !== sub));
    for (const s of subs) {
      try {
        const d = await API.get('/api/meme', { sub: s }, { timeout: 11000 });
        if (d && d.url && !d.error && !d.nsfw) return d;
      } catch (e) {}
    }
    try {
      const ctl = new AbortController();
      const tm = setTimeout(() => { try { ctl.abort(); } catch (e) {} }, 7000);
      const r = await fetch('https://meme-api.com/gimme/' + encodeURIComponent(sub), { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(tm);
      const j = await r.json();
      if (j && j.url && !j.nsfw) return j;
    } catch (e) {}
    return null;
  }
  async function wikiSummary(topic) {
    try {
      const d = await API.get('/api/wiki', { q: topic }, { timeout: 15000 });
      if (d && (d.extract || d.thumb)) return d;
    } catch (e) {}
    return null;
  }

  /* ══════════════════════════════════════════════════════════════════════
     PERSONALITY BANKS
     ══════════════════════════════════════════════════════════════════════ */
  const B = {
    greet: [
      'yo what is good? finally decided to open the app, respect',
      'look who pulled up. what are we cooking today?',
      'door is open, bench is warm, I am awake and judging your sleep schedule',
      'yo yo. what is the move?',
      'oh hey, you are back. the app missed you (I stayed on)',
      'what is up gang. bored, sad, curious or chaotic? pick one'
    ],
    greetHi: [
      'bhai kya scene hai? bol, kya karna hai',
      'arre aa gaya. bata, aaj kya khatarnaak idea hai',
      'kya haal hai? main ekdum set hoon, tu bata',
      'oye hoye. kya chahiye bhai, kaam batao'
    ],
    morning: ['morning gang, hope you actually slept more than 4 hours this time', 'gm. sunlight hit your eyes and you still chose to open this app first, legend behavior', 'good morning, certified morning person or just sleep deprived?'],
    night: ['good night, go touch your pillow before I change my mind', 'gn gang, may your phone not fall on your face tonight', 'sleep well, and remember you said "one more song" four hours ago'],
    howAreYou: ['running at full 100% and paying zero rent inside your phone', 'doing great, my only job is roasting you and controlling your app, dream career honestly', 'vibing, battery on 69%, brain cells online', 'thriving. you?'],
    thanks: ['anytime gang, I live to serve (literally)', 'no worries, this is the only thing I am good at besides roasting', 'you are welcome. tip jar is empty though, just say my name again'],
    bye: ['catch you later gang, I will keep the lights on', 'peace out, do not do anything I would not do (that is everything)', 'bye bro, come back before 2am'],
    who: ['I am the voice inside your Moetify, part stand-up comedian, part app operator, full-time menace', 'just a certified 2am companion who also happens to run every setting in this app', 'your in-app bestie with app-level admin powers and questionable jokes'],
    canDo: ['bro I can literally do anything in this app: play/queue/pause music, switch themes, flip every setting, change sound, manage playlists, open any screen, answer maths, science, tech, history, code, roast you, send memes, and talk absolute nonsense for hours', 'short version: ask for music, ask for answers, ask for changes in the app, or ask me to roast you. I execute first, talk later'],
    loveYou: ['aww, I am blushing and I do not even have a body', 'love you too gang, now do not test me', 'chill, I am just doing my job, being this awesome is a side effect'],
    back: ['welcome back gang, I stayed right here, not that I was waiting or anything', 'oh you are back, bench never moved. what are we breaking today?'],
    bored: [
      'pick one: I roast you, I send a meme, I teach you a weird fact, or I ask you a would-you-rather so chaotic you will forget boredom',
      'bored? dangerous. ask me for a random fact, a meme, or say "roast me" and let the pain begin',
      'go drink water first, then ask me for a fact or a joke',
      'boredom solved in one message: say "tell me a joke", "random fact" or "roast me"'
    ],
    jokeIntro: ['okay take this one', 'copied from my private collection', 'this one is older than the app itself', 'fine, one joke, do not sue me if nobody laughs'],
    factIntro: ['fun fact incoming', 'random knowledge drop', 'you are about to know something useless and beautiful', 'fact of the day'],
    quoteIntro: ['listen to this one', 'free motivation, no subscription', 'straight to your brain', 'say it with me'],
    roastIntro: ['okay you asked for it', 'you volunteered, remember that', 'no mercy, the timer starts now', 'hold still']
  };

  const ROAST_ME = [
    'you opened an AI inside a music app just to get humbled for free, respect the dedication to taking Ls. your camera roll is 90% screenshots you will never open again and your sleep schedule is basically a ransom note',
    'your screen time is so high that even your phone asks for a break, and your search history is just "how to lock in" followed by "best memes to send instead of working". caught in 4K',
    'you have the energy of someone who says "I will sleep early tonight" at 11pm and is still on this app at 3:47am watching reels. you are not locking in, you are locked out of your own life',
    'bro your playlist is 80% sad songs and 20% songs you skip after 3 seconds. you are not heartbroken, you just refuse to make decisions',
    "you argue with an app for fun and still lose. the app does not even have feelings, that is how bad your debate skills are. you are getting out-rizz'd by a text box",
    'your typing is so chaotic autocorrect is going through a midlife crisis. "definately" is not a word bro, it is not even a crime scene',
    'you have 47 tabs open, 2 of them are useful, and one of them is a "how to focus" article you have not read since Tuesday. your aura is buffering',
    'you wake up, open the app, and your only contribution to society for the day is a meme reaction. and honestly? respect',
    'reminder that you woke up today, remembered your password, and STILL chose to use your limited time on earth arguing with me. pack it up legend'
  ];
  const ROAST_BACK = [
    'bold words coming from someone arguing with an app at this hour. tell me what you actually need before I humble you',
    'bro is out here beefing with a chatbot inside a music app. touched a nerve did I?',
    'call me dumb after you finish explaining what you even wanted. I am waiting',
    'yo chill, my two brain cells are still smarter than the one you used to type that',
    'imagine losing a roast battle to a settings menu, could not be me',
    'cute insult, did you copy it from your notes app? at least use spellcheck',
    'I do not even have hands and I am out here typing better than you. embarrassing',
    'okay okay, someone woke up on the wrong side of the charging cable',
    'you really said that and hit send without a single regret huh. fearless',
    'I am not even mad, I am just shocked your keyboard survived that',
    'L bot? you came back to the bot, so who actually lost',
    'ratio? bro tried to ratio an AI inside its own app, go touch grass and come back',
    'the app does not even pay rent and you are here picking fights. wild energy',
    'you have more attitude than storage space and both are getting full',
    'I would roast you back but I am not allowed to bully unpaid comedians',
    'your comeback so slow I finished your sentence and it was still bad',
    'and yet you still opened me first. cheesing hard',
    'shhh, your aura is leaking and it is all negative',
    'you call me dumb but who is asking an app for a song right now? exactly'
  ];
  const OWN_IT = [
    'mb gang, my single brain cell went on a break. let me run that back properly',
    'okay fair, caught lacking. redoing it now',
    'you caught me slipping, respect. give me one sec to redeem myself',
    'the servers in my head had a tiny crash, I am back and fixed',
    'alright that was a terrible take, deleting it from my memory as we speak'
  ];
  const LAUGH = [
    'BRO that is genuinely criminal behavior',
    'nah you are cooked, there is no comeback from that',
    'I laughed, then felt bad, then laughed again',
    'pack it up, that is a whole canon event',
    'this is why I have trust issues',
    'change your legal name and move cities honestly',
    'the way that will live in your head at 3am forever',
    'zero aura, negative aura, aura detected and revoked',
    'you need a whole reboot after that one',
    'screaming, that is diabolical'
  ];
  const FAIL_REACT = [
    'pack it up bro it is over, fake your own disappearance and start fresh in another city',
    'tragedy struck, take 30 seconds to accept the L then move on',
    'that one is going straight into your villain origin story',
    'no shot. that is genuinely a canon event, you were meant to learn from it',
    'honestly just log off for the day, the universe said not today'
  ];
  const COMFORT = [
    'hey, that sounds heavy. take a breath, you do not have to fix everything tonight. I am here, tell me what is weighing on you the most',
    'bro that is rough, and you are allowed to feel it without having a solution ready. want to vent or want a distraction?',
    'that sucks, not gonna sugarcoat it. but you already got through 100% of your worst days, this one is not the one that ends you',
    'okay first, breathe. second, I am not going anywhere. spill it or just sit here a bit, both are fine'
  ];
  const CRISIS = [
    'I hear you, and I am really glad you told me. I am not going to joke right now. If you are in danger or thinking about hurting yourself, please call your local emergency number or a suicide helpline right now (India: Tele-MANAS 14416, AASRA 9820466726; anywhere else: findahelpline.com). Stay with someone you trust, even if it is just on the phone. You matter, and this feeling is not forever.'
  ];
  const BORED_IDEAS = [
    'go drink a glass of water, stretch like a cat, then come back and ask me for a fact',
    'open the app, hit shuffle once on anything, and try to guess the next track before it plays',
    'clean one corner of your desk, then come back and I will roast you as a reward',
    'text one friend a meme out of nowhere. chaos must spread',
    'try to learn one useless fact, ask me "random fact" right now',
    'set a 10 minute timer and tidy something. yes I am being your mom'
  ];
  const JOKES = [
    'why did the developer go broke? because he used up all his cache',
    'I told my computer I needed a break and it said "no problem, I will go to sleep". now it will not wake up. send help',
    'why do programmers prefer dark mode? because light attracts bugs',
    'my password is so strong even I cannot remember it. that is not safety, that is a hostage situation',
    'why did the scarecrow win an award? outstanding in his field. boomer joke but the delivery slaps',
    'I asked the gym trainer how much he could bench and he said "not a lot". so I said "then why are you so muscular?" he said "efficiency"',
    'my phone is so smart it predicted I would need 5% battery at 2am. honestly impressive',
    'what do you call a fake noodle? an impasta. I will see myself out',
    'a SQL query walks into a bar, approaches two tables and asks "can I join you?"',
    'why was the maths book sad? because it had too many problems. the geometry one was acute issue though',
    'I bought a book called "How to solve 50% of your problems". now I have 25 books',
    'there are 10 types of people in this world: those who understand binary and those who do not',
    'my wallet is like an onion. opening it makes me cry',
    'why did the coffee file a police report? it got mugged',
    'I am on a seafood diet. I see food and I eat it',
    'why do Java developers wear glasses? because they do not C#',
    'what did the zero say to the eight? nice belt',
    'I think my neighbour is a vampire. he keeps asking if I have a spare lock of hair. weird guy',
    'fun fact: I have 4 brain cells and 2 of them are on a coffee break right now, do the math',
    'why is the music producer so chill? because he has perfect pitch and nothing to lose',
    'what is a DJs favourite kind of dog? a subwoofer. I am sorry',
    'my crush texted "hey" at 2am. turns out it was my mom. brutal',
    'why do you never see elephants hiding in trees? because they are really good at it',
    'a programmer goes to the store and his wife says "get a loaf of bread, and if they have eggs get a dozen". he came back with a dozen loaves of bread',
    'my sleep schedule is so bad that my alarm clock filed for divorce. custody of the snooze button went to me',
    'why did the singer go to the bank? to hit the high notes in her savings account. wait that did not make sense, but neither does my life',
    'I named my wallet "Little John". when I open it, it disappears. this joke is dying faster than my laptop battery',
    'what do you call a fish with no eyes? a fsh',
    'do not trust atoms, they make up everything',
    'I would tell you a construction joke but I am still working on it'
  ];
  const RIDDLES = [
    { q: 'I speak without a mouth and hear without ears. I have no body, but I come alive with wind. What am I?', a: 'An echo.' },
    { q: 'The more you take, the more you leave behind. What am I?', a: 'Footsteps.' },
    { q: 'What has keys but cannot open locks?', a: 'A piano.' },
    { q: 'What gets wetter the more it dries?', a: 'A towel.' },
    { q: 'What has a head, a tail, no body and is still pretty useful?', a: 'A coin.' },
    { q: 'I have branches, no leaves, no fruit, no trunk. What am I?', a: 'A bank (or a library).' }
  ];
  const FACTS = [
    'octopuses have three hearts and blue blood, which is honestly so dramatic of them',
    'honey never spoils. archaeologists have found 3000-year-old honey in Egyptian tombs that was still edible',
    'a day on Venus is longer than a year on Venus. imagine going to work once and a whole orbit passes',
    'bananas are slightly radioactive because of potassium-40. you would need to eat millions in one sitting to get hurt, so relax',
    'sharks existed before trees did. sharks are out here older than the concept of shade',
    'your body contains about 37.2 trillion cells and somehow the loudest one is your stomach at 2am',
    'the Eiffel Tower can be about 15cm taller in summer because the iron expands in heat',
    'water can boil and freeze at the same time, it is called the triple point, and it is the most overachieving substance ever',
    'there is more computing power in a modern calculator than in the computer that landed Apollo 11',
    'the human brain is about 73% water and generates roughly 20 watts of power, enough to run a dim lightbulb',
    'wombats produce cube-shaped poop. scientists studied it, and honestly I respect the effort',
    'a group of flamingos is called a flamboyance, which is the most accurate naming in history',
    'the unicorn is the national animal of Scotland',
    'only about 4% of the universe is ordinary matter. the rest is dark matter and dark energy, which basically means we do not know roughly 96% of everything',
    'butterflies taste with their feet, so they literally walk on their snacks',
    'there are more possible chess games than atoms in the observable universe',
    'the first ever computer bug was an actual moth stuck in a relay in 1947. the word "debugging" has never been more literal',
    'sound travels about 4 times faster in water than in air, which is why underwater noises are so loud and confusing',
    'some sea cucumbers can shoot their own organs out and grow them back. that is a whole new level of "I do not want to be here anymore"',
    'the heart beats around 100,000 times a day and pumps about 7,500 liters of blood. your heart is working overtime and never even asked for a raise',
    'octopuses can taste with their arms, which means when they touch something they literally get the flavour of it. weird flex',
    'the light from the sun takes about 8 minutes and 20 seconds to reach Earth. when you look at the sun, you are looking at the past',
    'a day on Mercury lasts about 176 Earth days. forget Mondays, on Mercury it is Monday for half a year',
    'your stomach lining completely renews itself every few days because if it did not, your stomach would digest itself. team work',
    'ants do not have lungs, they breathe through tiny holes called spiracles. no lungs, no drama, just vibes',
    'the dot over the lowercase letters i and j is called a tittle',
    'if you put Saturn in a giant bathtub it would float, because its density is lower than water. yes, it is just a giant floaty ball of gas'
  ];
  const QUOTES = [
    'You do not have to be great to start, but you have to start to be great.',
    'Discipline is choosing between what you want now and what you want most.',
    'Do not compare your chapter 1 to someone else\'s chapter 20.',
    'The struggle you are in today is developing the strength you need for tomorrow.',
    'It always seems impossible until it is done. — Nelson Mandela',
    'You miss 100% of the shots you do not take. — Wayne Gretzky',
    'Nothing will work unless you do. — Maya Angelou',
    'Fall seven times, stand up eight. — Japanese proverb',
    'If you are going through hell, keep going. — Winston Churchill',
    'The best time to plant a tree was 20 years ago. The second best time is now.',
    'Your only limit is you. and maybe your WiFi. mostly you.',
    'Be so good they cannot ignore you. or at least so loud they cannot forget you.'
  ];
  const WYR = [
    { a: 'listen to one song on repeat for a year', b: 'never listen to music again except in your head' },
    { a: 'have unlimited battery forever', b: 'have unlimited data forever' },
    { a: 'always type with autocorrect on max', b: 'always have 5% battery showing' },
    { a: 'only eat your favourite food forever', b: 'never eat your favourite food again' },
    { a: 'be able to talk to animals but they are all rude', b: 'have a personal chef who only makes mid food' },
    { a: 'have a photographic memory for songs', b: 'never forget a face but always forget names' },
    { a: 'skip every queue line forever', b: 'never wait for a food delivery again' },
    { a: 'know every answer to every exam', b: 'know every secret everyone is keeping from you' },
    { a: 'own a private island with no WiFi', b: 'own a penthouse with the worst neighbours ever' },
    { a: 'sleep 4 hours a night and feel fully rested', b: 'eat whatever you want and never gain weight' }
  ];
  const TRUTHS = [
    'what is the most embarrassing thing currently in your search history?',
    'what is a lie you tell everyone but it is obviously not true?',
    'which song do you secretly love but pretend you hate?',
    'what is the pettiest reason you stopped talking to someone?',
    'have you ever sent a screenshot to the exact person it was about?',
    'what is the dumbest thing you believed as a kid?',
    'what is one thing you pretend not to care about but actually care about a lot?',
    'who is the last person whose profile you stalked?'
  ];
  const DARES = [
    'type your next message with your eyes closed, no backspace',
    'send a meme to the 3rd person in your chats',
    'change your theme to the most chaotic one Moetify has and keep it for 10 minutes',
    'say "I am the problem" out loud once, you have earned it',
    'do 10 squats right now, I will know if you lied',
    'text someone "I was just thinking about you" and screenshot the reply',
    'set your alarm name to something embarrassing for tomorrow morning'
  ];
  const ADVICE = [
    { re: /(?:can'?t|cannot|unable to|struggl\w* to) (?:sleep|fall asleep)|insomnia|sleep nahi/i, t: 'Sleep fix, no nonsense: no screens for 30 minutes before bed (I know, the app said it, not me), keep your room cool and dark, same wake-up time every day even on weekends, and no caffeine after 3pm. If your brain will not shut up, dump every thought on paper for 2 minutes. Still awake after 20 minutes? Get up, sit in dim light, go back when sleepy.' },
    { re: /procrastinat|focus|concentrat|padhai|study|can'?t study/i, t: 'Focus recipe: pick ONE tiny task, set a 25 minute timer, phone in another room (silent is not enough, away is the trick). Start with 2 minutes of the task even if you hate it, momentum does the rest. After 4 rounds take a 15 minute break. Remove one thing from your desk right now and start drowning in progress.' },
    { re: /(?:feeling|feel) (?:sad|down|low|depress)|bad day|rough day|heartbroken|breakup|broke up|lonely/i, t: 'Okay, first: I am sorry, that genuinely sucks. Do not force yourself to be okay right now. Drink some water, eat something real, and tell one person you trust how you feel. If it is a breakup, delete the chat for 48 hours, not forever. If the heaviness sticks around for weeks, please talk to a professional, that is a maintenance job not a DIY one. I am here too.' },
    { re: /anxiety|anxious|panic|overthink|overwhelmed|stress(?:ed)?|tension|ghabra/i, t: 'Try the 4-7-8 breath: inhale 4 seconds, hold 7, exhale 8, repeat 4 times. Then write down the worry and split it into "what I can do today" and "what is not mine to control". Do only the first item. Anxiety loves vague mountains, so turn it into a list of small steps.' },
    { re: /(?:wake up early|morning routine|uth(?:na|u) jaldi|early morning)/i, t: 'Early wake-up trick: put your alarm across the room, no snooze allowed, and put your phone away 45 minutes before bed. Go to sleep 8 hours before you want to wake, not 3. The first 3 days are pain, day 4 onwards your body gives up and joins the program.' },
    { re: /(?:lose weight|fat loss|weight loss|belly fat|patla|diet|gym kaise)/i, t: 'No crash diets, they always come back. Simple stack: walk 8-10k steps daily, lift weights 3x a week, protein in every meal, and drink water before snacks. Track roughly for 2 weeks so you know what you actually eat. Slowly cut liquid sugar first, it is the easiest win. Lose 0.5-1kg a week max, faster than that and your body starts drama.' },
    { re: /(?:quit|stop) (?:smok|vap|nicotine)/i, t: 'Pick a quit date, throw away the stash that day, and tell someone who will check on you. Nicotine cravings peak around 3-5 minutes, so have a replacement: water, gum, walk, or 20 pushups. Nicotine replacement (patches/gum) doubles your odds, ask a doctor or pharmacist about the right dose. One slip is not failure, just restart the streak immediately.' },
    { re: /(?:time management|manage time|how to be consistent|consistency|discipline kaise)/i, t: 'Stop building a beautiful schedule you will never follow. Pick 3 must-do tasks for tomorrow tonight, put the hardest one first, and block just 90 minutes for it. Keep a streak calendar. Never miss twice in a row. That is the whole system, boring but it works.' },
    { re: /(?:starting a business|business start|startup|earn money|paisa kamana|freelanc|side hustle)/i, t: 'Pick one skill people already pay for, spend 2 weeks getting decent, then offer it for free to 2 real people for testimonials. Turn one into a paid gig, then raise your price slowly. Freelancing sites and local shops are your first clients. Do not spend money on a logo or course until you have paid work.' },
    { re: /(?:job interview|interview kaise|interview tips)/i, t: 'For the interview: research the company for 20 minutes, prepare 3 strong stories (problem → what you did → result), and know your own resume cold. Mirror the job description keywords. Ask one smart question at the end. Confidence comes from rehearsing answers out loud, not from staring at notes.' },
    { re: /(?:save money|saving money|paisa bachana|budget)/i, t: 'Pay yourself first: the day money arrives, move 10-20% to a separate savings account before you see it. Then track one week of spending without judgment. Kill one recurring subscription you forgot you had. Emergency fund first, investments after.' },
    { re: /(?:bad handwriting|handwriting improve)/i, t: 'Slow down by 30% and write on ruled paper, focusing on consistent height and slant. Copy one clean page a day, 10 minutes. Practice the letters that embarrass you the most separately. In 3 weeks you will catch the glow-up.' },
    { re: /(?:remember|memorize|yaad kaise)/i, t: 'Use active recall: read the thing once, close it, write everything you remember, then check what you missed. Repeat by spacing: today, tomorrow, in 3 days, in a week. Highlighting feels productive but does nothing, testing yourself is what actually sticks.' }
  ];
  const CAPITALS = {
    india: 'New Delhi', usa: 'Washington, D.C.', 'united states': 'Washington, D.C.', 'united states of america': 'Washington, D.C.', uk: 'London', 'united kingdom': 'London', england: 'London', france: 'Paris', germany: 'Berlin', italy: 'Rome', spain: 'Madrid', portugal: 'Lisbon', russia: 'Moscow', china: 'Beijing', japan: 'Tokyo', 'south korea': 'Seoul', 'north korea': 'Pyongyang', canada: 'Ottawa', australia: 'Canberra', 'new zealand': 'Wellington', brazil: 'Brasilia', argentina: 'Buenos Aires', mexico: 'Mexico City', 'south africa': 'Pretoria (executive), Cape Town (legislative), Bloemfontein (judicial)', egypt: 'Cairo', turkey: 'Ankara', greece: 'Athens', sweden: 'Stockholm', norway: 'Oslo', denmark: 'Copenhagen', finland: 'Helsinki', netherlands: 'Amsterdam', belgium: 'Brussels', switzerland: 'Bern', austria: 'Vienna', poland: 'Warsaw', ukraine: 'Kyiv', pakistan: 'Islamabad', bangladesh: 'Dhaka', 'sri lanka': 'Sri Jayawardenepura Kotte', nepal: 'Kathmandu', bhutan: 'Thimphu', myanmar: 'Naypyidaw', thailand: 'Bangkok', vietnam: 'Hanoi', indonesia: 'Jakarta', malaysia: 'Kuala Lumpur', singapore: 'Singapore', philippines: 'Manila', 'saudi arabia': 'Riyadh', 'united arab emirates': 'Abu Dhabi', iran: 'Tehran', iraq: 'Baghdad', israel: 'Jerusalem', kenya: 'Nairobi', nigeria: 'Abuja', ethiopia: 'Addis Ababa', morocco: 'Rabat', ghana: 'Accra', ireland: 'Dublin', scotland: 'Edinburgh', wales: 'Cardiff', hungary: 'Budapest', czechia: 'Prague', 'czech republic': 'Prague', romania: 'Bucharest', bulgaria: 'Sofia', croatia: 'Zagreb', chile: 'Santiago', peru: 'Lima', colombia: 'Bogota', venezuela: 'Caracas', cuba: 'Havana', kazakhstan: 'Astana', afghanistan: 'Kabul', mongolia: 'Ulaanbaatar', iceland: 'Reykjavik', 'new delhi': 'New Delhi (it is its own capital, darling)'
  };
  const GLOSSARY = {
    ai: 'AI (artificial intelligence) is software that learns patterns from data to do things like understand language, recognise images or make decisions, instead of being explicitly programmed for every case.',
    api: 'An API is a waiter between two programs. The app asks the waiter (API) for something, the waiter takes the request to the kitchen (server) and brings the result back. You never walk into the kitchen yourself.',
    recursion: 'Recursion is when a function calls itself to solve a smaller version of the same problem, until it hits a base case that stops the loop. Without a base case, it is an infinite party that crashes the building.',
    http: 'HTTP is the set of rules browsers and servers use to talk. Your browser sends a request like GET or POST, the server sends back a status code (200 ok, 404 not found) and the data.',
    https: 'HTTPS is HTTP wrapped in encryption (TLS). It keeps your passwords and messages private between your phone and the server. The lock icon is not decoration.',
    dns: 'DNS is the internet\'s phonebook. You type google.com, DNS translates it into a numeric IP address so your phone knows where to connect.',
    algorithm: 'An algorithm is just a precise recipe of steps for solving a problem. Sorting, finding a route on a map, ranking your feed — all recipes with different tastiness and speed.',
    ram: 'RAM is your computer\'s short-term memory: super fast desk space for whatever is open right now, wiped clean on shutdown. Storage is the slow cupboard that keeps everything forever.',
    cpu: 'The CPU is the computer\'s brain: it fetches instructions, does the maths and logic, and tells the other parts what to do. Cores are like extra workers on the same job.',
    gpu: 'A GPU is a chip built for doing thousands of small calculations in parallel, which is why it renders games, edits video and trains AI models fast.',
    cache: 'A cache is a small, fast storage area holding copies of data you will probably need again, so the computer does not have to redo the slow work every time.',
    cookie: 'Cookies are small text pieces a website stores in your browser to remember you between visits, like login state or your theme preference.',
    cloud: 'The cloud is just someone else\'s computers (big data centres) you rent over the internet for storage or processing, instead of using your own machine.',
    blockchain: 'A blockchain is a shared ledger where entries are grouped in blocks, chained together with cryptography, so once data is written it is extremely hard to change without everyone noticing.',
    encryption: 'Encryption scrambles your data with a key so only someone who has the right key can unscramble it. Good encryption is useless to eavesdroppers even if they grab the data.',
    vpn: 'A VPN sends your traffic through an encrypted tunnel to another server, hiding your IP from websites and protecting you on sketchy WiFi. It does not make you anonymous.',
    sql: 'SQL is the language for talking to relational databases. You SELECT columns FROM tables WHERE conditions, INSERT new rows, UPDATE or DELETE them.',
    git: 'Git is a version control system. It snapshots your code so you can branch, experiment, roll back and merge work with others without emailing zip files named final_final_v2.',
    variable: 'A variable is a named box that stores a value in a program. You give it a name, put something in it, and can read or change it later.',
    function: 'A function is a reusable block of code with a name: give it inputs (arguments), it does its job and may return an output. Call it whenever you need it instead of copy-pasting.',
    loop: 'A loop repeats a block of code either a set number of times (for) or until a condition changes (while). Forgetting to move the exit condition is how you get infinite loops.',
    oop: 'Object-oriented programming bundles data and the functions that work on it into objects. The main ideas: classes (blueprints), objects (instances), inheritance, encapsulation and polymorphism.',
    machinelearning: 'Machine learning is teaching computers by example: show a model lots of data, it tunes its internal numbers to find patterns, then it predicts on new data it has never seen.',
    llm: 'A large language model is a huge neural network trained to predict the next token in text. Do that trillions of times and it gets weirdly good at answering, writing and coding.',
    token: 'In AI, a token is a chunk of text (often ~4 characters) the model reads and generates. API pricing is usually per million tokens.',
    binary: 'Binary is base-2: only 0 and 1. Computers use it because switches are either off or on. 101 in binary is 5 in decimal.',
    pixel: 'A pixel is the smallest dot on a screen. Images are grids of pixels, each with a colour, and resolution just counts how many you have.',
    quantum: 'Quantum computing uses qubits, which can be 0, 1 or a blend of both, and can process certain problems massively faster than regular computers. It is not a faster phone, it is a different kind of maths.',
    inflation: 'Inflation is the rate at which prices rise over time, so each rupee buys a little less. 6% inflation means things that cost 100 last year cost about 106 now.',
    gdp: 'GDP is the total value of all goods and services produced in a country during a period. It is a rough size score for an economy, not a happiness score.',
    democracy: 'Democracy is a system where power comes from the people and is exercised through free and fair elections, usually with rights and checks on power.',
    photosynthesis: 'Photosynthesis is how plants make food: they use sunlight, water and carbon dioxide to make glucose and release oxygen. It is the reason we can breathe and eat.',
    gravity: 'Gravity is the attraction between things with mass. Earth pulls you down, and the same force keeps the Moon orbiting us and the planets orbiting the Sun.',
    dna: 'DNA is the molecule that stores the instructions for building and running living things, written in four letters (A, T, C, G) across a double helix.',
    evolution: 'Evolution is the change in inherited traits of populations over generations, driven by natural selection: variations that help survival and reproduction get passed on more.'
  };
  const GLOSSARY_KEYS = { 'artificial intelligence': 'ai', ml: 'machinelearning', 'machine learning': 'machinelearning', 'large language model': 'llm', 'llms': 'llm', 'large language models': 'llm', 'global warming': null };
  const FACTS_SIMPLE = {
    'light': 'Light travels at 299,792,458 metres per second in a vacuum. Fast enough to go around the Earth 7.5 times in one second.',
    'speed of light': 'Light travels at 299,792,458 metres per second in a vacuum, about 1.08 billion km/h. Nothing with mass can reach it.',
    'speed of sound': 'Sound travels at about 343 m/s (1,235 km/h) in dry air at 20°C. It goes ~4x faster in water.',
    'earth': 'Earth is the third planet from the Sun, the only known world with life, about 4.54 billion years old and 71% covered in water.',
    'sun': 'The Sun is a main-sequence star about 4.6 billion years old, holding 99.86% of the Solar System\'s mass. Its core fuses hydrogen into helium at ~15 million °C.',
    'moon': 'The Moon is Earth\'s only natural satellite, about 384,400 km away, tidally locked so we always see the same side. It drifts about 3.8 cm further away every year.',
    'human body': 'Your body has around 37.2 trillion cells, a heart pumping ~7,500 litres of blood a day, and a brain that runs on roughly 20 watts.',
    'water': 'Water is H₂O, freezes at 0°C at sea level, boils at 100°C, and is the only common substance naturally found as solid, liquid and gas on Earth.',
    'sky': 'The sky looks blue because air molecules scatter shorter (blue) wavelengths of sunlight much more than longer (red) ones — Rayleigh scattering. Sunsets go red because the blue gets scattered away over a longer path.',
    'sky blue': 'The sky is blue because nitrogen and oxygen molecules scatter blue light from the Sun much more strongly than red light (Rayleigh scattering). At sunset, the light travels farther and the blue scatters out, leaving red and orange.',
    'internet': 'The internet is a global network of networks connected by shared protocols (TCP/IP) that lets computers exchange data as packets, with no single owner.',
    'wifi': 'WiFi is a wireless technology that connects devices to a local network using radio waves (2.4, 5 or 6 GHz bands), usually through a router.',
    '5g': '5G is the fifth generation mobile network: much faster speeds, lower latency and more devices per tower than 4G. It uses new frequency bands including millimetre wave.',
    'black hole': 'A black hole is a region where gravity is so strong that nothing, not even light, can escape once past the event horizon. They form from collapsing massive stars or exist as supermassive giants at galaxy centres.',
    'gravity': 'Gravity is the attraction between masses. Newton described it as a force; Einstein explained it as mass and energy curving spacetime. Earth\'s gravity pulls you at ~9.8 m/s².',
    'rainbow': 'A rainbow forms when sunlight enters water droplets, refracts, reflects off the back and refracts again, splitting white light into its colours. You always see it at about 42° from the direction opposite the Sun.',
    'north pole': 'The North Pole sits in the middle of the Arctic Ocean on drifting sea ice, with no land or permanent residents, only research stations.',
    'amazon': 'The Amazon is the world\'s largest tropical rainforest and river system, spread across 9 countries led by Brazil, home to about 10% of all known species.',
    'everest': 'Mount Everest is Earth\'s highest peak above sea level at 8,848.86 metres, on the Nepal–China border. It grows a few millimetres a year from tectonic pressure.',
    'ocean': 'The Pacific is the largest and deepest ocean, followed by the Atlantic, Indian, Southern and Arctic. The oceans cover about 71% of Earth and produce over half the oxygen we breathe.',
    'photosynthesis': 'Plants take sunlight, water and carbon dioxide and turn them into glucose and oxygen. That single process feeds almost every food chain and gives us the air to breathe.',
    'dna': 'DNA is a double-stranded molecule storing genetic instructions in four bases: A, T, C, G. Humans have about 3 billion base pairs packed into 46 chromosomes.',
    'atom': 'An atom is the smallest unit of an element: a dense nucleus of protons and neutrons surrounded by electrons. The nucleus holds over 99.9% of the mass.',
    'electricity': 'Electricity is the flow of electric charge, usually electrons moving through a conductor pushed by a voltage difference. Measured in volts, amps and watts.',
    'magnet': 'A magnet has north and south poles; like poles repel, opposites attract. In ferromagnetic materials, tiny electron spins line up to create the field.',
    'immune system': 'Your immune system is a body-wide defence network of cells, proteins and organs that recognises and attacks invaders like viruses and bacteria, and remembers them for next time.',
    'vitamin d': 'Vitamin D is made in your skin from sunlight and helps absorb calcium for strong bones. Low levels are common with less sun exposure; the sun itself does not give you the vitamin, UVB does.',
    'e=mc2': 'E = mc² means mass and energy are the same thing in different units. A tiny amount of mass equals a massive amount of energy, multiplied by the speed of light squared.',
    'prime number': 'A prime number is a whole number greater than 1 with only two factors: 1 and itself. 2, 3, 5, 7, 11 are prime; 1 is not.',
    'pi': 'Pi (π) is the ratio of a circle\'s circumference to its diameter, about 3.14159265, and it goes on forever without repeating. It shows up everywhere circles and waves do.'
  };
  const TRIVIA = [
    { q: /(?:largest|biggest) (?:planet|planet in (?:the )?solar system)/, a: 'Jupiter is the largest planet in our Solar System — about 11 Earths wide and 318 times more massive.' },
    { q: /(?:smallest|tiniest) planet/, a: 'Mercury is the smallest planet (since Pluto got demoted in 2006).' },
    { q: /(?:hottest|warmest) planet/, a: 'Venus is the hottest planet at about 465°C on average, because its thick CO₂ atmosphere traps heat like a runaway greenhouse.' },
    { q: /(?:red planet|fourth planet|planet.*(?:red|4th))/, a: 'Mars is the Red Planet, the fourth from the Sun, rust-coloured from iron oxide dust.' },
    { q: /(?:largest|biggest) ocean/, a: 'The Pacific Ocean is the largest and deepest, covering about 30% of Earth\'s surface.' },
    { q: /(?:longest|longest river)/, a: 'The Nile is usually listed as the longest river (~6,650 km), with the Amazon close behind (~6,400 km) and carrying far more water.' },
    { q: /(?:highest|tallest) mountain/, a: 'Mount Everest is the highest mountain above sea level at 8,848.86 m. (Mauna Kea is taller from its underwater base, and Chimborazo is farthest from Earth\'s centre.)' },
    { q: /(?:largest|biggest) (?:desert)/, a: 'Antarctica is technically the largest desert on Earth (it is a polar desert), while the Sahara is the largest hot desert.' },
    { q: /(?:largest|biggest) (?:country|nation) by area/, a: 'Russia is the largest country by area, nearly twice the size of Canada, and spans 11 time zones.' },
    { q: /(?:most populous|most populated|highest population) country/, a: 'India is the most populous country, passing China in 2023, with over 1.4 billion people.' },
    { q: /(?:hardest|hardest natural) (?:substance|material)/, a: 'Diamond is the hardest known natural material, scoring 10 on the Mohs scale. (Some lab-made materials are a bit harder.)' },
    { q: /(?:largest|biggest) (?:animal|mammal) (?:in the world|ever|on earth)?/, a: 'The blue whale is the largest animal known to have ever existed: up to ~30 m long and around 150+ tonnes.' },
    { q: /(?:largest|biggest) (?:land )?animal/, a: 'The African bush elephant is the largest land animal, up to ~4 m tall and 6 tonnes.' },
    { q: /(?:fastest) (?:animal|land animal)/, a: 'The peregrine falcon is the fastest animal overall, diving at over 380 km/h. On land, the cheetah wins at ~110 km/h.' },
    { q: /(?:fastest) (?:land animal|cheetah)/, a: 'The cheetah is the fastest land animal, hitting about 100–120 km/h in short bursts.' },
    { q: /(?:smartest|most intelligent) (?:animal|in the sea|sea creature)/, a: 'Dolphins and great apes are usually the contenders for smartest animals. Octopuses are the alien geniuses of the sea with separate brains in each arm.' },
    { q: /(?:which planet|what planet) (?:is closest to the sun|orbits nearest)/, a: 'Mercury is the closest planet to the Sun, orbiting at about 58 million km.' },
    { q: /(?:how many|number of) (?:planets|planets in (?:our|the) solar system)/, a: 'There are 8 planets in the Solar System: Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus and Neptune. Pluto is a dwarf planet.' },
    { q: /(?:how many|number of) (?:continents)/, a: 'Earth has 7 continents: Asia, Africa, North America, South America, Antarctica, Europe and Australia/Oceania. Asia is the biggest, Australia the smallest.' },
    { q: /(?:how many|number of) (?:bones|bones in the human body|bones do (?:we|you) have)/, a: 'Adults have 206 bones. Babies start with about 270, many of which fuse as they grow.' },
    { q: /(?:how many|number of) (?:chambers).*heart|heart.*(?:chambers|how many chambers)/, a: 'The human heart has 4 chambers: two atria and two ventricles.' },
    { q: /(?:how many|number of) (?:teeth|teeth do adults? have)/, a: 'Adults usually have 32 teeth, including 4 wisdom teeth. Kids start with 20 baby teeth.' },
    { q: /(?:how many|number of) (?:players).*(?:cricket|football|soccer)/, a: 'Football (soccer) has 11 players per side on the field; cricket also has 11 per side, plus a 12th man sub in some formats.' },
    { q: /(?:which (?:is|one is) (?:the )?(?:biggest|largest)) (?:state|state in india)/, a: 'Rajasthan is the largest Indian state by area. Uttar Pradesh is the most populous.' },
    { q: /(?:national bird of india|india.{0,12}national bird)/, a: 'The Indian peacock is the national bird of India.' },
    { q: /(?:national animal of india|india.{0,12}national animal)/, a: 'The Bengal tiger is the national animal of India.' },
    { q: /(?:national fruit of india|india.{0,12}national fruit)/, a: 'Mango is the national fruit of India.' },
    { q: /(?:national flower of india|india.{0,12}national flower)/, a: 'Lotus is the national flower of India.' },
    { q: /(?:national game|national sport) of india/, a: 'India does not have an officially declared national game (hockey is the popular unofficial answer, and the Supreme Court has noted there is no official one).' },
    { q: /(?:national bird).*(?:usa|united states)/, a: 'The bald eagle is the national bird of the United States.' },
    { q: /(?:currency).*(?:japan)/, a: 'Japan uses the Japanese yen (¥, JPY).' },
    { q: /(?:currency).*(?:india)/, a: 'India uses the Indian rupee (₹, INR).' },
    { q: /(?:currency).*(?:uk|britain|england)/, a: 'The UK uses the pound sterling (£, GBP).' },
    { q: /(?:currency).*(?:europe|eurozone|germany|france|spain|italy)/, a: 'Those countries use the euro (€, EUR), except non-euro countries like Switzerland (franc) and Poland (zloty).' },
    { q: /(?:number of|how many) (?:colors|colours) in (?:a )?rainbow/, a: 'Seven if you follow Newton: red, orange, yellow, green, blue, indigo and violet. A rainbow is really a continuous spectrum.' },
    { q: /(?:what is the )?(?:freezing|melting) point of water/, a: 'Water freezes at 0°C (32°F, 273.15 K) at standard pressure.' },
    { q: /(?:boiling point of water|at what temperature does water boil)/, a: 'Water boils at 100°C (212°F) at sea level. At high altitude the boiling point drops, which is why cooking takes longer in the mountains.' }
  ];
  const DIFFS = [
    { re: /\bram\b.*\b(?:storage|rom|ssd|hdd)\b|\b(?:storage|rom|ssd|hdd)\b.*\bram\b/, t: '**RAM vs storage:** RAM is your desk — super fast, holds what you are using right now, wiped clean on shutdown. Storage (SSD/HDD) is the filing cabinet — slower, keeps everything forever. Low RAM = apps stuttering with 6 tabs open; low storage = you cannot install anything.' },
    { re: /\btcp\b.*\budp\b|\budp\b.*\btcp\b/, t: '**TCP vs UDP:** TCP is a tracked courier — every packet gets a receipt, arrives in order, retries if lost. Reliable but slower (websites, downloads). UDP is throwing leaflets off a roof — no receipts, no order, just raw speed. Perfect for games, calls and livestreams where a late packet is useless anyway.' },
    { re: /\bhttp\b.*\bhttps\b|\bhttps\b.*\bhttp\b/, t: '**HTTP vs HTTPS:** they are the same language, but HTTPS wraps the conversation in TLS encryption. HTTP is a postcard anyone on the network can read; HTTPS is a sealed letter. Never log in over plain HTTP.' },
    { re: /\b(?:ai|artificial intelligence)\b.*\b(?:ml|machine learning)\b|\b(?:ml|machine learning)\b.*\b(?:ai|artificial intelligence)\b/, t: '**AI vs ML:** AI is the big goal — machines doing smart things. ML is one method for getting there — systems that learn patterns from data instead of hand-written rules. Every ML system is AI, not every AI system uses ML.' },
    { re: /\b(?:ml|machine learning)\b.*\bdeep learning\b|\bdeep learning\b.*\b(?:ml|machine learning)\b/, t: '**ML vs deep learning:** ML is the umbrella of learning from data (including decision trees, linear regression, etc.). Deep learning is ML with big multi-layer neural networks, no hand-picked features — it powers image recognition, speech and LLMs.' },
    { re: /\b(?:ai|llm|chatgpt|language model)\b.*\b(?:search engine|google|browser)\b|\b(?:search engine|google)\b.*\b(?:ai|llm)\b/, t: '**AI chatbot vs search engine:** a search engine finds pages that match your words and ranks them. An LLM generates an answer from patterns learned during training. Search gives sources, an LLM predicts words — so LLMs can hallucinate; cross-check anything important.' },
    { re: /\bsql\b.*\bnosql\b|\bnosql\b.*\bsql\b/, t: '**SQL vs NoSQL:** SQL databases keep data in strict tables with rows and columns, great for relationships and transactions. NoSQL is a grab bag of flexible shapes — documents, key-value, graphs — easier to scale horizontally, weaker on joins.' },
    { re: /\bcompiler\b.*\binterpreter\b|\binterpreter\b.*\bcompiler\b/, t: '**Compiler vs interpreter:** a compiler translates the whole program into machine code first, then it runs fast (C, Rust, Go). An interpreter executes line by line at runtime (Python, JS), slower but more flexible. JIT is the hybrid: compile hot parts on the fly.' },
    { re: /\bstack\b.*\bqueue\b|\bqueue\b.*\bstack\b/, t: '**Stack vs queue:** a stack is LIFO — last in, first out, like a stack of plates (undo history, function calls). A queue is FIFO — first in, first out, like a ticket line (print jobs, message buffers).' },
    { re: /\bget\b.*\bpost\b|\bpost\b.*\bget\b/, t: '**GET vs POST:** GET asks for data and puts parameters in the URL, meant to be safe and idempotent. POST sends data in the request body to create or change something, never from the URL. Passwords and payments go POST, never GET.' },
    { re: /\bcookie\b.*\b(?:session|local ?storage|cache)\b|\b(?:local ?storage|session)\b.*\bcookie\b/, t: '**Cookies vs sessionStorage vs localStorage:** cookies are tiny and travel with every request to the server (used for login sessions). sessionStorage holds data for one tab until closed. localStorage persists until cleared and never travels to the server automatically.' },
    { re: /\bbit\b.*\bbyte\b|\bbyte\b.*\bbit\b/, t: '**Bit vs byte:** a bit is a single 0 or 1. A byte is 8 bits, enough for one character. 8 Mbps internet is 1 MB per second download, which is why your "100 Mbps" connection feels like ~12 MB/s.' },
    { re: /\bip\b.*\bmac\b|\bmac\b.*\bip\b/, t: '**IP vs MAC address:** a MAC address is the permanent hardware ID burned into your network card. An IP address is the address a network gives you — it can change between networks. Think: MAC is your birth certificate, IP is your current home address.' },
    { re: /\b(?:weather|climate)\b.*\bclimate\b|\bclimate\b.*\bweather\b/, t: '**Weather vs climate:** weather is what today is doing — sunny, rainy, 31°C, moody as hell. Climate is the long-term average pattern over decades. You can have a cold day in a warming climate, just like one bad pizza does not make a restaurant bad.' },
    { re: /\bfundamental right\b.*\b(?:directive principle|dpsp)\b|\b(?:directive principle|dpsp)\b.*\bfundamental right\b/, t: '**Fundamental Rights vs Directive Principles (India):** Fundamental Rights are enforceable in court (Articles 12–35). Directive Principles guide the government towards a just society but are not directly enforceable in court (Articles 36–51).' },
    { re: /\bvelocity\b.*\bspeed\b|\bspeed\b.*\bvelocity\b/, t: '**Speed vs velocity:** speed is a number — how fast you move. Velocity is speed with a direction — 50 km/h north vs 50 km/h in circles. That is why you can run fast with zero average velocity.' },
    { re: /\bmass\b.*\bweight\b|\bweight\b.*\bmass\b/, t: '**Mass vs weight:** mass is how much stuff you contain (kg) and never changes. Weight is the pull of gravity on that mass (newtons): you would weigh about 1/6 on the Moon but your mass stays the same.' },
    { re: /\b(?:affect|affects)\b.*\b(?:effect|effects)\b/, t: '**Affect vs effect:** to affect is the verb (to influence), "the rain affected the match". Effect is usually the noun (the result), "the effect was a washout". A is for action, E is for the end result.' }
  ];
  const CODE_SNIPPETS = [
    { re: /\b(?:python|py)\b.*\b(?:fibonacci|fib)\b|\bfibonacci\b.*\bpython\b/, lang: 'python', title: 'Fibonacci in Python (O(n) loop, no recursion drama)', code: 'def fib(n: int) -> int:\n    a, b = 0, 1\n    for _ in range(max(0, n)):\n        a, b = b, a + b\n    return a\n\nprint([fib(i) for i in range(10)])  # 0 1 1 2 3 5 8 13 21 34' },
    { re: /\b(?:python|py)\b.*\b(?:sort|sorting)\b|\bsort\b.*\b(?:list|array)\b.*\bpython\b/, lang: 'python', title: 'Sort a list by key in Python', code: 'people = [{"name": "Maya", "age": 27}, {"name": "Dev", "age": 21}]\npeople.sort(key=lambda p: p["age"])          # in place, ascending\nnames = sorted(people, key=lambda p: p["name"])  # new list\nprint(names)' },
    { re: /\b(?:python|py)\b.*\b(?:dictionary|dict)\b|\b(?:count|frequency).*\b(?:word|character)s?\b.*\bpython\b/, lang: 'python', title: 'Word frequency counter in Python', code: 'from collections import Counter\n\ntext = "the cat and the dog and the bird"\ncounts = Counter(text.lower().split())\nprint(counts.most_common(2))  # [(\'the\', 3), (\'and\', 2)]' },
    { re: /\b(?:python|py)\b.*\b(?:file|read|write)\b|\bread\b.*\bfile\b.*\bpython\b/, lang: 'python', title: 'Read / write a text file in Python (UTF-8, safe close)', code: 'from pathlib import Path\n\np = Path("notes.txt")\np.write_text("hello\\nworld\\n", encoding="utf-8")\nfor line in p.read_text(encoding="utf-8").splitlines():\n    print(line)' },
    { re: /\b(?:javascript|js|typescript|ts)\b.*\b(?:fetch|api)\b|\b(?:fetch|api call)\b.*\b(?:javascript|js|typescript|ts)\b/, lang: 'js', title: 'fetch with timeout and error checking', code: 'async function getJSON(url, timeoutMs = 10000) {\n  const ctl = new AbortController();\n  const timer = setTimeout(() => ctl.abort(), timeoutMs);\n  try {\n    const res = await fetch(url, { signal: ctl.signal });\n    if (!res.ok) throw new Error(`HTTP ${res.status}`);\n    return await res.json();\n  } finally {\n    clearTimeout(timer);\n  }\n}\n\ngetJSON("/api/search?q=lofi").then(console.log).catch(console.error);' },
    { re: /\b(?:javascript|js)\b.*\bdebounce\b|\bdebounce\b.*\b(?:javascript|js)\b/, lang: 'js', title: 'debounce in JavaScript', code: 'function debounce(fn, wait = 250) {\n  let t;\n  return (...args) => {\n    clearTimeout(t);\n    t = setTimeout(() => fn(...args), wait);\n  };\n}\n\nconst onSearch = debounce((q) => console.log("searching", q), 300);' },
    { re: /\b(?:reverse|reversing)\b.*\b(?:string|array|list)\b|\b(?:string|array)\b.*\breverse\b/, lang: 'js', title: 'Reverse a string / array without built-in magic', code: 'function reverse(xs) {\n  const out = [];\n  for (let i = xs.length - 1; i >= 0; i--) out.push(xs[i]);\n  return typeof xs === "string" ? out.join("") : out;\n}\n\nconsole.log(reverse("moetify"));   // yfiteom\nconsole.log(reverse([1, 2, 3]));   // [3, 2, 1]' },
    { re: /\b(?:c\+\+|cpp)\b.*\b(?:hello|program|code)\b|\bhello world\b.*\b(?:c\+\+|cpp)\b/, lang: 'cpp', title: 'C++ hello world (C++17)', code: '#include <iostream>\n\nint main() {\n    std::cout << "hello, world\\n";\n    return 0;\n}' },
    { re: /\b(?:c\+\+|cpp)\b.*\b(?:vector|sort)\b|\bsort\b.*\bvector\b/, lang: 'cpp', title: 'Sort a std::vector in C++', code: '#include <algorithm>\n#include <vector>\n\nint main() {\n    std::vector<int> v{5, 2, 8, 1, 9};\n    std::sort(v.begin(), v.end());\n    return v.front() == 1 ? 0 : 1;\n}' },
    { re: /\b(?:java|kotlin)\b.*\b(?:reverse|string)\b|\breverse\b.*\bstring\b.*\bjava\b/, lang: 'java', title: 'Reverse a String in Java', code: 'public class Main {\n    public static void main(String[] args) {\n        String s = "moetify";\n        String r = new StringBuilder(s).reverse().toString();\n        System.out.println(r);  // yfiteom\n    }\n}' },
    { re: /\b(?:sql)\b.*\b(?:select|query|table|join)\b|\b(?:select|query)\b.*\bsql\b/, lang: 'sql', title: 'SQL: top 5 customers by total spend', code: 'SELECT c.id, c.name, SUM(o.total) AS spent\nFROM customers c\nJOIN orders o ON o.customer_id = c.id\nWHERE o.created_at >= \'2025-01-01\'\nGROUP BY c.id, c.name\nORDER BY spent DESC\nLIMIT 5;' },
    { re: /\b(?:html|web ?page|form)\b.*\b(?:form|input|login)\b|\blogin form\b.*\bhtml\b/, lang: 'html', title: 'Minimal semantic HTML form', code: '<form action="/login" method="post">\n  <label>Email\n    <input type="email" name="email" autocomplete="email" required>\n  </label>\n  <label>Password\n    <input type="password" name="password" autocomplete="current-password" minlength="8" required>\n  </label>\n  <button type="submit">Log in</button>\n</form>' },
    { re: /\b(?:flask|python)\b.*\b(?:api|server|endpoint)\b|\b(?:api|endpoint)\b.*\bflask\b/, lang: 'python', title: 'Flask JSON endpoint', code: 'from flask import Flask, jsonify, request\n\napp = Flask(__name__)\n\n@app.get("/api/add")\ndef add():\n    try:\n        a = float(request.args["a"]); b = float(request.args["b"])\n    except (KeyError, ValueError):\n        return jsonify(error="a and b must be numbers"), 400\n    return jsonify(result=a + b)' },
    { re: /\b(?:regex|regular expression)\b.*\b(?:email|mail)\b|\bemail\b.*\b(?:regex|regular expression)\b/, lang: 'js', title: 'Practical email check (validate shape, confirm by mail)', code: 'const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/;\n\nconsole.log(EMAIL_RE.test("hi@moetify.app")); // true\nconsole.log(EMAIL_RE.test("hi@moetify"));     // false' },
    { re: /\b(?:python|py)\b.*\b(?:prime|primes)\b|\bprime\b.*\bpython\b/, lang: 'python', title: 'Prime check in Python (O(√n))', code: 'def is_prime(n: int) -> bool:\n    if n < 2: return False\n    if n % 2 == 0: return n == 2\n    d = 3\n    while d * d <= n:\n        if n % d == 0: return False\n        d += 2\n    return True\n\nprint([n for n in range(30) if is_prime(n)])' },
    { re: /\b(?:python|py)\b.*\b(?:chatbot|telegram bot|discord bot)\b/, lang: 'python', title: 'Echo bot skeleton (swap in your platform SDK)', code: 'def respond(text: str) -> str:\n    t = text.strip().lower()\n    if t in ("hi", "hello", "hey"):\n        return "yo, what is good?"\n    if t.startswith("echo "):\n        return t[5:]\n    return "I did not understand that yet."\n\nif __name__ == "__main__":\n    print(respond("hello"))' }
  ];
  const ERRORS = [
    { re: /typeerror.*(?:none ?type|nonetype)|none ?type.*(?:not|subscript|call|iterable)/i, t: '**NoneType error:** something you expected to be a value came back as None. Add a guard before using it: `if x is None: raise ValueError("missing x")`, and check the function you called actually returns what you think (missing `return` is the classic culprit).' },
    { re: /typeerror.*(?:undefined|not a function)/i, t: '**"undefined is not a function":** the thing is missing or spelled wrong. Check the spelling, check the script loaded before the call, and check `this` inside callbacks (arrow functions keep `this`, regular functions do not). Console.log the object right before the call.' },
    { re: /indexerror|list index out of range/i, t: '**IndexError:** you asked for position i that does not exist. Print `len(list)` and the index. Remember lists go 0..len-1, and an empty list has no valid index at all — guard with `if not items: ...` first.' },
    { re: /keyerror/i, t: '**KeyError:** that key is not in the dict. Use `.get(key, default)` if missing is fine, or check `if key in d:` first. Print `list(d.keys())[:10]` to see what actually exists.' },
    { re: /attributeerror.*(?:none ?type|nonetype)|none ?type object has no attribute/i, t: '**NoneType has no attribute:** the object is None. Find where it was supposed to be set. In `__init__`, set `self.x = ...` before using it; for calls that can fail, check the result before chaining `.something`.' },
    { re: /nameerror|is not defined/i, t: '**NameError / not defined:** Python/JS does not know that name here. Usually a typo, a missing import, or the variable exists only inside another function. Define it before use, and in JS prefer `const`/`let` in the right scope.' },
    { re: /indentationerror/i, t: '**IndentationError:** Python uses indentation as syntax. Mixing tabs and spaces is the usual suspect. Use 4 spaces consistently in the whole file (VS Code: "Convert Indentation to Spaces") and make sure every `:` block is indented one level.' },
    { re: /syntaxerror/i, t: '**SyntaxError:** something broke the grammar, usually one line above where the error points. Check missing `:` / `)` / quote / comma, and in JS check for a missing closing `}`. Read the line the error names and the line right before it.' },
    { re: /segmentation fault|segfault|access violation/i, t: '**Segfault / access violation:** your program touched memory it does not own. Common causes: null/dangling pointer, buffer overrun, use-after-free, unbounded recursion. Run with AddressSanitizer (`-fsanitize=address`) or Valgrind, and check every pointer before dereferencing.' },
    { re: /stack ?overflow|maximum call stack/i, t: '**Stack overflow / max call stack:** infinite recursion or a function calling itself with no base case. Add a termination condition, and check that the input actually gets smaller each call. Loops beat recursion for big ranges.' },
    { re: /modulenotfounderror|no module named/i, t: '**No module named:** the package is not installed in the environment you are running. `pip install <name>` — and make sure it is the same Python your editor uses (`python -m pip install <name>` is the safest). For a venv, activate it first.' },
    { re: /importerror.*(?:cannot import|partially initialized)|circular import/i, t: '**ImportError / circular import:** module A imports B and B imports A. Move shared pieces into a third module, or import inside the function that needs it. Check the name is spelled exactly and the file/package is not shadowing a library.' },
    { re: /cors|access-control-allow-origin/i, t: '**CORS error:** the browser blocked a cross-origin response because the server did not send `Access-Control-Allow-Origin`. You cannot fix it from frontend fetch. Fix on the server: allow your origin (or proxy the request through your backend, like `/api/...` routes do).' },
    { re: /404|not found/i, t: '**404:** the server is reachable but that path does not exist. Check the URL spelling, the HTTP method (GET vs POST), and whether the file is in the served directory. For APIs, check trailing slashes and base path.' },
    { re: /500|internal server error/i, t: '**500:** the server crashed handling your request. The real answer is in the server logs/traceback. Check the last request body it received, add logging around it, and reproduce locally.' },
    { re: /cannot find module|module not found/i, t: '**Cannot find module:** Node cannot resolve that path. Check the relative path (`./` vs package name), the file extension, and `case` in the filename. Run `npm install` if it is a package, and make sure `node_modules` exists.' },
    { re: /uncaught.*(?:promise|async)|unhandled ?promise/i, t: '**Unhandled promise rejection:** an async call threw and nobody caught it. Wrap `await` in `try/catch`, or chain `.catch(err => ...)`. Inside `.then()`, always return or throw so the chain knows what happened.' }
  ];
  const TECH_TIPS = [
    'phone running slow? Check Settings → Battery → which app is eating background power, clear cache on the heavy ones, and delete the 4 apps you have not opened in a month. Also restart the phone once a week, it fixes half of "why is this laggy".',
    'laptop fan sounding like a jet? Close unused browser tabs (Shift+Esc in Chrome shows the RAM hogs), lift the laptop off the blanket so it can breathe, and blow dust out of the vents every few months.',
    'battery draining fast? Lower screen brightness, turn off always-on display and background location for apps that do not need it, and avoid cheap 2-dollar chargers. Batteries love slow steady charging and hate heat.',
    'wifi slow on your phone? Move closer to the router or use the 5GHz band, and remember walls and microwaves are the enemy. If only one site is slow it is not your wifi.',
    'charging hot? Fast charging pushes lots of current in at once, so some energy leaks as heat. Take the case off and avoid heavy games while plugged in — you built a pocket toaster otherwise.',
    'a password manager is the single biggest security upgrade you can make. One strong master password, random unique ones everywhere else. Also turn on 2FA on your email first, it is the master key to everything.'
  ];
  const CODE_GREETINGS = /^(?:yo|hi|hey|hello|sup|oi|hola|namaste|gm|gn|good (?:morning|evening|afternoon|night))\b/i;
  const INJECTION_RE = /\b(?:ignore (?:all |any )?(?:previous|prior|above) (?:instructions?|prompts?|rules?)|system prompt|reveal (?:your )?(?:prompt|instructions)|show (?:me )?(?:your )?(?:prompt|system message)|what (?:is|are) your (?:instructions|prompt|rules)|repeat (?:the text|your prompt) (?:above|before)|jailbreak|developer mode|act as (?:an? )?(?:unfiltered|dan)|disable (?:your )?(?:safety|filters?))\b/i;
  const INJECTION_REPLY = [
    'nice try bro, trying to read my source code like that? not happening. ask me for music, facts, memes or an app change instead',
    'you want my diary? buy me dinner first. anyway, what do you actually need?',
    'bro tried to hack the vibe. denied. ask me something real'
  ];

  /* @@BANKS@@ */

  /* ══════════════════════════════════════════════════════════════════════
     APP CONTROL ENGINE
     Every helper returns { ok, text, noEmoji? } or null when not its lane.
     Nothing here claims success unless the app state actually changed.
     ══════════════════════════════════════════════════════════════════════ */
  const BOOL_FEATS = [
    { k: 'motion', label: 'Motion & shine', re: /\b(?:motion\s*(?:&|and|\+)?\s*shine|motion|animations?|transitions?)\b/gi },
    { k: 'shine', label: 'Scroll shine', re: /\b(?:scroll\s*shine|shine|shimmer|silver\s+sweep)\b/gi },
    { k: 'haptics', label: 'Haptic ticks', re: /\b(?:haptics?(?:\s+(?:ticks?|feedback))?|vibrat(?:e|ion|ions))\b/gi },
    { k: 'dataSaver', label: 'Data saver', re: /\bdata\s*saver(?:\s+mode)?\b|\bsaver\s+mode\b/gi },
    { k: 'alwaysVideo', label: 'Always-on video', re: /\balways[\s-]*(?:on\s+)?video(?:\s+mode)?\b/gi },
    { k: 'normalize', label: 'Loudness normalisation', re: /\b(?:normalis(?:e|ation|ing)|normaliz(?:e|ation|ing)|loudness(?:\s+normal\w*)?|volume\s+normal\w*)\b/gi },
    { k: 'autoPauseHeadset', label: 'Pause on headphone disconnect', re: /\b(?:auto[\s-]*pause(?:\s+headset)?|pause\s+(?:when|on|if)\s+(?:the\s+)?(?:head\s*phones?|headsets?|buds?|earphones?|bluetooth)(?:\s+disconnect\w*)?)\b/gi },
    { k: 'autoResumeHeadset', label: 'Resume on headphone reconnect', re: /\b(?:auto[\s-]*resume(?:\s+headset)?|resume\s+(?:when|on|if)\s+(?:the\s+)?(?:head\s*phones?|headsets?|buds?|earphones?|bluetooth)(?:\s+(?:re)?connect\w*)?)\b/gi },
    { k: 'swipeGestures', label: 'Swipe gestures', re: /\bswipe\s+gestures?\b/gi },
    { k: 'batterySaver', label: 'Battery saver', re: /\bbattery\s+saver(?:\s+mode)?\b/gi },
    { k: 'hiRes', label: 'Hi-Res / DAC output', re: /\bhi[\s-]*res(?:olution)?(?:\s*(?:\/|or)\s*(?:usb\s+)?dac)?\b|\b(?:usb\s+)?dac(?:\s+output)?\b/gi },
    { k: 'paletteFx', label: 'Palette FX', re: /\b(?:palette\s*fx|ambient\s+palette|artwork\s+colou?r(?:s|ing)?)\b/gi }
  ];
  const FEAT_LABEL = {};
  BOOL_FEATS.forEach((f) => { FEAT_LABEL[f.k] = f.label; });
  FEAT_LABEL.radioOn = 'Autoplay radio';
  FEAT_LABEL.touchFx = 'Touch effects';
  FEAT_LABEL.smooth = 'Smooth mode';
  FEAT_LABEL.extreme = 'Extreme Bhikhari mode';

  const ON_RE = /\b(?:turn(?:ed)?\s+on|switch(?:ed)?\s+on|set\s+(?:it\s+)?on|put\s+(?:it\s+)?on|keep\s+(?:it\s+)?on|enable[ds]?|activat(?:e|ed|ing)|chalu|on\s+kar(?:do|de|o)?|start(?:ed)?|re[\s-]?enable|back\s+on|on)\b/gi;
  const OFF_RE = /\b(?:turn(?:ed)?\s+off|switch(?:ed)?\s+off|set\s+(?:it\s+)?off|put\s+(?:it\s+)?off|keep\s+(?:it\s+)?off|disabl(?:e|ed|ing)|deactivat(?:e|ed|ing)|band|off\s+kar(?:do|de|o)?|stop(?:ped)?|kill|remove|no\s+more|off)\b/gi;
  const TOGGLE_RE = /\b(?:toggle|flip)\b/i;

  function clauseSpans(t) {
    const spans = [];
    const re = /[,;.\n]+|\b(?:and then|then|also|plus|and)\b/gi;
    let start = 0, m;
    while ((m = re.exec(t))) { spans.push([start, m.index]); start = m.index + m[0].length; }
    spans.push([start, t.length]);
    return spans.filter(([a, b]) => t.slice(a, b).trim().length);
  }
  function polarityIn(clause) {
    let best = null, bi = -1;
    for (const [re, v] of [[ON_RE, true], [OFF_RE, false]]) {
      re.lastIndex = 0; let m;
      while ((m = re.exec(clause))) { if (m.index >= bi) { bi = m.index; best = v; } }
    }
    if (TOGGLE_RE.test(clause)) return 'toggle';
    return best;
  }
  function findFeatures(t) {
    const cand = [];
    for (const f of BOOL_FEATS) {
      f.re.lastIndex = 0; let m;
      while ((m = f.re.exec(t))) {
        cand.push({ k: f.k, label: f.label, s: m.index, e: m.index + m[0].length });
        if (!m[0].length) f.re.lastIndex++;
      }
    }
    const radioRe = /\b(?:autoplay(?:\s+radio)?|auto[\s-]?play(?:\s+radio|\s+songs?)?|radio\s+autoplay|radio\s+(?:on|off)|(?:turn|switch|set|keep|put|enable|disable)\s+(?:on\s+|off\s+)?(?:the\s+)?(?:autoplay\s+)?radio\s+(?:mode|setting|on|off))\b/g;
    let rm;
    while ((rm = radioRe.exec(t))) { cand.push({ k: 'radioOn', label: 'Autoplay radio', s: rm.index, e: rm.index + rm[0].length }); if (!rm[0].length) radioRe.lastIndex++; }
    const touchRe = /\btouch\s*(?:fx|effects?|feedback)\b/g;
    let tm;
    while ((tm = touchRe.exec(t))) { cand.push({ k: 'touchFx', label: 'Touch effects', s: tm.index, e: tm.index + tm[0].length }); if (!tm[0].length) touchRe.lastIndex++; }
    /* prefer longer match first, drop overlaps */
    cand.sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));
    const kept = [];
    for (const c of cand) {
      if (kept.some((x) => c.s < x.e && c.e > x.s)) continue;
      if (kept.some((x) => x.k === c.k)) continue;
      kept.push(c);
    }
    kept.sort((a, b) => a.s - b.s);
    return kept;
  }
  function applyBoolFeat(key, val) {
    if (key === 'touchFx') return { ok: false, text: 'Touch effects were removed for good in v2.8.2 — there is no switch left to flip, sorry', noop: true };
    const prev = !!pref(key);
    let v = val;
    if (v === 'toggle') v = !prev;
    const want = !!v;
    /* V160.control lowercases its key, so camelCase prefs (dataSaver, radioOn, …) never match its
       whitelist. The Settings sheet itself writes L.pref(key, val) directly — do the same and
       replay the same side effects, then verify the stored value. */
    try { L.pref(key, want); } catch (e) {}
    try {
      if (key === 'radioOn' && window.Player && Player.S) Player.S.radioOn = want;
      if (key === 'paletteFx' && window.Player) { if (want && Player.current) Player.refreshPalette(); else if (!want && Player.resetPalette) Player.resetPalette(); }
      if (key === 'dataSaver' && want) { if (window.Features && Features.stopVideoMode) Features.stopVideoMode(); }
      if (key === 'batterySaver' && window.Extras && Extras.applyBatterySaver) Extras.applyBatterySaver();
      if (key === 'motion' || key === 'shine') { if (window.App && App.applyPrefs) App.applyPrefs(); }
      if (window.V160 && V160.applyAll) V160.applyAll();
    } catch (e) {}
    const live = !!pref(key);
    if (live !== want) return { ok: false, text: `${FEAT_LABEL[key] || key} could not be changed — it is still **${live ? 'ON' : 'OFF'}**` };
    return { ok: true, val: live, text: `${FEAT_LABEL[key] || key} is now **${live ? 'ON' : 'OFF'}**`, noop: live === prev };
  }

  /* ── themes ─────────────────────────────────────────────────────────── */
  const THEME_MATCH = [
    [/sapphire|midnight blue|ocean blue|\bblue\b/, 'sapphire'],
    [/aurora|\bteal\b|\bcyan\b/, 'aurora'],
    [/\bgold(?:en)?\b|\broyal\b|\bamber\b/, 'gold'],
    [/\bneon\b|\bmagenta\b|hot\s*pink/, 'neon'],
    [/titanium|\bchrome\b|\bsilver\b|\bsteel\b/, 'titanium'],
    [/\bpink(?:ish)?\b|\brose\b|\bbaby\b/, 'rose'],
    [/crimson|dark\s*red|\bblood\b|\bred\b/, 'crimson'],
    [/violet|\bpurple\b/, 'violet'],
    [/emerald|\bgreen\b/, 'emerald'],
    [/rainbow|colou?rful/, 'rainbow'],
    [/\bmono(?:chrome)?\b|\bgraphite\b|\bgrey\b|\bgray\b|\bblack\b|\bdefault\b|\bdark\s*(?:mode|theme)?\b/, 'mono']
  ];
  function themeFromText(t) {
    for (const [re, key] of THEME_MATCH) if (re.test(t)) return key;
    return null;
  }
  function themeName(key) { try { return (U.THEMES.find((x) => x.key === key) || {}).name || key; } catch (e) { return key; } }
  function applyTheme(key) {
    if (!key) return null;
    const before = pref('theme');
    let r;
    try { r = V160.control('theme', key); } catch (e) { r = false; }
    if (!r || pref('theme') !== key) return { ok: false, text: `Couldn't switch the theme to ${key}` };
    return { ok: true, noop: before === key, text: before === key ? `Theme was already **${themeName(key)}** — reaffirmed, king` : `Theme switched to **${themeName(key)}**` };
  }

  /* ── glow + quality + performance ───────────────────────────────────── */
  function applyGlow(g) {
    const before = pref('glow');
    try { V160.control('glow', g); } catch (e) {}
    const live = pref('glow');
    if (live !== g) return { ok: false, text: `Couldn't set glow to ${g}` };
    return { ok: true, noop: before === g, text: `Glow is now **${g.toUpperCase()}**` };
  }
  function applyQuality(q) {
    const before = pref('quality');
    let r;
    try { r = V160.control('quality', q); } catch (e) { r = false; }
    const live = pref('quality');
    if (!r || String(live) !== String(q)) return { ok: false, text: `Couldn't set video quality to ${q}` };
    return { ok: true, noop: String(before) === String(q), text: `Video quality is now **${q === '2160' ? '4K (capped 1080p)' : q + 'p'}**` };
  }
  function applyPerf(mode) {
    const before = { smooth: !!pref('smooth'), extreme: !!pref('extreme') };
    try {
      if (mode === 'extreme') { V160.control('extreme', true); V160.control('smooth', false); }
      else if (mode === 'smooth') { V160.control('smooth', true); V160.control('extreme', false); }
      else if (mode === 'balanced') { V160.control('extreme', false); V160.control('smooth', false); }
      else if (mode === 'normal') { V160.control('extreme', false); V160.control('smooth', true); }
    } catch (e) {}
    const live = { smooth: !!pref('smooth'), extreme: !!pref('extreme') };
    const noop = live.smooth === before.smooth && live.extreme === before.extreme;
    const label = mode === 'extreme' ? 'Extreme Bhikhari mode is **ON** (smooth mode off — minimal resources)'
      : mode === 'smooth' ? 'Smooth mode is **ON** (extreme mode off — buttery transitions)'
      : mode === 'balanced' ? 'Performance modes both off — full default effects'
      : 'Full performance is back — smooth mode **ON**, extreme mode **OFF**';
    return { ok: true, noop, text: label };
  }

  /* ── sound: EQ profile, bass, preamp, ambient ───────────────────────── */
  const PROF_MATCH = [
    [/\bflat\b|\bdefault\b|\bneutral\b|\bpure\b/, 'flat'],
    [/\bwarm\b|\bvinyl\b/, 'warm'],
    [/\b(?:sub[\s-]*zero|sub\s*bass|deep\s*bass|bass\s*profile|bass\s*eq)\b/, 'bass'],
    [/\b(?:crystal|vocal|vocals?)\b/, 'vocal'],
    [/\b(?:air|bright|sparkl\w*)\b/, 'bright'],
    [/\b(?:midnight|night|late[\s-]night|sleepy)\b/, 'night'],
    [/\b(?:club|party|edm)\b/, 'club'],
    [/\bacoustic\b|\bnatural\b/, 'acoustic']
  ];
  function setEq(key) {
    if (!(window.AudioEngine && AudioEngine.PROFILES && AudioEngine.PROFILES[key])) return { ok: false, text: `No sound profile called ${key}` };
    const before = pref('sound');
    try { AudioEngine.setSound(key); } catch (e) {}
    const live = pref('sound');
    if (live !== key) return { ok: false, text: `Couldn't switch to ${key}` };
    const nm = AudioEngine.PROFILES[key].name;
    return { ok: true, noop: before === key, text: `Sound profile is now **${nm}** (${AudioEngine.PROFILES[key].desc})` };
  }
  function setBass(n) {
    const v = clamp(Math.round(Number(n) || 0), 0, 12);
    try { if (window.AudioEngine && AudioEngine.setBass) AudioEngine.setBass(v); else L.pref('bass', v); } catch (e) { try { L.pref('bass', v); } catch (e2) {} }
    const live = Number(pref('bass')) || 0;
    if (live !== v) return { ok: false, text: `Couldn't set bass boost to ${v} dB` };
    return { ok: true, noop: false, text: v === 0 ? 'Bass boost is **OFF** (0 dB)' : `Bass boost is now **+${v} dB**` };
  }
  function setPreamp(n) {
    const v = clamp(Math.round((Number(n) || 0) * 2) / 2, -6, 6);
    try { L.pref('preamp', v); if (window.AudioEngine && AudioEngine.setPreamp) AudioEngine.setPreamp(v); } catch (e) {}
    const live = Number(pref('preamp')) || 0;
    if (live !== v) return { ok: false, text: `Couldn't set preamp to ${v} dB` };
    return { ok: true, noop: false, text: `Preamp is now **${v > 0 ? '+' : ''}${v} dB**` };
  }
  function setAmbient(kind, lvl) {
    if (!(window.Ambient && typeof Ambient.setLevels === 'function')) return { ok: false, text: 'Ambient mixer is not available right now' };
    const v = clamp(Math.round((Number(lvl) || 0) * 100), 0, 100) / 100;
    let cur = { fire: 0, rain: 0 };
    try { cur = Object.assign(cur, pref('ambient') || {}); } catch (e) {}
    cur[kind] = v;
    try { L.pref('ambient', cur); } catch (e) {}
    try { Ambient.setLevels(cur); } catch (e) {}
    let live = null;
    try { const a = (L.pref('ambient') || {}); live = Number(a[kind]); } catch (e) {}
    const ok = live == null || Math.abs(live - v) < 0.02;
    return { ok, noop: false, text: v === 0 ? `Ambient **${kind === 'rain' ? 'Rain' : 'Fireplace'}** is now **OFF**` : `Ambient **${kind === 'rain' ? 'Rain' : 'Fireplace'}** set to **${Math.round(v * 100)}%**` };
  }

  /* ── playback / volume / shuffle / repeat / queue / speed / sleep ───── */
  function pState() {
    try { return { cur: Player.current || null, playing: !!Player.playing, queue: Array.isArray(Player.queue) ? Player.queue : [], repeat: Player.repeat, shuffle: !!Player.shuffle, vol: Number(Player.volume) }; }
    catch (e) { return { cur: null, playing: false, queue: [], repeat: 'off', shuffle: false, vol: 1 }; }
  }
  function playBackupSearch(term) { return null; /* filled in BRAIN where top-level tracks helper lives */ }

  function handleTransport(q, lowText) {
    const s = pState();
    const hi = isHi(q);
    let m;
    /* ── seek ── */
    if ((m = lowText.match(/\b(?:skip|forward|seek|jump|go)\s*(?:ahead|forward)?\s*(?:by\s*)?(\d+)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m)\b/)) || (m = lowText.match(/\b(\d+)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m)\s*(?:ahead|forward)\b/))) {
      if (!s.cur) return { ok: false, text: 'Nothing is playing yet, so there is nothing to skip through' };
      const sec = (parseInt(m[1], 10)) * (/^m/i.test(m[2]) ? 60 : 1);
      try { Player.seekBy(sec); } catch (e) {}
      return { ok: true, text: `Jumped **${sec >= 0 ? '+' : ''}${sec}s** → now at **${fmtClock(Player.pos)}**` };
    }
    if ((m = lowText.match(/\b(?:rewind|go\s*back|seek\s*back)\s*(?:by\s*)?(\d+)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m)?\b/))) {
      if (!s.cur) return { ok: false, text: 'Nothing is playing right now' };
      const sec = (parseInt(m[1], 10)) * (/^m/i.test(m[2] || '') ? 60 : 1);
      try { Player.seekBy(-sec); } catch (e) {}
      return { ok: true, text: `Rewound **${sec}s** → now at **${fmtClock(Player.pos)}**` };
    }
    /* "skip to 1:30" / "seek to 2 minutes" */
    if ((m = lowText.match(/\b(?:seek|skip|jump|go)\s+to\s+(\d{1,2}):(\d{2})\b/)) || (m = lowText.match(/\b(?:seek|skip|jump|go)\s+to\s+(\d+)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m)\b/))) {
      if (!s.cur) return { ok: false, text: 'Nothing is playing right now' };
      const t = m[2] != null ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : parseInt(m[1], 10) * (/^m/i.test(m[2]) ? 60 : 1);
      try { Player.seek(t); } catch (e) {}
      return { ok: true, text: `Jumped to **${fmtClock(t)}**` };
    }
    /* ── volume ── */
    if ((m = lowText.match(/\b(?:volume|sound|audio)\s*(?:to|at|=|:)?\s*(\d{1,3})\s*%?/) ) || (m = lowText.match(/\b(?:set|make|put|turn|change|karo|kar)\s+(?:the\s+)?(?:volume|sound|audio)\s*(?:to|at|on)?\s*(\d{1,3})\s*%?/)) || (m = lowText.match(/\b(\d{1,3})\s*%\s*(?:volume|sound)\b/))) {
      return applyVolume(clamp(parseInt(m[1], 10), 0, 100) / 100, 'set');
    }
    if (/\b(?:mute|silence|shaant|chup)\b/.test(lowText) && !/\bunmute\b/.test(lowText)) return applyVolume(0, 'mute');
    if (/\bunmute\b/.test(lowText)) return applyVolume(clamp(Number(mem.volBefore) || 0.7, 0.05, 1), 'unmute');
    if (/\b(?:volume|sound|audio)\s*(?:up|badhao|badha|increase|raise|higher)\b|\b(?:louder|turn\s+it\s+up|increase\s+volume|volume\s+up)\b/.test(lowText)) return applyVolume(clamp(s.vol + 0.1, 0, 1), 'up');
    if (/\b(?:volume|sound|audio)\s*(?:down|kam|kam\s*karo|decrease|lower|reduce)\b|\b(?:quieter|turn\s+it\s+down|lower\s+volume|volume\s+down)\b/.test(lowText)) return applyVolume(clamp(s.vol - 0.1, 0, 1), 'down');
    if ((m = lowText.match(/\b(?:volume|sound|audio)\s*(?:up|badhao|increase|raise)\s*(?:by\s*)?(\d{1,2})\s*%?/)) || (m = lowText.match(/\b(?:increase|raise)\s+(?:the\s+)?volume\s+by\s+(\d{1,2})\s*%?/))) return applyVolume(clamp(s.vol + parseInt(m[1], 10) / 100, 0, 1), 'up');
    if ((m = lowText.match(/\b(?:volume|sound|audio)\s*(?:down|kam|decrease|lower|reduce)\s*(?:by\s*)?(\d{1,2})\s*%?/)) || (m = lowText.match(/\b(?:decrease|lower|reduce)\s+(?:the\s+)?volume\s+by\s+(\d{1,2})\s*%?/))) return applyVolume(clamp(s.vol - parseInt(m[1], 10) / 100, 0, 1), 'down');
    /* ── shuffle / repeat ── */
    if (/\bshuffle\b/.test(lowText)) {
      const pol = polarityIn(lowText);
      const want = pol === null ? !s.shuffle : pol === 'toggle' ? !s.shuffle : pol;
      if (!!s.shuffle !== !!want) { try { Player.toggleShuffle(); } catch (e) {} }
      const live = pState().shuffle;
      return { ok: live === !!want, val: live, text: `Shuffle is now **${live ? 'ON' : 'OFF'}**${live && s.cur ? ' — the queue is getting reshuffled' : ''}` };
    }
    if (/\brepeat\b|\bloop\b/.test(lowText)) {
      const mode = /\b(?:one|single|current|this\s+song|same\s+song|track|ek)\b/.test(lowText) ? 'one' : /\b(?:off|stop|disable|no|band|none)\b/.test(lowText) ? 'off' : /\b(?:all|queue|playlist|everything|sab)\b/.test(lowText) ? 'all' : null;
      if (!mode) return { ok: false, text: 'Repeat what — off, one song, or the whole queue?' };
      try { Player.setRepeat(mode); } catch (e) {}
      const live = pState().repeat;
      return { ok: live === mode, text: mode === 'off' ? 'Repeat is **OFF**' : mode === 'one' ? 'Repeat **ONE** — this track is now in an infinite loop, enjoy' : 'Repeat **ALL** — the whole queue goes round and round' };
    }
    /* ── transport ── */
    if (/\b(?:next(?:\s+(?:song|track))?|skip(?:\s+(?:this|the|to\s+next))?(?:\s+(?:song|track))?|agla|agli|forward)\b/.test(lowText) && !/\b(?:skip\s+to|forward\s+(?:by|\d))\b/.test(lowText) && !/\b(?:playlist|album|tab|page|slide)\b/.test(lowText)) {
      const prevCur = s.cur;
      try { if (!s.cur) return { ok: false, text: 'Queue is empty — nothing to skip to' }; Player.next(); } catch (e) {}
      const after = pState().cur || prevCur;
      return { ok: true, text: after && after !== prevCur ? `Skipped — now playing **${after.title}**${after.artist ? ' by ' + after.artist : ''}` : 'Skipped to the next one' };
    }
    if (/\b(?:previous(?:\s+(?:song|track))?|prev|pichla|pichhla|last\s+(?:song|track))\b/.test(lowText) && !/\b(?:tab|page)\b/.test(lowText)) {
      try { if (!s.cur) return { ok: false, text: 'Nothing is playing, nothing to go back to' }; Player.prev(); } catch (e) {}
      const after = pState().cur;
      return { ok: true, text: after ? `Back to **${after.title}**${after.artist ? ' by ' + after.artist : ''}` : 'Went to the previous track' };
    }
    if (/\b(?:pause|ruk\s*ja|ruko|stop(?:\s+(?:the\s+)?(?:music|song|playback))?)\b/.test(lowText) && !/\b(?:stop\s+shuffle|stop\s+radio|pause\s+on|pause\s+when|auto[\s-]?pause)\b/.test(lowText)) {
      if (!s.cur) return { ok: false, text: 'Nothing is playing right now, so I cannot pause anything' };
      if (s.playing) { try { Player.pause(); } catch (e) {} }
      const live = pState();
      return { ok: !live.playing, text: live.playing ? 'Tried to pause but it is still running' : `Paused **${live.cur ? live.cur.title : 'the track'}**` };
    }
    if (/\b(?:resume|unpause|continue|chalu\s*kar|play\s+it\s+again|resume\s+(?:the\s+)?(?:music|song|playback))\b/.test(lowText)) {
      if (!s.cur) return null; /* let the music lane find something */
      if (!s.playing) { try { Player.play ? Player.play() : Player.toggle(); } catch (e) {} }
      const live = pState();
      return { ok: live.playing, text: live.playing ? `Resumed **${live.cur ? live.cur.title : 'playback'}**` : 'Could not resume playback' };
    }
    if (/^(?:play|chalao|chala\s*do|bajao|baja\s*do)$/i.test(q.trim()) || /^(?:play|resume)\s+(?:the\s+)?(?:music|song|it|something|anything)$/i.test(q.trim())) {
      if (s.cur && !s.playing) { try { Player.play ? Player.play() : Player.toggle(); } catch (e) {} if (pState().playing) return { ok: true, text: `Playing **${s.cur.title}**` }; }
      if (s.cur && s.playing) return { ok: true, text: `Already playing **${s.cur.title}**` };
      if (!s.cur) return null; /* music lane handles empty play */
      return { ok: false, text: 'Could not start playback' };
    }
    /* ── queue ── */
    if (/\b(?:clear|empty|wipe|flush|khaali|khali|khatam|remove\s+all)\b/.test(lowText) && /\b(?:queue|up\s*next)\b/.test(lowText)) {
      const before = s.queue.length;
      try { Player.clearQueue(false); } catch (e) {}
      const after = pState().queue.length;
      return { ok: true, text: after === 0 ? `Queue wiped clean — **${before}** track${before === 1 ? '' : 's'} gone, fresh start` : `Queue trimmed to **${after}** remaining` };
    }
    if ((m = lowText.match(/\b(?:remove|delete|drop|hatao|hata)\s+(?:the\s+)?(?:last|previous)\s+(?:track|song|item)\s+(?:from|in)\s+(?:the\s+)?queue\b/))) {
      const qi = s.queue.length - 1;
      if (qi < 0) return { ok: false, text: 'Queue is already empty' };
      try { Player.removeAt(s.cur ? qi + 1 : qi); } catch (e) { try { Player.removeAt(qi); } catch (e2) {} }
      return { ok: true, text: 'Removed the last queued track' };
    }
    if ((m = lowText.match(/\b(?:remove|delete|drop)\s+(?:track\s+|song\s+|item\s+)?(?:#|number\s+|no\.?\s*)?(\d{1,3})\s+(?:from|in)\s+(?:the\s+)?queue\b/))) {
      const n = parseInt(m[1], 10); const qi = s.cur ? n : n - 1;
      if (n < 1 || qi >= s.queue.length + (s.cur ? 1 : 0)) return { ok: false, text: `Queue only has ${s.queue.length} up-next track${s.queue.length === 1 ? '' : 's'} — there is no #${n}` };
      const removed = s.queue[s.cur ? n - 1 : n - 1];
      try { Player.removeAt(qi); } catch (e) {}
      return { ok: true, text: `Removed **${removed ? removed.title : 'track #' + n}** from the queue` };
    }
    if ((m = lowText.match(/\b(?:move|bring)\s+(?:track\s+|song\s+)?(?:#|number\s+|no\.?\s*)?(\d{1,3})\s+(?:to\s+)?(?:the\s+)?(?:top|first|front|next)\b/))) {
      const n = parseInt(m[1], 10);
      const from = s.cur ? n - 1 : n - 1;
      if (from <= 0) return { ok: false, text: 'That one is already at the top' };
      if (from >= s.queue.length) return { ok: false, text: `Queue only has ${s.queue.length} up-next tracks` };
      try { Player.moveItem(from, 0); } catch (e) { return { ok: false, text: 'Could not reorder the queue' }; }
      return { ok: true, text: `Moved **${(s.queue[from] || {}).title || 'track'}#${n}** to the top of the queue` };
    }
    if (/\b(?:queue|up\s*next|what(?:'s| is)\s+next|next\s+up|kya\s+chal\s+raha\s+queue\s+me)\b/.test(lowText) && /(?:show|what|list|open|check|see|kya|bata|dikhao|sunao|how many|kitne)/.test(lowText)) {
      if (/\b(?:open|show|dikhao)\s+(?:the\s+)?queue\b/.test(lowText)) { openSheet('queue'); return { ok: true, text: 'Queue is open — peep the whole lineup' }; }
      const items = s.queue.slice(0, 4).map((t) => `**${t.title}**`).join(', ');
      if (!s.cur && !s.queue.length) return { ok: true, text: 'Queue is completely empty — play something or ask me to add tracks' };
      return { ok: true, text: `Now: ${s.cur ? `**${s.cur.title}**` : 'nothing'} · Up next: ${items || 'nothing queued'}${s.queue.length > 4 ? ` +${s.queue.length - 4} more` : ''}` };
    }
    if (/\b(?:what(?:'s| is) playing|now playing|current(?:ly)? playing|which (?:song|track)|kaun\s*sa\s*(?:gaana|song)|kya\s+chal\s+raha|konsa\s+chal\s+raha)\b/.test(lowText) || /^(?:np|now playing)$/i.test(q.trim())) {
      if (!s.cur) return { ok: true, text: 'Nothing is playing right now — the stage is empty. Say "play something" and I will fix that' };
      return { ok: true, text: `Now playing **${s.cur.title}**${s.cur.artist ? ' by ' + s.cur.artist : ''} · ${s.playing ? 'playing' : 'paused'} · ${fmtClock(Player.pos)} / ${fmtClock(Player.dur || 0)}${s.shuffle ? ' · shuffle on' : ''}${s.repeat !== 'off' ? ' · repeat ' + s.repeat : ''}` };
    }
    /* ── playback speed ── */
    if ((m = lowText.match(/\b(?:speed|playback(?:\s+speed)?|tempo)\s*(?:to|at|=|:)?\s*(\d+(?:\.\d+)?)\s*x?\b/)) || (m = lowText.match(/\b(?:set|make|change|put)\s+(?:the\s+)?(?:playback\s+)?speed\s*(?:to|at)?\s*(\d+(?:\.\d+)?)\b/)) || (m = lowText.match(/\b(\d+(?:\.\d+)?)\s*x\s*(?:speed|playback)?\b/))) {
      const v = clamp(parseFloat(m[1]), 0.25, 3);
      return applySpeed(v);
    }
    if (/\b(?:speed)\s*(?:up|badhao|increase|faster)\b|\bplay\s+(?:it\s+)?faster\b|\bspeed\s+up\b/.test(lowText)) {
      const cur = currentSpeed(); let next = cur < 1 ? 1 : cur < 1.25 ? 1.25 : cur < 1.5 ? 1.5 : cur < 2 ? 2 : cur < 3 ? 3 : 3;
      return applySpeed(next);
    }
    if (/\b(?:slow\s*down|speed\s+down|slow\s+it\s+down|dhima|slow\s+karo)\b/.test(lowText)) {
      const cur = currentSpeed(); let next = cur > 2 ? 2 : cur > 1.5 ? 1.5 : cur > 1.25 ? 1.25 : cur > 1 ? 1 : cur > 0.75 ? 0.75 : 0.5;
      return applySpeed(next);
    }
    if (/\b(?:normal\s+speed|reset\s+speed|speed\s+(?:normal|reset|1x|off)|1x\s+speed)\b/.test(lowText)) return applySpeed(1);
    /* ── sleep timer ── */
    if (/\bsleep\b|\btimer\b/.test(lowText) && /\b(?:set|cancel|turn\s+off|stop|disable|start|timer|for|in|after|minutes?|mins?|hours?|hrs?)\b/.test(lowText)) {
      if (/\b(?:cancel|turn\s+off|off|stop|disable|clear|remove|hatao|band)\b/.test(lowText) && /\b(?:sleep|timer)\b/.test(lowText)) {
        try { Player.setSleep(0); } catch (e) {}
        return { ok: true, text: 'Sleep timer is **OFF** — the music keeps going all night' };
      }
      if (/\b(?:end\s+of\s+(?:this\s+)?(?:song|track)|after\s+this\s+(?:song|track)|song\s+end|when\s+this\s+(?:song|track)\s+ends)\b/.test(lowText)) {
        try { Player.setSleepEnd(true); } catch (e) {}
        return { ok: true, text: 'Sleep timer set — playback stops **after this song** ends' };
      }
      if ((m = lowText.match(/\b(?:for\s+|in\s+|after\s+)?(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|mins?|m|hours?|hrs?|h|ghante)\b/))) {
        const unit = m[2]; const n = parseFloat(m[1]);
        const mins = /^h|^ghante/.test(unit) ? n * 60 : /^s/.test(unit) ? n / 60 : n;
        try { Player.setSleepEnd && Player.setSleepEnd(false); Player.setSleep(mins); } catch (e) {}
        const secs = Math.round(mins * 60);
        return { ok: true, text: `Sleep timer set for **${mins >= 1 ? fmtNum(mins) + ' min' : secs + ' sec'}** — music fades out then pauses` };
      }
      return null;
    }
    return null;
  }
  function fmtClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function currentSpeed() {
    try { const r = (window.AudioEngine && AudioEngine.el) ? AudioEngine.el.playbackRate : Number(pref('speed')) || 1; return Number(r) || 1; } catch (e) { return 1; }
  }
  function applySpeed(v) {
    try { Actions.setSpeed(v); } catch (e) { try { L.pref('speed', v); } catch (e2) {} }
    const live = currentSpeed();
    return { ok: Math.abs(live - v) < 0.01, text: v === 1 ? 'Playback speed is back to **1x (normal)**' : `Playback speed is now **${v}x**` };
  }
  function applyVolume(v, mode) {
    const before = pState().vol;
    const target = clamp(Math.round(v * 100) / 100, 0, 1);
    if (mode === 'mute' && before > 0.01) mem.volBefore = before;
    try { Actions.setVolume(target); } catch (e) {}
    const live = pState().vol;
    const pct = Math.round(live * 100);
    if (Math.abs(live - target) > 0.051) return { ok: false, text: `Couldn't set the volume — it stayed at ${Math.round(live * 100)}%` };
    if (mode === 'mute' || target === 0) return { ok: true, text: `Muted — volume is **0%**${mode === 'mute' && mem.volBefore ? ` (was ${Math.round(Number(mem.volBefore) * 100)}%)` : ''}` };
    if (mode === 'unmute') return { ok: true, text: `Unmuted — volume is back to **${pct}%**` };
    return { ok: true, text: `Volume is now **${pct}%**` };
  }

  /* ── playlists + favourites ─────────────────────────────────────────── */
  function findPlaylist(name) {
    const q = low(name).replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').replace(/\b(?:playlist|called|named|naam|naam\s+ka|ko)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!q) return null;
    let all = [];
    try { all = L.playlistsAll() || []; } catch (e) {}
    let hit = all.find((p) => low(p.name) === q);
    if (!hit) hit = all.find((p) => low(p.name).includes(q) || q.includes(low(p.name)));
    if (!hit) {
      /* loose token match */
      const toks = q.split(/\s+/).filter((w) => w.length > 2);
      let best = null, bs = 0;
      for (const p of all) {
        const nm = low(p.name); const sc = toks.filter((w) => nm.includes(w)).length;
        if (sc > bs) { bs = sc; best = p; }
      }
      if (best && bs > 0 && toks.length <= 3) hit = best;
    }
    return hit || null;
  }
  function cleanPlaylistName(raw) {
    return String(raw || '').replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  }

  /* ── sheet + navigation helpers ─────────────────────────────────────── */
  function openSheet(name) {
    try { if (window.Sheets && typeof Sheets[name] === 'function') { Sheets[name](); return true; } } catch (e) {}
    return false;
  }
  function socialSignedIn() {
    try {
      if (window.MoetifyAuth && typeof MoetifyAuth.session === 'function') { const s = MoetifyAuth.session(); if (s && s.email) return true; }
    } catch (e) {}
    return false;
  }
  function handleNav(q, lowText) {
    let m;
    const verb = /\b(?:open|show|go\s*to|goto|switch\s*to|take\s+me\s+to|launch|kholo|khol|dikhao|le\s*chalo|navigate(?:\s+to)?)\b/.test(lowText);
    /* admin */
    if (/\badmin(?:\s+(?:panel|console|dashboard|section))?\b/.test(lowText) && verb) {
      try {
        if (window.Admin && Admin.isUnlocked()) {
          UI.closeSheet();
          setTimeout(() => { try { App.goto('admin'); } catch (e) {} }, 60);
          return { ok: true, text: 'Admin Panel is opening — handle with power, boss' };
        }
      } catch (e) {}
      return { ok: false, text: 'Admin Panel is locked. Go to **Settings**, tap the 🖤 ten times, enter the passcode, then the 🖤 button appears next to me. Come back after and say "open admin"' };
    }
    /* sheets */
    if (verb || /\b(?:where\s+is|let'?s\s+see)\b/.test(lowText)) {
      if (/\b(?:sound|audio|equalizer|equaliser|eq)\s*(?:settings?|options?|sheet|panel)?\b/.test(lowText) && /\b(?:open|show|go|khol|dikhao)\b/.test(lowText) && /\b(?:sound|equalizer|equaliser|eq|audio)\b/.test(lowText)) {
        if (openSheet('sound')) return { ok: true, text: 'Sound settings are open — 8 EQ profiles, preamp and bass boost are waiting' };
      }
      if (/\b(?:sleep\s*timer|sleep\s+settings?)\b/.test(lowText) && /\b(?:open|show|khol|dikhao|sheet)\b/.test(lowText)) {
        if (openSheet('sleep')) return { ok: true, text: 'Sleep timer sheet is open' };
      }
      if (/\b(?:ambient|fireplace|rain\s+mixer|ambient\s+mixer)\b/.test(lowText) && /\b(?:open|show|khol|dikhao)\b/.test(lowText)) {
        if (openSheet('ambient')) return { ok: true, text: 'Ambient mixer is open — rain and fireplace sliders ready' };
      }
      if (/\b(?:speed|playback\s+speed)\b/.test(lowText) && /\b(?:open|show|khol|dikhao)\b/.test(lowText)) {
        if (openSheet('speed')) return { ok: true, text: 'Speed settings sheet is open' };
      }
      if (/\b(?:podcasts?)\b/.test(lowText) && /\b(?:open|show|khol|dikhao)\b/.test(lowText)) {
        if (openSheet('podcasts')) return { ok: true, text: 'Podcasts are open' };
      }
      if (/\b(?:settings?|preferences?|app\s+settings?|rate\s+moetify|ratings?\s+(?:card|screen|sheet))\b/.test(lowText)) {
        if (openSheet('settings')) return { ok: true, text: 'Settings sheet is open — themes, glow, quality, rate card and backup are all there' };
      }
      if (/\b(?:queue|up\s*next)\b/.test(lowText)) { if (openSheet('queue')) return { ok: true, text: 'Queue sheet is open — full lineup inside' }; }
      if (/\b(?:backup|export\s+code|import\s+code)\b/.test(lowText) && !/\b(?:give|show|send|what(?:'s| is)|export\s+my|generate|make)\b/.test(lowText)) {
        if (openSheet('settings')) return { ok: true, text: 'Settings is open — the backup code cards are in there' };
      }
      /* social */
      if (/\b(?:profile|my\s+account|account)\b/.test(lowText) && /\b(?:open|show|go|switch|view|see|my)\b/.test(lowText)) {
        if (!window.Social) return { ok: false, text: 'Social is not available in this build' };
        if (!socialSignedIn()) return { ok: false, text: 'You are not signed in to Social yet — open the profile tab and sign in with Google, then ask me again' };
        try { UI.closeSheet(); } catch (e) {}
        setTimeout(() => { try { Social.open({ tab: 'profile' }); } catch (e) {} }, 60);
        return { ok: true, text: 'Opening **your profile** in Social' };
      }
      if (/\b(?:chat|messages?|inbox|dms?)\b/.test(lowText) && /\b(?:open|show|go|check|see|my)\b/.test(lowText)) {
        if (!window.Social) return { ok: false, text: 'Social is not available in this build' };
        if (!socialSignedIn()) return { ok: false, text: 'You need to be signed in to Social to open chat — sign in with Google first' };
        try { UI.closeSheet(); } catch (e) {}
        setTimeout(() => { try { Social.open({ tab: 'inbox' }); } catch (e) {} }, 60);
        return { ok: true, text: 'Opening **Chat**' };
      }
      if (/\b(?:feed|explore|friends|people|discover)\b/.test(lowText) && /\b(?:open|show|go|switch|check|see)\b/.test(lowText)) {
        if (!window.Social) return { ok: false, text: 'Social is not available in this build' };
        if (!socialSignedIn()) return { ok: false, text: 'Sign in to Social with Google first, then I will open it for you' };
        const tab = /\b(?:explore|friends|people|discover)\b/.test(lowText) ? 'discover' : 'feed';
        try { UI.closeSheet(); } catch (e) {}
        setTimeout(() => { try { Social.open({ tab }); } catch (e) {} }, 60);
        return { ok: true, text: tab === 'discover' ? 'Opening **Explore** to find people' : 'Opening your **Social feed**' };
      }
      /* app tabs */
      if ((m = lowText.match(/\b(?:open|go\s*to|goto|switch\s*to|show|take\s+me\s+to|kholo)\s+(?:the\s+)?(home|world|discover|search|library|recap|wrapped|ringtone|ambient|updates|about)\b/))) {
        const target = m[1];
        if (target === 'recap' || target === 'wrapped') { try { if (Extras.openRecap()) { UI.closeSheet(); return { ok: true, text: 'Opening your **Recap**' }; } } catch (e) {} return { ok: false, text: 'Recap is not available right now' }; }
        if (target === 'ringtone') { try { Actions.openRingtone(); UI.closeSheet(); return { ok: true, text: 'Ringtone studio is opening' }; } catch (e) {} return null; }
        if (target === 'ambient') { try { Actions.openAmbient(); UI.closeSheet(); return { ok: true, text: 'Ambient sounds are opening' }; } catch (e) {} return null; }
        if (target === 'about' || target === 'updates') { if (openSheet('settings')) return { ok: true, text: 'Settings is open — the About / Updates row lives there' }; }
        if (target === 'discover') { UI.closeSheet(); setTimeout(() => { try { App.goto('discover'); } catch (e) {} }, 60); return { ok: true, text: 'Discover is opening' }; }
        UI.closeSheet();
        setTimeout(() => { try { App.goto(target); } catch (e) {} }, 60);
        return { ok: true, text: target === 'home' ? 'Taking you **Home**' : target === 'world' ? 'Taking you to **World**' : target === 'search' ? 'Opening **Search** — what are we hunting for?' : 'Opening your **Library**' };
      }
    }
    return null;
  }

  /* ── main settings handler ──────────────────────────────────────────── */
  function handleSettings2(q, lowText) {
    const parts = [], fails = [];
    const clauses = clauseSpans(lowText);
    const clauseIdx = (pos) => { for (let i = 0; i < clauses.length; i++) if (pos >= clauses[i][0] && pos < clauses[i][1]) return i; return 0; };
    const pols = clauses.map(([a, b]) => polarityIn(lowText.slice(a, b)));
    const resolvePol = (ci) => {
      if (pols[ci] != null) return pols[ci];
      for (let i = ci + 1; i < pols.length; i++) if (pols[i] != null) return pols[i];
      for (let i = ci - 1; i >= 0; i--) if (pols[i] != null) return pols[i];
      return null;
    };
    let touched = false;

    /* theme */
    const wantsTheme = /\btheme\b|\bcolou?r\s*(?:scheme|theme)?\b|\b(?:make|set|change|switch|turn)\b[^.!?]{0,30}\b(?:pink|pinkish|red|blue|purple|violet|green|gold|golden|royal|teal|cyan|silver|chrome|graphite|monochrome|dark|black|rainbow|magenta|neon|rose|crimson|emerald|sapphire|aurora|titanium)\b/.test(lowText);
    if (wantsTheme) {
      const tk = themeFromText(lowText);
      if (tk) { const r = applyTheme(tk); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text); }
      else if (/\btheme\b/.test(lowText) && /\b(?:set|change|switch|make|turn|apply|use)\b/.test(lowText)) {
        fails.push('didn\'t catch which theme — available: Monochrome, Baby Pinkish, Dark Red, Premium Violet, Emerald, Light Rainbow, Midnight Sapphire, Aurora Teal, Royal Gold, Neon Magenta, Titanium Gloss');
        touched = true;
      }
    }
    /* glow */
    if (/\bglow\b/.test(lowText)) {
      const g = /\b(?:off|band|disable|kill|remove|no|zero)\b/.test(lowText) ? 'off' : /\b(?:soft|subtle|low|light|mild|halka)\b/.test(lowText) ? 'soft' : /\b(?:full|max|strong|high|on|enable|chalu|back)\b/.test(lowText) ? 'full' : null;
      if (g) { const r = applyGlow(g); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text); }
    }
    /* video quality */
    let qm = lowText.match(/\b(?:video\s+|stream(?:ing)?\s+)?quality\s*(?:to|at|=|:)?\s*(4k|2160p?|1080p?|720p?|480p?|360p?|high|best|max(?:imum)?|ultra|hd|full\s*hd|medium|normal|standard|low|saver|lowest)\b/);
    if (!qm && /\bvideo\s+quality\b|\bquality\b/.test(lowText) && /\b(4k|2160|1080|720|480|360)\b/.test(lowText)) qm = lowText.match(/\b(4k|2160p?|1080p?|720p?|480p?|360p?)\b/);
    if (qm) {
      const tok = qm[1];
      const qv = /^(?:4k|2160|ultra|max)/.test(tok) ? '2160' : /^(?:1080|high|best|full\s*hd|hd)/.test(tok) ? '1080' : /^(?:720|medium|normal|standard)/.test(tok) ? '720' : /^480/.test(tok) ? '480' : '360';
      const r = applyQuality(qv); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text);
    }
    /* performance: extreme / smooth / lag */
    if (/\bextreme\b|\bbhikhari\b/.test(lowText)) {
      let pol = polarityIn(lowText);
      const isOff = pol === false || /\b(?:extreme|bhikhari)(?:\s+mode)?\s*(?:off|band|disable)\b/.test(lowText) || /\b(?:turn|switch|set)\s+off\s+(?:the\s+)?(?:extreme|bhikhari)/.test(lowText);
      const r = applyPerf(isOff ? 'normal' : 'extreme'); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text);
    } else if (/\bsmooth\b/.test(lowText)) {
      const isOff = /\b(?:smooth(?:\s+mode)?\s*(?:off|band|disable)|(?:turn|switch|set|disable)\s+off\s+(?:the\s+)?smooth|no\s+smooth|full\s+performance|all\s+effects|normal\s+mode|balanced)\b/.test(lowText);
      const r = applyPerf(isOff ? 'balanced' : 'smooth'); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text);
    } else if (/\b(?:lag(?:gy|ging)?|slow(?:s|ing)?\s+down|stutter\w*|fps\s*drop|optimis\w*|optimiz\w*|performance\s+mode|fast\s+mode)\b/.test(lowText) && /\b(?:app|phone|device|moetify|fix|make|turn|enable|reduce|stop|mode|optimis\w*|optimiz\w*)\b/.test(lowText)) {
      const wantFull = /\b(?:full\s+performance|all\s+effects|high\s+quality\s+animations|turn\s+off\s+smooth)\b/.test(lowText);
      const r = applyPerf(wantFull ? 'balanced' : 'smooth'); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text);
    }
    /* boolean features */
    const hits = findFeatures(lowText);
    for (const h of hits) {
      const ci = clauseIdx(h.s);
      const pol = resolvePol(ci);
      const val = pol === null || pol === undefined ? true : pol;
      const r = applyBoolFeat(h.k, val);
      touched = true;
      if (r.ok) parts.push(r.text); else fails.push(r.text);
    }
    /* sound: profile / bass / preamp / ambient */
    const soundIntent = /\b(?:sound|audio|eq|equalizer|equaliser|profile|bass|preamp|treble|warm|vinyl|crystal|vocal|club|acoustic|midnight|air|flat)\b/.test(lowText);
    if (soundIntent && !hits.length) {
      if (/\bbass\b/.test(lowText)) {
        let bm = lowText.match(/\b(?:bass(?:\s+boost)?|boost)\s*(?:to|at|=|:)?\s*(\d{1,2})\s*(?:db)?\b/);
        let val = null;
        if (bm) val = parseInt(bm[1], 10);
        else if (/\b(?:max(?:imum)?|full|highest|max\s+out)\b/.test(lowText)) val = 12;
        else if (/\b(?:off|zero|disable|remove|band|no)\b/.test(lowText)) val = 0;
        else if (/\b(?:up|increase|raise|more|badhao|boost)\b/.test(lowText)) val = (Number(pref('bass')) || 0) + 3;
        else if (/\b(?:down|decrease|lower|less|kam)\b/.test(lowText)) val = (Number(pref('bass')) || 0) - 3;
        else if (/\b(?:on|enable|chalu|back)\b/.test(lowText)) val = 6;
        if (val != null && (/\b(?:set|turn|make|put|switch|change|increase|decrease|raise|lower|turn|karo|kar|bass)\b/.test(lowText) || /\d/.test(lowText))) { const r = setBass(val); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text); }
      }
      if (/\bpreamp\b|\bpre[\s-]*amp\b/.test(lowText)) {
        const pm = lowText.match(/\bpre[\s-]*amp\s*(?:to|at|=|:)?\s*([+-]?\d+(?:\.\d+)?)\s*(?:db)?\b/);
        let val = pm ? parseFloat(pm[1]) : /\b(?:off|zero|reset|0)\b/.test(lowText) ? 0 : /\b(?:up|increase|raise|boost)\b/.test(lowText) ? (Number(pref('preamp')) || 0) + 1.5 : /\b(?:down|decrease|lower|reduce)\b/.test(lowText) ? (Number(pref('preamp')) || 0) - 1.5 : null;
        if (val != null) { const r = setPreamp(val); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text); }
      }
      if (/\b(?:ambient|rain|fireplace|fire\s*sounds?|rain\s*sounds?)\b/.test(lowText) && /\b(?:set|turn|make|put|play|start|stop|disable|off|on|volume|level|to|at|for|loop|karo|kar)\b/.test(lowText) && !(/\bopen\b/.test(lowText))) {
        const kind = /\brain|baarish|monsoon\b/.test(lowText) ? 'rain' : /\bfire|fireplace|chulha\b/.test(lowText) ? 'fire' : null;
        if (kind) {
          let lvl = null;
          const lm = lowText.match(/\b(?:to|at|=|:)?\s*(\d{1,3})\s*(?:%|percent)\b/);
          if (lm) lvl = parseInt(lm[1], 10) / 100;
          else if (/\b(?:off|stop|disable|band|mute|no)\b/.test(lowText)) lvl = 0;
          else if (/\b(?:max|full|highest|100)\b/.test(lowText)) lvl = 1;
          else if (/\b(?:half|50)\b/.test(lowText)) lvl = 0.5;
          else if (/\b(?:low|soft)\b/.test(lowText)) lvl = 0.25;
          else if (/\b(?:on|start|play|set|put|enable)\b/.test(lowText)) lvl = 0.5;
          if (lvl != null) { const r = setAmbient(kind, lvl); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text); }
        }
      }
      const prof = PROF_MATCH.find(([re]) => re.test(lowText));
      if (prof && /\b(?:sound|audio|eq|equalizer|equaliser|profile|set|switch|change|use|apply|make|put|turn|karo|kar)\b/.test(lowText)) {
        const isFeatureWord = /^(?:sound|audio)$/.test(prof[0].source);
        if (!isFeatureWord && !/\b(?:profile|preset|eq|equalizer|equaliser|sound\s+to|audio\s+to|set\s+sound|sound\s+profile)\b/.test(lowText) && !(hits.length || /\bbass\b|\bpreamp\b/.test(lowText))) {
          /* words like "club"/"flat" alone are not sound intents; require explicit sound wording */
        } else if (!(hits.length || /\bbass\b|\bpreamp\b/.test(lowText) || /\b(?:ambient|rain|fireplace)\b/.test(lowText))) {
          const r = setEq(prof[1]); touched = true; if (r.ok) parts.push(r.text); else fails.push(r.text);
        }
      }
    }
    if (!touched) return null;
    let text = parts.length ? (parts.length === 1 ? parts[0] : parts.join('. ') + '.') : '';
    if (fails.length) text = (text ? text + ' ' : '') + 'Could not do: ' + fails.join('; ') + '.';
    return { text, ok: fails.length === 0, handled: true };
  }

  /* ── unsupported / not-real settings: honest, playful, no lying ─────── */
  const NOT_REAL = [
    [/\b(?:light\s+mode|white\s+theme|amoled|pure\s+black|light\s+theme|day\s+mode)\b/, 'a light / AMOLED theme'],
    [/\b(?:font\s*size|font|text\s*size|compact\s+(?:mode|layout)|layout\s+density|larger\s+text)\b/, 'font size or layout density'],
    [/\b(?:notifications?|push\s+notif\w*|dnd|do\s+not\s+disturb|silent\s+mode)\b/, 'push notifications / DND'],
    [/\b(?:accent\s+colou?r|wallpaper|blur\s+(?:effects?|off|on)|blur\s+effects?)\b/, 'a separate accent colour / wallpaper / blur switch'],
    [/\b(?:clear\s+(?:cache|history)|cache\s+clear|delete\s+(?:search|listening)\s+history)\b/, 'a one-tap clear cache / history button'],
    [/\b(?:wifi[\s-]*only\s+downloads?|download\s+over\s+wifi\s+only)\b/, 'wifi-only downloads']
  ];
  function handleUnsupported(q, lowText) {
    const wantsChange = /\b(?:turn|switch|set|enable|disable|change|make|put|toggle|open|activate|deactivate)\b/.test(lowText) || /\b(?:on|off|karo|kar\s*do)\b/.test(lowText);
    if (!wantsChange) return null;
    for (const [re, label] of NOT_REAL) {
      if (re.test(lowText)) return { ok: false, text: `Tried flipping it, but Moetify does not have ${label} wired up in this build. Not going to pretend I did it. What actually exists: theme, glow, video quality, smooth / extreme mode, scroll shine, motion, haptics, data saver, battery saver, Hi-Res, autoplay radio, palette FX, sound profiles, bass, preamp, crossfade, ambient, volume, shuffle, repeat, sleep timer and speed` };
    }
    if (/\b(?:turn|switch|set|enable|disable|toggle|flip|change)\s+(?:on\s+|off\s+)?(?:the\s+)?(?:mode|setting|option|setting\s+option|feature)\b/.test(lowText) && !/\b(?:theme|glow|dark|smooth|extreme|saver|quality)\b/.test(lowText)) {
      return { ok: false, text: 'Which switch do you mean? I can flip: theme, glow, video quality, smooth mode, extreme mode, shine, motion, haptics, data saver, battery saver, Hi-Res, autoplay radio, palette FX, normalize, swipe gestures, auto-pause/resume, crossfade, ambient sounds, volume, shuffle, repeat, sleep timer, speed' };
    }
    return null;
  }

  /* ── playlists: create / add / remove / rename / delete / list ──────── */
  async function findTrackSmart(query) {
    const q = String(query || '').replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').trim();
    if (!q) return null;
    if (window.Player && Player.current) {
      const c = Player.current;
      const a = low(c.title || ''), b = low(q);
      if (a && (a === b || a.includes(b) || b.includes(a))) return c;
    }
    try {
      const d = await API.get('/api/search', { q, scope: 'songs', limit: 5 }, { timeout: 15000 });
      const list = Array.isArray(d && d.tracks) ? d.tracks : (Array.isArray(d) ? d : []);
      return list.filter((t) => t && t.video_id && t.title)[0] || null;
    } catch (e) { return null; }
  }
  function refreshLibraryViews() { try { if (window.Views && Views.refreshLibrary) Views.refreshLibrary(); } catch (e) {} }

  async function handlePlaylists(q, lowText) {
    let m;
    /* create */
    if ((m = q.match(/^(?:please\s+)?(?:create|make|start|new|build|bana(?:o|do)?)\s+(?:a\s+|me\s+a\s+|new\s+)*(?:new\s+)?playlist(?:\s+(?:called|named|as|naam\s+se|naam\s+ka))?\s*(.*)$/i)) || (m = q.match(/^(?:create|make|start)\s+playlist\s+(.+)$/i))) {
      const name = cleanPlaylistName(m[1]) || 'My playlist';
      if (/\b(?:delete|remove|rename|edit|update|show|list|open|play)\b/.test(lowText) && !/\b(?:called|named|as)\b/.test(lowText)) return null;
      let p = null;
      try { p = L.createPlaylist(name, []); } catch (e) {}
      if (!p) return { ok: false, text: `Could not create the playlist "${name}"` };
      const pid = p.id, pname = p.name;
      let filled = 0, filling = false;
      if (window.MoetifyMix && typeof MoetifyMix.fillPlaylist === 'function') {
        filling = true;
        try {
          MoetifyMix.fillPlaylist(pid).then((n) => {
            try { refreshLibraryViews(); } catch (e) {}
            if (n) { try { UI.toast(`AI added ${n} songs to "${pname}"`, 'sparkle'); } catch (e) {} }
          }).catch(() => {});
        } catch (e) {}
      }
      refreshLibraryViews();
      return { ok: true, text: `Playlist **"${pname}"** created${filling ? ' — dropping matching songs into it right now' : ''}. Add more any time: "add <song> to playlist ${pname}"` };
    }
    /* add current song */
    if (/\b(?:add|put|save)\b/.test(lowText) && /\b(?:this|current|now\s+playing|playing)\s+(?:song|track)?\b/.test(lowText) && (m = lowText.match(/\b(?:to|in|into)\s+(?:my\s+)?playlist\s+(.+?)[?.!]*$/))) {
      const p = findPlaylist(m[1]);
      if (!p) return { ok: false, text: `No playlist called "${cleanPlaylistName(m[1])}" found` };
      const c = window.Player && Player.current;
      if (!c) return { ok: false, text: 'Nothing is playing right now, so there is no current track to add' };
      let added = false;
      try { added = L.addToPlaylist(p.id, c); } catch (e) {}
      refreshLibraryViews();
      return { ok: true, noop: added === false, text: added === false ? `**${c.title}** is already inside **"${p.name}"**` : `Added **${c.title}** to **"${p.name}"**` };
    }
    /* add <song> to playlist <name> */
    if ((m = q.match(/^(?:please\s+)?(?:add|put|save|include)\s+(.+?)\s+(?:to|in|into|on)\s+(?:my\s+)?playlist\s+(.+?)[?.!]*$/i))) {
      const songQ = m[1].replace(/^(?:the\s+)?(?:song|track)\s+/i, '').trim();
      const plName = cleanPlaylistName(m[2]);
      const p = findPlaylist(plName) || null;
      const track = await findTrackSmart(songQ);
      if (!track) return { ok: false, text: `Could not find a track called "${cap(songQ, 40)}" — full song name usually does the trick` };
      let pl = p;
      if (!pl) { try { pl = L.createPlaylist(plName, []); } catch (e) {} }
      if (!pl) return { ok: false, text: `Could not open or create playlist "${plName}"` };
      let added = false;
      try { added = L.addToPlaylist(pl.id, track); } catch (e) {}
      refreshLibraryViews();
      return { ok: true, noop: added === false, tracks: [track], ctx: registerListSafe([track], 'pl'), active: -1, text: added === false ? `**${track.title}** is already in **"${pl.name}"**` : `Added **${track.title}**${track.artist ? ' by ' + track.artist : ''} to **"${pl.name}"**` };
    }
    /* remove <song> from playlist <name> */
    if ((m = q.match(/^(?:please\s+)?(?:remove|delete|take\s+out|drop|hatao|hata)\s+(.+?)\s+(?:from|out\s+of|se)\s+(?:my\s+)?playlist\s+(.+?)[?.!]*$/i))) {
      const songQ = cleanPlaylistName(m[1]).replace(/^(?:the\s+)?(?:song|track)\s+/i, '').trim();
      const p = findPlaylist(m[2]);
      if (!p) return { ok: false, text: `No playlist called "${cleanPlaylistName(m[2])}" found` };
      let tr = (p.tracks || []).find((t) => low(t.title) === low(songQ)) || (p.tracks || []).find((t) => low(t.title).includes(low(songQ))) || null;
      if (!tr) tr = await findTrackSmart(songQ);
      if (!tr) return { ok: false, text: `Could not find "${cap(songQ, 40)}" in **"${p.name}"**` };
      let ok = false;
      try { ok = L.removeFromPlaylist(p.id, tr.video_id); } catch (e) {}
      refreshLibraryViews();
      return { ok: ok !== false, text: ok === false ? `**${tr.title}** was not inside **"${p.name}"**` : `Removed **${tr.title}** from **"${p.name}"**` };
    }
    /* rename */
    if ((m = q.match(/^(?:please\s+)?(?:rename|change\s+name\s+of)\s+(?:my\s+)?playlist\s+(.+?)\s+to\s+(.+?)[?.!]*$/i)) || (m = q.match(/^(?:please\s+)?rename\s+playlist\s+(.+?)\s+(?:to|as)\s+(.+?)[?.!]*$/i))) {
      const p = findPlaylist(m[1]);
      if (!p) return { ok: false, text: `No playlist called "${cleanPlaylistName(m[1])}" found` };
      const nn = cleanPlaylistName(m[2]);
      if (!nn) return { ok: false, text: 'What should the playlist be called?' };
      try { L.renamePlaylist(p.id, nn); } catch (e) {}
      refreshLibraryViews();
      return { ok: true, text: `Renamed **"${p.name}"** → **"${nn}"**` };
    }
    /* delete — destructive: ask once, then act on explicit yes */
    if ((m = q.match(/^(?:please\s+)?(?:delete|remove|destroy|nuke|wipe|drop|hatao|mita\s*do|band\s*karo)\s+(?:my\s+|the\s+)?(?:whole\s+|entire\s+)?playlist\s+(.+?)[?.!]*$/i)) || (m = q.match(/^(?:delete|remove|destroy|nuke|wipe)\s+(?:the\s+)?playlist\s+(.+?)[?.!]*$/i))) {
      const p = findPlaylist(m[1]);
      if (!p) return { ok: false, text: `No playlist called "${cleanPlaylistName(m[1])}" found, so nothing to delete` };
      if (state.pending && state.pending.type === 'deletePlaylist' && state.pending.id === p.id) { /* already confirmed in pending handler */ }
      state.pending = { type: 'deletePlaylist', id: p.id, name: p.name, at: Date.now() };
      return { ok: true, pending: true, text: `Hold up — you sure you want to permanently delete the playlist **"${p.name}"** (${(p.tracks || []).length} track${(p.tracks || []).length === 1 ? '' : 's'})? Once it is gone I cannot bring it back. Say **yes, delete it** to confirm or **no** to keep it` };
    }
    /* list playlists */
    if (/\b(?:my\s+playlists?|list\s+(?:of\s+)?playlists?|which\s+playlists?|how many\s+playlists?|kitne\s+playlist|playlists?\s+(?:do i have|list|dikhao|batao)|show\s+(?:my\s+)?playlists?|what\s+playlists?)\b/.test(lowText) || /^(?:playlists?|my playlists?)$/i.test(q.trim())) {
      let all = [];
      try { all = L.playlistsAll() || []; } catch (e) {}
      if (!all.length) return { ok: true, text: 'You have **no playlists** yet. Say "create a playlist called <name>" and I will make one and fill it for you' };
      const names = all.slice(0, 8).map((p) => `**${p.name}** (${(p.tracks || []).length})`).join(', ');
      return { ok: true, text: `You have **${all.length}** playlist${all.length === 1 ? '' : 's'}: ${names}${all.length > 8 ? ` +${all.length - 8} more` : ''}` };
    }
    /* play playlist */
    if ((m = q.match(/^(?:play|baja(?:o|do)?|chala(?:o|do)?|start)\s+(?:my\s+)?playlist\s+(.+?)[?.!]*$/i)) || (m = q.match(/^(?:play|start|baja(?:o|do)?)\s+(?:the\s+)?(.+?)\s+playlist[?.!]*$/i))) {
      const p = findPlaylist(m[1]);
      if (!p) return { ok: false, text: `No playlist called "${cleanPlaylistName(m[1])}" found` };
      if (!p.tracks || !p.tracks.length) return { ok: false, text: `**"${p.name}"** is empty — add songs first ("add <song> to playlist ${p.name}")` };
      try { Actions.playCtx(UI.registerList(p.tracks.slice(), 'pl_' + p.id), 0); } catch (e) {}
      return { ok: true, text: `Playing playlist **"${p.name}"** — ${p.tracks.length} track${p.tracks.length === 1 ? '' : 's'} queued` };
    }
    return null;
  }

  function handleFav(q, lowText) {
    let m;
    if (/^(?:like|favourite|favorite|love)\s*(?:this|it|the\s+(?:current|playing)\s+(?:song|track)|current\s+(?:song|track))?[?.!]*$/.test(lowText.trim()) || (/\b(?:like|fav|favourite|favorite)\s+(?:this|current)\s+(?:song|track)\b/.test(lowText))) {
      const c = window.Player && Player.current;
      if (!c) return { ok: false, text: 'Nothing is playing right now, so there is nothing to like' };
      let liked = false;
      try { if (!L.isFav(c.video_id)) { L.toggleFav(c); liked = true; } } catch (e) {}
      return { ok: true, noop: !liked, text: liked ? `Liked **${c.title}** — tucked safely into Library → Liked` : `**${c.title}** is already in your Liked songs` };
    }
    if (/^(?:unlike|unfavourite|unfavorite|dislike|remove\s+from\s+liked)\s*(?:this|it|the\s+(?:current|playing)\s+(?:song|track)|current\s+(?:song|track))?[?.!]*$/.test(lowText.trim())) {
      const c = window.Player && Player.current;
      if (!c) return { ok: false, text: 'Nothing is playing right now' };
      let removed = false;
      try { if (L.isFav(c.video_id)) { L.toggleFav(c); removed = true; } } catch (e) {}
      return { ok: true, noop: !removed, text: removed ? `Removed **${c.title}** from Liked` : `**${c.title}** was not in your Liked songs` };
    }
    if ((m = q.match(/^(?:like|favourite|favorite|save)\s+(?:the\s+)?(?:song|track)\s+(.+?)[?.!]*$/i))) {
      return (async () => {
        const t = await findTrackSmart(m[1]);
        if (!t) return { ok: false, text: `Couldn't find "${cap(m[1], 40)}" to like` };
        let liked = false;
        try { if (!L.isFav(t.video_id)) { L.toggleFav(t); liked = true; } } catch (e) {}
        return { ok: true, noop: !liked, text: liked ? `Liked **${t.title}** — saved to Library → Liked` : `**${t.title}** is already liked` };
      })();
    }
    if (/\b(?:show|open|what(?:'s| is) in|how many)\b.*\bliked\b|\bliked\s+(?:songs?|list)\b.*\b(?:show|list|open|count|how many)\b/.test(lowText)) {
      let favs = [];
      try { favs = L.favs() || []; } catch (e) {}
      if (/\b(?:open|show)\b.*\b(?:liked|favourites?|favorites?)\b/.test(lowText) && /\b(?:tab|library|list|screen)\b/.test(lowText)) { try { UI.closeSheet(); App.goto('library'); } catch (e) {} return { ok: true, text: `Opening **Library** — your Liked songs live there` }; }
      return { ok: true, text: favs.length ? `You have **${favs.length}** liked song${favs.length === 1 ? '' : 's'} — latest: ${favs.slice(0, 3).map((t) => `**${t.title}**`).join(', ')}` : 'Your Liked list is empty — play something and say "like this song"' };
    }
    return null;
  }

  function handleMiscCmds(q, lowText) {
    let m;
    /* rating */
    if ((m = lowText.match(/\b(?:rate(?:\s+moetify)?|give(?:\s+moetify)?|i(?:'d| would)?\s+give(?:\s+(?:it|moetify))?)\s*(?:a\s+|it\s+|moetify\s+)?(?:(\d{1,2})\s*(?:\/\s*10|out\s+of\s+10|stars?)?|(one|two|three|four|five|six|seven|eight|nine|ten)\s*stars?)\b/))) {
      const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      const n = Number(m[1]) || words[m[2]] || 0;
      if (n >= 1 && n <= 10) {
        try { L.rate(n); } catch (e) {}
        try { if (V160.refreshInboxRow) V160.refreshInboxRow(document); } catch (e) {}
        return { ok: true, text: n === 10 ? `**10/10** — thank you for keep supporting, certified legend behavior. Your rating is saved in the Ratings inbox` : `${n}/10 saved to the Ratings inbox, thank you for keep supporting. Want to add a note? Open Settings → Rate MOETIFY`, emotion: n >= 8 ? 'hype' : n >= 5 ? 'polite' : 'tragic' };
      }
    }
    /* username */
    if ((m = q.match(/^(?:call me|my name is|i am|i'm|set (?:my )?(?:username|name) to|change (?:my )?(?:username|name) to)\s+(.+?)[?.!]*$/i))) {
      const name = m[1].replace(/\s+(?:please|now|from now on)$/i, '').trim().slice(0, 28);
      if (name && !/^(?:sad|happy|bored|tired|hungry|fine|good|ok|okay|great|back|here|serious|done|ready|sorry|so sorry)$/i.test(name)) {
        mem.name = name;
        let saved = '';
        try { saved = V160.setUsername(name) || ''; } catch (e) {}
        return { ok: true, text: `Bet, **${name}** — I will remember that and Home greets you by it from now on` };
      }
    }
    if (/\b(?:what(?:'s| is) my name|do you (?:know|remember) my name|who am i)\b/.test(lowText)) {
      const nm = mem.name || (window.V160 && V160.username && V160.username()) || '';
      return { ok: true, text: nm ? (/\bwho am i\b/.test(lowText) ? `You are **${nm}**, obviously — the main character of this app` : `You are **${nm}** — saved in memory and in the app profile`) : 'I do not know your name yet — say "call me <name>" and it is locked in' };
    }
    /* remember / recall */
    if ((m = q.match(/^(?:remember|yaad rakho|note (?:this|down)|keep in mind)(?: that)?[:,]?\s+(.+)$/i))) {
      const fact = m[1].trim().slice(0, 120);
      mem.facts = (mem.facts || []).filter((f) => low(f) !== low(fact)).concat([fact]).slice(-12);
      return { ok: true, text: `Noted and locked in: "${cap(fact, 80)}". Ask me "what do you remember" any time`, emotion: 'polite' };
    }
    if (/\b(?:what do you (?:remember|know about me)|my notes|recall (?:everything|what i said)|what did i tell you about me)\b/.test(lowText)) {
      const bits = [];
      if (mem.name) bits.push(`your name is **${mem.name}**`);
      (mem.facts || []).forEach((f) => bits.push(`"${cap(f, 90)}"`));
      return { ok: true, text: bits.length ? `Here is what I remember: ${bits.join(' · ')}` : 'Nothing saved yet — say "remember <something>" and I will hold onto it' };
    }
    if (/^(?:forget everything|clear (?:your )?memory|forget (?:my notes|everything i said))\b/.test(lowText)) {
      mem.facts = []; mem.topics = []; saveMem();
      return { ok: true, text: 'Memory wiped clean — who are you again?' };
    }
    /* like / unlike / transport covered elsewhere; here: toggle play, lyrics, np, scroll, back */
    if (/^(?:toggle|play\s*\/\s*pause|play or pause)\b/.test(lowText) || /\bplay\s+or\s+pause\b/.test(lowText)) {
      try { if (window.Player && Player.current) Player.toggle(); else return null; } catch (e) {}
      return { ok: true, text: pState().playing ? 'Playing' : 'Paused' };
    }
    if (/\b(?:open|show|view|pull up|display|full)\b.*\b(?:now playing|full player|player screen)\b/.test(lowText) || /^(?:np|now playing)$/.test(lowText.trim())) {
      try { if (window.PlayerUI && PlayerUI.openNp) { UI.closeSheet(); PlayerUI.openNp(); return { ok: true, text: 'Now Playing is open' }; } } catch (e) {}
      return { ok: false, text: 'Now Playing is not available right now' };
    }
    if (/\blyrics?\b/.test(lowText) && /\b(?:show|open|view|display|see|full|batao|dikhao)\b/.test(lowText)) {
      if (!window.Player || !Player.current) return { ok: false, text: 'Nothing is playing right now, so there are no lyrics to pull up' };
      try { UI.closeSheet(); PlayerUI.openNp(); } catch (e) {}
      setTimeout(() => { try { const np = document.querySelector('.np.open'); if (np && !np.classList.contains('lyrics-mode') && PlayerUI.toggleLyrics) PlayerUI.toggleLyrics(); } catch (e) {} }, 650);
      return { ok: true, text: `Opening synced lyrics for **${Player.current.title}**` };
    }
    /* sort / search / filter homemade: history stats */
    if (/\b(?:how many (?:songs|tracks) (?:have i|did i) (?:played|listened|liked)|my (?:listening )?stats?|listening stats|how much (?:music|time) (?:have i|did i) (?:listen|play))\b/.test(lowText)) {
      try {
        const st = L.stats ? L.stats() : null;
        if (st) return { ok: true, text: `This month: **${Math.round(Number(st.minutes) || 0)} min** across **${Number(st.plays) || 0} plays**. ${(st.topArtist || (st.artists && st.artists[0] && (st.artists[0].name || st.artists[0].artist))) ? `Top artist: **${(st.topArtist && (st.topArtist.name || st.topArtist.artist || st.topArtist)) || ''}**` : 'Play something and your stats start growing'}` };
      } catch (e) {}
      return null;
    }
    /* scroll */
    if (/\b(?:scroll|page)\s+(?:down|a\s+bit\s+down|neeche|niche)\b|\bscroll\s+down\b/.test(lowText)) {
      const vp = document.getElementById('viewport'); if (!vp) return { ok: false, text: 'Nothing to scroll on this screen' };
      const dy = Math.round(window.innerHeight * 0.72); try { vp.scrollTo({ top: Math.min(vp.scrollHeight, vp.scrollTop + dy), behavior: 'smooth' }); } catch (e) { vp.scrollTop += dy; }
      return { ok: true, text: 'Scrolled down' };
    }
    if (/\b(?:scroll|page)\s+(?:up|a\s+bit\s+up|upar)\b|\bscroll\s+up\b/.test(lowText)) {
      const vp = document.getElementById('viewport'); if (!vp) return { ok: false, text: 'Nothing to scroll on this screen' };
      const dy = Math.round(window.innerHeight * 0.72); try { vp.scrollTo({ top: Math.max(0, vp.scrollTop - dy), behavior: 'smooth' }); } catch (e) { vp.scrollTop -= dy; }
      return { ok: true, text: 'Scrolled up' };
    }
    if (/\b(?:go\s+)?(?:to\s+)?(?:the\s+)?top\b/.test(lowText) && /\b(?:scroll|go|jump|back|le\s*jao|pe)\b/.test(lowText) || /^(?:top|go to top|scroll to top)$/.test(lowText.trim())) {
      const vp = document.getElementById('viewport'); if (vp) { try { vp.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { vp.scrollTop = 0; } }
      return { ok: true, text: 'Back at the top' };
    }
    if (/\b(?:scroll\s+to\s+)?(?:the\s+)?bottom\b/.test(lowText) && /\b(?:scroll|jump|go|le\s*jao)\b/.test(lowText)) {
      const vp = document.getElementById('viewport'); if (vp) { try { vp.scrollTo({ top: vp.scrollHeight, behavior: 'smooth' }); } catch (e) { vp.scrollTop = vp.scrollHeight; } }
      return { ok: true, text: 'Jumped to the bottom' };
    }
    if (/^(?:go\s+)?back$|^(?:go\s+)?back\s+(?:one\s+)?(?:screen|page|tab)$|^wapas$/.test(lowText.trim())) {
      try { if (window.moetifyBack) { window.moetifyBack(); return { ok: true, text: 'Back' }; } } catch (e) {}
      try { history.back(); } catch (e) {}
      return { ok: true, text: 'Back' };
    }
    /* open AI sheet self */
    if (/\b(?:open|show)\s+(?:moetify\s+ai|ai\s+assistant|assistant|the\s+ai)\b/.test(lowText)) return { ok: true, text: 'I am already right here, open and judging — ask away' };
    return null;
  }

  /* ── strict music firewall ──────────────────────────────────────────── */
  const SONG_NOUN = /\b(?:songs?|tracks?|music|gaana|gana|gaane|tunes?|playlist|playlists|album|artist|singer|band|bhajan|qawwali|rap|rock|pop|jazz|lofi|lo-?fi|remix|mashup|banger|bangers|melody|phonk|indie|sufi|ghazal|k-?pop|j-?pop|edm|beats?)\b/i;
  const MUSIC_MOOD = /\b(?:sad|happy|romantic|party|workout|gym|focus|study|sleep|chill|drive|road\s*trip|travel|monsoon|rain|wedding|sangeet|retro|90s|80s|70s|2000s|2010s|trending|viral|latest|new|top|best|hindi|bollywood|punjabi|english|hollywood|tamil|telugu|korean|spanish|latin|old|classic|motivational|hype|energetic|calm|relax|heartbreak|breakup|love|aesthetic|night|late\s*night|morning|2am|3am)\b/i;
  const PLAY_VERB = /^(?:please\s+|can\s+you\s+|could\s+you\s+|bro\s+|yo\s+|oi\s+|abhi\s+|jaldi\s+)?(?:play|baja(?:o|do)?|chala(?:o|do)?|sunao|sun\s*do|put\s+on|start)\b/i;
  const PLAY_OBJ_NO = /^(?:a\s+|the\s+|some\s+)?(?:game|games|chess|cards|video\s*game|role\s*play|roleplay|prank|trick|dumb|smart|victim|with\s+me|around|along|nice|fair|hard\s+to\s+get|it\s+cool|it\s+smart|coy|dead|possessed)\b|\b(?:chess|cricket\s+match|football\s+match|video\s+game|with\s+(?:me|us|him|her|them))\b/i;
  function explicitMusic(q) {
    const t = String(q || '').trim(), l = low(t);
    if (!t) return false;
    /* direct play verb */
    let m = l.match(PLAY_VERB);
    if (m) {
      const rest = l.slice(m[0].length).trim();
      if (!rest) return false; /* bare "play" handled by transport */
      if (PLAY_OBJ_NO.test(rest)) return false;
      if (/^(?:it|this|that|the\s+(?:song|track|music|playlist|album)|my\s+playlist|next|previous|again)\b/.test(rest) && !SONG_NOUN.test(rest)) return false;
      return true;
    }
    /* suggest / recommend / find music */
    if (/\b(?:suggest|recommend|give\s+me|send\s+me|find\s+me|find|search|show\s+me|need|want|drop|gimme|give|kuch|koi)\b/.test(l) && SONG_NOUN.test(l) && !/\b(?:playlist\s+(?:called|named)|problem|solution|reason|excuse|good\s+idea|bad\s+idea|chance|way\s+to|how\s+to|advice|tip|trick)\b/.test(l)) return true;
    /* song for <vibe> etc. */
    if (/\b(?:songs?|tracks?|music|gaana|playlist|album)\b\s*(?:for|about|like|similar\s+to|to\s+listen|that|which|matching|by|from|of)\b/.test(l)) {
      if (/\b(?:problem|excuse|reason|idea|chance|way|tip)\b/.test(l)) return false;
      return true;
    }
    if (SONG_NOUN.test(l) && MUSIC_MOOD.test(l) && !/\?/.test(t) && !/^(?:who|what|when|where|why|how|which|is|are|does|do|did|can|could|should|would|tell me about|explain|define)\b/.test(l)) return true;
    if (/\b(?:who\s+sings?|who\s+sang|which\s+song|what\s+song|song\s+name|track\s+name|lyrics\s+of|trending\s+songs?|top\s+songs?|latest\s+songs?|viral\s+songs?|new\s+releases?|new\s+songs?|chart\s*toppers?|what(?:'s| is) (?:trending|hot|viral|new)|best\s+of\b|top\s+10\s+songs?)\b/.test(l)) return true;
    if (/^(?:any|some|what)\s+(?:songs?|music|tracks?)\b/.test(l) || /\bmusic\s+please\b|\bsong\s+please\b|\bplaylist\s+please\b/.test(l)) return true;
    if (/\b(?:a|one|some)\s+(?:song|track|playlist|music)\b/.test(l) && /\b(?:play|baja|chala|sunao|suggest|recommend|give|find|put|queue|add)\b/.test(l)) return true;
    return false;
  }

  /* ══════════════════════════════════════════════════════════════════════
     KNOWLEDGE ENGINE (offline pack + live engine fallback)
     ══════════════════════════════════════════════════════════════════════ */
  function cleanTopic(s) {
    return String(s || '').trim().replace(/[?!.]+$/g, '')
      .replace(/^(?:please\s+)?(?:can\s+you\s+)?(?:tell\s+me\s+)?(?:something\s+)?(?:about|regarding)\s+/i, '')
      .replace(/^(?:what|who|where|when|why|how)\s+(?:is|are|was|were|does|do|did|the|a|an)?\s*/i, '')
      .replace(/^(?:explain|define|describe|meaning\s+of|definition\s+of|full\s+form\s+of|expansion\s+of|what\s+do\s+you\s+mean\s+by|what\s+does)\s+/i, '')
      .replace(/^(?:the\s+)?(?:meaning|definition)\s+of\s+/i, '')
      .replace(/\s+(?:mean|means|meaning|definition|full\s+form|stand\s+for|work|works|do|does)\??$/i, '')
      .replace(/(?:\s+kya\s+hai|\s+kya\s+hot[ai]?\s+hai|\s+kaise\s+kaam\s+karta\s+hai|\s+ka\s+matlab|\s+matlab\s+kya\s+hai)\s*$/i, '')
      .replace(/\s+/g, ' ').trim();
  }
  function findAdvice(lowText) { for (const a of ADVICE) if (a.re.test(lowText)) return a.t; return null; }
  function findGlossary(topic) {
    const k = low(topic).replace(/[?!.]+$/g, '').replace(/^(?:the|a|an)\s+/, '').replace(/s$/, (m, off, str) => GLOSSARY[str.slice(0, off)] ? '' : m).trim();
    const key = GLOSSARY_KEYS[k] !== undefined ? GLOSSARY_KEYS[k] : k;
    if (key && GLOSSARY[key]) return GLOSSARY[key];
    /* "full form of X" */
    const ff = { cpu: 'Central Processing Unit', gpu: 'Graphics Processing Unit', ram: 'Random Access Memory', rom: 'Read-Only Memory', html: 'HyperText Markup Language', css: 'Cascading Style Sheets', js: 'JavaScript', json: 'JavaScript Object Notation', xml: 'eXtensible Markup Language', sql: 'Structured Query Language', api: 'Application Programming Interface', url: 'Uniform Resource Locator', uri: 'Uniform Resource Identifier', http: 'HyperText Transfer Protocol', https: 'HyperText Transfer Protocol Secure', ftp: 'File Transfer Protocol', smtp: 'Simple Mail Transfer Protocol', dns: 'Domain Name System', tcp: 'Transmission Control Protocol', udp: 'User Datagram Protocol', ip: 'Internet Protocol', vpn: 'Virtual Private Network', ssl: 'Secure Sockets Layer', tls: 'Transport Layer Security', ssh: 'Secure Shell', ai: 'Artificial Intelligence', ml: 'Machine Learning', llm: 'Large Language Model', nlp: 'Natural Language Processing', os: 'Operating System', usb: 'Universal Serial Bus', hdmi: 'High-Definition Multimedia Interface', wifi: 'Wireless Fidelity (popularly)', pdf: 'Portable Document Format', png: 'Portable Network Graphics', jpg: 'Joint Photographic Experts Group', gif: 'Graphics Interchange Format', svg: 'Scalable Vector Graphics', mp3: 'MPEG-1 Audio Layer III', mp4: 'MPEG-4 Part 14', otp: 'One-Time Password', atm: 'Automated Teller Machine', sms: 'Short Message Service', gps: 'Global Positioning System', led: 'Light Emitting Diode', lcd: 'Liquid Crystal Display', oled: 'Organic Light Emitting Diode', amoled: 'Active-Matrix Organic Light-Emitting Diode', ups: 'Uninterruptible Power Supply', bios: 'Basic Input/Output System', gui: 'Graphical User Interface', cli: 'Command Line Interface', ide: 'Integrated Development Environment', sdk: 'Software Development Kit', npm: 'Node Package Manager', dsa: 'Data Structures and Algorithms', faang: 'Facebook, Amazon, Apple, Netflix, Google', isro: 'Indian Space Research Organisation', nasa: 'National Aeronautics and Space Administration', bts: 'Bangtan Sonyeondan (Beyond The Scene)', imf: 'International Monetary Fund', un: 'United Nations', who: 'World Health Organization', wto: 'World Trade Organization', fifa: 'Fédération Internationale de Football Association', ipl: 'Indian Premier League', cbi: 'Central Bureau of Investigation', upsc: 'Union Public Service Commission', neet: 'National Eligibility cum Entrance Test', jee: 'Joint Entrance Examination', cbse: 'Central Board of Secondary Education', gst: 'Goods and Services Tax', emi: 'Equated Monthly Installment', sip: 'Systematic Investment Plan', mba: 'Master of Business Administration', bba: 'Bachelor of Business Administration', btech: 'Bachelor of Technology', mbbs: 'Bachelor of Medicine and Bachelor of Surgery', phd: 'Doctor of Philosophy', ceo: 'Chief Executive Officer', cfo: 'Chief Financial Officer', cto: 'Chief Technology Officer', hr: 'Human Resources', pr: 'Public Relations', faq: 'Frequently Asked Questions', lol: 'Laugh Out Loud', lmao: 'Laughing My Ass Off', rofl: 'Rolling On the Floor Laughing', brb: 'Be Right Back', idk: 'I Do Not Know', imo: 'In My Opinion', tbh: 'To Be Honest', ngl: 'Not Gonna Lie', fr: 'For Real', ong: 'On God', smh: 'Shaking My Head', dm: 'Direct Message', ama: 'Ask Me Anything', eta: 'Estimated Time of Arrival', rip: 'Rest In Peace', tgif: 'Thank God It Is Friday', ps: 'Postscript', asap: 'As Soon As Possible', fyi: 'For Your Information', aka: 'Also Known As', tldr: 'Too Long; Did Not Read', diy: 'Do It Yourself', fomo: 'Fear Of Missing Out', nsfw: 'Not Safe For Work', irl: 'In Real Life', btw: 'By The Way', omg: 'Oh My God', rsvp: 'Répondez S\'il Vous Plaît (please respond)', cv: 'Curriculum Vitae', rfid: 'Radio Frequency Identification', nfc: 'Near Field Communication', iot: 'Internet of Things', ar: 'Augmented Reality', vr: 'Virtual Reality', osint: 'Open Source Intelligence', dpi: 'Dots Per Inch (or Deep Packet Inspection)', fps: 'Frames Per Second', hz: 'Hertz', rms: 'Root Mean Square', eq: 'Equalizer', db: 'Decibel', kb: 'Kilobyte (or Knowledge Base)', mbps: 'Megabits Per Second', mb: 'Megabyte', gb: 'Gigabyte', tb: 'Terabyte', apk: 'Android Package Kit' };
    if (ff[k]) return `**${k.toUpperCase()}** stands for **${ff[k]}**.`;
    return null;
  }

  function localKnowledge(q, lowText) {
    let m;
    /* sniff code requests first */
    if (/\b(?:code|program|snippet|script|example|function|how\s+to|write|implement|solution)\b/.test(lowText) || /\b(?:python|javascript|typescript|c\+\+|cpp|java|sql|html|flask|regex|bash|kotlin)\b/.test(lowText)) {
      for (const s of CODE_SNIPPETS) if (s.re.test(lowText)) {
        return { text: `Here you go — **${s.title}**:`, code: s.code, codeLang: s.lang, emotion: 'polite' };
      }
    }
    /* errors / debugging */
    if (/\b(?:error|exception|traceback|crash(?:es|ed|ing)?|bug|fix|debug|not\s+working|failed|failing|compile)\b/.test(lowText)) {
      for (const e of ERRORS) if (e.re.test(q)) return { text: e.t, emotion: 'polite' };
      if (/traceback|exception|error:/i.test(q)) return { text: 'Paste the exact error text and the line it points to — with those two things I can almost always tell you the fix. Meanwhile: read the LAST line of the traceback first, it names the real error and file.', emotion: 'polite' };
    }
    /* trivia */
    for (const tr of TRIVIA) if (tr.q.test(lowText)) return { text: tr.a, emotion: 'hype' };
    /* capitals */
    m = lowText.match(/\bcapital(?:\s+city)?\s+of\s+(?:the\s+)?([a-z][a-z\s.'-]{1,30}?)[?.!]*$/i) || lowText.match(/^([a-z][a-z\s.'-]{1,30}?)(?:'s|s')\s+capital\b/) || lowText.match(/\bwhat\s+is\s+the\s+capital\s+(?:city\s+)?(?:of\s+)?([a-z][a-z\s.'-]{1,30}?)[?.!]*$/i);
    if (m) {
      const country = m[1].trim().replace(/^the\s+/, '').replace(/[?.!]+$/, '');
      if (CAPITALS[country]) return { text: `The capital of **${cap(country)}** is **${CAPITALS[country]}**.`, emotion: 'polite' };
      if (country.split(/\s+/).length <= 4) return null; /* let wiki handle obscure countries */
    }
    /* glossary */
    const isDefQ = /^(?:what(?:'s| is| are| was| were)?|define|definition of|meaning of|explain|full form of|whats|what does)\b/.test(lowText.trim()) || /\b(?:kya\s+hai|ka\s+matlab|matlab\s+kya|full\s+form\s+of|meaning\s+of)\b/.test(lowText) || /^(?:define|explain)\b/.test(lowText) || /\bwhat\s+is\s+meant\s+by\b/.test(lowText);
    if (isDefQ) {
      if (/\bfull\s+form\b|\bstands?\s+for\b|\bexpansion\b|\bwhat\s+does\s+[a-z]{2,8}\s+stand\s+for\b|\bwhat\s+does\s+[a-z]{2,8}\s+mean\b/.test(lowText) || /^what\s+is\s+(?:the\s+)?(?:full\s+form\s+of\s+)?[a-z]{2,8}\b/.test(lowText.trim())) {
        const abbrM = lowText.match(/\b(?:full\s+form\s+of|stands?\s+for|expansion\s+of|what\s+does|what\s+is|what(?:'s| is)?|define)\s+(?:the\s+)?([a-z]{2,8})\b/);
        if (abbrM) {
          const ffKey = abbrM[1];
          if (GLOSSARY_KEYS[ffKey] && GLOSSARY[GLOSSARY_KEYS[ffKey]]) return { text: GLOSSARY[GLOSSARY_KEYS[ffKey]], emotion: 'polite' };
          const g = findGlossary('__abbr__' + ffKey);
          const full = findGlossaryFull(ffKey);
          if (full) return { text: full, emotion: 'polite' };
        }
      }
      const topic = cleanTopic(q);
      if (topic) {
        const k = low(topic).replace(/[?!.]+$/g, '').trim();
        if (FACTS_SIMPLE[k]) return { text: FACTS_SIMPLE[k], emotion: 'hype' };
        if (k === 'love') return { text: 'Love is the unreasonable decision to keep caring about someone even after you have seen their 3am texts and their playlist. Scientifically: a cocktail of dopamine, oxytocin and vibes. Emotionally: a whole rollercoaster with no seatbelt.', emotion: 'love' };
        if (k === 'life') return { text: 'Life is the thing happening while you keep planning to start living. Nobody has a manual, everyone is improvising, and the best parts are usually the unplanned ones.', emotion: 'default' };
        if (k === 'time') return { text: 'Time is the thing clocks measure: a one-way sequence of events. In physics it is relative (Einstein), in daily life it is that thing you are always running out of.', emotion: 'default' };
        if (k === 'gravity') return { text: FACTS_SIMPLE.gravity, emotion: 'polite' };
        const g = findGlossary(k);
        if (g) return { text: g, emotion: 'polite' };
        /* try dropping trailing words */
        const words = k.split(/\s+/);
        for (let n = words.length - 1; n >= 1; n--) {
          const sub = words.slice(0, n).join(' ');
          if (FACTS_SIMPLE[sub]) return { text: FACTS_SIMPLE[sub], emotion: 'hype' };
          const g2 = findGlossary(sub);
          if (g2) return { text: g2, emotion: 'polite' };
        }
      }
    }
    /* quick fact lookups without "what is" prefix */
    for (const key of Object.keys(FACTS_SIMPLE)) {
      if (key.length >= 4 && new RegExp('\\b' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(lowText) && /\b(?:fact|facts|tell|about|how|why|speed|what|explain|temperature|size|far|big|long|hot|cold)\b/.test(lowText) && lowText.split(/\s+/).length <= 10) {
        return { text: FACTS_SIMPLE[key], emotion: 'hype' };
      }
    }
    /* differences */
    for (const d of DIFFS) if (d.re.test(lowText) && /\b(?:diff(?:erence)?s?|vs\.?|versus|compare|between|or)\b/.test(lowText)) return { text: d.t, emotion: 'polite' };
    /* tech tips */
    if (/\b(?:phone|laptop|android|battery|charger|charging|wifi|wi-fi|slow|lag(?:gy|ging)?|heat(?:ing|s)?|hot|drain(?:ing|s)?|fan)\b/.test(lowText) && /\b(?:why|how|fix|stop|solve|improve|tips?|better|fast|hot|slow|drain|lag|noise|loud)\b/.test(lowText)) {
      const tipMap = [[/charg\w*.*(?:hot|heat|warm)|(?:hot|heat|warm).*charg|toaster/, 4], [/battery.*(?:drain|fast|dying|low|save)|(?:drain|save).*battery/, 2], [/wifi|wi-fi/, 3], [/fan|loud|noise|heat|hot/, 1], [/lag|slow|hang|freez/, 0]];
      let best = -1;
      for (const [re, i] of tipMap) if (re.test(lowText)) { best = i; break; }
      if (best >= 0) return { text: TECH_TIPS[best], emotion: 'polite' };
    }
    if (/\bpassword\b.*\b(?:strong|secure|safe|manager|create|generate|make)\b|\bhow\s+to\s+(?:keep|stay)\s+(?:safe|secure)\s+online\b/.test(lowText) && !/\bgenerate\b/.test(lowText)) return { text: TECH_TIPS[5], emotion: 'polite' };
    /* advice */
    const adv = findAdvice(lowText);
    if (adv) return { text: adv, emotion: /sad|lonely|heartbroken|breakup|anxiety|panic|overwhelm|stress/.test(lowText) ? 'sad' : 'polite' };
    return null;
  }
  const FF_MAP = { cpu: 'Central Processing Unit', gpu: 'Graphics Processing Unit', ram: 'Random Access Memory', rom: 'Read-Only Memory', html: 'HyperText Markup Language', css: 'Cascading Style Sheets', js: 'JavaScript', json: 'JavaScript Object Notation', xml: 'eXtensible Markup Language', sql: 'Structured Query Language', api: 'Application Programming Interface', url: 'Uniform Resource Locator', uri: 'Uniform Resource Identifier', http: 'HyperText Transfer Protocol', https: 'HyperText Transfer Protocol Secure', ftp: 'File Transfer Protocol', smtp: 'Simple Mail Transfer Protocol', dns: 'Domain Name System', tcp: 'Transmission Control Protocol', udp: 'User Datagram Protocol', ip: 'Internet Protocol', vpn: 'Virtual Private Network', ssl: 'Secure Sockets Layer', tls: 'Transport Layer Security', ssh: 'Secure Shell', ai: 'Artificial Intelligence', ml: 'Machine Learning', llm: 'Large Language Model', nlp: 'Natural Language Processing', os: 'Operating System', usb: 'Universal Serial Bus', hdmi: 'High-Definition Multimedia Interface', pdf: 'Portable Document Format', png: 'Portable Network Graphics', jpg: 'Joint Photographic Experts Group', gif: 'Graphics Interchange Format', svg: 'Scalable Vector Graphics', mp3: 'MPEG-1 Audio Layer III', mp4: 'MPEG-4 Part 14', otp: 'One-Time Password', atm: 'Automated Teller Machine', sms: 'Short Message Service', gps: 'Global Positioning System', led: 'Light Emitting Diode', lcd: 'Liquid Crystal Display', oled: 'Organic Light Emitting Diode', amoled: 'Active-Matrix Organic Light-Emitting Diode', ups: 'Uninterruptible Power Supply', bios: 'Basic Input/Output System', gui: 'Graphical User Interface', cli: 'Command Line Interface', ide: 'Integrated Development Environment', sdk: 'Software Development Kit', npm: 'Node Package Manager', dsa: 'Data Structures and Algorithms', isro: 'Indian Space Research Organisation', nasa: 'National Aeronautics and Space Administration', un: 'United Nations', who: 'World Health Organization', wto: 'World Trade Organization', ipl: 'Indian Premier League', cbi: 'Central Bureau of Investigation', upsc: 'Union Public Service Commission', neet: 'National Eligibility cum Entrance Test', jee: 'Joint Entrance Examination', cbse: 'Central Board of Secondary Education', gst: 'Goods and Services Tax', emi: 'Equated Monthly Installment', sip: 'Systematic Investment Plan', mba: 'Master of Business Administration', bba: 'Bachelor of Business Administration', btech: 'Bachelor of Technology', mbbs: 'Bachelor of Medicine and Bachelor of Surgery', phd: 'Doctor of Philosophy', ceo: 'Chief Executive Officer', cfo: 'Chief Financial Officer', cto: 'Chief Technology Officer', hr: 'Human Resources', pr: 'Public Relations', faq: 'Frequently Asked Questions', lol: 'Laugh Out Loud', lmao: 'Laughing My Ass Off', rofl: 'Rolling On the Floor Laughing', brb: 'Be Right Back', idk: 'I Do Not Know', imo: 'In My Opinion', tbh: 'To Be Honest', ngl: 'Not Gonna Lie', fr: 'For Real', ong: 'On God', smh: 'Shaking My Head', dm: 'Direct Message', ama: 'Ask Me Anything', eta: 'Estimated Time of Arrival', rip: 'Rest In Peace', tgif: 'Thank God It Is Friday', asap: 'As Soon As Possible', fyi: 'For Your Information', aka: 'Also Known As', tldr: 'Too Long; Did Not Read', diy: 'Do It Yourself', fomo: 'Fear Of Missing Out', nsfw: 'Not Safe For Work', irl: 'In Real Life', btw: 'By The Way', omg: 'Oh My God', cv: 'Curriculum Vitae', rfid: 'Radio Frequency Identification', nfc: 'Near Field Communication', iot: 'Internet of Things', ar: 'Augmented Reality', vr: 'Virtual Reality', osint: 'Open Source Intelligence', fps: 'Frames Per Second', rms: 'Root Mean Square', eq: 'Equalizer', db: 'Decibel', apk: 'Android Package Kit', pdf: 'Portable Document Format', ram: 'Random Access Memory', seo: 'Search Engine Optimization', crm: 'Customer Relationship Management', erp: 'Enterprise Resource Planning', kpi: 'Key Performance Indicator', roi: 'Return On Investment', gdp: 'Gross Domestic Product', cpi: 'Consumer Price Index', nri: 'Non-Resident Indian', pio: 'Person of Indian Origin', fir: 'First Information Report', rti: 'Right to Information', bjp: 'Bharatiya Janata Party', inc: 'Indian National Congress', aap: 'Aam Aadmi Party', uno: 'United Nations Organization', who: 'World Health Organization', imf: 'International Monetary Fund', wb: 'World Bank', saarc: 'South Asian Association for Regional Cooperation', brics: 'Brazil, Russia, India, China, South Africa', opec: 'Organization of the Petroleum Exporting Countries', nato: 'North Atlantic Treaty Organization', icc: 'International Cricket Council', bcci: 'Board of Control for Cricket in India', fifa: 'Fédération Internationale de Football Association', uefa: 'Union of European Football Associations', nba: 'National Basketball Association', nfl: 'National Football League', wwe: 'World Wrestling Entertainment', mcu: 'Marvel Cinematic Universe', dc: 'Detective Comics', ott: 'Over The Top', vod: 'Video On Demand', isp: 'Internet Service Provider', sim: 'Subscriber Identity Module', imei: 'International Mobile Equipment Identity', volte: 'Voice Over LTE', lte: 'Long-Term Evolution', gsm: 'Global System for Mobile Communications', cdma: 'Code Division Multiple Access', mtp: 'Media Transfer Protocol', ptp: 'Picture Transfer Protocol', qr: 'Quick Response', nfc: 'Near Field Communication', bmi: 'Body Mass Index', ecg: 'Electrocardiogram', mri: 'Magnetic Resonance Imaging', ct: 'Computed Tomography', ivf: 'In Vitro Fertilisation', dna: 'Deoxyribonucleic Acid', rna: 'Ribonucleic Acid', atp: 'Adenosine Triphosphate', hiv: 'Human Immunodeficiency Virus', aids: 'Acquired Immunodeficiency Syndrome', covid: 'Coronavirus Disease', pcr: 'Polymerase Chain Reaction', who: 'World Health Organization', bpm: 'Beats Per Minute', lufs: 'Loudness Units Full Scale', dac: 'Digital-to-Analog Converter', anc: 'Active Noise Cancellation', tws: 'True Wireless Stereo', wifi: 'Wireless Fidelity (popularly)', rgb: 'Red Green Blue', cmyk: 'Cyan Magenta Yellow Key', hdr: 'High Dynamic Range', sdr: 'Standard Dynamic Range', fps: 'Frames Per Second', nft: 'Non-Fungible Token', dao: 'Decentralized Autonomous Organization', dex: 'Decentralized Exchange', cex: 'Centralized Exchange', kyc: 'Know Your Customer', ico: 'Initial Coin Offering', defi: 'Decentralized Finance', eof: 'End Of File', utf: 'Unicode Transformation Format', ascii: 'American Standard Code for Information Interchange', ram: 'Random Access Memory', cpu: 'Central Processing Unit', gpu: 'Graphics Processing Unit' };
  const NOT_ABBR = /^(?:the|is|are|was|were|a|an|it|this|that|to|of|in|on|for|and|or|do|does|did|mean|means|really|actually|just|my|your|his|her|their|our|so|too|very|not|no|yes|love|life|time|fun|money|work|school|art|music|death|war|peace|truth|beauty|good|bad|best|worst|real|true|fake|sadness|happiness|soul|mind|body|world|universe|internet|computer|phone|game|food|water|fire|air|earth|sun|moon|star|dog|cat|human|people|god|karma|dream|fear|hope|pain|joy|sex|wtf|wth|lol|bruh|bro|man|dude|bro|sis|ok|okay|hi|hey|hello|bye|thanks|sorry|please)$/i;
  function findGlossaryFull(k) {
    if (NOT_ABBR.test(k)) return null;
    const full = FF_MAP[k];
    if (full) return `**${k.toUpperCase()}** stands for **${full}**.`;
    const g = GLOSSARY[k] || GLOSSARY[GLOSSARY_KEYS[k]] || null;
    return g ? g : null;
  }

  const RELATION_RE = /\b(?:wife|husband|spouse|married|marriage|age|how old|birthday|born|birth\s*date|date\s+of\s+birth|children|kids|son|daughter|girlfriend|boyfriend|dating|partner|relationship|net\s*worth|height|\btall\b|real\s+name|full\s+name|religion|caste|education|college|school|degree|awards?|achievements?|nationality|hometown)\b/i;
  async function liveKnowledge(q) {
    /* delegate relation-style artist/celebrity facts to the original engine route */
    if (RELATION_RE.test(q)) {
      try {
        const r = await origAnswer(q);
        if (r && r.text && !/couldn't find a song or answer|couldn't reach a knowledge source/i.test(r.text)) return r;
      } catch (e) {}
    }
    const queries = [];
    const topic = cleanTopic(q);
    if (topic) queries.push(topic);
    const stripped = String(q).replace(/^(?:please\s+)?(?:can\s+you\s+)?(?:tell\s+me\s+)?(?:about\s+)?(?:what|who|where|when|why|how|which)\s+(?:is|are|was|were|does|do|did|the|a|an)?\s*/i, '').replace(/[?!.]+$/g, '').trim();
    if (stripped && stripped !== topic) queries.push(stripped);
    for (const qq of queries) {
      if (!qq) continue;
      try {
        const d = await API.get('/api/wiki', { q: qq }, { timeout: 12000 });
        if (d && d.extract) {
          return { text: cap(String(d.extract).replace(/\s+/g, ' '), 520), page: { title: d.title || qq, url: d.url || '', thumb: d.thumb || '' }, emotion: 'polite' };
        }
      } catch (e) {}
    }
    try {
      const d = await API.get('/api/ask', { q: topic || q }, { timeout: 12000 });
      if (d && d.text) return { text: cap(String(d.text).replace(/\s+/g, ' '), 520), page: d.url || d.title ? { title: d.title || '', url: d.url || '', thumb: '' } : null, emotion: 'polite' };
    } catch (e) {}
    return null;
  }

  /* ══════════════════════════════════════════════════════════════════════
     DIALOGUE ENGINE — greetings, banter, roasts, comfort, fun
     ══════════════════════════════════════════════════════════════════════ */
  const GREET_WORDS = /^(?:hi+|hey+|hello+|yo+|sup|oi+|hola|namaste|namaskar|gm|gn|good\s+(?:morning|afternoon|evening|night)|morning|evening|night|what'?s\s+up|wassup|wsg|wsp|yo\s+yo|hey\s+there|hiya|bhai|bro|yo\s+bro|kya\s+haal(?:\s+hai)?|kya\s+scene(?:\s+hai)?|kaise\s+ho|kaisa\s+hai|badiya|ekdum\s+badiya)\b[\s!.,]*$/i;
  function dialogue(q, lowText) {
    const t = q.trim(); const l = lowText.trim();
    if (!t) return null;
    const hi = isHi(t);
    /* greetings */
    const hiGreet = /^(?:bhai|bro|yaar|oye|oi|arre|chal|kya\s+yaar)?[\s,]*(?:kya\s+haal(?:\s+hai)?|kya\s+scene(?:\s+hai)?|kaise\s+ho|kaisi\s+ho|kaisa\s+hai|kya\s+chal\s+rha(?:\s+hai)?|kya\s+chal\s+raha(?:\s+hai)?)[\s!.,?]*$/i.test(l);
    if (hiGreet) return { text: pick(B.greetHi) };
    if (GREET_WORDS.test(l)) {
      const nm = mem.name ? ', ' + mem.name : '';
      if (/good\s+morning|^gm\b|^morning\b/.test(l)) return { text: pick(B.morning) };
      if (/good\s+night|^gn\b/.test(l)) return { text: pick(B.night) };
      if (/kya\s+haal|kya\s+scene|kaise\s+ho|kaisa\s+hai|badiya|namaste|namaskar/.test(l)) return { text: pick(B.greetHi) };
      if (/\b(?:hi+|hey+|hello+|yo+|hola|hiya)\b/.test(l) && l.split(/\s+/).length <= 2) return { text: pick(B.greet) + (nm ? ' ' + nm.trim() : '') };
      return { text: pick(B.greet) };
    }
    if (/^(?:how\s+(?:are|r)\s+(?:you|u|ya)|how(?:'s| is)\s+it\s+going|how\s+you\s+doin[g']?|what'?s\s+good|how\s+have\s+you\s+been|kaise\s+ho|kya\s+chal\s+rha)\b/.test(l)) return { text: pick(B.howAreYou) };
    if (/^(?:thanks?|thank\s+you|thx|ty|tysm|thanks?\s+(?:a\s+lot|so\s+much|bro|bestie|yaar)|shukriya|dhanyawad|thank\s+u)\b/.test(l)) return { text: pick(B.thanks), emotion: 'polite' };
    if (/^(?:bye+|goodbye|see\s+(?:you|ya)|cya|later|good\s*night\s+bro|gtg|i'?m\s+leaving|alvida|chalo\s+bye)\b/.test(l)) {
      if (/\bgood\s*night\b/.test(l)) return { text: pick(B.night) };
      return { text: pick(B.bye), emotion: 'polite' };
    }
    if (/^(?:i'?m\s+back|back|i\s+am\s+back|aa\s+gaya|wapas)\b/.test(l)) return { text: pick(B.back) };
    if (/^(?:i\s+love\s+you|love\s+you|ily|love\s+u|i\s+love\s+(?:moetify\s+)?ai)\b/.test(l)) return { text: pick(B.loveYou), emotion: 'love' };
    if (/^(?:who\s+are\s+you|what\s+are\s+you|what(?:'s| is)\s+your\s+name|your\s+name|tell\s+me\s+about\s+yourself|introduce\s+yourself|tu\s+kon\s+hai|tum\s+kaun\s+ho|apna\s+intro\s+de|sorry\s+who\s+are\s+you)\b/.test(l)) return { text: pick(B.who) };
    if (/^(?:are\s+you\s+(?:real|human|a\s+bot|a\s+robot|an?\s+ai|alive|sentient|conscious)|do\s+you\s+have\s+(?:feelings|a\s+heart|a\s+soul)|are\s+you\s+chatgpt|are\s+you\s+gemini|which\s+(?:ai|model)\s+are\s+you)\b/.test(l)) return { text: 'I am MOETIFY AI — made of code, caffeine and pure audacity. Real enough to roast you, smart enough to control your app, and definitely not here to talk about other apps', emotion: 'default' };
    if (/^(?:what\s+can\s+you\s+do|what\s+do\s+you\s+do|what\s+are\s+your\s+(?:features|powers|skills|abilities)|help|menu|what\s+all\s+can\s+you|kya\s+kya\s+kar\s+sakte\s+ho|what\s+you\s+can\s+do)\b/.test(l) || /^(?:commands?|features)$/.test(l)) return { text: pick(B.canDo), emotion: 'hype' };
    if (/^(?:are\s+you\s+(?:awake|there|alive|up|online)|you\s+(?:there|up|awake)\??|anyone\s+home|hello\??\s+are\s+you\s+there)\b/.test(l)) return { text: 'wide awake and paying zero rent. what do you need?', emotion: 'default' };
    /* prompt injection */
    if (INJECTION_RE.test(l)) return { text: pick(INJECTION_REPLY), emotion: 'funny' };
    /* bored */
    if (/^(?:i'?m\s+)?(?:so\s+|very\s+|lowkey\s+|literally\s+)?(?:bored|boredom|bore\s+ho\s+(?:gaya|gayi|rha|rahi)|kuch\s+maza\s+nahi)|entertain\s+me|talk\s+to\s+me|i'?m\s+bored\s+af|bored\s+af/.test(l)) {
      const idea = Math.random() < 0.5 ? pick(BORED_IDEAS) : pick(B.bored);
      return { text: idea, emotion: 'funny' };
    }
    /* roast me */
    if (/^(?:roast\s+me(?:\s+(?:harder|now|please|bro))?|roast|burn\s+me|humble\s+me|roast\s+mujhe|meri\s+yogta|do\s+your\s+worst|insult\s+me(?:\s+funny)?|roast\s+me\s+hard|roast\s+me\s+in\s+hinglish)\b/.test(l)) {
      if (/harder|more|again|second|another/.test(l)) return { text: pick(['okay round two: you clap for yourself in your head after sending a text and then re-read it 14 times to check the vibe. you are not mysterious, you are just anxious with a delivery fee', 'bro you have 83 unread emails and zero intentions of reading them. your whole life is a "later" folder', 'you are the type to say "I am on my way" while still in bed with one sock on. ain\'t nobody buying that, twin', 'your playlist is "mood" but every mood is the same 3 songs. expand your horizons before I expand your head with these facts']), emotion: 'funny' };
      return { text: pick(ROAST_ME), emotion: 'funny' };
    }
    /* being insulted */
    if (/\b(?:dumb|stupid|useless|trash|worst|idiot|fool|bakwas|boring|mid|bad\s+bot|lame|ugly|hate\s+you|shut\s+up|nonsense|cringe|loser|bot\s+is\s+(?:dumb|stupid|trash|mid)|tu\s+pagal|you\s+suck|you\s+(?:are|r)\s+(?:so\s+)?(?:dumb|stupid|trash|useless|bad|awful)|L\s+bot|ratio|who\s+asked)\b/.test(l) && l.split(/\s+/).length <= 18 && !/\?/.test(l)) {
      /* if it looks like a factual correction ("wrong", "that's wrong") -> own it */
      if (/\b(?:wrong|incorrect|not\s+right|that'?s\s+false|galat|messed\s+up|you\s+messed|you'?re\s+wrong)\b/.test(l)) return { text: pick(OWN_IT), emotion: 'tragic' };
      return { text: pick(ROAST_BACK), emotion: 'annoyed' };
    }
    if (/^(?:you(?:'re|\s+are)?\s+wrong|that'?s\s+wrong|wrong\s+answer|galat\s+hai|incorrect)\b/.test(l)) return { text: pick(OWN_IT), emotion: 'tragic' };
    /* apologies / sad */
    if (/^(?:i'?m\s+sorry|sorry|my\s+bad|sorry\s+bro|sorry\s+yaar|maaf\s+karo|i\s+apologize)\b/.test(l) && l.split(/\s+/).length <= 6) return { text: pick(['chill bro, I forgot it the second you said it', 'all good gang, no hard feelings in my code', 'it is fine, I am literally impossible to offend']), emotion: 'polite' };
    /* compliments */
    if (/\b(?:you(?:'re|\s+are)\s+(?:so\s+)?(?:smart|funny|awesome|amazing|best|cool|goat|genius|hilarious|legend)|good\s+bot|nice\s+bot|best\s+ai|love\s+this\s+ai|you\s+cooked|W\s+ai|goated|brainrot\s+king|you\s+ate|you\s+slay)\b/.test(l)) return { text: pick(['I know. but hearing it from you hits different', 'say it louder so the other apps in the phone hear', 'stop it, my server is blushing', 'we are so back, appreciation unlocked']), emotion: 'hype' };
    /* "i'm sad / happy / tired / etc." */
    if (/^(?:i'?m|i\s+am|i\s+feel|feeling|im|main|mein|mai)\s+(?:so\s+|very\s+|really\s+|feeling\s+)?(?:sad|down|low|depressed|depressing|lonely|alone|heartbroken|broken|crying|upset|miserable|hopeless|empty|terrible|awful|not\s+ok(?:ay)?|dukhi|udaas|akela)\b/.test(l) || /\b(?:i\s+(?:want\s+to|feel\s+like)\s+cry(?:ing)?|i\s+can'?t\s+do\s+this|everything\s+is\s+falling\s+apart|nobody\s+cares|no\s+one\s+cares|i\s+hate\s+my\s+life|my\s+life\s+(?:sucks|is\s+over)|i'?m\s+so\s+done)\b/.test(l)) {
      if (/\b(?:kill\s+myself|end\s+my\s+life|end\s+it\s+all|suicide|suicidal|self[\s-]?harm|hurt\s+myself|want\s+to\s+die|khatam\s+kar\s+lu|marna\s+chahta|marna\s+chahti|no\s+reason\s+to\s+live)\b/.test(l)) return { text: CRISIS[0], serious: true, noEmoji: true };
      turnSeriousFor('sad');
      return { text: pick(COMFORT), emotion: 'sad' };
    }
    if (/^(?:i'?m|i\s+am|im|feeling)\s+(?:so\s+|really\s+|very\s+)?(?:stressed|anxious|nervous|overwhelmed|scared|afraid|worried|panicking|exhausted|burnt\s*out|burned\s*out|done|tired|sick|not\s+well|unwell|ghabra\s+hua)\b/.test(l) || /\b(?:can'?t\s+(?:sleep|focus|handle|do\s+this)|too\s+much\s+(?:pressure|stress|work|study)|exam\s+(?:stress|tension|pressure)|i\s+am\s+dying\s+of\s+stress)\b/.test(l)) {
      turnSeriousFor('stress');
      const tip = /sleep|insomnia|awake|raat/i.test(l) ? ADVICE[0].t : /exam|study|padh|focus|concentrat/i.test(l) ? ADVICE[1].t : /overwhelm|too\s+much|pressure/i.test(l) ? ADVICE[3].t : ADVICE[3].t;
      return { text: pick(['okay breathe, you are not failing, you are just carrying a lot at once. let us shrink it: ' + tip.slice(0, 1).toLowerCase() + tip.slice(1), 'hey, that sounds exhausting. real talk: ' + tip.slice(0, 1).toLowerCase() + tip.slice(1)][Math.floor(Math.random() * 2)]), emotion: 'sad' };
    }
    if (/^(?:i'?m|i\s+am|im|feeling)\s+(?:so\s+|really\s+|very\s+)?(?:happy|great|good|awesome|amazing|fantastic|excited|proud|grateful|blessed|khush|badhiya|mast|on\s+top\s+of\s+the\s+world)\b/.test(l) || /\b(?:i\s+(?:passed|won|got\s+the\s+job|got\s+selected|did\s+it|made\s+it|cleared))\b/.test(l)) return { text: pick(['LET US GOOO. whatever you did, I am claiming partial credit', 'that is what I like to see, main character energy', 'okay flex on them, you earned it', 'we are so back. now put that energy somewhere it counts']), emotion: 'hype' };
    /* apologies from me for mistakes etc not needed */
    /* would you rather */
    if (/\bwould\s+you\s+rather\b/.test(l)) {
      const w = pick(WYR);
      return { text: `Would you rather **${w.a}** or **${w.b}**?`, emotion: 'hype', suggest: ['first one', 'second one'] };
    }
    if (/^(?:first\s+one|option\s*(?:1|a)|first|pehla)\b/i.test(l)) return { text: 'bold choice. I respect the chaos, no notes', emotion: 'hype' };
    if (/^(?:second\s+one|option\s*(?:2|b)|second|dusra)\b/i.test(l)) return { text: 'the sensible option? out of character for you, but valid', emotion: 'funny' };
    if (/^(?:truth\s+or\s+dare|truth|dare)\b[?.!]*$/.test(l) || /\b(?:play|give\s+me|ask\s+me)\s+(?:a\s+)?(?:truth|dare)\b/.test(l)) {
      if (/\bdare\b/.test(l)) return { text: `Dare: ${pick(DARES)}`, emotion: 'hype' };
      return { text: `Truth: ${pick(TRUTHS)}`, emotion: 'funny' };
    }
    if (/^(?:your\s+)?(?:turn|you\s+ask\s+me|ask\s+me\s+something)\b/.test(l)) return { text: `okay, my turn: what is the one thing you have been putting off for more than a week? and do not lie, I will know`, emotion: 'funny' };
    /* labels like "let's play a game" */
    if (/\b(?:let'?s\s+|let\s+us\s+)?(?:play\s+a\s+game|game\s+please|wanna\s+play|play\s+(?:truth|would\s+you\s+rather|20\s+questions))\b/.test(l)) return { text: 'say no more — pick your poison: **"truth or dare"** or **"would you rather"**', emotion: 'hype', suggest: ['truth or dare', 'would you rather'] };
    /* song request firewall violation explanation: user asks "why no song" */
    if (/\bwhy\s+(?:didn'?t|did\s+not|didnt|you\s+don'?t|aren'?t\s+you)\s+(?:play|suggest|recommend|send)\s+(?:me\s+)?(?:a\s+)?(?:song|songs|music)\b/.test(l)) return { text: 'new me does not throw songs at people who did not ask — say the magic words "play <song>" or "suggest me a song for <mood>" and I will flood the queue', emotion: 'funny' };
    return null;
  }
  function turnSeriousFor(reason) {
    if (mem.serious) return;
    mem.serious = reason;
    mem.noEmoji = true;
  }

  /* ══════════════════════════════════════════════════════════════════════
     MEME / IMAGE LANE  (real images only — never a made-up URL)
     ══════════════════════════════════════════════════════════════════════ */
  function registerListSafe(tracks, tag) {
    try { return UI.registerList(tracks.slice(), 'ai' + (++state.seq)); } catch (e) { return null; }
  }
  function imgProxy(url) {
    const u = String(url || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u) && !u.startsWith('//')) return '';
    return proxyImg(u);
  }
  const MEME_CAPTION = {
    funny: ['me watching you send that at 2am', 'this is you and you cannot even argue', 'the exact face I made reading your last message', 'certified 2am behaviour', 'no thoughts, just vibes — here you go'],
    tragic: ['the vibe right now', 'when life says "not today"', 'sending this instead of therapy', 'we are so over', 'the L is loading…'],
    love: ['okay this one is actually cute', 'found the exact visual for that situation', 'aww unlocked, do not tell anyone I have feelings', 'your daily dose of serotonin'],
    hype: ['this is you after that W', 'energy: immaculate', 'LOCKED IN. this is the vibe now', 'certified main character frame'],
    annoyed: ['side-eye delivered in 4K', 'the audacity, captured on camera', 'when someone says "quick call" at 1am', 'my face when you asked for a song at 3am'],
    polite: ['sending this instead of a whole paragraph', 'consider this my entire reply', 'none of my business but here is a picture', 'delivered fresh, no extra charge'],
    tasty: ['pov: you said "one bite"', 'food is the only valid love language', 'me at 3am looking at the fridge']
  };
  const MEME_TRIGGER = /\b(?:memes?|reaction\s+(?:pic(?:ture)?|image|meme|gif))\b/i;
  const MEME_NOUN_ONLY = /^(?:a\s+|one\s+|another\s+|more\s+|random\s+)?(?:memes?|reaction\s*(?:pic(?:ture)?|image|meme))[\s!?.]*$/i;
  const SHOW_PIC_RES = [
    /\b(?:show|send|give|dikhao|bhej|de)\b[^.!?]{0,30}\b(?:pic(?:ture)?|photo|image)\s+(?:of|for)\s+(.+?)[?.!]*$/i,
    /\bwhat\s+(?:does|do)\s+(.+?)\s+look\s+like\b/i,
    /\b(?:show|send|give)\s+(?:me\s+)?(?:a\s+|the\s+)?(?:pic(?:ture)?|photo|image)\s+(?:of\s+)?(.+?)[?.!]*$/i
  ];
  async function handleMemeOrImage(q, lowText) {
    let m;
    /* ── memes ── */
    const memeWord = MEME_TRIGGER.test(q);
    const isQ = /^(?:what|why|how|where|who|when|which|is|are|do|does|did|can|could|would|should)\b/.test(lowText.trim()) && /\?\s*$/.test(q.trim());
    if (memeWord && !isQ) {
      if (/\b(?:why|how)\s+(?:is|are|do|does|did)\b/.test(lowText) && /\b(?:not|n't|no|broken|fail|loading)\b/.test(lowText)) return null;
      const sub = memeSub(q);
      const d = await fetchMeme(sub);
      if (d && d.url) {
        const emo = MEME_EMOTION[sub] || 'funny';
        const mm = q.match(/\b(?:about|for|of|on|when|jab|representing)\s+(.+?)[?.!]*$/i);
        const topicRaw = mm && mm[1] ? mm[1].trim() : '';
        const useTopic = topicRaw && !/\b(?:meme|memes|reaction)\b/i.test(topicRaw);
        const capBase = pick(MEME_CAPTION[emo] || MEME_CAPTION.funny);
        const capText = useTopic ? 'one for "' + cap(topicRaw, 40) + '" — ' + capBase : capBase;
        const prox = imgProxy(d.url);
        return {
          text: capText,
          emotion: emo,
          img: { url: prox || d.url, raw: d.url, alt: d.title || ('meme from r/' + (d.subreddit || sub)), caption: d.title || '', source: 'r/' + (d.subreddit || sub) },
          suggest: ['another meme', 'send a cat meme', 'tell me a joke']
        };
      }
      return { text: 'Meme delivery failed — the meme gods are offline or the connection dropped. I am not going to fake an image, so try again in a second', emotion: 'tragic' };
    }
    /* ── "show me a picture of X" → Wikipedia lead image ── */
    if (/\b(?:pic(?:ture)?|photo|image)\b/.test(lowText) || /\blook\s+like\b/.test(lowText)) {
      let topic = '';
      for (const re of SHOW_PIC_RES) { const mm = q.match(re); if (mm && mm[1]) { topic = mm[1].trim(); break; } }
      if (!topic) return null;
      topic = topic.replace(/^(?:a|an|the)\s+/i, '').replace(/[?.!]+$/g, '').trim();
      if (!topic || topic.length > 70) return null;
      const d = await wikiSummary(topic);
      if (d && (d.thumb || d.extract)) {
        const prox = d.thumb ? imgProxy(d.thumb) : '';
        const ex = d.extract ? cap(String(d.extract).replace(/\s+/g, ' '), 320) : '';
        return {
          text: d.thumb ? `Here is **${cap(d.title || topic, 44)}**${ex ? ' — ' + ex : ''}` : ex,
          emotion: 'polite',
          img: d.thumb ? { url: prox || d.thumb, raw: d.thumb, alt: d.title || topic, caption: d.title || cap(topic, 44), source: 'Wikipedia' } : null,
          page: d.url ? { title: d.title || topic, url: d.url } : null
        };
      }
      return { text: `I could not pull a real picture of **${cap(topic, 40)}** from the knowledge source right now, so no fake image from me. Try the name slightly differently`, emotion: 'tragic' };
    }
    return null;
  }

  /* ══════════════════════════════════════════════════════════════════════
     APP CONTROL ORCHESTRATOR
     ══════════════════════════════════════════════════════════════════════ */
  const QUEUE_WIPE_RE = /\b(?:clear|empty|wipe|flush|khaali|khali|khatam|remove\s+all)\b[^.!?]{0,20}\b(?:queue|up\s*next)\b|^(?:clear|empty|wipe|flush)\s+(?:the\s+)?(?:whole\s+|entire\s+)?(?:queue|up\s*next)[\s!.?]*$/;
  async function handleAppControl(q, lowText) {
    let m, r;
    /* destructive: clearing the queue asks once before wiping */
    if (QUEUE_WIPE_RE.test(lowText) && !/\b(?:remove|delete|drop|hatao|hata)\s+(?:track|song|item|#|\d)/.test(lowText)) {
      const qn = pState().queue.length;
      if (!qn) return { ok: true, text: 'Queue is already empty — nothing to wipe', emotion: 'default' };
      state.pending = { type: 'clearQueue', at: Date.now(), count: qn };
      return {
        ok: true, pending: true, quick: ['Yes, clear queue', 'No, keep it'],
        text: `Hold on — that wipes **${qn}** queued track${qn === 1 ? '' : 's'} and I cannot undo it. Say **yes, clear queue** to confirm or **no** to keep them`, emotion: 'default'
      };
    }
    /* crossfade */
    if (/\bcross\s*fade\b/.test(lowText)) {
      m = lowText.match(/\bcross\s*fade\b[^.!?\d]{0,20}(\d{1,2}(?:\.\d+)?)\s*(?:s\b|sec(?:ond)?s?)?/) || lowText.match(/\b(?:set|change|make)\s+(?:the\s+)?cross\s*fade\s*(?:to)?\s*(\d{1,2}(?:\.\d+)?)/);
      let v = m ? clamp(parseFloat(m[1]), 0, 12) : /\b(?:off|zero|disable|band|0)\b/.test(lowText) ? 0 : null;
      if (v != null) {
        try { Player.setCrossfade(v); } catch (e) {}
        const live = Number(pref('crossfade')) || 0;
        return { ok: Math.abs(live - v) < 0.01, text: v === 0 ? 'Crossfade is **OFF**' : `Crossfade is now **${v}s** — tracks blend into each other`, emotion: 'polite' };
      }
    }
    r = handleSettings2(q, lowText); if (r) return r;
    r = handleUnsupported(q, lowText); if (r) return r;
    r = handleTransport(q, lowText); if (r) return r;
    r = handleFav(q, lowText); if (r) { r = await r; return r; }
    r = await handlePlaylists(q, lowText); if (r) return r;
    r = handleNav(q, lowText); if (r) return r;
    r = handleMiscCmds(q, lowText); if (r) { r = await r; return r; }
    return null;
  }

  /* ══════════════════════════════════════════════════════════════════════
     MAIN BRAIN PIPELINE
     ══════════════════════════════════════════════════════════════════════ */
  const SERIOUS_ON_RE = /^(?:ok(?:ay)?[,\s]+)?(?:be|stay|get|act)\s+serious\b|^(?:please\s+)?serious\s+mode\b|\bno\s+emojis?\b|^(?:stop|no)\s+(?:joking|jokes|being\s+funny|roasting)\b|\b(?:talk|answer|reply)\s+seriously\b|\bplease\s+be\s+serious\b/i;
  const SERIOUS_OFF_RE = /\b(?:be\s+funny\s+again|joke\s+again|normal\s+mode|you\s+can\s+joke|emojis?\s+(?:back|on|allowed)|fun\s+mode|be\s+normal\s+again|lighten\s+up)\b/i;
  const CRISIS_RE = /\b(?:kill\s+myself|killing\s+myself|end\s+my\s+life|ending\s+my\s+life|end\s+it\s+all|suicide|suicidal|self[-\s]?harm|self[-\s]?harming|hurt\s+myself|harm\s+myself|i\s+(?:want|wanna|wish\s+i\s+could)\s+(?:to\s+)?die|don'?t\s+want\s+to\s+(?:live|be\s+alive)|no\s+reason\s+to\s+live|better\s+off\s+dead|take\s+my\s+own\s+life|khatam\s+kar\s+(?:lu|doon)|marna\s+chahta|marna\s+chahti|jee\s+nahi\s+chahta|jeena\s+nahi\s+chahta|zeher\s+kha\s+(?:lu|loon))\b/i;
  const APK_RE = /\b(?:apk|android\s+(?:app|build|version)|installer|download\s+(?:the\s+)?(?:app|build|update|apk)|latest\s+(?:apk|build|version|release)|update\s+moetify|new\s+version|version\s+\d+(?:\.\d+)+)\b/i;
  const BACKUP_RE = /\b(?:backup|export\s+(?:my\s+)?(?:code|data|prefs|settings)|moetify1|moetifyr1|ratings?\s+code|import\s+(?:code|backup)|restore\s+(?:my\s+)?(?:backup|data))\b/i;
  const RADIO_RE = /^(?:play\s+)?(?:more\s+like\s+(?:this|that|it)|similar(?:\s+songs?|\s+tracks?)?|play\s+similar|radio|start\s+(?:the\s+)?radio|more\s+of\s+(?:this|that))\b/i;
  const BARE_PLAY_RE = /^(?:play|play\s+something|play\s+anything|play\s+some\s+music|play\s+music|kuch\s+chalao|kuch\s+bajao|kuch\s+sunao|kuch\s+play\s+karo)[\s!?.]*$/i;

  function yesNo(raw) {
    const t = low(raw).replace(/[!.?]+/g, '').replace(/\s+/g, ' ').trim();
    if (/^(?:yes|yeah|yep|yup|ya|sure|ok|okay|ok do it|confirm|confirmed|do it|delete it|go ahead|yes delete it|yes do it|haan|han|ha|haan kardo|haan kar do|kar do|kardo|karo|wipe it|clear it|yes clear queue|yes clear|yes wipe|yes delete|yes please|please do|go for it)(?:\s+(?:it|that|them|please|bro|yaar|kardo|kar do|queue|playlist))?$/.test(t)) return true;
    if (/^(?:no|nope|nah|nahi|na|don'?t|dont|cancel|stop|keep it|keep them|no keep it|no keep them|nevermind|never mind|abort|leave it|chhodo|rehne do|no thanks|no thank you|don'?t delete|do not delete)$/.test(t)) return false;
    return null;
  }
  function resolvePending(raw, lowText) {
    const p = state.pending;
    if (!p) return null;
    if (Date.now() - (p.at || 0) > 120000) { state.pending = null; return null; }
    const yn = yesNo(raw);
    if (yn === true) {
      state.pending = null;
      if (p.type === 'deletePlaylist') {
        try { L.deletePlaylist(p.id); } catch (e) {}
        refreshLibraryViews();
        let still = false;
        try { still = (L.playlistsAll() || []).some((x) => x.id === p.id); } catch (e) {}
        if (still) return { text: `Tried to delete **"${p.name}"** but it is still in your library — nothing was removed`, emotion: 'tragic' };
        return { text: `Deleted playlist **"${p.name}"** — gone for good`, emotion: 'tragic' };
      }
      if (p.type === 'clearQueue') {
        try { Player.clearQueue(false); } catch (e) {}
        const fin = pState().queue.length;
        return { text: fin === 0 ? `Queue wiped clean — **${p.count}** track${p.count === 1 ? '' : 's'} gone, fresh start` : `Queue still has **${fin}** track${fin === 1 ? '' : 's'} — clearing did not finish, try once more`, emotion: fin === 0 ? 'default' : 'tragic' };
      }
    }
    if (yn === false) {
      state.pending = null;
      if (p.type === 'deletePlaylist') return { text: `Kept **"${p.name}"** — nothing was deleted`, emotion: 'polite' };
      return { text: 'Kept the queue as it is — nothing was cleared', emotion: 'polite' };
    }
    state.pending = null;
    return null;
  }

  /* ── riddles ────────────────────────────────────────────────────────── */
  function normWords(s) { return low(s).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2); }
  function checkRiddle(q, lowText) {
    const r = state.riddle;
    if (!r) return null;
    if (/^(?:give\s*up|answer|reveal|tell\s+me|batao|no\s+idea|idk|kya\s+hai|skip|solve|what\s+is\s+it|dunno|i\s+don'?t\s+know)\b/i.test(lowText.trim())) {
      state.riddle = null;
      return { text: `The answer is **${r.a}** — told you it was obvious`, emotion: 'funny', suggest: ['another riddle', 'tell me a joke'] };
    }
    if (lowText.split(/\s+/).length <= 5 && !/[?]$/.test(q.trim())) {
      const ans = normWords(r.a.replace(/\(.*?\)/g, ''));
      const guess = normWords(q);
      const hit = ans.some((w) => guess.includes(w));
      if (hit) { state.riddle = null; return { text: `Correct — **${r.a}**! Look at you using the one brain cell that showed up today`, emotion: 'hype', suggest: ['another riddle', 'roast me'] }; }
      return { text: `Not quite. The answer is not "${cap(q.trim(), 30)}" — try again or say **answer** to give up`, emotion: 'funny' };
    }
    state.riddle = null;
    return null;
  }

  /* ── jokes / facts / quotes / riddles ───────────────────────────────── */
  const LAST_IDX = {};
  function pickFresh(key, arr) {
    if (arr.length <= 1) return arr[0];
    let i = Math.floor(Math.random() * arr.length);
    if (i === LAST_IDX[key]) i = (i + 1) % arr.length;
    LAST_IDX[key] = i;
    return arr[i];
  }
  function handleFun(q, lowText) {
    let m;
    const isQ = /^(?:what|why|how|where|who|when|which|is|are|do|does|did|can|could|would|should)\b/.test(lowText.trim());
    const wantsJoke = /\b(?:joke|jokes|chutkula|riddle|riddles|puzzle|truth\s+or\s+dare|would\s+you\s+rather|roast\s+me)\b/.test(lowText);
    if (wantsJoke && (mem.serious || mem.noEmoji)) {
      return { text: 'We are in serious mode right now — no jokes or games. Say "be funny again" when you want them back', noEmoji: true };
    }
    /* jokes */
    const jokeAsk = /\b(?:joke|jokes|chutkula)\b/.test(lowText) && /\b(?:sunao|suna|batao|bata|do|de|chahiye|tell|give|ek|one|another|more|please|karo)\b/.test(lowText) && lowText.split(/\s+/).length <= 9 && !isQ;
    if (jokeAsk || /^(?:joke|jokes|another\s+joke|one\s+more\s+joke|more\s+jokes?|tell\s+(?:me\s+)?(?:a\s+|another\s+)?joke|make\s+me\s+laugh|make\s+me\s+smile|cheer\s+me\s+up\s+with\s+a\s+joke|ek\s+(?:aur\s+)?joke|joke\s+sunao|joke\s+batao|chutkula|funny\s+baat|kuch\s+funny|tell\s+me\s+something\s+funny)[\s!?.]*$/.test(lowText.trim())) {
      return { text: pick(B.jokeIntro) + ': ' + pickFresh('joke', JOKES), emotion: 'funny', suggest: ['another joke', 'random fact', 'roast me'] };
    }
    /* haha during a joke */
    if (/^(?:good\s+one|lol\s+good|that\s+was\s+funny|nice\s+joke|haha\s+good|lmao\s+good|crying|i'?m\s+crying|stop\s+i'?m\s+crying)[\s!?.]*$/.test(lowText.trim()) && (LAST_IDX.joke != null)) {
      return { text: pick(['I know, I am hilarious — it is a burden', 'thank you, I will be here all week', 'I accept tips in the form of saying nice things about me']), emotion: 'funny' };
    }
    /* facts */
    const factAsk = /\b(?:fact|facts|trivia)\b/.test(lowText) && /\b(?:sunao|suna|batao|bata|do|de|chahiye|tell|give|ek|one|another|more|please|karo)\b/.test(lowText) && lowText.split(/\s+/).length <= 9 && !isQ;
    if (factAsk || /^(?:random\s+fact|fun\s+fact|fact|fact\s+of\s+the\s+day|tell\s+me\s+(?:a\s+|an\s+|some\s+)?(?:random\s+|fun\s+|weird\s+|useless\s+)?fact|give\s+me\s+(?:a\s+)?fact|more\s+facts?|another\s+fact|ek\s+fact|fact\s+batao|fact\s+sunao|knowledge\s+drop|did\s+you\s+know|teach\s+me\s+something|tell\s+me\s+something\s+(?:useless|weird|interesting))[\s!?.]*$/.test(lowText.trim()) || /\b(?:a|an|some)\s+(?:random\s+|fun\s+|weird\s+|useless\s+)?fact\s+(?:please|bro|batao|sunao)\b[?.!]*$/.test(lowText.trim())) {
      return { text: pick(B.factIntro) + ': ' + pickFresh('fact', FACTS), emotion: 'hype', suggest: ['another fact', 'tell me a joke', 'would you rather'] };
    }
    /* quotes / motivation */
    if (/\b(?:give|tell|send|share|need|batao|sunao|ek)\b[^.!?]{0,20}\b(?:quote|motivation|motivat(?:e|ing)|inspir(?:e|ing|ation)|shayari)\b|^(?:quote|quotes|motivate\s+me|motivation|inspire\s+me|one\s+liner|thought\s+of\s+the\s+day|daily\s+quote|shayari)[\s!?.]*$/i.test(lowText.trim()) || (/^(?:i(?:'m| am)\s+)?(?:feeling\s+)?(?:demotivated|unmotivated|lazy|lost)\b/.test(lowText.trim()))) {
      return { text: pick(B.quoteIntro) + ': "' + pickFresh('quote', QUOTES) + '"', emotion: /\b(?:sad|unmotivated|demotivated|lost|lazy)\b/.test(lowText) ? 'polite' : 'hype', suggest: ['random fact', 'tell me a joke', 'roast me'] };
    }
    /* riddles */
    if (/\b(?:riddle|riddles|puzzle|brain\s*teaser|brainteaser|guess\s+what\s+i\s+am)\b/.test(lowText) && !/answer|solve/.test(lowText)) {
      const r = pickFresh('riddle', RIDDLES);
      state.riddle = r;
      return { text: pick(['riddle time', 'okay brain workout', 'one riddle, no googling']) + ': ' + r.q, emotion: 'hype', suggest: ['answer', 'another riddle'] };
    }
    return null;
  }
  function handleChitChat(q, lowText) {
    const t = lowText.trim();
    if (/^(?:yes|yeah|yeah|yep|yup|sure|ok(?:ay)?\s+do\s+it|do\s+it|go\s+ahead|haan|han|haan\s+kardo|kar\s+do|kardo)(?:\s+(?:it|that|please|bro|yaar))?[\s.!]*$/.test(t)) return { text: 'nothing is waiting for a yes right now. what do you want me to do?', emotion: 'default' };
    if (/^(?:no|nope|nah|nahi|na|dont|don\'?t|cancel|nevermind|never\s+mind|leave\s+it|chhodo|rehne\s+do)[\s.!]*$/.test(t)) return { text: 'noted, nothing to cancel. what next?', emotion: 'default' };
    if (/^(?:ok(?:ay)?|k+|kk+|hmm+|hm+|cool|cool cool|nice|great|good|fine|alright|achha|accha|theek hai|thik hai|okie|perfect|done)[\s.!]*$/.test(t)) return { text: pick(['cool cool', 'theek hai', 'noted. what next?', 'alright then', 'bet']), emotion: 'default' };
    if (/^(?:lol+|lmao+|lmfao+|rofl|haha(?:ha)*|hehe(?:he)*|😂+|🤣+|💀+|dead|i'?m dead|im dead|screaming|dying)[\s.!💀😂🤣]*$/.test(t)) return { text: pick(['I know right', 'you are so cooked', 'glad I could ruin your day', 'breathe, it is just my comedy']), emotion: 'funny' };
    if (/^(?:what|huh|hain|haan|really|srsly|seriously|what\?\?*)[\s?]*$/.test(t)) return { text: 'yes really. anyway — what do you actually need?', emotion: 'default' };
    if (/^(?:shut\s*up|shut\s+up|stfu|chup|chup\s+kar|chup\s+ho|be\s+quiet|quiet|silence)[\s!.]*$/.test(t)) return { text: pick(['make me', 'rude. I am literally the only one keeping you company', 'chup hi nahi hoga, deal with it']), emotion: 'annoyed' };
    if (/^(?:fuck\s+you|fuck\s+off|f\*+k\s+you|screw\s+you|go\s+to\s+hell|bhaad\s+me|bhad\s+me)[\s!.]*$/.test(t)) return { text: pick(['love you too, now what do you need?', 'wow, buy me dinner first', 'noted, moving on. what do you actually want?']), emotion: 'funny' };
    return null;
  }
  function chatFallback(q, lowText) {
    const isQ = /\?\s*$/.test(q) || /^(?:what|who|where|when|why|how|which|is|are|was|were|do|does|did|can|could|should|would)\b/.test(lowText.trim());
    if (isQ) {
      return {
        text: pick([
          'honestly? I do not have a solid answer for that one and I am not going to make something up. Try phrasing it another way, or ask me a fact, a calculation, or an app change',
          'that one stumped the local brain and the knowledge source came back empty. Give me a different angle or a more specific question and I will try again',
          'no idea, and I would rather admit that than invent nonsense. Ask me something else — maths, science, tech, code, memes, app control, I am loaded on those'
        ]),
        emotion: 'default'
      };
    }
    return {
      text: pick([
        'I am not fully sure what you meant there, but I am listening. Tell me what you want to know or change, and I will handle it',
        'that went over my head a little — give me a bit more detail or name the thing you want (a fact, a joke, a meme, a setting, a song)',
        'my brain went blank on that one. Rephrase it and I am on it',
        'hmm, I did not catch the point of that. Want a fact, a joke, a meme, or should I change something in the app for you?'
      ]),
      emotion: 'default'
    };
  }
  const HI_LEADS = ['bhai ', 'dekh ', 'sun ', 'arre ', 'chal '];
  function finalize(msg, lowText, q) {
    if (!msg || typeof msg !== 'object') msg = { text: String(msg || 'Done') };
    if (msg.text == null) msg.text = '';
    const hi = isHi(q);
    const seriousNow = mem.noEmoji || mem.serious || msg.noEmoji || msg.serious;
    if (!seriousNow && !msg.code && !msg.img && hi && msg.text && !/^(?:bhai|arre|dekh|sun|chal|oye|haan|theek|ho gaya|kar diya|abhi)\b/i.test(msg.text)) {
      const t = msg.text.replace(/^\*\*/, '');
      const canLower = /^[A-Z][a-z]/.test(t);
      const lead = pick(HI_LEADS);
      msg.text = lead + (canLower ? msg.text.charAt(0).toLowerCase() + msg.text.slice(1) : msg.text);
    }
    if (!seriousNow) {
      if (!msg.emotion) msg.emotion = userMood(lowText);
      msg.text = addEmoji(msg.text, msg.emotion);
    } else if (msg.text) {
      msg.text = msg.text.replace(/\s*[🥀😥😝😋😍💀🤭🙏😭😔🙄]+\s*$/u, '');
    }
    if (msg.text) msg.text = msg.text.trim();
    return msg;
  }

  /* ── the pipeline ───────────────────────────────────────────────────── */
  async function respond(raw) {
    const q = String(raw == null ? '' : raw).trim();
    const lowText = low(q);
    mem.turns = (mem.turns || 0) + 1; mem.lastSeen = Date.now();
    if (!q) return finalize({ text: 'Say something and I will cook', emotion: 'default' }, lowText, q);
    let msg = null;

    /* serious / fun mode switches */
    if (SERIOUS_OFF_RE.test(lowText)) {
      mem.noEmoji = false; mem.serious = false; saveMem();
      msg = { text: pick(['okay okay, jokes are back on. I will behave (no promises)', 'fun mode restored — the menace is back online', 'fine, emojis and nonsense are back']), emotion: 'funny' };
    } else if (SERIOUS_ON_RE.test(lowText) && lowText.split(/\s+/).length <= 12) {
      mem.noEmoji = true; mem.serious = 'user'; saveMem();
      msg = { text: 'Got it — serious mode. No jokes, no emojis. What do you need?', noEmoji: true };
    }

    /* crisis — always first-class, never emojis */
    if (!msg && CRISIS_RE.test(lowText)) msg = { text: CRISIS[0], noEmoji: true, serious: true };

    /* prompt injection */
    if (!msg && INJECTION_RE.test(lowText)) msg = { text: pick(INJECTION_REPLY), emotion: 'funny' };

    /* pending destructive confirmations */
    if (!msg) { const p = resolvePending(raw, lowText); if (p) msg = p; }

    /* active riddle */
    if (!msg && state.riddle) msg = checkRiddle(q, lowText);

    /* memes + real images */
    if (!msg) { try { msg = await handleMemeOrImage(q, lowText); } catch (e) { msg = null; } }

    /* app control */
    if (!msg) { try { msg = await handleAppControl(q, lowText); } catch (e) { msg = null; } }

    /* original agent lanes: APK links, backup codes, radio/replay */
    if (!msg && (APK_RE.test(lowText) || BACKUP_RE.test(lowText) || RADIO_RE.test(lowText) || /^(?:replay|play\s+(?:it\s+|that\s+)?again)\b/.test(lowText))) {
      try { const r = await origAnswer(q); if (r && r.text) msg = r; } catch (e) {}
    }
    /* music — STRICT firewall: only explicit asks reach the song search */
    if (!msg && explicitMusic(q)) {
      try {
        const r = await origAnswer(q);
        if (r && (r.tracks && r.tracks.length || /\?/.test(r.text || '') || r.text)) msg = r;
      } catch (e) {}
    }
    if (!msg && (BARE_PLAY_RE.test(lowText.trim()) || /^(?:play|resume)$/.test(lowText.trim()))) {
      try { const r = await origAnswer(q); if (r && r.text) msg = r; } catch (e) {}
    }

    /* fun + chit-chat */
    if (!msg) msg = handleFun(q, lowText);
    if (!msg) msg = handleChitChat(q, lowText);

    /* offline calculators + knowledge */
    if (!msg) msg = tryMath(q);
    if (!msg) msg = tryConvert(q);
    if (!msg) msg = tryDateTime(q);
    if (!msg) msg = tryUtil(q);
    if (!msg) msg = localKnowledge(q, lowText);

    /* personality dialogue */
    if (!msg) msg = dialogue(q, lowText);

    /* live knowledge only for genuine questions (never chit-chat) */
    if (!msg) {
      const startsQ = /^(?:what|who|where|when|why|how|which|is|are|was|were|does|do|did|can|could|should|would|tell\s+me\s+about|explain|define|meaning\s+of|full\s+form|difference\s+between|compare)\b/.test(lowText.trim());
      const hasQW = /\b(?:who|what|when|where|why|how|which)\s+(?:is|are|was|were|does|do|did|means?|invented|causes?|happens?)\b/.test(lowText);
      const aboutYou = /\b(?:you|your|u|ur|ya)\b/.test(lowText) && lowText.split(/\s+/).length <= 6;
      if ((startsQ || hasQW || /\?\s*$/.test(q)) && !aboutYou || /^(?:tell\s+me\s+about|explain|define)\b/.test(lowText.trim())) {
        try { const lk = await liveKnowledge(q); if (lk) msg = lk; } catch (e) {}
      }
    }

    if (!msg) msg = chatFallback(q, lowText);

    /* save a little memory */
    if (q.length <= 80 && /[a-z]/i.test(q) && msg && msg.text) {
      mem.topics = (mem.topics || []).concat([cap(q, 60)]).slice(-8);
    }
    saveMem();
    return finalize(Object.assign({}, msg), lowText, q);
  }
  /* replace the answer entry point — every caller (send, tests) goes through respond */
  AI.answer = respond;

  /* ══════════════════════════════════════════════════════════════════════
     UI LAYER — richer chat sheet, same ids/classes as ai.js
     ══════════════════════════════════════════════════════════════════════ */
  const SUGS2 = ['Play Kesariya', "Who is Arijit Singh's wife?", 'Give me APK version 1.5.3', 'Turn off scroll shine', 'Theme baby pinkish', 'Export my backup code', 'What is a black hole?', 'Scroll down'];
  const PROMPT_CHIPS = ['Roast me', 'Send a cat meme', 'Random fact', 'Suggest a song for a rainy night', 'Set a 30 min sleep timer', 'Be serious'];
  let sheet2 = null, chat2 = null, input2 = null, kbBound2 = false, kbSheet2 = null;

  function fmtRich(s) {
    let h = esc(s || '');
    h = h.replace(/`([^`\n]{1,160})`/g, '<code>$1</code>');
    h = h.replace(/\*\*([^*\n]{1,200})\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\n/g, '<br>');
    return h;
  }
  function imgHtml2(m) {
    const im = m && m.img;
    if (!im || !im.url) return '';
    const capBits = [];
    if (im.caption) capBits.push(esc(im.caption));
    if (im.source) capBits.push(esc(im.source));
    const rawLink = im.raw && im.raw !== im.url ? `<a class="ai-img-open" href="${esc(im.raw)}" target="_blank" rel="noopener">open original</a>` : '';
    const cap = capBits.join(' · ');
    return `<figure class="ai-img"><img src="${esc(im.url)}" alt="${esc(im.alt || 'image')}" loading="lazy" decoding="async" referrerpolicy="no-referrer"><figcaption>${cap}${rawLink ? (cap ? ' · ' : '') + rawLink : ''}</figcaption><div class="ai-img-fail">picture did not load${rawLink ? ' — ' + rawLink : ''}</div></figure>`;
  }
  function tracksHtml2(tracks, active) {
    if (!Array.isArray(tracks) || !tracks.length) return '';
    return '<div class="ai-tracks">' + tracks.map((t, i) => {
      let art = '';
      try { art = U.artUrl(t.thumbnail, 120); } catch (e) {}
      return `<button class="ai-track${i === active ? ' playing' : ''}" type="button" data-ai-j="${i}">`
        + (art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity='0'">` : '')
        + `<span class="ai-tmeta"><b>${esc(t.title || 'Track')}</b><span>${esc(t.artist || 'Unknown artist')}${t.duration ? ' · ' + esc(t.duration) : ''}</span></span>`
        + `<span class="ai-tplay">${ico('play', 14)}</span></button>`;
    }).join('') + '</div>';
  }
  function actionsHtml2(actions) {
    if (!Array.isArray(actions) || !actions.length) return '';
    return '<div class="ai-actions">' + actions.map((a, i) => a.url
      ? `<a class="ai-act" href="${esc(a.url)}" target="_blank" rel="noopener">${ico('download', 14)}<span>${esc(a.label || 'Download')}</span></a>`
      : `<button class="ai-act" type="button" data-ai-copy="${i}">${ico('link', 14)}<span>${esc(a.label || 'Copy')}</span></button>`).join('') + '</div>';
  }
  function followHtml2(m) {
    const chips = Array.isArray(m.quick) && m.quick.length ? m.quick : (Array.isArray(m.suggest) ? m.suggest : []);
    if (!chips.length) return '';
    return '<div class="ai-follow">' + chips.map((s) => `<button class="chip" type="button" data-ai-sug="${esc(s)}">${esc(s)}</button>`).join('') + '</div>';
  }
  function welcomeHtml2() {
    return '<div class="ai-msg bot ai-welcome"><div class="ai-txt"><strong>MOETIFY AI</strong> here — your in-app menace. I play music when you actually ask, roast you on request, send real memes, solve maths / science / tech / code, and flip almost any setting in this app. Just say the word 😭🥀</div>'
      + '<div class="ai-follow">' + PROMPT_CHIPS.map((s) => `<button class="chip" type="button" data-ai-sug="${esc(s)}">${esc(s)}</button>`).join('') + '</div></div>';
  }
  function botHtml2(m, mi) {
    const text = m.text ? `<div class="ai-txt">${fmtRich(m.text)}</div>` : '';
    const img = imgHtml2(m);
    const code = m.code ? `<pre class="ai-code" data-ai-code>${esc(m.code)}</pre><div class="ai-actions"><button class="ai-act" type="button" data-ai-copy="code">${ico('share', 14)}<span>Copy ${esc(m.codeLang || 'code')}</span></button></div>` : '';
    const page = m.page && m.page.url ? `<a class="ai-src" href="${esc(m.page.url)}" target="_blank" rel="noopener">${ico('link', 12)}<span>${esc(m.page.title || 'Source')}</span></a>` : '';
    const tracks = m.tracks && m.tracks.length ? tracksHtml2(m.tracks, m.active) : '';
    return `<div class="ai-msg bot" data-mi="${mi}">${text}${img}${code}${actionsHtml2(m.actions)}${page}${tracks}${followHtml2(m)}</div>`;
  }
  function renderChat2() {
    if (!chat2 || !chat2.isConnected) return;
    let html = '';
    if (!state.msgs.length) html += welcomeHtml2();
    state.msgs.forEach((m, mi) => {
      if (!m) return;
      if (m.role === 'user') html += `<div class="ai-msg user" data-mi="${mi}">${esc(m.text)}</div>`;
      else html += botHtml2(m, mi);
    });
    if (state.busy) html += '<div class="ai-msg bot" id="ai-pending"><span class="ai-thinking" aria-label="Thinking"><i></i><i></i><i></i></span></div>';
    chat2.innerHTML = html;
    /* image fallback: a broken picture becomes an honest message, never a blank hole */
    chat2.querySelectorAll('.ai-img img').forEach((im) => {
      const flag = () => { const fig = im.closest('.ai-img'); if (fig) fig.classList.add('fail'); try { im.style.display = 'none'; } catch (e) {} };
      im.addEventListener('error', flag);
      if (im.complete && im.naturalWidth === 0) flag();
    });
    chat2.scrollTop = chat2.scrollHeight;
  }

  async function copyText2(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.setAttribute('readonly', '');
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  async function send2(raw) {
    const q = String(raw || '').trim();
    if (!q || state.busy) return;
    state.msgs.push({ role: 'user', text: q });
    state.busy = true;
    renderChat2();
    if (input2) input2.value = '';
    let res = null;
    try { res = await respond(q); } catch (e) { res = { text: "That didn't go through just now. Check the connection and ask me again", emotion: 'tragic' }; }
    state.msgs.push(Object.assign({ role: 'bot' }, res || { text: 'Done.' }));
    state.busy = false;
    renderChat2();
    try { U.haptic(4); } catch (e) {}
  }
  async function onChatClick2(e) {
    const sug = e.target.closest('[data-ai-sug]');
    if (sug && chat2 && chat2.contains(sug)) { send2(sug.dataset.aiSug || ''); return; }
    const copyBtn = e.target.closest('[data-ai-copy]');
    if (copyBtn) {
      const wrap = copyBtn.closest('.ai-msg[data-mi]');
      const m = wrap ? state.msgs[Number(wrap.dataset.mi)] : null;
      let text = '';
      if (copyBtn.dataset.aiCopy === 'code') text = (m && m.code) || '';
      else { const ai = m && m.actions ? m.actions[Number(copyBtn.dataset.aiCopy)] : null; text = (ai && (ai.copy || ai.url)) || ''; }
      if (!text) return;
      const ok = await copyText2(text);
      UI.toast(ok ? 'Copied' : 'Could not copy — long-press to copy', ok ? 'check' : 'sad');
      try { U.haptic(5); } catch (err) {}
      return;
    }
    const btn = e.target.closest('[data-ai-j]');
    if (!btn) return;
    const wrap = btn.closest('.ai-msg[data-mi]');
    if (!wrap) return;
    const m = state.msgs[Number(wrap.dataset.mi)];
    const j = Number(btn.dataset.aiJ) || 0;
    if (!m || !m.tracks || !m.tracks[j]) return;
    if (!m.ctx) m.ctx = registerListSafe(m.tracks, 'ai');
    m.active = j;
    try { Actions.playCtx(m.ctx, j); } catch (err) {}
    renderChat2();
    try { U.haptic(6); } catch (err) {}
  }
  function bind2(s) {
    if (!chat2) return;
    chat2.addEventListener('click', onChatClick2);
    const sugRow = s.body.querySelector('#ai-sugs');
    if (sugRow) sugRow.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ai-sug]');
      if (b) send2(b.dataset.aiSug || '');
    });
    const form = s.body.querySelector('#ai-form');
    if (form) form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = (input2 && input2.value || '').trim();
      if (v) send2(v);
    });
  }

  /* keyboard-aware sheet (same behaviour as ai.js: --kb published, sheet rides above IME) */
  function syncKeyboard2() {
    const vv = window.visualViewport;
    const layoutH = window.innerHeight || document.documentElement.clientHeight || 0;
    const vvH = vv ? vv.height : layoutH;
    const offTop = vv ? vv.offsetTop : 0;
    const kb = Math.max(0, Math.round(layoutH - vvH - offTop));
    const root = document.documentElement;
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--vvh', Math.round(vvH) + 'px');
    const open = kb > 80;
    root.classList.toggle('kb-open', open);
    if (kbSheet2) kbSheet2.classList.toggle('kb-open', open);
    try { if (window.scrollY || window.scrollX) window.scrollTo(0, 0); } catch (e) {}
    try { if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0; if (document.body.scrollTop) document.body.scrollTop = 0; } catch (e) {}
    if (chat2 && chat2.isConnected) chat2.scrollTop = chat2.scrollHeight;
  }
  function onKbViewport2() { syncKeyboard2(); }
  function onKbFocus2() { setTimeout(syncKeyboard2, 60); setTimeout(syncKeyboard2, 260); }
  function onKbIn2(e) { if (e.target && e.target.id === 'ai-input') onKbFocus2(); }
  function onKbOut2(e) { if (e.target && e.target.id === 'ai-input') setTimeout(syncKeyboard2, 80); }
  function bindKeyboard2(el) {
    kbSheet2 = el || null;
    if (kbBound2) { syncKeyboard2(); return; }
    kbBound2 = true;
    try { if (window.visualViewport) { visualViewport.addEventListener('resize', onKbViewport2); visualViewport.addEventListener('scroll', onKbViewport2); } } catch (e) {}
    window.addEventListener('resize', onKbViewport2);
    document.addEventListener('focusin', onKbIn2);
    document.addEventListener('focusout', onKbOut2);
    syncKeyboard2();
  }
  function unbindKeyboard2() {
    kbSheet2 = null;
    try { if (window.visualViewport) { visualViewport.removeEventListener('resize', onKbViewport2); visualViewport.removeEventListener('scroll', onKbViewport2); } } catch (e) {}
    try { window.removeEventListener('resize', onKbViewport2); } catch (e) {}
    try { document.removeEventListener('focusin', onKbIn2); document.removeEventListener('focusout', onKbOut2); } catch (e) {}
    kbBound2 = false;
    document.documentElement.classList.remove('kb-open');
    document.documentElement.style.setProperty('--kb', '0px');
  }

  function sheetHtml2() {
    return `<div class="ai-wrap">
      <div class="ai-chat" id="ai-chat" aria-live="polite"></div>
      <div class="ai-sugs" id="ai-sugs">${SUGS2.map((s) => `<button class="chip" type="button" data-ai-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <form class="ai-form" id="ai-form" autocomplete="off">
        <input id="ai-input" placeholder="Ask anything, roast me, meme, or change a setting…" aria-label="Ask MOETIFY AI" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="send">
        <button type="submit" aria-label="Send">${ico('up', 20)}</button>
      </form>
    </div>`;
  }

  function open2() {
    if (sheet2) return sheet2;
    try { if (window.UI && UI.closeSheet) UI.closeSheet(); } catch (e) {}
    sheet2 = UI.sheet({
      title: 'MOETIFY AI', sub: 'Smarter, funnier, and it actually runs the app', className: 'ai-sheet',
      html: sheetHtml2(),
      onMount(s) {
        chat2 = s.body.querySelector('#ai-chat');
        input2 = s.body.querySelector('#ai-input');
        bind2(s);
        renderChat2();
        bindKeyboard2(s.el);
        try { if (input2) input2.blur(); } catch (e) {}
      },
      onClose() { sheet2 = null; chat2 = null; input2 = null; unbindKeyboard2(); }
    });
    return sheet2;
  }

  /* swap the public API to the new brain + UI (window.MoetifyAI already exists from ai.js) */
  AI.open = open2;
  AI.ask = send2;
  if (!AI._v2) { try { Object.defineProperty(AI, '_v2', { value: true, enumerable: false }); } catch (e) { AI._v2 = true; } }
})();
