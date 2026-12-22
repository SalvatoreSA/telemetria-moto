// Prova completa nel browser (Playwright): BASE=http://localhost:8080/ node test/e2e.cjs
// Crea utenti di prova "zz_e2e_…" sul backend vero: vanno cancellati alla fine
// (delete from auth.users where email like 'zz\_%@users.piega.app').
// SHOTS=cartella salva le schermate (anche in orizzontale). SAFE=1 simula le zone riservate di
// iPhone a tutto schermo (tacca in alto, barra in basso, tacca di lato in orizzontale).
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080/';
const SS = process.env.SHOTS || null;
const SAFE = process.env.SAFE ? `:root{--env-t:47px!important;--env-b:34px!important}
@media (orientation: landscape){:root{--env-t:0px!important;--env-b:21px!important;--env-l:47px!important;--env-r:47px!important}}` : null;
const stamp = Date.now().toString(36);
const user = 'zz_e2e_' + stamp, user2 = 'zz_e2f_' + stamp;
let fails = 0;
const ok = (label, v, extra = '') => { if (!v) fails++; console.log(`${v ? 'OK  ' : 'FAIL'} ${label}${extra ? '  ·  ' + extra : ''}`); };

async function hold(page, sel) {
  const box = await (await page.$(sel)).boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.waitForTimeout(1800); await page.mouse.up();
}
// sensori finti: telefono verticale sul manubrio, imbardata impostabile (attorno all'asse y del
// telefono; il giroscopio dà alpha, beta, gamma attorno a x, y, z come i telefoni veri)
const SENSORS = () => {
  window.__sim = { yaw: 0 };
  // come i browser veri: a pagina nascosta niente eventi dei sensori
  setInterval(() => document.visibilityState !== 'hidden' && window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
    accelerationIncludingGravity: { x: 0, y: 9.81, z: 0 }, acceleration: { x: 0, y: 0, z: 0 },
    rotationRate: { alpha: 0, beta: window.__sim.yaw, gamma: 0 }, interval: 20 })), 20);
};

