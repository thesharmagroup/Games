/* Ludo Utsav - a festive Ludo game. All art is drawn with canvas and all sound is synthesized in code. */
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
const COVER = /[?&]cover/.test(location.search);
const DEBUG = /[?&]debug/.test(location.search);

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
// Sound synthesis: plucked strings (Karplus-Strong), wood knocks, bells, tabla.
// Everything is rendered once into buffers; the music is a seamless 19 s loop.
// ---------------------------------------------------------------------------
const SR = 44100;
const rnd = (a, b) => a + Math.random() * (b - a);
let WRAP = false;   // when true, writers wrap around the end of the buffer (for the music loop)
function put(out, k, v) { if (k >= out.length) { if (!WRAP) return false; k %= out.length; } out[k] += v; return true; }
function pluckInto(out, at, freq, dur, vol, decay) {
  const N = Math.max(2, Math.round(SR / freq)), ring = new Float32Array(N);
  for (let i = 0; i < N; i++) ring[i] = Math.random() * 2 - 1;
  for (let i = 1; i < N; i++) ring[i] = 0.5 * (ring[i] + ring[i - 1]);
  const len = Math.floor(dur * SR), start = Math.floor(at * SR);
  let p = 0;
  for (let i = 0; i < len; i++) {
    const q = p + 1 === N ? 0 : p + 1, v = ring[p];
    ring[p] = decay * 0.5 * (v + ring[q]); p = q;
    const env = Math.min(1, i / 30, (len - i) / 600);
    if (!put(out, start + i, v * vol * env)) break;
  }
}
function toneInto(out, at, f0, f1, dur, vol, tau) {
  const start = Math.floor(at * SR), len = Math.floor(dur * SR); let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR, f = f0 + (f1 - f0) * Math.min(1, t / (dur * 0.6));
    ph += (6.283185 * f) / SR;
    if (!put(out, start + i, Math.sin(ph) * vol * Math.exp(-t / tau) * Math.min(1, i / 40, (len - i) / 200))) break;
  }
}
function noiseInto(out, at, dur, vol, tau, dark) {
  const start = Math.floor(at * SR), len = Math.floor(dur * SR); let y = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR; y += (1 - dark) * ((Math.random() * 2 - 1) - y);
    if (!put(out, start + i, y * vol * Math.exp(-t / tau) * Math.min(1, (len - i) / 100))) break;
  }
}
function bellInto(out, at, f, dur, vol) {
  for (const [m, a] of [[1, 1], [2.0, 0.45], [2.76, 0.3], [5.4, 0.16], [8.9, 0.08]]) toneInto(out, at, f * m, f * m, dur, vol * a, dur * 0.32 / Math.sqrt(m));
}
function normalize(d, peak = 0.85) { let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m; return d; }

// raag Bhupali notes (Sa = D)
const NOTE = { "D,": 246.94, S: 293.66, R: 329.63, G: 369.99, P: 440, D: 493.88, "S'": 587.33, "R'": 659.26, "G'": 739.99 };
function buildMusic() {
  const beat = 0.6, bars = 8, out = new Float32Array(Math.round(bars * 4 * beat * SR));
  WRAP = true;
  const mel = ["G - R - S - R G", "P - G - R - - -", "S' - D - P - G P", "D - P - G - - -",
               "G - P - D - S' -", "R' - S' - D - P -", "G - R - S - D, S", "S - - - - - - -"];
  mel.forEach((bar, b) => bar.split(" ").forEach((n, k) => {
    if (n !== "-") pluckInto(out, (b * 8 + k) * beat / 2, NOTE[n], 1.8, 0.22, 0.996);
  }));
  // tanpura drone: Pa Sa Sa Sa(low), long ringing strings
  for (let b = 0; b < bars; b++) [220, 293.66, 293.66, 146.83].forEach((f, k) => pluckInto(out, (b * 4 + k) * beat, f, 3.2, 0.09, 0.9993));
  // tabla, keherwa theka: dha ge na ti na ka dhi na
  const na = (at, v) => { toneInto(out, at, 760, 720, 0.3, 0.10 * v, 0.07); toneInto(out, at, 1480, 1440, 0.12, 0.04 * v, 0.03); };
  const ge = (at, v) => toneInto(out, at, 80, 112, 0.45, 0.2 * v, 0.13);
  const tk = (at, v) => noiseInto(out, at, 0.05, 0.05 * v, 0.008, 0.3);
  const bol = { dha: (a, v) => { na(a, v); ge(a, v); }, ge, na, ti: tk, ka: tk, dhi: (a, v) => { na(a, v * 0.8); ge(a, v * 0.8); } };
  for (let b = 0; b < bars; b++) ["dha", "ge", "na", "ti", "na", "ka", "dhi", "na"].forEach((w, k) => bol[w]((b * 8 + k) * beat / 2, k === 0 ? 1 : rnd(0.7, 0.9)));
  WRAP = false;
  return normalize(out, 0.7);
}
function buildSfx() {
  const S = {}, mk = (sec, fn) => { const d = new Float32Array(Math.round(sec * SR)); fn(d); return normalize(d); };
  S.dice = mk(0.75, (d) => {
    for (let i = 0; i < 7; i++) {
      const at = i * 0.062 + rnd(0, 0.02), f = rnd(1700, 3100), v = 1 - i * 0.09;
      toneInto(d, at, f, f * 0.92, 0.05, 0.3 * v, 0.011); noiseInto(d, at, 0.02, 0.18 * v, 0.003, 0.2);
    }
    toneInto(d, 0.5, 620, 560, 0.14, 0.4, 0.03); noiseInto(d, 0.5, 0.05, 0.25, 0.008, 0.5);
  });
  S.step = mk(0.1, (d) => { toneInto(d, 0, 1050, 960, 0.09, 0.5, 0.016); noiseInto(d, 0, 0.015, 0.2, 0.003, 0.3); });
  S.out = mk(0.9, (d) => { [440, 587.33, 739.99].forEach((f, i) => pluckInto(d, i * 0.07, f, 0.8, 0.4, 0.995)); });
  S.capture = mk(0.7, (d) => {
    let y = 0; const n = Math.round(0.4 * SR);
    for (let i = 0; i < n; i++) { const k = i / n; y += (0.08 + 0.5 * k) * ((Math.random() * 2 - 1) - y); d[i] += y * Math.sin(k * Math.PI) * 0.5; }
    toneInto(d, 0.04, 640, 130, 0.5, 0.6, 0.22);
  });
  S.home = mk(1.8, (d) => { bellInto(d, 0, 1174.66, 1.7, 0.35); pluckInto(d, 0, 880, 0.9, 0.3, 0.995); pluckInto(d, 0.09, 1174.66, 0.9, 0.3, 0.995); });
  S.six = mk(0.9, (d) => { pluckInto(d, 0, 880, 0.8, 0.4, 0.995); pluckInto(d, 0.08, 1174.66, 0.8, 0.4, 0.995); bellInto(d, 0.08, 1760, 0.7, 0.12); });
  S.win = mk(2.8, (d) => {
    ["S", "R", "G", "P", "D", "S'"].forEach((n, i) => pluckInto(d, i * 0.11, NOTE[n], 1.2, 0.35, 0.996));
    bellInto(d, 0.7, 1174.66, 2, 0.35); pluckInto(d, 0.7, 587.33, 1.6, 0.3, 0.997);
  });
  S.click = mk(0.06, (d) => toneInto(d, 0, 1900, 1700, 0.05, 0.4, 0.01));
  S.error = mk(0.5, (d) => pluckInto(d, 0, 146.83, 0.45, 0.6, 0.985));
  S.turn = mk(0.7, (d) => { pluckInto(d, 0, 880, 0.6, 0.35, 0.995); pluckInto(d, 0.07, 1318.5, 0.6, 0.25, 0.995); });
  return S;
}

const Snd = {
  ctx: null, master: null, sfx: null, mus: null, bufs: null, musicBuf: null, musicSrc: null, adMuted: false,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain(); this.sfx.connect(this.master);
      this.mus = this.ctx.createGain(); this.mus.connect(this.master);
      this.apply();
      setTimeout(() => {
        const raw = buildSfx(); this.bufs = {}; for (const k in raw) this.bufs[k] = this.toBuf(raw[k]);
        setTimeout(() => { this.musicBuf = this.toBuf(buildMusic()); this.startMusic(); }, 30);
      }, 0);
    }
    if (this.ctx.state === "suspended" && !document.hidden) this.ctx.resume().catch(() => {});
  },
  toBuf(d) { const b = this.ctx.createBuffer(1, d.length, SR); b.getChannelData(0).set(d); return b; },
  play(name, rate = 1, vol = 1, delay = 0) {
    if (!this.ctx || !this.bufs || this.muted || !this.bufs[name]) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = this.bufs[name]; s.playbackRate.value = rate; g.gain.value = vol;
    s.connect(g); g.connect(this.sfx); s.start(this.ctx.currentTime + delay);
  },
  startMusic() {
    if (!this.musicBuf || this.musicSrc) return;
    this.musicSrc = this.ctx.createBufferSource(); this.musicSrc.buffer = this.musicBuf; this.musicSrc.loop = true;
    this.musicSrc.connect(this.mus); this.musicSrc.start();
  },
  get muted() { return save.muted || this.adMuted || SDK.muted; },
  apply() {
    if (this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, t, 0.05);
      this.mus.gain.setTargetAtTime(save.music ? 0.45 : 0, t, 0.2);
    }
    updateMuteIcon();
  },
};
document.addEventListener("visibilitychange", () => {
  if (!Snd.ctx) return;
  if (document.hidden) Snd.ctx.suspend().catch(() => {}); else Snd.ctx.resume().catch(() => {});
});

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
const YARD = {
  red: [[2,2],[2,4],[4,2],[4,4]], green: [[2,11],[2,13],[4,11],[4,13]],
  yellow: [[11,11],[11,13],[13,11],[13,13]], blue: [[11,2],[11,4],[13,2],[13,4]],
};
const YARD_ORIGIN = { red: [0, 0], green: [0, 9], yellow: [9, 9], blue: [9, 0] };
const PAL = {
  red:    { main: "#e8413c", dark: "#a01b18", light: "#ff9e92", name: "Red" },
  green:  { main: "#22a55a", dark: "#126d36", light: "#94eab4", name: "Green" },
  yellow: { main: "#f7c21b", dark: "#b48400", light: "#fff2a8", name: "Yellow" },
  blue:   { main: "#2585e6", dark: "#12559c", light: "#a2d2ff", name: "Blue" },
};
const HOME_P = 56;   // progress: -1 yard, 0..50 track, 51..55 home column, 56 home

