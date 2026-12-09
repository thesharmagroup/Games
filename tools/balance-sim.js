// Simulates a greedy player to check Core Diver pacing: node tools/balance-sim.js [tapsPerSec] [planet]
const E = require("../core-diver/economy.js");
const TPS = +(process.argv[2] || 2), PLANET = +(process.argv[3] || 0);
let s = E.newState(); s.planet = PLANET;
const income = (st) => { const L = E.layerAt(st.depth); return (E.dps(st) + E.tap(st) * TPS) / E.hardness(L, st.planet) * E.value(L, st.planet) * E.moneyMult(st); };
const clone = (o) => JSON.parse(JSON.stringify(o));
function buyBest() {
  for (;;) {
    const base = income(s); let best = null, bestScore = 0;
    const cands = [];
    E.GENS.forEach((g, i) => cands.push({ cost: E.genCost(i, s.gens[i]), apply: (t) => t.gens[i]++ }));
    E.UPGRADES.forEach((u, i) => { if (u.id !== "battery" && s.ups[u.id] < u.max) cands.push({ cost: E.upCost(i, s.ups[u.id]), apply: (t) => t.ups[u.id]++ }); });
    for (const c of cands) {
      const t = clone(s); c.apply(t); const gain = income(t) - base;
      const score = gain / c.cost / (1 + c.cost / Math.max(base, 1e-9) / 60); // prefer things affordable soon
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best || best.cost > s.money) return;
    s.money -= best.cost; best.apply(s);
  }
}
let t = 0, lastLayer = -1; const out = [];
while (s.depth < E.CORE_DEPTH && t < 3600 * 20) {
  const dmg = E.dps(s) + E.tap(s) * TPS;
  s.money += E.dig(s, dmg); t++;
  buyBest();
  const L = E.layerAt(s.depth);
  if (L !== lastLayer) { out.push(`${(t / 60).toFixed(1).padStart(6)} min  layer ${L} ${E.LAYERS[L].name.padEnd(15)} gens=${s.gens.join(",")} ups=${Object.values(s.ups).join(",")}`); lastLayer = L; }
}
out.push(`${(t / 60).toFixed(1).padStart(6)} min  CORE (depth ${s.depth.toFixed(0)})`);
console.log(out.join("\n"));
