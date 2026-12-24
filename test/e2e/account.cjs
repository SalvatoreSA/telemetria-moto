// Accesso, codice di recupero, pagine di chi comincia, impostazioni, garage, propri dati e cancellazione dell'account.
const { part, ok, open, signup, saveRide, sleep, PASS } = require('./lib.cjs'), fs = require('fs');
part(async browser => {
  // il 400 del codice sbagliato è voluto; e uscendo da un account appena cancellato il server risponde che non c'è
  const t = await open(browser, { allow: /functions\/v1\/account-recovery|auth\/v1\/(token|logout)/ }), { page } = t, eye = () => page.getAttribute('#p', 'type');

  // ---------------------------------------------------------------- il sito rifiuta un file alla prima visita
  {
    const v = await open(browser, { who: 'prima visita', allow: /js\/app\.js/, extra: { serviceWorkers: 'block' } }); let n = 0, refuse = 1;
    await v.ctx.route('**/js/app.js', r => (n++ < refuse ? r.fulfill({ status: 503, body: '' }) : r.continue()));
    await v.go('', '#af'); ok('il sito rifiuta un file una volta: l\'app si apre lo stesso', n === 2, `chiesto ${n} volte`);
    // due aperture al massimo, e a ogni apertura due richieste: quella anticipata (modulepreload) e quella di js/main.js
    n = 0; refuse = 1e9; await v.page.reload(); const box = await v.page.waitForSelector('#avvio', { timeout: 15000 }).then(e => e.innerText()).catch(() => '');
    ok('se continua a rifiutarlo lo dice, senza girare a vuoto', /non si è caricata tutta.*Riprova/s.test(box) && n <= 4, `${box.replace(/\s+/g, ' ')} · chiesto ${n} volte`); await v.shot('00-sito-che-rifiuta');
    refuse = 0; await v.page.click('#avvio button'); ok('«Riprova» la fa partire', !!(await v.page.waitForSelector('#af', { timeout: 15000 }).catch(() => null))); await v.ctx.close();
  }

  // ---------------------------------------------------------------- pagina di accesso
  await t.go('', '#af'); await t.shot('01-accesso', true);
  ok('accesso: dice che cosa fa Piega', (await t.texts('.pitch dt')).length === 5 && !!(await page.$('.pitch video[poster]')));
  await page.click('[data-m=signup]'); await page.click('#what'); ok('prima di iscriversi si legge che cosa si salva', (await t.texts('.sheet .say dt')).length === 6);
  ok('pannello: ha un nome e il fuoco è dentro', await page.evaluate(() => { const d = document.querySelector('[role=dialog]'); return d.getAttribute('aria-label') === 'I tuoi dati' && d.contains(document.activeElement); }));
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab'); ok('col tasto Tab non si esce dal pannello', await page.evaluate(() => !!document.activeElement.closest('[role=dialog]')));
  await page.keyboard.press('Escape'); await page.waitForSelector('.sheet', { state: 'detached', timeout: 5000 }); ok('Esc lo chiude e si torna sul comando toccato', await page.evaluate(() => document.activeElement.id === 'what'));
  await page.fill('#u', 'ab'); await page.fill('#p', PASS); await page.click('[data-eye=p]'); const seen = await eye(); await page.click('[data-eye=p]'); ok('la password si può rileggere e nascondere', seen === 'text' && await eye() === 'password');
  await page.click('#af button.primary');
  await page.waitForFunction(() => document.querySelector('#ae')?.textContent, null, { timeout: 15000 });
  ok('nome utente troppo corto: lo dice', /3|caratteri/.test(await t.text('#ae')), await t.text('#ae'));
  const user = 'zz_e2a_' + Date.now().toString(36); require('./lib.cjs').users.push(user);
  await page.fill('#u', user); await page.fill('#dn', 'Pilota Prova'); await page.click('#af button.primary');
  await page.waitForSelector('.sheet .code', { timeout: 25000 }); await t.shot('02-codice');
  const code = await t.text('.sheet .code');
  ok('alla registrazione compare il codice di recupero', /^[2-9A-Z]{4}(-[2-9A-Z]{4}){3}$/.test(code), code.slice(0, 4) + '-…');
  await page.mouse.click(195, 30); await sleep(300);          // tocco fuori: il pannello non deve chiudersi
  ok('il pannello del codice non si chiude toccando fuori', !!(await page.$('.sheet .code')));
  await page.click('#done'); await page.waitForSelector('.hero', { timeout: 25000 });

  // ---------------------------------------------------------------- chi comincia: niente giri, niente moto
  await page.waitForFunction(() => document.querySelectorAll('.list.one a.item').length === 3, null, { timeout: 8000 }).catch(() => {});      // il garage può arrivare un attimo dopo
  ok('home di chi comincia: tre cose da fare e «Inizia un giro»', (await t.text('.hero')).includes('Pronto?') && (await page.$$('.list.one a.item')).length === 3 && !!(await page.$('a.go[href="#/registra"]')));
  ok('home senza avviso «codice mancante»', !(await page.$('a.banner[href="#/impostazioni/codice"]')));
  ok('home: come metterla nella schermata Home', /schermata Home/.test(await t.text('.invite')));
  await page.click('#later'); ok('«Non adesso» toglie l\'invito', !(await page.$('#later'))); await t.shot('03-home-vuota', true);
  for (const [h, rx] of [['#/giri', /giro/i], ['#/giri/mappa', /Serve il primo giro/], ['#/giri/riepilogo', /Serve il primo giro/], ['#/gruppi', /mappa del cruscotto/], ['#/notifiche', /Nessun avviso/], ['#/garage', /Aggiungi la tua moto/]]) { await t.go(h, '.page .empty, .page .lead', 200); ok(`pagina vuota ${h}: spiega che cosa ci sarà`, rx.test(await t.text('.page')), (await t.text('.page .empty, .page .lead')).slice(0, 80)); }

  // ---------------------------------------------------------------- password dimenticata
  await t.go('#/impostazioni', '#out');
  ok('impostazioni: il codice c\'è', /Ce l'hai/.test(await t.text('[data-k=code]')));
  await page.click('#out'); await page.click('.sheet #ok'); await page.waitForSelector('#forgot', { timeout: 15000 });
  await page.fill('#u', user); await page.click('#forgot'); await page.waitForSelector('#rf');
  ok('il nome utente passa nel modulo di recupero', (await page.inputValue('#ru')) === user);
  await page.fill('#rc', 'AAAA-BBBB-CCCC-DDDD'); await page.fill('#rp', 'nuovapass1'); await page.click('#rf button.primary');
  await page.waitForFunction(() => document.querySelector('#re')?.textContent, null, { timeout: 15000 });
  ok('codice sbagliato: messaggio chiaro', /sbagliati/.test(await t.text('#re')), await t.text('#re'));
  await page.fill('#rc', code.toLowerCase()); await page.click('#rf button.primary'); await page.waitForSelector('.sheet .code', { timeout: 25000 });
  const code2 = await t.text('.sheet .code'); ok('recupero riuscito: nuovo codice diverso', code2 !== code && code2.length === 19);
  await page.click('#done'); await page.waitForSelector('.hero', { timeout: 25000 }); ok('dopo il recupero si è dentro', true);

  // ---------------------------------------------------------------- impostazioni
  await t.go('#/impostazioni', '#out', 500); await t.shot('04-impostazioni', true);
  await page.click('[data-k=name]'); await page.fill('#pv', 'Marta di prova'); await page.click('#pf button.primary');
  await page.waitForFunction(() => /Marta di prova/.test(document.querySelector('[data-k=name]')?.textContent || ''), null, { timeout: 15000 }); ok('nome visibile cambiato', true);
  await page.click('[data-k=code]'); await page.click('#gen'); await page.waitForSelector('.sheet .code', { timeout: 15000 });
  ok('nuovo codice dalle impostazioni', (await t.text('.sheet .code')) !== code2); await page.click('#done'); await sleep(600);
  await page.click('[data-k=pw]'); await page.fill('#pv', 'corta'); await page.click('#pf button.primary'); await sleep(300);
  ok('password corta rifiutata, senza perdere il pannello', await page.$eval('#pv', i => !i.validity.valid));
  await page.fill('#pv', PASS); await page.click('#pf button.primary'); await page.waitForFunction(() => /Password cambiata/.test(document.body.textContent), null, { timeout: 15000 });
  await page.click('[data-k=alarm]'); await page.waitForSelector('.alarm'); await sleep(900); ok('allarme di prova', true); await t.shot('05-allarme'); await t.shotLand('05b-allarme-orizzontale'); await page.click('.alarm #ok'); await sleep(300);
  await page.click('[data-k=diag]'); ok('registrazioni diagnostiche: nessuna, e dice dove si accendono', /riga Sensori/.test(await t.text('.sheet'))); await t.close();
  await page.evaluate(async () => { await (await import('./js/route.js')).setRoute({ name: 'Da casa', kind: 'loop', line: [[45, 9], [45.01, 9.01]] }); });
  // si esce anche senza rete: la sessione non deve restare sul telefono
  await t.ctx.setOffline(true); await page.click('#out'); await page.click('.sheet #ok'); await page.waitForSelector('#af', { timeout: 20000 });
  ok('si esce davvero anche senza rete', await page.evaluate(() => !localStorage.getItem('piega_auth') && !localStorage.getItem('piega_me') && !localStorage.getItem('piega_cache'))); await t.ctx.setOffline(false);
  ok('uscendo il percorso scelto se ne va dal telefono', await page.evaluate(async () => !(await (await import('./js/route.js')).getRoute())));
  await page.fill('#u', user); await page.fill('#p', 'nuovapass1'); await page.click('#af button.primary'); await page.waitForFunction(() => document.querySelector('#ae')?.textContent, null, { timeout: 15000 });
  ok('la password vecchia non vale più', /sbagliati/.test(await t.text('#ae')));
  await page.fill('#p', PASS); await page.click('#af button.primary'); await page.waitForSelector('.hero', { timeout: 25000 }); ok('si entra con la nuova', true);

  // ---------------------------------------------------------------- garage
  await t.go('#/garage', '#newBike'); await page.click('#newBike'); await page.fill('#bn', 'CBR prova');
  await page.click('[data-k=sport]'); await page.click('.swatches [data-c]:nth-child(2)'); await page.selectOption('#bw', '180'); await t.shot('06-moto-nuova');
  await page.fill('#bk', '12.500'); await page.click('#bf button.primary'); await page.waitForSelector('[data-bike] .odo', { timeout: 15000 });
  ok('garage: tipo, colore e chilometri', /sportiva/i.test(await t.text('[data-bike]')) && /12\.500/.test(await t.text('.odo')), (await t.text('[data-bike] p')));
  await page.click('[data-add]'); await page.click('[data-p="1"]'); await page.fill('#lk', '4600'); await page.click('#sf button.primary'); await page.waitForSelector('.svc', { timeout: 15000 });
  await page.click('[data-add]'); await page.click('[data-p="0"]'); await page.click('#sf button.primary'); await page.waitForFunction(() => document.querySelectorAll('.svc').length === 2, null, { timeout: 15000 });
  const svc = await page.$$eval('.svc', e => e.map(x => x.className + ' ' + x.textContent.replace(/\s+/g, ' ')));
  ok('garage: quella vicina è segnata', svc.some(x => /soon Gomme/.test(x)) && svc.some(x => /ok Tagliando/.test(x)), svc.join(' | '));
  await page.click('.odo'); await page.fill('#ok', '12800'); await page.click('#of button.primary'); await page.waitForFunction(() => /12\.800/.test(document.querySelector('.odo')?.textContent || ''), null, { timeout: 15000 });
  ok('garage: contachilometri corretto a mano', true); await sleep(400); await t.shot('07-garage', true);
  await t.go('#/', '.hero', 900); ok('home: la moto e la scadenza passata', /CBR prova/.test(await t.text('.home')) && /Gomme: scaduta da 200 km/.test(await t.text('.home a[href="#/garage"].item')), await t.text('.home a[href="#/garage"].item'));
  await t.go('#/questa-pagina-non-esiste', '.page', 600); ok('indirizzo sbagliato: si finisce in una pagina che c\'è', !!(await page.$('.nav')), page.url());

  // ---------------------------------------------------------------- i propri dati: portarseli via, cancellarsi
  const { id } = await saveRide(page, { v: 18, n: 300, title: 'Giro da portare via', bike: true });
  await page.evaluate(async id => { const api = await import('./js/api.js'), c = new OffscreenCanvas(40, 30); c.getContext('2d').fillRect(0, 0, 40, 30); await api.addPhoto(id, { blob: await c.convertToBlob({ type: 'image/jpeg' }), w: 40, h: 30 }, { t: 1000, la: 45, lo: 9 }); }, id);
  await t.go('#/impostazioni', '#out', 400); ok('il titolo della pagina è anche quello della scheda', await page.title() === 'Impostazioni · Piega');
  await page.click('[data-k=data]'); const f = await t.download(() => page.click('#exp')), all = JSON.parse(fs.readFileSync(f.path, 'utf8'));
  ok('i propri dati in un file: giro con la traccia, moto con le scadenze', /^piega-zz_.*\.json$/.test(f.name) && all.giri.length === 1 && all.giri[0].traccia.t.length === 300 && all.moto[0].bike_services.length === 2, f.name);
  await page.click('#del'); await page.waitForSelector('#xf'); ok('elimina l\'account: dice che cosa si perde', /tutti i tuoi giri/.test(await t.text('#xf')) && /Non si recupera/.test(await t.text('#xf'))); await t.shot('08-elimina');
  await page.fill('#xp', 'sbagliata1'); await page.click('#xok'); await page.waitForFunction(() => document.querySelector('#xe')?.textContent, null, { timeout: 15000 }); ok('password sbagliata: non si cancella niente', /Password sbagliata/.test(await t.text('#xe')));
  await page.fill('#xp', PASS); await page.click('#xok'); await page.waitForSelector('#af', { timeout: 30000 }); await page.waitForSelector('.sheet', { state: 'detached' });
  const left = await page.evaluate(async () => { const { idb } = await import('./js/idb.js'); return [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(k => k.startsWith('piega')).length + (await idb.allPending()).length; });
  ok('account eliminato: sul telefono non resta niente', left === 0, left);
  await page.fill('#u', user); await page.fill('#p', PASS); await page.click('#af button.primary'); await page.waitForFunction(() => document.querySelector('#ae')?.textContent, null, { timeout: 15000 }); ok('e non si entra più', /sbagliati/.test(await t.text('#ae')));
});
