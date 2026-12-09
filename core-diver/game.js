/* Core Diver - an original idle digging game.
 * All art is drawn procedurally with canvas, all sound is synthesized. No external assets.
 */
(() => {
"use strict";
const E = window.Economy;

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const CONFIG = {
  // Basic Launch: CrazyGames disables ads. Keep rewarded ad buttons hidden until
  // the game is selected for Full Launch, then set this to true.
  rewardedAds: false,
  midgameAds: true,          // requested at natural breaks (new layer); unfilled = no effect
  firstAdAfterSec: 300,      // no midgame ads in the first 5 minutes of a session
  boostGemCost: 5,
  boostSec: 180,
};
const SAVE_KEY = "corediver_save_v1";
const PX = 48;               // world pixels per meter
const SHAFT_W = 112;

// ---------------------------------------------------------------------------
// CrazyGames SDK wrapper (safe when the SDK is missing or disabled)
// ---------------------------------------------------------------------------
const SDK = {
  ready: false, sdk: null, _playing: false,
  async init() {
    const cg = window.CrazyGames && window.CrazyGames.SDK;
    if (!cg) return;
    try {
      await Promise.race([cg.init(), new Promise((r) => setTimeout(r, 3000))]);
      if (cg.environment === "local" || cg.environment === "crazygames") { this.sdk = cg; this.ready = true; }
    } catch (e) { console.warn("CrazyGames SDK init failed", e); }
  },
  call(fn) { if (this.ready) { try { return fn(this.sdk); } catch (e) { console.warn(e); } } },
  loadingStart() { this.call((s) => s.game.loadingStart()); },
  loadingStop() { this.call((s) => s.game.loadingStop()); },
  gameplayStart() { if (!this._playing) { this._playing = true; this.call((s) => s.game.gameplayStart()); } },
  gameplayStop() { if (this._playing) { this._playing = false; this.call((s) => s.game.gameplayStop()); } },
  happytime() { this.call((s) => s.game.happytime()); },
  get muted() { return this.ready && !!(this.sdk.game.settings && this.sdk.game.settings.muteAudio); },
  onSettings(fn) { this.call((s) => s.game.addSettingsChangeListener(fn)); },
  requestAd(type, onStart) {
    return new Promise((resolve) => {
      if (!this.ready) return resolve(false);
      try {
        this.sdk.ad.requestAd(type, {
          adStarted: () => onStart && onStart(),
          adFinished: () => resolve(true),
          adError: () => resolve(false),
        });
      } catch (e) { resolve(false); }
    });
  },
  storage() {
    if (this.ready && this.sdk.data) return this.sdk.data;
    try { localStorage.setItem("__t", "1"); localStorage.removeItem("__t"); return localStorage; } catch (e) { return null; }
  },
};

// ---------------------------------------------------------------------------
// Audio (WebAudio synth)
// ---------------------------------------------------------------------------
const Snd = {
  ctx: null, master: null, noise: null, userMuted: false, adMuted: false,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.3, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf; this.apply();
    }
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
  },
  get muted() { return this.userMuted || this.adMuted || SDK.muted; },
  apply() { if (this.master) this.master.gain.value = this.muted ? 0 : 0.45; updateMuteIcon(); },
  tone(f, dur, type = "sine", vol = 0.2, slide = 0, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  thud(freq = 900, vol = 0.25, dur = 0.08) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = "lowpass"; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.02);
  },
  tap() { this.thud(500 + Math.random() * 600, 0.3, 0.09); this.tone(140 + Math.random() * 40, 0.06, "square", 0.05); },
  coin() { this.tone(1320, 0.08, "square", 0.05); this.tone(1760, 0.12, "square", 0.05, 0, 0.05); },
  buy() { [660, 880, 1100].forEach((f, i) => this.tone(f, 0.12, "triangle", 0.15, 0, i * 0.05)); },
  relic() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.3, "sine", 0.16, 0, i * 0.07)); },
  layer() { [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.35, "triangle", 0.18, 0, i * 0.11)); this.thud(200, 0.4, 0.5); },
  error() { this.tone(200, 0.15, "square", 0.08, -60); },
};

