/* Snakes & Ladders Utsav - festive Snakes & Ladders. All art drawn with canvas, all sound synthesized. */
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
const SAVE_KEY = "snakesutsav_save_v1";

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
  ladder() { [392, 494, 587, 698, 784, 988].forEach((f, i) => this.tone(f, 0.14, "triangle", 0.16, 0, i * 0.09)); },
  snake() { this.tone(900, 0.8, "sawtooth", 0.08, -700); this.thud(2500, 0.2, 0.5); },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.3, "triangle", 0.2, 0, i * 0.12)); },
  click() { this.tone(900, 0.05, "square", 0.06); },
  error() { this.tone(200, 0.15, "square", 0.08, -60); },
};

// ---------------------------------------------------------------------------
// Boards: three maps with their own snakes, ladders and look
// ---------------------------------------------------------------------------
const MAPS = [
  { id: "fair", name: "Village Fair", cost: 0, bg: ["#6b1238", "#2a0616"], frame: "#f5c04a", cells: ["#fff3dc", "#ffd9a6"], num: "#8a4a20", card: "rgba(40,4,20,.72)", deco: "fair",
    ladders: [[4, 14], [9, 31], [20, 38], [28, 84], [40, 59], [51, 67], [63, 81], [71, 91]],
    snakes: [[17, 7], [54, 34], [62, 19], [64, 60], [87, 24], [93, 73], [95, 75], [99, 78]] },
  { id: "jungle", name: "Jungle Temple", cost: 250, bg: ["#1f6b3a", "#0a2614"], frame: "#b9a77a", cells: ["#e8f6d4", "#c4e6a6"], num: "#2f5a1e", card: "rgba(6,30,14,.72)", deco: "jungle",
    ladders: [[3, 22], [8, 26], [21, 42], [36, 57], [48, 69], [58, 77], [74, 92], [80, 99]],
    snakes: [[32, 10], [47, 26], [66, 45], [79, 61], [89, 68], [97, 83], [98, 55]] },
  { id: "palace", name: "Royal Palace", cost: 500, bg: ["#183068", "#060d22"], frame: "#d4af37", cells: ["#f3efff", "#d9d0ff"], num: "#3a2f7a", card: "rgba(6,14,40,.72)", deco: "palace",
    ladders: [[2, 23], [15, 44], [25, 46], [33, 52], [50, 91], [61, 80], [69, 88], [77, 96]],
    snakes: [[19, 6], [37, 16], [49, 30], [57, 38], [73, 53], [85, 64], [94, 71], [99, 41]] },
];
const SNAKE_COLS = [["#3fbf5a", "#1f7a35"], ["#ff8a3d", "#c2501a"], ["#b46bff", "#6b33b8"], ["#3db8ff", "#1a6fa8"], ["#ff5f8f", "#b8264f"], ["#ffd23f", "#b88a00"], ["#2ec4b6", "#16756d"], ["#ff6b4a", "#a8321c"]];
const COLORS = ["red", "green", "yellow", "blue"];
const PAL = {
  red:    { main: "#e53935", dark: "#9e1b18", light: "#ff8a80", name: "Red" },
  green:  { main: "#2e9e4f", dark: "#1b6b33", light: "#8be0a4", name: "Green" },
  yellow: { main: "#f6c21c", dark: "#b88a00", light: "#ffe58a", name: "Yellow" },
  blue:   { main: "#1e7fe0", dark: "#11529a", light: "#8cc4ff", name: "Blue" },
};
const BOT_NAMES = ["Aarav", "Priya", "Rohan", "Ananya", "Vikram", "Kavya", "Arjun", "Meera", "Kabir", "Isha", "Dev", "Sneha", "Neel", "Tara"];

// square n (1..100) -> centre in cell units on a 10x10 grid (row 0 at top)
function sqXY(n) {
  n = Math.max(1, n);
  const row = Math.floor((n - 1) / 10), k = (n - 1) % 10, col = row % 2 ? 9 - k : k;
  return { x: col + 0.5, y: 9 - row + 0.5 };
}

// ---------------------------------------------------------------------------
// Save data
// ---------------------------------------------------------------------------
let save = { coins: 0, wins: 0, games: 0, map: "fair", owned: ["fair"], lastWinDay: "", ladders: 0,
  setup: { mode: "cpu", players: 4, sixAgain: true, exact: true } };
