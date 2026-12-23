// Misura della reattività su un telefono simulato lento (Playwright + Chromium):
//   BASE=http://localhost:8080/ node test/perf.cjs [CPU=4] [RTT=120]
// Crea un utente di prova "zz_perf_…" con un giro lungo (1 ora, 36 000 punti) e alcuni giri brevi,
// poi misura: avvio, cambio scheda, apertura del giro, scorrimento, trascinamento sui grafici,
// cambio di colore della traccia, apertura di un pannello e lavoro a riposo sulla Home.
// Per ogni prova: tempo fino alla pagina disegnata, compiti lunghi (>50 ms) e fotogrammi lenti.
// L'utente va cancellato alla fine (delete from auth.users where email like 'zz\_%@users.piega.app').
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080/';
const CPU = +(process.env.CPU || 4), RTT = +(process.env.RTT || 120);
const user = 'zz_perf_' + Date.now().toString(36);

// strumenti nella pagina: compiti lunghi e tempi tra un fotogramma e l'altro
const PROBE = () => {
  window.__lt = []; window.__fr = []; let last = 0;
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch {}
  const loop = t => { if (last) window.__fr.push([t, t - last]); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  window.__mark = () => performance.now();
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    permissions: ['geolocation', 'accelerometer', 'gyroscope'], geolocation: { latitude: 45, longitude: 9, accuracy: 5 } });
  await ctx.addInitScript(PROBE);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  const slow = async on => {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: on ? CPU : 1 });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: on ? RTT : 0, downloadThroughput: on ? 1.5e6 : -1, uploadThroughput: on ? 0.75e6 : -1 });
  };
  const res = [];
  // finestra di misura: dal "via" a quando la pagina è ferma (nessun fotogramma lento per 300 ms)
  const measure = async (name, act, ready, fromNav) => {
    let t0 = await page.evaluate(() => performance.now());
    await act();
    if (fromNav) t0 = 0;   // ricarica: si conta dall'apertura della pagina
    if (ready) await page.waitForFunction(ready, null, { timeout: 30000, polling: 16 });
    const tReady = await page.evaluate(() => performance.now());
    await page.waitForTimeout(700);
    const r = await page.evaluate(([t0, tR]) => {
      const lt = window.__lt.filter(([s, d]) => s + d >= t0), fr = window.__fr.filter(([t]) => t >= t0);
      const slowF = fr.filter(([, d]) => d > 50);
      return { ready: Math.round(tR - t0), longTasks: lt.length, longMs: Math.round(lt.reduce((a, [, d]) => a + d, 0)), worst: Math.round(Math.max(0, ...lt.map(([, d]) => d))),
        frames: fr.length, slowFrames: slowF.length, maxFrame: Math.round(Math.max(0, ...fr.map(([, d]) => d))) };
    }, [t0, tReady]);
    res.push({ name, ...r });
    console.log(`${name.padEnd(34)} pronta ${String(r.ready).padStart(5)} ms · compiti lunghi ${String(r.longTasks).padStart(2)} (${String(r.longMs).padStart(4)} ms, max ${String(r.worst).padStart(4)}) · fotogrammi >50 ms ${String(r.slowFrames).padStart(2)}/${r.frames} (max ${r.maxFrame})`);
  };

  // --------------------------------------------------------------- utente e giri (senza rallentare)
  await page.goto(BASE);
  await page.waitForSelector('#af', { timeout: 20000 });
  await page.evaluate(async u => { const api = await import('./js/api.js'); await api.signUp(u, 'prova-perf-123', 'Pilota Perf'); }, user);
  await page.evaluate(async () => {
    const api = await import('./js/api.js');
    // giro lungo: rettilinei e curve a caso, 10 punti al secondo per un'ora
    let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const mk = (n, la0, lo0) => {
      const S = []; let h = 0, la = la0, lo = lo0, v = 20, w = 0, left = 0;
      for (let i = 0; i < n; i++) {
        if (left-- <= 0) { w = rnd() < 0.45 ? 0 : (rnd() - 0.5) * 0.5; left = 30 + rnd() * 150; }
        const vt = w ? 14 + rnd() * 4 : 28; v += (vt - v) * 0.02; h += w * 0.1;
        la += v * 0.1 * Math.cos(h) / 111320; lo += v * 0.1 * Math.sin(h) / (111320 * Math.cos(la * Math.PI / 180));
        const gx = v * w / 9.81, l = Math.atan(gx) * 180 / Math.PI;
        S.push({ t: i * 100, la, lo, s: v * 3.6, l, k: l * 1.05, gx, gy: (vt - v) * 0.02 / 0.1 / 9.81, al: 200 + Math.sin(i / 900) * 50 });
      }
      return S;
    };
    const ids = [];
    const long = crypto.randomUUID(); ids.push(long);
    await api.saveRide({ id: long, t0: Date.now() - 7200e3, samples: mk(36000, 45.5, 9.2), title: 'Giro lungo', visibility: 'private' });
    for (let k = 0; k < 8; k++) { const id = crypto.randomUUID(); ids.push(id); await api.saveRide({ id, t0: Date.now() - (k + 3) * 86400e3, samples: mk(3000 + k * 500, 45.5 + k * 0.01, 9.2), title: 'Giro breve ' + (k + 1), visibility: 'private' }); }
    for (let i = 0; i < 120 && (await api.myPending()).length; i++) { await api.uploadPending(); await new Promise(r => setTimeout(r, 1000)); }
    window.__long = long;
  });
  const longId = await page.evaluate(() => window.__long);

  // --------------------------------------------------------------- misure
  await slow(true);
  const bar = h => `.nav a[href="${h}"]:not(.nbrand)`;           // il marchio porta alla Home anche lui, ma sul telefono non si vede
  const home = () => !!document.querySelector('.hero') && !document.querySelector('.loadbar.on');
  await measure('avvio (Home)', () => page.reload(), home, true);
  await page.waitForTimeout(2500);
  await measure('riapertura (Home)', () => page.reload(), home, true);
  await page.waitForTimeout(2500);
  for (let round = 1; round <= 2; round++) {
    for (const [h, sel] of [['#/giri', '.list .item'], ['#/esplora', '.page'], ['#/gruppi', '.page'], ['#/notifiche', '.page'], ['#/', '.hero']]) {
      await measure(`scheda ${h} (${round}ª volta)`, () => page.tap(bar(h)),
        new Function(`return location.hash === '${h === '#/' ? '#/' : h}' && document.querySelector('.nav a.on[href="${h}"]') && !!document.querySelector('${sel}') && !document.querySelector('.loadbar.on')`));
    }
  }
  // idle sulla Home: lavoro della pagina in 3 s senza toccare niente
  const m0 = (await cdp.send('Performance.enable'), await cdp.send('Performance.getMetrics')).metrics;
  await page.waitForTimeout(3000);
  const m1 = (await cdp.send('Performance.getMetrics')).metrics;
  const g = (m, k) => m.find(x => x.name === k).value;
  console.log(`Home a riposo: script ${Math.round((g(m1, 'ScriptDuration') - g(m0, 'ScriptDuration')) * 1000)} ms, stile+layout ${Math.round((g(m1, 'RecalcStyleDuration') + g(m1, 'LayoutDuration') - g(m0, 'RecalcStyleDuration') - g(m0, 'LayoutDuration')) * 1000)} ms, compiti ${Math.round((g(m1, 'TaskDuration') - g(m0, 'TaskDuration')) * 1000)} ms su 3000`);

  await page.tap(bar('#/giri')); await page.waitForSelector('.list .item');
  await measure('apri il giro lungo (36 000 punti)', () => page.evaluate(id => { location.hash = '#/giro/' + id; }, longId), () => !!document.querySelector('#cvS canvas') && !!document.querySelector('#curves .item') && !document.querySelector('.loadbar.on'));
  // scorrimento della pagina del giro
  await measure('scorri la pagina del giro', async () => {
    await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 600, yDistance: -1600, speed: 1600, gestureSourceType: 'touch' });
    await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 300, yDistance: 1600, speed: 1600, gestureSourceType: 'touch' });
  });
  // trascinamento sul grafico della velocità in curva
  await page.evaluate(() => document.querySelector('#cvS').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(500);
  const box = await (await page.$('#cvS canvas')).boundingBox();
  await measure('trascina il dito sul grafico', async () => {
    const y = box.y + box.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 40, y }] });
    for (let k = 0; k <= 60; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 40 + (box.width - 60) * k / 60, y }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });
  await page.evaluate(() => document.querySelector('#map').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(500);
  await measure('colori traccia: Velocità', () => page.tap('#met [data-m="speed"]'));
  await measure('colori traccia: G', () => page.tap('#met [data-m="g"]'));
  // la mappa: trascinamento e zoom con le dita
  const mb = await (await page.$('#map')).boundingBox();
  await measure('sposta la mappa', async () => {
    await cdp.send('Input.synthesizeScrollGesture', { x: Math.round(mb.x + mb.width / 2), y: Math.round(mb.y + mb.height / 2), xDistance: -150, yDistance: -80, speed: 800, gestureSourceType: 'touch' });
  });
  await measure('zoom sulla mappa', async () => {
    await cdp.send('Input.synthesizePinchGesture', { x: Math.round(mb.x + mb.width / 2), y: Math.round(mb.y + mb.height / 2), scaleFactor: 2, relativeSpeed: 400, gestureSourceType: 'touch' });
  });
  await page.tap('[data-tab=confronto]');
  await measure('pannello «Confronta»', () => page.tap('#cmpBtn'), () => !!document.querySelector('.sheet [data-id]'));
  await page.tap('.sheet [data-id]');
  await measure('confronto con un altro giro', async () => {}, () => !!document.querySelector('#cmpBox .list, #cmpBox .banner'));
  await measure('torna all\'elenco', () => page.tap(bar('#/giri')), () => !!document.querySelector('.list .item') && !document.querySelector('#map'));

  // cruscotto durante un giro: sensori a 50 Hz, GPS ogni secondo su un cerchio
  await page.tap(bar('#/')); await page.waitForSelector('.hero');
  await page.evaluate(() => { location.hash = '#/registra'; });
  await page.waitForSelector('[data-k=sensors]'); await page.tap('[data-k=sensors]'); await page.waitForSelector('#calBtn');
  await page.evaluate(() => {
    window.__sim = { yaw: 0 };
    setInterval(() => window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
      accelerationIncludingGravity: { x: 0, y: 9.81, z: 0 }, acceleration: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: window.__sim.yaw }, interval: 20 })), 20);
  });
  await page.tap('#calBtn');
  await page.waitForFunction(() => document.querySelector('#calInfo')?.textContent.includes('Calibrato'), null, { timeout: 15000 });
  for (let k = 0; k < 2; k++) { await page.waitForSelector('#probe:not([hidden])'); await page.tap('#probeSkip'); await page.waitForTimeout(500); }
  await page.tap('.sheet [data-close]'); await page.waitForSelector('.sheet', { state: 'detached' });
  await page.tap('#startBtn'); await page.waitForSelector('.dash');
  const R = 100, w = 0.2;
  await page.evaluate(w => { window.__sim.yaw = -w * 180 / Math.PI; }, w);
  const drive = async n => { for (let k = 0; k < n; k++) { const th = w * k; await ctx.setGeolocation({ latitude: 45 + (R * Math.cos(th) - R) / 111320, longitude: 9 + R * Math.sin(th) / (111320 * Math.cos(45 * Math.PI / 180)), accuracy: 5 }); await page.waitForTimeout(1000); } };
  await drive(4);
  const d0 = (await cdp.send('Performance.getMetrics')).metrics;
  await measure('cruscotto (8 s di guida)', () => drive(8));
  const d1 = (await cdp.send('Performance.getMetrics')).metrics;
  console.log(`cruscotto: script ${Math.round((g(d1, 'ScriptDuration') - g(d0, 'ScriptDuration')) * 1000)} ms, stile+layout ${Math.round((g(d1, 'RecalcStyleDuration') + g(d1, 'LayoutDuration') - g(d0, 'RecalcStyleDuration') - g(d0, 'LayoutDuration')) * 1000)} ms, compiti ${Math.round((g(d1, 'TaskDuration') - g(d0, 'TaskDuration')) * 1000)} ms su ~8700`);
  await slow(false);
  console.log(errs.length ? 'errori: ' + errs.join(' | ') : 'nessun errore nella pagina');
  console.log('utente di prova:', user);
  if (process.env.OUT) require('fs').writeFileSync(process.env.OUT, JSON.stringify(res, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
