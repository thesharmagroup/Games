/* Orbit Leap - an original one-tap arcade game.
 * All art is drawn with canvas and all sound is synthesized: no external assets.
 * CrazyGames SDK v3 integration lives in the `SDK` object below.
 */
(() => {
"use strict";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const CONFIG = {
  // Basic Launch: CrazyGames disables ads, so keep rewarded buttons hidden
  // (a rewarded button with no effect gets the game rejected).
  // Set to true once the game is selected for Full Launch.
  rewardedAds: false,
  // Midgame ads are safe either way: if unfilled we just continue.
  midgameAds: true,
  // Don't show midgame ads until the player has played this many seconds
  // in the session (protects first impressions / Day 1 retention).
  firstAdAfterSec: 120,
  continueCost: 25,       // stars to continue without an ad
  dailyBonus: 15,
};

const SAVE_KEY = "orbitleap_save_v1";

// ---------------------------------------------------------------------------
// CrazyGames SDK wrapper (safe when the SDK is missing or disabled)
// ---------------------------------------------------------------------------
const SDK = {
  ready: false,
  sdk: null,
  async init() {
    const cg = window.CrazyGames && window.CrazyGames.SDK;
    if (!cg) return;
    try {
      // init() can take up to 7s on non-CrazyGames domains; don't block longer than 3s.
      await Promise.race([cg.init(), new Promise((r) => setTimeout(r, 3000))]);
      if (cg.environment === "local" || cg.environment === "crazygames") {
        this.sdk = cg;
        this.ready = true;
      }
    } catch (e) { console.warn("CrazyGames SDK init failed", e); }
  },
  call(fn) { if (this.ready) { try { return fn(this.sdk); } catch (e) { console.warn(e); } } },
  loadingStart() { this.call((s) => s.game.loadingStart()); },
  loadingStop() { this.call((s) => s.game.loadingStop()); },
  _playing: false,
  gameplayStart() { if (!this._playing) { this._playing = true; this.call((s) => s.game.gameplayStart()); } },
  gameplayStop() { if (this._playing) { this._playing = false; this.call((s) => s.game.gameplayStop()); } },
  happytime() { this.call((s) => s.game.happytime()); },
  get muted() { return this.ready && !!(this.sdk.game.settings && this.sdk.game.settings.muteAudio); },
  onSettings(fn) { this.call((s) => s.game.addSettingsChangeListener(fn)); },
  deviceType() {
    const info = this.ready && this.sdk.user && this.sdk.user.systemInfo;
    if (info && info.device && info.device.type) return info.device.type;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? "mobile" : "desktop";
  },
  // Resolves to true if the ad played to the end, false otherwise.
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
// Save data
// ---------------------------------------------------------------------------
const save = { best: 0, stars: 0, skin: 0, owned: [0], lastDay: "", plays: 0 };
function loadSave() {
  const st = SDK.storage();
  if (!st) return;
  try { Object.assign(save, JSON.parse(st.getItem(SAVE_KEY) || "{}")); } catch (e) {}
}
function writeSave() {
  const st = SDK.storage();
  if (st) try { st.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
}

// ---------------------------------------------------------------------------
// Audio (WebAudio synth)
// ---------------------------------------------------------------------------
const Audio = {
  ctx: null, master: null, userMuted: false, adMuted: false,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.apply();
    }
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
  },
  get muted() { return this.userMuted || this.adMuted || SDK.muted; },
  apply() { if (this.master) this.master.gain.value = this.muted ? 0 : 0.5; },
  tone(freq, dur, type = "sine", vol = 0.3, slide = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur);
  },
  leap() { this.tone(330, 0.15, "triangle", 0.25, 300); },
  land(n) { const f = 440 * Math.pow(2, ((n % 8) * 2) / 12); this.tone(f, 0.18, "sine", 0.3); this.tone(f * 1.5, 0.25, "sine", 0.12); },
  star() { this.tone(1200, 0.1, "square", 0.08); setTimeout(() => this.tone(1600, 0.12, "square", 0.08), 60); },
  die() { this.tone(300, 0.6, "sawtooth", 0.2, -250); },
  buy() { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.15, "triangle", 0.2), i * 70)); },
};