// ---------------------------------------------------------------------------
// Utils
// ---------------------------------------------------------------------------
const SUFFIX = ["", "K", "M", "B", "T", "Qa", "Qi", "Sx", "Sp", "Oc", "No", "Dc", "Ud", "Dd", "Td"];
function fmt(n) {
  if (!isFinite(n)) return "∞";
  if (n < 10) return (Math.floor(n * 10) / 10).toString();
  if (n < 1000) return Math.floor(n).toString();
  const e = Math.min(SUFFIX.length - 1, Math.floor(Math.log10(n) / 3));
  const v = n / Math.pow(1000, e);
  return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + SUFFIX[e];
}
function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}:${String(s).padStart(2, "0")}`;
  return `${s}s`;
}
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const rand = (a, b) => a + Math.random() * (b - a);
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  }
  return [h, s * 100, l * 100];
}
function shift(hex, deg) { if (!deg) return hex; const [h, s, l] = hexToHsl(hex); return `hsl(${(h + deg) % 360},${s}%,${l}%)`; }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// State & persistence
// ---------------------------------------------------------------------------
let S = E.newState();
function load() {
  const st = SDK.storage(); if (!st) return;
  try {
    const raw = st.getItem(SAVE_KEY);
    if (raw) {
      const d = JSON.parse(raw), n = E.newState();
      S = Object.assign(n, d);
      S.ups = Object.assign(n.ups, d.ups || {});
      S.gens = E.GENS.map((_, i) => (d.gens && d.gens[i]) || 0);
      S.stats = Object.assign({ taps: 0, maxDepth: 0 }, d.stats || {});
    }
  } catch (e) { console.warn("Save load failed", e); }
}
function save() {
  S.lastSeen = Date.now();
  const st = SDK.storage(); if (st) try { st.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
}

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------
const view = $("view"), canvas = $("world"), ctx = canvas.getContext("2d");
let VW = 0, VH = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = view.clientWidth; VH = view.clientHeight;
  canvas.width = Math.round(VW * DPR); canvas.height = Math.round(VH * DPR);
}
window.addEventListener("resize", resize);

// ---------------------------------------------------------------------------
// Procedural layer textures
// ---------------------------------------------------------------------------
let patterns = [], hue = 0;
const TEX = 240;
function makePattern(i) {
  const L = E.LAYERS[i], c = document.createElement("canvas"); c.width = c.height = TEX;
  const g = c.getContext("2d"), r = rng(1000 + i * 77);
  const [main, dark, acc] = L.col.map((x) => shift(x, hue));
  const wrapDraw = (fn) => { for (const dx of [-TEX, 0, TEX]) for (const dy of [-TEX, 0, TEX]) { g.save(); g.translate(dx, dy); fn(); g.restore(); } };
  g.fillStyle = main; g.fillRect(0, 0, TEX, TEX);
  // strata bands
  if ([1, 2, 8].includes(i)) for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? dark : acc; g.globalAlpha = 0.18; g.fillRect(0, k * 60 + r() * 20, TEX, 14 + r() * 16); }
  g.globalAlpha = 1;
  // blotches
  for (let k = 0; k < 40; k++) {
    const x = r() * TEX, y = r() * TEX, rx = 8 + r() * 26, ry = 5 + r() * 14;
    wrapDraw(() => { g.globalAlpha = 0.28; g.fillStyle = dark; g.beginPath(); g.ellipse(x, y, rx, ry, r() * 3, 0, 7); g.fill(); });
  }
  // specks
  for (let k = 0; k < 140; k++) { g.globalAlpha = 0.25 + r() * 0.4; g.fillStyle = r() < 0.5 ? acc : "#000"; g.fillRect(r() * TEX, r() * TEX, 1 + r() * 2.5, 1 + r() * 2.5); }
  g.globalAlpha = 1;
  const feats = 7;
  for (let k = 0; k < feats; k++) {
    const x = r() * TEX, y = r() * TEX, s = 0.7 + r() * 0.6, rot = r() * 6.28;
    wrapDraw(() => {
      g.save(); g.translate(x, y); g.scale(s, s);
      switch (i) {
        case 0: g.fillStyle = "#8b8b8b"; g.beginPath(); g.ellipse(0, 0, 9, 6, rot, 0, 7); g.fill();
          g.strokeStyle = shift("#4a2e18", hue); g.lineWidth = 2; g.beginPath(); g.moveTo(20, -20); g.quadraticCurveTo(30, 0, 18, 22); g.stroke(); break;
        case 1: g.fillStyle = acc; g.globalAlpha = 0.5; g.beginPath(); g.ellipse(0, 0, 14, 5, 0, 0, 7); g.fill(); break;
        case 2: g.strokeStyle = shift("#7a6f55", hue); g.lineWidth = 2; g.beginPath();
          for (let a = 0; a < 12; a += 0.3) g.lineTo(Math.cos(a) * a * 0.9, Math.sin(a) * a * 0.9); g.stroke(); break;
        case 3: g.strokeStyle = dark; g.lineWidth = 2; g.beginPath(); g.moveTo(-14, -10); g.lineTo(-2, 0); g.lineTo(-6, 12); g.lineTo(10, 18); g.stroke(); break;
        case 4: g.rotate(rot * 0.3); g.shadowColor = acc; g.shadowBlur = 12; g.fillStyle = acc;
          for (const [dx, h] of [[-7, 22], [0, 32], [7, 18]]) { g.beginPath(); g.moveTo(dx - 4, 6); g.lineTo(dx, 6 - h); g.lineTo(dx + 4, 6); g.fill(); } break;
        case 5: if (k > 2) break; g.globalAlpha = 0.5; g.fillStyle = dark; g.fillRect(-20, -12, 40, 24); g.strokeStyle = acc; g.globalAlpha = 0.45; g.lineWidth = 2;
          g.strokeRect(-20, -12, 40, 24); g.beginPath(); g.arc(0, 0, 6, 0, 7); g.moveTo(-12, 0); g.lineTo(-8, 0); g.moveTo(8, 0); g.lineTo(12, 0); g.stroke(); break;
        case 6: g.strokeStyle = acc; g.shadowColor = acc; g.shadowBlur = 10; g.lineWidth = 3; g.beginPath(); g.moveTo(-30, -6);
          g.quadraticCurveTo(-10, 12, 6, -2); g.quadraticCurveTo(18, -14, 34, 4); g.stroke(); break;
        case 7: g.fillStyle = "#e8dccb"; g.fillRect(-2, -2, 4, 12); g.shadowColor = acc; g.shadowBlur = 12; g.fillStyle = acc;
          g.beginPath(); g.ellipse(0, -3, 10, 6, 0, Math.PI, 0); g.fill(); break;
        case 8: g.fillStyle = shift("#7a4a3a", hue); g.globalAlpha = 0.6; g.fillRect(-16, -10, 32, 20); g.fillStyle = acc;
          for (const [px, py] of [[-12, -6], [12, -6], [-12, 6], [12, 6]]) { g.beginPath(); g.arc(px, py, 2, 0, 7); g.fill(); } break;
        case 9: g.rotate(rot); g.shadowColor = acc; g.shadowBlur = 10; g.fillStyle = acc; g.beginPath();
          g.moveTo(0, -9); g.lineTo(7, 0); g.lineTo(0, 9); g.lineTo(-7, 0); g.fill(); break;
        case 10: g.shadowColor = acc; g.shadowBlur = 16; g.fillStyle = acc; g.globalAlpha = 0.8; g.beginPath(); g.arc(0, 0, 7, 0, 7); g.fill(); break;
      }
      g.restore();
    });
  }
  return ctx.createPattern(c, "repeat");
}
function buildPatterns() { hue = (S.planet * 67) % 360; patterns = E.LAYERS.map((_, i) => makePattern(i)); }

// ---------------------------------------------------------------------------
// Drawing: robots, relic icons
// ---------------------------------------------------------------------------
const TOOLS = ["shovel", "hammer", "steam", "laser", "worm", "auger", "spinner", "star"];
function drawBot(g, x, y, gi, t, side, sc = 1) {
  const col = E.GENS[gi].col, tool = TOOLS[gi];
  g.save(); g.translate(x, y); g.scale(sc * side, sc);
  const swing = Math.sin(t * (6 + gi)) * 0.6;
  if (tool === "worm") {
    for (let k = 4; k >= 0; k--) {
      g.fillStyle = k ? shift(col, 0) : "#d9a6ff"; g.globalAlpha = 1 - k * 0.12;
      g.beginPath(); g.arc(-k * 9, Math.sin(t * 6 + k) * 3, 9 - k, 0, 7); g.fill();
    }
    g.globalAlpha = 1; g.fillStyle = "#fff"; g.beginPath(); g.arc(3, -3, 3, 0, 7); g.fill();
    g.fillStyle = "#000"; g.beginPath(); g.arc(4, -3, 1.5, 0, 7); g.fill();
    g.restore(); return;
  }
  if (tool === "star") {
    g.shadowColor = "#fff"; g.shadowBlur = 18; g.fillStyle = "#fff"; g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill();
    g.shadowBlur = 0; g.fillStyle = "#222"; const m = Math.abs(Math.sin(t * 8)) * 5;
    g.beginPath(); g.moveTo(4, 0); g.lineTo(13, -m); g.lineTo(13, m); g.fill();
    g.beginPath(); g.arc(-2, -5, 2, 0, 7); g.fill(); g.restore(); return;
  }
  // treads
  g.fillStyle = "#2b2b33"; g.beginPath(); g.roundRect ? g.roundRect(-12, 8, 24, 7, 3) : g.rect(-12, 8, 24, 7); g.fill();
  // body
  g.fillStyle = col; g.beginPath(); g.roundRect ? g.roundRect(-11, -8, 22, 17, 5) : g.rect(-11, -8, 22, 17); g.fill();
  g.fillStyle = "rgba(0,0,0,.2)"; g.fillRect(-11, 4, 22, 5);
  // head + visor
  g.fillStyle = col; g.beginPath(); g.arc(0, -12, 8, 0, 7); g.fill();
  g.fillStyle = "#1a2340"; g.beginPath(); g.roundRect ? g.roundRect(-2, -16, 9, 6, 3) : g.rect(-2, -16, 9, 6); g.fill();
  g.fillStyle = "#7fe6ff"; g.fillRect(2, -14, 3, 2);
  if (tool === "steam") { g.fillStyle = "#555"; g.fillRect(-9, -22, 5, 10); g.globalAlpha = 0.5; g.fillStyle = "#ddd"; g.beginPath(); g.arc(-7 - (t * 10 % 6), -26 - (t * 20 % 12), 4, 0, 7); g.fill(); g.globalAlpha = 1; }
  if (tool === "spinner") { g.strokeStyle = "#7dff9a"; g.lineWidth = 2; g.beginPath(); g.ellipse(0, -12, 14, 4, t * 3, 0, 7); g.stroke(); }
  // arm + tool
  g.save(); g.translate(8, -2);
  if (tool === "laser") {
    g.fillStyle = "#333"; g.fillRect(0, -3, 12, 6);
    g.strokeStyle = "#ff4d6d"; g.shadowColor = "#ff4d6d"; g.shadowBlur = 10; g.lineWidth = 3;
    g.beginPath(); g.moveTo(12, 0); g.lineTo(26 + Math.random() * 4, 0); g.stroke();
  } else if (tool === "auger") {
    g.fillStyle = "#4de1ff"; g.beginPath(); g.moveTo(0, -6); g.lineTo(22, 0); g.lineTo(0, 6); g.fill();
    g.strokeStyle = "#1a6f88"; g.lineWidth = 2; for (let k = 0; k < 3; k++) { const o = ((t * 30 + k * 7) % 21); g.beginPath(); g.moveTo(o, -6 + o * 0.27); g.lineTo(o + 3, 6 - o * 0.27); g.stroke(); }
  } else if (tool === "hammer") {
    const j = Math.sin(t * 50) * 1.5; g.fillStyle = "#555"; g.fillRect(0, -4 + j, 14, 8); g.fillStyle = "#bbb"; g.fillRect(14, -1.5 + j, 8, 3);
  } else {
    g.rotate(swing); g.strokeStyle = "#8a5a2b"; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(14, -6); g.stroke();
    g.fillStyle = "#c8ccd4"; g.beginPath();
    if (tool === "shovel") { g.ellipse(17, -7, 5, 4, 0.4, 0, 7); } else { g.moveTo(10, -14); g.quadraticCurveTo(18, -8, 16, 2); g.lineTo(14, -6); }
    g.fill();
  }
  g.restore();
  g.restore();
}

const RELIC_SHAPE = {
  "Lost Coin": "coin", "Rusty Key": "key", "Clay Pot": "pot", "Ammonite": "spiral", "Trilobite": "bug", "Fossil Fern": "leaf",
  "Dino Tooth": "tooth", "Ancient Gear": "gear", "Singing Geode": "geode", "Glow Crystal": "crystal", "Golden Mask": "mask",
  "Stone Tablet": "tablet", "Fire Opal": "gem", "Obsidian Blade": "blade", "Glowcap": "mushroom", "Spore Lantern": "lantern",
  "Meteorite": "rock", "Old Robot Head": "robot", "Giant Diamond": "diamond", "Alien Cube": "cube", "Plasma Pearl": "pearl", "Star Map": "map",
};
function drawRelic(g, x, y, name, s = 1) {
  const shape = RELIC_SHAPE[name] || "gem";
  g.save(); g.translate(x, y); g.scale(s, s); g.lineJoin = "round"; g.lineCap = "round";
  const P = (pts, fill) => { g.fillStyle = fill; g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); g.fill(); };
  switch (shape) {
    case "coin": g.fillStyle = "#ffc21f"; g.beginPath(); g.arc(0, 0, 14, 0, 7); g.fill(); g.strokeStyle = "#b07a00"; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.stroke(); break;
    case "key": g.strokeStyle = "#b8723a"; g.lineWidth = 4; g.beginPath(); g.arc(-8, 0, 6, 0, 7); g.moveTo(-2, 0); g.lineTo(14, 0); g.lineTo(14, 6); g.moveTo(9, 0); g.lineTo(9, 5); g.stroke(); break;
    case "pot": P([[-8, -12], [8, -12], [6, -8], [13, 0], [9, 12], [-9, 12], [-13, 0], [-6, -8]], "#c9714f"); g.fillStyle = "#7a3826"; g.fillRect(-11, -2, 22, 3); break;
    case "spiral": g.fillStyle = "#d6ccae"; g.beginPath(); g.arc(0, 0, 14, 0, 7); g.fill(); g.strokeStyle = "#7a6f55"; g.lineWidth = 2; g.beginPath(); for (let a = 0; a < 16; a += 0.3) g.lineTo(Math.cos(a) * a * 0.8, Math.sin(a) * a * 0.8); g.stroke(); break;
    case "bug": g.fillStyle = "#9d8e6a"; g.beginPath(); g.ellipse(0, 0, 10, 14, 0, 0, 7); g.fill(); g.strokeStyle = "#5e5440"; g.lineWidth = 1.5; for (let k = -8; k <= 8; k += 4) { g.beginPath(); g.moveTo(-10, k); g.lineTo(10, k); g.stroke(); } break;
    case "leaf": g.strokeStyle = "#6f8f5a"; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 14); g.lineTo(0, -14); g.stroke(); for (let k = -10; k < 12; k += 4) { g.beginPath(); g.moveTo(0, k); g.lineTo(-9, k - 5); g.moveTo(0, k); g.lineTo(9, k - 5); g.stroke(); } break;
    case "tooth": P([[-7, -14], [7, -14], [4, 14], [0, 8], [-4, 14]], "#f3ead2"); break;
    case "gear": g.fillStyle = "#c27b3a"; for (let k = 0; k < 8; k++) { g.save(); g.rotate(k * 0.785); g.fillRect(-3, -15, 6, 8); g.restore(); } g.beginPath(); g.arc(0, 0, 10, 0, 7); g.fill(); g.fillStyle = "#15102a"; g.beginPath(); g.arc(0, 0, 4, 0, 7); g.fill(); break;
    case "geode": g.fillStyle = "#7b6f8a"; g.beginPath(); g.arc(0, 0, 14, 0, 7); g.fill(); g.fillStyle = "#c49bff"; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill(); g.fillStyle = "#fff"; g.fillRect(-2, -4, 3, 3); break;
    case "crystal": g.shadowColor = "#7fe6ff"; g.shadowBlur = 10; P([[0, -16], [7, -4], [4, 14], [-4, 14], [-7, -4]], "#7fe6ff"); break;
    case "mask": P([[-13, -12], [13, -12], [11, 4], [0, 15], [-11, 4]], "#ffcf4a"); g.fillStyle = "#4a3d26"; g.fillRect(-8, -5, 5, 3); g.fillRect(3, -5, 5, 3); g.fillRect(-3, 6, 6, 2); break;
    case "tablet": g.fillStyle = "#8d8266"; g.fillRect(-11, -14, 22, 28); g.strokeStyle = "#ffcf4a"; g.lineWidth = 1.5; for (let k = -9; k < 12; k += 5) { g.beginPath(); g.moveTo(-7, k); g.lineTo(7, k); g.stroke(); } break;
    case "gem": g.shadowColor = "#ff6a1f"; g.shadowBlur = 10; P([[0, -13], [12, -3], [7, 12], [-7, 12], [-12, -3]], "#ff8a3d"); break;
    case "blade": P([[-3, 14], [3, 14], [4, -6], [0, -16], [-4, -6]], "#2b2240"); g.fillStyle = "#8a5a2b"; g.fillRect(-6, 8, 12, 3); break;
    case "mushroom": g.fillStyle = "#e8dccb"; g.fillRect(-3, 0, 6, 13); g.shadowColor = "#8dff6a"; g.shadowBlur = 12; g.fillStyle = "#8dff6a"; g.beginPath(); g.ellipse(0, 0, 14, 10, 0, Math.PI, 0); g.fill(); break;
    case "lantern": g.fillStyle = "#555"; g.fillRect(-8, -14, 16, 4); g.fillRect(-8, 10, 16, 4); g.shadowColor = "#8dff6a"; g.shadowBlur = 14; g.fillStyle = "#cfff9a"; g.fillRect(-6, -10, 12, 20); break;
    case "rock": g.fillStyle = "#5a5560"; g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill(); g.fillStyle = "#ff8a3d"; g.globalAlpha = 0.6; g.beginPath(); g.arc(4, 4, 6, 0, 7); g.fill(); break;
    case "robot": g.fillStyle = "#9aa3b5"; g.fillRect(-11, -10, 22, 20); g.fillStyle = "#ff4d6d"; g.fillRect(-6, -4, 4, 4); g.fillRect(2, -4, 4, 4); g.fillStyle = "#555"; g.fillRect(-1, -16, 2, 6); break;
    case "diamond": g.shadowColor = "#bff6ff"; g.shadowBlur = 12; P([[-12, -5], [-6, -12], [6, -12], [12, -5], [0, 14]], "#dffbff"); break;
    case "cube": g.shadowColor = "#7dff9a"; g.shadowBlur = 12; P([[0, -14], [12, -7], [12, 7], [0, 14], [-12, 7], [-12, -7]], "#2a8f6a"); g.strokeStyle = "#7dff9a"; g.lineWidth = 2; g.beginPath(); g.moveTo(-12, -7); g.lineTo(0, 0); g.lineTo(12, -7); g.moveTo(0, 0); g.lineTo(0, 14); g.stroke(); break;
    case "pearl": g.shadowColor = "#ff9cf3"; g.shadowBlur = 14; g.fillStyle = "#ffd6fb"; g.beginPath(); g.arc(0, 0, 12, 0, 7); g.fill(); break;
    case "map": g.fillStyle = "#1d2a55"; g.fillRect(-13, -11, 26, 22); g.fillStyle = "#ffe36e"; for (const [a, b] of [[-7, -5], [2, -7], [8, 3], [-3, 5]]) { g.beginPath(); g.arc(a, b, 1.8, 0, 7); g.fill(); } g.strokeStyle = "rgba(255,227,110,.6)"; g.beginPath(); g.moveTo(-7, -5); g.lineTo(2, -7); g.lineTo(8, 3); g.lineTo(-3, 5); g.stroke(); break;
  }
  g.restore();
}
function iconCanvas(size, draw) {
  const c = document.createElement("canvas"), d = Math.min(window.devicePixelRatio || 1, 2);
  c.width = c.height = size * d; c.style.width = c.style.height = size + "px";
  const g = c.getContext("2d"); g.scale(d, d); draw(g); return c;
}

// ---------------------------------------------------------------------------
// Runtime (non-saved) state
// ---------------------------------------------------------------------------
let camY = -200, t = 0, sessionPlay = 0, paused = false;
let particles = [], floaters = [], items = [], itemTimer = 8, incomeAcc = 0, incomeTimer = 0;
let curLayer = 0, drillKick = 0, coreState = 0, hatchT = 0, handT = 0;
const firstSession = { relicHinted: false };

function headY() { return S.depth * PX; }
function burst(x, y, n, col, spd, life = 0.7, size = 3) {
  for (let i = 0; i < n && particles.length < 400; i++) {
    const a = Math.random() * Math.PI * 2, s = Math.random() * spd;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - spd * 0.3, life: rand(life * 0.5, life), max: life, col, size });
  }
}
function floater(x, y, text, col = "#ffe08a", size = 20) { floaters.push({ x, y, text, col, size, life: 1.1 }); }
function incomePerSec() {
  const L = E.layerAt(Math.min(S.depth, E.CORE_DEPTH - 0.001));
  return E.dps(S) / E.hardness(L, S.planet) * E.value(L, S.planet) * E.moneyMult(S);
}

// ---------------------------------------------------------------------------
// Game actions
// ---------------------------------------------------------------------------
function tapDig(sx, sy) {
  if (paused || coreState) return;
  const dmg = E.tap(S), earned = E.dig(S, dmg);
  S.money += earned; S.stats.taps++;
  drillKick = 1;
  const hy = headY() - camY;
  burst(VW / 2, hy + 4, 6, shift(E.LAYERS[curLayer].col[2], hue), 220, 0.6, 3.5);
  floater(sx + rand(-10, 10), sy - 10, "+" + fmt(earned), "#ffe08a", 22);
  Snd.tap();
  if (S.tut === 0 && S.stats.taps >= 10) S.tut = 1;
}

function spawnItem() {
  const L = curLayer, hy = headY();
  const relics = E.LAYERS[L].relics;
  // unfound relics of this layer first, then any missed in layers above (e.g. skipped while offline)
  let unfound = relics.filter((n) => !S.relics[n]);
  if (!unfound.length) unfound = E.ALL_RELICS.filter((r) => r.layer < L && !S.relics[r.name]).map((r) => r.name).slice(0, 2);
  let type = "ore", relic = null;
  if (!firstSession.relicHinted && !S.relics["Lost Coin"] && L === 0) { type = "relic"; relic = "Lost Coin"; }
  else if (unfound.length && Math.random() < 0.4) { type = "relic"; relic = unfound[Math.floor(Math.random() * unfound.length)]; }
  else if (Math.random() < 0.07) { const r = relics[Math.floor(Math.random() * relics.length)]; if ((S.relics[r] || 0) < 5) { type = "relic"; relic = r; } }
  else if (Math.random() < 0.35) type = "gem";
  const side = Math.random() < 0.5 ? -1 : 1;
  items.push({ type, relic, side, x: side * (SHAFT_W / 2 + rand(36, 80)), y: hy + rand(-30, 40), t: 0 });
}

function collectItem(it) {
  const sx = VW / 2 + it.x, sy = it.y - camY;
  if (it.type === "relic") {
    const lvl = (S.relics[it.relic] || 0) + 1; S.relics[it.relic] = lvl;
    Snd.relic(); burst(sx, sy, 40, "#ffe36e", 300, 1, 4);
    showBanner(lvl === 1 ? "RELIC FOUND" : `RELIC LEVEL ${lvl}`, it.relic, "+10% digging power forever", 2.6);
    firstSession.relicHinted = true;
    refreshPanel();
  } else if (it.type === "gem") {
    const n = 1 + (Math.random() < 0.3 ? 1 : 0);
    S.gems += n; Snd.coin(); burst(sx, sy, 18, "#5ee7ff", 220);
    floater(sx, sy, `+${n} gem${n > 1 ? "s" : ""}`, "#7fe6ff", 22);
  } else {
    const v = Math.max(incomePerSec() * 20, E.value(curLayer, S.planet) * 5);
    S.money += v; Snd.coin(); burst(sx, sy, 18, "#ffc21f", 220);
    floater(sx, sy, "+" + fmt(v), "#ffe08a", 24);
  }
  save();
}

function onNewLayer(L) {
  Snd.layer(); SDK.happytime();
  const flavor = [
    "", "Sticky, red and full of old secrets.", "Ancient sea creatures sleep here.", "Hard rock. Your robots love a challenge.",
    "Glowing crystals hum when you get close.", "A city nobody remembers... until now.", "Careful! It's getting hot down here.",
    "Giant glowing mushrooms. Don't eat them.", "Heavy metal deep inside the planet.", "Sparkles everywhere. Riches below!",
    "The core is close. Something is... humming?",
  ][L] || "";
  showBanner(`DEPTH ${Math.floor(E.LAYER_START[L])} m`, E.LAYERS[L].name, flavor, 3.2);
  burst(VW / 2, headY() - camY, 50, shift(E.LAYERS[L].col[2], hue), 380, 1.2, 4);
  save();
  if (CONFIG.midgameAds && sessionPlay > CONFIG.firstAdAfterSec) setTimeout(() => runAd("midgame"), 1800);
}

function buyGen(g, n) {
  const owned = S.gens[g];
  let k = n === "max" ? E.maxAffordable(g, owned, S.money) : n;
  if (k < 1) k = 1;
  const cost = E.genCost(g, owned, k);
  if (cost > S.money) { Snd.error(); return; }
  S.money -= cost; S.gens[g] += k; Snd.buy();
  if (S.tut === 1 && g === 0) S.tut = 2;
  const before = owned;
  for (const m of E.MILESTONES) if (before < m && S.gens[g] >= m) { toast(`${E.GENS[g].name} speed x2!`); SDK.happytime(); }
  save(); refreshPanel();
}
function buyUp(u) {
  const id = E.UPGRADES[u].id, lvl = S.ups[id];
  if (lvl >= E.UPGRADES[u].max) return;
  const cost = E.upCost(u, lvl);
  if (cost > S.money) { Snd.error(); return; }
  S.money -= cost; S.ups[id]++; Snd.buy(); save(); refreshPanel();
}

async function runAd(type) {
  if (paused) return false;
  paused = true; SDK.gameplayStop();
  const ok = await SDK.requestAd(type, () => { Snd.adMuted = true; Snd.apply(); });
  Snd.adMuted = false; Snd.apply();
  paused = false; lastFrame = performance.now(); SDK.gameplayStart();
  return ok;
}

function activateBoost() { S.boostT = CONFIG.boostSec; Snd.buy(); toast("Double speed for 3 minutes!"); save(); }
async function onBoost() {
  if (S.boostT > 0) { toast(`Boost active: ${fmtTime(S.boostT)} left`); return; }
  const canGems = S.gems >= CONFIG.boostGemCost;
  if (CONFIG.rewardedAds) {
    modal(`<h2>Double Speed</h2><p>All digging x2 for 3 minutes.</p>`, [
      { label: '<span class="vid"></span>Watch ad', cls: "alt", fn: async () => { closeModal(); if (await runAd("rewarded")) activateBoost(); else toast("No ad available right now"); } },
      { label: `Use ${CONFIG.boostGemCost} <i class="gem"></i>`, disabled: !canGems, fn: () => { closeModal(); S.gems -= CONFIG.boostGemCost; activateBoost(); } },
    ], true);
  } else if (canGems) {
    modal(`<h2>Double Speed</h2><p>All digging x2 for 3 minutes.</p>`, [
      { label: `Use ${CONFIG.boostGemCost} <i class="gem"></i>`, fn: () => { closeModal(); S.gems -= CONFIG.boostGemCost; activateBoost(); } },
      { label: "Not now", cls: "alt", fn: closeModal },
    ], true);
  } else { Snd.error(); toast(`Need ${CONFIG.boostGemCost} gems. Find them in the rock walls!`); }
}

function onGift() {
  const d = today();
  if (S.lastGift === d) return;
  const yesterday = (() => { const x = new Date(); x.setDate(x.getDate() - 1); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; })();
  S.streak = S.lastGift === yesterday ? Math.min(7, (S.streak || 0) + 1) : 1;
  S.lastGift = d;
  const gems = 2 + S.streak, money = Math.max(50, incomePerSec() * 120 * S.streak);
  S.gems += gems; S.money += money; Snd.relic(); save();
  modal(`<h2>Daily Gift</h2><p>Day ${S.streak} streak${S.streak < 7 ? " - come back tomorrow for more!" : "!"}</p>
    <div class="big"><i class="coin"></i>+${fmt(money)}</div><div class="big"><i class="gem"></i>+${gems}</div>`, [{ label: "Awesome!", fn: closeModal }]);
  updateHud();
}

// Core reached: the planet's heart is an egg
function onCore() {
  coreState = 1; Snd.layer(); SDK.happytime(); save();
  setTimeout(() => modal(`<h2>The Heart of Planet ${S.planet + 1}</h2>
    <p>Your robots broke into a glowing chamber. In the middle sits a giant, warm, <b>humming egg</b>.</p><p>Something inside is knocking...</p>`,
    [{ label: "Crack it open!", fn: () => { closeModal(); coreState = 2; hatchT = 0; } }]), 1200);
}
function onHatched() {
  coreState = 3;
  const next = S.planet + 2;
  modal(`<h2>A Star Whale hatched!</h2><canvas id="whaleCv" width="220" height="130"></canvas>
    <p>It wants to carry your crew to <b>Planet ${next}</b>.</p>
    <p>New planet: your robots dig <b>x3 faster</b> forever. Relics and gems come with you.</p>`,
    [{ label: `Ride to Planet ${next}`, fn: () => { closeModal(); travel(); } }]);
  const cv = $("whaleCv"); if (cv) { const g = cv.getContext("2d"); drawWhale(g, 110, 65, 1.1, 0); }
}
function travel() {
  S = E.nextPlanet(S); save();
  coreState = 0; items = []; particles = []; curLayer = 0; camY = -VH * 0.6;
  buildPatterns(); refreshPanel(true);
  showBanner(`PLANET ${S.planet + 1}`, "A brand new world", "Dig to its heart!", 3.5);
  SDK.happytime();
}

// ---------------------------------------------------------------------------
// UI: HUD, banner, toast, modal
// ---------------------------------------------------------------------------
let bannerTimer = 0, toastTimer = 0;
function showBanner(t1, t2, t3, dur) {
  const b = $("banner");
  b.innerHTML = `<div class="t1">${t1}</div><div class="t2">${t2}</div><div class="t3">${t3 || ""}</div>`;
  b.classList.add("show"); bannerTimer = dur;
}
function toast(msg) { const el = $("toast"); el.textContent = msg; el.classList.add("show"); toastTimer = 2.4; }
function modal(html, btns, dismissable) {
  $("modalBody").innerHTML = html;
  const box = $("modalBtns"); box.innerHTML = "";
  for (const b of btns) {
    const el = document.createElement("button"); el.innerHTML = b.label; if (b.cls) el.className = b.cls;
    if (b.disabled) { el.disabled = true; el.style.opacity = 0.5; }
    el.onclick = () => { Snd.ensure(); b.fn(); };
    box.appendChild(el);
  }
  const m = $("modal"); m.classList.remove("hidden");
  m.onclick = dismissable ? (e) => { if (e.target === m) closeModal(); } : null;
}
function closeModal() { $("modal").classList.add("hidden"); }
const isModal = () => !$("modal").classList.contains("hidden");

function updateMuteIcon() {
  const b = $("muteBtn"); if (!b) return;
  const on = !Snd.muted;
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="#fff"><path d="M3 9h4l5-4v14l-5-4H3z"/>${on
    ? '<path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>'
    : '<path d="M16 9l6 6M22 9l-6 6" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'}</svg>`;
}
function updateHud() {
  $("money").textContent = fmt(S.money);
  $("gems").textContent = fmt(S.gems);
  $("rate").textContent = `+${fmt(incomePerSec())} /s`;
  $("depth").textContent = `${fmt(Math.floor(S.depth))} m`;
  $("layerName").textContent = coreState ? `Heart of Planet ${S.planet + 1}` : `${E.LAYERS[curLayer].name}${S.planet ? ` · Planet ${S.planet + 1}` : ""}`;
  $("giftBtn").classList.toggle("hidden", S.lastGift === today());
  const bb = $("boostBtn");
  bb.classList.toggle("active", S.boostT > 0);
  $("boostTxt").textContent = S.boostT > 0 ? fmtTime(S.boostT) : "Speed";
}


