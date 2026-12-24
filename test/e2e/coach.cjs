// Il coach dentro l'app: un pilota finto con un'abitudine nota (test/riders.mjs) registra un giro dopo l'altro e si corregge.
// I conti si provano in test/coach-tests.mjs; qui si guarda che le pagine li raccontino e che le note restino, anche senza rete.
const path = require('path');
const { part, ok, open, signup, sleep } = require('./lib.cjs');

part(async browser => {
  const { ridden } = await import(path.join(__dirname, '../riders.mjs'));
  const t = await open(browser), { page } = t; await signup(t, 'Pilota Coach'); let seed = 900, day = 40;
  const ride = (title, habit) => page.evaluate(async ({ S, title, ago }) => {
    const api = await import('./js/api.js'), id = crypto.randomUUID(); await api.saveRide({ id, t0: Date.now() - ago * 864e5, samples: S, title, visibility: 'private' });
    for (let i = 0; i < 60 && (await api.myPending()).some(p => p.id === id); i++) await new Promise(r => setTimeout(r, 500)); return id;
  }, { S: ridden(seed++, () => habit), title, ago: day -= 4 });
  const guide = async id => { await t.go('#/giro/' + id, '#tabs'); await page.click('[data-tab=guida]'); await page.waitForSelector('.train, .skills', { timeout: 15000 }); await sleep(900); };

  await t.go('#/coach', '.top'); ok('senza giri il coach dice da dove si comincia', /primo giro vero/.test(await t.text('#app')));

  // rialza la moto a metà curva e poi la rimette giù, sei volte su dieci
  const first = await ride('Rialza sempre', { dip: 0.6 }); await guide(first);
  ok('il difetto diventa un esercizio, con un numero da raggiungere', /Linea/.test(await t.text('.train h4')) && /obiettivo/i.test(await t.text('.train')), await t.text('.train')); await t.shot('60-coach-giro', true);
  await page.click('.train [data-cv]'); await sleep(900);
  ok('una curva da rivedere si apre con un tocco', await page.getAttribute('[data-tab=curve]', 'aria-selected') === 'true' && !!(await page.$('#curves, #cvBad')), await t.text('#tabs [aria-selected=true]'));
  await guide(first); await page.click('.skills [data-sk]'); await page.waitForSelector('.sheet'); ok('ogni abilità si apre e spiega che cosa conta e perché', /Che cosa guardo.*Perché conta.*Come si allena/s.test(await t.text('.sheet'))); await t.close();

  await ride('Ancora', { dip: 0.55 }); await ride('Meno', { dip: 0.3 });
  await t.go('#/', '.hero'); await page.waitForSelector('.skill', { timeout: 15000 }).catch(() => {}); ok('in Home c\'è l\'esercizio in corso', /Linea/.test(await t.text('.item.skill')), await t.text('.item.skill')); await t.shot('61-coach-home');
  await page.click('.item.skill'); await page.waitForSelector('.khero'); await sleep(600);
  ok('la pagina del coach: l\'esercizio, la storia e le altre abilità', /Linea/.test(await t.text('.khero')) && !!(await page.$('.khero svg.ktrack')) && (await page.$$('.skills [data-sk]')).length >= 4, await t.text('.khero')); await t.shot('62-coach', true);

  // si corregge: due giri di fila dentro l'obiettivo e l'esercizio finisce
  await ride('Pulito', { dip: 0.03 }); const last = await ride('Pulito ancora', { dip: 0 }); await ride('E ancora', { dip: 0 });
  await t.go('#/coach', '.khero'); await sleep(600); const page2 = await t.text('#app');
  ok('raggiunto per due giri, l\'esercizio finisce e resta scritto', /Già messi a posto.*Linea/s.test(page2) && !/Linea/.test(await t.text('.khero')), page2.slice(0, 260)); await t.shot('63-coach-fatto', true);
  await guide(last); ok('nel giro nuovo il coach confronta con quelli di prima', /di solito/.test(await t.text('.skills')), await t.text('.skills'));

  // le note stanno nella tabella privata, una per giro, e si leggono anche senza rete
  const saved = await page.evaluate(async () => { const api = await import('./js/api.js'); return (await api.coachRides()).map(r => !!r.coach?.m); });
  ok('ogni giro ha le sue note salvate', saved.length === 6 && saved.every(Boolean), JSON.stringify(saved));
  await t.go('#/coach', '.khero'); await t.ctx.setOffline(true); await page.evaluate(() => { location.hash = '#/giri'; }); await sleep(900); await page.evaluate(() => { location.hash = '#/coach'; }); await page.waitForSelector('.khero', { timeout: 10000 }).catch(() => {});
  ok('senza rete il coach risponde lo stesso', /Già messi a posto/.test(await t.text('#app'))); await t.ctx.setOffline(false);
});