// ---------------------------------------------------------------------------
// Canvas & view
// ---------------------------------------------------------------------------
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
let W = 0, H = 0, DPR = 1, S = 1;      // S = pixels per world unit
const VIEW_H = 900;                      // world units visible vertically
const LANE = 640;                        // playable lane width in world units
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  // fit vertically, but make sure the lane fits horizontally on portrait screens
  S = Math.min(H / VIEW_H, W / (LANE + 60));
}
window.addEventListener("resize", resize);
resize();
const viewW = () => W / S, viewH = () => H / S;

// ---------------------------------------------------------------------------
// Skins
// ---------------------------------------------------------------------------
const SKINS = [
  { name: "Comet",   cost: 0,   core: "#fff6c8", trail: "#ffd23f" },
  { name: "Ice",     cost: 40,  core: "#e6fbff", trail: "#5ee7ff" },
  { name: "Ember",   cost: 80,  core: "#ffe1d1", trail: "#ff5a36" },
  { name: "Mint",    cost: 120, core: "#eafff3", trail: "#3dffa0" },
  { name: "Nebula",  cost: 200, core: "#ffe9ff", trail: "#d36bff" },
  { name: "Rainbow", cost: 350, core: "#ffffff", trail: "rainbow" },
];
const PLANET_COLORS = [
  ["#ff7aa8", "#a8326b"], ["#6fd3ff", "#2a5fb0"], ["#ffc857", "#b8641e"],
  ["#8affc1", "#24886a"], ["#c49bff", "#5a3aa8"], ["#ff9966", "#a33c2a"],
];

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let state = "play";   // play | dead | shop | ad
let planets = [], stars = [], particles = [], trail = [];
let player, camY, score, runStars, continued, flightTime, deadTimer, sessionPlay = 0;
let toast = null, hintAlpha = 1, newBest = false, shake = 0;
let rewardedUnavailable = false;
const bg = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() * 0.8 + 0.2 }));

function rand(a, b) { return a + Math.random() * (b - a); }

function makePlanet(y, index) {
  const d = Math.min(index / 40, 1);                // difficulty 0..1
  const r = rand(46, 70) - d * 18;
  const half = LANE / 2 - r - 20;
  const moving = index > 8 && Math.random() < 0.25 + d * 0.35;
  return {
    x: rand(-half, half), y, r, index,
    dir: Math.random() < 0.5 ? 1 : -1,
    speed: (210 + d * 140) * rand(0.9, 1.1),        // linear orbit speed (units/s)
    moveAmp: moving ? rand(60, Math.min(170, half)) : 0,
    moveSpd: rand(0.6, 1.1) + d * 0.6, phase: Math.random() * 6.28,
    baseX: 0, col: PLANET_COLORS[index % PLANET_COLORS.length],
    ring: Math.random() < 0.3, spin: Math.random() * 6.28, visited: false, pulse: 0,
  };
}

function addPlanet() {
  const last = planets[planets.length - 1];
  const idx = last.index + 1;
  const gap = rand(250, 320) + Math.min(idx, 40) * 2.5;
  const p = makePlanet(last.y - gap, idx);
  p.baseX = p.moveAmp ? Math.max(-LANE / 2 + p.r + p.moveAmp, Math.min(LANE / 2 - p.r - p.moveAmp, p.x)) : p.x;
  if (p.moveAmp) p.x = p.baseX + Math.sin(p.phase) * p.moveAmp;
  planets.push(p);
  // a star (sometimes a little constellation) between the two planets
  if (Math.random() < 0.7) {
    const n = Math.random() < 0.25 ? 3 : 1;
    const mx = (last.baseX + p.baseX) / 2 + rand(-80, 80), my = (last.y + p.y) / 2;
    for (let i = 0; i < n; i++) stars.push({ x: mx + (i - (n - 1) / 2) * 40, y: my, t: Math.random() * 6 });
  }
}