// ---------------------------------------------------------------------------
// Goals: step-by-step objectives for new players, then "next layer" forever
// ---------------------------------------------------------------------------
const robotCount = () => S.gens.reduce((a, b) => a + b, 0);
const panelWhere = () => (window.innerHeight > window.innerWidth ? "below" : "on the right");
const GOALS = [
  { text: () => `Tap the rock to dig <b>${Math.min(S.stats.taps, 10)}/10</b>`, prog: () => S.stats.taps / 10, done: () => S.stats.taps >= 10 },
  { text: () => `Hire a robot in the <b>Robots</b> panel ${panelWhere()}`, prog: () => Math.min(1, S.money / 15), done: () => robotCount() > 0 },
  { text: () => `Tap a <b>glowing circle</b> in the wall to find a relic`, prog: () => 0, done: () => Object.keys(S.relics).length > 0 },
  { text: () => `Build a crew: hire 10 robots <b>${Math.min(robotCount(), 10)}/10</b>`, prog: () => robotCount() / 10, done: () => robotCount() >= 10 },
  { text: () => `Buy an upgrade in the <b>Upgrades</b> tab`, prog: () => 0, done: () => Object.values(S.ups).some((v) => v > 0) },
];
const GOAL_GEMS = 2;
function updateGoal() {
  const el = $("goal"), txt = $("goalTxt"), fill = $("goalFill");
  let g = S.goal | 0;
  if (g < GOALS.length && GOALS[g].done()) {
    S.goal = ++g; S.gems += GOAL_GEMS; Snd.coin(); save();
    toast(`Goal complete! +${GOAL_GEMS} gems`);
    el.classList.add("done"); setTimeout(() => el.classList.remove("done"), 900);
  }
  let html, prog;
  if (coreState) { html = `<b>You reached the core!</b> Crack open the egg`; prog = 1; }
  else if (g < GOALS.length) { html = `<span style="opacity:.7">Goal ${g + 1}/${GOALS.length}:</span> ${GOALS[g].text()}`; prog = GOALS[g].prog(); }
  else {
    const L = curLayer, next = L + 1, end = E.LAYER_START[L] + E.LAYERS[L].len;
    const left = Math.max(0, end - S.depth), p = 1 - left / E.LAYERS[L].len;
    html = next < E.LAYERS.length
      ? `Next: <b>${E.LAYERS[next].name}</b> · ${fmt(Math.ceil(left))} m to go`
      : `Final stretch: <b>the Planet's Core</b> · ${fmt(Math.ceil(left))} m to go`;
    prog = p;
  }
  if (txt.innerHTML !== html) txt.innerHTML = html;
  fill.style.width = `${Math.max(0, Math.min(1, prog)) * 100}%`;
}

