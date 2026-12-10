/* Ludo Utsav - a festive Ludo game. All art drawn with canvas, all sound synthesized. */
(() => {
"use strict";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const CONFIG = {
  rewardedAds: false,     // Basic Launch: ads are disabled. Set true for Full Launch.
  midgameAds: true,       // requested when a match ends (natural break)
  firstAdAfterSec: 240,
};
const SAVE_KEY = "ludoutsav_save_v1";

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
        this.sdk.ad.requestAd(type, { adStarted: () => onStart && onStart(), adFinished: () => resolve(true), adError: () => resolve(false) });
      } catch (e) { resolve(false); }
    });
  },
  storage() {
    if (this.ready && this.sdk.data) return this.sdk.data;
    try { localStorage.setItem("__t", "1"); localStorage.removeItem("__t"); return localStorage; } catch (e) { return null; }
  },
};

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------
const Snd = {
  ctx: null, master: null, noise: null, userMuted: false, adMuted: false,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC(); this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.3, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf; this.apply();
    }
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
  },
  get muted() { return this.userMuted || this.adMuted || SDK.muted; },
  apply() { if (this.master) this.master.gain.value = this.muted ? 0 : 0.5; updateMuteIcon(); },
  tone(f, dur, type = "sine", vol = 0.2, slide = 0, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  thud(freq = 900, vol = 0.25, dur = 0.06, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 1.2;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.02);
  },
  roll() { for (let i = 0; i < 7; i++) this.thud(1500 + Math.random() * 1500, 0.35, 0.05, i * 0.07); },
  step(i) { this.tone(520 + i * 40, 0.07, "triangle", 0.14); },
  six() { [784, 1047].forEach((f, i) => this.tone(f, 0.18, "triangle", 0.18, 0, i * 0.08)); },
  out() { this.tone(330, 0.25, "triangle", 0.2, 400); },
  capture() { this.tone(700, 0.4, "sawtooth", 0.12, -550); this.thud(300, 0.4, 0.25); },
  home() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.25, "sine", 0.18, 0, i * 0.08)); },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.3, "triangle", 0.2, 0, i * 0.12)); },
  click() { this.tone(900, 0.05, "square", 0.06); },
  error() { this.tone(200, 0.15, "square", 0.08, -60); },
};

// ---------------------------------------------------------------------------
// Board geometry (15x15 grid). Cells are [row, col].
// ---------------------------------------------------------------------------
const TRACK = [
  [6,1],[6,2],[6,3],[6,4],[6,5],
  [5,6],[4,6],[3,6],[2,6],[1,6],[0,6],
  [0,7],[0,8],
  [1,8],[2,8],[3,8],[4,8],[5,8],
  [6,9],[6,10],[6,11],[6,12],[6,13],[6,14],
  [7,14],[8,14],
  [8,13],[8,12],[8,11],[8,10],[8,9],
  [9,8],[10,8],[11,8],[12,8],[13,8],[14,8],
  [14,7],[14,6],
  [13,6],[12,6],[11,6],[10,6],[9,6],
  [8,5],[8,4],[8,3],[8,2],[8,1],[8,0],
  [7,0],[6,0],
];
const COLORS = ["red", "green", "yellow", "blue"];   // clockwise turn order
const START = { red: 0, green: 13, yellow: 26, blue: 39 };
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const HOMECOL = {
  red: [[7,1],[7,2],[7,3],[7,4],[7,5]], green: [[1,7],[2,7],[3,7],[4,7],[5,7]],
  yellow: [[7,13],[7,12],[7,11],[7,10],[7,9]], blue: [[13,7],[12,7],[11,7],[10,7],[9,7]],
};
// yard spots and home spots as [y, x] in cell units (centres)
const YARD = {
  red: [[2,2],[2,4],[4,2],[4,4]], green: [[2,11],[2,13],[4,11],[4,13]],
  yellow: [[11,11],[11,13],[13,11],[13,13]], blue: [[11,2],[11,4],[13,2],[13,4]],
};
const YARD_ORIGIN = { red: [0, 0], green: [0, 9], yellow: [9, 9], blue: [9, 0] };
const PAL = {
  red:    { main: "#e53935", dark: "#9e1b18", light: "#ff8a80", name: "Red" },
  green:  { main: "#2e9e4f", dark: "#1b6b33", light: "#8be0a4", name: "Green" },
  yellow: { main: "#f6c21c", dark: "#b88a00", light: "#ffe58a", name: "Yellow" },
  blue:   { main: "#1e7fe0", dark: "#11529a", light: "#8cc4ff", name: "Blue" },
};
const HOME_P = 56;   // progress: -1 yard, 0..50 track, 51..55 home column, 56 home

const THEMES = [
  { id: "diwali", name: "Diwali Night", cost: 0, bg: ["#6b1238", "#2a0616"], frame: "#f5c04a", cell: "#fff8ec", line: "#e4cfa8", card: "rgba(40,4,20,.72)", deco: "diwali" },
  { id: "holi", name: "Holi Colours", cost: 300, bg: ["#ff8fc2", "#6a4cff"], frame: "#ffffff", cell: "#ffffff", line: "#e3d8f2", card: "rgba(60,20,90,.6)", deco: "holi" },
  { id: "royal", name: "Royal Palace", cost: 600, bg: ["#183068", "#060d22"], frame: "#d4af37", cell: "#f7f1e1", line: "#d6c597", card: "rgba(6,14,40,.72)", deco: "royal" },
];
const BOT_NAMES = ["Aarav", "Priya", "Rohan", "Ananya", "Vikram", "Kavya", "Arjun", "Meera", "Kabir", "Isha", "Dev", "Sneha", "Neel", "Tara"];

// ---------------------------------------------------------------------------
// Save data
// ---------------------------------------------------------------------------
let save = { coins: 0, wins: 0, games: 0, theme: "diwali", owned: ["diwali"], lastWinDay: "",
  setup: { mode: "cpu", players: 4, level: "smart", quick: false } };