function newRun() {
  planets = []; stars = []; particles = []; trail = [];
  const first = makePlanet(0, 0);
  first.x = first.baseX = 0; first.r = 70; first.moveAmp = 0; first.visited = true;
  planets.push(first);
  for (let i = 0; i < 8; i++) addPlanet();
  player = { x: 0, y: 0, vx: 0, vy: 0, planet: first, angle: -Math.PI / 2, orbitR: first.r + 30, dir: 1 };
  camY = -viewH() * 0.62;
  score = 0; runStars = 0; continued = false; flightTime = 0; newBest = false;
  rewardedUnavailable = false;
  state = "play";
  save.plays++; writeSave();
  SDK.gameplayStart();
}

function leap() {
  if (!player.planet) return;
  const p = player.planet;
  const tx = -Math.sin(player.angle) * player.dir, ty = Math.cos(player.angle) * player.dir;
  const sp = 560 + Math.min(score, 40) * 4;
  player.vx = tx * sp + (p.moveAmp ? Math.cos(p.phase) * p.moveAmp * p.moveSpd : 0) * 0.5;
  player.vy = ty * sp;
  player.last = p; player.planet = null; flightTime = 0;
  hintAlpha = 0;
  Audio.leap();
  burst(player.x, player.y, 6, SKINS[save.skin].trail, 120);
}

function capture(p) {
  const rx = player.x - p.x, ry = player.y - p.y;
  player.planet = p;
  player.orbitR = p.r + 30;
  player.angle = Math.atan2(ry, rx);
  const cross = rx * player.vy - ry * player.vx;
  player.dir = cross >= 0 ? 1 : -1;
  p.pulse = 1;
  if (!p.visited) {
    p.visited = true;
    score++;
    Audio.land(score);
    burst(player.x, player.y, 14, p.col[0], 220);
    if (score > save.best && !newBest && save.best > 0) {
      newBest = true; showToast("New best!"); SDK.happytime();
    }
  } else Audio.land(0);
}

function die() {
  state = "dead"; deadTimer = 0; shake = 14;
  Audio.die();
  burst(player.x, player.y, 40, SKINS[save.skin].trail, 380);
  SDK.gameplayStop();
  save.stars += runStars; runStars = 0;
  if (score > save.best) save.best = score;
  writeSave();
  // natural break: request a midgame ad (SDK handles frequency)
  if (CONFIG.midgameAds && sessionPlay > CONFIG.firstAdAfterSec) runAd("midgame");
}

async function runAd(type) {
  const prev = state;
  state = "ad";
  SDK.gameplayStop();
  const ok = await SDK.requestAd(type, () => { Audio.adMuted = true; Audio.apply(); });
  Audio.adMuted = false; Audio.apply();
  state = prev;
  return ok;
}

function continueRun() {
  continued = true;
  const p = player.last || planets[0];
  player.planet = p; player.orbitR = p.r + 30; player.angle = -Math.PI / 2;
  player.vx = player.vy = 0; trail = [];
  state = "play"; hintAlpha = 1;
  SDK.gameplayStart();
}

// ---------------------------------------------------------------------------
// Particles & toasts
// ---------------------------------------------------------------------------
function burst(x, y, n, col, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, s = Math.random() * spd;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), max: 0.9, col });
  }
}
function showToast(text) { toast = { text, t: 2.2 }; }