function loadSave() {
  const st = SDK.storage(); if (!st) return;
  try { const d = JSON.parse(st.getItem(SAVE_KEY) || "null"); if (d) save = Object.assign(save, d, { setup: Object.assign(save.setup, d.setup || {}) }); } catch (e) {}
}
function writeSave() { const st = SDK.storage(); if (st) try { st.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }
const map = () => MAPS.find((m) => m.id === save.map) || MAPS[0];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Game state & rules
// ---------------------------------------------------------------------------
let G = null, busy = false, sessionPlay = 0, adPaused = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function newMatch() {
  const s = save.setup, n = s.players;
  const seats = n === 2 ? ["blue", "green"] : n === 3 ? ["blue", "red", "green"] : ["blue", "red", "green", "yellow"];
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const players = COLORS.filter((c) => seats.includes(c)).map((c) => {
    const human = s.mode === "local" || c === "blue";
    return { color: c, human, name: s.mode === "local" ? `Player ${seats.indexOf(c) + 1}` : human ? "You" : names.pop(), pos: 0, ladders: 0, snakes: 0 };
  });
  boardCache = null;
  G = { players, turn: players.findIndex((p) => p.color === "blue"), dice: 1, rolling: 0, phase: "roll", sixes: 0, over: false, anim: null, hop: null, lastRoll: {}, winner: null };
  busy = false;
  SDK.gameplayStart();
  startTurn();
}
const cur = () => G.players[G.turn];

function startTurn() {
  if (G.over) return;
  G.phase = "roll";
  const pl = cur();
  if (pl.human) setStatus(save.setup.mode === "local" ? `${pl.name} (${PAL[pl.color].name}): tap the dice to roll` : "Your turn: tap the dice to roll!");
  else { setStatus(`${pl.name} is rolling...`); sleep(600).then(() => { if (!G.over && cur() === pl) roll(); }); }
}

async function roll() {
  if (!G || G.phase !== "roll" || busy || adPaused) return;
  busy = true; G.phase = "rolling";
  Snd.roll(); G.rolling = 1; await sleep(620); G.rolling = 0;
  const pl = cur(), d = 1 + Math.floor(Math.random() * 6);
  G.dice = d; G.lastRoll[pl.color] = d;
  const bonus = save.setup.sixAgain && d === 6;
  if (bonus) {
    G.sixes++;
    if (G.sixes === 3) { toast("Three 6s in a row! Turn lost."); Snd.error(); await sleep(900); busy = false; return nextTurn(); }
    Snd.six();
  }
  let target = pl.pos + d;
  if (target > 100) {
    if (save.setup.exact) {
      setStatus(pl.human ? `You rolled ${d}: you need exactly ${100 - pl.pos} to win!` : `${pl.name} needs exactly ${100 - pl.pos}.`);
      await sleep(900); busy = false; return bonus ? startTurn() : nextTurn();
    }
    target = 100;
  }
  setStatus(`${pl.human && save.setup.mode === "cpu" ? "You" : pl.name} rolled ${d}`);
  G.phase = "anim";
  for (let k = 0; pl.pos < target; k++) { pl.pos++; Snd.step(k); G.hop = { color: pl.color, t: performance.now() }; await sleep(170); }
  G.hop = null;
  const m = map(), lad = m.ladders.find(([a]) => a === pl.pos), sn = m.snakes.find(([a]) => a === pl.pos);
  if (lad) {
    await sleep(120); Snd.ladder(); pl.ladders++;
    const a = sqXY(lad[0]), b = sqXY(lad[1]);
    floatText(a.x, a.y, "Ladder!", "#ffe08a");
    await animate(pl, 120 + (lad[1] - lad[0]) * 9, (k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, lift: Math.sin(k * Math.PI * 6) * 0.06 }));
    pl.pos = lad[1]; burst(b.x, b.y, "#ffd23f", 24);
    if (pl.human) toast(save.setup.mode === "cpu" ? `Up the ladder to ${lad[1]}!` : `${pl.name} climbs to ${lad[1]}!`);
  } else if (sn) {
    await sleep(120); Snd.snake(); pl.snakes++;
    const i = m.snakes.indexOf(sn), path = snakePath(sn, i);
    const a = sqXY(sn[0]);
    floatText(a.x, a.y, "Oh no!", "#ff8a8a");
    await animate(pl, 300 + (sn[0] - sn[1]) * 10, (k) => { const p = path(k); return { x: p.x, y: p.y, lift: 0 }; });
    pl.pos = sn[1];
    if (pl.human) toast(save.setup.mode === "cpu" ? `Snake! Down to ${sn[1]}` : `${pl.name} slides down to ${sn[1]}`);
  }
  await sleep(150);
  busy = false;
  if (pl.pos === 100) return win(pl);
  if (bonus) startTurn(); else nextTurn();
}
function animate(pl, dur, fn) {
  return new Promise((res) => { G.anim = { color: pl.color, t0: performance.now(), dur, fn, done: res }; });
}
function nextTurn() { G.sixes = 0; if (G.over) return; G.turn = (G.turn + 1) % G.players.length; startTurn(); }

function win(pl) {
  G.over = true; G.phase = "over"; G.winner = pl;
  const xy = sqXY(100); burst(xy.x, xy.y, "#ffd23f", 50);
  SDK.gameplayStop();
  setTimeout(endMatch, 1000);
}

// ---------------------------------------------------------------------------
// Snake & ladder shapes (cell units)
// ---------------------------------------------------------------------------
function snakePath([head, tail], i) {
  const a = sqXY(head), b = sqXY(tail), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len, waves = Math.max(1, Math.round(len / 2.6)), amp = 0.55 * (i % 2 ? 1 : -1);
  return (k) => {
    const w = Math.sin(k * Math.PI * waves) * amp * Math.sin(k * Math.PI) ** 0.4;
    return { x: a.x + dx * k + nx * w, y: a.y + dy * k + ny * w };
  };
}