(async () => {
  const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost' } : undefined });
  const opts = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['geolocation', 'accelerometer', 'gyroscope'], geolocation: { latitude: 45.0, longitude: 9.0, accuracy: 5 } };
  const ctx = await browser.newContext(opts);
  // verso dello schermo simulabile (window.orientation): 0 dritto, 90/270 girato
  await ctx.addInitScript(() => Object.defineProperty(window, 'orientation', { configurable: true, get: () => window.__ang || 0 }));
  if (SAFE) await ctx.addInitScript(css => addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }), SAFE);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  // le risorse fallite si controllano dalle risposte; restano fuori le mappe (bloccate in alcuni
  // ambienti di prova) e il 400 voluto del codice sbagliato
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errs.push('console: ' + m.text()); });
  page.on('requestfailed', r => { if (!/basemaps\.cartocdn\.com|tile\.openstreetmap\.org|nominatim\.openstreetmap\.org/.test(r.url())) errs.push('richiesta fallita: ' + r.url()); });
  page.on('response', r => { if (r.status() >= 400 && !(r.status() === 400 && r.url().includes('/functions/v1/account-recovery'))) errs.push(`HTTP ${r.status()}: ${r.url()}`); });
  const shot = async (name, full) => {
    if (!SS) return;
    // la pagina scorre dentro #app: per la foto intera lo si stende per un attimo
    if (full) await page.addStyleTag({ content: 'html,body{overflow:visible!important;height:auto!important}#app{position:static!important;overflow:visible!important}', }).then(h => h.evaluate(e => e.id = 'shotfull'));
    await page.screenshot({ path: `${SS}/${name}.png`, fullPage: !!full });
    if (full) await page.evaluate(() => document.getElementById('shotfull')?.remove());
  };
  // schermata in orizzontale (telefono girato), poi si torna in verticale
  const shotLand = async (name, pg = page) => {
    if (!SS) return;
    await pg.setViewportSize({ width: 844, height: 390 }); await pg.waitForTimeout(700);
    await pg.screenshot({ path: `${SS}/${name}.png` });
    await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(400);
  };

  // ---------------------------------------------------------------- registrazione e codice
  await page.goto(BASE);
  await page.waitForSelector('#af', { timeout: 20000 });
  await shot('01-login');
  await page.click('[data-m=signup]');
  await page.fill('#u', user); await page.fill('#dn', 'Pilota Prova'); await page.fill('#p', 'provaprova1');
  await page.click('#af button.primary');
  await page.waitForSelector('.sheet .code', { timeout: 20000 });
  await shot('02-recovery-code');
  const code = (await page.textContent('.sheet .code')).trim();
  ok('alla registrazione compare il codice di recupero', /^[2-9A-Z]{4}(-[2-9A-Z]{4}){3}$/.test(code), code.slice(0, 4) + '-…');
  await page.click('.sheet').catch(() => {});  // tocco fuori: il pannello non deve chiudersi
  ok('il pannello del codice non si chiude toccando fuori', !!(await page.$('.sheet .code')));
  await page.click('#done');
  await page.waitForSelector('.hero', { timeout: 20000 });
  ok('home senza avviso "codice mancante"', !(await page.$('a.banner[href="#/impostazioni"]')));
  await shot('03-home');

  // ---------------------------------------------------------------- password dimenticata
  await page.goto(BASE + '#/impostazioni'); await page.waitForSelector('#out');
  ok('impostazioni: codice presente', (await page.textContent('body')).includes('Hai un codice di recupero'));
  await page.click('#out'); await page.click('.sheet #ok');
  await page.waitForSelector('#forgot', { timeout: 15000 });
  await page.fill('#u', user);
  await page.click('#forgot');
  await page.waitForSelector('#rf');
  ok('il nome utente passa nel modulo di recupero', (await page.inputValue('#ru')) === user);
  await page.fill('#rc', 'AAAA-BBBB-CCCC-DDDD'); await page.fill('#rp', 'nuovapass1');
  await page.click('#rf button.primary');
  await page.waitForFunction(() => document.querySelector('#re')?.textContent.length > 0, null, { timeout: 15000 });
  ok('codice sbagliato: messaggio chiaro', (await page.textContent('#re')).includes('sbagliati'), await page.textContent('#re'));
  await page.fill('#rc', code.toLowerCase());
  await page.click('#rf button.primary');
  await page.waitForSelector('.sheet .code', { timeout: 20000 });
  const code2 = (await page.textContent('.sheet .code')).trim();
  ok('recupero riuscito: nuovo codice diverso', code2 !== code && code2.length === 19);
  await page.click('#done');
  await page.waitForSelector('.hero', { timeout: 20000 });
  ok('dopo il recupero si è dentro', true);

  // ---------------------------------------------------------------- gruppo, secondo utente, permesso di reset
  await page.goto(BASE + '#/gruppi'); await page.waitForSelector('#new');
  await page.click('#new'); await page.fill('#pv', 'Gruppo prova'); await page.click('#pf button.primary');
  await page.waitForSelector('#startS', { timeout: 15000 });
  const gUrl = page.url(), inviteCode = (await page.textContent('.code')).trim();
  await shot('04-group', true);
  const ctx2 = await browser.newContext(opts), p2 = await ctx2.newPage();
  p2.on('pageerror', e => errs.push('pageerror(2): ' + e.message));
  await p2.goto(BASE); await p2.waitForSelector('#af', { timeout: 20000 });
  await p2.click('[data-m=signup]'); await p2.fill('#u', user2); await p2.fill('#p', 'provaprova1');
  await p2.click('#af button.primary'); await p2.waitForSelector('.sheet .code', { timeout: 20000 }); await p2.click('#done');
  await p2.waitForSelector('.hero', { timeout: 20000 });
  await p2.goto(BASE + '#/entra/' + inviteCode); await p2.waitForSelector('#j', { timeout: 15000 }); await p2.click('#j');
  await p2.waitForSelector('#allowReset', { timeout: 15000 });
  ok('il membro vede il permesso di reset, spento', !(await p2.isChecked('#allowReset')));
  await p2.check('#allowReset'); await p2.waitForTimeout(1500);
  await page.reload(); await page.waitForSelector('[data-menu]', { timeout: 15000 });
  await page.click('[data-menu]'); await page.waitForSelector('.sheet #rm');
  ok('il creatore vede "Imposta una nuova password" dopo il permesso', !!(await page.$('.sheet #pw')));
  await page.click('.sheet [data-close]');
  await p2.uncheck('#allowReset'); await p2.waitForTimeout(1500);
  await page.reload(); await page.waitForSelector('[data-menu]', { timeout: 15000 });
  await page.click('[data-menu]'); await page.waitForSelector('.sheet #rm');
  ok('senza permesso il pulsante sparisce', !(await page.$('.sheet #pw')));
  await page.click('.sheet [data-close]');

  // ---------------------------------------------------------------- garage
  await page.goto(BASE + '#/'); await page.waitForSelector('a[href="#/garage"]', { timeout: 15000 });
  await page.click('a[href="#/garage"]'); await page.waitForSelector('#newBike');
  await page.click('#newBike'); await page.fill('#bn', 'CBR prova'); await page.fill('#bk', '12.500'); await page.click('#bf button.primary');
  await page.waitForSelector('[data-bike] .odo', { timeout: 15000 });
  await page.click('[data-add]'); await page.click('[data-p="1"]'); await page.fill('#lk', '4600'); await page.click('#sf button.primary');
  await page.waitForSelector('.svc', { timeout: 15000 });
  await page.click('[data-add]'); await page.click('[data-p="0"]'); await page.click('#sf button.primary');
  await page.waitForFunction(() => document.querySelectorAll('.svc').length === 2, null, { timeout: 15000 });
  const svc = await page.$$eval('.svc', e => e.map(x => x.className + ' ' + x.textContent.replace(/\s+/g, ' ')));
  ok('garage: moto e scadenze, quella vicina è segnata', /12\.500/.test(await page.textContent('.odo')) && svc.some(t => /soon Gomme/.test(t.replace('svc ', ''))) && svc.some(t => /ok Tagliando/.test(t.replace('svc ', ''))), svc.join(' | '));
  await page.waitForTimeout(400); await shot('14-garage', true);
  await page.goto(BASE + '#/'); await page.waitForTimeout(1200);
  ok('garage: la home avvisa della scadenza', /Gomme: tra/.test(await page.textContent('a[href="#/garage"]')));

  // ---------------------------------------------------------------- giro in solitaria con sensori
  await page.goto(BASE + '#/registra'); await page.waitForSelector('#calBtn');
  await page.evaluate(SENSORS);
  ok('partenza: la calibrazione è facoltativa', /Puoi partire subito/.test(await page.textContent('.page')));
  // voce: si registra cosa direbbe e quanti fischi fa
  await page.evaluate(() => {
    window.__said = []; window.__beeps = 0;
    speechSynthesis.speak = u => window.__said.push(u.text);
    const co = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.__beeps++; return co.call(this); };
  });
  await page.selectOption('#vcSel', 'all'); await page.selectOption('#vlSel', '20'); await page.click('#vTest');
  ok('voce: la prova parla', /^Destra 32/.test((await page.evaluate(() => window.__said)).pop() || ''));
  await page.waitForTimeout(3800); await page.evaluate(() => { window.__beeps = 0; });
  await page.click('#calBtn');
  await page.waitForFunction(() => document.querySelector('#calInfo')?.textContent.includes('Calibrato'), null, { timeout: 10000 });
  ok('calibrazione', true);
  // passi facoltativi dopo la calibrazione ("inclina a destra", "gira il manubrio"): qui si saltano
  const probeText = await page.waitForSelector('#probe:not([hidden])', { timeout: 3000 }).then(() => page.textContent('#probeText')).catch(() => '');
  ok('dopo la calibrazione chiede di inclinare la moto a destra', /Inclina la moto verso destra/.test(probeText));
  await shot('05a-probe', true);
  await page.click('#probeSkip');
  // ogni passo si salta da solo: dopo l'inclinazione viene il manubrio, e l'elenco dice cosa è stato saltato
  const barsText = await page.waitForFunction(() => /manubrio tutto a destra/.test(document.querySelector('#probeText')?.textContent || ''), null, { timeout: 3000 }).then(() => true).catch(() => false);
  ok('saltata l\'inclinazione, chiede il manubrio', barsText);
  ok('l\'elenco dei passi dice che l\'inclinazione è saltata', /2\. Inclina a destra\s*Saltato/.test(await page.textContent('#calSteps')));
  await page.click('#probeSkip');
  ok('il passo si può saltare', await page.waitForSelector('#probe', { state: 'hidden', timeout: 3000 }).then(() => true).catch(() => false));
  ok('dopo i passi dice cosa sa l\'app', /Destra e sinistra della piega/.test(await page.textContent('#calKnown')));
  await page.check('#diag');   // registrazione diagnostica: copia dei dati grezzi
  await shot('05-prepare', true);
  await page.click('#startBtn');
  await page.waitForSelector('.dash');
  // cerchio di raggio 100 m a 20 m/s, curva a destra (ω = 0,2 rad/s); verso del giroscopio da imparare
  const R = 100, v = 20, w = v / R, lat0 = 45, lon0 = 9;
  await page.evaluate(w => { window.__sim.yaw = -w * 180 / Math.PI; }, w);
  for (let k = 0; k < 45; k++) {
    const th = w * k, dn = R * Math.cos(th) - R, de = R * Math.sin(th);
    await ctx.setGeolocation({ latitude: lat0 + dn / 111320, longitude: lon0 + de / (111320 * Math.cos(lat0 * Math.PI / 180)), accuracy: 5 });
    await page.waitForTimeout(1000);
    if (k === 20) {
      // app in secondo piano per 15 s (schermo spento): al ritorno il pilota viene avvisato
      const vis = st => page.evaluate(st => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => st }); document.dispatchEvent(new Event('visibilitychange')); }, st);
      // come su iPhone: pagina nascosta e congelata (niente timer, GPS né sensori), poi si torna
      const cdp = await ctx.newCDPSession(page);
      await vis('hidden'); await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      await page.waitForTimeout(15000);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' }); await vis('visible');
      const note = await page.waitForSelector('#dnote:not([hidden])', { timeout: 3000 }).then(e => e.textContent()).catch(() => '');
      ok('interruzione: al ritorno il pilota è avvisato', /Registrazione ferma per 1[5-7] s/.test(note), note.replace(/\s+/g, ' ').slice(0, 90));
      if (SS) await page.screenshot({ path: `${SS}/06d-dash-gap.png` });
      await page.click('#gapOk').catch(() => {});
    }
    if (k === 30) await shot('06-dash');
    if (k === 33) { await shotLand('06b-dash-landscape'); k += 1; }
    if (k === 36) {
      // a metà giro il sistema gira lo schermo (in piega forte succede): il cruscotto deve restare
      // com'era rispetto al telefono, cioè ruotato al contrario dello schermo
      await page.evaluate(() => { window.__ang = 270; });
      await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(900);
      const r = await page.evaluate(() => {
        const d = document.querySelector('.dash'), b = d.getBoundingClientRect(), st = document.querySelector('#stop').getBoundingClientRect();
        return { cls: d.className, w: Math.round(b.width), h: Math.round(b.height), cw: d.offsetWidth, ch: d.offsetHeight, sx: Math.round(st.left + st.width / 2), sw: Math.round(st.width), sh: Math.round(st.height) };
      });
      if (SS) await page.screenshot({ path: `${SS}/06c-dash-rotated.png` });
      ok('schermo girato a metà giro: il cruscotto resta fermo', /rot270/.test(r.cls) && !/\bland\b/.test(r.cls) && r.cw === 390 && r.ch === 844 && r.w === 844 && r.h === 390 && r.sx < 200 && r.sh > r.sw,
        `${r.cls.replace(/\s+/g, ' ')} · ${r.cw}×${r.ch} · stop a x=${r.sx}`);
      await page.evaluate(() => { window.__ang = 0; });
      await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
      ok('schermo di nuovo dritto: cruscotto normale', await page.evaluate(() => !/rot\d/.test(document.querySelector('.dash').className)));
      k += 1;
    }
  }
  const dash = await page.evaluate(() => ({ spd: +document.querySelector('#spd').textContent, lean: document.querySelector('#lgTxt').textContent, mxR: parseInt(document.querySelector('#mxR').textContent), mxL: parseInt(document.querySelector('#mxL').textContent), gpsOnly: document.querySelector('#gpsOnly').hidden }));
  ok('cruscotto: velocità ≈ 72 km/h', Math.abs(dash.spd - 72) <= 4, dash.spd + ' km/h');
  // il GPS finto non ha velocità: l'app la ricava dai punti, che arrivano a intervalli irregolari
  // (setGeolocation ogni ~1 s), quindi la velocità e la piega richiesta oscillano di qualche grado
  ok('cruscotto: piega a destra ≈ 22°', Math.abs(dash.mxR - 22) <= 4 && dash.mxL <= 2, `dx ${dash.mxR}°, sx ${dash.mxL}°`);
  ok('cruscotto: niente "Solo GPS" con sensori calibrati', dash.gpsOnly === true);
  ok('voce: fischio oltre la soglia di piega', await page.evaluate(() => window.__beeps) >= 1, (await page.evaluate(() => window.__beeps)) + ' fischi');
  await hold(page, '#stop');
  await page.waitForSelector('#sv', { timeout: 10000 });
  ok('salvataggio: la moto è già scelta', await page.$eval('#bk', e => e.selectedOptions[0].textContent === 'CBR prova').catch(() => false));
  await page.click('.sheet').catch(() => {});
  ok('il pannello di salvataggio non si chiude toccando fuori', !!(await page.$('#sv')));
  await page.click('#sv button.primary');
  await page.waitForSelector('#map', { timeout: 20000 });
  await page.waitForTimeout(2500);
  await shot('07-ride'); await shot('08-ride-full', true);
  const stats = await page.$$eval('.stat, .rhead', els => els.map(e => e.innerText.replace(/\n/g, ' ')));
  ok('statistiche del giro', stats.some(s => /max dx\s*(19|2[0-6])[,0-9]*°/.test(s)), JSON.stringify(stats.slice(0, 6)));
  const rideUrl = page.url();
  // interruzione, curve, GPX
  ok('giro: l\'interruzione è segnalata', /Registrazione interrotta una volta/.test(await page.textContent('body')));
  const curvesTxt = await page.$$eval('#curves .item.curve', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('giro: curve una per una', curvesTxt.length >= 1 && curvesTxt.every(t => /Destra · (1[89]|2\d)°/.test(t)), curvesTxt.slice(0, 3).join(' | '));
  await page.click('#curves .item.curve'); await page.waitForTimeout(800);
  const cvTxt = await page.textContent('#cvTxt').catch(() => '');
  ok('giro: dettaglio della curva con lettura', /alla corda a \d+ km\/h/.test(cvTxt) && !!(await page.$('#cvS canvas')) && !(await page.$('#cS')), cvTxt);
  await shot('07b-ride-curve');
  ok('giro: voto e consiglio della curva', /\d|breve/.test(await page.textContent('.cvote, #cvD').catch(() => '')) && !!(await page.$('.cvote')), (await page.textContent('.cvote').catch(() => '')).replace(/\s+/g, ' '));
  ok('giro: quanto è affidabile la misura', /Misura|cautela/.test(await page.textContent('#trust')) && /±\d°/.test(await page.textContent('#trust')), (await page.textContent('#trust')).trim());
  ok('giro: tempo in piega', !!(await page.$('.ltime')));
  // piega sbagliata: via la curva, poi rimessa
  const maxDx = () => page.textContent('.rhead .r b').catch(() => '0');
  const dx0 = await maxDx();
  await page.click('#cvBad'); await page.click('.sheet button.primary, .sheet .btn.danger'); await page.waitForTimeout(3500);
  const dx1 = await maxDx();
  await page.click('#moreBtn'); await page.click('#unskip'); await page.waitForTimeout(3500);
  ok('piega sbagliata: tolta dai massimi e rimessa', dx0 !== dx1 && (await maxDx()) === dx0, `${dx0} → ${dx1} → ${await maxDx()}`);
  await page.waitForSelector('#curves .item.curve');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#moreBtn').then(() => page.click('#gpxBtn'))]);
  await page.click('.sheet [data-close]'); await page.waitForTimeout(300);
  const gpx = require('fs').readFileSync(await dl.path(), 'utf8');
  ok('giro: esportazione GPX', dl.suggestedFilename().endsWith('.gpx') && (gpx.match(/<trkpt /g) || []).length > 40 && (gpx.match(/<trkseg>/g) || []).length === 2, `${dl.suggestedFilename()}, ${(gpx.match(/<trkpt /g) || []).length} punti`);
  // CSV di tutti i canali e qualità dei dati (fase 1), nel menu ⋯
  const [dc] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#moreBtn').then(() => page.click('#csvBtn'))]);
  const csvTxt = require('fs').readFileSync(await dc.path(), 'utf8').replace(/^\ufeff/, ''), csvRows = csvTxt.trim().split(/\r\n/);
  ok('giro: esportazione CSV', dc.suggestedFilename().endsWith('.csv') && /^ora;t_s;lat;lon;velocita_kmh;piega_deg/.test(csvRows[0]) && csvRows.length > 100 && csvRows.slice(1).every(r => r.split(';').length === csvRows[0].split(';').length),
    `${dc.suggestedFilename()}, ${csvRows.length - 1} righe, ${csvRows[0].split(';').length} colonne`);
  const qd = await page.$('.sheet details');
  if (qd) { await page.click('.sheet details summary'); await page.waitForTimeout(200); }
  const qTxt = qd ? (await qd.textContent()).replace(/\s+/g, ' ') : '';
  ok('giro: qualità dei dati nel menu', /letture al secondo/.test(qTxt) && /posizioni al secondo/.test(qTxt) && /G laterale è calcolata/.test(qTxt), qTxt.slice(0, 120));
  await shot('07d-ride-more');
  await page.click('.sheet [data-close]'); await page.waitForTimeout(300);
  // confronto con un altro giro sullo stesso cerchio, più lento
  const otherId = await page.evaluate(async () => {
    const api = await import('./js/api.js');
    const R = 100, v = 18, w = v / R, S = [];
    for (let i = 0; i < 300; i++) {
      const th = w * i / 10, dn = R * Math.cos(th) - R, de = R * Math.sin(th);
      S.push({ t: i * 100, la: 45 + dn / 111320, lo: 9 + de / (111320 * Math.cos(45 * Math.PI / 180)), s: v * 3.6, l: Math.atan(v * w / 9.81) * 180 / Math.PI, gx: v * w / 9.81, gy: 0, al: 100 });
    }
    const id = crypto.randomUUID();
    await api.saveRide({ id, t0: Date.now() - 3600e3, samples: S, title: 'Confronto prova', visibility: 'private' });
    // il caricamento parte in sottofondo: si aspetta che sia finito
    for (let i = 0; i < 60 && (await api.myPending()).some(p => p.id === id); i++) await new Promise(r => setTimeout(r, 500));
    return id;
  });
  await page.click('#cmpBtn'); await page.waitForSelector(`.sheet [data-id="${otherId}"]`, { timeout: 15000 });
  ok('confronto: il giro nella stessa zona è segnato', /stessa zona/.test(await page.textContent(`.sheet [data-id="${otherId}"]`)));
  await page.click(`.sheet [data-id="${otherId}"]`);
  await page.waitForSelector('#cmpBox .list, #cmpBox .banner', { timeout: 15000 });
  const cmpTxt = (await page.textContent('#cmpBox')).replace(/\s+/g, ' ').trim();
  ok('confronto: tratti in comune con il distacco', /in comune/.test(cmpTxt) && /Tratto 1/.test(cmpTxt) && await page.isVisible('#cD canvas'), cmpTxt.slice(0, 140));
  await page.click('#cmpBox [data-st]'); await page.waitForTimeout(800);
  await shot('07c-ride-compare'); await shot('08b-ride-compare-full', true);
  // ---------------------------------------------------------------- fantasma e replay 3D
  // un giro vero (oltre 1 km) sullo stesso cerchio a 18 m/s, poi si riparte a 20: il cruscotto deve
  // agganciarlo, dare vantaggio, e a fine giro proporre confronto e replay con le due moto
  await page.evaluate(async () => {
    const api = await import('./js/api.js');
    const R = 100, v = 18, w = v / R, S = [];
    for (let i = 0; i < 1500; i++) {
      const th = w * i / 10, dn = R * Math.cos(th) - R, de = R * Math.sin(th);
      S.push({ t: i * 100, la: 45 + dn / 111320, lo: 9 + de / (111320 * Math.cos(45 * Math.PI / 180)), s: v * 3.6, l: 18.3, gx: v * w / 9.81, gy: 0, al: 100 });
    }
    const id = crypto.randomUUID();
    await api.saveRide({ id, t0: Date.now() - 7200e3, samples: S, title: 'Fantasma prova', visibility: 'private' });
    for (let i = 0; i < 60 && (await api.myPending()).some(p => p.id === id); i++) await new Promise(r => setTimeout(r, 500));
  });
  await ctx.setGeolocation({ latitude: 45, longitude: 9, accuracy: 5 });
  await page.goto(BASE + '#/registra'); await page.waitForSelector('#ghostSel', { timeout: 15000 });
  ok('fantasma: scelta del giro, automatica di serie', await page.$eval('#ghostSel', e => e.value === 'auto' && /Fantasma prova/.test(e.textContent)));
  await page.uncheck('#diag');
  await page.click('#startBtn'); await page.waitForSelector('.dash #ghost');
  let gOn = 0, gTxt = '';
  for (let k = 0; k < 26; k++) {
    const th = w * k, dn = R * Math.cos(th) - R, de = R * Math.sin(th);
    await ctx.setGeolocation({ latitude: lat0 + dn / 111320, longitude: lon0 + de / (111320 * Math.cos(lat0 * Math.PI / 180)), accuracy: 5 });
    await page.waitForTimeout(1000);
    if (await page.$('#ghost:not(.off)')) { gOn++; gTxt = (await page.textContent('#ghost')).replace(/\s+/g, ' ').trim(); }
    if (k === 20) await shot('06e-dash-ghost');
    if (k === 22) await shotLand('06f-dash-ghost-landscape');
  }
  const gGap = parseFloat(await page.textContent('#ghGap').then(t => t.replace(',', '.').replace('−', '-')));
  ok('fantasma: agganciato, in vantaggio', gOn >= 10 && gGap > 0.4 && gGap < 4, `${gOn} s, ${gTxt}`);
  ok('fantasma: la sua piega sull\'arco', await page.$eval('#lgGh', e => e.getAttribute('visibility') === 'visible' && /rotate\((1[789]|2[01])/.test(e.style.transform)), await page.$eval('#lgGh', e => e.style.transform));
  await hold(page, '#stop'); await page.waitForSelector('#sv', { timeout: 10000 });
  const sumTxt = (await page.textContent('.sheet')).replace(/\s+/g, ' ');
  ok('fantasma: riepilogo a fine giro', /di vantaggio sul fantasma/.test(sumTxt) || gGap < 1, sumTxt.slice(0, 120));
  await page.fill('#tt', 'Contro il fantasma'); await page.click('#sv button.primary');
  await page.waitForSelector('#cmpBox .list', { timeout: 30000 });
  ok('fantasma: il giro si apre col confronto', /in comune/.test(await page.textContent('#cmpBox')));
  await page.waitForTimeout(5000);   // caricamento finito: la pagina si ridisegna una volta
  await page.waitForSelector('#cmpBox .list', { timeout: 20000 });
  await page.click('#r3Btn'); await page.waitForSelector('.r3d', { timeout: 20000 });
  await page.waitForTimeout(3000);
  const r3 = await page.evaluate(() => ({ spd: +document.querySelector('#r3spd').textContent, gap: !document.querySelector('#r3gap').hidden, sub: document.querySelector('#r3sub').textContent }));
  ok('replay 3D: si muove, con le due moto', r3.spd > 40 && r3.gap, JSON.stringify(r3));
  await page.click('#r3play'); await shot('07e-replay3d'); await page.click('#r3view'); await page.waitForTimeout(300); await shot('07f-replay3d-helmet');
  await page.click('#r3cmp'); await page.waitForSelector('.sheet [data-id]'); await page.click('.sheet [data-close]'); await page.waitForTimeout(400);
  const u3 = page.url();
  await page.goBack(); await page.waitForTimeout(400);
  ok('replay 3D: Indietro chiude il replay e resta sul giro', !(await page.$('.r3d')) && page.url() === u3 && !!(await page.$('#map')));
  // video della curva: si registra dal replay, poi si guarda e si condivide
  await page.waitForSelector('#cvFilm', { timeout: 20000 }); await page.click('#cvFilm'); await page.waitForSelector('.r3d.filming', { timeout: 20000 });
  await page.waitForTimeout(3000); await shot('07g-replay3d-film');
  await page.waitForSelector('#vv', { timeout: 60000 });
  const vid = await page.evaluate(async () => {
    const v = document.querySelector('#vv'), b = await (await fetch(v.src)).blob(), u = new Uint8Array(await b.arrayBuffer());
    let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return { w: v.videoWidth, h: v.videoHeight, size: b.size, type: b.type, data: btoa(s) };
  });
  ok('video della curva: verticale, registrato', vid.w === 720 && vid.h === 1280 && vid.size > 100000, `${vid.w}×${vid.h}, ${(vid.size / 1024).toFixed(0)} kB, ${vid.type}`);
  if (SS) require('fs').writeFileSync(`${SS}/curva.${vid.type.includes('mp4') ? 'mp4' : 'webm'}`, Buffer.from(vid.data, 'base64'));
  await shot('07h-video'); await page.click('.sheet [data-close]'); await page.waitForTimeout(300);
  await page.goBack(); await page.waitForTimeout(400);
  // senza calibrazione: si parte senza domande e il cruscotto dice che si sta calibrando
  const cal0 = await page.evaluate(() => { const c = localStorage.getItem('piega_cal'); localStorage.removeItem('piega_cal'); return c; });
  await page.goto(BASE + '#/registra'); await page.waitForSelector('#startBtn'); await page.waitForTimeout(500);
  await page.click('#startBtn'); await page.waitForSelector('.dash', { timeout: 5000 }); await page.waitForTimeout(3500);
  const pill = await page.$eval('#gpsOnly', e => !e.hidden && e.textContent);
  ok('senza calibrare: si parte subito e il cruscotto dice «Mi calibro»', /^Mi calibro \d\/8$/.test(pill || ''), String(pill));
  await shot('06g-dash-autocal');
  await hold(page, '#stop'); await page.waitForTimeout(1500);
  if (await page.$('#sv')) { await page.click('#drop'); await page.waitForTimeout(300); await page.locator('.sheet .btn.danger').last().click(); await page.waitForTimeout(500); }
  await page.evaluate(c => localStorage.setItem('piega_cal', c), cal0);
  await page.goto(BASE + '#/garage'); await page.waitForSelector('.odo');
  ok('garage: i giri salvati contano per la moto', /[12] gir/.test(await page.textContent('[data-bike]')), (await page.textContent('[data-bike] p')).trim());
  // dati diagnostici: elenco nelle impostazioni, file e invio
  await page.goto(BASE + '#/impostazioni'); await page.waitForSelector('#diagH');
  const drow = await page.$$eval('[data-diag]', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('diagnostica: registrazione nell\'elenco, legata al giro', drow.length === 1 && /Giro del/.test(drow[0]), drow[0]);
  const [dd] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('[data-diag] [data-dfile]')]);
  const dpath = await dd.path();
  const { readDiag, replay, report } = await import('./replay.mjs');
  const rep = replay(readDiag(dpath));
  const txt = report(rep);
  const fid = (txt.match(/scarto medio ([\d.]+)°, massimo ([\d.]+)°/) || []).slice(1).map(Number);
  ok('diagnostica: il file del browser si ripassa nel registratore, uguale', dd.suggestedFilename().endsWith('.json.gz') && fid.length === 2 && fid[1] < 1 && rep.samples.length > 300,
    `${dd.suggestedFilename()} · ${(require('fs').statSync(dpath).size / 1024).toFixed(0)} kB · ${rep.samples.length} campioni · scarto massimo ${fid[1]}°`);
  ok('diagnostica: l\'interruzione è nel file', rep.events.some(e => e.kind === 'gap') && rep.events.filter(e => e.kind === 'vis').length === 2);
  await page.click('[data-diag] [data-dup]');
  await page.waitForFunction(() => /inviata/.test(document.querySelector('[data-diag]')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  ok('diagnostica: invio per l\'analisi', /inviata/.test(await page.textContent('[data-diag]')));
  await shot('13-diag');
  await page.goto(rideUrl); await page.waitForSelector('#map', { timeout: 20000 });
  // condivisione con link: aperto dal proprietario porta alla pagina completa
  await page.click('#shareBtn'); await page.waitForSelector('#ls');
  await page.check('#ls'); await page.waitForTimeout(800);
  const link = await page.evaluate(() => {
    let u = null; navigator.share = d => { u = d.url; return Promise.resolve(); };
    document.querySelector('#sl').click(); return new Promise(r => setTimeout(() => r(u), 300));
  });
  ok('il link di condivisione è valido', /#\/s\/[0-9a-f-]{36}$/.test(link || ''), link);
  await page.click('.sheet [data-close]');
  await page.goto(link); await page.waitForTimeout(2500);
  ok('il proprietario che apre il link va alla pagina del giro', page.url() === rideUrl, page.url());
  await page.click('#moreBtn'); await page.check('#pub'); await page.waitForTimeout(1000);
  await page.click('.sheet [data-close]');
  await page.goto(BASE + '#/esplora'); await page.waitForTimeout(3000);
  await shot('09-explore');
  ok('"Altri risultati" nascosto con pochi giri', !(await page.isVisible('#more')));

  // ---------------------------------------------------------------- uscita di gruppo
  await page.goto(gUrl); await page.waitForSelector('#startS', { timeout: 15000 });
  await page.click('#startS'); await page.click('#pf button.primary');
  await page.waitForSelector('#startBtn', { timeout: 15000 });
  await page.click('#startBtn'); await page.waitForSelector('.dash');
  for (let k = 0; k < 14; k++) { await ctx.setGeolocation({ latitude: 45 + k * 0.0002, longitude: 9.001, accuracy: 6 }); await page.waitForTimeout(1000); }
  const sid = await page.evaluate(async () => (await import('./js/idb.js')).idb.getMeta('rec').then(m => m.session_id));
  // il secondo pilota è nell'uscita, 1,1 km più a nord, e poi lancia un allarme di caduta
  await p2.evaluate(async sid => {
    const api = await import('./js/api.js');
    await api.pushPosition({ lat: 45.0126, lon: 9.001, speed: 48, heading: 0, session_id: sid, follow_token: null, notify_ids: [] });
  }, sid);
  await page.waitForSelector('#glist .gitem:not(.none)', { timeout: 25000 });
  const gi = await page.textContent('#glist .gitem');
  ok('cruscotto di gruppo: il compagno con la distanza', /km/.test(gi) && /1,[01] km/.test(gi), gi.replace(/\s+/g, ' ').trim());
  await page.waitForTimeout(500); await shot('10a-dash-group');
  await shotLand('10b-dash-group-landscape');
  await p2.evaluate(async sid => {
    const api = await import('./js/api.js');
    await api.raiseAlert({ session_id: sid, lat: 45.0126, lon: 9.001, notify_ids: [], follow_token: null });
  }, sid);
  await page.waitForSelector('#dalert:not([hidden])', { timeout: 25000 });
  ok('cruscotto: allarme del compagno ben visibile', (await page.textContent('#dalert')).includes('potrebbe essere caduto'));
  await page.waitForTimeout(3000);
  ok('l\'allarme compare una volta sola', await page.isHidden('#dnote'));
  await shot('10c-dash-alert');
  await ctx2.close();
  const p3 = await ctx.newPage();
  await p3.goto(BASE + '#/uscita/' + sid);
  await p3.waitForFunction(() => document.querySelectorAll('#who .item').length >= 2, null, { timeout: 20000 }).catch(() => {});
  if (SS) await p3.screenshot({ path: `${SS}/10-session-live.png` });
  const who = await p3.$$eval('#who .item', e => e.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('posizioni live visibili nell\'uscita', who.length === 2, who.join(' | ') || (await p3.textContent('body')).replace(/\s+/g, ' ').slice(0, 200));
  await p3.close();
  await hold(page, '#stop');
  await page.waitForSelector('#sv'); await page.click('#sv button.primary');
  await page.waitForSelector('#map', { timeout: 20000 });
  await page.goto(BASE + '#/uscita/' + sid); await page.waitForSelector('#end', { timeout: 15000 });
  await page.click('#end'); await page.click('.sheet #ok');
  await page.waitForSelector('#pp', { timeout: 15000 });
  ok('uscita chiusa: si passa al replay', true);
  await page.click('#pp'); await page.waitForTimeout(1500);
  await shot('11-replay');
  await shotLand('11b-replay-landscape');

  // ---------------------------------------------------------------- allarme di prova
  await page.goto(BASE + '#/impostazioni'); await page.waitForSelector('#testAlarm');
  await page.click('#testAlarm'); await page.waitForTimeout(1200);
  ok('allarme di prova', !!(await page.$('.alarm')));
  await shot('12-alarm');
  await shotLand('12b-alarm-landscape');
  await page.click('.alarm #ok');

  // ---------------------------------------------------------------- computer (stesso account)
  const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: await ctx.storageState() });
  const dp = await dctx.newPage();
  dp.on('pageerror', e => errs.push('pageerror (pc): ' + e.message));
  await dp.goto(BASE + '#/giri'); await dp.waitForSelector('.list .item', { timeout: 20000 });
  const side = await dp.$eval('.nav', n => { const r = n.getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left }; });
  ok('pc: barra di navigazione a sinistra', side.l === 0 && side.w < 300 && side.h > 800, JSON.stringify(side));
  const appL = await dp.$eval('#app', a => a.getBoundingClientRect().left);
  ok('pc: la pagina non finisce sotto la barra', appL >= side.w - 1, String(appL));
  if (SS) await dp.screenshot({ path: `${SS}/20-pc-rides.png` });
  await dp.click('.list .item'); await dp.waitForSelector('#cvD h3', { timeout: 20000 }); await dp.waitForTimeout(800);
  const [mb, cb] = await Promise.all([dp.$eval('#map', e => e.getBoundingClientRect().toJSON()), dp.$eval('#cvD', e => e.getBoundingClientRect().toJSON())]);
  ok('pc: mappa e dettaglio curva affiancati', cb.left > mb.right && Math.abs(cb.top - mb.top) < 80, `${Math.round(mb.right)} / ${Math.round(cb.left)}`);
  if (SS) await dp.screenshot({ path: `${SS}/21-pc-ride.png` });
  await dp.goto(BASE + '#/registra'); await dp.waitForSelector('.page h2');
  ok('pc: niente registrazione, spiegato perché', (await dp.textContent('.page')).includes('Si registra dal telefono') && !(await dp.$('#startBtn')));
  await dp.goto(BASE + '#/admin'); await dp.waitForSelector('.page .empty, #atabs', { timeout: 15000 });
  ok('pc: backoffice rifiutato a chi non è admin', (await dp.textContent('.page')).includes('riservata'));
  if (process.env.ADMIN_SQL) {
    const { execSync } = require('child_process');
    execSync(`./scripts/sql.sh -c "insert into public.admins(user_id) select id from public.profiles where username = '${user}'"`);
    await dp.goto(BASE + '#/impostazioni'); await dp.waitForSelector('#out');
    await dp.evaluate(() => localStorage.removeItem('piega_cache'));
    await dp.reload(); await dp.waitForSelector('a[href="#/admin"]', { timeout: 15000 });
    await dp.click('a[href="#/admin"]'); await dp.waitForSelector('.stats .stat', { timeout: 20000 });
    ok('admin: panoramica', (await dp.$$('.stats .stat')).length >= 8);
    if (SS) await dp.screenshot({ path: `${SS}/22-admin.png` });
    for (const t of ['users', 'rides', 'diag', 'alerts']) {
      await dp.click(`#atabs [data-t=${t}]`); await dp.waitForTimeout(1500);
      const txt = await dp.textContent('#abody');
      ok(`admin: scheda ${t}`, !/Carico…|not_admin|error/i.test(txt), txt.slice(0, 80));
      if (SS && t === 'users') await dp.screenshot({ path: `${SS}/23-admin-users.png` });
    }
  }
  await dctx.close();

  ok('nessun errore nella pagina', errs.length === 0, errs.slice(0, 5).join(' | '));
  console.log(`\nutenti di prova: ${user}, ${user2}`);
  console.log(fails ? `${fails} controlli FALLITI` : 'tutti i controlli superati');
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