// ---------------------------------------------------------------------------
// Update (fixed timestep: same physics at 60Hz, 144Hz, 240Hz...)
// ---------------------------------------------------------------------------
const STEP = 1 / 120;
function update(dt) {
  for (const p of planets) {
    p.spin += dt * 0.3;
    p.pulse = Math.max(0, p.pulse - dt * 2);
    if (p.moveAmp) { p.phase += dt * p.moveSpd; p.x = p.baseX + Math.sin(p.phase) * p.moveAmp; }
  }
  for (const s of stars) s.t += dt;
  for (let i = particles.length - 1; i >= 0; i--) {
    const q = particles[i];
    q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.98; q.vy *= 0.98; q.life -= dt;
    if (q.life <= 0) particles.splice(i, 1);
  }
  if (toast) { toast.t -= dt; if (toast.t <= 0) toast = null; }
  shake = Math.max(0, shake - dt * 40);

  if (state === "dead") { deadTimer += dt; return; }
  if (state !== "play") return;
  sessionPlay += dt;

  if (player.planet) {
    const p = player.planet;
    player.angle += (p.speed / player.orbitR) * player.dir * dt;
    player.x = p.x + Math.cos(player.angle) * player.orbitR;
    player.y = p.y + Math.sin(player.angle) * player.orbitR;
  } else {
    flightTime += dt;
    player.x += player.vx * dt; player.y += player.vy * dt;
    for (const p of planets) {
      if (p === player.last && flightTime < 0.25) continue;
      const dx = player.x - p.x, dy = player.y - p.y;
      if (dx * dx + dy * dy < (p.r + 42) * (p.r + 42)) { capture(p); break; }
    }
    const bottom = camY + viewH();
    if (!player.planet && (player.y > bottom + 40 || Math.abs(player.x) > Math.max(LANE / 2 + 140, viewW() / 2 + 40) || flightTime > 3.2)) {
      die(); return;
    }
  }
  // trail
  trail.push({ x: player.x, y: player.y });
  if (trail.length > 26) trail.shift();
  // stars
  for (let i = stars.length - 1; i >= 0; i--) {
    const s = stars[i], dx = player.x - s.x, dy = player.y - s.y;
    if (dx * dx + dy * dy < 34 * 34) {
      stars.splice(i, 1); runStars++; Audio.star(); burst(s.x, s.y, 8, "#ffe36e", 150);
    }
  }
  // camera follows the current planet (only moves up)
  const anchor = player.planet ? player.planet.y : player.y;
  const target = anchor - viewH() * 0.68;
  if (target < camY) camY += (target - camY) * Math.min(1, dt * 3);
  // spawn & cleanup
  while (planets[planets.length - 1].y > camY - 600) addPlanet();
  const cutoff = camY + viewH() + 400;
  planets = planets.filter((p) => p.y < cutoff || p === player.planet || p === player.last);
  stars = stars.filter((s) => s.y < cutoff);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  const hue = (-camY / 40) % 360;
  g.addColorStop(0, `hsl(${(250 + hue * 0.1) % 360}, 55%, 9%)`);
  g.addColorStop(1, `hsl(${(285 + hue * 0.1) % 360}, 50%, 14%)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (const s of bg) {
    const y = ((s.y * H - camY * S * s.z * 0.15) % H + H) % H;
    ctx.globalAlpha = 0.3 + s.z * 0.6;
    ctx.fillStyle = "#fff";
    ctx.fillRect(s.x * W, y, s.z * 2 * DPR / DPR + 0.5, s.z * 2 + 0.5);
  }
  ctx.globalAlpha = 1;
  // lane edges hint (subtle)
  const lx = W / 2 - (LANE / 2 + 140) * S;
  if (lx > 0) {
    const eg = ctx.createLinearGradient(0, 0, lx, 0);
    eg.addColorStop(0, "rgba(0,0,0,0.35)"); eg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = eg; ctx.fillRect(0, 0, lx, H);
    const eg2 = ctx.createLinearGradient(W, 0, W - lx, 0);
    eg2.addColorStop(0, "rgba(0,0,0,0.35)"); eg2.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = eg2; ctx.fillRect(W - lx, 0, lx, H);
  }
}

function drawPlanet(p) {
  const r = p.r * (1 + p.pulse * 0.08);
  // orbit guide
  ctx.strokeStyle = p === player.planet ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2; ctx.setLineDash([6, 10]);
  ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 30, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
  // glow
  const gl = ctx.createRadialGradient(p.x, p.y, r * 0.8, p.x, p.y, r * 1.7);
  gl.addColorStop(0, p.col[0] + "55"); gl.addColorStop(1, p.col[0] + "00");
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.7, 0, 6.283); ctx.fill();
  // body
  const g = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.35, r * 0.1, p.x, p.y, r);
  g.addColorStop(0, p.col[0]); g.addColorStop(1, p.col[1]);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.283); ctx.fill();
  // craters
  ctx.fillStyle = "rgba(0,0,0,0.15)";
  for (let i = 0; i < 3; i++) {
    const a = p.spin + i * 2.1, d = r * (0.35 + i * 0.12);
    ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.8, r * (0.16 - i * 0.03), 0, 6.283); ctx.fill();
  }
  if (p.ring) {
    ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 1.45, r * 0.35, -0.35, 0, 6.283); ctx.stroke();
  }
  if (p.visited && p !== planets[0]) {
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = `bold ${Math.round(r * 0.5)}px sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(p.index, p.x, p.y + 2);
  }
}