// ---------------------------------------------------------------------------
// Canvas & layout
// ---------------------------------------------------------------------------
const cv = $("cv"), ctx = cv.getContext("2d");
let VW = 0, VH = 0, DPR = 1, B = 0, bx = 0, by = 0, cs = 0, cardW = 0, cardH = 0, cards = {}, boardCache = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = window.innerWidth; VH = window.innerHeight;
  cv.width = Math.round(VW * DPR); cv.height = Math.round(VH * DPR);
  const top = 56, m = 10, aw = VW - 2 * m, ah = VH - top - m, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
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
  cs = B / 10; boardCache = null;
}
window.addEventListener("resize", resize);
const sx = (x) => bx + x * cs, sy = (y) => by + y * cs;

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
function drawDiya(g, x, y, s) {
  g.save(); g.translate(x, y); g.scale(s, s);
  const fl = g.createRadialGradient(0, -8, 1, 0, -8, 14); fl.addColorStop(0, "rgba(255,220,120,.9)"); fl.addColorStop(1, "rgba(255,160,40,0)");
  g.fillStyle = fl; g.beginPath(); g.arc(0, -8, 14, 0, 7); g.fill();
  g.fillStyle = "#ffcf3a"; g.beginPath(); g.moveTo(0, -18); g.quadraticCurveTo(6, -8, 0, -3); g.quadraticCurveTo(-6, -8, 0, -18); g.fill();
  g.fillStyle = "#c1502e"; g.beginPath(); g.moveTo(-12, -2); g.quadraticCurveTo(0, 14, 12, -2); g.closePath(); g.fill();
  g.restore();
}
function drawRangoli(g, x, y, r, c1, c2) {
  g.save(); g.translate(x, y);
  for (let ring = 0; ring < 3; ring++) {
    const n = 8 + ring * 4, rad = r * (0.35 + ring * 0.25);
    for (let k = 0; k < n; k++) { g.save(); g.rotate((k / n) * Math.PI * 2 + ring * 0.2); g.fillStyle = ring % 2 ? c2 : c1; g.globalAlpha = 0.55; g.beginPath(); g.ellipse(0, -rad, r * 0.07 + ring * r * 0.015, r * 0.16, 0, 0, 7); g.fill(); g.restore(); }
  }
  g.restore(); g.globalAlpha = 1;
}

function drawLadder(g, from, to, S) {
  const a = sqXY(from), b = sqXY(to), dx = (b.x - a.x) * S, dy = (b.y - a.y) * S, len = Math.hypot(dx, dy);
  g.save(); g.translate(a.x * S, a.y * S); g.rotate(Math.atan2(dy, dx));
  const w = S * 0.24, rail = S * 0.09;
  g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(-S * 0.1 + 4, -w - rail / 2 + 4, len + S * 0.2, rail); g.fillRect(-S * 0.1 + 4, w - rail / 2 + 4, len + S * 0.2, rail);
  g.fillStyle = "#c98a4a";
  for (let d = S * 0.15; d < len; d += S * 0.36) { g.fillRect(d, -w, S * 0.07, w * 2); }
  const rg = g.createLinearGradient(0, -rail, 0, rail); rg.addColorStop(0, "#e9a85f"); rg.addColorStop(1, "#8a5226");
  g.fillStyle = rg; rr(g, -S * 0.1, -w - rail / 2, len + S * 0.2, rail, rail / 2); g.fill(); rr(g, -S * 0.1, w - rail / 2, len + S * 0.2, rail, rail / 2); g.fill();
  g.restore();
}
function drawSnake(g, sn, i, S) {
  const path = snakePath(sn, i), [c1, c2] = SNAKE_COLS[i % SNAKE_COLS.length], N = 90;
  // shadow
  g.fillStyle = "rgba(0,0,0,.2)";
  for (let k = N; k >= 0; k--) { const t = k / N, p = path(t), r = S * (0.2 - 0.15 * t); g.beginPath(); g.arc(p.x * S + 4, p.y * S + 4, r, 0, 7); g.fill(); }
  for (let k = N; k >= 0; k--) {
    const t = k / N, p = path(t), r = S * (0.2 - 0.15 * t);
    g.fillStyle = k % 6 < 3 ? c1 : c2; g.beginPath(); g.arc(p.x * S, p.y * S, r, 0, 7); g.fill();
  }
  // belly shine
  g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = S * 0.05; g.lineCap = "round"; g.beginPath();
  for (let k = 4; k <= N * 0.8; k++) { const p = path(k / N); k === 4 ? g.moveTo(p.x * S - S * 0.06, p.y * S - S * 0.06) : g.lineTo(p.x * S - S * 0.06, p.y * S - S * 0.06); }
  g.stroke();
  // head
  const h = path(0), h2 = path(0.04), ang = Math.atan2(h.y - h2.y, h.x - h2.x);
  g.save(); g.translate(h.x * S, h.y * S); g.rotate(ang);
  g.fillStyle = c2; g.beginPath(); g.ellipse(S * 0.04, 0, S * 0.29, S * 0.24, 0, 0, 7); g.fill();
  g.strokeStyle = "#e53935"; g.lineWidth = S * 0.035; g.beginPath(); g.moveTo(S * 0.3, 0); g.lineTo(S * 0.44, 0); g.lineTo(S * 0.5, -S * 0.05); g.moveTo(S * 0.44, 0); g.lineTo(S * 0.5, S * 0.05); g.stroke();
  for (const sgn of [-1, 1]) {
    g.fillStyle = "#fff"; g.beginPath(); g.arc(S * 0.1, sgn * S * 0.12, S * 0.08, 0, 7); g.fill();
    g.fillStyle = "#1a1a1a"; g.beginPath(); g.arc(S * 0.13, sgn * S * 0.12, S * 0.04, 0, 7); g.fill();
  }
  g.restore();
}

