// Computer: stesso account, barra a sinistra, pagine a due colonne, niente registrazione; backoffice.
const { part, ok, open, signup, sleep, saveRide } = require('./lib.cjs');
const { execFileSync } = require('child_process'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
part(async browser => {
  const m = await open(browser), { user } = await signup(m, 'Computer Prova');
  await m.page.evaluate(async () => { const api = await import('./js/api.js'); await api.addBike({ name: 'Moto prova', kind: 'adventure', color: '#1f6fe0', tyre_w: 150, odo_km: 9000 }, true); });
  const a = await saveRide(m.page, { road: { lat: 43.95, lon: 11.45 }, v: 14, title: 'Giro da guardare', ago: 5400, bike: true }), b = await saveRide(m.page, { road: a.road, v: 12.5, title: 'Lo stesso, piano', ago: 90000 });
  const t = await open(browser, { who: 'computer', pc: true, state: await m.ctx.storageState(), geo: { latitude: 43.7696, longitude: 11.2558 } }), { page } = t; await m.ctx.close();
  const box = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; });

  await t.go('#/', '.hero', 1500); const side = await box('.nav'), app = await box('#app'); ok('barra di navigazione a sinistra, la pagina di fianco', side.l === 0 && side.w < 300 && side.h > 800 && app.l >= side.w - 1, JSON.stringify([side, app])); ok('home: si registra dal telefono', /Si registra dal telefono/.test(await t.text('.home')) && !(await page.$('a.go'))); await t.shot('70-pc-home');
  await t.go('#/giri', '.page .item', 600); await t.shot('71-pc-giri');
  await t.go('#/giro/' + a.id, '#cvD h3', 1500); const mb = await box('#map'), cb = await box('#tabs'); ok('giro: mappa a sinistra e schede a destra', cb.l > mb.r && Math.abs(cb.t - mb.t) < 120, JSON.stringify([mb, cb])); await t.shot('72-pc-giro');
  await page.click('[data-tab=confronto]'); await page.click('#cmpBtn'); await page.click(`.sheet [data-id="${b.id}"]`); await page.waitForSelector('#cmpBox .list', { timeout: 20000 }); await sleep(600); ok('confronto sulla stessa strada', /in comune/i.test(await t.text('#cmpBox')), (await t.text('#cmpBox')).slice(0, 140)); await t.shot('73-pc-confronto');
  await page.click('[data-tab=curve]'); await page.click('#cvNext'); await sleep(500); ok('la stessa curva nei due giri, coi numeri accanto', (await page.$$('.cmpc [role=row]')).length === 3 && /Lo stesso, piano/.test(await t.text('.cmpc')), (await t.text('.cmpc')).slice(0, 160));
  await t.go('#/registra', '.page h2'); ok('niente registrazione, spiegato perché', /Si registra dal telefono/.test(await t.text('.page')) && !(await page.$('#startBtn')));
  await t.go('#/esplora', '#res .item.rd', 1800); const map = await box('#map'), res = await box('#res'); ok('Esplora: elenco e mappa affiancati', res.r <= map.l + 2 || map.r <= res.l + 2, JSON.stringify([map, res])); await t.shot('74-pc-esplora');
  await t.go('#/strada/' + a.road, '.stats', 2500); ok('strada: GPX al posto di «Seguila sul cruscotto»', !!(await page.$('#gpx')) && !(await page.$('#fol'))); await t.shot('75-pc-strada');
  await t.go('#/giri/mappa', '#res .stats', 2500); await t.shot('76-pc-mappa'); await t.go('#/giri/riepilogo', '.rgrid', 900); await t.shot('77-pc-riepilogo'); await t.go('#/garage', '.odo', 500); await t.shot('78-pc-garage'); await t.go('#/impostazioni', '#out', 500); ok('impostazioni: «Questo computer», senza sensori', /Questo computer/.test(await t.text('.page')) && !(await page.$('[data-k=cal]'))); await t.shot('79-pc-impostazioni');
  // tastiera: le schede del giro si cambiano con le frecce, il primo Tab va alla navigazione
  await t.go('#/giro/' + a.id, '#cvD h3', 600); await page.focus('#t-curve'); await page.keyboard.press('ArrowRight'); await sleep(400); ok('tastiera: frecce fra le schede', (await page.evaluate(() => document.activeElement.id)) === 't-guida' && !(await page.isHidden('#p-guida')));

  // ---------------------------------------------------------------- backoffice
  await t.go('#/admin', '.page .empty, #atabs'); ok('backoffice rifiutato a chi non è admin', /riservata/.test(await t.text('.page')));
  if (process.env.ADMIN_SQL) {
    execFileSync('./scripts/sql.sh', ['-c', `insert into public.admins(user_id) select id from public.profiles where username = '${user}'`], { cwd: ROOT });
    await page.evaluate(() => localStorage.removeItem('piega_cache')); await page.reload(); await t.go('#/impostazioni', 'a[href="#/admin"]'); await page.click('a[href="#/admin"]'); await page.waitForSelector('.stats .stat', { timeout: 20000 });
    ok('admin: panoramica', (await page.$$('.stats .stat')).length >= 8); await t.shot('80-admin');
    for (const k of ['users', 'rides', 'diag', 'alerts']) { await page.click(`#atabs [data-t=${k}]`); await sleep(1500); const x = await t.text('#abody'); ok(`admin: scheda ${k}`, x && !/Carico…|not_admin|error/i.test(x), x.slice(0, 80)); if (k === 'users') await t.shot('81-admin-utenti'); }
    execFileSync('./scripts/sql.sh', ['-c', `delete from public.admins where user_id in (select id from public.profiles where username = '${user}')`], { cwd: ROOT });
  }
});