// ---------------------------------------------------------------------------
// Shop panel
// ---------------------------------------------------------------------------
let tab = "robots", buyN = 1, rows = [];
function refreshPanel(rebuild = true) {
  if (rebuild) buildList();
  updateList();
  const found = Object.keys(S.relics).length;
  $("relicCount").textContent = `${found}/${E.ALL_RELICS.length}`;
}
function costHtml(c) { return `<span class="cost"><i class="coin"></i>${fmt(c)}</span>`; }
function buildList() {
  const list = $("list"); list.innerHTML = ""; rows = [];
  $("buyAmt").classList.toggle("hidden", tab !== "robots");
  if (tab === "robots") {
    let shownLocked = false;
    E.GENS.forEach((gen, g) => {
      const visible = g === 0 || S.gens[g - 1] > 0 || S.gens[g] > 0;
      if (!visible) { if (shownLocked) return; shownLocked = true; }
      const row = document.createElement("div"); row.className = "row" + (visible ? "" : " locked");
      const ico = iconCanvas(52, (c) => { c.fillStyle = "#15102a"; c.fillRect(0, 0, 52, 52); if (visible) drawBot(c, 24, 32, g, 0.3, 1, 1.15); else { c.fillStyle = "#555"; c.font = "bold 28px sans-serif"; c.textAlign = "center"; c.fillText("?", 26, 36); } });
      ico.className = "ico"; row.appendChild(ico);
      const info = document.createElement("div"); info.className = "info";
      info.innerHTML = visible ? `<div class="name">${gen.name}<span class="own"></span></div><div class="sub"></div><div class="bar"><i></i></div>`
        : `<div class="name">???</div><div class="sub">Hire a ${E.GENS[g - 1].name} to unlock</div>`;
      row.appendChild(info);
      const btn = document.createElement("button"); btn.className = "buy";
      btn.innerHTML = `<span class="amt"></span><span class="cost"></span>`;
      if (visible) { btn.onclick = () => { Snd.ensure(); buyGen(g, buyN); }; row.appendChild(btn); }
      list.appendChild(row);
      rows.push({ kind: "gen", g, row, btn, visible, own: info.querySelector(".own"), sub: info.querySelector(".sub"), bar: info.querySelector(".bar i") });
    });
  } else if (tab === "upgrades") {
    E.UPGRADES.forEach((up, u) => {
      const row = document.createElement("div"); row.className = "row";
      const ico = iconCanvas(52, (c) => drawUpIcon(c, up.id)); ico.className = "ico"; row.appendChild(ico);
      const info = document.createElement("div"); info.className = "info";
      info.innerHTML = `<div class="name">${up.name}<span class="own"></span></div><div class="sub"></div>`;
      row.appendChild(info);
      const btn = document.createElement("button"); btn.className = "buy"; btn.innerHTML = `<span class="amt">Upgrade</span><span class="cost"></span>`;
      btn.onclick = () => { Snd.ensure(); buyUp(u); }; row.appendChild(btn);
      list.appendChild(row);
      rows.push({ kind: "up", u, row, btn, own: info.querySelector(".own"), sub: info.querySelector(".sub") });
    });
  } else {
    const pct = Math.round((E.relicMult(S) - 1) * 100);
    const head = document.createElement("div"); head.className = "relic-head";
    head.textContent = `Relic bonus: +${pct}% digging power. Tap glowing things in the walls to find relics!`;
    list.appendChild(head);
    const grid = document.createElement("div"); grid.className = "relic-grid";
    for (const r of E.ALL_RELICS) {
      const lvl = S.relics[r.name] || 0, card = document.createElement("div");
      card.className = "relic" + (lvl ? "" : " unknown");
      card.appendChild(iconCanvas(56, (c) => { if (lvl) drawRelic(c, 28, 28, r.name, 1.3); else { c.fillStyle = "#3a2f63"; c.beginPath(); c.arc(28, 28, 20, 0, 7); c.fill(); c.fillStyle = "#8a7fb5"; c.font = "bold 24px sans-serif"; c.textAlign = "center"; c.fillText("?", 28, 37); } }));
      const label = document.createElement("div");
      label.innerHTML = lvl ? `<div>${r.name}</div><div class="stars">${"★".repeat(lvl)}${"☆".repeat(5 - lvl)}</div>` : `<div>???</div><div class="lay">${E.LAYERS[r.layer].name}</div>`;
      card.appendChild(label); grid.appendChild(card);
    }
    list.appendChild(grid);
  }
}
function drawUpIcon(c, id) {
  c.fillStyle = "#15102a"; c.fillRect(0, 0, 52, 52); c.save(); c.translate(26, 26);
  if (id === "pick") { c.rotate(-0.6); c.fillStyle = "#8a5a2b"; c.fillRect(-2, -4, 4, 22); c.fillStyle = "#c8ccd4"; c.beginPath(); c.moveTo(-16, -6); c.quadraticCurveTo(0, -18, 16, -6); c.quadraticCurveTo(0, -11, -16, -6); c.fill(); }
  else if (id === "refinery") { c.fillStyle = "#8f939e"; c.fillRect(-14, -4, 28, 18); c.fillRect(4, -16, 7, 14); c.fillStyle = "#ffc21f"; c.beginPath(); c.arc(-4, 5, 5, 0, 7); c.fill(); }
  else if (id === "bit") { c.fillStyle = "#ffb43a"; c.beginPath(); c.moveTo(-12, -12); c.lineTo(12, -12); c.lineTo(0, 16); c.fill(); c.strokeStyle = "#8a5a00"; c.lineWidth = 2; for (let k = -8; k < 10; k += 6) { c.beginPath(); c.moveTo(-10 + (k + 12) * 0.4, k); c.lineTo(10 - (k + 12) * 0.4, k + 4); c.stroke(); } }
  else { c.fillStyle = "#3a3352"; c.fillRect(-12, -14, 24, 30); c.fillRect(-5, -18, 10, 5); c.fillStyle = "#2fd185"; c.fillRect(-9, -2, 18, 15); c.fillStyle = "#fff"; c.beginPath(); c.moveTo(2, -10); c.lineTo(-5, 3); c.lineTo(0, 3); c.lineTo(-2, 12); c.lineTo(5, -1); c.lineTo(0, -1); c.fill(); }
  c.restore();
}
function updateList() {
  for (const r of rows) {
    if (r.kind === "gen") {
      if (!r.visible) continue;
      const g = r.g, owned = S.gens[g];
      let n = buyN === "max" ? Math.max(1, E.maxAffordable(g, owned, S.money)) : buyN;
      const cost = E.genCost(g, owned, n);
      r.own.textContent = ` x${owned}`;
      const per = E.GENS[g].dps * E.genMult(Math.max(owned, 1)) * (1 + 0.3 * S.ups.bit) * E.relicMult(S) * E.planetMult(S);
      const nm = E.nextMilestone(owned);
      r.sub.innerHTML = `+${fmt(per)} dig/s each${nm ? ` · <b>x2</b> at ${nm}` : ""}`;
      if (nm) { const prev = [0, ...E.MILESTONES].filter((m) => m <= owned).pop(); r.bar.style.width = `${((owned - prev) / (nm - prev)) * 100}%`; }
      r.btn.querySelector(".amt").textContent = `Hire x${n}`;
      r.btn.querySelector(".cost").outerHTML = costHtml(cost);
      r.btn.disabled = cost > S.money;
      r.btn.classList.toggle("pulse", S.tut === 1 && g === 0 && cost <= S.money);
    } else if (r.kind === "up") {
      const up = E.UPGRADES[r.u], lvl = S.ups[up.id], maxed = lvl >= up.max;
      r.own.textContent = ` Lv ${lvl}`;
      let eff = "";
      if (up.id === "pick") eff = `Tap power: ${fmt(E.tap(S))}`;
      else if (up.id === "refinery") eff = `Money from ore: +${lvl * 50}%`;
      else if (up.id === "bit") eff = `Robot speed: +${lvl * 30}%`;
      else eff = `Offline digging: ${2 + lvl}h`;
      r.sub.textContent = `${up.desc} · ${eff}`;
      if (maxed) { r.btn.disabled = true; r.btn.innerHTML = `<span class="amt">MAX</span>`; continue; }
      const cost = E.upCost(r.u, lvl);
      r.btn.querySelector(".cost").outerHTML = costHtml(cost);
      r.btn.disabled = cost > S.money;
    }
  }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------
let uiTimer = 0, saveTimer = 0;
function update(dt) {
  t += dt;
  if (bannerTimer > 0 && (bannerTimer -= dt) <= 0) $("banner").classList.remove("show");
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $("toast").classList.remove("show");
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = floaters.length - 1; i >= 0; i--) { const f = floaters[i]; f.y -= 50 * dt; f.life -= dt; if (f.life <= 0) floaters.splice(i, 1); }
  drillKick = Math.max(0, drillKick - dt * 8);
  if (paused) return;

  S.totalPlay += dt; sessionPlay += dt;
  if (S.boostT > 0) S.boostT = Math.max(0, S.boostT - dt);

  if (coreState === 0) {
    const earned = E.dig(S, E.dps(S) * dt);
    S.money += earned; incomeAcc += earned;
    const L = E.layerAt(S.depth);
    if (S.depth >= E.CORE_DEPTH) onCore();
    else if (L > curLayer) { curLayer = L; onNewLayer(L); }
    // robot income floaters
    if ((incomeTimer += dt) > 0.8) {
      incomeTimer = 0;
      if (incomeAcc > 0) floater(VW / 2 + rand(-30, 30), headY() - camY - 70, "+" + fmt(incomeAcc), "#ffe08a", 16);
      incomeAcc = 0;
    }
    // digging debris
    if (E.dps(S) > 0 && Math.random() < dt * 20) burst(VW / 2 + rand(-30, 30), headY() - camY + 2, 1, shift(E.LAYERS[curLayer].col[2], hue), 160, 0.5, 2.5);
    // treasure in the walls
    if ((itemTimer -= dt) <= 0) { spawnItem(); itemTimer = rand(12, 22); }
  }
  if (coreState === 2) { hatchT += dt; if (hatchT > 2.6) onHatched(); }
  for (let i = items.length - 1; i >= 0; i--) { const it = items[i]; it.t += dt; if (it.y - camY < -60 || it.t > 40) items.splice(i, 1); }

  // camera
  const target = headY() - VH * 0.56;
  camY += (target - camY) * Math.min(1, dt * 6);
  S.stats.maxDepth = Math.max(S.stats.maxDepth, S.depth);

  if ((uiTimer += dt) > 0.2) { uiTimer = 0; updateHud(); updateList(); updateGoal(); }
  if ((saveTimer += dt) > 5) { saveTimer = 0; save(); }
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
function drawWhale(g, x, y, s, tt) {
  g.save(); g.translate(x, y + Math.sin(tt * 1.5) * 4); g.scale(s, s);
  g.shadowColor = "#9fd8ff"; g.shadowBlur = 20;
  const grd = g.createLinearGradient(0, -40, 0, 40); grd.addColorStop(0, "#7ab8ff"); grd.addColorStop(1, "#4a5fd6");
  g.fillStyle = grd; g.beginPath(); g.ellipse(0, 0, 70, 38, 0, 0, 7); g.fill();
  g.beginPath(); g.moveTo(60, -5); g.quadraticCurveTo(95, -35 + Math.sin(tt * 3) * 6, 100, -10); g.quadraticCurveTo(92, 0, 100, 14); g.quadraticCurveTo(80, 10, 60, 8); g.fill();
  g.shadowBlur = 0; g.fillStyle = "#e6f3ff"; g.beginPath(); g.ellipse(-10, 18, 52, 16, 0, 0, Math.PI); g.fill();
  g.fillStyle = "#fff"; for (const [a, b] of [[-30, -18], [10, -26], [35, -10], [-5, -8]]) { g.globalAlpha = 0.8; g.beginPath(); g.arc(a, b, 2.2, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.fillStyle = "#1a2340"; g.beginPath(); g.arc(-45, -5, 6, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(-43, -7, 2, 0, 7); g.fill();
  g.strokeStyle = "#1a2340"; g.lineWidth = 2.5; g.beginPath(); g.arc(-52, 8, 8, 0.2, 1.4); g.stroke();
  g.fillStyle = "#ff9cc8"; g.globalAlpha = 0.6; g.beginPath(); g.arc(-35, 6, 5, 0, 7); g.fill(); g.restore();
}

function drawSky(h) {
  const sky = ctx.createLinearGradient(0, -VH, 0, h);
  sky.addColorStop(0, shift("#4aa8ff", hue)); sky.addColorStop(1, shift("#bfe6ff", hue));
  ctx.fillStyle = sky; ctx.fillRect(0, 0, VW, h);
  const base = h; // ground line in screen space
  ctx.fillStyle = "#fff6c2"; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(VW * 0.82, base - 230, 34, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  // clouds
  ctx.fillStyle = "rgba(255,255,255,.85)";
  for (let k = 0; k < 4; k++) {
    const cx = ((k * 260 + t * 12) % (VW + 300)) - 150, cy = base - 170 - (k % 2) * 60;
    ctx.beginPath(); ctx.arc(cx, cy, 22, 0, 7); ctx.arc(cx + 24, cy - 10, 26, 0, 7); ctx.arc(cx + 52, cy, 20, 0, 7); ctx.fill();
  }
  if (S.planet > 0) drawWhale(ctx, VW * 0.25, base - 200, 0.6, t);
  // hills
  ctx.fillStyle = shift("#5fbf5a", hue); ctx.beginPath(); ctx.moveTo(0, base);
  for (let x = 0; x <= VW + 40; x += 40) ctx.lineTo(x, base - 30 - Math.sin(x * 0.01) * 18);
  ctx.lineTo(VW, base); ctx.fill();
  // HQ building
  const hx = VW / 2 + SHAFT_W / 2 + 40;
  ctx.fillStyle = "#e9e3d5"; ctx.fillRect(hx, base - 70, 90, 70);
  ctx.fillStyle = "#c0473a"; ctx.beginPath(); ctx.moveTo(hx - 8, base - 70); ctx.lineTo(hx + 45, base - 104); ctx.lineTo(hx + 98, base - 70); ctx.fill();
  ctx.fillStyle = "#5a7fb5"; ctx.fillRect(hx + 12, base - 54, 20, 18); ctx.fillRect(hx + 58, base - 54, 20, 18);
  ctx.fillStyle = "#6b4a2a"; ctx.fillRect(hx + 37, base - 30, 18, 30);
  ctx.strokeStyle = "#444"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hx + 45, base - 104); ctx.lineTo(hx + 45, base - 135); ctx.stroke();
  ctx.fillStyle = "#ffc21f"; ctx.beginPath(); ctx.moveTo(hx + 45, base - 135); ctx.lineTo(hx + 70, base - 128); ctx.lineTo(hx + 45, base - 121); ctx.fill();
  // grass top
  ctx.fillStyle = shift("#4caf50", hue); ctx.fillRect(0, base - 6, VW, 8);
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const cx = VW / 2, top = camY, bottom = camY + VH, hy = headY();
  ctx.fillStyle = "#120e22"; ctx.fillRect(0, 0, VW, VH);
  if (top < 0) drawSky(-top);
  // rock layers (pattern anchored to world)
  ctx.save(); ctx.translate(0, -camY);
  for (let i = 0; i < E.LAYERS.length; i++) {
    const y0 = E.LAYER_START[i] * PX, y1 = (E.LAYER_START[i] + E.LAYERS[i].len) * PX;
    if (y1 < top || y0 > bottom) continue;
    const a = Math.max(y0, top), b = Math.min(y1, bottom);
    ctx.fillStyle = patterns[i]; ctx.fillRect(0, a, VW, b - a);
    // boundary edge
    if (y0 > top && y0 < bottom && i > 0) {
      ctx.fillStyle = shift(E.LAYERS[i].col[1], hue); ctx.beginPath(); ctx.moveTo(0, y0);
      for (let x = 0; x <= VW + 20; x += 20) ctx.lineTo(x, y0 + 6 + Math.sin(x * 0.05 + i) * 5);
      ctx.lineTo(VW, y0); ctx.fill();
    }
  }
  // core chamber
  const coreY = E.CORE_DEPTH * PX;
  if (coreY < bottom + 300) {
    const gr = ctx.createRadialGradient(cx, coreY + 260, 40, cx, coreY + 260, 420);
    gr.addColorStop(0, "#fff4c2"); gr.addColorStop(0.3, "#ffb43a"); gr.addColorStop(1, "#5a1a04");
    ctx.fillStyle = gr; ctx.fillRect(0, coreY, VW, Math.max(0, bottom - coreY) + 10);
    const shake = coreState === 2 ? Math.sin(hatchT * 40) * hatchT * 3 : 0;
    ctx.save(); ctx.translate(cx + shake, coreY + 240);
    ctx.shadowColor = "#fff2a8"; ctx.shadowBlur = 40 + Math.sin(t * 2) * 10;
    ctx.fillStyle = "#fff1d6"; ctx.beginPath(); ctx.ellipse(0, 0, 95, 125, 0, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffcf7a"; for (const [a, b, r] of [[-40, -50, 16], [30, -20, 20], [-20, 40, 14], [45, 60, 12]]) { ctx.beginPath(); ctx.arc(a, b, r, 0, 7); ctx.fill(); }
    if (coreState === 2) {
      ctx.strokeStyle = "#5a3a10"; ctx.lineWidth = 4; ctx.beginPath(); const k = Math.min(1, hatchT / 2);
      ctx.moveTo(-90 * k, -10); ctx.lineTo(-40 * k, -30); ctx.lineTo(0, 0); ctx.lineTo(40 * k, -35); ctx.lineTo(90 * k, -5); ctx.stroke();
    }
    ctx.restore();
  }
  // shaft (dug tunnel)
  const sx0 = cx - SHAFT_W / 2, sTop = Math.max(-6, top);
  if (hy > sTop) {
    ctx.fillStyle = "rgba(8,5,18,.72)"; ctx.fillRect(sx0, sTop, SHAFT_W, hy - sTop);
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(sx0, sTop, 8, hy - sTop); ctx.fillRect(sx0 + SHAFT_W - 8, sTop, 8, hy - sTop);
    // support beams + lamps
    const step = 6 * PX, first = Math.floor(Math.max(0, top) / step) * step;
    for (let y = first; y < Math.min(hy, bottom); y += step) {
      ctx.fillStyle = "#5a3d22"; ctx.fillRect(sx0, y, SHAFT_W, 7);
      ctx.fillStyle = "rgba(255,210,120,.18)"; ctx.beginPath(); ctx.arc(cx, y + 14, 30, 0, 7); ctx.fill();
      ctx.fillStyle = "#ffd27a"; ctx.beginPath(); ctx.arc(cx, y + 11, 4, 0, 7); ctx.fill();
    }
    // cable
    ctx.strokeStyle = "#222"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx + 26, sTop); ctx.lineTo(cx + 26, hy - 80); ctx.stroke();
  }
  // robots in wall niches above the drill
  let k = 0;
  for (let g = 0; g < E.GENS.length; g++) {
    if (!S.gens[g]) continue;
    const side = k % 2 ? 1 : -1, y = hy - 110 - Math.floor(k / 2) * 70 - (k % 2) * 35;
    if (y < top - 40 || y > bottom + 40) { k++; continue; }
    const x = cx + side * (SHAFT_W / 2 + 22);
    ctx.fillStyle = "rgba(8,5,18,.75)"; ctx.beginPath(); ctx.ellipse(x, y, 30, 24, 0, 0, 7); ctx.fill();
    drawBot(ctx, x - side * 4, y + 2, g, t + g, side, 1);
    if (Math.random() < 0.05) burst(x + side * 26, y - camY, 2, shift(E.LAYERS[curLayer].col[2], hue), 90, 0.4, 2);
    ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#fff";
    ctx.fillText("x" + S.gens[g], x, y - 26);
    k++;
  }
  // treasures in walls
  for (const it of items) {
    const x = cx + it.x, y = it.y, pul = 1 + Math.sin(t * 5 + it.x) * 0.08;
    ctx.save(); ctx.translate(x, y); ctx.scale(pul, pul);
    const glow = it.type === "relic" ? "#ffe36e" : it.type === "gem" ? "#5ee7ff" : "#ffc21f";
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.arc(0, 0, 26, 0, 7); ctx.fill();
    ctx.strokeStyle = glow; ctx.lineWidth = 3; ctx.shadowColor = glow; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
    if (it.type === "relic") { ctx.fillStyle = "#ffe36e"; ctx.font = "bold 26px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("?", 0, 1); }
    else if (it.type === "gem") { ctx.fillStyle = "#5ee7ff"; ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(10, -3); ctx.lineTo(0, 13); ctx.lineTo(-10, -3); ctx.fill(); }
    else { ctx.fillStyle = "#ffc21f"; for (const [a, b] of [[-6, 3], [5, 5], [0, -5]]) { ctx.beginPath(); ctx.arc(a, b, 7, 0, 7); ctx.fill(); } }
    ctx.restore();
    // sparkle
    const sa = t * 3 + it.x; ctx.fillStyle = "#fff"; ctx.globalAlpha = 0.5 + Math.sin(sa * 2) * 0.5;
    ctx.fillRect(x + Math.cos(sa) * 30 - 1.5, y + Math.sin(sa) * 30 - 1.5, 3, 3); ctx.globalAlpha = 1;
  }
  // drill
  drawDrill(cx, hy);
  ctx.restore();

  // screen-space effects
  for (const p of particles) { ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.col; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
  ctx.globalAlpha = 1;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const f of floaters) {
    ctx.globalAlpha = Math.min(1, f.life * 2); ctx.font = `900 ${f.size}px "Trebuchet MS", sans-serif`;
    ctx.fillStyle = "rgba(0,0,0,.5)"; ctx.fillText(f.text, f.x + 2, f.y + 2); ctx.fillStyle = f.col; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  // depth ruler on the right
  drawRuler();
  // tutorial hand
  if (!paused && !isModal()) {
    const relicItem = items.find((it) => it.type === "relic" && !firstSession.relicHinted && it.y - camY > 60 && it.y - camY < VH - 40);
    if (relicItem) drawHand(cx + relicItem.x + 18, relicItem.y - camY + 22, "Tap the relic!");
    else if (S.tut === 0 && coreState === 0) drawHand(cx + 50, hy - camY + 60, "Tap to dig!");
  }
  if (coreState === 2 && hatchT > 2) { ctx.fillStyle = `rgba(255,255,255,${Math.min(1, (hatchT - 2) * 2)})`; ctx.fillRect(0, 0, VW, VH); }
}

function drawDrill(x, y) {
  const working = coreState === 0 && (E.dps(S) > 0 || drillKick > 0);
  const jx = working ? Math.sin(t * 70) * 1.2 : 0, ky = -drillKick * 6;
  ctx.save(); ctx.translate(x + jx, y + ky);
  // bit (cone) with spinning stripes
  ctx.save(); ctx.beginPath(); ctx.moveTo(-34, -46); ctx.lineTo(34, -46); ctx.lineTo(0, 4); ctx.closePath(); ctx.clip();
  ctx.fillStyle = "#c9ced8"; ctx.fillRect(-36, -48, 72, 54);
  ctx.strokeStyle = "#7d8494"; ctx.lineWidth = 6;
  const sp = working ? (t * (S.boostT > 0 ? 160 : 80)) % 20 : 0;
  for (let k = -80; k < 60; k += 20) { ctx.beginPath(); ctx.moveTo(-40, k + sp - 40); ctx.lineTo(40, k + sp - 10); ctx.stroke(); }
  ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.fillRect(-36, -48, 20, 54);
  ctx.restore();
  // body
  ctx.fillStyle = "#ffb43a"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-46, -108, 92, 64, 12) : ctx.rect(-46, -108, 92, 64); ctx.fill();
  ctx.fillStyle = "#e08a10"; ctx.fillRect(-46, -58, 92, 12);
  ctx.fillStyle = "#2b2f3a"; for (let k = -40; k < 46; k += 16) ctx.fillRect(k, -56, 8, 8);
  // cockpit window with pilot
  ctx.fillStyle = "#1a2340"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-30, -98, 40, 28, 8) : ctx.rect(-30, -98, 40, 28); ctx.fill();
  ctx.fillStyle = "#ffd9b0"; ctx.beginPath(); ctx.arc(-10, -80, 8, 0, 7); ctx.fill();
  ctx.fillStyle = "#ffc21f"; ctx.beginPath(); ctx.arc(-10, -84, 9, Math.PI, 0); ctx.fill(); ctx.fillRect(-20, -85, 20, 3);
  ctx.fillStyle = "#1a1a1a"; ctx.fillRect(-12, -81, 2, 2); ctx.fillRect(-7, -81, 2, 2);
  ctx.fillStyle = "rgba(127,230,255,.25)"; ctx.fillRect(-28, -96, 10, 24);
  // lamp + exhaust
  ctx.fillStyle = S.boostT > 0 ? "#2fd185" : "#fff6c2"; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 14;
  ctx.beginPath(); ctx.arc(28, -86, 7, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = "#555"; ctx.fillRect(30, -124, 10, 18);
  if (working) { ctx.fillStyle = "rgba(200,200,210,.5)"; for (let k = 0; k < 3; k++) { const p = (t * 1.5 + k / 3) % 1; ctx.globalAlpha = 0.5 * (1 - p); ctx.beginPath(); ctx.arc(35 + p * 10, -128 - p * 50, 5 + p * 10, 0, 7); ctx.fill(); } ctx.globalAlpha = 1; }
  ctx.restore();
}

function drawRuler() {
  const x = VW - 14, top = 80, bot = VH - 30, h = bot - top;
  ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(x - 4, top, 8, h);
  for (let i = 0; i < E.LAYERS.length; i++) {
    const a = top + (E.LAYER_START[i] / E.CORE_DEPTH) * h, b = top + ((E.LAYER_START[i] + E.LAYERS[i].len) / E.CORE_DEPTH) * h;
    ctx.fillStyle = shift(E.LAYERS[i].col[2], hue); ctx.globalAlpha = i <= curLayer ? 0.95 : 0.3; ctx.fillRect(x - 3, a, 6, b - a - 1);
  }
  ctx.globalAlpha = 1;
  const p = top + Math.min(1, S.depth / E.CORE_DEPTH) * h;
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(x - 6, p); ctx.lineTo(x - 15, p - 6); ctx.lineTo(x - 15, p + 6); ctx.fill();
  ctx.fillStyle = "#ffe36e"; ctx.beginPath(); ctx.arc(x, bot + 12, 6, 0, 7); ctx.fill();
}

function drawHand(x, y, label) {
  const b = Math.sin(t * 6) * 6;
  ctx.save(); ctx.translate(x, y + b); ctx.rotate(-0.4);
  ctx.fillStyle = "#fff"; ctx.strokeStyle = "#222"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-5, -24, 10, 26, 5) : ctx.rect(-5, -24, 10, 26); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-12, -2, 26, 24, 9) : ctx.rect(-12, -2, 26, 24); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.font = "900 18px 'Trebuchet MS', sans-serif"; ctx.textAlign = "center";
  ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillText(label, x + 2, y + 52 + b); ctx.fillStyle = "#fff"; ctx.fillText(label, x, y + 50 + b);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault(); Snd.ensure();
  if (paused) return;
  const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i], ix = VW / 2 + it.x, iy = it.y - camY;
    if ((x - ix) ** 2 + (y - iy) ** 2 < 40 * 40) { items.splice(i, 1); collectItem(it); return; }
  }
  tapDig(x, y);
});
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "Enter") {
    e.preventDefault();
    if (e.repeat || isModal()) return;
    Snd.ensure(); tapDig(VW / 2 + rand(-40, 40), headY() - camY - 20);
  }
});
window.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("touchend", () => Snd.ensure());
document.querySelectorAll("#tabs button").forEach((b) => b.onclick = () => {
  Snd.ensure(); tab = b.dataset.tab;
  document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
  refreshPanel(true); $("list").scrollTop = 0;
});
document.querySelectorAll("#buyAmt button").forEach((b) => b.onclick = () => {
  buyN = b.dataset.n === "max" ? "max" : +b.dataset.n;
  document.querySelectorAll("#buyAmt button").forEach((x) => x.classList.toggle("active", x === b));
  updateList();
});
$("muteBtn").onclick = () => { Snd.ensure(); Snd.userMuted = !Snd.userMuted; Snd.apply(); };
$("boostBtn").onclick = () => { Snd.ensure(); onBoost(); };
$("giftBtn").onclick = () => { Snd.ensure(); onGift(); };