function renderBoard() {
  const m = map(), c = document.createElement("canvas");
  c.width = Math.round(B * DPR); c.height = Math.round(B * DPR);
  const g = c.getContext("2d"); g.scale(DPR, DPR);
  const S = cs;
  for (let n = 1; n <= 100; n++) {
    const p = sqXY(n), x = (p.x - 0.5) * S, y = (p.y - 0.5) * S;
    g.fillStyle = (Math.floor(p.x) + Math.floor(p.y)) % 2 ? m.cells[1] : m.cells[0]; g.fillRect(x, y, S, S);
    if (n % 10 === 5 && n !== 100) { g.globalAlpha = 0.35; drawRangoli(g, x + S / 2, y + S / 2, S * 0.38, "#ff8a3d", "#ffd23f"); g.globalAlpha = 1; }
    g.fillStyle = m.num; g.font = `bold ${Math.max(9, S * 0.24)}px "Trebuchet MS", sans-serif`; g.textAlign = "left"; g.textBaseline = "top";
    g.globalAlpha = 0.75; g.fillText(n, x + S * 0.07, y + S * 0.05); g.globalAlpha = 1;
  }
  // start & finish squares
  const s1 = sqXY(1), s100 = sqXY(100);
  g.fillStyle = "rgba(46,158,79,.25)"; g.fillRect((s1.x - 0.5) * S, (s1.y - 0.5) * S, S, S);
  g.fillStyle = "rgba(255,194,31,.45)"; g.fillRect((s100.x - 0.5) * S, (s100.y - 0.5) * S, S, S);
  g.font = `900 ${S * 0.2}px "Trebuchet MS", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#1b6b33";
  g.fillText("START", s1.x * S, s1.y * S + S * 0.25);
  drawDiya(g, s100.x * S, s100.y * S + S * 0.2, S / 32);
  g.fillStyle = "#b8741a"; g.fillText("HOME", s100.x * S, s100.y * S + S * 0.33);
  // grid
  g.strokeStyle = "rgba(0,0,0,.08)"; g.lineWidth = 1;
  for (let k = 0; k <= 10; k++) { g.beginPath(); g.moveTo(k * S, 0); g.lineTo(k * S, B); g.moveTo(0, k * S); g.lineTo(B, k * S); g.stroke(); }
  m.ladders.forEach(([a, b]) => drawLadder(g, a, b, S));
  m.snakes.forEach((sn, i) => drawSnake(g, sn, i, S));
  g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = 2; g.strokeRect(1, 1, B - 2, B - 2);
  return c;
}

function drawBackground(t) {
  const m = map();
  const gr = ctx.createRadialGradient(VW / 2, VH * 0.45, 50, VW / 2, VH / 2, Math.max(VW, VH) * 0.75);
  gr.addColorStop(0, m.bg[0]); gr.addColorStop(1, m.bg[1]); ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
  if (m.deco === "fair") {
    ctx.globalAlpha = 0.08;
    for (const [x, y] of [[0, VH], [VW, 0], [VW, VH], [0, 60]]) drawRangoli(ctx, x, y, Math.min(VW, VH) * 0.35, "#ffd27a", "#ff9a3c");
    ctx.globalAlpha = 1;
    const n = Math.ceil(VW / 22) + 2;
    for (let i = 0; i < n; i++) {
      const x = i * 22, y = 6 + Math.abs(Math.sin((i / n) * Math.PI * 3)) * 10;
      ctx.fillStyle = i % 3 === 2 ? "#3f9b3f" : i % 2 ? "#ffb21f" : "#ff7a1f"; ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fill();
    }
  } else if (m.deco === "jungle") {
    for (let i = 0; i < 16; i++) {
      const x = (i * 131.7) % VW, y = (i * 77.1) % VH, r = 50 + (i * 29) % 70, a = (i * 1.7) % 6.28;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.sin(t * 0.6 + i) * 0.05); ctx.fillStyle = "rgba(120,220,120,.1)";
      ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.35, 0, 0, 7); ctx.fill(); ctx.restore();
    }
    for (let i = 0; i < 20; i++) { ctx.fillStyle = `rgba(220,255,140,${0.25 + 0.25 * Math.sin(t * 2 + i)})`; ctx.beginPath(); ctx.arc((i * 97) % VW, 60 + (i * 53) % (VH - 60), 2, 0, 7); ctx.fill(); }
  } else {
    ctx.strokeStyle = "rgba(212,175,55,.12)"; ctx.lineWidth = 2;
    for (let x = -40; x < VW + 80; x += 80) { ctx.beginPath(); ctx.moveTo(x, VH); ctx.lineTo(x, VH * 0.55); ctx.arc(x + 40, VH * 0.55, 40, Math.PI, 0); ctx.lineTo(x + 80, VH); ctx.stroke(); }
    for (let i = 0; i < 30; i++) { ctx.fillStyle = `rgba(255,240,200,${0.2 + 0.2 * Math.sin(t + i)})`; ctx.fillRect((i * 71) % VW, (i * 37) % (VH * 0.5), 2, 2); }
  }
}

function drawToken(color, x, y, scale, lift) {
  const P = PAL[color], r = cs * 0.27 * scale, X = sx(x), Y = sy(y) - lift;
  ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(X, sy(y) + r * 0.55, r * 0.85, r * 0.35, 0, 0, 7); ctx.fill();
  ctx.fillStyle = P.dark; ctx.beginPath(); ctx.ellipse(X, Y + r * 0.45, r * 0.95, r * 0.45, 0, 0, 7); ctx.fill();
  const gr = ctx.createRadialGradient(X - r * 0.3, Y - r * 0.4, r * 0.1, X, Y, r * 1.1);
  gr.addColorStop(0, P.light); gr.addColorStop(0.6, P.main); gr.addColorStop(1, P.dark);
  ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(X - r * 0.85, Y + r * 0.4); ctx.quadraticCurveTo(X - r * 0.4, Y - r * 0.1, X - r * 0.35, Y - r * 0.5);
  ctx.lineTo(X + r * 0.35, Y - r * 0.5); ctx.quadraticCurveTo(X + r * 0.4, Y - r * 0.1, X + r * 0.85, Y + r * 0.4); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(X, Y - r * 0.62, r * 0.48, 0, 7); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, r * 0.12); ctx.beginPath(); ctx.arc(X, Y - r * 0.62, r * 0.48, 0, 7); ctx.stroke();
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
  ({ 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] })[v].forEach(([a, b]) => pip(a, b));
  ctx.restore();
}

function drawCards(t) {
  const m = map();
  for (const pl of G.players) {
    const [x, y] = cards[pl.color], P = PAL[pl.color], active = G.players[G.turn] === pl && !G.over;
    ctx.fillStyle = m.card; rr(ctx, x, y, cardW, cardH, 16); ctx.fill();
    ctx.lineWidth = active ? 4 : 2; ctx.strokeStyle = active ? P.main : "rgba(255,255,255,.15)";
    if (active) { ctx.shadowColor = P.main; ctx.shadowBlur = 16 + Math.sin(t * 5) * 6; }
    rr(ctx, x, y, cardW, cardH, 16); ctx.stroke(); ctx.shadowBlur = 0;
    const narrow = cardW < 200, ar = Math.min(cardH * (narrow ? 0.22 : 0.3), 26), ax = x + (narrow ? 8 : 12) + ar, ay = y + cardH / 2;
    ctx.fillStyle = P.main; ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 7); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(ax - ar * 0.32, ay - ar * 0.15, ar * 0.12, 0, 7); ctx.arc(ax + ar * 0.32, ay - ar * 0.15, ar * 0.12, 0, 7); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(ax, ay + ar * 0.05, ar * 0.42, 0.35, Math.PI - 0.35); ctx.stroke();
    if (G.winner === pl) { ctx.fillStyle = "#ffd23f"; ctx.font = `900 ${ar}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("WIN", ax, ay - ar - 4); }
    const tx = ax + ar + (narrow ? 7 : 10), dieS = narrow ? Math.min(cardH * 0.5, 42) : Math.min(cardH * 0.62, 56), maxW = cardW - (tx - x) - dieS - (narrow ? 10 : 18);
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
    ctx.font = `bold ${narrow ? 13 : Math.min(17, cardH * 0.2)}px "Trebuchet MS", sans-serif`;
    let nm = pl.name; while (ctx.measureText(nm).width > maxW && nm.length > 2) nm = nm.slice(0, -1);
    ctx.fillText(nm, tx, ay - cardH * 0.15);
    ctx.fillStyle = "#ffe2a0"; ctx.font = `bold ${narrow ? 12 : 14}px "Trebuchet MS", sans-serif`;
    ctx.fillText(pl.pos ? `Square ${pl.pos}` : "Start", tx, ay + cardH * 0.17);
    const dx = x + cardW - dieS / 2 - (narrow ? 8 : 12), dy = y + cardH / 2;
    if (active) {
      const waiting = pl.human && G.phase === "roll";
      drawDie(dx, dy, dieS, G.dice, G.rolling, t, waiting);
      if (waiting) { ctx.fillStyle = "#ffe2a0"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center"; ctx.fillText("TAP", dx, y + cardH - 7); }
    } else if (G.lastRoll[pl.color]) { ctx.globalAlpha = 0.35; drawDie(dx, dy, dieS * 0.7, G.lastRoll[pl.color], 0, t, false); ctx.globalAlpha = 1; }
  }
}