const THEMES = [
  { id: "diwali", name: "Diwali Night", cost: 0, bg: ["#7d1742", "#25030f"], frame: ["#fff2bd", "#e3a935", "#8f5c10"], cell: "#fffaf0", line: "#e8d6b2",
    card: ["rgba(84,12,42,.92)", "rgba(40,4,18,.92)"], glow: ["255,190,80", "255,150,60"], deco: "diwali" },
  { id: "holi", name: "Holi Colours", cost: 300, bg: ["#ff86bb", "#4f33c9"], frame: ["#ffffff", "#f1e4ff", "#ad93e2"], cell: "#ffffff", line: "#e5daf3",
    card: ["rgba(88,34,132,.9)", "rgba(46,16,84,.9)"], glow: ["255,90,170", "90,200,255", "255,225,70", "120,255,170"], deco: "holi" },
  { id: "royal", name: "Royal Palace", cost: 600, bg: ["#21427f", "#040a1c"], frame: ["#fff1b4", "#d4af37", "#7d5f0e"], cell: "#f9f3e3", line: "#dccb9e",
    card: ["rgba(16,34,78,.92)", "rgba(4,10,30,.92)"], glow: ["255,225,150"], deco: "royal" },
];
const BOT_NAMES = ["Aarav", "Priya", "Rohan", "Ananya", "Vikram", "Kavya", "Arjun", "Meera", "Kabir", "Isha", "Dev", "Sneha", "Neel", "Tara"];

// ---------------------------------------------------------------------------
// Save data
// ---------------------------------------------------------------------------
let save = { coins: 0, wins: 0, games: 0, theme: "diwali", owned: ["diwali"], lastWinDay: "", tut: 0, music: true, muted: false,
  setup: { mode: "cpu", players: 4, level: "easy", quick: false } };
function loadSave() {
  const st = SDK.storage(); if (!st) return;
  try { const d = JSON.parse(st.getItem(SAVE_KEY) || "null"); if (d) save = Object.assign(save, d, { setup: Object.assign(save.setup, d.setup || {}) }); } catch (e) {}
}
function writeSave() { const st = SDK.storage(); if (st) try { st.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }
const theme = () => THEMES.find((t) => t.id === save.theme) || THEMES[0];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (k) => k * k * (3 - 2 * k);
const easeBack = (k) => 1 + 2.70158 * Math.pow(k - 1, 3) + 1.70158 * Math.pow(k - 1, 2);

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
    const pn = s.mode === "local" ? PAL[c].name : human ? "You" : names.pop();
    return { color: c, human, name: pn, seat: seats.indexOf(c) + 1, tokens: [0, 0, 0, 0].map(() => (s.quick ? 0 : -1)), rank: 0, captures: 0 };
  });
  const now = performance.now();
  G = { players, turn: players.findIndex((p) => p.color === "blue"), dice: 6, rolling: false, rollT0: 0, landT: 0, phase: "roll", sixes: 0,
    movable: [], nextRank: 1, over: false, flyers: [], anim: null, lastRoll: {}, startT: now, shake: 0, idleT: now,
    tutorial: !save.tut && s.mode === "cpu", tutStep: 0, banner: { text: "Race all 4 tokens home!", sub: s.quick ? "Quick game" : "Roll a 6 to start", t: now } };
  busy = false; confetti = []; parts = []; rings = []; floats = [];
  boardCache = null;
  SDK.gameplayStart();
  const g = G; setTimeout(() => { if (G === g) startTurn(); }, 700);
}

const cur = () => G.players[G.turn];
const absPos = (color, p) => (START[color] + p) % 52;
function canMove(p, d) { if (p === HOME_P) return false; if (p < 0) return d === 6; return p + d <= HOME_P; }

function startTurn() {
  if (!G || G.over) return;
  G.phase = "roll"; G.movable = []; G.idleT = performance.now();
  const pl = cur();
  if (pl.human) {
    setStatus(save.setup.mode === "local" ? `${pl.name}'s turn: tap the dice` : "Your turn! Tap the dice");
    if (save.setup.mode === "cpu" && G.sixes === 0) Snd.play("turn", 1, 0.6);
  } else { setStatus(`${pl.name} is rolling...`); botRoll(); }
}

async function botRoll() {
  const g = G;
  await sleep(save.setup.level === "easy" ? 520 : 440);
  if (G === g && !G.over && !cur().human) roll();
}

async function roll() {
  if (!G || G.phase !== "roll" || busy || adPaused) return;
  busy = true; G.phase = "rolling";
  const g = G;
  Snd.play("dice"); G.rolling = true; G.rollT0 = performance.now();
  await sleep(580);
  if (G !== g) return;
  G.rolling = false; G.landT = performance.now();
  const pl = cur();
  let d = 1 + Math.floor(Math.random() * 6);
  // tutorial: the very first roll of a new player brings a token out
  if (G.tutorial && pl.human && G.tutStep === 0 && pl.tokens.every((q) => q < 0)) d = 6;
  if (DEBUG && window.__rig) d = window.__rig(pl, G) || d;   // debug-only: scripted rolls for trailer recording
  G.dice = d; G.lastRoll[pl.color] = d; G.idleT = performance.now();
  if (G.tutorial && pl.human) { if (G.tutStep === 0) G.tutStep = 1; else if (G.tutStep === 2) finishTutorial(); }
  if (d === 6) {
    G.sixes++;
    if (G.sixes === 3) { toast("Three 6s in a row! Turn lost."); Snd.play("error"); await sleep(900); if (G !== g) return; busy = false; return nextTurn(); }
    Snd.play("six", 1, 0.8);
    const dx = dieXY(pl); floatScreen(dx.x, dx.y - dx.s * 0.7, "SIX!", "#ffd23f");
  }
  const mv = pl.tokens.map((p, i) => (canMove(p, d) ? i : -1)).filter((i) => i >= 0);
  if (!mv.length) {
    setStatus(pl.human ? `You rolled ${d}. No moves this time.` : `${pl.name} rolled ${d}. No moves.`);
    await sleep(850); if (G !== g) return; busy = false; return nextTurn();
  }
  G.movable = mv; G.phase = "move"; busy = false;
  const distinct = new Set(mv.map((i) => pl.tokens[i]));   // all yard tokens count as one choice
  if (!pl.human) { await sleep(320); if (G === g && !G.over) moveToken(botChoose(pl, d, mv)); }
  else if (distinct.size === 1 && !(G.tutorial && G.tutStep === 1)) { await sleep(300); if (G === g) moveToken(mv[0]); }
  else setStatus(VW < 520 ? `Rolled ${d}: tap a token` : save.setup.mode === "local" ? `${pl.name} rolled ${d}: tap a glowing token` : `You rolled ${d}: tap a glowing token`);
}

function finishTutorial() {
  G.tutStep = 3; G.tutorial = false; save.tut = 1; writeSave();
  setTimeout(() => toast("Land on rivals to send them home. Diya squares are safe!", 3600), 1400);
}

function nextTurn() {
  G.sixes = 0;
  if (G.over) return;
  let i = G.turn;
  for (let k = 0; k < 4; k++) { i = (i + 1) % G.players.length; if (!G.players[i].rank) break; }
  G.turn = i; startTurn();
}

// move one token to progress np with an arc animation
async function slide(pl, ti, np, dur, arc) {
  const from = tokenXY(pl.color, pl.tokens[ti], ti);
  pl.tokens[ti] = np;
  G.anim = { color: pl.color, ti, from, to: tokenXY(pl.color, np, ti), t0: performance.now(), dur, arc };
  await sleep(dur);
}

async function moveToken(ti) {
  if (!G || G.phase !== "move" || busy || !G.movable.includes(ti)) return;
  busy = true; G.phase = "anim"; G.movable = [];
  const pl = cur(), d = G.dice, g = G;
  let extra = d === 6;
  if (pl.tokens[ti] < 0) {
    Snd.play("out", 1, 0.8);
    await slide(pl, ti, 0, 340, 1.3); if (G !== g) return;
    const xy = tokenXY(pl.color, 0, ti); ringFx(xy.x, xy.y, PAL[pl.color].light); burst(xy.x, xy.y, PAL[pl.color].light, 12);
  } else {
    for (let k = 0; k < d; k++) { await slide(pl, ti, pl.tokens[ti] + 1, 130, 0.42); if (G !== g) return; Snd.play("step", 0.92 + k * 0.05, 0.7); }
  }
  G.anim = null;
  if (G.tutorial && pl.human && G.tutStep === 1) G.tutStep = 2;
  const p = pl.tokens[ti];
  // capture
  if (p <= 50 && !SAFE.has(absPos(pl.color, p))) {
    const a = absPos(pl.color, p); let caught = 0;
    for (const op of G.players) {
      if (op === pl) continue;
      op.tokens.forEach((q, qi) => {
        if (q >= 0 && q <= 50 && absPos(op.color, q) === a) {
          const from = tokenXY(op.color, q, qi);
          op.tokens[qi] = -1; pl.captures++; caught++;
          G.flyers.push({ color: op.color, ti: qi, from, to: tokenXY(op.color, -1, qi), t: performance.now() });
          burst(from.x, from.y, PAL[op.color].main, 28); burst(from.x, from.y, "#ffd23f", 12); ringFx(from.x, from.y, "#fff");
        }
      });
    }
    if (caught) {
      extra = true; G.shake = 0.28; Snd.play("capture");
      const xy = tokenXY(pl.color, p, ti); floatText(xy.x, xy.y - 0.6, "Captured!", "#fff");
      toast(pl.human ? (save.setup.mode === "local" ? `${pl.name} captured! Roll again` : "Captured! Roll again") : `${pl.name} captured a token!`);
    }
  }
  if (p === HOME_P) {
    extra = true; Snd.play("home");
    const xy = tokenXY(pl.color, p, ti); burst(xy.x, xy.y, "#ffd23f", 34); burst(xy.x, xy.y, PAL[pl.color].light, 16); ringFx(xy.x, xy.y, "#ffd23f");
    floatText(xy.x, xy.y - 0.6, "Home!", "#ffe08a");
    if (pl.tokens.every((q) => q === HOME_P)) {
      pl.rank = G.nextRank++;
      toast(pl.human ? (pl.rank === 1 ? "All tokens home!" : `${pl.name === "You" ? "You" : pl.name} finished #${pl.rank}!`) : `${pl.name} finished #${pl.rank}`);
      if (pl.human) SDK.happytime();
    }
  }
  await sleep(G.flyers.length ? 520 : 110);
  if (G !== g) return;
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
  left.sort((a, b) => b.tokens.reduce((s, x) => s + x, 0) - a.tokens.reduce((s, x) => s + x, 0)).forEach((p) => p.rank = G.nextRank++);
  G.over = true; G.phase = "over";
  SDK.gameplayStop();
  setTimeout(endMatch, 1000);
  return true;
}

