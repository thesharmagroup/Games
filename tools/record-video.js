// node rec.js <url> <outdir> <width> <height> <dpr> <seconds> <setupScript>
const { chromium } = require('playwright');
const fs = require('fs');
const [url, out, W, H, dpr, secs, setup] = process.argv.slice(2);
(async () => {
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: +dpr });
  await p.goto(url); await p.waitForTimeout(900);
  await p.evaluate(fs.readFileSync(setup, 'utf8'));
  await p.waitForTimeout(700);
  const cdp = await p.context().newCDPSession(p);
  const frames = [];
  cdp.on('Page.screencastFrame', async (f) => { frames.push({ t: f.metadata.timestamp, d: f.data }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: Math.round(W * dpr), maxHeight: Math.round(H * dpr), everyNthFrame: 1 });
  await p.waitForTimeout(+secs * 1000);
  await cdp.send('Page.stopScreencast');
  // write frames + ffconcat list with real durations
  let list = 'ffconcat version 1.0\n';
  frames.forEach((f, i) => {
    const name = `f${String(i).padStart(5, '0')}.jpg`; fs.writeFileSync(`${out}/${name}`, Buffer.from(f.d, 'base64'));
    const dur = i + 1 < frames.length ? frames[i + 1].t - f.t : 0.04;
    list += `file ${name}\nduration ${dur.toFixed(4)}\n`;
  });
  fs.writeFileSync(`${out}/list.txt`, list);
  console.log('frames', frames.length, 'fps~', (frames.length / secs).toFixed(1));
  await b.close();
})();