function loadSave() {
  const st = SDK.storage(); if (!st) return;
  try { const d = JSON.parse(st.getItem(SAVE_KEY) || "null"); if (d) save = Object.assign(save, d, { setup: Object.assign(save.setup, d.setup || {}) }); } catch (e) {}
}
function writeSave() { const st = SDK.storage(); if (st) try { st.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }
const theme = () => THEMES.find((t) => t.id === save.theme) || THEMES[0];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let G = null;              // current match
let busy = false;          // animating / waiting
let sessionPlay = 0, adPaused = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function newMatch() {
  const s = save.setup, n = s.players;
  const seats = n === 2 ? ["blue", "green"] : n === 3 ? ["blue", "red", "green"] : ["blue", "red", "green", "yellow"];
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const players = COLORS.filter((c) => seats.includes(c)).map((c) => {
    const human = s.mode === "local" || c === "blue";
    const pn = s.mode === "local" ? `Player ${seats.indexOf(c) + 1}` : human ? "You" : names.pop();
    return { color: c, human, name: pn, tokens: [0, 0, 0, 0].map(() => (s.quick ? 0 : -1)), rank: 0, captures: 0 };
  });
  G = { players, turn: players.findIndex((p) => p.color === "blue"), dice: 1, rolling: 0, phase: "roll", sixes: 0,
    movable: [], nextRank: 1, over: false, flyers: [], hop: null, lastRoll: {}, startT: performance.now() };
  busy = false;
  SDK.gameplayStart();
  startTurn();
}

const cur = () => G.players[G.turn];
const absPos = (color, p) => (START[color] + p) % 52;
function canMove(p, d) { if (p === HOME_P) return false; if (p < 0) return d === 6; return p + d <= HOME_P; }

function startTurn() {
  if (G.over) return;
  G.phase = "roll"; G.movable = [];
  const pl = cur();
  if (pl.human) setStatus(save.setup.mode === "local" ? `${pl.name} (${PAL[pl.color].name}): tap the dice to roll` : "Your turn: tap the dice to roll!");
  else { setStatus(`${pl.name} is rolling...`); botRoll(); }
}

async function botRoll() {
  await sleep(save.setup.level === "easy" ? 650 : 550);
  if (!G.over) roll();
}

async function roll() {
  if (G.phase !== "roll" || busy || adPaused) return;
  busy = true; G.phase = "rolling";
  Snd.roll(); G.rolling = 1;
  await sleep(620);
  G.rolling = 0;
  const pl = cur();
  const d = 1 + Math.floor(Math.random() * 6);
  G.dice = d; G.lastRoll[pl.color] = d;
  if (d === 6) {
    G.sixes++;
    if (G.sixes === 3) { toast("Three 6s in a row! Turn lost."); Snd.error(); await sleep(900); busy = false; return nextTurn(); }
    Snd.six();
  }
  const mv = pl.tokens.map((p, i) => (canMove(p, d) ? i : -1)).filter((i) => i >= 0);
  if (!mv.length) {
    setStatus(pl.human ? `You rolled ${d}. No moves possible.` : `${pl.name} rolled ${d}. No moves.`);
    await sleep(900); busy = false; return nextTurn();
  }
  G.movable = mv; G.phase = "move"; busy = false;
  // one distinct choice -> move automatically (all yard tokens count as one choice)
  const distinct = new Set(mv.map((i) => pl.tokens[i]));
  if (!pl.human) { await sleep(380); if (!G.over) moveToken(botChoose(pl, d, mv)); }
  else if (distinct.size === 1) { await sleep(320); moveToken(mv[0]); }
  else setStatus(save.setup.mode === "local" ? `${pl.name} rolled ${d}: tap a glowing token` : `You rolled ${d}: tap a glowing token to move`);
}

function nextTurn() {
  G.sixes = 0;
  if (G.over) return;
  let i = G.turn;
  for (let k = 0; k < 4; k++) { i = (i + 1) % G.players.length; if (!G.players[i].rank) break; }
  G.turn = i; startTurn();
}

async function moveToken(ti) {
  if (G.phase !== "move" || busy || !G.movable.includes(ti)) return;
  busy = true; G.phase = "anim"; G.movable = [];
  const pl = cur(), d = G.dice;
  let extra = d === 6;
  if (pl.tokens[ti] < 0) {
    pl.tokens[ti] = 0; Snd.out(); G.hop = { color: pl.color, ti, t: performance.now() }; await sleep(260);
  } else {
    for (let k = 0; k < d; k++) {
      pl.tokens[ti]++; Snd.step(k); G.hop = { color: pl.color, ti, t: performance.now() };
      await sleep(150);
    }
  }
  G.hop = null;
  const p = pl.tokens[ti];
  // capture
  if (p <= 50 && !SAFE.has(absPos(pl.color, p))) {
    const a = absPos(pl.color, p);
    for (const op of G.players) {
      if (op === pl) continue;
      op.tokens.forEach((q, qi) => {
        if (q >= 0 && q <= 50 && absPos(op.color, q) === a) {
          const from = tokenXY(op.color, q, qi);
          op.tokens[qi] = -1; pl.captures++;
          G.flyers.push({ color: op.color, ti: qi, from, to: tokenXY(op.color, -1, qi), t: performance.now() });
          extra = true;
          burst(from.x, from.y, PAL[op.color].main, 26);
          floatText(from.x, from.y, "Captured!", "#fff");
        }
      });
    }
    if (extra && d !== 6) { Snd.capture(); toast(pl.human ? "Captured! Roll again" : `${pl.name} captured a token!`); }
    else if (pl.captures && G.flyers.length) Snd.capture();
  }
  if (p === HOME_P) {
    extra = true; Snd.home();
    const xy = tokenXY(pl.color, p, ti); burst(xy.x, xy.y, "#ffd23f", 30);
    if (pl.tokens.every((q) => q === HOME_P)) {
      pl.rank = G.nextRank++;
      toast(pl.human ? (pl.rank === 1 ? "All tokens home! You win!" : `You finished #${pl.rank}!`) : `${pl.name} finished #${pl.rank}`);
      if (pl.human) SDK.happytime();
    }
  }
  await sleep(G.flyers.length ? 450 : 120);
  busy = false;
  if (checkOver()) return;
  if (extra && !pl.rank) { if (d !== 6) G.sixes = 0; startTurn(); }
  else nextTurn();
}

function checkOver() {
  const left = G.players.filter((p) => !p.rank);
  const humansLeft = left.filter((p) => p.human);
  let over = left.length <= 1;
  if (save.setup.mode === "cpu" && !humansLeft.length) over = true;
  if (!over) return false;
  for (const p of left) p.rank = G.nextRank++;   // unfinished get remaining ranks by progress
  left.sort((a, b) => b.tokens.reduce((s, x) => s + x, 0) - a.tokens.reduce((s, x) => s + x, 0)).forEach((p, i) => p.rank = G.nextRank - left.length + i);
  G.over = true; G.phase = "over";
  SDK.gameplayStop();
  setTimeout(endMatch, 900);
  return true;
}

// ---------------------------------------------------------------------------
// Bot AI
// ---------------------------------------------------------------------------
function threatAt(color, a) {
  // how many opponent tokens could land on absolute cell a next turn
  let n = 0;
  for (const op of G.players) {
    if (op.color === color || op.rank) continue;
    for (const q of op.tokens) {
      if (q < 0) { if (absPos(op.color, 0) === a) n += 0.5; continue; }
      if (q > 50) continue;
      const b = absPos(op.color, q), dist = (a - b + 52) % 52;
      if (dist >= 1 && dist <= 6 && q + dist <= 50) n++;
    }
  }
  return n;
}
function botChoose(pl, d, mv) {
  const easy = save.setup.level === "easy";
  let best = mv[0], bestScore = -1e9;
  for (const ti of mv) {
    const p = pl.tokens[ti], np = p < 0 ? 0 : p + d;
    let s = np * 0.3;
    if (np === HOME_P) s += 120;
    if (p < 0) s += 70;
    if (np >= 51 && np < HOME_P) s += 35;
    if (np <= 50) {
      const a = absPos(pl.color, np), safe = SAFE.has(a);
      if (!safe) for (const op of G.players) if (op !== pl) for (const q of op.tokens) if (q >= 0 && q <= 50 && absPos(op.color, q) === a) s += 90 + q;
      if (safe) s += 25;
      else s -= 45 * threatAt(pl.color, a);
    }
    if (p >= 0 && p <= 50 && !SAFE.has(absPos(pl.color, p))) s += 30 * threatAt(pl.color, absPos(pl.color, p)) * (p / 50 + 0.5);
    if (easy) s += Math.random() * 120;
    if (s > bestScore) { bestScore = s; best = ti; }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Canvas & layout
// ---------------------------------------------------------------------------
const cv = $("cv"), ctx = cv.getContext("2d");
let VW = 0, VH = 0, DPR = 1, B = 0, bx = 0, by = 0, cs = 0, cardW = 0, cardH = 0, cards = {};
let boardCache = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = window.innerWidth; VH = window.innerHeight;
  cv.width = Math.round(VW * DPR); cv.height = Math.round(VH * DPR);
  const top = 56, m = 10, aw = VW - 2 * m, ah = VH - top - m;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  if (aw / ah > 1.25) {
    cardW = clamp(aw * 0.19, 140, 230); cardH = clamp(ah * 0.2, 74, 112);
    B = Math.floor(Math.min(ah, aw - 2 * cardW - 2 * m));
    bx = Math.round((VW - B) / 2); by = Math.round(top + (ah - B) / 2);
    cards = { red: [bx - m - cardW, by], green: [bx + B + m, by], yellow: [bx + B + m, by + B - cardH], blue: [bx - m - cardW, by + B - cardH] };
  } else {
    cardH = clamp(ah * 0.12, 62, 96); cardW = clamp(aw * 0.47, 130, 260);
    B = Math.floor(Math.min(aw, ah - 2 * cardH - 2 * m));
    bx = Math.round((VW - B) / 2); by = Math.round(top + (ah - B) / 2);
    cards = { red: [bx, by - m - cardH], green: [bx + B - cardW, by - m - cardH], blue: [bx, by + B + m], yellow: [bx + B - cardW, by + B + m] };
  }
  cs = B / 15;
  boardCache = null;
}
window.addEventListener("resize", resize);

// cell-unit point -> screen
const sx = (x) => bx + x * cs, sy = (y) => by + y * cs;
function tokenXY(color, p, ti) {
  if (p < 0) { const [y, x] = YARD[color][ti]; return { x, y }; }
  if (p <= 50) { const [r, c] = TRACK[absPos(color, p)]; return { x: c + 0.5, y: r + 0.5 }; }
  if (p < HOME_P) { const [r, c] = HOMECOL[color][p - 51]; return { x: c + 0.5, y: r + 0.5 }; }
  const o = (ti - 1.5) * 0.4;
  return { red: { x: 6.5, y: 7.5 + o }, green: { x: 7.5 + o, y: 6.5 }, yellow: { x: 8.5, y: 7.5 + o }, blue: { x: 7.5 + o, y: 8.5 } }[color];
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------
function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
function drawDiya(g, x, y, s, white) {
  g.save(); g.translate(x, y); g.scale(s, s);
  const fl = g.createRadialGradient(0, -8, 1, 0, -8, 14); fl.addColorStop(0, "rgba(255,220,120,.9)"); fl.addColorStop(1, "rgba(255,160,40,0)");
  g.fillStyle = fl; g.beginPath(); g.arc(0, -8, 14, 0, 7); g.fill();
  g.fillStyle = "#ffcf3a"; g.beginPath(); g.moveTo(0, -18); g.quadraticCurveTo(6, -8, 0, -3); g.quadraticCurveTo(-6, -8, 0, -18); g.fill();
  g.fillStyle = "#fff6c8"; g.beginPath(); g.moveTo(0, -12); g.quadraticCurveTo(2.5, -7, 0, -4); g.quadraticCurveTo(-2.5, -7, 0, -12); g.fill();
  g.fillStyle = white ? "#fff" : "#c1502e"; g.beginPath(); g.moveTo(-12, -2); g.quadraticCurveTo(0, 14, 12, -2); g.closePath(); g.fill();
  g.fillStyle = white ? "rgba(0,0,0,.15)" : "#8a3418"; g.fillRect(-12, -3, 24, 2.5);
  g.restore();
}
function drawRangoli(g, x, y, r, c1, c2) {
  g.save(); g.translate(x, y);
  for (let ring = 0; ring < 3; ring++) {
    const n = 8 + ring * 4, rad = r * (0.35 + ring * 0.25);
    for (let k = 0; k < n; k++) {
      g.save(); g.rotate((k / n) * Math.PI * 2 + ring * 0.2);
      g.fillStyle = ring % 2 ? c2 : c1; g.globalAlpha = 0.55;
      g.beginPath(); g.ellipse(0, -rad, r * 0.07 + ring * r * 0.015, r * 0.16, 0, 0, 7); g.fill(); g.restore();
    }
  }
  g.globalAlpha = 0.7; g.fillStyle = c1; g.beginPath(); g.arc(0, 0, r * 0.18, 0, 7); g.fill();
  g.restore(); g.globalAlpha = 1;
}
function drawStar(g, x, y, r, col) {
  g.fillStyle = col; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  g.closePath(); g.fill();
}

function renderBoard() {
  const th = theme(), c = document.createElement("canvas");
  c.width = Math.round(B * DPR); c.height = Math.round(B * DPR);
  const g = c.getContext("2d"); g.scale(DPR, DPR);
  const S = cs;
  g.fillStyle = th.cell; g.fillRect(0, 0, B, B);
  // yards
  for (const col of COLORS) {
    const [r0, c0] = YARD_ORIGIN[col], P = PAL[col];
    g.fillStyle = P.main; g.fillRect(c0 * S, r0 * S, 6 * S, 6 * S);
    g.fillStyle = "rgba(0,0,0,.12)"; g.fillRect(c0 * S, r0 * S + 5.8 * S, 6 * S, 0.2 * S);
    g.fillStyle = th.cell; rr(g, (c0 + 0.8) * S, (r0 + 0.8) * S, 4.4 * S, 4.4 * S, S * 0.6); g.fill();
    drawRangoli(g, (c0 + 3) * S, (r0 + 3) * S, 2.1 * S, P.light, "#ffb43a");
    for (const [y, x] of YARD[col]) {
      g.fillStyle = P.main; g.globalAlpha = 0.18; g.beginPath(); g.arc(x * S, y * S, S * 0.62, 0, 7); g.fill(); g.globalAlpha = 1;
      g.strokeStyle = P.main; g.lineWidth = S * 0.08; g.beginPath(); g.arc(x * S, y * S, S * 0.62, 0, 7); g.stroke();
    }
  }
  // track and home columns
  const cellRect = (r, cc, fill) => { g.fillStyle = fill; g.fillRect(cc * S, r * S, S, S); };
  TRACK.forEach(([r, cc], i) => {
    let fill = th.cell;
    for (const col of COLORS) if (START[col] === i) fill = PAL[col].main;
    cellRect(r, cc, fill);
  });
  for (const col of COLORS) for (const [r, cc] of HOMECOL[col]) cellRect(r, cc, PAL[col].main);
  // grid lines
  g.strokeStyle = th.line; g.lineWidth = Math.max(1, S * 0.04);
  const all = TRACK.concat(...COLORS.map((cl) => HOMECOL[cl]));
  for (const [r, cc] of all) g.strokeRect(cc * S, r * S, S, S);
  // safe squares: diyas
  for (const i of SAFE) {
    const [r, cc] = TRACK[i], isStart = COLORS.some((cl) => START[cl] === i);
    drawDiya(g, (cc + 0.5) * S, (r + 0.62) * S, S / 30, isStart);
  }
  // entry arrows into home columns
  const arrows = { red: [7, 0, 0], green: [0, 7, Math.PI / 2], yellow: [7, 14, Math.PI], blue: [14, 7, -Math.PI / 2] };
  for (const col of COLORS) {
    const [r, cc, a] = arrows[col];
    g.save(); g.translate((cc + 0.5) * S, (r + 0.5) * S); g.rotate(a); g.fillStyle = PAL[col].main;
    g.beginPath(); g.moveTo(S * 0.32, 0); g.lineTo(-S * 0.18, -S * 0.26); g.lineTo(-S * 0.18, S * 0.26); g.fill(); g.restore();
  }
  // centre: four triangles + lotus
  const cx = 7.5 * S, cy = 7.5 * S, x0 = 6 * S, x1 = 9 * S;
  const tri = (col, pts) => { g.fillStyle = PAL[col].main; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
  tri("red", [[x0, x0], [x0, x1], [cx, cy]]); tri("green", [[x0, x0], [x1, x0], [cx, cy]]);
  tri("yellow", [[x1, x0], [x1, x1], [cx, cy]]); tri("blue", [[x0, x1], [x1, x1], [cx, cy]]);
  g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, x0); g.lineTo(x1, x1); g.moveTo(x1, x0); g.lineTo(x0, x1); g.stroke();
  g.save(); g.translate(cx, cy);
  for (let k = 0; k < 8; k++) { g.save(); g.rotate((k * Math.PI) / 4); g.fillStyle = k % 2 ? "#ffd6e6" : "#fff"; g.beginPath(); g.ellipse(0, -S * 0.42, S * 0.2, S * 0.42, 0, 0, 7); g.fill(); g.restore(); }
  g.fillStyle = "#ffc21f"; g.beginPath(); g.arc(0, 0, S * 0.3, 0, 7); g.fill(); g.restore();
  // outer line
  g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = 2; g.strokeRect(1, 1, B - 2, B - 2);
  return c;
}

function drawBackground(t) {
  const th = theme();
  const gr = ctx.createRadialGradient(VW / 2, VH * 0.45, 50, VW / 2, VH / 2, Math.max(VW, VH) * 0.75);
  gr.addColorStop(0, th.bg[0]); gr.addColorStop(1, th.bg[1]);
  ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
  if (th.deco === "diwali") {
    // faint mandalas
    ctx.globalAlpha = 0.08;
    for (const [x, y] of [[0, VH], [VW, 0], [VW, VH], [0, 60]]) drawRangoli(ctx, x, y, Math.min(VW, VH) * 0.35, "#ffd27a", "#ff9a3c");
    ctx.globalAlpha = 1;
    // marigold garland
    const n = Math.ceil(VW / 22) + 2;
    for (let i = 0; i < n; i++) {
      const x = i * 22, y = 6 + Math.sin(i * 0.5) * 3 + Math.abs(Math.sin((i / n) * Math.PI * 3)) * 10;
      ctx.fillStyle = i % 3 === 2 ? "#3f9b3f" : i % 2 ? "#ffb21f" : "#ff7a1f";
      ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fill();
    }
    // twinkles
    for (let i = 0; i < 24; i++) {
      const x = (i * 97.3) % VW, y = 70 + ((i * 53.7) % (VH - 80)), a = 0.3 + 0.3 * Math.sin(t * 2 + i);
      ctx.fillStyle = `rgba(255,220,140,${a})`; ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 7); ctx.fill();
    }
  } else if (th.deco === "holi") {
    const cols = ["#ff3d7f", "#ffd23f", "#2fd185", "#3db8ff", "#b46bff"];
    for (let i = 0; i < 14; i++) {
      const x = (i * 137.5) % VW, y = (i * 91.3) % VH, r = 40 + (i * 23) % 70;
      ctx.globalAlpha = 0.18; ctx.fillStyle = cols[i % cols.length]; ctx.beginPath();
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, d = r * (0.7 + ((i * k) % 5) * 0.08); ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.strokeStyle = "rgba(212,175,55,.12)"; ctx.lineWidth = 2;
    for (let x = -40; x < VW + 80; x += 80) { ctx.beginPath(); ctx.moveTo(x, VH); ctx.lineTo(x, VH * 0.55); ctx.arc(x + 40, VH * 0.55, 40, Math.PI, 0); ctx.lineTo(x + 80, VH); ctx.stroke(); }
    for (let i = 0; i < 30; i++) { ctx.fillStyle = `rgba(255,240,200,${0.2 + 0.2 * Math.sin(t + i)})`; ctx.fillRect((i * 71) % VW, (i * 37) % (VH * 0.5), 2, 2); }
  }
}

function drawToken(color, x, y, scale, lift) {
  const P = PAL[color], r = cs * 0.36 * scale, X = sx(x), Y = sy(y) - lift;
  ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(X, sy(y) + r * 0.55, r * 0.85, r * 0.35, 0, 0, 7); ctx.fill();
  // pawn: base + head
  ctx.fillStyle = P.dark; ctx.beginPath(); ctx.ellipse(X, Y + r * 0.45, r * 0.95, r * 0.45, 0, 0, 7); ctx.fill();
  const gr = ctx.createRadialGradient(X - r * 0.3, Y - r * 0.4, r * 0.1, X, Y, r * 1.1);
  gr.addColorStop(0, P.light); gr.addColorStop(0.6, P.main); gr.addColorStop(1, P.dark);
  ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(X - r * 0.85, Y + r * 0.4); ctx.quadraticCurveTo(X - r * 0.4, Y - r * 0.1, X - r * 0.35, Y - r * 0.5);
  ctx.lineTo(X + r * 0.35, Y - r * 0.5); ctx.quadraticCurveTo(X + r * 0.4, Y - r * 0.1, X + r * 0.85, Y + r * 0.4); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(X, Y - r * 0.62, r * 0.48, 0, 7); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, r * 0.12);
  ctx.beginPath(); ctx.arc(X, Y - r * 0.62, r * 0.48, 0, 7); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.beginPath(); ctx.arc(X - r * 0.17, Y - r * 0.8, r * 0.14, 0, 7); ctx.fill();
}

function drawDie(x, y, s, v, rolling, t, glow) {
  ctx.save(); ctx.translate(x, y);
  if (rolling) { ctx.rotate(Math.sin(t * 40) * 0.35); v = 1 + Math.floor((t * 18) % 6); }
  if (glow) { ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 12 + Math.sin(t * 6) * 8; }
  ctx.fillStyle = "#fffdf6"; rr(ctx, -s / 2, -s / 2, s, s, s * 0.2); ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(0,0,0,.08)"; rr(ctx, -s / 2, s * 0.28, s, s * 0.22, s * 0.15); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.15)"; ctx.lineWidth = 1.5; rr(ctx, -s / 2, -s / 2, s, s, s * 0.2); ctx.stroke();
  const pip = (px, py) => { ctx.beginPath(); ctx.arc(px * s * 0.27, py * s * 0.27, s * 0.09, 0, 7); ctx.fill(); };
  ctx.fillStyle = v === 1 ? "#e53935" : "#2a1020";
  const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[v];
  P.forEach(([a, b]) => pip(a, b));
  ctx.restore();
}

function drawCards(t) {
  const th = theme();
  for (const pl of G.players) {
    const [x, y] = cards[pl.color], P = PAL[pl.color], active = G.players[G.turn] === pl && !G.over;
    ctx.fillStyle = th.card; rr(ctx, x, y, cardW, cardH, 16); ctx.fill();
    ctx.lineWidth = active ? 4 : 2; ctx.strokeStyle = active ? P.main : "rgba(255,255,255,.15)";
    if (active) { ctx.shadowColor = P.main; ctx.shadowBlur = 16 + Math.sin(t * 5) * 6; }
    rr(ctx, x, y, cardW, cardH, 16); ctx.stroke(); ctx.shadowBlur = 0;
    // avatar
    const narrow = cardW < 200, ar = Math.min(cardH * (narrow ? 0.22 : 0.3), 26), ax = x + (narrow ? 8 : 12) + ar, ay = y + cardH / 2;
    ctx.fillStyle = P.main; ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 7); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(ax - ar * 0.32, ay - ar * 0.15, ar * 0.12, 0, 7); ctx.arc(ax + ar * 0.32, ay - ar * 0.15, ar * 0.12, 0, 7); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(ax, ay + ar * 0.05, ar * 0.42, 0.35, Math.PI - 0.35); ctx.stroke();
    if (pl.rank) { ctx.fillStyle = "#ffd23f"; ctx.font = `900 ${ar}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(["", "1st", "2nd", "3rd", "4th"][pl.rank], ax, ay - ar - 4); }
    // name + home count
    const tx = ax + ar + (narrow ? 7 : 10), dieS = narrow ? Math.min(cardH * 0.5, 42) : Math.min(cardH * 0.62, 56);
    const maxW = cardW - (tx - x) - dieS - (narrow ? 10 : 18);
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
    ctx.font = `bold ${narrow ? 13 : Math.min(17, cardH * 0.2)}px "Trebuchet MS", sans-serif`;
    let nm = pl.name; while (ctx.measureText(nm).width > maxW && nm.length > 2) nm = nm.slice(0, -1);
    ctx.fillText(nm, tx, ay - cardH * 0.14);
    const home = pl.tokens.filter((q) => q === HOME_P).length;
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = k < home ? P.main : "rgba(255,255,255,.18)";
      ctx.beginPath(); ctx.arc(tx + 6 + k * (narrow ? 12 : 15), ay + cardH * 0.17, narrow ? 4.5 : 5.5, 0, 7); ctx.fill();
      if (k < home) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.stroke(); }
    }
    // dice
    const dx = x + cardW - dieS / 2 - (narrow ? 8 : 12), dy = y + cardH / 2;
    if (active) {
      const waiting = pl.human && G.phase === "roll";
      drawDie(dx, dy, dieS, G.dice, G.rolling, t, waiting);
      if (waiting) { ctx.fillStyle = "#ffe2a0"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center"; ctx.fillText("TAP", dx, y + cardH - 7); }
    } else if (G.lastRoll[pl.color]) { ctx.globalAlpha = 0.35; drawDie(dx, dy, dieS * 0.7, G.lastRoll[pl.color], 0, t, false); ctx.globalAlpha = 1; }
  }
}

// particles / floating text (cell units)
let parts = [], floats = [];
function burst(x, y, col, n) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 5; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, life: 0.8, col }); } }
function floatText(x, y, text, col) { floats.push({ x, y, text, col, life: 1.2 }); }


// Cover-art mode (only with ?cover in the URL): renders store thumbnails from the game's own art.
const COVER = /[?&]cover/.test(location.search);
function drawCover(t) {
  drawBackground(t);
  const land = VW > VH * 1.2;
  const sq = !land && VW > VH * 0.85;
  B = land ? VH * 0.9 : sq ? VH * 0.6 : Math.min(VW * 0.92, VH * 0.6); cs = B / 15;
  if (!boardCache) boardCache = renderBoard();
  const cx = land ? VW * 0.67 : sq ? VW * 0.56 : VW / 2, cy = land ? VH * 0.53 : sq ? VH * 0.64 : VH * 0.63;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.08);
  const fw = cs * 0.35; ctx.fillStyle = theme().frame; ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 40;
  rr(ctx, -B / 2 - fw, -B / 2 - fw, B + 2 * fw, B + 2 * fw, fw * 1.4); ctx.fill(); ctx.shadowBlur = 0;
  ctx.drawImage(boardCache, -B / 2, -B / 2, B, B);
  bx = -B / 2; by = -B / 2;
  const toks = { red: [3, 56, -1, -1], green: [16, 9, -1, 56], yellow: [29, 31, -1, -1], blue: [44, 53, 0, -1] };
  for (const c of COLORS) toks[c].forEach((p, i) => { const xy = tokenXY(c, p, i); drawToken(c, xy.x, xy.y, p === HOME_P ? 0.6 : 1.15, 0); });
  ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 4; ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 16;
  const hx = tokenXY("blue", 44, 0); ctx.beginPath(); ctx.arc(sx(hx.x), sy(hx.y), cs * 0.55, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.restore();
  const m = Math.min(VW, VH);
  drawDie(land ? VW * 0.3 : sq ? VW * 0.13 : VW * 0.2, land ? VH * 0.74 : sq ? VH * 0.5 : VH * 0.3, m * (land ? 0.2 : sq ? 0.15 : 0.17), 6, 0, 0.6, true);
  // title
  const fs = m * (land ? 0.19 : sq ? 0.13 : 0.17), tx = land ? VW * 0.2 : VW / 2;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  [["LUDO", land ? VH * 0.22 : VH * 0.08, fs, ["#fff6d6", "#ffd27a"]], ["UTSAV", land ? VH * 0.22 + fs * 0.95 : VH * 0.08 + fs * 0.9, fs * 0.95, ["#ffd23f", "#ff7a1f"]]]
    .forEach(([txt, y, size, cols]) => {
      ctx.font = `900 ${size}px "Trebuchet MS", "Arial Black", sans-serif`;
      ctx.lineWidth = size * 0.16; ctx.strokeStyle = "#3a0820"; ctx.strokeText(txt, land ? tx : tx + (txt === "UTSAV" ? m * 0.12 : -m * 0.12) * 0, y);
      const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2); g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
      ctx.fillStyle = g; ctx.fillText(txt, tx, y);
    });
  if (land) for (let i = 0; i < 5; i++) drawDiya(ctx, (land ? VW * 0.06 : VW * 0.1) + i * m * 0.09, VH - m * 0.06, m / 260, false);
}

let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const t = now / 1000;
  if (G && !G.over && !adPaused) sessionPlay += dt;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (COVER) { drawCover(t); return; }
  drawBackground(t);
  if (G) {
    if (!boardCache) boardCache = renderBoard();
    // frame
    const th = theme(), fw = Math.max(6, cs * 0.35);
    ctx.fillStyle = th.frame; ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 24;
    rr(ctx, bx - fw, by - fw, B + fw * 2, B + fw * 2, fw * 1.4); ctx.fill(); ctx.shadowBlur = 0;
    ctx.drawImage(boardCache, bx, by, B, B);
    drawCards(t);
    // tokens (group by cell for stacking)
    const groups = new Map(), list = [];
    G.players.forEach((pl) => pl.tokens.forEach((p, ti) => {
      if (G.flyers.some((f) => f.color === pl.color && f.ti === ti)) return;
      const xy = tokenXY(pl.color, p, ti), key = p < 0 || p === HOME_P ? `${pl.color}${ti}${p}` : `${xy.x},${xy.y}`;
      if (!groups.has(key)) groups.set(key, []);
      const item = { pl, ti, p, xy }; groups.get(key).push(item); list.push(item);
    }));
    const pl = G.players[G.turn];
    for (const [, gtoks] of groups) {
      gtoks.forEach((it, k) => {
        const n = gtoks.length, off = n > 1 ? (k - (n - 1) / 2) * 0.22 : 0, sc = it.p === HOME_P ? 0.6 : n > 1 ? 0.8 : 1;
        let lift = 0;
        const movable = G.phase === "move" && it.pl === pl && G.movable.includes(it.ti) && pl.human;
        if (G.hop && G.hop.color === it.pl.color && G.hop.ti === it.ti) lift = Math.sin(Math.min(1, (performance.now() - G.hop.t) / 150) * Math.PI) * cs * 0.35;
        if (movable) {
          lift = Math.abs(Math.sin(t * 6)) * cs * 0.12;
          ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 3; ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 12;
          ctx.beginPath(); ctx.arc(sx(it.xy.x + off), sy(it.xy.y), cs * 0.46, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
        }
        it.draw = { x: it.xy.x + off, y: it.xy.y, sc, lift };
      });
    }
    // draw in y order; current player's tokens on top
    list.sort((a, b) => (a.pl === pl) - (b.pl === pl) || a.draw.y - b.draw.y);
    for (const it of list) drawToken(it.pl.color, it.draw.x, it.draw.y, it.draw.sc, it.draw.lift);
    // captured tokens flying home
    G.flyers = G.flyers.filter((f) => {
      const k = Math.min(1, (now - f.t) / 450), e = k * k * (3 - 2 * k);
      drawToken(f.color, f.from.x + (f.to.x - f.from.x) * e, f.from.y + (f.to.y - f.from.y) * e, 1, Math.sin(k * Math.PI) * cs * 1.2);
      return k < 1;
    });
    // particles
    parts = parts.filter((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 9 * dt; p.life -= dt; ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.col; ctx.fillRect(sx(p.x) - 3, sy(p.y) - 3, 6, 6); return p.life > 0; });
    ctx.globalAlpha = 1; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    floats = floats.filter((f) => { f.y -= dt * 1.2; f.life -= dt; ctx.globalAlpha = Math.min(1, f.life * 2); ctx.font = `900 ${Math.max(16, cs * 0.55)}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillText(f.text, sx(f.x) + 2, sy(f.y) + 2); ctx.fillStyle = f.col; ctx.fillText(f.text, sx(f.x), sy(f.y)); return f.life > 0; });
    ctx.globalAlpha = 1;
    // confetti on win
    if (G.over && G.confetti) drawConfetti(dt);
  }
  requestAnimationFrame(frame);
}
let confetti = [];
function drawConfetti(dt) {
  if (!confetti.length) for (let i = 0; i < 140; i++) confetti.push({ x: Math.random() * VW, y: -Math.random() * VH, vy: 120 + Math.random() * 160, r: Math.random() * 6, c: ["#ff3d7f", "#ffd23f", "#2fd185", "#3db8ff", "#ff8a1f"][i % 5] });
  for (const c of confetti) { c.y += c.vy * dt; c.r += dt * 4; if (c.y > VH) c.y = -10; ctx.fillStyle = c.c; ctx.save(); ctx.translate(c.x + Math.sin(c.r) * 10, c.y); ctx.rotate(c.r); ctx.fillRect(-4, -2, 8, 4); ctx.restore(); }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
cv.addEventListener("pointerdown", (e) => {
  e.preventDefault(); Snd.ensure();
  if (!G || G.over || busy || isModal()) return;
  const pl = cur(); if (!pl.human) return;
  const x = e.clientX, y = e.clientY;
  if (G.phase === "roll") {
    const [cx, cy] = cards[pl.color];
    const onCard = x >= cx && x <= cx + cardW && y >= cy && y <= cy + cardH;
    const onBoard = x >= bx && x <= bx + B && y >= by && y <= by + B;
    if (onCard || onBoard) roll();
    return;
  }
  if (G.phase === "move") {
    let best = -1, bd = 1e9;
    for (const ti of G.movable) {
      const xy = tokenXY(pl.color, pl.tokens[ti], ti), d = Math.hypot(sx(xy.x) - x, sy(xy.y) - y);
      if (d < bd) { bd = d; best = ti; }
    }
    if (best >= 0 && bd < cs * 0.9) moveToken(best);
  }
});
window.addEventListener("keydown", (e) => {
  if (!G || isModal()) return;
  const pl = cur(); if (!pl.human || busy) return;
  if ((e.code === "Space" || e.code === "Enter") && G.phase === "roll") { e.preventDefault(); Snd.ensure(); roll(); }
  const n = parseInt(e.key, 10);
  if (G.phase === "move" && n >= 1 && n <= 4 && G.movable.includes(n - 1)) moveToken(n - 1);
});
window.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("touchend", () => Snd.ensure());

// ---------------------------------------------------------------------------
// UI: status, toast, modals
// ---------------------------------------------------------------------------
function setStatus(s) { $("status").textContent = s; }
let toastT = 0;
function toast(s) { const el = $("toast"); el.textContent = s; el.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), 1900); }
function updateMuteIcon() {
  const b = $("muteBtn"); if (!b) return; const on = !Snd.muted;
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="#fff"><path d="M3 9h4l5-4v14l-5-4H3z"/>${on
    ? '<path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>'
    : '<path d="M16 9l6 6M22 9l-6 6" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'}</svg>`;
}
function updateCoins() { $("coins").textContent = save.coins; }
const isModal = () => !$("modal").classList.contains("hidden");
function openModal(html) { $("card").innerHTML = html; $("modal").classList.remove("hidden"); }
function closeModal() { $("modal").classList.add("hidden"); }

function seg(name, opts, val) {
  return `<div class="seg" data-name="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(val) ? "on" : ""}">${l}</button>`).join("")}</div>`;
}
function showSetup(first) {
  const s = save.setup;
  openModal(`<h1>Ludo <span>Utsav</span></h1>
    <div class="sub">Race your 4 tokens home. Roll a 6 to start!</div>
    <div class="opt-label">PLAY AGAINST</div>${seg("mode", [["cpu", "Computer"], ["local", "Friends (same device)"]], s.mode)}
    <div class="opt-label">PLAYERS</div>${seg("players", [[2, "2"], [3, "3"], [4, "4"]], s.players)}
    <div id="lvlWrap"><div class="opt-label">COMPUTER LEVEL</div>${seg("level", [["easy", "Easy"], ["smart", "Smart"]], s.level)}</div>
    <div class="toggle" id="quickT"><div>Quick game<small>Tokens start on the board, no 6 needed</small></div><div class="sw ${s.quick ? "on" : ""}"></div></div>
    <button class="big-btn" id="playBtn">▶ PLAY</button>
    <div class="row-btns"><button class="alt" id="rulesBtn">How to play</button><button id="themeBtn">Board themes</button></div>`);
  const sync = () => { $("lvlWrap").classList.toggle("hidden", save.setup.mode !== "cpu"); };
  document.querySelectorAll("#card .seg").forEach((sg) => sg.querySelectorAll("button").forEach((b) => b.onclick = () => {
    Snd.ensure(); Snd.click();
    sg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    const name = sg.dataset.name; save.setup[name] = name === "players" ? +b.dataset.v : b.dataset.v; sync(); writeSave();
  }));
  $("quickT").onclick = () => { Snd.click(); save.setup.quick = !save.setup.quick; $("quickT").querySelector(".sw").classList.toggle("on", save.setup.quick); writeSave(); };
  $("playBtn").onclick = () => { Snd.ensure(); Snd.click(); closeModal(); confetti = []; newMatch(); };
  $("rulesBtn").onclick = () => showRules(() => showSetup());
  $("themeBtn").onclick = () => showThemes(() => showSetup());
  sync();
}
function showRules(back) {
  openModal(`<h2>How to play</h2><ul class="rules">
    <li>Tap the <b>dice</b> to roll. Tap a <b>glowing token</b> to move it.</li>
    <li>Roll a <b>6</b> to bring a token out of your yard.</li>
    <li>A <b>6</b> gives you another roll. Three 6s in a row lose your turn.</li>
    <li>Land on an opponent's token to <b>capture</b> it: it goes back to their yard and you roll again.</li>
    <li>Squares with a <b>diya lamp</b> are safe: no captures there.</li>
    <li>Go around the board, up your coloured path, and into the centre. You need the exact number to finish.</li>
    <li>Get all <b>4 tokens home</b> first to win!</li></ul>
    <button class="big-btn" id="okBtn">Got it</button>`);
  $("okBtn").onclick = () => { Snd.click(); back ? back() : closeModal(); };
}
function showThemes(back) {
  openModal(`<h2>Board themes</h2><div class="sub">Earn coins by playing. Wins give the most!</div>
    <div class="themes">${THEMES.map((t) => {
      const own = save.owned.includes(t.id), sel = save.theme === t.id;
      return `<button class="theme ${sel ? "sel" : ""}" data-id="${t.id}"><div class="sw8" style="background:radial-gradient(circle,${t.bg[0]},${t.bg[1]});border:3px solid ${t.frame}"></div>${t.name}
        <div class="cost">${sel ? "Selected" : own ? "Owned" : `<i class="coin"></i>${t.cost}`}</div></button>`;
    }).join("")}</div><button class="big-btn" id="okBtn">Done</button>`);
  document.querySelectorAll("#card .theme").forEach((b) => b.onclick = () => {
    const t = THEMES.find((x) => x.id === b.dataset.id);
    if (!save.owned.includes(t.id)) {
      if (save.coins < t.cost) { Snd.error(); toast(`Need ${t.cost - save.coins} more coins`); return; }
      save.coins -= t.cost; save.owned.push(t.id); Snd.home();
    } else Snd.click();
    save.theme = t.id; boardCache = null; writeSave(); updateCoins(); showThemes(back);
  });
  $("okBtn").onclick = () => { Snd.click(); back ? back() : closeModal(); };
}
function showMenu() {
  if (!G || G.over) return;
  SDK.gameplayStop();
  openModal(`<h2>Paused</h2>
    <button class="big-btn" id="resBtn">▶ Resume</button>
    <div class="row-btns"><button id="newBtn">New game</button><button class="alt" id="rulesBtn">How to play</button></div>
    <div class="row-btns"><button id="themeBtn">Board themes</button></div>`);
  const resume = () => { closeModal(); SDK.gameplayStart(); };
  $("resBtn").onclick = () => { Snd.click(); resume(); };
  $("newBtn").onclick = () => { Snd.click(); G.over = true; showSetup(); };
  $("rulesBtn").onclick = () => showRules(showMenu);
  $("themeBtn").onclick = () => showThemes(showMenu);
}