function drawStar(s) {
  const k = 1 + Math.sin(s.t * 5) * 0.15;
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.t); ctx.scale(k, k);
  ctx.fillStyle = "#ffe36e"; ctx.shadowColor = "#ffcc00"; ctx.shadowBlur = 14;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? 6 : 14;
    ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}

function trailColor(i, n) {
  const sk = SKINS[save.skin];
  if (sk.trail !== "rainbow") return sk.trail;
  return `hsl(${(i / n) * 300 + performance.now() / 8}, 100%, 65%)`;
}

function drawPlayer() {
  const sk = SKINS[save.skin];
  for (let i = 0; i < trail.length; i++) {
    const t = trail[i], f = i / trail.length;
    ctx.globalAlpha = f * 0.8; ctx.fillStyle = trailColor(i, trail.length);
    ctx.beginPath(); ctx.arc(t.x, t.y, 4 + f * 9, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.shadowColor = sk.trail === "rainbow" ? "#fff" : sk.trail; ctx.shadowBlur = 24;
  ctx.fillStyle = sk.core; ctx.beginPath(); ctx.arc(player.x, player.y, 13, 0, 6.283); ctx.fill();
  ctx.shadowBlur = 0;
  // aim preview while orbiting
  if (player.planet && state === "play") {
    const tx = -Math.sin(player.angle) * player.dir, ty = Math.cos(player.angle) * player.dir;
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 3; ctx.setLineDash([4, 12]);
    ctx.beginPath(); ctx.moveTo(player.x + tx * 20, player.y + ty * 20);
    ctx.lineTo(player.x + tx * 150, player.y + ty * 150); ctx.stroke(); ctx.setLineDash([]);
  }
}

// --- UI helpers (screen space, CSS pixels) ---
let buttons = [];
const U = () => Math.max(0.65, Math.min(W / 900, H / 600, 1.6));   // UI scale
function text(str, x, y, size, col = "#fff", align = "center", weight = "bold") {
  ctx.font = `${weight} ${Math.round(size)}px "Trebuchet MS", "Segoe UI", sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillText(str, x + 2, y + 3);
  ctx.fillStyle = col; ctx.fillText(str, x, y);
}
function starIcon(x, y, r) {
  ctx.fillStyle = "#ffe36e"; ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.closePath(); ctx.fill();
}
function videoIcon(x, y, s) {
  ctx.fillStyle = "#fff"; rr(x - s, y - s * 0.6, s * 1.3, s * 1.2, 3); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x + s * 0.35, y); ctx.lineTo(x + s, y - s * 0.55); ctx.lineTo(x + s, y + s * 0.55); ctx.fill();
}
function button(id, label, x, y, w, h, col, opts = {}) {
  const hover = pointer.x > x && pointer.x < x + w && pointer.y > y && pointer.y < y + h;
  ctx.fillStyle = opts.disabled ? "#555a70" : col;
  ctx.globalAlpha = hover && !opts.disabled ? 1 : 0.92;
  rr(x, y, w, h, h / 2); ctx.fill(); ctx.globalAlpha = 1;
  ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.lineWidth = 2; ctx.stroke();
  const fs = h * 0.4;
  if (opts.icon === "video") { videoIcon(x + h * 0.55, y + h / 2, h * 0.2); text(label, x + w / 2 + h * 0.2, y + h / 2, fs); }
  else if (opts.icon === "star") { starIcon(x + h * 0.5, y + h / 2, h * 0.22); text(label, x + w / 2 + h * 0.2, y + h / 2, fs); }
  else text(label, x + w / 2, y + h / 2, fs);
  if (!opts.disabled) buttons.push({ id, x, y, w, h });
}
function panel(x, y, w, h) {
  ctx.fillStyle = "rgba(20,14,48,0.88)"; rr(x, y, w, h, 24); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.15)"; ctx.lineWidth = 2; ctx.stroke();
}

function drawHUD() {
  const u = U();
  text(String(score), W / 2, 46 * u, 52 * u);
  starIcon(26 * u, 30 * u, 13 * u);
  text(String(save.stars + runStars), 46 * u, 31 * u, 22 * u, "#ffe36e", "left");
  text(`BEST ${Math.max(save.best, score)}`, W - 20 * u, 31 * u, 18 * u, "rgba(255,255,255,0.75)", "right");
  // sound toggle (top-right, below best)
  const s = 40 * u, bx = W - s - 14 * u, by = 54 * u;
  ctx.fillStyle = "rgba(255,255,255,0.12)"; rr(bx, by, s, s, 10); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath();
  const cx = bx + s * 0.38, cy = by + s / 2;
  ctx.moveTo(cx - s * 0.18, cy - s * 0.1); ctx.lineTo(cx - s * 0.04, cy - s * 0.1); ctx.lineTo(cx + s * 0.12, cy - s * 0.24);
  ctx.lineTo(cx + s * 0.12, cy + s * 0.24); ctx.lineTo(cx - s * 0.04, cy + s * 0.1); ctx.lineTo(cx - s * 0.18, cy + s * 0.1); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.beginPath();
  if (Audio.muted) { ctx.moveTo(cx + s * 0.22, cy - s * 0.12); ctx.lineTo(cx + s * 0.42, cy + s * 0.12); ctx.moveTo(cx + s * 0.42, cy - s * 0.12); ctx.lineTo(cx + s * 0.22, cy + s * 0.12); }
  else { ctx.arc(cx + s * 0.14, cy, s * 0.2, -0.8, 0.8); }
  ctx.stroke();
  buttons.push({ id: "mute", x: bx, y: by, w: s, h: s });

  if (hintAlpha > 0 && state === "play") {
    ctx.globalAlpha = 0.6 + Math.sin(performance.now() / 250) * 0.4;
    const touch = SDK.deviceType() !== "desktop";
    text(touch ? "TAP to leap to the next planet" : "CLICK or SPACE to leap to the next planet", W / 2, H - 60 * u, 24 * u);
    ctx.globalAlpha = 1;
  }
  if (toast) {
    ctx.globalAlpha = Math.min(1, toast.t * 2);
    text(toast.text, W / 2, 110 * u, 30 * u, "#ffe36e");
    ctx.globalAlpha = 1;
  }
}

function drawGameOver() {
  if (deadTimer < 0.6) return;
  const u = U(), showCont = !continued && score > 0;
  const pw = Math.min(460 * u, W - 30), ph = (showCont ? 420 : 350) * u, px = (W - pw) / 2, py = (H - ph) / 2;
  panel(px, py, pw, ph);
  text("LOST IN SPACE", W / 2, py + 50 * u, 34 * u, "#ff8fb8");
  text(String(score), W / 2, py + 115 * u, 70 * u);
  text(newBest ? "NEW BEST!" : `Best: ${save.best}`, W / 2, py + 165 * u, 22 * u, newBest ? "#ffe36e" : "rgba(255,255,255,0.7)");
  const bw = pw - 70 * u, bh = 56 * u, bx = (W - bw) / 2;
  let y = py + 205 * u;
  if (showCont) {
    const half = (bw - 14 * u) / 2;
    const can = save.stars >= CONFIG.continueCost;
    if (CONFIG.rewardedAds && !rewardedUnavailable) {
      button("contAd", "Continue", bx, y, half, bh, "#7a4dff", { icon: "video" });
      button("contStar", `Continue ${CONFIG.continueCost}`, bx + half + 14 * u, y, half, bh, "#7a4dff", { icon: "star", disabled: !can });
    } else {
      button("contStar", `Continue  (${CONFIG.continueCost})`, bx, y, bw, bh, "#7a4dff", { icon: "star", disabled: !can });
    }
    y += bh + 14 * u;
  }
  button("again", "Play again", bx, y, bw, bh, "#22b573");
  y += bh + 14 * u;
  button("shop", "Skins", bx, y, bw, bh, "#3a6bd6");
}

function drawShop() {
  const u = U(), pw = Math.min(620 * u, W - 20), ph = Math.min(500 * u, H - 20), px = (W - pw) / 2, py = (H - ph) / 2;
  panel(px, py, pw, ph);
  text("SKINS", W / 2, py + 40 * u, 32 * u);
  starIcon(W / 2 - 30 * u, py + 80 * u, 12 * u);
  text(String(save.stars), W / 2 - 12 * u, py + 81 * u, 22 * u, "#ffe36e", "left");
  const cols = 3, cw = (pw - 60 * u) / cols, ch = Math.min(150 * u, (ph - 190 * u) / 2);
  SKINS.forEach((sk, i) => {
    const cx = px + 30 * u + (i % cols) * cw, cy = py + 105 * u + Math.floor(i / cols) * (ch + 8 * u);
    const owned = save.owned.includes(i), sel = save.skin === i;
    ctx.fillStyle = sel ? "rgba(122,77,255,0.5)" : "rgba(255,255,255,0.07)";
    rr(cx + 5, cy, cw - 10, ch, 16); ctx.fill();
    if (sel) { ctx.strokeStyle = "#b9a0ff"; ctx.lineWidth = 3; ctx.stroke(); }
    const ox = cx + cw / 2, oy = cy + ch * 0.36;
    for (let k = 0; k < 6; k++) {
      ctx.globalAlpha = (k + 1) / 7; ctx.fillStyle = sk.trail === "rainbow" ? `hsl(${k * 55},100%,65%)` : sk.trail;
      ctx.beginPath(); ctx.arc(ox - (6 - k) * 9 * u, oy, (3 + k * 1.5) * u, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.fillStyle = sk.core; ctx.beginPath(); ctx.arc(ox + 6 * u, oy, 12 * u, 0, 6.283); ctx.fill();
    text(sk.name, ox, cy + ch * 0.66, 18 * u);
    if (owned) text(sel ? "Equipped" : "Owned", ox, cy + ch * 0.86, 15 * u, "rgba(255,255,255,0.7)", "center", "normal");
    else { starIcon(ox - 18 * u, cy + ch * 0.86, 8 * u); text(String(sk.cost), ox - 6 * u, cy + ch * 0.865, 16 * u, save.stars >= sk.cost ? "#ffe36e" : "#9a8f6a", "left"); }
    buttons.push({ id: "skin" + i, x: cx + 5, y: cy, w: cw - 10, h: ch });
  });
  const bh = 52 * u;
  button("back", "Play", px + pw / 2 - 110 * u, py + ph - bh - 22 * u, 220 * u, bh, "#22b573");
}

function render() {
  buttons = [];
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawBackground();
  // world
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(DPR * S, 0, 0, DPR * S, DPR * (W / 2 + sx), DPR * (-camY * S + sy));
  for (const p of planets) drawPlanet(p);
  for (const s of stars) drawStar(s);
  for (const q of particles) {
    ctx.globalAlpha = Math.max(0, q.life / q.max); ctx.fillStyle = q.col;
    ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (state !== "dead" && state !== "shop") drawPlayer();
  // UI
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (state === "play" || state === "ad") drawHUD();
  if (state === "dead") drawGameOver();
  if (state === "shop") drawShop();
  if (state === "ad") {
    ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillRect(0, 0, W, H);
    text("Loading...", W / 2, H / 2, 26 * U());
  }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const pointer = { x: -1, y: -1 };
function hit(x, y) {
  for (let i = buttons.length - 1; i >= 0; i--) {
    const b = buttons[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
  }
  return null;
}
async function onButton(id) {
  if (id === "mute") { Audio.userMuted = !Audio.userMuted; Audio.apply(); return; }
  if (id === "again" || id === "back") { newRun(); return; }
  if (id === "shop") { state = "shop"; return; }
  if (id === "contStar") {
    if (save.stars >= CONFIG.continueCost) { save.stars -= CONFIG.continueCost; writeSave(); Audio.buy(); continueRun(); }
    return;
  }
  if (id === "contAd") {
    const ok = await runAd("rewarded");
    if (ok) { continueRun(); showToast("Second chance!"); }
    else { rewardedUnavailable = true; showToast("No ad available right now"); }
    return;
  }
  if (id && id.startsWith("skin")) {
    const i = +id.slice(4), sk = SKINS[i];
    if (save.owned.includes(i)) save.skin = i;
    else if (save.stars >= sk.cost) { save.stars -= sk.cost; save.owned.push(i); save.skin = i; Audio.buy(); }
    else return;
    writeSave();
  }
}
function press(x, y) {
  Audio.ensure();
  if (state === "ad") return;
  const id = hit(x, y);
  if (id) { onButton(id); return; }
  if (state === "play") leap();
}
canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); pointer.x = e.clientX; pointer.y = e.clientY; press(e.clientX, e.clientY); });
canvas.addEventListener("pointermove", (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
document.addEventListener("touchend", () => Audio.ensure());   // iOS audio resume
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
    e.preventDefault();          // stop the page from scrolling
    if (e.repeat) return;
    Audio.ensure();
    if (state === "play") leap();
    else if (state === "dead" && deadTimer > 0.8) newRun();
  }
});
window.addEventListener("contextmenu", (e) => e.preventDefault());

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let lastT = 0, acc = 0;
function frame(t) {
  const dt = Math.min(0.1, (t - lastT) / 1000 || 0);
  lastT = t; acc += dt;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  render();
  requestAnimationFrame(frame);
}

async function boot() {
  await SDK.init();
  SDK.loadingStart();
  loadSave();
  const today = new Date().toISOString().slice(0, 10);
  let bonus = false;
  if (save.lastDay && save.lastDay !== today) { save.stars += CONFIG.dailyBonus; bonus = true; }
  save.lastDay = today;
  SDK.onSettings(() => Audio.apply());
  SDK.loadingStop();
  newRun();                 // land players directly in gameplay
  if (bonus) showToast(`Daily bonus +${CONFIG.dailyBonus} stars!`);
  requestAnimationFrame(frame);
}
if (/[?&]debug/.test(location.search)) window.__ol = { get: () => ({ player, planets, score, state }), leap, newRun };
boot();
})();
