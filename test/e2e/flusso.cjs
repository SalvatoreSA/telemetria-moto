// Muoversi nell'app: Indietro, il punto in cui si era, la scheda accesa, i pannelli. E mentre si registra: schermo che resta acceso
// (con la regola di Safari, vedi lib.cjs), «Indietro» che non porta via niente, e dove si torna quando il giro è finito.
const { part, ok, open, signup, sleep, sensors, circle, hold, saveRide } = require('./lib.cjs');
part(async browser => {
  const t = await open(browser), { page, ctx } = t; await signup(t, 'Pilota Prova');
  const rides = []; for (let i = 0; i < 8; i++) rides.push(await saveRide(page, { v: 14 + i, n: 250, ago: 3600 * (i + 1), title: `Giro numero ${i + 1}` }));
  const hash = () => page.evaluate(() => location.hash || '#/'), y = () => page.evaluate(() => Math.round(document.querySelector('#app').scrollTop)), tab = n => page.click(`.nav a[href="${n}"]`);
  const list = () => page.waitForFunction(() => document.querySelectorAll('#app .item').length >= 8, null, { timeout: 20000 });

  // ---------------------------------------------------------------- l'elenco si ritrova dov'era
  await t.go('#/', '.hero'); await tab('#/giri'); await list(); ok('una pagina nuova si apre dall\'alto', await y() === 0);
  await page.evaluate(() => { document.querySelector('#app').scrollTop = 420; }); await sleep(200); const at = await y();
  await page.click(`a[href="#/giro/${rides[6].id}"]`); await page.waitForSelector('#tabs'); await sleep(900); ok('il giro si apre dall\'alto', await y() === 0, await y());
  await page.click('[data-tab=guida]'); await sleep(300);
  await page.goBack(); await list(); await sleep(500); ok('Indietro: l\'elenco è dov\'era', Math.abs(await y() - at) <= 4, `${await y()} px, era a ${at}`);
  await page.goForward(); await page.waitForSelector('#tabs'); await sleep(900); ok('di nuovo avanti: la scheda del giro è quella di prima', await page.$eval('[data-tab=guida]', e => e.classList.contains('on')));
  await page.click('.top [data-back]'); await list(); await sleep(500); ok('la freccia in alto fa la stessa cosa', await hash() === '#/giri' && Math.abs(await y() - at) <= 4, `${await hash()} · ${await y()} px`);
  await tab('#/giri'); await sleep(900); ok('la scheda accesa, toccata di nuovo, riporta in cima', await y() === 0, await y());
  // arrivati da un link non c'è niente dietro: la freccia porta all'elenco
  const p2 = await ctx.newPage(); await p2.goto(page.url().split('#')[0] + '#/giro/' + rides[0].id); await p2.waitForSelector('#tabs', { timeout: 25000 });
  await p2.click('.top [data-back]'); ok('da un link diretto la freccia porta ai giri', await p2.waitForFunction(() => location.hash === '#/giri', null, { timeout: 8000 }).then(() => true).catch(() => false)); await p2.close();

  // ---------------------------------------------------------------- i pannelli se ne vanno con la pagina
  await t.go('#/', '.hero'); await page.click('.top a[href="#/impostazioni"]'); await page.waitForSelector('[data-k=code]'); await page.click('[data-k=code]'); await page.waitForSelector('.sheet');
  await page.goBack(); await sleep(700); ok('Indietro con un pannello aperto: il pannello non resta sopra', !(await page.$('.sheet')), await hash());

  // ---------------------------------------------------------------- si registra: lo schermo resta acceso
  await t.go('#/', '.hero'); await page.click('a.go[href="#/registra"]'); await page.waitForSelector('#rows'); await sensors(page);
  // la domanda sui sensori aspetta la risposta più di quanto vale un tocco (5 s): prima il blocco dello schermo si chiedeva dopo, e il telefono lo rifiutava
  await page.evaluate(() => { DeviceMotionEvent.requestPermission = () => new Promise(r => setTimeout(r, 5600, 'granted')); });
  await page.click('#startBtn'); await page.waitForSelector('.dash', { timeout: 15000 }); await sleep(1500);
  const held = () => page.evaluate(() => window.__schermo.length), note = () => page.$eval('#dnote', e => (e.hidden ? '' : e.textContent));
  ok('schermo acceso anche se si risponde tardi alla domanda sui sensori', await held() === 1 && !(await note()), `${await held()} blocchi · ${await note()}`);
  await page.evaluate(() => { window.__sim.yaw = -0.2 * 180 / Math.PI; }); const go = circle(100, 20); let k = 0; const ride = async n => { for (; n > 0; n--) { await ctx.setGeolocation(go(k++)); await sleep(1000); } };
  await page.goBack().catch(() => {}); await ride(2); ok('Indietro mentre si registra: il cruscotto resta e la pagina è la stessa', !!(await page.$('.dash')) && await hash() === '#/registra' && /Il giro continua/.test(await t.text('.toast')), `${await hash()} · ${await t.text('.toast')}`);
  await page.goBack().catch(() => {}); await sleep(100); await page.goBack().catch(() => {}); await ride(2); ok('anche due volte di fila', !!(await page.$('.dash')) && await hash() === '#/registra', await hash());
  // il telefono si riprende il blocco e non lo ridà: lo si dice, e basta un tocco quando torna possibile
  await page.evaluate(() => { window.__schermoNo = true; window.__schermo[0].release(); }); await ride(5); ok('schermo che può spegnersi: il cruscotto lo dice', /Lo schermo può spegnersi/.test(await note()), await note()); await t.shot('70-schermo');
  await page.evaluate(() => { window.__schermoNo = false; }); await page.click('#awTry'); await ride(2); ok('un tocco e resta di nuovo acceso', await held() === 1 && !(await note()), `${await held()} · ${await note()}`);

  // ---------------------------------------------------------------- finito il giro, si torna dove si era
  await hold(page, '#stop'); await page.waitForSelector('#sv', { timeout: 10000 }); ok('finito il giro lo schermo torna libero', await held() === 0);
  await page.click('#drop'); await page.click('.sheet:last-of-type #ok'); await page.waitForSelector('.hero', { timeout: 10000 }); await sleep(400); ok('giro scartato: si torna da dove si era partiti', await hash() === '#/', await hash());
  await page.click('a.go[href="#/registra"]'); await page.waitForSelector('#rows'); await page.click('#startBtn'); await page.waitForSelector('.dash', { timeout: 15000 }); await ride(8);
  await hold(page, '#stop'); await page.waitForSelector('#sv', { timeout: 10000 }); await page.click('#sv button.primary'); await page.waitForSelector('#shareBtn', { timeout: 40000 });
  ok('giro salvato: si apre la sua pagina', /^#\/giro\//.test(await hash())); await page.goBack(); await page.waitForSelector('.hero', { timeout: 10000 }).catch(() => {}); ok('da lì Indietro porta alla Home, non a «Via»', await hash() === '#/', await hash());

  // ---------------------------------------------------------------- la pagina si ricarica a metà giro (il telefono l'ha chiusa): si riprende, e alla fine si esce lo stesso da «Via»
  await page.click('a.go[href="#/registra"]'); await page.waitForSelector('#rows'); await page.click('#startBtn'); await page.waitForSelector('.dash', { timeout: 15000 }); await ride(8);
  await page.reload(); await page.waitForSelector('.sheet #res', { timeout: 25000 }); ok('giro interrotto: lo si può riprendere', /dati fino all'interruzione/.test(await t.text('.sheet'))); await sensors(page);
  await page.click('#res'); await page.waitForSelector('.dash', { timeout: 15000 }); await ride(3); await hold(page, '#stop'); await page.waitForSelector('#sv', { timeout: 10000 });
  await page.click('#drop'); await page.click('.sheet:last-of-type #ok'); await page.waitForSelector('.hero', { timeout: 10000 }).catch(() => {}); await sleep(400); ok('ripreso e scartato: si torna alla Home', await hash() === '#/', await hash());
});