async function endMatch() {
  const me = save.setup.mode === "cpu" ? G.players.find((p) => p.human) : null;
  const ranked = G.players.slice().sort((a, b) => a.rank - b.rank);
  let reward = 0, note = "";
  if (me) {
    const n = G.players.length;
    reward = me.rank === 1 ? (n === 2 ? 60 : n === 3 ? 80 : 100) : me.rank === 2 && n > 2 ? 40 : 15;
    reward += me.captures * 10;
    if (me.rank === 1) {
      save.wins++; G.confetti = true; Snd.win(); SDK.happytime();
      if (save.lastWinDay !== today()) { save.lastWinDay = today(); reward += 100; note = "Includes +100 first win of the day!"; }
    }
  } else { G.confetti = true; Snd.win(); reward = 20; }
  save.games++; save.coins += reward; writeSave(); updateCoins();
  setStatus(me ? (me.rank === 1 ? "You won!" : `You finished #${me.rank}`) : `${ranked[0].name} wins!`);
  // natural break: request a midgame ad before showing results
  if (CONFIG.midgameAds && sessionPlay > CONFIG.firstAdAfterSec) {
    adPaused = true;
    await SDK.requestAd("midgame", () => { Snd.adMuted = true; Snd.apply(); });
    Snd.adMuted = false; Snd.apply(); adPaused = false;
  }
  const title = me ? (me.rank === 1 ? "You won! 🎉" : `You finished #${me.rank}`) : `${ranked[0].name} wins!`;
  openModal(`<h2>${title.replace(" 🎉", "")}</h2>
    <div class="ranks">${ranked.map((p) => `<div class="rank"><span class="pos">${["", "1st", "2nd", "3rd", "4th"][p.rank]}</span>
      <span class="dot" style="background:${PAL[p.color].main}"></span><span class="nm">${p.name}</span><span>${p.tokens.filter((q) => q === HOME_P).length}/4 home</span></div>`).join("")}</div>
    <div class="reward"><i class="coin"></i>+${reward}</div><div class="reward-note">${note || (me ? `Wins: ${save.wins}` : "")}</div>
    ${CONFIG.rewardedAds && me ? `<div class="row-btns"><button id="dblBtn"><span class="vid"></span>Double coins</button></div>` : ""}
    <button class="big-btn" id="againBtn">▶ Play again</button>
    <div class="row-btns"><button class="alt" id="setupBtn">Change game</button><button id="themeBtn">Board themes</button></div>`);
  $("againBtn").onclick = () => { Snd.click(); closeModal(); confetti = []; newMatch(); };
  $("setupBtn").onclick = () => { Snd.click(); showSetup(); };
  $("themeBtn").onclick = () => showThemes(() => endMatchScreen());
  const dbl = $("dblBtn");
  if (dbl) dbl.onclick = async () => {
    dbl.disabled = true;
    const ok = await SDK.requestAd("rewarded", () => { Snd.adMuted = true; Snd.apply(); });
    Snd.adMuted = false; Snd.apply();
    if (ok) { save.coins += reward; writeSave(); updateCoins(); toast(`+${reward} bonus coins!`); dbl.remove(); } else { toast("No ad available right now"); dbl.remove(); }
  };
  endMatchScreen = () => { closeModal(); showSetup(); };
}
let endMatchScreen = () => showSetup();

$("muteBtn").onclick = () => { Snd.ensure(); Snd.userMuted = !Snd.userMuted; Snd.apply(); };
$("menuBtn").onclick = () => { Snd.ensure(); Snd.click(); if (G && !G.over) showMenu(); else showSetup(); };

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  await SDK.init();
  SDK.loadingStart();
  resize(); loadSave(); updateCoins(); updateMuteIcon();
  SDK.onSettings(() => Snd.apply());
  SDK.loadingStop();
  // show a match in the background with the setup card on top (one click to play)
  const q = save.setup.quick; save.setup.quick = false;
  G = { players: COLORS.map((c) => ({ color: c, human: false, name: c === "blue" ? "You" : PAL[c].name, tokens: [-1, -1, -1, -1], rank: 0 })), turn: 3, dice: 6, rolling: 0, phase: "idle", movable: [], over: true, flyers: [], lastRoll: {} };
  save.setup.quick = q;
  setStatus("");
  showSetup(true);
  requestAnimationFrame(frame);
}
if (/[?&]debug/.test(location.search)) window.__lu = { get G() { return G; }, roll, moveToken, newMatch, save: () => save };
boot();
})();
