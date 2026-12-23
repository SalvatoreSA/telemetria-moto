// Senza rete (in montagna capita): l'app si apre dalla copia salvata, si rivede quello che c'è sul telefono, si
// registra un giro e si salva; quando torna la rete il giro parte da solo.
const { part, ok, open, signup, sleep, saveRide, sensors, circle, hold } = require('./lib.cjs');
part(async browser => {
  // i disegni delle strade mai aperte non sono sul telefono: senza rete la richiesta non riesce, e la pagina ne fa a meno
  const t = await open(browser, { allow: /Failed to fetch|data\/strade\/\d+_\d+\.json/ }), { page, ctx } = t; await signup(t, 'Senza Rete');
  const r = await saveRide(page, { road: { lat: 43.95, lon: 11.45 }, v: 14, title: 'Giro già visto', ago: 7200 });
  await t.go('#/esplora', '#res .item.rd', 1200); await t.go('#/strada/' + r.road, '.stats', 1500); await t.go('#/giro/' + r.id, '#curves .item.curve', 1500);
  await t.go('#/registra', '#rows', 3500);                     // qui i giri per il fantasma si preparano sul telefono
  // il service worker ha messo via tutta l'app
  const c = await page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 40; i++) { const k = (await caches.keys()).find(x => /^piega-v/.test(x)), n = k ? (await (await caches.open(k)).keys()).length : 0; if (n > 40 && navigator.serviceWorker.controller) return { k, n, all: await caches.keys() }; await new Promise(f => setTimeout(f, 500)); } return null; });
  ok('l\'app è tutta sul telefono, con le strade in una scorta a parte', !!c && c.all.includes('piega-strade-1'), JSON.stringify(c));

  // peggior caso: si è appena salvato qualcosa (gli elenchi vanno richiesti da capo) e la rete sparisce subito dopo
  await page.evaluate(async () => { (await import('./js/api.js')).changed(); }); await sleep(1200);
  ok('le copie di prima restano solo di riserva', await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('piega_cache')), has = o => Object.keys(o).some(k => /\|myRides\|/.test(k)); return !has(s.memo) && has(s.aside); }));
  await ctx.setOffline(true);
  await page.goto('about:blank'); await page.goto(process.env.BASE || 'http://localhost:8080/'); await page.waitForSelector('.hero', { timeout: 20000 }); await sleep(800);
  ok('senza rete: l\'app si apre coi giri di prima', /Giro già visto/.test(await t.text('.home')) && !/Senza rete/.test(await t.text('.hero')), (await t.text('.hero')).slice(0, 80)); await t.shot('90-home-senza-rete');
  await t.go('#/giri', '.page .item', 500); ok('senza rete: l\'elenco dei giri', /Giro già visto/.test(await t.text('.page')));
  await t.go('#/giro/' + r.id, '.page', 2500); ok('senza rete: l\'ultimo giro si apre con le sue curve', (await page.$$('#curves .item.curve')).length > 3, (await t.text('.page')).slice(0, 140)); await t.shot('91-giro-senza-rete', true);
  await t.go('#/giro/00000000-0000-4000-8000-000000000000', '.page .empty', 300); ok('senza rete: di un giro che non c\'è sul telefono dice che manca la rete', /rete/.test(await t.text('.empty')), await t.text('.empty'));
  await t.go('#/esplora', '#res .item.rd', 800); ok('senza rete: le strade belle ci sono', (await page.$$('#res .item.rd')).length === 12);
  await t.go('#/strada/' + r.road, '.stats', 900); ok('senza rete: la pagina di una strada già vista', /Portami lì/.test(await t.text('.page'))); await t.shot('92-strada-senza-rete', true);
  for (const h of ['#/gruppi', '#/garage', '#/impostazioni', '#/notifiche', '#/giri/mappa', '#/giri/riepilogo']) { await t.go(h, '.page', 900); const x = await t.text('.page'); ok(`senza rete: ${h} si apre o lo spiega`, x.length > 40 && !/undefined|TypeError|Failed to fetch/i.test(x), x.slice(0, 110)); if (/riepilogo/.test(h)) ok('senza rete: il riepilogo coi numeri che sono sul telefono', /Strada fatta\s*7 km/.test(x), x.slice(0, 160)); }

  // un giro intero senza rete
  await t.go('#/registra', '#rows', 600); await sensors(page); await page.click('#startBtn'); await page.waitForSelector('.dash'); await page.evaluate(() => { window.__sim.yaw = -0.2 * 180 / Math.PI; });
  const at = circle(100, 20); for (let k = 0; k < 16; k++) { await ctx.setGeolocation(at(k)); await sleep(1000); } await t.shot('93-cruscotto-senza-rete');
  await hold(page, '#stop'); await page.waitForSelector('#sv', { timeout: 12000 }); await page.fill('#tt', 'Fatto senza rete'); await page.click('#sv button.primary'); await page.waitForSelector('#map', { timeout: 20000 }); await sleep(1200);
  ok('senza rete: il giro si salva sul telefono e si guarda subito', /non ancora caricato/.test(await t.text('.page')) && (await t.text('#ttl')) === 'Fatto senza rete', (await t.text('.page p.muted')).slice(0, 120)); await t.go('#/', '.hero', 700); ok('home: dice che un giro è ancora sul telefono', /sul telefono/.test(await t.text('.notes')), await t.text('.notes'));
  await t.go('#/giri', '.page', 900); ok('senza rete: salvato quello nuovo, i giri di prima ci sono ancora', /Fatto senza rete/.test(await t.text('#ls')) && /Giro già visto/.test(await t.text('#ls')), (await t.text('#ls')).slice(0, 160)); await t.shot('94-elenco-senza-rete');
  await page.click('#ls .item.ride'); await page.waitForSelector('#ttl', { timeout: 15000 }); ok('senza rete: il giro appena salvato si riapre dall\'elenco', (await t.text('#ttl')) === 'Fatto senza rete');
  ok('senza rete: c\'è anche il video che tiene acceso lo schermo', await page.evaluate(() => fetch('vendor/keepawake.mp4').then(r => r.ok, () => false)));
  // un telefono dove gli elenchi non sono mai arrivati: resta almeno il giro che ha lui
  await page.evaluate(() => localStorage.removeItem('piega_cache')); await page.reload(); await page.waitForSelector('#ttl', { timeout: 20000 }); await t.go('#/giri', '.page .top', 900);
  ok('senza rete e senza elenco: c\'è il giro ancora sul telefono', /Fatto senza rete/.test(await t.text('#ls')) && !/Errore/.test(await t.text('.page')), (await t.text('.page')).slice(0, 160));

  await ctx.setOffline(false); await page.waitForFunction(async () => !(await (await import('./js/api.js')).myPending()).length, null, { timeout: 40000, polling: 1000 }).catch(() => {}); await sleep(1500);
  const up = await page.evaluate(async () => { const { sb, me } = await import('./js/api.js'); return (await sb.from('rides').select('title').eq('owner_id', me.id)).data.map(x => x.title); }); ok('tornata la rete, il giro è partito da solo', up.includes('Fatto senza rete'), up.join(', '));
  // il secondo si salva mentre il primo sta partendo: deve partire anche lui, senza riaprire l'app
  const left = await page.evaluate(async () => {
    const api = await import('./js/api.js'), S = k => Array.from({ length: 1200 }, (_, i) => ({ t: i * 100, la: 45 + Math.cos(i * 0.015 + k) * 9e-4, lo: 9 + Math.sin(i * 0.015 + k) * 1.27e-3, s: 54, l: 12, k: 12, gx: 0.2, gy: 0, al: 100 }));
    for (const k of [1, 2]) await api.saveRide({ id: crypto.randomUUID(), t0: Date.now() - k * 3600e3, samples: S(k), title: 'Di seguito ' + k });
    for (let i = 0; i < 60 && (await api.myPending()).length; i++) await new Promise(r => setTimeout(r, 500));
    return (await api.myPending()).length;
  });
  ok('due giri salvati di seguito partono tutti e due', left === 0, `${left} ancora sul telefono`);
  // e se la rete sparisce appena l'ultimo è partito, quello sta comunque in elenco e si riapre
  await ctx.setOffline(true); await t.go('#/giri', '#ls .item.ride', 900); const ls = await t.texts('#ls .item.ride'); await page.click('#ls .item.ride:has-text("Di seguito 1")').catch(() => {}); await page.waitForSelector('#ttl', { timeout: 15000 }).catch(() => {});
  ok('giro partito e subito niente rete: è in elenco e si riapre', ls.filter(x => /Di seguito/.test(x) && !/Sul telefono/.test(x)).length === 2 && (await t.text('#ttl')) === 'Di seguito 1', `${ls.length} in elenco, ${await t.text('#ttl')}`); await ctx.setOffline(false);

  // la rete c'è ma non risponde a niente, subito dopo un cambiamento: ogni pagina si apre lo stesso, coi dati di prima o senza quelli di contorno.
  // Il 23/12 una pagina così restava ferma sul marchio finché il browser non si stancava di aspettare
  await t.go('#/giri', '#ls .item.ride', 1500); let free; const gate = new Promise(r => { free = r; }), all = u => /\.supabase\.co\/rest\//.test(u.href); await page.route(all, async q => { await gate; await q.continue().catch(() => {}); });
  await page.evaluate(async () => (await import('./js/api.js')).changed()); const took = {};
  for (const [h, sel] of [['#/', '.hero .two'], ['#/registra', '#startBtn'], ['#/giri', '#ls .item.ride'], ['#/strada/' + r.road, '.roadg']]) { const t0 = Date.now(); await t.go(h, sel).catch(() => {}); took[h.slice(0, 11)] = (Date.now() - t0) / 1000; }
  ok('rete che non risponde: le pagine si aprono in pochi secondi', Object.values(took).every(s => s < 8), JSON.stringify(took));
  await page.evaluate(() => { for (const e of document.querySelector('#app').children) e.dataset.old = 1; }); free(); await page.unroute(all);
  ok('la risposta arriva tardi: la pagina si aggiorna da sola', await page.waitForFunction(() => document.querySelector('#app > .page:not([data-old]) .roadg'), null, { timeout: 15000 }).then(() => true).catch(() => false));

  // rete che c'è ma è lentissima: dopo 5 secondi si apre la copia del telefono, e quando la risposta arriva la pagina si aggiorna
  await page.evaluate(async id => { const { sb } = await import('./js/api.js'); await sb.from('rides').update({ title: 'Titolo cambiato altrove' }).eq('id', id); }, r.id);
  await page.goto('about:blank'); await page.route(u => /\/rest\/v1\/rides/.test(u.pathname) && u.searchParams.get('id') === 'eq.' + r.id, async q => { await sleep(9000); await q.continue().catch(() => {}); });
  await t.go('#/giro/' + r.id, '#ttl'); const old = await t.text('#ttl'); await page.waitForFunction(() => document.querySelector('#ttl')?.textContent === 'Titolo cambiato altrove', null, { timeout: 15000 }).catch(() => {});
  ok('rete lenta: prima la copia, poi la versione vera', old === 'Giro già visto' && (await t.text('#ttl')) === 'Titolo cambiato altrove', `${old} → ${await t.text('#ttl')}`);
});