// ---------------------------------------------------------------------------
// Bot AI
// ---------------------------------------------------------------------------
function threatAt(color, a) {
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
const TOP = 56;
let VW = 0, VH = 0, DPR = 1, B = 0, FW = 10, bx = 0, by = 0, cs = 0, cardW = 0, cardH = 0, cards = {}, land = true;
let boardCache = null, bgCache = null;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = window.innerWidth; VH = window.innerHeight;
  cv.width = Math.round(VW * DPR); cv.height = Math.round(VH * DPR);
  const m = 12, aw = VW - 2 * m, ah = VH - TOP - m;
  land = aw / ah > 1.2;
  if (land) {
    cardW = clamp(aw * 0.19, 150, 250); cardH = clamp(ah * 0.2, 82, 116);
    const Bx = Math.floor(Math.min(ah - 6, aw - 2 * cardW - 4 * m));
    FW = Math.round(clamp(Bx * 0.026, 7, 18)); B = Bx - 2 * FW;
    bx = Math.round((VW - B) / 2); by = Math.round(TOP + (ah - Bx) / 2 + FW);
    const lx = bx - FW - m - cardW, rx = bx + B + FW + m;
    cards = { red: [lx, by - FW], green: [rx, by - FW], blue: [lx, by + B + FW - cardH], yellow: [rx, by + B + FW - cardH] };
  } else {
    cardH = clamp(ah * 0.1, 64, 88);
    const Bx = Math.floor(Math.min(aw, ah - 2 * cardH - 2 * m));
    FW = Math.round(clamp(Bx * 0.026, 7, 18)); B = Bx - 2 * FW; cardW = (Bx - m) / 2;
    bx = Math.round((VW - B) / 2); by = Math.round(TOP + (ah - Bx - 2 * cardH - 2 * m) / 2 + cardH + m + FW);
    const L = bx - FW, R = bx + B + FW - cardW, T = by - FW - m - cardH, Bt = by + B + FW + m;
    cards = { red: [L, T], green: [R, T], blue: [L, Bt], yellow: [R, Bt] };
  }
  cs = B / 15;
  boardCache = null; bgCache = null; spriteCache.clear();
}
window.addEventListener("resize", resize);

// cell-unit point -> screen
const sx = (x) => bx + x * cs, sy = (y) => by + y * cs;
function tokenXY(color, p, ti) {
  if (p < 0) { const [y, x] = YARD[color][ti]; return { x, y }; }
  if (p <= 50) { const [r, c] = TRACK[absPos(color, p)]; return { x: c + 0.5, y: r + 0.5 }; }
  if (p < HOME_P) { const [r, c] = HOMECOL[color][p - 51]; return { x: c + 0.5, y: r + 0.5 }; }
  const o = (ti - 1.5) * 0.4;
  return { red: { x: 6.55, y: 7.5 + o }, green: { x: 7.5 + o, y: 6.55 }, yellow: { x: 8.45, y: 7.5 + o }, blue: { x: 7.5 + o, y: 8.45 } }[color];
}
// player card geometry: avatar, name and dice slot
function cardGeo(color) {
  const [x, y] = cards[color], compact = cardW < 200;
  const ar = Math.min(cardH * (compact ? 0.27 : 0.3), 28), ax = x + (compact ? 9 : 14) + ar, ay = y + cardH / 2;
  const dieS = Math.min(cardH * (compact ? 0.52 : 0.56), compact ? 42 : 58);
  const dx = x + cardW - dieS / 2 - (compact ? 10 : 16);
  return { x, y, ar, ax, ay, dieS, dx, dy: ay, compact };
}
function dieXY(pl) { const g = cardGeo(pl.color); return { x: g.dx, y: g.dy, s: g.dieS }; }

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------
function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
function drawDiya(g, x, y, s, white) {
  g.save(); g.translate(x, y); g.scale(s, s);
  const fl = g.createRadialGradient(0, -8, 1, 0, -8, 15); fl.addColorStop(0, "rgba(255,220,120,.95)"); fl.addColorStop(1, "rgba(255,160,40,0)");
  g.fillStyle = fl; g.beginPath(); g.arc(0, -8, 15, 0, 7); g.fill();
  g.fillStyle = "#ffb52a"; g.beginPath(); g.moveTo(0, -19); g.quadraticCurveTo(7, -8, 0, -2.5); g.quadraticCurveTo(-7, -8, 0, -19); g.fill();
  g.fillStyle = "#fff6c8"; g.beginPath(); g.moveTo(0, -13); g.quadraticCurveTo(2.8, -7, 0, -3.5); g.quadraticCurveTo(-2.8, -7, 0, -13); g.fill();
  const bowl = g.createLinearGradient(0, -3, 0, 10);
  if (white) { bowl.addColorStop(0, "#ffffff"); bowl.addColorStop(1, "#e6e6e6"); } else { bowl.addColorStop(0, "#d9653a"); bowl.addColorStop(1, "#8c3416"); }
  g.fillStyle = bowl; g.beginPath(); g.moveTo(-13, -2.5); g.quadraticCurveTo(0, 15, 13, -2.5); g.closePath(); g.fill();
  g.fillStyle = white ? "rgba(0,0,0,.18)" : "#6e2610"; g.beginPath(); g.ellipse(0, -2.5, 13, 2.6, 0, 0, 7); g.fill();
  g.fillStyle = white ? "rgba(255,255,255,.9)" : "#f0a060"; g.beginPath(); g.ellipse(0, -2.8, 10, 1.6, 0, 0, 7); g.fill();
  g.restore();
}
function drawRangoli(g, x, y, r, c1, c2, alpha = 0.55) {
  g.save(); g.translate(x, y);
  for (let ring = 0; ring < 3; ring++) {
    const n = 8 + ring * 4, rad = r * (0.35 + ring * 0.25);
    for (let k = 0; k < n; k++) {
      g.save(); g.rotate((k / n) * Math.PI * 2 + ring * 0.2);
      g.fillStyle = ring % 2 ? c2 : c1; g.globalAlpha = alpha;
      g.beginPath(); g.ellipse(0, -rad, r * 0.07 + ring * r * 0.015, r * 0.16, 0, 0, 7); g.fill(); g.restore();
    }
  }
  g.globalAlpha = alpha + 0.1; g.fillStyle = c1; g.beginPath(); g.arc(0, 0, r * 0.18, 0, 7); g.fill();
  g.restore(); g.globalAlpha = 1;
}
function drawMandala(g, x, y, R, col, lw) {
  g.save(); g.translate(x, y); g.strokeStyle = col; g.lineWidth = lw;
  for (const k of [0.22, 0.42, 0.7, 1]) { g.beginPath(); g.arc(0, 0, R * k, 0, 7); g.stroke(); }
  for (let i = 0; i < 16; i++) {
    g.save(); g.rotate((i / 16) * Math.PI * 2);
    g.beginPath(); g.ellipse(0, -R * 0.56, R * 0.08, R * 0.14, 0, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(0, -R * 0.7); g.quadraticCurveTo(R * 0.12, -R * 0.86, 0, -R); g.quadraticCurveTo(-R * 0.12, -R * 0.86, 0, -R * 0.7); g.stroke();
    g.rotate(Math.PI / 16); g.beginPath(); g.arc(0, -R * 0.32, R * 0.05, 0, 7); g.stroke();
    g.restore();
  }
  g.restore();
}
function marigold(g, x, y, r, c1, c2) {
  g.fillStyle = c2; for (let k = 0; k < 8; k++) { const a = k * 0.785; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.5, 0, 7); g.fill(); }
  g.fillStyle = c1; g.beginPath(); g.arc(x, y, r * 0.72, 0, 7); g.fill();
  g.fillStyle = "rgba(120,40,0,.35)"; g.beginPath(); g.arc(x, y, r * 0.25, 0, 7); g.fill();
}
function drawToran(g, W) {
  const n = Math.max(3, Math.round(W / 190)), step = W / n, sag = 20;
  for (let s = 0; s < n; s++) {
    const x0 = s * step;
    g.strokeStyle = "rgba(40,90,30,.8)"; g.lineWidth = 2; g.beginPath();
    for (let u = 0; u <= 1.001; u += 0.05) { const X = x0 + u * step, Y = 3 + sag * (1 - Math.pow(u * 2 - 1, 2)); u ? g.lineTo(X, Y) : g.moveTo(X, Y); }
    g.stroke();
    const m = Math.floor(step / 13);
    for (let i = 0; i <= m; i++) {
      const u = i / m, X = x0 + u * step, Y = 3 + sag * (1 - Math.pow(u * 2 - 1, 2));
      if (i % 4 === 2) { g.fillStyle = "#3f9b3f"; g.beginPath(); g.ellipse(X, Y + 5, 3.5, 7, 0.4, 0, 7); g.fill(); }
      else marigold(g, X, Y, 7, i % 2 ? "#ffb21f" : "#ff7a1f", i % 2 ? "#ff9a1f" : "#f2580f");
    }
    // hanging drop at each joint
    g.strokeStyle = "rgba(255,210,120,.7)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x0, 4); g.lineTo(x0, 26); g.stroke();
    marigold(g, x0, 28, 6, "#ffd23f", "#ffb21f");
    g.fillStyle = "#e23d3d"; g.beginPath(); g.moveTo(x0 - 4, 33); g.lineTo(x0 + 4, 33); g.lineTo(x0, 44); g.closePath(); g.fill();
  }
}
function drawStar(g, x, y, r, col) {
  g.fillStyle = col; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, d = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  g.closePath(); g.fill();
}

