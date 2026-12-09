// Renders Core Diver store covers using the game's own art. Serve core-diver/ on :8766 first.
// node tools/core-diver-covers.js
const { chromium } = require('playwright');
const OUT = __dirname + '/../core-diver/marketing/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 800, height: 600 } });
  await p.goto('http://localhost:8766/index.html?debug'); await p.waitForTimeout(800);
  for (const [name, W, H] of [['cover-landscape-1920x1080', 1920, 1080], ['cover-portrait-800x1200', 800, 1200], ['cover-square-800x800', 800, 800]]) {
    const data = await p.evaluate(([W, H]) => {
      const A = window.__cd.art, E = window.__cd.E;
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
      const m = Math.min(W, H), land = W > H, sc = m / 520;
      const skyH = H * (land ? 0.2 : 0.16);
      g.fillStyle = '#4a1d06'; g.fillRect(0, 0, W, H);
      // sky
      const sky = g.createLinearGradient(0, 0, 0, skyH); sky.addColorStop(0, '#4aa8ff'); sky.addColorStop(1, '#bfe6ff');
      g.fillStyle = sky; g.fillRect(0, 0, W, skyH);
      g.fillStyle = '#5fbf5a'; g.beginPath(); g.moveTo(0, skyH); for (let x = 0; x <= W + 40; x += 40) g.lineTo(x, skyH - 20 * sc - Math.sin(x * 0.006) * 14 * sc); g.lineTo(W, skyH); g.fill();
      // strata: compressed cross-section of all layers, each band uses its pattern (scaled)
      const bands = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10], bandTop = skyH, bandBot = H * 0.86, bh = (bandBot - bandTop) / bands.length;
      bands.forEach((L, k) => {
        g.save(); g.translate(0, bandTop + k * bh); g.scale(1.6 * sc / 1.6, 1.6 * sc / 1.6);
        g.fillStyle = A.patterns[L]; g.fillRect(0, 0, W / sc, bh / sc + 2); g.restore();
        g.fillStyle = E.LAYERS[L].col[1]; g.beginPath(); g.moveTo(0, bandTop + k * bh);
        for (let x = 0; x <= W + 20; x += 20) g.lineTo(x, bandTop + k * bh + 4 * sc + Math.sin(x * 0.02 + k) * 4 * sc); g.lineTo(W, bandTop + k * bh); g.fill();
      });
      // core glow + egg
      const cx = land ? W * 0.36 : W * 0.5, ey = H * 0.97;
      const gr = g.createRadialGradient(cx, ey, 20 * sc, cx, ey, 260 * sc); gr.addColorStop(0, 'rgba(255,244,194,1)'); gr.addColorStop(0.35, 'rgba(255,180,58,.9)'); gr.addColorStop(1, 'rgba(90,26,4,0)');
      g.fillStyle = gr; g.fillRect(0, H * 0.55, W, H);
      g.save(); g.translate(cx, ey); g.shadowColor = '#fff2a8'; g.shadowBlur = 50 * sc; g.fillStyle = '#fff1d6';
      g.beginPath(); g.ellipse(0, 0, 80 * sc, 100 * sc, 0, 0, 7); g.fill(); g.shadowBlur = 0;
      g.fillStyle = '#ffcf7a'; for (const [a, b2, r] of [[-30, -45, 14], [25, -15, 17], [-15, 30, 11]]) { g.beginPath(); g.arc(a * sc, b2 * sc, r * sc, 0, 7); g.fill(); }
      g.strokeStyle = '#5a3a10'; g.lineWidth = 4 * sc; g.beginPath(); g.moveTo(-70 * sc, -40 * sc); g.lineTo(-30 * sc, -60 * sc); g.lineTo(0, -35 * sc); g.lineTo(35 * sc, -65 * sc); g.lineTo(72 * sc, -42 * sc); g.stroke();
      g.restore();
      // shaft
      const sw = 74 * sc, drillY = H * (land ? 0.6 : 0.6);
      g.fillStyle = 'rgba(8,5,18,.75)'; g.fillRect(cx - sw / 2, skyH - 4, sw, drillY - skyH);
      for (let y = skyH + 40 * sc; y < drillY - 60 * sc; y += 70 * sc) { g.fillStyle = '#5a3d22'; g.fillRect(cx - sw / 2, y, sw, 5 * sc); g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(cx, y + 9 * sc, 3.5 * sc, 0, 7); g.fill(); }
      // robots in niches
      const bots = [[0, -1, 0.75], [1, 1, 0.62], [3, -1, 0.48], [4, 1, 0.36], [5, -1, 0.24]];
      for (const [gi, side, f] of bots) {
        const y = skyH + (drillY - skyH) * f, x = cx + side * (sw / 2 + 24 * sc);
        g.fillStyle = 'rgba(8,5,18,.8)'; g.beginPath(); g.ellipse(x, y, 34 * sc, 27 * sc, 0, 0, 7); g.fill();
        A.drawBot(g, x - side * 4 * sc, y + 3 * sc, gi, 0.4 + gi, side, 1.3 * sc);
      }
      // drill
      g.save(); g.translate(cx, drillY); g.scale(sc * 0.75, sc * 0.75);
      g.save(); g.beginPath(); g.moveTo(-34, -46); g.lineTo(34, -46); g.lineTo(0, 4); g.closePath(); g.clip();
      g.fillStyle = '#c9ced8'; g.fillRect(-36, -48, 72, 54); g.strokeStyle = '#7d8494'; g.lineWidth = 6;
      for (let k = -80; k < 60; k += 20) { g.beginPath(); g.moveTo(-40, k - 40); g.lineTo(40, k - 10); g.stroke(); } g.restore();
      g.fillStyle = '#ffb43a'; g.beginPath(); g.roundRect(-46, -108, 92, 64, 12); g.fill(); g.fillStyle = '#e08a10'; g.fillRect(-46, -58, 92, 12);
      g.fillStyle = '#2b2f3a'; for (let k = -40; k < 46; k += 16) g.fillRect(k, -56, 8, 8);
      g.fillStyle = '#1a2340'; g.beginPath(); g.roundRect(-30, -98, 40, 28, 8); g.fill();
      g.fillStyle = '#ffd9b0'; g.beginPath(); g.arc(-10, -80, 8, 0, 7); g.fill(); g.fillStyle = '#ffc21f'; g.beginPath(); g.arc(-10, -84, 9, Math.PI, 0); g.fill(); g.fillRect(-20, -85, 20, 3);
      g.fillStyle = '#1a1a1a'; g.fillRect(-12, -81, 2, 2); g.fillRect(-7, -81, 2, 2);
      g.fillStyle = '#fff6c2'; g.shadowColor = '#fff6c2'; g.shadowBlur = 14; g.beginPath(); g.arc(28, -86, 7, 0, 7); g.fill(); g.shadowBlur = 0;
      g.restore();
      // debris burst at the bit
      for (let k = 0; k < 40; k++) { const a = Math.PI + Math.random() * Math.PI, d = (20 + Math.random() * 90) * sc; g.fillStyle = ['#ffcf4a', '#ff8a3d', '#fff'][k % 3]; g.globalAlpha = 0.85; g.fillRect(cx + Math.cos(a) * d, drillY + 4 * sc + Math.sin(a) * d * 0.5, 4 * sc, 4 * sc); }
      g.globalAlpha = 1;
      // floating relics with glow
      const rel = land ? [['Golden Mask', 0.56, 0.62], ['Glow Crystal', 0.88, 0.66], ['Giant Diamond', 0.72, 0.8]]
        : [['Golden Mask', 0.2, 0.5], ['Glow Crystal', 0.82, 0.44], ['Giant Diamond', 0.8, 0.68]];
      for (const [n, fx, fy] of rel) {
        const x = W * fx, y = H * fy, r = 40 * sc;
        g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        g.strokeStyle = '#ffe36e'; g.lineWidth = 4 * sc; g.shadowColor = '#ffe36e'; g.shadowBlur = 24 * sc; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.shadowBlur = 0;
        A.drawRelic(g, x, y, n, 1.9 * sc);
      }
      // title
      const fs = m * (land ? 0.2 : 0.19), lines = land ? ['CORE', 'DIVER'] : ['CORE DIVER'];
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${land ? fs : fs * 0.62}px "Trebuchet MS", "Arial Black", sans-serif`;
      const tx = land ? W * 0.74 : W / 2;
      lines.forEach((t, i) => {
        const y = land ? H * 0.17 + i * fs * 0.95 : H * 0.075;
        g.lineJoin = 'round'; g.lineWidth = fs * 0.16; g.strokeStyle = '#2a0f52'; g.strokeText(t, tx, y + fs * 0.05);
        const tg = g.createLinearGradient(0, y - fs / 2, 0, y + fs / 2); tg.addColorStop(0, '#fff3a0'); tg.addColorStop(1, '#ff8a1f');
        g.fillStyle = tg; g.fillText(t, tx, y);
      });
      return c.toDataURL('image/png');
    }, [W, H]);
    require('fs').writeFileSync(OUT + name + '.png', Buffer.from(data.split(',')[1], 'base64'));
  }
  await b.close();
})();