let parts = [], floats = [], confetti = [];
function burst(x, y, col, n) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 1.5 + Math.random() * 4; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5, life: 0.8, col }); } }
function floatText(x, y, text, col) { floats.push({ x, y, text, col, life: 1.3 }); }
function drawConfetti(dt) {
  if (!confetti.length) for (let i = 0; i < 140; i++) confetti.push({ x: Math.random() * VW, y: -Math.random() * VH, vy: 120 + Math.random() * 160, r: Math.random() * 6, c: ["#ff3d7f", "#ffd23f", "#2fd185", "#3db8ff", "#ff8a1f"][i % 5] });
  for (const c of confetti) { c.y += c.vy * dt; c.r += dt * 4; if (c.y > VH) c.y = -10; ctx.fillStyle = c.c; ctx.save(); ctx.translate(c.x + Math.sin(c.r) * 10, c.y); ctx.rotate(c.r); ctx.fillRect(-4, -2, 8, 4); ctx.restore(); }
}

// Cover-art mode (only with ?cover in the URL)
const COVER = /[?&]cover/.test(location.search);
function drawCover(t) {
  drawBackground(t);
  const land = VW > VH * 1.2, sq = !land && VW > VH * 0.85, m = Math.min(VW, VH);
  B = land ? VH * 0.9 : sq ? VH * 0.62 : Math.min(VW * 0.92, VH * 0.6); cs = B / 10;
  if (!boardCache) boardCache = renderBoard();
  const cx = land ? VW * 0.67 : sq ? VW * 0.56 : VW / 2, cy = land ? VH * 0.53 : sq ? VH * 0.64 : VH * 0.63;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.07);
  const fw = cs * 0.2; ctx.fillStyle = map().frame; ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 40;
  rr(ctx, -B / 2 - fw, -B / 2 - fw, B + 2 * fw, B + 2 * fw, fw * 1.4); ctx.fill(); ctx.shadowBlur = 0;
  ctx.drawImage(boardCache, -B / 2, -B / 2, B, B);
  bx = -B / 2; by = -B / 2;
  [["red", 59], ["green", 33], ["yellow", 76], ["blue", 46]].forEach(([c, n]) => { const p = sqXY(n); drawToken(c, p.x, p.y, 1.3, 0); });
  ctx.restore();
  drawDie(land ? VW * 0.3 : sq ? VW * 0.13 : VW * 0.2, land ? VH * 0.74 : sq ? VH * 0.5 : VH * 0.3, m * (land ? 0.2 : sq ? 0.15 : 0.17), 6, 0, 0.6, true);
  const fs = m * (land ? 0.115 : sq ? 0.1 : 0.12), tx = land ? VW * 0.2 : VW / 2;
  const lines = [["SNAKES &", fs, ["#fff6d6", "#ffd27a"]], ["LADDERS", fs, ["#fff6d6", "#ffd27a"]], ["UTSAV", fs * 0.95, ["#ffd23f", "#ff7a1f"]]];
  let y = land ? VH * 0.17 : VH * 0.065;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  for (const [txt, size, cols] of lines) {
    ctx.font = `900 ${size}px "Trebuchet MS", "Arial Black", sans-serif`; ctx.lineWidth = size * 0.16; ctx.strokeStyle = "#3a0820"; ctx.strokeText(txt, tx, y);
    const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2); g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]); ctx.fillStyle = g; ctx.fillText(txt, tx, y);
    y += size * 0.98;
  }
}