// ---- background ----
let glowSprites = {}, bokeh = [];
function glowSprite(rgb) {
  if (glowSprites[rgb]) return glowSprites[rgb];
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.35, `rgba(${rgb},.5)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return (glowSprites[rgb] = c);
}
function renderBg() {
  const th = theme(), c = document.createElement("canvas");
  c.width = Math.round(VW * DPR); c.height = Math.round(VH * DPR);
  const g = c.getContext("2d"); g.scale(DPR, DPR);
  const M = Math.max(VW, VH), m = Math.min(VW, VH);
  const gr = g.createRadialGradient(VW / 2, VH * 0.45, 20, VW / 2, VH * 0.5, M * 0.75);
  gr.addColorStop(0, th.bg[0]); gr.addColorStop(1, th.bg[1]);
  g.fillStyle = gr; g.fillRect(0, 0, VW, VH);
  if (th.deco === "diwali") {
    g.globalAlpha = 0.16;
    for (const [x, y] of [[0, VH], [VW, VH], [VW, TOP], [0, TOP]]) drawMandala(g, x, y, m * 0.42, "#ffcf70", 1.6);
    g.globalAlpha = 1;
  } else if (th.deco === "holi") {
    const cols = ["255,61,127", "255,210,63", "47,209,133", "61,184,255", "180,107,255"];
    for (let i = 0; i < 16; i++) {
      const x = ((i * 137.5) % 100) / 100 * VW, y = ((i * 61.8) % 100) / 100 * VH, r = m * (0.12 + ((i * 7) % 5) * 0.04);
      const p = g.createRadialGradient(x, y, 0, x, y, r); p.addColorStop(0, `rgba(${cols[i % 5]},.38)`); p.addColorStop(1, `rgba(${cols[i % 5]},0)`);
      g.fillStyle = p; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    g.globalAlpha = 0.12; for (const [x, y] of [[0, VH], [VW, VH]]) drawMandala(g, x, y, m * 0.4, "#ffffff", 1.6); g.globalAlpha = 1;
  } else {
    g.strokeStyle = "rgba(212,175,55,.14)"; g.lineWidth = 2;
    const w = clamp(VW / 12, 60, 110);
    for (let x = -w / 2; x < VW + w; x += w) {
      g.beginPath(); g.moveTo(x, VH); g.lineTo(x, VH * 0.62); g.quadraticCurveTo(x, VH * 0.5, x + w / 2, VH * 0.46); g.quadraticCurveTo(x + w, VH * 0.5, x + w, VH * 0.62); g.lineTo(x + w, VH); g.stroke();
    }
    g.globalAlpha = 0.14; drawMandala(g, VW / 2, VH * 0.5, M * 0.45, "#e8c766", 1.4); g.globalAlpha = 1;
  }
  const v = g.createRadialGradient(VW / 2, VH / 2, m * 0.35, VW / 2, VH / 2, M * 0.8);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.45)");
  g.fillStyle = v; g.fillRect(0, 0, VW, VH);
  if (th.deco === "diwali") drawToran(g, VW);
  bokeh = [];
  for (let i = 0; i < 20; i++) bokeh.push({ x: Math.random(), y: Math.random(), r: 10 + Math.random() * 34, v: 0.004 + Math.random() * 0.012, ph: Math.random() * 6, c: th.glow[i % th.glow.length] });
  return c;
}
function drawBackground(t, dt) {
  if (!bgCache) bgCache = renderBg();
  ctx.drawImage(bgCache, 0, 0, VW, VH);
  ctx.globalCompositeOperation = "lighter";
  for (const b of bokeh) {
    b.y -= b.v * dt; if (b.y < -0.1) { b.y = 1.1; b.x = Math.random(); }
    ctx.globalAlpha = 0.1 + 0.12 * (0.5 + 0.5 * Math.sin(t * 1.3 + b.ph));
    ctx.drawImage(glowSprite(b.c), b.x * VW - b.r, b.y * VH - b.r, b.r * 2, b.r * 2);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
}

// ---- board ----
function renderBoard() {
  const th = theme(), S = cs, pad = Math.ceil(FW + 24), W = B + 2 * pad, c = document.createElement("canvas");
  c.width = c.height = Math.round(W * DPR);
  const g = c.getContext("2d"); g.scale(DPR, DPR);
  // frame with drop shadow
  g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 24; g.shadowOffsetY = 10;
  const fg = g.createLinearGradient(0, pad - FW, 0, pad + B + FW);
  fg.addColorStop(0, th.frame[0]); fg.addColorStop(0.35, th.frame[1]); fg.addColorStop(1, th.frame[2]);
  g.fillStyle = fg; rr(g, pad - FW, pad - FW, B + 2 * FW, B + 2 * FW, FW * 1.1); g.fill(); g.restore();
  g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 1.5; rr(g, pad - FW + 1.5, pad - FW + 1.5, B + 2 * FW - 3, B + 2 * FW - 3, FW); g.stroke();
  g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(pad - 2, pad - 2, B + 4, B + 4);
  for (const [x, y] of [[pad - FW / 2, pad - FW / 2], [pad + B + FW / 2, pad - FW / 2], [pad - FW / 2, pad + B + FW / 2], [pad + B + FW / 2, pad + B + FW / 2]]) {
    const st = g.createRadialGradient(x - FW * 0.12, y - FW * 0.12, 0, x, y, FW * 0.4); st.addColorStop(0, "#fff"); st.addColorStop(0.5, th.frame[1]); st.addColorStop(1, th.frame[2]);
    g.fillStyle = st; g.beginPath(); g.arc(x, y, FW * 0.34, 0, 7); g.fill();
  }
  g.translate(pad, pad);
  g.fillStyle = th.cell; g.fillRect(0, 0, B, B);
  // yards
  for (const col of COLORS) {
    const [r0, c0] = YARD_ORIGIN[col], P = PAL[col], X = c0 * S, Y = r0 * S, W6 = 6 * S;
    const yg = g.createLinearGradient(X, Y, X + W6, Y + W6); yg.addColorStop(0, P.main); yg.addColorStop(1, P.dark);
    g.fillStyle = yg; g.fillRect(X, Y, W6, W6);
    g.strokeStyle = "rgba(255,255,255,.25)"; g.lineWidth = Math.max(1, S * 0.05); g.strokeRect(X + S * 0.25, Y + S * 0.25, W6 - S * 0.5, W6 - S * 0.5);
    g.save(); g.shadowColor = "rgba(0,0,0,.4)"; g.shadowBlur = S * 0.35; g.shadowOffsetY = S * 0.08;
    g.fillStyle = th.cell; rr(g, X + 0.75 * S, Y + 0.75 * S, 4.5 * S, 4.5 * S, S * 0.7); g.fill(); g.restore();
    drawRangoli(g, X + 3 * S, Y + 3 * S, 2.05 * S, P.light, "#ffb43a", 0.4);
    for (const [y, x] of YARD[col]) {
      const cx = x * S, cy = y * S, R = S * 0.64;
      const hg = g.createRadialGradient(cx, cy - R * 0.3, R * 0.2, cx, cy, R);
      hg.addColorStop(0, "rgba(255,255,255,.95)"); hg.addColorStop(1, P.light);
      g.fillStyle = hg; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
      g.strokeStyle = P.main; g.lineWidth = S * 0.09; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
      g.strokeStyle = "rgba(0,0,0,.12)"; g.lineWidth = S * 0.06; g.beginPath(); g.arc(cx, cy, R * 0.86, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    }
  }
  // track and home columns
  const cellRect = (r, cc, fill) => { g.fillStyle = fill; g.fillRect(cc * S, r * S, S, S); };
  TRACK.forEach(([r, cc], i) => {
    let fill = th.cell;
    for (const col of COLORS) if (START[col] === i) fill = PAL[col].main;
    cellRect(r, cc, fill);
  });
  for (const col of COLORS) HOMECOL[col].forEach(([r, cc]) => {
    const P = PAL[col], hg = g.createLinearGradient(cc * S, r * S, cc * S + S, r * S + S);
    hg.addColorStop(0, P.main); hg.addColorStop(1, P.dark); cellRect(r, cc, hg);
    g.fillStyle = "rgba(255,255,255,.18)"; g.beginPath(); g.arc((cc + 0.5) * S, (r + 0.5) * S, S * 0.16, 0, 7); g.fill();
  });
  g.strokeStyle = th.line; g.lineWidth = Math.max(1, S * 0.04);
  const all = TRACK.concat(...COLORS.map((cl) => HOMECOL[cl]));
  for (const [r, cc] of all) g.strokeRect(cc * S, r * S, S, S);
  // safe squares: diyas
  for (const i of SAFE) {
    const [r, cc] = TRACK[i], isStart = COLORS.some((cl) => START[cl] === i);
    drawDiya(g, (cc + 0.5) * S, (r + 0.64) * S, S / 30, isStart);
  }
  // entry arrows into home columns
  const arrows = { red: [7, 0, 0], green: [0, 7, Math.PI / 2], yellow: [7, 14, Math.PI], blue: [14, 7, -Math.PI / 2] };
  for (const col of COLORS) {
    const [r, cc, a] = arrows[col];
    g.save(); g.translate((cc + 0.5) * S, (r + 0.5) * S); g.rotate(a); g.fillStyle = PAL[col].main;
    g.beginPath(); g.moveTo(S * 0.34, 0); g.lineTo(-S * 0.16, -S * 0.3); g.lineTo(-S * 0.04, 0); g.lineTo(-S * 0.16, S * 0.3); g.closePath(); g.fill(); g.restore();
  }
  // centre: four triangles + lotus
  const cx = 7.5 * S, cy = 7.5 * S, x0 = 6 * S, x1 = 9 * S;
  const tri = (col, pts) => {
    const P = PAL[col], tg = g.createLinearGradient(pts[0][0], pts[0][1], cx, cy); tg.addColorStop(0, P.main); tg.addColorStop(1, P.dark);
    g.fillStyle = tg; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineTo(cx, cy); g.closePath(); g.fill();
  };
  tri("red", [[x0, x0], [x0, x1]]); tri("green", [[x0, x0], [x1, x0]]); tri("yellow", [[x1, x0], [x1, x1]]); tri("blue", [[x0, x1], [x1, x1]]);
  g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = Math.max(1.5, S * 0.05);
  g.beginPath(); g.moveTo(x0, x0); g.lineTo(x1, x1); g.moveTo(x1, x0); g.lineTo(x0, x1); g.stroke();
  g.save(); g.translate(cx, cy); g.shadowColor = "rgba(0,0,0,.3)"; g.shadowBlur = S * 0.2;
  for (let k = 0; k < 8; k++) { g.save(); g.rotate((k * Math.PI) / 4 + Math.PI / 8); g.fillStyle = "#ffe0ec"; g.beginPath(); g.ellipse(0, -S * 0.5, S * 0.2, S * 0.42, 0, 0, 7); g.fill(); g.restore(); }
  g.shadowBlur = 0;
  for (let k = 0; k < 8; k++) { g.save(); g.rotate((k * Math.PI) / 4); g.fillStyle = "#fff"; g.beginPath(); g.ellipse(0, -S * 0.38, S * 0.16, S * 0.34, 0, 0, 7); g.fill(); g.restore(); }
  const cg = g.createRadialGradient(-S * 0.08, -S * 0.08, 0, 0, 0, S * 0.3); cg.addColorStop(0, "#fff3a0"); cg.addColorStop(1, "#f0a800");
  g.fillStyle = cg; g.beginPath(); g.arc(0, 0, S * 0.28, 0, 7); g.fill(); g.restore();
  g.strokeStyle = "rgba(0,0,0,.3)"; g.lineWidth = 2; g.strokeRect(1, 1, B - 2, B - 2);
  return { c, pad };
}

// ---- tokens (pre-rendered sprites) ----
const spriteCache = new Map();
function tokenSprite(color, r) {
  const key = color + "|" + Math.round(r * 4);
  let s = spriteCache.get(key); if (s) return s;
  const w = Math.ceil(r * 2.4), h = Math.ceil(r * 2.9), c = document.createElement("canvas");
  c.width = Math.ceil(w * DPR); c.height = Math.ceil(h * DPR);
  const g = c.getContext("2d"); g.scale(DPR, DPR); g.translate(w / 2, h * 0.8);
  const P = PAL[color], lw = r * 0.16;
  const silhouette = () => {
    g.beginPath(); g.ellipse(0, 0, r * 0.95, r * 0.42, 0, 0, 7);
    g.moveTo(-r * 0.62, -r * 0.05); g.bezierCurveTo(-r * 0.5, -r * 0.5, -r * 0.24, -r * 0.62, -r * 0.24, -r * 0.95);
    g.lineTo(r * 0.24, -r * 0.95); g.bezierCurveTo(r * 0.24, -r * 0.62, r * 0.5, -r * 0.5, r * 0.62, -r * 0.05); g.closePath();
    g.moveTo(r * 0.46, -r * 1.3); g.arc(0, -r * 1.3, r * 0.46, 0, 7);
  };
  g.lineJoin = "round"; g.strokeStyle = "#fff"; g.lineWidth = lw * 2; silhouette(); g.stroke();
  g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = lw * 0.6; silhouette(); g.stroke();
  const hz = (a, b) => { const q = g.createLinearGradient(-r, 0, r, 0); q.addColorStop(0, P.dark); q.addColorStop(0.35, b); q.addColorStop(0.55, a); q.addColorStop(1, P.dark); return q; };
  g.fillStyle = P.dark; g.beginPath(); g.ellipse(0, r * 0.06, r * 0.95, r * 0.4, 0, 0, 7); g.fill();
  g.fillStyle = hz(P.light, P.main); g.beginPath(); g.ellipse(0, -r * 0.04, r * 0.95, r * 0.38, 0, 0, 7); g.fill();
  g.fillStyle = hz(P.light, P.main); g.beginPath();
  g.moveTo(-r * 0.62, -r * 0.05); g.bezierCurveTo(-r * 0.5, -r * 0.5, -r * 0.24, -r * 0.62, -r * 0.24, -r * 0.95);
  g.lineTo(r * 0.24, -r * 0.95); g.bezierCurveTo(r * 0.24, -r * 0.62, r * 0.5, -r * 0.5, r * 0.62, -r * 0.05); g.closePath(); g.fill();
  g.fillStyle = P.dark; g.beginPath(); g.ellipse(0, -r * 0.92, r * 0.34, r * 0.1, 0, 0, 7); g.fill();
  const hg = g.createRadialGradient(-r * 0.16, -r * 1.46, r * 0.04, 0, -r * 1.3, r * 0.5);
  hg.addColorStop(0, P.light); hg.addColorStop(0.55, P.main); hg.addColorStop(1, P.dark);
  g.fillStyle = hg; g.beginPath(); g.arc(0, -r * 1.3, r * 0.46, 0, 7); g.fill();
  g.fillStyle = "rgba(255,255,255,.85)"; g.beginPath(); g.ellipse(-r * 0.16, -r * 1.48, r * 0.13, r * 0.09, -0.5, 0, 7); g.fill();
  s = { c, w, h, ox: w / 2, oy: h * 0.8 }; spriteCache.set(key, s); return s;
}
function drawToken(color, x, y, scale, lift) {
  const r = cs * 0.4 * scale, X = sx(x), base = sy(y) + r * 0.42;
  ctx.fillStyle = `rgba(0,0,0,${0.32 - Math.min(0.2, lift / cs * 0.2)})`;
  ctx.beginPath(); ctx.ellipse(X, base + r * 0.1, r * 0.95 * (1 - Math.min(0.3, lift / cs * 0.3)), r * 0.36, 0, 0, 7); ctx.fill();
  const s = tokenSprite(color, cs * 0.4), k = scale;
  ctx.drawImage(s.c, X - s.ox * k, base - lift - s.oy * k, s.w * k, s.h * k);
}

// ---- dice ----
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
function drawDie(x, y, s, v, now, o = {}) {
  ctx.save(); ctx.translate(x, y);
  let ang = 0, lift = 0, sc = 1;
  if (o.rolling) { const e = Math.max(0, now - o.rollT0) / 1000; ang = e * 16; lift = Math.abs(Math.sin(e * 13)) * s * 0.28; v = 1 + ((Math.floor(e * 20) * 7 + 3) % 6); sc = 1.08; }
  else if (o.landT) { const k = Math.max(0, (now - o.landT) / 260); if (k < 1) sc = 1 + Math.sin(k * Math.PI) * 0.16; }
  ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(0, s * 0.56, s * 0.5 * (1 - lift / s * 0.6), s * 0.1, 0, 0, 7); ctx.fill();
  ctx.translate(0, -lift); ctx.rotate(ang); ctx.scale(sc, sc);
  if (o.glow) { ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 14 + Math.sin(now / 160) * 8; }
  ctx.fillStyle = "#c7b296"; rr(ctx, -s / 2, -s / 2 + s * 0.07, s, s, s * 0.22); ctx.fill(); ctx.shadowBlur = 0;
  const fg = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2); fg.addColorStop(0, "#ffffff"); fg.addColorStop(1, "#efe4d2");
  ctx.fillStyle = fg; rr(ctx, -s / 2, -s / 2, s, s * 0.95, s * 0.22); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.12)"; ctx.lineWidth = 1; ctx.stroke();
  for (const [a, b] of PIPS[v] || PIPS[6]) {
    const px = a * s * 0.26, py = b * s * 0.25 - s * 0.02, pr = s * 0.085;
    const pg = ctx.createRadialGradient(px - pr * 0.3, py - pr * 0.3, 0, px, py, pr);
    pg.addColorStop(0, v === 1 ? "#ff6b5e" : "#5a2a3a"); pg.addColorStop(1, v === 1 ? "#b3201a" : "#1d0610");
    ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, py, v === 1 ? pr * 1.5 : pr, 0, 7); ctx.fill();
  }
  ctx.restore();
}

// ---- pointing hand + speech bubble (onboarding) ----
function drawHand(x, y, now, flip) {
  const t = now / 1000, bob = 0.5 + 0.5 * Math.sin(t * 6), k = (t * 1.1) % 1;
  ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 6 + k * 26, 0, 7); ctx.stroke();
  ctx.save(); ctx.translate(x, y); if (flip) ctx.rotate(Math.PI);
  ctx.translate(4, 6 + bob * 10); ctx.rotate(-0.3);
  const all = [[-7, 0, 14, 42, 7], [6, 22, 12, 24, 6], [16, 26, 11, 22, 5.5], [-9, 28, 35, 30, 11]];
  ctx.lineJoin = "round"; ctx.fillStyle = "#2a0616";
  for (const [a, b, w, h, r] of all) { rr(ctx, a - 3, b - 3, w + 6, h + 6, r + 3); ctx.fill(); }
  ctx.beginPath(); ctx.ellipse(-12, 42, 10, 14, -0.6, 0, 7); ctx.fill();
  ctx.fillStyle = "#fff";
  for (const [a, b, w, h, r] of all) { rr(ctx, a, b, w, h, r); ctx.fill(); }
  ctx.beginPath(); ctx.ellipse(-12, 42, 7, 11, -0.6, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.12)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-3, 8); ctx.lineTo(3, 8); ctx.stroke();
  ctx.restore();
}
function drawBubble(text, x, y) {
  ctx.font = `bold ${land ? 16 : 14}px "Trebuchet MS", sans-serif`;
  const w = ctx.measureText(text).width + 26, h = land ? 36 : 32;
  const bxp = clamp(x - w / 2, 8, VW - w - 8), byp = clamp(y - h, TOP + 4, VH - h - 4);
  ctx.fillStyle = "rgba(30,4,16,.92)"; ctx.strokeStyle = "#ffc94a"; ctx.lineWidth = 2.5;
  rr(ctx, bxp, byp, w, h, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff2c8"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, bxp + w / 2, byp + h / 2 + 1);
}

// ---- player cards ----
function drawCards(now) {
  const th = theme(), t = now / 1000;
  for (const pl of G.players) {
    const g = cardGeo(pl.color), { x, y } = g, P = PAL[pl.color], active = G.players[G.turn] === pl && !G.over;
    ctx.save();
    if (active) { ctx.shadowColor = P.main; ctx.shadowBlur = 18 + Math.sin(t * 5) * 7; }
    const bgr = ctx.createLinearGradient(0, y, 0, y + cardH); bgr.addColorStop(0, th.card[0]); bgr.addColorStop(1, th.card[1]);
    ctx.fillStyle = bgr; rr(ctx, x, y, cardW, cardH, 16); ctx.fill(); ctx.restore();
    ctx.lineWidth = active ? 3.5 : 2; ctx.strokeStyle = active ? P.main : "rgba(255,255,255,.14)";
    rr(ctx, x + 1, y + 1, cardW - 2, cardH - 2, 15); ctx.stroke();
    if (!active) { ctx.fillStyle = P.main; rr(ctx, x + 10, y + cardH - 4, cardW - 20, 3, 2); ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1; }
    // avatar medallion
    const { ar, ax, ay } = g;
    const ag = ctx.createRadialGradient(ax - ar * 0.3, ay - ar * 0.3, ar * 0.1, ax, ay, ar);
    ag.addColorStop(0, P.light); ag.addColorStop(0.6, P.main); ag.addColorStop(1, P.dark);
    ctx.fillStyle = "#f5c04a"; ctx.beginPath(); ctx.arc(ax, ay, ar + 3, 0, 7); ctx.fill();
    ctx.fillStyle = ag; ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 7); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const label = pl.name === "You" ? "YOU" : save.setup.mode === "local" && pl.seat ? "P" + pl.seat : pl.name[0];
    ctx.font = `900 ${label.length > 2 ? ar * 0.62 : ar * 0.95}px "Trebuchet MS", sans-serif`;
    ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.fillText(label, ax + 1, ay + 2); ctx.fillStyle = "#fff"; ctx.fillText(label, ax, ay + 1);
    // name + progress pips
    const tx = ax + ar + (g.compact ? 8 : 12), maxW = g.dx - g.dieS / 2 - tx - 6;
    ctx.textAlign = "left"; ctx.fillStyle = "#fff";
    ctx.font = `bold ${g.compact ? 14 : Math.min(18, cardH * 0.19)}px "Trebuchet MS", sans-serif`;
    let nm = pl.name; while (ctx.measureText(nm).width > maxW && nm.length > 2) nm = nm.slice(0, -1);
    ctx.fillText(nm, tx, ay - cardH * 0.15);
    const home = pl.tokens.filter((q) => q === HOME_P).length, pr = g.compact ? 4.5 : 6, gap = pr * 2.7;
    for (let k = 0; k < 4; k++) {
      const px = tx + pr + k * gap, py = ay + cardH * 0.17;
      ctx.fillStyle = k < home ? P.main : "rgba(255,255,255,.16)"; ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
      if (k < home) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.stroke(); }
    }
    if (active && !pl.human && (G.phase === "roll" || G.phase === "rolling")) {
      for (let k = 0; k < 3; k++) { ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.7 * Math.max(0, Math.sin(t * 6 - k))})`; ctx.beginPath(); ctx.arc(tx + 4 * gap + pr + 6 + k * 9, ay + cardH * 0.17, 2.6, 0, 7); ctx.fill(); }
    }
    // dice slot
    const ds = g.dieS + 10;
    ctx.fillStyle = "rgba(0,0,0,.28)"; rr(ctx, g.dx - ds / 2, g.dy - ds / 2, ds, ds, 12); ctx.fill();
    if (active) {
      const waiting = pl.human && G.phase === "roll";
      drawDie(g.dx, g.dy, g.dieS, G.dice, now, { rolling: G.rolling, rollT0: G.rollT0, landT: G.landT, glow: waiting });
    } else if (G.lastRoll[pl.color]) { ctx.globalAlpha = 0.4; drawDie(g.dx, g.dy, g.dieS * 0.72, G.lastRoll[pl.color], now); ctx.globalAlpha = 1; }
    // rank ribbon
    if (pl.rank) {
      const rx = x + cardW - 8, ry = y + 6, txt = ["", "1st", "2nd", "3rd", "4th"][pl.rank];
      ctx.font = "900 13px sans-serif"; const w = ctx.measureText(txt).width + 14;
      ctx.fillStyle = pl.rank === 1 ? "#ffcf3a" : "#d9d2c5"; rr(ctx, rx - w, ry, w, 20, 8); ctx.fill();
      ctx.fillStyle = "#3a0820"; ctx.textAlign = "center"; ctx.fillText(txt, rx - w / 2, ry + 11);
    }
  }
}

