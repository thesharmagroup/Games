/* Core Diver - economy & content data. Pure functions, shared by the game and the balance sim. */
(function (root) {
"use strict";

// Each layer: length in meters, colours [main, dark, accent], relics found there.
const LAYERS = [
  { name: "Topsoil",          len: 40,  col: ["#7b5230", "#5a3a20", "#9c6b3f"], relics: ["Lost Coin", "Rusty Key"] },
  { name: "Red Clay",         len: 80,  col: ["#a5523a", "#7a3826", "#c9714f"], relics: ["Clay Pot", "Ammonite"] },
  { name: "Limestone",        len: 120, col: ["#b7ab8c", "#8d8266", "#d6ccae"], relics: ["Trilobite", "Fossil Fern"] },
  { name: "Granite",          len: 180, col: ["#6c6f7a", "#4b4e57", "#8f939e"], relics: ["Dino Tooth", "Ancient Gear"] },
  { name: "Crystal Caves",    len: 250, col: ["#3d3270", "#2a2252", "#7fe6ff"], relics: ["Singing Geode", "Glow Crystal"] },
  { name: "The Lost City",    len: 330, col: ["#6b5a3a", "#4a3d26", "#ffcf4a"], relics: ["Golden Mask", "Stone Tablet"] },
  { name: "Magma Rivers",     len: 420, col: ["#3a1a14", "#24100c", "#ff6a1f"], relics: ["Fire Opal", "Obsidian Blade"] },
  { name: "Fungus Kingdom",   len: 520, col: ["#2d2340", "#1c162a", "#8dff6a"], relics: ["Glowcap", "Spore Lantern"] },
  { name: "Iron Mantle",      len: 640, col: ["#4a3b3b", "#322626", "#c27b5a"], relics: ["Meteorite", "Old Robot Head"] },
  { name: "Diamond Belt",     len: 780, col: ["#1d3346", "#13222f", "#bff6ff"], relics: ["Giant Diamond", "Alien Cube"] },
  { name: "Outer Core",       len: 950, col: ["#5a2a08", "#3b1a04", "#ffd23a"], relics: ["Plasma Pearl", "Star Map"] },
];
const LAYER_START = [];
{ let d = 0; for (const l of LAYERS) { LAYER_START.push(d); d += l.len; } }
const CORE_DEPTH = LAYER_START[LAYERS.length - 1] + LAYERS[LAYERS.length - 1].len;

const ALL_RELICS = [];
LAYERS.forEach((l, i) => l.relics.forEach((name) => ALL_RELICS.push({ name, layer: i })));

const GENS = [
  { id: "shovel",  name: "Shovel Bot",      cost: 15,   dps: 1,     col: "#ffd23f" },
  { id: "jack",    name: "Jackhammer Jim",  cost: 120,  dps: 6,     col: "#ff8a3d" },
  { id: "steam",   name: "Steam Drill",     cost: 1.4e3, dps: 40,   col: "#c0c6d0" },
  { id: "laser",   name: "Laser Mole",      cost: 1.8e4, dps: 280,  col: "#ff4d6d" },
  { id: "worm",    name: "Plasma Worm",     cost: 2.6e5, dps: 2000, col: "#b46bff" },
  { id: "auger",   name: "Quantum Auger",   cost: 4e6,   dps: 15000, col: "#4de1ff" },
  { id: "gravity", name: "Gravity Spinner", cost: 7e7,   dps: 1.2e5, col: "#7dff9a" },
  { id: "star",    name: "Star Eater",      cost: 1.4e9, dps: 1.1e6, col: "#ffffff" },
];
const GEN_GROWTH = 1.15;
const MILESTONES = [10, 25, 50, 100, 150, 200, 300, 400, 500];

const UPGRADES = [
  { id: "pick",     name: "Power Pickaxe", desc: "Stronger taps",           base: 25,   growth: 1.55, max: 200 },
  { id: "refinery", name: "Ore Refinery",  desc: "+50% money from ore",     base: 400,  growth: 3.2,  max: 60 },
  { id: "bit",      name: "Titan Drill Bit", desc: "+30% robot digging speed", base: 1500, growth: 4,  max: 60 },
  { id: "battery",  name: "Robot Battery", desc: "+1h offline digging",     base: 3000, growth: 8,    max: 10 },
];

const E = {
  LAYERS, LAYER_START, CORE_DEPTH, ALL_RELICS, GENS, UPGRADES, MILESTONES,

  layerAt(depth) {
    for (let i = LAYERS.length - 1; i >= 0; i--) if (depth >= LAYER_START[i]) return i;
    return 0;
  },
  // HP needed to dig one meter
  hardness(layer, planet) { return 5 * Math.pow(4.5, layer) * Math.pow(2.5, planet); },
  // money per meter dug (before refinery)
  value(layer, planet) { return 2 * Math.pow(2.8, layer) * Math.pow(2.5, planet); },

  genCost(g, owned, n = 1) {
    const c = GENS[g].cost * Math.pow(GEN_GROWTH, owned);
    return n === 1 ? c : c * (Math.pow(GEN_GROWTH, n) - 1) / (GEN_GROWTH - 1);
  },
  maxAffordable(g, owned, money) {
    const c = GENS[g].cost * Math.pow(GEN_GROWTH, owned);
    if (money < c) return 0;
    return Math.floor(Math.log(money * (GEN_GROWTH - 1) / c + 1) / Math.log(GEN_GROWTH));
  },
  genMult(owned) { let m = 1; for (const t of MILESTONES) if (owned >= t) m *= 2; return m; },
  nextMilestone(owned) { for (const t of MILESTONES) if (owned < t) return t; return null; },
  upCost(u, lvl) { return UPGRADES[u].base * Math.pow(UPGRADES[u].growth, lvl); },

  relicMult(s) { let n = 0; for (const k in s.relics) n += s.relics[k]; return 1 + 0.1 * n; },
  planetMult(s) { return Math.pow(3, s.planet); },
  genDps(s, g) {
    return GENS[g].dps * s.gens[g] * E.genMult(s.gens[g]) * (1 + 0.3 * s.ups.bit) * E.relicMult(s) * E.planetMult(s);
  },
  dps(s) { let d = 0; for (let g = 0; g < GENS.length; g++) d += E.genDps(s, g); return d * (s.boostT > 0 ? 2 : 1); },
  tap(s) {
    const lvl = s.ups.pick;
    return ((1 + 2 * lvl) * (1 + 0.1 * lvl) * E.relicMult(s) * E.planetMult(s) + E.dps(s) * 0.05) * (s.boostT > 0 ? 2 : 1);
  },
  moneyMult(s) { return 1 + 0.5 * s.ups.refinery; },
  offlineCapSec(s) { return (2 + s.ups.battery) * 3600; },

  // Apply `dmg` digging damage. Returns money earned; mutates s.depth.
  dig(s, dmg) {
    let money = 0;
    while (dmg > 0 && s.depth < CORE_DEPTH) {
      const L = E.layerAt(s.depth);
      const end = LAYER_START[L] + LAYERS[L].len;
      const h = E.hardness(L, s.planet);
      const meters = Math.min(dmg / h, end - s.depth);
      s.depth += meters;
      if (s.depth > end - 1e-9) s.depth = end;   // snap to boundary
      money += meters * E.value(L, s.planet) * E.moneyMult(s);
      dmg -= meters * h;
      if (meters <= 0) break;
    }
    return money;
  },

  newState() {
    return {
      v: 1, money: 0, gems: 5, depth: 0, planet: 0,
      gens: GENS.map(() => 0), ups: { pick: 0, refinery: 0, bit: 0, battery: 0 },
      relics: {}, boostT: 0, lastSeen: Date.now(), lastGift: "", streak: 0, totalPlay: 0, tut: 0,
      stats: { taps: 0, maxDepth: 0 },
    };
  },
  // Reset for next planet (keeps relics, gems, planet count +1)
  nextPlanet(s) {
    const n = E.newState();
    n.planet = s.planet + 1; n.relics = s.relics; n.gems = s.gems; n.lastGift = s.lastGift; n.streak = s.streak; n.tut = s.tut;
    n.totalPlay = s.totalPlay; n.stats = s.stats;
    return n;
  },
};

if (typeof module !== "undefined" && module.exports) module.exports = E;
else root.Economy = E;
})(this);
