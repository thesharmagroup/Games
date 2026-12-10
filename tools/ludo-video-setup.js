(() => {
  const L = window.__lu, s = L.save();
  s.setup = { mode: 'cpu', players: 4, level: 'smart', quick: false };
  s.tut = 1; s.games = Math.max(1, s.games); L.newMatch();
  const G = L.G;
  const pos = { blue: [6, 22, -1, 52], red: [10, 31, -1, -1], green: [2, 18, 40, -1], yellow: [15, -1, -1, 54] };
  G.players.forEach(pl => pl.tokens = pos[pl.color].slice());
  window.__caps = 0;
  const queue = [0.01, 0.95];            // human: 1 (captures red), then bonus 6
  const R = Math.random;
  Math.random = function () { const st = new Error().stack || ''; if (/at roll /.test(st)) { if (queue.length) return queue.shift(); return R() < 0.28 ? 0.95 : R(); } return R(); };
  const START = { red: 0, green: 13, yellow: 26, blue: 39 }, SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
  setInterval(() => {
    const G = L.G; if (G.over) return; const pl = G.players[G.turn]; if (!pl.human || G.phase === 'anim') return;
    if (G.phase === 'roll') return L.roll();
    if (G.phase !== 'move') return;
    let pick = G.movable[G.movable.length - 1];
    for (const ti of G.movable) {
      const p = pl.tokens[ti], np = p < 0 ? 0 : p + G.dice; if (np > 50) continue;
      const a = (START.blue + np) % 52; if (SAFE.includes(a)) continue;
      if (G.players.some(o => o !== pl && o.tokens.some(q => q >= 0 && q <= 50 && (START[o.color] + q) % 52 === a))) pick = ti;
    }
    L.moveToken(pick);
  }, 400);
})();