// ---- effects (positions in cell units) ----
let parts = [], rings = [], floats = [], confetti = [];
function burst(x, y, col, n) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 1.5 + Math.random() * 5; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, life: 0.6 + Math.random() * 0.5, col, sz: 2 + Math.random() * 4 }); }
}
function ringFx(x, y, col) { rings.push({ x, y, col, t0: performance.now() }); }
function floatText(x, y, text, col) { floats.push({ x: sx(x), y: sy(y), text, col, life: 1.2, big: false }); }
function floatScreen(x, y, text, col) { floats.push({ x, y, text, col, life: 1.0, big: true }); }
function drawEffects(dt, now) {
  rings = rings.filter((r) => {
    const k = Math.max(0, (now - r.t0) / 600); if (k >= 1) return false;
    ctx.strokeStyle = r.col; ctx.globalAlpha = 1 - k; ctx.lineWidth = 4 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(sx(r.x), sy(r.y), cs * (0.3 + k * 1.4), 0, 7); ctx.stroke(); ctx.globalAlpha = 1; return true;
  });
  parts = parts.filter((p) => {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 9 * dt; p.life -= dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2)); ctx.fillStyle = p.col;
    ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), p.sz * cs / 40 + 1, 0, 7); ctx.fill(); return p.life > 0;
  });
  ctx.globalAlpha = 1;
}
function drawFloats(dt) {
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  floats = floats.filter((f) => {
    f.y -= dt * (f.big ? 30 : 46); f.life -= dt;
    const pop = easeBack(Math.min(1, (1.2 - f.life) * 5));
    const size = (f.big ? 26 : Math.max(17, cs * 0.6)) * (0.6 + 0.4 * pop);
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 2.5));
    ctx.font = `900 ${size}px "Trebuchet MS", sans-serif`;
    ctx.strokeStyle = "rgba(40,4,18,.9)"; ctx.lineWidth = size * 0.22; ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.col; ctx.fillText(f.text, f.x, f.y); return f.life > 0;
  });
  ctx.globalAlpha = 1;
}
function drawBanner(now) {
  const bn = G.banner; if (!bn) return;
  const k = Math.max(0, (now - bn.t) / 2000); if (k >= 1) { G.banner = null; return; }
  const sc = easeBack(Math.min(1, k * 4)), a = k > 0.8 ? (1 - k) / 0.2 : 1, X = bx + B / 2, Y = by + B / 2;
  ctx.save(); ctx.globalAlpha = a; ctx.translate(X, Y); ctx.scale(sc, sc);
  const w = Math.min(B * 0.92, 520), h = Math.max(64, cs * 2.3);
  const gr = ctx.createLinearGradient(0, -h / 2, 0, h / 2); gr.addColorStop(0, "rgba(90,14,46,.95)"); gr.addColorStop(1, "rgba(44,4,20,.95)");
  ctx.fillStyle = gr; ctx.strokeStyle = "#f5c04a"; ctx.lineWidth = 3; rr(ctx, -w / 2, -h / 2, w, h, 16); ctx.fill(); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const fs = Math.min(cs * 0.85, 30);
  ctx.font = `900 ${fs}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "#ffe2a0"; ctx.fillText(bn.text, 0, bn.sub ? -h * 0.14 : 0);
  if (bn.sub) { ctx.font = `bold ${fs * 0.58}px "Trebuchet MS", sans-serif`; ctx.fillStyle = "#ffb43a"; ctx.fillText(bn.sub, 0, h * 0.24); }
  ctx.restore();
}
function drawConfetti(dt) {
  if (!confetti.length) for (let i = 0; i < 160; i++) confetti.push({ x: Math.random() * VW, y: -Math.random() * VH, vy: 120 + Math.random() * 160, r: Math.random() * 6, c: ["#ff3d7f", "#ffd23f", "#2fd185", "#3db8ff", "#ff8a1f"][i % 5] });
  for (const c of confetti) { c.y += c.vy * dt; c.r += dt * 4; if (c.y > VH) c.y = -10; ctx.fillStyle = c.c; ctx.save(); ctx.translate(c.x + Math.sin(c.r) * 10, c.y); ctx.rotate(c.r); ctx.fillRect(-5, -2.5, 10, 5); ctx.restore(); }
}

// ---- main render ----
function drawTokens(now, t) {
  const pl = G.players[G.turn], groups = new Map(), list = [];
  G.players.forEach((op) => op.tokens.forEach((p, ti) => {
    if (G.flyers.some((f) => f.color === op.color && f.ti === ti)) return;
    if (G.anim && G.anim.color === op.color && G.anim.ti === ti) return;
    const xy = tokenXY(op.color, p, ti), key = p < 0 || p === HOME_P ? `${op.color}${ti}${p}` : `${xy.x},${xy.y}`;
    if (!groups.has(key)) groups.set(key, []);
    const item = { pl: op, ti, p, xy }; groups.get(key).push(item); list.push(item);
  }));
  const showMov = G.phase === "move" && pl && pl.human;
  for (const [, gt] of groups) gt.forEach((it, k) => {
    const n = gt.length, off = n > 1 ? (k - (n - 1) / 2) * 0.24 : 0, sc = it.p === HOME_P ? 0.62 : n > 1 ? 0.8 : 1;
    let lift = 0;
    if (showMov && it.pl === pl && G.movable.includes(it.ti)) {
      lift = Math.abs(Math.sin(t * 6)) * cs * 0.14;
      ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 3; ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(sx(it.xy.x + off), sy(it.xy.y) + cs * 0.12, cs * (0.44 + 0.04 * Math.sin(t * 6)), 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
    }
    it.draw = { x: it.xy.x + off, y: it.xy.y, sc, lift };
  });
  list.sort((a, b) => (a.pl === pl) - (b.pl === pl) || a.draw.y - b.draw.y);
  for (const it of list) drawToken(it.pl.color, it.draw.x, it.draw.y, it.draw.sc, it.draw.lift);
  if (G.anim) {
    const A = G.anim, k = clamp((now - A.t0) / A.dur, 0, 1), e = ease(k);
    drawToken(A.color, A.from.x + (A.to.x - A.from.x) * e, A.from.y + (A.to.y - A.from.y) * e, 1, Math.sin(k * Math.PI) * cs * A.arc);
  }
  G.flyers = G.flyers.filter((f) => {
    const k = clamp((now - f.t) / 600, 0, 1), e = ease(k);
    drawToken(f.color, f.from.x + (f.to.x - f.from.x) * e, f.from.y + (f.to.y - f.from.y) * e, 1 + Math.sin(k * Math.PI) * 0.3, Math.sin(k * Math.PI) * cs * 2);
    return k < 1;
  });
}
function drawTargets(t) {
  const pl = cur(); if (G.phase !== "move" || !pl.human) return;
  for (const ti of G.movable) {
    const p = pl.tokens[ti], np = p < 0 ? 0 : p + G.dice, xy = tokenXY(pl.color, np, ti), X = sx(xy.x), Y = sy(xy.y);
    ctx.save(); ctx.strokeStyle = PAL[pl.color].dark; ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -t * 20;
    ctx.beginPath(); ctx.arc(X, Y, cs * 0.34, 0, 7); ctx.stroke(); ctx.restore();
    ctx.fillStyle = PAL[pl.color].main; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(X, Y, cs * 0.2, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  }
}
function drawYardGlow(color, t) {
  const [r0, c0] = YARD_ORIGIN[color];
  ctx.save(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.globalAlpha = 0.5 + 0.4 * Math.sin(t * 5);
  ctx.shadowColor = "#fff"; ctx.shadowBlur = 14; ctx.strokeRect(sx(c0) + 3, sy(r0) + 3, cs * 6 - 6, cs * 6 - 6); ctx.restore();
}
function drawHints(now) {
  if (!G || G.over || isModal() || busy) return;
  const pl = cur(); if (!pl.human) return;
  const idle = now - G.idleT, tut = G.tutorial;
  if (G.phase === "roll" && (tut || idle > 4500)) {
    const d = dieXY(pl), flip = d.y + 75 > VH;
    drawHand(d.x, d.y + (flip ? -d.s * 0.2 : d.s * 0.15), now, flip);
    if (tut) drawBubble(G.tutStep >= 2 && G.sixes > 0 ? "You rolled a 6: roll again!" : "Tap the dice to roll", d.x, d.y - d.s * 0.75 - (flip ? 64 : 0));
  } else if (G.phase === "move" && G.movable.length && (tut || idle > 4500)) {
    const ti = G.movable[0], xy = tokenXY(pl.color, pl.tokens[ti], ti), X = sx(xy.x), Y = sy(xy.y);
    drawHand(X, Y + cs * 0.1, now, false);
    if (tut) drawBubble(pl.tokens[ti] < 0 ? "Tap your token to bring it out" : "Tap a glowing token to move it", X, Y - cs * 1.3);
  }
}

let lastT = performance.now();
function frame(now) {
  if (!COVER) requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const t = now / 1000;
  if (G && !G.over && !adPaused) sessionPlay += dt;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (COVER) { drawCover(); return; }
  drawBackground(t, dt);
  if (G) {
    if (!boardCache) boardCache = renderBoard();
    let shx = 0, shy = 0;
    if (G.shake > 0) { G.shake -= dt; const a = G.shake * 16; shx = rnd(-a, a); shy = rnd(-a, a); }
    ctx.save(); ctx.translate(shx, shy);
    const bc = boardCache; ctx.drawImage(bc.c, bx - bc.pad, by - bc.pad, B + 2 * bc.pad, B + 2 * bc.pad);
    for (const c of COLORS) if (!G.players.some((p) => p.color === c)) { const [r0, c0] = YARD_ORIGIN[c]; ctx.fillStyle = "rgba(20,0,8,.45)"; ctx.fillRect(sx(c0), sy(r0), cs * 6, cs * 6); }
    if (!G.over && G.players[G.turn]) drawYardGlow(G.players[G.turn].color, t);
    drawTargets(t);
    drawTokens(now, t);
    drawEffects(dt, now);
    ctx.restore();
    drawCards(now);
    drawFloats(dt);
    drawHints(now);
    drawBanner(now);
    if (G.over && G.confetti) drawConfetti(dt);
  }
}

// Cover-art mode (only with ?cover in the URL): renders store thumbnails from the game's own art.
function drawCover() {
  drawBackground(0, 0);
  const lnd = VW > VH * 1.2, sq = !lnd && VW > VH * 0.85, m = Math.min(VW, VH);
  const Bx = lnd ? VH * 0.86 : sq ? VH * 0.6 : Math.min(VW * 0.9, VH * 0.58);
  FW = Math.round(Bx * 0.026); B = Bx - 2 * FW; cs = B / 15;
  if (!boardCache) boardCache = renderBoard();
  const cx = lnd ? VW * 0.66 : sq ? VW * 0.57 : VW / 2, cy = lnd ? VH * 0.54 : sq ? VH * 0.63 : VH * 0.63;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.07);
  const bc = boardCache; ctx.drawImage(bc.c, -B / 2 - bc.pad, -B / 2 - bc.pad, B + 2 * bc.pad, B + 2 * bc.pad);
  bx = -B / 2; by = -B / 2;
  const toks = { red: [3, 56, -1, -1], green: [16, 9, -1, 56], yellow: [29, 31, -1, -1], blue: [44, 53, 0, -1] };
  for (const c of COLORS) toks[c].forEach((p, i) => { const xy = tokenXY(c, p, i); drawToken(c, xy.x, xy.y, p === HOME_P ? 0.62 : 1.2, 0); });
  const hx = tokenXY("blue", 44, 0);
  ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 5; ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 18;
  ctx.beginPath(); ctx.arc(sx(hx.x), sy(hx.y) + cs * 0.12, cs * 0.6, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.restore();
  drawDie(lnd ? VW * 0.29 : sq ? VW * 0.14 : VW * 0.2, lnd ? VH * 0.75 : sq ? VH * 0.52 : VH * 0.3, m * (lnd ? 0.19 : sq ? 0.15 : 0.16), 6, 0, { glow: true });
  const fs = m * (lnd ? 0.19 : sq ? 0.13 : 0.17), tx = lnd ? VW * 0.2 : VW / 2;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  [["LUDO", lnd ? VH * 0.24 : VH * 0.09, fs, ["#fff6d6", "#ffd27a"]], ["UTSAV", (lnd ? VH * 0.24 : VH * 0.09) + fs * 0.92, fs * 0.95, ["#ffd23f", "#ff7a1f"]]]
    .forEach(([txt, y, size, cols]) => {
      ctx.font = `900 ${size}px "Trebuchet MS", "Arial Black", sans-serif`;
      ctx.lineWidth = size * 0.17; ctx.strokeStyle = "#3a0820"; ctx.strokeText(txt, tx, y);
      const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2); g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
      ctx.fillStyle = g; ctx.fillText(txt, tx, y);
    });
  if (lnd) for (let i = 0; i < 5; i++) drawDiya(ctx, VW * 0.07 + i * m * 0.09, VH - m * 0.07, m / 250, false);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
function pickToken(x, y) {
  const pl = cur(); let best = -1, bd = 1e9;
  for (const ti of G.movable) {
    const p = pl.tokens[ti], from = tokenXY(pl.color, p, ti), to = tokenXY(pl.color, p < 0 ? 0 : p + G.dice, ti);
    for (const xy of [from, to]) { const d = Math.hypot(sx(xy.x) - x, sy(xy.y) - y); if (d < bd) { bd = d; best = ti; } }
  }
  return bd < cs * 0.85 ? best : -1;
}
function overDie(pl, x, y) { const [cx, cy] = cards[pl.color]; return x >= cx && x <= cx + cardW && y >= cy && y <= cy + cardH; }
const onBoard = (x, y) => x >= bx && x <= bx + B && y >= by && y <= by + B;
cv.addEventListener("pointerdown", (e) => {
  e.preventDefault(); Snd.ensure();
  if (!G || G.over || busy || isModal()) return;
  const pl = cur(); if (!pl.human) return;
  const x = e.clientX, y = e.clientY;
  if (G.phase === "roll") { if (overDie(pl, x, y) || onBoard(x, y)) roll(); return; }
  if (G.phase === "move") { const ti = pickToken(x, y); if (ti >= 0) moveToken(ti); }
});
cv.addEventListener("pointermove", (e) => {
  let hot = false;
  if (G && !G.over && !busy && !isModal() && cur().human) {
    if (G.phase === "roll") hot = overDie(cur(), e.clientX, e.clientY) || onBoard(e.clientX, e.clientY);
    else if (G.phase === "move") hot = pickToken(e.clientX, e.clientY) >= 0;
  }
  cv.style.cursor = hot ? "pointer" : "default";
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
function setStatus(s) { const el = $("status"); el.textContent = s; el.classList.toggle("empty", !s); }
let toastT = 0;
function toast(s, ms = 1900) { const el = $("toast"); el.textContent = s; el.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), ms); }
function updateMuteIcon() {
  const b = $("muteBtn"); if (!b) return; const on = !save.muted;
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
const TROPHY = `<svg class="trophy" viewBox="0 0 64 64"><path d="M18 8h28v14a14 14 0 0 1-28 0z" fill="#ffcf3a" stroke="#b8860b" stroke-width="2.5"/><path d="M18 12H9v4a10 10 0 0 0 10 10M46 12h9v4a10 10 0 0 1-10 10" fill="none" stroke="#ffcf3a" stroke-width="4"/><rect x="28" y="35" width="8" height="10" fill="#e0a92a"/><rect x="19" y="45" width="26" height="9" rx="3" fill="#8a3418"/><path d="M26 15l3 0" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/></svg>`;
function showSetup() {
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
    Snd.ensure(); Snd.play("click");
    sg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    const name = sg.dataset.name; save.setup[name] = name === "players" ? +b.dataset.v : b.dataset.v; sync(); writeSave();
  }));
  $("quickT").onclick = () => { Snd.ensure(); Snd.play("click"); save.setup.quick = !save.setup.quick; $("quickT").querySelector(".sw").classList.toggle("on", save.setup.quick); writeSave(); };
  $("playBtn").onclick = () => { Snd.ensure(); Snd.play("click"); closeModal(); newMatch(); };
  $("rulesBtn").onclick = () => { Snd.play("click"); showRules(() => showSetup()); };
  $("themeBtn").onclick = () => { Snd.play("click"); showThemes(() => showSetup()); };
  sync();
}
function showRules(back) {
  openModal(`<h2>How to play</h2><ul class="rules">
    <li>Tap the <b>dice</b> to roll (or press Space). Tap a <b>glowing token</b> to move it.</li>
    <li>Roll a <b>6</b> to bring a token out of your yard.</li>
    <li>A <b>6</b> gives you another roll. Three 6s in a row lose your turn.</li>
    <li>Land on an opponent's token to <b>capture</b> it: it goes back to their yard and you roll again.</li>
    <li>Squares with a <b>diya lamp</b> are safe: no captures there.</li>
    <li>Go around the board, up your coloured path, and into the centre. You need the exact number to finish.</li>
    <li>Get all <b>4 tokens home</b> first to win!</li></ul>
    <button class="big-btn" id="okBtn">Got it</button>`);
  $("okBtn").onclick = () => { Snd.play("click"); back ? back() : closeModal(); };
}
function showThemes(back) {
  openModal(`<h2>Board themes</h2><div class="sub">Earn coins by playing. Wins give the most!</div>
    <div class="themes">${THEMES.map((t) => {
      const own = save.owned.includes(t.id), sel = save.theme === t.id;
      return `<button class="theme ${sel ? "sel" : ""}" data-id="${t.id}"><div class="sw8" style="background:radial-gradient(circle,${t.bg[0]},${t.bg[1]});border:3px solid ${t.frame[1]}"></div>${t.name}
        <div class="cost">${sel ? "Selected" : own ? "Owned" : `<i class="coin"></i>${t.cost}`}</div></button>`;
    }).join("")}</div><button class="big-btn" id="okBtn">Done</button>`);
  document.querySelectorAll("#card .theme").forEach((b) => b.onclick = () => {
    const t = THEMES.find((x) => x.id === b.dataset.id);
    if (!save.owned.includes(t.id)) {
      if (save.coins < t.cost) { Snd.play("error"); toast(`Need ${t.cost - save.coins} more coins`); return; }
      save.coins -= t.cost; save.owned.push(t.id); Snd.play("home");
    } else Snd.play("click");
    save.theme = t.id; boardCache = null; bgCache = null; writeSave(); updateCoins(); showThemes(back);
  });
  $("okBtn").onclick = () => { Snd.play("click"); back ? back() : closeModal(); };
}
function showMenu() {
  if (!G || G.over) return;
  SDK.gameplayStop();
  openModal(`<h2>Paused</h2>
    <button class="big-btn" id="resBtn">▶ Resume</button>
    <div class="toggle" id="musT"><div>Music</div><div class="sw ${save.music ? "on" : ""}"></div></div>
    <div class="toggle" id="sndT"><div>Sound</div><div class="sw ${!save.muted ? "on" : ""}"></div></div>
    <div class="row-btns"><button id="newBtn">New game</button><button class="alt" id="rulesBtn">How to play</button></div>
    <div class="row-btns"><button id="themeBtn">Board themes</button></div>`);
  const resume = () => { closeModal(); SDK.gameplayStart(); };
  $("resBtn").onclick = () => { Snd.play("click"); resume(); };
  $("musT").onclick = () => { save.music = !save.music; writeSave(); Snd.apply(); $("musT").querySelector(".sw").classList.toggle("on", save.music); };
  $("sndT").onclick = () => { save.muted = !save.muted; writeSave(); Snd.apply(); $("sndT").querySelector(".sw").classList.toggle("on", !save.muted); };
  $("newBtn").onclick = () => { Snd.play("click"); G.over = true; showSetup(); };
  $("rulesBtn").onclick = () => { Snd.play("click"); showRules(showMenu); };
  $("themeBtn").onclick = () => { Snd.play("click"); showThemes(showMenu); };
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
      save.wins++; G.confetti = true; Snd.play("win"); SDK.happytime();
      if (save.lastWinDay !== today()) { save.lastWinDay = today(); reward += 100; note = "Includes +100 first win of the day!"; }
    }
  } else { G.confetti = true; Snd.play("win"); reward = 20; }
  save.games++; save.coins += reward; writeSave(); updateCoins();
  setStatus(me ? (me.rank === 1 ? "You won!" : `You finished #${me.rank}`) : `${ranked[0].name} wins!`);
  // natural break: request a midgame ad before showing results
  if (CONFIG.midgameAds && sessionPlay > CONFIG.firstAdAfterSec) {
    adPaused = true;
    await SDK.requestAd("midgame", () => { Snd.adMuted = true; Snd.apply(); });
    Snd.adMuted = false; Snd.apply(); adPaused = false;
  }
  const won = me ? me.rank === 1 : true;
  const title = me ? (me.rank === 1 ? "You won!" : `You finished #${me.rank}`) : `${ranked[0].name} wins!`;
  openModal(`${won ? TROPHY : ""}<h2>${title}</h2>
    <div class="ranks">${ranked.map((p) => `<div class="rank ${p === me ? "me" : ""}"><span class="pos">${["", "1st", "2nd", "3rd", "4th"][p.rank]}</span>
      <span class="dot" style="background:${PAL[p.color].main}"></span><span class="nm">${p.name}</span><span>${p.tokens.filter((q) => q === HOME_P).length}/4 home</span></div>`).join("")}</div>
    <div class="reward"><i class="coin"></i>+${reward}</div><div class="reward-note">${note || (me ? `Captures: ${me.captures} · Total wins: ${save.wins}` : "")}</div>
    ${CONFIG.rewardedAds && me ? `<div class="row-btns"><button id="dblBtn"><span class="vid"></span>Double coins</button></div>` : ""}
    <button class="big-btn" id="againBtn">▶ Play again</button>
    <div class="row-btns"><button class="alt" id="setupBtn">Change game</button><button id="themeBtn">Board themes</button></div>`);
  $("againBtn").onclick = () => { Snd.play("click"); closeModal(); newMatch(); };
  $("setupBtn").onclick = () => { Snd.play("click"); showSetup(); };
  $("themeBtn").onclick = () => { Snd.play("click"); showThemes(() => endMatchScreen()); };
  const dbl = $("dblBtn");
  if (dbl) dbl.onclick = async () => {
    dbl.disabled = true;
    const ok = await SDK.requestAd("rewarded", () => { Snd.adMuted = true; Snd.apply(); });
    Snd.adMuted = false; Snd.apply();
    if (ok) { save.coins += reward; writeSave(); updateCoins(); toast(`+${reward} bonus coins!`); } else toast("No ad available right now");
    dbl.remove();
  };
  endMatchScreen = () => { closeModal(); showSetup(); };
}
let endMatchScreen = () => showSetup();