let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now; const t = now / 1000;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (COVER) { drawCover(t); return; }
  if (G && !G.over && !adPaused) sessionPlay += dt;
  drawBackground(t);
  if (G) {
    if (!boardCache) boardCache = renderBoard();
    const fw = Math.max(6, cs * 0.2);
    ctx.fillStyle = map().frame; ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 24;
    rr(ctx, bx - fw, by - fw, B + fw * 2, B + fw * 2, fw * 1.4); ctx.fill(); ctx.shadowBlur = 0;
    ctx.drawImage(boardCache, bx, by, B, B);
    drawCards(t);
    // tokens, grouped by square
    const groups = new Map();
    for (const pl of G.players) { if (G.anim && G.anim.color === pl.color) continue; const k = Math.max(1, pl.pos); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(pl); }
    const curPl = G.players[G.turn], offs = [[-0.2, -0.13], [0.2, -0.13], [-0.2, 0.17], [0.2, 0.17]];
    for (const [sqn, pls] of groups) {
      const p = sqXY(sqn); pls.sort((a, b) => (a === curPl) - (b === curPl));
      pls.forEach((pl, i) => {
        const o = pls.length > 1 ? offs[i] : [0, 0.05];
        let lift = 0;
        if (G.hop && G.hop.color === pl.color) lift = Math.sin(Math.min(1, (now - G.hop.t) / 170) * Math.PI) * cs * 0.3;
        else if (pl === curPl && pl.human && G.phase === "roll") lift = Math.abs(Math.sin(t * 5)) * cs * 0.08;
        drawToken(pl.color, p.x + o[0], p.y + o[1], pls.length > 1 ? 0.8 : 1, lift);
      });
    }
    if (G.anim) {
      const a = G.anim, k = Math.min(1, (now - a.t0) / a.dur), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2, p = a.fn(e);
      drawToken(a.color, p.x, p.y, 1.05, (p.lift || 0) * cs + cs * 0.1);
      if (k >= 1) { G.anim = null; a.done(); }
    }
    parts = parts.filter((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 7 * dt; p.life -= dt; ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.col; ctx.fillRect(sx(p.x) - 3, sy(p.y) - 3, 6, 6); return p.life > 0; });
    ctx.globalAlpha = 1; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    floats = floats.filter((f) => { f.y -= dt * 0.9; f.life -= dt; ctx.globalAlpha = Math.min(1, f.life * 2); ctx.font = `900 ${Math.max(18, cs * 0.45)}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillText(f.text, sx(f.x) + 2, sy(f.y) + 2); ctx.fillStyle = f.col; ctx.fillText(f.text, sx(f.x), sy(f.y)); return f.life > 0; });
    ctx.globalAlpha = 1;
    if (G.over && G.confetti) drawConfetti(dt);
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
cv.addEventListener("pointerdown", (e) => {
  e.preventDefault(); Snd.ensure();
  if (!G || G.over || busy || isModal() || G.phase !== "roll") return;
  const pl = cur(); if (!pl.human) return;
  const [cx, cy] = cards[pl.color], x = e.clientX, y = e.clientY;
  if ((x >= cx && x <= cx + cardW && y >= cy && y <= cy + cardH) || (x >= bx && x <= bx + B && y >= by && y <= by + B)) roll();
});
window.addEventListener("keydown", (e) => {
  if (!G || isModal() || busy) return;
  if ((e.code === "Space" || e.code === "Enter") && G.phase === "roll" && cur().human) { e.preventDefault(); Snd.ensure(); roll(); }
});
window.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("touchend", () => Snd.ensure());

// ---------------------------------------------------------------------------
// UI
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
function seg(name, opts, val) { return `<div class="seg" data-name="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(val) ? "on" : ""}">${l}</button>`).join("")}</div>`; }
function toggle(id, label, sub, on) { return `<div class="toggle" id="${id}"><div>${label}<small>${sub}</small></div><div class="sw ${on ? "on" : ""}"></div></div>`; }

function showSetup() {
  const s = save.setup;
  openModal(`<h1 style="font-size:30px">Snakes &amp; Ladders <span>Utsav</span></h1>
    <div class="sub">Climb the ladders, dodge the snakes, reach 100 first!</div>
    <div class="opt-label">PLAY AGAINST</div>${seg("mode", [["cpu", "Computer"], ["local", "Friends (same device)"]], s.mode)}
    <div class="opt-label">PLAYERS</div>${seg("players", [[2, "2"], [3, "3"], [4, "4"]], s.players)}
    <div class="opt-label">BOARD: ${map().name}</div>
    ${toggle("sixT", "Roll again on 6", "A 6 gives a bonus roll", s.sixAgain)}
    ${toggle("exactT", "Exact roll to finish", "Need the exact number to land on 100", s.exact)}
    <button class="big-btn" id="playBtn">▶ PLAY</button>
    <div class="row-btns"><button class="alt" id="rulesBtn">How to play</button><button id="mapBtn">Boards</button></div>`);
  document.querySelectorAll("#card .seg").forEach((sg) => sg.querySelectorAll("button").forEach((b) => b.onclick = () => {
    Snd.ensure(); Snd.click(); sg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    const name = sg.dataset.name; save.setup[name] = name === "players" ? +b.dataset.v : b.dataset.v; writeSave();
  }));
  const tg = (id, key) => { $(id).onclick = () => { Snd.click(); save.setup[key] = !save.setup[key]; $(id).querySelector(".sw").classList.toggle("on", save.setup[key]); writeSave(); }; };
  tg("sixT", "sixAgain"); tg("exactT", "exact");
  $("playBtn").onclick = () => { Snd.ensure(); Snd.click(); closeModal(); confetti = []; newMatch(); };
  $("rulesBtn").onclick = () => showRules(showSetup);
  $("mapBtn").onclick = () => showMaps(showSetup);
}
function showRules(back) {
  openModal(`<h2>How to play</h2><ul class="rules">
    <li>Tap the <b>dice</b> (or press Space) to roll. Your token moves by itself.</li>
    <li>Land at the bottom of a <b>ladder</b>: climb up!</li>
    <li>Land on a <b>snake's head</b>: slide down to its tail.</li>
    <li>A <b>6</b> gives you another roll (three 6s in a row lose your turn).</li>
    <li>The first player to reach square <b>100</b> wins. You need the exact number to land on it.</li>
    <li>Both rules can be switched off on the start screen.</li></ul>
    <button class="big-btn" id="okBtn">Got it</button>`);
  $("okBtn").onclick = () => { Snd.click(); back ? back() : closeModal(); };
}
function showMaps(back) {
  openModal(`<h2>Boards</h2><div class="sub">Each board has its own snakes and ladders. Earn coins by playing!</div>
    <div class="themes">${MAPS.map((m) => {
      const own = save.owned.includes(m.id), sel = save.map === m.id;
      return `<button class="theme ${sel ? "sel" : ""}" data-id="${m.id}"><div class="sw8" style="background:linear-gradient(135deg,${m.cells[0]} 50%,${m.cells[1]} 50%);border:3px solid ${m.frame}"></div>${m.name}
        <div class="cost">${sel ? "Selected" : own ? "Owned" : `<i class="coin"></i>${m.cost}`}</div></button>`;
    }).join("")}</div><button class="big-btn" id="okBtn">Done</button>`);
  document.querySelectorAll("#card .theme").forEach((b) => b.onclick = () => {
    const m = MAPS.find((x) => x.id === b.dataset.id);
    if (!save.owned.includes(m.id)) {
      if (save.coins < m.cost) { Snd.error(); toast(`Need ${m.cost - save.coins} more coins`); return; }
      save.coins -= m.cost; save.owned.push(m.id); Snd.ladder();
    } else Snd.click();
    save.map = m.id; boardCache = null; writeSave(); updateCoins(); showMaps(back);
  });
  $("okBtn").onclick = () => { Snd.click(); back ? back() : closeModal(); };
}
function showMenu() {
  if (!G || G.over) return;
  SDK.gameplayStop();
  openModal(`<h2>Paused</h2><button class="big-btn" id="resBtn">▶ Resume</button>
    <div class="row-btns"><button id="newBtn">New game</button><button class="alt" id="rulesBtn">How to play</button></div>`);
  $("resBtn").onclick = () => { Snd.click(); closeModal(); SDK.gameplayStart(); };
  $("newBtn").onclick = () => { Snd.click(); G.over = true; showSetup(); };
  $("rulesBtn").onclick = () => showRules(showMenu);
}

async function endMatch() {
  const w = G.winner, cpu = save.setup.mode === "cpu", me = cpu ? G.players.find((p) => p.human) : null;
  const ranked = G.players.slice().sort((a, b) => (b === w) - (a === w) || b.pos - a.pos);
  let reward = 0, note = "";
  if (me) {
    const n = G.players.length, place = ranked.indexOf(me) + 1;
    reward = place === 1 ? (n === 2 ? 50 : n === 3 ? 70 : 90) : place === 2 && n > 2 ? 30 : 10;
    reward += me.ladders * 3;
    if (place === 1) {
      save.wins++; G.confetti = true; Snd.win(); SDK.happytime();
      if (save.lastWinDay !== today()) { save.lastWinDay = today(); reward += 100; note = "Includes +100 first win of the day!"; }
    }
  } else { G.confetti = true; Snd.win(); reward = 20; }
  save.games++; save.coins += reward; writeSave(); updateCoins();
  const title = me ? (w === me ? "You won!" : `${w.name} wins!`) : `${w.name} wins!`;
  setStatus(title);
  if (CONFIG.midgameAds && sessionPlay > CONFIG.firstAdAfterSec) {
    adPaused = true;
    await SDK.requestAd("midgame", () => { Snd.adMuted = true; Snd.apply(); });
    Snd.adMuted = false; Snd.apply(); adPaused = false;
  }
  openModal(`<h2>${title}</h2>
    <div class="ranks">${ranked.map((p, i) => `<div class="rank"><span class="pos">${["1st", "2nd", "3rd", "4th"][i]}</span>
      <span class="dot" style="background:${PAL[p.color].main}"></span><span class="nm">${p.name}</span><span>Square ${p.pos}</span></div>`).join("")}</div>
    ${me ? `<p style="font-size:14px;opacity:.8">Ladders climbed: ${me.ladders} · Snake bites: ${me.snakes}</p>` : ""}
    <div class="reward"><i class="coin"></i>+${reward}</div><div class="reward-note">${note || (me ? `Wins: ${save.wins}` : "")}</div>
    ${CONFIG.rewardedAds && me ? `<div class="row-btns"><button id="dblBtn"><span class="vid"></span>Double coins</button></div>` : ""}
    <button class="big-btn" id="againBtn">▶ Play again</button>
    <div class="row-btns"><button class="alt" id="setupBtn">Change game</button><button id="mapBtn">Boards</button></div>`);
  $("againBtn").onclick = () => { Snd.click(); closeModal(); confetti = []; newMatch(); };
  $("setupBtn").onclick = () => { Snd.click(); showSetup(); };
  $("mapBtn").onclick = () => showMaps(showSetup);
  const dbl = $("dblBtn");
  if (dbl) dbl.onclick = async () => {
    dbl.disabled = true;
    const ok = await SDK.requestAd("rewarded", () => { Snd.adMuted = true; Snd.apply(); });
    Snd.adMuted = false; Snd.apply();
    if (ok) { save.coins += reward; writeSave(); updateCoins(); toast(`+${reward} bonus coins!`); } else toast("No ad available right now");
    dbl.remove();
  };
}

$("muteBtn").onclick = () => { Snd.ensure(); Snd.userMuted = !Snd.userMuted; Snd.apply(); };
$("menuBtn").onclick = () => { Snd.ensure(); Snd.click(); if (G && !G.over) showMenu(); else showSetup(); };

async function boot() {
  await SDK.init();
  SDK.loadingStart();
  resize(); loadSave(); updateCoins(); updateMuteIcon();
  SDK.onSettings(() => Snd.apply());
  SDK.loadingStop();
  // board visible behind the start card (one click to play)
  G = { players: ["red", "green", "yellow", "blue"].map((c) => ({ color: c, human: c === "blue", name: c === "blue" ? "You" : PAL[c].name, pos: 0 })), turn: 3, dice: 6, rolling: 0, phase: "idle", over: true, lastRoll: {}, anim: null };
  setStatus("");
  if (!COVER) showSetup();
  requestAnimationFrame(frame);
}
if (/[?&]debug/.test(location.search)) window.__sl = { get G() { return G; }, roll, newMatch, save: () => save };
boot();
})();