// Offline progress when returning to the tab or the game
function applyOffline(sec) {
  if (sec < 60 || coreState) return;
  sec = Math.min(sec, E.offlineCapSec(S));
  const before = S.depth, boostLeft = S.boostT; S.boostT = 0;
  const money = E.dig(S, E.dps(S) * sec); S.boostT = boostLeft;
  if (money <= 0) return;
  S.money += money;
  const dug = S.depth - before;
  curLayer = E.layerAt(Math.min(S.depth, E.CORE_DEPTH - 0.001));
  camY = headY() - VH * 0.56;
  const btns = [{ label: "Collect", fn: closeModal }];
  if (CONFIG.rewardedAds) btns.unshift({ label: '<span class="vid"></span>Double it', cls: "alt", fn: async () => { closeModal(); if (await runAd("rewarded")) { S.money += money; toast(`+${fmt(money)} bonus!`); save(); } else toast("No ad available right now"); } });
  modal(`<h2>Welcome back!</h2><p>While you were away (${fmtTime(sec)}), your robots dug <b>${fmt(dug)} m</b> and found:</p>
    <div class="big"><i class="coin"></i>+${fmt(money)}</div>`, btns);
  save();
  if (S.depth >= E.CORE_DEPTH) onCore();
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); save(); SDK.gameplayStop(); }
  else { if (hiddenAt) applyOffline((Date.now() - hiddenAt) / 1000); lastFrame = performance.now(); if (!paused) SDK.gameplayStart(); }
});
window.addEventListener("pagehide", save);

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let lastFrame = 0;
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  update(dt); render();
  requestAnimationFrame(frame);
}

async function boot() {
  await SDK.init();
  SDK.loadingStart();
  resize(); updateMuteIcon();
  load();
  buildPatterns();
  curLayer = E.layerAt(Math.min(S.depth, E.CORE_DEPTH - 0.001));
  camY = headY() - VH * 0.56;
  refreshPanel(true); updateHud(); updateGoal();
  if (S.planet === 0 && S.depth === 0 && !S.stats.taps) showBanner("YOUR MISSION", "Dig to the planet's core", "Something is alive down there...", 5);
  SDK.onSettings(() => Snd.apply());
  SDK.loadingStop();
  SDK.gameplayStart();
  if (S.depth >= E.CORE_DEPTH) { coreState = 1; setTimeout(onCore, 300); }
  else applyOffline((Date.now() - S.lastSeen) / 1000);
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}
if (/[?&]debug/.test(location.search)) window.__cd = { get S() { return S; }, set S(v) { S = v; }, E, spawnItem, refreshPanel, onCore, get items() { return items; },
  art: { drawBot, drawRelic, drawWhale, get patterns() { return patterns; } } };
boot();
})();
