// Un giro coi sensori dall'inizio alla fine: preparazione, calibrazione, voce, cruscotto, interruzione, schermo
// girato, salvataggio; poi la pagina del giro in tutte le schede, le esportazioni, la diagnostica e il link.
const { part, ok, open, signup, sleep, sensors, circle, hold, saveRide, SS } = require('./lib.cjs');
const fs = require('fs'), path = require('path');
part(async browser => {
  const t = await open(browser), { page, ctx } = t; await signup(t, 'Pilota Prova');
  await page.evaluate(async () => { const api = await import('./js/api.js'); await api.addBike({ name: 'CBR prova', kind: 'sport', color: '#c8102e', tyre_w: 180, odo_km: 12500 }, true); });

  // ---------------------------------------------------------------- «Inizia un giro»
  await t.go('#/registra', '#rows', 500); await sensors(page);
  ok('partenza: niente da calibrare per forza', /Si calibrano in marcia/.test(await t.text('[data-k=sensors]')) && /si calibra da sola/.test(await t.text('.lead')));
  ok('partenza: la moto del garage è già scelta', /CBR prova/.test(await t.text('[data-k=bike]')));
  await t.shot('10-partenza', true);
  // voce: si registra che cosa direbbe e quanti fischi fa
  await page.evaluate(() => {
    window.__said = []; window.__beeps = 0; speechSynthesis.speak = u => window.__said.push(u.text);
    const co = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.__beeps++; return co.call(this); };
  });
  await page.click('[data-k=voice]'); await page.selectOption('#vcSel', 'all'); await page.selectOption('#vlSel', '20'); await page.click('#vTest');
  ok('voce: la prova parla', /^Destra 32/.test((await page.evaluate(() => window.__said)).pop() || '')); await t.shot('10b-voce');
  await sleep(3800); await page.evaluate(() => { window.__beeps = 0; }); await t.close();
  ok('voce: la riga dice che cosa farà', /Ogni curva, fischio a 20°/.test(await t.text('[data-k=voice]')), await t.text('[data-k=voice]'));
  // calibrazione e passi facoltativi («inclina a destra», «gira il manubrio»): qui si saltano
  await page.click('[data-k=sensors]'); await page.click('#calBtn');
  await page.waitForFunction(() => document.querySelector('#calInfo')?.textContent.includes('Calibrato'), null, { timeout: 10000 }); ok('calibrazione', true);
  await page.waitForSelector('#probe:not([hidden])', { timeout: 3000 });
  ok('dopo la calibrazione chiede di inclinare la moto a destra', /Inclina la moto verso destra/.test(await t.text('#probeText'))); await t.shot('10c-sensori');
  await page.click('#probeSkip');
  ok('saltata l\'inclinazione, chiede il manubrio', await page.waitForFunction(() => /manubrio tutto a destra/.test(document.querySelector('#probeText')?.textContent || ''), null, { timeout: 3000 }).then(() => true).catch(() => false));
  ok('l\'elenco dei passi dice che l\'inclinazione è saltata', /2\. Inclina a destra\s*Saltato/.test(await t.text('#calSteps')));
  await page.click('#probeSkip'); await page.waitForSelector('#probe', { state: 'hidden', timeout: 3000 });
  ok('dopo i passi dice che cosa sa l\'app', /Destra e sinistra della piega/.test(await t.text('#calKnown')));
  ok('registrazione diagnostica accesa di serie', await page.isChecked('#diag')); await t.close();
  ok('la riga dei sensori adesso dice «Calibrati»', /Calibrati/.test(await t.text('[data-k=sensors]')), await t.text('[data-k=sensors]'));

  // ---------------------------------------------------------------- cruscotto
  await page.click('#startBtn'); await page.waitForSelector('.dash');
  // cerchio di 100 m di raggio a 20 m/s, curva a destra (0,2 rad/s); il verso del giroscopio lo impara dai dati
  const at = circle(100, 20); await page.evaluate(() => { window.__sim.yaw = -0.2 * 180 / Math.PI; });
  for (let k = 0; k < 45; k++) {
    await ctx.setGeolocation(at(k)); await sleep(1000);
    if (k === 20) {
      // app in secondo piano per 15 s: come su iPhone, pagina nascosta e congelata (niente timer, GPS né sensori)
      const vis = st => page.evaluate(v => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, st), cdp = await ctx.newCDPSession(page);
      await vis('hidden'); await cdp.send('Page.setWebLifecycleState', { state: 'frozen' }); await sleep(15000); await cdp.send('Page.setWebLifecycleState', { state: 'active' }); await vis('visible');
      const note = await page.waitForSelector('#dnote:not([hidden])', { timeout: 3000 }).then(e => e.textContent()).catch(() => '');
      ok('interruzione: al ritorno il pilota è avvisato', /Registrazione ferma per 1[5-7] s/.test(note), note); await t.shot('11d-cruscotto-interruzione'); await page.click('#gapOk').catch(() => {});
    }
    if (k === 30) { await t.shot('11-cruscotto'); ok('cruscotto: la mappa non ricrea la tela a ogni passo', !(await page.$('.dash .leaflet-overlay-pane canvas')) && !!(await page.$('.dash .leaflet-overlay-pane svg path'))); }
    if (k === 33) { await t.shotLand('11b-cruscotto-orizzontale'); k += 1; }
    if (k === 36) {
      // in piega forte il sistema può girare lo schermo: il cruscotto deve restare fermo rispetto al telefono
      await page.evaluate(() => { window.__ang = 270; }); await page.setViewportSize({ width: 844, height: 390 }); await sleep(900);
      const r = await page.evaluate(() => { const d = document.querySelector('.dash'), b = d.getBoundingClientRect(), s = document.querySelector('#stop').getBoundingClientRect(); return { cls: d.className, w: Math.round(b.width), h: Math.round(b.height), cw: d.offsetWidth, ch: d.offsetHeight, sx: Math.round(s.left + s.width / 2), sw: Math.round(s.width), sh: Math.round(s.height) }; });
      if (SS) await page.screenshot({ path: path.join(SS, '11c-cruscotto-girato.png') });
      ok('schermo girato a metà giro: il cruscotto resta fermo', /rot270/.test(r.cls) && !/\bland\b/.test(r.cls) && r.cw === 390 && r.ch === 844 && r.w === 844 && r.h === 390 && r.sx < 200 && r.sh > r.sw, `${r.cls} · ${r.cw}×${r.ch} · stop a x=${r.sx}`);
      await page.evaluate(() => { window.__ang = 0; }); await page.setViewportSize({ width: 390, height: 844 }); await sleep(500);
      ok('schermo di nuovo dritto: cruscotto normale', await page.evaluate(() => !/rot\d/.test(document.querySelector('.dash').className))); k += 1;
    }
  }
  const d = await page.evaluate(() => ({ spd: +document.querySelector('#spd').textContent, r: parseInt(document.querySelector('#mxR').textContent), l: parseInt(document.querySelector('#mxL').textContent), gps: document.querySelector('#gpsOnly').hidden, beeps: window.__beeps }));
  ok('cruscotto: velocità ≈ 72 km/h', Math.abs(d.spd - 72) <= 4, d.spd + ' km/h');
  // il GPS finto non dà la velocità: l'app la ricava dai punti, che arrivano a intervalli irregolari
  ok('cruscotto: piega a destra ≈ 22°', Math.abs(d.r - 22) <= 4 && d.l <= 2, `dx ${d.r}°, sx ${d.l}°`);
  ok('cruscotto: coi sensori calibrati niente «Solo GPS»', d.gps === true); ok('voce: fischio oltre la soglia di piega', d.beeps >= 1, d.beeps + ' fischi');
  await hold(page, '#stop'); await page.waitForSelector('#sv', { timeout: 10000 });
  ok('salvataggio: la moto è già scelta', await page.$eval('#bk', e => e.selectedOptions[0].textContent === 'CBR prova').catch(() => false)); await t.shot('12-salva');
  await page.mouse.click(195, 30); await sleep(300); ok('il pannello di salvataggio non si chiude toccando fuori', !!(await page.$('#sv')));
  await page.click('#sv button.primary');

  // ---------------------------------------------------------------- la pagina del giro
  await page.waitForSelector('#shareBtn', { timeout: 40000 }); await page.waitForSelector('#curves .item.curve', { timeout: 20000 }); await sleep(1500);   // caricato: la pagina si ridisegna con la condivisione
  const rideUrl = page.url(), rid = rideUrl.split('/').pop(); await t.shot('13-giro'); await t.shot('13b-giro-intero', true);
  ok('giro: piega massima e numeri', /max dx\s*(19|2[0-6])[,0-9]*°/.test(await t.text('.rhead')) && (await page.$$('.stats .stat')).length === 6, await t.text('.rhead'));
  ok('giro: l\'interruzione è segnalata', /Registrazione interrotta una volta/.test(await t.text('.gap-note')));
  ok('giro: quanto è affidabile la misura', /Misura|cautela/.test(await t.text('#trust')) && /±\d°/.test(await t.text('#trust')), await t.text('#trust'));
  const cv = await t.texts('#curves .item.curve'); ok('giro: curve una per una', cv.length >= 1 && cv.every(x => /Destra · (1[89]|2\d)°/.test(x)), cv.slice(0, 3).join(' | '));
  // si apre la più piegata: dopo è quella che si toglie dai massimi
  const deg = cv.map(x => +x.match(/(\d+)°/)?.[1] || 0), top = deg.indexOf(Math.max(...deg)), tie = deg.filter(d => d === deg[top]).length > 1;
  await (await page.$$('#curves .item.curve'))[top].click(); await sleep(800);
  ok('curva: lettura e grafici', /alla corda a \d+ km\/h/.test(await t.text('#cvTxt')) && !!(await page.$('#cvS canvas')), await t.text('#cvTxt')); ok('curva: voto e consiglio', /\d/.test(await t.text('.cvote')), await t.text('.cvote'));
  // piega sbagliata: via la curva, poi rimessa. La pagina si ridisegna coi massimi nuovi (e il numero sale contando)
  const maxDx = () => t.text('.rhead .r b'), until = async (was, same) => { for (let i = 0; i < 40; i++) { const v = await maxDx(); await sleep(400); if (v && v === (await maxDx()) && (v === was) === same) return v; } return maxDx(); }, dx0 = await maxDx();
  await page.click('#cvBad'); await page.click('.sheet #ok'); const dx1 = await until(dx0, false);
  await page.click('#moreBtn'); await page.click('#unskip'); const dx2 = await until(dx0, true); ok('piega sbagliata: tolta dai massimi e rimessa', (dx0 !== dx1 || tie) && dx2 === dx0, `${dx0} → ${dx1} → ${dx2}`);
  await page.waitForSelector('#curves .item.curve'); await sleep(800);
  // le altre schede
  await page.click('[data-tab=guida]'); await page.waitForSelector('#gg canvas'); await sleep(700);
  const gg = await page.$eval('#gg', e => { const r = e.getBoundingClientRect(); return { su: Math.round(r.top), giù: Math.round(r.bottom), barra: Math.round(document.querySelector('.nav').getBoundingClientRect().top) }; }); ok('guida: il cerchio G si vede tutto appena si apre la scheda', gg.su > 0 && gg.giù < gg.barra, JSON.stringify(gg));
  ok('guida: tempo a ogni piega, cerchio G, bordo della gomma', !!(await page.$('.ltime')) && /mm/.test(await t.text('#tyre')) && /con la 180 della CBR prova/.test(await t.text('#tyre')), await t.text('#tyre')); await t.shot('13c-guida', true);
  await page.click('[data-tab=strada]'); await page.waitForFunction(() => /catalogo/.test(document.querySelector('#roads')?.textContent || ''), null, { timeout: 15000 }); ok('strada: nessuna strada bella in un cerchio', /Nessuna strada/.test(await t.text('#roads')));
  // una foto senza ora né posto: finisce nel punto scelto, poi si sposta e si guarda
  const jpg = Buffer.from(await page.evaluate(async () => { const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 }), x = c.getContext('2d'); x.fillStyle = '#7aa2c8'; x.fillRect(0, 0, 1600, 700); x.fillStyle = '#4d6b3c'; x.fillRect(0, 700, 1600, 500); const u = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer()); return btoa(String.fromCharCode(...u)); }), 'base64');
  await page.setInputFiles('#addShot input', { name: 'panorama.jpg', mimeType: 'image/jpeg', buffer: jpg }); await page.waitForSelector('.shots button', { timeout: 25000 });
  ok('foto: aggiunta, sulla mappa, e dice dove l\'ha messa', !!(await page.$('.shotpin img')) && /punto scelto/.test(await t.text('body'))); await sleep(600);
  await page.click('.shots button'); await page.waitForSelector('#phHere'); await page.waitForFunction(() => document.querySelector('.viewer img')?.naturalWidth > 0, null, { timeout: 15000 }); await t.shot('13d-foto'); await page.click('#phHere'); await page.waitForFunction(() => /Spostata/.test(document.body.textContent), null, { timeout: 15000 }); ok('foto: si guarda e si sposta', true);

  // ---------------------------------------------------------------- esportazioni e qualità dei dati
  await page.click('#moreBtn'); const g = await t.download(() => page.click('#gpxBtn')), gpx = fs.readFileSync(g.path, 'utf8');
  ok('GPX: tutti i punti, spezzato all\'interruzione', g.name.endsWith('.gpx') && (gpx.match(/<trkpt /g) || []).length > 40 && (gpx.match(/<trkseg>/g) || []).length === 2, `${g.name}, ${(gpx.match(/<trkpt /g) || []).length} punti`);
  const c = await t.download(() => page.click('#csvBtn')), rows = fs.readFileSync(c.path, 'utf8').replace(/^\ufeff/, '').trim().split(/\r\n/), cols = rows[0].split(';').length;
  ok('CSV: tutti i canali', /^ora;t_s;lat;lon;velocita_kmh;piega_deg/.test(rows[0]) && rows.length > 100 && rows.every(r => r.split(';').length === cols), `${rows.length - 1} righe, ${cols} colonne`);
  await page.click('.sheet details summary'); const q = await t.text('.sheet details'); ok('qualità dei dati', /letture al secondo/.test(q) && /posizioni al secondo/.test(q) && /G laterale è calcolata/.test(q), q.slice(0, 120)); await t.shot('13e-altre-azioni'); await t.close();

  // ---------------------------------------------------------------- confronto con due giri sullo stesso cerchio, più lenti
  // Finito un caricamento la pagina si ridisegna da sola, e qui il giro ci mette 3 secondi ad arrivare: intanto quella che si vede deve
  // funzionare. Prima era già chiusa, e il pulsante del confronto restava per sempre su «Cerco i tratti in comune».
  const mine = page.url().split('/').pop(), slow = u => /\/rest\/v1\/rides/.test(u.pathname) && u.searchParams.get('id') === 'eq.' + mine; await page.route(slow, async q => { await sleep(3000); await q.continue().catch(() => {}); });
  const a = await saveRide(page, { v: 18, n: 300, title: 'Confronto prova' }), b = await saveRide(page, { v: 17, n: 320, title: 'Confronto due', ago: 7200 });
  await page.click('[data-tab=confronto]'); await page.click('#cmpBtn'); await page.waitForSelector(`.sheet [data-id="${a.id}"]`, { timeout: 15000 });
  ok('confronto: il giro nella stessa zona è segnato', /stessa zona/.test(await t.text(`.sheet [data-id="${a.id}"]`))); await page.click(`.sheet [data-id="${a.id}"]`); await page.waitForSelector('#cmpBox .list', { timeout: 15000 });
  ok('confronto: tratto in comune, distacco e curve', /in comune/i.test(await t.text('#cmpBox')) && !!(await page.$('#cD canvas')) && !!(await page.$('#cmpWho .item')), (await t.text('#cmpBox')).slice(0, 140)); await page.unroute(slow);
  await page.click('#cmpBtn'); await page.waitForSelector(`.sheet [data-id="${b.id}"]`); await page.click(`.sheet [data-id="${b.id}"]`); await page.waitForFunction(() => document.querySelectorAll('#cmpWho .item').length === 2, null, { timeout: 15000 });
  ok('confronto: con due giri insieme', !(await page.$('#cmpBtn')) && (await t.texts('#cmpBox h3')).length === 2, (await t.texts('#cmpBox h3')).join(' | ')); await page.click('#cmpBox [data-st="1:0"]'); await sleep(800); await t.shot('13f-confronto', true);

  // ---------------------------------------------------------------- diagnostica: elenco, file che si ripassa, invio
  await t.go('#/impostazioni', '[data-k=diag]'); ok('impostazioni: una registrazione diagnostica', /^Registrazioni diagnostiche ?1,/.test(await t.text('[data-k=diag]')), await t.text('[data-k=diag]')); await page.click('[data-k=diag]'); await page.waitForSelector('[data-diag]');
  const drow = await t.texts('[data-diag]'); ok('diagnostica: legata al giro', drow.length === 1 && /Giro del/.test(drow[0]), drow[0]); await t.shot('14-diagnostica');
  const dd = await t.download(() => page.click('[data-diag] [data-dfile]')), { readDiag, replay, report } = await import('../replay.mjs'), rep = replay(readDiag(dd.path)), fid = (report(rep).match(/scarto medio ([\d.]+)°, massimo ([\d.]+)°/) || []).slice(1).map(Number);
  ok('diagnostica: il file del browser si ripassa nel registratore, uguale', dd.name.endsWith('.json.gz') && fid.length === 2 && fid[1] < 1 && rep.samples.length > 300, `${dd.name} · ${(fs.statSync(dd.path).size / 1024).toFixed(0)} kB · ${rep.samples.length} campioni · scarto massimo ${fid[1]}°`);
  ok('diagnostica: chi entra con un altro account su questo telefono non la vede', await page.evaluate(async () => { const { listDiag } = await import('./js/diag.js'), { me } = await import('./js/api.js'); return (await listDiag(me.id)).length === 1 && !(await listDiag(crypto.randomUUID())).length; }));
  ok('diagnostica: l\'interruzione è nel file', rep.events.some(e => e.kind === 'gap') && rep.events.filter(e => e.kind === 'vis').length === 2);
  await page.click('[data-diag] [data-dup]'); ok('diagnostica: invio per l\'analisi', await page.waitForFunction(() => /inviata/.test(document.querySelector('[data-diag]')?.textContent || ''), null, { timeout: 30000 }).then(() => true).catch(() => false)); await t.close();

  // ---------------------------------------------------------------- link: chi non ha account, poi il proprietario
  await t.go('#/giro/' + rid, '#shareBtn'); await page.click('#shareBtn'); await page.waitForSelector('#ls'); await page.check('#ls'); await sleep(900);
  const getLink = () => page.evaluate(() => { let u = null; navigator.share = x => { u = x.url; return Promise.resolve(); }; document.querySelector('#sl').click(); return new Promise(r => setTimeout(() => r(u), 300)); }), link0 = await getLink();
  await page.uncheck('#ls'); await sleep(1000); await page.check('#ls'); await sleep(1000); const link = await getLink();
  ok('il link di condivisione è valido', /#\/s\/[0-9a-f-]{36}$/.test(link || ''), link); ok('tolto e rimesso, il link è un altro', /#\/s\//.test(link0 || '') && link0 !== link); await t.close();
  const o = await open(browser, { who: 'ospite' }); await o.page.goto(link); await o.page.waitForSelector('#curves .item.curve', { timeout: 25000 }); await o.page.waitForSelector('.shotpin img', { timeout: 15000 }).catch(() => {}); await sleep(1500);
  ok('ospite senza account: vede giro, curve e foto', /Giro del/.test(await o.text('#ttl')) && !!(await o.page.$('.shotpin img')) && !!(await o.page.$('#r3Btn')) && !(await o.page.$('#shareBtn')) && !(await o.page.$('[data-tab=confronto]')) && /Crea un account/.test(await o.text('.page'))); await o.shot('15-ospite', true); await o.ctx.close();
  await page.goto(link); await page.waitForFunction(u => location.href === u, rideUrl, { timeout: 15000 }).catch(() => {}); ok('il proprietario che apre il link va alla pagina del giro', page.url() === rideUrl, page.url());
  // pubblico: compare in Esplora, poi si richiude subito (è il database vero)
  await page.waitForSelector('#shareBtn', { timeout: 25000 }); await page.click('#moreBtn'); await page.check('#pub'); await sleep(1200); await t.close();
  await t.go('#/esplora/giri', '#res .item', 1200); await page.fill('#q', 'Pilota Prova'); await page.press('#q', 'Enter'); await sleep(2500);
  ok('pubblico: compare fra i giri dei piloti', (await t.texts('#res .item')).some(x => /Giro del/.test(x)), (await t.texts('#res .item')).slice(0, 2).join(' | ')); await t.shot('16-giri-dei-piloti', true);
  await t.go('#/giro/' + rid, '#shareBtn'); await page.click('#moreBtn'); await page.uncheck('#pub'); await sleep(1000); await t.close();
  await t.go('#/garage', '.odo'); ok('garage: i giri salvati contano per la moto', /1 giro con Piega/.test(await t.text('[data-bike]')), await t.text('[data-bike] p'));
});
