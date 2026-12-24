// Fantasma dal vivo, giro contro il fantasma, replay 3D con due moto, video della curva, partenza senza calibrare.
const { part, ok, open, signup, sleep, sensors, circle, hold, saveRide, SS, GL } = require('./lib.cjs');
const fs = require('fs'), path = require('path');
part(async browser => {
  const t = await open(browser), { page, ctx } = t; await signup(t, 'Fantasma Prova');
  await page.evaluate(async () => { const api = await import('./js/api.js'); await api.addBike({ name: 'Moto prova', kind: 'naked', color: '#1f6fe0', tyre_w: 180, odo_km: 9000 }, true); });
  // un giro vero (oltre 1 km) sul cerchio a 18 m/s; poi si riparte a 20: il cruscotto lo deve agganciare
  const ghost = await saveRide(page, { v: 18, n: 1500, title: 'Fantasma prova', ago: 7200, bike: true });
  await t.go('#/registra', '#rows', 600); await sensors(page);
  ok('fantasma: acceso di serie sul giro più veloce', /Il mio più veloce/.test(await t.text('[data-k=ghost]')));
  await page.click('[data-k=ghost]'); await page.waitForSelector('.sheet .pk'); ok('fantasma: si può scegliere un giro preciso', /più veloce/.test(await t.text('.sheet .pk.on')) && (await t.texts('.sheet .pk')).some(x => /Fantasma prova/.test(x)));
  await t.shot('20-scelta-fantasma'); await page.click('.sheet .pk.on'); await sleep(400);
  await page.click('[data-k=sensors]'); await page.click('#calBtn'); await page.waitForSelector('#probe:not([hidden])', { timeout: 12000 }); await page.click('#probeSkip'); await sleep(400); await page.click('#probeSkip'); await page.waitForSelector('#probe', { state: 'hidden', timeout: 5000 }); await t.close();

  // ---------------------------------------------------------------- contro il fantasma
  await page.click('#startBtn'); await page.waitForSelector('.dash #ghost'); await page.evaluate(() => { window.__sim.yaw = -0.2 * 180 / Math.PI; });
  // la posizione segue l'orologio e non il numero del passo: con la macchina carica i passi si allungano e si andrebbe più piano del fantasma
  const at = circle(100, 20), t0 = Date.now(); let on = 0, txt = '';
  for (let k = 0; k < 28; k++) { await ctx.setGeolocation(at((Date.now() - t0) / 1000)); await sleep(1000); if (await page.$('#ghost:not(.off)')) { on++; txt = await t.text('#ghost'); } if (k === 20) await t.shot('21-cruscotto-fantasma'); if (k === 22) await t.shotLand('21b-cruscotto-fantasma-orizzontale'); }
  const gap = parseFloat((await t.text('#ghGap')).replace(',', '.').replace('−', '-')); ok('fantasma: agganciato, in vantaggio', on >= 10 && gap > 0.4 && gap < 4, `${on} s, ${txt}`);
  ok('fantasma: la sua piega sull\'arco', await page.$eval('#lgGh', e => e.getAttribute('visibility') === 'visible' && /rotate\((1[789]|2[01])/.test(e.style.transform)), await page.$eval('#lgGh', e => e.style.transform));
  await hold(page, '#stop'); await page.waitForSelector('#sv', { timeout: 10000 }); const sum = await t.text('.sheet');
  ok('fantasma: riepilogo a fine giro', /di vantaggio sul fantasma/.test(sum) || gap < 1, sum.slice(0, 120)); await t.shot('22-salva-fantasma');
  await page.fill('#tt', 'Contro il fantasma'); await page.click('#sv button.primary');
  await page.waitForSelector('#shareBtn', { timeout: 40000 }); await page.waitForFunction(() => document.querySelector('#cmpMapLeg')?.textContent, null, { timeout: 30000 });
  await page.click('[data-tab=confronto]'); await page.waitForSelector('#cmpBox .list'); ok('giro finito: si apre già confrontato col fantasma', /Fantasma prova/.test(await t.text('#cmpMapLeg')) && /Fantasma prova/.test(await t.text('#cmpWho')), (await t.text('#cmpBox')).slice(0, 150)); await t.shot('23-giro-contro-fantasma', true);
  await saveRide(page, { v: 15, n: 1500, title: 'Terzo giro', ago: 90000 });

  // ---------------------------------------------------------------- replay 3D
  // toccato mentre il giro a confronto si sta ancora scaricando e arrivano dati nuovi: il tocco non va perso (sul sito vero, il 24/12/2026, succedeva)
  const slow = u => /rest\/v1/.test(u.href) && u.href.includes(ghost.id); await page.route(slow, async r => { await sleep(3000); await r.continue().catch(() => {}); });
  await page.reload(); await page.waitForSelector('#r3Btn', { timeout: 25000 }); await sleep(700); await page.evaluate(async () => { const { redrawSoon } = await import('./js/app.js'); document.querySelector('#r3Btn').click(); redrawSoon(); });
  ok('replay 3D: si apre anche se intanto arrivano dati nuovi, e aspetta il giro a confronto', !!(await page.waitForSelector('.r3d', { timeout: 15000 }).catch(() => null)) && !!(await page.waitForFunction(() => /Fantasma prova/.test(document.querySelector('#r3gaps')?.textContent || ''), null, { timeout: 25000 }).catch(() => null)));
  await sensors(page);      // (ricaricando la pagina se ne erano andati, e più sotto si riparte a registrare)
  await page.unroute(slow); if (await page.$('.r3d')) { await page.click('#r3x'); await page.waitForSelector('.r3d', { state: 'detached' }); await sleep(600); }
  await page.click('#r3Btn'); await page.waitForSelector('.r3d', { timeout: 25000 }); await page.waitForFunction(() => document.querySelector('#r3load')?.hidden, null, { timeout: 60000 }).catch(() => {}); await sleep(3000); await page.waitForFunction(() => !document.querySelector('#r3gap').hidden && +document.querySelector('#r3spd').textContent > 40, null, { timeout: 20000 }).catch(() => {});      // (il giro comincia da fermo)
  const r3 = await page.evaluate(() => ({ spd: +document.querySelector('#r3spd').textContent, gap: !document.querySelector('#r3gap').hidden, gaps: document.querySelector('#r3gaps').textContent, sub: document.querySelector('#r3sub').textContent, map: document.querySelector('#r3map').width, cr: document.querySelector('.r3-cr')?.textContent || '' }));
  ok('replay 3D: si muove, con le due moto e la mappa', r3.spd > 40 && r3.gap && r3.map > 50, JSON.stringify(r3)); ok('replay 3D: dice da dove viene la strada', /OpenStreetMap|traccia GPS/.test(r3.cr), r3.cr);
  await page.click('#r3play'); await t.shot('24-replay'); const seen = []; for (const b of await page.$$('#r3view button')) { await b.click(); await sleep(700); seen.push(await t.text('#r3view .on')); await t.shot(`24-replay-vista${seen.length}`); }
  ok('replay 3D: cinque inquadrature', new Set(seen).size === 5 && seen.includes('Davanti') && seen.includes('Casco'), seen.join(', ')); await page.click('#r3view button');
  ok('replay 3D: di quanto si sporge il pilota', /^\d+$/.test(await t.text('#r3body')) && /corpo/.test(await t.text('#r3bodyl')), `${await t.text('#r3body')} ${await t.text('#r3bodyl')}`);
  await page.click('#r3bodyl'); ok('replay 3D: il numero si spiega', /baricentro/.test(await t.text('.sheet'))); await page.click('.sheet [data-close]'); await sleep(400);
  await page.click('#r3cmp'); await page.locator('.sheet [data-id]', { hasText: 'Terzo giro' }).click(); await page.waitForFunction(() => /Terzo giro/.test(document.querySelector('#r3gaps').textContent), null, { timeout: 30000 }).catch(() => {}); ok('replay 3D: un terzo giro in corsa', /Fantasma prova/.test(await t.text('#r3gaps')) && /Terzo giro/.test(await t.text('#r3gaps')), await t.text('#r3gaps')); await t.shot('24b-replay-tre-moto');
  const url = page.url(); await page.goBack(); await sleep(500); ok('replay 3D: Indietro lo chiude e resta sul giro', !(await page.$('.r3d')) && page.url() === url && !!(await page.$('#map')));
  // video della curva: si registra dal replay, poi si guarda e si condivide
  // (il video si prende mentre nasce: riscaricarlo dal suo indirizzo blob: la protezione della pagina non lo permette)
  await page.evaluate(() => { const o = URL.createObjectURL; URL.createObjectURL = b => { if (/^video/.test(b.type)) window.__film = b; return o.call(URL, b); }; });
  await page.click('[data-tab=curve]'); await page.click('#cvFilm'); await page.waitForSelector('.r3d.filming', { timeout: 60000 }); await sleep(3000); await t.shot('25-registra-video'); await page.waitForSelector('#vv', { timeout: 120000 });
  const vid = await page.evaluate(async () => { const v = document.querySelector('#vv'), b = window.__film, u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return { w: v.videoWidth, h: v.videoHeight, size: b.size, type: b.type, data: btoa(s) }; });
  ok('video della curva: verticale, registrato', vid.w === 720 && vid.h === 1280 && vid.size > 100000, `${vid.w}×${vid.h}, ${(vid.size / 1024).toFixed(0)} kB, ${vid.type}`);
  if (SS) fs.writeFileSync(path.join(SS, `curva.${vid.type.includes('mp4') ? 'mp4' : 'webm'}`), Buffer.from(vid.data, 'base64')); await t.shot('26-video'); await page.click('.sheet [data-close]'); await sleep(400); await page.goBack(); await sleep(500);

  // ---------------------------------------------------------------- senza calibrazione: si parte senza domande
  await page.evaluate(() => localStorage.removeItem('piega_cal')); await ctx.setGeolocation(at(0)); await t.go('#/registra', '#startBtn', 600); ok('senza calibrazione: la riga lo dice, «Via» c\'è', /Si calibrano in marcia/.test(await t.text('[data-k=sensors]')));
  await page.click('#startBtn'); await page.waitForSelector('.dash', { timeout: 5000 }); await sleep(3500);
  const pill = await page.$eval('#gpsOnly', e => (e.hidden ? '' : e.textContent)); ok('senza calibrazione: il cruscotto dice «Mi calibro»', /^Mi calibro \d\/8$/.test(pill), pill); await t.shot('27-cruscotto-si-calibra');
  await hold(page, '#stop'); await sleep(1500);
  if (await page.$('#sv')) { await page.click('#drop'); await sleep(400); await page.locator('.sheet .btn.danger').last().click(); await sleep(700); } ok('giro scartato: si torna alla pagina da cui si era partiti', /#\/giro\//.test(page.url()) && !(await page.$('.dash')), page.url());
}, { args: GL });
