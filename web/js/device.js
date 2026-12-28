/* ═══════════════════════════════════════════════════════════════════
   MOETIFY · device.js — the on-device music engine
   Runs inside the app: YouTube Music guest catalogue (InnerTube),
   audio stream resolution (IOS player client), LRCLIB synced lyrics,
   iTunes/RSS podcasts, artwork palette. No PC, no Wi-Fi server.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const N = (typeof window.MoetifyNative !== 'undefined') ? window.MoetifyNative : null;
  const UA_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:88.0) Gecko/20100101 Firefox/88.0';
  const UA_IOS = 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';
  const YTM = 'https://music.youtube.com/youtubei/v1/';
  const params = new URLSearchParams(location.search);
  const FORCED = params.get('local') === '1' || params.get('device') === '1';

  /* ── native bridge helpers ───────────────────────────────────── */
  function bridgeHttp(method, url, headers, body, timeoutSec) {
    if (!N || typeof N.http !== 'function') return Promise.reject(new Error('No native bridge'));
    const ms = Math.round((timeoutSec || 15) * 1000);
    return new Promise((resolve, reject) => {
      let done = false;
      const t = setTimeout(() => {
        if (done) return;
        done = true;
        delete window.__moetifyHttp[rid];
        reject(new Error('Request timed out'));
      }, ms + 2500);
      const rid = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      window.__moetifyHttp = window.__moetifyHttp || {};
      window.__moetifyHttp[rid] = (status, text, err) => {
        if (done) return;
        done = true; clearTimeout(t);
        delete window.__moetifyHttp[rid];
        if (err) { reject(new Error(String(err))); return; }
        resolve({ status: Number(status) || 0, text: String(text == null ? '' : text) });
      };
      try {
        N.http(rid, method, url, JSON.stringify(headers || {}), body == null ? '' : String(body), ms);
      } catch (e) {
        done = true; clearTimeout(t);
        delete window.__moetifyHttp[rid];
        reject(e);
      }
    });
  }
  async function rawGet(url, headers, timeoutSec) {
    if (N && typeof N.http === 'function') {
      let r = await bridgeHttp('GET', url, headers || {}, '', timeoutSec || 15);
      // one retry on transport hiccup
      if (r.status === 0) r = await bridgeHttp('GET', url, headers || {}, '', timeoutSec || 15);
      if (r.status === 0) throw new Error('Network unreachable');
      return r;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), (timeoutSec || 15) * 1000);
    try {
      const r = await fetch(url, { headers: headers || {}, signal: ctl.signal });
      return { status: r.status, text: await r.text() };
    } finally { clearTimeout(t); }
  }
  async function getJson(url, headers, timeoutSec) {
    const r = await rawGet(url, headers, timeoutSec);
    if (r.status < 200 || r.status >= 300) throw new Error('HTTP ' + r.status);
    try { return JSON.parse(r.text); } catch (e) { throw new Error('Bad response'); }
  }

  async function yt(endpoint, body, timeoutSec) {
    const d = new Date();
    const ver = '1.' + d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0') + '.01.00';
    const payload = Object.assign({
      context: { client: { clientName: 'WEB_REMIX', clientVersion: ver, hl: 'en', gl: 'US' } },
    }, body);
    if (N && typeof N.http === 'function') {
      const r = await bridgeHttp('POST', YTM + endpoint + '?prettyPrint=false&alt=json',
        { 'Content-Type': 'application/json', 'User-Agent': UA_WEB, 'Origin': 'https://music.youtube.com', 'Referer': 'https://music.youtube.com/' },
        JSON.stringify(payload), timeoutSec || 15);
      if (r.status === 0) throw new Error('Network unreachable');
      if (r.status === 403 || r.status === 429 || /<title>Sorry\.\.\.<\/title>|unusual traffic/i.test(r.text || '')) {
        if (endpoint === 'search') ytSearchBlockedUntil = Date.now() + 30 * 60 * 1000;
        throw new Error('rate_limited');
      }
      if (r.status < 200 || r.status >= 300) throw new Error('YouTube Music HTTP ' + r.status);
      try { return JSON.parse(r.text); } catch (e) { throw new Error('Bad catalogue response'); }
    }
    // browser fallback (desktop dev, ?local=1)
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), (timeoutSec || 15) * 1000);
    try {
      const r = await fetch(YTM + endpoint + '?prettyPrint=false&alt=json', {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA_WEB },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw new Error('YouTube Music HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  /* ── generic traversal helpers ───────────────────────────────── */
  function findAll(node, key, out) {
    out = out || [];
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) findAll(node[i], key, out); return out; }
    if (Object.prototype.hasOwnProperty.call(node, key)) out.push(node[key]);
    for (const k in node) { const v = node[k]; if (v && typeof v === 'object') findAll(v, key, out); }
    return out;
  }
  function findOne(node, key) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) { const r = findOne(node[i], key); if (r) return r; } return null; }
    if (Object.prototype.hasOwnProperty.call(node, key)) return node[key];
    for (const k in node) { const v = node[k]; if (v && typeof v === 'object') { const r = findOne(v, key); if (r) return r; } }
    return null;
  }
  function txt(box) {
    if (!box) return '';
    if (typeof box === 'string') return box;
    if (Array.isArray(box.runs)) return box.runs.map((r) => (r && r.text) || '').join('');
    if (box.simpleText != null) return String(box.simpleText);
    if (typeof box.text === 'string') return box.text;
    return '';
  }
  function runs(box) { return (box && Array.isArray(box.runs)) ? box.runs : []; }
  function lastUrl(thumbs) {
    const arr = (thumbs && (thumbs.thumbnails || thumbs)) || [];
    if (!Array.isArray(arr) || !arr.length) return '';
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] && arr[i].url) return arr[i].url;
    return '';
  }
  function navOf(run) {
    return (run && run.navigationEndpoint) || {};
  }
  function parseDur(s) {
    if (!s) return 0;
    const t = String(s).trim();
    if (!/^\d+(:\d{1,2}){1,2}$/.test(t)) return 0;
    const parts = t.split(':').map(Number);
    return parts.reduce((a, b) => a * 60 + b, 0);
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }
  function fmtCountShort(n) {
    n = Number(n) || 0;
    if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(n);
  }
  function parseLooseCount(s) {
    const t = String(s || '').trim().replace(/,/g, '');
    const m = t.match(/([\d.]+)\s*([KMB])?/i);
    if (!m) return 0;
    const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
    return Math.round(parseFloat(m[1]) * mult);
  }
  function dedupeTracks(list) {
    const seen = new Set();
    return (list || []).filter((t) => {
      if (!t || !t.video_id || seen.has(t.video_id)) return false;
      seen.add(t.video_id); return true;
    });
  }

  /* ── track mapping ───────────────────────────────────────────── */
  function track({ id, title, artist, durText, durSec, thumb, album, artistId, playlistId }) {
    let sec = Number(durSec) || 0;
    if (!sec && durText) sec = parseDur(durText);
    return {
      video_id: String(id || ''),
      title: String(title || 'Unknown').trim() || 'Unknown',
      artist: String(artist || 'Unknown artist').trim() || 'Unknown artist',
      duration: durText && /^\d+(:\d{1,2}){1,2}$/.test(durText) ? durText : fmtDur(sec),
      duration_sec: sec,
      thumbnail: thumb || '',
      playlist_id: playlistId || '',
      artist_id: artistId || '',
    };
  }

  /* Parse one musicResponsiveListItemRenderer (search / album / playlist / radio rows). */
  function parseMRLIR(r) {
    if (!r) return null;
    const cols = (r.flexColumns || []).map((c) => (c && c.musicResponsiveListItemFlexColumnRenderer && c.musicResponsiveListItemFlexColumnRenderer.text) || {});
    if (!cols.length) return null;
    const c0 = runs(cols[0]);
    const title = txt(cols[0]);
    let id = '';
    const ne0 = (c0[0] && c0[0].navigationEndpoint) || {};
    if (ne0.watchEndpoint && ne0.watchEndpoint.videoId) id = ne0.watchEndpoint.videoId;
    if (!id && r.playlistItemData && r.playlistItemData.videoId) id = r.playlistItemData.videoId;
    if (!id && ne0.browseEndpoint && /^MPED([\w-]{11})$/.test(ne0.browseEndpoint.browseId || '')) id = ne0.browseEndpoint.browseId.slice(4);
    if (!id) {
      const ov = findOne(r.overlay || {}, 'playNavigationEndpoint');
      const oe = ov && ((ov.watchEndpoint) || (ov.watchPlaylistEndpoint) || {});
      if (oe && oe.videoId) id = oe.videoId;
    }
    if (!id) {
      // look for a watchEndpoint anywhere in the row (menu items etc.)
      const watches = findAll(r, 'watchEndpoint');
      for (const w of watches) { if (w && w.videoId) { id = w.videoId; break; } }
    }
    if (!id) return null;

    // metadata columns
    let rest = cols.slice(1);
    // Some layouts (e.g. search songs) put the title & subtitle in col0/col1 cleanly; others put plays in col2.
    let metaBox = rest[0] || {};
    const mruns = runs(metaBox);
    const artists = [];
    let artistId = '';
    let album = '';
    let durText = '';
    let year = '';
    let duration = '';
    const parts = [];
    for (const run of mruns) {
      const t = String(run.text == null ? '' : run.text);
      if (!t) continue;
      const be = run.navigationEndpoint && run.navigationEndpoint.browseEndpoint;
      const bid = be && be.browseEndpoint ? (be.browseEndpoint.browseId || '') : (be ? (be.browseId || '') : '');
      const cfg = be && be.browseEndpointContextSupportedConfigs && be.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig;
      const pt = cfg && cfg.pageType || '';
      const trimmed = t.trim();
      if (!trimmed) continue;
      if (trimmed === '•' || trimmed === '·' || trimmed === '&' || trimmed === ',') { parts.push(trimmed); continue; }
      if (/^(Video|Song|Single|EP|Album|Playlist|Podcast|Episode)$/i.test(trimmed)) { parts.push(trimmed); continue; }
      if (/^\d+(:\d{1,2}){1,2}$/.test(trimmed)) { durText = trimmed; parts.push(trimmed); continue; }
      if (/^\d{4}$/.test(trimmed)) { year = trimmed; parts.push(trimmed); continue; }
      if (/plays?$|views?$|monthly|subscribers?|listeners?/i.test(trimmed) && !/^MUSIC_PAGE_TYPE_/.test(pt)) { parts.push(trimmed); continue; }
      if (/^MUSIC_PAGE_TYPE_ARTIST$/.test(pt) || (bid && bid.startsWith('UC'))) {
        artists.push(t); if (!artistId) artistId = bid; parts.push('ART:' + t); continue;
      }
      if (/^MUSIC_PAGE_TYPE_ALBUM$/.test(pt) || (bid && bid.startsWith('MPRE'))) {
        if (!album) album = t; parts.push('ALB:' + t); continue;
      }
      // date strings e.g. "Apr 30, 2019"
      if (/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(trimmed)) { parts.push(trimmed); continue; }
      // fallback: unlabeled run → artist (unless we already have artists)
      if (!artists.length) { artists.push(t); }
      parts.push(t);
    }
    let artist = artists.join(', ');
    if (!artist) {
      // radio rows: no navigation, free-text: artist • album • year
      const plainParts = parts.filter((p) => p !== '•' && p !== '·' && !/^\d+(:\d{1,2}){1,2}$/.test(p) && !/^(Song|Video)$/i.test(p) && !/plays?$/i.test(p));
      if (plainParts.length) artist = plainParts[0];
    }
    // Radio-special path
    return track({ id, title, artist: artist || 'Unknown artist', durText, durSec: 0, thumb: lastUrl(r.thumbnail && r.thumbnail.musicThumbnailRenderer && r.thumbnail.musicThumbnailRenderer.thumbnail), album, artistId });
  }

  /* Ascertain a row is a track (not album/artist/playlist). */
  function isTrackRow(r) {
    if (!r) return false;
    const cols = (r.flexColumns || []);
    if (!cols.length) return false;
    const c1 = (cols[1] && cols[1].musicResponsiveListItemFlexColumnRenderer && cols[1].musicResponsiveListItemFlexColumnRenderer.text) || {};
    const runs1 = runs(c1);
    let hasTrackSignal = false;
    for (const run of runs1) {
      const t = String(run.text || '').trim();
      if (/^\d+(:\d{1,2}){1,2}$/.test(t)) hasTrackSignal = true;
      const ne = (run.navigationEndpoint || {});
      if (ne.watchEndpoint && ne.watchEndpoint.videoId) hasTrackSignal = true;
    }
    if (r.playlistItemData && r.playlistItemData.videoId) hasTrackSignal = true;
    // "Artist • 584M monthly audience" rows are artist rows
    if (/monthly audience/i.test(txt(c1))) return false;
    // album rows: c1 starts with "Album • artist • year" or "Single • ..."
    if (/^(Album|Single|EP|Playlist|Podcast)\s*•/.test(txt(c1).trim())) return false;
    return hasTrackSignal;
  }

  function parseSearchTracks(resp, limit) {
    const rows = findAll(resp, 'musicResponsiveListItemRenderer');
    const out = [];
    for (const row of rows) {
      if (out.length >= (limit || 25)) break;
      if (!isTrackRow(row)) continue;
      const t = parseMRLIR(row);
      if (t) out.push(t);
    }
    return dedupeTracks(out).slice(0, limit || 25);
  }

  /* Two-row item (album / playlist / artist / chart cards). */
  function parseTwoRowItem(two) {
    if (!two) return null;
    const title = txt(two.title);
    const subRuns = runs(two.subtitle);
    const subParts = subRuns.map((r) => String(r.text || '').trim()).filter(Boolean);
    const nav = (two.navigationEndpoint || {}).browseEndpoint || ((two.title && runs(two.title)[0] && runs(two.title)[0].navigationEndpoint || {}).browseEndpoint) || {};
    const bid = nav.browseId || '';
    const cfg = nav.browseEndpointContextSupportedConfigs && nav.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig;
    const pt = cfg && cfg.pageType || '';
    const thumb = lastUrl(two.thumbnailRenderer && two.thumbnailRenderer.musicThumbnailRenderer && two.thumbnailRenderer.musicThumbnailRenderer.thumbnail);
    return {
      title, subParts, subText: subParts.join(' '), bid, pageType: pt, thumb,
      isArtist: /^UC/.test(bid) || /MUSIC_PAGE_TYPE_ARTIST|MUSIC_PAGE_TYPE_LIBRARY_ARTIST/.test(pt),
      isAlbum: /^MPRE/.test(bid) || /MUSIC_PAGE_TYPE_ALBUM/.test(pt),
      isPlaylist: /^VL/.test(bid) || /MUSIC_PAGE_TYPE_PLAYLIST/.test(pt),
    };
  }
  function parseSearchAlbums(resp, limit) {
    const out = [];
    const cap = limit || 20;
    // current layout: albums arrive as musicResponsiveListItemRenderer rows
    // ("Album • Artist • 2022", nav → MPRE… album browseId)
    for (const row of findAll(resp, 'musicResponsiveListItemRenderer')) {
      if (out.length >= cap) break;
      const cols = row.flexColumns || [];
      const c0 = cols[0] && cols[0].musicResponsiveListItemFlexColumnRenderer && cols[0].musicResponsiveListItemFlexColumnRenderer.text;
      const c1 = cols[1] && cols[1].musicResponsiveListItemFlexColumnRenderer && cols[1].musicResponsiveListItemFlexColumnRenderer.text;
      const title = txt(c0);
      const nav = (row.navigationEndpoint || {}).browseEndpoint || {};
      const cfg = nav.browseEndpointContextSupportedConfigs && nav.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig;
      const pt = cfg && cfg.pageType || '';
      const bid = nav.browseId || '';
      const sub = txt(c1);
      if (!title || !bid) continue;
      if (!(/^MPRE/.test(bid) || /MUSIC_PAGE_TYPE_ALBUM/.test(pt) || /^(Album|Single|EP)\s*•/.test(sub))) continue;
      let artist = '', artistId = '', year = '';
      for (const r of runs(c1)) {
        const t = String(r.text || '').trim();
        if (!t || t === '•' || t === '·') continue;
        if (/^\d{4}$/.test(t)) { year = t; continue; }
        if (/^(Album|Single|EP|Playlist|Podcast)$/i.test(t)) continue;
        const b = ((r.navigationEndpoint || {}).browseEndpoint || {}).browseId || '';
        if (/^UC/.test(b)) { artistId = b; artist = t; }
        else if (!artist) artist = t;
      }
      const thumb = lastUrl(row.thumbnail && row.thumbnail.musicThumbnailRenderer && row.thumbnail.musicThumbnailRenderer.thumbnail);
      out.push({ browse_id: bid, title, artist, artist_id: artistId, year, thumbnail: thumb });
    }
    if (out.length) return out;
    // older two-row layout (browse / library pages)
    for (const two of findAll(resp, 'musicTwoRowItemRenderer')) {
      if (out.length >= cap) break;
      const p = parseTwoRowItem(two);
      if (!p || !p.bid || !p.isAlbum) continue;
      let bid = p.bid;
      let artist = '', artistId = '', year = '';
      for (const r of runs(two.subtitle)) {
        const t = String(r.text || '').trim();
        if (/^\d{4}$/.test(t)) { year = t; continue; }
        if (/^(Album|Single|EP)$/i.test(t)) continue;
        const be = (r.navigationEndpoint || {}).browseEndpoint;
        const b = be && be.browseId || '';
        if (b.startsWith('UC')) { artistId = b; artist = t; }
        else if (t && t !== '•' && !/^\d+ (song|track)/i.test(t) && !artist) artist = t;
      }
      if (!bid) continue;
      out.push({ browse_id: bid, title: p.title || 'Unknown', artist, artist_id: artistId, year, thumbnail: p.thumb });
    }
    return out;
  }
  function parseSearchArtists(resp, limit) {
    const out = [];
    for (const row of findAll(resp, 'musicResponsiveListItemRenderer')) {
      if (out.length >= (limit || 20)) break;
      const c0 = (row.flexColumns || [])[0];
      const c1 = (row.flexColumns || [])[1];
      const name = txt(c0 && c0.musicResponsiveListItemFlexColumnRenderer && c0.musicResponsiveListItemFlexColumnRenderer.text);
      const ne = (row.navigationEndpoint || {});
      const be = (ne.browseEndpoint) || ((runs(c0 && c0.musicResponsiveListItemFlexColumnRenderer && c0.musicResponsiveListItemFlexColumnRenderer.text)[0] || {}).navigationEndpoint || {}).browseEndpoint || {};
      const cid = be.browseId || '';
      if (!cid.startsWith('UC')) continue;
      const sub = txt(c1 && c1.musicResponsiveListItemFlexColumnRenderer && c1.musicResponsiveListItemFlexColumnRenderer.text);
      const thumb = lastUrl(row.thumbnail && row.thumbnail.musicThumbnailRenderer && row.thumbnail.musicThumbnailRenderer.thumbnail);
      if (!name) continue;
      out.push({ channel_id: cid, name, thumbnail: thumb, subscribers: parseLooseCount(sub) });
    }
    return out;
  }

  /* ── search params ───────────────────────────────────────────── */
  const SP = {
    songs: 'EgWKAQIIAWoMEA4QChADEAQQCRAF',
    videos: 'EgWKAQIQAWoMEA4QChADEAQQCRAF',
    albums: 'EgWKAQIYAWoMEA4QChADEAQQCRAF',
    artists: 'EgWKAQIgAWoMEA4QChADEAQQCRAF',
  };

  function parseVideoId(q) {
    const s = String(q || '').trim();
    let m = s.match(/(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/);
    if (m) return m[1];
    if (/^[\w-]{11}$/.test(s)) return s;
    return null;
  }

  /* ── catalogue calls ─────────────────────────────────────────── */
  let ytSearchBlockedUntil = 0;
  /* v3.0.1: decode the JS single-quoted string literal embedded in the HTML
     page exactly like the JS engine would (one pass, left to right). The old
     regex pipeline decoded \x22 before \\, leaving invalid JSON escapes and
     breaking the public-page fallback. */
  function decodeHtmlEsc(s) {
    const src = String(s || '');
    let out = '';
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch !== '\\') { out += ch; continue; }
      const nx = src[i + 1];
      if (nx === undefined) break;
      if (nx === 'x' && /^[0-9a-fA-F]{2}$/.test(src.slice(i + 2, i + 4))) {
        out += String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16)); i += 3; continue;
      }
      if (nx === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
        out += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)); i += 5; continue;
      }
      if (nx === 'n') { out += '\n'; i++; continue; }
      if (nx === 'r') { out += '\r'; i++; continue; }
      if (nx === 't') { out += '\t'; i++; continue; }
      if (nx === 'b') { out += '\b'; i++; continue; }
      if (nx === 'f') { out += '\f'; i++; continue; }
      if (nx === 'v') { out += '\v'; i++; continue; }
      if (nx === '0' && !/[0-9]/.test(src[i + 2] || '')) { out += '\0'; i++; continue; }
      out += nx; i++;
    }
    return out;
  }
  /* If the JSON search endpoint asks us to slow down ("Sorry…" 403),
     the public music.youtube.com/search page still answers. It embeds the
     same renderer trees as pre-escaped JSON — decode and reuse the parser. */
  /* v3.0.1: the public HTML search page embeds the same renderer trees.
     scope lets albums and artists reuse this fallback when the JSON search
     endpoint rate-limits or returns an unexpected shape. */
  async function htmlSearchData(query, scope) {
    const params = SP[scope] || '';
    const u = 'https://music.youtube.com/search?q=' + encodeURIComponent(query) + '&hl=en' + (params ? '&params=' + encodeURIComponent(params) : '');
    const r = await rawGet(u, {
      'User-Agent': UA_WEB, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    }, 15);
    if (r.status < 200 || r.status >= 300) throw new Error('Search HTTP ' + r.status);
    const re = /initialData\.push\(\{path:\s*['"]((?:[^'"\\]|\\.)*)['"],\s*params:[\s\S]{0,6000}?data:\s*'((?:[^'\\]|\\.)*)'\}\)/g;
    let m, data = null;
    while ((m = re.exec(r.text))) {
      if (decodeHtmlEsc(m[1]).indexOf('search') < 0) continue;
      try { data = JSON.parse(decodeHtmlEsc(m[2])); } catch (e) { data = null; }
      if (data) break;
    }
    if (!data) {
      const m2 = r.text.match(/ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
      if (m2) { try { data = JSON.parse(m2[1]); } catch (e3) { data = null; } }
    }
    return data;
  }
  async function htmlSearch(query, limit, scope) {
    const sc = scope || 'songs';
    let data = null;
    try { data = await htmlSearchData(query, sc); } catch (e) { data = null; }
    if (data) {
      const parsed = sc === 'albums' ? parseSearchAlbums(data, limit || 20)
        : sc === 'artists' ? parseSearchArtists(data, limit || 20)
        : parseSearchTracks(data, limit || 20);
      if (parsed && parsed.length) return parsed;
    }
    if (sc !== 'songs') {
      /* untargeted page still carries album / artist rows and shelves */
      try { data = await htmlSearchData(query, ''); } catch (e) { data = null; }
      if (data) {
        const parsed = sc === 'albums' ? parseSearchAlbums(data, limit || 20) : parseSearchArtists(data, limit || 20);
        if (parsed && parsed.length) return parsed;
      }
      throw new Error('Search returned no results');
    }
    if (!data) throw new Error('Search returned no tracks');
    return parseSearchTracks(data, limit || 20);
  }
  /* v3.1.3: last-resort YouTube web search -> real tracks, so a rate-limited
     or timed-out YTM search still returns songs instead of an empty screen. */
  async function webTrackFallback(query, limit) {
    const cap = limit || 20;
    try {
      const rows = await ytWebSearch(query, 14);
      const out = [];
      const seen = {};
      for (const r of (rows || [])) {
        const id = r && r.id; if (!id || seen[id] || out.length >= cap) continue;
        seen[id] = 1;
        const sec = Number(r.len || 0) || 0;
        out.push(track({ id, title: r.title || 'Unknown', artist: r.owner || r.author || 'Unknown artist', durSec: sec, durText: sec ? fmtDur(sec) : '', thumb: r.thumb || `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }));
      }
      return out;
    } catch (e) { return []; }
  }
  async function ytSearch(query, limit) {
    if (Date.now() >= ytSearchBlockedUntil) {
      try {
        const d = await yt('search', { query, params: SP.songs }, 15);
        const tracks = parseSearchTracks(d, limit || 20);
        if (tracks.length) return tracks;
      } catch (e) { /* any failure falls through to HTML + web */ }
    }
    try { const h = await htmlSearch(query, limit); if (h && h.length) return h; } catch (e) {}
    const w = await webTrackFallback(query, limit);
    if (w.length) return w;
    return [];
  }
  async function searchSongs(query, limit) {
    let tracks = [];
    try { tracks = await ytSearch(query, limit || 20); } catch (e) { tracks = []; }
    if (tracks.length) return tracks;
    // videos tab can carry tracks missing from songs
    try {
      if (Date.now() < ytSearchBlockedUntil) return (await searchVideos(query, limit)).slice(0, limit || 20);
      const d2 = await yt('search', { query, params: SP.videos }, 15);
      const v = parseSearchTracks(d2, limit || 20); if (v.length) return v;
    } catch (e) {}
    return webTrackFallback(query, limit);
  }
  async function searchVideos(query, limit) {
    if (Date.now() < ytSearchBlockedUntil) {
      try { return await htmlSearch(query, limit); } catch (e) { return []; }
    }
    try {
      const d = await yt('search', { query, params: SP.videos }, 15);
      return parseSearchTracks(d, limit || 20);
    } catch (e) {
      if (!e || e.message !== 'rate_limited') throw e;
      try { return await htmlSearch(query, limit); } catch (e2) { return []; }
    }
  }
  async function searchEverywhere(query, limit) {
    limit = limit || 20;
    let tracks = [];
    try { tracks = await searchSongs(query, limit); } catch (e) {}
    if (!tracks.length) { try { tracks = await searchVideos(query, limit); } catch (e) {} }
    if (tracks.length) return dedupeTracks(tracks).slice(0, limit);
    // fall back to plain video search (non-music uploads)
    try {
      const d = await yt('search', { query }, 15);
      const rows = findAll(d, 'musicResponsiveListItemRenderer');
      const out = [];
      for (const row of rows) { const t = parseMRLIR(row); if (t) out.push(t); if (out.length >= limit) break; }
      if (out.length) return dedupeTracks(out).slice(0, limit);
    } catch (e) {}
    return webTrackFallback(query, limit);
  }
  async function songDetails(vid) {
    try {
      const d = await play(vid);
      if (!d) return null;
      const vd = d.videoDetails || {};
      const mf = d.microformat && d.microformat.playerMicroformatRenderer || {};
      const title = vd.title || '';
      const artist = vd.author || '';
      if (!title) return null;
      const sec = Number(vd.lengthSeconds) || 0;
      const thumbs = (vd.thumbnail && vd.thumbnail.thumbnails) || [];
      return track({ id: vid, title, artist, durSec: sec, durText: fmtDur(sec), thumb: (thumbs[thumbs.length - 1] || {}).url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` });
    } catch (e) { return null; }
  }

  /* ── the play clients (also the stream resolvers) ──────────────
     Two InnerTube guest players hand out direct, un-throttled audio
     URLs (no `n` param, no PO token):
       • IOS_PRODUCER (0.147.945) — full-file Range support, m4a/AAC
         (itag 139/140). Primary resolver.
       • IOS (20.10.4) — fallback; answers with m4a + webm/opus, but
         only ever serves the first 1 MiB per URL.
     A short-lived in-memory cache shares one request between the
     details + stream calls. */
  const streamCache = {}; // vid → {url, loudness, at}
  const STREAM_TTL = 12 * 60 * 1000;
  const PLAYER_TTL = 8 * 60 * 1000;
  const playerCache = {}; // vid → {p: Promise, at}
  const PRODUCER_CLIENT = { clientName: 'IOS_PRODUCER', clientVersion: '0.147.945', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.3.32D82', hl: 'en', gl: 'US' };
  const PRODUCER_UA = 'com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';
  const PRODUCER_HEADERS = {
    'Content-Type': 'application/json', 'User-Agent': PRODUCER_UA,
    'X-YouTube-Client-Name': '92', 'X-YouTube-Client-Version': '0.147.945', 'X-Goog-Api-Format-Version': '2',
  };
  const IOS_CLIENT = { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.3.32D82', hl: 'en', gl: 'US', platform: 'MOBILE' };
  const IOS_HEADERS = {
    'Content-Type': 'application/json', 'User-Agent': UA_IOS,
    'X-YouTube-Client-Name': '5', 'X-YouTube-Client-Version': '20.10.4', 'X-Goog-Api-Format-Version': '2',
  };
  /* v2.7.0: short-lived per-client player cache. The first 360p pass and the
     silent HD upgrade ask for the same video; caching the raw player JSON lets
     the upgrade pick a bigger format instantly with zero network round trips. */
  const rawPlayerCache = {}; // vid|clientName -> { at, d }
  const RAW_PLAYER_TTL = 5 * 60 * 1000;
  function clearRawPlayer(vid) {
    const pre = String(vid || '') + '|';
    Object.keys(rawPlayerCache).forEach((k) => { if (k.indexOf(pre) === 0) delete rawPlayerCache[k]; });
  }
  function rememberRawPlayer(key, d) {
    rawPlayerCache[key] = { at: Date.now(), d };
    const keys = Object.keys(rawPlayerCache);
    if (keys.length > 48) {
      keys.sort((a, b) => rawPlayerCache[a].at - rawPlayerCache[b].at);
      keys.slice(0, keys.length - 48).forEach((k) => delete rawPlayerCache[k]);
    }
  }
  async function rawPlayer(vid, client, headers) {
    const ck = String(vid || '') + '|' + String(client.clientName || '');
    const hit = rawPlayerCache[ck];
    if (hit && Date.now() - hit.at < RAW_PLAYER_TTL) return hit.d;
    const payload = JSON.stringify({ context: { client }, videoId: vid, contentCheckOk: true, racyCheckOk: true });
    const url = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
    if (N && typeof N.http === 'function') {
      const r = await bridgeHttp('POST', url, headers, payload, 15);
      if (r.status < 200 || r.status >= 300) throw new Error('player HTTP ' + r.status);
      const d = JSON.parse(r.text);
      if (d && typeof d === 'object') rememberRawPlayer(ck, d);
      return d;
    }
    const resp = await fetch(url, { method: 'POST', headers, body: payload });
    if (!resp.ok) throw new Error('player HTTP ' + resp.status);
    const d = await resp.json();
    if (d && typeof d === 'object') rememberRawPlayer(ck, d);
    return d;
  }
  async function iosPlayer(vid) { return rawPlayer(vid, IOS_CLIENT, IOS_HEADERS); }
  async function producerPlayer(vid) { return rawPlayer(vid, PRODUCER_CLIENT, PRODUCER_HEADERS); }
  async function play(vid, fresh) {
    if (fresh) delete playerCache[vid];
    const c = playerCache[vid];
    if (c && Date.now() - c.at < PLAYER_TTL) return c.p;
    const p = (async () => {
      const ok = (d) => {
        if (!d || !d.streamingData) return false;
        const ps = d.playabilityStatus || {};
        return (!ps.status || ps.status === 'OK') && !!pickAudioFormat(d);
      };
      /* v2.8.6: ask the producer and IOS clients in parallel — the first
         workable answer wins, so a producer hiccup no longer costs a full
         sequential round trip before audio starts. */
      let r = null, r2 = null;
      /* v3.3.3: resolve on the FIRST playable answer instead of waiting for
         both clients (a slow producer used to hold audio hostage for 10s+). */
      const first = await new Promise((resolve) => {
        let left = 2, settled = false;
        const fin = (d) => { if (settled) return; if (ok(d)) { settled = true; resolve(d); return; } if (--left === 0) { settled = true; resolve(null); } };
        const t = setTimeout(() => { if (!settled) { settled = true; resolve(null); } }, 8000);
        producerPlayer(vid).then((d) => { r = d; if (settled) return; clearTimeout(t); fin(d); }, () => { if (--left === 0 && !settled) { settled = true; resolve(null); } });
        iosPlayer(vid).then((d) => { r2 = d; if (settled) return; clearTimeout(t); fin(d); }, () => { if (--left === 0 && !settled) { settled = true; resolve(null); } });
      });
      if (first) return first;
      if (!r) { try { const h = rawPlayerCache[vid + '|IOS_PRODUCER']; if (h) r = h.d; } catch (e) {} }
      if (!r2) { try { const h = rawPlayerCache[vid + '|IOS']; if (h) r2 = h.d; } catch (e) {} }
      if (ok(r)) return r;
      if (ok(r2)) return r2;
      // fallback: WEB_REMIX player — usually only metadata for guest,
      // but it can serve the odd track the app clients refuse.
      try {
        const wr = await yt('player', { videoId: vid, contentCheckOk: true, racyCheckOk: true }, 15);
        if (ok(wr)) return wr;
        const wrOk = wr && (!wr.playabilityStatus || !wr.playabilityStatus.status || wr.playabilityStatus.status === 'OK');
        if (!r) r = r2;
        if (wrOk && wr.videoDetails && !ok(r)) r = wr;
      } catch (e) {}
      /* never pin a failed response in the player cache: the next attempt
         (manual retry, next track, app session) must be free to resolve
         a working stream instead of replaying the stale failure forever */
      let bad = r || r2;
      if (!ok(bad)) { try { delete playerCache[vid]; } catch (e) {} }
      return bad;
    })();
    playerCache[vid] = { p, at: Date.now() };
    p.catch(() => { try { delete playerCache[vid]; } catch (e) {} });
    return p;
  }
  function isAudioFormat(f) {
    return f && f.mimeType && /^audio\//.test(f.mimeType) && f.url;
  }
  function pickAudioFormat(d, saver, hiRes) {
    const sd = d && d.streamingData || {};
    const lists = [].concat(sd.adaptiveFormats || [], sd.formats || []).filter(isAudioFormat);
    if (!lists.length) return null;
    if (hiRes) {
      /* Hi-Res / DAC mode: best lossless or highest-bitrate source, never a
         data-saver cut. Downloaded/lossless masters are preferred. */
      const rankHi = (f) => {
        const m = String(f.mimeType || ''), q = String(f.audioQuality || '');
        let c = 1;
        if (/flac|alac|wav|pcm/i.test(m) || /LOSSLESS|HI_RES/i.test(q)) c = 9;
        else if (/mp4a/.test(m)) c = 6; else if (/\/mp4/.test(m)) c = 5; else if (/opus/.test(m)) c = 4; else if (/mp3|mpeg/.test(m)) c = 3;
        const kb = Number(f.bitrate || f.averageBitrate || 0) / 1000;
        return c * 1e6 + kb;
      };
      return lists.slice().sort((a, b) => rankHi(b) - rankHi(a))[0];
    }
    if (saver) {
      /* data saver: smallest audio track that is still a normal music codec */
      const ok = lists.filter((f) => /opus|mp4a/.test(f.mimeType || '') && Number(f.bitrate || f.averageBitrate || 0) > 0);
      const pool = ok.length ? ok : lists;
      return pool.slice().sort((a, b) => (Number(a.bitrate || a.averageBitrate || 0) - Number(b.bitrate || b.averageBitrate || 0)))[0];
    }
    const rank = (f) => {
      const m = f.mimeType || '';
      let c = 1, kb = 0;
      if (/mp4a/.test(m)) c = 5; else if (/\/mp4/.test(m)) c = 4; else if (/opus/.test(m)) c = 3; else if (/mp3|mpeg/.test(m)) c = 2;
      kb = Number(f.bitrate || f.averageBitrate || 0) / 1000;
      return c * 1e6 + kb;
    };
    return lists.slice().sort((a, b) => rank(b) - rank(a))[0];
  }
  function dropStreamCache(vid) {
    try { delete streamCache[vid]; delete streamCache[vid + ':saver']; delete streamCache[vid + ':hires']; } catch (e) {}
  }
  const streamInflight = {};
  async function resolveStream(vid, fresh, saver, hiRes) {
    const key = hiRes ? vid + ':hires' : (saver ? vid + ':saver' : vid);
    if (fresh) dropStreamCache(vid);
    const c = streamCache[key];
    if (!fresh && c && Date.now() - c.at < STREAM_TTL) return c;
    if (!fresh && streamInflight[key]) return streamInflight[key];
    const job = (async () => {
    try {
      const d = await play(vid, !!fresh);
      const ps = d && d.playabilityStatus || {};
      if (!d || (ps.status && ps.status !== 'OK')) {
        const reason = ps.reason || ps.status || 'unplayable';
        throw new Error(String(reason).slice(0, 120));
      }
      const f = pickAudioFormat(d, !!saver, !!hiRes);
      if (!f) throw new Error('No audio stream for this track');
      const loud = (f.audioTrack && f.audioTrack.normalizationLoudnessDb != null) ? Number(f.audioTrack.normalizationLoudnessDb) : (f.loudnessDb != null ? Number(f.loudnessDb) : null);
      const entry = { url: f.url, loudness: isFinite(loud) ? loud : null, at: Date.now(), itag: f.itag, mime: f.mimeType, title: (d.videoDetails || {}).title || '', author: (d.videoDetails || {}).author || '', lengthSeconds: Number((d.videoDetails || {}).lengthSeconds) || 0 };
      streamCache[key] = entry;
      return entry;
    } catch (e) {
      /* a failed resolve must never leave an expired/cached URL behind:
         the next tap (or auto-retry) needs to resolve fresh immediately */
      dropStreamCache(vid);
      throw e;
    } finally {
      if (streamInflight[key] === job) delete streamInflight[key];
    }
    })();
    streamInflight[key] = job;
    return job;
  }

  /* ── song video resolver (muxed MP4 for the in-app player) ───── */
  const videoCache = {};
  const VIDEO_TTL = 30 * 60 * 1000;

  /* Adaptive video quality — follow the device's live connection. Fast Wi-Fi
     / 4G+ gets full 1080p HD, mid connections get 720p, slow links drop to
     480p so playback starts quickly instead of stalling. Data Saver caps at
     480p. A caller can override the ceiling (used by the player's fallback). */
  function netTier() {
    try {
      const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
      if (!c) return { maxH: 1080, key: 'hi' };
      if (c.saveData || (window.L && typeof L.pref === 'function' && L.pref('dataSaver'))) return { maxH: 480, key: 'saver' };
      const et = String(c.effectiveType || '').toLowerCase();
      const dl = Number(c.downlink) || 0;
      if (et.indexOf('2g') >= 0 || (dl > 0 && dl < 0.8)) return { maxH: 480, key: 'low' };
      if (et === '3g' || (dl > 0 && dl < 2.5)) return { maxH: 720, key: 'mid' };
      return { maxH: 1080, key: 'hi' };
    } catch (e) { return { maxH: 1080, key: 'hi' }; }
  }
  /* expose the live connection tier so the player's silent quality upgrade
     always re-reads current network speed (Wi-Fi/4G/5G/3G changes at runtime) */
  try { window.__videoNetTier = netTier; } catch (e) {}
  function targetVideoHeight(maxHOverride) {
    const o = Number(maxHOverride) || 0;
    if (o > 0) return Math.max(240, Math.min(2160, Math.round(o)));
    return netTier().maxH;
  }

  /* Pick the best video track up to the connection-aware ceiling.
     googlevideo serves bounded byte ranges only; AudioProxy stitches 2 MB
     slices into one continuous local stream, so HD adaptive tracks work.
     Candidates include muxed MP4 (≤720p) + video-only adaptive MP4/AVC.
     If nothing fits under the ceiling, pick the smallest track above it. */
  function pickVideoFormat(d, maxH) {
    const sd = (d && d.streamingData) || {};
    const ok = (f) => f && f.url && /^video\//.test(f.mimeType || '');
    const height = (f) => Number(f.height) || 0;
    const bitrate = (f) => Number(f.bitrate) || 0;
    const muxed = (sd.formats || []).filter((f) => ok(f) && /mp4/.test(f.mimeType || ''));
    const adaptive = (sd.adaptiveFormats || []).filter((f) => ok(f)
      && /^video\/mp4/.test(f.mimeType || '')
      && /avc1/i.test(f.mimeType || '')
      && Number(f.contentLength || 0) <= 120 * 1024 * 1024);
    if (!muxed.length && !adaptive.length) return null;
    const cap = Number(maxH) || 0;
    const all = muxed.map((f) => ({ f, mux: true, h: height(f), br: bitrate(f) }))
      .concat(adaptive.map((f) => ({ f, mux: false, h: height(f), br: bitrate(f) })));
    let pool = all.filter((x) => !cap || (x.h > 0 && x.h <= cap));
    if (!pool.length) {
      const above = all.filter((x) => x.h > 0).sort((a, b) => (a.h - b.h) || (a.br - b.br));
      if (above.length) pool = [above[0]];
    }
    if (!pool.length) pool = all;
    pool.sort((a, b) => {
      if (a.h !== b.h) return b.h - a.h;
      // same resolution: prefer muxed (one file) then higher bitrate
      if (a.mux !== b.mux) return a.mux ? -1 : 1;
      return b.br - a.br;
    });
    return pool[0].f;
  }

  /* HLS path (web engine / non-native playback): choose the highest variant
     under the same connection-aware ceiling, else the smallest above it. */
  function pickHlsVariant(master, data, maxHOverride) {
    const lines = String(master || '').split(/\r?\n/);
    const cap = targetVideoHeight(maxHOverride);
    const vars = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].indexOf('#EXT-X-STREAM-INF') !== 0) continue;
      const m = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i]);
      if (!m) continue;
      const w = Number(m[1]) || 0, h = Number(m[2]) || 0;
      const bm = /BANDWIDTH=(\d+)/.exec(lines[i]);
      const bw = bm ? Number(bm[1]) || 0 : 0;
      let j = i + 1;
      while (j < lines.length && (!lines[j].trim() || lines[j].trim().charAt(0) === '#')) j++;
      const url = (lines[j] || '').trim();
      if (!url || !/^https:\/\//i.test(url)) continue;
      vars.push({ w, h, bw, url });
    }
    if (!vars.length) return null;
    let pool = vars.filter((v) => v.h > 0 && v.h <= cap);
    if (!pool.length) {
      const above = vars.filter((v) => v.h > 0).sort((a, b) => (a.h - b.h) || (a.bw - b.bw));
      pool = above.length ? [above[0]] : vars;
    }
    pool.sort((a, b) => (b.h - a.h) || (b.bw - a.bw));
    const best = pool[0];
    return {
      url: best.url, itag: 0, mime: 'application/vnd.apple.mpegurl', hls: true, videoOnly: false,
      width: best.w, height: best.h,
      title: (data.videoDetails || {}).title || '', author: (data.videoDetails || {}).author || '', at: Date.now(),
    };
  }

  async function resolveVideo(vid, fresh, allowHls, maxHOverride) {
    if (!vid) throw new Error('No video id');
    if (allowHls === undefined) allowHls = true;
    const tier = netTier();
    const maxH = targetVideoHeight(maxHOverride || tier.maxH);
    const key = (allowHls ? 'hls:' : 'mp4:') + vid + ':' + maxH;
    if (fresh) clearRawPlayer(vid);
    const c = videoCache[key];
    if (!fresh && c && Date.now() - c.at < VIDEO_TTL) return c;

    let producer = null;
    if (allowHls) {
      try { producer = await producerPlayer(vid); } catch (e) { producer = null; }
      const ps = (producer && producer.playabilityStatus) || {};
      const sd = (producer && producer.streamingData) || {};
      if (producer && (!ps.status || ps.status === 'OK') && sd.hlsManifestUrl) {
        try {
          const mr = await rawGet(sd.hlsManifestUrl, { 'User-Agent': PRODUCER_UA, 'Accept': '*/*' }, 15);
          if (mr.status >= 200 && mr.status < 300) {
            const he = pickHlsVariant(mr.text, producer, maxH);
            if (he && he.url && maxH && (he.height || 0) > maxH) {
              try { he.fallbackH = maxH; } catch (e) {}
            }
            if (he && he.url) { videoCache[key] = he; return he; }
          }
        } catch (e) {}
      }
    }

    let chosen = null, data = null;
    const consider = (d) => {
      if (!d) return false;
      const ps = d.playabilityStatus || {};
      if (ps.status && ps.status !== 'OK') return false;
      const f = pickVideoFormat(d, maxH);
      if (!f) return false;
      chosen = f; data = d;
      return true;
    };
    if (!consider(producer)) {
      const tries = [];
      if (!producer) tries.push(producerPlayer);
      tries.push(iosPlayer);
      for (const fn of tries) {
        let d = null;
        try { d = await fn(vid); } catch (e) { d = null; }
        if (consider(d)) break;
      }
    }
    if (!chosen) {
      try {
        const wr = await yt('player', { videoId: vid, contentCheckOk: true, racyCheckOk: true }, 15);
        const ps = (wr && wr.playabilityStatus) || {};
        if (!ps.status || ps.status === 'OK') {
          const f = pickVideoFormat(wr, maxH);
          if (f) { chosen = f; data = wr; }
        }
      } catch (e) {}
    }
    if (!chosen) throw new Error('No video available for this song');
    const base = (N && typeof N.audioBase === 'function') ? N.audioBase() : '';
    const url = base ? audioUrl({ url: chosen.url }) : chosen.url;
    const muxedIds = ((data.streamingData && data.streamingData.formats) || [])
      .filter((f) => f && f.url && /^video\//.test(f.mimeType || ''))
      .map((f) => Number(f.itag));
    const videoOnly = muxedIds.indexOf(Number(chosen.itag)) < 0;
    const entry = {
      url, itag: chosen.itag, mime: chosen.mimeType, hls: false, videoOnly,
      width: Number(chosen.width) || 0, height: Number(chosen.height) || 0,
      title: (data.videoDetails || {}).title || '', author: (data.videoDetails || {}).author || '',
      at: Date.now(),
    };
    videoCache[key] = entry;
    return entry;
  }

  /* -- official music video finder ------------------------------
     Album / search songs in YouTube Music carry an Art Track (ATV)
     video id: the audio with a static cover picture. The real music
     video is a different upload (OMV, usually on the label channel).
     This finder searches YouTube for the same song, classifies the
     candidates with WEB_REMIX (musicVideoType), scores official
     uploads and verifies the winner is playable with PRODUCER. */
  const UA_YT_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const YT_WEB_VER = '2.20250101.00.00';
  const YT_WEB = 'https://www.youtube.com/youtubei/v1/';
  const YT_VIDEO_FILTER = 'EgIQAQ%3D%3D';

  function ytmVer() {
    const d = new Date();
    return '1.' + d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0') + '.01.00';
  }
  async function postJson(url, headers, payload, timeoutSec) {
    if (N && typeof N.http === 'function') {
      let r = await bridgeHttp('POST', url, headers, payload, timeoutSec || 15);
      if (r.status === 0) r = await bridgeHttp('POST', url, headers, payload, timeoutSec || 15);
      if (r.status === 0) throw new Error('Network unreachable');
      if (r.status < 200 || r.status >= 300) throw new Error('HTTP ' + r.status);
      try { return JSON.parse(r.text); } catch (e) { throw new Error('Bad response'); }
    }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), (timeoutSec || 15) * 1000);
    try {
      const r = await fetch(url, { method: 'POST', headers, body: payload, signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  function normText(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  function hasPhrase(norm, phrase) {
    if (!norm || !phrase) return false;
    return (' ' + norm + ' ').indexOf(' ' + phrase + ' ') >= 0;
  }
  function parseLooseCount(s) {
    const t = String(s || '').trim().replace(/,/g, '');
    const m = t.match(/([\d.]+)\s*([KMB])?/i);
    if (!m) return 0;
    const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
    return Math.round(parseFloat(m[1]) * mult);
  }
  function coreTitle(title) {
    let s = String(title || '').trim();
    s = s.replace(/[\(\[]([^\)\]]*)[\)\]]/g, (m, inner) => {
      if (/(?:from|feat\.?|ft\.?|with|live|remix|mix|version|edit|original|motion|film|movie|soundtrack|\bost\b|lyrics?|video|audio|slowed|reverb|cover|unplugged|acoustic|theme|bonus|deluxe|remaster)/i.test(inner)) return ' ';
      return m;
    });
    s = s.replace(/\s+[-\u2013\u2014|]\s+(?:from|movie|film|soundtrack|ost)\b[\s\S]*$/i, '');
    return s.replace(/\s+/g, ' ').trim() || String(title || '').trim();
  }
  function artistPartsRaw(artist) {
    return String(artist || '').split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b|\bwith\b|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);
  }
  async function ytWebSearch(query, timeoutSec) {
    const payload = JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion: YT_WEB_VER, hl: 'en', gl: 'US' } },
      query, params: YT_VIDEO_FILTER,
    });
    const j = await postJson(YT_WEB + 'search?prettyPrint=false', {
      'Content-Type': 'application/json', 'User-Agent': UA_YT_WEB,
      'X-YouTube-Client-Name': '1', 'X-YouTube-Client-Version': YT_WEB_VER,
    }, payload, timeoutSec || 15);
    return findAll(j, 'videoRenderer').filter((x) => x && typeof x.videoId === 'string').map((row) => {
      const badges = Array.isArray(row.ownerBadges) ? row.ownerBadges : [];
      return {
        id: row.videoId,
        title: txt(row.title).trim(),
        owner: txt(row.ownerText || row.longBylineText || row.shortBylineText).trim(),
        len: parseDur(txt(row.lengthText)),
        views: parseLooseCount(txt(row.viewCountText) || txt(row.shortViewCountText)),
        verified: badges.some((b) => /VERIFIED|OFFICIAL_ARTIST/i.test(JSON.stringify((b && b.metadataBadgeRenderer) || {}))),
      };
    });
  }
  const mvMetaCache = {};
  const mvMetaPending = {};
  const MV_META_TTL = 6 * 60 * 60 * 1000;
  function mvMeta(vid, timeoutSec) {
    const c = mvMetaCache[vid];
    if (c && Date.now() - c.at < MV_META_TTL) return Promise.resolve(c.m);
    if (mvMetaPending[vid]) return mvMetaPending[vid];
    const payload = JSON.stringify({
      context: { client: { clientName: 'WEB_REMIX', clientVersion: ytmVer(), hl: 'en', gl: 'US' } },
      videoId: vid, contentCheckOk: true, racyCheckOk: true,
    });
    const p = postJson(YTM + 'player?prettyPrint=false&alt=json', {
      'Content-Type': 'application/json', 'User-Agent': UA_WEB,
      'Origin': 'https://music.youtube.com', 'Referer': 'https://music.youtube.com/',
    }, payload, timeoutSec || 12).then((j) => {
      const vd = j.videoDetails || {};
      const mf = (j.microformat && j.microformat.microformatDataRenderer) || {};
      const m = {
        type: String(vd.musicVideoType || '').replace('MUSIC_VIDEO_TYPE_', ''),
        title: mf.title || vd.title || '', author: vd.author || '',
        len: Number(vd.lengthSeconds) || 0, desc: mf.description || '',
      };
      mvMetaCache[vid] = { at: Date.now(), m };
      return m;
    });
    mvMetaPending[vid] = p;
    try { p.then(() => { delete mvMetaPending[vid]; }, () => { delete mvMetaPending[vid]; }); } catch (e) { delete mvMetaPending[vid]; }
    return p;
  }
  function isTopicLike(meta) {
    if (!meta) return false;
    return / - Topic$/i.test(String(meta.author || '')) || /^Provided to YouTube by\b/i.test(String(meta.desc || ''));
  }
  const MV_NEG = [
    [['lyrics', 'lyric', 'lyrical', 'lyric video', 'with lyrics'], -1.4],
    [['audio', 'audio song', 'only audio', 'audio jukebox'], -1.6],
    [['cover', 'covered', 'cover version', 'female cover', 'male cover'], -2.2],
    [['remix', 'remixed', 'club mix', 'dj mix', 'mashup'], -1.6],
    [['karaoke', 'instrumental', 'minus track'], -2.6],
    [['slowed', 'slowed reverb', 'reverb', '8d', 'bass boosted', 'nightcore', 'sped up', 'speed up', 'lofi', 'lo fi', 'synthwave'], -2.2],
    [['ringtone', 'ringtones'], -2.4],
    [['reaction', 'reacts', 'react'], -2.8],
    [['choreography', 'dance cover', 'dance video', 'dance performance', 'tutorial', 'learn'], -2.0],
    [['status', 'whatsapp status', 'shayari', 'quotes'], -1.8],
    [['teaser', 'trailer', 'promo', 'snippet', 'making', 'behind the scenes', 'making of'], -2.0],
    [['loop', 'looped', '1 hour', '10 hours', 'extended', 'extended version'], -2.0],
    [['tribute', 'parody', 'spoof', 'fan made', 'fanmade'], -2.2],
    [['visualizer', 'visualiser'], -1.3],
    [['live', 'unplugged', 'acoustic', 'concert', 'performance', 'stage show'], -0.7],
    [['interview', 'podcast', 'explained', 'review'], -2.4],
    [['bgm', 'background music', 'theme music'], -1.2],
    [['guitar', 'piano', 'flute', 'violin', 'saxophone'], -1.6],
    [['short film', 'short video', 'shorts', 'reels', 'instagram'], -1.8],
    [['ai', 'ai cover', 'ai generated'], -1.8],
    [['reprise', 'female version', 'male version', 'sad version'], -0.9],
    /* v3.1.9: alternate vocal cuts / fan edits / re-uploads kept winning the
       score over the actual official music video. */
    [['vocals only', 'only vocals', 'vocal only', 'solo vocals', 'singing only', 'without music'], -2.6],
    [['edit', 'edits', 'fan edit', 'fanmade edit', 'remake', 'recreation', 'recreated'], -1.4],
    [['8d audio', 'surround', 'spatial', 'slowed and reverb', 'reverb slowed'], -2.2],
    [['teaser', 'glimpse', 'promo', 'first look'], -2.0],
    [['mashup', 'jukebox', 'medley', 'mixtape', 'compilation'], -2.0],
    [['dance', 'choreography', 'shorts', 'ytshorts', 'youtube shorts'], -1.8],
    [['behind', 'making', 'bts', 'bloopers', 'funny', 'meme', 'memes'], -2.0],
  ];
  /* Recognised official music channels / labels. A verified upload from one of
     these outranks an equally-titled re-upload from an unrelated channel. */
  const MV_OFFICIAL_CH = /(vevo|t series|tseries|zee music|sony music|saregama|tips official|tips industries|yrf|speed records|white hill|desi music factory|desi junction|apna punjab|saga music|shemaroo|pen music|excuse me records|warner music|universal music|atlantic records|interscope|republic records|columbia records|rca records|capitol records|island records|polydor|def jam|ovo sound|aftermath|shady records|top dawg|pg lang|epic records|hollywood records|xl recordings|because music|spinnin records|ultra records|monstercat|geffen|priority records|bad boy|death row|young money|quality control|dreamville|good music|parkwood|se lavy|disney music|av ex|avex|j storm|johnny s entertainment|sm entertainment|jyp entertainment|y g entertainment|hybe|big hit|stones throw|mad decent|owl city)/;
  /* Channel names that are almost always lyric/compilation/re-upload farms. */
  const MV_FARM_CH = /(lyrics|lyrical|status|vibes|7clouds|cloudx|reupload|edits|whatsapp|lofi|slowed|remix|mashup|jukebox|playlist|music world|songs world|song world|hindi songs|bollywood songs|desi beats|dream song|cineverse|xplore|kgs original|trending|viral|hour loop)/;
  const MV_STOP = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'for', 'from', 'with', 'is', 'are', 'be', 'by', 'at', 'or', 'it', 'its', 'as', 'song', 'songs', 'video', 'music', 'official', 'full', 'lyrical', 'lyrics', 'audio', 'feat', 'ft', 'version', 'movie', 'film', 'original']);
  function mvTokens(s) {
    return [...new Set(normText(s).split(' ').filter((w) => w && !MV_STOP.has(w)))];
  }
  function mvRef(q) {
    const core = coreTitle(q.title || '');
    const rawParts = artistPartsRaw(q.artist || '');
    const parts = rawParts.map((s) => normText(s)).filter((s) => s.length >= 3 && !/^(unknown|various|artist|topic|records|music)$/.test(s));
    return {
      title: String(q.title || '').trim(), artist: String(q.artist || '').trim(),
      dur: Number(q.dur || q.duration_sec) || 0,
      core, coreNorm: normText(core), coreToks: mvTokens(core),
      artistParts: parts, artistQ: rawParts[0] || '',
    };
  }
  function titleMatch(ref, normTitle) {
    const coreN = ref.coreNorm;
    if (!coreN || !normTitle) return { score: 0, recall: 0 };
    const cset = new Set(normTitle.split(' '));
    let hit = 0;
    for (const w of ref.coreToks) if (cset.has(w)) hit++;
    const recall = ref.coreToks.length ? hit / ref.coreToks.length : 0;
    if (normTitle === coreN) return { score: 4.3, recall };
    if (normTitle.indexOf(coreN + ' ') === 0) return { score: 3.7, recall };
    if ((' ' + normTitle + ' ').indexOf(' ' + coreN + ' ') >= 0) return { score: 3.1, recall };
    let score = 2.7 * recall;
    if (recall >= 0.75 && ref.coreToks[0] && normTitle.indexOf(ref.coreToks[0]) === 0) score += 0.45;
    if (recall < 0.5) score -= 0.9;
    return { score, recall };
  }
  function mvScore(ref, c) {
    const nTitle = normText(c.title || '');
    const nAlt = c.altTitle ? normText(c.altTitle) : '';
    const t1 = titleMatch(ref, nTitle);
    const t2 = nAlt ? titleMatch(ref, nAlt) : t1;
    const tm = (t2.recall > t1.recall || (t2.recall === t1.recall && t2.score > t1.score)) ? t2 : t1;
    /* title keywords & penalties always come from the upload's search title */
    let sc = tm.score;
    for (const pair of MV_NEG) if (pair[0].some((p) => hasPhrase(nTitle, p))) sc += pair[1];
    let kw = 0;
    if (hasPhrase(nTitle, 'official music video') || hasPhrase(nTitle, 'official video') || hasPhrase(nTitle, 'official full video')) kw = 0.8;
    else if (hasPhrase(nTitle, 'official')) kw = 0.45;
    if (hasPhrase(nTitle, 'music video') || hasPhrase(nTitle, 'video song') || hasPhrase(nTitle, 'full video')) kw = Math.max(kw, 0.55);
    if (hasPhrase(nTitle, 'video')) kw = Math.max(kw, 0.1);
    sc += kw;

    const hay = normText([c.owner || '', c.title || '', c.altTitle || '', (c.artists || []).join(' ')].join(' '));
    const artistHit = ref.artistParts.filter((a) => hasPhrase(hay, a)).length;
    const views = c.views || 0;
    const looksLocalized = tm.recall < 0.34 && (!!c.verified || views >= 5e6) && views >= 5e5;
    if (tm.recall < 0.5 && !looksLocalized) return { score: -999, localized: false };
    if (looksLocalized) sc = Math.max(sc, 1.0);
    if (artistHit) sc += Math.min(0.85, 0.55 + 0.15 * (artistHit - 1));
    if (c.verified) sc += 0.45;
    /* v3.1.9: official channel / label beats random re-uploads with the same
       thumbnail-bait title. */
    const ownN = normText(c.owner || '');
    const officialCh = MV_OFFICIAL_CH.test(ownN);
    const artistOwn = ref.artistParts.some((a) => hasPhrase(ownN, a));
    if (officialCh) sc += 1.2;
    else if (c.verified && artistOwn) sc += 0.35;
    if (!officialCh && MV_FARM_CH.test(ownN)) sc -= 1.1;
    if (!officialCh && !c.verified) sc -= 0.55;
    /* v3.1.9: a "cover" that drops the word from its title (e.g. a re-sung
       movie song on the singer's own channel) must never beat the label. */
    if (!officialCh && !artistOwn && tm.recall < 0.9) sc -= 0.8;
    if (views > 0) sc += Math.min(1.05, Math.log10(1 + views) / 9 * 1.05);
    const len = Number(c.len) || 0, sd = ref.dur;
    if (sd > 30 && len > 20) {
      const diff = Math.abs(len - sd);
      if (diff <= 12) sc += 0.6; else if (diff <= 30) sc += 0.35; else if (diff <= 60) sc += 0.1;
      else if (diff <= 120) sc -= 0.25; else sc -= 0.6;
      if (len < sd * 0.55 - 10) sc -= 0.5;
      if (len > sd * 1.7 + 60) sc -= 0.5;
    }
    if (c.mvType === 'OMV') sc += 0.35;
    if (c.mvType === 'ATV' || c.mvType === 'UGC') sc -= 1.5;
    return { score: sc, localized: looksLocalized };
  }
  async function mvMapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let i = 0;
    async function worker() {
      while (i < items.length) {
        const j = i++;
        try { out[j] = await fn(items[j], j); } catch (e) { out[j] = { error: e }; }
      }
    }
    const workers = [];
    for (let k = 0; k < Math.min(limit, items.length); k++) workers.push(worker());
    await Promise.all(workers);
    return out;
  }
  async function findOfficialMV(q) {
    const ref = mvRef(q);
    if (!ref.core) return null;
    const clean = (s) => String(s || '').replace(/["\u201c\u201d|]/g, ' ').replace(/\s+/g, ' ').trim();
    const base = ref.core + (ref.artistQ ? ' ' + ref.artistQ : '');
    const queries = [];
    const addQ = (s) => { const v = clean(s); if (v && queries.indexOf(v) < 0) queries.push(v); };
    addQ(base + ' official video');
    addQ(base + ' full video');
    const pool = new Map();
    const addRows = (rows) => {
      for (const r of rows || []) {
        if (!r || !r.id || r.id === q.id) continue;
        const cur = pool.get(r.id);
        if (!cur) pool.set(r.id, Object.assign({}, r));
        else {
          cur.verified = cur.verified || r.verified;
          cur.views = Math.max(cur.views || 0, r.views || 0);
          cur.len = cur.len || r.len;
          cur.owner = cur.owner || r.owner;
        }
      }
    };
    /* Fire the three searches together, then classify metadata only for the
       best handful of candidates. This cuts the old worst case (~30 serial
       requests) down to one parallel round + at most 8 metadata lookups. */
    const lists = await Promise.all(queries.slice(0, 2).map((qq) =>
      ytWebSearch(qq).catch(() => [])));
    lists.forEach(addRows);
    const pre = [];
    for (const c of pool.values()) {
      const s = mvScore(ref, c);
      if (s.score > -900) pre.push({ c, s: s.score, localized: s.localized });
    }
    pre.sort((a, b) => b.s - a.s);
    const pick = pre.slice(0, 5);
    for (const x of pre.slice(5)) {
      if (pick.length >= 7) break;
      if (x.localized && (x.c.views || 0) >= 2e6 && x.c.verified) pick.push(x);
    }
    const metas = await mvMapLimit(pick, 5, async (x) => {
      let m = null;
      try { m = await mvMeta(x.c.id); } catch (e) { m = null; }
      return { x, m };
    });
    const omvs = [];
    for (const r of metas) {
      if (!r || !r.x) continue;
      const x = r.x, m = r.m;
      if (!m) continue;
      x.c.altTitle = (m.title && normText(m.title) !== normText(x.c.title)) ? m.title : '';
      if (m.len && !x.c.len) x.c.len = m.len;
      if (m.author && !x.c.owner) x.c.owner = m.author;
      x.c.mvType = m.type;
      const fs = mvScore(ref, x.c);
      if (m.type === 'OMV' && !isTopicLike(m) && fs.score > -900) {
        omvs.push({ c: x.c, meta: m, type: m.type, final: fs.score });
      }
    }
    omvs.sort((a, b) => b.final - a.final);
    for (const x of omvs.slice(0, 2)) {
      try {
        const p = await producerPlayer(x.c.id);
        const ps = (p && p.playabilityStatus) || {};
        const sd = (p && p.streamingData) || {};
        const ok = (!ps.status || ps.status === 'OK') && !!(sd.hlsManifestUrl || (sd.formats && sd.formats.length) || (sd.adaptiveFormats && sd.adaptiveFormats.length));
        if (ok) {
          const vd = (p && p.videoDetails) || {};
          const m = x.meta || {};
          return {
            id: x.c.id, title: m.title || vd.title || x.c.title || '', author: m.author || vd.author || x.c.owner || '',
            len: Number(m.len) || Number(vd.lengthSeconds) || x.c.len || 0, score: x.final,
          };
        }
      } catch (e) {}
    }
    return null;
  }
  const mvResolveCache = {};
  const mvResolvePending = {};
  const MV_RESOLVE_TTL = 30 * 60 * 1000;
  const MV_RESOLVE_NEG_TTL = 10 * 60 * 1000;
  /* v2.5.3: official-MV search does several YouTube round-trips. On a slow
     phone link waiting for it leaves the video stage dark for 10-30s. Cap
     the first-paint wait, play the song's own stream right away, and let
     the search finish in the background so the next resolve is instant. */
  const MV_START_BUDGET_MS = 2200;
  function budgetRace(promise, ms) {
    let timer = 0;
    return Promise.race([
      Promise.resolve(promise).catch(() => null),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); }),
    ]).then((v) => { clearTimeout(timer); return v; });
  }
  async function resolveMusicVideo(ref, fresh) {
    const sid = ref.id;
    const c = mvResolveCache[sid];
    if (!fresh && c) {
      const ttl = (c.res && c.res.mvId) ? MV_RESOLVE_TTL : MV_RESOLVE_NEG_TTL;
      if (Date.now() - c.at < ttl) return c.res;
    }
    if (mvResolvePending[sid]) return mvResolvePending[sid];
    const p = (async () => {
      let srcMeta = null;
      try { srcMeta = await mvMeta(sid); } catch (e) { srcMeta = null; }
      const srcType = srcMeta ? srcMeta.type : '';
      let res = null;
      if (srcType === 'OMV' && !isTopicLike(srcMeta)) {
        /* the song is already a real music video upload: play it as is */
        res = {
          mvId: sid, title: srcMeta.title || ref.title || '', author: srcMeta.author || ref.artist || '',
          len: srcMeta.len || ref.dur || 0, sourceType: 'OMV',
        };
      } else {
        const title = ref.title || (srcMeta && srcMeta.title) || '';
        const artist = ref.artist || (srcMeta && srcMeta.author) || '';
        const dur = ref.dur || (srcMeta && srcMeta.len) || 0;
        let found = null;
        if (title) {
          try { found = await findOfficialMV({ id: sid, title, artist, dur }); } catch (e) { found = null; }
        }
        if (found && found.id && found.id !== sid) {
          res = {
            mvId: found.id, title: found.title || '', author: found.author || '',
            len: found.len || 0, sourceType: srcType || 'unknown', score: found.score,
          };
        } else {
          res = { mvId: '', sourceType: srcType || 'unknown', error: 'No music video found for this song' };
        }
      }
      mvResolveCache[sid] = { at: Date.now(), res };
      return res;
    })();
    mvResolvePending[sid] = p;
    try { return await p; } finally { delete mvResolvePending[sid]; }
  }

  /* ── album / playlist / artist / radio ───────────────────────── */
  function mapShelfRows(resp, opts) {
    const o = opts || {};
    const shelves = [];
    for (const key of ['musicPlaylistShelfRenderer', 'musicShelfRenderer']) {
      for (const box of findAll(resp, key)) {
        if (box && Array.isArray(box.contents)) shelves.push(box.contents);
      }
    }
    const out = [];
    for (const contents of shelves) {
      for (const row of contents) {
        if (!row || !row.musicResponsiveListItemRenderer) continue;
        const t = parseMRLIR(row.musicResponsiveListItemRenderer);
        if (!t) continue;
        if (o.fallbackThumb && !t.thumbnail) t.thumbnail = o.fallbackThumb;
        if (o.album) { /* keep album name handy */ }
        out.push(t);
      }
      if (out.length) break;
    }
    return dedupeTracks(out);
  }

  async function album(browseId) {
    const d = await yt('browse', { browseId }, 15);
    const hdr = findOne(d, 'musicResponsiveHeaderRenderer') || {};
    const title = txt(hdr.title) || 'Album';
    const artist = txt(hdr.straplineTextOne);
    const sub = runs(hdr.subtitle).map((r) => String(r.text || '').trim());
    let year = '';
    for (const p of sub) if (/^\d{4}$/.test(p)) year = p;
    const thumb = lastUrl(hdr.thumbnail && hdr.thumbnail.musicThumbnailRenderer && hdr.thumbnail.musicThumbnailRenderer.thumbnail) || lastUrl(findOne(hdr, 'thumbnails'));
    const tracks = mapShelfRows(d, { fallbackThumb: thumb });
    return { album: { browse_id: browseId, title, artist, artist_id: '', year, thumbnail: thumb }, tracks };
  }

  async function playlist(playlistId) {
    const browseId = String(playlistId || '').startsWith('VL') ? playlistId : 'VL' + playlistId;
    const d = await yt('browse', { browseId }, 15);
    const hdr = findOne(d, 'musicResponsiveHeaderRenderer') || findOne(d, 'musicEditablePlaylistDetailHeaderRenderer') || {};
    const title = txt(hdr.title) || 'Playlist';
    const thumb = lastUrl(hdr.thumbnail && hdr.thumbnail.musicThumbnailRenderer && hdr.thumbnail.musicThumbnailRenderer.thumbnail) || lastUrl(findOne(hdr, 'thumbnails'));
    const tracks = mapShelfRows(d, { fallbackThumb: thumb });
    return { title, tracks, thumbnail: thumb };
  }

  async function artist(channelId) {
    const d = await yt('browse', { browseId: channelId }, 15);
    const hdr = d && d.header && (d.header.musicImmersiveHeaderRenderer || d.header.musicVisualHeaderRenderer) || {};
    const name = txt(hdr.title) || 'Artist';
    const description = txt(hdr.description).slice(0, 800);
    let thumbnail = lastUrl(hdr.thumbnail && hdr.thumbnail.musicThumbnailRenderer && hdr.thumbnail.musicThumbnailRenderer.thumbnail);
    let subscribers = 0;
    const subBtn = findOne(hdr, 'subscribeButtonRenderer') || {};
    const subTxt = txt(subBtn.subscriberCountText);
    if (subTxt) subscribers = parseLooseCount(subTxt);
    const top = [];
    let albums = [], singles = [], related = [];
    const tab = (((d.contents || {}).singleColumnBrowseResultsRenderer || {}).tabs || [{}])[0].tabRenderer || {};
    const contents = (((tab.content || {}).sectionListRenderer || {}).contents) || [];
    for (const sec of contents) {
      const car = sec && sec.musicCarouselShelfRenderer;
      if (car) {
        const title = txt(((car.header || {}).musicCarouselShelfBasicHeaderRenderer || {}).title);
        const items = (car.contents || []).map((x) => x.musicTwoRowItemRenderer).filter(Boolean).map(parseTwoRowItem).filter(Boolean);
        const mapAlbum = (p) => {
          let year = '', artist = '';
          for (const part of p.subParts) {
            if (/^\d{4}$/.test(part)) year = part;
            else if (!/^(Album|Single|EP)$/i.test(part) && artist === '') artist = part;
          }
          return { browse_id: p.bid, title: p.title, artist: artist || name, artist_id: '', year, thumbnail: p.thumb };
        };
        if (/^albums/i.test(title)) albums = items.filter((p) => p.bid).map(mapAlbum);
        else if (/^singles/i.test(title)) singles = items.filter((p) => p.bid).map(mapAlbum);
        else if (/fans might also like|similar/i.test(title)) {
          related = items.filter((p) => p.isArtist).map((p) => ({ channel_id: p.bid, name: p.title, thumbnail: p.thumb, description: '', subscribers: parseLooseCount(p.subParts.find((s) => /monthly audience/i.test(s)) || ''), top_tracks: [] }));
        }
        continue;
      }
      const shelf = sec && sec.musicShelfRenderer;
      if (shelf && (shelf.contents || []).length) {
        for (const row of shelf.contents) {
          const t = parseMRLIR(row.musicResponsiveListItemRenderer);
          if (t) top.push(t);
        }
        continue;
      }
    }
    if (!thumbnail && top.length) thumbnail = top[0].thumbnail;
    return {
      channel_id: channelId, name, description, subscribers, thumbnail,
      top_tracks: dedupeTracks(top).slice(0, 12), albums, singles, related,
    };
  }

  async function radio(seed, limit) {
    limit = Math.min(50, Math.max(1, Number(limit) || 25));
    const d = await yt('next', {
      enablePersistentPlaylistPanel: true, isAudioOnly: true, tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
      videoId: seed, playlistId: 'RDAMVM' + seed, params: 'wAEB',
    }, 15);
    const panels = findAll(d, 'playlistPanelRenderer');
    const panel = panels.find((p) => p && p.contents && p.contents.length) || {};
    const out = [];
    for (const it of panel.contents || []) {
      const v = it && it.playlistPanelVideoRenderer;
      if (!v) continue;
      let id = v.videoId || '';
      if (!id) {
        const we = (v.navigationEndpoint || {}).watchEndpoint;
        if (we && we.videoId) id = we.videoId;
      }
      if (!id) continue;
      const title = txt(v.title);
      // longBylineText: artists (pageType ARTIST) • album (pageType ALBUM) • year
      const lbRuns = runs(v.longBylineText);
      const artistParts = [], albumParts = [];
      for (const r of lbRuns) {
        const t = String(r.text || '').trim();
        if (!t || t === '•' || t === '·' || t === ',' || t === '&' || /^\d{4}$/.test(t)) continue;
        const be = (r.navigationEndpoint || {}).browseEndpoint || {};
        const cfg = be.browseEndpointContextSupportedConfigs;
        const pt = cfg && cfg.browseEndpointContextMusicConfig && cfg.browseEndpointContextMusicConfig.pageType || '';
        if (/ALBUM/.test(pt) || (be.browseId || '').startsWith('MPRE')) albumParts.push(t);
        else if (!/YEAR/.test(pt)) artistParts.push(t);
      }
      const artist = artistParts.join(', ') || 'Unknown artist';
      const durText = txt(v.lengthText);
      const thumb = lastUrl(v.thumbnail && v.thumbnail.thumbnails);
      out.push(track({ id, title, artist, durText, thumb, album: albumParts[0] || '', artistId: '' }));
      if (out.length >= limit) break;
    }
    // skip the seed itself? keep it — queue continues after it
    const tracks = dedupeTracks(out).slice(0, limit);
    if (tracks.length <= 1) {
      // fallback: no radio panel → similar songs search
      const seedTrack = await songDetails(seed);
      if (seedTrack) {
        const more = await searchEverywhere(seedTrack.artist + ' ' + seedTrack.title, limit).catch(() => []);
        if (more.length) return dedupeTracks(more).slice(0, limit);
      }
    }
    return tracks;
  }

  async function charts() {
    const d = await yt('browse', { browseId: 'FEmusic_charts', formData: { selectedValues: ['ZZ'] } }, 15);
    const out = [];
    for (const car of findAll(d, 'musicCarouselShelfRenderer')) {
      for (const it of (car && car.contents) || []) {
        const two = it.musicTwoRowItemRenderer;
        if (!two) continue;
        const p = parseTwoRowItem(two);
        if (!p || !p.bid) continue;
        let pid = p.bid;
        if (pid.startsWith('VL')) pid = pid.slice(2);
        out.push({ playlist_id: pid, title: p.title, subtitle: p.subText || 'Chart', thumbnail: p.thumb });
      }
    }
    return out;
  }

  async function moods() {
    const d = await yt('browse', { browseId: 'FEmusic_moods_and_genres' }, 15);
    const sections = [];
    for (const sec of (findAll(d, 'gridRenderer') || [])) {
      const title = txt(((sec.header || {}).gridHeaderRenderer || {}).title) || 'Moods';
      const items = [];
      for (const it of sec.items || []) {
        const nb = it && it.musicNavigationButtonRenderer;
        if (!nb) continue;
        const t = txt(nb.buttonText);
        const cmd = (((nb.clickCommand || {}).browseEndpoint) || {});
        if (t && cmd.params) items.push({ title: t, params: cmd.params });
      }
      if (items.length) sections.push({ title, items });
    }
    // fallback: navigation buttons anywhere
    if (!sections.length) {
      const items = [];
      for (const nb of findAll(d, 'musicNavigationButtonRenderer')) {
        const t = txt(nb.buttonText);
        const cmd = (((nb.clickCommand || {}).browseEndpoint) || {});
        if (t && cmd.params) items.push({ title: t, params: cmd.params });
      }
      if (items.length) sections.push({ title: 'Moods & genres', items });
    }
    return sections;
  }

  async function moodPlaylists(params) {
    const d = await yt('browse', { browseId: 'FEmusic_moods_and_genres_category', params }, 15);
    const out = [];
    for (const car of findAll(d, 'musicCarouselShelfRenderer')) {
      for (const it of (car && car.contents) || []) {
        const two = it.musicTwoRowItemRenderer;
        if (!two) continue;
        const p = parseTwoRowItem(two);
        if (!p || !p.bid) continue;
        let pid = p.bid;
        if (pid.startsWith('VL')) pid = pid.slice(2);
        out.push({ playlist_id: pid, title: p.title, subtitle: p.subText || '', thumbnail: p.thumb });
      }
    }
    // also plain responsive rows (some moods)
    if (!out.length) {
      for (const row of findAll(d, 'musicResponsiveListItemRenderer')) {
        const c0 = runs(row.flexColumns && row.flexColumns[0] && row.flexColumns[0].musicResponsiveListItemFlexColumnRenderer && row.flexColumns[0].musicResponsiveListItemFlexColumnRenderer.text);
        const be = (row.navigationEndpoint || {}).browseEndpoint || (c0[0] && (c0[0].navigationEndpoint || {}).browseEndpoint) || {};
        const pid = String(be.browseId || '').replace(/^VL/, '');
        if (pid && c0[0]) out.push({ playlist_id: pid, title: txt(row.flexColumns[0].musicResponsiveListItemFlexColumnRenderer.text), subtitle: '', thumbnail: lastUrl(row.thumbnail && row.thumbnail.musicThumbnailRenderer && row.thumbnail.musicThumbnailRenderer.thumbnail) });
      }
    }
    return out;
  }

  async function explore() {
    const d = await yt('browse', { browseId: 'FEmusic_explore' }, 15);
    let albums = [], trending = [], videos = [];
    for (const car of findAll(d, 'musicCarouselShelfRenderer')) {
      const title = txt(((car.header || {}).musicCarouselShelfBasicHeaderRenderer || {}).title);
      const contents = car.contents || [];
      if (/^new albums/i.test(title)) {
        for (const it of contents) {
          const two = it.musicTwoRowItemRenderer; if (!two) continue;
          const p = parseTwoRowItem(two); if (!p || !p.bid) continue;
          let artist = '', year = '';
          for (const s of p.subParts) { if (/^\d{4}$/.test(s)) year = s; else if (!/^(Album|Single|EP)$/i.test(s) && !artist) artist = s; }
          albums.push({ browse_id: p.bid, title: p.title, artist, artist_id: '', year, thumbnail: p.thumb });
        }
      } else if (/^trending/i.test(title)) {
        for (const it of contents) {
          const row = it.musicResponsiveListItemRenderer; if (!row) continue;
          const t = parseMRLIR(row); if (t) trending.push(t);
        }
      } else if (/^new music videos/i.test(title)) {
        for (const it of contents) {
          const two = it.musicTwoRowItemRenderer; if (!two) continue;
          const p = parseTwoRowItem(two);
          if (!p) continue;
          const id = String(p.bid || '').replace(/^(VL)?/, '');
          // videos carousel: nav is a playlist-like browse id, title run may carry watchEndpoint
          let vid = (runs(two.title)[0] && (runs(two.title)[0].navigationEndpoint || {}).watchEndpoint || {}).videoId || '';
          if (!vid) {
            const ov = (two.overlay || {});
            const w = findOne(ov, 'watchEndpoint');
            if (w && w.videoId) vid = w.videoId;
          }
          if (!vid && two.navigationEndpoint && two.navigationEndpoint.watchEndpoint) vid = two.navigationEndpoint.watchEndpoint.videoId;
          if (!vid) continue;
          let artist = p.subParts.filter((s) => !/views?$|^MUSIC/i.test(s) && !/^\d+(:\d{1,2}){1,2}$/.test(s)).join(', ');
          const durText = p.subParts.find((s) => /^\d+(:\d{1,2}){1,2}$/.test(s)) || '';
          videos.push(track({ id: vid, title: p.title, artist: artist || 'Unknown artist', durText, thumb: p.thumb }));
        }
      }
    }
    // tre窶波ing can also live in responsive shelves outside carousels
    if (!trending.length) {
      const rows = findAll(d, 'musicResponsiveListItemRenderer');
      for (const row of rows) { const t = parseMRLIR(row); if (t) trending.push(t); }
    }
    const trendOut = dedupeTracks(trending).slice(0, 20);
    /* v3.3.3: explore rows often carry no length; resolve them in the background.
       U.backfillDurations writes the result into the track objects + cache. */
    try { if (window.U && U.backfillDurations) U.backfillDurations(trendOut).catch(() => {}); } catch (e) {}
    return { albums, trending: trendOut, videos: dedupeTracks(videos).slice(0, 20) };
  }

  /* ── viral / trending shelves (real songs, not topics) ───────── */
  function looksLikeCompilation(t) {
    if (!t) return true;
    const title = String(t.title || '').trim();
    if (!title) return true;
    if (/\b(top\s*\d+|top hits|best (english|hindi|bollywood|hollywood|pop|songs)|biggest songs|all songs|full album|full movie|audio jukebox|jukebox|nonstop|non-stop|mashup mix|mega mix|dj mix|playlist|compilation|hits? of \d{4}|songs? \d{4}|hits? \d{4})\b/i.test(title)) return true;
    if (/\b\d{2,3}\s+(best|top|hit|popular|greatest)\b/i.test(title)) return true;
    const artist = String(t.artist || '');
    if (/billboard|top\s*\d+|playlist|compilation|jukebox|mix\s*\d|records\s*\d/i.test(artist)) return true;
    if (/\b(best|top|latest|new|viral)\b.*\b(songs?|hits?|music)\b.*\b(20\d\d|mix|collection|playlist)\b/i.test(title)) return true;
    const dur = Number(t.duration_sec || 0);
    if (dur > 900) return true;
    return false;
  }
  /* v3.1.3: strict "Hollywood" classifier — the shelf is English/Western
     chart music only. Regional Indian / Pakistani / Bangladeshi / Nepali /
     Lankan tracks, K/J-pop, Latin acts and anything with non-Latin script
     are kept out of the western rail. */
  const NON_LATIN = /[\u0400-\u04FF\u0530-\u058F\u0590-\u06FF\u0900-\u0DFF\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;
  const WEST_BLOCK = new RegExp('(?:^|[^a-z])(?:' + [
    'bollywood','hindi','punjabi','tamil','telugu','malayalam','kannada','marathi','bhojpuri','gujarati','bengali','odia','assamese',
    'indian','india','desi','bhangra','filmi','filmy','ghazal','qawwali','coke studio','pakistani','pakistan','urdu','nepali','nepal',
    'bangladeshi','bangladesh','sri lanka','sinhala','lollywood','tollywood','kollywood','sandalwood','mollywood','t-series','saregama',
    'zee music','tips official','sony music india','yrf','speed records','white hill','desi junction','apna punjab','geo entertainment','ary digital',
    'arijit','shreya ghoshal','neha kakkar','karan aujla','diljit','sidhu moosewala','ap dhillon','guru randhawa','badshah','honey singh',
    'jubin','armaan malik','sonu nigam','udit narayan','kumar sanu','alka yagnik','sunidhi chauhan','pritam','amit trivedi','mithoon',
    'tanishk','himesh','mika singh','atif aslam','rahat fateh','a.r. rahman','ar rahman','anirudh','sid sriram','jakes bejoy','sai abhyankkar',
    'devi sri prasad','yuvan shankar','harris jayaraj','g.v. prakash','shankar mahadevan','vishal and sheykhar','vishal-sheykhar','vishal sheykhar',
    'shashwat sachdev','madhubanti','faheem abdullah','rito riba','siddhant kaushal','jasmine sandlas','gajendra verma','anuv jain',
    'paal dabba','mofusion','javed ali','sonu kakkar','dhvani bhanushali','asees kaur','b praak','tulsi kumar','palak muchhal','shilpa rao',
    'antra mitra','raftaar','ikka','ammy virk','satinder sartaaj','nusrat fateh','momina mustehsan','darshan raval','stebin ben',
    'santhosh narayanan','shekhar ravjiani','mohit chauhan','harshdeep kaur','nucleya','divine','shubh','prem dhillon','gurinder gill',
    'jass manak','jassie gill','akhil','amrit maan','navaan sandhu','parmish verma','babbu maan','gurdas maan','daler mehndi','malkit singh',
    'jasleen royal','talwiinder','bambii','baini','arjan dhillon','bir','jatt','punjabi','haryanvi','rajasthani','marwadi','tamil','telugu',
    'bad bunny','karol g','j balvin','ozuna','maluma','rauw alejandro','peso pluma','feid','anuel','daddy yankee','becky g','manuel turizo',
    'sebastian yatra','jhayco','myke towers','farruko','natti natasha','shakira','kali uchis',
    'bts','blackpink','stray kids','twice','newjeans','aespa','le sserafim','itzy','enhypen','seventeen','tomorrow x together','nct','exo',
    'red velvet','gidle','(g)i-dle','babymonster','k-pop','j-pop','c-pop','mandopop','radwimps','yoasobi','kenshi yonezu','fujii kaze',
    'tulus','aditya rikhari','bismil','sachin-jigar','emiway bantai','emiway','saabi bhinder','jennie','eypio','jatuh suka','saath chale','sahiba',
    'maanu','annural khalid','bintu pabra','shiva choudhary','sihag muzik','jordan sandhu','sultaan','kaptaan','avvy sra','sherine','btmanna ansak',
    'bayaan','sherazam','sheheryar','zoha waseem','hearts2hearts','madhurxo','aya nakamura','jhol','kabze','aarzu','majboor','safar'
  ].join('|') + ')(?:[^a-z]|$)', 'i');
  const WEST_FROM_RE = /\((?:from|music from|featured in|original)\b[^)]*["\u201c]/i;
  function isWesternTrack(t) {
    if (!t) return false;
    const title = String(t.title || '');
    const artist = String(t.artist || '');
    const all = title + ' ' + artist;
    if (NON_LATIN.test(all)) return false;
    if (WEST_BLOCK.test(all)) return false;
    if (WEST_FROM_RE.test(title)) return false;
    return true;
  }
  function filterRealSongs(list, region) {
    const out = [];
    const seen = {};
    (list || []).forEach((t) => {
      if (looksLikeCompilation(t)) return;
      if (region === 'holly' && !isWesternTrack(t)) return;
      /* v3.1.12: Bhojpuri tracks are kept out of every shelf and list. */
      if (/(?:bhojpuri|bhojpuriya|pawan singh|khesari lal|nirahua|dinesh lal yadav|tapu mishra|kumar lulu|akshara singh|ankush raja|shilpi raj|neelkamal singh|ritesh pandey|kalpana patowary|manoj tiwari|raja hasan|arvind akela kallu)/i.test(String((t.title||'') + ' ' + (t.artist||'') + ' ' + ((t.artists||[]).join(' '))))) return;
      const k = t.video_id || (t.title + '|' + t.artist);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(t);
    });
    return out;
  }
  const viralCache = {};
  const tasteCache = {};
  /* v2.0: trending rotates on a 5-hour window (same buckets as the engine). */
  /* v3.1.12: shelves rotate DAILY (was 5h); every list refreshes at local midnight. */
  const VIRAL_TTL = 24 * 60 * 60 * 1000;
  const FIVE_H_MS = 24 * 60 * 60 * 1000;
  function fiveHourBucket() { return Math.floor(Date.now() / FIVE_H_MS); }
  const BOLLY_ROT = [
    ['latest bollywood songs 2026', 'viral bollywood songs', 'trending hindi songs 2026', 'new hindi song 2026', 'arijit singh new song'],
    ['trending hindi songs this week', 'new bollywood hits 2026', 'punjabi viral songs 2026', 'top hindi songs 2026', 'bollywood chart 2026'],
    ['latest hindi songs 2026', 'bollywood trending now', 'indian top hits 2026', 'new release hindi songs', 'hindi party songs 2026'],
    ['viral hindi songs 2026', 'bollywood top 20', 'fresh hindi hits', 'trending bollywood 2026', 'hindi romance hits 2026'],
    ['new bollywood song 2026', 'hindi trending playlist', 'top bollywood hits 2026', 'punjabi hits 2026', 'hindi sad songs 2026'],
    ['trending bollywood songs', 'latest hindi hits 2026', 'bollywood dance songs 2026', 'hindi viral reel songs', 'arijit singh latest 2026'],
  ];
  const HOLLY_ROT = [
    ['billboard hot 100 2026', 'top english songs 2026', 'new english songs 2026', 'pop hits 2026', 'trending english songs this week'],
    ['billboard hot 100 this week', 'viral pop songs 2026', 'top 40 hits 2026', 'best english songs 2026', 'new pop releases 2026'],
    ['us top hits 2026', 'uk top 40 2026', 'global top songs 2026', 'trending pop songs 2026', 'english new song 2026'],
    ['spotify top songs 2026', 'top billboard hits 2026', 'fresh english songs 2026', 'viral english hits 2026', 'pop song 2026'],
    ['hot 100 songs 2026', 'latest english songs 2026', 'trending music 2026', 'tiktok viral english songs 2026', 'new english pop 2026'],
    ['billboard top 20 2026', 'viral english songs 2026', 'top english hits 2026', 'global hits 2026', 'trending pop hits 2026'],
  ];
  const TREND_ROT = [
    ['trending songs 2026', 'top hits 2026', 'viral songs 2026'],
    ['trending songs this week', 'top songs 2026', 'latest hits 2026'],
    ["what's trending now songs", 'top 50 songs 2026', 'viral music 2026'],
    ['trending music this week', 'best songs 2026', 'hot songs 2026'],
    ['new trending songs 2026', 'chart topping songs 2026', 'popular songs 2026'],
    ['trending hits today', 'top global songs 2026', 'fresh viral songs 2026'],
  ];
  async function viral() {
    const bucket = fiveHourBucket();
    const c = viralCache.viral;
    if (c && c.bucket === bucket && Date.now() - c.at < VIRAL_TTL) return c.data;
    const i = bucket % BOLLY_ROT.length;
    const bollyQ = BOLLY_ROT[i];
    const hollyQ = HOLLY_ROT[i % HOLLY_ROT.length];
    const run = async (qs, tag) => {
      const parts = await Promise.allSettled(qs.map((q) => searchEverywhere(q, 20)));
      const out = [];
      const lists = parts.map((p) => (p.status === 'fulfilled' && p.value) ? p.value : []).filter((l) => l.length);
      const max = Math.max(0, ...lists.map((l) => l.length));
      for (let i = 0; i < max; i++) for (const l of lists) { if (l[i]) out.push(l[i]); }
      return filterRealSongs(dedupeTracks(out), tag).slice(0, 24);
    };
    const [bollywood, hollywood] = await Promise.all([run(bollyQ, 'bolly'), run(hollyQ, 'holly')]);
    const data = { bollywood, hollywood, updated: Date.now(), bucket, next_update: (bucket + 1) * FIVE_H_MS };
    viralCache.viral = { at: Date.now(), bucket, data };
    return data;
  }
  async function trendingAll() {
    const bucket = fiveHourBucket();
    const c = viralCache.trending;
    if (c && c.bucket === bucket && Date.now() - c.at < VIRAL_TTL) return c.data;
    const seeds = TREND_ROT[bucket % TREND_ROT.length];
    const [ex, b, ...rest] = await Promise.allSettled([
      explore(), viral(), ...seeds.map((s) => searchEverywhere(s, 30)),
    ]);
    const out = [];
    if (ex.status === 'fulfilled' && ex.value) out.push(...(ex.value.trending || []));
    if (b.status === 'fulfilled' && b.value) out.push(...(b.value.bollywood || []), ...(b.value.hollywood || []));
    for (const r of rest) if (r.status === 'fulfilled' && r.value) out.push(...r.value);
    const trendList = filterRealSongs(dedupeTracks(out)).slice(0, 80);
    try { if (window.U && U.backfillDurations) U.backfillDurations(trendList).catch(() => {}); } catch (e) {}
    const data = { tracks: trendList, updated: Date.now(), bucket, next_update: (bucket + 1) * FIVE_H_MS };
    viralCache.trending = { at: Date.now(), bucket, data };
    return data;
  }

  /* ── personalised home shelves ─────────────────────────────────
     Default rows lean into Indian + global listening (India, Bollywood,
     Hollywood, lofi). `for` carries pipe-separated seeds built on the
     device from the listener's own top artists / recent tracks. */
  const homeShelvesCache = {};
  const homeBucket = () => Math.floor(Date.now() / (24 * 3600 * 1000));
  async function homeShelves(seedStr) {
    const cacheKey = String(seedStr || '');
    const hit = homeShelvesCache[cacheKey];
    if (hit && hit.bucket === homeBucket()) return hit.data;
    /* v2.4: five home shelves — Trending in India, Bollywood, Hollywood,
       Made for you, India Bollywood Heat — all on the same 5-hour window. */
    const seeds = cacheKey.split('|').map((x) => x.trim()).filter(Boolean).slice(0, 2);
    /* v3.1.5: with listener seeds, the shelf list leads with their picks and
       trims the generic defaults — fewer search calls, faster Home paint. */
    const quick = seeds.length ? [
      { title: 'Made for you', query: dayTag + " top hits", personal: true },
    ] : [
      { title: 'Made for you', query: "today's top hits", personal: true },
      { title: 'Made for you', query: 'chill lofi beats', personal: true },
      { title: 'Made for you', query: 'late night drive songs', personal: true },
      { title: 'Made for you', query: 'focus flow', personal: true },
    ];
    seeds.forEach((sd, i) => quick.unshift({ title: i === 0 ? 'Made for you' : ('More like ' + sd), query: sd + ' songs', seed: sd, personal: true }));
    const dedupe = (arr) => {
      const seen = new Set(); const out = [];
      for (const t of arr || []) { const id = t && (t.video_id || t.videoId); if (!id || seen.has(id)) continue; seen.add(id); out.push(t); }
      return out;
    };
    const dayN = homeBucket();
    const dayTag = ['today', 'new', 'viral', 'trending', 'top', 'fresh', 'hot'][dayN % 7];
    const [qRes, vRes, tRes] = await Promise.allSettled([
      Promise.allSettled(quick.map(async (d) => {
        try { return filterRealSongs(await searchSongs(d.query, 24)).slice(0, 24); } catch (e) { return []; }
      })),
      viral(),
      trendingAll(),
    ]);
    const lists = qRes.status === 'fulfilled' ? qRes.value.map((r) => (r.status === 'fulfilled' ? r.value : [])) : [];
    const made = [];
    const maxL = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < maxL && made.length < 40; i++) for (const l of lists) { if (l[i]) made.push(l[i]); }
    const viralD = vRes.status === 'fulfilled' && vRes.value ? vRes.value : {};
    const trendTracks = (tRes.status === 'fulfilled' && tRes.value && tRes.value.tracks) || [];
    const bolly = dedupe(viralD.bollywood || []).slice(0, 40);
    const holly = filterRealSongs(dedupe((viralD.hollywood || []).concat((trendTracks || []).filter((t) => isWesternTrack(t)))), 'holly').slice(0, 40);
    const trend = dedupe(trendTracks).slice(0, 40);
    const heat = dedupe([].concat((viralD.bollywood || []).slice(12), trendTracks.slice(8, 40))).slice(0, 40);
    const shelves = [];
    if (trend.length) shelves.push({ title: 'Trending in India', query: 'trending india songs', personal: false, tracks: trend });
    if (bolly.length) shelves.push({ title: 'Bollywood', query: 'bollywood hits', personal: false, tracks: bolly });
    if (holly.length) shelves.push({ title: 'Hollywood', query: 'hollywood top hits', personal: false, tracks: holly });
    const madeD = dedupe(made).slice(0, 40);
    if (madeD.length) shelves.push({ title: 'Made for you', query: 'picked for you', personal: true, tracks: madeD });
    if (heat.length) shelves.push({ title: 'India Bollywood Heat', query: 'bollywood heat', personal: false, tracks: heat });
    const data = { shelves, personalized: seeds.length > 0 };
    if (shelves.length) homeShelvesCache[cacheKey] = { at: Date.now(), bucket: homeBucket(), data };
    return data;
  }

  /* ── lyrics (LRCLIB + YTM browse lyrics fallback) ────────────── */
  const _STAMP_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const _META_RE = /^\[[a-z]+:/;
  function parseLrc(lrc) {
    const lines = [];
    if (!lrc) return lines;
    for (const raw of String(lrc).split(/\r?\n/)) {
      const s = raw.trim();
      if (!s || _META_RE.test(s)) continue;
      const stamps = [];
      let m; _STAMP_RE.lastIndex = 0;
      let textStart = 0;
      while ((m = _STAMP_RE.exec(s))) {
        stamps.push(m.index);
        const min = Number(m[1]) || 0, sec = Number(m[2]) || 0;
        let frac = m[3] ? Number(String(m[3]).padEnd(3, '0').slice(0, 3)) : 0;
        stamps.push(-(min * 60 + sec) * 1000 - frac);
        textStart = _STAMP_RE.lastIndex;
      }
      if (!stamps.length) continue;
      const text = s.slice(textStart).trim();
      if (!text) continue;
      // pairs of [index, -ms]
      for (let i = 0; i + 1 < stamps.length; i += 2) {
        lines.push({ time_ms: Math.round(-stamps[i + 1]), text });
      }
    }
    // dedupe identical (time,text) and sort
    const seen = new Set();
    const out = [];
    for (const ln of lines) {
      const key = ln.time_ms + '|' + ln.text;
      if (seen.has(key)) continue;
      seen.add(key); out.push(ln);
    }
    out.sort((a, b) => a.time_ms - b.time_ms || a.text.localeCompare(b.text));
    return out;
  }

  async function lrclibJson(url, timeoutSec) {
    try {
      const r = await rawGet(url, { 'User-Agent': 'MOETIFY/1.0' }, timeoutSec || 12);
      if (r.status < 200 || r.status >= 300) return null;
      return JSON.parse(r.text);
    } catch (e) { return null; }
  }
  async function lyrics(q) {
    const vid = q.video_id || '', artist = String(q.artist || '').trim(), title = String(q.title || '').trim();
    const dur = Number(q.duration) || 0;
    const cleanTitle = title
      .replace(/\s*[\(\[](official|lyrics?|audio|video|visualizer|music video|from\s+["']?[^)\]]+["']?|remaster(ed)?|hd|4k|full song|with lyrics)[^)\]]*[\)\]]/gi, '')
      .replace(/\s+-\s+(official|lyric|audio|video|visualizer).*$/i, '')
      .trim() || title;
    let plain = null, synced = null, source = '';
    // 1) exact signature lookup
    if (artist && cleanTitle) {
      let u = 'https://lrclib.net/api/get?track_name=' + encodeURIComponent(cleanTitle) + '&artist_name=' + encodeURIComponent(artist);
      if (dur) u += '&duration=' + encodeURIComponent(String(dur));
      const exact = await lrclibJson(u, 10);
      if (exact && !Array.isArray(exact) && (exact.syncedLyrics || exact.plainLyrics)) {
        synced = exact.syncedLyrics || null; plain = exact.plainLyrics || null; source = 'lrclib';
      }
    }
    // 2) fuzzy searches
    const searches = [];
    if (artist && cleanTitle) searches.push('https://lrclib.net/api/search?track_name=' + encodeURIComponent(cleanTitle) + '&artist_name=' + encodeURIComponent(artist));
    if (cleanTitle) searches.push('https://lrclib.net/api/search?q=' + encodeURIComponent((artist ? artist + ' ' : '') + cleanTitle));
    if (title && title !== cleanTitle) searches.push('https://lrclib.net/api/search?q=' + encodeURIComponent(title));
    const score = (x) => {
      let sc = 0;
      if (x.syncedLyrics) sc += 50;
      if (dur && x.duration && Math.abs(Number(x.duration) - dur) <= 5) sc += 25;
      const nm = String(x.trackName || '').toLowerCase();
      if (nm && (nm === title.toLowerCase() || nm === cleanTitle.toLowerCase())) sc += 15;
      else if (nm && cleanTitle.toLowerCase().includes(nm)) sc += 8;
      if (artist && String(x.artistName || '').toLowerCase().includes(artist.toLowerCase().split(',')[0].trim())) sc += 10;
      return sc;
    };
    if (!synced && !plain) {
      for (const u of searches) {
        const arr = await lrclibJson(u, 10);
        if (!Array.isArray(arr) || !arr.length) continue;
        const list = arr.filter((x) => x && (x.syncedLyrics || x.plainLyrics));
        list.sort((a, b) => score(b) - score(a));
        if (list.length) {
          synced = list[0].syncedLyrics || null;
          plain = list[0].plainLyrics || null;
          source = 'lrclib';
          if (synced) break;
        }
      }
    }
    // 3) YouTube Music lyrics tab (IOS client `next` → lyrics browse id)
    if (!synced && !plain && vid) {
      try {
        const d = await yt('next', { videoId: vid, isAudioOnly: true }, 15);
        const all = JSON.stringify(d);
        const m = all.match(/MPLYt[\w-]{10,}/);
        if (m) {
          const br = await yt('browse', { browseId: m[0] }, 12);
          const text = collectLyricsText(br);
          if (text) { plain = text; source = 'ytmusic'; }
        }
      } catch (e) {}
    }
    const parsed = synced ? parseLrc(synced) : [];
    if (!plain && parsed.length) plain = parsed.map((l) => l.text).join('\n');
    return { plain, synced: !!parsed.length, lines: parsed, source };
  }
  function collectLyricsText(obj) {
    // musicDescriptionShelfRenderer description runs (newline-bearing)
    const boxes = findAll(obj, 'musicDescriptionShelfRenderer');
    for (const b of boxes) {
      const t = txt(b && b.description);
      if (t && t.split('\n').length >= 2) return t;
    }
    // timed lyrics: musicTranscriptRenderer / lyrics runs with timestamps
    const tr = findAll(obj, 'transcriptSegmentRenderer');
    if (tr.length) return tr.map((s) => txt(s.snippet)).filter(Boolean).join('\n');
    return '';
  }
  /* remembered-line scoring (ported from the Hearth lyric matcher) */
  function normLine(text) {
    return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s{2,}/g, ' ').trim();
  }
  function scoreLine(query, line) {
    query = normLine(query); line = normLine(line);
    if (!query || !line) return 0;
    if (query === line) return 1;
    if (line.indexOf(query) >= 0) return 0.9 + 0.1 * Math.min(1, query.length / Math.max(1, line.length));
    const qTokens = query.split(' ').filter(Boolean);
    if (!qTokens.length) return 0;
    const lTokens = line.split(' ');
    const uniq = Array.from(new Set(qTokens));
    const overlap = uniq.filter((tok) => lTokens.indexOf(tok) >= 0).length;
    if (overlap === uniq.length) {
      let pos = 0, inOrder = true;
      for (const tok of qTokens) {
        const found = lTokens.indexOf(tok, pos);
        if (found < 0) { inOrder = false; break; }
        pos = found + 1;
      }
      return inOrder ? 0.8 : 0.72;
    }
    return Math.round(0.6 * overlap / uniq.length * 10000) / 10000;
  }
  async function lyricSearch(q) {
    const query = String(q || '').trim();
    if (!query) return [];
    const arr = await lrclibJson('https://lrclib.net/api/search?q=' + encodeURIComponent(query), 12);
    const hits = [];
    if (!Array.isArray(arr)) return hits;
    for (const x of arr.slice(0, 24)) {
      const text = String(x.syncedLyrics || x.plainLyrics || '');
      if (!text) continue;
      let bestLine = '', bestScore = 0;
      for (const raw of text.split(/\r?\n/)) {
        const clean = raw.replace(_STAMP_RE, '').trim();
        if (!clean) continue;
        const sc = scoreLine(query, clean);
        if (sc > bestScore) { bestScore = sc; bestLine = clean; }
      }
      if (bestScore <= 0) continue;
      hits.push({ line: bestLine.slice(0, 180), artist: x.artistName || '', title: x.trackName || '', score: bestScore });
    }
    hits.sort((a, b) => (b.score - a.score) || String(a.artist).localeCompare(String(b.artist)));
    return hits.slice(0, 10);
  }

  /* ── podcasts (iTunes directory + RSS) ───────────────────────── */
  function rssText(el, tag) {
    if (!el) return '';
    const t = el.getElementsByTagName(tag)[0];
    if (!t) return '';
    return String(t.textContent || '').trim();
  }
  function parseRss(xml) {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const ch = doc.querySelector('channel') || doc.documentElement;
    const out = {
      title: ch ? (ch.querySelector('title') ? ch.querySelector('title').textContent : '') : '',
      link: ch ? (ch.querySelector('link') ? ch.querySelector('link').textContent : '') : '',
      description: ch ? (ch.querySelector('description') ? ch.querySelector('description').textContent : '') : '',
      image: '',
      episodes: [],
    };
    try {
      const img = ch && ch.querySelector('image');
      if (img) out.image = (img.querySelector('url') ? img.querySelector('url').textContent : '') || img.getAttribute('href') || '';
      else {
        const it = ch && ch.getElementsByTagName('itunes:image')[0];
        if (it) out.image = it.getAttribute('href') || '';
      }
    } catch (e) {}
    const items = ch ? Array.from(ch.children).filter((x) => x.tagName.toLowerCase() === 'item' || x.localName === 'item') : [];
    for (const it of items) {
      const enc = it.querySelector('enclosure');
      let durText = rssText(it, 'itunes:duration');
      if (!durText) { try { durText = it.getElementsByTagName('itunes:duration')[0] ? it.getElementsByTagName('itunes:duration')[0].textContent : ''; } catch (e) {} }
      let dur = 0;
      if (durText) {
        if (/^\d+$/.test(durText.trim())) dur = Number(durText.trim());
        else if (/^\d+(:\d{1,2}){1,2}$/.test(durText.trim())) dur = parseDur(durText.trim());
      }
      out.episodes.push({
        guid: rssText(it, 'guid') || (enc && enc.getAttribute('url')) || rssText(it, 'title'),
        title: rssText(it, 'title') || 'Episode',
        enclosure_url: enc ? (enc.getAttribute('url') || '') : '',
        published: rssText(it, 'pubDate'),
        duration_s: dur,
        feed_title: out.title,
      });
    }
    return out;
  }
  async function podcastCharts() {
    const d = await getJson('https://itunes.apple.com/us/rss/toppodcasts/limit=40/json', {}, 15);
    const entries = (((d || {}).feed || {}).entry) || [];
    const arr = Array.isArray(entries) ? entries : [entries];
    const out = [];
    for (const e of arr) {
      const idObj = e.id && e.id.attributes ? e.id.attributes['im:id'] : (e.id && e.id.label) || '';
      const name = e['im:name'] && e['im:name'].label || '';
      const artist = e['im:artist'] && e['im:artist'].label || '';
      const imgs = (e['im:image'] || []).map((x) => x.label).filter(Boolean);
      const thumb = imgs.length ? imgs[imgs.length - 1] : '';
      if (!name) continue;
      out.push({ id: String(idObj || ('pod-' + name)), title: name, artist, artwork: thumb, itunes_id: String(idObj || ''), feed_url: '', description: '' });
    }
    return out;
  }
  async function podcastSearch(q) {
    const term = String(q || '').trim();
    if (!term) return [];
    const d = await getJson('https://itunes.apple.com/search?term=' + encodeURIComponent(term) + '&media=podcast&entity=podcast&limit=30', {}, 15);
    const out = [];
    for (const r of (d && d.results) || []) {
      out.push({ id: String(r.collectionId || ('pod-' + r.trackName)), title: r.collectionName || r.trackName || 'Podcast', artist: r.artistName || '', artwork: r.artworkUrl600 || r.artworkUrl100 || '', itunes_id: String(r.collectionId || ''), feed_url: r.feedUrl || '', description: r.artistName || '' });
    }
    return out;
  }
  async function podcastFeed(feedUrl, itunesId) {
    if (!feedUrl && itunesId) {
      try {
        const d = await getJson('https://itunes.apple.com/lookup?id=' + encodeURIComponent(itunesId), {}, 12);
        const r = (d && d.results && d.results[0]) || {};
        feedUrl = r.feedUrl || '';
      } catch (e) {}
    }
    if (!feedUrl) return { error: 'no feed url', title: '', episodes: [] };
    const r = await rawGet(feedUrl, { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Moetify/1.0' }, 18);
    if (r.status < 200 || r.status >= 300) return { error: 'feed HTTP ' + r.status, title: '', episodes: [] };
    try {
      const feed = parseRss(r.text);
      feed.url = feedUrl;
      return feed;
    } catch (e) { return { error: 'feed unreadable', title: '', episodes: [], url: feedUrl }; }
  }

  /* artwork palette: real hues from the cover's edge ring for the player's
     animated frame. The Android shell extracts them natively (async bridge);
     in a plain browser / forced-device preview we sample the edge ring on a
     canvas (remote artwork is CORS-readable). Results cache for 30 min. */
  const paletteCache = {};
  let paletteSeq = 0;
  function nativePalette(u) {
    return new Promise((resolve) => {
      const id = 'p' + (++paletteSeq).toString(36) + Date.now().toString(36);
      let done = false;
      const finish = (raw) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window.__moetifyPalette[id]; } catch (e) {}
        let j = raw;
        try { if (typeof j === 'string') j = JSON.parse(j); } catch (e) { j = null; }
        const cols = (j && Array.isArray(j.colors))
          ? j.colors.map((x) => String(x || '').toLowerCase()).filter((x) => /^#[0-9a-f]{6}$/.test(x)).slice(0, 3)
          : [];
        resolve({ colors: cols });
      };
      window.__moetifyPalette = window.__moetifyPalette || {};
      window.__moetifyPalette[id] = finish;
      const timer = setTimeout(() => { finish({ colors: [] }); }, 6000);
      try { N.palette(id, u); } catch (e) { finish({ colors: [] }); }
    });
  }
  function hslToHex(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h * 6) % 2 + 2) % 2 - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    let seg = Math.floor(h * 6) % 6; if (seg < 0) seg += 6;
    if (seg === 0) { r = c; g = x; } else if (seg === 1) { r = x; g = c; }
    else if (seg === 2) { g = c; b = x; } else if (seg === 3) { g = x; b = c; }
    else if (seg === 4) { r = x; b = c; } else { r = c; b = x; }
    const q = (v) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0');
    return '#' + q(r) + q(g) + q(b);
  }
  function canvasPalette(u) {
    return new Promise((resolve) => {
      if (typeof Image === 'undefined' || typeof document === 'undefined') { resolve({ colors: [] }); return; }
      let done = false;
      const timer = setTimeout(() => finish({ colors: [] }), 5500);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      function finish(v) { if (done) return; done = true; clearTimeout(timer); resolve(v); }
      img.onerror = () => finish({ colors: [] });
      img.onload = () => {
        try {
          const S = 96;
          const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
          const ctx = cv.getContext('2d', { willReadFrequently: true });
          if (!ctx) { finish({ colors: [] }); return; }
          ctx.drawImage(img, 0, 0, S, S);
          const px = ctx.getImageData(0, 0, S, S).data;
          const buckets = new Map();
          const ring = Math.max(6, Math.round(S * 0.16));
          for (let y = 0; y < S; y++) {
            for (let x = 0; x < S; x++) {
              if (x > ring && x < S - 1 - ring && y > ring && y < S - 1 - ring) continue;
              const o = (y * S + x) * 4;
              if (px[o + 3] < 96) continue;
              const r = px[o], g = px[o + 1], b = px[o + 2];
              const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
              let e = buckets.get(k);
              if (!e) { e = { n: 0, r: 0, g: 0, b: 0 }; buckets.set(k, e); }
              e.n++; e.r += r; e.g += g; e.b += b;
            }
          }
          const scored = [];
          for (const e of buckets.values()) {
            const r = e.r / e.n / 255, g = e.g / e.n / 255, b = e.b / e.n / 255;
            const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
            const l = (mx + mn) / 2;
            const s = d <= 0.0001 ? 0 : d / (1 - Math.abs(2 * l - 1) + 1e-6);
            let h = 0;
            if (d > 0.0001) {
              if (mx === r) h = ((g - b) / d) % 6;
              else if (mx === g) h = ((b - r) / d) + 2;
              else h = ((r - g) / d) + 4;
              h /= 6; if (h < 0) h += 1;
            }
            const score = (l < 0.05 || l > 0.96) ? 0 : e.n * (0.32 + s * 1.6) * (1 - Math.abs(l - 0.5) * 0.7);
            scored.push({ score, l, s, h });
          }
          scored.sort((a, b) => b.score - a.score);
          const colors = [], hues = [];
          for (const q of scored) {
            if (colors.length >= 3 || q.score <= 0) break;
            if (q.s < 0.16) continue;
            let dup = false;
            for (const ph of hues) {
              const diff = Math.abs(q.h - ph);
              if (Math.min(diff, 1 - diff) < 0.09) { dup = true; break; }
            }
            if (dup) continue;
            hues.push(q.h);
            const s2 = Math.max(0.62, Math.min(0.95, q.s * 1.25 + 0.24));
            const l2 = Math.max(0.48, Math.min(0.66, 0.54 + (q.l - 0.5) * 0.30));
            colors.push(hslToHex(q.h, s2, l2));
          }
          if (colors.length && colors.length < 3) {
            const baseH = hues[0];
            for (const t of [-0.14, 0.13, 0.30, -0.30]) {
              if (colors.length >= 3) break;
              const hex = hslToHex((baseH + t + 1) % 1, 0.82, 0.58);
              if (!colors.includes(hex)) colors.push(hex);
            }
          }
          finish({ colors: colors.slice(0, 3) });
        } catch (e) { finish({ colors: [] }); }
      };
      img.src = u;
    });
  }
  function palette(url) {
    const u = String(url || '').trim();
    if (!u) return Promise.resolve({ colors: [] });
    const c = paletteCache[u];
    if (c && Date.now() - c.at < 30 * 60 * 1000) return Promise.resolve(c.data);
    const nativeOk = !!(N && typeof N.palette === 'function');
    const fetchCols = (nativeOk ? nativePalette(u) : Promise.resolve({ colors: [] }))
      .then((d) => (d && d.colors && d.colors.length) ? d : canvasPalette(u));
    return fetchCols.then((data) => {
      const out = { colors: (data && data.colors) || [] };
      if (out.colors.length) paletteCache[u] = { at: Date.now(), data: out };
      return out;
    }).catch(() => ({ colors: [] }));
  }

  /* ── Spotify playlist import (embed page → tracks → matched on YT) ── */
  function parseSpotifyRef(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    let m = s.match(/spotify:(playlist|album):([A-Za-z0-9]+)/);
    if (m) return { kind: m[1], id: m[2] };
    m = s.match(/open\.spotify\.com\/(?:intl[^/]*\/)?(?:embed\/)?(playlist|album)\/([A-Za-z0-9]+)/i);
    if (m) return { kind: m[1].toLowerCase(), id: m[2] };
    m = s.match(/spotify\.com\/(?:intl[^/]*\/)?(playlist|album)\/([A-Za-z0-9]+)/i);
    if (m) return { kind: m[1].toLowerCase(), id: m[2] };
    if (/^[A-Za-z0-9]{22}$/.test(s)) return { kind: 'playlist', id: s };
    return null;
  }
  function spotifyEntity(j) {
    try {
      const d = j.props.pageProps.state.data;
      if (d && d.entity && Array.isArray(d.entity.trackList)) return d.entity;
    } catch (e) {}
    // deep scan fallback: any object holding a trackList array
    const stack = [j];
    let guard = 0;
    while (stack.length && guard++ < 4000) {
      const o = stack.pop();
      if (!o || typeof o !== 'object') continue;
      if (Array.isArray(o.trackList) && o.trackList.length) return o;
      for (const k in o) { const v = o[k]; if (v && typeof v === 'object') stack.push(v); }
    }
    return null;
  }
  /* ── v3.1.3 · full Spotify playlist reader (anonymous web-player) ─────
     The embed page only ever exposes the first 100 tracks. The web player
     API pages through the whole playlist (100 per request, up to 5000), so
     a 300-song playlist imports all 300. Pure-JS SHA-1/HMAC/TOTP so it works
     in any WebView regardless of secure-context / crypto.subtle support. */
  const SP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
  const SP_TOTP_BYTES = [44,55,47,42,70,40,34,114,76,74,50,111,120,97,75,76,94,102,43,69,49,120,118,80,64,78];
  const SP_HASHES = ['9d10e82a075b6d371a5a8161fc8b1b802ca55971d52bb79d127a0251a432c57e', 'bb67e0af06e8d6f52b531f97468ee4acd44cd0f82b988e15c2ea47b1148efc77'];
  const SP_CLIENT_VER_FALLBACK = '1.3.17.33.g5b29b575b2ea';
  function spSha1(bytes) {
    const ml = bytes.length * 8;
    const padLen = ((bytes.length + 9 + 63) & ~63);
    const buf = new Uint8Array(padLen);
    buf.set(bytes); buf[bytes.length] = 0x80;
    buf[padLen - 4] = (ml >>> 24) & 255; buf[padLen - 3] = (ml >>> 16) & 255; buf[padLen - 2] = (ml >>> 8) & 255; buf[padLen - 1] = ml & 255;
    let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    const w = new Uint32Array(80);
    for (let i = 0; i < padLen; i += 64) {
      for (let j = 0; j < 16; j++) w[j] = ((buf[i + j * 4] << 24) | (buf[i + j * 4 + 1] << 16) | (buf[i + j * 4 + 2] << 8) | buf[i + j * 4 + 3]) >>> 0;
      for (let j = 16; j < 80; j++) { const x = w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16]; w[j] = ((x << 1) | (x >>> 31)) >>> 0; }
      let a = h0, b = h1, c = h2, d = h3, e = h4;
      for (let j = 0; j < 80; j++) {
        let f, k;
        if (j < 20) { f = (b & c) | ((~b) & d); k = 0x5A827999; }
        else if (j < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
        else if (j < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
        else { f = b ^ c ^ d; k = 0xCA62C1D6; }
        const t = ((((a << 5) | (a >>> 27)) >>> 0) + (((f >>> 0) + e + k + w[j]) >>> 0)) >>> 0;
        e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = t;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }
    const out = new Uint8Array(20);
    [h0, h1, h2, h3, h4].forEach((h, i) => { out[i * 4] = (h >>> 24) & 255; out[i * 4 + 1] = (h >>> 16) & 255; out[i * 4 + 2] = (h >>> 8) & 255; out[i * 4 + 3] = h & 255; });
    return out;
  }
  function spHmacSha1(key, msg) {
    const k = key.length > 64 ? spSha1(key) : key;
    const ipad = new Uint8Array(64 + msg.length), opad = new Uint8Array(64 + 20);
    for (let i = 0; i < 64; i++) { const b = i < k.length ? k[i] : 0; ipad[i] = b ^ 0x36; opad[i] = b ^ 0x5c; }
    ipad.set(msg, 64);
    opad.set(spSha1(ipad), 64);
    return spSha1(opad);
  }
  function spTotp(sec) {
    /* key = UTF-8 bytes of the concatenated decimal strings (matches the
       published spotify-secrets derivation: bytes.map(e => String(e ^ shift)).join('')) */
    const rawKey = SP_TOTP_BYTES.map((e, i) => String(e ^ ((i % 33) + 9))).join('');
    const key = new Uint8Array(rawKey.length);
    for (let i = 0; i < rawKey.length; i++) key[i] = rawKey.charCodeAt(i) & 255;
    const counter = Math.floor((Number(sec) || 0) / 30);
    const hi = Math.floor(counter / 4294967296), lo = counter >>> 0;
    const msg = new Uint8Array(8);
    msg[0] = (hi >>> 24) & 255; msg[1] = (hi >>> 16) & 255; msg[2] = (hi >>> 8) & 255; msg[3] = hi & 255;
    msg[4] = (lo >>> 24) & 255; msg[5] = (lo >>> 16) & 255; msg[6] = (lo >>> 8) & 255; msg[7] = lo & 255;
    const h = spHmacSha1(key, msg);
    const o = h[19] & 15;
    const code = ((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000);
    return String(code).padStart(6, '0');
  }
  async function rawPost(url, headers, body, timeoutSec) {
    if (N && typeof N.http === 'function') {
      let r = await bridgeHttp('POST', url, headers || {}, body, timeoutSec || 15);
      if (r.status === 0) r = await bridgeHttp('POST', url, headers || {}, body, timeoutSec || 15);
      if (r.status === 0) throw new Error('Network unreachable');
      return r;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), (timeoutSec || 15) * 1000);
    try {
      const r = await fetch(url, { method: 'POST', headers: headers || {}, body: body == null ? undefined : String(body), signal: ctl.signal });
      return { status: r.status, text: await r.text() };
    } finally { clearTimeout(t); }
  }
  let spWebCache = { token: null, exp: 0, clientToken: '', clientVer: '', clientVerAt: 0 };
  async function spAccessToken() {
    if (spWebCache.token && Date.now() < spWebCache.exp - 60000) return spWebCache.token;
    for (let attempt = 0; attempt < 2 && !spWebCache.token; attempt++) {
      const sec = Math.floor(Date.now() / 1000);
      const code = spTotp(sec);
      const url = 'https://open.spotify.com/api/token?reason=init&productType=web-player&totp=' + code + '&totpServer=' + code + '&totpVer=61';
      try {
        const r = await rawGet(url, { 'User-Agent': SP_UA, 'Accept': 'application/json' }, 15);
        if (r.status >= 200 && r.status < 300) {
          const j = JSON.parse(r.text || '{}');
          if (j && j.accessToken) {
            spWebCache.token = j.accessToken;
            spWebCache.exp = Number(j.accessTokenExpirationTimestampMs) || (Date.now() + 55 * 60 * 1000);
            if (j.clientId) spWebCache.clientId = j.clientId;
            return spWebCache.token;
          }
        }
      } catch (e) {}
      if (attempt === 0) await new Promise((res) => setTimeout(res, 350));
    }
    return '';
  }
  async function spClientVersion() {
    if (spWebCache.clientVer && Date.now() - spWebCache.clientVerAt < 6 * 60 * 60 * 1000) return spWebCache.clientVer;
    try {
      const r = await rawGet('https://open.spotify.com/', { 'User-Agent': SP_UA, 'Accept': 'text/html,application/xhtml+xml' }, 15);
      const m = (r.text || '').match(/<script[^>]+id="appServerConfig"[^>]*>([\s\S]*?)<\/script>/);
      if (m) {
        const raw = String(m[1] || '').trim();
        let txt = '';
        try { txt = decodeURIComponent(escape(atob(raw))); } catch (e) { try { txt = atob(raw); } catch (e2) {} }
        try { const j = JSON.parse(txt); if (j && j.clientVersion) { spWebCache.clientVer = String(j.clientVersion); spWebCache.clientVerAt = Date.now(); } } catch (e) {}
      }
    } catch (e) {}
    return spWebCache.clientVer || SP_CLIENT_VER_FALLBACK;
  }
  async function spClientToken() {
    if (spWebCache.clientToken && Date.now() < spWebCache.clientTokAt + 90 * 60 * 1000) return spWebCache.clientToken;
    const access = await spAccessToken();
    if (!access) return '';
    const ver = await spClientVersion();
    const cid = spWebCache.clientId || 'd8a5ed958d274c2e8ee717e6a4b0971d';
    const body = JSON.stringify({ client_data: { client_version: ver, client_id: cid, js_sdk_data: { device_brand: 'unknown', device_model: 'unknown', os: 'windows', os_version: 'NT 10.0', device_id: '00000000000000000000000000000000', device_type: 'computer' } } });
    try {
      const r = await rawPost('https://clienttoken.spotify.com/v1/clienttoken', { 'User-Agent': SP_UA, 'Content-Type': 'application/json', 'Accept': 'application/json' }, body, 15);
      if (r.status >= 200 && r.status < 300) {
        const j = JSON.parse(r.text || '{}');
        const tok = (j && j.granted_token && j.granted_token.token) || '';
        if (tok) { spWebCache.clientToken = tok; spWebCache.clientTokAt = Date.now(); return tok; }
      }
    } catch (e) {}
    return '';
  }
  async function spPathfinderPage(pid, access, clientToken, offset, limit) {
    for (const hash of SP_HASHES) {
      const body = JSON.stringify({ variables: { uri: 'spotify:playlist:' + pid, offset, limit, enableWatchFeedEntrypoint: false }, operationName: 'fetchPlaylist', extensions: { persistedQuery: { version: 1, sha256Hash: hash } } });
      let r;
      try {
        r = await rawPost('https://api-partner.spotify.com/pathfinder/v1/query', { 'User-Agent': SP_UA, 'Authorization': 'Bearer ' + access, 'Client-Token': clientToken, 'App-Platform': 'WebPlayer', 'Accept': 'application/json', 'Content-Type': 'application/json' }, body, 20);
      } catch (e) { continue; }
      if (r.status < 200 || r.status >= 300) continue;
      let j = null;
      try { j = JSON.parse(r.text || '{}'); } catch (e) {}
      if (j && j.data && j.data.playlistV2) return j.data.playlistV2;
      if (j && !j.errors) return null;
    }
    return null;
  }
  async function spotifyWebPlaylist(pid) {
    const access = await spAccessToken();
    if (!access) return null;
    const clientToken = await spClientToken();
    if (!clientToken) return null;
    const tracks = [];
    const seen = {};
    let name = '', total = 0, offset = 0;
    const MAX = 5000;
    while (offset < MAX) {
      const pl = await spPathfinderPage(pid, access, clientToken, offset, 100);
      if (!pl) break;
      if (!name) name = String(pl.name || '').trim();
      const content = pl.content || {};
      const totalCount = Number(content.totalCount) || 0;
      if (totalCount) total = totalCount;
      const items = Array.isArray(content.items) ? content.items : [];
      if (!items.length) break;
      for (const it of items) {
        const d = it && it.itemV2 && it.itemV2.data;
        if (!d || d.__typename !== 'Track') continue;
        const tname = String(d.name || '').trim();
        if (!tname) continue;
        const artists = ((d.artists && d.artists.items) || []).map((a) => (a && a.profile && a.profile.name) || (a && a.name) || '').filter(Boolean).join(', ');
        const dur = Math.round((Number(d.trackDuration && d.trackDuration.totalMilliseconds) || 0) / 1000);
        const key = (d.uri || (tname + '|' + artists)).toLowerCase();
        if (seen[key]) continue;
        seen[key] = 1;
        /* v3.3.3: keep the album cover so the import hub can show a picture for
           every added and missing song */
        let thumb = '';
        try {
          const src = d.albumOfTrack && d.albumOfTrack.coverArt && d.albumOfTrack.coverArt.sources;
          if (Array.isArray(src)) {
            const pick = src.find((s) => s && s.width && s.width <= 160) || src[0];
            if (pick && pick.url) thumb = String(pick.url);
          }
        } catch (e) {}
        tracks.push({ title: tname, artist: artists, duration_sec: dur, thumb });
      }
      offset += items.length;
      if (total && offset >= total) break;
    }
    if (!tracks.length) return null;
    return { id: pid, kind: 'playlist', name: name || 'Spotify playlist', count: tracks.length, total: total || tracks.length, tracks };
  }
  async function spotifyEmbed(input) {
    const ref = parseSpotifyRef(input);
    if (!ref) return { error: 'Paste a Spotify playlist link (open.spotify.com/playlist/…) or a playlist URI.' };
    /* v3.1.3: playlists go through the paginated web-player reader first so
       the whole list comes over (not just the embed's first 100). */
    if (ref.kind === 'playlist') {
      try {
        const full = await spotifyWebPlaylist(ref.id);
        if (full && full.tracks && full.tracks.length) return full;
      } catch (e) {}
    }
    const url = 'https://open.spotify.com/embed/' + ref.kind + '/' + ref.id;
    let r;
    try { r = await rawGet(url, { 'User-Agent': UA_WEB, 'Accept': 'text/html,application/xhtml+xml' }, 20); }
    catch (e) { return { error: 'Network unreachable while reading Spotify' }; }
    if (r.status === 404) return { error: 'That playlist is private or does not exist', id: ref.id, kind: ref.kind };
    if (r.status < 200 || r.status >= 300) return { error: 'Spotify answered HTTP ' + r.status, id: ref.id, kind: ref.kind };
    const m = r.text.match(/<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return { error: 'That link did not open a public Spotify playlist', id: ref.id, kind: ref.kind };
    let j;
    try { j = JSON.parse(m[1]); } catch (e) { return { error: 'Could not read the Spotify playlist page', id: ref.id, kind: ref.kind }; }
    const ent = spotifyEntity(j);
    if (!ent) return { error: 'No track list found in that Spotify page', id: ref.id, kind: ref.kind };
    const tracks = (ent.trackList || []).map((x) => {
      let thumb = '';
      try {
        const src = (x && x.images) || (x && x.album && x.album.images) || [];
        if (Array.isArray(src) && src.length) thumb = String((src.find((s) => s && s.url && s.width && s.width <= 160) || src[0]).url || '');
      } catch (e) {}
      return {
        title: String(x.title || '').trim(),
        artist: String(x.subtitle || '').trim(),
        duration_sec: Math.round((Number(x.duration) || 0) / 1000),
        thumb,
      };
    }).filter((x) => x.title);
    return {
      id: ref.id, kind: ref.kind,
      name: String(ent.name || ent.title || 'Spotify playlist').trim() || 'Spotify playlist',
      count: tracks.length, tracks,
    };
  }
  /* ── v2.8.4 strict Spotify matching ───────────────────────────────────
     The importer used to accept any row whose title overlapped, so 1-minute
     Shorts/teasers and slowed/reverb/sped-up re-uploads could win. Now every
     candidate must pass four gates before it is even scored:
       1. no unwanted version (slowed, reverb, sped up, nightcore, 8D, remix,
          cover, live, karaoke, instrumental, teaser, shorts, loop…)
       2. the same base song title (wanted modifiers like "Live"/"Acoustic"
          only match uploads that actually carry them)
       3. the same primary artist
       4. the same track length within a tight tolerance of Spotify's duration
     Song-catalog rows are tried first; if none pass, the video catalog is
     searched with the same gates and the best full-length official upload is
     added. Nothing passing both means the song stays missing for manual add. */
  function dnorm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function spBaseTitle(s) {
    let raw = String(s || '');
    raw = raw.replace(/\s+[-–—]\s+(?:\d{4}\s+)?(?:remaster(?:ed)?(?:\s+\d{4})?|single\s+version|album\s+version|radio\s+edit|original\s+mix|stereo(?:\s+version)?|mono(?:\s+version)?|explicit|clean|from\b[^)]*|feat\.?\s.*|ft\.?\s.*)$/i, '');
    return raw;
  }
  function nTitle(s) {
    /* v3.3.3: lowercase BEFORE stripping - capitalised words used to lose
       their first letter (Shape of You -> "hape of ou"), which broke every
       Spotify match for normal Title Case songs. */
    return dnorm(String(spBaseTitle(s) || '').toLowerCase()
      .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
      .replace(/\b(feat|ft|featuring|with)\b.*$/i, ' ')
      .replace(/[^a-z0-9]+/g, ' ').trim());
  }
  const SP_JUNK_RE = /\b(slowed|reverb|reverbed|sped\s*up|speed\s*up|spedup|nightcore|night\s*core|8d(?:\s*audio)?|bass\s*boost(?:ed)?|karaoke|instrumental|ringtone|teaser|snippet|preview|1\s*hour|one\s*hour|loop(?:ed)?|mashup|acapella|a\s*cappella|chipmunk|pitched|tiktok|shorts|status|fan\s*made|ai\s*cover|ai\s*song|unreleased|leak(?:ed)?|bootleg|rework|lullaby|music\s*box|piano\s*version|guitar\s*version|tribute|parody)\b/i;
  const SP_STOP_EXTRA = new Set(['official', 'video', 'music', 'lyric', 'lyrics', 'audio', 'hd', '4k', 'full', 'song', 'mv', 'visualizer', 'visualiser', 'wav', 'explicit', 'clean', 'remastered', 'remaster', 'original', 'stereo', 'mono', '1080p', '720p', 'hq', 'exclusive', 'now', 'playing', 'streaming', 'and', 'the', 'of', 'with', 'from', 'by']);
  function spMods(s) {
    const l = dnorm(s);
    const m = new Set();
    if (/\b(slowed|reverb|reverbed)\b/.test(l)) m.add('slowed');
    if (/\b(sped\s*up|speed\s*up|spedup|nightcore|night\s*core)\b/.test(l)) m.add('sped');
    if (/\b8d\b/.test(l)) m.add('8d');
    if (/\bbass\s*boost/.test(l)) m.add('bass');
    if (/\bkaraoke\b/.test(l)) m.add('karaoke');
    if (/\binstrumental\b/.test(l)) m.add('instrumental');
    if (/\bcover\b/.test(l)) m.add('cover');
    if (/\bremix\b/.test(l)) m.add('remix');
    if (/\bacoustic\b/.test(l)) m.add('acoustic');
    if (/\b(live|concert)\b/.test(l)) m.add('live');
    if (/\bunplugged\b/.test(l)) m.add('unplugged');
    if (/\bdemo\b/.test(l)) m.add('demo');
    if (/\b(loop|mashup|teaser|snippet|preview|shorts|ringtone)\b/.test(l)) m.add('clip');
    return m;
  }
  function spCleanArtist(s) {
    return dnorm(s).replace(/\b(feat|ft|featuring|with|and|vs)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function spArtistMatch(wantArtist, candArtist, candTitle, videoMode) {
    const raw = String(wantArtist || '').split(/[,&]|\bfeat\b|\bft\b|\bwith\b|\bx\b/i).map(spCleanArtist).filter(Boolean);
    const primary = raw[0] || spCleanArtist(wantArtist);
    const pw = primary.split(' ').filter((w) => w.length > 1 && w !== 'the');
    if (!pw.length) return { ok: false, score: 0 };
    const hay = new Set((spCleanArtist(candArtist) + ' ' + (videoMode ? spCleanArtist(candTitle) : '')).split(' ').filter((w) => w.length > 1));
    let hit = 0;
    pw.forEach((w) => { if (hay.has(w)) hit++; });
    const cov = hit / pw.length;
    const ok = pw.length === 1 ? hit === 1 : cov >= 0.67;
    return { ok, score: cov };
  }
  function spTitleMatch(wantTitle, wantArtist, candTitle, candArtist, videoMode) {
    const w = nTitle(wantTitle), c = nTitle(candTitle);
    if (!w || !c) return { ok: false, score: 0 };
    const W = w.split(' ').filter(Boolean), C = c.split(' ').filter(Boolean);
    if (!W.length || !C.length) return { ok: false, score: 0 };
    if (w === c) return { ok: true, score: 1 };
    let pos = -1;
    for (let i = 0; i + W.length <= C.length && pos < 0; i++) {
      let same = true;
      for (let j = 0; j < W.length; j++) if (C[i + j] !== W[j]) { same = false; break; }
      if (same) pos = i;
    }
    if (pos < 0) return { ok: false, score: 0 };
    const before = C.slice(0, pos), after = C.slice(pos + W.length);
    const art = new Set((nTitle(wantArtist) + ' ' + spCleanArtist(candArtist)).split(' ').filter((x) => x.length > 1));
    const badBefore = before.filter((t) => !art.has(t) && !SP_STOP_EXTRA.has(t));
    if (badBefore.length > 1) return { ok: false, score: 0 };
    if (videoMode) return { ok: true, score: 0.96 - Math.min(0.06, after.length * 0.004) };
    const badAfter = after.filter((t) => !art.has(t) && !SP_STOP_EXTRA.has(t));
    if (badAfter.length > 2) return { ok: false, score: 0 };
    return { ok: true, score: 0.95 - badBefore.length * 0.03 - badAfter.length * 0.02 };
  }
  function spDurMatch(wd, cd, videoMode) {
    wd = Number(wd) || 0; cd = Number(cd) || 0;
    if (wd > 0) {
      /* v3.3.3: some song rows come back without a duration; a strict title +
         artist match is accepted weakly instead of being thrown away. */
      if (cd <= 0) return { ok: true, score: 0.3, diff: 0 };
      if (wd >= 45) {
        if (cd < wd * 0.72) return { ok: false, score: 0 }; // 1-minute cut / Shorts / preview
        /* official music videos frequently carry a 5-20s intro/outro that
           the Spotify master does not have — video mode gets a wider band */
        const tol = videoMode ? Math.min(28, Math.max(12, Math.round(wd * 0.12))) : Math.min(12, Math.max(5, Math.round(wd * 0.05)));
        const diff = Math.abs(wd - cd);
        if (diff > tol) return { ok: false, score: 0 };
        return { ok: true, score: 1 - (diff / tol) * 0.55, diff };
      }
      const tol = 4, diff = Math.abs(wd - cd);
      if (diff > tol) return { ok: false, score: 0 };
      return { ok: true, score: 1 - (diff / tol) * 0.5, diff };
    }
    if (cd > 0 && (cd < 35 || cd > 15 * 60)) return { ok: false, score: 0 };
    return { ok: true, score: 0.5 };
  }
  function spEvaluate(want, c, videoMode) {
    if (!c || !c.video_id) return null;
    const rawTitle = String(c.title || ''), rawArtist = String(c.artist || '');
    const wantText = String(want.title || '');
    const modsW = spMods(wantText), modsC = spMods(rawTitle + ' ' + rawArtist);
    for (const m of modsC) if (!modsW.has(m)) return null;
    for (const m of modsW) if (!modsC.has(m)) return null;
    if (SP_JUNK_RE.test(rawTitle + ' ' + rawArtist) && !SP_JUNK_RE.test(wantText)) return null;
    const tm = spTitleMatch(wantText, want.artist || '', rawTitle, rawArtist, videoMode);
    if (!tm.ok) return null;
    const am = spArtistMatch(want.artist || '', rawArtist, rawTitle, videoMode);
    if (!am.ok) return null;
    const dm = spDurMatch(want.duration_sec, c.duration_sec, videoMode);
    if (!dm.ok) return null;
    return { score: tm.score * 0.42 + am.score * 0.28 + dm.score * 0.30, titleScore: tm.score, artistScore: am.score, durScore: dm.score, diff: dm.diff || 0 };
  }
  function spRank(want, cands, videoMode) {
    const out = [];
    const seen = new Set();
    for (const c of (cands || [])) {
      if (!c || !c.video_id || seen.has(c.video_id)) continue;
      seen.add(c.video_id);
      const ev = spEvaluate(want, c, videoMode);
      if (ev) out.push({ c, ev });
    }
    out.sort((a, b) => (b.ev.score - a.ev.score) || (a.ev.diff - b.ev.diff));
    return out;
  }
  /* v3.3.3: relaxed second pass for big playlists. Strict gates stay first;
     when they reject every candidate we accept an upload whose title and
     artist tokens overlap and whose length is plausible (never slowed/sped/
     cover junk unless the Spotify row itself asks for that version). */
  function spEvaluateLoose(want, c, videoMode) {
    if (!c || !c.video_id) return null;
    const rawTitle = String(c.title || ''), rawArtist = String(c.artist || '');
    const wantText = String(want.title || '');
    const l = dnorm(rawTitle + ' ' + rawArtist), wl = dnorm(wantText);
    const _wd0 = Number(want.duration_sec) || 0, _cd0 = Number(c.duration_sec) || 0;
    if (_cd0 > 0 && _cd0 < 35 && !(_wd0 > 0 && _wd0 < 35)) return null; /* v3.3.3: no shorts/snippets */
    if (/\b(slowed|reverb|reverbed|sped\s*up|speed\s*up|spedup|nightcore|8d|karaoke|instrumental|ringtone|teaser|snippet|shorts)\b/.test(l) && !/\b(slowed|reverb|sped|nightcore|8d|karaoke|instrumental)\b/.test(wl)) return null;
    if (/\b(remix|cover)\b/.test(l) && !/\b(remix|cover)\b/.test(wl)) return null;
    const W = nTitle(wantText).split(' ').filter(Boolean), C = nTitle(rawTitle).split(' ').filter(Boolean);
    if (!W.length || !C.length) return null;
    const cs = new Set(C);
    let hitT = 0; W.forEach((t) => { if (cs.has(t)) hitT++; });
    const tCov = hitT / W.length;
    if (!(tCov >= 0.67 || nTitle(rawTitle).indexOf(nTitle(wantText)) >= 0 || nTitle(wantText).indexOf(nTitle(rawTitle)) >= 0)) return null;
    const aW = spCleanArtist(String(want.artist || '').split(/[,&]|\bfeat\b|\bft\b|\bwith\b/i)[0] || '').split(' ').filter((w) => w.length > 1);
    if (!aW.length) return { score: tCov * 0.8, via: 'loose' };
    const hay = new Set((spCleanArtist(rawArtist) + ' ' + (videoMode ? spCleanArtist(rawTitle) : '')).split(' ').filter((w) => w.length > 1));
    let hitA = 0; aW.forEach((w) => { if (hay.has(w)) hitA++; });
    const aCov = hitA / aW.length;
    if (aCov < 0.5) return null;
    const wd = Number(want.duration_sec) || 0, cd = Number(c.duration_sec) || 0;
    let dSc = 0.5;
    if (wd > 0 && cd > 0) {
      if (cd < wd * 0.6) return null;
      const diff = Math.abs(wd - cd);
      const tol = Math.max(25, Math.round(wd * 0.22));
      if (diff > tol) return null;
      dSc = 1 - (diff / tol) * 0.5;
    } else if (cd > 0 && (cd < 35 || cd > 15 * 60)) return null;
    return { score: tCov * 0.4 + aCov * 0.3 + dSc * 0.2 + 0.08, via: 'loose' };
  }
  function spRankLoose(want, cands, videoMode) {
    const out = [], seen = new Set();
    for (const c of (cands || [])) {
      if (!c || !c.video_id || seen.has(c.video_id)) continue;
      seen.add(c.video_id);
      const ev = spEvaluateLoose(want, c, videoMode);
      if (ev) out.push({ c, ev });
    }
    out.sort((a, b) => b.ev.score - a.ev.score);
    return out;
  }
  async function spotifyMatch(q) {
    const title = String(q.title || '').trim();
    const artist = String(q.artist || '').trim();
    const dur = Number(q.duration_sec) || 0;
    if (!title) return { error: 'missing title' };
    const want = { title, artist, duration_sec: dur };
    const firstArtist = artist.split(/[,&]|\bfeat\b|\bft\b|\bwith\b/i)[0].trim();
    const query = (title + ' ' + firstArtist).trim();
    /* v3.3.3: when the importer asks for AI, run the lyrics-aware matcher FIRST.
       It rejects shorts/slowed/reverb/cover uploads and verifies the real song
       by lyrics + length, so the quick title ranker can never grab a short. */
    if (q.ai && (String(q.ai) === '1' || q.ai === true)) {
      try {
        const aiFirst = await spotifyAiMatch(want, firstArtist);
        if (aiFirst && aiFirst.track) return aiFirst;
      } catch (e) { /* fall through to the regular matcher */ }
    }
    /* 1) song catalog — one search per song keeps big imports gentle */
    let cands = [];
    try {
      cands = await searchSongs(query, 10);
      if (cands.length < 4) {
        try { cands = cands.concat(await searchSongs(title, 8)); } catch (e2) { if (e2 && e2.message === 'rate_limited') throw e2; }
      }
    } catch (e) {
      if (e && e.message === 'rate_limited') return { error: 'rate_limited', track: null, query };
    }
    const rankedSongs = spRank(want, cands, false);
    if (rankedSongs.length) {
      return { track: rankedSongs[0].c, score: Math.round(rankedSongs[0].ev.score * 100) / 100, via: 'song', query };
    }
    const looseSongs = spRankLoose(want, cands, false);
    /* 2) no exact song row — search videos and accept a full-length, same-artist,
          same-length upload only */
    let vids = [];
    try {
      vids = await searchVideos(query, 14);
      if (vids.length < 3) {
        try { vids = vids.concat(await searchVideos(query + ' official', 10)); } catch (e3) { if (e3 && e3.message === 'rate_limited') throw e3; }
      }
    } catch (e) {
      if (e && e.message === 'rate_limited') return { error: 'rate_limited', track: null, query };
    }
    const rankedVids = spRank(want, vids, true);
    if (rankedVids.length) {
      return { track: rankedVids[0].c, score: Math.round(rankedVids[0].ev.score * 100) / 100, via: 'video', query };
    }
    const looseVids = spRankLoose(want, vids, true);
    if (looseSongs.length || looseVids.length) {
      const pick = looseVids.length && (!looseSongs.length || looseVids[0].ev.score >= looseSongs[0].ev.score) ? looseVids[0] : looseSongs[0];
      return { track: pick.c, score: Math.round(pick.ev.score * 100) / 100, via: 'loose', query };
    }
    /* v3.3.3: AI polish pass (only when the importer asks ai=1). Clean the
       title, read the real song name from the lyrics catalog when the row is
       messy, then search again with title/artist variants. */
    if (q.ai && (String(q.ai) === '1' || q.ai === true)) {
      const ai = await spotifyAiMatch(want, firstArtist);
      if (ai && ai.track) return ai;
    }
    return { track: null, score: 0, via: 'none', query };
  }
  function spCleanTitleForAi(t) {
    let x = String(t || '');
    x = x.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    x = x.replace(/\b(feat|ft|featuring|with)\b.*$/i, ' ');
    /* keep the part before a " - " suffix only when it is a known junk suffix;
       a real subtitle like "Song - Reprise" stays searchable on the first half */
    const dash = x.split(/\s+[-\u2013\u2014]\s+/);
    if (dash.length > 1 && /\b(official|lyrics?|audio|video|visualizer|remaster|slowed|reverb|sped|remix|cover|mashup|edit|version|live)\b/i.test(dash.slice(1).join(' '))) x = dash[0];
    return dnorm(x).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  /* v3.3.3: real lyrics-aware AI matcher.
     1. Identify the real song from the online lyrics catalogue (LRCLIB): match
        title/artist/duration, read the plain lyrics, keep the identity + lyrics.
     2. Search songs + videos with the original, cleaned and lyric-identified
        title, pool all candidates.
     3. Reject slowed / reverb / nightcore / sped-up / 8D / cover / remix / karaoke
        / lofi / mashup / ringtone / shorts / loop / edit uploads and anything
        whose length is far off the real song (slowed + reverb uploads run long,
        sped-up edits run short).
     4. Verify the top candidates' own lyrics against the identified lyrics by
        token overlap; a candidate whose lyrics do not match is dropped.
     5. Pick the best title+artist+duration+lyrics score. */
  const SP_AI_JUNK = /\b(slowed|reverb|reverbed|reverb\w*|nightcore|sped\s*up|speed\s*up|spedup|8d|bass\s*boost\w*|bassboost\w*|remix|remixed|cover|covered|karaoke|instrumental|lofi|lo-?fi|mashup|mash\s*up|ringtone|shorts?|edit|acapella|a\s*cappella|1\s*hour|loop(ed)?|tiktok|tik\s*tok|bootleg|reprise|extended|teaser|snippet|preview|demo|night\s*core|drift|slowedreverb|reverb\s*slowed)\b/i;
  const SP_AI_STOP = new Set(('the and you that this with for are was were have has had not but all can her his she him they them from what when who will would could should there their then than too very just like your our out about into over under again been being some more most only also its dont im know got get let say said one two oh yeah na la ah uh ooh whoa hey woah ya ha mmm hmm gonna wanna gotta cuz cause').split(' '));
  function spLyricTokens(text) {
    const set = new Set();
    String(text || '').toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/'/g, '').split(/[^a-z]+/).forEach((w) => {
      if (w.length >= 4 && !SP_AI_STOP.has(w)) set.add(w);
    });
    return set;
  }
  function spTextSim(a, b) {
    const A = String(a || '').split(' ').filter(Boolean), B = String(b || '').split(' ').filter(Boolean);
    if (!A.length || !B.length) return 0;
    const sb = new Set(B);
    let hit = 0;
    for (const w of A) { if (sb.has(w)) hit++; else if (B.some((x) => x.length > 3 && (x.indexOf(w) >= 0 || w.indexOf(x) >= 0))) hit += 0.5; }
    return Math.min(1, hit / A.length);
  }
  /* Look the song up in LRCLIB and return { title, artist, plain, dur, score } */
  async function spLrclibFind(title, artist, dur) {
    const clean = spCleanTitleForAi(title);
    const art = spCleanArtist(artist || '');
    if (!clean) return null;
    const tries = [];
    if (art) tries.push('https://lrclib.net/api/search?track_name=' + encodeURIComponent(clean) + '&artist_name=' + encodeURIComponent(art));
    tries.push('https://lrclib.net/api/search?q=' + encodeURIComponent((art ? art + ' ' : '') + clean));
    if (String(title || '') !== clean) tries.push('https://lrclib.net/api/search?q=' + encodeURIComponent(String(title || '') + ' ' + (art || '')));
    let best = null;
    for (const u of tries) {
      const arr = await lrclibJson(u, 10);
      if (!Array.isArray(arr) || !arr.length) continue;
      for (const x of arr.slice(0, 14)) {
        const plain = String((x && (x.plainLyrics || x.syncedLyrics)) || '');
        if (plain.length < 40) continue;
        const tx = String(x.trackName || ''), ax = String(x.artistName || '');
        const tsim = spTextSim(clean, dnorm(tx).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim());
        const asim = art ? spTextSim(art, spCleanArtist(ax)) : 0.5;
        const xd = Number(x.duration) || 0;
        let dsc = 0.5;
        if (dur > 0 && xd > 0) { const diff = Math.abs(dur - xd); dsc = diff <= 6 ? 1 : diff <= 15 ? 0.8 : diff <= 35 ? 0.45 : 0.1; }
        const score = tsim * 0.55 + asim * 0.2 + dsc * 0.25;
        if (!best || score > best.score) best = { title: tx, artist: ax, plain, dur: xd, score };
      }
      if (best && best.score >= 0.74) break;
    }
    return best && best.score >= 0.45 ? best : null;
  }
  function spLyricOverlap(wantSet, candPlain) {
    if (!wantSet || !wantSet.size) return -1;
    const c = spLyricTokens(candPlain);
    if (!c.size) return -1;
    let hit = 0;
    wantSet.forEach((w) => { if (c.has(w)) hit++; });
    return hit / wantSet.size;
  }
  async function spotifyAiMatch(want, firstArtist) {
    const dur = Number(want.duration_sec) || 0;
    const art0 = spCleanArtist(firstArtist || '');
    const clean0 = spCleanTitleForAi(want.title);
    /* 1) lyrics identity */
    let id = null;
    try { id = await spLrclibFind(want.title, firstArtist || want.artist || '', dur); } catch (e) { id = null; }
    const wantSet = id ? spLyricTokens(id.plain) : null;
    const lyricsName = id ? String(id.title || '') : '';
    const want2 = id ? { title: id.title || want.title, artist: id.artist || want.artist || '', duration_sec: dur } : want;
    /* 2) query variants */
    const variants = [];
    const seenQ = new Set();
    const addQ = (q) => { q = dnorm(String(q || '')).replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim(); if (q.length >= 2 && !seenQ.has(q)) { seenQ.add(q); variants.push(q); } };
    const cleanId = id ? spCleanTitleForAi(id.title) : '';
    const artId = id ? spCleanArtist(id.artist || '') : '';
    addQ(cleanId + ' ' + artId);
    addQ(clean0 + ' ' + art0);
    addQ(artId + ' ' + cleanId);
    addQ(art0 + ' ' + clean0);
    if (spCleanTitleForAi(want.title) !== clean0) { addQ(spCleanTitleForAi(want.title) + ' ' + art0); addQ(spCleanTitleForAi(want.title)); }
    addQ(cleanId + ' ' + art0);
    addQ(clean0 + ' ' + artId);
    addQ(cleanId + ' official audio');
    addQ(cleanId + ' lyrics');
    /* 3) pool candidates from songs and videos */
    const pool = [];
    const seenV = new Set();
    const take = (list, videoMode) => {
      for (const c of (list || [])) {
        if (!c || !c.video_id || seenV.has(c.video_id)) continue;
        seenV.add(c.video_id);
        pool.push({ c, videoMode: !!videoMode });
      }
    };
    const maxQ = Math.min(variants.length, 6);
    for (let i = 0; i < maxQ; i++) {
      try { take(await searchSongs(variants[i], 12), false); } catch (e) { if (e && e.message === 'rate_limited') return { error: 'rate_limited', track: null, query: variants[i] }; }
      if (i < 2) { try { take(await searchVideos(variants[i] + ' official', 12), true); } catch (e) { if (e && e.message === 'rate_limited') return { error: 'rate_limited', track: null, query: variants[i] }; } }
    }
    if (!pool.length) return { track: null, score: 0, via: 'none', query: want.title, ai: true };
    /* 4) score + junk / duration gates against the ORIGINAL spotify row */
    const wantOrig = want;
    const cands = [];
    for (const { c, videoMode } of pool) {
      const raw = String(c.title || '') + ' ' + String(c.artist || '');
      const cd = Number(c.duration_sec) || 0;
      const wantTxt = String(want.title || '') + ' ' + String(want.artist || '');
      let junk = false;
      if (SP_AI_JUNK.test(raw) && !SP_AI_JUNK.test(wantTxt)) junk = true;
      /* the lyrics-identified title may legitimately contain a "junk" word only if the real title does too */
      if (junk && id && SP_AI_JUNK.test(String(c.title || '')) === false && SP_AI_JUNK.test(String(c.artist || '')) === false) junk = false;
      if (junk) continue;
      /* length sanity vs the spotify row: slowed/reverb tracks run long, sped-up
         edits run short; allow a small tolerance, reject big drift */
      if (dur >= 60 && cd > 0) {
        const diff = Math.abs(cd - dur);
        if (diff > Math.max(22, Math.round(dur * 0.2))) continue;
      }
      if (cd > 0 && cd < 35) continue; /* shorts / snippets */
      let ev = spEvaluateLoose(want2, c, videoMode);
      const evOrig = (ev && id) ? spEvaluateLoose(wantOrig, c, videoMode) : ev;
      if (!ev && !evOrig) continue;
      const base = Math.max(ev ? ev.score : 0, evOrig ? evOrig.score : 0);
      let bonus = 0;
      /* title / artist closeness to the lyric identity */
      const tSim = id ? spTextSim(spCleanTitleForAi(id.title), spCleanTitleForAi(c.title)) : 0;
      const aSim = id ? spTextSim(spCleanArtist(id.artist || ''), spCleanArtist(c.artist || '')) : 0;
      bonus += tSim * 0.12 + aSim * 0.08;
      if (dur >= 60 && cd > 0) { const dd = Math.abs(cd - dur); bonus += dd <= 3 ? 0.18 : dd <= 8 ? 0.12 : dd <= 15 ? 0.05 : 0; }
      if (!videoMode) bonus += 0.06; /* prefer song rows over video uploads */
      cands.push({ c, videoMode, score: base + bonus, base, tSim });
    }
    if (!cands.length) return { track: null, score: 0, via: 'none', query: want.title, ai: true, lyrics: lyricsName || undefined };
    cands.sort((a, b) => b.score - a.score);
    /* 5) lyric verification on the top few */
    const top = cands.slice(0, 5);
    let verified = null;
    if (wantSet && wantSet.size >= 4) {
      for (const x of top) {
        const cl = await spLrclibFind(x.c.title, x.c.artist, Number(x.c.duration_sec) || 0).catch(() => null);
        if (!cl || !cl.plain) continue;
        const ov = spLyricOverlap(wantSet, cl.plain);
        if (ov < 0) continue;
        x.lyricOverlap = ov;
        if (ov >= 0.45) x.score += 0.4;
        else if (ov >= 0.2) x.score += 0.22;
        else if (ov >= 0.1) x.score += 0.05;
        else x.score -= 0.5; /* different lyrics -> wrong song */
      }
      top.sort((a, b) => b.score - a.score);
      verified = top.find((x) => x.lyricOverlap == null || x.lyricOverlap >= 0.1) || null;
    }
    const pick = verified || top[0];
    if (!pick) return { track: null, score: 0, via: 'none', query: want.title, ai: true, lyrics: lyricsName || undefined };
    /* if we had lyrics and none of the top candidates had matching lyrics, do not
       force a wrong song unless it is an exact title+artist+length match */
    if (wantSet && wantSet.size >= 4 && pick.lyricOverlap != null && pick.lyricOverlap < 0.1) {
      const exact = pick.tSim >= 0.95 && (dur > 0 && Math.abs((Number(pick.c.duration_sec) || 0) - dur) <= 4);
      if (!exact) return { track: null, score: 0, via: 'none', query: want.title, ai: true, lyrics: lyricsName || undefined };
    }
    return {
      track: pick.c, score: Math.round(Math.min(1, pick.score) * 100) / 100, via: 'ai', ai: true,
      query: variants[0], lyrics: lyricsName || undefined,
      lyricMatched: pick.lyricOverlap != null ? Math.round(pick.lyricOverlap * 100) / 100 : undefined,
    };
  }
  /* shared with the manual-add UI: hides slowed/sped/cover/short junk there too */
  function spotifyFilterCands(want, list) {
    const wantText = String((want && want.title) || '');
    const out = [];
    const seen = new Set();
    for (const c of (list || [])) {
      if (!c || !c.video_id || seen.has(c.video_id)) continue;
      seen.add(c.video_id);
      const raw = String(c.title || '') + ' ' + String(c.artist || '');
      const modsC = spMods(raw), modsW = spMods(wantText);
      let bad = false;
      for (const m of modsC) if (!modsW.has(m)) { bad = true; break; }
      if (SP_JUNK_RE.test(raw) && !SP_JUNK_RE.test(wantText)) bad = true;
      const cd = Number(c.duration_sec) || 0, wd = Number(want && want.duration_sec) || 0;
      if (wd >= 60 && cd > 0 && cd < wd * 0.72) bad = true;
      if (bad) continue;
      const tm = spTitleMatch(wantText, (want && want.artist) || '', c.title || '', c.artist || '', true);
      const am = spArtistMatch((want && want.artist) || '', c.artist || '', c.title || '', false);
      const dm = spDurMatch(wd, cd, true);
      const sc = (tm.ok ? tm.score * 0.45 : 0) + (am.ok ? am.score * 0.3 : 0) + (dm.ok ? dm.score * 0.25 : 0);
      out.push({ c, sc, ok: tm.ok && am.ok && dm.ok });
    }
    out.sort((a, b) => (b.ok - a.ok) || (b.sc - a.sc));
    return out;
  }

  /* ── v1.6.1: on-device general knowledge (Wikipedia API over native HTTP) ── */
  const _wikiCache = {};
  const WIKI_UA = { 'User-Agent': 'Moetify/2.3 (https://github.com/arbaj54545454-collab/moetify-releases)', 'Accept': 'application/json' };
  async function wikiLookup(queryRaw, relRaw) {
    let query = String(queryRaw || '').trim();
    const rel = String(relRaw || '').trim().toLowerCase().slice(0, 24);
    if (!query) return { error: 'missing q' };
    let clean = query.replace(/^(?:please\s+)?(?:can you\s+)?(?:tell me\s+)?(?:about\s+)?(?:what|who|where|when|why|how|which)\s+(?:is|are|was|were|does|do|did|the|a|an)?\s*/i, '');
    clean = clean.replace(/^(?:tell me about|explain|define)\s+/i, '').trim().replace(/[?!.]+$/g, '');
    if (clean) query = clean;
    const capm = query.match(/^(?:the\s+)?capital of (?:the\s+)?(.+)$/i);
    if (capm) query = capm[1].trim().replace(/[?!.]+$/g, '');
    const key = (query.toLowerCase().slice(0, 120) + '|' + rel).replace(/^\|/, '');
    const hit = _wikiCache[key];
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.data;
    const out = { query, title: '', extract: '', thumb: '', url: '', hits: [] };
    try {
      const sr = await getJson('https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=4&format=json&srsearch=' + encodeURIComponent(query), WIKI_UA, 9);
      const hits = (((sr && sr.query) || {}).search || []).map((h) => h && h.title).filter(Boolean);
      out.hits = hits;
      if (!hits.length) { _wikiCache[key] = { at: Date.now(), data: out }; return out; }
      let sm = null, title = hits[0];
      for (let k = 0; k < Math.min(hits.length, 2) && !sm; k++) {
        title = hits[k];
        try {
          sm = await getJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')), WIKI_UA, 9);
          if (!sm || (!sm.extract && k + 1 < hits.length)) sm = null;
        } catch (e) { sm = null; }
      }
      if (!sm) { _wikiCache[key] = { at: Date.now(), data: out }; return out; }
      out.title = sm.title || title;
      out.extract = sm.extract || '';
      out.url = (((sm.content_urls || {}).desktop) || {}).page || '';
      out.thumb = ((sm.thumbnail || {}).source) || '';
      if (rel && out.extract) {
        const synMap = {
          'wife': '(?:wife|married|marriage|spouse)', 'husband': '(?:husband|married|marriage|spouse)',
          'age': '(?:born|age|years old|birth)', 'children': '(?:children|kids?|son|daughter)',
          'girlfriend': '(?:girlfriend|partner|relationship|dating)', 'net worth': '(?:net worth|worth|earnings|crore)',
          'height': '(?:height|tall|centimetres|feet)', 'real name': '(?:born|real name|birth name|full name)',
          'religion': '(?:religion|hindu|muslim|sikh|christian|caste)', 'education': '(?:educated|college|school|degree|university)',
          'awards': '(?:award|filmfare|national film|padma|honou?r)',
        };
        const syn = synMap[rel];
        if (syn) {
          try {
            const full = await getJson('https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=' + encodeURIComponent(out.title || title), WIKI_UA, 10);
            const pages = ((full && full.query) || {}).pages || {};
            const pg = pages[Object.keys(pages)[0]] || {};
            let body = String(pg.extract || '').replace(/\n+/g, ' ').replace(/\s*=+\s*[^=\n]{1,80}?\s*=+\s*/g, ' ');
            const re = new RegExp('[^.\\n]*' + syn + '[^.\\n]*\\.', 'i');
            const mm = body.match(re);
            if (mm && mm[0].trim().length > 18) out.extract = mm[0].trim();
          } catch (e) {}
        }
      }
    } catch (e) { out.error = 'lookup failed'; }
    _wikiCache[key] = { at: Date.now(), data: out };
    return out;
  }

  /* ── route table: /api/* ─────────────────────────────────────── */
  /* v3.3.3: channel profile photo lookup. Scrapes the public channel page for
     the avatar thumbnails (yt3.googleusercontent.com) and returns a 176px
     square. Cached in memory for the session; failures return empty. */
  /* v3.3.3: channel profile photo via the public InnerTube browse endpoint.
     The old channel-page scrape failed on phones (consent/locale markup, size
     cap) which left every artist as a letter avatar. browse returns a small
     JSON with the avatar + verified channel title. */
  const artistAvatarCache = {};
  const avatarNorm = (n) => String(n || '').replace(/\s*[-\u2013\u2014]\s*(topic|official|vevo|channel)\s*$/i, '').toLowerCase().replace(/\s+/g, ' ').trim();
  async function channelInfo(cid) {
    if (!/^UC[A-Za-z0-9_-]{20,}$/.test(cid || '')) return { id: cid || '', avatar: '', title: '' };
    const hit = artistAvatarCache[cid];
    if (hit && Date.now() - hit.at < 24 * 3600 * 1000 && (hit.avatar || Date.now() - hit.at < 10 * 60 * 1000)) {
      return { id: cid, avatar: hit.avatar, title: hit.title };
    }
    let av = '', title = '';
    try {
      const payload = JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20240726.00.00', hl: 'en', gl: 'US' } },
        browseId: cid,
      });
      const r = await bridgeHttp('POST', 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        'Content-Type': 'application/json', 'User-Agent': UA_WEB, 'Accept-Language': 'en-US,en;q=0.9',
      }, payload, 12);
      if (r && r.status >= 200 && r.status < 300 && r.text) {
        let d = null;
        try { d = JSON.parse(r.text); } catch (e) {}
        const txt = r.text;
        const m = txt.match(/"avatar":\{"thumbnails":\[\{"url":"(https:\/\/yt3\.googleusercontent\.com\/[^"]+)"/);
        if (m) av = m[1].replace(/=s\d+[^"']*$/, '=s176-c-k-c0x00ffffff-no-rj');
        const tm = txt.match(/"channelMetadataRenderer":\{"title":"((?:[^"\\]|\\.)+)"/);
        if (tm) { try { title = JSON.parse('"' + tm[1] + '"'); } catch (e) { title = tm[1]; } }
        if (!title && d && d.header) {
          try {
            const t = findAll(d.header, 'title', [])[0];
            if (t) title = (t.simpleText || (t.runs && t.runs[0] && t.runs[0].text) || '').trim();
          } catch (e) {}
        }
      }
    } catch (e) {}
    if (!av) {
      try {
        const r = await rawGet('https://www.youtube.com/channel/' + encodeURIComponent(cid), { 'User-Agent': UA_WEB, 'Accept-Language': 'en-US,en;q=0.9' }, 12);
        if (r && r.status === 200 && r.text) {
          const m = r.text.match(/"avatar":\{"thumbnails":\[\{"url":"(https:\/\/yt3\.googleusercontent\.com\/[^"]+)"/);
          if (m) av = m[1].replace(/=s\d+[^"']*$/, '=s176-c-k-c0x00ffffff-no-rj');
        }
      } catch (e) {}
    }
    if (av) artistAvatarCache[cid] = { avatar: av, title, at: Date.now() };
    return { id: cid, avatar: av, title };
  }
  async function artistAvatar(cid) {
    const ci = await channelInfo(cid);
    return { id: ci.id, avatar: ci.avatar };
  }

  async function call(path, q) {
    q = q || {};
    switch (path) {
      case '/api/wiki': return wikiLookup(q.q || '', q.rel || '');
      case '/api/health': return { ok: true, name: 'moetify-device', version: '3.3.3', time: Math.floor(Date.now() / 1000) };
      /* v3.3.3: single-video metadata (real length) for duration backfill */
      case '/api/details': {
        const id = String(q.id || q.v || q.video_id || '').trim();
        if (!/^[\w-]{6,20}$/.test(id)) return { track: null, error: 'bad id' };
        try { const t = await songDetails(id); return { track: t || null }; } catch (e) { return { track: null, error: 'lookup failed' }; }
      }
      case '/api/ping': {
        /* Real connectivity check: YouTube Music must answer. Used by the
           offline heartbeat so a slow/errored catalogue call never parks the
           app behind the "You're offline" card. */
        try {
          const r = await rawGet('https://music.youtube.com/generate_204', { 'User-Agent': UA_WEB, 'Accept': '*/*' }, 4);
          return { ok: r.status >= 200 && r.status < 400, status: r.status, at: Math.floor(Date.now() / 1000) };
        } catch (e) { return { ok: false, error: 'unreachable' }; }
      }
      case '/api/home': return homeShelves(q.for || '');
      case '/api/spotify': return spotifyEmbed(q.url || q.q || '');
      case '/api/spotifymatch': return spotifyMatch(q);
      case '/api/search': {
        const query = String(q.q || '').trim();
        const scope = q.scope || 'songs';
        const limit = Math.min(40, Math.max(1, Number(q.limit) || 20));
        if (!query) return { scope, tracks: [], albums: [], artists: [] };
        if (scope === 'songs' || scope === 'all') {
          const vid = parseVideoId(query);
          if (vid) {
            const t = await songDetails(vid);
            return { scope: 'songs', tracks: t ? [t] : [] };
          }
          let found = [];
          /* v3.1.13: search must never hang on one slow source. Bound it and
             fall back to the already-warm daily lists so Songs always paints. */
          try {
            found = await Promise.race([
              searchEverywhere(query, Math.max(limit * 2, 20)),
              new Promise((res) => setTimeout(() => res([]), 6500)),
            ]);
          } catch (e) { found = []; }
          if (!found.length) {
            try {
              const vv = await viral();
              const pool = [].concat(vv.bollywood || [], vv.hollywood || [], viralCache.trending || []);
              const toks = String(query || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
              let hit = pool.filter((t) => { const hay = ((t && t.title) || '') + ' ' + ((t && t.artist) || ''); return toks.some((w) => hay.toLowerCase().includes(w)); });
              if (!hit.length) { try { const tr = await trending(); hit = (tr && tr.tracks) || tr || []; } catch (e) {} }
              if (!hit.length) hit = pool;
              found = hit;
            } catch (e) {}
          }
          const qs = String(query || '');
          if (/viral|latest|trending|bollywood|hollywood|top hits|hindi songs|english songs|new song/i.test(qs)) {
            if (/hollywood|english songs|english song|western|billboard|grammy|pop songs/i.test(qs)) {
              try { const vv = await viral(); if (vv && vv.hollywood && vv.hollywood.length) found = vv.hollywood; } catch (e) {}
            } else if (/bollywood|hindi songs|hindi song|bolly/i.test(qs)) {
              try { const vv = await viral(); if (vv && vv.bollywood && vv.bollywood.length) found = vv.bollywood; } catch (e) {}
            } else {
              found = filterRealSongs(found);
            }
          }
          return { scope: 'songs', tracks: found.slice(0, Math.max(1, limit || found.length)) };
        }
        if (scope === 'videos') return { scope: 'videos', tracks: await searchVideos(query, limit) };
        if (scope === 'albums') {
          let albums = [];
          try { albums = parseSearchAlbums(await yt('search', { query, params: SP.albums }, 15), limit); } catch (e) { albums = []; }
          if (!albums.length) { try { albums = await htmlSearch(query, limit, 'albums'); } catch (e) {} }
          /* a genuinely thin query returns an empty list, never a failure card */
          return { scope: 'albums', albums };
        }
        if (scope === 'artists') {
          let artists = [];
          try { artists = parseSearchArtists(await yt('search', { query, params: SP.artists }, 15), limit); } catch (e) { artists = []; }
          if (!artists.length) { try { artists = await htmlSearch(query, limit, 'artists'); } catch (e) {} }
          return { scope: 'artists', artists };
        }
        return { scope, tracks: [] };
      }
      case '/api/album': return album(q.id);
      /* v3.3.3: the real channel avatar (yt3 profile photo) for an artist id.
         YT Music search returns artist header/cover art for some channels, so
         the directory resolves the actual channel profile picture here. */
      case '/api/artist_avatar': return artistAvatar(String(q.id || '').trim());
      /* v3.3.3: batch resolve exact artist channel id + real profile photo. */
      case '/api/artists_batch': {
        const names = String(q.names || '').split('|').map((x) => x.trim()).filter(Boolean).slice(0, 12);
        const idHints = String(q.ids || '').split('|').map((x) => x.trim());
        const out = {};
        const norm = (n) => String(n || '').replace(/\s*[-\u2013\u2014]\s*(topic|official|vevo|channel)\s*$/i, '').toLowerCase().replace(/\s+/g, ' ').trim();
        const one = async (name, hint) => {
          try {
            let cid = '';
            if (hint && /^UC[A-Za-z0-9_-]{20,}$/.test(hint)) {
              const ci = await channelInfo(hint);
              const hn = avatarNorm(ci.title), want = avatarNorm(name);
              if (ci.avatar && hn && (hn === want || hn.replace(/ - topic$/i, '') === want)) {
                out[name] = { id: hint, avatar: ci.avatar };
                return;
              }
            }
            for (const qn of [name, name + ' - Topic']) {
              let found = [];
              try { found = parseSearchArtists(await yt('search', { query: qn, params: SP.artists }, 12), 5); } catch (e) { found = []; }
              const hit = (found || []).find((x) => x && x.channel_id && /^UC[A-Za-z0-9_-]{20,}$/.test(x.channel_id) && norm(x.name) === norm(name));
              if (hit) { cid = hit.channel_id; break; }
            }
            if (!cid) return;
            const ci = await channelInfo(cid);
            if (ci.avatar) out[name] = { id: cid, avatar: ci.avatar };
          } catch (e) {}
        };
        for (let i = 0; i < names.length; i += 12) await Promise.all(names.slice(i, i + 12).map((n, k) => one(n, idHints[i + k] || '')));
        return { artists: out };
      }
      case '/api/artist': {
        let cid = String(q.id || '').trim();
        if (!cid && q.name) {
          let found = [];
          try { found = parseSearchArtists(await yt('search', { query: q.name, params: SP.artists }, 15), 1); } catch (e) { found = []; }
          if (!found.length) { try { found = await htmlSearch(q.name, 1, 'artists'); } catch (e) {} }
          if (found.length) cid = found[0].channel_id;
        }
        if (!cid) return { error: 'artist not found' };
        return artist(cid);
      }
      case '/api/moods': return { sections: await moods() };
      case '/api/mood-playlists': return { collections: await moodPlaylists(q.params) };
      case '/api/charts': return { collections: await charts() };
      case '/api/explore': return explore();
      case '/api/playlist': return playlist(q.id);
      case '/api/radio': return { seed: q.seed, tracks: await radio(q.seed, q.limit || 25) };
      case '/api/viral': return viral();
      case '/api/trending': return trendingAll();
      case '/api/stream': {
        const vid = String(q.id || '').trim();
        const fresh = String(q.fresh || '0') === '1' || q.fresh === 'true' || q.fresh === true;
        const saver = String(q.saver || '0') === '1' || q.saver === true;
        const hiRes = String(q.hiRes || q.hires || '0') === '1' || q.hiRes === true;
        if (!vid || vid.startsWith('local-') || vid.startsWith('podcast-')) return { error: 'not a youtube track' };
        try {
          const s = await resolveStream(vid, fresh, saver, hiRes);
          if (N && typeof N.putStream === 'function') { try { N.putStream(vid, s.url); } catch (e) {} }
          return { id: vid, url: s.url, loudness: s.loudness, meta: { itag: s.itag, mime: s.mime } };
        } catch (e) { dropStreamCache(vid); return { error: (e && e.message) || 'could not resolve stream' }; }
      }
      case '/api/audio': return { error: 'audio is served natively' };
      case '/api/taste': {
        /* v1.6 "Made for your taste 😋": interleaved results across the
           listener's top seeds so one artist never crowds out the rest. */
        const raw = String(q.seeds || '').replace(/\|/g, ',');
        const limit = Math.min(30, Math.max(4, Number(q.limit) || 18));
        const seeds = [];
        raw.split(',').forEach((p) => {
          const s = String(p || '').trim();
          if (s.length >= 2 && s.length <= 60 && !seeds.some((x) => x.toLowerCase() === s.toLowerCase())) seeds.push(s);
        });
        const use = seeds.slice(0, 5);
        const tkey = use.join('|') + '|' + limit;
        tasteCache.v = tasteCache.v || {};
        const hit = tasteCache.v[tkey];
        if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.payload;
        const queries = use.length ? use.map((s) => s + ' best songs') : ['top hits 2026', 'trending songs', 'popular music'];
        const lists = (await Promise.allSettled(queries.map((s) => searchEverywhere(s, Math.min(10, limit))))).map((r) => (r.status === 'fulfilled' && r.value) ? r.value : []);
        const real = lists.map((l) => filterRealSongs(l, ''));
        const out = [];
        const seen = {};
        const maxLen = Math.max(0, ...real.map((l) => l.length));
        for (let i = 0; i < maxLen && out.length < limit; i++) {
          for (const l of real) {
            if (i >= l.length) continue;
            const t = l[i];
            const vid = (t && t.video_id) || '';
            if (!vid || seen[vid]) continue;
            seen[vid] = 1; out.push(t);
            if (out.length >= limit) break;
          }
        }
        const payload = { seeds: use, tracks: out };
        tasteCache.v[tkey] = { at: Date.now(), payload };
        return payload;
      }
      case '/api/video': {
        const vid = String(q.id || '').trim();
        const fresh = String(q.fresh || '0') === '1' || q.fresh === 'true' || q.fresh === true;
        if (!vid || vid.startsWith('local-') || vid.startsWith('podcast-')) return { error: 'not a youtube track' };
        try {
          const allowHls = (q.hls === undefined || q.hls === null || q.hls === '') ? true : (String(q.hls) !== '0' && q.hls !== false);
          const maxH = Number(q.maxH || q.maxh || q.quality || 0) || 0;
          /* /api/video accepts hints so the low-res first pass can skip the
             official-MV search when it already timed out, and the silent
             quality upgrade can reuse the resolved video id. */
          const hintMv = String(q.mv || '').trim();
          const fallbackOnly = String(q.fallback || '0') === '1' || q.fallback === true;
          const shapeMv = (v, mv) => ({
            id: vid, videoId: mv.mvId, sourceType: mv.sourceType || '',
            url: v.url, mime: v.mime, itag: v.itag, hls: !!v.hls, videoOnly: !!v.videoOnly,
            width: v.width || 0, height: v.height || 0,
            title: v.title || mv.title || '', author: v.author || mv.author || '',
          });
          const shapeOwn = (v, sourceType) => ({
            id: vid, videoId: vid, sourceType: sourceType || 'FALLBACK', fallback: true,
            url: v.url, mime: v.mime, itag: v.itag, hls: !!v.hls, videoOnly: !!v.videoOnly,
            width: v.width || 0, height: v.height || 0,
            title: v.title || String(q.title || ''), author: v.author || String(q.artist || ''),
          });
          /* Explicit MV hint (quality upgrade pass): resolve the already-known
             MV; fall back to the song's own stream if it is unplayable here. */
          if (hintMv && hintMv !== vid) {
            try {
              const v = await resolveVideo(hintMv, fresh, allowHls, maxH);
              return shapeMv(v, { mvId: hintMv, sourceType: String(q.mvsrc || '') });
            } catch (e) { /* fall through to own stream */ }
          }
          /* v2.7.2: official music video first. The v2.7.0 race let the song's
             own stream win whenever it resolved first — for Art Tracks (ATV,
             static cover art uploaded as audio) that painted the cover picture
             as the "video" with a playback badge instead of the real MV. Now
             the own stream and the MV search still run in PARALLEL (so the
             search cost never serialises), but the own stream is only used
             when the official MV search finishes with nothing and the upload
             is a real video (OMV/UGC). Art tracks fall back to artwork. */
          const ownJob = resolveVideo(vid, fresh, allowHls, maxH).then(
            (v) => ({ kind: 'own', v }),
            (e) => ({ kind: 'own', err: e || new Error('video unavailable') })
          );
          let mvJob = null;
          if (!fallbackOnly) {
            const mvFresh = String(q.mvfresh || '0') === '1' || q.mvfresh === true;
            mvJob = resolveMusicVideo({
              id: vid,
              title: String(q.title || '').trim(),
              artist: String(q.artist || '').trim(),
              dur: Number(q.duration_sec || q.dur || 0) || 0,
            }, mvFresh).catch(() => null);
          }
          const mvStreamJob = mvJob ? mvJob.then(async (m) => {
            if (!m || !m.mvId) return null;
            if (m.mvId === vid) {
              /* the song upload itself is the official music video */
              try { const r = await ownJob; return (r && r.v) ? { kind: 'selfmv', v: r.v, mv: m } : null; }
              catch (e) { return null; }
            }
            try { const v = await resolveVideo(m.mvId, fresh, allowHls, maxH); return { kind: 'mv', v, mv: m }; }
            catch (e) { return null; }
          }).catch(() => null) : Promise.resolve(null);

          if (fallbackOnly) {
            const own = await ownJob;
            if (own && own.v) return shapeOwn(own.v, 'FALLBACK');
            return { artFallback: true, id: vid, error: (own && own.err && own.err.message) || 'video unavailable' };
          }

          /* v2.8.5: first frame as fast as possible. The song's own upload is
             checked for OMV/UGC metadata in PARALLEL with the MV search and
             stream resolve; whichever playable video arrives first wins. If
             neither is ready, the low-res pass only waits ~5s (was 9s) before
             artwork; the silent quality upgrade keeps the longer budget. */
          const fastPass = maxH > 0 && maxH <= 420;
          const ownMetaJob = ownJob.then(async (r) => {
            if (!r || !r.v) return null;
            let meta = null;
            try { meta = await budgetRace(mvMeta(vid), fastPass ? 1600 : 2600); } catch (e) { meta = null; }
            const st = String((meta && meta.type) || '').toUpperCase();
            if (st === 'OMV' || st === 'UGC') return { kind: 'own', v: r.v, type: st };
            return null;
          }).catch(() => null);
          /* v3.3.3: the official music video ALWAYS wins. The song's own
             upload (often a lyric/audio UGC upload) is only used when the
             official-MV search genuinely finished with nothing playable. */
          const useful = (p) => Promise.resolve(p).then(
            (v) => (v && (v.kind === 'mv' || v.kind === 'selfmv') ? v : null),
            () => null
          );
          const mvRes = await budgetRace(useful(mvStreamJob), fastPass ? 6500 : 11000);
          if (mvRes && mvRes.v) {
            if (mvRes.kind === 'own') return shapeOwn(mvRes.v, mvRes.type);
            if (mvRes.kind === 'selfmv') return shapeMv(mvRes.v, { mvId: vid, sourceType: 'OMV' });
            return shapeMv(mvRes.v, mvRes.mv);
          }
          const own = await budgetRace(ownJob, 1200);
          if (own && own.v) {
            const om = await budgetRace(ownMetaJob, 900);
            if (om && om.v) return shapeOwn(om.v, om.type);
          }
          return { artFallback: true, id: vid, error: (own && own.err && own.err.message) || 'No official music video for this song' };
        } catch (e) { return { error: (e && e.message) || 'video unavailable' }; }
      }
      case '/api/lyrics': return lyrics(q);
      case '/api/lyricsearch': return { hits: await lyricSearch(q.q) };
      case '/api/world': return window.WORLD_DATA || { regions: [] };
      case '/api/world/tune': {
        const seed = String(q.seed || '').trim();
        const limit = Math.min(50, Math.max(1, Number(q.limit) || 40));
        if (!seed) return { seed, tracks: [] };
        let tracks = await searchEverywhere(seed, limit);
        if (tracks.length && tracks.length < limit) {
          try {
            const more = await radio(tracks[0].video_id, limit);
            tracks = dedupeTracks(tracks.concat(more || [])).slice(0, limit);
          } catch (e) {}
        }
        return { seed, tracks };
      }
      case '/api/podcasts/charts': return { podcasts: await podcastCharts() };
      case '/api/podcasts/search': return { podcasts: await podcastSearch(q.q) };
      case '/api/podcasts/feed': return podcastFeed(q.url || '', q.itunes_id || '');
      case '/api/palette': return palette(q.url);
      case '/api/update': {
        const u = String(q.url || '').trim();
        if (!/^https?:\/\//i.test(u)) return { error: 'Enter a full https:// link to the update feed' };
        /* v2.5.1: short per-mirror budget — the client races several feeds */
        const sec = Math.min(12, Math.max(2, Number(q.t) || 8));
        let r;
        try {
          r = await rawGet(u + (u.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now(),
            { 'Accept': 'application/json,text/plain,*/*', 'Cache-Control': 'no-cache', 'User-Agent': 'MOETIFY/2.8.10' }, sec);
        } catch (e) { return { error: 'Update feed unreachable' }; }
        if (r.status < 200 || r.status >= 300) return { error: 'Update feed answered HTTP ' + r.status };
        let j;
        try { j = JSON.parse(r.text); } catch (e) { return { error: 'Update feed is not valid JSON' }; }
        /* v2.5.4: GitHub contents API (api.github.com/.../contents/latest.json)
           is a reachable mirror where raw.githubusercontent is blocked. It
           wraps the file as base64 in a JSON envelope — unwrap it. */
        if (j && typeof j === 'object' && j.encoding === 'base64' && typeof j.content === 'string') {
          try {
            const bin = atob(j.content.replace(/\s+/g, ''));
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            j = JSON.parse(new TextDecoder('utf-8').decode(bytes));
          } catch (e) { return { error: 'Update feed is not valid JSON' }; }
        }
        return j && typeof j === 'object' ? j : { error: 'Update feed is empty' };
      }
      default: return { error: 'unknown path ' + path };
    }
  }

  function audioUrl(params) {
    const p = params || {};
    const base = (N && typeof N.audioBase === 'function') ? N.audioBase() : '';
    if (p.local) return base + '/d?n=' + encodeURIComponent(p.local);
    if (p.url) return base + '/u?u=' + encodeURIComponent(p.url);
    if (p.id) return base + '/a?id=' + encodeURIComponent(p.id) + (p.r ? '&r=' + encodeURIComponent(p.r) : '');
    return '';
  }

  window.Device = {
    active: !!N || FORCED,
    call, audioUrl, parseLrc,
    _internals: { parseMRLIR, parseSearchTracks, parseSearchAlbums, parseSearchArtists, radio, charts, moods, explore, album, playlist, artist, pickAudioFormat, pickVideoFormat, pickHlsVariant, netTier, targetVideoHeight, resolveVideo, findOfficialMV, resolveMusicVideo, homeShelves, spotifyEmbed, spotifyWebPlaylist, spTotp, spHmacSha1, spSha1, spotifyMatch, spotifyFilterCands, spMods, spEvaluate, spRank, palette, canvasPalette },
  };
})();
