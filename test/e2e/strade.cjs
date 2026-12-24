// Dove andare a curvare: Esplora, giro ad anello, pagina di una strada, percorso sul cruscotto; poi un giro su una
// strada del catalogo (riconosciuta da sola), il giudizio, la mappa di tutte le strade fatte e il riepilogo.
const { part, ok, open, signup, sleep, saveRide, hold } = require('./lib.cjs');
const fs = require('fs');
part(async browser => {
  const t = await open(browser, { geo: { latitude: 43.7696, longitude: 11.2558 } }), { page, ctx } = t; await signup(t, 'Strade Prova');

  // ---------------------------------------------------------------- Esplora
  await t.go('#/esplora', '#res .item.rd', 1200); ok('Esplora: senza una partenza, le più belle d\'Italia', /Le più belle d'Italia/.test(await t.text('#res')) && (await page.$$('#res .item.rd')).length === 12); await t.shot('50-esplora', true);
  await page.click('#place'); await page.type('#place', 'firenz', { delay: 40 }); await page.waitForSelector('.sg'); const sg = await t.texts('.sg'); ok('«Da dove»: suggerimenti mentre si scrive', sg.length > 0 && /Firenze/.test(sg[0]), sg.slice(0, 3).join(' | ')); await page.click('.sg');
  await page.waitForFunction(() => /strade entro \d+ km da Firenze/.test(document.querySelector('#res')?.textContent || ''), null, { timeout: 10000 }); ok('strade attorno a Firenze', true, (await t.text('#res .xh')).slice(0, 90)); await sleep(1500); await t.shot('51-esplora-firenze', true);
  const n0 = parseInt(await t.text('#res .xh b')); await page.click('#ctl .chip[data-v="30"]'); await sleep(700); const n1 = parseInt(await t.text('#res .xh b')); ok('più vicino, meno strade', n1 < n0 && n1 > 0, `${n0} → ${n1}`);
  await page.click('#place'); await page.fill('#place', ''); await page.type('#place', 'stelvio', { delay: 30 }); await sleep(700); ok('un passo per nome porta alla sua strada', (await t.texts('.sg')).some(x => /Passo dello Stelvio/.test(x)), (await t.texts('.sg')).slice(0, 2).join(' | '));
  await page.keyboard.press('Escape'); await page.fill('#place', 'Firenze'); await page.keyboard.press('Enter'); await sleep(900);

  // ---------------------------------------------------------------- giro ad anello
  await page.click('.seg a[href="#/esplora/anello"]'); await page.waitForSelector('.loop', { timeout: 25000 }); ok('anello: tre o quattro giri che partono e tornano qui', (await page.$$('.loop')).length >= 3, (await t.texts('.loop .t')).join(' | ')); await page.waitForSelector('[data-gpx]:not([disabled])', { timeout: 60000 }); await sleep(800); await t.shot('52-anello', true);
  const g = await t.download(() => page.click('[data-gpx]')), gpx = fs.readFileSync(g.path, 'utf8'); ok('anello: GPX con la strada intera', (gpx.match(/<(trk|rte)pt /g) || []).length > 200, `${(gpx.match(/<(trk|rte)pt /g) || []).length} punti`);
  await page.click('[data-go]'); await page.waitForSelector('[data-nav]'); const navs = await page.$$eval('[data-nav]', e => e.map(a => a.href)); ok('anello: si apre col navigatore che si vuole', navs.length >= 3 && navs.every(u => /^(https|maps|geo|waze)/.test(u)), navs.map(u => new URL(u).host).join(', ')); await t.shot('52b-navigatori'); await page.click('.sheet [data-close]').catch(() => page.mouse.click(195, 30)); await sleep(400);
  await page.click('.loop [data-l="1"]'); const second = await page.$eval('.loop.on [data-l]', e => e.dataset.l); await page.click('#ctl .chip[data-v="160"]'); await page.waitForFunction(() => document.querySelector('#ctl .chip.on')?.dataset.v === '160' && document.querySelector('.loop.on'), null, { timeout: 25000 });
  ok('anello: cambiata la lunghezza si guarda di nuovo il primo', second === '1' && await page.$eval('.loop.on [data-l]', e => e.dataset.l) === '0');

  // ---------------------------------------------------------------- una strada
  await t.go('#/esplora', '#res .item.rd', 600); const road = (await page.$eval('#res .item.rd', e => e.getAttribute('href'))).split('/').pop(); await t.go('#/strada/' + road, '.stats', 300); await page.waitForSelector('#prof canvas', { timeout: 25000 }).catch(() => {}); const name = await t.text('.top h1');
  ok('strada: numeri, profilo e strade vicine', (await page.$$('.stats .stat')).length === 6 && !!(await page.$('#prof canvas')) && (await page.$$('#near .item')).length > 0, `${name}: ${(await t.texts('.stats .stat')).join(', ')}`); await t.shot('53-strada', true);
  const dir = await t.text('#dir'), up = await t.text('#up'); await page.click('#flip'); await sleep(300); ok('strada: si può fare al contrario', (await t.text('#dir')) !== dir, `${dir} → ${await t.text('#dir')} (${up} → ${await t.text('#up')})`);
  ok('strada: io non ci sono ancora passato', !/^Tu,/.test(await t.text('#who')) && (await page.$$('#rev .chip.on')).length === 0, await t.text('#who'));
  const reviews = async () => { const x = await t.text('#rev'); return /Un giudizio finora/.test(x) ? 1 : +(x.match(/(\d+) giudizi finora/) || [0, 0])[1]; }, before = await reviews();

  // ---------------------------------------------------------------- la linea sul cruscotto
  await page.click('#flip'); await page.click('#fol'); await page.waitForSelector('#rows', { timeout: 15000 }); ok('percorso scelto: è nella riga della partenza', (await t.text('[data-k=route]')).includes(name), await t.text('[data-k=route]'));
  const line = await page.evaluate(async () => (await (await import('./js/route.js')).getRoute()).line.slice(0, 60));      // nel verso scelto
  await ctx.setGeolocation({ latitude: line[0][0], longitude: line[0][1], accuracy: 5 }); await page.click('#startBtn'); await page.waitForSelector('.dash'); const P = []; for (let i = 1; i < line.length && P.length < 14; i++) { const [a, b] = [line[i - 1], line[i]], m = Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 80400), k = Math.max(1, Math.round(m / 14)); for (let j = 1; j <= k; j++) P.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
  for (const p of P.slice(0, 14)) { await ctx.setGeolocation({ latitude: p[0], longitude: p[1], accuracy: 5 }); await sleep(1000); } ok('cruscotto: quanto manca alla fine della strada', !(await page.$eval('#rline', e => e.hidden)) && /\d/.test(await t.text('#rlN')), await t.text('#rline')); await t.shot('54-cruscotto-percorso');
  // fuori strada di 200 m: la freccia dice da che parte sta
  const q = P[13]; for (let k = 1; k <= 7; k++) { await ctx.setGeolocation({ latitude: q[0] + k * 0.0004, longitude: q[1] + k * 0.0002, accuracy: 5 }); await sleep(1000); } ok('cruscotto: fuori percorso, la freccia per tornarci', /lost/.test(await page.$eval('#rline', e => e.className)), await t.text('#rline')); await t.shot('54b-cruscotto-fuori-percorso');
  await hold(page, '#stop'); await sleep(1500); if (await page.$('#sv')) { await page.click('#drop'); await sleep(400); await page.locator('.sheet .btn.danger').last().click(); await sleep(700); }

  // ---------------------------------------------------------------- un giro su quella strada: la riconosce e chiede com'era
  const r = await saveRide(page, { road, v: 14, title: 'Giro sulla strada', ago: 5400 }); await t.go('#/giro/' + r.id, '#curves .item.curve'); await page.waitForSelector('#askQ [data-k]', { timeout: 25000 }); ok('giro nuovo: chiede com\'era la strada', (await t.text('#ask')).includes(name), await t.text('#ask')); await sleep(500); await t.shot('55-com-era');
  await page.click('#askQ [data-k=asphalt][data-v="3"]'); await page.click('#askQ [data-k=traffic][data-v="2"]'); await page.waitForFunction(() => !document.querySelector('#ask')?.textContent, null, { timeout: 15000 }); ok('giudizio: due tocchi e la domanda sparisce', true);
  await page.click('[data-tab=strada]'); await page.waitForSelector('#roads .rdone', { timeout: 15000 }); ok('giro: la strada bella è riconosciuta', (await t.text('#roads')).includes(name) && /piega tipica/.test(await t.text('#roads')), (await t.text('#roads .rdone')).slice(0, 180)); await t.shot('56-giro-strada', true);
  await t.go('#/strada/' + road, '#who p', 900); const after = await reviews(); ok('strada: adesso dice che ci sono passato, e c\'è un giudizio in più, il mio', /^Tu, una volta/.test(await t.text('#who')) && (await page.$$('#rev .chip.on')).length === 2 && after === before + 1, `${await t.text('#who')} Giudizi: ${before} → ${after}`);
  await saveRide(page, { road, v: 12, title: 'Un\'altra volta', ago: 40 * 86400 }); await saveRide(page, { road: { lat: 43.95, lon: 11.45 }, v: 14, title: 'Altra strada', ago: 3 * 86400 });

  // ---------------------------------------------------------------- mappa e riepilogo
  await t.go('#/giri', '.list .item, .item', 800); ok('giri: l\'elenco per mese', (await t.texts('.page .item')).some(x => /Giro sulla strada/.test(x))); await t.shot('57-giri', true);
  await t.go('#/giri/mappa', '#res .stats', 500); await page.waitForFunction(() => /\d/.test(document.querySelectorAll('#res .stat b')[2]?.textContent || '') && !/Cerco/.test(document.querySelector('#fill')?.textContent || ''), null, { timeout: 40000 }); await page.waitForFunction(() => +document.querySelectorAll('#res .stat b')[2].textContent >= 1, null, { timeout: 15000 }).catch(() => {});
  ok('mappa delle mie strade: chilometri diversi e strade belle fatte', /[12]/.test((await t.texts('#res .stat b'))[2]) && (await t.text('#res')).includes(name), (await t.texts('#res .stat')).join(', ')); await page.check('#dim'); await sleep(1200); await t.shot('58-mappa-mie-strade', true);
  await t.go('#/giri/riepilogo', '.rgrid', 900); ok('riepilogo del periodo', /Strada fatta/.test(await t.text('.rgrid')) && (await page.$$('.stats .stat')).length === 6, (await t.text('.hero')).slice(0, 120)); await page.click('.rnav [data-m=true]').catch(() => {}); await sleep(900); await t.shot('59-riepilogo-mese', true);
  await page.click('#img'); await page.waitForFunction(() => document.querySelector('.recimg')?.naturalWidth > 0, null, { timeout: 20000 }); ok('riepilogo: immagine da condividere', true, await page.$eval('.recimg', e => `${e.naturalWidth}×${e.naturalHeight}`)); await t.shot('60-immagine-riepilogo'); await t.close();
  await t.go('#/', '.hero', 2500); ok('home: una strada da provare, vicina', !!(await page.$('#tryRoad .item.rd')), (await t.text('#tryRoad')).slice(0, 120)); await t.shot('61-home', true);
});
