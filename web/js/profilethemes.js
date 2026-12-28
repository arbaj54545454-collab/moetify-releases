/* ==========================================================================
   MOETIFY v2.9.4 - profilethemes.js
   Profile-only themes. Visible to every viewer on the owner's profile, but
   selectable only by VIPs and the Owner. The Owner also gets 24 exclusive
   palettes. The settings themes (Monochrome, Baby Pinkish, ... Titanium) are
   the base set; extras live under the same selector engine.
   ========================================================================== */
(function () {
  'use strict';

  /* base: mirrors the 11 app themes from util.js THEMES / v160 / v282 */
  const BASE = [
    { key: 'mono',     name: 'Monochrome',      a1: '#f4f4f5', a2: '#a1a1aa', a3: '#52525b', bg: '#0b0b0d', glow: 'rgba(244,244,245,.16)' },
    { key: 'rose',     name: 'Baby Pinkish',    a1: '#ffd3e2', a2: '#f6a8c8', a3: '#b96f93', bg: '#120810', glow: 'rgba(246,168,200,.26)' },
    { key: 'crimson',  name: 'Dark Red',        a1: '#ff8a8a', a2: '#dc2626', a3: '#7f1d1d', bg: '#120607', glow: 'rgba(220,38,38,.28)' },
    { key: 'violet',   name: 'Premium Violet',  a1: '#e6d4ff', a2: '#a78bfa', a3: '#5b21b6', bg: '#0c0818', glow: 'rgba(167,139,250,.28)' },
    { key: 'emerald',  name: 'Premium Emerald', a1: '#c9ffe8', a2: '#34d399', a3: '#065f46', bg: '#04120e', glow: 'rgba(52,211,153,.24)' },
    { key: 'rainbow',  name: 'Light Rainbow',   a1: '#ff9ec4', a2: '#8fd3ff', a3: '#c7a8ff', bg: '#0b0a14', glow: 'rgba(199,168,255,.24)' },
    { key: 'sapphire', name: 'Midnight Sapphire', a1: '#bfe3ff', a2: '#3b82f6', a3: '#1d4ed8', bg: '#060b18', glow: 'rgba(59,130,246,.3)' },
    { key: 'aurora',   name: 'Aurora Teal',     a1: '#b8fff4', a2: '#22d3ee', a3: '#0e7490', bg: '#041014', glow: 'rgba(34,211,238,.26)' },
    { key: 'gold',     name: 'Royal Gold',      a1: '#ffe9a8', a2: '#d4a437', a3: '#8a6414', bg: '#110c03', glow: 'rgba(212,164,55,.28)' },
    { key: 'neon',     name: 'Neon Magenta',    a1: '#ffc4f4', a2: '#f046d0', a3: '#a21caf', bg: '#120418', glow: 'rgba(240,70,208,.28)' },
    { key: 'titanium', name: 'Titanium Gloss',  a1: '#eef2f7', a2: '#8fa3b8', a3: '#475569', bg: '#0a0e13', glow: 'rgba(143,163,184,.22)' },
  ];

  /* 24 Owner-only exclusives */
  const EXTRA = [
    { key: 'pt-velvet',    name: 'Crimson Velvet',  a1: '#ff9aa8', a2: '#9f1239', a3: '#4c0519', bg: '#100307', glow: 'rgba(190,18,60,.34)' },
    { key: 'pt-sakura',    name: 'Sakura Dusk',     a1: '#ffe0ec', a2: '#fb7185', a3: '#9d4b6b', bg: '#130911', glow: 'rgba(251,113,133,.28)' },
    { key: 'pt-ocean',     name: 'Midnight Ocean',  a1: '#a5f3fc', a2: '#0ea5e9', a3: '#0c4a6e', bg: '#030c16', glow: 'rgba(14,165,233,.3)' },
    { key: 'pt-magma',     name: 'Molten Lava',     a1: '#ffd08a', a2: '#f97316', a3: '#9a3412', bg: '#140803', glow: 'rgba(249,115,22,.32)' },
    { key: 'pt-amethyst',  name: 'Royal Amethyst',  a1: '#f0d9ff', a2: '#9333ea', a3: '#581c87', bg: '#0c0516', glow: 'rgba(147,51,234,.32)' },
    { key: 'pt-arctic',    name: 'Arctic Frost',    a1: '#ffffff', a2: '#bae6fd', a3: '#7dd3fc', bg: '#070d14', glow: 'rgba(186,230,253,.26)' },
    { key: 'pt-tokyo',     name: 'Neon Tokyo',      a1: '#f0abfc', a2: '#22d3ee', a3: '#6366f1', bg: '#0c0416', glow: 'rgba(34,211,238,.28)' },
    { key: 'pt-goldenhour', name: 'Golden Hour',    a1: '#fff1c1', a2: '#f59e0b', a3: '#b45309', bg: '#120b03', glow: 'rgba(245,158,11,.3)' },
    { key: 'pt-emerald',   name: 'Emerald Isle',    a1: '#d1fae5', a2: '#10b981', a3: '#047857', bg: '#03110c', glow: 'rgba(16,185,129,.28)' },
    { key: 'pt-cotton',    name: 'Cotton Candy',    a1: '#ffe4f2', a2: '#c4b5fd', a3: '#f0abfc', bg: '#0d0a17', glow: 'rgba(240,171,252,.28)' },
    { key: 'pt-matcha',    name: 'Matcha Mist',     a1: '#e9f5c9', a2: '#84cc16', a3: '#4d7c0f', bg: '#081006', glow: 'rgba(132,204,22,.24)' },
    { key: 'pt-cosmic',    name: 'Cosmic Nebula',   a1: '#c7d2fe', a2: '#8b5cf6', a3: '#ec4899', bg: '#07051a', glow: 'rgba(139,92,246,.34)' },
    { key: 'pt-peach',     name: 'Peach Sorbet',    a1: '#ffe4d6', a2: '#fb923c', a3: '#ea580c', bg: '#140a05', glow: 'rgba(251,146,60,.28)' },
    { key: 'pt-bloodmoon', name: 'Blood Moon',      a1: '#fecaca', a2: '#ef4444', a3: '#7f1d1d', bg: '#120304', glow: 'rgba(239,68,68,.34)' },
    { key: 'pt-deepsea',   name: 'Deep Sea',        a1: '#cffafe', a2: '#1d4ed8', a3: '#1e3a8a', bg: '#03060f', glow: 'rgba(29,78,216,.34)' },
    { key: 'pt-champagne', name: 'Champagne',       a1: '#fff7e0', a2: '#e7c27d', a3: '#a67c3d', bg: '#100d08', glow: 'rgba(231,194,125,.26)' },
    { key: 'pt-lavender',  name: 'Lavender Haze',   a1: '#ede9fe', a2: '#c084fc', a3: '#7e22ce', bg: '#0a0614', glow: 'rgba(192,132,252,.28)' },
    { key: 'pt-toxic',     name: 'Toxic Lime',      a1: '#ecfccb', a2: '#a3e635', a3: '#3f6212', bg: '#080d04', glow: 'rgba(163,230,53,.26)' },
    { key: 'pt-rosegold',  name: 'Rose Gold',       a1: '#ffe4e6', a2: '#fda4af', a3: '#d4a373', bg: '#120a0b', glow: 'rgba(253,164,175,.28)' },
    { key: 'pt-plum',      name: 'Midnight Plum',   a1: '#f5d0fe', a2: '#a21caf', a3: '#701a75', bg: '#0b0410', glow: 'rgba(162,28,175,.3)' },
    { key: 'pt-solar',     name: 'Solar Flare',     a1: '#fef08a', a2: '#facc15', a3: '#f97316', bg: '#100b03', glow: 'rgba(250,204,21,.3)' },
    { key: 'pt-ice',       name: 'Ice Blue',        a1: '#f0f9ff', a2: '#7dd3fc', a3: '#3b82f6', bg: '#050b12', glow: 'rgba(125,211,252,.28)' },
    { key: 'pt-obsidian',  name: 'Obsidian Red',    a1: '#fafafa', a2: '#dc2626', a3: '#52525b', bg: '#08080a', glow: 'rgba(220,38,38,.26)' },
    { key: 'pt-honey',     name: 'Honey Drip',      a1: '#fef3c7', a2: '#fbbf24', a3: '#d97706', bg: '#110c04', glow: 'rgba(251,191,36,.28)' },
  ];

  const ALL = BASE.concat(EXTRA);
  const map = {};
  for (const t of ALL) { t.extra = EXTRA.indexOf(t) >= 0; map[t.key] = t; }

  function injectCss() {
    if (document.getElementById('pthemes-css')) return;
    const st = document.createElement('style');
    st.id = 'pthemes-css';
    let css = '';
    for (const t of ALL) {
      css += `.s2-prof[data-ptheme="${t.key}"]{--pt-a1:${t.a1};--pt-a2:${t.a2};--pt-a3:${t.a3};--pt-bg:${t.bg};--pt-glow:${t.glow};}`;
    }
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  }

  function isOwner(u) {
    try {
      if (!u) return false;
      if (u.owner === true) return true;
      return !!(u.email && window.MoetifyAuth && MoetifyAuth.isCreatorEmail && MoetifyAuth.isCreatorEmail(u.email));
    } catch (e) { return false; }
  }
  function isVip(u) {
    if (!u) return false;
    if (isOwner(u)) return true;
    if (u.vip === true) return true;
    try { if (Array.isArray(u.admBadges) && u.admBadges.some((b) => b === 'vip' || (b && b.k === 'vip'))) return true; } catch (e) {}
    return false;
  }
  function canUse(key, u) {
    const t = map[key]; if (!t) return false;
    if (t.extra) return isOwner(u);
    return isOwner(u) || isVip(u);
  }
  function validFor(key, u) { return !!key && canUse(key, u); }

  window.ProfileThemes = { list: ALL, base: BASE, extras: EXTRA, get: (k) => map[k] || null, isOwner, isVip, canUse, validFor, injectCss };
  try { injectCss(); } catch (e) {}
  if (document.head) { try { injectCss(); } catch (e) {} }
  else document.addEventListener('DOMContentLoaded', injectCss, { once: true });
})();
