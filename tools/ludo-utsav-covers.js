// Renders Ludo Utsav covers. Serve ludo-utsav/ on :8767 first: node tools/ludo-utsav-covers.js
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const [n, w, h] of [['cover-landscape-1920x1080', 1920, 1080], ['cover-portrait-800x1200', 800, 1200], ['cover-square-800x800', 800, 800]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await p.goto('http://localhost:8767/index.html?cover'); await p.waitForTimeout(900);
    await p.addStyleTag({ content: '#topbar,#modal,#toast{display:none!important}' }); await p.waitForTimeout(200);
    await p.screenshot({ path: `${__dirname}/../ludo-utsav/marketing/${n}.png` });
  }
  await b.close();
})();