$("muteBtn").onclick = () => { Snd.ensure(); save.muted = !save.muted; writeSave(); Snd.apply(); };
$("menuBtn").onclick = () => { Snd.ensure(); Snd.play("click"); if (G && !G.over) showMenu(); else showSetup(); };

// ---------------------------------------------------------------------------
// Boot: new players land straight in a match with on-board hints; returning players get the setup card.
// ---------------------------------------------------------------------------
async function boot() {
  await SDK.init();
  SDK.loadingStart();
  resize(); loadSave(); updateCoins(); updateMuteIcon();
  SDK.onSettings(() => Snd.apply());
  SDK.loadingStop();
  setStatus("");
  if (COVER) { requestAnimationFrame(frame); return; }
  if (!save.tut && !save.games) newMatch();
  else {
    G = { players: COLORS.map((c) => ({ color: c, human: false, name: c === "blue" ? "You" : PAL[c].name, tokens: [-1, -1, -1, -1], rank: 0 })), turn: 3, dice: 6, rolling: false, phase: "idle", movable: [], over: true, flyers: [], anim: null, lastRoll: {}, shake: 0 };
    showSetup();
  }
  requestAnimationFrame(frame);
}
if (DEBUG) window.__lu = { get G() { return G; }, roll, moveToken, newMatch, save: () => save, showSetup, Snd, endMatch };
boot();
})();
