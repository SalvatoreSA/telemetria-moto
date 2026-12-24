// Lingua e aspetto: quello che l'app sceglie da sola guardando il telefono, e quello che si sceglie nelle Impostazioni.
// (Le parole rimaste in italiano le trova FINTA=1 node test/e2e.cjs tocca, le frasi senza traduzione scripts/lingue.mjs.)
const { part, ok, open, signup, saveRide, sleep, BASE } = require('./lib.cjs');

part(async browser => {
  const lang = page => page.evaluate(() => document.documentElement.lang), ready = page => page.waitForSelector('#af, .hero, .top', { timeout: 25000 });
  // ---------------------------------------------------------------- la lingua del telefono, prima ancora di entrare
  for (const [locale, want, word] of [['de-AT', 'de', /Anmelden/], ['es-MX', 'es', /Entrar/], ['fr-CA', 'fr', /Se connecter|Connexion/], ['ja-JP', 'en', /Sign in|Log in/]]) {
    const v = await open(browser, { who: locale, extra: { locale } }); await v.go('', '#af'); const txt = await v.text('#app');
    ok(`un telefono in ${locale} apre Piega in ${want}`, await lang(v.page) === want && word.test(txt), `${await lang(v.page)} · ${txt.slice(0, 90)}`); await v.ctx.close();
  }

  // ---------------------------------------------------------------- si sceglie dalla pagina di accesso, e resta
  const t = await open(browser, { extra: { locale: 'it-IT' } }), { page } = t; await t.go('', '#af'); ok('un telefono in italiano resta in italiano', await lang(page) === 'it');
  await Promise.all([page.waitForNavigation(), page.locator('.langs button, .langs a', { hasText: 'English' }).click()]); await ready(page); ok('«English» cambia lingua prima di entrare', await lang(page) === 'en' && /Password/.test(await t.text('#af')));
  await signup(t, 'Pilota Lingue'); const { id } = await saveRide(page, { v: 17, n: 900, title: 'Giro di prova', ago: 7200 });
  await t.go('#/giro/' + id, '#tabs'); const ride = await t.text('#app'); ok('i numeri e le date vanno con la lingua', /\d\.\d km|\d\.\d\s?km/.test(ride) && !/\d,\d\s?km/.test(ride), ride.slice(0, 160)); await t.shot('70-giro-inglese', true);
  const db = async () => page.evaluate(async () => { const api = await import('./js/api.js'); return (await api.sb.from('profiles').select('lang').eq('id', api.me.id).single()).data?.lang; });
  let saved = null; for (let i = 0; i < 12 && saved !== 'en'; i++) { saved = await db(); await sleep(400); } ok('gli avvisi arriveranno in quella lingua', saved === 'en', saved);

  const pick = async (row, name) => { await t.go('#/impostazioni', `.setr[data-k=${row}]`); await page.click(`.setr[data-k=${row}]`); await page.waitForSelector('.sheet'); await page.locator('.sheet button', { hasText: name }).first().click(); };
  await Promise.all([page.waitForNavigation(), pick('lang', 'Deutsch')]); await ready(page); ok('dalle Impostazioni si passa al tedesco', await lang(page) === 'de' && /Einstellungen/.test(await t.text('#app')), (await t.text('#app')).slice(0, 90));
  // senza rete il dizionario c'è: lo tiene il service worker insieme all'app
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await ready(page); await sleep(1200); await t.ctx.setOffline(true); await page.goto(BASE + '#/'); await page.reload(); await page.waitForSelector('.hero', { timeout: 20000 }).catch(() => {});
  ok('senza rete resta in tedesco', await lang(page) === 'de' && /Fahrt/.test(await t.text('#app')), (await t.text('#app')).slice(0, 90)); await t.ctx.setOffline(false);
  await Promise.all([page.waitForNavigation(), pick('lang', /^Wie das Telefon/)]); await ready(page); ok('«Come il telefono» torna all\'italiano', await lang(page) === 'it' && /Impostazioni/.test(await t.text('#app')));

  // ---------------------------------------------------------------- aspetto
  const look = () => page.evaluate(() => { const n = getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map(Number), x = getComputedStyle(document.querySelector('h1, .t, b') || document.body).color.match(/\d+/g).slice(0, 3).map(Number); return { bg: Math.round((n[0] + n[1] + n[2]) / 3), ink: Math.round((x[0] + x[1] + x[2]) / 3), dark: document.documentElement.dataset.theme === 'dark' }; });
  const l0 = await look(); ok('di suo è chiara', !l0.dark && l0.bg > 230 && l0.ink < 60, JSON.stringify(l0));
  await pick('look', 'Scuro'); await sleep(700); const l1 = await look(); ok('«Scuro»: fondo scuro e scritte chiare, senza ricaricare', l1.dark && l1.bg < 40 && l1.ink > 200, JSON.stringify(l1)); await t.shot('71-impostazioni-scuro', true);
  await page.reload(); await page.waitForFunction(() => document.body); ok('resta scura già dal primo disegno', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark'); await ready(page);
  await t.go('#/giro/' + id, '#tabs'); await sleep(900); await t.shot('72-giro-scuro', true); ok('il giro col tema scuro', (await look()).bg < 40);
  await page.emulateMedia({ colorScheme: 'light' }); await pick('look', 'Come il telefono'); await sleep(500); const l2 = await look(); await page.emulateMedia({ colorScheme: 'dark' }); await sleep(700); const l3 = await look();
  ok('«Come il telefono» segue il telefono mentre cambia', !l2.dark && l2.bg > 230 && l3.dark && l3.bg < 40, JSON.stringify([l2, l3])); await page.emulateMedia({ colorScheme: 'light' }); await sleep(500);
  await pick('look', 'Chiaro'); await sleep(400); ok('e «Chiaro» la riporta com\'era', !(await look()).dark);
});
